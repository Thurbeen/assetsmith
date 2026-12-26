import { readFileSync } from "node:fs";
import { userInfo } from "node:os";
import { parseArgs } from "node:util";
import { projectsConfigFile } from "../../core/src/bulk.ts";
import { capabilityLines, CORE_CLI } from "../../core/src/capabilities.ts";
import { envVar, NAME } from "../../core/src/compat.ts";
import { ContractError } from "../../core/src/contract.ts";
import { fleetPublisher, silent } from "../../core/src/runner/events.ts";
import { queueOnHold } from "../../core/src/runner/hold.ts";
import { estimateLine, forecastLines, type RunEstimate, type StartForecast } from "../../core/src/estimate.ts";
import type { Starter } from "../../core/src/rental/allowance.ts";
import { agentNamed, COMMAND_LINE_AGENT, takeRunStarter } from "../../core/src/run-starter.ts";
import { rerunsAnOwnStep } from "../../core/src/own-step.ts";
import { queueBatch, runLocally } from "../../core/src/runner/local.ts";
import { readQueue, Refusal } from "../../core/src/runner/queue.ts";
import type { QueueEntry } from "../../core/src/runner/schema.ts";
import { batchNamed, batchTitles, type TitleOf } from "../../core/src/runner/titles.ts";
import { ALL_LOCAL } from "../../core/src/runner/which-batches.ts";
import {
  EXIT_LISTED,
  leftOutOfAllLocal,
  type Listing,
  listingLines,
  listInsteadOfStarting,
} from "../../core/src/ready-batches.ts";
import { SHAPE_STAGE } from "../../core/src/seeds.ts";
import { queueLines, queueReport } from "../../core/src/runner/status.ts";
import { stopBatch } from "../../core/src/runner/stop.ts";
import { type Input, ROUTES, type Route, type Scope } from "./api.ts";
import { removedNoun } from "../../core/src/removed-commands.ts";
import { proposeReady, proposeRows } from "./proposing.ts";
import { configPath, controlOf, loadDashboard } from "./config.ts";
import { CURRENT_COMMAND } from "./asset-current.ts";
import { ASSET_COMMANDS } from "./asset-commands.ts";
import { assetLine } from "./asset-line.ts";
import { CORE_COMMANDS } from "./core-commands.ts";
import { DECISIONS_OF_AN_ASSET, isOneOfTheTwoDecisions, stepToDecide } from "../../core/src/asked-steps.ts";
import { PREVIEW_STAGE } from "../../core/src/designs.ts";
import { SESSION_NAME, SESSION_NAME_RULE } from "../../core/src/said.ts";
import { asShown, CHAT_DECISIONS, decidedByThePersonIn } from "./chat-decisions.ts";
import { DISMISS_COMMAND } from "./dismiss-command.ts";
import { LINK_COMMANDS } from "./link-commands.ts";
import { PERSON_COMMANDS } from "./person-commands.ts";
import { type DryRunReport, dryRunLines, dryRunOf } from "./dry-run.ts";
import { edits, jsonFile } from "./input.ts";
import {
  configProblem,
  projectLines,
  type RunAnswer,
  runAnswerLines,
  runCommandsIn,
  settingsLines,
  withFixes,
} from "./lines.ts";
import { isKnownPerson } from "./access.ts";
import { Refused } from "./review.ts";
import { gateLines, gatesWaiting, locatedSteps, locatedTimeline, stepLines, timelineLines } from "./pictures.ts";
import { commandIn, missingStore } from "./scope.ts";
import { settingsAction } from "./settings.ts";
import { REGENERATE_COMMANDS } from "./regenerate-commands.ts";
import { STEP_COMMANDS } from "./step-commands.ts";
import { assetSheet, compareSheet, lineSheet, previewSheet, sheetLines } from "./sheet.ts";
import { MISSING_FILES } from "./missing-files.ts";
import { AS_STATED, recordStated } from "./stated.ts";
import { pathLines, type Status, statusLines } from "./status.ts";

const EXIT_REFUSED = 1;
const EXIT_USAGE = 2;
const EXIT_CRASHED = 3;

export const OPTIONS = {
  config: { type: "string" },
  store: { type: "string" },
  project: { type: "string" },
  name: { type: "string" },
  profile: { type: "string" },
  bulk: { type: "string" },
  reason: { type: "string" },
  comment: { type: "string" },
  seed: { type: "string" },
  try: { type: "string" },
  set: { type: "string", multiple: true },
  provider: { type: "string" },
  label: { type: "string" },
  "base-url": { type: "string" },
  ceiling: { type: "string" },
  title: { type: "string" },
  group: { type: "string" },
  note: { type: "string" },
  source: { type: "string" },
  tag: { type: "string", multiple: true },
  take: { type: "string", multiple: true },
  kind: { type: "string" },
  type: { type: "string" },
  still: { type: "string" },
  picture: { type: "string" },
  "made-with": { type: "string" },
  licence: { type: "string" },
  prompt: { type: "string" },
  use: { type: "string", multiple: true },
  all: { type: "boolean" },
  family: { type: "string" },
  subject: { type: "string" },
  pose: { type: "string" },
  designs: { type: "string" },
  round: { type: "string" },
  check: { type: "boolean", default: false },
  "wait-for-gpu": { type: "boolean" },
  session: { type: "string" },
  "dry-run": { type: "boolean" },
  hold: { type: "boolean" },
  list: { type: "string" },
  asset: { type: "string", multiple: true },
  gpu: { type: "string" },
  "any-gpu": { type: "boolean" },
  "max-price": { type: "string" },
  "max-cost": { type: "string" },
  hours: { type: "string" },
  revision: { type: "string" },
  version: { type: "string" },
  "as-written": { type: "boolean" },
  tool: { type: "string" },
  from: { type: "string" },
  input: { type: "string", multiple: true },
  placement: { type: "string" },
  "new-seed": { type: "boolean" },
  request: { type: "string" },
  what: { type: "string" },
  words: { type: "string" },
  listed: { type: "string" },
  seen: { type: "string" },
  sheet: { type: "boolean" },
  again: { type: "boolean" },
  newest: { type: "boolean" },
  "confirm-empty": { type: "boolean", default: false },
  json: { type: "boolean", default: false },
  text: { type: "boolean" },
  help: { type: "boolean", short: "h", default: false },
} as const;

