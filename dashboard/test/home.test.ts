import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Run, Step } from "../../core/src/steps.ts";
import { home, type HomeInput } from "../src/home.ts";
import { startDashboard } from "./dashboard-server.ts";

const step = (more: Partial<Step>): Step => ({
  id: "s",
  stage: "concept",
  kind: "stage",
  label: "Concept images",
  state: "queued",
  detail: "",
  inputs: [],
  outputs: [],
  checks: [],
  findings: [],
  decisions: [],
  ...more,
});

const input = (more: Partial<HomeInput> = {}): HomeInput => ({
  projectId: "lantern",
  projects: [{ id: "lantern", title: "Lantern" }],
  assets: [],
  rentalsEnabled: true,
  gates: [],
  positions: [],
  madeAgain: {},
  ...more,
});

const run = (batch: string, steps: Step[], state: "queued" | "refused" = "queued", refusal?: string): Run => ({
  batch,
  state,
  batch_cost: 0,
  round: "r1",
  steps,
  ...(refusal ? { refusal } : {}),
});
const asset = (id: string, ...runs: Run[]) => ({ id, kind: "prop", runs });

describe("home", () => {
  test("an empty project has four empty blocks", () => {
    const { running, waiting, blocked, recent } = home(input());
    assert.deepEqual([running, waiting, blocked, recent], [[], [], [], []]);
  });

  test("running jobs of one stage are one item that counts the assets and names the runner", () => {
    const working = step({ state: "running", started_at: "2026-01-01T10:00:00Z", placement: "local" });
    const { running } = home(
      input({
        assets: [
          asset("barrel", run("b1", [working])),
          asset("crate", run("b1", [{ ...working, started_at: "2026-01-01T10:05:00Z" }])),
          asset("urn", run("b1", [working])),
        ],
      }),
    );
    assert.deepEqual(running, [
      { text: "Concept images for 3 assets on the local machine", who: "the runner", since: "2026-01-01T10:00:00Z" },
    ]);
  });

  test("a rented step says so", () => {
    const { running } = home(
      input({ assets: [asset("barrel", run("b1", [step({ state: "running", placement: "rented" })]))] }),
    );
    assert.equal(running[0]?.text, "Concept images for 1 asset on a rented GPU");
  });

  test("gates that wait for a design pick or an approval give a count and a link", () => {
    const position = { asset: "barrel", batch: "b1", status: "waits-on-user" as const };
    const { waiting } = home(
      input({
        gates: [
          { id: "gate-1", label: "Gate 1: pick a design", waiting: [position, { ...position, asset: "crate" }] },
          { id: "gate-2", label: "Gate 2: concept and views", waiting: [position] },
          { id: "gate-3", label: "Gate 3: nothing", waiting: [] },
        ],
        positions: [{ status: "waits-on-user", gate: "gate-1" }, { status: "waits-on-user" }],
      }),
    );
    assert.deepEqual(
      waiting.map(({ text, action }) => [text, action?.href]),
      [
        ["2 assets wait for you at Gate 1: pick a design", "/p/lantern/review"],
        ["1 asset waits for you at Gate 2: concept and views", "/p/lantern/review"],
        ["1 stage review waits for you", "/p/lantern/review"],
      ],
    );
    assert.ok(waiting.every((item) => item.who === "you"));
  });

  test("a step whose runner ended is not said to be stopped by you", () => {
    const why = "stopped, not finished: its runner ended";
    const cutShort = step({ state: "stopped", detail: why, cut_short: why });
    const { blocked } = home(input({ assets: [asset("barrel", run("night-batch", [cutShort]))] }));
    assert.deepEqual(
      blocked.map(({ text }) => text),
      [`Concept images for 1 asset: ${why}`],
    );
  });

  test("a stopped batch is blocked by you, with the reason", () => {
    const stopped = step({ state: "stopped", detail: "stopped: the GPU is needed for training" });
    const { blocked } = home(input({ assets: [asset("barrel", run("night-batch", [stopped]))] }));
    assert.deepEqual(blocked, [
      {
        text: "Concept images for 1 asset: stopped by you (the GPU is needed for training)",
        who: "you",
        action: { label: "Open the run", href: "/p/lantern/activity" },
      },
    ]);
  });

  test("queued work on a rented lane is blocked while rentals are off, and not while they are on", () => {
    const assets = [asset("barrel", run("b1", [step({ placement: "rented" })]))];
    const off = home(input({ assets, rentalsEnabled: false })).blocked;
    assert.deepEqual(off, [
      {
        text: "Concept images for 1 asset: rentals off (no rented GPU starts)",
        who: "you",
        action: { label: "Open the run", href: "/p/lantern/activity" },
      },
    ]);
    assert.deepEqual(home(input({ assets, rentalsEnabled: true })).blocked, []);
  });

  test("a batch whose work a later batch made names it, and no job of it is said to be tried again or to wait", () => {
    const why = "no clay";
    const old = run("mugs-1", [
      step({ state: "failed", error: why }),
      step({ stage: "views", label: "Views", placement: "rented" }),
    ]);
    const { blocked } = home(
      input({
        assets: [asset("mug", old)],
        rentalsEnabled: false,
        madeAgain: { "mugs-1": { redone_by: ["mugs-2"] } },
      }),
    );
    assert.deepEqual(
      blocked.map(({ text }) => text),
      [
        "Concept images for 1 asset: failed, with nothing to run again: all it has left to run was made by mugs-2 (no clay)",
      ],
    );
  });

  test("a finished stage that waits on its QA or checks gate is blocked on a gate, never on you", () => {
    const stage = step({ stage: "views", label: "Views", state: "done" });
    const qa = step({ stage: "views", kind: "gate", gate: "qa", label: "QA review", state: "queued" });
    const checks = step({ stage: "views", kind: "gate", gate: "checks", label: "checks", state: "queued" });
    const blocked = (gate: Step) =>
      home(input({ assets: [asset("barrel", run("b1", [stage, gate]))] })).blocked.map(({ text, who }) => [text, who]);
    assert.deepEqual(blocked(qa), [["Views for 1 asset: waiting on a gate (QA review)", "the QA review"]]);
    assert.deepEqual(blocked(checks), [["Views for 1 asset: waiting on a gate (checks)", "the checks"]]);
  });

  test("a failed gate step is blocked as failed", () => {
    const gate = step({ kind: "gate", gate: "qa", label: "QA review", state: "failed", error: "bad sheet" });
    const { blocked } = home(input({ assets: [asset("barrel", run("b1", [gate]))] }));
    assert.deepEqual(
      blocked.map((item) => item.text),
      ["QA review for 1 asset: did not pass, and a new run does not repeat it (bad sheet)"],
    );
  });

  test("a step with a rental counts as rented", () => {
    const rental = {
      name: "pod",
      id: "p",
      gpu_type: "A40",
      gpu_count: 1,
      state: "running",
      cost: 0,
      forgotten: false,
      transfers: { files: 0, bytes: 0, retries: 0 },
    } as Step["rental"];
    const queued = step({ placement: "auto", rental });
    const { blocked } = home(input({ assets: [asset("barrel", run("b1", [queued]))], rentalsEnabled: false }));
    assert.equal(blocked.length, 1);
  });

  test("failed steps and refused batches are blocked as failed", () => {
    const failed = step({ state: "failed", error: "out of memory" });
    const { blocked } = home(
      input({
        assets: [asset("barrel", run("b1", [failed])), asset("crate", run("b2", [step({})], "refused", "no worker"))],
      }),
    );
    assert.deepEqual(
      blocked.map(({ text, who }) => [text, who]),
      [
        ["Concept images for 1 asset: failed, and the next run tries again (out of memory)", "the runner"],
        ["Batch for 1 asset: refused, and every run refuses it until it is fixed (no worker)", "the runner"],
      ],
    );
  });

  test("recent lists the latest 7 finished and failed jobs, newest first", () => {
    const done = (at: string) => step({ state: "done", ended_at: at });
    const many = Array.from({ length: 12 }, (_, i) =>
      asset(`asset-${i}`, run(`b${i}`, [done(`2026-01-01T10:${String(i).padStart(2, "0")}:00Z`)])),
    );
    const { recent } = home(input({ assets: many }));
    assert.equal(recent.length, 7);
    assert.equal(recent[0]?.since, "2026-01-01T10:11:00Z");
    assert.equal(recent[6]?.since, "2026-01-01T10:05:00Z");
    assert.equal(recent[0]?.text, "Concept images for 1 asset finished");
    assert.equal(recent[0]?.who, "the runner");
  });

  test("a failed job says it failed", () => {
    const { recent } = home(
      input({ assets: [asset("barrel", run("b1", [step({ state: "failed", ended_at: "2026-01-01T10:00:00Z" })]))] }),
    );
    assert.deepEqual(
      recent.map(({ text, who }) => [text, who]),
      [["Concept images for 1 asset failed", "the runner"]],
    );
  });

  test("the projects are passed through", () => {
    const several = [
      { id: "lantern", title: "Lantern" },
      { id: "meadow", title: "Meadow" },
    ];
    assert.deepEqual(home(input({ projects: several })).projects, several);
  });
});

