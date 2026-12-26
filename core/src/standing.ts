import { alsoDecides } from "./review-asks.ts";
import { NAME } from "./compat.ts";
import { PREVIEW_STAGE } from "./designs.ts";
import type { RentalWait } from "./rental/schema.ts";
import type { RentalsReport } from "./rentals-report.ts";
import { typeOfStage } from "./result-type.ts";
import { batchesOnHold, HELD_FOR_RELEASE } from "./runner/hold.ts";
import { isNotContinued } from "./review-asks.ts";
import type { AssetSteps, Run, Step } from "./steps.ts";
import { waitsInReview } from "./undecided.ts";
import type { Successor } from "./replaced-batches.ts";
import type { NodeState } from "./workflow-graph.ts";

export type Standing =
  | "on hold"
  | "ready to start"
  | "waiting for you"
  | "waiting for a machine"
  | "running"
  | "refused"
  | "stopped"
  | "failed"
  | "done";

export type StageCounts = { done: number; failed: number; total: number };

export function rentedStepsLeft(report: { assets: { runs: Run[] }[] }, batch: string): string[] {
  const steps = report.assets.flatMap(({ runs }) =>
    runs.filter((run) => run.batch === batch).flatMap((run) => run.steps),
  );
  const left = steps.filter(
    ({ kind, state, placement }) => kind === "stage" && state !== "done" && placement === "rented",
  );
  return [...new Set(left.map(({ stage }) => stage))];
}

export type BatchStanding = {
  name: string;
  title?: string;
  standing: Standing;
  stages: StageCounts;
  approval?: "none asked";
  reason?: string;
  next?: string;
  redone_by?: string[];
  maybe_by?: string[];
  maybe_made?: string[];
};

export type NextStep =
  "release" | "start" | "stop waiting" | "review" | "limits" | "keys" | "rental settings" | "rerun" | "machine";
export type BatchRow = BatchStanding & {
  step?: NextStep;
  later?: string;
  cut_short?: string;
  refusal?: RefusedStart;
  failedCheck?: { asset: string; stage: string; count: number };
};

export type Waiting = {
  for: "you" | "QA";
  what: string;
  batch?: string;
  asset?: string;
  stage?: string;
  round?: string;
  next: string;
};

type ReportStep = Step & { chip: NodeState };
type ReportRun = Omit<Run, "steps"> & { steps: ReportStep[] };
export type StandingReport = {
  assets: (Pick<AssetSteps, "id"> & { runs: ReportRun[] })[];
  rentals: RentalsReport;
  waits?: RentalWait[];
};
type RunIn<Report extends StandingReport> = Report["assets"][number]["runs"][number];
export type PlacedIn<Report extends StandingReport> = {
  asset: string;
  run: RunIn<Report>;
  step: RunIn<Report>["steps"][number];
};
type Placed = PlacedIn<StandingReport>;

const NEXT_RUN = "Start it once the run that works now ends.";
const BEHIND_A_RUN = "another run is working: start it when that run ends";
const IN_THIS_RUN_OR_THE_NEXT = "A run is working. If that run does not take it, start it once that run ends.";
const QUEUED_BESIDE_A_RUN = "another run is working: if that run does not take it, start it once that run ends";

export const startOf = (batch: string) => `${NAME} batch run ${batch}`;
const resumeOf = (batch: string) => `${NAME} batch resume ${batch}`;

function latestOfEachStep<Report extends StandingReport>(asset: Report["assets"][number]): PlacedIn<Report>[] {
  const latest = new Map<string, PlacedIn<Report>>();
  for (const run of asset.runs)
    for (const step of run.steps)
      if (latest.get(step.id)?.step.state !== "running") latest.set(step.id, { asset: asset.id, run, step });
  return [...latest.values()];
}

const stageRowOf = (rows: Placed[], gate: Placed) =>
  rows.find(({ asset, step }) => asset === gate.asset && step.kind === "stage" && step.stage === gate.step.stage);

export const isFailedCheck = (rows: Placed[], row: Placed) =>
  row.step.kind === "gate" && row.step.state === "failed" && stageRowOf(rows, row)?.step.state === "done";

export const isFailed = (rows: Placed[], row: Placed) =>
  (row.step.kind === "stage" && row.step.state === "failed") || isFailedCheck(rows, row);

const decider = ({ gate }: ReportStep) => (gate === "qa" ? ("QA" as const) : ("you" as const));

