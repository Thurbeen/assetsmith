import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { cube, scratchFolder, writeGlb, writePng } from "../../core/test/mesh/shapes.ts";
import {
  creations,
  enabled,
  PRICE_PER_HOUR,
  type Provider,
  RTX_4090,
  rentalWorld,
  rentedBatch,
  startProvider,
  writeSettings,
} from "../../core/test/rental/support.ts";
import { batch, readManifestJson, stage } from "../../core/test/runner/support.ts";
import { stepsReport } from "../../core/src/steps.ts";
import { CHAT } from "./asset-current-support.ts";
import { Browser, findChromium, VIEWPORTS } from "./browser.ts";
import { answer, fileOf, lines, refusal, shownNow, type Side, thurcast } from "./command-support.ts";
import { type RunningDashboard, startDashboard } from "./dashboard-server.ts";
import { standInBlender } from "./model-store.ts";

type Picture = { path: string; pin: { file: string; sha256: string } };
type Outcome = "made again" | "in doubt" | "offered";
type LeftOut = { batch: string; by: string[] };

const chromium = findChromium();
const outside = scratchFolder();
const FAILS = { fail: "no clay" };
const SECRET = "secret-for-added-models";
let shade = 0;
let at: Side;
let provider: Provider;
const atTheEnd: (() => void)[] = [];

const picturePath = () => {
  shade += 3;
  const own = shade;
  return writePng(outside, `drawing-${own}`, 48, 48, (x, y) => [x * 4, y * 4, own, 255]);
};

const queue = (document: object & { name: string }, ...more: string[]) =>
  answer(at, "batch", "add", fileOf(`${document.name}.json`, document), ...more);

function draw(asset: string, round = "art-1"): Picture {
  const name = `${asset}-${round}`;
  const params = { copies: { "concept.png": picturePath() } };
  queue(batch(at.world, name, [asset], [stage("concept", { gate: "owner", params })], { round }));
  thurcast(at, "batch", "run", name);
  answer(at, "review", "approve", asset, round, "concept", ...shownNow(at, asset, "concept"));
  const outputs = Object.entries(readManifestJson(at.world, asset).rounds[round]?.stages.concept?.outputs ?? {});
  const [file, sha256] = outputs.find(([name]) => name.endsWith(".png")) ?? ["", ""];
  return { path: join(at.world.store, asset, file), pin: { file, sha256 } };
}

const taking = (
  step: string,
  jobs: Record<string, Picture | undefined>,
  params: Record<string, Record<string, unknown>> = {},
) =>
  Object.entries(jobs).map(([id, picture]) => ({
    id,
    kind: "prop",
    params: params[id] ? { [step]: params[id] } : {},
    ...(picture ? { inputs: { [step]: { "concept.png": picture.pin } } } : {}),
  }));

function failLocally(name: string, jobs: Record<string, Picture | undefined>) {
  queue(batch(at.world, name, taking("shape", jobs), [stage("shape", { params: FAILS })], { round: name }));
  thurcast(at, "batch", "run", name);
}

const rentedJobs = (name: string, jobs: Record<string, Picture>, params: object = FAILS) =>
  ({ ...rentedBatch(name, [], { ...params }, { round: name }), assets: taking("shape", jobs) }) as ReturnType<
    typeof rentedBatch
  >;

async function addModel(asset: string, picture?: Picture | string) {
  shade += 3;
  const model = await writeGlb(outside, `model-${shade}`, [cube()], { translation: [shade, 0, 0] });
  const path = typeof picture === "string" ? picture : picture?.path;
  const still = picturePath();
  answer(
    at,
    "asset",
    "add-model",
    asset,
    model,
    "--still",
    still,
    ...(path ? ["--picture", path] : ["--kind", "prop"]),
  );
}

const machines = async () => creations(await provider.state()).length;

function outcomeOf(name: string): Outcome {
  const found = stepsReport(at.world.store).made_again[name];
  if (found?.redone_by) return "made again";
  return found?.maybe_by ? "in doubt" : "offered";
}

