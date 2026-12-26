import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, test } from "node:test";
import { pathsOf } from "../src/paths.ts";
import { HELD_FOR_RELEASE, queueOnHold } from "../src/runner/hold.ts";
import { successorsOf } from "../src/replaced-batches.ts";
import type { Batch } from "../src/runner/schema.ts";
import { type Step, stepsReport } from "../src/steps.ts";
import {
  addBatch,
  batch,
  cli,
  fakeWorker,
  makeWorld,
  readManifestJson,
  review,
  stage,
  type World,
} from "./runner/support.ts";

const add = (world: World, ...[name, assets, stages, more]: [string, string[], ReturnType<typeof stage>[], object?]) =>
  assert.equal(addBatch(world, batch(world, name, assets, stages, more)).code, 0);

const noJobs = { queued: 0, running: 0, "waiting-for-you": 0, blocked: 0, done: 0, failed: 0 };

describe("batches that share a step name are one path", () => {
  let world: World;
  const report = () => stepsReport(world.store);

  before(() => {
    world = makeWorld();
    for (const n of [1, 2, 3, 4, 5, 6])
      add(world, `final-${n}`, [`lantern-${n}`], [stage("final", { gate: "owner", params: { files: ["a.png"] } })]);
    assert.equal(cli(world, "run", "--batch", "final-1").code, 0);
    add(world, "polish", ["kettle"], [stage("polish")]);
  });

  test("six final batches make one path, and a batch of another step makes its own", () => {
    const { paths } = pathsOf(report());
    assert.deepEqual(
      paths.map(({ id, label, batches }) => [id, label, batches.length]),
      [
        ["final", "final", 6],
        ["polish", "polish", 1],
      ],
    );
  });

  test("the counts are the jobs of the step, and each batch has its standing word", () => {
    const [final] = pathsOf(report()).paths;
    assert.deepEqual(final?.steps, [
      {
        name: "final",
        makes: "2d",
        needs: [],
        counts: { ...noJobs, "waiting-for-you": 1, queued: 5 },
        gate: "owner",
        where: ["local"],
        ran: true,
        shown: [
          { asset: "lantern-1", batch: "final-1", state: "waiting-for-you" },
          { asset: "lantern-2", batch: "final-2", state: "queued" },
          { asset: "lantern-3", batch: "final-3", state: "queued" },
        ],
        blocked: [],
      },
    ]);
    assert.deepEqual(
      final?.batches.map(({ name, standing, done, total }) => [name, standing, done, total]),
      [["final-1", "waiting for you", 1, 1], ...[2, 3, 4, 5, 6].map((n) => [`final-${n}`, "ready to start", 0, 1])],
    );
  });

  test("a path asks the person when a step has an owner gate, and nobody when it has only checks", () => {
    assert.deepEqual(
      pathsOf(report()).paths.map(({ approval }) => approval),
      ["by you", "none asked"],
    );
  });

  test("the answers count what waits and name the batch that comes first", () => {
    assert.deepEqual(pathsOf(report()).answers, {
      running: { jobs: 0, places: [] },
      waitingForYou: 1,
      failed: 0,
      next: { batch: "final-1", standing: "waiting for you" },
      finished: { assets: 0, shown: [] },
      blocked: 0,
      cost: { spent: 0, ceiling: null },
    });
  });
});

describe("the assets of a step and those that finished their path", () => {
  let world: World;

  before(() => {
    world = makeWorld();
    const crates = ["ash", "birch", "cedar", "elm"];
    const stages = [stage("fold", { params: { files: ["a.png"] } }), stage("crease", { needs: ["fold"] })];
    add(world, "crates", crates, stages);
    const broken = { id: "fir", kind: "prop", params: { fold: { fail: "a hole" } } };
    assert.equal(addBatch(world, batch(world, "broken", [broken], stages)).code, 0);
    cli(world, "run");
  });

  test("a step shows three assets, what needs someone first, and only the last step of a path finishes an asset", () => {
    const { paths, answers } = pathsOf(stepsReport(world.store));
    const [fold, crease] = paths[0]?.steps ?? [];
    const named = (shown: { asset: string; state: string }[] = []) => shown.map(({ asset, state }) => [asset, state]);
    assert.deepEqual(named(fold?.shown), [
      ["fir", "failed"],
      ["ash", "done"],
      ["birch", "done"],
    ]);
    assert.deepEqual(named(crease?.shown), [
      ["fir", "blocked"],
      ["ash", "done"],
      ["birch", "done"],
    ]);
    assert.equal(answers.finished.assets, 4);
    assert.deepEqual(named(answers.finished.shown), [
      ["ash", "done"],
      ["birch", "done"],
      ["cedar", "done"],
    ]);
    assert.equal(answers.blocked, 1);
  });

  test("where a path branches, the end of each branch finishes an asset that has nothing left on another", () => {
    const branched = makeWorld();
    const branch = (name: string) => stage(name, { needs: ["fold"] });
    add(branched, "bowls", ["bowl"], [stage("fold"), branch("sand")]);
    add(branched, "crates", ["crate"], [stage("fold"), branch("paint")]);
    const broken = { id: "chest", kind: "prop", params: { paint: { fail: "a hole" } } };
    const both = batch(branched, "chests", [broken], [stage("fold"), branch("sand"), branch("paint")]);
    assert.equal(addBatch(branched, both).code, 0);
    cli(branched, "run");
    const { finished } = pathsOf(stepsReport(branched.store)).answers;
    assert.deepEqual(finished.shown.map(({ asset }) => asset).sort(), ["bowl", "crate"]);
    assert.equal(finished.assets, 2);
  });

  test("a failed or blocked step says why, and a step that waits for nothing does not", () => {
    const [path] = pathsOf(stepsReport(world.store)).paths;
    assert.deepEqual(
      path?.steps.map(({ blocked }) => blocked),
      [[], ["fold is not produced yet"]],
    );
    const { failure } = path?.batches.find(({ failed }) => failed > 0) ?? {};
    assert.deepEqual(
      { ...failure, error: failure?.error.split("\n")[0] },
      { asset: "fir", step: "fold", kind: "stage", ran: "local", error: "a hole", others: 0 },
    );
    assert.ok(path?.batches.every(({ failed, failure }) => failed > 0 || failure === undefined));
  });

  test("the place of a step is where its jobs ran, whatever was asked, and the place asked for until then", () => {
    const report = stepsReport(world.store);
    const asked = report.assets.flatMap(({ runs }) => runs.flatMap(({ steps }) => steps));
    for (const step of asked.filter(({ stage }) => stage === "fold")) {
      step.placement = step.state === "done" ? "local" : "auto";
      if (step.state === "done") step.run = { ...step.run, where: { place: "rented", placement: "rented" } };
      else delete step.run;
    }
    const [queued, ranBeforePlacesWereRecorded] = asked.filter(
      ({ stage, kind }) => stage === "fold" && kind === "stage",
    );
    assert.ok(queued && ranBeforePlacesWereRecorded);
    Object.assign(ranBeforePlacesWereRecorded, { placement: "cpu", run: undefined });
    Object.assign(queued, { state: "queued", placement: "local", run: undefined, started_at: undefined });
    for (const step of asked.filter(({ stage }) => stage === "crease")) {
      step.placement = "rented";
      delete step.run;
    }
    assert.deepEqual(
      pathsOf(report).paths[0]?.steps.map(({ where }) => where),
      [["cpu", "rented"], ["rented"]],
    );
  });
});

