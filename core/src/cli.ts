#!/usr/bin/env node
import { readFileSync, statSync } from "node:fs";
import { parseArgs } from "node:util";
import { envVar, NAME } from "./compat.ts";
import { type Said, saidByThePerson, SESSION_NAME, SESSION_NAME_RULE } from "./said.ts";
import { chosenBy } from "./own-choice.ts";
import { forecastLines, forecastOf } from "./estimate.ts";
import { agentNamed, COMMAND_LINE_AGENT, takeRunStarter } from "./run-starter.ts";
import { ContractError } from "./contract.ts";
import { dryRun } from "./rental/dry-run.ts";
import { rentalStatus, rentalStatusLines } from "./rental/provisioner.ts";
import { fleetPublisher, silent } from "./runner/events.ts";
import { adapterReport, DEFAULT_ROUND_EVERY, initLoop, type RoundTemplate } from "./adapters.ts";
import { onlyAsShown } from "./as-shown.ts";
import { GATE_2_STAGE, WINNER_STAGE } from "./seeds.ts";
import { approveGate2, type BatchBTemplate } from "./gate-2.ts";
import { approveWinner } from "./shape-tries.ts";
import { EXIT_LISTED, leftOutLines, leftOutOfAllLocal, listingLines, listInsteadOfStarting } from "./ready-batches.ts";
import { removedNoun } from "./removed-commands.ts";
import { assertRunnerStore, initStore, readQueue, Refusal } from "./runner/queue.ts";
import { queueBatch, resumeWithForecast, runLines, runLocally } from "./runner/local.ts";
import { stopBatch } from "./runner/stop.ts";
import { batchNamed, batchTitles, type TitleOf } from "./runner/titles.ts";
import { ALL_LOCAL } from "./runner/which-batches.ts";
import { queueLines, queueReport, statusLines, statusReport } from "./runner/status.ts";
import { StoreUnreadable } from "./store.ts";
import { BULK_ROOT_VARIABLE, bulkRootInConfig, projectsConfigFile, useBulkRoot } from "./bulk.ts";
import { reportLines, verifyStore } from "./verify.ts";
import { watchdog, watchdogLines } from "./watchdog.ts";

