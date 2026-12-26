import { type AssetPictures, NO_PICTURES } from "./current-picture.ts";
import { ADDED_MODEL_STAGE, RENDER } from "./result-type.ts";
import {
  endedAtAnUnknownTime,
  type FinishedBy,
  finishedElsewhere,
  isAccepted,
  isModel,
  lastTried,
  stagesOf,
} from "./finished-elsewhere.ts";
import { waysToPair } from "./pairings.ts";
import { type Result, resultsOf } from "./later-results.ts";
import type { Run, Step } from "./steps.ts";

export const picturesTaken = ({ inputs }: Step): string[] =>
  inputs.flatMap(({ media, name, sha256 }) => (media === "image" && !RENDER.test(name) ? [sha256] : []));

export type Later = { batch: string; step: Step };
export type Outcome = "made" | "in doubt" | "to make";
type PicturesCompared = "the same" | "related" | "another" | "of no version" | "unknown";
export type Judged = {
  asset: string;
  missing: Step;
  outcome: Outcome;
  later?: Later;
  pictures?: PicturesCompared;
  takesTheCurrent?: boolean;
  isLost?: boolean;
  isOfferedInAnyCase?: true;
};
export type Successor = FinishedBy & { maybe_by?: string[] };
export type Known = {
  picturesOf?: (asset: string) => AssetPictures;
  wasReleased?: (batch: string) => boolean;
  wouldStart?: (batch: string, asset: string, stage: string) => boolean;
  wasRefusedAMachine?: (batch: string, stage: string) => boolean;
  queuedAt?: (batch: string) => string | undefined;
  lastTryOf?: LastTryOf;
  hasAResultToCollect?: (batch: string, asset: string, stage: string) => boolean;
};
type AssetRuns = { id: string; runs: Run[] };

const meets = (some: Iterable<string>, others: Iterable<string>) => {
  const known = new Set(others);
  return [...some].some((each) => known.has(each));
};

const isARedoAskedForSince = ({ asks_redo }: Step) => asks_redo === true;

function comesOnlyFromOtherVersions(step: Step, runs: Run[], drawn: AssetPictures, seen = new Set([step])): boolean {
  const taken = step.stage === ADDED_MODEL_STAGE ? picturesTaken(step) : step.inputs.map(({ sha256 }) => sha256);
  const isOfAnother = (sha256: string) => {
    if (drawn.besideIt.includes(sha256) || drawn.ofOtherVersions.includes(sha256))
      return !drawn.besideIt.includes(sha256);
    const makers = runs.flatMap(stagesOf).filter(({ outputs }) => outputs.some((file) => file.sha256 === sha256));
    return (
      makers.length > 0 &&
      makers.every(
        (maker) => !seen.has(maker) && comesOnlyFromOtherVersions(maker, runs, drawn, new Set([...seen, maker])),
      )
    );
  };
  return taken.length > 0 && taken.every(isOfAnother);
}

const takesAnOlderPicture = (missing: Step, { ofOtherVersions }: AssetPictures) =>
  meets(picturesTaken(missing), ofOtherVersions);

function comparedPictures(missing: Step, later: Step, drawn: AssetPictures): PicturesCompared {
  const [own, pictures] = [picturesTaken(missing), picturesTaken(later)];
  if (!pictures.length || !own.length) return "unknown";
  if (meets(pictures, own)) return "the same";
  if (meets(pictures, drawn.besideIt)) return meets(own, drawn.besideIt) ? "related" : "another";
  return meets(pictures, drawn.ofOtherVersions) ? "another" : "of no version";
}

type LastTryOf = (batch: string, asset: string, stage: string) => { at: string; madeNothing: boolean } | undefined;
type Judging = {
  results: Result[];
  queuedAt: string | undefined;
  batchTried: string | undefined;
  lastTryOf: LastTryOf | undefined;
  makesNoModel: (stage: string) => boolean;
  drawn: AssetPictures;
  isOfOtherVersions: (result: Result) => boolean;
};

function openSince(asset: string, missing: Step, run: Run, { queuedAt, lastTryOf }: Judging): string | undefined {
  const inputs = stagesOf(run).filter((step) => missing.needs?.includes(step.stage) && isAccepted(run, step));
  return [
    lastTryOf ? lastTryOf(run.batch, asset, missing.stage)?.at : lastTried([missing]),
    queuedAt,
    ...inputs.map(({ ended_at }) => ended_at),
  ]
    .flatMap((time) => time ?? [])
    .toSorted()
    .at(-1);
}

