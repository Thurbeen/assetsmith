import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { keptSteps, keptVersion } from "./current-version.ts";
import type { Check, Manifest, Review, StageRecord } from "./documents.ts";
import { type Media, mediaOf } from "./media.ts";
import { hasLiveAssets, type LiveSources, liveSteps } from "./live-steps.ts";
import { readFindings } from "./runner/findings.ts";
import { keepingHashesOfUnchangedFiles } from "./runner/file-hash.ts";
import { type RecordedEvent, ranByAnotherBatch, readEvents, readLogTail } from "./runner/journal.ts";
import {
  applyReviews,
  checksNotPassed,
  entryProblems,
  fileWithinRound,
  GATE_NEEDS,
  loadManifests,
  planBatch,
  RANK,
  readReviews,
  runOrder,
  type StagePlan,
  behindTheGateOf,
} from "./runner/plan.ts";
import { isAnAgentsChoice, saidAs } from "./decided-by.ts";
import type { NotedReview } from "./runner/review-log.ts";
import { modelsOnlyChecked, undecidedIn } from "./asked-steps.ts";
import {
  type DecidedToo,
  decidedToo,
  isSameStep,
  type NotAsked,
  type StepOfRound,
  type UndecidedSteps,
  whatReviewAsks,
  isNotContinued,
  NOT_CONTINUED,
} from "./review-asks.ts";
import { isAPlainPicture } from "./two-decisions.ts";
import { whyNotToJudge } from "./files-as-made.ts";
import { type AssetVersion, versionsOf } from "./versions.ts";
import { own } from "./runner/files.ts";
import { jobsToSendWith } from "./runner/runner.ts";
import { holdsAGoodResult, jobsSentTogether } from "./runner/transport.ts";
import { PIPELINE } from "./runner/queue.ts";
import { queueAsRun } from "./runner/stage-settings.ts";
import { batchTitles } from "./runner/titles.ts";
import type { Batch, BatchState, Gate, QueueEntry } from "./runner/schema.ts";
import { runnerSeenSince, type WhatIsAlive, whyCutShort } from "./runner/cut-short.ts";
import type { RentalWait } from "./rental/schema.ts";
import { readWaits } from "./rental/waiting.ts";
import { type RentalInstance, type RentalsReport, rentalsReport } from "./rentals-report.ts";
import { fileIn, jobsFolder, notFoundIn } from "./bulk.ts";
import type { MadeSteps } from "./result-type.ts";
import type { VersionStep } from "./versions.ts";
import { readingManifestsOnce } from "./store.ts";
import { type Work, workOf } from "./same-work.ts";
import { gatesOf } from "./asked-steps.ts";
import { NO_PICTURES, picturesOfAsset } from "./current-picture.ts";
import { releasedBatches } from "./runner/hold.ts";
import { type MaybeMade, maybeMadeOf } from "./maybe-made.ts";
import { stepsARunWouldStart } from "./would-start.ts";
import { judgeBatches, type Successor, successorsOf } from "./replaced-batches.ts";
import { DESIGN_OUTPUT, type PastPick, PREVIEW_STAGE, picksOf } from "./designs.ts";

export { type Media, mediaOf };
export type StepState = "queued" | "running" | "stopped" | "done" | "failed";
export type StepFile = { name: string; path: string; sha256: string; media: Media };
export type StepDecision = { decision: Review["decision"]; by: string; at: string; comment: string; said?: string };
export type StepFinding = { id: string; source: string; severity: string; status: string; what: string; at: string };

export type StepProgress = {
  step?: number;
  total?: number;
  unit?: string;
  message?: string;
  since?: string;
  silent_since?: string;
  last_sign_at?: string;
  gpu_memory_mib?: number;
  series: Record<string, [number, number][]>;
  samples: StepFile[];
};
export type StepRental = Pick<
  RentalInstance,
  "name" | "id" | "gpu_type" | "gpu_count" | "state" | "cost" | "forgotten" | "transfers"
>;

