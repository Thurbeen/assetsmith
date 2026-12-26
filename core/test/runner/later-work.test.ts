import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { keepVersion } from "../../src/current-version.ts";
import { loadManifest } from "../../src/runner/plan.ts";
import { versionsOf } from "../../src/versions.ts";
import { goOn } from "../../src/waiting-pictures.ts";
import { stepsReport } from "../../src/steps.ts";
import {
  creations,
  enabled,
  PRICE_PER_HOUR,
  RTX_4090,
  rentalWorld,
  rentedBatch,
  startProvider,
  writeSettings,
} from "../rental/support.ts";
import {
  addBatch,
  batch,
  cli,
  cliStart,
  fakeWorker,
  makeWorld,
  readManifestJson,
  review,
  stage,
  started,
  until,
  type World,
  workerNotes,
} from "./support.ts";

type Assets = Parameters<typeof batch>[2];
type Stages = Parameters<typeof batch>[3];
type Pins = Record<string, { file: string; sha256: string }>;
const NO_FILE = { file: "", sha256: "" };

const queue = (world: World, name: string, assets: Assets, stages: Stages, more = {}) =>
  assert.equal(addBatch(world, batch(world, name, assets, stages, { round: name, ...more })).code, 0);
const run = (world: World, name: string) => cli(world, "run", "--batch", name);
const make = (world: World, name: string, assets: Assets, stages: Stages) => {
  queue(world, name, assets, stages);
  return run(world, name);
};
const madeModel = (step = "sculpt") => [stage(step, { params: { files: ["b.glb"] } })];
const outputOf = (world: World, round: string, step: string) => {
  const outputs = readManifestJson(world, "lantern").rounds[round]?.stages[step]?.outputs ?? {};
  const [[file, sha256] = ["", ""]] = Object.entries(outputs);
  return { file, sha256 };
};
const pinned = (step: string, inputs: Pins, params: Record<string, unknown>) => [
  { id: "lantern", kind: "prop", params: { [step]: params }, inputs: { [step]: inputs } },
];
const approve = (
  world: World,
  asset: string,
  round: string,
  step: string,
  decision: "approved" | "redo" = "approved",
) => {
  const outputs = readManifestJson(world, asset).rounds[round]?.stages[step]?.outputs ?? {};
  review(world, [{ asset, round, stage: step, decision, outputs, comment: decision === "redo" ? "too thick" : "" }]);
};
const refusesOld = (world: World, said: RegExp) => {
  const had = started(world).length;
  const refused = run(world, "old");
  assert.match(refused.stderr, said);
  assert.equal(refused.code, 1);
  assert.equal(started(world).length, had, "no job starts");
};

describe("a job that did not end by itself", () => {
  test("cut short when its runner was killed: later work covers it in the lists and at the start", async () => {
    const world = makeWorld();
    const go = join(world.store, "..", "go");
    queue(world, "old", ["lantern"], [stage("sculpt", { params: { files: ["a.glb"], hold_until_file: go } })]);
    const runner = cliStart(world, "run", "--batch", "old");
    await until(() => started(world).length === 1, "the job started");
    runner.child.kill("SIGKILL");
    await runner.exited;
    process.kill(workerNotes(world).at(-1)?.pid ?? 0, "SIGKILL");
    writeFileSync(go, "");
    assert.match(cli(world, "status").stdout, /batch run old/, "nothing made it yet");
    make(world, "newer", ["lantern"], madeModel());
    assert.doesNotMatch(cli(world, "status").stdout, /next: .*batch run old/);
    refusesOld(world, /made by newer/);
    cli(world, "run", "--all");
    assert.equal(started(world).length, 2, "--all leaves it out");
  });

  test("failed before it started: the journal says when, so later work covers it", () => {
    const world = makeWorld();
    const sculpt = [stage("sculpt", { params: { files: ["a.glb"] } })];
    queue(world, "old", ["lantern"], sculpt, { workers: { fake: fakeWorker(world, 999_999) } });
    run(world, "old");
    assert.equal(started(world).length, 0);
    make(world, "newer", ["lantern"], madeModel());
    refusesOld(world, /made by newer/);
  });

  test("refused a machine: no second machine once a later batch made the work", async (t) => {
    const world = rentalWorld();
    const provider = await startProvider(t);
    const allow = (more = {}) =>
      writeSettings(world, enabled(provider, { prices: { [RTX_4090]: PRICE_PER_HOUR }, ...more }));
    allow({ agentCap: 0 });
    addBatch(world, rentedBatch("old", ["lantern"], {}, { round: "old" }));
    run(world, "old");
    allow();
    addBatch(world, rentedBatch("newer", ["lantern"], { seed: 2 }, { round: "newer" }));
    assert.equal(run(world, "newer").code, 0);
    assert.match(run(world, "old").stderr, /made by newer/);
    allow({ agentCap: 0 });
    cli(world, "run", "--batch", "old", "--again");
    allow();
    assert.match(run(world, "old").stderr, /made by newer/, "a refused --again starts nothing and changes nothing");
    assert.equal(creations(await provider.state()).length, 1);
  });
});

