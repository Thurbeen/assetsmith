import type { TitleOf } from "../../core/src/runner/titles.ts";
import { envVar } from "../../core/src/compat.ts";
import { ContractError } from "../../core/src/contract.ts";
import { machineRefusal, usd } from "../../core/src/estimate.ts";
import { overCeiling } from "../../core/src/rental/budget.ts";
import {
  type AskedAgain,
  dryRun,
  madeOnceMore,
  type PlannedRental,
  whatTheRunMayAdd,
} from "../../core/src/rental/dry-run.ts";
import {
  allLeftOut,
  type LeftOut,
  leftOutOf,
  type MadeAgain,
  NOTHING_MADE_AGAIN,
  refusalOf,
  laterWork,
  maybeMadeLines,
} from "../../core/src/made-again.ts";
import { canStart, isStopped, placementOf, plansOf, whereItRuns, willRun } from "../../core/src/ready-batches.ts";
import { agentCapOf } from "../../core/src/rental/settings.ts";
import { rentalsReport } from "../../core/src/rentals-report.ts";
import { GPU_LOCK_NAME, isHeld, runnerLockName } from "../../core/src/runner/lock.ts";
import { entryProblems, type StagePlan } from "../../core/src/runner/plan.ts";
import { assertRunnerStore, Refusal } from "../../core/src/runner/queue.ts";
import { DEFAULT_VARIANT } from "../../core/src/runner/runner.ts";
import type { Batch, QueueEntry } from "../../core/src/runner/schema.ts";
import { queueAsRun } from "../../core/src/runner/stage-settings.ts";
import { ALL_LOCAL, isAskedFor, type WhichBatches } from "../../core/src/runner/which-batches.ts";
import type { Scope } from "./api.ts";
import { machinePlan, type Spending, spendingOf } from "./machine-plan.ts";
import type { PlannedStage } from "./runs.ts";
import { commandIn, storeOf } from "./scope.ts";

type StageToStart = PlannedStage & { batch: string };

export type DryRunReport = {
  dry_run: true;
  batch: string | null;
  jobs: number;
  stages: StageToStart[];
  rentals: PlannedRental[];
  made_again: LeftOut[];
  maybe_made: string[];
  will_rent: PlannedRental[];
  not_for_an_agent: string[];
  unpriced: string[];
  projected_cost: number;
  spent: number;
  ceiling: number | null;
  agent_cap: number;
  rentals_on: boolean;
  problems: string[];
  would_refuse: string | null;
};

type Labels = Record<string, string>;
type BatchPlan = {
  stages: StageToStart[];
  rentals: PlannedRental[];
  fitting: PlannedRental[];
  problems: string[];
  overAgentCap: string[];
  unpriced: string[];
  usesTheGpu: boolean;
};

function needsThisGpu({ batch, stage, asset }: StagePlan): boolean {
  const definition = batch.stages.find((each) => each.stage === stage);
  const ofAsset = batch.assets.find(({ id }) => id === asset)?.params[stage];
  const variant = String(ofAsset?.["variant"] ?? definition?.params["variant"] ?? DEFAULT_VARIANT);
  const usesVram = (batch.workers[definition?.worker ?? ""]?.variants[variant]?.min_vram_mib ?? 0) > 0;
  return usesVram && ["local", "auto"].includes(placementOf(batch, stage));
}

function stagesToStart(batch: Batch, plans: StagePlan[], labels: Labels): StageToStart[] {
  const runnable = plans.filter(canStart);
  return batch.stages.flatMap(({ stage }) => {
    const assets = [...new Set(runnable.filter((plan) => plan.stage === stage).map((plan) => plan.asset))];
    if (assets.length === 0) return [];
    return [{ batch: batch.name, stage, label: labels[stage] ?? stage, assets, where: whereItRuns(batch, stage) }];
  });
}

function rentalsOf(
  store: string,
  name: string,
  notQueuedYet: QueueEntry[],
): { rentals: PlannedRental[]; unpriced?: string } {
  try {
    return { rentals: dryRun(store, name, notQueuedYet, { madeAgain: NOTHING_MADE_AGAIN }).report.rentals };
  } catch (error) {
    if (!(error instanceof Refusal || error instanceof ContractError)) throw error;
    return { rentals: [], unpriced: error.message };
  }
}