describe("a step says whether any of its jobs ran", () => {
  test("a stop does not undo a job that ran, and a job that never started did not run", () => {
    const world = makeWorld();
    const drawn = { gate: "owner" as const, params: { files: ["a.png"] } };
    add(world, "mugs", ["mug"], [stage("glaze", drawn), stage("fire", { needs: ["glaze"] })]);
    cli(world, "run");
    assert.equal(cli(world, "stop", "--batch", "mugs", "--reason", "the glaze is wrong").code, 0);
    const [path] = pathsOf(stepsReport(world.store)).paths;
    assert.deepEqual(
      path?.steps.map(({ name, ran, counts }) => [name, ran, counts.blocked]),
      [
        ["glaze", true, 1],
        ["fire", false, 1],
      ],
    );
  });
});

describe("a gate that nobody is asked about, because a newer version replaced its picture", () => {
  test("blocks no step: the job is done, and gives no reason to act", () => {
    const world = makeWorld();
    add(world, "mugs", ["mug"], [stage("glaze", { gate: "owner", params: { files: ["a.png"] } })]);
    cli(world, "run");
    const report = stepsReport(world.store);
    const why = "replaced by Version 2" as const;
    const gate = report.assets[0]?.runs[0]?.steps.find(({ kind }) => kind === "gate");
    assert.ok(gate);
    Object.assign(gate, { notAsked: { version: 1, by: 2, why }, detail: why });
    const { paths, answers } = pathsOf(report);
    const [glaze] = paths[0]?.steps ?? [];
    assert.deepEqual([glaze?.counts.done, glaze?.counts.blocked, glaze?.blocked], [1, 0, []]);
    assert.deepEqual([answers.blocked, answers.waitingForYou], [0, 0]);
  });
});

