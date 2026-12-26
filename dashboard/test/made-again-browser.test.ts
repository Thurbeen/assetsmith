import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { addBatch, batch, cli, makeWorld, stage, tempDir } from "../../core/test/runner/support.ts";
import { Browser, findChromium, VIEWPORTS } from "./browser.ts";
import { type RunningDashboard, startDashboard } from "./dashboard-server.ts";
import { standInBlender } from "./model-store.ts";

const chromium = findChromium();
const FAILS = { params: { fail: "no clay" } };
const STARTS = '[data-action="start-run"], [data-action="run-release"], [data-action="start-rented"]';
const rowOf = (name: string) => `document.querySelector('[data-batch-row="${name}"]')`;

const MADE_AGAIN = [
  { shape: "a failed job and a queued one that waited for it", old: "pots-1", later: "pots-2" },
  { shape: "one asset that a later batch tried again and made", old: "cups-1", later: "cups-3, cups-2" },
  { shape: "one asset whose later try failed too, before a third batch made it", old: "jugs-1", later: "jugs-3" },
  { shape: "a failed batch that was stopped", old: "lids-1", later: "lids-2" },
];

describe("a batch whose work a later batch made is offered nowhere on the page", {
  skip: chromium ? false : "no Chromium found: set CHROME_BIN to run the browser checks",
}, () => {
  let browser: Browser;
  let dashboard: RunningDashboard;

  before(async () => {
    const world = makeWorld();
    const run = (name: string, assets: string[], stages: Parameters<typeof batch>[3]) => {
      assert.equal(addBatch(world, batch(world, name, assets, stages, { round: name })).code, 0);
      cli(world, "run", "--batch", name);
    };
    const stop = (name: string, reason: string) =>
      assert.equal(cli(world, "stop", "--batch", name, "--reason", reason).code, 0);
    const failsIn = (name: string) => ({ params: { files: ["a.glb"], fail_in_round: name } });
    const boned = { params: { files: ["b.glb"] } };
    run("pots-1", ["pot"], [stage("sculpt", failsIn("pots-1")), stage("rig", { ...boned, needs: ["sculpt"] })]);
    run("pots-2", ["pot"], [stage("mesh", failsIn("pots-1")), stage("bones", { ...boned, needs: ["mesh"] })]);
    run("cups-1", ["cup", "mug"], [stage("sculpt", failsIn("cups-1"))]);
    run("cups-2", ["mug"], [stage("sculpt", boned)]);
    run("cups-3", ["cup"], [stage("mesh", failsIn("cups-1"))]);
    run("jugs-1", ["jug", "ewer"], [stage("sculpt", failsIn("jugs-1"))]);
    run("jugs-2", ["jug"], [stage("sculpt", FAILS)]);
    run("jugs-3", ["jug", "ewer"], [stage("mesh", failsIn("jugs-1"))]);
    run("lids-1", ["lid"], [stage("sculpt", failsIn("lids-1"))]);
    stop("lids-1", "not now");
    run("lids-2", ["lid"], [stage("mesh", failsIn("lids-1"))]);
    run("tiles-1", ["tile"], [stage("sculpt", FAILS)]);
    run("tiles-2", ["tile"], [stage("cast")]);
    stop("tiles-1", "replaced by tiles-2");
    run("jars-1", ["jar"], [stage("sculpt", FAILS)]);
    run("bins-1", ["bin"], [stage("sculpt", FAILS)]);
    stop("bins-1", "not now");
    const config = join(tempDir("dashboard-made-again"), "dashboard.json");
    writeFileSync(config, JSON.stringify({ projects: [{ id: "demo", store: world.store }] }));
    dashboard = await startDashboard(["--config", config], { env: standInBlender().env });
    browser = await Browser.launch(chromium as string);
    await browser.viewport(VIEWPORTS[0] as (typeof VIEWPORTS)[number]);
    await browser.open(`${dashboard.base}/p/demo/activity`, rowOf("jars-1"));
  });

  after(async () => {
    await browser?.close();
    dashboard?.server.kill();
  });

  const rowSays = (name: string) => browser.evaluate<string | null>(`${rowOf(name)}?.textContent ?? null`);
  const startsIn = (name: string) =>
    browser.evaluate<number>(`${rowOf(name)}?.querySelectorAll('${STARTS}').length ?? 0`);

  test("a failed batch that nothing made again keeps its button", async () => {
    assert.match((await rowSays("jars-1")) ?? "", /The next run tries again\..*Try again/s);
    assert.equal(await startsIn("jars-1"), 1);
  });

  for (const { shape, old, later } of MADE_AGAIN)
    test(`the row at the top of Activity names the later batch and has no button: ${shape}`, async () => {
      const says = (await rowSays(old)) ?? "no such row";
      assert.match(says, new RegExp(`in batch(es)? ${later.replace(", ", ".*")}: there is nothing to run again`));
      assert.doesNotMatch(says, /[Tt]r(y|ies) again/);
      assert.equal(await startsIn(old), 0);
    });

  test("the row of a batch that was replaced names the other one and has no button", async () => {
    assert.match((await rowSays("tiles-1")) ?? "", /replaced by tiles-2/);
    assert.equal(await startsIn("tiles-1"), 0);
  });

  test("the list of runs gives no Release for it, and keeps the one of a stopped batch with work left", async () => {
    for (const [asset, name, releases] of [
      ["lid", "lids-1", 0],
      ["tile", "tiles-1", 0],
      ["bin", "bins-1", 1],
    ] as const) {
      const run = `document.querySelector('[data-run="${asset}|${name}"]')`;
      const address = `/p/demo/activity?run=${encodeURIComponent(`${asset}|${name}`)}`;
      await browser.open(`${dashboard.base}${address}`, `${run}?.querySelector(".steps")`);
      assert.equal(await browser.evaluate<number>(`${run}.querySelectorAll('${STARTS}').length`), releases, name);
    }
  });

  test("the Failed list of Review names the later batch and has no button that starts it", async () => {
    const row = `[...document.querySelectorAll('.rv-row')].find((each) => each.textContent.includes('pots-1'))`;
    await browser.open(`${dashboard.base}/p/demo/review?show=failed`, row);
    assert.match(
      await browser.evaluate<string>(`${row}.textContent`),
      /in batch pots-2: there is nothing to run again/,
    );
    assert.equal(await browser.evaluate<number>(`${row}.querySelectorAll('${STARTS}').length`), 0);
  });
});