test("a refusal does not date a batch that made a step of its own since", async (t) => {
  const world = rentalWorld();
  const provider = await startProvider(t);
  const allow = (more = {}) =>
    writeSettings(world, enabled(provider, { prices: { [RTX_4090]: PRICE_PER_HOUR }, ...more }));
  const onGpu = (step: string, more = {}) => stage(step, { worker: "gpu", placement: "rented", ...more });
  allow({ agentCap: 0 });
  const both = [onGpu("trim", { gate: "owner" }), onGpu("sculpt", { needs: ["trim"] })];
  addBatch(world, rentedBatch("old", ["lantern"], {}, { round: "old", stages: both }));
  run(world, "old");
  allow();
  const alone = [onGpu("sculpt", { params: { seed: 2 } })];
  addBatch(world, rentedBatch("newer", ["lantern"], {}, { round: "newer", stages: alone }));
  run(world, "newer");
  run(world, "old");
  approve(world, "lantern", "old", "trim");
  assert.equal(run(world, "old").code, 0, "its sculpt is newer work than the one of newer");
  const madeBy = Object.values(readManifestJson(world, "lantern").rounds).map(
    ({ stages }) => stages.sculpt?.run?.batch,
  );
  assert.ok(madeBy.includes("old"));
});

test("a job that waits for an approval, beside a covered job, starts nothing until it is approved", () => {
  const world = makeWorld();
  const sculpt = (id: string, params: Record<string, unknown>) => ({ id, kind: "prop", params: { sculpt: params } });
  const assets = [sculpt("anvil", { files: ["a.glb"] }), sculpt("lantern", { files: ["a.glb"], fail_in_round: "old" })];
  const trim = stage("trim", { gate: "owner", params: { files: ["t.png"] } });
  make(world, "old", assets, [trim, stage("sculpt", { needs: ["trim"] })]);
  approve(world, "lantern", "old", "trim");
  run(world, "old");
  make(world, "newer", ["lantern"], madeModel());
  refusesOld(world, /made by newer/);
  approve(world, "anvil", "old", "trim");
  const had = started(world).length;
  run(world, "old");
  assert.ok(started(world).length > had, "the approved one is still to make");
});

test("a failed check beside a covered job starts nothing: a run does not repeat the check", () => {
  const world = makeWorld();
  const sculpt = (id: string, params: Record<string, unknown>) => ({ id, kind: "prop", params: { sculpt: params } });
  const assets = [sculpt("anvil", { files: ["a.glb"] }), sculpt("lantern", { files: ["a.glb"], fail_in_round: "old" })];
  make(world, "old", assets, [stage("sculpt"), stage("rig", { needs: ["sculpt"], params: { files: ["r.glb"] } })]);
  const path = join(world.store, "anvil", "manifest.json");
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  const { stages } = manifest.rounds.old;
  delete stages.rig;
  Object.assign(stages.sculpt, {
    state: "produced",
    checks: [{ name: "faces", value: 9, limit: 5, passed: false, message: "too many faces" }],
  });
  writeFileSync(path, JSON.stringify(manifest));
  make(
    world,
    "newer",
    ["lantern"],
    [...madeModel(), stage("rig", { needs: ["sculpt"], params: { files: ["r.glb"] } })],
  );
  refusesOld(world, /made by newer/);
});

