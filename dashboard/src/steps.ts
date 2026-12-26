import { AnotherIsRecorded } from "../../core/src/runner/reviews-lock.ts";
import type { QueueEntry } from "../../core/src/runner/schema.ts";
import { alreadyTextured, texturedTry } from "../../core/src/textured-try.ts";
import { DECISIONS_OF_AN_ASSET, isOneOfTheTwoDecisions, stepToDecide } from "../../core/src/asked-steps.ts";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { extname, relative, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { OWNER } from "../../core/src/decided-by.ts";
import { inThePersonsName, type Said } from "../../core/src/said.ts";
import { chosenBy } from "../../core/src/own-choice.ts";
import { adapterReport } from "../../core/src/adapters.ts";
import { fileIn, placeOf, rootHolding } from "../../core/src/bulk.ts";
import { ContractError } from "../../core/src/contract.ts";
import type { Review } from "../../core/src/documents.ts";
import { approveGate2, type BatchBTemplate } from "../../core/src/gate-2.ts";
import { GATE_2_STAGE, seedsOf, SHAPE_STAGE, WINNER_STAGE } from "../../core/src/seeds.ts";
import { approveWinner, type TryScores } from "../../core/src/shape-tries.ts";
import type { Outputs } from "../../core/src/seen.ts";
import { recordReview } from "../../core/src/runner/reviews.ts";
import { loadManifest } from "../../core/src/runner/plan.ts";
import { designFile, PREVIEW_STAGE } from "../../core/src/designs.ts";
import { isHeld, runnerLockName } from "../../core/src/runner/lock.ts";
import { queueRerun, queueStageOnly, rerunSource, resumeWithForecast } from "../../core/src/runner/local.ts";
import { Refusal } from "../../core/src/runner/queue.ts";
import { holdAfter } from "../../core/src/runner/stop.ts";
import { rentalsReport } from "../../core/src/rentals-report.ts";
import { type ManifestsRead, noManifestsRead, readingManifestsOnce } from "../../core/src/store.ts";
import { stopWaiting } from "../../core/src/rental/waiting.ts";
import { type Step, type StepFile, type StepsReport, stepsReport } from "../../core/src/steps.ts";
import {
  estimate,
  forecastOf,
  forecastStart,
  type History,
  queueStarts,
  type RunEstimate,
  readHistory,
  redoStages,
  type StartForecast,
  type StageToRun,
} from "../../core/src/estimate.ts";
import { type BatchATemplate, pickDesign, pickEstimate } from "../../core/src/gate-1.ts";
import type { Place } from "../../core/src/paths.ts";
import { recordedSteps } from "../../core/src/recorded-steps.ts";
import { madeWith } from "../../core/src/references/create.ts";
import { GENERIC_PROJECT, type ProjectConfig } from "../../core/src/project/index.ts";
import { workflowOf, type WorkflowSpec } from "../../core/src/workflow.ts";
import {
  assetStates,
  flow,
  neverRan,
  type GraphNode,
  workflowGraph as graphOf,
  type NodeCounts,
  noStates,
  stepChip,
} from "../../core/src/workflow-graph.ts";
import type { MaybeMade } from "../../core/src/maybe-made.ts";
import type { Successor } from "../../core/src/replaced-batches.ts";
import { type MadeAgain, madeAgainIn } from "../../core/src/made-again.ts";
import { batchStandings, heldIn, rentedStepsLeft, type StandingReport } from "./standing.ts";
import type { Config } from "./config.ts";
import { newestPicture, refuseUnseen, Refused } from "./review.ts";

const FILE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".txt": "text/plain; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".json": "application/json",
};
const DECISIONS = ["approved", "redo", "qa-passed"] as const;

const withUrl = (config: Config) => (file: StepFile) => ({
  ...file,
  place: file.path ? placeOf(config.store, file.path) : "missing",
  url: file.path ? `/p/${config.id}/file/${file.path.split("/").map(encodeURIComponent).join("/")}` : "",
});

const JOB_FILE = /^_pipeline\/jobs\/[0-9a-f]{64}\/[^_.][^/]*(\/[^_.][^/]*)*$/;