const TAKEN_BY: Record<string, string[]> = {
  all: ["asset create-listed", "batch run", "approve"],
  family: ["asset dismiss"],
  "dry-run": ["batch run", "asset regenerate", "approve"],
  hold: ["batch add", "final queue"],
  list: ["final queue"],
  asset: ["final queue"],
  gpu: ["final queue", "step run"],
  "any-gpu": ["final queue"],
  "max-price": ["final queue"],
  "max-cost": ["final queue"],
  type: ["asset list"],
  still: ["asset add-model"],
  picture: ["asset add-model"],
  "made-with": ["asset add-model"],
  licence: ["asset add-model"],
  hours: ["rental grant"],
  revision: ["final queue"],
  version: ["asset steps", "asset regenerate"],
  "as-written": ["final queue"],
  tool: ["step run"],
  from: ["step run", "asset regenerate"],
  "new-seed": ["asset regenerate"],
  request: ["asset regenerate"],
  what: ["review redo"],
  words: [
    "asset go-on",
    "approve",
    "approve undo",
    "review approve",
    "review redo",
    "gate pick",
    "gate repick",
    "gate restore",
    "asset current",
  ],
  listed: ["approve"],
  seen: ["review approve", "review redo", "gate pick", "gate repick", "gate restore"],
  input: ["step run"],
  placement: ["step run"],
  sheet: ["asset compare"],
  again: ["asset stills", "batch run"],
  newest: ["asset current"],
};

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>["values"];

class Usage extends Error {}

type Call = { args: string[]; values: Values; scope: () => Scope; startedOnThePageBy?: string };

export type Command = {
  usage: string;
  help: string;
  route?: Route;
  run: (call: Call) => unknown;
  line: (result: never, titleOf: TitleOf) => string;
  failed?: (result: never) => boolean;
  exit?: (result: never) => number | undefined;
};

const arity = (usage: string, name: string) => {
  const words = usage
    .split(" ")
    .slice(name.split(" ").length)
    .filter((word) => word !== "--");
  const fewest = words.filter((word) => !word.startsWith("[")).length;
  return [fewest, words.some((word) => /\.\.\.\]?$/.test(word)) ? Infinity : words.length] as const;
};

function runCommandLines(result: DryRunReport | Listing | RunAnswer, titleOf: TitleOf): string[] {
  if ("dry_run" in result) return dryRunLines(result, titleOf);
  return "ready" in result ? listingLines(result) : runAnswerLines(result, titleOf);
}

const store = (call: Call) => call.scope().config.store;

function fileBytes(path: string): Uint8Array {
  try {
    return new Uint8Array(readFileSync(path));
  } catch (error) {
    throw new Refusal(`cannot read the file ${path}: ${(error as Error).message}`);
  }
}

const onRoute = <Name extends Route>(route: Name, run: (operation: (typeof ROUTES)[Name], call: Call) => unknown) => ({
  route,
  run: (call: Call) => run(ROUTES[route], call),
});

const DESIGN = /^(?:design-)?([1-9][0-9]*)(?:\.png)?$/;

function designNumber(design = ""): number {
  const number = DESIGN.exec(design)?.[1];
  if (!number) throw new Usage(`${design} is not a design: type its number, such as 2, or its file name`);
  return Number(number);
}

const pick = (command: string, replace: boolean, restore: boolean) =>
  onRoute("POST /api/designs/pick", (operation, call) => {
    const [asset = "", round = "", name] = call.args;
    const design = designNumber(name);
    const said = decidedByThePersonIn(call, command);
    const seen = asShown(call, { asset, round, stage: PREVIEW_STAGE, design });
    return operation({ ...call.scope(), said }, { asset, round, design, replace, restore, ...seen });
  });

function decidedHere(call: Call, decision: string) {
  const [asset = "", round = "", stage = ""] = call.args;
  const what = DECISIONS_OF_AN_ASSET.find((each) => each === call.values.what);
  const step = what ? stepToDecide(store(call), asset, what) : { round, stage };
  const isOwnChoice =
    decision === "approved" && !call.values.words?.trim() && !isOneOfTheTwoDecisions(store(call), asset, step);
  const said = isOwnChoice
    ? {}
    : { said: decidedByThePersonIn(call, decision === "approved" ? "review approve" : "review redo") };
  return { said, seen: asShown(call, { asset, ...step, isOwnChoice }) };
}

const review = (decision: string) =>
  onRoute("POST /api/stage-reviews", (operation, call) => {
    const { args, values, scope } = call;
    const [asset, round, stage] = args;
    const { said, seen } = decision === "qa-passed" ? {} : decidedHere(call, decision);
    return operation(
      { ...scope(), ...said },
      {
        ...seen,
        asset,
        round,
        stage,
        decision,
        comment: values.comment ?? "",
        ...(values.what === undefined ? {} : { what: values.what }),
        ...(values.seed === undefined ? {} : { seed: Number(values.seed) }),
        ...(values.try === undefined || values.try === "best" ? {} : { try: Number(values.try) }),
      },
    );
  });

function agentTaskOf(env: NodeJS.ProcessEnv, session?: string) {
  const name = session?.trim();
  if (name && !SESSION_NAME.test(name)) throw new Usage(SESSION_NAME_RULE);
  if (env.FLEET_TASK) return `Fleet Task ${env.FLEET_TASK}`;
  return name ? `session ${name}` : COMMAND_LINE_AGENT;
}

function starterOf({ scope, values, startedOnThePageBy: who }: Call): Starter {
  const { config, env, agentTask = COMMAND_LINE_AGENT } = scope();
  const isAnAgent = Boolean(env.FLEET_TASK || values.session);
  return who && !isAnAgent && isKnownPerson(who, controlOf(config)) ? { kind: "person", who } : agentNamed(agentTask);
}

const withForecast =
  <Result>(line: (result: Result, titleOf: TitleOf) => string) =>
  (result: Result & StartForecast, titleOf: TitleOf) =>
    [line(result, titleOf), ...forecastLines(result)].join("\n");

const ROOT_KEYS: Record<string, string> = { store: "store", bulk: "bulk", "bulk-root": "bulkRoot" };

const titled = (document: unknown, title: string | undefined): unknown =>
  title === undefined || typeof document !== "object" || document === null ? document : { ...document, title };

const estimated = (result: RunEstimate | null) => (result ? estimateLine(result) : "nothing would run");

type AfterAReview = { not_copied?: string; rounds_not_queued?: string };
const whatDidNotFollow = ({ not_copied: notCopied, rounds_not_queued: notQueued }: AfterAReview) => [
  ...(notCopied ? [`not every picture was copied into the project folder: ${notCopied}`] : []),
  ...(notQueued ? [`no adapter round was queued: ${notQueued}`] : []),
];

