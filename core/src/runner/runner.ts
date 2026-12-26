import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { settleRounds } from "../adapters.ts";
import { ContractError } from "../contract.ts";
import { type Job, type JobResult, type Manifest, parseJob, parseManifestV2, type StageRecord } from "../documents.ts";
import {
  openRentals,
  type RentalOutcome,
  type Rentals,
  type RentedGroup,
  rentedGroupOf,
  rentedGroupsOf,
} from "../rental/provisioner.ts";
import { gatesOf } from "../asked-steps.ts";
import type { Starter } from "../rental/allowance.ts";
import { sourcePicture, withSource } from "../source-picture.ts";
import { makesAModel } from "../two-decisions.ts";
import { readJson } from "../store.ts";
import { type Stamp, stampedBytes } from "../stamp.ts";
import { canonicalJson } from "./key.ts";
import { sha256OfFile } from "../verify.ts";
import type { Publisher } from "./events.ts";
import { copyFileAtomic, own, writeFileAtomic, writeJsonAtomic } from "./files.ts";
import { busyUsers, type Card, type GpuProbe } from "./gpu.ts";
import { lock, type Lock, runnerLockName, tryLock } from "./lock.ts";
import { openFinding } from "./findings.ts";
import { forgetWorkerLog, keepWorkerLog, recordEvent } from "./journal.ts";
import {
  applyReviews,
  checksNotPassed,
  entryProblems,
  isProduced,
  loadManifests,
  type Manifests,
  nextJob,
  planBatch,
  readReviews,
  type Reviewed,
  type StagePlan,
  type Todo,
} from "./plan.ts";
import { waitsForCarryOver } from "./carry-over.ts";
import {
  assertRunnerStore,
  carryOverSavedPipeline,
  PIPELINE,
  placedLocallyWhenLeftOut,
  readQueue,
  Refusal,
  stagesHeldAfter,
  stoppedAfter,
  writeEntry,
} from "./queue.ts";
import type { Batch, BatchState, QueueEntry, RunnerEvent, StorageRoot, Worker } from "./schema.ts";
import { clearWaits } from "../rental/waiting.ts";
import { ended, foundEnded, notStarted, onAMachine, onThisComputer, started, type StepRun } from "./step-run.ts";
import { writesTo } from "./stage-settings.ts";
import {
  DEFAULT_POLL_MS,
  followAnswers,
  forgetOnMachine,
  gpuProcessesOf,
  JOB_FILE,
  JobFailure,
  JobOverdue,
  type JobRun,
  jobsSentTogether,
  leftWorkerEnds,
  MachineSilent,
  resultOfAnEarlierRun,
  runOnWorker,
  sendToMachine,
  sendTogether,
  type Transferred,
  transferInputs,
  transferOutputs,
  WAITS_TO_COME_BACK,
  WORKS_ON_THE_JOB,
} from "./transport.ts";
import { fileIn, jobsFolder, newFileIn } from "../bulk.ts";
import { isAskedFor, type WhichBatches } from "./which-batches.ts";
import { allLeftOut, type LeftOut, leftOutOf, refuseIfMadeAgain, workMadeBeforeThisRun } from "../made-again.ts";

export type RunOptions = {
  store: string;
  publish: Publisher;
  gpu: GpuProbe;
  gpuLock: string;
  commit: string;
  only?: WhichBatches;
  again?: boolean;
  warn?: (message: string) => void;
  env?: NodeJS.ProcessEnv;
  onRentals?: (rentals: Rentals) => void;
  waitForGpu?: boolean;
  startedBy?: Starter;
};

export type RunReport = {
  ok: boolean;
  ran: number;
  skipped: number;
  failed: { batch: string; asset: string; stage: string; error: string }[];
  waiting: { batch: string; asset: string; stage: string; reason: string }[];
  refused: { batch: string; reason: string }[];
  made_again: LeftOut[];
  rentals: RentalOutcome[];
  batches: { name: string; state: BatchState }[];
};

type PlannedJob = StagePlan & Todo;

const MOST_PIECES_ON_A_MACHINE = 3;
const MOST_OVERDUE_IN_A_ROW = 2;
const TWO_OVERDUE =
  "the machine was deleted: two pieces in a row passed the time they may take; the next run rents again for the rest";

type PlaceInLine = {
  isFirst: boolean;
  cardIsFree: Promise<unknown>;
  othersEnded: Promise<unknown>;
  sent: () => void;
  computed: () => void;
};

class NeverBegun extends Error {}

type Outcome = { state: "ran" } | { state: "failed"; error: string } | { state: "held"; reason: string };

export const DEFAULT_VARIANT = "default";
const OUTPUT_DIR = "out";
const INPUT_DIR = "inputs";

const jobsDir = jobsFolder;

export function saveManifest(store: string, manifest: Manifest) {
  const path = join(store, manifest.id, "manifest.json");
  writeJsonAtomic(path, parseManifestV2(manifest, path));
}

const variantNameOf = (job: PlannedJob): string => {
  const asked = job.identity.params.variant;
  return typeof asked === "string" ? asked : DEFAULT_VARIANT;
};

const definitionOf = (job: PlannedJob) => job.batch.stages.find((stage) => stage.stage === job.stage);

const workerNameOf = (job: PlannedJob): string => definitionOf(job)?.worker ?? "";

const MS_PER_MINUTE = 60_000;