const USAGE = `usage: node core/src/cli.ts <command> [--store PATH] [--json]
       node core/src/cli.ts check mesh|uv|texture|silhouette|lod ...   (check --help)
       node core/src/cli.ts project check|rules ...   (project --help)
       node core/src/cli.ts secret save|check|remove huggingface   (secret --help)
       node core/src/cli.ts capabilities [--json]   everything the tool can do; needs no store

  verify             recompute the sha256 of every file a manifest names; exit 1 when a
                     file is missing, differs, or a manifest breaks the contract
  init               mark an empty folder as a store the runner may write
  queue              list the batches in the queue by title; --batch takes that title or
                     the batch's name
  queue add FILE     check a batch file and put it in the queue
  run                start nothing: list the batches that are ready, where each would run
                     and what it would rent, and exit 4
  run --batch NAME   run every job of that batch that can start; a job whose key already
                     has a produced record is skipped. A batch that rents starts only so
  run --all          run every ready batch that rents nothing, and name the ones left out
  run --batch NAME --again
                     start a batch although later batches made all it has left: without
                     --again it is refused, and run --all leaves it out
  run --wait-for-gpu wait and ask again while the provider has no machine of the GPU type
  run --dry-run      print what a run would rent, on which GPU type and at what projected
                     cost from the rentals.prices table; creates nothing and runs no job
  status             the state of every stage of every asset of the queued batches
  stop --batch NAME --reason TEXT
                     record that a person stopped the batch: its running stages become
                     stopped with the reason, and run starts none of its jobs; kills
                     nothing and keeps every job folder; refused while a runner works
  resume --batch NAME
                     clear the stop: the next run starts the stopped jobs again, each
                     in a fresh job folder
  rentals            what rented instances have cost against rentals.ceiling, and the
                     instances that have no deletion on record
  rentals stop-waiting
                     end the wait of a run that has no machine yet
  rentals watchdog   delete every rented instance of this store that outlived the batch
                     that created it
  final queue --project FILE [--list FILE | --asset ID...] [--gpu TYPE | --any-gpu]
              [--max-price USD-PER-HOUR] [--max-cost USD] [--revision SHA] [--as-written] [--hold]
                     queue one rented batch of concept images: one per row of the list, or
                     else one per picked preview (of each --asset, or all of them).
                     docs/final-images.md has the list format, the default GPU and limit;
                     --any-gpu asks for every listed type that runs the model, cheapest first;
                     the machine runs the worker of the pushed commit SHA, this checkout's
                     when absent. The model's own rewriter expands each prompt first;
                     --as-written draws them as they are. --hold queues it stopped: nothing
                     runs until it is released, by resume or on the Pipeline page
  dense queue --project FILE --list FILE [--seeds N,N] [--models NAME,NAME]
              [--resolution 1024|1536] [--triangles N] [--gpu TYPE] [--max-cost USD]
              [--revision SHA] [--hold]
                     queue one rented batch of dense 3D shapes, one per picture of the list
                     and seed, with TRELLIS.2 then Direct3D-V3; --models trellis-2 leaves
                     out the second. docs/dense-shapes.md has the list format and the
                     defaults; --hold and --revision as for final queue
  final report --batch NAME
                     each final image with its preview, seed, reviewer and measured cost
  gate-2 approve ASSET ROUND TEMPLATE --seed N --comment WHY [--seen VALUE]
                     approve the cutouts of gate 2, keep HQ seed N, and queue batch B
                     from the TEMPLATE file (a batch without assets) with that seed only
  winner approve ASSET ROUND [--try N|best] --comment WHY [--seen VALUE]
                     approve the shape try that batch B textures: the try whose silhouette
                     best matches the approved views, or try N when given;
                     for both, --seen is the value that sheet asset printed: it refuses files
                     made again since. It is needed with --words, and optional for the caller's own choice.
                     In a Fleet Task both need --session NAME --words "what the person said";
                     without the person, "thurcast review approve" records the Task's own choice
  adapters           the rounds of every adapter loop: verdict, adapter sha256, the kept one
  adapters init LOOP TEMPLATE [--every N]
                     train an adapter LOOP from the TEMPLATE file (a batch without round
                     and assets): each N new approvals (default 50) queue its next round

  --store PATH   the asset store; default: the THURCAST_STORE variable
  --bulk PATH    where new bulky outputs and job folders go; default: the BULK_ROOT variable, else the store's bulk setting in the dashboard config, else the store
  --json         print the report as JSON

exit: 0 done, 1 a job failed, a batch was refused or verify found a difference, 2 wrong usage
      or a store that cannot be read, 3 the command itself crashed, 4 run named no batch, so
      it listed the ready ones and started nothing

example: node core/src/cli.ts run --batch props-1 --store ~/assets --json`;

const EXIT_FAILED = 1;
const EXIT_USAGE = 2;
const EXIT_CRASHED = 3;

function refuse(message: string): never {
  console.error(`thurcast: ${message}\n\n${USAGE}`);
  process.exit(EXIT_USAGE);
}

function refuseARemovedNoun(noun: string | undefined) {
  const gone = removedNoun(noun);
  if (!gone) return;
  console.error(`thurcast: ${gone}`);
  process.exit(EXIT_USAGE);
}

function options() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        store: { type: "string" },
        bulk: { type: "string" },
        batch: { type: "string" },
        all: { type: "boolean", default: false },
        again: { type: "boolean", default: false },
        seed: { type: "string" },
        try: { type: "string" },
        every: { type: "string" },
        project: { type: "string" },
        asset: { type: "string", multiple: true },
        gpu: { type: "string" },
        "any-gpu": { type: "boolean", default: false },
        "max-price": { type: "string" },
        "max-cost": { type: "string" },
        list: { type: "string" },
        seeds: { type: "string" },
        models: { type: "string" },
        resolution: { type: "string" },
        triangles: { type: "string" },
        revision: { type: "string" },
        hold: { type: "boolean", default: false },
        "as-written": { type: "boolean", default: false },
        comment: { type: "string" },
        seen: { type: "string" },
        session: { type: "string" },
        words: { type: "string" },
        reason: { type: "string" },
        "dry-run": { type: "boolean", default: false },
        "wait-for-gpu": { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    refuse((error as Error).message);
  }
}

refuseARemovedNoun(process.argv[2]);

if (process.argv[2] === "capabilities") {
  const { capabilityLines, capabilityTable, CORE_CLI } = await import("./capabilities.ts");
  console.log(
    process.argv.includes("--json")
      ? JSON.stringify(capabilityTable(), null, 1)
      : capabilityLines(NAME, CORE_CLI).join("\n"),
  );
  process.exit(0);
}

