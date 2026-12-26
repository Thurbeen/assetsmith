import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { RunReport } from "../../src/runner/runner.ts";
import {
  addBatch,
  batch,
  cli,
  cliJson,
  cliStart,
  fakeWorker,
  makeWorld,
  readManifestJson,
  stage,
  started,
  tempDir,
  until,
  workerNotes,
  type World,
} from "./support.ts";

const jobsDir = (world: World) => join(world.store, "_pipeline", "jobs");

const releaseFile = () => join(tempDir("release"), "go");

async function killDuringFirstJob(world: World, heldUntil: string) {
  const before = started(world).length;
  const runner = cliStart(world, "run");
  await until(() => started(world).length === before + 1, "the job to start");
  runner.child.kill("SIGKILL");
  await runner.exited;
  writeFileSync(heldUntil, "");
}

const ended = (world: World) => workerNotes(world).filter((note) => note.event === "end").length;

test("a GPU job whose runner was killed is not started again while its worker still holds the card", async () => {
  const world = makeWorld();
  const held = releaseFile();
  addBatch(
    world,
    batch(world, "b1", ["anvil"], [stage("shape", { params: { hold_until_file: held } })], {
      workers: { fake: fakeWorker(world, 6000) },
    }),
  );
  await killDuringFirstJob(world, held);
  writeFileSync(world.gpuUsers, `${workerNotes(world)[0]?.pid}, node, 5000\n`);

  const run = cliJson<RunReport>(world, "run");

  assert.equal(run.code, 0, run.stderr);
  assert.deepEqual(started(world), ["anvil/shape"]);
  assert.equal(readManifestJson(world, "anvil").rounds.r1?.stages.shape?.state, "checked");
});

test("a job resumed after a kill lands in a free round and leaves a round produced meanwhile as it was", async () => {
  const world = makeWorld();
  const held = releaseFile();
  const gpu = { ...fakeWorker(world, 6000), tool: { name: "fake-gpu", version: "1.0.0" } };
  writeFileSync(world.gpuUsers, "4242, python3, 3000\n");
  addBatch(world, batch(world, "a-gpu", ["anvil"], [stage("concept")], { workers: { fake: gpu } }));
  addBatch(
    world,
    batch(world, "b-cpu", ["anvil"], [stage("concept", { params: { files: ["wide"], hold_until_file: held } })]),
  );
  await killDuringFirstJob(world, held);
  await until(() => ended(world) === 1, "the worker to end");
  writeFileSync(world.gpuUsers, "");

  const run = cliJson<RunReport>(world, "run");

  assert.equal(run.code, 0, run.stderr);
  assert.deepEqual(started(world), ["anvil/concept", "anvil/concept"]);
  const rounds = readManifestJson(world, "anvil").rounds;
  assert.deepEqual(Object.keys(rounds.r1?.stages.concept?.outputs ?? {}), ["concept/r1/concept.txt"]);
  assert.deepEqual(Object.keys(rounds["r1-2"]?.stages.concept?.outputs ?? {}), ["concept/r1-2/wide.txt"]);
  assert.equal(
    readFileSync(join(world.store, "anvil", "concept", "r1", "concept.txt"), "utf8").startsWith("concept of anvil"),
    true,
  );
  assert.equal(cli(world, "verify").code, 0);
});

test("a job whose killed runner left no result is not made again after another batch made it in its round", async () => {
  const world = makeWorld();
  const held = releaseFile();
  const waits = stage("concept", { params: { files: ["wide"], hold_until_file: held } });
  addBatch(world, batch(world, "old", ["anvil"], [waits]));
  await killDuringFirstJob(world, held);
  await until(() => ended(world) === 1, "the worker to end");
  for (const key of readdirSync(jobsDir(world))) rmSync(join(jobsDir(world), key, "result.json"));
  addBatch(world, batch(world, "newer", ["anvil"], [stage("concept")]));
  cli(world, "run", "--batch", "newer");
  const before = started(world).length;

  const refused = cli(world, "run", "--batch", "old");

  assert.match(refused.stderr, /all it has left to run was made by newer/);
  assert.equal(started(world).length, before);
});

test("a job file a worker rewrote is not trusted: nothing is written outside the asset's round", async () => {
  const world = makeWorld();
  const held = releaseFile();
  addBatch(
    world,
    batch(
      world,
      "b1",
      ["anvil"],
      [stage("concept", { params: { rewrite_round: "../../../escaped", hold_until_file: held } })],
    ),
  );
  await killDuringFirstJob(world, held);
  await until(() => ended(world) === 1, "the worker to end");

  cli(world, "run");

  assert.equal(existsSync(join(world.store, "..", "escaped")), false);
  assert.equal(readManifestJson(world, "anvil").rounds.r1?.stages.concept?.state, "checked");
});

test("a result left by a killed runner is taken even when the recorded worker pid now belongs to another process", async () => {
  const world = makeWorld();
  const held = releaseFile();
  addBatch(world, batch(world, "b1", ["anvil"], [stage("concept", { params: { hold_until_file: held } })]));
  await killDuringFirstJob(world, held);
  await until(() => ended(world) === 1, "the worker to end");
  const [key = ""] = readdirSync(jobsDir(world));
  writeFileSync(join(jobsDir(world), key, "worker.pid"), `${process.pid} 1`);

  const run = cliJson<RunReport>(world, "run");

  assert.equal(run.code, 0, run.stderr);
  assert.deepEqual(started(world), ["anvil/concept"]);
});

test("running one batch leaves the job of another batch that a killed runner left", async () => {
  const world = makeWorld();
  const held = releaseFile();
  addBatch(world, batch(world, "b1", ["anvil"], [stage("concept", { params: { hold_until_file: held } })]));
  await killDuringFirstJob(world, held);
  await until(() => ended(world) === 1, "the worker to end");
  addBatch(world, batch(world, "b2", ["barrel"], [stage("concept")]));

  cli(world, "run", "--batch", "b2");
  cli(world, "run");

  assert.deepEqual(started(world), ["anvil/concept", "barrel/concept"]);
});

test("a retried job publishes events under keys of their own", async () => {
  const world = makeWorld();
  addBatch(world, batch(world, "b1", ["anvil"], [stage("concept", { params: { crash: true } })]));
  cli(world, "run");
  cli(world, "run");
  const keys = readFileSync(world.fleetLog, "utf8")
    .trim()
    .split("\n")
    .map((line) => line.split("\t")[9]);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(keys.length, 8);
});
