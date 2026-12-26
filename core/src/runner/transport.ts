import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ReadableStream as NodeReadableStream } from "node:stream/web";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { ContractError } from "../contract.ts";
import { type Job, type JobResult, parseJobResult } from "../documents.ts";
import { readJson } from "../store.ts";
import { IN_PROCESS_STAGES } from "../stages/index.ts";
import { envVar } from "../compat.ts";
import { own, writeJsonAtomic } from "./files.ts";
import type { Batch, Worker } from "./schema.ts";

export const JOB_FILE = "job.json";
export const RESULT_FILE = "result.json";
const WORKER_PID_FILE = "worker.pid";
const WORKER_LOG_FILE = "worker.log";
const ERROR_TAIL_CHARACTERS = 500;
export const DEFAULT_POLL_MS = 1000;
const LEFT_WORKER_POLL_MS = 50;

const ZOMBIE = "Z";

export class JobFailure extends Error {}
export class JobOverdue extends JobFailure {}
export class MachineSilent extends JobFailure {}
export class WorkerToldToStop extends JobFailure {}

export type JobRun = {
  dir: string;
  job: Job;
  holdsGpu: boolean;
  workers: Batch["workers"];
  signal?: AbortSignal;
  longestSeconds?: number;
  sentOnlyHere?: boolean;
  cpuOnly?: boolean;
  answers?: Answers;
};

function startTimeOf(pid: number): string | undefined {
  try {
    const [state, ...rest] = (readFileSync(`/proc/${pid}/stat`, "utf8").split(") ").at(-1) ?? "").split(" ");
    return state === ZOMBIE ? undefined : rest[18];
  } catch {
    return undefined;
  }
}

function leftWorker(dir: string): number | undefined {
  const pidFile = join(dir, WORKER_PID_FILE);
  if (!existsSync(pidFile)) return undefined;
  const [pid, startTime] = readFileSync(pidFile, "utf8").split(" ");
  return startTime && startTimeOf(Number(pid)) === startTime ? Number(pid) : undefined;
}

export async function leftWorkerEnds(dir: string) {
  while (leftWorker(dir) !== undefined) await sleep(LEFT_WORKER_POLL_MS);
}

export async function stopLeftWorker(dir: string) {
  const pid = leftWorker(dir);
  try {
    if (pid !== undefined) process.kill(pid, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
  await leftWorkerEnds(dir);
}

function readResult(dir: string): JobResult | undefined {
  const path = join(dir, RESULT_FILE);
  return existsSync(path) ? parseJobResult(readJson(path), path) : undefined;
}

export function holdsAGoodResult(dir: string): boolean {
  try {
    return readResult(dir)?.status === "ok";
  } catch {
    return false;
  }
}

export function logTail(dir: string): string {
  const path = join(dir, WORKER_LOG_FILE);
  return existsSync(path) ? readFileSync(path, "utf8").trim().slice(-ERROR_TAIL_CHARACTERS) : "";
}

const WITHOUT_A_GPU = { CUDA_VISIBLE_DEVICES: "" };

export function spawnAndWait(
  argv: string[],
  { dir, signal, cpuOnly }: JobRun,
  settings: Record<string, string> = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    const log = openSync(join(dir, WORKER_LOG_FILE), "w");
    const [command = "", ...rest] = argv;
    const child = spawn(command, rest, {
      cwd: dir,
      stdio: ["ignore", log, log],
      ...(signal ? { signal } : {}),
      env: { ...process.env, ...(cpuOnly ? WITHOUT_A_GPU : {}), ...settings },
    });
    closeSync(log);
    child.on("error", (error) => reject(new JobFailure(`cannot start ${command}: ${error.message}`)));
    child.on("spawn", () =>
      writeFileSync(join(dir, WORKER_PID_FILE), `${child.pid} ${startTimeOf(child.pid ?? 0) ?? ""}`),
    );
    child.on("exit", (code, signal) => resolve(signal ? `signal ${signal}` : `exit code ${code}`));
  });
}

const TOLD_TO_STOP = ["SIGTERM", "SIGINT", "SIGHUP"].map((signal) => `signal ${signal}`);

