import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { addBatch, batch, cli, makeWorld, stage, tempDir } from "../../core/test/runner/support.ts";
import { Browser, findChromium, VIEWPORTS, type Viewport } from "./browser.ts";
import { startDashboard } from "./dashboard-server.ts";
import { standInBlender } from "./model-store.ts";

const PHONE = VIEWPORTS.find((v) => v.name === "phone-360") as Viewport;

type Cell = { step: string; state: string | null; next: boolean; says: string };

const STRIP = (asset: string) =>
  `[...document.querySelectorAll('.asset-tile[data-asset="${asset}"] .stage-strip .cell')].map((e) => ({ step: e.dataset.step, state: e.dataset.state ?? null, next: e.classList.contains("is-next"), says: e.title }))`;
const TABS = `[...document.querySelectorAll('.asset-stages [data-stage]')].map((e) => ({ step: e.dataset.stage, state: e.querySelector('.state-chip')?.dataset.state ?? null, next: e.classList.contains("is-next"), says: e.dataset.stage + " " + (e.querySelector(".state-chip") ?? e.querySelector("small")).textContent.trim() }))`;
const FITS = `[...document.querySelectorAll('.asset-stages [data-stage]')].every((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth; })`;

const drawn = (step: string, state: string, words = state): Cell => ({
  step,
  state,
  next: false,
  says: `${step} ${words}`,
});
const EXPECTED: Record<string, Cell[]> = {
  rug: [drawn("weave", "done")],
  scarf: [drawn("knit", "done"), drawn("felt", "waiting-for-you", "waiting for you")],
  lantern: [drawn("concept", "done"), drawn("shape", "done")],
};

const JUG_THAT_FAILS_FIRST = { files: ["jug.glb"], fail_in_round: "r1" };