function labelled(config: Config, step: Step): string {
  if (step.kind === "stage") return config.steps.labels[step.stage] ?? step.label;
  return (step.gate && config.steps.gates[step.gate]) ?? step.label;
}

function ordered(config: Config, steps: Step[]): Step[] {
  const rank = (step: Step) => {
    const at = config.steps.order.indexOf(step.stage);
    return at < 0 ? config.steps.order.length : at;
  };
  return steps
    .map((step, index) => ({ step, index }))
    .sort((a, b) => rank(a.step) - rank(b.step) || a.index - b.index)
    .map(({ step }) => step);
}

export type StoreRead = { manifests: ManifestsRead; reports: Map<string, StepsReport> };

export const nothingRead = (): StoreRead => ({ manifests: noManifestsRead(), reports: new Map() });

let sharedRead: StoreRead | undefined;

export function readingTheStoreOnce<T>(work: () => T, alreadyRead = nothingRead()): T {
  if (sharedRead) return work();
  sharedRead = alreadyRead;
  try {
    return readingManifestsOnce(work, alreadyRead.manifests);
  } finally {
    sharedRead = undefined;
  }
}

const BATCH_B_FIRST = "name batch_b in the dashboard config";

function sayHowASeedGoesOn({ assets }: StepsReport, { store, batchB }: Config) {
  for (const { id, runs } of assets)
    for (const { stage, notAsked } of runs.flatMap(({ steps }) => steps)) {
      if (stage !== GATE_2_STAGE || !notAsked?.next?.includes(" --seed ")) continue;
      const textured = batchB ? texturedTry(loadManifest(store, id)) : undefined;
      if (textured) {
        notAsked.because = alreadyTextured(id, textured);
        delete notAsked.next;
      } else if (!batchB && notAsked.next.includes(" --seed N"))
        notAsked.next = `${BATCH_B_FIRST}, then ${notAsked.next}`;
    }
}

export function reportOf(config: Config): StepsReport {
  const kept = sharedRead?.reports.get(config.id);
  if (kept) return kept;
  const { findings, reviewed } = config.qa;
  const report = stepsReport(config.store, Date.now(), { findings, reviewed });
  sayHowASeedGoesOn(report, config);
  sharedRead?.reports.set(config.id, report);
  return report;
}

export function withGivenNames(config: Config): StepsReport {
  const report = reportOf(config);
  const assets = report.assets.map((asset) => ({
    ...asset,
    runs: asset.runs.map((run) => ({
      ...run,
      steps: run.steps.map((step) => ({ ...step, label: labelled(config, step) })),
    })),
  }));
  return { ...report, assets } as StepsReport;
}

export const changesWithTheClock = ({ assets, rentals }: StepsReport): boolean =>
  rentals.instances.some(({ state }) => state !== "deleted") ||
  assets.some(({ runs }) => runs.some(({ steps }) => steps.some(({ state }) => state === "running")));

export const steps = (config: Config) => stepsOf(config, reportOf(config));

function scoresOf(config: Config, step: Step): { tries?: TryScores } {
  const scores =
    step.kind === "stage" && step.stage === WINNER_STAGE
      ? step.outputs.find((file) => file.name === "scores.json")
      : undefined;
  if (!scores) return {};
  try {
    return { tries: JSON.parse(readFileSync(fileIn(config.store, scores.path), "utf8")) as TryScores };
  } catch {
    return {};
  }
}

function pictured(config: Config, asset: string): { picture?: string } {
  const picture = newestPicture(config, asset);
  return picture ? { picture } : {};
}