function judgeRun({ id: asset, runs }: AssetRuns, run: Run, judging: Judging): Judged[] {
  const { results: all, batchTried, lastTryOf, makesNoModel, drawn, isOfOtherVersions } = judging;
  const left = stagesOf(run).filter((step) => !isAccepted(run, step));
  const hasNoDate = (missing: Step) => endedAtAnUnknownTime(missing) && !lastTryOf?.(run.batch, asset, missing.stage);
  const at = runs.indexOf(run);
  const sinceOf = new Map(left.map((missing) => [missing, openSince(asset, missing, run, judging)]));
  const isAfter = (missing: Step, { batch, step }: Result) => {
    const since = sinceOf.get(missing);
    return since === undefined
      ? runs.findIndex((other) => other.batch === batch) > at
      : step.ended_at !== undefined && step.ended_at > since;
  };
  const results = all.filter(({ shownBy }) => !shownBy.has(run.batch));
  const models = results.filter((result) => result.isModel);
  const modelsNotKnownToBeEarlier = (missing: Step) =>
    models.filter((result) => result.step.ended_at === undefined || isAfter(missing, result));
  const triedForTheFirstRule = lastTried(left) ?? batchTried;
  const isLaterForTheFirstRule = ({ step }: Result) =>
    triedForTheFirstRule !== undefined && (step.ended_at ?? "") > triedForTheFirstRule;

  const waitsOnlyForWhatWasNotMade = ({ needs = [] }: Step): boolean =>
    needs.every((need) => left.some((step) => step.stage === need && waitsOnlyForWhatWasNotMade(step)));
  const isTheSameWork = (missing: Step, { work }: Step) => {
    if (missing.work?.files) return missing.work.files === work?.files;
    return (
      missing.work?.chain !== undefined && missing.work.chain === work?.chain && waitsOnlyForWhatWasNotMade(missing)
    );
  };
  const wasAddedForIt = (missing: Step, step: Step) =>
    step.stage === ADDED_MODEL_STAGE && meets(picturesTaken(step), picturesTaken(missing));
  const resultsThatFit = (missing: Step): Result[] => {
    if (isARedoAskedForSince(missing) || hasNoDate(missing)) return [];
    const later = results.filter((result) => result.isFromAFinishedBatch && isAfter(missing, result));
    const named = later.filter(({ step }) => step.stage === missing.stage);
    if (makesNoModel(missing.stage)) return named;
    const alike = later.filter(
      (result) => result.isModel && (isTheSameWork(missing, result.step) || wasAddedForIt(missing, result.step)),
    );
    return [...new Set([...named, ...alike])];
  };
  const fitting = new Map(left.map((missing) => [missing, resultsThatFit(missing)]));
  const ways = waysToPair(left, (missing) => fitting.get(missing) ?? []);

  const takesOnlyTheCurrent = (missing: Step) =>
    meets(picturesTaken(missing), drawn.current) && !takesAnOlderPicture(missing, drawn);
  const resultsThatMayBe = (missing: Step): Result[] => {
    const lost = results.filter(
      (result) => result.isLost && result.isAccepted && result.step.stage === missing.stage && isAfter(missing, result),
    );
    if (makesNoModel(missing.stage)) return lost;
    const unlike = modelsNotKnownToBeEarlier(missing).filter(
      (result) => result.isAccepted && !(takesOnlyTheCurrent(missing) && isOfOtherVersions(result)),
    );
    return [...new Set([...lost, ...unlike])];
  };
  const placeOfAll = (missing: Step) => (left.length === stagesOf(run).length ? left.indexOf(missing) : undefined);
  const likeliest = (missing: Step, among: Result[]) =>
    among.find(({ placeInItsBatch }) => placeInItsBatch === placeOfAll(missing)) ?? among[0];
  const compared = (missing: Step, { batch, step, isLost }: Result) => ({
    later: { batch, step },
    pictures: comparedPictures(missing, step, drawn),
    takesTheCurrent: meets(picturesTaken(missing), drawn.current),
    isLost,
  });

  return left.map((missing): Judged => {
    const maker = ways.pairs.get(missing);
    if (maker && ways.isServedInEveryWay(missing))
      return { asset, missing, outcome: "made", later: { batch: maker.batch, step: maker.step } };
    const isARedo = isARedoAskedForSince(missing);
    const mayBeIt =
      isARedo || hasNoDate(missing)
        ? []
        : [...(fitting.get(missing) ?? []), ...resultsThatMayBe(missing).filter(ways.isLeftOverInSomeWay)];
    const doubt = likeliest(missing, mayBeIt);
    if (doubt) return { asset, missing, outcome: "in doubt", ...compared(missing, doubt) };
    const others = makesNoModel(missing.stage)
      ? []
      : models.filter((each) => each.isAccepted && isAfter(missing, each) && ways.isLeftOverInSomeWay(each));
    const other = likeliest(missing, others);
    const laterForEitherRule = models.filter(
      (result) => isLaterForTheFirstRule(result) || modelsNotKnownToBeEarlier(missing).includes(result),
    );
    const onlyOtherVersionsCameLater =
      !makesNoModel(missing.stage) &&
      laterForEitherRule.length > 0 &&
      takesOnlyTheCurrent(missing) &&
      laterForEitherRule.every(isOfOtherVersions);
    return {
      asset,
      missing,
      outcome: "to make",
      ...(isARedo || onlyOtherVersionsCameLater ? { isOfferedInAnyCase: true } : {}),
      ...(other ? compared(missing, other) : {}),
    };
  });
}