export type Step = {
  id: string;
  stage: string;
  kind: "stage" | "gate";
  label: string;
  gate?: Gate;
  needs?: string[];
  state: StepState;
  refused?: true;
  asks_redo?: true;
  work?: Work;
  notAsked?: NotAsked;
  askedAsKept?: true;
  decidesToo?: DecidedToo[];
  detail: string;
  round?: string;
  job_key?: string;
  worker?: string;
  started_at?: string;
  ended_at?: string;
  inputs: StepFile[];
  outputs: StepFile[];
  metrics?: Record<string, unknown>;
  run?: StageRecord["run"];
  model_revision?: string;
  licence?: string;
  checks: Check[];
  findings: StepFinding[];
  decisions: StepDecision[];
  error?: string;
  log?: string;
  placement?: Batch["stages"][number]["placement"];
  rental?: StepRental;
  progress?: StepProgress;
  ahead?: number;
  slots?: number;
  cut_short?: string;
};

export type Run = {
  batch: string;
  title?: string;
  state: BatchState;
  round: string;
  refusal?: string;
  stop?: string;
  stopAfter?: string;
  batch_cost: number;
  steps: Step[];
};
export type PreviewRound = { round: string; designs: StepFile[] };
export type AssetSteps = { id: string; kind: string; runs: Run[]; previews?: PreviewRound[]; picks?: PastPick[] };

export type StepsReport =
  | {
      store: string;
      runner: true;
      live: false;
      assets: AssetSteps[];
      rentals: RentalsReport;
      made_again: Record<string, Successor>;
      maybe_made?: MaybeMade;
      waits: RentalWait[];
    }
  | {
      store: string;
      runner: false;
      live: true;
      assets: AssetSteps[];
      rentals: RentalsReport;
      made_again: Record<string, Successor>;
      maybe_made?: MaybeMade;
    }
  | {
      store: string;
      runner: false;
      live: false;
      reason: string;
      assets: [];
      rentals: RentalsReport;
      made_again: Record<string, Successor>;
      maybe_made?: MaybeMade;
    };

const GATE_LABEL: Record<Gate, string> = { checks: "checks", qa: "QA review", owner: "owner approval" };
const GATE_WAITS: Record<Gate, string> = {
  checks: "waits for its checks",
  qa: "waits for a QA review",
  owner: "waits for the owner's approval",
};
const fileAt = (asset: string, path: string, sha256: string, name = fileWithinRound(path)): StepFile => ({
  name,
  path: `${asset}/${path}`,
  sha256,
  media: mediaOf(path),
});

function recordedStep(
  asset: string,
  { stage, record }: VersionStep,
  steps: VersionStep[],
): MadeSteps["runs"][number]["steps"][number] {
  const paths = new Map(
    steps.flatMap((step) => Object.entries(step.record.outputs).map(([path, sha256]) => [sha256, path])),
  );
  return {
    kind: "stage",
    stage,
    inputs: Object.entries(record.inputs).flatMap(([, sha256]) => {
      const path = paths.get(sha256);
      return path === undefined ? [] : [fileAt(asset, path, sha256)];
    }),
    outputs: Object.entries(record.outputs).map(([path, sha256]) => fileAt(asset, path, sha256)),
  };
}

export function stepsOfCurrent(store: string, asset: AssetSteps): MadeSteps {
  const kept = keptSteps(store, asset.id);
  if (!kept) return asset;
  const reported = asset.runs.flatMap((run) => run.steps).filter(({ kind }) => kind === "stage");
  const steps = kept.map(
    (step) =>
      reported.find(({ stage, round }) => stage === step.stage && round === step.round) ??
      recordedStep(asset.id, step, kept),
  );
  return { ...(asset.previews ? { previews: asset.previews } : {}), runs: [{ steps }] };
}

function previewRoundsOf(asset: string, manifest: Manifest | undefined): PreviewRound[] {
  return Object.entries(manifest?.rounds ?? {})
    .flatMap(([round, record]) => {
      const outputs = Object.entries(record.stages?.[PREVIEW_STAGE]?.outputs ?? {});
      const designs = outputs
        .filter(([path]) => DESIGN_OUTPUT.test(path))
        .map(([path, sha256]) => fileAt(asset, path, sha256));
      return designs.length ? [{ round, designs }] : [];
    })
    .reverse();
}

type Context = {
  alive: WhatIsAlive;
  eventsOf: (jobKey: string | undefined) => RecordedEvent[];
  reviews: NotedReview[];
  findings: ReturnType<typeof readFindings>["findings"];
  notes: Map<StageRecord, string | undefined>;
  asksRedo: (plan: StagePlan) => boolean;
  store: string;
  rentals: RentalInstance[];
  ahead: Map<string, number>;
};