function decisionOf({ asset, run, step }: Placed): Waiting {
  const { stage } = step;
  const round = step.round ?? run.round;
  const about = { for: decider(step), batch: run.batch, asset, round, stage };
  if (stage === PREVIEW_STAGE)
    return { ...about, what: "pick a design", next: `${NAME} gate pick ${asset} ${round} DESIGN` };
  if (step.gate === "qa")
    return { ...about, what: "pass or fail QA", next: `${NAME} review pass ${asset} ${round} ${stage}` };
  const what = ["approve or redo", ...(step.decidesToo ?? []).map((each) => `approving ${alsoDecides(each)}`)].join(
    ", ",
  );
  return { ...about, what, next: `${NAME} review approve ${asset} ${round} ${stage}` };
}

export type RefusalCause = "stopped" | "limit" | "batch limit" | "agent cap" | "no stock" | "key" | "other";
export type RefusedStart = {
  cause: RefusalCause;
  gpu_type: string;
  others: number;
  attempts: number;
  at: string;
  said: string;
  cost?: number;
  mayBeUp?: true;
};

const CAUSES: [RefusalCause, RegExp][] = [
  ["other", /may still be billed/],
  ["stopped", /the wait was stopped|the runner was stopped/],
  ["agent cap", /may not rent this/],
  ["no stock", /no longer any instances available|does not have the resources|none was free/],
  ["limit", /ceiling/],
  ["key", /answered 40[13]\b|\bkey\b|secret/i],
  ["batch limit", /the limit of batch|the batch allows/],
];

export const causeOf = (said: string): RefusalCause => CAUSES.find(([, words]) => words.test(said))?.[0] ?? "other";

type Machine = RentalsReport["instances"][number];

function machineLeft(machines: Machine[], instance: string | undefined, said: string): Partial<RefusedStart> {
  const isUp = ({ name, state }: Machine) => state !== "deleted" && (name === instance || said.includes(name));
  if (machines.some(isUp)) return { mayBeUp: true };
  const cost = machines.find(({ name }) => name === instance)?.cost ?? 0;
  return cost > 0 ? { cost } : {};
}

const refusedStart = (
  { gpu_type, fallback_gpus = [], attempts, last_at, instance }: RentalWait,
  said: string,
  machines: Machine[],
): RefusedStart => ({
  cause: causeOf(said),
  gpu_type,
  others: fallback_gpus.length,
  attempts,
  at: last_at,
  said,
  ...machineLeft(machines, instance, said),
});

function stageCounts(rows: Placed[], batch: Placed[]): StageCounts {
  const stages = batch.filter(({ step }) => step.kind === "stage");
  const failedChecks = batch.filter((row) => isFailedCheck(rows, row)).length;
  return {
    done: stages.filter(({ step }) => step.state === "done").length - failedChecks,
    failed: stages.filter(({ step }) => step.state === "failed").length + failedChecks,
    total: stages.length,
  };
}

type Stand = Omit<BatchRow, "name" | "stages" | "approval">;
type Seen = {
  rows: Placed[];
  waiting: Waiting[];
  waits: RentalWait[];
  machines: Machine[];
  held: Set<string>;
  runnerWorks: boolean;
};

const RUNNER_ENDED = /^the runner ended/;

const startNow = (name: string, runnerWorks: boolean): Omit<Stand, "standing"> =>
  runnerWorks ? { reason: BEHIND_A_RUN, later: NEXT_RUN } : { next: startOf(name), step: "start" };

const queued = (name: string, runnerWorks: boolean): Stand => ({
  standing: "ready to start",
  ...(runnerWorks ? { reason: QUEUED_BESIDE_A_RUN, later: IN_THIS_RUN_OR_THE_NEXT } : startNow(name, false)),
});

function settingFor(refusal: RefusedStart): Omit<Stand, "standing"> {
  if (refusal.mayBeUp) return { refusal, step: "machine" };
  if (refusal.cause === "limit") return { refusal, step: "limits" };
  if (refusal.cause === "key") return { refusal, step: "keys" };
  if (refusal.cause === "agent cap") return { refusal };
  return refusal.said.includes("rentals.") ? { refusal, step: "rental settings" } : { refusal };
}

function releaseNow(run: ReportRun, batch: Placed[], runnerWorks: boolean): Omit<Stand, "standing"> {
  const waitsForTheRun = runnerWorks && (run.state !== "stopped" || batch.some(({ step }) => step.state === "stopped"));
  return waitsForTheRun ? { later: "You can release it once the run that works now ends." } : { step: "release" };
}

