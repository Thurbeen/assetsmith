import { withoutWhatNobodyContinued } from "./asked-steps.ts";
import { machineRefusal } from "./estimate.ts";
import { usd } from "./rental/budget.ts";
import { dryRun } from "./rental/dry-run.ts";
import { rentedGroupOf } from "./rental/provisioner.ts";
import type { RentalSpec } from "./rental/schema.ts";
import { ContractError } from "./contract.ts";
import {
  allLeftOut,
  type LeftOut,
  leftOutLine,
  type MadeAgain,
  NOTHING_MADE_AGAIN,
  workMadeAgain,
} from "./made-again.ts";
import { applyReviews, entryProblems, loadManifests, planBatch, readReviews, type StagePlan } from "./runner/plan.ts";
import { assertRunnerStore, Refusal, stagesHeldAfter } from "./runner/queue.ts";
import type { Batch, QueueEntry } from "./runner/schema.ts";
import { executorOf, queueAsRun } from "./runner/stage-settings.ts";
import { batchTitles } from "./runner/titles.ts";
import { rentsAMachine } from "./runner/which-batches.ts";

export const EXIT_LISTED = 4;

export type ReadyBatch = {
  batch: string;
  title: string;
  jobs: number;
  where: string[];
  rents: boolean;
  projected_cost: number | null;
  problem: string | null;
  command: string;
};

export type Listing = {
  started: false;
  ready: ReadyBatch[];
  made_again: LeftOut[];
  projected_cost: number;
  next: { one: string; all_local: string };
};

export type RunCommands = { named: (batch: string) => string; allLocal: string; heldToTheAgentCap: boolean };

const PLACES = {
  cpu: "on this machine's CPU",
  auto: "on this machine's GPU",
  local: "on this machine's GPU",
};

function typesOf(spec: RentalSpec | undefined): string {
  const others = spec?.fallback_gpus?.length ?? 0;
  return `${spec?.gpu_type ?? "GPU"}${others ? ` or one of ${others} other ${others === 1 ? "type" : "types"}` : ""}`;
}

export const placementOf = (batch: Batch, stage: string) =>
  executorOf(batch.stages.find((each) => each.stage === stage) as Batch["stages"][number]).place;

export function whereItRuns(batch: Batch, stage: string): string {
  const place = placementOf(batch, stage);
  return place === "rented" ? `on a rented ${typesOf(rentedGroupOf(batch, stage)?.spec)}` : PLACES[place];
}

export const isStopped = (plan: StagePlan) => plan.kind === "runnable" && plan.previous?.state === "stopped";

export const canStart = (plan: StagePlan) => plan.kind === "runnable" && !isStopped(plan);

export const willRun = (plan: StagePlan) => canStart(plan) || (plan.kind === "waiting" && !plan.blockedByFailure);

export function plansOf(store: string, entry: QueueEntry, entries = queueAsRun(store)): StagePlan[] {
  const manifests = loadManifests(store, [entry]);
  const { decisions } = applyReviews(store, manifests, readReviews(store));
  const held = stagesHeldAfter(entry.batch);
  const plans = planBatch(store, entry.batch, manifests, decisions).filter((plan) => !held.has(plan.stage));
  return withoutWhatNobodyContinued(store, plans, { entries, manifests, decisions });
}

function plansIfReadable(store: string, entry: QueueEntry, queue: QueueEntry[]): StagePlan[] | undefined {
  try {
    return plansOf(store, entry, queue);
  } catch (error) {
    if (!(error instanceof Refusal || error instanceof ContractError)) throw error;
    return undefined;
  }
}

function costOf(
  store: string,
  batch: Batch,
  heldToTheAgentCap: boolean,
): Pick<ReadyBatch, "projected_cost" | "problem"> {
  if (!rentsAMachine(batch)) return { projected_cost: 0, problem: null };
  try {
    const { rentals, projected_cost, would_refuse } = dryRun(store, batch.name, [], {
      madeAgain: NOTHING_MADE_AGAIN,
    }).report;
    const overTheCap = () => rentals.flatMap((rental) => machineRefusal(store, rental, rental.projected_cost) ?? [])[0];
    const problem = would_refuse ?? (heldToTheAgentCap ? overTheCap() : undefined);
    return { projected_cost, problem: problem ?? null };
  } catch (error) {
    if (!(error instanceof Refusal || error instanceof ContractError)) throw error;
    return { projected_cost: null, problem: error.message };
  }
}

