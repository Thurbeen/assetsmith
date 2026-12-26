import { applyReviews, entryProblems, loadManifests, planBatch, readReviews, type StagePlan } from "./plan.ts";
import { type RecordedEvent, ranByAnotherBatch, readEvents } from "./journal.ts";
import { readQueue } from "./queue.ts";
import type { BatchState, QueueEntry } from "./schema.ts";
import { batchTitles } from "./titles.ts";
import { runnerSeenSince, type WhatIsAlive, whyCutShort } from "./cut-short.ts";
import { rentalsReport } from "../rentals-report.ts";
import { startOf } from "../standing.ts";
import { type LeftOut, leftOutOf, workMadeAgain } from "../made-again.ts";

export type StageStatus = {
  stage: string;
  state: string;
  round?: string;
  job_key?: string;
  error?: string;
  waiting?: string;
  note?: string;
};

export type StatusReport = {
  store: string;
  batches: {
    name: string;
    title: string;
    state: BatchState;
    refusal?: string;
    stop?: QueueEntry["stop"];
    assets: { id: string; stages: StageStatus[] }[];
  }[];
};

export type QueueReport = {
  store: string;
  batches: { name: string; title: string; state: BatchState; assets: number; stages: string[] }[];
};

export function queueReport(store: string): QueueReport {
  const entries = readQueue(store);
  const titles = batchTitles(entries);
  return {
    store,
    batches: entries.map(({ state, batch }) => ({
      name: batch.name,
      title: titles.get(batch.name) ?? batch.name,
      state,
      assets: batch.assets.length,
      stages: batch.stages.map((stage) => stage.stage),
    })),
  };
}

function stageStatus(
  plan: StagePlan,
  noteOf: (plan: StagePlan) => string | undefined,
  events: RecordedEvent[],
  alive: WhatIsAlive,
  leftOut: LeftOut | undefined,
): StageStatus {
  const note = noteOf(plan);
  const noted = note ? { note } : {};
  if (plan.kind === "waiting") return { stage: plan.stage, state: "queued", waiting: plan.reason };
  if (plan.kind === "done")
    return {
      stage: plan.stage,
      state: plan.record.state,
      round: plan.round,
      job_key: plan.record.job_key,
      ...(plan.answeredBy
        ? { note: [`redo of ${plan.round} answered by ${plan.answeredBy}`, note].filter(Boolean).join("; ") }
        : noted),
    };
  if (plan.kind === "failed") return { stage: plan.stage, state: "failed", error: plan.error };
  const previous = plan.previous;
  if (previous?.state === "failed")
    return {
      stage: plan.stage,
      state: "failed",
      round: plan.round,
      job_key: previous.job_key,
      error: previous.error ?? "",
    };
  if (previous?.state === "stopped")
    return {
      stage: plan.stage,
      state: "stopped",
      round: plan.round,
      job_key: previous.job_key,
      note: previous.stop?.reason ?? "",
    };
  const elsewhere =
    previous?.state === "running" ? ranByAnotherBatch(events, previous.job_key, plan.batch.name) : undefined;
  const cutShort = previous && whyCutShort(previous, plan, alive);
  if (cutShort && !elsewhere)
    return {
      stage: plan.stage,
      state: "stopped",
      round: plan.round,
      job_key: previous.job_key,
      note: `${cutShort}; ${leftOut ? leftOut.reason : `next: ${startOf(plan.batch.name)}`}`,
    };
  if (elsewhere && !cutShort) return { stage: plan.stage, state: "queued", note: `running in batch ${elsewhere}` };
  if (previous?.state === "running" && !cutShort)
    return { stage: plan.stage, state: "running", round: plan.round, job_key: previous.job_key };
  return {
    stage: plan.stage,
    state: "queued",
    ...(plan.kind === "runnable" && plan.redo ? { note: `redo of ${plan.redo.of}: ${plan.redo.comment}` } : {}),
  };
}

export function statusReport(store: string, now = Date.now()): StatusReport {
  const runnerWorked = runnerSeenSince(store);
  const { instances: machines } = rentalsReport(store, now);
  const entries = readQueue(store);
  const refusals = new Map(entries.map((entry) => [entry, entryProblems(store, entry.batch).join("; ")]));
  const manifests = loadManifests(
    store,
    entries.filter((entry) => !refusals.get(entry)),
  );
  const { decisions } = applyReviews(store, manifests, readReviews(store));
  const noteOf = (plan: StagePlan) => (plan.kind === "done" ? decisions.get(plan.record)?.note : undefined);
  const events = readEvents(store);
  const alive = { runnerWorks: runnerWorked(), machines, now };
  const titles = batchTitles(entries);
  const madeAgain = workMadeAgain(store);
  return {
    store,
    batches: entries.map((entry) => {
      const leftOut = leftOutOf(madeAgain, entry.batch.name);
      const refusal = refusals.get(entry);
      const plans = refusal ? [] : planBatch(store, entry.batch, manifests, decisions);
      return {
        name: entry.batch.name,
        title: titles.get(entry.batch.name) ?? entry.batch.name,
        state: refusal ? "refused" : entry.state,
        ...(refusal ? { refusal } : {}),
        ...(entry.stop ? { stop: entry.stop } : {}),
        assets: entry.batch.assets.map(({ id }) => ({
          id,
          stages: plans
            .filter((plan) => plan.asset === id)
            .map((plan) => stageStatus(plan, noteOf, events, alive, leftOut)),
        })),
      };
    }),
  };
}

export function statusLines(report: StatusReport): string[] {
  if (report.batches.length === 0) return [`no batch in the queue of ${report.store}`];
  return report.batches.flatMap((batch) => [
    `batch ${batch.title}: ${batch.state}${batch.refusal ? ` (${batch.refusal})` : ""}${batch.stop ? ` (${batch.stop.reason}, at ${batch.stop.at})` : ""}`,
    ...batch.assets.flatMap((asset) =>
      asset.stages.map((s) =>
        `  ${asset.id}  ${s.stage}  ${s.state}  ${s.round ?? "-"}  ${s.error ?? s.waiting ?? s.note ?? ""}`.trimEnd(),
      ),
    ),
  ]);
}

export function queueLines(report: QueueReport): string[] {
  if (report.batches.length === 0) return [`no batch in the queue of ${report.store}`];
  return report.batches.map(
    (batch) => `${batch.title}  ${batch.state}  ${batch.assets} assets  ${batch.stages.join(", ")}`,
  );
}
