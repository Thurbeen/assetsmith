import { createHash } from "node:crypto";
import { readdirSync, rmSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { cacheRoot, NAME } from "../../core/src/compat.ts";
import { keptSteps } from "../../core/src/current-version.ts";
import { madeAgainIn, saidOf } from "../../core/src/made-again.ts";
import { DESIGN_OUTPUT, PREVIEW_STAGE } from "../../core/src/designs.ts";
import { drawSheet, MOST_COLUMNS, type SheetGroup, sheetSize } from "../../core/src/image/sheet.ts";
import { writeFileAtomic } from "../../core/src/runner/files.ts";
import { loadManifest } from "../../core/src/runner/plan.ts";
import { Refusal } from "../../core/src/runner/queue.ts";
import { hashesOnDisk } from "../../core/src/files-as-made.ts";
import { type Outputs, seenValue } from "../../core/src/seen.ts";
import { type AssetSteps, mediaOf, type PreviewRound, type StepFile } from "../../core/src/steps.ts";
import { type LineEntry, NOT_A_VIEW, type VersionState } from "../../core/src/version-line.ts";
import type { Config } from "./config.ts";
import { viewOfFile } from "./monitor.ts";
import { absolute } from "./pictures.ts";
import { reportOf } from "./steps.ts";

const TALLEST = 8000;
const SHEETS_KEPT = 50;

type Source = { asset: string; round: string; file: string };
type DesignCell = Source & { design: number };
type ViewCell = Source & { stage: string; view: string };
type VersionCell = { asset: string; version: number; state: VersionState; file?: string; instead?: string };
type AnyCell = DesignCell | ViewCell | VersionCell;
type Cell = AnyCell & { label: string };
type LegendCell = AnyCell & { unreadable?: true };

type StepShown = { asset: string; round: string; stage: string; seen: string; not_drawn?: string[] };
export type Sheet = {
  sheet: string;
  width: number;
  height: number;
  cells: LegendCell[];
  seen: StepShown[];
  left_out: string[];
};

type NoPicture = Omit<Sheet, "sheet" | "width" | "height"> & { sheet: null; files: string[] };

const command = (...words: string[]) => `${NAME} ${words.join(" ")}`;
const READ_PATHS = `read their paths with ${command("run list --json")}`;

function assetNamed(assets: AssetSteps[], id: string): AssetSteps {
  const found = assets.find((asset) => asset.id === id);
  if (!found) throw new Refusal(`no asset ${id} in this project: list them with ${command("run list")}`);
  return found;
}

function nextCommand(config: Config, asset: AssetSteps, isWanted: (stage: string) => boolean): string {
  const madeAgain = madeAgainIn(reportOf(config));
  for (const { batch, state, steps } of asset.runs) {
    const open = steps.find((step) => step.kind === "stage" && isWanted(step.stage) && step.state !== "done");
    if (!open) continue;
    if (open.state === "running") return `${open.stage} is running, follow it with ${command("batch list")}`;
    const successor = madeAgain.get(batch);
    if (successor) return `nothing starts ${batch} by itself: ${saidOf(successor)}`;
    if (state === "stopped") return `its batch is stopped, release it with ${command("batch resume", batch)}`;
    if (open.state === "failed") return `${open.stage} failed, read why with ${command("run list --json")}`;
    return `draw it with ${command("batch run", batch)}`;
  }
  return `see its stages with ${command("run list --json")}`;
}

type StepMade = Omit<StepShown, "seen"> & { outputs: Outputs };

const valuesOf = (config: Config, steps: Iterable<StepMade>): StepShown[] =>
  [...steps].flatMap(({ outputs, ...step }) => {
    const onDisk = hashesOnDisk(config.store, { ...step, outputs });
    return onDisk ? [{ ...step, seen: seenValue(onDisk) }] : [];
  });

function stepsToDecide(config: Config, asset: string): StepShown[] {
  const newest = new Map<string, StepMade>();
  for (const [round, { stages }] of Object.entries(loadManifest(config.store, asset)?.rounds ?? {}))
    for (const [stage, { outputs }] of Object.entries(stages))
      if (Object.keys(outputs).length) newest.set(stage, { asset, round, stage, outputs });
  const kept = (keptSteps(config.store, asset) ?? []).flatMap(({ round, stage, record: { outputs } }): StepMade[] =>
    Object.keys(outputs).length ? [{ asset, round, stage, outputs }] : [],
  );
  const isKept = ({ round, stage }: StepMade) => kept.some((each) => each.round === round && each.stage === stage);
  return valuesOf(config, [...kept, ...[...newest.values()].filter((step) => !isKept(step))]);
}

function stepsIn(config: Config, cells: (Cell | undefined)[]): StepShown[] {
  const steps = new Map<string, StepMade>();
  for (const cell of cells) {
    if (!cell || !("round" in cell)) continue;
    const { asset, round } = cell;
    const stage = "stage" in cell ? cell.stage : PREVIEW_STAGE;
    const outputs = loadManifest(config.store, asset)?.rounds[round]?.stages[stage]?.outputs;
    if (outputs) steps.set(`${asset}/${round}/${stage}`, { asset, round, stage, outputs });
  }
  return valuesOf(config, steps.values());
}

const isPreview = (stage: string) => stage === PREVIEW_STAGE;

function previewRound(
  config: Config,
  asset: AssetSteps,
  round: string | undefined,
  fix: (known: string[]) => string,
): PreviewRound {
  const rounds = asset.previews ?? [];
  const newest = rounds[0];
  if (!newest) throw new Refusal(`${asset.id} has no preview picture yet: ${nextCommand(config, asset, isPreview)}`);
  const found = round === undefined ? newest : rounds.find((each) => each.round === round);
  if (found) return found;
  const known = rounds.map((each) => each.round);
  throw new Refusal(`${asset.id} has no preview round ${round}, only ${known.join(", ")}: try ${fix(known)}`);
}

const designOf = (file: StepFile) => Number(DESIGN_OUTPUT.exec(file.path)?.[1]);

const designCells = (config: Config, asset: string, { round, designs }: PreviewRound): (Cell & DesignCell)[] =>
  designs
    .map((file) => ({ asset, round, design: designOf(file), file: absolute(config, file.path) }))
    .sort((a, b) => a.design - b.design)
    .map((cell) => ({ ...cell, label: `${cell.design}` }));

function keepNewest(folder: string) {
  const byAge = readdirSync(folder)
    .filter((name) => name.endsWith(".png"))
    .map((name) => ({ path: join(folder, name), at: statSync(join(folder, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  for (const { path } of byAge.slice(SHEETS_KEPT)) rmSync(path, { force: true });
}

const fits = (columns: number, groups: SheetGroup<Cell>[]) => sheetSize({ columns, groups }).height <= TALLEST;

async function made(
  seen: StepShown[],
  form: string,
  columns: number,
  groups: SheetGroup<Cell>[],
  tooTall: string,
  leftOut: string[] = [],
): Promise<Sheet> {
  if (!fits(columns, groups)) throw new Refusal(`these pictures do not fit one sheet: ${tooTall}`);
  const { png, width, height, unreadable } = await drawSheet({ columns, groups });
  const folder = join(cacheRoot(), "sheets");
  const sheet = join(folder, `${form}-${createHash("sha256").update(png).digest("hex").slice(0, 12)}.png`);
  writeFileAtomic(sheet, png);
  keepNewest(folder);
  const cells = groups.flatMap((group) =>
    group.cells.flatMap((cell) => {
      if (!cell) return [];
      const { label: _, ...source } = cell;
      return [{ ...source, ...(unreadable.has(cell) ? { unreadable: true as const } : {}) }];
    }),
  );
  return { sheet, width, height, cells, seen, left_out: leftOut };
}

export function previewSheet(config: Config, named: string[], round: string | undefined): Promise<Sheet> {
  const { assets } = reportOf(config);
  const has = (asset: AssetSteps) => (asset.previews ?? []).some((each) => round === undefined || each.round === round);
  const chosen = named.length ? [...new Set(named)].map((id) => assetNamed(assets, id)) : assets.filter(has);
  if (!chosen.length) {
    const next = round === undefined ? command("batch list") : command("sheet previews");
    throw new Refusal(
      `no asset has a preview picture${round === undefined ? " yet" : ` in round ${round}`}: see ${next}`,
    );
  }
  const groups = chosen.map((asset) => {
    const preview = previewRound(config, asset, round, ([newest = ""]) =>
      command("sheet previews", asset.id, "--round", newest),
    );
    return { title: `${asset.id}  ${preview.round}`, cells: designCells(config, asset.id, preview) };
  });
  const columns = Math.min(MOST_COLUMNS, Math.max(...groups.map(({ cells }) => cells.length)));
  const fitting = chosen.filter((_, at) => fits(columns, groups.slice(0, at + 1))).map(({ id }) => id);
  const fewer = command("sheet previews", ...fitting, ...(round === undefined ? [] : ["--round", round]));
  return made(
    stepsIn(
      config,
      groups.flatMap(({ cells }) => cells),
    ),
    "previews",
    columns,
    groups,
    fitting.length ? `name fewer assets, as in ${fewer}` : READ_PATHS,
    named.length ? [] : assets.filter((asset) => !has(asset)).map(({ id }) => id),
  );
}

export function compareSheet(config: Config, id: string, rounds: [string, string]): Promise<Sheet> {
  const asset = assetNamed(reportOf(config).assets, id);
  const [left, right] = rounds.map((round, at) => {
    const fix = (known: string[]) => {
      const other = known.find((each) => each !== rounds[1 - at]);
      return other ? command("sheet compare", id, ...rounds.with(at, other)) : command("sheet previews", id);
    };
    return designCells(config, id, previewRound(config, asset, round, fix)).map((cell) => ({
      ...cell,
      label: `${cell.round}  ${cell.design}`,
    }));
  }) as [(Cell & DesignCell)[], (Cell & DesignCell)[]];
  const designs = [...new Set([...left, ...right].map(({ design }) => design))].sort((a, b) => a - b);
  const cells = designs.flatMap((design) => [left, right].map((side) => side.find((cell) => cell.design === design)));
  return made(
    stepsIn(config, cells),
    "compare",
    2,
    [{ title: id, cells }],
    `show one round with ${command("sheet previews", id, "--round", rounds[1])}`,
  );
}

type Recorded = { stage: string; round: string; path: string };

function recordedPictures(config: Config, runner: boolean, asset: AssetSteps): Recorded[] {
  const recorded = runner
    ? Object.entries(loadManifest(config.store, asset.id)?.rounds ?? {}).flatMap(([round, { stages }]) =>
        Object.entries(stages).flatMap(([stage, { outputs }]) =>
          Object.keys(outputs).map((path) => ({ stage, round, path: `${asset.id}/${path}` })),
        ),
      )
    : asset.runs.flatMap((run) =>
        run.steps.flatMap(({ stage, round = run.round, outputs }) =>
          outputs.map(({ path }) => ({ stage, round, path })),
        ),
      );
  const kept = keptSteps(config.store, asset.id);
  const isCurrent = ({ stage, round }: Recorded) =>
    !kept || kept.some((step) => step.stage === stage && step.round === round);
  return recorded
    .filter(isCurrent)
    .filter(({ stage, path }) => !isPreview(stage) && mediaOf(path) === "image" && !NOT_A_VIEW.test(basename(path)));
}

const viewIn = (path: string) => viewOfFile(basename(path)) ?? basename(path).replace(/\.\w+$/, "");

export type VersionPictures = { label: string; stage: string; round: string; files: string[] };
export type PicturePair = [VersionPictures, VersionPictures];

export function versionSheet(config: Config, id: string, pairs: PicturePair[]): Promise<Sheet> {
  const cells = pairs.flatMap((pair) => {
    const [left, right] = pair.map(({ label, stage, round, files }) =>
      files
        .filter((path) => mediaOf(path) === "image" && !NOT_A_VIEW.test(basename(path)))
        .map((path) => {
          const view = viewIn(path);
          return { asset: id, round, stage, view, file: absolute(config, path), label: `${label}  ${view}` };
        }),
    ) as [(Cell & ViewCell)[], (Cell & ViewCell)[]];
    if (!left.length || !right.length) return [];
    const views = [...new Set([...left, ...right].map(({ view }) => view))];
    return views.flatMap((view) => [left, right].map((side) => side.find((cell) => cell.view === view)));
  });
  if (!cells.length) throw new Refusal("no step that ran again has a picture in both versions");
  return made(stepsIn(config, cells), "versions", 2, [{ title: id, cells }], READ_PATHS);
}

export function lineSheet(
  config: Config,
  asset: string,
  versions: Pick<LineEntry, "version" | "state" | "preview" | "results">[],
): Promise<Sheet> {
  if (!versions.some(({ preview }) => preview !== null)) throw new Refusal(`no version of ${asset} has a preview yet`);
  const cells = versions.map(({ version, state, preview, results }) => ({
    asset,
    version,
    state,
    ...(preview === null
      ? { instead: results.length ? "no preview" : "no result" }
      : { file: absolute(config, preview) }),
    label: `Version ${version}  ${state}`,
  }));
  return made(
    [],
    "line",
    Math.min(MOST_COLUMNS, cells.length),
    [{ title: asset, cells }],
    `read their paths with ${command("asset versions", asset)}`,
  );
}

const filesOf = (config: Config, asset: string, steps: StepShown[]) =>
  steps.flatMap(({ round, stage }) =>
    Object.keys(loadManifest(config.store, asset)?.rounds[round]?.stages[stage]?.outputs ?? {}).map((path) =>
      absolute(config, `${asset}/${path}`),
    ),
  );

export async function assetSheet(config: Config, id: string): Promise<Sheet | NoPicture> {
  const steps = stepsToDecide(config, id);
  const report = reportOf(config);
  const asset = assetNamed(report.assets, id);
  const newest = new Map<string, Cell & ViewCell>();
  for (const { stage, round, path } of recordedPictures(config, report.runner, asset)) {
    const view = viewIn(path);
    const label = `${stage}  ${view}  ${round}`;
    newest.set(`${stage}/${view}`, { asset: id, round, stage, view, file: absolute(config, path), label });
  }
  const cells = [...newest.values()];
  if (!cells.length) {
    if (asset.previews)
      throw new Refusal(`${id} has no picture past its previews yet: see ${command("sheet previews", id)}`);
    if (steps.length) return { sheet: null, files: filesOf(config, id, steps), cells, seen: steps, left_out: [] };
    throw new Refusal(`${id} has no picture yet: ${nextCommand(config, asset, () => true)}`);
  }
  const isDrawn = (step: StepShown) => cells.some(({ round, stage }) => round === step.round && stage === step.stage);
  const seen = steps.map((step) => (isDrawn(step) ? step : { ...step, not_drawn: filesOf(config, id, [step]) }));
  return made(seen, "asset", Math.min(MOST_COLUMNS, cells.length), [{ title: id, cells }], READ_PATHS);
}

function wordsOf(cell: AnyCell): string[] {
  if ("version" in cell) return [`Version ${cell.version}`, cell.state];
  return [cell.round, "design" in cell ? `design ${cell.design}` : `${cell.stage} ${cell.view}`];
}

const cellLine = (cell: LegendCell) =>
  [
    cell.asset,
    ...wordsOf(cell),
    ...(cell.unreadable ? ["cannot be read"] : []),
    cell.file ?? ("instead" in cell ? cell.instead : undefined) ?? "no picture",
  ].join("  ");

const valueLines = (seen: StepShown[]) => [
  ...(seen.length ? ["to decide on what this shows, add its value to the command:"] : []),
  ...seen.flatMap(({ asset, round, stage, seen: value, not_drawn: files = [] }) => [
    `  ${asset}  ${round}  ${stage}  --seen ${value}${files.length ? "  not on the sheet, show these files first:" : ""}`,
    ...files.map((file) => `    ${file}`),
  ]),
];

export const sheetLines = (made: Sheet | NoPicture): string =>
  [
    ...(made.sheet === null
      ? ["no picture to draw. Show these files:", ...made.files.map((file) => `  ${file}`)]
      : [`${made.sheet}  ${made.width}x${made.height}`]),
    ...made.cells.map((cell) => `  ${cellLine(cell)}`),
    ...valueLines(made.seen),
    ...(made.left_out.length ? [`left out, no preview to show: ${made.left_out.join(", ")}`] : []),
  ].join("\n");
