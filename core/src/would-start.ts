import type { StagePlan } from "./runner/plan.ts";
import { stagesHeldAfter } from "./runner/queue.ts";

export function stepsARunWouldStart(plansOfAsset: StagePlan[]): Set<string> {
  const starts = new Set<string>();
  const planOf = new Map(plansOfAsset.map((plan) => [plan.stage, plan]));
  for (const plan of plansOfAsset) {
    if (stagesHeldAfter(plan.batch).has(plan.stage)) continue;
    if (plan.kind === "runnable") starts.add(plan.stage);
    if (plan.kind !== "waiting" || plan.noRunAloneStartsIt) continue;
    const needs = plan.batch.stages.find(({ stage }) => stage === plan.stage)?.needs ?? [];
    const notMade = needs.filter((need) => planOf.get(need)?.kind !== "done");
    if (notMade.length && notMade.every((need) => starts.has(need))) starts.add(plan.stage);
  }
  return starts;
}
