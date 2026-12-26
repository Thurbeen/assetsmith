import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { type Judged, judgeBatches, neverOfferedAgainstTheFirstRule, successorsOf } from "../src/replaced-batches.ts";
import { maybeMadeOf } from "../src/maybe-made.ts";
import type { Run, Step, StepFile } from "../src/steps.ts";
import { finishedElsewhere } from "../src/finished-elsewhere.ts";
import { tempDir } from "./runner/support.ts";

const CURRENT = "current";
const BESIDE = "beside the current one";
const OLDER = "older";
const OF_NO_VERSION = "of no version";
const TWO_PICTURES = "current+older";
const NONE = "none";
const PICTURES = [CURRENT, BESIDE, OLDER, OF_NO_VERSION, NONE];
const DRAWN = { current: [CURRENT], besideIt: [CURRENT, BESIDE], ofOtherVersions: [OLDER] };

const store = tempDir("three-outcomes");
const fileAt = (path: string, sha256: string, media: StepFile["media"], name = path): StepFile => {
  mkdirSync(dirname(join(store, path)), { recursive: true });
  writeFileSync(join(store, path), sha256);
  return { name, path, sha256, media };
};
const taking = (picture: string) =>
  picture === NONE ? [] : picture.split("+").map((each) => fileAt(`${each}.png`, each, "image"));

const step = (stage: string, change: Partial<Step>): Step => ({
  id: stage,
  stage,
  kind: "stage",
  label: stage,
  state: "queued",
  detail: "",
  inputs: [],
  outputs: [],
  checks: [],
  findings: [],
  decisions: [],
  ...change,
});
const failed = (stage: string, picture: string, change: Partial<Step> = {}) =>
  step(stage, {
    state: "failed",
    ended_at: "2026-01-01",
    inputs: taking(picture),
    work: { files: `${stage} work` },
    ...change,
  });
const model = (batch: string, stage: string, picture: string, change: Partial<Step> = {}) =>
  step(stage, {
    state: "done",
    ended_at: "2026-01-02",
    inputs: taking(picture),
    outputs: [fileAt(`${batch}/${stage}.glb`, `${batch} ${stage}`, "model")],
    ...change,
  });
const run = (batch: string, steps: Step[], change: Partial<Run> = {}): Run =>
  ({ batch, state: "done", round: batch, batch_cost: 0, steps, ...change }) as Run;

type Shape = { jobs: string[]; redo: boolean; later: { stage: string; picture: string; work?: string; at: string }[] };

function shapes(): Shape[] {
  const laterOnes = ["sculpt", "mesh", "game"].flatMap((stage) =>
    [...PICTURES, TWO_PICTURES].flatMap((picture) =>
      [undefined, "sculpt work"].flatMap((work) =>
        ["2026-01-02", "2025-12-31"].map((at) => ({ stage, picture, at, ...(work ? { work } : {}) })),
      ),
    ),
  );
  const pairs = laterOnes.flatMap((one, at) =>
    laterOnes
      .slice(at % 5)
      .filter((_, index) => index % 7 === 0)
      .map((other) => [one, other]),
  );
  return PICTURES.flatMap((job) =>
    [[job], [job, CURRENT]].flatMap((jobs) =>
      [true, false].flatMap((redo) =>
        [[], ...laterOnes.map((one) => [one]), ...pairs].map((later) => ({ jobs, redo, later })),
      ),
    ),
  );
}

