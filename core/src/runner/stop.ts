import type { StageState, Stop } from "../documents.ts";
import type { Publisher } from "./events.ts";
import { recordRelease } from "./hold.ts";
import { recordEvent } from "./journal.ts";
import { isHeld, runnerLockName, tryLock } from "./lock.ts";
import { applyReviews, loadManifests, planBatch, readReviews, type StagePlan, type Todo } from "./plan.ts";
import {
  assertRunnerStore,
  batchProblems,
  readQueue,
  Refusal,
  stagesHeldAfter,
  stoppedAfter,
  writeEntry,
} from "./queue.ts";
import { saveManifest } from "./runner.ts";
import type { QueueEntry, RunnerEvent } from "./schema.ts";

const NOTHING_TO_START = new Set<QueueEntry["state"]>(["done", "stopped"]);

export type StoppedJob = { asset: string; stage: string; round: string; job_key: string };

type LeftJob = StagePlan & Todo & { previous: NonNullable<Todo["previous"]> };

async function asTheOnlyWriter<T>(store: string, holder: string, work: () => Promise<T>): Promise<T> {
  assertRunnerStore(store);
  const storeLock = await tryLock(runnerLockName(store), holder);
  if ("heldBy" in storeLock)
    throw new Refusal(
      `a runner is working on ${store} (${storeLock.heldBy}); it kills nothing: end that runner first, then stop the batch`,
    );
  try {
    return await work();
  } finally {
    await storeLock.release();
  }
}

function entryOf(store: string, name: string): QueueEntry {
  const entry = readQueue(store).find((candidate) => candidate.batch.name === name);
  if (!entry) throw new Refusal(`no batch named ${name} is in the queue`);
  return entry;
}

function jobsIn(store: string, entry: QueueEntry, state: StageState) {
  const manifests = loadManifests(store, [entry]);
  const { decisions } = applyReviews(store, manifests, readReviews(store));
  const jobs = planBatch(store, entry.batch, manifests, decisions).filter(
    (plan): plan is LeftJob => plan.kind === "runnable" && plan.previous?.state === state,
  );
  const save = () => {
    for (const asset of new Set(jobs.map((job) => job.asset))) {
      const manifest = manifests.get(asset);
      if (manifest) saveManifest(store, manifest);
    }
  };
  return { jobs, save };
}

export function stopBatch(store: string, name: string, reason: string, publish: Publisher): Promise<StoppedJob[]> {
  return asTheOnlyWriter(store, `stop pid ${process.pid}`, async () => {
    const entry = entryOf(store, name);
    const { jobs, save } = jobsIn(store, entry, "running");
    const alreadyStopped = jobsIn(store, entry, "stopped").jobs;
    if (jobs.length === 0 && alreadyStopped.length === 0 && NOTHING_TO_START.has(entry.state))
      throw new Refusal(`batch ${name} is ${entry.state}: nothing to stop`);
    const stop: Stop = { reason, at: new Date().toISOString() };
    for (const job of jobs) {
      job.previous.state = "stopped";
      job.previous.stop = stop;
    }
    save();
    entry.state = "stopped";
    delete entry.refusal;
    entry.stop = stop;
    writeEntry(store, entry);
    const stopped = jobs.map((job) => ({ asset: job.asset, stage: job.stage, round: job.round, job_key: job.key }));
    for (const job of stopped) await publishStop(store, name, job, reason, publish);
    return stopped;
  });
}

async function publishStop(store: string, batch: string, job: StoppedJob, reason: string, publish: Publisher) {
  const event: RunnerEvent = {
    type: "thurcast.stage.stopped",
    subject: `${job.asset}/${job.stage}`,
    key: [batch, job.job_key, "stopped", new Date().toISOString(), process.hrtime.bigint()].join("/"),
    correlation: batch,
    data: { batch, ...job, state: "stopped", reason },
  };
  recordEvent(store, event);
  await publish(event).catch((error: unknown) =>
    console.error(`thurcast: the event is not published: ${(error as Error).message}`),
  );
}

function releaseBesideARun(store: string, name: string): StoppedJob[] {
  const entry = entryOf(store, name);
  if (entry.state !== "stopped" || jobsIn(store, entry, "stopped").jobs.length > 0)
    throw new Refusal(`a run is working on this store: release batch ${name} when it ends`);
  letStart(store, entry);
  return [];
}

function letStart(store: string, entry: QueueEntry) {
  if (entry.stop?.reason === stoppedAfter(entry.batch)) delete entry.batch.stop_after;
  entry.state = "waiting";
  delete entry.stop;
  writeEntry(store, entry);
  recordRelease(store, entry.batch.name);
}

export async function resumeBatch(store: string, name: string): Promise<StoppedJob[]> {
  assertRunnerStore(store);
  if (isHeld(runnerLockName(store))) return releaseBesideARun(store, name);
  return asTheOnlyWriter(store, `resume pid ${process.pid}`, async () => {
    const entry = entryOf(store, name);
    if (entry.state !== "stopped" && entry.batch.stop_after !== undefined) {
      delete entry.batch.stop_after;
      writeEntry(store, entry);
      return [];
    }
    if (entry.state !== "stopped") throw new Refusal(`batch ${name} is ${entry.state}, not stopped: nothing to resume`);
    const { jobs, save } = jobsIn(store, entry, "stopped");
    for (const job of jobs) {
      job.previous.state = "queued";
      delete job.previous.stop;
    }
    save();
    letStart(store, entry);
    return jobs.map((job) => ({ asset: job.asset, stage: job.stage, round: job.round, job_key: job.key }));
  });
}

const SETTLED = new Set(["done", "failed", "refused"]);

export function holdAfter(store: string, name: string, stage: string): Promise<{ batch: string; stop_after: string }> {
  return asTheOnlyWriter(store, `hold pid ${process.pid}`, async () => {
    const entry = entryOf(store, name);
    if (SETTLED.has(entry.state)) throw new Refusal(`batch ${name} is ${entry.state}: there is nothing left to hold`);
    if (entry.state === "stopped") throw new Refusal(`batch ${name} is stopped: resume it first, then hold it`);
    const held = { ...entry.batch, stop_after: stage };
    const problems = batchProblems(held);
    if (problems.length) throw new Refusal(`batch ${name}: ${problems.join("; ")}`);
    if (stagesHeldAfter(held).size === 0)
      throw new Refusal(`batch ${name}: nothing comes after ${stage}, so there is nothing to hold`);
    entry.batch.stop_after = stage;
    writeEntry(store, entry);
    return { batch: name, stop_after: stage };
  });
}