function planOf(
  store: string,
  spending: Spending,
  entry: QueueEntry,
  labels: Labels,
  notQueuedYet: QueueEntry[],
): BatchPlan {
  const { batch } = entry;
  const refusals = entryProblems(store, batch);
  const { rentals: wholeRentals, unpriced } = rentalsOf(store, batch.name, notQueuedYet);
  if (refusals.length)
    return {
      stages: [],
      rentals: wholeRentals,
      fitting: [],
      problems: [`batch ${batch.name} is refused: ${refusals.join("; ")}`],
      overAgentCap: [],
      unpriced: [],
      usesTheGpu: false,
    };
  const plans = plansOf(store, entry, queueAsRun(store, notQueuedYet));
  const leftOut = entry.state === "stopped" ? [] : plans.filter(isStopped);
  const machines = wholeRentals.flatMap((rental) => machinePlan(spending, batch, leftOut, rental));
  const refused = machines.filter(({ refusal }) => refusal !== undefined);
  const starts = stagesToStart(batch, plans, labels).filter(
    ({ stage }) => !refused.some(({ rental }) => rental.stages.includes(stage)),
  );
  const fitting = machines.filter(({ refusal }) => refusal === undefined).map(({ rental }) => rental);
  return {
    stages: starts,
    rentals: machines.map(({ rental }) => rental),
    fitting,
    problems: [
      ...refused.map(
        ({ rental, refusal }) => `batch ${batch.name} rents no machine for ${rental.stages.join(", ")}: ${refusal}`,
      ),
    ],
    overAgentCap: fitting.flatMap((rental) => machineRefusal(store, rental, rental.projected_cost) ?? []),
    unpriced: unpriced ? [`the cost of batch ${batch.name} is not known, so no limit was checked: ${unpriced}`] : [],
    usesTheGpu: plans.some((plan) => willRun(plan) && needsThisGpu(plan)),
  };
}

function entriesOf(
  scope: Scope,
  store: string,
  only: WhichBatches | undefined,
  notQueuedYet: QueueEntry[],
  madeAgain: MadeAgain,
): QueueEntry[] {
  const entries = queueAsRun(store, notQueuedYet);
  if (typeof only !== "string")
    return entries.filter(
      ({ state, batch }) => state !== "stopped" && !madeAgain.has(batch.name) && (!only || isAskedFor(batch, only)),
    );
  const named = entries.filter(({ batch }) => batch.name === only);
  if (named.length === 0)
    throw new Refusal(`no batch named ${only} is in the queue: ${commandIn(scope, "batch list")} shows the batches`);
  return named;
}

const stoppedText = (scope: Scope, { batch: { name }, stop }: QueueEntry) =>
  `batch ${name} is stopped (${stop?.reason ?? "by a person"}): ${commandIn(scope, `batch resume ${name}`)} releases it`;

const GPU_IS_HELD = "another program holds this machine's GPU: a job that needs it waits until it is free";
const KEPT_MEANWHILE = "; a rented machine that is kept between jobs is billed while the run waits";
const RUNNER_WORKS = "another runner is working on this store: wait for it to end";

const sumOf = (rentals: PlannedRental[]) => rentals.reduce((sum, rental) => sum + rental.projected_cost, 0);

const nothingStarts = (only: WhichBatches | undefined): string => {
  if (only === undefined) return "no job in the queue can start now";
  return only === ALL_LOCAL
    ? "no job that runs on this computer can start now"
    : `no job of batch ${only} can start now`;
};