function stepsOf(config: Config, report: StepsReport) {
  const url = withUrl(config);
  const starts = queueStarts(
    readHistory(config.store),
    report.assets.flatMap((asset) => asset.runs.flatMap((run) => run.steps)),
    Date.now(),
  );
  const startsIn = (step: Step) => {
    const seconds = step.ahead === undefined ? undefined : starts.get(step.ahead);
    return seconds === undefined ? {} : { startsIn: seconds };
  };
  return {
    ...report,
    keepsASeed: config.batchB !== undefined,
    assets: report.assets.map((asset) => ({
      ...asset,
      ...pictured(config, asset.id),
      ...(asset.previews
        ? { previews: asset.previews.map((round) => ({ ...round, designs: round.designs.map(url) })) }
        : {}),
      runs: asset.runs.map((run) => ({
        ...run,
        steps: ordered(config, run.steps).map((step) => ({
          ...step,
          chip: stepChip(run, step),
          ...startsIn(step),
          label: labelled(config, step),
          ...scoresOf(config, step),
          inputs: step.inputs.map(url),
          outputs: step.outputs.map(url),
          ...(step.progress ? { progress: { ...step.progress, samples: step.progress.samples.map(url) } } : {}),
        })),
      })),
    })),
  };
}

type NextRun = Successor & { rents?: string[]; maybe_made?: string[] };

function nextRunsOfFailed(
  shown: StandingReport,
  successors: MadeAgain,
  maybeMade: MaybeMade = {},
): Record<string, NextRun> {
  const runs = shown.assets.flatMap((asset) => asset.runs);
  const failed = new Set(
    runs.filter(({ steps }) => steps.some(({ state }) => state === "failed")).map(({ batch }) => batch),
  );
  return Object.fromEntries(
    [...failed].map((batch) => {
      const rents = rentedStepsLeft(shown, batch);
      const next = {
        ...successors.get(batch),
        ...(rents.length ? { rents } : {}),
        ...(maybeMade[batch] ? { maybe_made: maybeMade[batch] } : {}),
      };
      return [batch, next];
    }),
  );
}

const withBatches = (config: Config, report: StepsReport, runnerWorks: boolean) => {
  const shown = stepsOf(config, report);
  const successors = madeAgainIn(report);
  const batches = batchStandings(shown, runnerWorks, heldIn(shown, config.store), successors);
  return { ...shown, batches, nextRuns: nextRunsOfFailed(shown, successors, report.maybe_made) };
};

const runnerWorksOn = (config: Config) => isHeld(runnerLockName(config.store));

export const stepsAndBatches = (config: Config) => withBatches(config, reportOf(config), runnerWorksOn(config));

export function stepsAsked(config: Config, query: URLSearchParams) {
  const report = stepsAndBatches(config);
  const asksFor = (key: string, value: string) => !query.has(key) || query.has(key, value);
  const assets = report.assets.filter(({ runs }) =>
    runs.some(
      ({ batch, steps }) =>
        asksFor("batch", batch) && steps.some(({ stage, chip }) => asksFor("stage", stage) && asksFor("state", chip)),
    ),
  );
  const shown = new Set(assets.flatMap(({ runs }) => runs.map(({ batch }) => batch)));
  return { ...report, assets, batches: report.batches.filter(({ name }) => shown.has(name)) };
}

export const gzippedSteps = (config: Config): Buffer => gzipSync(JSON.stringify(stepsAndBatches(config)));

const laneOf = (places: Place[]) => (places.includes("rented") ? "rented" : places.includes("cpu") ? "cpu" : "home");

function stepAfterPreviews(report: StepsReport): string | undefined {
  const needsThem = flow(report).find(({ from }) => from === PREVIEW_STAGE);
  return needsThem?.to ?? stepOfALaterBatch(report.assets);
}

function stepOfALaterBatch(assets: StepsReport["assets"]): string | undefined {
  return assets
    .flatMap(({ runs }) => {
      const at = runs.findLastIndex(({ steps }) => steps.some(({ stage }) => stage === PREVIEW_STAGE));
      return at < 0 ? [] : runs.slice(at + 1).flatMap(({ steps }) => steps);
    })
    .find(({ kind, stage }) => kind === "stage" && stage !== PREVIEW_STAGE)?.stage;
}

function whatRan(config: Config, gateId = (step: string) => step): WorkflowSpec {
  const report = withGivenNames(config);
  const steps = recordedSteps(report.assets);
  return {
    afterPreviews: stepAfterPreviews(report) ?? null,
    lanes: steps.map(({ name, label, places }) => ({ id: name, label, place: laneOf(places), stages: [name] })),
    gates: steps
      .filter(({ asksTheOwner }) => asksTheOwner)
      .map(({ name, label }) => ({ id: gateId(name), label, stages: [name] })),
  };
}

