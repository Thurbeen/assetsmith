import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test, type TestContext } from "node:test";
import {
  creations,
  enabled,
  instanceRecords,
  PRICE_PER_HOUR,
  type Provider,
  RTX_4090,
  type RentalSettings,
  rentalWorld,
  rentedBatch,
  startProvider,
  writeSettings,
} from "../../core/test/rental/support.ts";
import { batch, CLI as CORE, cli, stage, started, type World } from "../../core/test/runner/support.ts";
import { addToQueue } from "../../core/src/runner/queue.ts";
import { startDashboard } from "./dashboard-server.ts";
import type { Status } from "../src/status.ts";

const LAUNCHER = join(import.meta.dirname, "..", "src", "launch.mjs");
const SECRET = "secret-for-made-again-tests";
const LISTED = 4;
const WRONG_USAGE = 2;
const RENTED = "lantern-old";
const RENTED_LATER = "lantern-new";
const LOCAL = "anvil-old";
const LOCAL_LATER = "anvil-new";

type Side = { world: World; provider: Provider; config: string; settings: RentalSettings };
type LeftOut = { batch: string; by: string[]; reason: string };
type Listed = { ready: { batch: string }[]; made_again: LeftOut[] };
type Ran = { ran: number; made_again: LeftOut[]; left: { batch: string }[] };
type Planned = {
  made_again: LeftOut[];
  projected_cost: number;
  would_refuse: string | null;
  rentals: { batch: string }[];
};
type Done = { code: number | null; stdout: string; stderr: string };

const typed = (world: World, argv: string[]): Done => {
  const done = spawnSync(process.execPath, argv, { env: world.env, encoding: "utf8", timeout: 120_000 });
  return { code: done.status, stdout: done.stdout, stderr: done.stderr };
};

const COMMAND_LINES = [
  {
    name: "thurcast batch run",
    run: ({ world, config }: Side, ...more: string[]) =>
      typed(world, [LAUNCHER, "batch", "run", ...more, "--config", config, "--store", world.store]),
    named: (name: string) => [name],
    asText: ["--text"],
  },
  {
    name: "run of the core command line",
    run: ({ world }: Side, ...more: string[]) => typed(world, [CORE, "run", ...more, "--store", world.store]),
    named: (name: string) => ["--batch", name],
    asText: [],
  },
];

const parsed = <Report>({ stdout, stderr }: Done): Report => {
  try {
    return JSON.parse(stdout) as Report;
  } catch {
    throw new Error(`not JSON: ${stdout}\n${stderr}`);
  }
};

async function twoFailuresMadeAgain(t: TestContext): Promise<Side> {
  const world = rentalWorld();
  const provider = await startProvider(t);
  const settings = enabled(provider, { prices: { [RTX_4090]: PRICE_PER_HOUR } });
  writeSettings(world, settings);
  const root = join(world.store, "..");
  world.env["XDG_STATE_HOME"] = join(root, "state");
  writeFileSync(join(root, "secret"), SECRET);
  const config = join(root, "dashboard.json");
  const fleet = { command: [join(root, "bin", "fleet")], access: { secret_file: join(root, "secret") } };
  writeFileSync(config, JSON.stringify({ title: "Fixture", fleet }));
  const local = (name: string, params: object) =>
    batch(world, name, ["anvil"], [stage("concept", { params: { ...params } })], { round: name });
  const queue = [
    rentedBatch(RENTED, ["lantern"], { fail: "no clay" }, { round: RENTED }),
    rentedBatch(RENTED_LATER, ["lantern"], {}, { round: RENTED_LATER }),
    local(LOCAL, { fail: "no iron" }),
    local(LOCAL_LATER, {}),
  ];
  for (const each of queue) {
    addToQueue(world.store, each);
    cli(world, "run", "--batch", each.name);
  }
  assert.equal(await machinesAsked(provider), 2);
  assert.equal(jobsStarted(world), 2);
  return { world, provider, config, settings };
}

const machinesAsked = async (provider: Provider) => creations(await provider.state()).length;
const jobsStarted = (world: World) => started(world).length;
const pairsOf = (left: LeftOut[]) => left.map(({ batch: name, by }) => [name, by]).sort();
const BOTH = [
  [LOCAL, [LOCAL_LATER]],
  [RENTED, [RENTED_LATER]],
];