export function dryRunOf(
  scope: Scope,
  only?: WhichBatches,
  notQueuedYet: QueueEntry[] = [],
  { again = false, madeAgain }: AskedAgain = {},
): DryRunReport {
  const store = storeOf(scope);
  assertRunnerStore(store);
  const { madeAgain: successors, maybeMade } = madeAgain ? { madeAgain, maybeMade: {} } : laterWork(store);
  const entries = entriesOf(scope, store, only, notQueuedYet, successors);
  const named = typeof only === "string" ? leftOutOf(successors, only) : undefined;
  const leftOut = typeof only === "string" ? (named ? [named] : []) : allLeftOut(successors, queueAsRun(store));
  const refusedAgain = named && !again ? refusalOf(named) : undefined;
  const spending = spendingOf(store);
  const plans = entries.map((entry) => planOf(store, spending, entry, scope.config.steps.labels, notQueuedYet));
  const stopped = entries.filter(({ state }) => state === "stopped").map((entry) => stoppedText(scope, entry));
  const stages = stopped.length || refusedAgain ? [] : plans.flatMap((plan) => plan.stages);
  const rentals = plans.flatMap((plan) => plan.rentals);
  const projected = sumOf(rentals);
  const spentSoFar = spending.spentOn();
  const { ceiling, enabled } = rentalsReport(store);
  const machinesThatFit = plans.flatMap((plan) => plan.fitting);
  const fitting = sumOf(machinesThatFit);
  const overTogether =
    enabled &&
    ceiling !== null &&
    machinesThatFit.length > 1 &&
    overCeiling({ ceiling, spent: spentSoFar, projected: fitting }) !== undefined;
  const gpuIsHeld = plans.some((plan) => plan.usesTheGpu) && isHeld(envVar(process.env, "GPU_LOCK") || GPU_LOCK_NAME);
  const keepsMachines = machinesThatFit.length > 0 && (spending.settings?.idleWindowSeconds ?? 0) > 0;
  const unpriced = plans.flatMap((plan) => plan.unpriced);
  const notForAnAgent = plans.flatMap((plan) => plan.overAgentCap);
  const refusedOrOver = plans.flatMap((plan) => plan.problems);
  const maybe = maybeMadeLines(
    maybeMade,
    entries.map(({ batch }) => batch.name),
  );
  const problems = [
    ...maybe,
    ...(named
      ? again
        ? [madeOnceMore(named, projected)]
        : []
      : leftOut.map(({ batch, reason }) => `batch ${batch} is left out: ${reason}`)),
    ...refusedOrOver,
    ...notForAnAgent,
    ...unpriced,
    ...(overTogether
      ? [
          `the machines that fit one by one project ${usd(fitting)} together, with ${usd(spentSoFar)} spent of a ceiling of ${usd(ceiling)}: the later ones may be refused`,
        ]
      : []),
    ...machinesThatFit.flatMap(whatTheRunMayAdd),
    ...(gpuIsHeld ? [`${GPU_IS_HELD}${keepsMachines ? KEPT_MEANWHILE : ""}`] : []),
  ];
  const idle = stages.length
    ? null
    : (refusedAgain ?? stopped[0] ?? refusedOrOver[0] ?? unpriced[0] ?? nothingStarts(only));
  return {
    dry_run: true,
    batch: typeof only === "string" ? only : null,
    jobs: stages.reduce((sum, { assets }) => sum + assets.length, 0),
    stages,
    rentals,
    made_again: leftOut,
    maybe_made: maybe,
    will_rent: machinesThatFit,
    not_for_an_agent: notForAnAgent,
    unpriced,
    projected_cost: projected,
    spent: spentSoFar,
    ceiling,
    agent_cap: agentCapOf(store),
    rentals_on: enabled,
    problems,
    would_refuse: isHeld(runnerLockName(store)) ? RUNNER_WORKS : idle,
  };
}

const HEADING_WIDTH = 14;
const row = (heading: string, text: string) => `${heading.padEnd(HEADING_WIDTH)}${text}`;

const namesOf = ({ gpu_type, gpu_count, fallback_gpus = [] }: PlannedRental) =>
  `${gpu_count > 1 ? `${gpu_count} × ` : ""}${[gpu_type, ...fallback_gpus].join(" or ")}`;

const rentalRow = (rental: PlannedRental, titleOf: TitleOf) => {
  const { batch, jobs, stages, projected_cost, max_cost } = rental;
  const limit = max_cost === null ? "no batch limit" : `batch limit ${usd(max_cost)}`;
  return row(
    "would rent",
    `${namesOf(rental)} for ${titleOf(batch)}: ${jobs} jobs of ${stages.join(", ")}, about ${usd(projected_cost)}, ${limit}`,
  );
};

export function costLines(plan: DryRunReport, titleOf: TitleOf): string[] {
  return [
    ...plan.rentals.map((rental) => rentalRow(rental, titleOf)),
    row(
      "spend",
      `${usd(plan.spent)} spent, ${plan.ceiling === null ? "no ceiling" : `ceiling ${usd(plan.ceiling)}`}, agent cap ${usd(plan.agent_cap)} per machine, rentals ${plan.rentals_on ? "on" : "off"}`,
    ),
    ...(plan.would_refuse ? [row("would refuse", plan.would_refuse)] : []),
    ...plan.problems.filter((problem) => problem !== plan.would_refuse).map((problem) => row("problem", problem)),
  ];
}

export function dryRunLines(plan: DryRunReport, titleOf: TitleOf): string[] {
  return [
    ...plan.stages.map(({ label, assets, where }) => row("would start", `${label}: ${assets.join(", ")}, ${where}`)),
    ...costLines(plan, titleOf),
    "dry run: nothing was rented, started or written",
  ];
}
