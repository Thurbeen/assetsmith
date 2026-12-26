import { createHash } from "node:crypto";
import { canonicalJson } from "./runner/key.ts";
import type { StagePlan } from "./runner/plan.ts";
import type { Batch } from "./runner/schema.ts";

const OTHER_TRIES_OF_THE_SAME_WORK = new Set(["seed", "redo_comments"]);

const settingsOf = (params: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(params).filter(([name]) => !OTHER_TRIES_OF_THE_SAME_WORK.has(name)));

const digestOf = (work: Parameters<typeof canonicalJson>[0]) =>
  createHash("sha256").update(canonicalJson(work)).digest("hex");

export type Facts = { tool: string; settings: Record<string, unknown>; files?: [string, string][] };
export type Work = { files?: string; chain?: string };

const definedIn = ({ batch, asset, stage }: Pick<StagePlan, "batch" | "asset" | "stage">) => ({
  step: batch.stages.find((each) => each.stage === stage),
  spec: batch.assets.find(({ id }) => id === asset),
});

export function factsOf(plan: StagePlan): Facts {
  const { step, spec } = definedIn(plan);
  if (plan.kind !== "runnable" && plan.kind !== "done")
    return {
      tool: (step && plan.batch.workers[step.worker]?.tool.name) ?? "unknown",
      settings: settingsOf({ ...step?.params, ...spec?.params?.[plan.stage] }),
    };
  const { tool, params, inputs } = plan.kind === "runnable" ? plan.identity : plan.record;
  const withoutItsStep = (name: string) => {
    const need = step?.needs.find((each) => name.startsWith(`${each}/`));
    return need === undefined ? name : name.slice(need.length + 1);
  };
  return {
    tool: tool.name,
    settings: settingsOf(params),
    files: Object.entries(inputs)
      .map(([name, sha256]): [string, string] => [withoutItsStep(name), sha256])
      .toSorted((one, other) => (one.join() < other.join() ? -1 : 1)),
  };
}

function chainOf(batch: Batch, asset: string, stage: string): string | undefined {
  const { step, spec } = definedIn({ batch, asset, stage });
  const tool = step && batch.workers[step.worker]?.tool.name;
  if (!step || !spec || tool === undefined) return undefined;
  const sources = step.needs.map((need) => {
    const source = chainOf(batch, asset, need);
    return source && digestOf({ source, takes: step.takes?.[need] ?? "all" });
  });
  if (sources.includes(undefined)) return undefined;
  const pinned = Object.entries(spec.inputs?.[stage] ?? {}).map(([name, { sha256 }]) => [name, sha256]);
  return digestOf({
    tool,
    settings: settingsOf({ ...step.params, ...spec.params?.[stage] }),
    files: Object.fromEntries(pinned),
    sources: sources.filter((source) => source !== undefined).toSorted(),
  });
}

export function workOf(plan: StagePlan): Work {
  const { batch, asset, stage } = plan;
  const facts = factsOf(plan);
  const chain = chainOf(batch, asset, stage);
  return { ...(facts.files ? { files: digestOf(facts) } : {}), ...(chain ? { chain } : {}) };
}