export function workflow(config: Config) {
  const report = workflowOf(reportOf(config), whatRan(config), adapterReport(config.store));
  const runUrl = (asset: string, batch: string) =>
    `/p/${config.id}/activity?run=${encodeURIComponent(`${asset}|${batch}`)}`;
  return {
    ...report,
    lanes: report.lanes.map((lane) => ({
      ...lane,
      adapters: lane.adapters.map((loop) => ({
        ...loop,
        rounds: loop.rounds.map((round) => ({ ...round, url: runUrl(round.asset, round.batch) })),
      })),
    })),
    assets: report.assets.map((position) => ({ ...position, url: runUrl(position.asset, position.batch) })),
    gates: report.gates.map((gate) => ({
      ...gate,
      waiting: gate.waiting.map((position) => ({ ...position, url: runUrl(position.asset, position.batch) })),
    })),
  };
}

const OPEN_STATES = new Set(["queued", "running", "waiting-for-you", "failed", "blocked"]);

const wouldRun = (node: GraphNode) =>
  node.kind !== "user gate" && (node.planned || node.counts.queued + node.counts.blocked > 0);

function stageToRun(report: StepsReport, node: GraphNode): StageToRun {
  const step = report.assets
    .flatMap((asset) => asset.runs.flatMap((run) => run.steps))
    .findLast((candidate) => candidate.kind === "stage" && candidate.stage === node.stage);
  return {
    stage: node.stage ?? node.id,
    ...(step?.worker ? { worker: step.worker } : {}),
    placement: step?.placement ?? (node.runs === "rental" ? "rented" : "local"),
  };
}

const nodeEstimate = (report: StepsReport, history: History, node: GraphNode) =>
  wouldRun(node) ? { estimate: estimate(history, [stageToRun(report, node)], 1) } : {};

function readingEachPictureOnce(config: Config) {
  const pictures = new Map<string, string | undefined>();
  return (asset: string) => {
    if (!pictures.has(asset)) pictures.set(asset, newestPicture(config, asset));
    return pictures.get(asset);
  };
}

export function workflowGraph(config: Config) {
  const pictureOf = readingEachPictureOnce(config);
  const base = `/p/${config.id}`;
  const runUrl = (asset: string, batch: string) => `${base}/activity?run=${encodeURIComponent(`${asset}|${batch}`)}`;
  const flow = workflow(config);
  const lanes = new Map(flow.lanes.map((lane) => [lane.id, lane]));
  const report = reportOf(config);
  const graph = graphOf(
    report,
    whatRan(config, (step) => `${step}.gate`),
  );
  const history = readHistory(config.store);
  const gateLink = (asset: GraphNode["assets"][number]) =>
    asset.state === "waiting-for-you"
      ? `${base}/review?asset=${encodeURIComponent(asset.asset)}&batch=${encodeURIComponent(asset.batch)}`
      : runUrl(asset.asset, asset.batch);
  return {
    ...graph,
    runner: flow.runner,
    live: flow.live,
    rentals: flow.rentals,
    nodes: graph.nodes.map((node) => {
      const label = node.stage ? (config.steps.labels[node.stage] ?? node.label) : node.label;
      const open = node.assets.filter((asset) => OPEN_STATES.has(asset.state));
      const shown = open.length ? open : node.assets;
      const first = node.assets.find((asset) => asset.state === "waiting-for-you") ?? open[0];
      const lane = node.lane ? lanes.get(node.lane) : undefined;
      return {
        ...node,
        label,
        ...nodeEstimate(report, history, node),
        assets: node.assets.map((asset) => {
          const picture = pictureOf(asset.asset);
          return { ...asset, url: runUrl(asset.asset, asset.batch), ...(picture ? { picture } : {}) };
        }),
        lane: lane && {
          id: lane.id,
          label: lane.label,
          place: lane.place,
          rentals: lane.rentals,
          cost: lane.cost,
          adapters: lane.adapters,
        },
        links: {
          review: `${base}/assets?filter=all${shown.length ? `&assets=${shown.map((asset) => encodeURIComponent(asset.asset)).join(",")}` : ""}`,
          runs: `${base}/activity`,
          ...(node.kind === "user gate" && first ? { gate: gateLink(first) } : {}),
        },
      };
    }),
  };
}