const picked = withForecast((result: { batch: string | null; waiting?: string } & AfterAReview, titleOf) =>
  [
    result.batch ? `picked: batch ${titleOf(result.batch)} queued` : `picked: ${result.waiting}`,
    ...whatDidNotFollow(result),
  ].join("\n"),
);

const batchQueued = withForecast((result: { batch: string }, titleOf) => `batch ${titleOf(result.batch)} queued`);

type Decided = {
  asset: string;
  decision: string;
  still_stopped?: string;
  current_version?: number | null;
  current_version_unknown?: string;
} & AfterAReview;
const decided = withForecast(({ asset, decision, still_stopped: batch, current_version: current, ...after }: Decided) =>
  [
    batch ? `${decision}; batch ${batch} is still stopped: ${NAME} batch resume ${batch}` : decision,
    ...(current ? [`Version ${current} is the current version of ${asset}: this review does not change that`] : []),
    ...whatDidNotFollow(after),
    ...(after.current_version_unknown ? [`the current version is not known: ${after.current_version_unknown}`] : []),
  ].join("\n"),
);

export const COMMANDS: Record<string, Command> = {
  capabilities: {
    usage: "capabilities",
    help: "everything the tool can do, by area: each capability's page, file, command and route; run it with --json first",
    ...onRoute("GET /api/capabilities", (operation) => operation()),
    line: () => capabilityLines(NAME, CORE_CLI).join("\n"),
  },
  status: {
    usage: "status",
    help: "one answer: what runs, what waits and for whom, what failed and why, each with the command that comes next, and what rentals cost against their limits",
    ...onRoute("GET /api/status", (operation, { scope }) => operation(scope())),
    line: (result: Status, titleOf) => statusLines(result, new Date(), titleOf).join("\n"),
  },
  "project list": {
    usage: "project list",
    help: "the projects of the dashboard config",
    ...onRoute("GET /api/projects", (operation, { scope }) => operation(scope())),
    line: (result: { projects: { id: string }[] }) => result.projects.map((p) => p.id).join("\n"),
  },
  "project show": {
    usage: "project show",
    help: "the project's summary: its kinds and what waits for review",
    ...onRoute("GET /api/summary", (operation, { scope }) => operation(scope())),
    line: projectLines,
  },
  "project create": {
    usage: "project create ID",
    help: "add a project with --name NAME --profile PROFILE --store PATH [--bulk PATH], as the setup wizard does; an app already running shows it after its next start",
    ...onRoute("POST /api/onboarding/project", (operation, { args: [id], values }) =>
      operation(
        { configFile: configPath(values.config) ?? projectsConfigFile(process.env), env: process.env, running: false },
        { id, name: values.name, profile: values.profile, store: values.store, bulk: values.bulk },
      ),
    ),
    line: (result: { id: string }) => `project ${result.id} created`,
  },
  "batch list": {
    usage: "batch list",
    help: "the batches in the queue and their state",
    run: (call) => queueReport(store(call)),
    line: (result: ReturnType<typeof queueReport>) => queueLines(result).join("\n"),
  },
  "batch add": {
    usage: "batch add FILE",
    help: "check a batch file and put it in the queue; --title TEXT is what people read instead of its name, made from its steps and assets when left out; --hold queues it on hold: nothing of it runs until it is released with batch resume, and a run an agent starts is still held to the agent cap",
    run: (call) => {
      const file = call.args[0] as string;
      const document = titled(jsonFile(file), call.values.title);
      const titleOf = (name: string) => batchTitles(readQueue(store(call))).get(name) ?? name;
      if (call.values.hold) {
        const { batch, state } = queueOnHold(store(call), document, file);
        return {
          added: batch.name,
          title: titleOf(batch.name),
          state,
          release: commandIn(call.scope(), `batch resume ${batch.name}`),
        };
      }
      const { queued, ...forecast } = queueBatch(store(call), document, file, call.scope().agentTask);
      return { added: queued.batch.name, title: titleOf(queued.batch.name), state: queued.state, ...forecast };
    },
    line: withForecast(
      ({ title, state, release }: { title: string; state: string; release?: string }) =>
        `batch ${title}: ${release ? `on hold, ${release} releases it` : state}`,
    ),
  },
  "batch run": {
    usage: "batch run [BATCH]",
    help: "run every job of BATCH that can start; without BATCH it starts nothing, lists the ready batches with what they would cost and exits 4; --all runs every ready batch that rents nothing and names the ones it leaves out: a batch that rents starts only by its name, when the store's settings allow it; a batch whose work later batches made is refused by its name and left out by --all, and BATCH --again makes it once more; with --wait-for-gpu the run waits for a GPU type the provider has none of; --dry-run says what would start, what it would rent and cost against each limit, and what would refuse it, and does none of it",
    run: async (call): Promise<DryRunReport | Listing | RunAnswer> => {
      const [batch] = call.args;
      const { all } = call.values;
      if (batch !== undefined && all) throw new Usage("batch run takes a BATCH or --all, not both");
      const again = call.values.again ?? false;
      if (again && batch === undefined) throw new Usage("--again needs the name of the BATCH it makes once more");
      const which = batch ?? (all ? ALL_LOCAL : undefined);
      if (call.values["dry-run"]) return dryRunOf(call.scope(), which, [], { again });
      const commands = runCommandsIn(call.scope(), true);
      if (which === undefined) return listInsteadOfStarting(store(call), commands);
      const report = await runLocally(store(call), which, (message) => console.error(`${NAME}: ${message}`), {
        waitForGpu: call.values["wait-for-gpu"] ?? false,
        again,
        startedBy: starterOf(call),
      });
      const answer = { started: true as const, ...withFixes(call.scope(), report) };
      return all ? { ...answer, left: leftOutOfAllLocal(store(call), commands) } : answer;
    },
    line: (result: DryRunReport | Listing | RunAnswer, titleOf) => runCommandLines(result, titleOf).join("\n"),
    failed: (result: DryRunReport | Listing | RunAnswer) => "ok" in result && !result.ok,
    exit: (result: DryRunReport | Listing | RunAnswer) => ("ready" in result ? EXIT_LISTED : undefined),
  },
  "batch stop-waiting": {
    usage: "batch stop-waiting",
    help: "end the wait of a run that has no rented machine yet",
    ...onRoute("POST /api/runs/stop-waiting", (operation, { scope }) => operation(scope())),
    line: (result: { stopped: string[] }) => `stopped waiting: ${result.stopped.join(", ")}`,
  },
  "batch stop": {
    usage: "batch stop BATCH",
    help: "stop a batch with --reason TEXT, started or not: no run starts its jobs, its running stages become stopped and its job folders are kept",
    run: async (call) => {
      if (!call.values.reason?.trim()) throw new Usage("batch stop needs --reason TEXT");
      const [batch] = call.args as [string];
      return {
        stopped: batch,
        jobs: await stopBatch(store(call), batch, call.values.reason, fleetPublisher() ?? silent),
      };
    },
    line: (result: { stopped: string }, titleOf) => `batch ${titleOf(result.stopped)}: stopped`,
  },
  "batch resume": {
    usage: "batch resume BATCH",
    help: "clear a stop, or release a batch held after a stage: batch run BATCH then starts its held jobs",
    ...onRoute("POST /api/batches/resume", (operation, { args: [batch], scope }) => operation(scope(), { batch })),
    line: withForecast((result: { resumed: string }, titleOf) => `batch ${titleOf(result.resumed)}: resumed`),
  },
  "batch stop-after": {
    usage: "batch stop-after BATCH [STAGE]",
    help: `end the batch's run once STAGE (default ${SHAPE_STAGE}) is done; the later stages stay held until batch resume`,
    ...onRoute("POST /api/batches/stop-after", (operation, { args: [batch, stage], scope }) =>
      operation(scope(), { batch, ...(stage === undefined ? {} : { stage }) }),
    ),
    line: (result: { batch: string; stop_after: string }, titleOf) =>
      `batch ${titleOf(result.batch)}: stops after ${result.stop_after}`,
  },
  "batch only": {
    usage: "batch only ASSET STAGE",
    help: "queue STAGE for ASSET alone; it is refused, with the input it lacks, when an earlier stage is not produced, and nothing after it is queued",
    ...onRoute("POST /api/stages/only", (operation, { args: [asset, stage], scope }) =>
      operation(scope(), { asset, stage }),
    ),
    line: batchQueued,
  },
  "batch rerun-params": {
    usage: "batch rerun-params ASSET STAGE [ROUND]",
    help: "the params a rerun of STAGE starts from: those of its record in ROUND, else in the version a person keeps as current, else in the newest round that produced it",
    ...onRoute("GET /api/stages/rerun", (operation, { args: [asset, stage, round], scope }) =>
      operation(scope(), { asset, stage, ...(round === undefined ? {} : { round }) }),
    ),
    line: (result: { round: string; params: Record<string, unknown> }) =>
      `round ${result.round}: ${JSON.stringify(result.params)}`,
  },
  "batch rerun": {
    usage: "batch rerun ASSET STAGE [ROUND]",
    help: "queue STAGE of ASSET again, as a new round, with the params of batch rerun-params and each --set KEY=VALUE (a JSON value, else text) laid over them; nothing earlier is overwritten, and the same params are refused",
    ...onRoute("POST /api/stages/rerun", (operation, { args: [asset = "", stage = "", round], values, scope }) => {
      const source = { asset, stage, ...(round === undefined ? {} : { round }) };
      const asTyped = () => rerunsAnOwnStep(scope().config.store, source);
      return operation(scope(), { ...source, params: edits(values.set ?? [], { asTyped }) });
    }),
    line: batchQueued,
  },
  "board show": {
    usage: "board show",
    help: "the paths the batches make: a block per path with its steps and their counts, and its batches and where each stands",
    ...onRoute("GET /api/paths", (operation, { scope }) => operation(scope())),
    line: pathLines,
  },
  "gate list": {
    usage: "gate list",
    help: "every step that waits for a decision, with its assets and the absolute path of each picture its batch made",
    run: ({ scope }) => gatesWaiting(scope().config, ROUTES["GET /api/status"](scope())),
    line: gateLines,
  },
  "gate pick": {
    usage: "gate pick ASSET ROUND DESIGN",
    help: "pick a preview design at gate 1; batch A is queued when rentals are allowed",
    ...pick("gate pick", false, false),
    line: picked,
  },
  "gate repick": {
    usage: "gate repick ASSET ROUND DESIGN",
    help: "pick again when the current pick already started: replaces it and stops its batch A, keeping its outputs",
    ...pick("gate repick", true, false),
    line: picked,
  },
  "gate restore": {
    usage: "gate restore ASSET ROUND DESIGN",
    help: "make an earlier pick lead again; like repick, it replaces a pick that already started",
    ...pick("gate restore", true, true),
    line: picked,
  },
  "review approve": {
    usage: "review approve ASSET ROUND STAGE",
    help: "approve a stage [--comment TEXT] [--seed N at gate 2] [--try N, or --try best, for the winner]; a step that is neither the picture nor the 3D result is the caller's own choice: it needs --comment, is recorded under the caller's name, and is no approval",
    ...review("approved"),
    line: decided,
  },
  "review redo": {
    usage: "review redo ASSET [ROUND] [STAGE]",
    help: "send a stage back to be redone [--comment TEXT], or with --what picture or --what model the picture or the 3D result that Review asks about, else the newest one; neither approves the other",
    ...review("redo"),
    line: decided,
  },
  "review pass": {
    usage: "review pass ASSET ROUND STAGE",
    help: "pass a QA gate, as the app's QA button does [--comment TEXT]",
    ...review("qa-passed"),
    line: decided,
  },
  "estimate pick": {
    usage: "estimate pick ASSET ROUND DESIGN",
    help: "what a gate pick would run, where, about how long and what it costs, from the store's history",
    ...onRoute("GET /api/estimate", (operation, { args: [asset, round, design], scope }) =>
      operation(scope(), { asset, round, design: designNumber(design) } as Input),
    ),
    line: estimated,
  },
  "estimate redo": {
    usage: "estimate redo ASSET STAGE",
    help: "what a redo of STAGE would run again, from the store's history",
    ...onRoute("GET /api/estimate", (operation, { args: [asset, stage], scope }) =>
      operation(scope(), { asset, stage } as Input),
    ),
    line: estimated,
  },
  "estimate only": {
    usage: "estimate only ASSET STAGE",
    help: "what running STAGE of ASSET alone would cost, from the store's history",
    ...onRoute("GET /api/estimate", (operation, { args: [asset, stage], scope }) =>
      operation(scope(), { asset, stage, alone: "true" } as Input),
    ),
    line: estimated,
  },
  "run list": {
    usage: "run list",
    help: "every run of every asset and the state of its steps, with the absolute path of each file",
    ...onRoute("GET /api/steps", (operation, { scope }) => locatedSteps(scope().config, operation(scope()))),
    line: (result: Parameters<typeof stepLines>[0]) => stepLines(result),
  },
  "run show": {
    usage: "run show ASSET",
    help: "one asset: its runs and the state of each step, with the model, the place, the time and the cost each step recorded, its rounds of views, its preview designs and its models by round, with the absolute path of each file",
    run: ({ args: [id], scope }) => {
      const timeline = ROUTES["GET /api/asset"](scope(), { id });
      return locatedTimeline(scope().config, timeline, ROUTES["GET /api/steps"](scope()));
    },
    line: timelineLines,
  },
  "sheet previews": {
    usage: "sheet previews [ASSET...]",
    help: "one PNG of the preview designs, a row per asset and a numbered cell per design of its newest round, or of --round ROUND; without ASSET, every asset that has one",
    run: ({ args, values, scope }) => previewSheet(scope().config, args, values.round),
    line: sheetLines,
  },
  "sheet compare": {
    usage: "sheet compare ASSET ROUND ROUND",
    help: "one PNG of two preview rounds of an asset, side by side, a row per design",
    run: ({ args: [asset, left, right], scope }) =>
      compareSheet(scope().config, asset as string, [left as string, right as string]),
    line: sheetLines,
  },
  "sheet asset": {
    usage: "sheet asset ASSET",
    help: "one PNG of the pictures of the current version of an asset after its previews: concept, views and renders, by stage and view",
    run: ({ args: [asset], scope }) => assetSheet(scope().config, asset as string),
    line: sheetLines,
  },
  "sheet versions": {
    usage: "sheet versions ASSET",
    help: "one PNG of every version of an asset, oldest first, four in a row, each with its number, its state and the preview of its furthest result",
    run: ({ args: [asset = ""], scope }) => lineSheet(scope().config, asset, assetLine(scope(), asset).versions),
    line: sheetLines,
  },
  "settings get": {
    usage: "settings get",
    help: "the settings the app shows: whether rentals are on, their ceiling and the rental key's state",
    ...onRoute("GET /api/settings", (operation, { scope }) => operation(scope())),
    line: settingsLines,
  },
  "settings set": {
    usage: "settings set KEY VALUE",
    help: "settings set rentals off, or move a root: settings set store|bulk|bulk-root PATH [--check] [--confirm-empty]; a person switches rentals on, on the page or by typing rental on in a terminal",
    run: (call) => {
      const [key = "", value] = call.args;
      if (key === "rentals" && value === "on")
        throw new Refused(
          403,
          `only a person switches rentals on: in the app's Settings, or by typing ${NAME} rental on in a terminal of their own`,
        );
      const root = ROOT_KEYS[key];
      if (!root && !(key === "rentals" && value === "off"))
        throw new Usage("settings set takes rentals off, or store, bulk or bulk-root and a folder");
      const { dashboard, config, env } = call.scope();
      const [action, body] = root
        ? ["roots", { [root]: value, check: call.values.check, confirmEmpty: call.values["confirm-empty"] }]
        : ["rentals", { enabled: false }];
      return settingsAction(dashboard, config, config.control, `cli:${userInfo().username}`, action, body, env);
    },
    line: (result: { ok: boolean; problems?: string[] }) =>
      result.ok ? "done" : `refused: ${(result.problems ?? []).join("; ")}`,
    failed: (result: { ok: boolean }) => !result.ok,
  },
};