describe("a batch that a later one redid or replaced", () => {
  const PICTURE = { files: ["a.png"] };
  const MODEL = { files: ["a.glb"] };
  const FAILS = { fail: "no clay" };
  const FAILS_IN_OLD = { ...MODEL, fail_in_round: "old" };
  type Params = Record<string, Record<string, unknown>>;
  const asset = (id: string, params: Params) => ({ id, kind: "prop", params });
  const chained = (names: string[]) =>
    names.map((name, at) => stage(name, { needs: names.slice(Math.max(0, at - 1), at) }));
  const queue = (
    world: World,
    name: string,
    made: Record<string, Params>,
    stages = chained(namesIn(made)),
    round = name,
  ) => {
    const assets = Object.entries(made).map(([id, params]) => asset(id, params));
    assert.equal(addBatch(world, batch(world, name, assets, stages, { round })).code, 0);
  };
  const namesIn = (made: Record<string, Params>) => [
    ...new Set(Object.values(made).flatMap((each) => Object.keys(each))),
  ];
  const make = (world: World, name: string, made: Record<string, Params>, stages?: ReturnType<typeof chained>) => {
    queue(world, name, made, stages);
    cli(world, "run", "--batch", name);
  };
  const linesIn = (report: ReturnType<typeof stepsReport>) => pathsOf(report).paths.flatMap(({ batches }) => batches);
  const lineOf = (world: World, name: string) => linesIn(stepsReport(world.store)).find((line) => line.name === name);
  const redoneIn = (world: World, name = "old") => lineOf(world, name)?.redone_by;
  const redoneAfter = (world: World, change: (step: Step, batch: string, id: string) => void) => {
    const report = stepsReport(world.store);
    for (const { id, runs } of report.assets)
      for (const run of runs) for (const step of run.steps) change(step, run.batch, id);
    return successorsOf(report, world.store).get("old")?.redone_by;
  };
  const sendBack = (world: World, id: string, round: string, name: string) => {
    const outputs = readManifestJson(world, id).rounds[round]?.stages[name]?.outputs ?? {};
    review(world, [{ asset: id, round, stage: name, decision: "redo", outputs, comment: "too thick" }]);
  };
  const mugFailed = (more: Record<string, Params> = {}) => {
    const world = makeWorld();
    make(world, "old", { mug: { sculpt: FAILS_IN_OLD }, fan: { sculpt: MODEL }, ...more });
    return world;
  };
  const mugRemade = (mesh: Partial<ReturnType<typeof stage>> = {}) => {
    const world = mugFailed();
    make(world, "newer", { mug: { mesh: FAILS_IN_OLD } }, [stage("mesh", mesh)]);
    assert.deepEqual(redoneIn(world), ["newer"]);
    return world;
  };

  test("is redone once each of its failed jobs has a later model, and names their batches", () => {
    const world = mugFailed({ jug: { sculpt: FAILS_IN_OLD } });
    make(world, "newer", { mug: { mesh: FAILS_IN_OLD } });
    queue(world, "newest", { jug: { mesh: FAILS_IN_OLD } });
    assert.equal(redoneIn(world), undefined, "a queued job made nothing yet");
    cli(world, "run", "--batch", "newest");
    assert.deepEqual(redoneIn(world), ["newer", "newest"]);
    assert.equal(lineOf(world, "old")?.replaced_by, undefined, "nobody said that it was replaced");
  });

  test("is redone once its queued jobs have a later model too, and not by one from before the failure", () => {
    const world = makeWorld();
    make(world, "early", { cup: { mesh: MODEL } });
    make(world, "old", {
      mug: { sculpt: FAILS_IN_OLD },
      jug: { sculpt: MODEL },
      cup: { sculpt: MODEL },
      fan: { sculpt: MODEL },
    });
    const redoneWithQueued = (queued: string[]) =>
      redoneAfter(world, (step, name, id) => {
        if (name === "old" && queued.includes(id))
          Object.assign(step, { state: "queued", outputs: [], started_at: undefined, ended_at: undefined });
      });
    make(world, "newer", { mug: { mesh: FAILS_IN_OLD } });
    assert.equal(redoneWithQueued(["jug"]), undefined, "jug still needs its model");
    make(world, "newest", { jug: { mesh: MODEL } });
    assert.deepEqual(redoneWithQueued(["jug"]), ["newer", "newest"]);
    assert.equal(redoneWithQueued(["cup"]), undefined, "the model of cup is older than the failure");
  });

  test("is redone when a failed job was tried again under the same name, once that try succeeds", () => {
    const world = mugFailed({ jug: { sculpt: FAILS } });
    make(world, "newer", { mug: { mesh: FAILS_IN_OLD } });
    make(world, "again", { jug: { sculpt: { fail: "still no clay" } } });
    assert.equal(redoneIn(world), undefined, "the later try failed too");
    make(world, "third", { jug: { sculpt: { files: ["b.glb"] } } });
    assert.equal(pathsOf(stepsReport(world.store)).answers.failed, 1, "only mug still counts as failed");
    assert.deepEqual(redoneIn(world), ["newer", "third"]);
  });

  test("is redone when every failed job was tried again under the same name, pictures included", () => {
    const world = makeWorld();
    make(world, "old", { mug: { sketch: FAILS } });
    make(world, "again", { mug: { sketch: PICTURE } });
    assert.deepEqual(redoneIn(world), ["again"]);
  });

  test("is not redone by a result from before its last try, one cut short included", () => {
    const world = mugFailed();
    queue(world, "late", { mug: { sculpt: { fail: "too late" } } });
    make(world, "newer", { mug: { mesh: MODEL } });
    cli(world, "run", "--batch", "late");
    assert.equal(redoneIn(world, "late"), undefined);
    const cutShort = redoneAfter(mugRemade(), (step, name, id) => {
      if (name === "old" && id === "mug")
        Object.assign(step, { ended_at: undefined, started_at: "2999-01-01T00:00:00.000Z" });
    });
    assert.equal(cutShort, undefined);
  });

  describe("by a model under another step name, only when the record shows the same work", () => {
    const NARROW = { ...FAILS_IN_OLD, triangles: 6000 };
    const laterModel = (params: Record<string, unknown>, change: Partial<Batch> = {}) => {
      const world = mugFailed({ mug: { sculpt: { ...NARROW, seed: 1 } } });
      const newer = batch(world, "newer", [asset("mug", { mesh: params })], [stage("mesh")], { round: "newer" });
      assert.equal(addBatch(world, { ...newer, ...change }).code, 0);
      cli(world, "run", "--batch", "newer");
      return redoneIn(world);
    };

    test("the same tool, settings and files are the same work, whatever the seed", () => {
      assert.deepEqual(laterModel({ ...NARROW, seed: 2 }), ["newer"]);
    });

    test("other settings, such as those of a collision hull, are other work", () => {
      assert.equal(laterModel({ ...NARROW, triangles: 64 }), undefined);
      assert.equal(laterModel({ ...NARROW, shape: "hull" }), undefined);
    });

    test("another tool is other work", () => {
      const world = makeWorld();
      const other = { ...fakeWorker(world), tool: { name: "hull-maker", version: "1.0.0" } };
      assert.equal(laterModel(NARROW, { workers: { fake: other } }), undefined);
    });

    test("a model made from another file is other work", () => {
      const world = mugFailed();
      const lid = join(world.store, "mug", "lid.png");
      mkdirSync(join(world.store, "mug"), { recursive: true });
      writeFileSync(lid, "a lid");
      const sha256 = createHash("sha256").update("a lid").digest("hex");
      const mug = {
        ...asset("mug", { mesh: FAILS_IN_OLD }),
        inputs: { mesh: { "lid.png": { file: "lid.png", sha256 } } },
      };
      assert.equal(addBatch(world, batch(world, "newer", [mug], [stage("mesh")], { round: "newer" })).code, 0);
      assert.equal(cli(world, "run", "--batch", "newer").code, 0);
      assert.equal(redoneIn(world), undefined);
    });

    test("a step that waited for the failed one is made by the same chain of steps, and by no other", () => {
      const chain = (change: Record<string, unknown> = {}, source: Record<string, unknown> = {}) => {
        const world = makeWorld();
        const bones = { files: ["b.glb"], bones: 12 };
        make(world, "old", { mug: { sculpt: FAILS_IN_OLD, rig: bones } }, [
          stage("sculpt"),
          stage("rig", { needs: ["sculpt"] }),
        ]);
        make(world, "newer", { mug: { mesh: { ...FAILS_IN_OLD, ...source }, bind: { ...bones, ...change } } }, [
          stage("mesh"),
          stage("bind", { needs: ["mesh"] }),
        ]);
        return redoneIn(world);
      };
      assert.deepEqual(chain(), ["newer"]);
      assert.equal(chain({ bones: 3 }), undefined, "other settings of the last step");
      assert.equal(chain({}, { triangles: 64 }), undefined, "other settings of the step before it");
    });

    test("the same steps over other files made nothing again: the files on record decide, not the plan", () => {
      const world = makeWorld();
      const drawn = { ...MODEL, draws_from: ["seed"] };
      const bones = { files: ["b.glb"], fail_in_round: "old" };
      const steps = (names: [string, string]) => [stage(names[0]), stage(names[1], { needs: [names[0]] })];
      make(world, "old", { mug: { sculpt: { ...drawn, seed: 1 }, rig: bones } }, steps(["sculpt", "rig"]));
      make(world, "newer", { mug: { mesh: { ...drawn, seed: 2 }, bind: bones } }, steps(["mesh", "bind"]));
      assert.equal(redoneIn(world), undefined);
      make(world, "same", { mug: { cast: { ...drawn, seed: 1 }, bones } }, steps(["cast", "bones"]));
      assert.deepEqual(redoneIn(world), ["same"]);
    });

    test("the same files in other roles are other work", () => {
      const world = mugFailed();
      mkdirSync(join(world.store, "mug"), { recursive: true });
      const pin = (file: string) => {
        writeFileSync(join(world.store, "mug", file), file);
        return { file, sha256: createHash("sha256").update(file).digest("hex") };
      };
      const [front, back] = [pin("front.png"), pin("back.png")];
      const run = (name: string, step: string, inputs: Record<string, ReturnType<typeof pin>>) => {
        const mug = { ...asset("mug", { [step]: { ...MODEL, fail_in_round: "first" } }), inputs: { [step]: inputs } };
        assert.equal(addBatch(world, batch(world, name, [mug], [stage(step)], { round: name })).code, 0);
        cli(world, "run", "--batch", name);
      };
      run("first", "shape", { "front.png": front, "back.png": back });
      run("swapped", "turned", { "front.png": back, "back.png": front });
      assert.equal(redoneIn(world, "first"), undefined);
      run("alike", "again", { "front.png": front, "back.png": back });
      assert.deepEqual(redoneIn(world, "first"), ["alike"]);
    });

    test("one later model does not stand for two tries of the same work", () => {
      const world = makeWorld();
      const tries = { "try-1": { ...FAILS_IN_OLD, seed: 1 }, "try-2": { ...FAILS_IN_OLD, seed: 2 } };
      const alone = Object.keys(tries).map((name) => stage(name));
      make(world, "parts", { fan: { "try-1": MODEL, "try-2": MODEL } }, alone);
      make(world, "old", { mug: tries }, alone);
      make(world, "one", { mug: { "try-3": { ...FAILS_IN_OLD, seed: 3 } } });
      assert.equal(redoneIn(world), undefined);
      const later = { "try-4": { ...FAILS_IN_OLD, seed: 4 }, "try-5": { ...FAILS_IN_OLD, seed: 5 } };
      make(world, "two", { mug: later }, [stage("try-4"), stage("try-5")]);
      assert.deepEqual(redoneIn(world), ["two"]);
    });
  });

  test("is not redone by a step that never showed that it makes models, or by what is no model", () => {
    const unknown = makeWorld();
    make(unknown, "old", { mug: { sculpt: FAILS } });
    make(unknown, "newer", { mug: { mesh: MODEL } });
    assert.equal(redoneIn(unknown), undefined);
    for (const file of ["a.png", "scores.json"]) {
      const world = mugFailed();
      make(world, "newer", { mug: { measure: { files: [file] } } });
      assert.equal(redoneIn(world), undefined, file);
    }
  });

  test("is not redone by a picture of another step: a mask, a view or a drawing", () => {
    for (const name of ["mask", "views", "paint"]) {
      const world = makeWorld();
      make(world, "old", { mug: { sketch: FAILS }, fan: { sketch: PICTURE } });
      make(world, "newer", { mug: { [name]: PICTURE } });
      assert.equal(redoneIn(world), undefined, name);
    }
  });

  test("is not redone with more steps missing than models made since", () => {
    const world = makeWorld();
    make(world, "old", { mug: { sculpt: FAILS_IN_OLD, rig: MODEL }, fan: { sculpt: MODEL, rig: MODEL } });
    make(world, "one", { mug: { mesh: FAILS_IN_OLD } });
    assert.equal(redoneIn(world), undefined, "one model does not stand for two steps");
    make(world, "two", { mug: { mesh: { ...FAILS_IN_OLD, seed: 2 }, rig: MODEL } });
    assert.deepEqual(redoneIn(world), ["two"]);
  });

  test("is not redone with a check that failed in it before a step that nothing made since", () => {
    const world = makeWorld();
    make(world, "old", { mug: { sculpt: MODEL, rig: FAILS }, fan: { sculpt: MODEL, rig: MODEL } });
    make(world, "newer", { mug: { rig: MODEL } });
    assert.deepEqual(redoneIn(world), ["newer"], "only the rig is missing");
    const report = stepsReport(world.store);
    const old = report.assets.find(({ id }) => id === "mug")?.runs.find((run) => run.batch === "old");
    const sculpt = old?.steps.find((step) => step.kind === "stage" && step.stage === "sculpt");
    assert.ok(old && sculpt);
    old.steps = old.steps.filter(({ id }) => id !== "sculpt.gate");
    old.steps.push({ ...sculpt, id: "sculpt.gate", kind: "gate", gate: "checks", state: "failed", outputs: [] });
    assert.equal(successorsOf(report, world.store).get("old")?.redone_by, undefined);
  });

  test("is not redone while a job of it waits to be made again", () => {
    const world = mugFailed({ cup: { sculpt: MODEL } });
    make(world, "newer", { mug: { mesh: FAILS_IN_OLD }, fan: { mesh: MODEL } });
    assert.deepEqual(redoneIn(world), ["newer"]);
    sendBack(world, "fan", "old", "sculpt");
    assert.equal(redoneIn(world), undefined);
  });

  test("is redone by a model that waits for review, and not by one that the person refused", () => {
    for (const gate of ["owner", "checks"] as const) {
      const world = mugRemade({ gate });
      sendBack(world, "mug", "newer", "mesh");
      assert.equal(redoneIn(world), undefined, gate);
      cli(world, "run", "--batch", "newer");
      assert.deepEqual(redoneIn(world), ["newer"], "the redo made it");
    }
  });

  test("is not redone by a refused model whose step made another kind of file elsewhere", () => {
    const world = makeWorld();
    make(world, "old", { mug: { sketch: FAILS }, fan: { sketch: PICTURE } });
    make(world, "elsewhere", { fan: { make: MODEL } });
    for (const name of ["newer", "third"]) {
      make(world, name, { mug: { make: { files: [`${name}.png`] } } });
      sendBack(world, "mug", name, "make");
    }
    assert.equal(redoneIn(world), undefined);
  });

  test("is not redone by a batch in which a check failed, a refusal was answered elsewhere or a file is gone", () => {
    const world = mugRemade();
    const inNewer = (kind: Step["kind"], change: object) =>
      redoneAfter(world, (step, name) => {
        if (name === "newer" && step.kind === kind) Object.assign(step, change);
      });
    assert.deepEqual(inNewer("stage", {}), ["newer"]);
    assert.equal(inNewer("gate", { state: "failed" }), undefined);
    assert.equal(inNewer("stage", { refused: true }), undefined);
    assert.equal(inNewer("stage", { ended_at: undefined }), undefined, "nothing says when it was made");
    const [file] = Object.keys(readManifestJson(world, "mug").rounds.newer?.stages.mesh?.outputs ?? {});
    rmSync(join(world.store, "mug", file ?? ""));
    assert.equal(redoneIn(world), undefined);
  });

  test("is not redone by a batch whose last model was sent back, whoever shares its first and however its redo ends", () => {
    const world = mugFailed();
    const texture = { ...MODEL, fail_redo: "no paint" };
    make(world, "newer", { mug: { mesh: FAILS_IN_OLD, texture } });
    assert.deepEqual(redoneIn(world), ["newer"]);
    sendBack(world, "mug", "newer", "texture");
    assert.equal(redoneIn(world), undefined);
    queue(world, "bakes", { mug: { mesh: FAILS_IN_OLD, bake: MODEL } }, undefined, "newer");
    assert.equal(redoneIn(world), undefined, "a queued batch that shares a file made nothing");
    cli(world, "run", "--batch", "newer");
    const steps = stepsReport(world.store).assets.flatMap(({ runs }) => runs.flatMap((run) => run.steps));
    assert.ok(
      steps.some((step) => step.stage === "texture" && step.state === "failed"),
      "the redo ran and failed",
    );
    assert.equal(redoneIn(world), undefined);
  });

  test("is not redone by its own earlier model that another batch shares", () => {
    const world = makeWorld();
    const held = stage("sculpt", { gate: "owner" });
    make(world, "parts", { fan: { rig: MODEL } });
    const old = { mug: { sculpt: FAILS, rig: MODEL }, jug: { sculpt: MODEL, rig: MODEL } };
    make(world, "old", old, [held, stage("rig", { needs: ["sculpt"] })]);
    make(world, "meshes", { mug: { mesh: MODEL, bones: MODEL } });
    queue(world, "bakes", { jug: { sculpt: MODEL, bake: MODEL } }, [held, stage("bake", { needs: ["sculpt"] })], "old");
    assert.equal(redoneIn(world), undefined, "the rig of jug was never made");
  });

  test("is not redone when its last try failed before it started, after the later work", () => {
    const world = makeWorld();
    const stages = [stage("trim", { gate: "owner" }), stage("sculpt", { needs: ["trim"], worker: "huge" })];
    const old = batch(world, "old", [asset("jug", { trim: PICTURE }), asset("mug", { trim: PICTURE })], stages, {
      round: "old",
    });
    const workers = { ...old.workers, huge: fakeWorker(world, 99_999) };
    assert.equal(addBatch(world, { ...old, workers }).code, 0);
    cli(world, "run", "--batch", "old");
    sendBack(world, "jug", "old", "trim");
    make(world, "third", { jug: { trim: { files: ["b.png"] }, sculpt: MODEL } });
    make(world, "newer", { mug: { mesh: MODEL } });
    const outputs = readManifestJson(world, "mug").rounds.old?.stages.trim?.outputs ?? {};
    review(world, [{ asset: "mug", round: "old", stage: "trim", decision: "approved", outputs }]);
    cli(world, "run", "--batch", "old");
    const failed = stepsReport(world.store)
      .assets.flatMap(({ runs }) => runs.flatMap(({ steps }) => steps))
      .filter(({ state }) => state === "failed");
    assert.deepEqual(
      failed.map(({ stage: name, started_at, ended_at }) => [name, started_at, typeof ended_at]),
      [["sculpt", undefined, "string"]],
    );
    assert.equal(redoneIn(world), undefined);
  });

  test("is not redone by a model for a missing picture, though the step made models elsewhere", () => {
    const world = makeWorld();
    make(world, "elsewhere", { cup: { make: MODEL } });
    make(world, "old", { mug: { make: FAILS }, fan: { make: PICTURE } });
    make(world, "newer", { mug: { mesh: MODEL } });
    assert.equal(redoneIn(world), undefined);
  });

  test("is not redone by a batch that a person stopped", () => {
    const world = mugFailed();
    make(world, "newer", { mug: { mesh: FAILS_IN_OLD }, jug: { mesh: FAILS } });
    assert.deepEqual(redoneIn(world), ["newer"]);
    cli(world, "stop", "--batch", "newer", "--reason", "replaced by old");
    assert.equal(lineOf(world, "newer")?.replaced_by, "old");
    assert.equal(redoneIn(world), undefined, "one of the two is still offered");
  });

  test("is not redone while a job sent back in it cannot start", () => {
    const world = makeWorld();
    const picture = join(world.store, "cup", "own.png");
    mkdirSync(join(world.store, "cup"), { recursive: true });
    writeFileSync(picture, "a cup");
    const cup = {
      ...asset("cup", { sculpt: MODEL }),
      inputs: {
        sculpt: { "own.png": { file: "own.png", sha256: createHash("sha256").update("a cup").digest("hex") } },
      },
    };
    const all = [asset("mug", { sculpt: FAILS_IN_OLD }), asset("fan", { sculpt: MODEL }), cup];
    assert.equal(addBatch(world, batch(world, "old", all, [stage("sculpt")], { round: "old" })).code, 0);
    cli(world, "run", "--batch", "old");
    make(world, "newer", { mug: { mesh: FAILS_IN_OLD }, cup: { mesh: MODEL } });
    assert.deepEqual(redoneIn(world), ["newer"]);
    sendBack(world, "cup", "old", "sculpt");
    assert.equal(redoneIn(world), undefined);
    writeFileSync(picture, "another cup");
    assert.equal(redoneIn(world), undefined, "its picture changed, so it waits");
  });

  test("is not redone while a job sent back in it waits for the step before it", () => {
    const world = makeWorld();
    make(world, "models", { fan: { sculpt: MODEL } });
    const both = [asset("mug", { trim: PICTURE, sculpt: FAILS }), asset("cup", { trim: PICTURE, sculpt: MODEL })];
    const stages = [stage("trim", { gate: "owner" }), stage("sculpt", { needs: ["trim"] })];
    assert.equal(addBatch(world, batch(world, "old", both, stages, { round: "old" })).code, 0);
    cli(world, "run", "--batch", "old");
    const trimOf = (id: string) => readManifestJson(world, id).rounds.old?.stages.trim?.outputs ?? {};
    const approve = (id: string) =>
      review(world, [{ asset: id, round: "old", stage: "trim", decision: "approved", outputs: trimOf(id) }]);
    approve("mug");
    approve("cup");
    cli(world, "run", "--batch", "old");
    make(world, "newer", { mug: { sculpt: MODEL }, cup: { sculpt: { files: ["b.glb"] } } });
    assert.deepEqual(redoneIn(world), ["newer"]);
    sendBack(world, "cup", "old", "sculpt");
    assert.equal(redoneIn(world), undefined);
    writeFileSync(join(world.store, "cup", Object.keys(trimOf("cup"))[0] ?? ""), "changed by hand");
    const cup = stepsReport(world.store).assets.find(({ id }) => id === "cup");
    const sculpt = cup?.runs.find((run) => run.batch === "old")?.steps.find(({ id }) => id === "sculpt");
    assert.match(sculpt?.detail ?? "", /its gate needs approved/);
    assert.equal(redoneIn(world), undefined, "it waits for an approval first");
  });

  test("is not redone while a job of it that was tried waits to be tried again", () => {
    const world = mugFailed({ hat: { sculpt: FAILS_IN_OLD }, cup: { sculpt: MODEL } });
    make(world, "newer", { mug: { mesh: FAILS_IN_OLD }, hat: { mesh: FAILS_IN_OLD } });
    assert.deepEqual(redoneIn(world), ["newer"]);
    const manifest = join(world.store, "hat", "manifest.json");
    const kept = JSON.parse(readFileSync(manifest, "utf8"));
    const { error: _error, ...job } = kept.rounds.old.stages.sculpt;
    kept.rounds.old.stages.sculpt = { ...job, state: "queued" };
    writeFileSync(manifest, JSON.stringify(kept));
    const hat = stepsReport(world.store).assets.find(({ id }) => id === "hat");
    const sculpt = hat?.runs.find((run) => run.batch === "old")?.steps.find(({ stage: name }) => name === "sculpt");
    assert.deepEqual([sculpt?.state, sculpt?.started_at], ["queued", undefined]);
    assert.equal(redoneIn(world), undefined);
  });

  test("is not redone with two pictures missing and one of them made since", () => {
    const world = makeWorld();
    make(world, "old", { mug: { sketch: FAILS, paint: PICTURE } });
    make(world, "one", { mug: { sketch: PICTURE } });
    assert.equal(redoneIn(world), undefined);
    make(world, "both", { mug: { sketch: { files: ["b.png"] }, paint: PICTURE } });
    assert.deepEqual(redoneIn(world), ["both"]);
  });

  test("names the batch that made the later model, not one that only shares it", () => {
    const world = mugRemade();
    queue(world, "later", { mug: { mesh: FAILS_IN_OLD, frame: MODEL } }, undefined, "newer");
    assert.deepEqual(redoneIn(world), ["newer"]);
  });

  test("is replaced when a person stopped it for a batch that exists", () => {
    const world = makeWorld();
    for (const name of ["first", "second", "third"]) queue(world, name, { [name]: { sculpt: FAILS } });
    cli(world, "run");
    const stop = (name: string, reason: string) => cli(world, "stop", "--batch", name, "--reason", reason);
    const replacementOf = (name: string) => lineOf(world, name)?.replaced_by;
    stop("first", "Replaced by second: only the cups go now");
    stop("second", "replaced by nobody-knows");
    stop("third", "replaced by third");
    assert.equal(replacementOf("first"), "second");
    assert.equal(replacementOf("second"), undefined);
    assert.equal(replacementOf("third"), undefined, "a batch does not replace itself");
  });
});