const JOB_KEY = /^[0-9a-f]{64}$/;
const finite = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const insideJob = (path: string) => !path.split("/").some((part) => part === ".." || part === "" || part === ".");

export function readProgress(store: string, jobKey: string): StepProgress | undefined {
  if (!JOB_KEY.test(jobKey)) return undefined;
  const folder = `${PIPELINE}/jobs/${jobKey}`;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(fileIn(store, `${folder}/progress.json`), "utf8"));
  } catch {
    return undefined;
  }
  if (!isObject(raw)) return undefined;
  const series = Object.fromEntries(
    Object.entries(isObject(raw.series) ? raw.series : {}).map(([name, points]) => [
      name,
      (Array.isArray(points) ? points : []).flatMap((point): [number, number][] => {
        const [x, y] = Array.isArray(point) ? point.map(finite) : [];
        return x !== undefined && y !== undefined ? [[x, y]] : [];
      }),
    ]),
  );
  const samples = (Array.isArray(raw.samples) ? raw.samples : [])
    .filter((sample): sample is string => typeof sample === "string" && insideJob(sample))
    .map((sample) => ({ name: sample, path: `${folder}/${sample}`, sha256: "", media: mediaOf(sample) }));
  const step = finite(raw.step);
  const total = finite(raw.total);
  const memory = finite(raw.gpu_memory_mib);
  return {
    ...(step !== undefined ? { step } : {}),
    ...(total !== undefined ? { total } : {}),
    ...(typeof raw.unit === "string" ? { unit: raw.unit } : {}),
    ...(typeof raw.message === "string" ? { message: raw.message } : {}),
    ...(typeof raw.since === "string" ? { since: raw.since } : {}),
    ...(typeof raw.silent_since === "string" ? { silent_since: raw.silent_since } : {}),
    ...(typeof raw.last_sign_at === "string" ? { last_sign_at: raw.last_sign_at } : {}),
    ...(memory !== undefined ? { gpu_memory_mib: memory } : {}),
    series,
    samples,
  };
}

function rentalOf(rentals: RentalInstance[], batch: string, stage: string): StepRental | undefined {
  const found = rentals.findLast((instance) => instance.batch === batch && instance.stages.includes(stage));
  if (!found) return undefined;
  const { name, id, gpu_type, gpu_count, state, cost, forgotten, transfers } = found;
  return { name, id, gpu_type, gpu_count, state, cost, forgotten, transfers };
}

function eventsByJob(events: RecordedEvent[]): Context["eventsOf"] {
  const ofJob = Map.groupBy(events, (event) => event.data.job_key);
  return (jobKey) => (jobKey && ofJob.get(jobKey)) || [];
}

function timesOf(mine: RecordedEvent[]): Pick<Step, "started_at" | "ended_at"> {
  const start = mine.findLast((event) => event.type === "thurcast.stage.running");
  const end = start
    ? mine.slice(mine.indexOf(start) + 1).findLast((event) => event.type !== "thurcast.stage.running")
    : mine.findLast((event) => event.type === "thurcast.stage.failed");
  return { ...(start ? { started_at: start.at } : {}), ...(end ? { ended_at: end.at } : {}) };
}

function runOf({ run, provenance, params }: StageRecord): Pick<Step, "run" | "model_revision" | "licence"> {
  if (run) return { run };
  return {
    ...(provenance.model_revision ? { model_revision: provenance.model_revision } : {}),
    ...(typeof params.licence === "string" ? { licence: params.licence } : {}),
  };
}

function pinnedFile({ batch, asset, stage }: StagePlan, name: string, sha256: string): string | undefined {
  const pins = own(batch.assets.find(({ id }) => id === asset)?.inputs ?? {}, stage) ?? {};
  const pinned = own(pins, name);
  return pinned?.sha256 === sha256 ? pinned.file : undefined;
}

function inputsOf(plan: StagePlan, plans: StagePlan[]): StepFile[] {
  if (plan.kind === "runnable")
    return plan.inputs.map((input) => fileAt(plan.asset, input.file, input.sha256, input.name));
  if (plan.kind !== "done") return [];
  return Object.entries(plan.record.inputs).map(([name, sha256]) => {
    const [need = "", ...rest] = name.split("/");
    const upstream = plans.find((other) => other.stage === need);
    const path =
      upstream?.kind === "done"
        ? Object.keys(upstream.record.outputs).find(
            (candidate) =>
              fileWithinRound(candidate) === rest.join("/") && upstream.record.outputs[candidate] === sha256,
          )
        : undefined;
    const file = path ?? pinnedFile(plan, name, sha256);
    return file ? fileAt(plan.asset, file, sha256, name) : { name, path: "", sha256, media: mediaOf(name) };
  });
}