const RENTAL_ACCOUNT_VERBS = ["list", "add", "key", "test", "enable", "disable", "remove"];

type RentalState = Awaited<ReturnType<(typeof ROUTES)["GET /api/settings/rental"]>>;

const rentalChange = (call: Call, action: string, body: unknown) => {
  const { dashboard, config, env, agentTask } = call.scope();
  return settingsAction(
    dashboard,
    config,
    config.control,
    `cli:${userInfo().username}`,
    `rental/${action}`,
    body,
    env,
    agentTask,
  );
};

const readStdin = (): string => {
  try {
    return readFileSync(0, "utf8").trim();
  } catch {
    throw new Usage("rental account key reads the key on stdin");
  }
};

function rentalAccount(call: Call) {
  const [verb = "", id] = call.args;
  if (!RENTAL_ACCOUNT_VERBS.includes(verb)) throw new Usage(`rental account takes ${RENTAL_ACCOUNT_VERBS.join(", ")}`);
  if (verb === "list") return ROUTES["GET /api/settings/rental"](call.scope());
  if (!id) throw new Usage(`rental account ${verb} needs an account id`);
  if (verb === "add") {
    const ceiling = call.values.ceiling === undefined ? undefined : Number(call.values.ceiling);
    if (ceiling !== undefined && !Number.isFinite(ceiling)) throw new Usage("--ceiling takes a number of USD");
    return rentalChange(call, "accounts", {
      id,
      provider: call.values.provider ?? "",
      ...(call.values.label === undefined ? {} : { label: call.values.label }),
      ...(call.values["base-url"] === undefined ? {} : { baseUrl: call.values["base-url"] }),
      ...(ceiling === undefined ? {} : { ceiling }),
    });
  }
  return rentalChange(call, `accounts/${encodeURIComponent(id)}/${verb}`, verb === "key" ? { key: readStdin() } : {});
}