describe("pictures and files that are only alike", () => {
  const withPictures = () => {
    const world = makeWorld();
    const drawn = (step: string, needs: string[] = []) =>
      stage(step, { needs, gate: "owner", params: { files: [`${step}.png`] } });
    queue(world, "art", ["lantern"], [drawn("concept"), drawn("paint", ["concept"])]);
    for (const step of ["concept", "paint"]) {
      run(world, "art");
      approve(world, "lantern", "art", step);
    }
    return { world, concept: outputOf(world, "art", "concept"), paint: outputOf(world, "art", "paint") };
  };

  test("a model of an earlier picture of the same version leaves the job in doubt, and says no more than that", () => {
    const { world, concept, paint } = withPictures();
    const params = { files: ["a.glb"], fail_in_round: "old" };
    make(world, "old", pinned("sculpt", { "picture.png": paint }, params), [stage("sculpt")]);
    make(world, "newer", pinned("mesh", { "picture.png": concept }, { files: ["b.glb"] }), [stage("mesh")]);
    refusesOld(world, /newer may have made/);
    const said = stepsReport(world.store).maybe_made?.old?.join(" ") ?? "";
    assert.match(said, /another picture of the same version/);
  });

  test("a model of the current picture is never one of another picture, whoever drew that picture", () => {
    const world = makeWorld();
    queue(world, "art", ["lantern"], [stage("paint", { gate: "owner", params: { files: ["paint.png"] } })]);
    run(world, "art");
    approve(world, "lantern", "art", "paint");
    const older = outputOf(world, "art", "paint");
    writeFileSync(join(world.store, "lantern", "given.png"), "given");
    const given = { file: "given.png", sha256: createHash("sha256").update("given").digest("hex") };
    for (const name of ["first", "kept"])
      make(world, name, pinned("sculpt", { "picture.png": given }, { files: [`${name}.glb`] }), [stage("sculpt")]);
    const version = versionsOf(loadManifest(world.store, "lantern")).at(-1)?.number ?? 0;
    keepVersion(world.store, "lantern", { version, was: 1, kept_by: "owner" });
    const params = { files: ["a.glb"], fail_in_round: "old" };
    make(world, "old", pinned("sculpt", { "picture.png": given }, params), [stage("sculpt")]);
    const both = { "front.png": given, "back.png": older };
    make(world, "newer", pinned("mesh", both, { files: ["b.glb"] }), [stage("mesh")]);
    refusesOld(world, /newer may have made/);
  });

  test("two paints of one concept are pictures of two versions, so the job of the newer one is offered", () => {
    const { world, concept, paint } = withPictures();
    const drawn = pinned("paint", { "concept.png": concept }, { files: ["second.png"] });
    make(world, "art-2", drawn, [stage("paint", { gate: "owner" })]);
    approve(world, "lantern", "art-2", "paint");
    const params = { files: ["a.glb"], fail_in_round: "old" };
    make(world, "old", pinned("sculpt", { "picture.png": outputOf(world, "art-2", "paint") }, params), [
      stage("sculpt"),
    ]);
    make(world, "newer", pinned("mesh", { "picture.png": paint }, { files: ["b.glb"] }), [stage("mesh")]);
    const { made_again, maybe_made } = stepsReport(world.store);
    assert.equal(made_again.old, undefined);
    assert.match(maybe_made?.old?.join(" ") ?? "", /made from another picture; the missing one takes the current/);
  });

  test("two inputs with one file name are both compared", () => {
    const part = (step: string, shape: string) =>
      stage(step, { params: { files: ["model.glb"], shape, draws_from: ["shape"] } });
    const joined = ([body, head]: [string, string], step: string): Stages => [
      part("body", body),
      part("head", head),
      stage(step, { needs: ["body", "head"], params: { files: ["joined.glb"], fail_in_round: "old" } }),
    ];
    for (const other of [
      ["fat", "round"],
      ["slim", "square"],
    ] as [string, string][]) {
      const world = makeWorld();
      make(world, "old", ["lantern"], joined(["slim", "round"], "join"));
      make(world, "newer", ["lantern"], joined(other, "weld"));
      refusesOld(world, /newer may have made/);
    }
  });
});

describe("which later models are known to be of other versions", () => {
  const TRIES = { files: ["a.glb"], fail_in_round: "old" };
  const paint = (world: World, name: string, inputs: Pins = {}) => {
    const drawn = pinned("paint", inputs, { files: ["paint.png"], text: name, draws_from: ["text"] });
    make(world, name, drawn, [stage("paint", { gate: "owner" })]);
    approve(world, "lantern", name, "paint");
    return outputOf(world, name, "paint");
  };
  const block = (world: World, name: string, picture: Pins[string]) => {
    make(world, name, pinned("block", { "picture.png": picture }, { files: ["m.glb"] }), [stage("block")]);
    return outputOf(world, name, "block");
  };
  const failedOn = (world: World, picture: Pins[string]) =>
    make(world, "old", pinned("sculpt", { "picture.png": picture }, TRIES), [stage("sculpt")]);
  const meshOf = (world: World, inputs: Pins) =>
    make(world, "newer", pinned("mesh", inputs, { files: ["b.glb"] }), [stage("mesh")]);
  const ofUnknownOrigin = (world: World) => {
    writeFileSync(join(world.store, "lantern", "given.glb"), "given");
    return { file: "given.glb", sha256: createHash("sha256").update("given").digest("hex") };
  };

  test("a job of another version drawn from the current picture is no job of the current picture", () => {
    const world = makeWorld();
    const second = paint(world, "art-2", { "picture.png": paint(world, "art") });
    keepVersion(world.store, "lantern", { version: 1, was: 2, kept_by: "owner" });
    failedOn(world, second);
    meshOf(world, { "picture.png": second });
    refusesOld(world, /newer may have made/);
  });

  const LATER: [string, (world: World, older: Pins[string], current: Pins[string], cast: Pins[string]) => Pins][] = [
    [
      "a mesh of the current picture and an older picture",
      (world, older, current) => ({ "mesh.glb": block(world, "base", current), "style.png": older }),
    ],
    [
      "an older picture and a mesh of unknown origin",
      (world, older) => ({ "picture.png": older, "two.glb": ofUnknownOrigin(world) }),
    ],
    [
      "a mesh of an older picture and one of unknown origin",
      (world, _older, _current, cast) => ({ "one.glb": cast, "two.glb": ofUnknownOrigin(world) }),
    ],
    [
      "an older picture and the current one under the name of a render",
      (_world, older, current) => ({ "side.png": older, "preview.png": current }),
    ],
  ];
  for (const [takes, inputsOf] of LATER)
    test(`not one that takes ${takes}`, () => {
      const world = makeWorld();
      const older = paint(world, "art");
      const cast = block(world, "cast", older);
      const current = paint(world, "art-2");
      const inputs = inputsOf(world, older, current, cast);
      failedOn(world, current);
      meshOf(world, inputs);
      refusesOld(world, /newer may have made/);
    });

  test("one that takes only a mesh of an older picture is, so the job of the current one is offered", () => {
    const world = makeWorld();
    const cast = block(world, "cast", paint(world, "art"));
    failedOn(world, paint(world, "art-2"));
    meshOf(world, { "mesh.glb": cast });
    assert.equal(stepsReport(world.store).made_again.old, undefined);
  });
});

