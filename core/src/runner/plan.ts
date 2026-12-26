import { goesOnWith } from "../go-on.ts";
import { type NotedReview, readReviews } from "./review-log.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ContractError } from "../contract.ts";
import type { Manifest, Review, StageRecord, StageState } from "../documents.ts";
import { missingSetting, readSettings } from "../rental/settings.ts";
import { readManifest } from "../store.ts";
import { TRY_INPUT, WINNER_STAGE } from "../seeds.ts";
import { sha256OfFileSync } from "./file-hash.ts";
import { own } from "./files.ts";
import { type JobIdentity, jobKey } from "./key.ts";
import { adapterInputName, keptAdapter } from "../adapters.ts";
import { batchProblems, Refusal } from "./queue.ts";
import type { Batch, Gate, QueueEntry } from "./schema.ts";
import { bulkRootOf, fileIn, notFoundIn } from "../bulk.ts";
import {
  type PlacedStep,
  type Placement,
  placedSteps,
  placementOf,
  producersOf,
  regeneratedPlacement,
  roundToRedraw,
} from "../versions.ts";
import { isAnAgentsChoice } from "../decided-by.ts";
import { type Executor, executorOf, storageProblems, writesTo } from "./stage-settings.ts";

export const RANK: Record<StageState, number> = {
  queued: 0,
  running: 0,
  failed: 0,
  stopped: 0,
  redo: 0,
  produced: 1,
  checked: 2,
  "qa-passed": 3,
  approved: 4,
};

export const GATE_NEEDS: Record<Gate, StageState> = { checks: "checked", qa: "qa-passed", owner: "approved" };

export const isProduced = (record: StageRecord | undefined): boolean =>
  record !== undefined && RANK[record.state] >= RANK.produced;

export const checksNotPassed = (record: StageRecord): string[] =>
  (record.checks ?? []).filter((check) => !check.passed).map((check) => check.message);

export type Manifests = Map<string, Manifest>;

export function loadManifest(store: string, asset: string): Manifest | undefined {
  if (!existsSync(join(store, asset, "manifest.json"))) return undefined;
  const stored = readManifest(store, asset);
  if (stored.contract === "v1")
    throw new Refusal(
      `${asset}/manifest.json is a version 1 manifest, written by a store's own scripts: the runner does not write to it`,
    );
  return stored.manifest;
}

function rentalProblems(store: string, batch: Batch): string[] {
  if (!batch.stages.some((stage) => stage.placement === "rented")) return [];
  const missing = missingSetting(readSettings(store).rentals);
  const bulk = bulkRootOf(store);
  return [
    ...(missing === undefined ? [] : [`the batch places a stage on a rented GPU: ${missing}`]),
    ...(bulk === undefined || existsSync(bulk)
      ? []
      : [`the bulk folder ${bulk} is not there: mount its disk, or create the folder if it is new`]),
  ];
}

export function entryProblems(
  store: string,
  batch: Batch,
  { rentalGate = true }: { rentalGate?: boolean } = {},
): string[] {
  const versionOne = batch.assets.flatMap(({ id }) => {
    try {
      loadManifest(store, id);
      return [];
    } catch (error) {
      if (error instanceof Refusal || error instanceof ContractError) return [error.message];
      throw error;
    }
  });
  return [
    ...batchProblems(batch),
    ...versionOne,
    ...storageProblems(store, batch),
    ...(rentalGate ? rentalProblems(store, batch) : []),
  ];
}

const mapValues = <Value, Mapped>(map: Record<string, Value>, mapped: (value: Value) => Mapped) =>
  Object.fromEntries(Object.entries(map).map(([name, value]) => [name, mapped(value)]));

export const withItsOwnRecords = (manifest: Manifest): Manifest => ({
  ...manifest,
  rounds: mapValues(manifest.rounds, (round) => ({
    ...round,
    stages: mapValues(round.stages, (record) => ({ ...record })),
  })),
});

export function loadManifests(store: string, entries: QueueEntry[]): Manifests {
  const manifests: Manifests = new Map();
  const named = new Set(entries.flatMap((entry) => entry.batch.assets.map((asset) => asset.id)));
  for (const id of named) {
    const manifest = loadManifest(store, id);
    if (manifest) manifests.set(id, withItsOwnRecords(manifest));
  }
  return manifests;
}

