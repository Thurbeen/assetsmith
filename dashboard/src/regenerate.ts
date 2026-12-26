import { ContractError } from "../../core/src/contract.ts";
import {
  type Asked,
  type AssetPlan,
  assertCanBeAsked,
  type PlannedStep,
  planRegenerate,
  regenerateBatches,
  type StepSetting,
} from "../../core/src/regenerate.ts";
import { changingRequests, closeRequest, readRequests, recordRequest } from "../../core/src/regenerate-requests.ts";
import { queueOnHold } from "../../core/src/runner/hold.ts";
import { queueBatch } from "../../core/src/runner/local.ts";
import { queueableBatch, readQueue, Refusal } from "../../core/src/runner/queue.ts";
import type { Batch, QueueEntry } from "../../core/src/runner/schema.ts";
import { NOTHING_MADE_AGAIN } from "../../core/src/made-again.ts";
import { type Executor, executorOf, queueAsRun } from "../../core/src/runner/stage-settings.ts";
import { batchTitles, regenerateTitle } from "../../core/src/runner/titles.ts";
import { audit } from "./access.ts";
import type { Input, Scope } from "./api.ts";
import { versionNumber } from "./asset-versions.ts";
import type { AccessControl } from "./config.ts";
import { type DryRunReport, dryRunOf } from "./dry-run.ts";
import { wrongUsage } from "./input.ts";
import { Refused } from "./review.ts";
import { commandIn, storeOf } from "./scope.ts";

export type Regenerate = Asked & { assets: string[]; comment: string };

export type PlacedStep = PlannedStep & { place?: Executor["place"] };
export type PlannedAsset = Omit<AssetPlan, "part" | "steps"> & { batch: string | null; steps: PlacedStep[] };

export type QueuedBatch = {
  batch: string;
  title: string;
  state: string;
  reason?: string;
  release?: string;
  next?: string;
  warning?: string;
};

export type Planned = { comment: string; title: string; assets: PlannedAsset[]; costs: DryRunReport[] };
export type Regenerated = Planned & { batches: QueuedBatch[]; dry_run?: true };

export type Plan = { planned: Planned; batches: Batch[]; renting: Set<string> };

const asIfQueued = (batch: Batch): QueueEntry => ({
  version: 2,
  state: "queued",
  added_at: new Date().toISOString(),
  batch,
});

export function planOf(scope: Scope, { assets, comment, ...asked }: Regenerate): Plan {
  const store = storeOf(scope);
  const named = [...new Set(assets)];
  const plans = named.map((asset) => planRegenerate(store, asset, asked));
  const batches = regenerateBatches(store, plans, comment);
  const entries = batches.map(asIfQueued);
  const names = new Set(batches.map(({ name }) => name));
  const asRun = queueAsRun(store, entries).flatMap(({ batch }) => (names.has(batch.name) ? [batch] : []));
  const renting = new Set(
    asRun.filter(({ stages }) => stages.some(({ placement }) => placement === "rented")).map(({ name }) => name),
  );
  const batchOf = (asset: string) => asRun.find((batch) => batch.assets.some(({ id }) => id === asset));
  const placed = ({ part: _part, ...plan }: AssetPlan): PlannedAsset => {
    const batch = batchOf(plan.asset);
    const steps = plan.steps.map((step): PlacedStep => {
      const stage = step.does === "runs" && batch?.stages.find((each) => each.stage === step.step);
      return stage ? { ...step, place: executorOf(stage).place } : step;
    });
    return { ...plan, steps, batch: batch?.name ?? null };
  };
  return {
    batches,
    renting,
    planned: {
      comment,
      title: regenerateTitle(named, comment),
      assets: plans.map(placed),
      costs: [...renting].map((name) => dryRunOf(scope, name, entries, { madeAgain: NOTHING_MADE_AGAIN })),
    },
  };
}

export const dryRunAnswer = ({ planned }: Plan): Regenerated => ({
  ...planned,
  assets: planned.assets.map((each) => ({ ...each, batch: null })),
  batches: [],
  dry_run: true,
});

export function queuePlan(scope: Scope, { planned, batches, renting }: Plan): Regenerated {
  const store = storeOf(scope);
  for (const batch of batches) queueableBatch(store, batch, "the new version");
  const warnings = new Map<string, string>();
  for (const batch of batches) {
    if (renting.has(batch.name)) queueOnHold(store, batch, "the new version");
    else {
      const { warning } = queueBatch(store, batch, "the new version", scope.agentTask);
      if (warning) warnings.set(batch.name, warning);
    }
  }
  const titles = batchTitles(readQueue(store));
  return {
    ...planned,
    batches: batches.map(({ name }) => {
      const warning = warnings.get(name);
      return {
        batch: name,
        title: titles.get(name) ?? name,
        state: renting.has(name) ? "on hold" : "queued",
        ...(renting.has(name) ? { release: commandIn(scope, `batch resume ${name}`) } : {}),
        next: commandIn(scope, `batch run ${name}`),
        ...(warning ? { warning } : {}),
      };
    }),
  };
}