describe("beside a covered job, what a run would start and what a person asked again keep a batch on offer", () => {
  const TRIES = { files: ["a.glb"], fail_in_round: "old" };
  const both = (anvil: object = {}) => [
    { id: "anvil", kind: "prop", params: { sculpt: { files: ["a.glb"] } }, ...anvil },
    { id: "lantern", kind: "prop", params: { sculpt: TRIES } },
  ];
  const concept = stage("concept", { gate: "owner", params: { files: ["c.png"] } });
  const sculpt = stage("sculpt", { needs: ["concept"] });
  const covered = (world: World) => make(world, "newer", ["lantern"], madeModel());

  test("not the steps behind the one it stops after", () => {
    const world = makeWorld();
    const stages = [stage("sculpt"), stage("rig", { needs: ["sculpt"], params: { files: ["r.glb"] } })];
    const lantern = [{ id: "lantern", kind: "prop", params: { sculpt: TRIES } }];
    queue(world, "old", lantern, stages, { stop_after: "sculpt" });
    run(world, "old");
    covered(world);
    refusesOld(world, /made by newer/);
  });

  test("a step that a person let go on without the approval does", async () => {
    const world = makeWorld();
    make(world, "old", both(), [concept, sculpt]);
    approve(world, "lantern", "old", "concept");
    run(world, "old");
    await goOn(world.store, { assets: ["anvil"], words: "go on", by: "owner, through session lamp-chat" });
    covered(world);
    const had = started(world).length;
    run(world, "old");
    assert.ok(started(world).slice(had).join().includes("anvil"), "nobody made the model of anvil");
  });

  test("a redo that a person asked for does, also behind an open approval", () => {
    const world = makeWorld();
    make(world, "old", both(), [concept, sculpt]);
    for (const asset of ["lantern", "anvil"]) approve(world, asset, "old", "concept");
    run(world, "old");
    for (const step of ["sculpt", "concept"]) approve(world, "anvil", "old", step, "redo");
    run(world, "old");
    covered(world);
    assert.equal(stepsReport(world.store).made_again.old, undefined);
  });

  test("not a step that waits for an approval in another batch", () => {
    const world = makeWorld();
    make(world, "art", ["anvil"], [concept]);
    make(world, "old", both({ approved: [{ round: "art", stage: "concept" }] }), [stage("sculpt")]);
    covered(world);
    refusesOld(world, /made by newer/);
  });

  test("not a step whose given file changed", () => {
    const world = makeWorld();
    make(world, "first", ["anvil"], [stage("zero")]);
    const path = join(world.store, "anvil", "given.png");
    writeFileSync(path, "given");
    const given = { file: "given.png", sha256: createHash("sha256").update("given").digest("hex") };
    queue(world, "old", both({ inputs: { sculpt: { "picture.png": given } } }), [stage("sculpt")]);
    writeFileSync(path, "changed");
    run(world, "old");
    covered(world);
    refusesOld(world, /made by newer/);
  });

  const failsFirst = (step: string, more = {}) => stage(step, { params: TRIES, ...more });
  const rig = (...needs: string[]) => stage("rig", { needs, params: { files: ["r.glb"] } });
  const trim = (gate: "qa" | "owner" | "checks") => stage("trim", { gate, params: { files: ["t.glb"] } });

  for (const gate of ["qa", "owner"] as const)
    test(`not a step that needs a covered job and one that waits for its ${gate} gate`, () => {
      const world = makeWorld();
      make(world, "old", ["lantern"], [trim(gate), failsFirst("sculpt"), rig("trim", "sculpt")]);
      covered(world);
      refusesOld(world, /made by newer/);
    });

  test("not a step that needs a covered job and one whose check did not pass", () => {
    const world = makeWorld();
    make(world, "old", ["lantern"], [trim("checks"), failsFirst("sculpt"), rig("trim", "sculpt")]);
    const path = join(world.store, "lantern", "manifest.json");
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    const check = { name: "faces", value: 9, limit: 5, passed: false, message: "too many faces" };
    Object.assign(manifest.rounds.old.stages.trim, { state: "produced", checks: [check] });
    writeFileSync(path, JSON.stringify(manifest));
    covered(world);
    refusesOld(world, /made by newer/);
  });

  test("not a step that needs a covered job and one that a run cannot reach", () => {
    const world = makeWorld();
    const stages = [
      concept,
      stage("trim", { needs: ["concept"], params: { files: ["t.glb"] } }),
      failsFirst("sculpt"),
      rig("trim", "sculpt"),
    ];
    make(world, "old", ["lantern"], stages);
    covered(world);
    refusesOld(world, /made by newer/);
  });

  test("not a step behind a covered job whose given file changed", () => {
    const world = makeWorld();
    make(world, "first", ["lantern"], [stage("zero")]);
    const path = join(world.store, "lantern", "given.png");
    writeFileSync(path, "given");
    const given = { file: "given.png", sha256: createHash("sha256").update("given").digest("hex") };
    const lantern = [{ id: "lantern", kind: "prop", params: {}, inputs: { rig: { "picture.png": given } } }];
    make(world, "old", lantern, [failsFirst("sculpt"), rig("sculpt")]);
    writeFileSync(path, "changed");
    covered(world);
    refusesOld(world, /made by newer/);
  });

  test("not a step that needs a covered job and an output that is not there", () => {
    const world = makeWorld();
    const lacking = stage("rig", {
      needs: ["trim", "sculpt"],
      takes: { trim: ["other.glb"] },
      params: { files: ["r.glb"] },
    });
    make(world, "old", ["lantern"], [trim("checks"), failsFirst("sculpt"), lacking]);
    covered(world);
    refusesOld(world, /made by newer/);
  });

  test("not a step that needs a covered job and pins no shape try of its winner", () => {
    const world = makeWorld();
    const winner = stage("winner", { params: { files: ["w.glb"] } });
    make(world, "old", ["lantern"], [winner, failsFirst("sculpt"), rig("winner", "sculpt")]);
    covered(world);
    refusesOld(world, /made by newer/);
  });
});