async function runSubprocess(argv: string[], run: JobRun): Promise<JobResult> {
  const { dir } = run;
  const ending = await spawnAndWait([...argv, join(dir, JOB_FILE)], run);
  const result = readResult(dir);
  if (result) return result;
  const Failure = TOLD_TO_STOP.includes(ending) ? WorkerToldToStop : JobFailure;
  throw new Failure(`the worker ended with ${ending} and wrote no ${RESULT_FILE}: ${logTail(dir)}`);
}

type Answer = { status: number; body: string };

const REQUEST_ATTEMPTS = 5;
const REQUEST_RETRY_PAUSE_MS = 200;
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

const requestTimeoutMs = () => Number(envVar(process.env, "REQUEST_TIMEOUT_MS")) || DEFAULT_REQUEST_TIMEOUT_MS;

const withinMs = (limitMs: number, signal?: AbortSignal) =>
  AbortSignal.any([AbortSignal.timeout(Math.ceil(limitMs)), ...(signal ? [signal] : [])]);

const PROGRESS_FILE = "progress.json";
const NO_ANSWER = "no answer from the machine";
const SILENCES_SHOWN_PER_LIMIT = 3;

type Progress = {
  message: string;
  step?: number;
  total?: number;
  unit?: "inputs" | "outputs";
  last_sign_at?: string;
};

export type Answers = {
  say: (progress: Progress) => void;
  heard: () => void;
  allowLonger: (extraMs: number) => void;
  rest: () => void;
  keepLog: (log: string) => void;
  lastSeen: () => string;
  end: () => void;
};

const SAME_SIGN_WITHIN_MS = 1000;

const isSameSign = (one: string | undefined, other: string | undefined) =>
  one !== undefined && other !== undefined && Math.abs(Date.parse(one) - Date.parse(other)) < SAME_SIGN_WITHIN_MS;

export function followAnswers(dir: string, pollMs: number, masked: (text: string) => string): Answers {
  let doing: (Progress & { since: string }) | undefined;
  let heardAt = new Date();
  let isSilent = false;
  const show = () => {
    const shown = isSilent ? { ...doing, message: NO_ANSWER, silent_since: heardAt.toISOString() } : doing;
    try {
      writeJsonAtomic(join(dir, PROGRESS_FILE), shown);
    } catch {
      return;
    }
  };
  let silence: NodeJS.Timeout | undefined;
  const allowLonger = (extraMs: number) => {
    clearTimeout(silence);
    silence = setTimeout(
      () => {
        isSilent = true;
        show();
      },
      pollMs + requestTimeoutMs() / SILENCES_SHOWN_PER_LIMIT + extraMs,
    );
  };
  allowLonger(0);
  return {
    say(progress) {
      const message = masked(progress.message);
      const since = message === doing?.message ? doing.since : new Date().toISOString();
      const now = { ...progress, message, since };
      if (doing?.last_sign_at && isSameSign(doing.last_sign_at, now.last_sign_at))
        now.last_sign_at = doing.last_sign_at;
      if (isDeepStrictEqual(now, doing)) return;
      doing = now;
      show();
    },
    keepLog(log) {
      try {
        writeFileSync(join(dir, WORKER_LOG_FILE), masked(log));
      } catch {
        return;
      }
    },
    lastSeen() {
      if (!doing?.last_sign_at) return "";
      const { message, step, total, last_sign_at } = doing;
      const quiet = Math.round((Date.now() - Date.parse(last_sign_at)) / 1000);
      const far = total === undefined ? "" : `, ${step} of ${total}`;
      return `; it was ${message}${far}, with its last sign of life ${quiet} s before`;
    },
    heard() {
      heardAt = new Date();
      allowLonger(0);
      if (!isSilent) return;
      isSilent = false;
      show();
    },
    allowLonger,
    rest: () => clearTimeout(silence),
    end: () => clearTimeout(silence),
  };
}

export const WAITS_TO_COME_BACK = "made on the machine; its files wait for another transfer to end";
export const WORKS_ON_THE_JOB = "the machine has its inputs and works on the job";

const MESSAGE_OF_PHASE: Record<string, string> = {
  load: "preparing the model on the machine",
  compute: "drawing on the machine",
  io: "writing the files on the machine",
};