for (const { name, run, named, asText } of COMMAND_LINES) {
  describe(`${name}, with batches whose work a later batch made`, () => {
    let at: Side;
    const atTheEnd: (() => void)[] = [];
    before(async () => {
      at = await twoFailuresMadeAgain({ after: (end: () => void) => atTheEnd.push(end) } as unknown as TestContext);
    });
    after(() => {
      for (const end of atTheEnd) end();
    });

    test("starts neither with --all, and names the later batch of each", async () => {
      const done = run(at, "--all", "--json");

      assert.equal(jobsStarted(at.world), 2, "the local job is not made a second time");
      assert.equal(await machinesAsked(at.provider), 2);
      const report = parsed<Ran>(done);
      assert.equal(done.code, 0, done.stdout);
      assert.deepEqual(pairsOf(report.made_again), BOTH);
      assert.deepEqual(report.left, [], "it is not offered by its name");
      const text = run(at, "--all", ...asText).stdout;
      assert.match(text, /left out .*lantern-old.*made by lantern-new/);
      assert.match(text, /left out .*anvil-old.*made by anvil-new/);
    });

    test("refuses each by its name before a machine or a job, and says which batch made it", async () => {
      for (const [old, later] of [
        [RENTED, RENTED_LATER],
        [LOCAL, LOCAL_LATER],
      ] as const) {
        const done = run(at, ...named(old));
        assert.equal(await machinesAsked(at.provider), 2, "no machine is rented a second time");
        assert.equal(jobsStarted(at.world), 2);
        assert.equal(done.code, 1, done.stdout);
        assert.match(done.stderr, new RegExp(`${old}.*made by ${later}.*--again`));
      }
    });

    test("starts each by its name with --again", async (t) => {
      const at = await twoFailuresMadeAgain(t);
      run(at, ...named(RENTED), "--again");
      assert.equal(await machinesAsked(at.provider), 3);
      run(at, ...named(LOCAL), "--again");
      assert.equal(jobsStarted(at.world), 3);
    });

    test("--again without the name of a batch is wrong usage and starts nothing", async () => {
      for (const more of [["--all"], []]) assert.equal(run(at, "--again", ...more).code, WRONG_USAGE);
      assert.equal(await machinesAsked(at.provider), 2);
      assert.equal(jobsStarted(at.world), 2);
    });

    test("--again passes no agent cap, ceiling or hold", async (t) => {
      const at = await twoFailuresMadeAgain(t);
      for (const limit of [{ agentCap: 0 }, { ceiling: 0.01 }]) {
        writeSettings(at.world, { ...at.settings, ...limit });
        run(at, ...named(RENTED), "--again");
        assert.equal(await machinesAsked(at.provider), 2, JSON.stringify(limit));
      }
      writeSettings(at.world, at.settings);
      assert.equal(cli(at.world, "stop", "--batch", RENTED, "--reason", "a person releases it").code, 0);
      run(at, ...named(RENTED), "--again");
      assert.equal(await machinesAsked(at.provider), 2);
    });

    test("without a name lists neither as ready, and names the later batch of each", async () => {
      const done = run(at, "--json");
      assert.equal(done.code, LISTED);
      const listed = parsed<Listed>(done);
      assert.deepEqual(listed.ready, []);
      assert.deepEqual(pairsOf(listed.made_again), BOTH);
      assert.match(run(at, ...asText).stdout, /left out .*lantern-old.*made by lantern-new/);
    });

    test("the dry run of its name says that a run refuses it, and with --again what is paid once more", async () => {
      const without = parsed<Planned>(run(at, ...named(RENTED), "--dry-run", "--json"));
      assert.match(without.would_refuse ?? "", /made by lantern-new.*--again/);

      const once = parsed<Planned>(run(at, ...named(RENTED), "--dry-run", "--again", "--json"));
      assert.equal(once.would_refuse, null);
      assert.deepEqual(pairsOf(once.made_again), [[RENTED, [RENTED_LATER]]]);
      assert.ok(once.projected_cost > 0);
      const refused = run(at, ...named(RENTED), "--dry-run", ...asText).stdout;
      assert.equal(refused.match(/made by lantern-new/g)?.length, 1, refused);
      const text = run(at, ...named(RENTED), "--dry-run", "--again", ...asText).stdout;
      assert.match(text, /lantern-old.*made by lantern-new.*about \$0\.\d+ would be paid once more/);
      const local = run(at, ...named(LOCAL), "--dry-run", "--again", ...asText).stdout;
      assert.match(local, /anvil-old.*made by anvil-new.*made once more/);

      for (const which of [["--all"], []]) {
        const every = parsed<Planned>(run(at, "--dry-run", ...which, "--json"));
        assert.deepEqual(every.rentals, [], which.join());
        assert.ok(every.made_again.some(({ batch: left }) => left === LOCAL));
      }
      assert.equal(instanceRecords(at.world).length, 2);
    });
  });
}

