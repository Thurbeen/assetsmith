import { withoutWhatNobodyContinued } from "../asked-steps.ts";
import { applyReviews, entryProblems, loadManifests, planBatch, readReviews, type StagePlan } from "../runner/plan.ts";
import { stagesHeldAfter } from "../runner/queue.ts";
import { Refusal } from "../runner/queue.ts";
import type { QueueEntry } from "../runner/schema.ts";
import { queueAsRun } from "../runner/stage-settings.ts";
import { isAskedFor, type WhichBatches } from "../runner/which-batches.ts";
import {
  allLeftOut,
  type LeftOut,
  leftOutLine,
  leftOutOf,
  type MadeAgain,
  refusalOf,
  laterWork,
  maybeMadeLines,
} from "../made-again.ts";
import {
  batchLimitName,
  type GpuChoice,
  fallbacksOf,
  gpuChoicesOf,
  overCeiling,
  projectedSeconds,
  usd,
} from "./budget.ts";
import { accountOfRecord, orderedAccounts } from "./accounts.ts";
import { costOf, costOfSeconds, readInstances, spentIn } from "./ledger.ts";
import type { RentalInstance } from "./schema.ts";
import { plansOfGroup, rentedGroupsOf } from "./provisioner.ts";
import { missingSetting, readSettings, SETTINGS_FILE } from "./settings.ts";

export type PlannedRental = {
  batch: string;
  worker: string;
  gpu_type: string;
  fallback_gpus?: string[];
  gpu_count: number;
  image: string;
  stages: string[];
  jobs: number;
  projected_seconds: number;
  price_per_hour: number;
  projected_cost: number;
  max_cost: number | null;
  may_count_more?: number;
};

export const whatTheRunMayAdd = ({ batch, may_count_more: more }: PlannedRental): string[] =>
  more
    ? [
        `the run's own check of batch ${batch} may count ${more} more ${more === 1 ? "job: it waits" : "jobs: they wait"} behind a step that asked nobody and that nobody continued`,
      ]
    : [];

const mayRun = (plan: StagePlan) => plan.kind === "runnable" || (plan.kind === "waiting" && !plan.blockedByFailure);

export type DryRun = {
  dry_run: true;
  rentals: PlannedRental[];
  made_again: LeftOut[];
  maybe_made: string[];
  projected_cost: number;
  spent: number;
  ceiling: number | null;
  would_refuse: string | null;
};

export type AskedAgain = { again?: boolean; madeAgain?: MadeAgain };

export const madeOnceMore = ({ batch, reason }: LeftOut, cost: number): string =>
  `batch ${batch}: ${reason}, and --again starts it all the same: ${cost > 0 ? `about ${usd(cost)} would be paid once more` : "it would be made once more"}`;

const isLookedForFirst = ({ id, deleted_at }: RentalInstance) => id === null && deleted_at === null;