before(async () => {
  const world = rentalWorld();
  provider = await startProvider({ after: (end: () => void) => atTheEnd.push(end) } as never);
  writeSettings(world, enabled(provider, { prices: { [RTX_4090]: PRICE_PER_HOUR } }));
  const root = join(world.store, "..");
  const secret = join(root, "secret");
  writeFileSync(secret, SECRET);
  const config = join(root, "dashboard.json");
  Object.assign(world.env, standInBlender().env, { XDG_STATE_HOME: join(root, "state") });
  writeFileSync(
    config,
    JSON.stringify({
      projects: [{ id: "demo", name: "Demo", store: world.store }],
      fleet: { command: ["fleet"], access: { secret_file: secret } },
    }),
  );
  at = { world, config };
});

after(() => {
  for (const end of atTheEnd) end();
});

describe("a rented batch whose missing models were added by hand", () => {
  let dashboard: RunningDashboard;
  let rented: number;

  before(async () => {
    const [cup, mug] = [draw("cup"), draw("mug")];
    queue(rentedJobs("cups-old", { cup, mug }));
    thurcast(at, "batch", "run", "cups-old");
    await addModel("cup", cup);
    await addModel("mug", mug);
    const jar = [draw("jar", "art-1"), draw("jar", "art-2")] as const;
    queue(rentedJobs("jars-old", { jar: jar[1] }));
    thurcast(at, "batch", "run", "jars-old");
    await addModel("jar", jar[0]);
    const vase = draw("vase");
    queue(rentedJobs("vases-old", { vase }, {}));
    thurcast(at, "batch", "stop", "vases-old", "--reason", "a person releases it");
    assert.match(lines(at, "status"), /next: thurcast batch resume vases-old/);
    await addModel("vase", vase);
    queue(rentedJobs("hats-old", { hat: draw("hat") }));
    thurcast(at, "batch", "run", "hats-old");
    await addModel("hat", picturePath());
    queue(batch(at.world, "ladles", ["ladle"], [stage("shape")], { round: "ladles" }));
    rented = await machines();
    dashboard = await startDashboard(["--config", at.config], { env: at.world.env });
    atTheEnd.push(() => dashboard.server.kill());
  });

  test("models of the same pictures cover all of it: every command leaves it out and no machine is rented", async () => {
    assert.equal(outcomeOf("cups-old"), "made again");
    const listed = JSON.parse(thurcast(at, "--json", "batch", "run", "--dry-run", "cups-old").stdout) as {
      would_refuse: string;
      made_again: LeftOut[];
    };
    assert.match(listed.would_refuse, /made by .*--again/);
    assert.deepEqual(
      listed.made_again.map(({ batch: name }) => name),
      ["cups-old"],
    );
    const all = lines(at, "batch", "run", "--dry-run", "--all");
    assert.match(all, /cups-old is left out/);
    const named = thurcast(at, "batch", "run", "cups-old");
    assert.equal(named.code, 1);
    assert.match(named.stderr, /cups-old is not started/);
    assert.equal(await machines(), rented);
  });

  test("a model of the older picture leaves the job of the current one on offer, with what differs and the cost", () => {
    assert.equal(outcomeOf("jars-old"), "offered");
    const said = lines(at, "batch", "run", "--dry-run", "jars-old");
    assert.match(said, /made a model of jar later.*another picture.*the missing one takes the current picture/);
    assert.match(said, /about \$0\.\d+/);
  });

  test("a start with --again that a limit refuses says so on Activity, beside the later batches", {
    skip: chromium ? false : "no Chromium found: set CHROME_BIN to run the browser checks",
  }, async (t) => {
    writeSettings(at.world, enabled(provider, { prices: { [RTX_4090]: PRICE_PER_HOUR }, agentCap: 0 }));
    t.after(() => writeSettings(at.world, enabled(provider, { prices: { [RTX_4090]: PRICE_PER_HOUR } })));
    thurcast(at, "batch", "run", "cups-old", "--again");
    assert.equal(await machines(), rented);
    const browser = await Browser.launch(chromium as string);
    t.after(() => browser.close());
    const row = `document.querySelector('[data-batch-row="cups-old"]')`;
    await browser.open(`${dashboard.base}/p/demo/activity`, row);
    const said = await browser.evaluate<string>(`${row}.textContent`);
    assert.match(said, /Not started:.*there is nothing to run again/s);
  });

  test("Activity gives the covered one no button, and the other one the difference first and a button that asks", {
    skip: chromium ? false : "no Chromium found: set CHROME_BIN to run the browser checks",
  }, async (t) => {
    const browser = await Browser.launch(chromium as string);
    t.after(() => browser.close());
    await browser.viewport(VIEWPORTS[0] as (typeof VIEWPORTS)[number]);
    await browser.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `sessionStorage.setItem("thurcast-fleet-secret", ${JSON.stringify(SECRET)})`,
    });
    const row = (name: string) => `document.querySelector('[data-batch-row="${name}"]')`;
    await browser.open(`${dashboard.base}/p/demo/activity`, row("jars-old"));
    const textOf = (place: string) => browser.evaluate<string>(`${place}?.textContent ?? ""`);
    assert.match(await textOf(row("cups-old")), /there is nothing to run again/);
    assert.equal(await browser.evaluate<number>(`${row("cups-old")}.querySelectorAll("button").length`), 0);
    assert.match(await textOf(row("vases-old")), /there is nothing to run again/);
    assert.equal(await browser.evaluate<number>(`${row("vases-old")}.querySelectorAll("button").length`), 0);
    const jars = await textOf(row("jars-old"));
    assert.match(jars, /another picture.*rents a machine.*costs money/s);
    assert.doesNotMatch(jars, /The next run tries again/);
    await browser.evaluate(`${row("jars-old")}.querySelector('[data-action="start-run"]').click()`);
    const dialog = "document.querySelector('dialog[open].start-run')";
    await browser.until(dialog, "the dialog");
    assert.match(await textOf(dialog), /another picture/);
    assert.equal(await machines(), rented, "the button starts nothing");
  });

  describe("in the browser", {
    skip: chromium ? false : "no Chromium found: set CHROME_BIN to run the browser checks",
  }, () => {
    let browser: Browser;
    before(async () => {
      browser = await Browser.launch(chromium as string);
      atTheEnd.push(() => void browser.close());
      await browser.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `sessionStorage.setItem("thurcast-fleet-secret", ${JSON.stringify(SECRET)})`,
      });
    });
    const textOf = (place: string) => browser.evaluate<string>(`${place}?.textContent ?? ""`);

    test("the Start a run dialog names what is made again and what is in doubt, and offers only what is still to make", async () => {
      const button = `document.querySelector('[data-action="start-run"]')`;
      await browser.open(`${dashboard.base}/p/demo/pipeline`, button);
      await browser.evaluate(`${button}.click()`);
      const dialog = "document.querySelector('dialog[open].start-run')";
      await browser.until(`${dialog}?.querySelector('[data-action="start-rented"]')`, "the plan");
      const said = await textOf(dialog);
      assert.match(said, /cups-old is left out: all it has left to run was made by model-/);
      assert.match(
        said,
        /hats-old is left out: model-\d+ may have made some or all of what it has left, and the record cannot tell/,
      );
      assert.deepEqual(
        await browser.evaluate<string[]>(
          `[...${dialog}.querySelectorAll('[data-action="start-rented"]')].map((each) => each.dataset.batch)`,
        ),
        ["jars-old"],
      );
      await browser.evaluate(`${dialog}.querySelector('[data-action="start-rented"]').click()`);
      await browser.until(`${dialog}?.textContent.includes("another picture")`, "the plan of the one batch");
      assert.match(await textOf(dialog), /made a model of jar later.*\$0\.\d+|\$0\.\d+.*made a model of jar later/s);
      assert.equal(await machines(), rented);
    });

    test("the page of an asset says each outcome at its failed step, and gives a start only for what is still to make", async () => {
      const failedStep = async (asset: string) => {
        const place = "document.querySelector('.asset-stage [data-failed-next]')";
        await browser.open(`${dashboard.base}/p/demo/assets?asset=${asset}&stage=shape`, place);
        return textOf(place);
      };
      const [made, unsure, open] = [await failedStep("cup"), await failedStep("hat"), await failedStep("jar")];
      assert.match(made, /there is nothing to run again/);
      assert.doesNotMatch(made, /thurcast batch run/);
      assert.match(unsure, /may have made some or all of what hats-old has left, and the record cannot tell/);
      assert.match(unsure, /thurcast batch run hats-old --again --dry-run/);
      assert.doesNotMatch(unsure, /thurcast batch run hats-old(?! --again)/);
      assert.match(open, /another picture.*thurcast batch run jars-old/s);
      assert.doesNotMatch(open, /--again/);
    });
  });

  test("a held batch that added models cover: status, the dry run and a release start nothing, and name the model", async () => {
    assert.equal(outcomeOf("vases-old"), "made again");
    const [later] = stepsReport(at.world.store).made_again["vases-old"]?.redone_by ?? [];
    assert.ok(later);
    assert.doesNotMatch(lines(at, "status"), /batch (resume|run) vases-old/);
    const dryRun = thurcast(at, "--text", "batch", "run", "--dry-run", "vases-old").stdout;
    assert.match(dryRun, new RegExp(`would refuse.*vases-old.*${later}\\b`));
    answer(at, "batch", "resume", "vases-old");
    assert.equal(outcomeOf("vases-old"), "made again");
    assert.equal(thurcast(at, "batch", "run", "vases-old").code, 1);
    assert.equal(await machines(), rented);
  });

  test("--again starts one machine for each outcome, and only what is still to make starts without it", async () => {
    for (const [name, outcome] of [
      ["cups-old", "made again"],
      ["hats-old", "in doubt"],
      ["jars-old", "offered"],
    ] as const) {
      assert.equal(outcomeOf(name), outcome);
      const had = await machines();
      if (outcome !== "offered") {
        assert.equal(thurcast(at, "batch", "run", name).code, 1);
        assert.equal(await machines(), had, `${name} without --again`);
      }
      thurcast(at, "batch", "run", name, "--again");
      assert.equal(await machines(), had + 1, `${name} with --again`);
    }
    const had = await machines();
    thurcast(at, "batch", "run", "jars-old");
    assert.equal(await machines(), had + 1, "jars-old without --again");
  });
});