export { readReviews };

export type ReviewedAsset = Pick<Reviewed, "decisions"> & { manifest: Manifest };

export function reviewedAsset(store: string, asset: string): ReviewedAsset | undefined {
  const stored = loadManifest(store, asset);
  if (!stored) return undefined;
  const manifest = withItsOwnRecords(stored);
  const { decisions } = applyReviews(store, new Map([[asset, manifest]]), readReviews(store));
  return { manifest, decisions };
}

export const reviewedManifest = (store: string, asset: string): Manifest | undefined =>
  reviewedAsset(store, asset)?.manifest;

export type HashOf = (path: string, recorded: string) => string | undefined;

export const asRecorded: HashOf = (_path, recorded) => recorded;

export type Decision = {
  state: StageState;
  comment: string;
  note?: string;
  requestedAt?: string;
  answeredBy?: string;
  chosenBy?: string;
};

const stillHolds = ({ file_was_lost }: NotedReview, onDisk: string | undefined, produced: string) =>
  onDisk === produced || file_was_lost === true;

function decide(store: string, asset: string, record: StageRecord, entries: NotedReview[], hashOf: HashOf): Decision {
  const decisions: (Review["decision"] | undefined)[] = [];
  const comments = new Set<string>();
  const notes: string[] = [];
  const agents = new Set<string>();
  let requestedAt: string | undefined;
  for (const [path, produced] of Object.entries(record.outputs)) {
    const latest = entries.findLast((entry) => path in entry.outputs);
    const voided = (why: string) =>
      notes.push(`${latest?.decision === "approved" ? "approval" : "review"} void: ${path} ${why}`);
    if (latest && latest.outputs[path] !== produced) voided("is not the file that was reviewed");
    else if (latest) {
      const onDisk = hashOf(fileIn(store, `${asset}/${path}`), produced);
      if (!stillHolds(latest, onDisk, produced)) {
        voided(onDisk === undefined ? `was ${notFoundIn(store)}` : "changed");
        decisions.push(undefined);
        continue;
      }
      decisions.push(latest.decision);
      if (isAnAgentsChoice(latest)) agents.add(latest.by);
      if (latest.decision === "redo" && latest.comment) comments.add(latest.comment);
      if (latest.decision === "redo" && (!requestedAt || Date.parse(latest.at) > Date.parse(requestedAt)))
        requestedAt = latest.at;
      continue;
    }
    decisions.push(undefined);
  }
  const note = notes.length ? { note: notes.join("; ") } : {};
  const all = (...allowed: Review["decision"][]) =>
    decisions.length > 0 && decisions.every((decision) => decision !== undefined && allowed.includes(decision));
  if (decisions.includes("redo") && requestedAt)
    return { state: "redo", comment: [...comments].join("; "), requestedAt, ...note };
  const chosen = agents.size ? { chosenBy: [...agents].join(", ") } : {};
  if (all("approved")) return { state: "approved", comment: "", ...chosen, ...note };
  if (all("approved", "qa-passed")) return { state: "qa-passed", comment: "", ...note };
  return { state: checksNotPassed(record).length > 0 ? "produced" : "checked", comment: "", ...note };
}

export type Reviewed = { changed: Set<string>; decisions: Map<StageRecord, Decision> };

export function applyReviews(
  store: string,
  manifests: Manifests,
  reviews: NotedReview[],
  hashOf: HashOf = sha256OfFileSync,
): Reviewed {
  const reviewed: Reviewed = { changed: new Set(), decisions: new Map() };
  for (const [asset, manifest] of manifests) {
    for (const [round, { stages }] of Object.entries(manifest.rounds)) {
      for (const [stage, record] of Object.entries(stages)) {
        if (!isProduced(record) && record.state !== "redo") continue;
        const decision = decide(
          store,
          asset,
          record,
          reviews.filter((entry) => entry.asset === asset && entry.round === round && entry.stage === stage),
          hashOf,
        );
        reviewed.decisions.set(record, decision);
        if (decision.state === record.state) continue;
        record.state = decision.state;
        reviewed.changed.add(asset);
      }
    }
    for (const { stages } of Object.values(manifest.rounds))
      for (const [stage, record] of Object.entries(stages)) {
        const decision = reviewed.decisions.get(record);
        const answeredBy = decision?.requestedAt && laterRoundOf(manifest, stage, decision.requestedAt);
        if (decision && answeredBy) reviewed.decisions.set(record, { ...decision, answeredBy });
      }
  }
  return reviewed;
}