function failedStand(name: string, rows: Placed[], failed: Placed[], runnerWorks: boolean): Stand {
  const checks = failed.filter((row) => isFailedCheck(rows, row));
  const [check] = checks;
  const failedCheck = check
    ? { failedCheck: { asset: check.asset, stage: check.step.stage, count: checks.length } }
    : {};
  if (checks.length === failed.length) return { standing: "failed", step: "rerun", ...failedCheck };
  const { step, later } = startNow(name, runnerWorks);
  return { standing: "failed", ...failedCheck, ...(step ? { step } : {}), ...(later ? { later } : {}) };
}

function machineStand(name: string, wait: RentalWait, { machines, runnerWorks }: Seen): Stand {
  const start = startNow(name, runnerWorks);
  const why = [wait.ended, start.reason].filter(Boolean).join("; ");
  if (wait.ended !== undefined)
    return RUNNER_ENDED.test(wait.ended)
      ? { ...queued(name, runnerWorks), reason: why }
      : { ...start, standing: "refused", reason: why, ...settingFor(refusedStart(wait, wait.ended, machines)) };
  const asked = `asked ${wait.attempts} ${wait.attempts === 1 ? "time" : "times"} for a ${wait.gpu_type} since ${wait.since}`;
  return {
    standing: "waiting for a machine",
    step: "stop waiting",
    reason: `${asked}${wait.until ? `, until ${wait.until}` : ""}; nothing is charged while it waits`,
  };
}

function standOf(name: string, run: ReportRun, batch: Placed[], seen: Seen): Stand {
  const { rows, waiting, waits, machines, held, runnerWorks } = seen;
  const chips = batch.map(({ step }) => step.chip);
  if (held.has(name))
    return {
      standing: "on hold",
      reason: [HELD_FOR_RELEASE, run.refusal].filter(Boolean).join("; "),
      next: resumeOf(name),
      ...releaseNow(run, batch, runnerWorks),
    };
  if (run.refusal)
    return {
      standing: "refused",
      reason: run.refusal,
      ...(run.refusal.includes("rentals.") ? { step: "rental settings" as const } : {}),
    };
  if (run.stop)
    return {
      standing: run.stop.startsWith("stopped after") ? "on hold" : "stopped",
      reason: run.stop,
      next: resumeOf(name),
      ...releaseNow(run, batch, runnerWorks),
    };
  const ofBatch = waits.filter((each) => each.batch === name);
  const wait = ofBatch.find((each) => each.ended === undefined) ?? ofBatch[0];
  if (wait) return machineStand(name, wait, seen);
  const machine = machines.find((each) => each.batch === name && each.state === "starting");
  if (machine && runnerWorks) return { standing: "running", reason: `its rented ${machine.gpu_type} is starting` };
  if (chips.includes("running"))
    return runnerWorks
      ? { standing: "running" }
      : { standing: "ready to start", reason: "its runner ended while it ran", next: startOf(name), step: "start" };
  const cutShort = batch.find(({ step }) => step.cut_short)?.step.cut_short;
  if (cutShort) {
    const start = startNow(name, runnerWorks);
    const reason = [cutShort, start.reason].filter(Boolean).join("; ");
    return { ...start, standing: "ready to start", next: startOf(name), reason, cut_short: cutShort };
  }
  const failed = batch.filter((row) => isFailed(rows, row));
  if (failed.length) return failedStand(name, rows, failed, runnerWorks);
  const decisions = waiting.filter((each) => each.batch === name);
  if (decisions.some((each) => each.for === "you")) return { standing: "waiting for you", step: "review" };
  const [forQa] = decisions;
  if (forQa) return { standing: "on hold", reason: "waits for a QA review", next: forQa.next };
  if (batch.some(({ step }) => step.kind === "stage" && step.chip === "queued")) return queued(name, runnerWorks);
  const notContinued = batch.filter(({ step }) => step.notAsked && isNotContinued(step.notAsked));
  const first = notContinued[0]?.step.notAsked;
  if (first) {
    const assets = [...new Set(notContinued.map(({ asset }) => asset))];
    const which = assets.length > 1 ? `: ${assets.join(", ")}` : "";
    return {
      standing: "on hold",
      reason: [`${first.why}${which}`, first.because].filter(Boolean).join("; "),
      ...(first.next ? { next: first.next } : {}),
    };
  }
  const heldBack = batch.filter(({ step }) => step.chip === "blocked" || step.chip === "waiting-for-you");
  const [blocked] = heldBack;
  if (blocked && heldBack.some(({ step }) => !step.notAsked))
    return {
      standing: "on hold",
      reason: blocked.step.detail,
      ...(run.stopAfter ? { next: resumeOf(name), ...releaseNow(run, batch, runnerWorks) } : {}),
    };
  return { standing: "done" };
}

