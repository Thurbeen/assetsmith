import { execFileSync } from "node:child_process";
import { envVar } from "../compat.ts";
import { keptSteps, keptVersion } from "../current-version.ts";
import { parseBatch } from "../documents.ts";
import { forecastBatch, forecastStart, type StartForecast } from "../estimate.ts";
import type { Starter } from "../rental/allowance.ts";
import type { Rentals } from "../rental/provisioner.ts";
import { fleetPublisher, silent } from "./events.ts";
import { nvidiaSmiProbe } from "./gpu.ts";
import { GPU_LOCK_NAME } from "./lock.ts";
import type { StageRecord } from "../documents.ts";
import { own } from "./files.ts";
import { canonicalJson } from "./key.ts";
import { applyReviews, isProduced, loadManifest, loadManifests, planBatch, readReviews } from "./plan.ts";
import { addToQueue, Refusal, readQueue } from "./queue.ts";
import type { Batch, QueueEntry } from "./schema.ts";
import { resumeBatch } from "./stop.ts";
import { RERUN, type TitleOf } from "./titles.ts";
import { type RunReport, runQueue } from "./runner.ts";
import { isRoundOf } from "../versions.ts";
import type { WhichBatches } from "./which-batches.ts";
import { leftOutLine } from "../made-again.ts";

const EXIT_FAILED = 1;