type Running = {
  phase?: unknown;
  step?: unknown;
  done?: unknown;
  of?: unknown;
  quiet_seconds?: unknown;
  log?: unknown;
};

function runningOf(body: string): Running {
  try {
    const running: unknown = JSON.parse(body);
    return typeof running === "object" && running !== null ? running : {};
  } catch {
    return {};
  }
}

function lastSignAt(quietSeconds: number): { last_sign_at?: string } {
  const at = new Date(Date.now() - quietSeconds * 1000);
  return Number.isNaN(at.getTime()) ? {} : { last_sign_at: at.toISOString() };
}

function progressOf({ phase, step, done, of, quiet_seconds }: Running): Progress {
  const doing = (typeof phase === "string" && own(MESSAGE_OF_PHASE, phase)) || WORKS_ON_THE_JOB;
  return {
    message: typeof step === "string" && step ? `${doing}: ${step}` : doing,
    ...(typeof done === "number" && typeof of === "number" ? { step: done, total: of } : {}),
    ...(typeof quiet_seconds === "number" ? lastSignAt(quiet_seconds) : {}),
  };
}

type Sending = Pick<JobRun, "signal" | "sentOnlyHere" | "answers">;

type Asked = {
  answers?: Answers | undefined;
  signal?: AbortSignal | undefined;
  init?: RequestInit;
  arrived?: () => Promise<boolean>;
};

async function answerOf(url: string, { signal, init, answers }: Asked): Promise<Answer> {
  const response = await fetch(url, { ...init, signal: withinMs(requestTimeoutMs(), signal) });
  const answer = { status: response.status, body: await response.text() };
  answers?.heard();
  return answer;
}

const isTimeout = (error: unknown) => error instanceof Error && error.name === "TimeoutError";

function causeOf(error: unknown): string {
  const cause = (error as Error).cause;
  return cause instanceof Error ? cause.message : (error as Error).message;
}

async function request(url: string, asked: Asked = {}): Promise<Answer> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      if (attempt > 1 && (await asked.arrived?.())) return { status: 202, body: "" };
      return await answerOf(url, asked);
    } catch (error) {
      const said = `cannot reach the worker at ${url}: ${causeOf(error)}`;
      if (asked.signal?.aborted) throw new JobFailure(said);
      if (attempt === REQUEST_ATTEMPTS) throw isTimeout(error) ? new MachineSilent(said) : new JobFailure(said);
    }
    await sleep(REQUEST_RETRY_PAUSE_MS * attempt);
  }
}

const jobsUrl = (url: string) => `${url.replace(/\/+$/, "")}/jobs`;

const tail = (text: string) => text.slice(-ERROR_TAIL_CHARACTERS);

type Followed = Pick<JobRun, "signal" | "longestSeconds" | "answers">;

async function pollHttp(
  url: string,
  pollMs: number,
  job: Job,
  unknownIsAnAnswer: boolean,
  { signal, longestSeconds = Number.POSITIVE_INFINITY, answers }: Followed = {},
): Promise<JobResult | undefined> {
  const overdueAt = Date.now() + longestSeconds * 1000;
  const resultUrl = `${jobsUrl(url)}/${job.job_key}`;
  for (;;) {
    if (signal?.aborted) throw new JobFailure(`the wait for ${resultUrl} was given up`);
    const polled = await request(resultUrl, { signal, answers });
    if (polled.status === 404 && unknownIsAnAnswer) return undefined;
    if (polled.status === 200) {
      try {
        return parseJobResult(JSON.parse(polled.body), resultUrl);
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        throw new JobFailure(`GET ${resultUrl} answered a body that is not JSON: ${tail(polled.body)}`);
      }
    }
    if (polled.status !== 202) throw new JobFailure(`GET ${resultUrl} answered ${polled.status}: ${tail(polled.body)}`);
    const running = runningOf(polled.body);
    answers?.say(progressOf(running));
    if (typeof running.log === "string" && running.log) answers?.keepLog(running.log);
    if (Date.now() >= overdueAt) throw new JobOverdue(`the job did not end within ${longestSeconds} s`);
    await sleep(pollMs, undefined, signal ? { signal } : {}).catch(() => undefined);
  }
}