export function projectStates(config: Config): {
  assets: number;
  neverRun: number;
  states: NodeCounts;
  rentals: boolean;
} {
  try {
    const { assets, rentals } = reportOf(config);
    return {
      assets: assets.length,
      neverRun: assets.filter(neverRan).length,
      states: assetStates(assets),
      rentals: rentals.enabled,
    };
  } catch {
    return { assets: 0, neverRun: 0, states: noStates(), rentals: false };
  }
}

export function runCounts(config: Config): { failed: number; running: number } {
  try {
    const runs = reportOf(config).assets.flatMap((asset) => asset.runs);
    return {
      failed: runs.filter((run) => run.state === "refused" || run.steps.some((step) => step.state === "failed")).length,
      running: runs.filter((run) => run.steps.some((step) => step.state === "running")).length,
    };
  } catch {
    return { failed: 0, running: 0 };
  }
}

export function forgottenRentals(config: Config): number {
  try {
    const rentals = rentalsReport(config.store);
    return rentals.instances.filter((instance) => instance.forgotten).length + rentals.unreadable.length;
  } catch {
    return 0;
  }
}

const allowed = (relativePath: string) => {
  const type = FILE_TYPES[extname(relativePath).toLowerCase()];
  if (!type) return undefined;
  const hidden = relativePath.split("/").some((part) => part.startsWith("_") || part.startsWith("."));
  return !hidden || (JOB_FILE.test(relativePath) && type.startsWith("image/")) ? type : undefined;
};

export function storeFile(config: Config, relativePath: string): { path: string; type: string } | undefined {
  if (!allowed(relativePath) || !existsSync(config.store)) return undefined;
  const root = realpathSync(rootHolding(config.store, relativePath));
  const path = resolve(root, relativePath);
  if (!path.startsWith(root + sep) || !existsSync(path) || !statSync(path).isFile()) return undefined;
  const real = realpathSync(path);
  const type = real.startsWith(root + sep) ? allowed(relative(root, real).split(sep).join("/")) : undefined;
  return type ? { path: real, type } : undefined;
}

const text = (value: unknown, field: string): string => {
  if (typeof value !== "string") throw new Refused(400, `${field} must be text`);
  return value;
};

function batchBTemplate(path: string): BatchBTemplate {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as BatchBTemplate;
  } catch (error) {
    throw new Refused(
      409,
      `the batch B template ${path} that batch_b names cannot be read: ${(error as Error).message}`,
    );
  }
}

function wholeNumber(value: unknown, field: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1)
    throw new Refused(400, `${field} must be a whole number from 1`);
  return value;
}

const reviewed = ({ review, queued, ...forecast }: { review: Review; queued: QueueEntry } & StartForecast) => ({
  ...review,
  ...forecastOf(forecast),
  ...(queued.state === "stopped" ? { still_stopped: queued.batch.name } : {}),
});

function stepNamed(
  store: string,
  asset: string,
  decision: string,
  { what, round, stage }: Record<string, unknown>,
): { round: string; stage: string } {
  if (what === undefined) {
    if (round === undefined && stage === undefined)
      throw new Refused(400, "name the round and the stage, or --what picture or model");
    return { round: text(round, "round"), stage: text(stage, "stage") };
  }
  const known = DECISIONS_OF_AN_ASSET.find((each) => each === what);
  if (!known || decision !== "redo" || round !== undefined || stage !== undefined)
    throw new Refused(400, "--what takes picture or model, for a redo that names no round and no stage");
  return stepToDecide(store, asset, known);
}