const answers = (record: StageRecord | undefined) =>
  record !== undefined && (RANK[record.state] >= RANK.checked || record.state === "redo");

function laterRoundOf(manifest: Manifest, stage: string, requestedAt: string): string | undefined {
  const after = Date.parse(requestedAt);
  const later = Object.entries(manifest.rounds)
    .map(([round, { created_at, stages }]) => ({ round, created: Date.parse(created_at), record: own(stages, stage) }))
    .filter(({ created, record }) => created > after && answers(record));
  return later.sort((a, b) => a.created - b.created)[0]?.round;
}

export type JobInput = { name: string; file: string; sha256: string };

export type Todo = {
  kind: "runnable";
  key: string;
  identity: JobIdentity;
  inputs: JobInput[];
  round: string;
  version: number;
  redo?: { of: string; comment: string };
  priority: number;
  previous?: StageRecord;
  executor: Executor;
  writes_to: string;
  timeout_min?: number;
};

export type StagePlan = { batch: Batch; asset: string; stage: string } & (
  | { kind: "done"; record: StageRecord; round: string; answeredBy?: string }
  | Todo
  | { kind: "failed"; error: string }
  | {
      kind: "waiting";
      reason: string;
      blockedByFailure?: true;
      redo?: Todo["redo"];
      behindGatesOf?: { round: string; stage: string }[];
      noRunAloneStartsIt?: true;
    }
);

function recordByKey(manifest: Manifest | undefined, key: string): { record: StageRecord; round: string } | undefined {
  const ran = Object.entries(manifest?.rounds ?? {}).flatMap(([round, { stages }]) =>
    Object.values(stages).flatMap((record) => (record.job_key === key ? [{ record, round }] : [])),
  );
  return ran.find(({ record }) => isProduced(record) || record.state === "redo") ?? ran[0];
}

function ranWithAnotherAdapter(
  manifest: Manifest | undefined,
  identity: JobIdentity,
  loop: unknown,
): { record: StageRecord; round: string } | undefined {
  if (typeof loop !== "string") return undefined;
  const name = adapterInputName(loop);
  const { [name]: _current, ...others } = identity.inputs;
  for (const [round, { stages }] of Object.entries(manifest?.rounds ?? {})) {
    const record = own(stages, identity.stage);
    const ran = record?.inputs[name];
    if (record && record.job_key === jobKey({ ...identity, inputs: ran ? { ...others, [name]: ran } : others }))
      return { record, round };
  }
  return undefined;
}

type RoundPlace = { round: string; version: number };

function roundFor(
  manifest: Manifest | undefined,
  placed: PlacedStep[],
  { stage, key, first }: { stage: string; key: string; first: string },
  { version, from }: Placement,
  claimed: Map<string, number>,
  redo: Todo["redo"],
): RoundPlace {
  for (let attempt = 1; ; attempt += 1) {
    const round = attempt === 1 ? first : `${first}-${attempt}`;
    const made = own(manifest?.rounds ?? {}, round);
    if (!made) {
      if ((claimed.get(round) ?? version) !== version) continue;
      claimed.set(round, version);
      return { round, version };
    }
    const record = own(made.stages, stage);
    if (isProduced(record) || record?.state === "redo") continue;
    const inRound = placed.filter((step) => step.round === round);
    const held = made.version ?? inRound[0]?.version ?? version;
    const isThisVersion = held === version && inRound.every((step) => step.version === version);
    const onlyTheUnfinishedStep = record !== undefined && inRound.length === 1;
    const answersTheSame = made.redo_of === redo?.of && (made.comment ?? "") === (redo?.comment ?? "");
    const isAnUnfinishedRerun = onlyTheUnfinishedStep && from !== undefined && held > from && answersTheSame;
    if (record?.job_key === key || isThisVersion || isAnUnfinishedRerun) return { round, version: held };
  }
}

type Taken = { name: string; output: string };