export function jobsToSendWith(job: PlannedJob, plans: StagePlan[], held: ReadonlySet<string>): PlannedJob[] {
  if (rentedGroupOf(job.batch, job.stage)) return [job];
  const worker = own(job.batch.workers, workerNameOf(job));
  const most = Math.min(worker ? jobsSentTogether(worker) : 1, definitionOf(job)?.parallel ?? Number.POSITIVE_INFINITY);
  const others = plans
    .filter(
      (plan): plan is PlannedJob =>
        plan.kind === "runnable" &&
        plan !== job &&
        !held.has(plan.key) &&
        plan.batch === job.batch &&
        rentedGroupOf(plan.batch, plan.stage) === undefined &&
        workerNameOf(plan) === workerNameOf(job) &&
        variantNameOf(plan) === variantNameOf(job) &&
        definitionOf(plan)?.placement === definitionOf(job)?.placement,
    )
    .sort((a, b) => a.priority - b.priority);
  return [job, ...others.slice(0, most - 1)];
}

function variantOf(worker: Worker, job: PlannedJob): { name: string; min_vram_mib: number } {
  const name = variantNameOf(job);
  const variant = own(worker.variants, name);
  if (!variant)
    throw new JobFailure(
      `the worker ${job.identity.tool.name} declares no variant ${name}; it has ${Object.keys(worker.variants).join(", ") || "none"}`,
    );
  return { name, ...variant };
}

function whyUnusable(error: JobFailure): string | undefined {
  if (error instanceof JobOverdue) return "did not finish a job";
  return error instanceof MachineSilent ? "stopped answering" : undefined;
}

const seedOf = (job: PlannedJob): number | null => {
  const seed = job.identity.params.seed;
  return typeof seed === "number" && Number.isInteger(seed) ? seed : null;
};

function jobDocument(job: PlannedJob, commit: string): Job {
  const longest = job.batch.assets.find(({ id }) => id === job.asset)?.longest_seconds;
  return {
    version: 2,
    job_key: job.key,
    asset: job.asset,
    round: job.round,
    stage: job.stage,
    inputs: Object.fromEntries(
      job.inputs.map((input) => [input.name, { path: `${INPUT_DIR}/${input.name}`, sha256: input.sha256 }]),
    ),
    params: job.identity.params,
    tool: job.identity.tool,
    image: job.identity.image,
    assetgen_commit: commit,
    ...(longest === undefined ? {} : { longest_seconds: longest }),
    output_dir: OUTPUT_DIR,
  };
}

function commitOfTheSameJobLeftIn(dir: string, planned: Job): string | undefined {
  const path = join(dir, JOB_FILE);
  if (!existsSync(path)) return undefined;
  try {
    const left = parseJob(readJson(path), path);
    return left.job_key === planned.job_key ? left.assetgen_commit : undefined;
  } catch (error) {
    if (error instanceof ContractError) return undefined;
    throw error;
  }
}

function prepareFolder(store: string, job: PlannedJob, document: Job, dir: string) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, OUTPUT_DIR), { recursive: true });
  for (const input of job.inputs) {
    const from = fileIn(store, `${job.asset}/${input.file}`);
    const bytes = existsSync(from) ? readFileSync(from) : undefined;
    const actual = bytes ? createHash("sha256").update(bytes).digest("hex") : "missing";
    if (!bytes || actual !== input.sha256)
      throw new JobFailure(
        `the input ${input.file} is not the file its manifest names: it is ${actual}, the manifest says ${input.sha256}`,
      );
    mkdirSync(dirname(join(dir, INPUT_DIR, input.name)), { recursive: true });
    writeFileSync(join(dir, INPUT_DIR, input.name), bytes);
  }
  const path = join(dir, JOB_FILE);
  writeJsonAtomic(path, parseJob(document, path));
}

const paramsSha256 = (params: unknown) => createHash("sha256").update(canonicalJson(params)).digest("hex");

function stampOf(run: string, job: Job, result: JobResult): Stamp {
  return {
    run,
    round: job.round,
    stage: job.stage,
    asset: job.asset,
    job_key: job.job_key,
    params_sha256: paramsSha256(job.params),
    tool: { name: job.tool.name, version: job.tool.version },
    tool_versions: result.tool_versions,
  };
}

export async function adoptOutputs(
  store: string,
  dir: string,
  run: string,
  job: Job,
  result: JobResult,
  storage?: StorageRoot,
): Promise<Record<string, string>> {
  if (Object.keys(result.outputs).length === 0) throw new JobFailure("the worker reported ok and named no output");
  for (const [file, named] of Object.entries(result.outputs)) {
    const written = join(dir, job.output_dir, file);
    if (!lstatSync(written, { throwIfNoEntry: false })?.isFile())
      throw new JobFailure(`the output ${file} is not a file in ${job.output_dir}/`);
    const actual = await sha256OfFile(written);
    if (actual !== named)
      throw new JobFailure(
        `the output ${file} is not the file the result names: it is ${actual}, the result says ${named}`,
      );
  }
  const adopted: Record<string, string> = {};
  const stamp = stampOf(run, job, result);
  const inputs = new Set(Object.values(job.inputs).map((input) => input.sha256));
  for (const [file, sha256] of Object.entries(result.outputs)) {
    const path = `${job.stage}/${job.round}/${file}`;
    const written = join(dir, job.output_dir, file);
    const destination = storage
      ? join(writesTo(store, storage), job.asset, path)
      : newFileIn(store, `${job.asset}/${path}`);
    const stamped = inputs.has(sha256) ? undefined : stampedBytes(written, stamp);
    if (stamped) writeFileAtomic(destination, stamped);
    else copyFileAtomic(written, destination);
    adopted[path] = stamped ? createHash("sha256").update(stamped).digest("hex") : sha256;
  }
  return adopted;
}

const heldByItsStop = (plan: StagePlan) => stagesHeldAfter(plan.batch).has(plan.stage);