test("work made on a rented machine stays made once rentals are off, in the runs and in status", async (t) => {
  const at = await twoFailuresMadeAgain(t);
  const { world } = at;
  const same = (name: string) => ({ round: name });
  addToQueue(
    world.store,
    batch(world, "cup-old", ["cup"], [stage("shape", { params: { fail: "no clay" } })], same("cup-old")),
  );
  addToQueue(world.store, rentedBatch("cup-new", ["cup"], {}, same("cup-new")));
  for (const name of ["cup-old", "cup-new"]) cli(world, "run", "--batch", name);
  const before = jobsStarted(world);
  writeSettings(world, { ...at.settings, enabled: false });

  const report = parsed<Ran>(typed(world, [CORE, "run", "--all", "--json", "--store", world.store]));

  assert.equal(jobsStarted(world), before);
  assert.deepEqual(pairsOf(report.made_again), [...BOTH, ["cup-old", ["cup-new"]]].sort());
  const status = typed(world, [LAUNCHER, "status", "--text", "--config", at.config, "--store", world.store]).stdout;
  assert.doesNotMatch(status, /batch run (cup|anvil|lantern)-old/);
});

test("the page refuses the same start by its name with the same reason, --again included", async (t) => {
  const at = await twoFailuresMadeAgain(t);
  const { server, base } = await startDashboard(["--config", at.config, "--store", at.world.store], {
    env: at.world.env,
  });
  t.after(() => server.kill());
  const post = (route: string, body: object) =>
    fetch(`${base}/api/${route}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Thurcast-Fleet": "1",
        "X-Thurcast-Secret": SECRET,
        Origin: base,
      },
      body: JSON.stringify(body),
    });
  const start = (body: object) => post("runs/start", body);
  for (const more of [{}, { again: true }]) {
    const answer = await start({ batch: RENTED, ...more });
    assert.equal(answer.status, 409);
    assert.match(((await answer.json()) as { error: string }).error, /made by lantern-new/);
  }
  const plan = (await (await start({ dry_run: true })).json()) as { by_name: object[]; problems: string[] };
  assert.deepEqual(plan.by_name, []);
  assert.match(plan.problems.join("\n"), /anvil-old.*made by anvil-new/);
  assert.equal((await start({})).status, 409, "nothing else can start");
  const home = await (await fetch(`${base}/api/home`)).text();
  assert.match(home, /made by lantern-new/);
  assert.doesNotMatch(home, /tries again/);
  assert.equal(cli(at.world, "stop", "--batch", RENTED, "--reason", "not now").code, 0);
  const held = (await (await start({ dry_run: true })).json()) as { onHold: object[] };
  assert.deepEqual(held.onHold, [], "the dialog offers no release of it");
  assert.equal((await post("batches/resume", { batch: RENTED })).status, 200);
  assert.equal((await start({ batch: RENTED })).status, 409, "a release does not make it startable");
  assert.equal(await machinesAsked(at.provider), 2);
  assert.equal(jobsStarted(at.world), 2);
});

test("status gives no command for a batch whose work a later batch made under another step name", async (t) => {
  const at = await twoFailuresMadeAgain(t);
  const { world } = at;
  const shared = { files: ["a.glb"], fail_in_round: "cup-old" };
  const cup = (name: string, step: string) =>
    addToQueue(world.store, batch(world, name, ["cup"], [stage(step, { params: shared })], { round: name }));
  addToQueue(
    world.store,
    batch(world, "bowls", ["bowl"], [stage("sculpt", { params: { files: ["b.glb"] } })], { round: "bowls" }),
  );
  cup("cup-old", "sculpt");
  cup("cup-new", "mesh");
  for (const name of ["bowls", "cup-old", "cup-new"]) cli(world, "run", "--batch", name);

  const statusOf = (...more: string[]) =>
    typed(world, [LAUNCHER, "status", ...more, "--config", at.config, "--store", world.store]);
  const status = parsed<Status>(statusOf("--json"));

  const failed = status.failed.find(({ batch: name }) => name === "cup-old");
  assert.deepEqual(failed?.redone_by, ["cup-new"]);
  assert.equal(failed?.next, undefined);
  const standing = status.batches.find(({ name }) => name === "cup-old");
  assert.deepEqual(standing?.redone_by, ["cup-new"]);
  assert.equal(standing?.next, undefined);
  const text = statusOf("--text").stdout;
  assert.match(text, /made by cup-new/);
  assert.doesNotMatch(text, /batch run cup-old/);
});