const accountLine = (account: RentalState["accounts"][number]) =>
  `${account.id}  ${account.provider}  key ${account.key}  ${account.enabled ? "enabled" : "disabled"}  spent $${account.spent.toFixed(2)}${account.ceiling === null ? "" : ` of $${account.ceiling}`}`;

COMMANDS["rental provider"] = {
  usage: "rental provider list",
  help: "the GPU providers this build has an adapter for",
  run: async (call) => {
    if (call.args[0] !== "list") throw new Usage("rental provider takes list");
    return (await ROUTES["GET /api/settings/rental"](call.scope())).providers;
  },
  line: (providers: { id: string; label: string }[]) => providers.map((p) => `${p.id}  ${p.label}`).join("\n"),
};
COMMANDS["rental account"] = {
  usage: "rental account list|add|key|test|enable|disable|remove [ID]",
  help: "the rental accounts: list; add ID --provider P [--label L] [--base-url URL] [--ceiling USD]; key ID reads the key on stdin into the keychain; test ID checks the key and rents nothing; enable, disable or remove ID",
  run: rentalAccount,
  line: (result: RentalState | { ok: boolean; message?: string }) =>
    "accounts" in result ? result.accounts.map(accountLine).join("\n") : (result.message ?? "done"),
};
COMMANDS["rental order"] = {
  usage: "rental order ID...",
  help: "the order the rental accounts are asked in",
  run: (call) => rentalChange(call, "order", { order: call.args }),
  line: (result: { order: string[] }) => result.order.join(" "),
};

type EntryLine = {
  id: string;
  short: string;
  title: string;
  kind: string;
  state: string;
  group: string;
  pinned: boolean;
};