test("the sheet of an asset gives no command that starts a batch that another one replaced", () => {
  const drawing = (name: string, asset: string) =>
    queue(batch(at.world, name, [asset], [stage("concept")], { round: name }));
  drawing("forks-old", "fork");
  assert.match(refusal(at, "sheet", "asset", "fork").error, /batch run forks-old/);
  drawing("spoons-new", "spoon");
  answer(at, "batch", "stop", "forks-old", "--reason", "replaced by spoons-new");
  const said = refusal(at, "sheet", "asset", "fork").error;
  assert.match(said, /nothing starts forks-old by itself: .*spoons-new/);
  assert.doesNotMatch(said, /batch (run|resume) forks-old/);
});

test("added models and a later batch of another seed cover a batch together", async () => {
  const [bowl, dish] = [draw("bowl"), draw("dish")];
  const params = { files: ["a.glb"], fail_in_round: "bowls-old" };
  const tryOf = (name: string, step: string, jobs: Record<string, Picture>, seed: number) => {
    queue(batch(at.world, name, taking(step, jobs), [stage(step, { params: { ...params, seed } })], { round: name }));
    thurcast(at, "batch", "run", name);
  };
  tryOf("bowls-old", "shape", { bowl, dish }, 1);
  await addModel("bowl", bowl);
  assert.equal(outcomeOf("bowls-old"), "offered", "the dish has no later model");
  tryOf("bowls-new", "mesh", { dish }, 2);
  assert.equal(outcomeOf("bowls-old"), "made again");
});