if (process.argv[2] === "secret") {
  const { runSecret } = await import("./secret-cli.ts");
  process.exit(await runSecret(process.argv.slice(3)));
}

if (process.argv[2] === "project") {
  const { runProject } = await import("./project/cli.ts");
  process.exit(runProject(process.argv.slice(3)));
}

if (process.argv[2] === "check") {
  const { runCheck } = await import("./mesh/cli.ts");
  process.exit(await runCheck(process.argv.slice(3)));
}

takeRunStarter(process.env);

const { values, positionals } = options();
if (values.help) {
  console.log(USAGE);
  process.exit(0);
}
const [command, ...rest] = positionals;
refuseARemovedNoun(command);

const store = values.store ?? (envVar(process.env, "STORE") || undefined);
const agentTask = process.env.FLEET_TASK ? `Fleet Task ${process.env.FLEET_TASK}` : COMMAND_LINE_AGENT;
if (!store) refuse("no store: pass --store PATH or set THURCAST_STORE");
if (!statSync(store, { throwIfNoEntry: false })?.isDirectory()) refuse(`--store ${store} is not a folder`);
const bulk = values.bulk ?? (process.env[BULK_ROOT_VARIABLE] || undefined) ?? bulkRootFromConfig(store);
useBulkRoot(store, bulk);

function bulkRootFromConfig(store: string): string | undefined {
  try {
    return bulkRootInConfig(store, projectsConfigFile(process.env));
  } catch (error) {
    refuse((error as Error).message);
  }
}
if (!bulk && command === "run")
  console.error(
    `WARNING: no bulk root for ${store}: no --bulk, no ${BULK_ROOT_VARIABLE} and no bulk setting for this store in ${projectsConfigFile(process.env)}. Every output goes into the store ${store}.`,
  );

const print = (report: unknown, lines: () => string[]) =>
  console.log(values.json ? JSON.stringify(report, null, 1) : lines().join("\n"));

function readBatchFile(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Refusal(`cannot read the batch file ${path}: ${(error as Error).message}`);
  }
}

function titleOfBatch(): TitleOf {
  try {
    const titles = batchTitles(readQueue(store as string));
    return (name) => titles.get(name) ?? name;
  } catch {
    return (name) => name;
  }
}

const RUN_COMMANDS = {
  named: (batch: string) => `node core/src/cli.ts run --batch ${batch} --store ${store}`,
  allLocal: `node core/src/cli.ts run --all --store ${store}`,
  heldToTheAgentCap: true,
};

if (values.all && (command !== "run" || values.batch))
  refuse("--all is for run without --batch: it starts every batch that rents nothing");

if (values.again && (command !== "run" || !values.batch))
  refuse("--again is for run --batch NAME: it makes the work of that one batch once more");

const batchAsked = (nameOrTitle: string) => batchNamed(readQueue(store as string), nameOrTitle);

const asItWasShown = (asset: string, round: string, stage: string) =>
  onlyAsShown(store as string, { asset, round, stage, seen: values.seen, isRequired: Boolean(values.words?.trim()) });

const { FLEET_TASK: fleetTask } = process.env;

function chosen(command: string): Said {
  const { session, words, comment } = values;
  if (session && !SESSION_NAME.test(session.trim())) refuse(SESSION_NAME_RULE);
  if (!fleetTask && !words?.trim())
    return { by: chosenBy(session?.trim() ? `session ${session.trim()}` : agentTask, comment) };
  const isTyped = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  return saidByThePerson({ agentTask, fleetTask, session, words, isTyped }, command);
}