const entryLine = ({ short, title, kind, state, group, pinned }: EntryLine) =>
  [short, state, kind, title, ...(group ? [`(${group})`] : []), ...(pinned ? ["pinned"] : [])].join("  ");

const described = ({ title, group, note, source, tag, take }: Values) => ({
  ...(title === undefined ? {} : { title }),
  ...(group === undefined ? {} : { group }),
  ...(note === undefined ? {} : { note }),
  ...(source === undefined ? {} : { source }),
  ...(tag === undefined ? {} : { tags: tag }),
  ...(take === undefined ? {} : { takes: take }),
});

const DESCRIBED = "--title, --group, --note, --source, --tag and --take (the last two repeat)";

const asThePersonSaid = (scope: Scope): Scope => ({ ...scope, statedByThePerson: true });

function noteStated({ config, agentTask }: Scope, decision: string, named: string[]) {
  if (named.length) recordStated(config.store, agentTask, decision, named);
}

const statedEdit = (verb: string, edit: Record<string, unknown>, does: string) => ({
  usage: `idea ${verb} ID...`,
  help: `${does}, ${AS_STATED}`,
  run: async ({ args, scope }: Call) => {
    const entries: EntryLine[] = [];
    const done: string[] = [];
    try {
      for (const id of args) {
        const entry = await ROUTES["POST /api/references/edit"](asThePersonSaid(scope()), { id, ...edit });
        entries.push(entry);
        done.push(entry.id);
      }
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      const left = args.slice(done.length + 1);
      throw new Refused(
        error.status,
        `${args[done.length]}: ${error.message}; done before it: ${done.join(", ") || "none"}; not tried: ${left.join(", ") || "none"}`,
        error.details,
      );
    } finally {
      noteStated(scope(), `idea ${verb}`, done);
    }
    return { entries };
  },
  line: ({ entries }: { entries: EntryLine[] }) => entries.map(entryLine).join("\n"),
});

const WHOLE_NUMBER = /^[1-9][0-9]*$/;

const statedDirection = (verb: "confirm" | "dismiss") => ({
  usage: `direction ${verb} VERSION`,
  help: `${verb} the direction that waits, ${AS_STATED}`,
  run: async ({ args: [version], scope }: Call) => {
    if (!WHOLE_NUMBER.test(version as string)) throw new Usage(`direction ${verb} takes the number of a version`);
    const decided = await ROUTES["POST /api/direction/decide"](asThePersonSaid(scope()), {
      version: Number(version),
      decision: verb === "confirm" ? "confirmed" : "dismissed",
    });
    noteStated(scope(), `direction ${verb}`, [version as string]);
    return decided;
  },
  line: ({ version, state }: { version: number; state: string }) => `direction ${version} ${state}`,
});

async function createListed({ args, values, scope }: Call) {
  if (args.length && values.all) throw new Usage("asset create-listed takes IDs or --all, not both");
  const { proposals } = await ROUTES["GET /api/proposals"](scope());
  for (const id of args) {
    const named = proposals.find((proposal) => proposal.id === id);
    if (!named) throw new Refusal(`no proposed asset ${id}: list them with ${NAME} asset proposals`);
    if (named.state === "created") throw new Refusal(`${named.name} already exists as an asset: nothing was created`);
    if (named.state !== "proposed") throw new Refusal(`${id} is ${named.state}, not proposed: nothing was created`);
  }
  const chosen = proposals.filter(({ id, state }) => (args.length ? args.includes(id) : state === "proposed"));
  if (!chosen.length) return { created: [], refused: [] };
  if (!args.length && !values.all)
    throw new Refusal(
      `no ID named: this would create all ${chosen.length} proposed assets and queue designs for each; name the IDs, or add --all when the person said all of them`,
    );
  const rows = chosen.map(({ id, name, kind, prompt, entries, subject, pose }) => ({
    id,
    name,
    kind,
    prompt,
    entries,
    ...(subject === undefined ? {} : { subject }),
    ...(pose === undefined ? {} : { pose }),
  }));
  const answer = await ROUTES["POST /api/proposals/create"](asThePersonSaid(scope()), { rows });
  noteStated(
    scope(),
    "asset create-listed",
    answer.created.map(({ id }) => id),
  );
  return answer;
}