describe("a step that asks nothing and that nobody continued", () => {
  test("is held at its step with the reason, and its asset is not finished", () => {
    const world = makeWorld();
    add(world, "mugs", ["mug"], [stage("cutout", { gate: "owner", params: { files: ["a.png"] } })]);
    cli(world, "run");
    const { paths, answers } = pathsOf(stepsReport(world.store));
    const [cutout] = paths[0]?.steps ?? [];
    assert.deepEqual([cutout?.counts.done, cutout?.counts.blocked], [0, 1]);
    assert.match(cutout?.blocked[0] ?? "", /nothing asked, not continued/);
    assert.deepEqual([answers.blocked, answers.waitingForYou, answers.finished.assets], [1, 0, 0]);
  });

  test("gives the same reason to the step behind it, with the command that goes on", () => {
    const world = makeWorld();
    const cutout = stage("cutout", { gate: "owner", params: { files: ["a.png"] } });
    add(world, "mugs", ["mug", "jug"], [cutout, stage("shape", { needs: ["cutout"], params: { files: ["a.glb"] } })]);
    cli(world, "run");
    const steps = pathsOf(stepsReport(world.store)).paths[0]?.steps ?? [];
    const command = /To go on with mug: thurcast review approve mug r1 cutout .*--comment "WHY"$/;
    for (const name of ["cutout", "shape"]) {
      const reasons = steps.find((step) => step.name === name)?.blocked ?? [];
      assert.equal(reasons.length, 1, reasons.join("\n"));
      assert.match(reasons[0] ?? "", /nothing asked, not continued/);
      assert.match(reasons[0] ?? "", command);
      assert.doesNotMatch(reasons[0] ?? "", /its gate needs/);
    }
  });
});

