import type { MaybeMade } from "./maybe-made.ts";
import type { Successor } from "./replaced-batches.ts";
import { Refusal } from "./runner/queue.ts";
import type { QueueEntry } from "./runner/schema.ts";
import { type StepsReport, stepsReport } from "./steps.ts";

export type MadeAgain = ReadonlyMap<string, Successor>;
export type LeftOut = { batch: string; by: string[]; reason: string; in_doubt?: true };

export const NOTHING_MADE_AGAIN: MadeAgain = new Map();

export const madeAgainIn = ({ made_again }: Pick<StepsReport, "made_again">): MadeAgain =>
  new Map(Object.entries(made_again));

export type LaterWork = { madeAgain: MadeAgain; maybeMade: MaybeMade };

export function laterWork(store: string, asked: { byItsRunner?: boolean } = {}): LaterWork {
  const report = stepsReport(store, Date.now(), {}, { onlyWhatWasMade: true, ...asked });
  return { madeAgain: madeAgainIn(report), maybeMade: report.maybe_made ?? {} };
}

export const workMadeAgain = (store: string): MadeAgain => laterWork(store).madeAgain;

export const workMadeBeforeThisRun = (store: string): MadeAgain => laterWork(store, { byItsRunner: true }).madeAgain;

export const maybeMadeLines = (maybeMade: MaybeMade, batches: string[]): string[] =>
  batches.flatMap((batch) => (maybeMade[batch] ?? []).map((said) => `batch ${batch}: ${said}`));

export function saidOf({ replaced_by, redone_by, maybe_by = [] }: Successor): string {
  if (replaced_by !== undefined) return `it was replaced by ${replaced_by}`;
  return redone_by
    ? `all it has left to run was made by ${redone_by.join(", ")}`
    : `${maybe_by.join(", ")} may have made some or all of what it has left, and the record cannot tell`;
}

export function leftOutOf(madeAgain: MadeAgain, batch: string): LeftOut | undefined {
  const successor = madeAgain.get(batch);
  if (!successor) return undefined;
  const { replaced_by, redone_by, maybe_by } = successor;
  return {
    batch,
    by: redone_by ?? maybe_by ?? (replaced_by === undefined ? [] : [replaced_by]),
    reason: saidOf(successor),
    ...(maybe_by ? { in_doubt: true as const } : {}),
  };
}

export const allLeftOut = (madeAgain: MadeAgain, entries: QueueEntry[]): LeftOut[] =>
  entries.flatMap(({ state, batch }) => (state === "stopped" ? [] : (leftOutOf(madeAgain, batch.name) ?? [])));

export const refusalOf = ({ batch, reason }: LeftOut): string =>
  `batch ${batch} is not started: ${reason}. Its name together with --again starts it all the same, unless the batch is stopped`;

export function refuseIfMadeAgain(madeAgain: MadeAgain, batch: string) {
  const leftOut = leftOutOf(madeAgain, batch);
  if (leftOut) throw new Refusal(refusalOf(leftOut));
}

export const leftOutLine = ({ batch, reason }: LeftOut): string => `left out batch ${batch}: ${reason}`;
