import { ROUTES, type Scope, startOf } from "./api.ts";
import type { Config } from "./config.ts";
import { home } from "./home.ts";
import { stillsMark } from "./model-previews.ts";
import { monitor } from "./monitor.ts";
import { forgetPictureSizes } from "./picture-size.ts";
import { graphAsked } from "./pipeline-track.ts";
import { forgetNewestPictures, reviewState } from "./review.ts";
import { pathPictures } from "./path-pictures.ts";
import {
  changesWithTheClock,
  gzippedSteps,
  nothingRead,
  readingTheStoreOnce,
  steps,
  stepsAsked,
  type StoreRead,
  workflow,
} from "./steps.ts";
import { signatureOf } from "./store-signature.ts";
import { tagOf } from "./tag.ts";

const CLOCK_KEPT_MS = 4000;

const MONITOR_SHARED_MS = 4000;

export type Answer = { body: string | Buffer; tag: string };
type KeptAnswer = Answer & { mark: string };
type Kept = { signature: string; at: number; read: StoreRead; answers: Map<string, KeptAnswer> };

function homePage({ dashboard, config }: Scope) {
  const report = steps(config);
  const flow = workflow(config);
  return home({
    projectId: config.id,
    projects: dashboard.projects.map((project) => ({ id: project.id, title: project.name })),
    assets: report.assets,
    rentalsEnabled: report.rentals.enabled,
    gates: flow.gates,
    positions: flow.assets,
    madeAgain: report.made_again,
  });
}

const FROM_THE_STORE = {
  summary: ROUTES["GET /api/summary"],
  "start of one project": ({ config }: Scope) => startOf(config),
  steps: (scope: Scope, query: URLSearchParams) =>
    query.size ? stepsAsked(scope.config, query) : ROUTES["GET /api/steps"](scope),
  workflow: ROUTES["GET /api/workflow"],
  "workflow/graph": ({ config }: Scope, query: URLSearchParams) => graphAsked(config, query),
  paths: (scope: Scope, query: URLSearchParams) =>
    query.has("pictures") ? pathPictures(scope.config) : ROUTES["GET /api/paths"](scope),
  board: ROUTES["GET /api/board"],
  inbox: ROUTES["GET /api/inbox"],
  review: ({ config }: Scope) => reviewState(config),
  home: homePage,
};
const FROM_THE_MACHINE_TOO = {
  status: ROUTES["GET /api/status"],
  monitor: ({ config }: Scope) => monitor(config),
};

type FromTheStore = keyof typeof FROM_THE_STORE;
export type ReportName = FromTheStore | keyof typeof FROM_THE_MACHINE_TOO | "steps, gzipped" | "live";

const keptByProject = new Map<string, Kept>();

function isCurrent(kept: Kept, signature: string): boolean {
  if (kept.signature !== signature) return false;
  const isOld = Date.now() - kept.at >= CLOCK_KEPT_MS;
  return !(isOld && [...kept.read.reports.values()].some(changesWithTheClock));
}

export function keptFor({ dashboard, config }: Scope, writes: number, files = signatureOf(config)): Kept {
  const signature = `${writes} ${files} ${JSON.stringify(dashboard)}`;
  const kept = keptByProject.get(config.id);
  if (kept && isCurrent(kept, signature)) return kept;
  forgetNewestPictures();
  forgetPictureSizes();
  const fresh = { signature, at: Date.now(), read: nothingRead(), answers: new Map() };
  keptByProject.set(config.id, fresh);
  return fresh;
}

const tagged = (body: Answer["body"]): Answer => ({ body, tag: tagOf(body) });

function keptAnswer({ answers }: Kept, name: string, make: () => Answer["body"], mark = ""): Answer {
  const known = answers.get(name);
  const answer = known?.mark === mark ? known : { ...tagged(make()), mark };
  answers.set(name, answer);
  return answer;
}

const SHOWS_MODELS = new Set<FromTheStore>(["board", "inbox", "paths"]);

const isFromTheStore = (name: ReportName): name is FromTheStore => Object.hasOwn(FROM_THE_STORE, name);

const answerFromTheStore = (kept: Kept, name: FromTheStore, scope: Scope, query = "") =>
  keptAnswer(
    kept,
    `${name}?${query}`,
    () => JSON.stringify(FROM_THE_STORE[name](scope, new URLSearchParams(query))),
    SHOWS_MODELS.has(name) ? stillsMark() : "",
  );

const monitors = new Map<string, { at: number; state: ReturnType<typeof monitor> }>();

function monitorOfEveryOpenPage(config: Config) {
  const known = monitors.get(config.id);
  if (known && Date.now() - known.at < MONITOR_SHARED_MS) return known.state;
  const state = monitor(config);
  monitors.set(config.id, { at: Date.now(), state });
  return state;
}

function liveUpdate(kept: Kept, scope: Scope, device: unknown): string {
  const { config } = scope;
  const rest = { monitor: monitorOfEveryOpenPage(config), device };
  return `{"summary":${answerFromTheStore(kept, "summary", scope).body},${JSON.stringify(rest).slice(1)}`;
}

export function answerReport(
  kept: Kept,
  name: ReportName,
  scope: Scope,
  { device, query }: { device?: unknown; query?: string } = {},
): Answer {
  const isFirstReport = kept.read.reports.size === 0;
  const answer = readingTheStoreOnce(() => {
    if (name === "live") return tagged(liveUpdate(kept, scope, device));
    if (name === "steps, gzipped") return keptAnswer(kept, name, () => gzippedSteps(scope.config));
    if (isFromTheStore(name)) return answerFromTheStore(kept, name, scope, query);
    return tagged(JSON.stringify(FROM_THE_MACHINE_TOO[name](scope)));
  }, kept.read);
  if (isFirstReport) kept.at = Date.now();
  return answer;
}