function inWords<Result>(work: () => Result): Result {
  try {
    return work();
  } catch (error) {
    if (error instanceof Refusal || error instanceof ContractError) throw new Refused(409, error.message);
    throw error;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const textIn = (value: unknown, what: string): string =>
  typeof value === "string" && value.trim() ? value.trim() : wrongUsage(`${what} must be a text that is not empty`);

function assetsIn(value: unknown): string[] {
  const isAList = Array.isArray(value) && value.length > 0 && value.every((each) => typeof each === "string" && each);
  return isAList ? (value as string[]) : wrongUsage("assets must be a list of asset names");
}

function settingsIn(value: unknown): StepSetting[] {
  if (!isObject(value) || !Object.values(value).every(isObject))
    return wrongUsage('settings must be an object of settings by step, as in {"picture":{"seed":2}}');
  return Object.entries(value as Record<string, Record<string, unknown>>).flatMap(([step, settings]) =>
    Object.entries(settings).map(([key, each]) => ({ target: `${step}.${key}`, to: { value: each } })),
  );
}

function whereToStart({ from, version }: Input): Pick<Asked, "from" | "version"> {
  const number = versionNumber(version);
  return {
    ...(from === undefined || from === "" ? {} : { from: textIn(from, "from") }),
    ...(number === undefined ? {} : { version: number }),
  };
}

function settingsInQuery(value: unknown): StepSetting[] {
  if (value === undefined || value === "") return [];
  try {
    return settingsIn(JSON.parse(String(value)));
  } catch (error) {
    if (error instanceof SyntaxError) return wrongUsage("settings must be JSON");
    throw error;
  }
}

export function regeneratePlan(scope: Scope, input: Input): Regenerated {
  const sets = settingsInQuery(input.settings);
  const newSeed = input.new_seed === "true";
  const assets = assetsIn(
    String(input.assets ?? "")
      .split(",")
      .filter(Boolean),
  );
  const everyStep = sets.length === 0 && !newSeed;
  return inWords(() =>
    dryRunAnswer(planOf(scope, { assets, comment: "as recorded", sets, newSeed, everyStep, ...whereToStart(input) })),
  );
}

export const regenerateRequests = (scope: Scope) => inWords(() => ({ requests: readRequests(storeOf(scope)) }));

async function regenerateAsked(scope: Scope, who: string, body: unknown) {
  if (!isObject(body)) return wrongUsage("send a JSON object");
  const asked = { assets: assetsIn(body.assets), comment: textIn(body.comment, "comment"), ...whereToStart(body) };
  if (body.mode === "agent") {
    const store = storeOf(scope);
    inWords(() => {
      for (const asset of asked.assets) assertCanBeAsked(store, asset, asked);
    });
    return { request: await recordRequest(store, { ...asked, asked_by: who }) };
  }
  if (body.mode !== "new-seed" && body.mode !== "settings")
    return wrongUsage("mode must be one of agent, new-seed, settings");
  const newSeed = body.mode === "new-seed";
  const sets = newSeed ? [] : settingsIn(body.settings);
  return inWords(() => queuePlan(scope, planOf(scope, { ...asked, sets, newSeed })));
}

async function dismissAsked(scope: Scope, who: string, body: unknown) {
  if (!isObject(body)) return wrongUsage("send a JSON object");
  const id = textIn(body.id, "id");
  const store = storeOf(scope);
  try {
    return await changingRequests(store, () => ({
      request: closeRequest(store, id, { state: "dismissed", reason: `withdrawn by ${who} on the page` }),
    }));
  } catch (error) {
    if (error instanceof Refusal) throw new Refused(409, error.message);
    throw error;
  }
}

type PersonAct = (scope: Scope, who: string, body: unknown) => Promise<unknown>;

export const byAPerson =
  (action: string, act: PersonAct) => async (scope: Scope, control: AccessControl, who: string, body: unknown) => {
    const { agentTask } = scope;
    const record = (code: number) => audit(control, who, action, agentTask ? [agentTask] : [], code);
    try {
      if (agentTask !== undefined)
        throw new Refused(403, `only a person asks for this on the page; refused for ${agentTask}`);
      const answer = await act(scope, who, body);
      record(0);
      return answer;
    } catch (error) {
      record(1);
      throw error;
    }
  };

export const regenerateOnThePage = byAPerson("regenerate", regenerateAsked);
export const dismissOnThePage = byAPerson("regenerate-dismiss", dismissAsked);