const reportOf = ({ jobs, redo, later }: Shape, together: boolean) => {
  const names = ["sculpt", "rig"];
  const old = run(
    "old",
    jobs.map((picture, at) => failed(names[at] ?? "", picture, redo && at === 0 ? { asks_redo: true } : {})),
  );
  const made = later.map(({ stage, picture, work, at }, index) => {
    const batch = together ? "later" : `later-${index}`;
    return {
      batch,
      step: model(batch, index ? `${stage}-2` : stage, picture, {
        ended_at: at,
        ...(work ? { work: { files: work } } : {}),
      }),
    };
  });
  const newer = [...Map.groupBy(made, ({ batch }) => batch)].map(([batch, steps]) =>
    run(
      batch,
      steps.map(({ step }) => step),
    ),
  );
  const seen = run("seen", [model("seen", "sculpt", NONE), model("seen", "rig", NONE)]);
  return {
    assets: [
      { id: "lamp", kind: "prop", runs: [old, ...newer] },
      { id: "fan", kind: "prop", runs: [seen] },
    ],
  };
};

test("no shape that main keeps from a paid start is offered, but for the current picture and a redo", () => {
  let heldByMain = 0;
  let offeredAnew = 0;
  for (const shape of shapes())
    for (const together of [true, false]) {
      const report = reportOf(shape, together);
      const main = finishedElsewhere(report, store).get("old");
      if (!main) continue;
      heldByMain += 1;
      if (successorsOf(report, store, { picturesOf: () => DRAWN }).get("old")) continue;
      offeredAnew += 1;
      const said = JSON.stringify(shape);
      assert.ok(shape.jobs.includes(CURRENT), said);
      assert.ok(
        shape.later.every(({ picture, at }) => at < "2026" || picture === OLDER),
        said,
      );
    }
  assert.ok(heldByMain > 100, `${heldByMain} shapes compared`);
  assert.ok(offeredAnew > 0, "the exception is among them");
});

test("a redo that a person asked for is always offered", () => {
  for (const shape of shapes().filter(({ redo }) => redo))
    assert.equal(successorsOf(reportOf(shape, true), store, { picturesOf: () => DRAWN }).get("old"), undefined);
});

type Known = Parameters<typeof successorsOf>[2];
type Case = {
  shape: string;
  runs: Run[];
  known?: Known;
  outcome: "made again" | "in doubt" | "offered";
  exception?: "a redo asked for since" | "only other versions came later";
};

const later = (picture: string, change: Partial<Step> = {}) => run("newer", [model("newer", "mesh", picture, change)]);
const old = (steps: Step[], change: Partial<Run> = {}) => run("old", steps, change);
const lost = (stage: string) => {
  const step = model("newer", stage, NONE);
  return { ...step, outputs: step.outputs.map((file) => ({ ...file, path: `away/${file.path}` })) };
};
const waiting = step("rig", { needs: ["trim"], work: { chain: "rig" } });

