import { esc } from "./labels.ts";

export type Rents = { cost: number | null; steps: string[] };
type FailedBatch = {
  name: string;
  standing?: string;
  rents?: Rents;
  replaced_by?: string;
  redone_by?: string[];
  maybe_by?: string[];
  maybe_made?: string[];
};
type FailedStep = { kind: "stage" | "gate"; stage: string; state: string; ran?: string };

const RETRIED_BY_THE_NEXT_RUN = ["failed", "ready to start", "running", "done"];

const inTheChat = (command: string) => `In the chat: <code class="mono">${esc(command)}</code>`;

const isFailedCheck = (step: FailedStep, steps: FailedStep[]) =>
  step.kind === "gate" &&
  steps.some((made) => made.kind === "stage" && made.stage === step.stage && made.state === "done");

export const rentsFor = ({ steps }: Rents) => `It rents a machine for ${steps.map(esc).join(", ")} and costs money`;
const costSaid = (rents: Rents) =>
  rents.cost === null
    ? `${rentsFor(rents)}; cost: see the dry run`
    : `${rentsFor(rents)}, about $${rents.cost.toFixed(2)}`;

const movedToARentedMachine = ({ stage, ran }: FailedStep, { steps }: Rents) =>
  ran && ran !== "rented" && steps.includes(stage)
    ? ` ${esc(stage)} last ran on this machine; its batch now asks for a rented one.`
    : "";

const rentedRun = (rents: Rents | undefined, batch: string, step: FailedStep) =>
  rents
    ? `. <b>${costSaid(rents)}.</b>${movedToARentedMachine(step, rents)} The dry run shows the estimate first and rents nothing: <code class="mono">${esc(`thurcast batch run ${batch} --dry-run`)}</code>`
    : "";

const NAMED_BATCHES = 3;

function batchesNamed(names: string[]): string {
  const more = names.length - NAMED_BATCHES;
  return `${names.slice(0, NAMED_BATCHES).map(esc).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

export const nothingToRunAgain = (batch: string, newer: string[]) =>
  `All that ${esc(batch)} has left has a newer result, in ${newer.length === 1 ? "batch" : "batches"} ${batchesNamed(newer)}: there is nothing to run again.`;

export const mayBeMade = (maybe: string[]) =>
  `${maybe.map(esc).join(" ")} Look at it first. A new run makes the work of the old batch all the same.`;

export const inDoubt = (batch: string, by: string[], maybe: string[] = []) =>
  `${batchesNamed(by)} may have made some or all of what ${esc(batch)} has left, and the record cannot tell. ${maybe.map(esc).join(" ")} Nothing starts it by itself. To make it all the same, see its cost first: <code class="mono">${esc(`thurcast batch run ${batch} --again --dry-run`)}</code>`;

function nextFor(asset: string, failed: FailedBatch, step: FailedStep, steps: FailedStep[]) {
  const {
    name: batch,
    standing,
    rents,
    replaced_by: replacement,
    redone_by: newer,
    maybe_by: unsure,
    maybe_made: maybe,
  } = failed;
  if (replacement) return `Batch ${esc(replacement)} replaced it, so the old one is not offered again.`;
  if (newer) return nothingToRunAgain(batch, newer);
  if (unsure) return inDoubt(batch, unsure, maybe);
  if (isFailedCheck(step, steps))
    return `A new run does not repeat a check that did not pass. Rerun ${esc(step.stage)} with other settings. ${inTheChat(`thurcast batch rerun ${asset} ${step.stage} --set KEY=VALUE`)}${rents ? `. <b>${rentsFor(rents)} when the new batch runs.</b>` : ""}`;
  if (standing && !RETRIED_BY_THE_NEXT_RUN.includes(standing))
    return `Its batch ${esc(batch)} is ${esc(standing)}: no run tries it again until that changes. The batch says how, at the top of Activity.`;
  return `${maybe ? mayBeMade(maybe) : `The next run of ${esc(batch)} tries it again.`} ${inTheChat(`thurcast batch run ${batch}`)}${rentedRun(rents, batch, step)}`;
}

export function failedStepNext(asset: string, batch: FailedBatch, step: FailedStep, steps: FailedStep[]): string {
  return step.state === "failed"
    ? `<p class="failed-next" data-failed-next>${nextFor(asset, batch, step, steps)}</p>`
    : "";
}