const stoppedByACheck = (plan: StagePlan): plan is StagePlan & { kind: "done" } =>
  plan.kind === "done" && plan.record.state === "produced" && checksNotPassed(plan.record).length > 0;

async function waitForWorkersLeftInTheStore(store: string) {
  const left = join(store, PIPELINE, "jobs");
  if (left === jobsDir(store) || !existsSync(left)) return;
  for (const key of readdirSync(left)) await leftWorkerEnds(join(left, key));
}

async function removeJobFoldersNotIn(store: string, plans: StagePlan[]) {
  await waitForWorkersLeftInTheStore(store);
  if (!existsSync(jobsDir(store))) return;
  const toRun = new Set(plans.flatMap((plan) => (plan.kind === "runnable" ? [plan.key] : [])));
  for (const key of readdirSync(jobsDir(store))) {
    await leftWorkerEnds(join(jobsDir(store), key));
    if (!toRun.has(key)) rmSync(join(jobsDir(store), key), { recursive: true, force: true });
  }
}

export async function runQueue(options: RunOptions): Promise<RunReport> {
  assertRunnerStore(options.store);
  const holder = `runner pid ${process.pid}`;
  const storeLock = await tryLock(runnerLockName(options.store), holder);
  if ("heldBy" in storeLock)
    throw new Refusal(`another runner is working on ${options.store} (${storeLock.heldBy}); wait for it to end`);
  try {
    return await runAsTheOnlyRunner(options, holder);
  } finally {
    await storeLock.release();
  }
}