const STARTED_ALL_THE_SAME: Standing[] = ["running", "waiting for a machine"];
const NOTHING_LEFT_TO: NextStep[] = ["start", "rerun", "release"];

function withoutAStart(name: string, stand: Stand, { redone_by, replaced_by, maybe_by }: Successor = {}): Stand {
  if ((!redone_by && !replaced_by && !maybe_by) || STARTED_ALL_THE_SAME.includes(stand.standing)) return stand;
  const { next, step, later: _later, ...rest } = stand;
  return {
    ...rest,
    ...(next === undefined || next === startOf(name) || next === resumeOf(name) ? {} : { next }),
    ...(step === undefined || NOTHING_LEFT_TO.includes(step) ? {} : { step }),
    ...(redone_by ? { redone_by } : {}),
    ...(maybe_by ? { maybe_by } : {}),
  };
}

const STANDING_ORDER: Standing[] = [
  "running",
  "failed",
  "refused",
  "waiting for a machine",
  "waiting for you",
  "ready to start",
  "on hold",
  "stopped",
  "done",
];

export const rowsOf = <Report extends StandingReport>(report: Report): PlacedIn<Report>[] =>
  report.assets.flatMap((asset) => latestOfEachStep<Report>(asset));

export const decisionsIn = (rows: Placed[]): Waiting[] =>
  rows.filter(({ run, step }) => waitsInReview(run, step)).map(decisionOf);

export function decisionsInEveryRun(report: StandingReport): Waiting[] {
  const waiting = report.assets.flatMap(({ id, runs }) =>
    runs.flatMap((run) =>
      run.steps
        .filter((step) => waitsInReview(run, step))
        .map((step) => ({ type: typeOfStage(run.steps, step.stage), decision: decisionOf({ asset: id, run, step }) })),
    ),
  );
  const eachStepOnce = new Map(
    waiting.map((each) => [`${each.decision.asset}|${each.decision.round}|${each.decision.stage}`, each]),
  );
  const byQuestion = Map.groupBy(
    eachStepOnce.values(),
    ({ type, decision }) => `${decision.for}|${decision.asset}|${type}`,
  );
  return [...byQuestion.values()].flatMap(([first]) => (first ? [first.decision] : []));
}

export const heldIn = (report: object, store: string): Set<string> =>
  "reason" in report ? new Set() : batchesOnHold(store);

const asksNoApproval = (steps: ReportStep[]) => steps.length > 0 && steps.every((step) => step.gate !== "owner");

export const firstToRead = (a: Pick<BatchRow, "standing">, b: Pick<BatchRow, "standing">) =>
  STANDING_ORDER.indexOf(a.standing) - STANDING_ORDER.indexOf(b.standing);

export function everyBatch(
  report: StandingReport,
  runnerWorks: boolean,
  held: Set<string>,
  successors: ReadonlyMap<string, Successor> = new Map(),
): BatchRow[] {
  const rows = rowsOf(report);
  const waiting = decisionsIn(rows);
  const waits = report.waits ?? [];
  const allRuns = report.assets.flatMap((asset) => asset.runs);
  const runs = new Map(allRuns.map((run) => [run.batch, run]));
  const runsOf = Map.groupBy(allRuns, (run) => run.batch);
  const rowsIn = Map.groupBy(rows, ({ run }) => run.batch);
  return [...runs]
    .map(([name, run]): BatchRow => {
      const batch = rowsIn.get(name) ?? [];
      return {
        name,
        ...(run.title === undefined ? {} : { title: run.title }),
        stages: stageCounts(rows, batch),
        ...(asksNoApproval((runsOf.get(name) ?? []).flatMap((each) => each.steps)) ? { approval: "none asked" } : {}),
        ...withoutAStart(
          name,
          standOf(name, run, batch, { rows, waiting, waits, machines: report.rentals.instances, held, runnerWorks }),
          successors.get(name),
        ),
      };
    })
    .sort(firstToRead);
}

export const batchStandings = (
  report: StandingReport,
  runnerWorks: boolean,
  held: Set<string>,
  successors: ReadonlyMap<string, Successor>,
): BatchRow[] =>
  everyBatch(report, runnerWorks, held, successors).filter(
    ({ name, standing, stages }) =>
      standing !== "done" && (standing === "refused" || held.has(name) || stages.total > 0),
  );
