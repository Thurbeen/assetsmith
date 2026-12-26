import type { BatchPath, PathBatch, PathFailure, PathStep } from "../../core/src/paths.ts";
import { assetsAtSteps } from "../../core/src/paths.ts";
import { ContractError } from "../../core/src/contract.ts";
import { keepingHashesOfUnchangedFiles } from "../../core/src/runner/file-hash.ts";
import { Refusal } from "../../core/src/runner/queue.ts";
import { NOTHING_MADE_AGAIN } from "../../core/src/made-again.ts";
import { rentedStepsLeft } from "../../core/src/standing.ts";
import type { Scope } from "./api.ts";
import type { Config } from "./config.ts";
import { picturesIn } from "./drawn-from.ts";
import { dryRunOf } from "./dry-run.ts";
import { IMAGE_REVIEW, type inbox, type InboxItem } from "./inbox.ts";
import { newestPicture, Refused, type reviewState } from "./review.ts";
import { batchPaths, firstLine } from "./status.ts";
import { reportOf, workflowGraph } from "./steps.ts";

export type TrackStep = Omit<PathStep, "needs" | "shown">;
export type TrackPath = Pick<BatchPath, "id" | "label" | "approval"> & { steps: TrackStep[] };
export type Track = {
  paths: TrackPath[];
  running: number;
  finished: number;
  blocked: number;
  failed: number;
  refused: number;
  problemBatches: number;
  firstProblems: Problem[];
};
type Rents = { cost: number | null; steps: string[] };
type Problem = Pick<
  PathBatch,
  "name" | "title" | "standing" | "reason" | "failure" | "replaced_by" | "redone_by" | "maybe_by" | "maybe_made"
> & {
  rents?: Rents;
};
export type ProblemText = { reason?: string; error?: string };

const PROBLEMS_SHOWN = 3;

const trackStep = ({ needs: _needs, shown: _shown, ...step }: PathStep): TrackStep => step;

export const countRefused = (batches: Pick<PathBatch, "standing">[]) =>
  batches.filter(({ standing }) => standing === "refused").length;

const isProblem = ({ failure, standing }: PathBatch) => failure !== undefined || standing === "refused";

export const problemOf = ({
  name,
  title,
  standing,
  reason,
  failure,
  replaced_by,
  redone_by,
  maybe_by,
  maybe_made,
  rents,
}: Problem): Problem => ({
  name,
  title,
  standing,
  ...(reason === undefined ? {} : { reason: firstLine(reason) }),
  ...(failure ? { failure: { ...failure, error: firstLine(failure.error) } } : {}),
  ...(replaced_by === undefined ? {} : { replaced_by }),
  ...(redone_by === undefined ? {} : { redone_by }),
  ...(maybe_by === undefined ? {} : { maybe_by }),
  ...(maybe_made === undefined ? {} : { maybe_made }),
  ...(rents ? { rents } : {}),
});

function rentsOfTheNextRun(scope: Scope, batch: string): Rents | undefined {
  const steps = rentedStepsLeft(reportOf(scope.config), batch);
  const unpricedRun = steps.length ? { cost: null, steps } : undefined;
  try {
    const {
      rentals,
      unpriced,
      projected_cost: cost,
    } = keepingHashesOfUnchangedFiles(() => dryRunOf(scope, batch, [], { madeAgain: NOTHING_MADE_AGAIN }));
    if (unpriced.length) return unpricedRun;
    return rentals.length ? { cost, steps: rentals.flatMap(({ stages }) => stages) } : undefined;
  } catch (error) {
    if (error instanceof Refusal || error instanceof ContractError) return unpricedRun;
    throw error;
  }
}

function rentsOfARerun({ config }: Scope, batch: string, { asset, step }: PathFailure): Rents | undefined {
  const isRented = reportOf(config)
    .assets.filter(({ id }) => id === asset)
    .flatMap(({ runs }) => runs.filter((run) => run.batch === batch).flatMap(({ steps }) => steps))
    .some(({ kind, stage, placement }) => kind === "stage" && stage === step && placement === "rented");
  return isRented ? { cost: null, steps: [step] } : undefined;
}

function rentsNow(scope: Scope, { name, failure, replaced_by, redone_by, maybe_by }: PathBatch): { rents?: Rents } {
  if (!failure || replaced_by !== undefined || redone_by !== undefined || maybe_by !== undefined) return {};
  const rents = failure.kind === "gate" ? rentsOfARerun(scope, name, failure) : rentsOfTheNextRun(scope, name);
  return rents ? { rents } : {};
}

const hasNothingToRun = ({ replaced_by, redone_by, maybe_by }: PathBatch) =>
  Number(replaced_by !== undefined || redone_by !== undefined || maybe_by !== undefined);

const problemsIn = (paths: BatchPath[]) =>
  paths
    .flatMap(({ batches }) => batches)
    .filter(isProblem)
    .toSorted((one, other) => hasNothingToRun(one) - hasNothingToRun(other));

export const textsOfProblems = (paths: BatchPath[]): Record<string, ProblemText> =>
  Object.fromEntries(
    problemsIn(paths)
      .slice(0, PROBLEMS_SHOWN)
      .map(({ name, reason, failure }) => [name, { reason, error: failure?.error }]),
  );

export function trackOf(scope: Scope): Track {
  const { config } = scope;
  const { paths, answers } = batchPaths(config);
  const problems = problemsIn(paths);
  return {
    paths: paths.map(({ id, label, approval, steps }) => ({
      id,
      label,
      ...(approval ? { approval } : {}),
      steps: steps.map(trackStep),
    })),
    running: answers.running.jobs,
    finished: answers.finished.assets,
    blocked: answers.blocked,
    failed: answers.failed,
    refused: countRefused(problems),
    problemBatches: problems.length,
    firstProblems: problems
      .slice(0, PROBLEMS_SHOWN)
      .map((problem) => problemOf({ ...problem, ...rentsNow(scope, problem) })),
  };
}

type Review = ReturnType<typeof reviewState>;

function picturesToDecide(config: Config, { asset, batch, round, stage }: InboxItem, review: Review): string[] {
  if (stage === IMAGE_REVIEW)
    return [...review.toReview, ...review.rigPose]
      .filter((image) => image.asset === asset && image.round === round)
      .slice(0, 1)
      .flatMap(({ views }) => Object.values(views).map(({ path }) => path));
  const outputs = reportOf(config)
    .assets.filter(({ id }) => id === asset)
    .flatMap(({ runs }) => runs.filter((run) => run.batch === batch))
    .flatMap(({ steps }) => steps.filter((step) => step.kind === "stage" && step.stage === stage))
    .flatMap((step) => step.outputs.map(({ path }) => path));
  return picturesIn(config.store, outputs);
}

export function nextDecisionOf(config: Config, { groups }: ReturnType<typeof inbox>, review: Review) {
  const group = groups.find(({ items }) => items.length);
  const item = group?.items[0];
  if (!group || !item) return null;
  const { asset, round, model } = item;
  const drawn = picturesToDecide(config, item, review);
  const newest = drawn.length || model ? undefined : newestPicture(config, asset);
  return { asset, round, label: group.label, ...(model ? { model } : {}), pictures: newest ? [newest] : drawn };
}

function assetsAtStep(config: Config, id: string) {
  const assets = assetsAtSteps(reportOf(config), [id]).map(({ asset }) => asset);
  if (!assets.length) throw new Refused(404, `no asset of this project has a step ${id}`);
  return { id, assets };
}

export function graphAsked(config: Config, query: URLSearchParams) {
  const row = query.get("row");
  return row === null ? workflowGraph(config) : assetsAtStep(config, row);
}