const ENDED_BEFORE_ITS_JOBS = new Set(["refused", "start-timeout"]);

const MADE_A_RESULT = new Set(["thurcast.stage.produced", "thurcast.stage.checked"]);

function lastTries(events: RecordedEvent[]): Map<string, { at: string; madeNothing: boolean }> {
  return new Map(
    events
      .filter(({ type }) => type.startsWith("thurcast.stage."))
      .map(({ type, data, at }) => [
        JSON.stringify([data.batch, data.asset, data.stage]),
        { at, madeNothing: !MADE_A_RESULT.has(type) },
      ]),
  );
}

function stepsRefusedAMachine(events: RecordedEvent[]): Set<string> {
  return new Set(
    events.flatMap(({ type, data }) => {
      const isRefusal =
        type === "thurcast.rental.refused" ||
        (type === "thurcast.rental.deleted" && ENDED_BEFORE_ITS_JOBS.has(String(data.ended)));
      return isRefusal && Array.isArray(data.stages)
        ? data.stages.map((stage) => JSON.stringify([data.batch, stage]))
        : [];
    }),
  );
}

function stageStep(plan: StagePlan, plans: StagePlan[], worker: string, context: Context): Step {
  const base = {
    id: plan.stage,
    stage: plan.stage,
    kind: "stage" as const,
    label: plan.stage,
    worker,
    ...((plan.kind === "runnable" && plan.redo) || (plan.kind === "waiting" && (plan.redo || context.asksRedo(plan)))
      ? { asks_redo: true as const }
      : {}),
    work: workOf(plan),
  };
  const empty = { inputs: inputsOf(plan, plans), outputs: [], checks: [], findings: [], decisions: [] };
  if (plan.kind === "waiting") return { ...base, ...empty, state: "queued", detail: plan.reason };
  if (plan.kind === "failed") return { ...base, ...empty, state: "failed", detail: "failed", error: plan.error };
  if (plan.kind === "done") {
    const { record, round } = plan;
    const log = readLogTail(context.store, record.job_key);
    return {
      ...base,
      ...empty,
      state: "done",
      detail: plan.answeredBy ? `redo answered by ${plan.answeredBy}` : record.state,
      round,
      job_key: record.job_key,
      ...timesOf(context.eventsOf(record.job_key)),
      ...(record.state === "redo" ? { refused: true as const } : {}),
      outputs: Object.entries(record.outputs).map(([path, sha256]) => fileAt(plan.asset, path, sha256)),
      metrics: record.metrics,
      ...runOf(record),
      checks: record.checks ?? [],
      ...(log ? { log } : {}),
    };
  }
  const previous = plan.previous;
  const jobKey = previous?.job_key;
  const log = jobKey ? readLogTail(context.store, jobKey) : undefined;
  const known = {
    round: plan.round,
    ...(jobKey ? { job_key: jobKey } : {}),
    ...timesOf(context.eventsOf(jobKey)),
    ...(previous ? runOf(previous) : {}),
    ...(log ? { log } : {}),
  };
  if (previous?.state === "failed")
    return { ...base, ...empty, ...known, state: "failed", detail: "failed", error: previous.error ?? "" };
  if (previous?.state === "stopped")
    return { ...base, ...empty, ...known, state: "stopped", detail: `stopped: ${previous.stop?.reason ?? ""}` };
  const elsewhere =
    previous?.state === "running" ? ranByAnotherBatch(context.eventsOf(jobKey), jobKey, plan.batch.name) : undefined;
  const cutShort = previous && whyCutShort(previous, plan, context.alive);
  if (cutShort && !elsewhere)
    return { ...base, ...empty, ...known, state: "stopped", detail: cutShort, cut_short: cutShort };
  if (elsewhere && !cutShort)
    return { ...base, ...empty, round: plan.round, state: "queued", detail: `running in batch ${elsewhere}` };
  if (previous?.state === "running" && !cutShort) {
    const progress = jobKey ? readProgress(context.store, jobKey) : undefined;
    return { ...base, ...empty, ...known, state: "running", detail: "running", ...(progress ? { progress } : {}) };
  }
  const ahead = context.ahead.get(plan.key);
  return {
    ...base,
    ...empty,
    round: plan.round,
    state: "queued",
    ...(previous && !cutShort ? { asks_redo: true as const } : {}),
    ...(ahead === undefined ? {} : { ahead }),
    detail: plan.redo ? `redo of ${plan.redo.of}: ${plan.redo.comment}` : "ready to run",
  };
}