async function main(): Promise<number> {
  if (command === "verify" && rest.length === 0) {
    const report = await verifyStore(store as string).catch((error: unknown) => {
      if (error instanceof StoreUnreadable) refuse(`--store ${store} cannot be read: ${error.code}`);
      throw error;
    });
    print(report, () => reportLines(report));
    return report.ok ? 0 : EXIT_FAILED;
  }
  if (command === "init" && rest.length === 0) {
    const outcome = initStore(store as string);
    print({ store, marker: outcome }, () => [`${store}: runner store ${outcome}`]);
    return 0;
  }
  if (command === "queue" && rest.length === 2 && rest[0] === "add") {
    const file = rest[1] as string;
    const { queued: entry, ...forecast } = queueBatch(store as string, readBatchFile(file), file, agentTask);
    print({ added: entry.batch.name, state: entry.state, ...forecast }, () => [
      `added batch ${entry.batch.name}: ${entry.batch.assets.length} assets, stages ${entry.batch.stages.map((s) => s.stage).join(", ")}`,
      ...forecastLines(forecast),
    ]);
    return 0;
  }
  if (command === "queue" && rest.length === 0) {
    const report = queueReport(store as string);
    print(report, () => queueLines(report));
    return 0;
  }
  if (command === "status" && rest.length === 0) {
    const report = statusReport(store as string);
    print(report, () => statusLines(report));
    return 0;
  }
  if (command === "stop" && rest.length === 0) {
    if (!values.batch) refuse("stop needs --batch NAME");
    if (!values.reason?.trim()) refuse("stop needs --reason TEXT");
    assertRunnerStore(store as string);
    const batch = batchAsked(values.batch);
    const stopped = await stopBatch(store as string, batch, values.reason, fleetPublisher() ?? silent);
    print({ stopped: batch, jobs: stopped }, () => [
      ...stopped.map((job) => `stopped  ${job.asset}  ${job.stage}  ${job.round}`),
      `batch ${values.batch}: stopped (${values.reason}); its job folders are kept, resume it with: resume --batch ${batch}`,
    ]);
    return 0;
  }
  if (command === "resume" && rest.length === 0) {
    if (!values.batch) refuse("resume needs --batch NAME");
    const batch = batchAsked(values.batch);
    const { jobs, ...forecast } = await resumeWithForecast(store as string, batch, agentTask);
    print({ resumed: batch, jobs, ...forecast }, () => [
      ...jobs.map((job) => `resumed  ${job.asset}  ${job.stage}  ${job.round}`),
      `batch ${values.batch}: the next run starts its stopped jobs again`,
      ...forecastLines(forecast),
    ]);
    return 0;
  }
  if (command === "run" && rest.length === 0 && values["dry-run"]) {
    assertRunnerStore(store as string);
    const { report, lines } = dryRun(
      store as string,
      values.batch ? batchAsked(values.batch) : values.all ? ALL_LOCAL : undefined,
      [],
      { again: values.again },
    );
    print(report, () => lines);
    return 0;
  }
  if (command === "rentals" && rest.length === 0) {
    const status = rentalStatus(store as string);
    print(status, () => rentalStatusLines(status));
    return 0;
  }
  if (command === "rentals" && rest.length === 1 && rest[0] === "stop-waiting") {
    const { stopWaiting } = await import("./rental/waiting.ts");
    const stopped = stopWaiting(store as string);
    print({ stopped }, () => stopped.map((batch) => `batch ${batch}: the run stops waiting for a machine`));
    if (stopped.length === 0) console.error("thurcast: no run waits for a machine");
    return stopped.length ? 0 : EXIT_FAILED;
  }
  if (command === "rentals" && rest.length === 1 && rest[0] === "watchdog") {
    const watched = await watchdog(store as string, process.env, (message) => console.error(`thurcast: ${message}`));
    print(watched, () => watchdogLines(watched));
    return watched.ok ? 0 : EXIT_FAILED;
  }
  if (command === "run" && rest.length === 0) {
    assertRunnerStore(store as string);
    if (!values.batch && !values.all) {
      const listing = listInsteadOfStarting(store as string, RUN_COMMANDS);
      print(listing, () => listingLines(listing));
      return EXIT_LISTED;
    }
    const report = await runLocally(
      store as string,
      values.batch ? batchAsked(values.batch) : ALL_LOCAL,
      (message) => console.error(`thurcast: ${message}`),
      {
        waitForGpu: values["wait-for-gpu"],
        again: values.again,
        startedBy: agentNamed(agentTask),
      },
    );
    const left = values.all ? leftOutOfAllLocal(store as string, RUN_COMMANDS) : [];
    print({ started: true, ...report, ...(values.all ? { left } : {}) }, () => [
      ...runLines(report, titleOfBatch()),
      ...leftOutLines(left),
    ]);
    return report.ok ? 0 : EXIT_FAILED;
  }
  if (command === "final" && rest.length === 1 && rest[0] === "queue") {
    const { queueFinalImages } = await import("./final-cli.ts");
    const { directionLine } = await import("./references/direction.ts");
    const { linkedLine } = await import("./references/links.ts");
    const queued = await queueFinalImages(store as string, values, agentTask, refuse);
    print(queued, () => [
      `added batch ${queued.added}: ${queued.assets.length} final images; run --dry-run --batch ${queued.added} shows what it would cost`,
      directionLine(queued.direction),
      ...queued.linked.map(linkedLine),
      ...forecastLines(queued),
    ]);
    return 0;
  }
  if (command === "dense" && rest.length === 1 && rest[0] === "queue") {
    const { queueDenseShapes } = await import("./dense-cli.ts");
    const queued = await queueDenseShapes(store as string, values, agentTask, refuse);
    print(queued, () => [
      `added batch ${queued.added}: dense shapes of ${queued.assets.length} pictures; run --dry-run --batch ${queued.added} shows what it would cost`,
      ...forecastLines(queued),
    ]);
    return 0;
  }
  if (command === "final" && rest.length === 1 && rest[0] === "report") {
    if (!values.batch) refuse("final report needs --batch NAME");
    const { finalReport, finalReportLines } = await import("./final.ts");
    const report = finalReport(store as string, batchAsked(values.batch));
    print(report, () => finalReportLines(report));
    return 0;
  }
  if (command === "gate-2" && rest.length === 4 && rest[0] === "approve") {
    const [, asset, round, template] = rest as [string, string, string, string];
    if (values.seed !== undefined && !/^[1-9][0-9]*$/.test(values.seed))
      refuse(`--seed ${values.seed} is not a seed number`);
    const seed = values.seed === undefined ? undefined : Number(values.seed);
    const { queued, ...answer } = approveGate2(store as string, {
      asset,
      round,
      seed,
      ...chosen("gate-2 approve"),
      comment: values.comment ?? "",
      beforeWriting: asItWasShown(asset, round, GATE_2_STAGE),
      batchB: readBatchFile(template) as BatchBTemplate,
      agentTask,
    });
    print({ approved: asset, seed, queued: queued.batch.name, ...forecastOf(answer) }, () => [
      `gate 2 of ${asset} approved, seed ${seed} kept: batch ${queued.batch.name} ${queued.state}`,
      ...forecastLines(answer),
    ]);
    return 0;
  }
  if (command === "adapters" && rest.length === 0) {
    const loops = adapterReport(store as string);
    print({ loops }, () =>
      loops.flatMap((loop) => [
        `${loop.loop}: ${loop.new_approvals} of ${loop.every} approvals to the next round, kept ${loop.kept ? `round ${loop.kept.round} ${loop.kept.sha256}` : "none"}`,
        ...loop.rounds.map(
          (round) => `  round ${round.round} (${round.batch}): ${round.state}${round.sha256 ? ` ${round.sha256}` : ""}`,
        ),
      ]),
    );
    return 0;
  }
  if (command === "adapters" && rest.length === 3 && rest[0] === "init") {
    const [, loop, template] = rest as [string, string, string];
    if (values.every !== undefined && !/^[1-9][0-9]*$/.test(values.every))
      refuse(`--every ${values.every} is not a number of approvals`);
    const every = values.every === undefined ? DEFAULT_ROUND_EVERY : Number(values.every);
    initLoop(store as string, loop, readBatchFile(template) as RoundTemplate, every);
    print({ loop, every }, () => [`adapter loop ${loop}: a round is queued every ${every} new approvals`]);
    return 0;
  }
  if (command === "winner" && rest.length === 3 && rest[0] === "approve") {
    const [, asset, round] = rest as [string, string, string];
    if (values.try !== undefined && values.try !== "best" && !/^[1-9][0-9]*$/.test(values.try))
      refuse(`--try ${values.try} is not a try number`);
    const { winner, queued, ...answer } = approveWinner(store as string, {
      asset,
      round,
      pick: values.try === undefined || values.try === "best" ? undefined : Number(values.try),
      ...chosen("winner approve"),
      comment: values.comment ?? "",
      beforeWriting: asItWasShown(asset, round, WINNER_STAGE),
      agentTask,
    });
    print({ approved: asset, winner, queued: queued.batch.name, ...forecastOf(answer) }, () => [
      `the winner of ${asset} approved: try ${winner} goes to the texture of batch ${queued.batch.name}, which is ${queued.state}`,
      ...forecastLines(answer),
    ]);
    return 0;
  }
  refuse(`unknown command: ${positionals.join(" ") || "(none)"}`);
}

try {
  process.exitCode = await main();
} catch (error) {
  if (error instanceof Refusal || error instanceof ContractError) {
    console.error(`thurcast: ${error.message}`);
    process.exitCode = EXIT_FAILED;
  } else {
    console.error(
      `thurcast: the command itself failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
    );
    process.exitCode = EXIT_CRASHED;
  }
}