export function dryRun(
  store: string,
  only?: WhichBatches,
  notQueuedYet: QueueEntry[] = [],
  { again = false, madeAgain: known }: AskedAgain = {},
): { report: DryRun; lines: string[] } {
  const { madeAgain, maybeMade } = known ? { madeAgain: known, maybeMade: {} } : laterWork(store);
  const rentals = readSettings(store).rentals;
  const queued = queueAsRun(store, notQueuedYet);
  const named = typeof only === "string" ? leftOutOf(madeAgain, only) : undefined;
  const leftOut = typeof only === "string" ? (named ? [named] : []) : allLeftOut(madeAgain, queued);
  const entries = queued.filter(
    ({ state, batch }) =>
      (typeof only === "string" || !madeAgain.has(batch.name)) &&
      (typeof only === "string" || state !== "stopped") &&
      (only === undefined || isAskedFor(batch, only)),
  );
  if (typeof only === "string" && entries.length === 0) throw new Refusal(`no batch named ${only} is in the queue`);
  for (const entry of entries) {
    const problems = entryProblems(store, entry.batch, { rentalGate: false });
    if (problems.length) throw new Refusal(`batch ${entry.batch.name} is refused: ${problems.join("; ")}`);
  }
  const manifests = loadManifests(store, entries);
  const { decisions } = applyReviews(store, manifests, readReviews(store));
  const planned: PlannedRental[] = [];
  const lines: string[] = [];
  let overBatchLimit: string | undefined;
  let overEveryPrice: string | undefined;
  let overEveryAccount: string | undefined;
  const now = Date.now();
  const records = readInstances(store).filter((record) => !isLookedForFirst(record));
  const costOfAll = (some: RentalInstance[]) => some.reduce((sum, record) => sum + costOf(record, now), 0);
  const spentSoFar = costOfAll(records);
  const leftInAnAccount = (named: string | undefined) =>
    Math.max(
      ...orderedAccounts(rentals)
        .filter(({ id, enabled }) => (named === undefined ? enabled : id === named))
        .map(
          ({ id, ceiling }) =>
            (ceiling ?? Infinity) - spentIn(records, (record) => accountOfRecord(record, rentals), id, now),
        ),
    );
  for (const { batch } of entries) {
    const held = stagesHeldAfter(batch);
    const allPlans = planBatch(store, batch, manifests, decisions).filter((plan) => !held.has(plan.stage));
    const plans = withoutWhatNobodyContinued(store, allPlans, { entries: queued, manifests, decisions });
    for (const group of rentedGroupsOf(batch)) {
      const { spec } = group;
      const jobs = plansOfGroup(group, plans).filter(mayRun).length;
      if (jobs === 0) continue;
      const notContinued = plansOfGroup(group, allPlans).filter(mayRun).length - jobs;
      const priceOf = ({ gpu_type, price_per_hour }: GpuChoice): number => {
        const price = rentals?.prices?.[gpu_type] ?? price_per_hour;
        if (price !== undefined) return price;
        throw new Refusal(
          `rentals.prices has no price for ${gpu_type} in ${SETTINGS_FILE} and the batch lists none: a dry run reads its prices there and asks the provider nothing`,
        );
      };
      const count = spec.gpu_count ?? 1;
      const seconds = projectedSeconds(spec, jobs);
      const batchSpent = costOfAll(
        records.filter((record) => record.batch === batch.name && record.worker === group.worker),
      );
      const prices = gpuChoicesOf(spec).map(priceOf);
      const highest = spec.max_price_per_hour ?? Infinity;
      if (prices.every((price) => price > highest))
        overEveryPrice ??= `every GPU type of batch ${batch.name} is over the ${usd(highest)} per hour it allows`;
      const earlierInThisRun = planned.reduce((sum, rental) => sum + rental.projected_cost, 0);
      const left = Math.min(
        (spec.max_cost ?? Infinity) - batchSpent,
        (rentals?.ceiling ?? Infinity) - spentSoFar - earlierInThisRun,
        leftInAnAccount(group.account),
      );
      const affordable = prices.filter((price) => price <= highest && costOfSeconds(price * count, seconds) <= left);
      const price = affordable.length ? Math.max(...affordable) : Math.min(...prices);
      const others = spec.fallback_gpus?.length ?? 0;
      const cost = costOfSeconds(price * count, seconds);
      if (cost > leftInAnAccount(group.account))
        overEveryAccount ??= `no enabled account has the ${usd(cost)} of batch ${batch.name} left under its ceiling`;
      planned.push({
        batch: batch.name,
        worker: group.worker,
        gpu_type: spec.gpu_type,
        ...fallbacksOf(spec),
        gpu_count: count,
        image: spec.image,
        stages: group.stages,
        jobs,
        projected_seconds: seconds,
        price_per_hour: price,
        projected_cost: cost,
        max_cost: spec.max_cost ?? null,
        ...(notContinued ? { may_count_more: notContinued } : {}),
      });
      if (spec.max_cost !== undefined)
        overBatchLimit ??= overCeiling({
          name: batchLimitName(batch.name),
          ceiling: spec.max_cost,
          spent: batchSpent,
          projected: cost,
        });
      lines.push(
        `batch ${batch.name}, worker ${group.worker}: would create 1 instance with ${count} × ${spec.gpu_type}${others ? ` or, when none is free, one of ${others} other types` : ""} (image ${spec.image}) for ${jobs} jobs of ${group.stages.join(", ")}: ` +
          `${spec.startup_seconds} s start-up + ${jobs} × ${spec.seconds_per_job} s = ${seconds} s at ${count} × $${price} per hour = ${usd(cost)}${spec.max_cost === undefined ? "" : `, limited to ${usd(spec.max_cost)}`}`,
      );
    }
  }
  const total = planned.reduce((sum, rental) => sum + rental.projected_cost, 0);
  const refusedByALimit =
    planned.length === 0
      ? null
      : (missingSetting(rentals) ??
        overEveryPrice ??
        overBatchLimit ??
        overEveryAccount ??
        (rentals?.ceiling === undefined
          ? undefined
          : overCeiling({ ceiling: rentals.ceiling, spent: spentSoFar, projected: total })) ??
        null);
  lines.push(...planned.flatMap(whatTheRunMayAdd));
  const wouldRefuse = named && !again ? refusalOf(named) : refusedByALimit;
  lines.push(...(named ? (again ? [madeOnceMore(named, total)] : []) : leftOut.map(leftOutLine)));
  const maybe = maybeMadeLines(
    maybeMade,
    entries.map(({ batch }) => batch.name),
  );
  lines.push(...maybe);
  if (planned.length === 0) lines.push("no queued batch has a job for a rented GPU");
  else
    lines.push(
      `projected ${usd(total)} in all; ${usd(spentSoFar)} spent so far${rentals?.ceiling === undefined ? "" : ` of a ceiling of ${usd(rentals.ceiling)}`}`,
    );
  if (wouldRefuse) lines.push(`a run would refuse: ${wouldRefuse}`);
  lines.push("dry run: nothing was created and no job ran");
  return {
    report: {
      dry_run: true,
      rentals: planned,
      made_again: leftOut,
      maybe_made: maybe,
      projected_cost: total,
      spent: spentSoFar,
      ceiling: rentals?.ceiling ?? null,
      would_refuse: wouldRefuse,
    },
    lines,
  };
}