test("a failed preview with nothing later is offered as before", () => {
  queue(batch(at.world, "sketches", ["kite"], [stage("sketch", { params: FAILS })], { round: "sketches" }));
  thurcast(at, "batch", "run", "sketches");
  assert.equal(outcomeOf("sketches"), "offered");
  assert.match(lines(at, "status"), /batch run sketches/);
});

test("a redo asked after the added model stays on offer", async () => {
  const [fan, bell] = [draw("fan"), draw("bell")];
  const jobs = taking("shape", { fan, bell }, { bell: FAILS, fan: { files: ["a.glb"] } });
  queue(batch(at.world, "fans-old", jobs, [stage("shape", { gate: "owner" })], { round: "fans-old" }));
  thurcast(at, "batch", "run", "fans-old");
  await addModel("bell", bell);
  assert.equal(outcomeOf("fans-old"), "made again");
  await addModel("fan", fan);
  const seen = shownNow(at, "fan", "shape");
  answer(at, "review", "redo", "fan", "fans-old", "shape", "--comment", "too thick", ...seen);
  assert.equal(outcomeOf("fans-old"), "offered");
});

test("a later model with no picture on record is in doubt: nothing starts it but --again", async () => {
  failLocally("keys-old", { key: undefined });
  await addModel("key");
  assert.equal(outcomeOf("keys-old"), "in doubt");
  const named = thurcast(at, "batch", "run", "keys-old");
  assert.equal(named.code, 1);
  assert.match(named.stderr, /may have made some or all of what it has left, and the record cannot tell.*--again/);
  const status = lines(at, "status");
  assert.match(status, /not offered: .*may have made/);
  assert.doesNotMatch(status, /next: thurcast batch run keys-old/);
  const again = lines(at, "batch", "run", "keys-old", "--again", "--dry-run");
  assert.match(again, /would start/);
});

