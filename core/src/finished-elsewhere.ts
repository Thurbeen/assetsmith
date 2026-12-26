import { placeOf } from "./bulk.ts";
import type { Run, Step } from "./steps.ts";

const NAMED_IN_A_STOP = /^replaced by (\S+?)[,:;.]?(?:\s|$)/i;

export const stagesOf = ({ steps }: Run) => steps.filter(({ kind }) => kind === "stage");
export const isModel = ({ outputs }: Step) => outputs.some(({ media }) => media === "model");
export const lastTried = (steps: Step[]) =>
  steps
    .flatMap(({ ended_at, started_at }) => ended_at ?? started_at ?? [])
    .toSorted()
    .at(-1);

export const endedAtAnUnknownTime = ({ state, started_at, ended_at }: Step) =>
  (state === "failed" || state === "stopped") && !started_at && !ended_at;

export const isAccepted = (run: Run, { stage, state, outputs, refused }: Step) =>
  state === "done" &&
  outputs.length > 0 &&
  !refused &&
  !run.steps.some((step) => step.kind === "gate" && step.stage === stage && step.state === "failed");

function stepsThatMakeOnlyModels(runs: Run[]): Set<string> {
  const made = runs.flatMap(stagesOf).filter(({ outputs }) => outputs.length > 0);
  const others = new Set(made.filter((step) => !isModel(step)).map(({ stage }) => stage));
  return new Set(made.map(({ stage }) => stage).filter((stage) => !others.has(stage)));
}

export const pathsOfRun = (run: Run) => stagesOf(run).flatMap(({ outputs }) => outputs.map(({ path }) => path));

function finishedAlone(run: Run, runs: Run[], since: string, store: string): boolean {
  const steps = stagesOf(run);
  const paths = pathsOfRun(run);
  const elsewhere = new Set(runs.filter((other) => other !== run).flatMap(pathsOfRun));
  return (
    steps.every((step) => isAccepted(run, step) && (step.ended_at ?? "") > since) &&
    paths.every((path) => !elsewhere.has(path) && placeOf(store, path) !== "missing")
  );
}

function covers(run: Run, left: Step[], makesModels: Set<string>): boolean {
  const made = stagesOf(run);
  const models = made.filter(isModel).length;
  return (
    left.every(({ stage }) => made.some((step) => step.stage === stage)) ||
    (left.every(({ stage }) => makesModels.has(stage)) && models >= left.length)
  );
}

export type FinishedBy = { replaced_by?: string; redone_by?: string[] };
export type FoundElsewhere = FinishedBy & { makers?: Run[] };

export function finishedElsewhere(
  { assets }: { assets: { runs: Run[] }[] },
  store: string,
): Map<string, FoundElsewhere> {
  const successors = new Map<string, FoundElsewhere>();
  const runs = assets.flatMap((asset) => asset.runs);
  const names = new Set(runs.map(({ batch }) => batch));
  const failed = new Set(
    runs.filter(({ steps }) => steps.some(({ state }) => state === "failed")).map(({ batch }) => batch),
  );
  const makesModels = stepsThatMakeOnlyModels(runs);
  for (const batch of failed) {
    const works = assets.flatMap(({ runs }) =>
      runs
        .filter((run) => run.batch === batch)
        .map((run) => ({ runs, left: stagesOf(run).filter((step) => !isAccepted(run, step)) }))
        .filter(({ left }) => left.length > 0),
    );
    const batchTried = lastTried(works.flatMap(({ left }) => left));
    const makers = works.map(({ runs, left }) => {
      const since = lastTried(left) ?? batchTried;
      if (since === undefined || left.some((step) => step.asks_redo || endedAtAnUnknownTime(step))) return undefined;
      return runs.findLast(
        (run) =>
          run.batch !== batch && !run.stop && finishedAlone(run, runs, since, store) && covers(run, left, makesModels),
      );
    });
    if (makers.length && makers.every((maker) => maker !== undefined))
      successors.set(batch, { redone_by: [...new Set(makers.map((maker) => maker.batch))], makers });
  }
  for (const { batch, stop = "" } of runs) {
    const named = NAMED_IN_A_STOP.exec(stop)?.[1];
    if (named !== undefined && named !== batch && names.has(named)) successors.set(batch, { replaced_by: named });
  }
  return successors;
}
