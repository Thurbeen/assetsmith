import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { batch, fakeWorker, stage } from "../../core/test/runner/support.ts";
import { Browser, findChromium, VIEWPORTS, type Viewport } from "./browser.ts";
import { answer, emptyProject, fileOf, type Side, thurcast } from "./command-support.ts";
import { type RunningDashboard, startDashboard } from "./dashboard-server.ts";
import type { DryRunReport } from "../src/dry-run.ts";
import { ADDED, DENSE, RENDERED, type StandInBlender, standInBlender, storeOfModels } from "./model-store.ts";

const chromium = findChromium();
const sized = (name: string) => VIEWPORTS.find((viewport) => viewport.name === name) as Viewport;

const LONG = `the kiln stopped: ${"the glaze ran over the shelf and ".repeat(9)}nothing was kept`;
const TRACE = `${LONG}\n  at the second shelf\n  at the door of the kiln`;

const step = (name: string) => `document.querySelector('[data-step-name="${name}"]')`;
const panel = (name: string) => `document.querySelector('.pipeline-lower [aria-label="${name}"]')`;
const textOf = (place: string) => `(${place}?.textContent ?? "").trim().replace(/\\s+/g, " ")`;
const picturesIn = (place: string) => `[...${place}.querySelectorAll('.pic')].map((pic) => ({
  asset: pic.title,
  source: pic.querySelector('img')?.getAttribute('src') ?? "",
  letter: pic.querySelector('.pic-blank')?.textContent.trim() ?? "",
}))`;
const problem = (batchName: string) => `document.querySelector('[data-problem="${batchName}"]')`;
const boxOf = (place: string) => `(() => {
  const { left, right, top, bottom, height } = ${place}.getBoundingClientRect();
  return { left: Math.round(left), right: Math.round(right), top: Math.round(top), bottom: Math.round(bottom), height: Math.round(height) };
})()`;

type Picture = { asset: string; source: string; letter: string };
type Box = { left: number; right: number; top: number; bottom: number; height: number };

function nowRents(at: Side, name: string, price?: number, steps?: string[]) {
  const file = join(at.world.store, "_pipeline", "queue", `${name}.json`);
  const entry = JSON.parse(readFileSync(file, "utf8"));
  for (const each of entry.batch.stages) if (steps?.includes(each.stage) ?? true) each.placement = "rented";
  entry.batch.workers.fake = {
    ...fakeWorker(at.world),
    rental: {
      image: "example/fake:1",
      gpu_type: "NVIDIA A40",
      port: 8188,
      startup_seconds: 600,
      seconds_per_job: 1200,
      ...(price === undefined ? {} : { price_per_hour: price }),
    },
  };
  writeFileSync(file, JSON.stringify(entry));
}