export async function stageReview(config: Config, body: unknown, agentTask?: string, said?: Said) {
  if (typeof body !== "object" || body === null) throw new Refused(400, "send a JSON object");
  const request = body as Record<string, unknown>;
  const decision = DECISIONS.find((known) => known === request.decision);
  if (!decision) throw new Refused(400, `decision must be one of ${DECISIONS.join(", ")}`);
  const comment = typeof request.comment === "string" ? request.comment : "";
  const asset = text(request.asset, "asset");
  try {
    const { round, stage } = stepNamed(config.store, asset, decision, request);
    const outputs = loadManifest(config.store, asset)?.rounds[round]?.stages?.[stage]?.outputs;
    const beforeWriting = (current: Outputs) => refuseUnseen(asset, request.seen, Object.values(current));
    if (outputs) beforeWriting(outputs);
    const seeds = stage === GATE_2_STAGE && decision === "approved" ? seedsOf(Object.keys(outputs ?? {})).size : 0;
    if (seeds > 1 && !config.batchB)
      throw new Refused(409, `a kept seed goes on to batch B, and no template is set: ${BATCH_B_FIRST}`);
    if (seeds > 0 && config.batchB)
      return reviewed(
        approveGate2(config.store, {
          asset,
          round,
          seed: wholeNumber(request.seed, "seed"),
          by: said?.by ?? chosenBy(agentTask, comment),
          words: said?.words,
          comment,
          batchB: batchBTemplate(config.batchB),
          beforeWriting,
          ...(agentTask ? { agentTask } : {}),
        }),
      );
    if (stage === WINNER_STAGE && decision === "approved")
      return reviewed(
        approveWinner(config.store, {
          asset,
          round,
          pick: wholeNumber(request.try, "try"),
          by: said?.by ?? chosenBy(agentTask, comment),
          words: said?.words,
          comment,
          beforeWriting,
          ...(agentTask ? { agentTask } : {}),
        }),
      );
    const isAChoice = decision === "approved" && !isOneOfTheTwoDecisions(config.store, asset, { round, stage });
    const by =
      decision === "qa-passed"
        ? (agentTask ?? OWNER)
        : isAChoice && !said
          ? chosenBy(agentTask, comment)
          : inThePersonsName(said, agentTask);
    const words = said?.words ? { words: said.words } : {};
    const forecast =
      decision === "redo" ? forecastStart(config.store, redoStages(config.store, asset, stage), 1, agentTask) : {};
    return {
      ...recordReview(config.store, { asset, round, stage, decision, comment, by, ...words }, new Date(), {
        beforeWriting,
      }),
      ...forecast,
    };
  } catch (error) {
    if (error instanceof AnotherIsRecorded) throw new Refused(503, error.message);
    if (error instanceof Refusal || error instanceof ContractError) throw new Refused(409, error.message);
    throw error;
  }
}

function batchATemplate(path: string): BatchATemplate {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as BatchATemplate;
  } catch (error) {
    throw new Refused(409, `the batch_a template cannot be read: ${(error as Error).message}`);
  }
}

export function pickProject(config: Config, asset: string): ProjectConfig {
  if (config.project) return config.project;
  if (madeWith(config.store, asset, GENERIC_PROJECT)) return GENERIC_PROJECT;
  throw new Refused(409, "this project has no project_config: batch A cannot be built");
}

export async function designPick(config: Config, body: unknown, agentTask?: string, said?: Said) {
  if (typeof body !== "object" || body === null) throw new Refused(400, "send a JSON object");
  const request = body as Record<string, unknown>;
  const design = request.design;
  if (typeof design !== "number" || !Number.isInteger(design) || design < 1)
    throw new Refused(400, "design must be a whole number from 1");
  try {
    const asset = text(request.asset, "asset");
    const by = inThePersonsName(said, agentTask);
    const round = text(request.round, "round");
    const beforeWriting = (current: Outputs) => {
      const shown = Object.entries(current).find(([path]) => path.endsWith(`/${designFile(design)}`));
      if (shown) refuseUnseen(asset, request.seen, [shown[1]]);
    };
    beforeWriting(loadManifest(config.store, asset)?.rounds[round]?.stages?.[PREVIEW_STAGE]?.outputs ?? {});
    const picked = pickDesign(config.store, {
      asset,
      round,
      design,
      by,
      words: said?.words,
      profile: pickProject(config, asset),
      replace: request.replace === true,
      restore: request.restore === true,
      beforeWriting,
      ...(config.batchA ? { batchA: batchATemplate(config.batchA) } : {}),
      ...(agentTask ? { agentTask } : {}),
    });
    const { not_copied, rounds_not_queued } = picked.review;
    const after = { ...(not_copied ? { not_copied } : {}), ...(rounds_not_queued ? { rounds_not_queued } : {}) };
    return picked.queued
      ? { batch: picked.queued.batch.name, ...after, ...forecastOf(picked) }
      : { batch: null, ...after, waiting: picked.waiting };
  } catch (error) {
    if (error instanceof AnotherIsRecorded) throw new Refused(503, error.message);
    if (error instanceof Refusal || error instanceof ContractError) throw new Refused(409, error.message);
    throw error;
  }
}