function takenFrom({ takes }: Batch["stages"][number], need: string): Taken[] | undefined {
  const taken = own(takes ?? {}, need);
  if (Array.isArray(taken)) return taken.map((output) => ({ name: `${need}/${output}`, output }));
  return taken && Object.entries(taken).map(([name, output]) => ({ name, output }));
}

type Pin = [name: string, pinned: { file: string; sha256: string }];

function stalePinOf(store: string, asset: string, pins: Pin[], hashOf: HashOf): string | undefined {
  for (const [, pinned] of pins) {
    const onDisk = hashOf(fileIn(store, `${asset}/${pinned.file}`), pinned.sha256);
    if (onDisk !== pinned.sha256)
      return `${pinned.file} changed after it was pinned: it is ${onDisk ?? "missing"}, the batch pins ${pinned.sha256}`;
  }
  return undefined;
}

export const goesOnWithout = (
  store: string,
  asset: string,
  record: StageRecord,
  { stage, round }: { stage: string; round: string },
  decision: Decision | undefined,
): boolean =>
  RANK[record.state] >= RANK.checked && !decision?.note && goesOnWith(store, { asset, stage, round }, record);

function unapprovedOf(
  store: string,
  manifest: Manifest | undefined,
  approved: { stage: string; round: string; gate?: Gate }[],
  decisions: Reviewed["decisions"],
): string | undefined {
  for (const { stage, round, gate = "owner" } of approved) {
    const record = own(own(manifest?.rounds ?? {}, round)?.stages ?? {}, stage);
    const state = record?.state;
    const waitsFor = gate === "owner" ? "waits for its approval" : `needs it ${GATE_NEEDS[gate]}`;
    const mayGoOn =
      gate === "owner" &&
      manifest &&
      record &&
      goesOnWithout(store, manifest.id, record, { stage, round }, decisions.get(record));
    if (!mayGoOn && (!state || RANK[state] < RANK[GATE_NEEDS[gate]]))
      return `${stage} in round ${round} is ${state ?? "not produced"}: this batch ${waitsFor}`;
  }
  return undefined;
}

export const behindTheGateOf = (stage: string, { state }: Pick<StageRecord, "state">, gate: Gate) =>
  `${stage} is ${state}, its gate needs ${GATE_NEEDS[gate]}`;

const REDO = 0;
const ASSET_UNDER_WAY = 1;
const NEW_ASSET = 2;

export const fileWithinRound = (path: string) => path.split("/").slice(2).join("/");

export type FailedInThisRun = ReadonlyMap<string, string>;

