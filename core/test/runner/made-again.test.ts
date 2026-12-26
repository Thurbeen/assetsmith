import assert from "node:assert/strict";
import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { batchStandings } from "../../src/standing.ts";
import { stepsReport } from "../../src/steps.ts";
import { runQueue } from "../../src/runner/runner.ts";
import { addToQueue } from "../../src/runner/queue.ts";
import { batch, cli, idleGpu, makeWorld, readManifestJson, review, stage, started, type World } from "./support.ts";

const FAILS_IN_OLD = { files: ["a.glb"], fail_in_round: "old" };
const queued = (world: World, name: string, params: object = FAILS_IN_OLD) =>
  addToQueue(
    world.store,
    batch(world, name, ["lantern"], [stage("sculpt", { params: { ...params } })], { round: name }),
  );
const runAll = (world: World) =>
  runQueue({
    store: world.store,
    publish: async () => {},
    gpu: idleGpu,
    gpuLock: world.env["THURCAST_GPU_LOCK"] ?? "",
    commit: "testcommit",
    env: world.env,
  });

test("a batch whose work an earlier batch of the same run has just made is left out when its turn comes", async () => {
  const world = makeWorld();
  queued(world, "early", { files: ["b.glb"] });
  assert.equal(cli(world, "stop", "--batch", "early", "--reason", "a person releases it").code, 0);
  queued(world, "old");
  assert.equal(cli(world, "run", "--batch", "old").code, 1);
  assert.equal(cli(world, "resume", "--batch", "early").code, 0);
  assert.equal(started(world).length, 1);

  const report = await runAll(world);

  assert.equal(started(world).length, 2, "only early ran");
  assert.deepEqual(
    report.made_again.map(({ batch: name, by }) => [name, by]),
    [["old", ["early"]]],
  );
  assert.deepEqual(
    report.batches.map(({ name }) => name),
    ["early"],
  );
  assert.equal(report.ok, true);
});

test("a redo that a person asked for in the batch is work that is left, so its name starts it", () => {
  const world = makeWorld();
  const both = (name: string, lantern: object) =>
    addToQueue(
      world.store,
      batch(
        world,
        name,
        [
          { id: "lantern", kind: "prop", params: { sculpt: { ...lantern } } },
          { id: "anvil", kind: "prop", params: { sculpt: { files: [`${name}.glb`] } } },
        ],
        [stage("sculpt")],
        { round: name },
      ),
    );
  both("old", FAILS_IN_OLD);
  cli(world, "run", "--batch", "old");
  both("newer", { files: ["b.glb"] });
  assert.equal(cli(world, "run", "--batch", "newer").code, 0);
  assert.match(cli(world, "run", "--batch", "old").stderr, /made by newer/);
  assert.equal(started(world).length, 4);
  const outputs = readManifestJson(world, "anvil").rounds.old?.stages.sculpt?.outputs ?? {};
  review(world, [{ asset: "anvil", round: "old", stage: "sculpt", decision: "redo", outputs, comment: "too thick" }]);

  cli(world, "run", "--batch", "old");

  assert.ok(started(world).length > 4, "the redo ran");
});

test("findings that cannot be read stop no run", () => {
  const world = makeWorld();
  queued(world, "one", { files: ["a.glb"] });
  writeFileSync(join(world.store, "_pipeline", "findings.json"), "{ broken");
  assert.equal(cli(world, "run", "--batch", "one").code, 0);
  assert.equal(started(world).length, 1);
});

test("a record of the kept versions that cannot be read stops no run", () => {
  const world = makeWorld();
  queued(world, "one", { files: ["a.glb"] });
  writeFileSync(join(world.store, "_pipeline", "current.json"), "{ broken");
  assert.equal(cli(world, "run", "--batch", "one").code, 0);
  assert.equal(started(world).length, 1);
});

test("work whose files are not here, such as on a disk that is away, is not paid again by itself", () => {
  const world = makeWorld();
  queued(world, "old");
  cli(world, "run", "--batch", "old");
  queued(world, "newer", { files: ["b.glb"] });
  cli(world, "run", "--batch", "newer");
  assert.match(cli(world, "run", "--batch", "old").stderr, /made by newer/);
  renameSync(join(world.store, "lantern", "sculpt"), join(world.store, "away"));
  const refused = cli(world, "run", "--batch", "old");
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /newer may have made.*--again/);
  assert.equal(started(world).length, 2);
});

test("a batch started with --again that waits for a machine says so, not that nothing is left", () => {
  const world = makeWorld();
  queued(world, "old");
  const report = stepsReport(world.store);
  const assets = report.assets.map(({ id, runs }) => ({
    id,
    runs: runs.map((run) => ({ ...run, steps: run.steps.map((step) => ({ ...step, chip: "queued" as const })) })),
  }));
  const now = "2026-01-01T00:00:00.000Z";
  const waits = [{ batch: "old", worker: "gpu", gpu_type: "Card", since: now, attempts: 2, last_at: now }];
  const shown = { assets, rentals: report.rentals, waits } as unknown as Parameters<typeof batchStandings>[0];
  const [row] = batchStandings(shown, true, new Set(), new Map([["old", { redone_by: ["newer"] }]]));
  assert.deepEqual([row?.standing, row?.step, row?.redone_by], ["waiting for a machine", "stop waiting", undefined]);
});
