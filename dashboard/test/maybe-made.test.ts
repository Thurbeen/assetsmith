import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import {
  creations,
  enabled,
  RTX_4090,
  rentalWorld,
  startProvider,
  writeSettings,
} from "../../core/test/rental/support.ts";
import { addBatch, batch, CLI as CORE, cli, stage, type World } from "../../core/test/runner/support.ts";
import { Browser, findChromium, VIEWPORTS } from "./browser.ts";
import { type RunningDashboard, startDashboard } from "./dashboard-server.ts";
import { standInBlender } from "./model-store.ts";

const chromium = findChromium();
const LAUNCHER = join(import.meta.dirname, "..", "src", "launch.mjs");
const SECRET = "secret-for-maybe-made-tests";
const SAID = /mesh of lamps-2 made a model of lamp later.*triangles 64, not 6000/s;
const WAITED = /bind of lamps-2 made a model of lamp later/;
const REFUSED = /lamps-1 is not started: lamps-2 may have made.*--again/;

describe("a failed batch with a later model of which the record cannot tell whether it is the missing one", () => {
  let world: World;
  let config: string;
  let provider: Awaited<ReturnType<typeof startProvider>>;
  let dashboard: RunningDashboard;
  const atTheEnd: (() => void)[] = [];

  before(async () => {
    world = rentalWorld();
    provider = await startProvider({ after: (end: () => void) => atTheEnd.push(end) } as never);
    writeSettings(world, enabled(provider, { prices: { [RTX_4090]: 0.5 } }));
    const run = (name: string, stages: Parameters<typeof batch>[3]) => {
      assert.equal(addBatch(world, batch(world, name, ["lamp"], stages, { round: name })).code, 0);
      cli(world, "run", "--batch", name);
    };
    const body = (triangles: number) => ({ files: ["a.glb"], fail_in_round: "lamps-1", triangles });
    const boned = { files: ["b.glb"] };
    run("lamps-1", [stage("sculpt", { params: body(6000) }), stage("rig", { params: boned, needs: ["sculpt"] })]);
    run("lamps-2", [stage("mesh", { params: body(64) }), stage("bind", { params: boned, needs: ["mesh"] })]);
    run("jars-1", [stage("glaze", { params: { fail: "cold" } })]);
    const file = join(world.store, "_pipeline", "queue", "lamps-1.json");
    const entry = JSON.parse(readFileSync(file, "utf8"));
    for (const each of entry.batch.stages) each.placement = "rented";
    for (const worker of Object.values(entry.batch.workers) as Record<string, unknown>[])
      worker["rental"] = {
        image: "example/fake:1",
        gpu_type: RTX_4090,
        port: 8188,
        startup_seconds: 60,
        seconds_per_job: 60,
      };
    writeFileSync(file, JSON.stringify(entry));
    const root = join(world.store, "..");
    writeFileSync(join(root, "secret"), SECRET);
    config = join(root, "dashboard.json");
    const fleet = { command: [join(root, "bin", "fleet")], access: { secret_file: join(root, "secret") } };
    writeFileSync(config, JSON.stringify({ title: "Fixture", fleet }));
    world.env["XDG_STATE_HOME"] = join(root, "state");
    dashboard = await startDashboard(["--config", config, "--store", world.store], {
      env: { ...world.env, ...standInBlender().env },
    });
  });

  after(() => {
    dashboard?.server.kill();
    for (const end of atTheEnd) end();
  });

  const typed = (argv: string[]) =>
    spawnSync(process.execPath, argv, { env: world.env, encoding: "utf8", timeout: 120_000 }).stdout;

  test("the dry run of both command lines says what the later batch made, what differs and the cost", () => {
    const here = ["--store", world.store];
    for (const again of [[], ["--again"]])
      for (const said of [
        typed([LAUNCHER, "batch", "run", "lamps-1", "--dry-run", ...again, "--text", "--config", config, ...here]),
        typed([CORE, "run", "--batch", "lamps-1", "--dry-run", ...again, ...here]),
      ]) {
        assert.match(said, SAID);
        assert.match(said, WAITED);
        assert.match(said, /\$0\.\d+/);
        assert.equal(REFUSED.test(said), again.length === 0);
      }
  });

  test("status says it and gives only the command with --again", () => {
    const said = typed([LAUNCHER, "status", "--text", "--config", config, "--store", world.store]);
    assert.match(said, SAID);
    assert.match(said, /thurcast batch run lamps-1 --again/);
    assert.doesNotMatch(said, /next: thurcast batch run lamps-1/);
  });

  test("the page refuses a start by its name, and its plan says why", async () => {
    const answer = await fetch(`${dashboard.base}/api/runs/start`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Thurcast-Fleet": "1",
        "X-Thurcast-Secret": SECRET,
        Origin: dashboard.base,
      },
      body: JSON.stringify({ dry_run: true, batch: "lamps-1" }),
    });
    const plan = (await answer.json()) as { problems: string[]; refused: string | null };
    assert.match(plan.problems.join("\n"), SAID);
    assert.match(plan.refused ?? "", REFUSED);
    assert.equal(creations(await provider.state()).length, 0);
  });

  test("the row and the details on Activity and the Failed panel say it, and there is no button", {
    skip: chromium ? false : "no Chromium found: set CHROME_BIN to run the browser checks",
  }, async (t) => {
    const browser = await Browser.launch(chromium as string);
    t.after(() => browser.close());
    await browser.viewport(VIEWPORTS[0] as (typeof VIEWPORTS)[number]);
    const at = `${dashboard.base}/p/default`;
    const textOf = (place: string) => browser.evaluate<string>(`${place}?.textContent ?? ""`);
    const row = (name: string) => `document.querySelector('[data-batch-row="${name}"]')`;
    await browser.open(`${at}/activity`, row("lamps-1"));
    const said = await textOf(row("lamps-1"));
    assert.match(said, SAID);
    assert.match(said, WAITED);
    assert.match(said, /thurcast batch run lamps-1 --again --dry-run/);
    assert.doesNotMatch(said, /The next run tries again/);
    assert.match(await textOf(row("jars-1")), /The next run tries again/, "nothing was made for it later");
    assert.equal(await browser.evaluate<number>(`${row("lamps-1")}.querySelectorAll("button").length`), 0);
    const details = "document.querySelector('[data-run=\"lamp|lamps-1\"] [data-failed-next]')";
    await browser.open(`${at}/activity?run=${encodeURIComponent("lamp|lamps-1")}`, details);
    assert.match(await textOf(details), SAID);
    const panel = "document.querySelector('[data-problem=\"lamps-1\"] [data-failed-next]')";
    await browser.open(`${at}/pipeline`, panel);
    assert.match(await textOf(panel), SAID);
  });
});