function planAsset(
  store: string,
  batch: Batch,
  spec: Batch["assets"][number],
  manifest: Manifest | undefined,
  decisions: Reviewed["decisions"],
  failed: FailedInThisRun,
  hashOf: HashOf,
): StagePlan[] {
  const plans = new Map<string, StagePlan>();
  const claimed = new Map<string, number>();
  let placed: PlacedStep[] | undefined;
  const underWay = Object.values(manifest?.rounds ?? {}).some(({ stages }) =>
    Object.values(stages).some((record) => isProduced(record) || record.state === "redo"),
  );
  for (const definition of batch.stages) {
    const at = { batch, asset: spec.id, stage: definition.stage };
    const inputs: JobInput[] = [];
    let blockedBy: string | undefined;
    let blockedByFailure = false;
    let isBehindAGate = false;
    const behindGatesOf: { round: string; stage: string }[] = [];
    for (const need of definition.needs) {
      const upstream = plans.get(need);
      const gate = batch.stages.find((stage) => stage.stage === need)?.gate ?? "checks";
      const goesOn =
        gate === "owner" &&
        upstream?.kind === "done" &&
        goesOnWithout(store, spec.id, upstream.record, upstream, decisions.get(upstream.record));
      if (upstream?.kind === "failed" || (upstream?.kind === "waiting" && upstream.blockedByFailure))
        blockedByFailure = true;
      if (upstream?.kind === "failed") blockedBy ??= `${need} failed`;
      else if (upstream?.kind !== "done") blockedBy ??= `${need} is not produced yet`;
      else if (!goesOn && RANK[upstream.record.state] < RANK[GATE_NEEDS[gate]]) {
        blockedBy ??= behindTheGateOf(need, upstream.record, gate);
        isBehindAGate = true;
        if (gate === "owner") behindGatesOf.push({ round: upstream.round, stage: need });
      } else {
        const produced = Object.entries(upstream.record.outputs).map(([path, sha256]) => ({
          output: fileWithinRound(path),
          file: path,
          sha256,
        }));
        const taken = takenFrom(definition, need);
        const outputs = new Set(produced.map(({ output }) => output));
        const absent = taken?.find(({ output }) => !outputs.has(output))?.output;
        if (absent !== undefined) {
          blockedBy ??= `${need} has no output ${absent}`;
          blockedByFailure = true;
        }
        const takenByOutput = taken && Map.groupBy(taken, ({ output }) => output);
        for (const { output, file, sha256 } of produced) {
          const names = takenByOutput ? (takenByOutput.get(output) ?? []) : [{ name: `${need}/${output}` }];
          for (const { name } of names) inputs.push({ name, file, sha256 });
        }
      }
    }
    const pins = Object.entries(own(spec.inputs ?? {}, definition.stage) ?? {});
    for (const [name, pinned] of pins) inputs.push({ name, file: pinned.file, sha256: pinned.sha256 });
    const unpinnedTry = unpinnedTryOf(definition, spec.id, pins, plans.get(WINNER_STAGE));
    blockedBy ??= unpinnedTry;
    const params = { ...definition.params, ...own(spec.params, definition.stage) };
    const adapter = typeof params.adapter === "string" ? keptAdapter(store, params.adapter) : null;
    if (adapter) inputs.push({ name: adapterInputName(adapter.loop), file: adapter.file, sha256: adapter.sha256 });
    if (blockedBy) {
      placed ??= placedSteps(manifest);
      const refused = redoneStep(placed, definition.stage, decisions);
      const noRunAloneStartsIt =
        blockedByFailure ||
        isBehindAGate ||
        unpinnedTry !== undefined ||
        stalePinOf(store, spec.id, pins, hashOf) !== undefined;
      plans.set(definition.stage, {
        ...at,
        kind: "waiting",
        reason: blockedBy,
        ...(refused ? { redo: { of: refused.redone.round, comment: refused.comment } } : {}),
        ...(blockedByFailure ? { blockedByFailure } : {}),
        ...(behindGatesOf.length ? { behindGatesOf } : {}),
        ...(noRunAloneStartsIt ? { noRunAloneStartsIt } : {}),
      });
      continue;
    }
    const worker = own(batch.workers, definition.worker);
    if (!worker)
      throw new Refusal(
        `batch ${batch.name}: stage ${definition.stage} names the worker ${definition.worker}, which the batch does not define`,
      );
    const identity: JobIdentity = {
      stage: definition.stage,
      asset: spec.id,
      inputs: Object.fromEntries(inputs.map((input) => [input.name, input.sha256])),
      params,
      tool: worker.tool,
      image: worker.image,
    };
    const comments: string[] = [];
    let redo: Todo["redo"];
    const lookup = () =>
      recordByKey(manifest, jobKey(identity)) ?? ranWithAnotherAdapter(manifest, identity, params.adapter);
    let found = lookup();
    let redone: typeof found;
    while (found?.record.state === "redo") {
      redone = found;
      const comment = decisions.get(found.record)?.comment ?? "";
      comments.push(comment);
      redo = { of: found.round, comment };
      identity.params = { ...params, redo_comments: [...comments] };
      found = lookup();
    }
    const key = jobKey(identity);
    const done = found !== undefined && isProduced(found.record);
    const stalePin = done ? undefined : stalePinOf(store, spec.id, pins, hashOf);
    const unapproved = done ? undefined : unapprovedOf(store, manifest, spec.approved ?? [], decisions);
    const sentBack = redo ? { redo } : {};
    const answeredBy = found ? undefined : redone && decisions.get(redone.record)?.answeredBy;
    if (found && done) plans.set(definition.stage, { ...at, kind: "done", ...found });
    else if (redone && answeredBy) plans.set(definition.stage, { ...at, kind: "done", ...redone, answeredBy });
    else if (unapproved) plans.set(definition.stage, { ...at, kind: "waiting", reason: unapproved, ...sentBack });
    else if (stalePin)
      plans.set(definition.stage, { ...at, kind: "waiting", reason: stalePin, blockedByFailure: true, ...sentBack });
    else if (failed.has(key)) plans.set(definition.stage, { ...at, kind: "failed", error: failed.get(key) ?? "" });
    else {
      const priority = redo ? REDO : underWay ? ASSET_UNDER_WAY : NEW_ASSET;
      placed ??= placedSteps(manifest);
      const producers = producersOf(placed, identity.inputs);
      const startsFrom = redo ? undefined : own(batch.regenerates?.from ?? {}, spec.id);
      const answering =
        startsFrom === undefined ? redoneStep(placed, definition.stage, decisions, redo?.of) : undefined;
      const place =
        startsFrom === undefined
          ? placementOf(placed, {
              stage: definition.stage,
              producers,
              isSameRun: ({ record }) => record.run?.batch === batch.name,
              ...answering,
            })
          : regeneratedPlacement(placed, { producers, round: batch.round, from: startsFrom });
      const redrawn = startsFrom === undefined ? undefined : roundToRedraw(placed, startsFrom, definition.stage);
      if (redrawn !== undefined) redo = { of: redrawn, comment: batch.regenerates?.comment ?? "" };
      if (answering) redo ??= { of: answering.redone.round, comment: answering.comment };
      plans.set(definition.stage, {
        ...at,
        kind: "runnable",
        key,
        identity,
        inputs,
        ...roundFor(manifest, placed, { stage: definition.stage, key, first: batch.round }, place, claimed, redo),
        priority,
        executor: executorOf(definition),
        writes_to: writesTo(store, definition.storage),
        ...(definition.timeout_min ? { timeout_min: definition.timeout_min } : {}),
        ...(redo ? { redo } : {}),
        ...(found ? { previous: found.record } : {}),
      });
    }
  }
  return [...plans.values()];
}

