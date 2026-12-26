import { NAME } from "../compat.ts";
import type { Stop } from "../documents.ts";
import { recordEvent } from "./journal.ts";
import { addToQueue, readQueue } from "./queue.ts";
import type { QueueEntry, RunnerEvent } from "./schema.ts";

export const HELD_FOR_RELEASE = "queued on hold until it is released";

export const heldForRelease = (): Stop => ({ reason: HELD_FOR_RELEASE, at: new Date().toISOString() });

export const queueOnHold = (store: string, document: unknown, file: string): QueueEntry =>
  addToQueue(store, document, file, heldForRelease());

export const batchesOnHold = (store: string): Set<string> =>
  new Set(
    readQueue(store)
      .filter(({ state, stop }) => state === "stopped" && stop?.reason === HELD_FOR_RELEASE)
      .map(({ batch }) => batch.name),
  );

const RELEASED = `${NAME}.batch.released`;

export const recordRelease = (store: string, batch: string) =>
  recordEvent(store, {
    type: RELEASED,
    subject: batch,
    key: [batch, "released", new Date().toISOString(), process.hrtime.bigint()].join("/"),
    correlation: batch,
    data: { batch },
  });

export const releasedBatches = (events: Pick<RunnerEvent, "type" | "subject">[]): Set<string> =>
  new Set(events.flatMap(({ type, subject }) => (type === RELEASED ? [subject] : [])));