async function runAsTheOnlyRunner(options: RunOptions, holder: string): Promise<RunReport> {
  const { store, gpu, commit } = options;
  const warn = options.warn ?? (() => {});

  let publishingFailed = false;
  const publish = async (event: RunnerEvent) => {
    try {
      recordEvent(store, event);
    } catch (error) {
      warn(`the event is not recorded in the store: ${(error as Error).message}`);
    }
    try {
      await options.publish(event);
    } catch (error) {
      if (!publishingFailed) warn(`events are not published: ${(error as Error).message}`);
      publishingFailed = true;
    }
  };
  const uniqueKey = (...parts: string[]) => [...parts, new Date().toISOString(), process.hrtime.bigint()].join("/");

  const report: RunReport = {
    ok: true,
    ran: 0,
    skipped: 0,
    failed: [],
    waiting: [],
    refused: [],
    made_again: [],
    rentals: [],
    batches: [],
  };
  clearWaits(store);
  const rentals = openRentals({
    store,
    env: options.env ?? process.env,
    warn,
    publish,
    waitForGpu: options.waitForGpu ?? false,
    ...(options.startedBy ? { startedBy: options.startedBy } : {}),
  });
  options.onRentals?.(rentals);
  const noBatchRuns = () => new Map<string, BatchState>();
  if (waitsForCarryOver(store)) carryOverSavedPipeline(store);
  const batchInFile = new Map<QueueEntry, Batch>();
  const queue = readQueue(store).map((entry) => {
    const asRun = { ...entry, batch: placedLocallyWhenLeftOut(entry.batch) };
    batchInFile.set(asRun, entry.batch);
    return asRun;
  });
  if (
    rentals.hasOpenRecords() ||
    queue.some((entry) => entry.batch.stages.some((stage) => stage.placement === "rented"))
  )
    await rentals.sweep(true, { mustAsk: false }, noBatchRuns);
  const { only, again = false } = options;
  const asked = queue.filter(({ batch }) => only === undefined || isAskedFor(batch, only));
  if (typeof only === "string" && asked.length === 0) throw new Refusal(`no batch named ${only} is in the queue`);
  if (typeof only === "string" && !again) refuseIfMadeAgain(workMadeBeforeThisRun(store), only);
  if (typeof only !== "string") report.made_again = allLeftOut(workMadeBeforeThisRun(store), queue);
  const isLeftOut = ({ batch }: QueueEntry) => report.made_again.some((left) => left.batch === batch.name);
  const entries = asked.filter((entry) => !isLeftOut(entry));
  const failed = new Map<string, string>();
  const ranKeys = new Set<string>();
  const held = new Map<string, string>();
  const ranIn = new Map<string, { ran: number; failed: number; touched: boolean }>();
  const countsOf = (batch: string) => {
    const counts = ranIn.get(batch) ?? { ran: 0, failed: 0, touched: false };
    ranIn.set(batch, counts);
    return counts;
  };

  const setState = (entry: QueueEntry, state: BatchState, refusal?: string): boolean => {
    if (entry.state === state && entry.refusal === refusal) return false;
    entry.state = state;
    if (refusal === undefined) delete entry.refusal;
    else entry.refusal = refusal;
    writeEntry(store, { ...entry, batch: batchInFile.get(entry) ?? entry.batch });
    return true;
  };

  const batchEvent = (entry: QueueEntry, what: string, data: object): RunnerEvent => {
    const name = entry.batch.name;
    return {
      type: `thurcast.batch.${what}`,
      subject: name,
      key: uniqueKey(name, what),
      correlation: name,
      data: { batch: name, ...data },
    };
  };

  const runnable: QueueEntry[] = [];
  const stopped: QueueEntry[] = [];
  for (const entry of entries) {
    if (entry.state === "stopped") {
      stopped.push(entry);
      continue;
    }
    const problems = entryProblems(store, entry.batch);
    if (problems.length === 0) {
      runnable.push(entry);
      continue;
    }
    const reason = problems.join("; ");
    report.refused.push({ batch: entry.batch.name, reason });
    if (setState(entry, "refused", reason)) await publish(batchEvent(entry, "refused", { state: "refused", reason }));
  }

  const everyValidEntry = queue.filter((entry) => entryProblems(store, entry.batch).length === 0);
  const manifests: Manifests = loadManifests(store, everyValidEntry);
  let reviewed: Reviewed = { changed: new Set(), decisions: new Map() };
  const readTheReviews = () => {
    reviewed = applyReviews(store, manifests, readReviews(store));
    for (const asset of reviewed.changed) {
      const manifest = manifests.get(asset);
      if (manifest) saveManifest(store, manifest);
    }
  };
  const plansOf = (entry: QueueEntry) => {
    settleRounds(store);
    return planBatch(store, entry.batch, manifests, reviewed.decisions, failed);
  };
  const activePlansOf = (entry: QueueEntry) => plansOf(entry).filter((plan) => !heldByItsStop(plan));

  const record = (job: PlannedJob, more: Partial<StageRecord> & { state: StageRecord["state"] }) => {
    const manifest = manifests.get(job.asset) ?? {
      version: 2 as const,
      project: job.batch.project,
      id: job.asset,
      kind: job.batch.assets.find((asset) => asset.id === job.asset)?.kind ?? "",
      rounds: {},
    };
    manifests.set(job.asset, manifest);
    const round = own(manifest.rounds, job.round) ?? {
      created_at: new Date().toISOString(),
      version: job.version,
      ...(job.redo ? { redo_of: job.redo.of, comment: job.redo.comment } : {}),
      stages: {},
    };
    const before = own(round.stages, job.stage);
    if (before && before.job_key !== job.key && (isProduced(before) || before.state === "redo"))
      throw new Error(`round ${job.round} of ${job.asset} already holds a produced ${job.stage}: it is not rewritten`);
    manifest.rounds = { ...manifest.rounds, [job.round]: round };
    round.stages = {
      ...round.stages,
      [job.stage]: {
        job_key: job.key,
        inputs: job.identity.inputs,
        params: job.identity.params,
        tool: job.identity.tool,
        image: job.identity.image,
        outputs: {},
        metrics: {},
        provenance: { model_revision: null, tool_versions: {}, seed: seedOf(job), assetgen_commit: commit },
        ...more,
      },
    };
    saveManifest(store, manifest);
  };

  const stageEvent = (job: PlannedJob, state: string, more: object = {}): RunnerEvent => ({
    type: `thurcast.stage.${state}`,
    subject: `${job.asset}/${job.stage}`,
    key: uniqueKey(job.batch.name, job.key, state),
    correlation: job.batch.name,
    data: {
      batch: job.batch.name,
      asset: job.asset,
      stage: job.stage,
      round: job.round,
      job_key: job.key,
      state,
      ...more,
    },
  });

  const attempts = new Map<string, { run: StepRun; result?: JobResult; cardFreeAt?: Date }>();
  const askedBy = (job: PlannedJob) => ({
    batch: job.batch.name,
    startedBy: options.startedBy,
    origin: definitionOf(job)?.origin,
  });
  const sameJobBefore = (job: PlannedJob) => (job.previous?.job_key === job.key ? job.previous : undefined);

  const start = async (job: PlannedJob, place: Parameters<typeof started>[1]) => {
    const run = started(askedBy(job), place, sameJobBefore(job));
    attempts.set(job.key, { run });
    record(job, { state: "running", run });
    await publish(stageEvent(job, "running"));
  };

  const answered = (job: PlannedJob, result: JobResult) => {
    const attempt = attempts.get(job.key);
    if (attempt && result.job_key === job.key) attempt.result = result;
  };

  const leftTheCard = (job: PlannedJob) => {
    const attempt = attempts.get(job.key);
    if (attempt) attempt.cardFreeAt = new Date();
  };

  const reported = (job: PlannedJob, result: JobResult, atCommit: string) => ({
    metrics: result.metrics,
    provenance: {
      model_revision: result.model_revision,
      tool_versions: result.tool_versions,
      seed: seedOf(job),
      assetgen_commit: atCommit,
    },
  });

  const fail = async (job: PlannedJob, error: string): Promise<Outcome> => {
    const attempt = attempts.get(job.key);
    const before = sameJobBefore(job);
    if (attempt)
      record(job, {
        state: "failed",
        error,
        run: ended(attempt.run, attempt.result, attempt.cardFreeAt),
        ...(attempt.result ? reported(job, attempt.result, commit) : {}),
      });
    else if (before?.run)
      record(job, {
        state: "failed",
        error,
        run: before.run,
        metrics: before.metrics,
        provenance: before.provenance,
      });
    else record(job, { state: "failed", error, run: notStarted(askedBy(job)) });
    await publish(stageEvent(job, "failed", { error }));
    return { state: "failed", error };
  };

  const pictureBehind = (job: PlannedJob) => {
    const manifest = manifests.get(job.asset);
    const gateOf = gatesOf(everyValidEntry.map(({ batch }) => ({ batch, plans: [] })));
    return manifest && sourcePicture(manifest, { round: job.round, stage: job.stage }, gateOf);
  };

  const finish = async (
    job: PlannedJob,
    dir: string,
    document: Job,
    result: JobResult,
    producedAtCommit: string,
    run: StepRun,
  ): Promise<Outcome> => {
    if (result.job_key !== job.key) throw new JobFailure(`the result is for job ${result.job_key}, not ${job.key}`);
    if (result.status === "failed")
      throw new JobFailure(result.error ?? "the worker reported a failure and gave no error");
    const outputs = await adoptOutputs(store, dir, job.batch.name, document, result, definitionOf(job)?.storage);
    const picture = makesAModel({ outputs }) ? pictureBehind(job) : undefined;
    const produced = {
      outputs,
      ...(result.checks ? { checks: result.checks } : {}),
      ...reported(job, { ...result, metrics: withSource(result.metrics, picture) }, producedAtCommit),
      run,
    };
    const notPassed = (result.checks ?? []).filter((check) => !check.passed);
    for (const check of notPassed)
      openFinding(store, {
        id: `check/${job.key}/${check.name}`,
        asset: job.asset,
        round: job.round,
        stage: job.stage,
        source: "check",
        severity: "major",
        what: check.message,
      });
    record(job, { state: "produced", ...produced });
    await publish(stageEvent(job, "produced", run.seconds === undefined ? {} : { seconds: run.seconds }));
    if (notPassed.length > 0) return { state: "ran" };
    record(job, { state: "checked", ...produced });
    await publish(stageEvent(job, "checked"));
    return { state: "ran" };
  };

  const finishAttempt = (job: PlannedJob, dir: string, document: Job, result: JobResult) => {
    answered(job, result);
    const attempt = attempts.get(job.key);
    const run = attempt?.run ?? notStarted(askedBy(job));
    return finish(job, dir, document, result, commit, ended(run, result, attempt?.cardFreeAt));
  };

  let plans: StagePlan[] = [];

  const endFolder = (job: PlannedJob, dir: string) => {
    try {
      keepWorkerLog(store, dir, job.key);
    } catch (error) {
      warn(`the log of job ${job.key} is not kept: ${(error as Error).message}`);
    }
    rmSync(dir, { recursive: true, force: true });
  };

  const overdueInARow = new Map<string, number>();
  let lastTransfer: Promise<unknown> = Promise.resolve();
  const oneTransferAtATime = (transfer: () => Promise<void>): Promise<void> => {
    const moved = lastTransfer.then(transfer);
    lastTransfer = moved.catch(() => undefined);
    return moved;
  };

  const attemptRented = async (
    job: PlannedJob,
    group: RentedGroup,
    { isFirst, cardIsFree, othersEnded, sent, computed }: PlaceInLine,
  ): Promise<Outcome> => {
    const dir = join(jobsDir(store), job.key);
    let hasBegun = false;
    const outcome = await (async (): Promise<Outcome> => {
      const worker = own(job.batch.workers, workerNameOf(job));
      if (!worker) throw new JobFailure(`no worker is defined for stage ${job.stage}`);
      const placed = await rentals.place(group, plans, new Set(held.keys()), job.key);
      if ("held" in placed) return { state: "held", reason: placed.held };
      const document = jobDocument(job, commit);
      prepareFolder(store, job, document, dir);
      const begin = async () => {
        hasBegun = true;
        forgetWorkerLog(store, job.key);
        const machine = rentals.machineOf(group);
        await start(job, machine ? onAMachine(machine) : {});
      };
      if (isFirst) await begin();
      const pollMs = placed.pollMs ?? DEFAULT_POLL_MS;
      const onTheInstance: Worker = {
        ...worker,
        transport: { kind: "http", url: placed.url, poll_ms: pollMs },
      };
      const { max_job_seconds: longestSeconds } = group.spec;
      const longest = longestSeconds === undefined ? {} : { longestSeconds };
      const answers = followAnswers(dir, pollMs, rentals.masked);
      const transfer = (move: (transferred: Transferred) => Promise<void>) => {
        answers.rest();
        return oneTransferAtATime(async () => {
          const transferred: Transferred = { files: 0, bytes: 0, retries: 0, seconds: 0 };
          const from = performance.now();
          answers.heard();
          await move(transferred).finally(() => {
            transferred.seconds = (performance.now() - from) / 1000;
            rentals.countTransfers(group, transferred);
          });
        });
      };
      const result = await rentals
        .onTheInstance(group, async (signal) => {
          const run = {
            dir,
            job: document,
            holdsGpu: false,
            workers: job.batch.workers,
            signal,
            sentOnlyHere: true,
            answers,
            ...longest,
          };
          await transfer((transferred) => transferInputs(placed.url, run, pollMs, transferred));
          await sendToMachine(placed.url, run);
          sent();
          if (!isFirst) {
            answers.rest();
            await cardIsFree;
            const ended = rentals.whyEnded(group);
            if (ended !== undefined) throw new JobFailure(ended);
            await begin();
            answers.heard();
          }
          answers.say({ message: WORKS_ON_THE_JOB });
          const reply = await runOnWorker(onTheInstance, run, true);
          leftTheCard(job);
          const overdue = reply.overdue ? (overdueInARow.get(group.batch.name) ?? 0) + 1 : 0;
          overdueInARow.set(group.batch.name, overdue);
          if (overdue >= MOST_OVERDUE_IN_A_ROW) {
            await othersEnded;
            rentals.observe(group, reply.gpu_samples ?? []);
            await rentals.giveUp(group, TWO_OVERDUE);
          }
          computed();
          const result = JSON.parse(rentals.masked(JSON.stringify(reply))) as typeof reply;
          answered(job, result);
          answers.say({ message: WAITS_TO_COME_BACK });
          await transfer((transferred) => transferOutputs(placed.url, run, result, pollMs, transferred));
          return result;
        })
        .catch(async (error: unknown) => {
          if (!(error instanceof JobFailure)) throw error;
          const said = `${error.message}${answers.lastSeen()}`;
          answers.rest();
          await othersEnded;
          const endedBefore = rentals.whyEnded(group);
          if (!hasBegun && endedBefore !== undefined) throw new NeverBegun(endedBefore);
          const lost = await rentals.lost(group, whyUnusable(error));
          if (!hasBegun && lost !== undefined) throw new NeverBegun(lost);
          throw new JobFailure(lost === undefined ? said : `${lost}: ${said}`);
        })
        .finally(answers.end);
      rentals.observe(group, result.gpu_samples ?? []);
      return await finishAttempt(job, dir, document, result).finally(() => forgetOnMachine(placed.url, job.key));
    })().catch(async (error: unknown): Promise<Outcome> => {
      if (error instanceof NeverBegun) return { state: "held", reason: error.message };
      if (!(error instanceof JobFailure) && !(error instanceof ContractError)) throw error;
      return fail(job, rentals.masked(error.message));
    });
    if (existsSync(dir)) endFolder(job, dir);
    return outcome;
  };

  type Underway = { group: RentedGroup; ended: Promise<void> };
  const underway = new Map<string, Underway>();
  let cardIsFree: Promise<void> = Promise.resolve();
  let broken: { error: unknown } | undefined;

  const takeOnTheMachine = async (job: PlannedJob, group: RentedGroup, note: (outcome: Outcome) => void) => {
    const { promise: isSent, resolve: sent } = Promise.withResolvers<void>();
    const { promise: isComputed, resolve: computed } = Promise.withResolvers<void>();
    const others = [...underway.values()].map(({ ended }) => ended);
    const line = { isFirst: others.length === 0, cardIsFree, othersEnded: Promise.all(others), sent, computed };
    cardIsFree = Promise.all([cardIsFree, isComputed]).then(() => undefined);
    const ended = attemptRented(job, group, line)
      .then(note)
      .catch((error: unknown) => {
        broken ??= { error };
      })
      .finally(() => {
        underway.delete(job.key);
        computed();
        sent();
      });
    underway.set(job.key, { group, ended });
    await isSent;
  };

  const onALiveInstance = (plan: StagePlan): boolean => {
    const group = rentedGroupOf(plan.batch, plan.stage);
    return group !== undefined && rentals.isLive(group);
  };

  const isSameGroup = (one: RentedGroup, other: RentedGroup) =>
    one.batch === other.batch && one.worker === other.worker;

  const failedBefore = (plan: StagePlan) =>
    plan.kind === "runnable" && plan.previous?.state === "failed" && plan.previous.job_key === plan.key;

  const nextForTheMachine = (group: RentedGroup, startable: StagePlan[], heldKeys: ReadonlySet<string>) => {
    const ofTheMachine = startable.filter((plan) => {
      const own = rentedGroupOf(plan.batch, plan.stage);
      return own !== undefined && isSameGroup(own, group);
    });
    const taken = new Set([...heldKeys, ...underway.keys()]);
    return (
      nextJob(
        ofTheMachine.filter((plan) => !failedBefore(plan)),
        taken,
      ) ?? nextJob(ofTheMachine, taken)
    );
  };

  const nextBeside = (group: RentedGroup, startable: StagePlan[], heldKeys: ReadonlySet<string>) => {
    if (underway.size >= MOST_PIECES_ON_A_MACHINE || !rentals.hasRoomFor(group, underway.size + 1)) return undefined;
    return nextForTheMachine(group, startable, heldKeys);
  };

  const isFileSystemError = (error: unknown): error is NodeJS.ErrnoException =>
    error instanceof Error && typeof (error as NodeJS.ErrnoException).code === "string" && "syscall" in error;

  const attemptTogether = async (jobs: PlannedJob[]): Promise<Map<PlannedJob, Outcome>> => {
    const outcomes = new Map<PlannedJob, Outcome>();
    const stillOpen = () => jobs.filter((job) => !outcomes.has(job));
    const failOrThrow = async (job: PlannedJob, error: unknown) => {
      if (!(error instanceof JobFailure) && !(error instanceof ContractError) && !isFileSystemError(error)) throw error;
      outcomes.set(job, await fail(job, error.message));
    };
    const forEachOpen = async (work: (job: PlannedJob) => Promise<Outcome | undefined> | Outcome | undefined) => {
      for (const job of stillOpen()) {
        try {
          const outcome = await work(job);
          if (outcome) outcomes.set(job, outcome);
        } catch (error) {
          await failOrThrow(job, error);
        }
      }
    };
    const workerOf = (job: PlannedJob): Worker => {
      const worker = own(job.batch.workers, workerNameOf(job));
      if (!worker) throw new JobFailure(`no worker is defined for stage ${job.stage}`);
      return worker;
    };
    const onTheCpu = (job: PlannedJob) => definitionOf(job)?.placement === "cpu";
    const fitOnTheCard = (job: PlannedJob, card: Awaited<ReturnType<GpuProbe>>) => {
      if (onTheCpu(job)) return;
      const variant = variantOf(workerOf(job), job);
      const placement = definitionOf(job)?.placement;
      const elsewhere =
        placement === "auto" ? "; auto does not rent: place the stage rented to send it to a rented GPU" : "";
      if (card.total_vram_mib === null)
        throw new JobFailure(
          `the worker ${job.identity.tool.name} variant ${variant.name} needs a GPU and no local card was found${elsewhere}`,
        );
      if (variant.min_vram_mib > card.total_vram_mib)
        throw new JobFailure(
          `the worker ${job.identity.tool.name} variant ${variant.name} needs ${variant.min_vram_mib} MiB of VRAM, the local card has ${card.total_vram_mib}${elsewhere}`,
        );
    };
    const documents = new Map(jobs.map((job) => [job, jobDocument(job, commit)]));
    const dirOf = (job: PlannedJob) => join(jobsDir(store), job.key);
    const documentOf = (job: PlannedJob) => documents.get(job) as Job;

    const usesGpu = (job: PlannedJob) => !onTheCpu(job) && variantOf(workerOf(job), job).min_vram_mib > 0;
    let needsGpu = false;
    let card: Card | undefined;
    await forEachOpen(async (job) => {
      const variant = variantOf(workerOf(job), job);
      if (onTheCpu(job) && variant.min_vram_mib > 0 && workerOf(job).transport.kind === "http")
        throw new JobFailure(
          `${job.asset}/${job.stage} is placed on the CPU, and its worker ${job.identity.tool.name} serves over http with variant ${variant.name} needing ${variant.min_vram_mib} MiB of VRAM: the runner cannot keep it off the GPU`,
        );
      if (!usesGpu(job)) return undefined;
      needsGpu = true;
      fitOnTheCard(job, await gpu());
      return undefined;
    });
    const runOf = (job: PlannedJob): JobRun => ({
      dir: dirOf(job),
      job: documentOf(job),
      holdsGpu: needsGpu,
      workers: job.batch.workers,
      ...(onTheCpu(job) ? { cpuOnly: true } : {}),
    });
    const runWithItsTimeout = async (job: PlannedJob, alreadySent: boolean): Promise<JobResult> => {
      if (!job.timeout_min) return runOnWorker(workerOf(job), runOf(job), alreadySent);
      const signal = AbortSignal.timeout(job.timeout_min * MS_PER_MINUTE);
      return runOnWorker(workerOf(job), { ...runOf(job), signal }, alreadySent).catch((error: unknown) => {
        if (!signal.aborted) throw error;
        throw new JobFailure(`${job.asset}/${job.stage} ran past its timeout of ${job.timeout_min} min`);
      });
    };
    const named = stillOpen().map((job) => `${job.asset}/${job.stage}`);
    const gpuLock: Lock | undefined =
      needsGpu && named.length > 0
        ? await lock(
            options.gpuLock,
            `${holder}, job ${named.length > 1 ? `${named[0]} and ${named.length - 1} more` : named[0]}`,
          )
        : undefined;
    try {
      await forEachOpen(async (job) => {
        const leftAtCommit = commitOfTheSameJobLeftIn(dirOf(job), documentOf(job));
        const left = leftAtCommit === undefined ? undefined : await resultOfAnEarlierRun(workerOf(job), runOf(job));
        if (!left || leftAtCommit === undefined) return undefined;
        return finish(job, dirOf(job), documentOf(job), left, leftAtCommit, foundEnded(sameJobBefore(job), left)).catch(
          (error: unknown) => {
            if (!(error instanceof JobFailure) && !(error instanceof ContractError)) throw error;
            return undefined;
          },
        );
      });
      if (needsGpu && stillOpen().length > 0) {
        const state = await gpu();
        card = state.card;
        const theWorkersOwn = (
          await Promise.all(Object.values((stillOpen()[0] as PlannedJob).batch.workers).map(gpuProcessesOf))
        ).flat();
        const users = busyUsers(state).filter((user) => !theWorkersOwn.includes(user.pid));
        await forEachOpen((job) => {
          fitOnTheCard(job, state);
          return users.length > 0
            ? {
                state: "held",
                reason: `the GPU is in use by ${users.map((user) => `${user.name} (pid ${user.pid}, ${user.used_mib} MiB)`).join(", ")}`,
              }
            : undefined;
        });
      }
      await forEachOpen(async (job) => {
        prepareFolder(store, job, documentOf(job), dirOf(job));
        await start(job, onThisComputer(onTheCpu(job) ? "cpu" : "local", usesGpu(job), card));
        return undefined;
      });
      const prepared = stillOpen();
      const transport = prepared[0] ? workerOf(prepared[0]).transport : undefined;
      const together = transport?.kind === "http" && transport.batch !== undefined;
      if (together)
        await sendTogether(transport.url, prepared.map(documentOf)).catch(async (error: unknown) => {
          for (const job of prepared) await failOrThrow(job, error);
        });
      await forEachOpen(async (job) =>
        finishAttempt(job, dirOf(job), documentOf(job), await runWithItsTimeout(job, together)),
      );
    } finally {
      await gpuLock?.release();
    }
    for (const [job, outcome] of outcomes) {
      const workerMayStillHoldIt =
        outcome.state === "held" ||
        (outcome.state === "failed" && own(job.batch.workers, workerNameOf(job))?.transport.kind === "http");
      if (workerMayStillHoldIt) continue;
      endFolder(job, dirOf(job));
    }
    return outcomes;
  };

  const rentedGroups = runnable.flatMap((entry) => rentedGroupsOf(entry.batch));
  const stageOf = (plan: StagePlan) => `${plan.batch.name}/${plan.stage}`;
  const deferredStages = (among: StagePlan[]): Map<string, string> => {
    const deferred = new Map<string, string>();
    for (const group of rentedGroups) {
      for (const [stage, why] of rentals.deferredStages(group, among))
        deferred.set(`${group.batch.name}/${stage}`, why);
    }
    return deferred;
  };

  readTheReviews();
  await removeJobFoldersNotIn(store, everyValidEntry.flatMap(plansOf));
  try {
    for (;;) {
      if (broken) throw broken.error;
      readTheReviews();
      plans = runnable.flatMap(activePlansOf);
      for (const plan of plans)
        if (plan.kind === "runnable" && plan.previous?.state === "stopped")
          held.set(plan.key, `stopped: ${plan.previous.stop?.reason ?? "by a person"}`);
      const heldKeys = new Set(held.keys());
      const [working] = underway.values();
      await rentals.settle(plans, heldKeys, working?.group);
      const deferred = deferredStages(plans);
      const startable = plans.filter((plan) => !deferred.has(stageOf(plan)));
      const planned = working
        ? nextBeside(working.group, startable, heldKeys)
        : (nextJob(startable.filter(onALiveInstance), heldKeys) ?? nextJob(startable, heldKeys));
      const rentedBy = planned && rentedGroupOf(planned.batch, planned.stage);
      const job = rentedBy && !working ? nextForTheMachine(rentedBy, startable, heldKeys) : planned;
      if (!job && working) {
        await Promise.race([...underway.values()].map(({ ended }) => ended));
        continue;
      }
      if (!job) {
        if (await rentals.idles()) continue;
        break;
      }
      const entry = runnable.find((candidate) => candidate.batch === job.batch);
      if (!entry) throw new Error(`the planned job ${job.asset}/${job.stage} names no runnable batch`);
      const counts = countsOf(entry.batch.name);
      const madeInThisRun =
        typeof only !== "string" && !counts.touched && ranKeys.size > 0
          ? leftOutOf(workMadeBeforeThisRun(store), entry.batch.name)
          : undefined;
      if (madeInThisRun) {
        report.made_again.push(madeInThisRun);
        runnable.splice(runnable.indexOf(entry), 1);
        continue;
      }
      if (!counts.touched) {
        const before = entry.state;
        counts.touched = true;
        setState(entry, "running");
        await publish(batchEvent(entry, before === "queued" ? "started" : "resumed", { state: "running" }));
      }
      const note = (sent: PlannedJob, outcome: Outcome) => {
        if (outcome.state === "held") held.set(sent.key, outcome.reason);
        else if (outcome.state === "failed") {
          failed.set(sent.key, outcome.error);
          counts.failed += 1;
        } else {
          ranKeys.add(sent.key);
          counts.ran += 1;
        }
      };
      const group = rentedGroupOf(job.batch, job.stage);
      if (group) await takeOnTheMachine(job, group, (outcome) => note(job, outcome));
      else
        for (const [sent, outcome] of await attemptTogether(jobsToSendWith(job, startable, heldKeys)))
          note(sent, outcome);
    }
  } finally {
    await rentals.closeAll();
    await Promise.all([...underway.values()].map(({ ended }) => ended));
  }

  const stillDeferred = deferredStages(runnable.flatMap(activePlansOf));
  for (const entry of runnable) {
    const name = entry.batch.name;
    const plans = plansOf(entry);
    const counts = countsOf(name);
    for (const plan of plans) {
      if (plan.kind === "failed")
        report.failed.push({ batch: name, asset: plan.asset, stage: plan.stage, error: plan.error });
      else if (plan.kind === "waiting")
        report.waiting.push({ batch: name, asset: plan.asset, stage: plan.stage, reason: plan.reason });
      else if (plan.kind === "runnable")
        report.waiting.push({
          batch: name,
          asset: plan.asset,
          stage: plan.stage,
          reason: heldByItsStop(plan)
            ? stoppedAfter(plan.batch)
            : (held.get(plan.key) ?? stillDeferred.get(stageOf(plan)) ?? "not started"),
        });
      else if (stoppedByACheck(plan))
        report.waiting.push({
          batch: name,
          asset: plan.asset,
          stage: plan.stage,
          reason: `a check did not pass, a finding is open: ${checksNotPassed(plan.record).join("; ")}`,
        });
    }
    report.ran += counts.ran;
    report.skipped += plans.filter((plan) => plan.kind === "done" && !ranKeys.delete(plan.record.job_key)).length;
    const heldAfter = stagesHeldAfter(entry.batch);
    const reachedTheStop =
      heldAfter.size > 0 &&
      plans.every((plan) => heldAfter.has(plan.stage) || (plan.kind === "done" && !stoppedByACheck(plan))) &&
      plans.some((plan) => plan.kind !== "done");
    const state: BatchState = plans.some((plan) => plan.kind === "failed")
      ? "failed"
      : reachedTheStop
        ? "stopped"
        : plans.some((plan) => plan.kind !== "done" || stoppedByACheck(plan))
          ? "waiting"
          : "done";
    if (reachedTheStop && !entry.stop) entry.stop = { reason: stoppedAfter(entry.batch), at: new Date().toISOString() };
    const changed = setState(entry, state);
    const waiting = plans.filter(
      (plan) => plan.kind === "waiting" || plan.kind === "runnable" || stoppedByACheck(plan),
    ).length;
    if (changed || counts.touched)
      await publish(batchEvent(entry, "finished", { state, ran: counts.ran, failed: counts.failed, waiting }));
  }
  for (const entry of stopped.filter((entry) => everyValidEntry.includes(entry)))
    for (const plan of plansOf(entry))
      if (plan.kind !== "done")
        report.waiting.push({
          batch: entry.batch.name,
          asset: plan.asset,
          stage: plan.stage,
          reason: `stopped: ${entry.stop?.reason ?? "by a person"}`,
        });
  for (const entry of entries.filter((each) => !isLeftOut(each)))
    report.batches.push({ name: entry.batch.name, state: entry.state });
  const plansLeft = runnable.flatMap(activePlansOf);
  report.rentals = rentals.outcomes(plansLeft, rentedGroups);
  const leftWorkToRepeat = ({ batch, worker }: RentalOutcome) =>
    plansLeft.some((plan) => plan.kind === "runnable" && plan.batch.name === batch && workerNameOf(plan) === worker);
  report.ok =
    report.failed.length === 0 &&
    report.refused.length === 0 &&
    !rentals.troubled &&
    !report.rentals.some(
      (rental) => rental.outcome === "refused" || (rental.outcome === "interrupted" && leftWorkToRepeat(rental)),
    );
  return report;
}