const FOUND_BY_REVIEWS: Case[] = [
  {
    shape: "an added model with the picture of the job",
    runs: [old([failed("sculpt", CURRENT)]), run("newer", [model("newer", "game", CURRENT)])],
    outcome: "made again",
  },
  {
    shape: "an added model with that picture, and a repaired one with a picture file of its own",
    runs: [
      old([failed("sculpt", CURRENT)]),
      run("newer", [model("newer", "game", CURRENT)]),
      run("repaired", [model("repaired", "game", OF_NO_VERSION)]),
    ],
    outcome: "made again",
  },
  {
    shape: "a model of another version, while the job takes the current picture",
    runs: [old([failed("sculpt", CURRENT)]), later(OLDER)],
    outcome: "offered",
    exception: "only other versions came later",
  },
  {
    shape: "a model of an earlier picture of the same version",
    runs: [old([failed("sculpt", CURRENT)]), later(BESIDE)],
    outcome: "in doubt",
  },
  {
    shape: "a model of the pinned current picture and an older one",
    runs: [old([failed("sculpt", CURRENT)]), later(TWO_PICTURES)],
    known: { picturesOf: () => ({ current: [CURRENT], besideIt: [], ofOtherVersions: [OLDER] }) },
    outcome: "in doubt",
  },
  {
    shape: "a job of an overtaken picture",
    runs: [old([failed("sculpt", OLDER)]), later(CURRENT)],
    outcome: "in doubt",
  },
  { shape: "no picture on record", runs: [old([failed("sculpt", NONE)]), later(NONE)], outcome: "in doubt" },
  {
    shape: "a picture file of no version",
    runs: [old([failed("sculpt", CURRENT)]), later(OF_NO_VERSION)],
    outcome: "in doubt",
  },
  {
    shape: "the same plan over other files",
    runs: [
      old([failed("sculpt", NONE, { work: { files: "slim", chain: "plan" } })]),
      later(NONE, { work: { files: "fat", chain: "plan" } }),
    ],
    outcome: "in doubt",
  },
  {
    shape: "the same step, whose file is not here",
    runs: [old([failed("sculpt", CURRENT)]), run("newer", [lost("sculpt")])],
    outcome: "in doubt",
  },
  {
    shape: "a job cut short",
    runs: [
      old([failed("sculpt", CURRENT, { state: "stopped", cut_short: "its runner ended" })]),
      run("newer", [model("newer", "sculpt", CURRENT)]),
    ],
    outcome: "made again",
  },
  {
    shape: "a held batch",
    runs: [
      old([step("sculpt", { inputs: taking(CURRENT) })], { state: "stopped", stop: "a person releases it" }),
      run("newer", [model("newer", "game", CURRENT)]),
    ],
    outcome: "made again",
  },
  {
    shape: "a batch refused a machine",
    runs: [old([step("sculpt", {})]), run("newer", [model("newer", "sculpt", CURRENT)])],
    known: { wasRefusedAMachine: (batch) => batch === "old", queuedAt: () => "2026-01-01" },
    outcome: "made again",
  },
  {
    shape: "a job whose input was made after the later work",
    runs: [
      old([model("old", "trim", NONE, { ended_at: "2026-01-03" }), step("sculpt", { needs: ["trim"] })]),
      run("newer", [model("newer", "sculpt", CURRENT)]),
    ],
    known: { wasRefusedAMachine: (batch) => batch === "old", queuedAt: () => "2026-01-01" },
    outcome: "offered",
  },
  {
    shape: "a covered job beside one that no run would start",
    runs: [old([failed("sculpt", CURRENT), waiting]), run("newer", [model("newer", "sculpt", CURRENT)])],
    known: { wouldStart: (_batch, _asset, stage) => stage !== "rig" },
    outcome: "made again",
  },
  {
    shape: "a covered job beside one that a run would start",
    runs: [old([failed("sculpt", CURRENT), waiting]), run("newer", [model("newer", "sculpt", CURRENT)])],
    outcome: "offered",
  },
  {
    shape: "a mesh of the current picture beside a picture of another version",
    runs: [
      run("base", [model("base", "block", CURRENT, { ended_at: "2025-12-30" })]),
      old([failed("sculpt", CURRENT)]),
      later(OLDER, { inputs: [...taking(OLDER), fileAt("base/block.glb", "base block", "model")] }),
    ],
    outcome: "in doubt",
  },
  {
    shape: "a mesh of unknown origin beside a picture of another version",
    runs: [
      old([failed("sculpt", CURRENT)]),
      later(OLDER, { inputs: [...taking(OLDER), fileAt("given.glb", "given", "model")] }),
    ],
    outcome: "in doubt",
  },
  {
    shape: "a covered job, while a run would start nothing",
    runs: [old([failed("sculpt", CURRENT)]), run("newer", [model("newer", "sculpt", CURRENT)])],
    known: { wouldStart: () => false },
    outcome: "made again",
  },
  {
    shape: "a model of another version, and one of the current picture that the store cannot date",
    runs: [
      old([failed("sculpt", CURRENT)]),
      later(OLDER),
      run("undated", [model("undated", "mesh", CURRENT, { ended_at: undefined } as object)]),
    ],
    outcome: "in doubt",
  },
  {
    shape: "a model of another version, and one of the current picture that was sent back",
    runs: [
      old([failed("sculpt", CURRENT)]),
      later(OLDER),
      run("sent-back", [model("sent-back", "mesh", CURRENT, { refused: true } as object)]),
    ],
    outcome: "in doubt",
  },
  {
    shape: "one model of another version and one of the current picture that was sent back, for two missing jobs",
    runs: [
      old([failed("sculpt", CURRENT), failed("rig", CURRENT)]),
      later(OLDER),
      run("sent-back", [model("sent-back", "cast", CURRENT, { refused: true } as object)]),
    ],
    outcome: "offered",
  },
  {
    shape: "a later step of the name of one job and the work of another, after an older step of that name",
    runs: [
      old([failed("sculpt", CURRENT), failed("rig", CURRENT)]),
      run("first", [model("first", "sculpt", OLDER)]),
      run("second", [model("second", "sculpt", CURRENT, { work: { files: "rig work" } })]),
    ],
    outcome: "made again",
  },
  {
    shape: "three jobs and two models that may stand for any of them",
    runs: [
      old([failed("sculpt", CURRENT), failed("rig", CURRENT), failed("cap", CURRENT)]),
      run("first", [model("first", "sculpt", CURRENT, { work: { files: "rig work" } })]),
      run("second", [model("second", "sculpt", CURRENT, { work: { files: "cap work" } })]),
    ],
    outcome: "in doubt",
  },
  {
    shape: "an untried job behind one that was tried again after the untried one was made",
    runs: [
      old([failed("sculpt", CURRENT, { ended_at: "2026-01-04" }), step("rig", { needs: ["sculpt"] })]),
      run("newer", [model("newer", "rig", CURRENT)]),
      run("newest", [model("newest", "sculpt", CURRENT, { ended_at: "2026-01-05" })]),
    ],
    known: { queuedAt: () => "2026-01-01" },
    outcome: "made again",
  },
  {
    shape: "only a model that was sent back",
    runs: [old([failed("sculpt", CURRENT)]), later(CURRENT, { refused: true } as object)],
    outcome: "offered",
  },
  {
    shape: "a model of another version, and an earlier one of the current picture",
    runs: [
      run("earlier", [model("earlier", "mesh", CURRENT, { ended_at: "2025-12-30" })]),
      old([failed("sculpt", CURRENT)]),
      later(OLDER),
    ],
    outcome: "offered",
    exception: "only other versions came later",
  },
  {
    shape: "a mesh that was made from another version and, with the same content, from the current picture",
    runs: [
      ...[OLDER, CURRENT].map((picture) =>
        run(`cast-${picture}`, [
          model(`cast-${picture}`, "block", picture, {
            ended_at: "2025-12-30",
            outputs: [fileAt(`cast-${picture}/block.glb`, "one cast", "model")],
          }),
        ]),
      ),
      old([failed("sculpt", CURRENT)]),
      later(NONE, { inputs: [fileAt("cast.glb", "one cast", "model")] }),
    ],
    outcome: "in doubt",
  },
  {
    shape: "a redo asked for since",
    runs: [old([failed("sculpt", CURRENT, { asks_redo: true })]), run("newer", [model("newer", "sculpt", CURRENT)])],
    outcome: "offered",
    exception: "a redo asked for since",
  },
  {
    shape: "a failure that the store cannot date",
    runs: [
      old([failed("sculpt", CURRENT, { ended_at: undefined } as object)]),
      run("newer", [model("newer", "sculpt", CURRENT)]),
    ],
    outcome: "offered",
  },
  { shape: "nothing later", runs: [old([failed("sculpt", CURRENT)])], outcome: "offered" },
];

