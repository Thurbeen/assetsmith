import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

type FakeJob = {
  job_key: string;
  asset: string;
  stage: string;
  round: string;
  inputs: Record<string, { path: string; sha256: string }>;
  params: {
    sleep_ms?: number;
    hold_until_file?: string;
    fail?: string;
    fail_redo?: string;
    fail_in_round?: string;
    crash?: boolean;
    files?: string[];
    draws_from?: string[];
    copies?: Record<string, string>;
    redo_comments?: string[];
    half_result?: boolean;
    wrong_hash?: boolean;
    rewrite_round?: string;
    progress?: Record<string, unknown>;
    metrics?: Record<string, unknown>;
    model_revision?: string;
    device?: { name: string; memory_mib: number };
  };
  output_dir: string;
};

const [log, jobPath] = process.argv.slice(2);
if (!log || !jobPath) throw new Error("usage: fake-worker.ts LOG JOB");
const dir = dirname(jobPath);
const job = JSON.parse(readFileSync(jobPath, "utf8")) as FakeJob;
const note = (event: string) =>
  appendFileSync(
    log,
    `${JSON.stringify({ event, job_key: job.job_key, asset: job.asset, stage: job.stage, at: Date.now(), pid: process.pid })}\n`,
  );

note("start");
console.error(`fake worker: ${job.stage} of ${job.asset}`);
if (job.params.progress) {
  const samples = Array.isArray(job.params.progress.samples) ? job.params.progress.samples.map(String) : [];
  for (const sample of samples) {
    mkdirSync(dirname(join(dir, sample)), { recursive: true });
    writeFileSync(join(dir, sample), `checkpoint sample ${sample}`);
  }
  writeFileSync(join(dir, "progress.json"), JSON.stringify(job.params.progress));
}
await sleep(job.params.sleep_ms ?? 0);
while (job.params.hold_until_file && !existsSync(job.params.hold_until_file)) await sleep(20);
if (job.params.crash) process.exit(3);

const failure =
  job.params.fail ??
  (job.params.redo_comments?.length ? job.params.fail_redo : undefined) ??
  (job.params.fail_in_round === job.round ? `no luck in ${job.round}` : undefined);
const outputs: Record<string, string> = {};
if (!failure) {
  const inputs = Object.entries(job.inputs).map(
    ([name, input]) => `${name}=${readFileSync(join(dir, input.path), "utf8")}`,
  );
  const params: Record<string, unknown> = job.params;
  const drawnFrom = (job.params.draws_from ?? []).map((key) => ` ${key} ${JSON.stringify(params[key])}`).join("");
  for (const file of job.params.files ?? [job.stage]) {
    const bytes = `${file} of ${job.asset} from [${inputs.join("|")}] redo [${(job.params.redo_comments ?? []).join("|")}]${drawnFrom}`;
    mkdirSync(join(dir, job.output_dir), { recursive: true });
    const name = file.includes(".") ? file : `${file}.txt`;
    writeFileSync(join(dir, job.output_dir, name), bytes);
    outputs[name] = createHash("sha256").update(bytes).digest("hex");
  }
  for (const [name, source] of Object.entries(job.params.copies ?? {})) {
    copyFileSync(source, join(dir, job.output_dir, name));
    outputs[name] = createHash("sha256").update(readFileSync(source)).digest("hex");
  }
}
if (job.params.half_result) {
  writeFileSync(join(dir, "result.json"), '{"version": 2, "job');
  process.exit(0);
}
if (job.params.rewrite_round) writeFileSync(jobPath, JSON.stringify({ ...job, round: job.params.rewrite_round }));
if (job.params.wrong_hash) for (const file of Object.keys(outputs)) outputs[file] = "0".repeat(64);
const result = {
  version: 2,
  job_key: job.job_key,
  status: failure ? "failed" : "ok",
  outputs,
  metrics: { slept_ms: job.params.sleep_ms ?? 0, ...job.params.metrics },
  model_revision: job.params.model_revision ?? null,
  tool_versions: { fake: "1.0.0" },
  ...(job.params.device ? { device: job.params.device } : {}),
  ...(failure ? { error: failure } : {}),
};
writeFileSync(join(dir, "result.json.tmp"), JSON.stringify(result));
renameSync(join(dir, "result.json.tmp"), join(dir, "result.json"));
note("end");