export function runEstimate(config: Config, query: URLSearchParams): RunEstimate | null {
  const asset = text(query.get("asset") ?? undefined, "asset");
  const stage = query.get("stage");
  try {
    if (stage) {
      const stages = redoStages(config.store, asset, stage);
      const alone = query.get("alone") === "true" ? stages.filter((run) => run.stage === stage) : stages;
      return estimate(readHistory(config.store), alone, 1);
    }
    return pickEstimate(config.store, {
      asset,
      round: text(query.get("round") ?? undefined, "round"),
      design: Number(query.get("design")),
      by: "owner",
      profile: pickProject(config, asset),
      ...(config.batchA ? { batchA: batchATemplate(config.batchA) } : {}),
    });
  } catch (error) {
    if (error instanceof Refusal || error instanceof ContractError) throw new Refused(409, error.message);
    throw error;
  }
}

async function refusingAs409<T>(work: () => T | Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof Refusal || error instanceof ContractError) throw new Refused(409, error.message);
    throw error;
  }
}

function requestOf(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null) throw new Refused(400, "send a JSON object");
  return body as Record<string, unknown>;
}

export function stageOnly(config: Config, body: unknown, agentTask?: string) {
  const request = requestOf(body);
  const asset = text(request.asset, "asset");
  const stage = text(request.stage, "stage");
  return refusingAs409(() => {
    const { queued, ...forecast } = queueStageOnly(config.store, { asset, stage }, agentTask);
    return { batch: queued.batch.name, ...forecast };
  });
}

export function stopAfter(config: Config, body: unknown) {
  const request = requestOf(body);
  const batch = text(request.batch, "batch");
  const stage = request.stage === undefined ? SHAPE_STAGE : text(request.stage, "stage");
  return refusingAs409(() => holdAfter(config.store, batch, stage));
}

export function stopWaitingForAGpu({ store }: Config) {
  const stopped = stopWaiting(store);
  if (stopped.length === 0) throw new Refused(409, "no run waits for a machine");
  return { stopped };
}

export function resumeRun(config: Config, body: unknown, agentTask?: string) {
  const batch = text(requestOf(body).batch, "batch");
  return refusingAs409(async () => ({
    resumed: batch,
    ...(await resumeWithForecast(config.store, batch, agentTask)),
  }));
}

const optionalText = (value: unknown, name: string) =>
  value === undefined || value === "" ? undefined : text(value, name);

export function rerunParams(config: Config, query: URLSearchParams) {
  const asset = text(query.get("asset") ?? undefined, "asset");
  const stage = text(query.get("stage") ?? undefined, "stage");
  const round = optionalText(query.get("round") ?? undefined, "round");
  return refusingAs409(() => rerunSource(config.store, { asset, stage, ...(round ? { round } : {}) }));
}

export function rerun(config: Config, body: unknown, agentTask?: string) {
  const request = requestOf(body);
  const asset = text(request.asset, "asset");
  const stage = text(request.stage, "stage");
  const round = optionalText(request.round, "round");
  if (typeof request.params !== "object" || request.params === null || Array.isArray(request.params))
    throw new Refused(400, "params must be a JSON object");
  const params = request.params as Record<string, unknown>;
  return refusingAs409(() => {
    const rerun = { asset, stage, params, ...(round ? { round } : {}) };
    const { queued, ...forecast } = queueRerun(config.store, rerun, agentTask);
    return { batch: queued.batch.name, ...forecast };
  });
}