function gateStep(plan: StagePlan, gate: Gate, context: Context): Step {
  const base = {
    id: `${plan.stage}.gate`,
    stage: plan.stage,
    kind: "gate" as const,
    label: GATE_LABEL[gate],
    gate,
    inputs: [],
    outputs: [],
  };
  if (plan.kind !== "done")
    return { ...base, checks: [], findings: [], decisions: [], state: "queued", detail: `waits for ${plan.stage}` };
  const { record, round } = plan;
  const about = (entry: { asset?: string; round: string; stage: string }) =>
    entry.asset === plan.asset && entry.round === round && entry.stage === plan.stage;
  const decisions = context.reviews.filter(about).map(({ decision, by, at, comment, words }) => {
    const said = saidAs({ by, ...(words ? { words } : {}) });
    return { decision, by, at, comment, ...(said ? { said } : {}) };
  });
  const findings = context.findings
    .filter(about)
    .map(({ id, source, severity, status, what, at }) => ({ id, source, severity, status, what, at }));
  const checkedAt = context.eventsOf(record.job_key).findLast(({ type }) => type === "thurcast.stage.checked")?.at;
  const endedAt = decisions.at(-1)?.at ?? checkedAt;
  const decided = endedAt ? { ended_at: endedAt } : {};
  const note = context.notes.get(record);
  const withNote = (detail: string) => (note ? `${detail}; ${note}` : detail);
  const failedChecks = checksNotPassed(record);
  const shared = {
    ...base,
    round,
    checks: record.checks ?? [],
    findings,
    decisions,
  };
  if (record.state === "redo" && plan.answeredBy)
    return {
      ...shared,
      ...decided,
      state: "done",
      detail: withNote(`redo requested: ${decisions.at(-1)?.comment ?? ""}; answered by ${plan.answeredBy}`),
    };
  if (record.state === "redo")
    return {
      ...shared,
      ...decided,
      state: "failed",
      detail: withNote(`redo requested: ${decisions.at(-1)?.comment ?? ""}`),
    };
  if (failedChecks.length && RANK[record.state] < RANK.checked)
    return {
      ...shared,
      ...decided,
      state: "failed",
      detail: withNote(`a check did not pass: ${failedChecks.join("; ")}`),
    };
  const last = decisions.at(-1);
  const isChosen = record.state === "approved" && last && isAnAgentsChoice(last);
  const settled = isChosen ? `chosen by ${last.by}: ${last.comment}` : record.state;
  if (RANK[record.state] >= RANK[GATE_NEEDS[gate]])
    return { ...shared, ...decided, state: "done", detail: withNote(settled) };
  return { ...shared, state: "queued", detail: withNote(GATE_WAITS[gate]) };
}

const startOf = ({ started_at }: Step) => (started_at ? Date.parse(started_at) : Number.POSITIVE_INFINITY);

export function inTheOrderTheyRan<Each extends Step>(steps: Each[]): Each[] {
  const waiting = steps.filter(({ kind }) => kind === "stage");
  const ordered: Each[] = [];
  while (waiting.length) {
    const ready = waiting.filter(({ needs = [] }) => !waiting.some(({ stage }) => needs.includes(stage)));
    const next = (ready.length ? ready : waiting).reduce((first, step) =>
      startOf(step) < startOf(first) ? step : first,
    );
    waiting.splice(waiting.indexOf(next), 1);
    ordered.push(next, ...steps.filter(({ kind, stage }) => kind !== "stage" && stage === next.stage));
  }
  return ordered;
}

const slotsOf = (batch: Batch, definition: Batch["stages"][number]) => {
  const worker = own(batch.workers, definition.worker);
  return definition.placement === "rented" || !worker ? {} : { slots: jobsSentTogether(worker) };
};

const withPlacement = (step: Step, placement: Step["placement"], rental: StepRental | undefined): Step => ({
  ...step,
  ...(placement ? { placement } : {}),
  ...(rental ? { rental } : {}),
});

const NOT_STARTED_BY_THE_RUNNER = new Set<StageRecord["state"]>(["running", "stopped", "failed"]);

