import { saidOf } from "../../core/src/made-again.ts";
import type { AssetSteps, Run, Step, StepsReport } from "../../core/src/steps.ts";

export type HomeItem = { text: string; who: string; since?: string; action?: { label: string; href: string } };

export type HomeInput = {
  projectId: string;
  projects: { id: string; title: string }[];
  assets: AssetSteps[];
  rentalsEnabled: boolean;
  gates: { id: string; label: string; waiting: unknown[] }[];
  positions: { status: string; gate?: string }[];
  madeAgain: StepsReport["made_again"];
};

type Located = { asset: string; run: Run; step: Step };

const RECENT_JOBS = 7;
const FINISHED = ["done", "failed"];
const REVIEWER: Record<string, string> = { qa: "the QA review", checks: "the checks" };
const isRented = (step: Step) => step.placement === "rented" || step.rental !== undefined;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const optional = (since: string | undefined) => (since ? { since } : {});
const earliest = (times: (string | undefined)[]) => times.filter((t) => t !== undefined).sort()[0];
const latest = (times: (string | undefined)[]) =>
  times
    .filter((t) => t !== undefined)
    .sort()
    .at(-1);

function grouped<T>(entries: T[], key: (entry: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const entry of entries) groups.set(key(entry), [...(groups.get(key(entry)) ?? []), entry]);
  return [...groups.values()];
}

const stagesOf = (entries: Located[]) =>
  grouped(entries, ({ run, step }) => `${run.batch}|${step.stage}|${step.kind}|${step.state}`);

const subject = (group: Located[]) =>
  `${upper((group[0] as Located).step.label)} for ${plural(new Set(group.map(({ asset }) => asset)).size, "asset")}`;

function localSlots(steps: Step[]): HomeItem[] {
  const local = steps.filter((step) => step.kind === "stage" && !isRented(step));
  const running = local.filter((step) => step.state === "running");
  const queued = local.filter((step) => step.ahead !== undefined);
  const slots = Math.max(0, ...[...running, ...queued].map((step) => step.slots ?? 0));
  if (slots === 0) return [];
  const waiting = queued.length ? `, ${queued.length} queued` : "";
  return [{ text: `${running.length} of ${slots} running on the local machine${waiting}`, who: "the runner" }];
}