function redoneStep(placed: PlacedStep[], stage: string, decisions: Reviewed["decisions"], round?: string) {
  const redone = placed.findLast(
    (step) => step.stage === stage && (round === undefined ? answers(step.record) : step.round === round),
  );
  if (!redone) return undefined;
  const decision = decisions.get(redone.record);
  if (decision?.state !== "redo" || (round === undefined && decision.answeredBy)) return undefined;
  const { comment, requestedAt } = decision;
  return { redone, comment, ...(requestedAt === undefined ? {} : { requestedAt }) };
}

function unpinnedTryOf(
  definition: Batch["stages"][number],
  asset: string,
  pins: [string, { sha256: string }][],
  winner: StagePlan | undefined,
): string | undefined {
  if (!definition.needs.includes(WINNER_STAGE) || winner?.kind !== "done") return undefined;
  const tries = pins.filter(([name]) => TRY_INPUT.test(name));
  const [only] = tries;
  if (tries.length === 1 && only && winner.record.inputs[only[0]] === only[1].sha256) return undefined;
  return `${definition.stage} pins no shape try of this winner: approve the winner with thurcast winner approve ${asset} ${winner.round} [--try <n>]`;
}

export function planBatch(
  store: string,
  batch: Batch,
  manifests: Manifests,
  decisions: Reviewed["decisions"],
  failed: FailedInThisRun = new Map(),
  hashOf: HashOf = sha256OfFileSync,
): StagePlan[] {
  return batch.assets.flatMap((spec) =>
    planAsset(store, batch, spec, manifests.get(spec.id), decisions, failed, hashOf),
  );
}

export function nextJob(plans: StagePlan[], held: ReadonlySet<string>): (StagePlan & Todo) | undefined {
  let best: (StagePlan & Todo) | undefined;
  for (const plan of plans)
    if (plan.kind === "runnable" && !held.has(plan.key) && (!best || plan.priority < best.priority)) best = plan;
  return best;
}

export type SendWith = (job: StagePlan & Todo, plans: StagePlan[], held: ReadonlySet<string>) => (StagePlan & Todo)[];

export function runOrder(plans: StagePlan[], held: ReadonlySet<string>, sendWith: SendWith): (StagePlan & Todo)[][] {
  const order: (StagePlan & Todo)[][] = [];
  const taken = new Set(held);
  for (let job = nextJob(plans, taken); job; job = nextJob(plans, taken)) {
    const sent = sendWith(job, plans, taken);
    order.push(sent);
    for (const together of sent) taken.add(together.key);
  }
  return order;
}