function queuePositions(entries: QueueEntry[], plansByEntry: Map<QueueEntry, StagePlan[]>): Map<string, number> {
  const plans = entries.filter((entry) => entry.state !== "stopped").flatMap((entry) => plansByEntry.get(entry) ?? []);
  const held = new Set(
    plans.flatMap((plan) =>
      plan.kind === "runnable" && plan.previous && NOT_STARTED_BY_THE_RUNNER.has(plan.previous.state) ? [plan.key] : [],
    ),
  );
  const positions = new Map<string, number>();
  let ahead = 0;
  for (const sent of runOrder(plans, held, jobsToSendWith)) {
    for (const job of sent) if (!positions.has(job.key)) positions.set(job.key, ahead);
    ahead += sent.length;
  }
  return positions;
}

const ASKS_A_PERSON = { gate: "owner", label: GATE_LABEL.owner, state: "queued", detail: GATE_WAITS.owner } as const;

function checksOfTheStepsBetween(versions: AssetVersion[], model: StepOfRound): Check[] {
  const own = versions.find(({ steps }) => steps.some((step) => !step.kept && isSameStep(model)(step)))?.steps ?? [];
  return own
    .slice(0, own.findIndex(isSameStep(model)))
    .filter(({ stage, record }) => !isAPlainPicture(stage, record))
    .flatMap(({ stage, record }) =>
      (record.checks ?? []).map((check) => ({ ...check, name: `${stage}: ${check.name}` })),
    );
}

const withItsFiles =
  (store: string, { id: asset, rounds }: Manifest) =>
  (step: DecidedToo): DecidedToo => {
    const outputs = rounds[step.round]?.stages[step.stage]?.outputs ?? {};
    const why = step.void ?? whyNotToJudge(store, { asset, stage: step.stage, outputs });
    return why ? { ...step, void: why } : step;
  };

function sayWhyTheNextStepsWait(runs: AssetSteps["runs"], held: StepOfRound, manifest: Manifest) {
  const record = own(own(manifest.rounds, held.round)?.stages ?? {}, held.stage);
  if (!record) return;
  const isItsGate = ({ kind, round, stage }: Step) =>
    kind === "gate" && round !== undefined && isSameStep(held)({ round, stage });
  for (const { steps } of runs.filter((run) => run.steps.some(isItsGate)))
    for (const step of steps)
      if (step.kind === "stage" && step.detail === behindTheGateOf(held.stage, record, "owner"))
        step.detail = `${held.stage}: ${NOT_CONTINUED}`;
}

function markWhatReviewAsks(
  store: string,
  { id, runs }: AssetSteps,
  manifest: Manifest,
  undecided: UndecidedSteps,
  kept: number | undefined,
) {
  const versions = versionsOf(manifest);
  const { asks, asksNothing } = whatReviewAsks(id, versions, undecided, kept);
  for (const waiting of undecided.waiting) {
    const isIt = isSameStep(waiting);
    const isForQa = waiting.gate === "qa";
    const notAsked = asksNothing.find((item) => isIt(item) && (item.gate === "qa") === isForQa);
    const inReview = isForQa ? undefined : asks.find((item) => item.group === "3d" && item.gate !== "qa" && isIt(item));
    const others = isForQa ? [] : decidedToo(inReview ?? notAsked ?? {}).map(withItsFiles(store, manifest));
    const checksBefore = inReview ? checksOfTheStepsBetween(versions, waiting) : [];
    const gates = runs
      .flatMap(({ steps }) => steps)
      .filter(({ kind, round, stage }) => kind === "gate" && round !== undefined && isIt({ round, stage }));
    const hasAGateOfItsOwn = gates.some(({ gate }) => gate !== "qa");
    for (const step of gates) {
      if ((step.gate === "qa") !== isForQa && (isForQa || hasAGateOfItsOwn)) continue;
      if (!isForQa && (step.gate !== "owner" || step.state === "done")) Object.assign(step, ASKS_A_PERSON);
      if (!isForQa && asks.some((item) => item.asKept && isIt(item))) step.askedAsKept = true;
      if (others.length) step.decidesToo = others;
      step.checks = [...checksBefore, ...step.checks];
      if (inReview?.picture?.void) step.detail = `${step.detail}; its picture: ${inReview.picture.void}`;
      if (!notAsked) continue;
      const { version, by, why, next, because } = notAsked;
      step.notAsked = { version, by, why, ...(next ? { next } : {}), ...(because ? { because } : {}) };
      const reason = why === "file missing" ? `${why}: ${notFoundIn(store)}` : why;
      step.detail = step.detail.replace(GATE_WAITS[step.gate ?? "owner"], reason);
    }
    if (notAsked && isNotContinued(notAsked)) sayWhyTheNextStepsWait(runs, waiting, manifest);
  }
}

