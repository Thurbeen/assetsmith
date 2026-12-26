import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { type BoardRow, boardOf } from "../src/board.ts";
import { type StepsReport, stepsReport } from "../src/steps.ts";
import { assetStates } from "../src/workflow-graph.ts";
import { addBatch, batch, cli, makeWorld, readManifestJson, review, stage, type World } from "./runner/support.ts";

const chipsOf = ({ strip }: BoardRow) => strip.map(({ step, state }) => `${step} ${state}`);

describe("the board", () => {
  let world: World;
  const approve = (asset: string, name: string) => {
    const outputs = readManifestJson(world, asset).rounds.r1?.stages[name]?.outputs ?? {};
    review(world, [{ asset, stage: name, decision: "approved", outputs }]);
  };

  before(() => {
    world = makeWorld();
    const spec = batch(
      world,
      "b1",
      ["kettle", "lamp", "stool", { id: "crate", kind: "prop", params: { concept: { fail: "out of memory" } } }],
      [
        stage("preview", { gate: "owner", params: { files: ["design.png"] } }),
        stage("concept", { needs: ["preview"], params: { files: ["seed-1.png", "seed-2.png"] } }),
        stage("cutout", { needs: ["concept"], gate: "owner", params: { files: ["seed-1.png", "seed-2.png"] } }),
        stage("shape", { needs: ["cutout"], params: { files: ["model.glb"] } }),
        stage("retopo", { needs: ["shape"], params: { files: ["low.glb"] } }),
      ],
    );
    assert.equal(addBatch(world, spec).code, 0);
    cli(world, "run");
    for (const asset of ["lamp", "stool", "crate"]) approve(asset, "preview");
    cli(world, "run");
    approve("stool", "cutout");
    cli(world, "run");
  });

  test("counts each asset once, at the step it sits at, with a strip of its own steps", () => {
    const board = boardOf(stepsReport(world.store));
    const row = (asset: string) => {
      const found = board.assets.find((a) => a.asset === asset);
      return found && { stage: found.stage, state: found.state, strip: chipsOf(found), next: found.next };
    };
    assert.deepEqual(row("kettle"), {
      stage: "preview",
      state: "waiting-for-you",
      strip: ["preview waiting-for-you", "concept blocked", "cutout blocked", "shape blocked", "retopo blocked"],
      next: undefined,
    });
    assert.deepEqual([row("lamp")?.stage, row("lamp")?.state], ["cutout", "blocked"]);
    assert.deepEqual(row("crate"), {
      stage: "concept",
      state: "failed",
      strip: ["preview done", "concept failed", "cutout blocked", "shape blocked", "retopo blocked"],
      next: undefined,
    });
    assert.deepEqual(row("stool")?.strip, ["preview done", "concept done", "cutout done", "shape done", "retopo done"]);
    assert.deepEqual(
      { waiting: board.counts["waiting-for-you"], failed: board.counts.failed, done: board.counts.done },
      { waiting: 1, failed: 1, done: 1 },
    );
  });

  test("counts the same states as the top bar, which reads each asset's chip", () => {
    const report = stepsReport(world.store);
    assert.deepEqual(boardOf(report).counts, assetStates(report.assets));
  });

  describe("the strip of an asset", () => {
    const rowOf = (add: (world: World) => void) => {
      const own = makeWorld();
      add(own);
      cli(own, "run");
      const found = boardOf(stepsReport(own.store)).assets.find((a) => a.asset === "rug");
      assert.ok(found);
      return { strip: chipsOf(found), next: found.next };
    };
    const queue = (own: World, name: string, stages: ReturnType<typeof stage>[], more = {}) =>
      assert.equal(addBatch(own, batch(own, name, ["rug"], stages, more)).code, 0);

    test("holds a step that ran on no other asset, with no next step", () => {
      const row = rowOf((own) => queue(own, "weave-1", [stage("weave")]));
      assert.deepEqual([row.strip, row.next], [["weave done"], undefined]);
    });

    test("adds the steps of a later batch after the ones before it", () => {
      const row = rowOf((own) => {
        queue(own, "one", [stage("concept"), stage("weave", { needs: ["concept"] })]);
        queue(own, "two", [stage("shape")], { round: "r2" });
      });
      assert.deepEqual(row.strip, ["concept done", "weave done", "shape done"]);
    });

    test("names next only a step that followed its last one on another asset", () => {
      const row = rowOf((own) => {
        queue(own, "one", [stage("weave")]);
        assert.equal(
          addBatch(own, batch(own, "mats", ["mat"], [stage("weave"), stage("trim", { needs: ["weave"] })])).code,
          0,
        );
      });
      assert.deepEqual([row.strip, row.next], [["weave done"], "trim"]);
    });

    test("is empty for an asset whose only batch is refused", () => {
      const refused = {
        store: "",
        runner: false,
        live: true,
        assets: [
          { id: "rug", kind: "prop", runs: [{ batch: "b", state: "refused", round: "r1", batch_cost: 0, steps: [] }] },
        ],
        made_again: {},
        rentals: { ...stepsReport(world.store).rentals },
      } satisfies StepsReport;
      const [row] = boardOf(refused).assets;
      assert.deepEqual([row?.state, row?.strip, row?.next], ["failed", [], undefined]);
    });

    test("says why a step is blocked or failed", () => {
      const { assets } = boardOf(stepsReport(world.store));
      const reasonOf = (asset: string) => assets.find((a) => a.asset === asset)?.strip[1]?.reason ?? "";
      assert.match(reasonOf("kettle"), /preview/);
      assert.match(reasonOf("crate"), /out of memory/);
    });
  });
});
