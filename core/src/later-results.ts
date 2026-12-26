import { placeOf } from "./bulk.ts";
import { isAccepted, isModel, stagesOf } from "./finished-elsewhere.ts";
import type { Run, Step } from "./steps.ts";

export type Result = {
  batch: string;
  step: Step;
  shownBy: ReadonlySet<string>;
  placeInItsBatch: number;
  isModel: boolean;
  isAccepted: boolean;
  isLost: boolean;
  isFromAFinishedBatch: boolean;
};

const newestFirst = (one: Result, other: Result) =>
  (other.step.ended_at ?? "").localeCompare(one.step.ended_at ?? "") || other.batch.localeCompare(one.batch);

export function resultsOf(runs: Run[], store: string): Result[] {
  const isLost = ({ outputs }: Step) => outputs.some(({ path }) => placeOf(store, path) === "missing");
  const lostSteps = new Set(runs.flatMap(stagesOf).filter(isLost));
  const hasFinished = (run: Run) =>
    !run.stop && stagesOf(run).every((step) => isAccepted(run, step) && !lostSteps.has(step));
  const finished = new Set(runs.filter(hasFinished));
  const shown = runs.flatMap((run) =>
    stagesOf(run)
      .filter(({ outputs }) => outputs.length > 0)
      .map((step) => ({ run, step })),
  );
  const filesOf = ({ step }: (typeof shown)[number]) => JSON.stringify(step.outputs.map(({ path }) => path).toSorted());
  return [...Map.groupBy(shown, filesOf).values()]
    .flatMap((alike) => {
      const byName = alike.toSorted((one, other) => one.run.batch.localeCompare(other.run.batch));
      const first = byName.find(({ step, run }) => step.run?.batch === run.batch) ?? byName[0];
      if (!first) return [];
      return {
        batch: first.run.batch,
        step: first.step,
        shownBy: new Set(alike.map(({ run }) => run.batch)),
        placeInItsBatch: stagesOf(first.run).indexOf(first.step),
        isModel: isModel(first.step),
        isAccepted: alike.some(({ run, step }) => isAccepted(run, step)),
        isLost: lostSteps.has(first.step),
        isFromAFinishedBatch: alike.some(({ run }) => finished.has(run)),
      };
    })
    .toSorted(newestFirst);
}