function sayWhatOnlyItsChecksDecided({ runs }: AssetSteps, models: StepOfRound[]) {
  for (const step of runs.flatMap(({ steps }) => steps))
    if (step.kind === "gate" && models.some(({ round, stage }) => step.round === round && step.stage === stage))
      step.detail = "not asked: checks only";
}

type Asked = { onlyWhatWasMade?: boolean; byItsRunner?: boolean };

export const stepsReport = (store: string, now = Date.now(), live: LiveSources = {}, asked: Asked = {}): StepsReport =>
  keepingHashesOfUnchangedFiles(() => readingManifestsOnce(() => readSteps(store, now, live, asked)));

function readSteps(
  store: string,
  now: number,
  live: LiveSources,
  { onlyWhatWasMade = false, byItsRunner = false }: Asked,
): StepsReport {
  const rentals = rentalsReport(store, now);
  if (!existsSync(join(store, PIPELINE, "store.json")) && hasLiveAssets(store)) {
    const assets = liveSteps(store, live);
    return {
      store,
      runner: false,
      live: true,
      assets,
      rentals,
      made_again: Object.fromEntries(successorsOf({ assets }, store)),
    };
  }
  if (!existsSync(join(store, PIPELINE, "store.json")))
    return {
      store,
      runner: false,
      live: false,
      reason: `${store} is not a runner store: it holds no ${PIPELINE}/store.json`,
      assets: [],
      rentals,
      made_again: {},
    };
  const runnerWorked = runnerSeenSince(store);
  const entries = queueAsRun(store);
  const refusals = new Map(entries.map((entry) => [entry, entryProblems(store, entry.batch).join("; ")]));
  const readable = entries.filter((entry) => !entryProblems(store, entry.batch, { rentalGate: false }).length);
  const manifests = loadManifests(store, readable);
  const reviews = readReviews(store);
  const { decisions } = applyReviews(store, manifests, reviews);
  const allPlans = new Map(readable.map((entry) => [entry, planBatch(store, entry.batch, manifests, decisions)]));
  const plansByEntry = new Map(entries.map((entry) => [entry, refusals.get(entry) ? [] : (allPlans.get(entry) ?? [])]));
  const events = readEvents(store);
  const context: Context = {
    store,
    eventsOf: eventsByJob(events),
    reviews,
    findings: onlyWhatWasMade ? [] : readFindings(store).findings,
    asksRedo: ({ batch, asset, stage }) =>
      Object.values(manifests.get(asset)?.rounds ?? {}).some(({ stages }) => {
        const record = own(stages, stage);
        const decision = record?.run?.batch === batch.name ? decisions.get(record) : undefined;
        return decision?.state === "redo" && !decision.answeredBy;
      }),
    notes: new Map([...decisions].map(([record, decision]) => [record, decision.note])),
    rentals: rentals.instances,
    alive: { runnerWorks: !byItsRunner && runnerWorked(), machines: rentals.instances, now },
    ahead: queuePositions(entries, plansByEntry),
  };
  const plannedFor = (asset: string) =>
    entries.map((entry) => ({
      ...entry,
      plans: (plansByEntry.get(entry) ?? []).filter((plan) => plan.asset === asset),
    }));
  const titles = batchTitles(entries);
  const assets = new Map<string, AssetSteps>();
  const everyRun = new Map<string, Run[]>();
  for (const entry of entries) {
    const { batch } = entry;
    const refusal = refusals.get(entry);
    const plans = allPlans.get(entry) ?? [];
    for (const spec of batch.assets) {
      const mine = plans.filter((plan) => plan.asset === spec.id);
      const steps = batch.stages.flatMap((definition) => {
        const plan = mine.find((candidate) => candidate.stage === definition.stage);
        return plan
          ? [
              {
                ...withPlacement(
                  stageStep(plan, mine, definition.worker, context),
                  definition.placement,
                  rentalOf(context.rentals, batch.name, definition.stage),
                ),
                ...(definition.label ? { label: definition.label } : {}),
                needs: definition.needs,
                ...slotsOf(batch, definition),
              },
              gateStep(plan, definition.gate, context),
            ]
          : [];
      });
      const asset = assets.get(spec.id) ?? { id: spec.id, kind: spec.kind, runs: [] };
      const run: Run = {
        batch: batch.name,
        title: titles.get(batch.name) ?? batch.name,
        state: refusal ? "refused" : entry.state,
        round: batch.round,
        ...(entry.state === "stopped" && entry.stop ? { stop: entry.stop.reason } : {}),
        ...(batch.stop_after === undefined ? {} : { stopAfter: batch.stop_after }),
        batch_cost: rentals.instances
          .filter((instance) => instance.batch === batch.name)
          .reduce((sum, instance) => sum + instance.cost, 0),
        steps,
      };
      everyRun.set(spec.id, [...(everyRun.get(spec.id) ?? []), run]);
      const { stop: _stop, ...unlessRefused } = run;
      asset.runs.push(refusal ? { ...unlessRefused, refusal, steps: [] } : run);
      assets.set(spec.id, asset);
    }
  }
  const shownAssets = new Set(
    entries.flatMap((entry) => (refusals.get(entry) ? [] : entry.batch.assets.map(({ id }) => id))),
  );
  for (const asset of onlyWhatWasMade ? [] : assets.values()) {
    const manifest = shownAssets.has(asset.id) ? manifests.get(asset.id) : undefined;
    if (manifest) {
      const planned = plannedFor(asset.id);
      markWhatReviewAsks(
        store,
        asset,
        manifest,
        undecidedIn(store, manifest, planned, decisions),
        keptVersion(store, asset.id)?.version,
      );
      sayWhatOnlyItsChecksDecided(asset, modelsOnlyChecked(manifest, planned));
    }
    const previews = previewRoundsOf(asset.id, manifest);
    if (previews.length) asset.previews = previews;
    const picks = picksOf(asset.id, reviews, manifest);
    if (picks.length) asset.picks = picks;
  }
  const over = new Set(
    entries.filter(({ state }) => ["done", "stopped"].includes(state)).map(({ batch }) => batch.name),
  );
  const waits = readWaits(store).filter((wait) => !over.has(wait.batch));
  const gateOf = gatesOf(entries.map(({ batch }) => ({ batch, plans: [] })));
  const released = releasedBatches(events);
  const planAt = new Map(
    [...allPlans.values()].flat().map((plan) => [JSON.stringify([plan.batch.name, plan.asset, plan.stage]), plan]),
  );
  const tries = lastTries(events);
  const refusedAMachine = stepsRefusedAMachine(events);
  const queuedAt = new Map(entries.map(({ batch, added_at }) => [batch.name, added_at]));
  const plansOfEach = Map.groupBy([...allPlans.values()].flat(), ({ batch, asset }) =>
    JSON.stringify([batch.name, asset]),
  );
  const starts = new Map([...plansOfEach].map(([key, plans]) => [key, stepsARunWouldStart(plans)]));
  const found = judgeBatches({ assets: [...everyRun].map(([id, runs]) => ({ id, runs })) }, store, {
    picturesOf: (asset) => {
      const manifest = manifests.get(asset);
      if (!manifest) return NO_PICTURES;
      try {
        return picturesOfAsset(manifest, gateOf, keptVersion(store, asset)?.version);
      } catch {
        return NO_PICTURES;
      }
    },
    wasReleased: (batch) => released.has(batch),
    wouldStart: (batch, asset, stage) => starts.get(JSON.stringify([batch, asset]))?.has(stage) ?? false,
    wasRefusedAMachine: (batch, stage) => refusedAMachine.has(JSON.stringify([batch, stage])),
    queuedAt: (batch) => queuedAt.get(batch),
    lastTryOf: (...step) => tries.get(JSON.stringify(step)),
    hasAResultToCollect: (...step) => {
      const plan = planAt.get(JSON.stringify(step));
      return plan?.kind === "runnable" && holdsAGoodResult(join(jobsFolder(store), plan.key));
    },
  });
  const made_again = Object.fromEntries(found.successors);
  const maybe_made = maybeMadeOf(found, (...step) => planAt.get(JSON.stringify(step)));
  return { store, runner: true, live: false, assets: [...assets.values()], rentals, waits, made_again, maybe_made };
}
