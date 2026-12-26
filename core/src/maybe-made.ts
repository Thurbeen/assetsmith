import { canonicalJson } from "./runner/key.ts";
import type { StagePlan } from "./runner/plan.ts";
import type { Judged, LaterWorkFound } from "./replaced-batches.ts";
import { ADDED_MODEL_STAGE } from "./result-type.ts";
import { type Facts, factsOf } from "./same-work.ts";

export type MaybeMade = Record<string, string[]>;
type PlanOf = (batch: string, asset: string, stage: string) => StagePlan | undefined;

const LONGEST_VALUE_SHOWN = 24;
const RESULTS_NAMED = 3;
const ASSETS_NAMED = 3;

const isShort = (value: unknown) =>
  value === undefined || (typeof value !== "object" && String(value).length <= LONGEST_VALUE_SHOWN);

const shownValue = (value: unknown) => (value === undefined ? "not set" : String(value));

function differencesOf(later: Facts, missing: Facts): string[] {
  const names = [...new Set([...Object.keys(missing.settings), ...Object.keys(later.settings)])];
  const settings = names.flatMap((name) => {
    const [made, asked] = [later.settings[name], missing.settings[name]];
    if (canonicalJson(made ?? null) === canonicalJson(asked ?? null)) return [];
    return isShort(made) && isShort(asked)
      ? `${name} ${shownValue(made)}, not ${shownValue(asked)}`
      : `the setting ${name}`;
  });
  return [...(later.tool === missing.tool ? [] : [`tool ${later.tool}, not ${missing.tool}`]), ...settings];
}

const PICTURES_SAID = {
  "the same": "it was made from the same picture",
  another: "it was made from another picture",
  related: "it was made from another picture of the same version",
  "of no version": "it was made from a picture file that is the picture of no version",
  unknown: "the record does not say that both take the same picture",
};

function whatDiffers(
  { isLost, asset, missing, later, pictures, takesTheCurrent }: Judged,
  batch: string,
  planOf: PlanOf,
) {
  const plan = planOf(batch, asset, missing.stage);
  const other = later && planOf(later.batch, asset, later.step.stage);
  const isAdded = later?.step.stage === ADDED_MODEL_STAGE;
  return [
    ...(isLost ? ["its file is not found here"] : []),
    ...(pictures ? [PICTURES_SAID[pictures]] : []),
    ...(pictures === "another"
      ? [
          takesTheCurrent
            ? "the missing one takes the current picture"
            : "the missing one does not take the current picture",
        ]
      : []),
    ...(isAdded || !plan || !other ? [] : differencesOf(factsOf(other), factsOf(plan))),
    ...(missing.asks_redo ? ["a person asked for the missing one again"] : []),
  ];
}

function namedAssets(assets: string[]): string {
  const more = assets.length - ASSETS_NAMED;
  return `${assets.slice(0, ASSETS_NAMED).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

export function maybeMadeOf({ successors, judged }: LaterWorkFound, planOf: PlanOf): MaybeMade {
  return Object.fromEntries(
    [...judged].flatMap(([batch, jobs]) => {
      const { redone_by, replaced_by } = successors.get(batch) ?? {};
      if (redone_by || replaced_by) return [];
      const unsure = jobs.flatMap((job) =>
        job.later && job.outcome !== "made"
          ? [
              {
                asset: job.asset,
                by: `${job.later.step.stage} of ${job.later.batch}`,
                what: job.later.step.outputs.some(({ media }) => media === "model") ? "a model" : "a result",
                missing: job.missing.stage,
                differs: whatDiffers(job, batch, planOf).join("; "),
              },
            ]
          : [],
      );
      const alike = Map.groupBy(unsure, ({ by, missing, differs }) => JSON.stringify([by, missing, differs]));
      const said = [...alike.values()].flatMap((same) => {
        const [first] = same;
        if (!first) return [];
        const assets = namedAssets(same.map(({ asset }) => asset));
        return `${first.by} made ${first.what} of ${assets} later. It may be the missing ${first.missing} or something else${first.differs && `: ${first.differs}`}.`;
      });
      const more = said.length - RESULTS_NAMED;
      if (!said.length) return [];
      return [
        [batch, [...said.slice(0, RESULTS_NAMED), ...(more > 0 ? [`${more} more later models are like these.`] : [])]],
      ];
    }),
  );
}