describe("a job that failed in a batch stopped later", () => {
  test("is failed at its step, as in the list of failures, and what waits for it is blocked by the stop", () => {
    const world = makeWorld();
    const broken = { id: "chest", kind: "prop", params: { fold: { fail: "a hole" } } };
    const stages = [stage("fold", { params: { files: ["a.png"] } }), stage("crease", { needs: ["fold"] })];
    assert.equal(addBatch(world, batch(world, "boxes", ["crate", broken], stages)).code, 0);
    cli(world, "run");
    assert.equal(cli(world, "stop", "--batch", "boxes", "--reason", "wrong size").code, 0);
    const { paths, answers } = pathsOf(stepsReport(world.store));
    assert.deepEqual(
      paths[0]?.steps.map(({ counts, blocked }) => [counts.failed, counts.blocked, blocked]),
      [
        [1, 0, []],
        [0, 1, ["wrong size"]],
      ],
    );
    assert.equal(answers.failed, 1);
  });
});

describe("the steps of a path follow their needs", () => {
  let world: World;
  const report = () => stepsReport(world.store);

  before(() => {
    world = makeWorld();
    add(
      world,
      "seeds",
      ["kettle", "crate"],
      [
        stage("draw", { params: { files: ["a.png"] } }),
        stage("mesh", { needs: ["draw"], placement: "cpu", params: { fail: "no mesh" } }),
        stage("draw-seed-2", { params: { files: ["a.png"] } }),
        stage("mesh-seed-2", { needs: ["draw-seed-2"], gate: "owner" }),
      ],
    );
    cli(world, "run");
    add(world, "more", ["stool"], [stage("mesh-seed-2", { needs: [] })]);
  });

  test("a stage, what needs it and a second seed pair are one path of four steps in needs order", () => {
    const { paths } = pathsOf(report());
    assert.equal(paths.length, 1);
    assert.deepEqual(
      paths[0]?.steps.map(({ name, needs, where, gate }) => [name, needs, where, gate]),
      [
        ["draw", [], ["local"], "checks"],
        ["draw-seed-2", [], ["local"], "checks"],
        ["mesh", ["draw"], ["cpu"], "checks"],
        ["mesh-seed-2", ["draw-seed-2"], ["local"], "owner"],
      ],
    );
    assert.deepEqual(
      paths[0]?.batches.map(({ name }) => name),
      ["seeds", "more"],
    );
  });

  test("the counts of each step match the jobs", () => {
    const { paths, answers } = pathsOf(report());
    assert.deepEqual(
      paths[0]?.steps.map(({ counts }) => counts),
      [
        { ...noJobs, done: 2 },
        { ...noJobs, done: 2 },
        { ...noJobs, failed: 2 },
        { ...noJobs, "waiting-for-you": 2, queued: 1 },
      ],
    );
    assert.equal(answers.failed, 2);
    assert.equal(answers.waitingForYou, 2);
    assert.equal(paths[0]?.batches[0]?.failed, 2);
  });

  test("what a step made is on it, and the line has the step's own name", () => {
    const named = makeWorld();
    add(named, "pictures", ["kettle"], [stage("draw", { label: "Draw the pictures", params: { files: ["a.png"] } })]);
    cli(named, "run");
    const [path] = pathsOf(stepsReport(named.store)).paths;
    assert.deepEqual([path?.label, path?.steps[0]?.makes], ["draw", "2d"]);
  });

  test("a line of several steps is named by its first and its last", () => {
    const only = makeWorld();
    add(
      only,
      "boxes",
      ["crate"],
      [stage("fold"), stage("glue", { needs: ["fold"] }), stage("wax", { needs: ["glue"] })],
    );
    assert.equal(pathsOf(stepsReport(only.store)).paths[0]?.label, "fold to wax (3 steps)");
  });
});