for (const { shape, runs, known, outcome, exception } of FOUND_BY_REVIEWS)
  test(`${shape}: ${outcome}, and never offered against main's rule but for the two exceptions`, () => {
    const seen = run("seen", [model("seen", "sculpt", NONE), model("seen", "rig", NONE)]);
    const report = {
      assets: [
        { id: "lamp", kind: "prop", runs },
        { id: "fan", kind: "prop", runs: [seen] },
      ],
    };
    const found = successorsOf(report, store, { picturesOf: () => DRAWN, ...known }).get("old");
    assert.equal(found?.redone_by ? "made again" : found?.maybe_by ? "in doubt" : "offered", outcome);
    if (finishedElsewhere(report, store).get("old") && outcome === "offered")
      assert.ok(exception, "main holds it back");
  });

test("a batch that another one replaced names it, whatever its jobs are", () => {
  const replaced = old([failed("sculpt", CURRENT)], { state: "stopped", stop: "replaced by newer" });
  const report = { assets: [{ id: "lamp", kind: "prop", runs: [replaced, later(CURRENT)] }] };
  assert.deepEqual(successorsOf(report, store).get("old"), { replaced_by: "newer" });
});

test("what main holds back is in doubt at least, whatever else the new rule finds", () => {
  const runs = [old([failed("sculpt", CURRENT)]), later(CURRENT)];
  const job = { asset: "lamp", missing: failed("sculpt", CURRENT), outcome: "to make" as const };
  const held = neverOfferedAgainstTheFirstRule(job, runs, ["newer"]);
  assert.deepEqual([held.outcome, held.later?.batch], ["in doubt", "newer"]);
  assert.equal(neverOfferedAgainstTheFirstRule(job, runs, undefined).outcome, "to make");
  const ruled = { ...job, isOfferedInAnyCase: true as const };
  assert.equal(neverOfferedAgainstTheFirstRule(ruled, runs, ["newer"]).outcome, "to make");
});