async function hasAnyOf(url: string, jobs: Job[], { signal, sentOnlyHere, answers }: Sending = {}): Promise<boolean> {
  for (const job of jobs) {
    const { status } = await answerOf(`${jobsUrl(url)}/${job.job_key}`, { signal, answers });
    if (status === 202 || (status === 200 && sentOnlyHere)) return true;
  }
  return false;
}

const postJson = async (
  url: string,
  body: unknown,
  arrived: () => Promise<boolean>,
  { signal, answers }: Sending = {},
) => {
  const posted = await request(url, {
    signal,
    answers,
    arrived,
    init: { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
  });
  if (posted.status < 200 || posted.status > 299)
    throw new JobFailure(`POST ${url} answered ${posted.status}: ${tail(posted.body)}`);
};

const batchesUrl = (url: string) => `${url.replace(/\/+$/, "")}/batches`;

export async function resultOverHttp(
  url: string,
  pollMs: number,
  job: Job,
  followed: Followed = {},
): Promise<JobResult> {
  const result = await pollHttp(url, pollMs, job, false, followed);
  if (!result) throw new JobFailure(`GET ${jobsUrl(url)}/${job.job_key} gave no result`);
  return result;
}

function keepErrorAsLog(dir: string, error: unknown) {
  try {
    writeFileSync(join(dir, WORKER_LOG_FILE), error instanceof Error ? (error.stack ?? error.message) : String(error));
  } catch {
    return;
  }
}

async function runInProcess(name: string, run: JobRun): Promise<JobResult> {
  const stage = own(IN_PROCESS_STAGES, name);
  if (!stage) throw new JobFailure(`the core has no in-process stage ${name}`);
  const result = await stage(run).catch((error: unknown) => {
    keepErrorAsLog(run.dir, error);
    if (error instanceof JobFailure || error instanceof ContractError) throw error;
    throw new JobFailure(
      `the in-process stage ${name} failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  });
  return parseJobResult(result, `the result of the in-process stage ${name}`);
}

const OWN_PROCESSES_TIMEOUT_MS = 5000;

export async function gpuProcessesOf(worker: Worker): Promise<number[]> {
  if (worker.transport.kind !== "http") return [];
  try {
    const answered = await fetch(`${worker.transport.url.replace(/\/+$/, "")}/gpu`, {
      signal: AbortSignal.timeout(OWN_PROCESSES_TIMEOUT_MS),
    });
    const body: unknown = answered.ok ? await answered.json() : {};
    const pids: unknown = typeof body === "object" && body !== null ? (body as { pids?: unknown }).pids : undefined;
    return Array.isArray(pids) ? pids.filter((pid): pid is number => Number.isInteger(pid)) : [];
  } catch {
    return [];
  }
}

export const jobsSentTogether = (worker: Worker): number =>
  worker.transport.kind === "http" ? (worker.transport.batch ?? 1) : 1;

export async function sendTogether(url: string, jobs: Job[]): Promise<void> {
  await postJson(batchesUrl(url), { jobs }, () => hasAnyOf(url, jobs));
}

export const sendToMachine = (url: string, run: JobRun): Promise<void> =>
  postJson(jobsUrl(url), run.job, () => hasAnyOf(url, [run.job], run), run);

const FORGET_TIMEOUT_MS = 5000;

export async function forgetOnMachine(url: string, jobKey: string): Promise<void> {
  await fetch(`${jobsUrl(url)}/${jobKey}`, {
    method: "DELETE",
    signal: AbortSignal.timeout(FORGET_TIMEOUT_MS),
  }).catch(() => undefined);
}

export function runOnWorker(worker: Worker, run: JobRun, alreadySent = false): Promise<JobResult> {
  const { transport } = worker;
  if (transport.kind === "in-process") return runInProcess(transport.stage, run);
  if (transport.kind === "subprocess") return runSubprocess(transport.argv, run);
  const sent = alreadySent ? Promise.resolve() : sendToMachine(transport.url, run);
  return sent.then(() => resultOverHttp(transport.url, transport.poll_ms ?? DEFAULT_POLL_MS, run.job, run));
}

export const TRANSFER_ATTEMPTS = 3;
export type Transferred = { files: number; bytes: number; retries: number; seconds: number };

type Moved = { sha256: string; bytes: number } | { problem: string };
type Broken = { broken: string; isSilent: boolean };

function hashing(onChunk: () => void): {
  hash: ReturnType<typeof createHash>;
  counted: { bytes: number };
  through: Transform;
} {
  const hash = createHash("sha256");
  const counted = { bytes: 0 };
  const through = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      onChunk();
      hash.update(chunk);
      counted.bytes += chunk.length;
      done(null, chunk);
    },
  });
  return { hash, counted, through };
}

const encodedPath = (file: string) => file.split("/").map(encodeURIComponent).join("/");

const isOfThisComputersDisk = (error: unknown): error is NodeJS.ErrnoException =>
  error instanceof Error && "syscall" in error;

async function whileBytesMove<Result>(
  { signal, answers }: JobRun,
  transfer: (signal: AbortSignal, moved: () => void, allowLonger: (extraMs: number) => void) => Promise<Result>,
): Promise<Result | Broken | { problem: string }> {
  const limitMs = requestTimeoutMs();
  const silent = new AbortController();
  let silence: NodeJS.Timeout | undefined;
  let isOver = false;
  const allow = (ms: number) => {
    clearTimeout(silence);
    silence = setTimeout(() => silent.abort(new Error(`no answer for ${Math.round(ms) / 1000} s`)), ms);
  };
  const moved = () => {
    if (isOver) return;
    allow(limitMs);
    answers?.heard();
  };
  const allowLonger = (extraMs: number) => {
    if (isOver) return;
    allow(limitMs + extraMs);
    answers?.allowLonger(extraMs);
  };
  allow(limitMs);
  try {
    return await transfer(AbortSignal.any([silent.signal, ...(signal ? [signal] : [])]), moved, allowLonger);
  } catch (error) {
    if (isOfThisComputersDisk(error)) throw new JobFailure(`a transfer stopped on this computer: ${error.message}`);
    if (error instanceof SyntaxError) return { problem: `the worker's answer is not JSON: ${error.message}` };
    const isSilent = silent.signal.aborted;
    return { broken: isSilent ? (silent.signal.reason as Error).message : causeOf(error), isSilent };
  } finally {
    isOver = true;
    clearTimeout(silence);
  }
}

const fetchOutput = (url: string, run: JobRun, file: string, part: string) =>
  whileBytesMove<Moved>(run, async (signal, moved) => {
    const response = await fetch(`${jobsUrl(url)}/${run.job.job_key}/outputs/${encodedPath(file)}`, { signal });
    moved();
    if (!response.ok || !response.body) return { problem: `the worker answered ${response.status}` };
    const { hash, counted, through } = hashing(moved);
    await pipeline(Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>), through, createWriteStream(part));
    return { sha256: hash.digest("hex"), bytes: counted.bytes };
  });

const UPLOAD_CHUNK_BYTES = 65_536;
const LARGEST_SOCKET_BUFFER_BYTES = 4 * 1024 * 1024;
const SLOWEST_UPLOAD_BYTES_PER_MS = 50;

const timeToDrain = (bytes: number) => Math.min(bytes, LARGEST_SOCKET_BUFFER_BYTES) / SLOWEST_UPLOAD_BYTES_PER_MS;

async function* chunksOf(bytes: Buffer, moved: () => void, allowLonger: (extraMs: number) => void) {
  for (let at = 0; at < bytes.length; at += UPLOAD_CHUNK_BYTES) {
    if (at > LARGEST_SOCKET_BUFFER_BYTES) moved();
    if (at + UPLOAD_CHUNK_BYTES >= bytes.length) allowLonger(timeToDrain(bytes.length));
    yield bytes.subarray(at, at + UPLOAD_CHUNK_BYTES);
  }
}

const sendInput = (url: string, run: JobRun, name: string, from: string) =>
  whileBytesMove<Moved>(run, async (signal, moved, allowLonger) => {
    const bytes = readFileSync(from);
    const streamed: RequestInit & { duplex: "half" } = {
      method: "PUT",
      headers: { "content-type": "application/octet-stream", "content-length": String(bytes.length) },
      body: NodeReadableStream.from(chunksOf(bytes, moved, allowLonger)) as RequestInit["body"] & object,
      duplex: "half",
      signal,
    };
    const response = await fetch(`${jobsUrl(url)}/${run.job.job_key}/inputs/${encodedPath(name)}`, streamed);
    moved();
    const answered = await response.text();
    if (!response.ok) return { problem: `the worker answered ${response.status}: ${tail(answered)}` };
    const kept = JSON.parse(answered) as { sha256?: unknown; bytes?: unknown };
    if (typeof kept.sha256 !== "string" || typeof kept.bytes !== "number")
      return { problem: `the worker answered a body with no sha256 and bytes: ${tail(answered)}` };
    return { sha256: kept.sha256, bytes: kept.bytes };
  });

type Transfer = {
  doing: string;
  sha256: string;
  attempt: () => Promise<Moved | Broken>;
  notWhole: (problem: string) => string;
};

async function transferWhole(
  { doing, sha256, attempt, notWhole }: Transfer,
  { signal }: JobRun,
  retryPauseMs: number,
  transferred: Transferred,
): Promise<void> {
  let hasStalled = false;
  for (let tries = 1; ; tries += 1) {
    const moved = await attempt();
    hasStalled ||= "broken" in moved && moved.isSilent;
    if (signal?.aborted) throw new JobFailure(`${doing} was given up`);
    if ("sha256" in moved && moved.sha256 === sha256) {
      transferred.files += 1;
      transferred.bytes += moved.bytes;
      return;
    }
    if (tries === TRANSFER_ATTEMPTS) {
      if ("broken" in moved)
        throw new (hasStalled ? MachineSilent : JobFailure)(`${doing} stopped ${tries} times: ${moved.broken}`);
      throw new JobFailure(notWhole("problem" in moved ? moved.problem : `it arrived as ${moved.sha256}`));
    }
    transferred.retries += 1;
    await sleep(retryPauseMs * tries, undefined, signal ? { signal } : {}).catch(() => undefined);
  }
}

export async function transferOutputs(
  url: string,
  run: JobRun,
  result: JobResult,
  retryPauseMs: number,
  transferred: Transferred,
): Promise<void> {
  if (result.status !== "ok") return;
  const outputs = Object.entries(result.outputs);
  for (const [index, [file, sha256]] of outputs.entries()) {
    const doing = `bringing ${file} back from the machine`;
    run.answers?.say({ step: index, total: outputs.length, unit: "outputs", message: doing });
    const target = join(run.dir, run.job.output_dir, file);
    const part = `${target}.part`;
    mkdirSync(dirname(target), { recursive: true });
    const transfer: Transfer = {
      doing,
      sha256,
      attempt: () => fetchOutput(url, run, file, part),
      notWhole: (problem) =>
        `the output ${file} did not come back whole from the machine after ${TRANSFER_ATTEMPTS} transfers: ${problem}`,
    };
    try {
      await transferWhole(transfer, run, retryPauseMs, transferred);
      renameSync(part, target);
    } finally {
      rmSync(part, { force: true });
    }
  }
}

export async function transferInputs(
  url: string,
  run: JobRun,
  retryPauseMs: number,
  transferred: Transferred,
): Promise<void> {
  const inputs = Object.entries(run.job.inputs);
  for (const [index, [name, { path, sha256 }]] of inputs.entries()) {
    const doing = `sending ${name} to the machine`;
    run.answers?.say({ step: index, total: inputs.length, unit: "inputs", message: doing });
    const transfer: Transfer = {
      doing,
      sha256,
      attempt: () => sendInput(url, run, name, join(run.dir, path)),
      notWhole: (problem) =>
        `the input ${name} did not reach the machine whole after ${TRANSFER_ATTEMPTS} transfers: ${problem}`,
    };
    await transferWhole(transfer, run, retryPauseMs, transferred);
  }
}

export async function resultOfAnEarlierRun(worker: Worker, run: JobRun): Promise<JobResult | undefined> {
  const { transport } = worker;
  if (transport.kind === "http") {
    const known = await pollHttp(transport.url, transport.poll_ms ?? DEFAULT_POLL_MS, run.job, true);
    return known?.status === "ok" ? known : undefined;
  }
  if (transport.kind === "in-process") return undefined;
  await leftWorkerEnds(run.dir);
  return readResult(run.dir);
}