function commit(): string {
  const given = envVar(process.env, "COMMIT");
  if (given) return given;
  try {
    return execFileSync("git", ["-C", import.meta.dirname, "rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unknown";
  }
}

function closeRentalsOnASignal(rentals: Rentals) {
  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.on(signal, () => {
      if (stopping) return;
      stopping = true;
      void rentals.closeAll("stopped").finally(() => process.exit(EXIT_FAILED));
    });
}

export function runLocally(
  store: string,
  only: WhichBatches,
  warn: (message: string) => void,
  { waitForGpu = false, again = false, startedBy }: { waitForGpu?: boolean; again?: boolean; startedBy?: Starter } = {},
): Promise<RunReport> {
  const fleet = fleetPublisher();
  if (!fleet) warn("fleet is not installed: events are not published");
  return runQueue({
    store,
    onRentals: closeRentalsOnASignal,
    publish: fleet ?? silent,
    gpu: nvidiaSmiProbe(),
    gpuLock: envVar(process.env, "GPU_LOCK") || GPU_LOCK_NAME,
    commit: commit(),
    warn,
    waitForGpu,
    only,
    again,
    ...(startedBy ? { startedBy } : {}),
  });
}

export function runLines(report: RunReport, titleOf: TitleOf = (name) => name): string[] {
  return [
    ...report.refused.map((r) => `refused  batch ${titleOf(r.batch)}: ${r.reason}`),
    ...report.failed.map((f) => `failed   ${f.asset}  ${f.stage}  (batch ${titleOf(f.batch)}): ${f.error}`),
    ...report.waiting.map((w) => `waiting  ${w.asset}  ${w.stage}  (batch ${titleOf(w.batch)}): ${w.reason}`),
    ...report.rentals.map(
      (r) =>
        `rented   batch ${titleOf(r.batch)}, worker ${r.worker}: ${r.outcome}, ${r.jobs} jobs ran, ${r.remaining} remain${r.cost === undefined ? "" : `, $${r.cost.toFixed(4)} for ${(r.billed_seconds ?? 0).toFixed(1)} s`}${r.reason ? ` (${r.reason})` : ""}`,
    ),
    ...report.made_again.map(leftOutLine),
    ...report.batches.map((b) => `batch ${titleOf(b.name)}: ${b.state}`),
    `${report.ok ? "ok" : "FAILED"}: ${report.ran} jobs ran, ${report.skipped} skipped, ${report.failed.length} failed, ${report.waiting.length} waiting, ${report.refused.length} batches refused`,
  ];
}

export function queueBatch(store: string, raw: unknown, file: string, agentTask: string | undefined) {
  const batch = parseBatch(raw, file);
  const forecast = forecastBatch(store, batch, agentTask);
  return { queued: addToQueue(store, batch, file), ...forecast };
}

export async function resumeWithForecast(store: string, name: string, agentTask: string | undefined) {
  const stopped = readQueue(store).find((entry) => entry.batch.name === name)?.batch;
  const forecast: StartForecast = stopped ? forecastBatch(store, stopped, agentTask) : {};
  return { jobs: await resumeBatch(store, name), ...forecast };
}

export type StageOnly = { asset: string; stage: string };
export type RerunSource = StageOnly & { round?: string };
export type Rerun = RerunSource & { params: Record<string, unknown> };

function stagesUpTo(batch: Batch, stage: string): Batch["stages"] {
  const needed = new Set([stage]);
  for (const definition of [...batch.stages].reverse())
    if (needed.has(definition.stage)) for (const need of definition.needs) needed.add(need);
  return batch.stages.filter((definition) => needed.has(definition.stage));
}

function couldHaveMade(batch: Batch, { asset, stage }: StageOnly, { tool, image, inputs }: StageRecord): boolean {
  const definition = batch.stages.find((candidate) => candidate.stage === stage);
  const worker = own(batch.workers, definition?.worker ?? "");
  const pins = own(batch.assets.find((spec) => spec.id === asset)?.inputs ?? {}, stage) ?? {};
  return (
    worker?.image === image &&
    canonicalJson(worker.tool) === canonicalJson(tool) &&
    Object.entries(pins).every(([name, { sha256 }]) => own(inputs, name) === sha256) &&
    (definition?.needs.length !== 0 || Object.keys(inputs).every((name) => own(pins, name)))
  );
}

export function batchThatRan(
  queue: QueueEntry[],
  request: StageOnly,
  { round, record }: { round: string; record: StageRecord },
): Batch | undefined {
  const { asset, stage } = request;
  const batches = queue
    .map(({ batch }) => batch)
    .filter((batch) => {
      const definition = batch.stages.find((candidate) => candidate.stage === stage);
      const worker = own(batch.workers, definition?.worker ?? "");
      return (
        batch.assets.some(({ id }) => id === asset) &&
        worker?.image === record.image &&
        canonicalJson(worker.tool) === canonicalJson(record.tool)
      );
    });
  const makers = () => batches.filter((batch) => couldHaveMade(batch, request, record));
  return (
    batches.find(({ name }) => name === record.run?.batch) ??
    makers().findLast((batch) => startedRound(batch, round)) ??
    makers().at(-1)
  );
}

const startedRound = (batch: Batch, round: string) => isRoundOf(batch.round, round);

function sourceBatch(queue: QueueEntry[], request: StageOnly, made?: { round: string; record: StageRecord }): Batch {
  const { asset, stage } = request;
  const alone = `.${asset}.${stage}`;
  const sources = queue.filter(
    (entry) =>
      !entry.batch.name.endsWith(alone) &&
      !entry.batch.name.includes(`${alone}${RERUN}`) &&
      entry.batch.assets.some((spec) => spec.id === asset) &&
      entry.batch.stages.some((definition) => definition.stage === stage),
  );
  const makers = made ? sources.filter(({ batch }) => couldHaveMade(batch, request, made.record)) : [];
  const source =
    makers.findLast(({ batch }) => made && startedRound(batch, made.round)) ?? makers.at(-1) ?? sources.at(-1);
  if (!source) throw new Refusal(`no batch in the queue runs ${stage} for ${asset}`);
  return source.batch;
}

function aloneBatch(source: Batch, { asset, stage }: StageOnly, name: string, params?: Record<string, unknown>): Batch {
  const { stop_after: _held, title: _title, ...rest } = source;
  return {
    ...rest,
    name,
    stages: stagesUpTo(source, stage).map((definition) =>
      params && definition.stage === stage ? { ...definition, params: {} } : definition,
    ),
    assets: source.assets
      .filter((spec) => spec.id === asset)
      .map((spec) => (params ? { ...spec, params: { ...spec.params, [stage]: params } } : spec)),
  };
}

function targetPlan(store: string, batch: Batch, { asset, stage }: StageOnly) {
  const entry: QueueEntry = { version: 2, state: "queued", added_at: new Date().toISOString(), batch };
  const manifests = loadManifests(store, [entry]);
  const { decisions } = applyReviews(store, manifests, readReviews(store));
  const target = planBatch(store, batch, manifests, decisions).find((plan) => plan.stage === stage);
  if (target?.kind === "waiting") throw new Refusal(`${stage} of ${asset} cannot run alone: ${target.reason}`);
  if (target?.kind === "runnable" && target.previous?.state === "stopped")
    throw new Refusal(
      `${stage} of ${asset} is stopped: ${target.previous.stop?.reason ?? "by a person"}; resume its batch to run it`,
    );
  return target;
}

export function stageOnlyBatch(store: string, request: StageOnly): Batch {
  const queue = readQueue(store);
  const source = sourceBatch(queue, request);
  const batch = aloneBatch(source, request, `${source.name}.${request.asset}.${request.stage}`);
  if (targetPlan(store, batch, request)?.kind === "done")
    throw new Refusal(
      `${request.stage} of ${request.asset} is already produced in round ${batch.round}: ask for a redo to run it again`,
    );
  if (queue.some((queued) => queued.batch.name === batch.name))
    throw new Refusal(`${request.stage} of ${request.asset} is already queued alone in batch ${batch.name}`);
  return batch;
}

export function queueStageOnly(store: string, request: StageOnly, agentTask: string | undefined) {
  const batch = stageOnlyBatch(store, request);
  const target = batch.stages.filter((definition) => definition.stage === request.stage);
  const forecast = forecastStart(store, target, 1, agentTask);
  return { queued: addToQueue(store, batch, `the ${request.stage} of ${request.asset} alone`), ...forecast };
}

const ASSET_NAME = /^[A-Za-z0-9][\w.-]*$/;

export function newestProduced(store: string, { asset, stage, round }: RerunSource) {
  if (!ASSET_NAME.test(asset) || asset.includes("..")) throw new Refusal(`${asset} is not an asset name`);
  const rounds = Object.entries(loadManifest(store, asset)?.rounds ?? {})
    .filter(([name]) => round === undefined || name === round)
    .map(([name, entry]) => ({ name, created: Date.parse(entry.created_at), record: own(entry.stages, stage) }))
    .filter(({ record }) => isProduced(record))
    .sort((a, b) => b.created - a.created);
  const found = rounds[0];
  if (!found?.record) throw new Refusal(`${asset} has no produced ${stage}${round ? ` in round ${round}` : ""}`);
  return { round: found.name, record: found.record };
}

export function producedToStartFrom(store: string, request: RerunSource) {
  const { asset, stage, round } = request;
  const steps = round === undefined ? keptSteps(store, asset) : undefined;
  if (!steps) return newestProduced(store, request);
  const found = steps.findLast((step) => step.stage === stage && isProduced(step.record));
  if (found) return { round: found.round, record: found.record };
  const { version } = keptVersion(store, asset) ?? {};
  throw new Refusal(
    `Version ${version} of ${asset}, its current version, has no produced ${stage}: make a version that has it the current one with thurcast asset current ${asset} N`,
  );
}

function rerunRecord(store: string, request: RerunSource) {
  const { round, record } = producedToStartFrom(store, request);
  const { redo_comments: _comments, ...params } = record.params;
  return { round, record, params };
}

export function rerunSource(store: string, request: RerunSource) {
  const { round, params } = rerunRecord(store, request);
  return { asset: request.asset, stage: request.stage, round, params };
}

export function batchToRerun(store: string, request: RerunSource): Batch {
  const { round, record } = producedToStartFrom(store, request);
  return sourceBatch(readQueue(store), request, { round, record });
}

export function rerunBatch(store: string, request: Rerun): Batch {
  const { round, record, params } = rerunRecord(store, request);
  const queue = readQueue(store);
  const source = sourceBatch(queue, request, { round, record });
  const prefix = `${source.name}.${request.asset}.${request.stage}${RERUN}`;
  const earlier = queue.filter((queued) => queued.batch.name.startsWith(prefix)).length;
  const { regenerates: _saidOfAnotherVersion, ...repeated } = source;
  const batch = aloneBatch(repeated, request, `${prefix}${earlier + 1}`, { ...params, ...request.params });
  const target = targetPlan(store, batch, request);
  if (target?.kind === "done")
    throw new Refusal(
      `these params give the job ${request.stage} of ${request.asset} already produced in round ${target.round}: change a param to rerun it`,
    );
  if (target?.kind === "runnable" && canonicalJson(target.identity.inputs) !== canonicalJson(record.inputs)) {
    const isKept = request.round === undefined && keptVersion(store, request.asset) !== undefined;
    const instead = isKept
      ? `make a new version from the current one with thurcast asset regenerate ${request.asset} --comment TEXT --from ${request.stage}, or from the earlier step that was sent back`
      : "rerun it from the newest round";
    throw new Refusal(
      `${request.stage} of ${request.asset} would not run on the inputs of round ${round}: batch ${source.name} now gives it other inputs, so ${instead}`,
    );
  }
  return batch;
}

export function queueRerun(store: string, request: Rerun, agentTask: string | undefined) {
  const batch = rerunBatch(store, request);
  const target = batch.stages.filter((definition) => definition.stage === request.stage);
  const forecast = forecastStart(store, target, 1, agentTask);
  return { queued: addToQueue(store, batch, `a rerun of the ${request.stage} of ${request.asset}`), ...forecast };
}