describe("a job of the current picture beside a later model of an older one", () => {
  const paint = (world: World, name: string) => {
    const drawn = pinned("paint", {}, { files: ["paint.png"], text: name, draws_from: ["text"] });
    make(world, name, drawn, [stage("paint", { gate: "owner" })]);
    approve(world, "lantern", name, "paint");
    return outputOf(world, name, "paint");
  };
  const jobsOf = (older: Pins[string], current: Pins[string], note = "first") => [
    {
      id: "lantern",
      kind: "prop",
      params: {
        sculpt: { files: ["a.glb"], fail: "no luck", note },
        hull: { files: ["h.glb"] },
        mesh: { files: ["b.glb"] },
      },
      inputs: {
        sculpt: { "picture.png": current },
        hull: { "picture.png": current },
        mesh: { "picture.png": older },
      },
    },
  ];

  test("stays on offer when a later batch shares a model that its own batch made", () => {
    const world = makeWorld();
    const [older, current] = [paint(world, "art"), paint(world, "art-2")];
    make(world, "old", jobsOf(older, current), [stage("sculpt"), stage("hull")]);
    make(world, "old-2", jobsOf(older, current, "second"), [stage("sculpt"), stage("hull")]);
    make(world, "newer", jobsOf(older, current), [stage("hull"), stage("mesh")]);
    assert.equal(stepsReport(world.store).made_again.old, undefined);
  });

  test("stays on offer when the later model of the current picture stands for another missing job", () => {
    const world = makeWorld();
    const [older, current] = [paint(world, "art"), paint(world, "art-2")];
    const params = {
      sculpt: { files: ["a.glb"], fail_in_round: "old" },
      hull: { files: ["h.glb"], fail_in_round: "old" },
    };
    const inputs = { sculpt: { "picture.png": current }, hull: { "picture.png": current } };
    make(world, "old", [{ id: "lantern", kind: "prop", params, inputs }], [stage("sculpt"), stage("hull")]);
    make(world, "newer", pinned("sculpt", { "picture.png": current }, { files: ["b.glb"] }), [stage("sculpt")]);
    make(world, "other", pinned("mesh", { "picture.png": older }, { files: ["c.glb"] }), [stage("mesh")]);
    assert.equal(stepsReport(world.store).made_again.old, undefined, "nobody made the hull");
    const had = started(world).length;
    run(world, "old");
    assert.ok(started(world).slice(had).join().includes("hull"));
  });

  const failsBoth = (current: Pins[string]) => {
    const failing = { files: ["a.glb"], fail_in_round: "old" };
    const inputs = { sculpt: { "picture.png": current }, hull: { "picture.png": current } };
    return [{ id: "lantern", kind: "prop", params: { sculpt: failing, hull: failing }, inputs }];
  };
  const saidOf = (world: World) => stepsReport(world.store).maybe_made?.old ?? [];

  test("that the rule of the page holds back is told of the model that stands for no other job", () => {
    const world = makeWorld();
    const [older, current] = [paint(world, "art"), paint(world, "art-2")];
    make(world, "seen", ["anvil"], [...madeModel(), ...madeModel("hull")]);
    make(world, "old", failsBoth(current), [stage("sculpt"), stage("hull")]);
    const params = { mesh: { files: ["b.glb"] }, sculpt: { files: ["c.glb"] } };
    const inputs = { mesh: { "picture.png": older }, sculpt: { "picture.png": current } };
    make(world, "newer", [{ id: "lantern", kind: "prop", params, inputs }], [stage("mesh"), stage("sculpt")]);
    refusesOld(world, /newer may have made/);
    assert.match(saidOf(world).join(), /^mesh of newer made .* missing hull .* from another picture/);
    assert.equal(saidOf(world).length, 1);
  });

  test("is in doubt beside another one when one later model may be either, and the text says some or all", () => {
    const world = makeWorld();
    const current = paint(world, "art");
    make(world, "old", failsBoth(current), [stage("sculpt"), stage("hull")]);
    make(world, "newer", pinned("mesh", { "picture.png": current }, { files: ["b.glb"] }), [stage("mesh")]);
    refusesOld(world, /newer may have made some or all of what it has left/);
    assert.equal(saidOf(world).length, 2);
  });

  for (const order of [
    ["older", "current"],
    ["current", "older"],
  ] as const)
    test(`is not started again when two added models may stand for two jobs, the ${order[0]} picture first`, () => {
      const world = makeWorld();
      const pictures = { older: paint(world, "art"), current: paint(world, "art-2") };
      const failing = { files: ["a.glb"], fail_in_round: "old" };
      const inputs = {
        sculpt: { "front.png": pictures.current, "style.png": pictures.older },
        hull: { "picture.png": pictures.current },
      };
      const lantern = [{ id: "lantern", kind: "prop", params: { sculpt: failing, hull: failing }, inputs }];
      make(world, "old", lantern, [stage("sculpt"), stage("hull")]);
      for (const which of order)
        make(world, `model-${which}`, pinned("game", { "picture.png": pictures[which] }, { files: [`${which}.glb`] }), [
          stage("game"),
        ]);
      refusesOld(world, /made/);
    });

  test("is in doubt once a model of the current picture that was sent back is made again, and the text names it", () => {
    const world = makeWorld();
    const [older, current] = [paint(world, "art"), paint(world, "art-2")];
    make(world, "old", jobsOf(older, current), [stage("sculpt")]);
    make(world, "back", pinned("cast", { "picture.png": current }, { files: ["c.glb"] }), [
      stage("cast", { gate: "owner" }),
    ]);
    approve(world, "lantern", "back", "cast", "redo");
    assert.equal(stepsReport(world.store).made_again.old, undefined, "nobody made it");
    run(world, "back");
    make(world, "newer", jobsOf(older, current), [stage("mesh")]);
    refusesOld(world, /may have made/);
    const said = JSON.stringify(stepsReport(world.store).maybe_made?.old);
    assert.match(said, /cast of back/);
    assert.match(said, /it was made from the same picture/);
  });
});