describe("Assets: an asset shows the steps of its own runs", {
  skip: findChromium() ? false : "no Chromium found: set CHROME_BIN to run the browser checks",
}, () => {
  let server: ChildProcess;
  let browser: Browser;
  let page: string;
  let world: ReturnType<typeof makeWorld>;

  before(async () => {
    world = makeWorld();
    const add = (name: string, asset: string, stages: Parameters<typeof batch>[3]) =>
      assert.equal(addBatch(world, batch(world, name, [asset], stages)).code, 0);
    add("weave-1", "rug", [stage("weave", { params: { files: ["rug.png"] } })]);
    add("knit-1", "scarf", [stage("knit"), stage("felt", { needs: ["knit"], gate: "owner" })]);
    add("props-1", "lantern", [stage("concept"), stage("shape", { needs: ["concept"] })]);
    add("throw-1", "bowl", [stage("throw")]);
    const thrown = join(world.store, "_pipeline", "queue", "throw-1.json");
    writeFileSync(thrown, readFileSync(thrown, "utf8").replaceAll(/"placement":\s*"local"/g, '"placement": "rented"'));
    add("glaze-1", "mug", [stage("glaze", { params: { fail: "the kiln is cold" } })]);
    const jug = { id: "jug", kind: "prop", params: { sculpt: JUG_THAT_FAILS_FIRST } };
    const vase = { id: "vase", kind: "prop", params: { sculpt: { files: ["vase.glb"] } } };
    assert.equal(addBatch(world, batch(world, "jugs-1", [jug, vase], [stage("sculpt")])).code, 0);
    cli(world, "run", "--all");
    cli(world, "run", "--batch", "throw-1");
    const config = join(tempDir("dashboard-asset-steps"), "dashboard.json");
    writeFileSync(config, JSON.stringify({ projects: [{ id: "demo", store: world.store }] }));
    let base: string;
    ({ server, base } = await startDashboard(["--config", config], { env: standInBlender().env }));
    page = `${base}/p/demo/assets`;
    browser = await Browser.launch(findChromium() as string);
  });

  after(async () => {
    await browser?.close();
    server?.kill();
  });

  for (const viewport of VIEWPORTS) {
    test(`the strip and the tabs are the steps the asset took, in order, at ${viewport.name}`, async () => {
      await browser.viewport(viewport);
      for (const [asset, cells] of Object.entries(EXPECTED)) {
        await browser.open(`${page}?asset=${asset}`, "document.querySelector('.asset-stages')");
        assert.deepEqual(await browser.evaluate<Cell[]>(STRIP(asset)), cells, `the strip of ${asset}`);
        assert.deepEqual(await browser.evaluate<Cell[]>(TABS), cells, `the tabs of ${asset}`);
        await browser.evaluate(
          `document.querySelector('[data-action="asset-details"][aria-expanded="false"]')?.click()`,
        );
        assert.ok(await browser.evaluate<boolean>(FITS), `every tab of ${asset} is on the screen`);
      }
    });
  }

  for (const viewport of [VIEWPORTS[0], PHONE]) {
    test(`the tab of a step with any name opens its files and its rerun at ${viewport.name}`, async () => {
      await browser.viewport(viewport);
      await browser.open(`${page}?asset=scarf`, "document.querySelector('.asset-stages [data-stage=\"knit\"]')");
      await browser.evaluate(`document.querySelector('.asset-stages [data-stage="knit"]').click()`);
      await browser.until(
        `document.querySelector('.asset-step[data-step="knit"] .stage-file')`,
        "the files of the unlisted step",
      );
      assert.deepEqual(
        await browser.evaluate(`(() => {
          const step = document.querySelector('.asset-step[data-step="knit"]');
          return {
            chosen: document.querySelector('.asset-stages [aria-current="step"]').dataset.stage,
            files: [...step.querySelectorAll('.stage-file')].map((e) => e.textContent.trim()),
            rerun: Boolean(step.querySelector('[data-action="rerun"][data-stage="knit"]')),
            only: Boolean(step.querySelector('[data-action="stage-only"][data-stage="knit"]')),
          };
        })()`),
        { chosen: "knit", files: ["knit.txt"], rerun: true, only: true },
      );
    });
  }

  test("a step that waits for you links to its decision in Review", async () => {
    await browser.viewport(VIEWPORTS[0]);
    await browser.open(`${page}?asset=scarf&stage=felt`, "document.querySelector('.asset-stage .stage-actions a')");
    await browser.evaluate("document.querySelector('.asset-stage .stage-actions a').click()");
    await browser.until(
      "location.pathname.endsWith('/review') && document.querySelector('.rv-decide')?.textContent.includes('Approve')",
      "the decision on the scarf",
    );
  });

  test("a failed step says why, and what to do next", async () => {
    await browser.viewport(VIEWPORTS[0]);
    await browser.open(
      `${page}?asset=mug`,
      `document.querySelector('.asset-step[data-step="glaze"] .muted') && document.querySelector('.asset-stage [data-failed-next] code')`,
    );
    const says = await browser.evaluate<string>("document.querySelector('.asset-stage').textContent");
    assert.match(says, /failed\s+the kiln is cold/);
    assert.doesNotMatch(says, /has not run/);
    assert.equal(
      await browser.evaluate<string>(
        "document.querySelector('.asset-stage [data-failed-next] code')?.textContent ?? ''",
      ),
      "thurcast batch run glaze-1",
    );
  });

  test("a failed step whose work a later batch made names that batch, and offers no rerun", async () => {
    const sculpt = async () => {
      await browser.open(`${page}?asset=jug&stage=sculpt`, "document.querySelector('.asset-stage [data-failed-next]')");
      return browser.evaluate<string>("document.querySelector('.asset-stage [data-failed-next]').textContent");
    };
    assert.match(await sculpt(), /thurcast batch run jugs-1/, "nothing made it yet");
    const mesh = stage("mesh", { params: JUG_THAT_FAILS_FIRST });
    assert.equal(addBatch(world, batch(world, "jugs-2", ["jug"], [mesh], { round: "r2" })).code, 0);
    cli(world, "run", "--batch", "jugs-2");
    const remade = await sculpt();
    assert.match(remade, /newer result, in batch jugs-2: there is nothing to run again/);
    assert.doesNotMatch(remade, /thurcast batch run/);
  });

  test("an asset whose batch is refused says why", async () => {
    await browser.viewport(VIEWPORTS[0]);
    await browser.open(`${page}?asset=bowl`, "document.querySelector('.asset-panel .asset-why')");
    assert.match(
      await browser.evaluate<string>("document.querySelector('.asset-panel .asset-why').textContent"),
      /failed\s+\S.*rent/i,
    );
  });

  test("the address of a step the asset does not have opens the step that needs a look", async () => {
    await browser.viewport(VIEWPORTS[0]);
    await browser.open(`${page}?asset=scarf&stage=batch-a`, "document.querySelector('.asset-stages')");
    assert.equal(
      await browser.evaluate<string>(`document.querySelector('.asset-stages [aria-current="step"]').dataset.stage`),
      "felt",
    );
  });
});