Object.assign(COMMANDS, {
  "idea list": {
    usage: "idea list",
    help: "the project's ideas: images, GIFs, assets and text, drafts and ready, their groups and limits",
    ...onRoute("GET /api/references", (operation, { scope }) => operation(scope())),
    line: ({ entries }: { entries: EntryLine[] }) => entries.map(entryLine).join("\n") || "no idea yet",
  },
  "idea add": {
    usage: "idea add [FILE]",
    help: `add a PNG, JPEG, WebP or GIF, or with no file a text idea in --note; it is a draft. Also ${DESCRIBED}`,
    run: ({ args: [file], values, scope }: Call) =>
      file
        ? ROUTES["POST /api/references/upload"](scope(), { ...described(values), bytes: fileBytes(file) })
        : ROUTES["POST /api/references"](scope(), described(values)),
    line: entryLine,
  },
  "idea add-asset": {
    usage: "idea add-asset ASSET",
    help: "add the current picture of an asset of this project, as a draft",
    ...onRoute("POST /api/references", (operation, { args: [asset], values, scope }) =>
      operation(scope(), { ...described(values), asset }),
    ),
    line: entryLine,
  },
  "idea edit": {
    usage: "idea edit ID",
    help: `change a draft: ${DESCRIBED}; a ready idea is changed by the person, or after idea unready when the person asked for the change`,
    ...onRoute("POST /api/references/edit", (operation, { args: [id], values, scope }) =>
      operation(scope(), { ...described(values), id }),
    ),
    line: entryLine,
  },
  "idea remove": {
    usage: "idea remove ID",
    help: "remove a draft and its files; assets drawn from it keep their own copy",
    ...onRoute("POST /api/references/remove", (operation, { args: [id], scope }) => operation(scope(), { id })),
    line: ({ removed }: { removed: string }) => `removed ${removed}`,
  },
  "idea group": {
    usage: "idea group FROM TO",
    help: 'rename a group of ideas; TO "" dissolves it',
    ...onRoute("POST /api/references/group", (operation, { args: [from, to], scope }) =>
      operation(scope(), { from, to }),
    ),
    line: ({ group, entries }: { group: string; entries: number }) => `${entries} in ${group || "no group"}`,
  },
  "idea ready": { ...statedEdit("ready", { state: "ready" }, "mark ideas ready, so they feed images") },
  "idea unready": { ...statedEdit("unready", { state: "draft" }, "make ideas drafts again") },
  "idea pin": { ...statedEdit("pin", { pinned: true }, "pin pictures, so their style is used by default") },
  "idea unpin": { ...statedEdit("unpin", { pinned: false }, "unpin pictures") },
  "direction show": {
    usage: "direction show",
    help: "the artistic direction in force, the one waiting for a person, and every earlier version",
    ...onRoute("GET /api/direction", (operation, { scope }) => operation(scope())),
    line: (result: { in_force: { version: number } | null; waiting: { version: number } | null }) =>
      `in force: ${result.in_force?.version ?? "none"}; waiting: ${result.waiting?.version ?? "none"}`,
  },
  "direction draft": {
    usage: "direction draft",
    help: "the start of a direction: the style in force and the main colours of the pinned pictures; saves nothing",
    ...onRoute("GET /api/direction/draft", (operation, { scope }) => operation(scope())),
    line: (rules: unknown) => JSON.stringify(rules, null, 1),
  },
  "direction propose": {
    usage: "direction propose FILE",
    help: 'propose a direction, a JSON file as "direction draft" prints it; it waits until direction confirm',
    run: ({ args: [file], scope }: Call) => ROUTES["POST /api/direction/propose"](scope(), jsonFile(file as string)),
    line: ({ version }: { version: number }) => `direction ${version} waits for a person`,
  },
  "direction confirm": { ...statedDirection("confirm") },
  "direction dismiss": { ...statedDirection("dismiss") },
  "asset create-listed": {
    usage: "asset create-listed [ID...]",
    help: `create the proposed assets the person chose from the list, or with --all every one still proposed, as they read now: each queues its first designs; ${AS_STATED}`,
    run: createListed,
    line: ({ created, refused }: Awaited<ReturnType<typeof createListed>>, titleOf) =>
      [
        ...created.map(({ name, prompt, batch }) => `${name}: batch ${titleOf(batch)} queued, drawn from: ${prompt}`),
        ...refused.map(({ id, error }) => `${id} refused: ${error}`),
      ].join("\n") || "no asset is proposed",
    failed: ({ refused }: Awaited<ReturnType<typeof createListed>>) => refused.length > 0,
  },
  "asset create": {
    usage: "asset create NAME",
    help: "queue the first designs of an asset, drawn with the direction in force: --kind, --prompt, and optionally --use ID (repeats) for other ready ideas than the pinned ones, --subject ID for the picture whose form and colours the asset keeps, --pose two-legs|four-legs|as-drawn for how a character or creature with a subject stands, --designs N, --seed N",
    ...onRoute("POST /api/assets/create", (operation, { args: [id], values, scope }) =>
      operation(scope(), {
        id,
        kind: values.kind ?? "",
        prompt: values.prompt ?? "",
        ...(values.use === undefined ? {} : { entries: values.use }),
        ...(values.subject === undefined ? {} : { subject: values.subject }),
        ...(values.pose === undefined ? {} : { pose: values.pose }),
        ...(values.seed === undefined ? {} : { seed: Number(values.seed) }),
        ...(values.designs === undefined ? {} : { designs: Number(values.designs) }),
      }),
    ),
    line: ({ batch, missing }: { batch: string; missing: string[] }, titleOf) =>
      [`batch ${titleOf(batch)} queued`, ...missing.map((what) => `missing: ${what}`)].join("\n"),
  },
  "asset proposals": {
    usage: "asset proposals",
    help: "the assets proposed for this project, with the ideas each comes from; the dismissed ones too",
    ...onRoute("GET /api/proposals", (operation, { scope }) => operation(scope())),
    line: ({ proposals }: { proposals: { id: string; name: string; state: string }[] }) =>
      proposals.map(({ id, name, state }) => `${id}  ${state}  ${name}`).join("\n") || "no asset proposed yet",
  },
  "asset propose": {
    usage: "asset propose [FILE]",
    help: 'propose one asset per group and per written idea that is ready, or the rows of a JSON file: [{"name","kind","prompt","entries":[ID],"subject":ID,"pose":POSE,"ends_as":"2d"|"3d","family":TEXT}], the last four optional and "entries" [] for an asset with no idea; the ideas may be drafts, but creating the asset needs them ready; other keys are ignored and named; only a person creates them, in the app',
    run: ({ args: [file], scope }: Call) => (file === undefined ? proposeReady(scope()) : proposeRows(scope(), file)),
    line: ({ added, reason }: Awaited<ReturnType<typeof proposeReady>>) =>
      reason ?? `proposed: ${added.map(({ name }) => name).join(", ")}`,
  },
  "asset edit-proposal": {
    usage: "asset edit-proposal ID",
    help: 'change a proposed asset: --name, --kind, --prompt, --use ID (repeats), --subject ID ("" for none), --pose two-legs|four-legs|as-drawn',
    ...onRoute("POST /api/proposals/edit", (operation, { args: [id], values, scope }) =>
      operation(scope(), {
        id,
        ...(values.name === undefined ? {} : { name: values.name }),
        ...(values.kind === undefined ? {} : { kind: values.kind }),
        ...(values.prompt === undefined ? {} : { prompt: values.prompt }),
        ...(values.use === undefined ? {} : { entries: values.use }),
        ...(values.subject === undefined ? {} : { subject: values.subject }),
        ...(values.pose === undefined ? {} : { pose: values.pose }),
      }),
    ),
    line: ({ name }: { name: string }) => `${name} waits for a person`,
  },
} satisfies Record<string, Command>);
Object.assign(
  COMMANDS,
  CORE_COMMANDS,
  ASSET_COMMANDS,
  CURRENT_COMMAND,
  STEP_COMMANDS,
  REGENERATE_COMMANDS,
  PERSON_COMMANDS,
  LINK_COMMANDS,
  DISMISS_COMMAND,
  CHAT_DECISIONS,
  MISSING_FILES,
);

const RENAMED_NOUNS: Record<string, string> = { reference: "idea" };

function currentWords([noun = "", ...rest]: string[]): string[] {
  const current = Object.hasOwn(RENAMED_NOUNS, noun) ? RENAMED_NOUNS[noun] : undefined;
  if (!current) return noun ? [noun, ...rest] : [];
  console.error(`${NAME}: ${NAME} ${noun} is deprecated, use ${NAME} ${current}`);
  return [current, ...rest];
}

const THIS_COMPUTERS_GPU = "--gpu=local";

const nounOf = (argv: string[]) =>
  parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: false }).positionals[0];