describe("what the Pipeline page says is true of the store", {
  skip: chromium ? false : "no Chromium found: set CHROME_BIN to run the browser checks",
}, () => {
  let at: Side;
  let kiln: Side;
  let blender: StandInBlender;
  let browser: Browser;
  let dashboard: RunningDashboard;
  let queued = 0;

  const add = (
    to: Side,
    name: string,
    assets: Parameters<typeof batch>[2],
    stages: Parameters<typeof batch>[3],
    round = "r1",
  ) => answer(to, "batch", "add", fileOf(`${name}.json`, batch(to.world, name, assets, stages, { round })));

  before(async () => {
    blender = standInBlender();
    at = await storeOfModels(blender);
    const plate = { id: "plate", kind: "prop", params: { throw: { files: ["a.glb"] } } };
    const failsInTheFirstRound = { files: ["a.glb"], fail_in_round: "r1" };
    const bowl = { id: "bowl", kind: "prop", params: { throw: failsInTheFirstRound } };
    add(at, "bowls-1", [bowl, plate], [stage("throw")]);
    add(at, "bowls-2", ["bowl"], [stage("cast", { params: failsInTheFirstRound })], "r2");
    add(at, "pots-1", ["pot"], [stage("turn", { params: { fail: "the clay was dry" } })]);
    for (const name of ["bowls-1", "bowls-2", "pots-1"]) thurcast(at, "batch", "run", name);
    answer(at, "batch", "stop", "pots-1", "--reason", "replaced by bowls-2");

    kiln = emptyProject();
    const cold = { params: { fail: "the kiln is cold" } };
    add(
      kiln,
      "vases-1",
      ["vase"],
      [stage("glaze", { gate: "owner", params: { fail: TRACE } }), stage("polish", { needs: ["glaze"] })],
    );
    add(kiln, "tiles-1", ["tile"], [stage("fire", cold)]);
    add(kiln, "tiles-2", ["slate"], [stage("fuse", cold)]);
    add(kiln, "cups-1", ["cup"], [stage("mould", cold), stage("paint", { needs: ["mould"] })]);
    for (const name of ["vases-1", "tiles-1", "tiles-2", "cups-1"]) thurcast(kiln, "batch", "run", name);
    writeFileSync(
      join(kiln.world.store, "_pipeline", "settings.json"),
      JSON.stringify({ version: 2, rentals: { enabled: true, ceiling: 20, baseUrl: "http://127.0.0.1:9" } }),
    );
    nowRents(kiln, "tiles-1", 0.6);
    nowRents(kiln, "tiles-2");
    nowRents(kiln, "cups-1", 0.6, ["paint"]);

    add(kiln, "lids-1", ["lid"], [stage("seal", cold)]);
    thurcast(kiln, "batch", "run", "lids-1");
    nowRents(kiln, "lids-1", 0.6);
    add(kiln, "lids-2", ["lid"], [stage("seal", { params: { files: ["a.png"] } })], "r2");

    const config = JSON.parse(readFileSync(at.config, "utf8"));
    config.projects.push({ ...config.projects[0], id: "kiln", name: "Kiln", store: kiln.world.store });
    writeFileSync(at.config, JSON.stringify(config));
    dashboard = await startDashboard(["--config", at.config], { env: at.world.env });
    browser = await Browser.launch(chromium as string);
  });

  after(async () => {
    await browser?.close();
    dashboard?.server.kill();
  });

  const openProject = async (project: string, ready: string, viewport = sized("laptop")) => {
    await browser.viewport(viewport);
    await browser.open(`${dashboard.base}/p/${project}/pipeline`, `${step(ready)}?.querySelector('.pic[title]')`);
  };
  const open = () => openProject("demo", "dense");
  const openKiln = (viewport?: Viewport) => openProject("kiln", "glaze", viewport);
  const isGold = (name: string) => browser.evaluate<boolean>(`${step(name)}.classList.contains('is-gate')`);

  test("a step is gold only while one of its jobs waits for the person", async () => {
    await openKiln();
    assert.equal(await isGold("glaze"), false, "its only job failed");
    await open();
    assert.equal(await isGold("dense"), true, "its models wait for a decision");
  });

  test("a step that makes models shows the preview of the Assets page, and a letter only without one", async () => {
    blender.hold();
    await open();
    blender.release();
    const still = (place: string, asset: string) =>
      `${picturesIn(place)}.some((pic) => pic.asset === ${JSON.stringify(asset)} && pic.source.includes("&still="))`;
    await browser.until(still(step("dense"), DENSE), "the preview on the line", 20_000);
    await browser.until(still(step("game"), RENDERED), "the preview of a model from outside", 20_000);
    await browser.until(still(step("sculpt"), ADDED), "the preview of a model with no picture", 20_000);
    await open();
    const [added] = await browser.evaluate<Picture[]>(picturesIn(step("sculpt")));
    assert.equal(added?.letter, "", "no letter beside a preview");
    const board = (await (await fetch(`${dashboard.base}/p/demo/api/board`)).json()) as {
      assets: { asset: string; model?: { preview: { address: string } } }[];
    };
    const onAssets = board.assets.find(({ asset }) => asset === ADDED)?.model?.preview.address;
    assert.equal(added?.source, onAssets, "the same picture as on Assets");
    const finished = await browser.evaluate<Picture[]>(picturesIn(panel("Finished")));
    assert.ok(finished.length > 0);
    const [decision] = await browser.evaluate<Picture[]>(picturesIn(panel("Your next decision")));
    assert.match(decision?.source ?? "", /\.glb\?.*still=/, "the model that waits, not the drawing it came from");
  });

  test("the pictures are read again when a hidden tab comes back", async () => {
    await open();
    const hide = (hidden: boolean) =>
      `Object.defineProperty(document, "hidden", { configurable: true, value: ${hidden} });
       document.dispatchEvent(new Event("visibilitychange"));`;
    await browser.evaluate(`(() => {
      const read = window.fetch;
      window.picturesRead = 0;
      window.fetch = (...asked) => {
        if (String(asked[0]).includes("paths?pictures")) window.picturesRead += 1;
        return read(...asked);
      };
      ${hide(true)}
      ${hide(false)}
      return true;
    })()`);
    await browser.until("window.picturesRead > 0", "the pictures to be read again", 20_000);
  });

  test("a command that rents says so, with the cost of the dry run beside it", async () => {
    await openKiln();
    const { projected_cost: cost } = answer<DryRunReport>(kiln, "batch", "run", "tiles-1", "--dry-run");
    assert.equal(cost.toFixed(2), "0.30");
    const said = await browser.evaluate<string>(textOf(problem("tiles-1")));
    assert.match(said, /thurcast batch run tiles-1/);
    assert.match(said, /rents a machine for fire and costs money, about \$0\.30/);
    assert.match(said, /thurcast batch run tiles-1 --dry-run/);
    assert.match(said, /fire last ran on this machine; its batch now asks for a rented one/);
    const unpriced = await browser.evaluate<string>(textOf(problem("tiles-2")));
    assert.match(unpriced, /rents a machine for fuse and costs money; cost: see the dry run/);
    assert.doesNotMatch(unpriced, /\$/);
  });

  const nextOnActivity = async (project: string, run: string) => {
    const next = `document.querySelector('[data-run="${run}"] [data-failed-next]')`;
    await browser.open(`${dashboard.base}/p/${project}/activity?run=${encodeURIComponent(run)}`, next);
    return browser.evaluate<string>(textOf(next));
  };

  test("Activity says the same of a run that rents and of a batch that was replaced", async () => {
    await browser.viewport(sized("laptop"));
    assert.match(await nextOnActivity("kiln", "tile|tiles-1"), /rents a machine for fire and costs money; cost: see/);
    assert.match(await nextOnActivity("kiln", "cup|cups-1"), /rents a machine for paint and costs money; cost: see/);
    const takenOver = await nextOnActivity("kiln", "lid|lids-1");
    assert.match(takenOver, /rents a machine for seal and costs money/, "a later batch has the same step queued");
    thurcast(kiln, "batch", "run", "lids-2");
    const remade = await nextOnActivity("kiln", "lid|lids-1");
    assert.match(remade, /has a newer result, in batch lids-2/, "the later batch made the same step");
    assert.doesNotMatch(remade, /rents|thurcast batch run/);
    assert.match(await nextOnActivity("demo", "pot|pots-1"), /Batch bowls-2 replaced it/);
    assert.match(
      await nextOnActivity("demo", "bowl|bowls-1"),
      /newer result, in batch bowls-2: there is nothing to run again/,
    );
  });

  test("the row of a batch whose work a later batch made has no button that starts it", async () => {
    const row = `document.querySelector('[data-batch-row="bowls-1"]')`;
    await browser.open(`${dashboard.base}/p/demo/activity`, row);
    assert.match(await browser.evaluate<string>(textOf(row)), /in batch bowls-2: there is nothing to run again/);
    assert.equal(await browser.evaluate<number>(`${row}.querySelectorAll('button').length`), 0);
  });

  test("the count of the blocked says that it counts assets", async () => {
    await openKiln();
    assert.match(await browser.evaluate<string>(textOf(panel("Blocked"))), /^Blocked 2 assets/);
  });

  test("a batch stopped for a newer one is not offered again, nor is one whose work has newer results", async () => {
    await open();
    const replaced = await browser.evaluate<string>(textOf(problem("pots-1")));
    assert.match(replaced, /Batch bowls-2 replaced it/);
    assert.doesNotMatch(replaced, /thurcast batch run/);
    const redone = await browser.evaluate<string>(textOf(problem("bowls-1")));
    assert.match(
      redone,
      /All that bowls-1 has left has a newer result, in batch bowls-2: there is nothing to run again/,
    );
    assert.doesNotMatch(redone, /thurcast batch run/);
  });

  test("a long error is one line until it is opened, and stays open through an update", async () => {
    for (const viewport of [sized("laptop"), sized("phone-390")]) {
      await openKiln(viewport);
      const cut = `${problem("vases-1")}.querySelector('details')`;
      const line = await browser.evaluate<Box>(boxOf(`${cut}.querySelector('.cut-line')`));
      assert.ok(line.height <= 26, `${line.height}px is more than one line`);
      assert.equal(await browser.evaluate(textOf(`${cut}.querySelector('.cut-more')`)), "show all");
      await browser.evaluate(`${cut}.querySelector('summary').click()`);
      await browser.until(`${cut}.innerText.includes("at the door of the kiln")`, "the whole error");
      await browser.evaluate(`${cut}.querySelector('summary').focus(); ${cut}.dataset.old = "yes"; true`);
      queued += 1;
      add(kiln, `mugs-${queued}`, [`mug-${queued}`], [stage("wait")], `m${queued}`);
      await browser.until(`${cut} && !${cut}.dataset.old`, "the page to redraw", 20_000);
      assert.equal(await browser.evaluate(`${cut}.open`), true);
      assert.equal(await browser.evaluate(`document.activeElement === ${cut}.querySelector('summary')`), true);
      await browser.evaluate(`${cut}.querySelector('summary').click()`);
      assert.equal(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
    }
  });

  test("Failed and Blocked use the whole width under the decision, and no column stands empty", async () => {
    await openKiln();
    const [decision, finished, failed] = await Promise.all(
      ["Your next decision", "Finished", "Failed"].map((name) => browser.evaluate<Box>(boxOf(panel(name)))),
    );
    assert.equal(decision?.top, finished?.top);
    assert.equal(decision?.bottom, finished?.bottom);
    assert.equal(failed?.left, decision?.left);
    const blocked = await browser.evaluate<Box>(boxOf(panel("Blocked")));
    assert.deepEqual([blocked.right, blocked.top, blocked.bottom], [finished?.right, failed?.top, failed?.bottom]);
    await open();
    const [alone, side] = await Promise.all(
      ["Failed", "Finished"].map((name) => browser.evaluate<Box>(boxOf(panel(name)))),
    );
    assert.equal(alone?.right, side?.right, "a panel with none beside it takes the row");
  });

  test("a step has its own name, and a line its first and its last step", async () => {
    await open();
    assert.equal(await browser.evaluate(textOf(`${step("game")}.querySelector('.row-label')`)), "game");
    const line = `${step("dense")}.closest('.path-line').querySelector('h3')`;
    assert.equal(await browser.evaluate(textOf(line)), "concept to dense (2 steps)");
  });
});