test("what a step makes is read from its own files", () => {
  const world = makeWorld();
  const files = (name: string, file: string, needs: string[] = []) => stage(name, { needs, params: { files: [file] } });
  add(
    world,
    "mixed",
    ["kettle"],
    [files("shape", "model.glb"), files("turn", "still.png", ["shape"]), files("learn", "weights.safetensors")],
  );
  cli(world, "run");
  const steps = pathsOf(stepsReport(world.store)).paths.flatMap((path) => path.steps);
  const makes = new Map(steps.map((step) => [step.name, step.makes]));
  assert.deepEqual([makes.get("shape"), makes.get("turn"), makes.get("learn")], ["3d", "2d", undefined]);
});

describe("a path keeps every batch", () => {
  test("a refused batch has no steps and is still a path of its own", () => {
    const world = makeWorld();
    add(world, "needs-bulk", ["urn"], [stage("draw", { storage: "bulk" })]);
    const [path] = pathsOf(stepsReport(world.store)).paths;
    assert.equal(path?.label, "needs-bulk");
    assert.deepEqual(path?.steps, []);
    assert.equal(path?.approval, undefined);
    assert.equal(path?.batches[0]?.standing, "refused");
  });

  test("a job whose runner ended does not count as running in its batch", () => {
    const world = makeWorld();
    add(world, "cut-short", ["urn"], [stage("draw")]);
    const report = stepsReport(world.store);
    const step = report.assets[0]?.runs[0]?.steps[0];
    assert.ok(step);
    step.state = "running";
    const batchWhen = (runnerWorks: boolean) => pathsOf(report, { runnerWorks, held: new Set() }).paths[0]?.batches[0];
    assert.equal(batchWhen(true)?.running, 1);
    assert.equal(batchWhen(false)?.running, 0);
    assert.equal(batchWhen(false)?.standing, "ready to start");
  });

  test("a batch of which a later batch redoes one asset still says what it waits for", () => {
    const world = makeWorld();
    const draws = (file: string) => stage("draw", { gate: "owner", params: { files: [file] } });
    add(world, "pair", ["urn", "crate"], [draws("a.png")]);
    cli(world, "run");
    const outputs = readManifestJson(world, "crate").rounds.r1?.stages["draw"]?.outputs ?? {};
    review(world, [{ asset: "crate", stage: "draw", decision: "approved", outputs }]);
    add(world, "redraw", ["urn"], [draws("b.png")], { round: "r2" });
    const { paths, answers } = pathsOf(stepsReport(world.store));
    assert.deepEqual(
      paths[0]?.batches.map(({ name, standing, done, total, redone }) => [name, standing, done, total, redone]),
      [
        ["pair", "waiting for you", 2, 2, 1],
        ["redraw", "ready to start", 0, 1, undefined],
      ],
    );
    assert.deepEqual(answers.next, { batch: "pair", standing: "waiting for you" });
  });

  test("a redo queued behind the running job is ready to start", () => {
    const world = makeWorld();
    add(world, "works", ["urn"], [stage("draw")]);
    add(world, "behind", ["urn"], [stage("draw", { params: { files: ["b.png"] } })], { round: "r2" });
    const report = stepsReport(world.store);
    const step = report.assets[0]?.runs[0]?.steps[0];
    assert.ok(step);
    step.state = "running";
    assert.deepEqual(
      pathsOf(report).paths[0]?.batches.map(({ name, standing, total }) => [name, standing, total]),
      [
        ["works", "running", 1],
        ["behind", "ready to start", 1],
      ],
    );
  });

  test("a batch held for release is on hold", () => {
    const world = makeWorld();
    queueOnHold(world.store, batch(world, "later", ["urn"], [stage("draw")]), "later.json");
    const { paths, answers } = pathsOf(stepsReport(world.store), {
      runnerWorks: false,
      held: new Set(["later"]),
    });
    assert.equal(paths[0]?.batches[0]?.standing, "on hold");
    assert.equal(paths[0]?.batches[0]?.reason, HELD_FOR_RELEASE);
    assert.deepEqual(answers.next, { batch: "later", standing: "on hold" });
  });

  test("a job that a later batch did again counts once, at the later batch", () => {
    const world = makeWorld();
    add(world, "first", ["urn"], [stage("draw", { params: { fail: "out of memory" } })]);
    cli(world, "run");
    add(world, "again", ["urn"], [stage("draw", { params: { files: ["a.png"] } })], { round: "r2" });
    cli(world, "run", "--batch", "again");
    const { paths, answers } = pathsOf(stepsReport(world.store));
    assert.deepEqual(paths[0]?.steps[0]?.counts, { ...noJobs, done: 1 });
    assert.equal(answers.failed, 0);
    assert.deepEqual(
      paths[0]?.batches.map(({ name, standing, done, total, redone }) => [name, standing, done, total, redone]),
      [
        ["first", "failed", 0, 1, 1],
        ["again", "done", 1, 1, undefined],
      ],
    );
  });

  test("the cost of a batch counts once however many assets it has, with who started its machine", () => {
    const world = makeWorld();
    add(world, "shapes", ["urn", "crate"], [stage("draw")]);
    const folder = join(world.store, "_pipeline", "rentals", "instances");
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "one.json"),
      JSON.stringify({
        name: "one",
        batch: "shapes",
        stages: ["draw"],
        gpu_type: "Example GPU",
        price_per_hour: 2,
        created_at: "2026-01-01T10:00:00.000Z",
        running_at: "2026-01-01T10:00:00.000Z",
        deleted_at: "2026-01-01T11:00:00.000Z",
        started_by: { kind: "agent", name: "session shapes" },
      }),
    );
    const { paths, answers } = pathsOf(stepsReport(world.store));
    assert.equal(paths[0]?.cost, 2);
    assert.equal(paths[0]?.batches[0]?.cost, 2);
    assert.deepEqual(paths[0]?.batches[0]?.started_by, { kind: "agent", name: "session shapes" });
    assert.equal(answers.cost.spent, 2);
  });

  test("an empty store has no path and nothing comes next", () => {
    const { paths, answers } = pathsOf(stepsReport(makeWorld().store));
    assert.deepEqual(paths, []);
    assert.equal(answers.next, null);
  });
});