function withAGpuSwitch(argv: string[]): string[] {
  if (nounOf(argv) !== "step") return argv;
  const commandAt = argv.indexOf("--");
  const isAFlag = (at: number) => commandAt === -1 || at < commandAt;
  return argv.map((word, at) => (word === "--gpu" && isAFlag(at) ? THIS_COMPUTERS_GPU : word));
}

const NOUNS = [...new Set(Object.keys(COMMANDS).map((name) => name.split(" ")[0]))];

const helpOf = (commands: Command[]) =>
  commands.map((command) => `  ${NAME} ${command.usage}\n      ${command.help}`).join("\n");

const USAGE = `usage: ${NAME} <noun> <verb> [args] [--config FILE] [--project ID] [--json | --text]

${helpOf(Object.values(COMMANDS))}

  --config FILE   the dashboard config; default: the same config the app reads
  --project ID    the project to act on; default: the first one listed
  --json          print JSON; the default when stdout is not a terminal
  --text          print the lines a person reads, also when stdout is not a terminal; --json wins over it
  --session NAME  the chat or session this call comes from: a decision is recorded as "owner, through session NAME";
                  under FLEET_TASK the Task's name is recorded with it
  --words TEXT    what the person said, quoted: a Fleet Task needs it with --session for an approval, a redo,
                  a pick, an undo or a kept version, and both are recorded

exit: 0 done, 1 refused (the app would refuse it too; the error says why) or a batch run or a
      settings check whose report is not ok (the report still prints), 2 wrong usage or a config
      that cannot be read, 3 the command itself crashed, 4 batch run named no batch, so it listed the
      ready ones and started nothing. With --json an error is {"error": "..."} on stderr.`;

function scopeOf(values: Values): () => Scope {
  let scope: Scope | undefined;
  return () => {
    if (scope) return scope;
    const path = configPath(values.config);
    const hasStore = Boolean(values.store || envVar(process.env, "STORE"));
    let dashboard: ReturnType<typeof loadDashboard>;
    try {
      dashboard = loadDashboard(path, values.store);
    } catch (error) {
      throw new Usage(configProblem(path, hasStore, error as Error));
    }
    const config = values.project
      ? dashboard.projects.find((project) => project.id === values.project)
      : dashboard.projects[0];
    if (!config) throw new Usage(`no project ${values.project} in the dashboard config`);
    scope = { dashboard, config, env: process.env, agentTask: agentTaskOf(process.env, values.session) };
    return scope;
  };
}

function storeProblem(scope: () => Scope): string | undefined {
  try {
    return missingStore(scope());
  } catch {
    return undefined;
  }
}

function fail(asJson: boolean, error: string, code: number): number {
  console.error(asJson ? JSON.stringify({ error }) : `${NAME}: ${error}`);
  return code;
}

function queueIn(scope: () => Scope): QueueEntry[] {
  try {
    return readQueue(scope().config.store);
  } catch {
    return [];
  }
}

const NAMES_A_BATCH = /^\S+ \S+ \[?BATCH\b/;

function withBatchName({ usage }: Command, [batch, ...rest]: string[], scope: () => Scope): string[] {
  if (batch === undefined) return [];
  return [NAMES_A_BATCH.test(usage) ? batchNamed(queueIn(scope), batch) : batch, ...rest];
}

export async function main(argv: string[]): Promise<number> {
  const startedOnThePageBy = takeRunStarter(process.env);
  const wantsJson = argv.includes("--json") || (!argv.includes("--text") && !process.stdout.isTTY);
  const gone = removedNoun(nounOf(argv));
  if (gone) return fail(wantsJson, gone, EXIT_USAGE);
  let parsed: ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>;
  try {
    parsed = parseArgs({ args: withAGpuSwitch(argv), options: OPTIONS, allowPositionals: true });
  } catch (error) {
    return fail(wantsJson, (error as Error).message, EXIT_USAGE);
  }
  const { values } = parsed;
  const positionals = currentWords(parsed.positionals);
  const asJson = values.json || (!values.text && !process.stdout.isTTY);
  const [noun = "", verb = ""] = positionals;
  const both = `${noun} ${verb}`;
  const name = Object.hasOwn(COMMANDS, noun) && !Object.hasOwn(COMMANDS, both) ? noun : both;
  const command = COMMANDS[name];
  const args = positionals.slice(name.split(" ").length);
  if (values.help) {
    const shown = command ? [command] : Object.values(COMMANDS).filter((c) => c.usage.startsWith(`${noun} `));
    if ((noun && !shown.length) || (verb && !command))
      return fail(asJson, `unknown command: ${positionals.join(" ")}`, EXIT_USAGE);
    console.log(noun ? helpOf(shown) : USAGE);
    return 0;
  }
  if (!command) {
    const known = NOUNS.includes(noun)
      ? `; ${noun} takes ${Object.keys(COMMANDS)
          .filter((name) => name.startsWith(`${noun} `))
          .map((name) => name.split(" ")[1])
          .join(", ")}`
      : "";
    return fail(asJson, `unknown command: ${positionals.join(" ") || "(none)"}${known}; see --help`, EXIT_USAGE);
  }
  const [fewest, most] = arity(command.usage, name);
  if (args.length < fewest || args.length > most) return fail(asJson, `usage: ${NAME} ${command.usage}`, EXIT_USAGE);
  const strayFlag = Object.keys(values).find((flag) => TAKEN_BY[flag] && !TAKEN_BY[flag].includes(name));
  if (strayFlag)
    return fail(
      asJson,
      `${name} does not take --${strayFlag}: it is for ${TAKEN_BY[strayFlag]?.join(" and ")}`,
      EXIT_USAGE,
    );
  const scope = scopeOf(values);
  try {
    const result = await command.run({ args: withBatchName(command, args, scope), values, scope, startedOnThePageBy });
    if (asJson) console.log(JSON.stringify(result, null, 1));
    else {
      const titles = batchTitles(queueIn(scope));
      console.log(command.line(result as never, (name) => titles.get(name) ?? name));
    }
    return command.exit?.(result as never) ?? (command.failed?.(result as never) ? EXIT_REFUSED : 0);
  } catch (error) {
    if (error instanceof Usage) return fail(asJson, error.message, EXIT_USAGE);
    if (error instanceof Refused && error.status === 400) return fail(asJson, error.message, EXIT_USAGE);
    if (error instanceof Refused || error instanceof Refusal || error instanceof ContractError)
      return fail(asJson, error.message, EXIT_REFUSED);
    const missing = storeProblem(scope);
    if (missing) return fail(asJson, missing, EXIT_REFUSED);
    return fail(asJson, `the command itself failed: ${(error as Error).stack ?? String(error)}`, EXIT_CRASHED);
  }
}