function readyOrRefused(
  store: string,
  entry: QueueEntry,
  queue: QueueEntry[],
  heldToTheAgentCap: boolean,
): Omit<ReadyBatch, "title" | "command"> | undefined {
  const { batch } = entry;
  const row = { batch: batch.name, rents: rentsAMachine(batch) };
  const readable = plansIfReadable(store, entry, queue);
  const jobs = readable?.filter(canStart).length;
  if (jobs === 0) return undefined;
  const refusals = entryProblems(store, batch);
  if (refusals.length) return { ...row, jobs: 0, where: [], projected_cost: null, problem: refusals.join("; ") };
  const plans = readable ?? plansOf(store, entry, queue);
  const where = [...new Set(plans.filter(willRun).map(({ stage }) => whereItRuns(batch, stage)))];
  return { ...row, jobs: plans.filter(canStart).length, where, ...costOf(store, batch, heldToTheAgentCap) };
}

export function readyBatches(
  store: string,
  { named, heldToTheAgentCap }: RunCommands,
  madeAgain: MadeAgain = workMadeAgain(store),
): ReadyBatch[] {
  assertRunnerStore(store);
  const queue = queueAsRun(store);
  const titles = batchTitles(queue);
  return queue.flatMap((entry) => {
    const isLeftOut = entry.state === "stopped" || madeAgain.has(entry.batch.name);
    const ready = isLeftOut ? undefined : readyOrRefused(store, entry, queue, heldToTheAgentCap);
    if (!ready) return [];
    return [{ ...ready, title: titles.get(ready.batch) ?? ready.batch, command: named(ready.batch) }];
  });
}

export const leftOutOfAllLocal = (store: string, commands: RunCommands): ReadyBatch[] =>
  readyBatches(store, commands).filter(({ rents }) => rents);

export function listInsteadOfStarting(store: string, commands: RunCommands): Listing {
  const madeAgain = workMadeAgain(store);
  const ready = readyBatches(store, commands, madeAgain);
  return {
    started: false,
    ready,
    made_again: allLeftOut(madeAgain, queueAsRun(store)),
    projected_cost: ready.reduce((sum, { projected_cost }) => sum + (projected_cost ?? 0), 0),
    next: { one: commands.named("BATCH"), all_local: commands.allLocal },
  };
}

const jobsText = (jobs: number) => `${jobs} ${jobs === 1 ? "job" : "jobs"}`;

function costText({ rents, projected_cost, problem }: ReadyBatch): string {
  if (projected_cost === null) return `. Its cost is not known: ${problem}`;
  return `${rents ? `, about ${usd(projected_cost)}` : ""}${problem ? `. A run would refuse it: ${problem}` : ""}`;
}

const isRefused = ({ jobs }: ReadyBatch) => jobs === 0;

const readyText = (row: ReadyBatch): string =>
  `${row.title} (${row.batch}): ${isRefused(row) ? row.problem : `${[jobsText(row.jobs), ...row.where].join(", ")}${costText(row)}`}`;

export const leftOutLines = (left: ReadyBatch[]): string[] =>
  left.map((row) => `not started, it rents: ${readyText(row)}\n         start it by its name: ${row.command}`);

function totalLine(ready: ReadyBatch[], projected: number): string {
  if (ready.length === 0) return "no batch has a job that can start";
  const renting = ready.filter(({ rents }) => rents).length;
  const unknown = ready.filter(({ projected_cost }) => projected_cost === null).length;
  return `${ready.length} ready, ${renting} of them on rented machines: about ${usd(projected)} in all${unknown ? `, without ${unknown} whose cost is not known` : ""}`;
}

export const listingLines = ({ ready, made_again, projected_cost, next }: Listing): string[] => [
  ...ready.map((row) => `${isRefused(row) ? "refused " : "ready   "} ${readyText(row)}`),
  ...made_again.map(leftOutLine),
  totalLine(
    ready.filter((row) => !isRefused(row)),
    projected_cost,
  ),
  "nothing was started: a run starts a batch by its name",
  `one batch:                        ${next.one}`,
  `every batch that rents nothing:   ${next.all_local}`,
];