function wasTriedInVain(asset: string, run: Run, step: Step, known: Known): boolean {
  if (isAccepted(run, step) || known.hasAResultToCollect?.(run.batch, asset, step.stage)) return false;
  const ended = step.state === "failed" || step.state === "stopped";
  if (!known.lastTryOf) return ended;
  const last = known.lastTryOf(run.batch, asset, step.stage);
  return last !== undefined && (ended || (last.madeNothing && step.state !== "running"));
}

const mayBeStarted = (asset: string, run: Run, known: Known) =>
  run.stop !== undefined ||
  run.state === "stopped" ||
  known.wasReleased?.(run.batch) ||
  run.steps.some(({ kind, state }) => kind === "gate" && (state === "failed" || state === "stopped")) ||
  stagesOf(run).some(
    (step) =>
      wasTriedInVain(asset, run, step, known) ||
      (!isAccepted(run, step) && known.wasRefusedAMachine?.(run.batch, step.stage)),
  );

export function neverOfferedAgainstTheFirstRule(job: Judged, heldBy: Run | undefined): Judged {
  if (!heldBy || job.outcome !== "to make" || job.isOfferedInAnyCase) return job;
  if (job.later) return { ...job, outcome: "in doubt" };
  const steps = stagesOf(heldBy);
  const step = steps.find(({ stage }) => stage === job.missing.stage) ?? steps.at(-1);
  return { ...job, outcome: "in doubt", ...(step ? { later: { batch: heldBy.batch, step } } : {}) };
}

const batchesOf = (judged: Judged[], outcomes: Outcome[]) => [
  ...new Set(judged.flatMap(({ outcome, later }) => (later && outcomes.includes(outcome) ? [later.batch] : []))),
];

function successorOf(judged: Judged[]): Successor | undefined {
  if (!judged.length || judged.some(({ outcome }) => outcome === "to make")) return undefined;
  return judged.every(({ outcome }) => outcome === "made")
    ? { redone_by: batchesOf(judged, ["made"]) }
    : { maybe_by: batchesOf(judged, ["in doubt", "made"]) };
}

export type LaterWorkFound = { successors: Map<string, Successor>; judged: Map<string, Judged[]> };

export function judgeBatches({ assets }: { assets: AssetRuns[] }, store: string, known: Known = {}): LaterWorkFound {
  const all = assets.flatMap(({ runs }) => runs);
  const made = Map.groupBy(
    all.flatMap(stagesOf).filter(({ outputs }) => outputs.length > 0),
    ({ stage }) => stage,
  );
  const makesNoModel = (stage: string) => made.has(stage) && !made.get(stage)?.some(isModel);
  const finished = finishedElsewhere({ assets }, store);
  const judgings = new Map<string, Omit<Judging, "queuedAt" | "batchTried" | "lastTryOf">>();
  const judgingOf = ({ id, runs }: AssetRuns) => {
    const drawn = known.picturesOf?.(id) ?? NO_PICTURES;
    const fromOthers = new Map<Result, boolean>();
    const isOfOtherVersions = (result: Result) => {
      const answer = fromOthers.get(result) ?? comesOnlyFromOtherVersions(result.step, runs, drawn);
      fromOthers.set(result, answer);
      return answer;
    };
    const judging = judgings.get(id) ?? { results: resultsOf(runs, store), makesNoModel, drawn, isOfOtherVersions };
    judgings.set(id, judging);
    return judging;
  };
  const successors = new Map<string, Successor>();
  const judged = new Map<string, Judged[]>();
  for (const [batch, runsOfBatch] of Map.groupBy(all, (run) => run.batch)) {
    const heldBy = finished.get(batch)?.makers;
    const isJudged =
      heldBy || assets.some(({ id, runs }) => runs.some((run) => run.batch === batch && mayBeStarted(id, run, known)));
    if (!isJudged) continue;
    const batchTried = lastTried(runsOfBatch.flatMap((run) => stagesOf(run).filter((step) => !isAccepted(run, step))));
    const jobs = assets.flatMap((asset) =>
      asset.runs
        .filter((run) => run.batch === batch)
        .flatMap((run) =>
          judgeRun(asset, run, {
            ...judgingOf(asset),
            queuedAt: known.queuedAt?.(batch),
            batchTried,
            lastTryOf: known.lastTryOf,
          })
            .map((job) =>
              neverOfferedAgainstTheFirstRule(
                job,
                heldBy?.find((maker) => asset.runs.includes(maker)),
              ),
            )
            .map((job) => ({
              ...job,
              counts:
                isARedoAskedForSince(job.missing) || (known.wouldStart?.(batch, asset.id, job.missing.stage) ?? true),
            })),
        ),
    );
    const left = jobs.filter(({ counts }) => counts);
    const counted = left.length ? left : jobs;
    judged.set(batch, counted);
    const successor = successorOf(counted);
    if (successor) successors.set(batch, successor);
  }
  for (const [batch, { replaced_by }] of finished) if (replaced_by) successors.set(batch, { replaced_by });
  return { successors, judged };
}

export const successorsOf = (report: { assets: AssetRuns[] }, store: string, known?: Known): Map<string, Successor> =>
  judgeBatches(report, store, known).successors;