test("a job that takes the current picture and an older one is in doubt, and the text does not deny the current one", () => {
  const world = makeWorld();
  const [oldest = NO_FILE, second = NO_FILE, current = NO_FILE] = ["art", "art-2", "art-3"].map((name) => {
    const drawn = pinned("paint", {}, { files: ["paint.png"], text: name, draws_from: ["text"] });
    make(world, name, drawn, [stage("paint", { gate: "owner" })]);
    approve(world, "lantern", name, "paint");
    return outputOf(world, name, "paint");
  });
  const both = { "front.png": current, "style.png": oldest };
  make(world, "old", pinned("sculpt", both, { files: ["a.glb"], fail_in_round: "old" }), [stage("sculpt")]);
  make(world, "newer", pinned("mesh", { "picture.png": second }, { files: ["b.glb"] }), [stage("mesh")]);
  refusesOld(world, /newer may have made/);
  assert.match(JSON.stringify(stepsReport(world.store).maybe_made?.old), /the missing one takes the current picture/);
});

describe("each later result and each missing job is judged by itself", () => {
  const FAILS = { files: ["a.glb"], fail_in_round: "old" };
  const concept = stage("concept", { params: { files: ["c.png"] } });
  const failing = (step: string, more = {}) => stage(step, { params: FAILS, ...more });
  const made = (step: string, more = {}) => stage(step, { params: { files: ["b.glb"] }, ...more });
  const jobsOf = (world: World) => started(world).join();

  test("a repair batch that reuses a finished step of the batch makes its failed step again", () => {
    const world = makeWorld();
    make(world, "old", ["lantern"], [concept, failing("sculpt", { needs: ["concept"] })]);
    make(world, "newer", ["lantern"], [concept, made("sculpt", { needs: ["concept"] })]);
    refusesOld(world, /all it has left to run was made by newer/);
  });

  test("a later batch that builds on the result does not hide it", () => {
    const world = makeWorld();
    make(world, "old", ["lantern"], [failing("sculpt")]);
    make(world, "newer", ["lantern"], [made("sculpt")]);
    make(
      world,
      "follow",
      ["lantern"],
      [made("sculpt"), stage("rig", { needs: ["sculpt"], params: { files: ["r.glb"] } })],
    );
    refusesOld(world, /all it has left to run was made by newer/);
  });

  test("a result that two later batches show is one result, so it holds back no second job", () => {
    const world = makeWorld();
    make(world, "old", ["lantern"], [failing("sculpt"), failing("hull")]);
    make(world, "newer", ["lantern"], [made("sculpt")]);
    make(world, "follow", ["lantern"], [made("sculpt"), stage("notes", { params: { files: ["n.txt"] } })]);
    const had = started(world).length;
    run(world, "old");
    assert.ok(started(world).slice(had).join().includes("hull"), "nobody made the hull");
  });

  test("a later try of another job does not make the result of an untried one older", () => {
    const world = makeWorld();
    const stages = [
      stage("trim", { gate: "owner", params: { files: ["t.glb"] } }),
      made("sculpt", { needs: ["trim"] }),
    ];
    const lantern = { id: "lantern", kind: "prop", params: { trim: { files: ["t.glb"], fail_in_round: "old" } } };
    make(world, "old", [{ id: "anvil", kind: "prop", params: {} }, lantern], stages);
    make(world, "newer", ["anvil"], [stage("sculpt", { params: { files: ["d.glb"] } })]);
    run(world, "old");
    make(world, "newest", ["lantern"], [stage("trim", { params: { files: ["e.glb"] } }), made("sculpt")]);
    approve(world, "anvil", "old", "trim");
    const had = jobsOf(world);
    refusesOld(world, /all it has left to run was made by/);
    assert.equal(jobsOf(world), had);
  });

  test("no machine is rented for a refused job that was made since, although another job was tried after that", async (t) => {
    const world = rentalWorld();
    const provider = await startProvider(t);
    const allow = (more = {}) =>
      writeSettings(world, enabled(provider, { prices: { [RTX_4090]: PRICE_PER_HOUR }, ...more }));
    allow({ agentCap: 0 });
    const rented = rentedBatch("old", ["lantern"], {}, { round: "old" });
    const old = {
      ...rented,
      workers: { ...rented.workers, fake: fakeWorker(world) },
      stages: [failing("hull"), made("sculpt", { worker: "gpu", placement: "rented" })],
    };
    assert.equal(addBatch(world, old).code, 0);
    run(world, "old");
    make(world, "newer", ["lantern"], [made("sculpt")]);
    run(world, "old");
    allow();
    make(world, "newest", ["lantern"], [made("hull")]);
    refusesOld(world, /all it has left to run was made by/);
    assert.equal(creations(await provider.state()).length, 0);
  });

  const IN_ONE_ROUND = { round: "r1" };
  const failsAlways = (step: string, seed: number) =>
    stage(step, { params: { files: ["a.glb"], fail: "no luck", seed } });
  const inOneRound = (world: World, name: string, stages: Stages) => {
    queue(world, name, ["lantern"], stages, IN_ONE_ROUND);
    return run(world, name);
  };

  test("a failed job counts as tried after a later batch wrote over its record in the same round", () => {
    const world = makeWorld();
    inOneRound(world, "old", [failsAlways("sculpt", 1)]);
    inOneRound(world, "newer", [made("sculpt")]);
    refusesOld(world, /all it has left to run was made by newer/);
  });

  test("a job that its batch tried again since is left, also when its record was written over", () => {
    const world = makeWorld();
    inOneRound(world, "old", [failsAlways("sculpt", 1), failsAlways("hull", 1)]);
    inOneRound(world, "newer", [made("sculpt")]);
    cli(world, "run", "--batch", "old", "--again");
    inOneRound(world, "third", [failsAlways("sculpt", 3)]);
    inOneRound(world, "fourth", [made("hull")]);
    assert.equal(stepsReport(world.store).made_again.old, undefined);
  });

  test("a new batch that repeats a failed job names, for each asset, the batch that made it", () => {
    const world = makeWorld();
    const both = ["anvil", "lantern"];
    const failed = stage("sculpt", { params: { files: ["a.glb"], fail: "no luck" } });
    make(world, "first", both, [failed]);
    make(world, "makes-anvil", ["anvil"], [made("sculpt")]);
    const params = (more: object) => ({ sculpt: { files: ["d.glb"], ...more } });
    make(
      world,
      "makes-lantern",
      [
        { id: "anvil", kind: "prop", params: params({ fail: "no luck" }) },
        { id: "lantern", kind: "prop", params: params({}) },
      ],
      [stage("sculpt")],
    );
    queue(world, "old", both, [failed]);
    refusesOld(world, /may have made/);
    const said = (stepsReport(world.store).maybe_made?.old ?? []).join();
    assert.match(said, /sculpt of makes-anvil made a model of anvil/);
    assert.match(said, /sculpt of makes-lantern made a model of lantern/);
  });

  test("a try of the same job by another batch does not make a job that was made look newer", () => {
    const world = makeWorld();
    const shared = failsAlways("sculpt", 1);
    make(world, "old", ["lantern"], [shared]);
    make(world, "newer", ["lantern"], [made("sculpt")]);
    make(world, "shares-it", ["lantern"], [shared, stage("notes", { params: { files: ["n.txt"] } })]);
    refusesOld(world, /all it has left to run was made by newer/);
  });

  test("a shared job that was cut short in another batch is no redo that a person asked for", async () => {
    const world = makeWorld();
    const release = join(world.store, "..", "go");
    const held = (step: string) => stage(step, { params: { files: ["a.glb"], hold_until_file: release } });
    const killDuring = async (name: string, stages: Stages) => {
      queue(world, name, ["lantern"], stages);
      const before = started(world).length;
      const runner = cliStart(world, "run", "--batch", name);
      await until(() => started(world).length === before + 1, "the job to start");
      runner.child.kill("SIGKILL");
      await runner.exited;
      process.kill(workerNotes(world).at(-1)?.pid ?? 0, "SIGKILL");
    };
    await killDuring("old", [held("hull"), held("sculpt")]);
    await killDuring("shares-it", [held("sculpt")]);
    writeFileSync(release, "");
    make(world, "newer", ["lantern"], [made("hull"), made("sculpt")]);
    refusesOld(world, /all it has left to run was made by newer/);
  });

  test("a batch that no run tried is offered when only another batch failed the same job", () => {
    const world = makeWorld();
    make(world, "first", ["lantern"], [failsAlways("sculpt", 1)]);
    queue(world, "old", ["lantern"], [failsAlways("sculpt", 1)]);
    make(world, "newer", ["lantern"], [made("hull")]);
    const report = stepsReport(world.store);
    assert.equal(report.made_again.old, undefined);
    assert.equal(report.maybe_made?.old, undefined);
  });

  test("the text about a held batch names the model that came after the last try of each asset", () => {
    const world = makeWorld();
    const both = ["anvil", "lantern"];
    const failed = failsAlways("sculpt", 1);
    make(world, "first", both, [failed]);
    queue(world, "again-anvil", ["anvil"], [failed, stage("lid", { params: { files: ["l.txt"] } })]);
    queue(world, "makes-anvil", ["anvil"], [made("sculpt")]);
    make(world, "makes-both", both, [stage("sculpt", { params: { files: ["d.glb"] } })]);
    run(world, "again-anvil");
    run(world, "makes-anvil");
    queue(world, "old", both, [failed]);
    refusesOld(world, /may have made/);
    const said = (stepsReport(world.store).maybe_made?.old ?? []).join();
    assert.match(said, /sculpt of makes-anvil made a model of anvil/);
    assert.match(said, /sculpt of makes-both made a model of lantern/);
  });

  test("a batch that waited since before a later batch ran sees its result, whichever was queued first", () => {
    const world = makeWorld();
    queue(world, "newer", ["lantern"], [made("sculpt")]);
    queue(world, "old", ["lantern"], [failing("sculpt")]);
    assert.equal(cli(world, "stop", "--batch", "old", "--reason", "a person looks first").code, 0);
    run(world, "newer");
    assert.deepEqual(stepsReport(world.store).made_again.old, { redone_by: ["newer"] });
  });
});