const writeJson = (path: string, data: unknown) => writeFileSync(path, JSON.stringify(data));

describe("GET /api/home", () => {
  let root: string;
  let base: string;
  let server: ChildProcess;

  before(async () => {
    root = mkdtempSync(join(tmpdir(), "thurcast-home-"));
    mkdirSync(join(root, "store"));
    writeJson(join(root, "dashboard.json"), {
      projects: [
        { id: "lantern", name: "Lantern", store: join(root, "store") },
        { id: "meadow", name: "Meadow", store: join(root, "store") },
      ],
    });
    ({ server, base } = await startDashboard(["--config", join(root, "dashboard.json")]));
  });

  after(() => {
    server.kill();
    rmSync(root, { recursive: true, force: true });
  });

  test("answers with the projects and the four blocks of this project", async () => {
    const res = await fetch(`${base}/p/lantern/api/home`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, { text: string }[]>;
    assert.deepEqual(Object.keys(body), ["projects", "running", "waiting", "blocked", "recent"]);
    assert.deepEqual(body.projects, [
      { id: "lantern", title: "Lantern" },
      { id: "meadow", title: "Meadow" },
    ]);
    assert.deepEqual([body.running, body.waiting, body.blocked, body.recent], [[], [], [], []]);
  });

  test("the root, the old Start and the old Home land on Pipeline", async () => {
    for (const path of ["/", "/p/lantern/start", "/p/lantern/home"]) {
      const moved = await fetch(`${base}${path}`, { redirect: "manual" });
      assert.equal(moved.headers.get("location"), "/p/lantern/pipeline", path);
    }
    assert.equal((await fetch(`${base}/p/lantern/pipeline`)).status, 200);
  });
});