const NAMED: { shape: string; runs: Run[]; names: string }[] = [
  {
    shape: "a job of an older picture names the newest model, whatever its picture",
    runs: [
      old([failed("sculpt", OLDER)]),
      run("first", [model("first", "mesh", CURRENT)]),
      run("second", [model("second", "mesh", OLDER)]),
    ],
    names: "second",
  },
  {
    shape: "a job of the current picture names the newest model that may be of its version",
    runs: [
      old([failed("sculpt", CURRENT)]),
      run("first", [model("first", "mesh", BESIDE)]),
      run("second", [model("second", "mesh", BESIDE)]),
      run("third", [model("third", "mesh", OLDER)]),
    ],
    names: "second",
  },
  {
    shape: "a model at the same place in its batch is named before a newer one at another place",
    runs: [
      old([failed("sculpt", CURRENT)]),
      run("first", [model("first", "mesh", BESIDE)]),
      run("second", [step("trim", {}), model("second", "mesh", BESIDE)]),
    ],
    names: "first",
  },
];

for (const { shape, runs, names } of NAMED)
  test(shape, () => {
    const report = { assets: [{ id: "lamp", kind: "prop", runs }] };
    assert.deepEqual(successorsOf(report, store, { picturesOf: () => DRAWN }).get("old"), { maybe_by: [names] });
  });

const saidOf = (jobs: Judged[]) =>
  maybeMadeOf({ successors: new Map(), judged: new Map([["old", jobs]]) }, () => undefined).old;

test("the text says nothing about pictures that were not compared", () => {
  const runs = [old([failed("sculpt", CURRENT)]), run("newer", [lost("sculpt")])];
  const { judged } = judgeBatches({ assets: [{ id: "lamp", runs }] }, store);
  assert.deepEqual(saidOf(judged.get("old") ?? []), [
    "sculpt of newer made a model of lamp later. It may be the missing sculpt or something else: its file is not found here; the record does not say that both take the same picture.",
  ]);
  const job: Judged = { asset: "lamp", missing: failed("sculpt", CURRENT), outcome: "to make" };
  assert.deepEqual(saidOf([neverOfferedAgainstTheFirstRule(job, [later(CURRENT)], ["newer"])]), [
    "mesh of newer made a model of lamp later. It may be the missing sculpt or something else.",
  ]);
});