describe("which picture is current decides between offered and in doubt", () => {
  test("a job of an overtaken picture is in doubt, until the person keeps that picture again", async () => {
    const older = draw("lantern", "art-1");
    failLocally("lanterns-old", { lantern: older });
    const newer = draw("lantern", "art-2");
    await addModel("lantern", newer);
    assert.equal(outcomeOf("lanterns-old"), "in doubt", "the newer picture was approved");
    answer(at, "asset", "current", "lantern", "1", ...CHAT);
    assert.equal(outcomeOf("lanterns-old"), "offered", "the person keeps the older picture");
    answer(at, "asset", "current", "lantern", "2", ...CHAT);
    assert.equal(outcomeOf("lanterns-old"), "in doubt", "the person keeps the newer picture");
  });

  test("a job of the approved current picture stays on offer after a model of an older one", async () => {
    const older = draw("anvil", "art-1");
    const newer = draw("anvil", "art-2");
    failLocally("anvils-old", { anvil: newer });
    await addModel("anvil", older);
    assert.equal(outcomeOf("anvils-old"), "offered");
  });
});

describe("a repaired model that was added with a picture file of its own", () => {
  test("does not hide the first one, which was added with the very picture of the job", async () => {
    const pot = draw("pot");
    failLocally("pots-old", { pot });
    await addModel("pot", pot);
    await addModel("pot", picturePath());
    assert.equal(outcomeOf("pots-old"), "made again");
  });

  test("proves nothing alone: the job of the current picture is in doubt", async () => {
    const tile = draw("tile");
    failLocally("tiles-old", { tile });
    await addModel("tile", picturePath());
    assert.equal(outcomeOf("tiles-old"), "in doubt");
  });
});
