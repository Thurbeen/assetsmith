import type { Manifest } from "./documents.ts";
import { mediaOf } from "./media.ts";
import { RENDER } from "./result-type.ts";
import { fileWithinRound } from "./runner/plan.ts";
import { type GateOf, makesAModel, modelOf, pictureOf } from "./two-decisions.ts";
import { type AssetVersion, versionsOf } from "./versions.ts";

const picturesIn = (files: Record<string, string>, nameOf: (path: string) => string) =>
  Object.entries(files).flatMap(([path, sha256]) =>
    mediaOf(path) === "image" && !RENDER.test(nameOf(path)) ? [sha256] : [],
  );

const EVERY_GATE_IS_A_PERSON: GateOf = () => "owner";

export type AssetPictures = { current: string[]; besideIt: string[]; ofOtherVersions: string[] };

export const NO_PICTURES: AssetPictures = { current: [], besideIt: [], ofOtherVersions: [] };

function currentIn(versions: AssetVersion[], gateOf: GateOf, kept: number | undefined): string[] {
  const pictureIn = (version: AssetVersion) => pictureOf(version, gateOf) ?? pictureOf(version, EVERY_GATE_IS_A_PERSON);
  const keptVersion = versions.find(({ number }) => number === kept);
  if (keptVersion) {
    const picture = pictureIn(keptVersion);
    if (picture) return picturesIn(picture.record.outputs, fileWithinRound);
    return picturesIn(modelOf(keptVersion)?.record.inputs ?? {}, (name) => name);
  }
  const approved = versions
    .map((version) =>
      pictureIn({ ...version, steps: version.steps.filter(({ record }) => record.state === "approved") }),
    )
    .findLast((step) => step !== undefined);
  return approved ? picturesIn(approved.record.outputs, fileWithinRound) : [];
}

export function picturesOfAsset(manifest: Manifest, gateOf: GateOf, kept: number | undefined): AssetPictures {
  const versions = versionsOf(manifest);
  const current = currentIn(versions, gateOf, kept);
  const drawn = versions.map(({ steps }) =>
    steps.filter(({ record }) => !makesAModel(record)).flatMap(({ record }) => Object.values(record.outputs)),
  );
  const besideIt = [...current, ...drawn.filter((files) => files.some((each) => current.includes(each))).flat()];
  return { current, besideIt, ofOtherVersions: drawn.flat().filter((each) => !besideIt.includes(each)) };
}