export function home(input: HomeInput) {
  const base = `/p/${input.projectId}`;
  const runsLink = { label: "Open the run", href: `${base}/activity` };
  const live = input.assets.flatMap((asset) =>
    asset.runs.flatMap((run) => run.steps.map((step): Located => ({ asset: asset.id, run, step }))),
  );
  const sound = live.filter(({ run }) => run.state !== "refused");
  const refused = input.assets.flatMap((asset) =>
    asset.runs.filter((run) => run.state === "refused").map((run) => ({ asset: asset.id, run })),
  );

  const runningJobs = stagesOf(sound.filter(({ step }) => step.state === "running")).map((group): HomeItem => {
    const { step } = group[0] as Located;
    const place = isRented(step) ? "on a rented GPU" : "on the local machine";
    return {
      text: `${subject(group)} ${place}`,
      who: "the runner",
      ...optional(earliest(group.map((entry) => entry.step.started_at))),
    };
  });
  const running = [...localSlots(sound.map(({ step }) => step)), ...runningJobs];

  const waitingGates = input.gates
    .filter((gate) => gate.waiting.length > 0)
    .map((gate): HomeItem => {
      const count = gate.waiting.length;
      return {
        text: `${plural(count, "asset")} ${count === 1 ? "waits" : "wait"} for you at ${gate.label}`,
        who: "you",
        action: { label: "Open Review", href: `${base}/review` },
      };
    });
  const reviews = input.positions.filter(({ status, gate }) => status === "waits-on-user" && !gate).length;
  const waiting = [
    ...waitingGates,
    ...(reviews
      ? [
          {
            text: `${plural(reviews, "stage review")} ${reviews === 1 ? "waits" : "wait"} for you`,
            who: "you",
            action: { label: "Open Review", href: `${base}/review` },
          },
        ]
      : []),
  ];

  const stopped = stagesOf(sound.filter(({ step }) => step.state === "stopped")).map((group): HomeItem => {
    const { detail, cut_short: cutShort } = (group[0] as Located).step;
    const reason = detail.replace(/^stopped: ?/, "");
    return {
      text: `${subject(group)}: ${cutShort ?? `stopped by you${reason ? ` (${reason})` : ""}`}`,
      who: "you",
      action: runsLink,
    };
  });
  const rentalsOff = input.rentalsEnabled
    ? []
    : stagesOf(
        sound.filter(
          ({ run, step }) =>
            step.kind === "stage" && step.state === "queued" && isRented(step) && !input.madeAgain[run.batch],
        ),
      ).map(
        (group): HomeItem => ({
          text: `${subject(group)}: rentals off (no rented GPU starts)`,
          who: "you",
          action: runsLink,
        }),
      );
  const heldAtGate = grouped(
    sound.filter(
      ({ run, step }) =>
        step.kind === "gate" &&
        step.state === "queued" &&
        step.gate !== undefined &&
        step.gate in REVIEWER &&
        run.steps.some((other) => other.kind === "stage" && other.stage === step.stage && other.state === "done"),
    ),
    ({ run, step }) => `${run.batch}|${step.stage}|${step.gate}`,
  ).map((group): HomeItem => {
    const { run, step } = group[0] as Located;
    const stage = run.steps.find((other) => other.kind === "stage" && other.stage === step.stage) as Step;
    const subjectOf = group.map((entry) => ({ ...entry, step: stage }));
    return {
      text: `${subject(subjectOf)}: waiting on a gate (${step.label})`,
      who: REVIEWER[step.gate as string] as string,
      action: runsLink,
    };
  });
  const failedSteps = stagesOf(sound.filter(({ step }) => step.state === "failed")).map((group): HomeItem => {
    const { run, step } = group[0] as Located;
    const { error, kind } = step;
    const why = error ? ` (${error})` : "";
    const successor = input.madeAgain[run.batch];
    const whatNext = successor
      ? `${successor.maybe_by ? "and no run tries it again by itself" : "with nothing to run again"}: ${saidOf(successor)}`
      : "and the next run tries again";
    return {
      text:
        kind === "gate"
          ? `${subject(group)}: did not pass, and a new run does not repeat it${why}`
          : `${subject(group)}: failed, ${whatNext}${why}`,
      who: "the runner",
      action: runsLink,
    };
  });
  const refusedBatches = grouped(refused, ({ run }) => run.batch).map((group): HomeItem => {
    const { refusal } = (group[0] as (typeof refused)[number]).run;
    const assets = plural(new Set(group.map(({ asset }) => asset)).size, "asset");
    return {
      text: `Batch for ${assets}: refused, and every run refuses it until it is fixed${refusal ? ` (${refusal})` : ""}`,
      who: "the runner",
      action: runsLink,
    };
  });
  const blocked = [...stopped, ...rentalsOff, ...heldAtGate, ...failedSteps, ...refusedBatches];

  const finishedJobs = stagesOf(
    sound.filter(({ step }) => step.kind === "stage" && FINISHED.includes(step.state) && step.ended_at),
  )
    .map((group) => ({
      since: latest(group.map(({ step }) => step.ended_at)) as string,
      item: {
        text: `${subject(group)} ${(group[0] as Located).step.state === "done" ? "finished" : "failed"}`,
        who: "the runner",
      },
    }))
    .sort((a, b) => b.since.localeCompare(a.since))
    .map(({ since, item }): HomeItem => ({ ...item, since }));
  const recent = finishedJobs.slice(0, RECENT_JOBS);

  return { projects: input.projects, running, waiting, blocked, recent };
}
