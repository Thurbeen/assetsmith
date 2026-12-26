import { failedStepNext, type Rents, inDoubt, mayBeMade, nothingToRunAgain, rentsFor } from "./failed-next.ts";
import {
  askedType,
  countTypes,
  otherType,
  type ResultType,
  RESULT_TYPES,
  TYPE_LABEL,
  type TypeCounts,
  typeSwitch,
  typeTabs,
} from "./asset-types.ts";
import {
  type AssetVersions,
  chosenVersion,
  comparisonView,
  fileList,
  forgetComparison,
  forgetVersions,
  type Drawing,
  loadComparison,
  loadVersions,
  ownerOf,
  ownerText,
  pairText,
  pairToCompare,
  resultModel,
  resultPictures,
  type Station,
  stationsOf,
  type StepFacts,
  type StripStep,
  stepLine,
  type ShownVersion,
  versionInFull,
  versionsOfAsset,
  whatMadeIt,
} from "./asset-steps.ts";
import { headCounts, inTheOrderHeld, needsSomeoneFirst } from "./run-list.ts";
import { emptyState } from "./empty-state.ts";
import {
  closeDoors,
  doorsOf,
  doorsPanel,
  handleCapabilityAction,
  initCapabilities,
  loadCapabilities,
} from "./capabilities.ts";
import { handleRentalAction, initRental, loadRental, rentalBody } from "./rental.ts";
import { handleSettingsAction, initSettings, type SettingsState, storageErrorPanel } from "./settings.ts";
import { type AppSettings, accessBody, projectsBody, styleBody } from "./settings-pages.ts";
import { choose, controlled, forgetSecret } from "./ask.ts";
import { combined, estimateNote, estimateText, type RunEstimate, usd } from "./estimate.ts";
import {
  countsLine,
  type DecidedImage,
  decidedRow,
  type FailedImage,
  failedRow,
  leftOutLine,
  missingLine,
  listRows,
  listSwitch,
  nothingIn,
  progressBar,
  listsHolding,
  REVIEW_LISTS,
  type ReviewCounts,
  type ReviewList,
  redoNote,
  type ReplacedImage,
  replacedNote,
  replacedRow,
  replacedText,
} from "./review-lists.ts";
import { directionInSettings, loadDirection } from "./idea-direction.ts";
import { closeMore } from "./idea-panel.ts";
import {
  handleRegenerateAction,
  initRegenerate,
  loadRequests,
  openRequests,
  regenerateControl,
  tickBox,
  tickedBar,
} from "./regenerate.ts";
import { cameFrom, initNewAsset, loadOrigin } from "./new-asset.ts";
import { redraw } from "./idea-library.ts";
import { handleIdeasAction, ideasPage, initIdeas, loadIdeasPage, refreshIdeasPage } from "./ideas.ts";
import { ICONS, type IconKey, stepIcon } from "./icons.ts";
import { type Modelled, type ModelPreview, modelPicture, previewSays } from "./model-preview.ts";
import { showStill } from "./idea-assets.ts";
import {
  forgetLine,
  initVersionRow,
  type LineEntry,
  lineOf,
  lineProblem,
  loadLine,
  modelIn,
  noResultText,
  pictureIn,
  settleVersionRow,
  awaitsStill,
  showStillInLine,
  versionKeys,
  versionNow,
  versionRow,
  versionSays,
} from "./version-row.ts";
import { NEXT_ON_OTHERS } from "./labels.ts";
import { closeCurrentWords, currentInBar, initMakeCurrent, mayBecomeCurrent } from "./make-current.ts";
import { stagePanel } from "./stage-panel.ts";
import { dockGrid, focusedInGrid, gridBar, IN_GAME_SIZES, type TilePicture } from "./review-grid.ts";
import { type DecidedToo, tooInFull, tooInShort, tooInTotal, tooOnATile } from "./decides-too.ts";
import { isTyping } from "./typing.ts";
import { dockTurntables, heldInTurntable, turntableSlotOnPage } from "./turntable.ts";
import {
  awaitsReview,
  canBeReviewed,
  CHIP_LABEL,
  CHIP_ORDER,
  cannotRun,
  runChip,
  type ChipState,
  stateChip,
  stepPercent,
  withPercent,
} from "./states.ts";
import { AnotherIsRecorded, unlessAnotherIsRecorded, untilAnswered } from "./decision-answer.ts";
import { forgetReads, readShared, post } from "./requests.ts";

type Counts = {
  review: number;
  toReview: number;
  rigPoseToReview: number;
  approved: number;
  commented: number;
  waitingQa: number;
  openFindings: number;
  forgottenRentals: number;
  directionsWaiting: number;
  runs: { failed: number; running: number };
  states: Record<ChipState, number>;
};
type Project = { id: string; name: string; profile?: string };
type Summary = {
  title: string;
  rentals: boolean;
  project: Project;
  projects: Project[];
  kinds: Record<string, string>;
  palette: boolean;
  device: boolean;
  counts: Counts;
  assets: number;
  neverRun: number;
  reviewDigest?: string;
  keptAt?: Record<string, string>;
  track: Track;
  next: NextDecision | null;
};
type PathPlace = "local" | "cpu" | "rented";
type PathAsset = Modelled & { asset: string; batch: string; state: ChipState; picture?: string };
type TrackStep = {
  name: string;
  makes?: ResultType;
  counts: Record<ChipState, number>;
  where: PathPlace[];
  ran: boolean;
  blocked: string[];
  percent?: number;
  silent_since?: string;
  shown?: PathAsset[];
};
type TrackPath = { id: string; label: string; steps: TrackStep[]; approval?: "by you" | "none asked" };
type Problem = {
  name: string;
  title?: string;
  standing: string;
  reason?: string;
  failure?: { asset: string; step: string; kind: "stage" | "gate"; ran?: string; error: string; others: number };
  replaced_by?: string;
  redone_by?: string[];
  maybe_by?: string[];
  maybe_made?: string[];
  rents?: Rents;
};
type Track = {
  paths: TrackPath[];
  running: number;
  finished: number;
  blocked: number;
  failed: number;
  refused: number;
  problemBatches: number;
  firstProblems: Problem[];
};
type PathPictures = {
  paths: { steps: { name: string; shown: PathAsset[] }[] }[];
  answers: { finished: { shown: PathAsset[] } };
  next?: Modelled;
  texts: Record<string, { reason?: string; error?: string }>;
};
type NextDecision = { asset: string; round: string; label: string; pictures: string[]; model?: string };
type ProjectNames = Pick<Summary, "title" | "projects">;
type Device = {
  pending?: boolean;
  cpu: { overall: number; cores: number[]; temperature?: number };
  memory: { total: number; used: number; swapTotal: number; swapUsed: number };
  disk?: { path: string; total: number; free: number };
  uptime: number;
  gpu: {
    available: boolean;
    reason?: string;
    name?: string;
    utilisation?: number;
    memoryUsed?: number;
    memoryTotal?: number;
    temperature?: number;
    power?: number;
    powerLimit?: number;
    busy: boolean;
    users: { pid: number; command: string }[];
  };
  history: { cpu: number[]; memory: number[]; gpu: (number | null)[]; vram: (number | null)[] };
};
type Swatch = { role: string; name: string; hex: string };
type AccentSpread = {
  name: string;
  hex: string;
  count: number;
  byKind: Record<string, number>;
  assets: { asset: string; kind: string; source: string; round?: string; image?: string }[];
};
type Change = {
  op: string;
  role?: string;
  name?: string;
  hex?: string;
  rename?: string;
  asset?: string;
  kind?: string;
  accent?: string;
  text?: string;
};
type Proposal = {
  id: string;
  at: string;
  status: string;
  note: string;
  changes: Change[];
  notified?: Record<string, boolean>;
};
type PaletteState = {
  configured: boolean;
  canPropose: boolean;
  colours: Swatch[];
  accents: AccentSpread[];
  proposals: Proposal[];
  error?: string;
};
type Image = { path: string; asset: string; round: string; view: string; mtime: number };
type QueueRow = { name: string; state: "done" | "running" | "queued"; expected: number; present: number };
type Monitor = {
  at: number;
  coverage: {
    total: number;
    covered: number;
    partial: number;
    missing: number;
    byKind: Record<string, Record<string, number>>;
  };
  pipeline: {
    current?: string;
    currentProgress?: { expected: number; present: number };
    source: string;
    rows: QueueRow[];
    remaining: number;
  };
  gpu: { busy: boolean; users: { pid: number; command: string }[]; detail: string };
  throughput: { hourly: number[]; lastHour: number; total: number };
  latest: Image[];
};
type Finding = {
  id: string;
  asset: string;
  kind?: string;
  view?: string;
  round?: string;
  severity?: string;
  status?: string;
  pass?: number;
  what?: string;
  fix?: string;
  open: boolean;
  image?: string;
  redraw?: { round: string; prompt?: string; promptSource?: string; image?: string };
};
type Decision = {
  asset: string;
  round: string;
  views: string[];
  decision: "approved" | "comment";
  comment: string;
  view_comments: Record<string, string>;
  at: string;
  notified?: Record<string, boolean>;
  reopens?: string[];
};
type FileStamp = {
  run: string;
  job_key: string;
  params_sha256: string;
  tool: { name: string; version: string };
  tool_versions: Record<string, string>;
};
type Provenance = {
  asset: string;
  stage: string;
  round: string;
  prompt: string | null;
  model: string | null;
  revision: string | null;
  seed: number | null;
  steps: number | null;
  guidance: number | null;
  width: number | null;
  height: number | null;
  references: string[];
  adapters: { name: string; sha256: string }[];
  rules: string[];
  stamp: FileStamp | null;
  stampMissing: boolean;
  rerun: boolean;
};

type ReviewItem = {
  asset: string;
  role?: "rig-pose";
  kind?: string;
  round: string;
  views: Record<string, { round: string; path: string; sha: string; new?: boolean; approved?: boolean }>;
  newest: number;
  last?: Decision;
  history: Decision[];
  rules?: ViewRules;
};
type ViewRules = {
  views: { view: string; camera: string; facing: string }[];
  pose?: string;
  flat?: string;
  consistency: string[];
  framing: string;
  shadow?: string;
  shadow_on_approved?: string;
  rig_pose?: { views: { view: string; camera: string; facing: string }[]; pose?: string; against: string[] };
  reason?: string;
};
type Review = {
  toReview: ReviewItem[];
  rigPose: ReviewItem[];
  approved: ReviewItem[];
  commented: ReviewItem[];
  openFindings: ReviewItem[];
  waitingQa: ReviewItem[];
  error?: string;
};
type InboxItem = { decidesToo?: DecidedToo[] } & Partial<Pick<ReplacedImage, "version" | "why">> & {
    asset: string;
    kind: string;
    type: ResultType;
    batch: string;
    round: string;
    stage: string;
    gate: string;
    at: string | null;
    width: number | null;
    height: number | null;
    earlier?: { round: string; note: string; pictures: string[] };
    subject?: { picture: string } | { text: string };
  } & Modelled;
type InboxGroup = {
  stage: string;
  label: string;
  n: number;
  items: InboxItem[];
  decided: DecidedImage[];
  failed: FailedImage[];
};
type Inbox = {
  total: number;
  replaced: (InboxItem & ReplacedImage)[];
  groups: InboxGroup[];
  labels: Record<string, string>;
};
type AssetBoard = {
  columns: { id: string; label: string; kind: string }[];
  assets: {
    asset: string;
    kind: string;
    round: string;
    stage: string | null;
    state: ChipState;
    detail: string;
    strip: StripStep[];
    next?: string;
    types: ResultType[];
    picture?: string;
    kept?: true;
    model?: { model: string; preview: ModelPreview; made_from?: string; animations: string[] };
  }[];
};
type ModelVersion = { round: string; stage: string; name: string; path: string };
type Timeline = {
  asset: string;
  models: ModelVersion[];
  kind: string;
  round?: string;
  current: { view: string; path: string; round: string }[];
  rounds: { round: string; current: boolean; at: number; images: { view: string; path: string; current: boolean }[] }[];
};
type StartProject = Project & {
  assets: number;
  neverRun: number;
  states: Record<ChipState, number>;
  rentals: boolean;
  waiting: number;
  pictures: string[];
};
type StartReport = { title: string; projects: StartProject[] };
type StepState = "queued" | "running" | "stopped" | "done" | "failed";
type StepFile = {
  name: string;
  path: string;
  sha256: string;
  media: "image" | "model" | "other";
  url: string;
  place: "synced" | "bulk" | "missing";
};

const FILE_PLACE = { synced: "synced store", bulk: "bulk disk", missing: "missing" } as const;
type Step = {
  id: string;
  stage: string;
  kind: "stage" | "gate";
  label: string;
  gate?: "checks" | "qa" | "owner";
  state: StepState;
  chip: ChipState;
  ahead?: number;
  startsIn?: number;
  notAsked?: { why: string };
  decidesToo?: DecidedToo[];
  detail: string;
  round?: string;
  worker?: string;
  started_at?: string;
  ended_at?: string;
  inputs: StepFile[];
  outputs: StepFile[];
  metrics?: Record<string, unknown>;
  tries?: { automatic: number; tries: { try: number; score: number }[] };
  checks: { name: string; passed: boolean; value: number | null; limit: number; message: string }[];
  findings: { id: string; source: string; severity: string; status: string; what: string }[];
  decisions: { decision: string; by: string; at: string; comment: string; said?: string }[];
  error?: string;
  log?: string;
  run?: { seconds?: number; cost?: { price_per_hour?: number; basis?: string } };
  placement?: string;
  rental?: {
    name: string;
    id: string | null;
    gpu_type: string;
    gpu_count: number;
    state: string;
    cost: number;
    forgotten: boolean;
    transfers: { files: number; bytes: number; retries: number };
  };
  progress?: {
    step?: number;
    total?: number;
    unit?: string;
    message?: string;
    since?: string;
    silent_since?: string;
    last_sign_at?: string;
    gpu_memory_mib?: number;
    series: Record<string, [number, number][]>;
    samples: StepFile[];
  };
};
type Run = {
  batch: string;
  state: string;
  round: string;
  refusal?: string;
  stop?: string;
  stopAfter?: string;
  batch_cost: number;
  steps: Step[];
};
type Rental = {
  name: string;
  id: string | null;
  batch: string;
  stages: string[];
  gpu_type: string;
  gpu_count: number;
  price_per_hour: number;
  created_at: string;
  state: "starting" | "running" | "deleted";
  seconds: number;
  cost: number;
  forgotten: boolean;
  transfers: { files: number; bytes: number; retries: number };
  paid_time: {
    startup: number;
    model_load: number;
    compute: number;
    waiting: number;
    sending: number;
    compute_share: number;
  } | null;
};
type Rentals = {
  enabled: boolean;
  ceiling: number | null;
  spent: number;
  remaining: number | null;
  instances: Rental[];
  unreadable: string[];
  accounts: { id: string; provider: string; label: string; enabled: boolean; ceiling: number | null; spent: number }[];
};
type RentalWait = {
  batch: string;
  worker: string;
  gpu_type: string;
  fallback_gpus?: string[];
  since: string;
  until?: string;
  attempts: number;
  last_at: string;
  ended?: string;
};
type RefusedStart = {
  cause: "stopped" | "limit" | "batch limit" | "agent cap" | "no stock" | "key" | "other";
  gpu_type: string;
  others: number;
  attempts: number;
  at: string;
  said: string;
  cost?: number;
  mayBeUp?: true;
};
type BatchStanding = {
  name: string;
  standing:
    | "on hold"
    | "ready to start"
    | "waiting for you"
    | "waiting for a machine"
    | "running"
    | "refused"
    | "stopped"
    | "failed"
    | "done";
  stages: { done: number; failed: number; total: number };
  reason?: string;
  step?: "release" | "start" | "stop waiting" | "review" | "limits" | "keys" | "rental settings" | "rerun" | "machine";
  later?: string;
  cut_short?: string;
  refusal?: RefusedStart;
  failedCheck?: { asset: string; stage: string; count: number };
  redone_by?: string[];
  maybe_by?: string[];
};
type StepsReport = {
  runner: boolean;
  live: boolean;
  keepsASeed?: boolean;
  reason?: string;
  assets: { id: string; kind: string; picture?: string; runs: Run[]; previews?: PreviewRound[]; picks?: PastPick[] }[];
  rentals: Rentals;
  waits?: RentalWait[];
  batches?: BatchStanding[];
  nextRuns?: Record<
    string,
    { replaced_by?: string; redone_by?: string[]; maybe_by?: string[]; rents?: string[]; maybe_made?: string[] }
  >;
  maybe_made?: Record<string, string[]>;
  made_again?: Record<string, object>;
};
type WorkflowGraph = {
  nodes: { stage?: string; estimate?: RunEstimate; assets: { asset: string; picture?: string }[] }[];
};
type RunFilter = "all" | "review" | "failed" | "running";
type Pending = {
  click: string;
  bar?: HTMLElement;
  asset: string;
  round: string;
  body: Record<string, unknown>;
  timer: number;
  label: string;
};

type HeldImage = {
  item: InboxItem;
  label: string;
  decision: "approved" | "redo" | "qa-passed";
  seed?: number;
  try?: number;
  seen?: string[];
};
type Held = {
  click: string;
  note?: string;
  images: HeldImage[];
  comment: string;
  from: "grid" | "one";
  search: string;
  timer: number;
  bar: HTMLElement;
};
type NotRecorded = Pick<InboxItem, "asset" | "round" | "stage"> & { error: string; unanswered?: true };

const UNDO_MS = 10_000;
const HOLD_MS = 6000;
const TOAST_MS = 5000;
const IDEAS_REFRESH_MS = 5000;
const FINDINGS_PAGE = 40;
const RUN_ASSETS_PAGE = 25;
const KIND_STYLES = [
  "character",
  "creature",
  "armor",
  "weapon",
  "prop",
  "tile",
  "icon",
  "item",
  "vfx",
  "surface",
  "ui",
  "brand",
] as const;

const state = {
  summary: undefined as Summary | undefined,
  monitor: undefined as Monitor | undefined,
  findings: undefined as Finding[] | undefined,
  review: undefined as Review | undefined,
  board: undefined as AssetBoard | undefined,
  boardTried: false,
  summaryTried: false,
  findingsTried: false,
  names: undefined as ProjectNames | undefined,
  stepsFailed: false,
  inbox: undefined as Inbox | undefined,
  start: undefined as StartReport | undefined,
  switcherOpen: false,
  settings: undefined as SettingsState | undefined,
  settingsError: undefined as string | undefined,
  steps: undefined as StepsReport | undefined,
  workflow: undefined as WorkflowGraph | undefined,
  paths: undefined as PathPictures | undefined,
  wholeRow: undefined as { id: string; assets: string[] } | undefined,
  runFilter: "all" as RunFilter,
  runOpen: undefined as string | undefined,
  runAssetsOpen: new Set<string>(),
  runAssetsShown: RUN_ASSETS_PAGE,
  scrollToRun: undefined as string | undefined,
  stepNotes: {} as Record<string, string>,
  stepSeeds: {} as Record<string, number>,
  stepTries: {} as Record<string, number>,
  stepSending: undefined as string | undefined,
  timeline: undefined as Timeline | "missing" | "failed" | undefined,
  timelineOf: undefined as string | undefined,
  palette: undefined as PaletteState | undefined,
  device: undefined as Device | undefined,
  draft2: { changes: [] as Change[], note: "", role: "", name: "", hex: "#7a4b55", target: "", accent: "", spread: "" },
  saving: false,
  caret: 0,
  paletteAt: 0,
  live: false,
  lastUpdate: 0,
  chartRange: 24,
  chartPick: undefined as number | undefined,
  doneRowsOpen: false,
  stageCountsOpen: false,
  fullAnswersOpen: new Set<string>(),
  announcedStandings: undefined as Map<string, string> | undefined,
  styleEditOpen: false,
  openFolds: new Set<string>(),
  assetDetails: undefined as boolean | undefined,
  reviewIndex: 0,
  reviewKey: undefined as string | undefined,
  drafts: {} as Record<string, { text: string; refused?: boolean }>,
  reviewView: "front",
  inboxAt: undefined as string | undefined,
  inboxView: 0,
  inboxStill: false,
  compared: undefined as { item: string; source: Source } | undefined,
  filmAt: undefined as string | undefined,
  held: undefined as Held | undefined,
  writing: new Set<Held>(),
  asking: false,
  gridSelected: new Map<string, string[]>(),
  gridAnchor: undefined as string | undefined,
  gridNote: undefined as string | undefined,
  redoOf: undefined as string | undefined,
  findingsShown: FINDINGS_PAGE,
  pending: undefined as Pending | undefined,
  lightbox: undefined as { images: LargerPicture[]; index: number; zoomed: boolean } | undefined,
  provenance: new Map<string, Provenance | "none" | "loading">(),
  provenanceOpen: false,
};

const app = document.getElementById("app") as HTMLElement;
const regions = {
  side: document.getElementById("side") as HTMLElement,
  bar: document.getElementById("bar") as HTMLElement,
  main: document.getElementById("main") as HTMLElement,
};
const announcer = document.getElementById("announce") as HTMLElement;
const lightbox = document.getElementById("lightbox") as HTMLElement;
const toasts = document.getElementById("toasts") as HTMLElement;

const esc = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
const icon = (key: IconKey, size = "") =>
  `<svg class="ic ${size}" aria-hidden="true"><use href="#${ICONS[key]}"/></svg>`;
const safeHex = (value: unknown) => (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : "#000000");
const BASE = location.pathname.match(/^\/p\/[^/]+/)?.[0] ?? "";
const smallIn = (base: string, path: string, width: 160 | 320 | 640) =>
  `${base}/thumb/${path.split("/").map(encodeURIComponent).join("/")}?w=${width}`;
const small = (path: string, width: 160 | 320 | 640) => smallIn(BASE, path, width);
const fileUrl = (path: string) => `${BASE}/file/${path.split("/").map(encodeURIComponent).join("/")}`;
const img = (path: string) => `${BASE}/img/${path.split("/").map(encodeURIComponent).join("/")}`;
const seenSha = (sha: string) => sha.slice(0, 12);
const withVersion = (url: string, version: string) => `${url}${url.includes("?") ? "&" : "?"}v=${version}`;
const versioned = (url: string, sha: string) => withVersion(url, seenSha(sha));
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const ago = (ms: number) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`;
};

function kindStyle(kind: string | undefined): (typeof KIND_STYLES)[number] | "other" {
  if (!kind) return "other";
  const mapped = state.summary?.kinds[kind] ?? kind;
  const direct = KIND_STYLES.find((k) => k === mapped);
  if (direct) return direct;
  const prefix = KIND_STYLES.find((k) => mapped.startsWith(`${k}-`));
  return prefix ?? "other";
}
const kindBadge = (kind: string | undefined, size = "") => {
  const style = kindStyle(kind);
  return `<span class="sw k-${style}" title="${esc(kind ?? "")}">${icon(style, size)}</span>`;
};
const kindIcon = (kind: string | undefined) => {
  const style = kindStyle(kind);
  return `<span class="k-${style}" style="background:none" title="${esc(kind ?? "")}">${icon(style)}</span>`;
};

type Route =
  | "ideas"
  | "workflow"
  | "inbox"
  | "review"
  | "gallery"
  | "waiting"
  | "approved"
  | "all"
  | "runs"
  | "qa"
  | "machine"
  | "settings"
  | "rental"
  | AppPage;
type AppPage = "projects" | "access" | "style";
const APP_PAGES: Record<AppPage, { path: string; label: string }> = {
  projects: { path: "/settings/projects", label: "Projects and storage" },
  access: { path: "/settings/access", label: "Access and limits" },
  style: { path: "/settings/style", label: "Style" },
};
const isAppPage = (r: Route): r is AppPage => Object.hasOwn(APP_PAGES, r);
type Place = { label: string; path: string; icon: IconKey };
const PLACES = {
  ideas: { label: "Ideas", path: "/ideas", icon: "ideas" },
  pipeline: { label: "Pipeline", path: "/pipeline", icon: "lanes" },
  review: { label: "Review", path: "/review", icon: "review" },
  assets: { label: "Assets", path: "/assets", icon: "gallery" },
  activity: { label: "Activity", path: "/activity", icon: "runs" },
  settings: { label: "Settings", path: "/settings", icon: "settings" },
} satisfies Record<string, Place>;
type PlaceId = keyof typeof PLACES;
const PAGE: Record<Route, { place: PlaceId; query?: [string, string]; tab?: string }> = {
  ideas: { place: "ideas" },
  workflow: { place: "pipeline" },
  inbox: { place: "review" },
  review: { place: "review", query: ["gate", "images"] },
  gallery: { place: "assets" },
  waiting: { place: "assets", query: ["filter", "waiting"] },
  approved: { place: "assets", query: ["filter", "approved"] },
  all: { place: "assets", query: ["filter", "all"] },
  runs: { place: "activity", tab: "Runs" },
  qa: { place: "activity", query: ["tab", "qa"], tab: "Findings" },
  machine: { place: "activity", query: ["tab", "machine"], tab: "Machine and spend" },
  settings: { place: "settings" },
  rental: { place: "settings" },
  projects: { place: "settings" },
  access: { place: "settings" },
  style: { place: "settings" },
};
const ROUTES = Object.keys(PAGE) as Route[];
const sectionPath = () => location.pathname.slice(BASE.length) || "/";
const pathOf = (r: Route) =>
  isAppPage(r) ? APP_PAGES[r].path : r === "rental" ? "/settings/rental" : PLACES[PAGE[r].place].path;
function route(): Route {
  const path = sectionPath();
  const params = new URLSearchParams(location.search);
  return (
    ROUTES.find((r) => pathOf(r) === path && PAGE[r].query && params.get(PAGE[r].query[0]) === PAGE[r].query[1]) ??
    ROUTES.find((r) => pathOf(r) === path && !PAGE[r].query) ??
    "workflow"
  );
}
function routeHref(r: Route, extra: Record<string, string> = {}): string {
  const query = PAGE[r].query;
  const params = new URLSearchParams(query ? [query] : []);
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  return `${BASE}${pathOf(r)}${params.size ? `?${params}` : ""}`;
}
const ROUTE_PATH = Object.fromEntries(ROUTES.map((r) => [r, routeHref(r)])) as Record<Route, string>;
const placeOf = (r: Route): Place => PLACES[PAGE[r].place];
const inSettings = (r: Route) => PAGE[r].place === "settings";

const HASH_FOLDS: Record<string, string> = { rentals: "machine:rentals", gpu: "machine:gpu" };

function takeHash(): string {
  const hash = location.hash.slice(1);
  const fold = HASH_FOLDS[hash] ?? (hash.startsWith("finding-") ? `finding:${hash.slice("finding-".length)}` : "");
  if (fold) state.openFolds.add(fold);
  return hash;
}

let hashToShow = takeHash();

function showHash() {
  const target = hashToShow && document.getElementById(hashToShow);
  if (!target || !pageLoaded || loadsInFlight > 0) return;
  hashToShow = "";
  target.scrollIntoView({ block: "start" });
}

const narrowWindow = matchMedia("(max-width: 760px), (max-height: 500px)");

const onAssetGrid = () => ASSET_ROUTES.includes(route()) && route() !== "all";
const sheetWindow = matchMedia("(max-width: 760px) and (min-height: 501px)");

const onGrid = () => onAssetGrid() || route() === "ideas";

type HistoryMark = { openedFromList?: true } | null;

function goTo(path: string, wasOpen: string | null) {
  const target = new URL(path, location.href);
  const { pathname, searchParams } = target;
  const isReview = searchParams.get("filter") === "all";
  const opens = pathname === location.pathname && searchParams.has("asset") && !isReview;
  if (wasOpen !== null && opens) return history.replaceState(history.state, "", path);
  const mark: HistoryMark = opens && onAssetGrid() ? { openedFromList: true } : null;
  history.pushState(mark, "", path);
}

function navigate(path: string) {
  const fromGrid = onGrid() && new URL(path, location.href).pathname === location.pathname;
  const wasOpen = galleryAsset();
  if (!fromGrid || wasOpen === null) state.assetDetails = undefined;
  goTo(path, wasOpen);
  const inspecting = fromGrid && onGrid();
  if (!inspecting) scrollTo(0, 0);
  hashToShow = takeHash();
  onRoute();
  const panel = inspecting ? document.querySelector<HTMLElement>(".asset-panel") : null;
  if ((panel ?? regions.main.querySelector(".asset-tile:focus"))?.contains(document.activeElement)) return;
  (panel ?? regions.main).focus({ preventScroll: true });
}

let isGoingBack = false;

function closeAsset() {
  if (isGoingBack) return;
  if (comparedPair()) return navigate(hrefHere({ compare: null }));
  if (!(history.state as HistoryMark)?.openedFromList) return navigate(assetHref(undefined, "gallery"));
  isGoingBack = true;
  history.back();
}

let shownAsset: string | null = null;

function followFocus() {
  const left = shownAsset;
  const opened = document.querySelector<HTMLElement>(".asset-view");
  shownAsset = opened && galleryAsset();
  if (opened && left === null) return opened.focus({ preventScroll: true });
  if (left === null || opened || !onAssetGrid()) return;
  const tile = document.querySelector<HTMLElement>(`.asset-tile[data-asset="${CSS.escape(left)}"]`);
  (tile ?? regions.main).focus({ preventScroll: true });
}

function coverList() {
  const isOpen = regions.main.querySelector(".asset-view") !== null;
  regions.side.inert = isOpen;
  regions.bar.inert = isOpen;
  if (!onAssetGrid()) return;
  for (const part of regions.main.children)
    if (part instanceof HTMLElement) part.inert = isOpen && !part.matches(".asset-view");
}

async function getJson<T>(path: string): Promise<T> {
  const res = await readShared(BASE + path);
  if (!res.ok) {
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(error || `${path}: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

let inboxAsked = 0;
let inboxShown = 0;

let reviewPlaces: string[] = [];

function keepingPlaces(inbox: Inbox): Inbox {
  const items = inbox.groups.flatMap((group) => group.items.map(decisionOf));
  reviewPlaces = [...new Set([...reviewPlaces.filter((key) => items.includes(key)), ...items])];
  const places = new Map(reviewPlaces.map((key, index) => [key, index]));
  const placeOfItem = (item: InboxItem) => places.get(decisionOf(item)) ?? 0;
  for (const group of inbox.groups) group.items.sort((a, b) => placeOfItem(a) - placeOfItem(b));
  return inbox;
}

async function loadInbox() {
  const asked = ++inboxAsked;
  const inbox = await getJson<Inbox>("/api/inbox");
  if (asked < inboxShown) return;
  inboxShown = asked;
  state.inbox = keepingPlaces(inbox);
  settleReviewAddress();
}

async function loadTimeline(force: boolean) {
  const wanted = galleryAsset();
  if (wanted === null || (!force && state.timelineOf === wanted && state.timeline !== "failed")) return;
  const timeline = await readShared(`${BASE}/api/asset?id=${encodeURIComponent(wanted)}`).then(
    async (res) => (res.ok ? ((await res.json()) as Timeline) : res.status === 404 ? "missing" : "failed"),
    () => "failed" as const,
  );
  if (galleryAsset() !== wanted) return;
  state.timeline = timeline;
  state.timelineOf = wanted;
  render();
}

async function loadAssetVersions(force: boolean) {
  const wanted = galleryAsset();
  const pair = comparedPair();
  if (!pair) forgetComparison();
  if (wanted === null) {
    forgetLine();
    return forgetVersions();
  }
  const named = shownNumber(wanted) ?? (Number(filters().get("version")) || undefined);
  const first = shownVersions(wanted) && !isRecorded(wanted, named) ? undefined : named;
  const renderIfOpen = () => {
    if (galleryAsset() === wanted) render();
  };
  await Promise.all([
    loadLine(wanted, force, getJson).then(renderIfOpen),
    loadVersions(wanted, first, force, getJson).then(renderIfOpen),
    pair && loadComparison(wanted, pair, force, getJson).then(renderIfOpen),
  ]);
  if (galleryAsset() !== wanted) return;
  if (lineMissesAChoice()) await loadLine(wanted, true, getJson);
  const shown = shownNumber(wanted);
  if (galleryAsset() === wanted && isRecorded(wanted, shown)) await loadVersions(wanted, shown, false, getJson);
  renderIfOpen();
}

let choiceReadFor: string | undefined;

function lineMissesAChoice(): boolean {
  const asset = galleryAsset();
  const line = asset === null ? undefined : lineOf(asset);
  const { keptAt } = state.summary ?? {};
  if (!line || !keptAt) return false;
  const kept = Object.hasOwn(keptAt, line.asset) ? keptAt[line.asset] : undefined;
  const choice = kept === line.kept_version?.kept_at ? undefined : `${line.asset} ${kept}`;
  const isNews = choice !== undefined && choice !== choiceReadFor;
  choiceReadFor = choice;
  return isNews;
}

async function readStillsMissedOffline() {
  const asset = galleryAsset();
  if (asset === null) return;
  await loadLine(asset, false, getJson);
  if (galleryAsset() !== asset) return;
  render();
  if (awaitsStill(asset)) await loadAssetVersions(true);
}

let loadsInFlight = 0;
let pageLoaded = false;

async function load(force = false, rereadsVersions = force) {
  loadsInFlight++;
  try {
    await loadPage(force, rereadsVersions);
  } finally {
    loadsInFlight--;
    pageLoaded = true;
    render();
  }
}

async function loadBoard() {
  state.board = await getJson<AssetBoard>("/api/board").catch(() => state.board);
  state.boardTried = true;
  render();
}

async function loadReview() {
  state.review = await getJson<Review>("/api/review");
  render();
}

async function loadFindings() {
  state.findings = await getJson<{ items: Finding[] }>("/api/findings").then(
    (found) => found.items,
    () => state.findings,
  );
  state.findingsTried = true;
  render();
}

async function loadTrackDetails() {
  const summary = JSON.stringify(state.summary);
  mustReadTrackAgain = false;
  trackShownFor = undefined;
  state.paths = await getJson<PathPictures>("/api/paths?pictures");
  render();
  await loadOpenPanels();
  trackShownFor = summary;
  if (trackIsBehind()) refreshWorkflowSoon();
}

async function loadOpenPanels() {
  const stage = filters().get("stage");
  await Promise.all([
    stage ? loadWholeRow(stage) : undefined,
    stage ? loadCapabilities().catch(readTrackLater) : undefined,
  ]);
  render();
}

function readTrackLater() {
  mustReadTrackAgain = true;
  refreshWorkflowSoon();
}

async function loadWholeRow(id: string) {
  if (!shownTrack()?.paths.some(({ steps }) => steps.some(({ name }) => name === id))) return;
  const row = await getJson<{ id: string; assets: string[] }>(`/api/workflow/graph?row=${encodeURIComponent(id)}`);
  if (filters().get("stage") === id) state.wholeRow = row;
}

async function loadPage(force: boolean, rereadsVersions: boolean) {
  const r = route();
  void loadTimeline(force);
  void loadAssetVersions(rereadsVersions);
  const inspected = galleryAsset();
  if (inspected) {
    void loadOrigin(inspected).catch(() => undefined);
    void loadRequests().then(
      (changed) => changed && render(),
      () => undefined,
    );
  }
  if (r === "qa" && (force || !state.findings))
    state.findings = (await getJson<{ items: Finding[] }>("/api/findings")).items;
  if (ASSET_ROUTES.includes(r)) void loadCapabilities().catch(() => undefined);
  const reviewIsShown = IMAGE_REVIEW_ROUTES.includes(r) || r === "gallery";
  const findingsAreShown = r === "review" || ASSET_ROUTES.includes(r);
  const listLoaded = Promise.all([
    ASSET_ROUTES.includes(r) && (force || !state.board) ? loadBoard() : undefined,
    reviewIsShown && (force || !state.review) ? loadReview() : undefined,
    findingsAreShown && (force || !state.findings) ? loadFindings() : undefined,
  ]);
  if (galleryAsset() !== null && (force || !state.steps))
    await getJson<StepsReport>("/api/steps").then(
      (steps) => {
        state.steps = steps;
        state.stepsFailed = false;
      },
      () => {
        state.stepsFailed = state.steps === undefined;
      },
    );
  await listLoaded;
  if (r === "style" && (force || !state.board))
    void getJson<AssetBoard>("/api/board").then(
      (board) => {
        state.board = board;
        render();
      },
      () => undefined,
    );
  if (r === "style" && state.summary?.palette && (force || !state.palette))
    state.palette = await getJson<PaletteState>("/api/palette");
  if (r === "style") void loadDirection().then(render, () => undefined);
  if (r === "ideas") {
    const ideasLoaded = loadIdeasPage();
    void loadCapabilities().then(redraw, () => undefined);
    await ideasLoaded;
  }
  if (r === "inbox" || isAppPage(r)) await loadCapabilities().catch(() => undefined);
  if (r === "workflow")
    await loadTrackDetails().catch((error) => {
      refreshWorkflowSoon();
      throw error;
    });
  if (r === "inbox")
    [state.review, state.steps, state.workflow] = await Promise.all([
      getJson<Review>("/api/review"),
      getJson<StepsReport>("/api/steps"),
      getJson<WorkflowGraph>("/api/workflow/graph"),
      loadInbox(),
    ]);
  if (STEPS_ROUTES.includes(r) && (force || !state.steps)) state.steps = await getJson<StepsReport>("/api/steps");
  const settingsWanted = inSettings(r) && (force || !state.settings);
  await Promise.all([
    settingsWanted
      ? getJson<SettingsState>("/api/settings").then(
          (s) => {
            state.settings = s;
            state.settingsError = undefined;
          },
          (error: Error) => {
            state.settingsError = error.message;
            return r === "settings" ? Promise.reject(error) : undefined;
          },
        )
      : undefined,
    r === "rental" ? loadRental(force).catch(() => undefined) : undefined,
  ]);
}

let stopWaitingForIdeas = () => {};
let shownRoute: Route | undefined;
const MACHINE_SECTIONS = ["gpu", "rentals"];
let shownPath: string | undefined;
function onRoute() {
  closeMore();
  if (route() !== "ideas") stopWaitingForIdeas();
  if (route() === "runs" && MACHINE_SECTIONS.includes(location.hash.slice(1)))
    history.replaceState(null, "", `${ROUTE_PATH.machine}${location.hash}`);
  if (route() === "settings") openSettingsPage();
  if (route() !== shownRoute) {
    if (shownRoute) closeDoors();
    defaultModes.clear();
    state.inboxAt = undefined;
    reviewPlaces = [];
    state.findingsShown = FINDINGS_PAGE;
    state.runAssetsShown = RUN_ASSETS_PAGE;
    state.runAssetsOpen.clear();
  }
  if (location.pathname !== shownPath) assetsShown = ASSET_PAGE;
  shownRoute = route();
  shownPath = location.pathname;
  const run = route() === "runs" ? filters().get("run") : null;
  if (run) {
    state.runOpen = run;
    state.runAssetsOpen.add(run.split("|")[0] ?? "");
    state.runFilter = "all";
    state.scrollToRun = run;
    hashToShow = "";
  }
  const loaded = load().catch((error) => toast(String(error), "error"));
  render();
  return loaded;
}

const IMAGE_REVIEW_ROUTES: Route[] = ["review", "waiting", "approved", "all"];
const routeLabel = (r: Route) => (isAppPage(r) ? APP_PAGES[r].label : r === "rental" ? "GPU rental" : placeOf(r).label);

const openAsset = () => (route() === "all" ? filters().get("asset") : null);
const ASSET_ROUTES: Route[] = ["gallery", "waiting", "approved", "all"];
const galleryAsset = () => (ASSET_ROUTES.includes(route()) && route() !== "all" ? filters().get("asset") : null);
const PRESET_STATUS: Partial<Record<Route, AssetStatus>> = { waiting: "waiting", approved: "approved" };
const reviewing = () => route() === "review" || openAsset() !== null;

type NavItem = Place & { route: Route; waits?: string; count?: number; tone?: string; tip?: string };
const runsTip = ({ failed, running }: Counts["runs"]) =>
  [failed ? `${failed} failed` : "", running ? `${running} running` : ""].filter(Boolean).join(" · ");
const waitingForYou = () => state.summary?.counts.review ?? 0;

function navItems(): NavItem[] {
  const c = state.summary?.counts;
  return [
    { ...PLACES.ideas, route: "ideas", waits: c?.directionsWaiting ? "A direction waits for you" : undefined },
    { ...PLACES.pipeline, route: "workflow" },
    { ...PLACES.review, route: "inbox", count: waitingForYou(), tone: "s-waiting-for-you" },
    { ...PLACES.assets, route: "gallery" },
    {
      ...PLACES.activity,
      route: "runs",
      count: c?.runs.failed || c?.runs.running || undefined,
      tone: c?.runs.failed ? "warn" : "live",
      tip: c ? runsTip(c.runs) : undefined,
    },
    { ...PLACES.settings, route: "settings" },
  ];
}

const countBadge = (item: NavItem) => (item.count ? `<span class="count ${item.tone ?? ""}">${item.count}</span>` : "");
const current = (on: boolean) => (on ? ` aria-current="page"` : "");

const PROJECT_ID = decodeURIComponent(BASE.slice("/p/".length));

const PROJECT_HUES = [190, 30, 130, 280, 350, 75, 230, 320];

function projectHue(id: string): number {
  const at = allProjects().findIndex((p) => p.id === id);
  return PROJECT_HUES[Math.max(at, 0) % PROJECT_HUES.length] as number;
}

const projectChip = (id: string) =>
  `<span class="project-chip" style="--chip-hue: ${projectHue(id)}" aria-hidden="true"></span>`;

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

const markOf = (project: Project) =>
  `<span class="project-mark" style="--chip-hue: ${projectHue(project.id)}" aria-hidden="true">${esc(initialsOf(project.name))}</span>`;

function waitingIn(id: string): number | undefined {
  if (id === state.summary?.project.id) return waitingForYou();
  return state.start?.projects.find((p) => p.id === id)?.waiting;
}

function projectCounts(id: string): string {
  const waiting = waitingIn(id);
  if (waiting === undefined) return `<span class="switcher-counts">…</span>`;
  return `<span class="switcher-counts${waiting ? " is-waiting" : ""}">${waiting ? `${waiting} waiting` : "nothing waits"}</span>`;
}

function projectShelf(id: string): string {
  const pictures = state.start?.projects.find((p) => p.id === id)?.pictures ?? [];
  const base = `/p/${encodeURIComponent(id)}`;
  return `<span class="switcher-shelf" aria-hidden="true">${pictures
    .map((path) => `<img loading="lazy" decoding="async" src="${smallIn(base, path, 160)}" alt="">`)
    .join("")}</span>`;
}

const thisProject = () => state.summary?.project ?? state.names?.projects.find((p) => p.id === PROJECT_ID);
const allProjects = () => (state.summary ?? state.names)?.projects ?? [];

function projectSwitcher(): string {
  const shown = thisProject();
  if (!shown) return "";
  const samePage = `${routeHref(route()).slice(BASE.length)}${location.hash}`;
  const projects = allProjects()
    .map(
      (p) =>
        `<li><a href="/p/${encodeURIComponent(p.id)}${samePage}"${p.id === shown.id ? ` aria-current="true"` : ""}>${markOf(p)}<span class="switcher-name"><b>${esc(p.name)}</b>${projectCounts(p.id)}</span>${projectShelf(p.id)}</a></li>`,
    )
    .join("");
  return `<details class="switcher"${state.switcherOpen ? " open" : ""}><summary id="project-switcher" aria-label="Project: ${esc(shown.name)}. Switch project">${projectChip(shown.id)}<b>${esc(shown.name)}</b><span class="switcher-caret" aria-hidden="true">▾</span></summary>
    <ul class="switcher-list">${projects}<li><a href="/welcome" data-wizard><span class="project-mark is-new" aria-hidden="true">+</span><span class="switcher-name"><b>New project</b></span></a></li></ul></details>`;
}

function toggleSwitcher(open: boolean) {
  state.switcherOpen = open;
  if (open)
    getJson<StartReport>("/api/start").then(
      (start) => {
        state.start = start;
        render();
      },
      () => undefined,
    );
}

function closeSwitcher() {
  state.switcherOpen = false;
  document.querySelector("#bar .switcher")?.removeAttribute("open");
  render();
}

function titleCounts(): string {
  const counts = state.summary?.counts;
  const parts = [
    counts?.states.running ? `${counts.states.running} running` : "",
    waitingForYou() ? `${waitingForYou()} waiting for you` : "",
  ].filter(Boolean);
  return parts.length ? `(${parts.join(" · ")}) ` : "";
}

function machinePulse(): string {
  const m = state.monitor;
  const live = state.live;
  const running = state.summary?.counts.states.running ?? 0;
  const forgotten = state.summary?.counts.forgottenRentals ?? 0;
  const gpu = m ? (m.gpu.busy ? m.gpu.detail || "busy" : "idle") : "checking";
  const rented = forgotten ? `${forgotten} rented GPU forgotten` : state.summary?.rentals ? "rental on" : "rental off";
  const runner = live ? `runner ${running} running` : "runner reconnecting";
  const tone = !live ? "is-down" : forgotten ? "is-hot" : m?.gpu.busy ? "is-busy" : "";
  return `<a class="machine-pulse ${tone}${forgotten ? " has-forgotten" : ""}" href="${ROUTE_PATH.machine}" data-nav aria-label="Machine: GPU ${esc(gpu)}, ${esc(rented)}, ${esc(runner)}" data-tip="GPU ${esc(gpu)} · ${esc(rented)} · ${esc(runner)}"><i aria-hidden="true"></i><span>${forgotten ? `${forgotten} forgotten` : "machine"}</span></a>`;
}

function primaryLink(item: NavItem, here: Route): string {
  const on = placeOf(here).label === item.label;
  return `<a href="${ROUTE_PATH[item.route]}" data-nav data-entry="${esc(item.label)}"${current(on)} data-tip="${esc(item.label)}${(item.waits ?? item.tip) ? ` · ${esc(item.waits ?? item.tip)}` : item.count ? ` · ${item.count}` : ""}">${icon(item.icon, "sm")}<span class="nav-label">${esc(item.label)}</span>${countBadge(item)}${item.waits ? `<span class="waits-dot" role="img" aria-label="${esc(item.waits)}"></span>` : ""}</a>`;
}

function projectMark(): string {
  const project = thisProject();
  return project ? markOf(project) : "";
}

const projectPicture = (project: string, path: string) =>
  `<span class="pic"><img loading="lazy" decoding="async" alt="" src="${smallIn(`/p/${encodeURIComponent(project)}`, path, 160)}"></span>`;

function sidebar(): string {
  const here = route();
  return `<div class="side-head">${projectMark()}</div>
    <nav class="side-nav" aria-label="Places">${navItems()
      .map((i) => primaryLink(i, here))
      .join("")}</nav>
    <div class="side-foot">${machinePulse()}</div>`;
}

const appBar = () => `${projectMark()}${projectSwitcher()}${machinePulse()}`;

const TABS_AT_EVERY_SIZE: PlaceId[] = ["activity"];
function placeTabs(): string {
  const here = route();
  const tabs = ROUTES.filter((r) => PAGE[r].tab && PAGE[r].place === PAGE[here].place);
  if (!tabs.length) return "";
  const wide = TABS_AT_EVERY_SIZE.includes(PAGE[here].place) ? " place-tabs" : "";
  return `<nav class="seg${wide}" aria-label="${esc(placeOf(here).label)} views">${tabs
    .map((r) => `<a href="${ROUTE_PATH[r]}" data-nav${current(r === here)}><span>${esc(PAGE[r].tab)}</span></a>`)
    .join("")}</nav>`;
}

const head = (tools = "") => `<div class="topbar"><h1>${esc(routeLabel(route()))}</h1>${tools}</div>${placeTabs()}`;
const waitingFor = (key: IconKey, message: string) =>
  `<div class="empty" role="status">${icon(key)}<p>${message}</p></div>`;

const painted = new WeakMap<HTMLElement, string>();
const FOCUS_KEYS = [
  "href",
  "data-action",
  "data-view",
  "data-filter",
  "data-value",
  "data-range",
  "data-lightbox",
  "data-index",
  "data-lb",
  "data-tag",
  "data-accent",
  "data-adjust-name",
  "data-remove-name",
  "data-drop-change",
  "data-batch",
  "data-fold",
];

function focusSelector(el: Element): string | undefined {
  if (el.id) return `#${CSS.escape(el.id)}`;
  const quoted = (value: string) => value.replace(/["\\]/g, "\\$&");
  if (el instanceof HTMLElement && el.dataset.go) return `[data-go="${el.dataset.go}"]`;
  const keys = FOCUS_KEYS.filter((k) => el.hasAttribute(k));
  return keys.length
    ? el.tagName.toLowerCase() + keys.map((k) => `[${k}="${quoted(el.getAttribute(k) ?? "")}"]`).join("")
    : undefined;
}

const STORE_IMAGE = /\/(?:img|file)\/([^?]+)/;

const storePathOf = (src: string): string | undefined => {
  const found = STORE_IMAGE.exec(new URL(src, location.href).pathname.slice(BASE.length));
  return found ? found[1].split("/").map(decodeURIComponent).join("/") : undefined;
};

async function loadProvenance(path: string) {
  state.provenance.set(path, "loading");
  const found = await getJson<Provenance>(`/api/provenance?path=${encodeURIComponent(path)}`).catch(
    () => "none" as const,
  );
  state.provenance.set(path, found);
  render();
  renderLightbox();
}

function provenancePanel(path: string | undefined, { namesTheRun = true } = {}): string {
  if (!path) return "";
  const known = state.provenance.get(path);
  if (known === undefined) void loadProvenance(path);
  const panel = (body: string) =>
    `<details class="provenance" ${state.provenanceOpen ? "open" : ""}><summary>Provenance</summary>${body}</details>`;
  if (known === undefined || known === "loading") return panel("");
  if (known === "none") return panel(`<p class="note">No generation record for this image.</p>`);
  const p = known;
  const details: [string, string | null][] = [
    ["Model", p.model && (p.revision ? `${p.model} @ ${p.revision}` : p.model)],
    ["Seed", p.seed === null ? null : String(p.seed)],
    ["Steps", p.steps === null ? null : String(p.steps)],
    ["Guidance", p.guidance === null ? null : String(p.guidance)],
    ["Size", p.width && p.height ? `${p.width} × ${p.height}` : null],
    ["References", p.references.join(", ") || null],
    ["Adapters", p.adapters.map((a) => `${a.name} ${a.sha256.slice(0, 12)}`).join(", ") || null],
    ["Rules", p.rules.join(" · ") || null],
    ["Stage", namesTheRun ? `${p.stage} · round ${p.round}` : null],
    ["Run", namesTheRun ? (p.stamp?.run ?? null) : null],
    ["Params hash", p.stamp ? p.stamp.params_sha256.slice(0, 12) : null],
    [
      "Tools",
      p.stamp
        ? [
            `${p.stamp.tool.name} ${p.stamp.tool.version}`,
            ...Object.entries(p.stamp.tool_versions).map((t) => t.join(" ")),
          ]
            .filter((tool, i, all) => all.indexOf(tool) === i)
            .join(", ")
        : null,
    ],
  ];
  const lost = p.stampMissing
    ? `<p class="note stamp-missing" role="note">${icon("alert", "sm")} This file carries no provenance of its own: it was made before files carried it, or saved again by another program. The details below come from the store.</p>`
    : "";
  const prompt = p.prompt
    ? `<div class="prompt-head"><span class="label">Prompt</span><button class="btn ghost" data-action="copy-prompt">${icon("copy", "sm")} Copy</button></div><pre class="prompt" data-keep-scroll="prompt">${esc(p.prompt)}</pre>`
    : `<p class="note">No prompt recorded for this image.</p>`;
  return `<details class="provenance" data-path="${esc(path)}" ${state.provenanceOpen ? "open" : ""}><summary>Provenance</summary>${lost}${prompt}<dl>${details
    .filter(([, value]) => value)
    .map(([label, value]) => `<dt>${label}</dt><dd>${esc(value)}</dd>`)
    .join("")}</dl>${p.rerun ? rerunButton(p.asset, p.stage, p.round) : ""}</details>`;
}

async function copyPrompt(target: HTMLElement) {
  const path = target.closest<HTMLElement>(".provenance")?.dataset.path;
  const known = path ? state.provenance.get(path) : undefined;
  if (!known || typeof known === "string" || !known.prompt) return;
  await navigator.clipboard.writeText(known.prompt).then(
    () => toast("Prompt copied"),
    () => toast("The browser refused the clipboard: select the prompt and copy it"),
  );
}

const keptSource = new WeakMap<Element, string>();

function replaceKeepingUnchanged(region: HTMLElement, html: string) {
  if (!html.includes("data-keep=")) {
    region.innerHTML = html;
    return;
  }
  const fresh = document.createElement("template");
  fresh.innerHTML = html;
  const shown = new Map([...region.querySelectorAll<HTMLElement>("[data-keep]")].map((el) => [el.dataset.keep, el]));
  const places: [Comment, HTMLElement][] = [];
  for (const made of fresh.content.querySelectorAll<HTMLElement>("[data-keep]")) {
    const source = made.outerHTML;
    const was = shown.get(made.dataset.keep);
    if (!was || keptSource.get(was) !== source) {
      keptSource.set(made, source);
      continue;
    }
    shown.delete(made.dataset.keep);
    const place = document.createComment("");
    made.replaceWith(place);
    places.push([place, was]);
  }
  if (!places.length) {
    region.replaceChildren(fresh.content);
    return;
  }
  const stale = [...region.childNodes];
  region.append(fresh.content);
  for (const [place, was] of places) place.replaceWith(was);
  for (const child of stale) child.remove();
}

function leaveComment(left: string, box?: HTMLTextAreaElement) {
  if (box) {
    box.readOnly = true;
    box.focus({ preventScroll: true });
  }
  const [asset, round] = left.split("|");
  const wasSent = state.pending?.asset === asset && state.pending.round === round;
  const written = state.drafts[left];
  if (wasSent || !written || !reviewing()) return;
  const kept = written.text ? " Your comment was not sent. It is kept with that image." : "";
  const next = box ? " Click the comment box to write about the image shown now." : "";
  if (kept || next) toast(`The page moved on from ${asset}.${kept}${next}`, "error");
}

for (const startsAgain of ["pointerdown", "focusout"])
  document.addEventListener(startsAgain, ({ target }) => {
    if (target instanceof HTMLTextAreaElement && target.id === "comment-text") target.readOnly = false;
  });

function patch(region: HTMLElement, html: string) {
  if (painted.get(region) === html) return;
  const active = document.activeElement;
  const focused =
    (active instanceof HTMLElement || active instanceof SVGElement) && active !== region && region.contains(active)
      ? active
      : undefined;
  const selector = focused ? focusSelector(focused) : undefined;
  const nth = focused && selector ? [...region.querySelectorAll(selector)].indexOf(focused) : -1;
  const typed =
    focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement
      ? { value: focused.value, caret: focused.selectionStart, end: focused.selectionEnd, readOnly: focused.readOnly }
      : undefined;
  const scrolled = [...region.querySelectorAll<HTMLElement>("[data-keep-scroll]")].map((e) => ({
    key: e.dataset.keepScroll,
    top: e.scrollTop,
    left: e.scrollLeft,
  }));
  replaceKeepingUnchanged(region, html);
  painted.set(region, html);
  for (const was of scrolled)
    region.querySelector<HTMLElement>(`[data-keep-scroll="${was.key}"]`)?.scrollTo(was.left, was.top);
  const again = selector ? region.querySelectorAll<HTMLElement>(selector)[nth] : undefined;
  const commented = focused?.dataset.belongsTo;
  if (!again) {
    if (commented) leaveComment(commented);
    const row = focused?.closest<HTMLElement>("[data-batch-row]")?.dataset.batchRow;
    const now = row === undefined ? null : region.querySelector<HTMLElement>(`[data-batch-row="${CSS.escape(row)}"]`);
    (now?.querySelector<HTMLElement>(".btn") ?? now)?.focus({ preventScroll: true });
    return;
  }
  if (commented && again instanceof HTMLTextAreaElement && again.dataset.belongsTo !== commented) {
    leaveComment(commented, again);
  } else if (typed && focused?.id && (again instanceof HTMLInputElement || again instanceof HTMLTextAreaElement)) {
    const wasTakenOver = Boolean(commented && again.value && again.value !== typed.value);
    if (!commented) again.value = typed.value;
    again.readOnly = typed.readOnly || wasTakenOver;
    again.focus({ preventScroll: true });
    if (typed.caret !== null) again.setSelectionRange(typed.caret, typed.end);
  } else again.focus({ preventScroll: true });
}

function refreshAgo() {
  for (const el of document.querySelectorAll("[data-ago]"))
    el.textContent = state.lastUpdate ? ago(state.lastUpdate) : "…";
}

let aControlIsPressed = false;
let redrawWaitsForTheRelease = false;

function releaseThePress() {
  aControlIsPressed = false;
  if (redrawWaitsForTheRelease) setTimeout(render);
}

document.addEventListener(
  "pointerdown",
  (event) => {
    releaseThePress();
    aControlIsPressed = event.button === 0 && Boolean((event.target as Element).closest?.("button, a, summary"));
  },
  true,
);
for (const released of ["pointerup", "pointercancel", "dragend", "contextmenu", "keydown"])
  window.addEventListener(released, releaseThePress, true);
window.addEventListener("blur", releaseThePress);

function render() {
  if (aControlIsPressed) {
    redrawWaitsForTheRelease = true;
    return;
  }
  redrawWaitsForTheRelease = false;
  announceBatches();
  const views: Record<Route, () => string> = {
    ideas: ideasView,
    qa: qaView,
    runs: activityView,
    machine: machineView,
    workflow: workflowView,
    review: reviewView,
    inbox: inboxView,
    waiting: galleryView,
    approved: galleryView,
    all: () => (openAsset() !== null ? reviewView() : galleryView()),
    gallery: galleryView,
    settings: styleView,
    rental: () => settingsShell("rental", rentalBody(state.settings?.rental.canAct ?? false)),
    projects: () =>
      !state.settings && state.settingsError
        ? settingsShell("projects", storageErrorPanel(state.settingsError))
        : appSettingsView("projects", (s) =>
            projectsBody(s, {
              current: projectInAddress() ?? PROJECT_ID,
              opened: (fold) => state.openFolds.has(fold),
              mark: (id, name) => markOf({ id, name }),
              picture: projectPicture,
            }),
          ),
    access: () => appSettingsView("access", (s) => accessBody(s, projectInAddress(), ROUTE_PATH.rental)),
    style: styleView,
  };
  const r = route();
  app.classList.toggle("review-page", reviewing());
  regions.main.setAttribute("aria-label", routeLabel(r));
  const project = thisProject();
  if (project) document.documentElement.style.setProperty("--chip-hue", String(projectHue(project.id)));
  patch(regions.side, sidebar());
  patch(regions.bar, appBar());
  const keepTurntable = heldInTurntable();
  const keepGrid = { focus: focusedInGrid(), scroll: scrollY };
  const canDraw = state.summary !== undefined || state.summaryTried || onGrid();
  patch(regions.main, canDraw ? views[r]() : `${head()}${waitingFor("live", "Loading…")}`);
  coverList();
  followFocus();
  showGrid(keepGrid);
  keepCurrentInFilm();
  dockTurntables(keepTurntable);
  settleVersionRow();
  const run =
    state.scrollToRun &&
    [...document.querySelectorAll<HTMLElement>(".run[data-run]")].find((el) => el.dataset.run === state.scrollToRun);
  if (run) {
    state.scrollToRun = undefined;
    (run.querySelector(".step-actions") ?? run).scrollIntoView({ block: "center" });
  }
  showHash();
  rememberWhatIsShown();
  refreshAgo();
  if (reviewing()) updateTagHints();
  document.title = `${titleCounts()}${[routeLabel(r), project?.name ?? "", (state.summary ?? state.names)?.title ?? "thurcast"].filter(Boolean).join(" · ")}`;
}

function sparkPath(values: number[], width: number, height: number): { line: string; area: string } {
  const top = Math.max(...values, 1);
  const step = width / Math.max(values.length - 1, 1);
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${(height - (v / top) * (height - 8)).toFixed(1)}`);
  return { line: `M${points.join(" L")}`, area: `M0,${height} L${points.join(" L")} L${width},${height}Z` };
}

function chart(hourly: number[]): string {
  const values = hourly.slice(-state.chartRange);
  const width = 600;
  const height = 160;
  const { line, area } = sparkPath(values, width, height);
  const step = width / values.length;
  const peak = Math.max(...values, 0);
  let picked = "";
  const hits = values
    .map((v, i) => {
      const hoursAgo = values.length - i - 1;
      const label = `${hoursAgo}–${hoursAgo + 1} h ago: ${v} images`;
      if (hoursAgo === state.chartPick) picked = label;
      return `<rect class="hit ${hoursAgo === state.chartPick ? "on" : ""}" data-pick="${hoursAgo}" data-readout="${label}" x="${(i * step).toFixed(1)}" y="0" width="${step.toFixed(1)}" height="${height}"><title>${label}</title></rect>`;
    })
    .join("");
  return `<div class="chart-box"><svg class="chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Images per hour over the last ${state.chartRange === 24 ? "24 hours" : "7 days"}, peak ${peak} per hour">
    <defs><linearGradient id="ember-fade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ff6b2c" stop-opacity=".5"/><stop offset="1" stop-color="#ff6b2c" stop-opacity="0"/></linearGradient></defs>
    <g class="grid"><line x1="0" y1="8" x2="${width}" y2="8"/><line x1="0" y1="84" x2="${width}" y2="84"/><line x1="0" y1="${height}" x2="${width}" y2="${height}"/></g>
    <path class="area" d="${area}"/><path class="line" d="${line}"/>${hits}</svg>
    <span class="chart-scale mono">${peak} / h</span></div>
    <div class="axis mono"><span>${state.chartRange === 24 ? "24 h" : "7 days"} ago</span><span>now</span></div>
    <div class="chart-readout mono">${esc(picked || "Point at the chart to read one hour")}</div>`;
}

function ring(fraction: number): string {
  const pct = Math.round(fraction * 100);
  return `<div class="ring" style="background:conic-gradient(var(--ember) 0 ${pct}%, var(--line) ${pct}% 100%)"><b>${pct}%</b></div>`;
}

function thumb(path: string, tag: string, group: string, index: number): string {
  return `<button class="thumb" data-lightbox="${esc(group)}" data-index="${index}"><img loading="lazy" src="${img(path)}" alt="${esc(tag)}"><span class="tag">${esc(tag)}</span></button>`;
}

function gpuSection(): string {
  const m = state.monitor;
  const c = state.summary?.counts;
  const range = `<div class="chips" role="group" aria-label="Chart range"><button class="chip" aria-pressed="${state.chartRange === 24}" data-range="24">24 h</button><button class="chip" aria-pressed="${state.chartRange === 168}" data-range="168">7 d</button></div>`;
  if (!m) return `<section id="gpu" aria-label="GPU and queue">${waitingFor("live", "Connecting…")}</section>`;
  const cov = m.coverage;
  const pctOf = (n: number) => (cov.total ? (n / cov.total) * 100 : 0);
  const hourly = m.throughput.hourly;
  const previousHour = hourly.at(-2) ?? 0;
  const delta = m.throughput.lastHour - previousHour;
  const progress = m.pipeline.currentProgress;
  const kinds = Object.entries(cov.byKind).sort((a, b) => a[0].localeCompare(b[0]));
  const latestGroup = m.latest.map((i) => ({ src: img(i.path), label: `${i.asset} · ${i.round} · ${i.view}` }));
  lightboxGroups.latest = latestGroup;
  const queueRow = (r: QueueRow) =>
    `<li class="${r.state}"><span class="s"></span><span>${esc(r.name)}</span><span class="mono">${r.present}/${r.expected}</span></li>`;
  const doneRows = m.pipeline.rows.filter((r) => r.state === "done");
  const openRows = m.pipeline.rows.filter((r) => r.state !== "done");
  const device = deviceView();
  const gpuCard = device
    ? ""
    : `<div class="card"><div class="label">${icon("gpu", "sm")} GPU</div>
        <div class="gpu" style="margin-top:8px"><span class="sw ${m.gpu.busy ? "s-busy" : "s-idle"}">${icon("gpu")}</span><div><b>${m.gpu.busy ? "In use" : "Idle"}</b> <span class="muted">${m.gpu.users.length ? `by ${m.gpu.users.length} process${m.gpu.users.length > 1 ? "es" : ""}` : ""}</span><div class="mono">${esc(m.gpu.detail)}</div></div></div>
        ${m.gpu.users.map((u) => `<div class="mono" style="margin-top:6px">${u.pid} · ${esc(u.command)}</div>`).join("")}</div>`;
  const coverage = `<div class="grid-2">
    <div class="card"><div class="label">${icon("coverage", "sm")} Coverage</div><div class="kpi">${cov.covered}<small> / ${cov.total}</small></div>
      <div class="bar"><i style="width:${pctOf(cov.covered)}%;background:var(--moss)"></i><i style="width:${pctOf(cov.partial)}%;background:var(--gold)"></i></div>
      <div class="mono note">${cov.covered} covered · ${cov.partial} partial · ${cov.missing} missing</div></div>
    <div class="card"><div class="label">${icon("coverage", "sm")} By kind</div>
      <table class="kinds"><tr><th><span class="sr-only">icon</span></th><th scope="col">kind</th><th class="meter"><span class="sr-only">share covered</span></th><th scope="col" class="num">covered</th><th scope="col" class="num extra">partial</th><th scope="col" class="num extra">missing</th></tr>
      ${kinds
        .map(([kind, counts]) => {
          const total = (counts.covered ?? 0) + (counts.partial ?? 0) + (counts.missing ?? 0) || 1;
          return `<tr><td>${kindBadge(kind, "sm")}</td><td>${esc(kind)}</td><td class="meter"><div class="bar"><i style="width:${((counts.covered ?? 0) / total) * 100}%;background:var(--moss)"></i><i style="width:${((counts.partial ?? 0) / total) * 100}%;background:var(--gold)"></i></div></td><td class="num">${counts.covered ?? 0}<span class="faint"> / ${total}</span></td><td class="num extra">${counts.partial ?? 0}</td><td class="num extra">${counts.missing ?? 0}</td></tr>`;
        })
        .join("")}</table></div>
  </div>`;
  const queue = `<div class="cards">
    <div class="card"><div class="label">${icon("chart", "sm")} Last hour</div><div class="kpi">${m.throughput.lastHour}<small> images</small></div>
      <div class="mono note ${delta >= 0 ? "up" : "down"}">${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)} vs. the hour before</div></div>
    <div class="card"><div class="label">${icon("queue", "sm")} Left in queue</div><div class="kpi">${m.pipeline.remaining}<small> images</small></div>
      <div class="mono note">${openRows.length} manifests to run · ${m.throughput.total} drawn</div></div>
    ${gpuCard}
    <div class="card"><div class="label">${icon("qa", "sm")} QA</div>
      <div class="kpi">${c?.openFindings ?? 0}<small> open findings</small></div>
      <div class="mono note">${c?.waitingQa ?? 0} assets wait for QA</div><a class="link-row" href="${ROUTE_PATH.qa}" data-nav>Open the findings ${icon("next", "sm")}</a></div>
  </div>
  <div class="grid-2">
    <div class="card"><div class="label">${icon("chart", "sm")} Images per hour</div>${range}${chart(hourly)}</div>
    <div class="card"><div class="label">${icon("queue", "sm")} Running now</div>
      <div class="batch">${ring(progress?.expected ? progress.present / progress.expected : 0)}
        <div><div class="batch-name">${esc(m.pipeline.current ?? "nothing running")}</div><div class="mono">${progress ? `${progress.present} of ${progress.expected} images` : ""}</div><div class="mono">queue from ${esc(m.pipeline.source)}</div></div></div>
      <ul class="queue" data-keep-scroll="queue" aria-label="Manifests left to run">${openRows.map(queueRow).join("") || `<li class="done"><span class="s"></span><span>Nothing is queued</span><span></span></li>`}</ul>
      ${doneRows.length ? `<details class="fold" data-fold="doneRowsOpen" ${state.doneRowsOpen ? "open" : ""}><summary>${doneRows.length} manifest${doneRows.length > 1 ? "s" : ""} done</summary><ul class="queue" data-keep-scroll="done">${doneRows.map(queueRow).join("")}</ul></details>` : ""}</div>
  </div>
  <div class="card"><div class="label">${icon("images", "sm")} Latest images</div>
    <div class="strip reel" data-keep-scroll="latest">${m.latest.map((i, n) => thumb(i.path, `${i.asset} · ${i.round} · ${i.view} · ${time(i.mtime)}`, "latest", n)).join("")}</div></div>`;
  return `<section id="gpu" aria-label="GPU and queue">${machineFold("machine:gpu", "GPU and queue", queue)}</section>
  ${machineFold("machine:coverage", "Coverage by kind", coverage)}
  ${device ? machineFold("machine:device", "Device details", device) : ""}`;
}

const sectionHead = (id: string, title: string, tools = "") =>
  `<div class="section-head"><h2 class="section" id="${id}-title">${esc(title)}</h2>${tools}</div>`;

function runCounts(): string {
  const counts = headCounts((state.steps?.assets ?? []).flatMap((asset) => asset.runs));
  return counts ? `<p class="head-counts muted">${counts}</p>` : "";
}

function activityView(): string {
  return `${head(runCounts() + startRunButton())}${runsSection()}`;
}

function machineSummary(): string {
  const rentals = state.steps?.rentals;
  const live = state.live;
  const running = state.summary?.counts.states.running ?? 0;
  const share = rentals?.ceiling ? Math.min(100, (rentals.spent / rentals.ceiling) * 100) : 0;
  const spend = rentals
    ? `<div class="card machine-card"><div class="label">Spent on rented GPUs</div><div class="row machine-money"><span class="kpi">${money(rentals.spent)}</span>${rentals.ceiling === null ? "" : `<span class="muted">of a ${money(rentals.ceiling)} ceiling</span>`}</div><div class="bar" role="img" aria-label="${Math.round(share)} % of the ceiling spent"><i style="width:${share}%;background:var(--state-done-ink)"></i></div><a class="link-row" href="${ROUTE_PATH.rental}" data-nav>GPU rental settings ${icon("next", "sm")}</a></div>`
    : "";
  const gpu = state.monitor?.gpu;
  const queued = state.summary?.counts.states.queued ?? 0;
  const localGpu = `<div class="card machine-card"><div class="label">Local GPU</div><span class="kpi">${gpu ? (gpu.busy ? "in use" : "idle") : "…"}</span><span class="muted">${queued} queued behind it · one GPU stage at a time</span></div>`;
  const runner = `<div class="card machine-card"><div class="label">Runner</div><span class="kpi">${running} running</span><span class="badge s-${live ? "done" : "failed"}">${live ? "reachable" : "reconnecting"}</span></div>`;
  return `<div class="cards machine-summary">${spend}${localGpu}${runner}</div>`;
}

function machineFold(key: string, title: string, body: string): string {
  return `<details class="fold machine-fold" data-keep-open="${key}"${state.openFolds.has(key) ? " open" : ""}><summary>${esc(title)}</summary>${body}</details>`;
}

function machineView(): string {
  return `${head(`<p class="head-counts muted">The machines and what they cost.</p>${startRunButton()}`)}${machineSummary()}${rentalsSection()}${gpuSection()}`;
}

function accountSpend(accounts: Rentals["accounts"]): string {
  if (accounts.length < 2) return "";
  const row = (account: Rentals["accounts"][number]) =>
    `<li data-account="${esc(account.id)}"><span class="ellipsis"><b>${esc(account.label)}</b> <span class="mono">${esc(account.provider)}</span></span><span class="mono">${money(account.spent)} spent${account.ceiling === null ? "" : ` of ${money(account.ceiling)}`}${account.enabled ? "" : " · off"}</span></li>`;
  return `<section class="card account-spend" aria-label="Spend per account">
    <div class="label">Spend per account</div>
    <ul class="rental-list">${accounts.map(row).join("")}</ul>
  </section>`;
}

function rentalsSection(): string {
  const report = state.steps;
  const rentals = report ? rentalsCard(report.rentals) : "";
  const accounts = report ? accountSpend(report.rentals.accounts) : "";
  const empty = !report
    ? waitingFor("queue", "Loading the rented GPUs…")
    : rentals || accounts
      ? ""
      : `<p class="mono note">No GPU rented yet.</p>`;
  return `<section id="rentals" aria-label="Rented GPUs and spend per account">${machineFold("machine:rentals", "Rented GPUs and spend per account", `<div class="grid-2">${rentals}${accounts}</div>${empty}`)}</section>`;
}

type LargerPicture = { src: string; label: string; view?: string };
const lightboxGroups: Record<string, LargerPicture[]> = {};

function filters(): URLSearchParams {
  return new URLSearchParams(location.search);
}

const OF_ONE_ASSET = ["version", "round", "compare", "picture"];
const comparedPair = () => (galleryAsset() === null ? null : filters().get("compare"));

function hrefHere(changes: Record<string, string | null>): string {
  const params = filters();
  for (const [key, value] of Object.entries(changes)) value === null ? params.delete(key) : params.set(key, value);
  return `${location.pathname}?${params}`;
}

function pointAt(params: URLSearchParams, { asset, batch, stage }: InboxItem) {
  params.set("asset", asset);
  params.set("batch", batch);
  params.set("stage", stage);
}

const itemOf = (key: string | undefined) => waitingItems().find(({ item }) => tileKey(item) === key)?.item;

function pickInInbox(item: InboxItem | undefined) {
  if (!item) return;
  state.inboxAt = tileKey(item);
  state.compared = undefined;
  state.inboxStill = false;
  state.inboxView = 0;
  const params = filters();
  pointAt(params, item);
  history.replaceState(null, "", `${location.pathname}?${params}`);
  render();
}

function setFilter(key: string, value: string | undefined) {
  const params = withPresetStatus(filters());
  if (value === undefined || value === "" || params.get(key) === value) params.delete(key);
  else params.set(key, value);
  if (key === "type") for (const opened of ["asset", "batch", "stage", "model", "list"]) params.delete(opened);
  history.replaceState(null, "", `${location.pathname}${params.size ? `?${params}` : ""}`);
  state.findingsShown = FINDINGS_PAGE;
  assetsShown = ASSET_PAGE;
  render();
}

function qaView(): string {
  const items = state.findings;
  if (!items) return `${head()}${waitingFor("qa", "Loading findings…")}`;
  const f = filters();
  const status = f.get("status") ?? "open";
  const severity = f.get("severity");
  const kind = f.get("kind");
  const query = (f.get("q") ?? "").toLowerCase();
  const redrawn = f.get("redrawn") === "1";
  const statusOf = (x: Finding) => (x.open ? "open" : (x.status ?? ""));
  const matches = items.filter(
    (x) =>
      (status === "all" || statusOf(x) === status) &&
      (!severity || x.severity === severity) &&
      (!kind || x.kind === kind) &&
      (!redrawn || Boolean(x.redraw?.image)) &&
      (!query || `${x.asset} ${x.what ?? ""} ${x.fix ?? ""} ${x.id}`.toLowerCase().includes(query)),
  );
  const countBy = (pred: (x: Finding) => boolean) => items.filter(pred).length;
  const kinds = [...new Set(items.map((x) => x.kind).filter(Boolean))].sort() as string[];
  const shown = matches.slice(0, state.findingsShown);
  for (const x of shown)
    lightboxGroups[`f-${x.id}`] = [x.image, x.redraw?.image].filter(Boolean).map((p, i) => ({
      src: img(p as string),
      label: `${x.asset} · ${x.view ?? ""} · ${i ? `redraw ${x.redraw?.round}` : `flagged ${x.round}`}`,
    }));
  const open = countBy((x) => x.open);
  const lead = open ? `${open} ${open === 1 ? "finding is" : "findings are"} open.` : "No finding is open.";
  const statusButton = ([key, label, pred]: [string, string, (x: Finding) => boolean]) =>
    `<button aria-pressed="${status === key}" data-filter="status" data-value="${key}">${label} ${countBy(pred)}</button>`;
  const narrowed = [severity, kind, redrawn ? "1" : "", status === "all" ? "all" : ""].filter(Boolean).length;
  return `
  ${head(`<p class="head-counts muted">${lead}</p><span class="sr-only" role="status">${matches.length} of ${items.length} findings shown</span>${startRunButton()}`)}
  <div class="filters finding-tools">
    <label class="search">${icon("search", "sm")}<input type="search" id="finding-search" aria-label="Search findings" placeholder="Search asset or text" enterkeyhint="search" value="${esc(f.get("q") ?? "")}"></label>
    <div class="segmented" role="group" aria-label="Status">${(
      [
        ["open", "Open", (x: Finding) => x.open],
        ["closed", "Closed", (x: Finding) => x.status === "closed"],
        ["accepted", "Accepted", (x: Finding) => x.status === "accepted"],
      ] as [string, string, (x: Finding) => boolean][]
    )
      .map(statusButton)
      .join("")}</div>
    <details class="fold finding-filters" data-keep-open="finding-filters"${state.openFolds.has("finding-filters") ? " open" : ""}><summary>Filters${narrowed ? ` · ${narrowed}` : ""}</summary>
    <div class="filter-row" data-keep-scroll="severity" role="group" aria-label="Severity and kind">
    <button class="chip" aria-pressed="${status === "all"}" data-filter="status" data-value="all">all ${items.length}</button>
    ${(["major", "medium", "minor"] as const).map((s) => `<button class="chip sev-${s}" aria-pressed="${severity === s}" data-filter="severity" data-value="${s}">${icon(s, "sm")} ${s} ${countBy((x) => x.severity === s && (status === "all" || statusOf(x) === status))}</button>`).join("")}
    <select id="finding-kind" aria-label="Kind"><option value="">${"all kinds"}</option>${kinds.map((k) => `<option ${k === kind ? "selected" : ""}>${esc(k)}</option>`).join("")}</select>
    <button class="chip" aria-pressed="${redrawn}" data-filter="redrawn" data-value="1">${icon("eye", "sm")} redrawn only</button></div></details>
  </div>
  ${shown.length ? `<div class="finding-list">${shown.map(findingCard).join("")}</div>` : `<div class="empty">${icon("empty")}<p>No finding matches these filters.</p></div>`}
  ${matches.length > shown.length ? `<div class="more"><button class="btn ghost" data-action="more">Show ${Math.min(FINDINGS_PAGE, matches.length - shown.length)} more</button></div>` : ""}`;
}

function findingCard(x: Finding): string {
  const before = x.image;
  const after = x.redraw?.image;
  const visual =
    before && after
      ? `<div class="compare"><img src="${img(before)}" alt="before" loading="lazy"><img class="after" src="${img(after)}" alt="after" loading="lazy"><span class="handle"></span><span class="lbl l">before · ${esc(x.round)}</span><span class="lbl r">after · ${esc(x.redraw?.round)}</span><input type="range" min="0" max="100" value="50" aria-label="compare before and after" data-compare></div>`
      : before || after
        ? `<button class="thumb" data-lightbox="f-${esc(x.id)}" data-index="0"><img loading="lazy" src="${img((before ?? after) as string)}" alt=""><span class="tag">${before ? `flagged · ${esc(x.round)}` : `redraw · ${esc(x.redraw?.round)}`}</span></button>`
        : `<div class="thumb empty" style="display:grid;place-items:center;cursor:default">${icon("images")}<span class="mono">no image file</span></div>`;
  const statusClass = x.open ? "status-open" : `status-${x.status}`;
  const redraw = !x.redraw
    ? `<span class="muted">not queued for a redraw yet: no new prompt exists</span>`
    : `${x.redraw.image ? "redrawn in" : "queued for"} <b>${esc(x.redraw.round)}</b>${x.open && x.redraw.image ? ` <span class="muted">· waiting for QA to recheck</span>` : ""}`;
  const picture = before ?? after;
  const opened = state.openFolds.has(`finding:${x.id}`);
  return `<details class="finding-row" id="finding-${esc(x.id)}" data-keep-open="finding:${esc(x.id)}"${opened ? " open" : ""}>
    <summary>${picture ? `<img class="finding-pic" loading="lazy" src="${img(picture)}" alt="">` : `<span class="finding-pic" aria-hidden="true">${icon("images", "sm")}</span>`}<b>${esc(x.asset)}</b><span class="muted ellipsis finding-what">${esc((x.what ?? "no description in the findings file").replace(/\.$/, ""))}</span><span class="chip sev-${esc(x.severity)}">${esc(x.severity)}</span></summary>
    <article class="finding">
    <div>${visual}</div>
    <div>
      <h3>${kindIcon(x.kind)}${esc(x.asset)} ${x.view ? `<span class="chip">${esc(x.view)}</span>` : ""}<span class="chip sev-${esc(x.severity)}">${icon((["major", "medium", "minor"].includes(x.severity ?? "") ? x.severity : "minor") as IconKey, "sm")} ${esc(x.severity)}</span><span class="chip ${statusClass}">${icon(x.open ? "hourglass" : "approved", "sm")} ${esc(x.status)}</span><span class="mono">pass ${esc(x.pass ?? "?")} · ${esc(x.id)}</span></h3>
      <p class="what">${esc((x.what ?? "no description in the findings file").replace(/\.$/, ""))}.</p>
      <dl class="kv"><dt>requested change</dt><dd>${esc(x.fix ?? "none recorded")}</dd><dt>redraw</dt><dd>${redraw}</dd></dl>
      ${x.redraw?.prompt ? `<details class="prompt"><summary>${icon("prompt", "sm")} Prompt used <span class="mono">${esc(x.redraw.promptSource)}</span></summary><p>${esc(x.redraw.prompt)}</p></details>` : x.redraw ? `<p class="mono">no prompt found for this round in the manifests</p>` : ""}
    </div></article></details>`;
}

type AssetStatus = "to-review" | "partly" | "waiting" | "approved" | "not-ready";
type QaStatus = "open" | "closed" | "none";
type Asset = ReviewItem & { status: AssetStatus; qa: QaStatus; qaReview: "passed" | "waiting" | "unknown" };
const STATUS_LABEL: Record<AssetStatus, string> = {
  "to-review": "To review",
  partly: "Partly approved",
  waiting: "Waiting on a redraw",
  approved: "Approved",
  "not-ready": "Not through QA",
};
const STATUS_STATE: Record<AssetStatus, ChipState> = {
  "to-review": "waiting-for-you",
  partly: "waiting-for-you",
  waiting: "queued",
  approved: "done",
  "not-ready": "blocked",
};
const statusChip = (status: AssetStatus) =>
  `<span class="badge state-chip s-${STATUS_STATE[status]}" data-state="${STATUS_STATE[status]}" data-review-status="${status}">${STATUS_LABEL[status]}</span>`;
const QA_LABEL: Record<QaStatus, string> = { open: "Open findings", closed: "Findings closed", none: "No findings" };

function allAssets(): Asset[] {
  const review = state.review;
  if (!review) return [];
  const findingsOf = new Map<string, Finding[]>();
  for (const f of state.findings ?? []) findingsOf.set(f.asset, [...(findingsOf.get(f.asset) ?? []), f]);
  const tagged = (items: ReviewItem[], group: AssetStatus, qaReview: Asset["qaReview"] = "unknown"): Asset[] =>
    items.map((item) => {
      const found = findingsOf.get(item.asset) ?? [];
      const someApproved = Object.values(item.views).some((v) => v.approved);
      const status = someApproved && (group === "to-review" || group === "not-ready") ? "partly" : group;
      return { ...item, status, qa: found.some((f) => f.open) ? "open" : found.length ? "closed" : "none", qaReview };
    });
  return [
    ...tagged(review.toReview, "to-review", "passed"),
    ...tagged(review.approved, "approved"),
    ...tagged(review.commented, "waiting"),
    ...tagged(review.openFindings, "not-ready"),
    ...tagged(review.waitingQa, "not-ready", "waiting"),
  ].sort((a, b) => a.asset.localeCompare(b.asset));
}

function filteredAssets(): Asset[] {
  const f = filters();
  const status = f.get("status") ?? PRESET_STATUS[route()];
  const qa = f.get("qa");
  const kind = f.get("kind");
  const chip = f.get("state");
  const query = (f.get("q") ?? "").toLowerCase();
  const only = new Set((f.get("assets") ?? "").split(",").filter(Boolean));
  return allAssets().filter(
    (a) =>
      (!only.size || only.has(a.asset)) &&
      (!chip || boardRow(a.asset)?.state === chip) &&
      (!status || a.status === status) &&
      (!qa || a.qa === qa) &&
      (!kind || a.kind === kind) &&
      (!query || a.asset.toLowerCase().includes(query)),
  );
}

function withPresetStatus(params: URLSearchParams): URLSearchParams {
  const preset = PRESET_STATUS[route()];
  if (ASSET_ROUTES.includes(route()) && params.has("filter")) {
    params.delete("filter");
    if (preset && !params.has("status")) params.set("status", preset);
  }
  return params;
}

function assetHref(asset?: string, page: "all" | "gallery" = "all"): string {
  const params = withPresetStatus(filters());
  if (asset) params.set("asset", asset);
  else for (const opened of ["asset", "stage", "model"]) params.delete(opened);
  for (const ofOneAsset of OF_ONE_ASSET) params.delete(ofOneAsset);
  return routeHref(page, Object.fromEntries(params));
}

function filteredWithOpenAsset(): Asset[] {
  const matches = filteredAssets();
  const wanted = openAsset();
  const outside =
    wanted !== null && !matches.some((a) => a.asset === wanted)
      ? allAssets().find((a) => a.asset === wanted)
      : undefined;
  return outside ? [...matches, outside].sort((a, b) => a.asset.localeCompare(b.asset)) : matches;
}

function reviewQueue(): ReviewItem[] {
  if (route() === "all") return filteredWithOpenAsset();
  const pending = state.pending;
  const rigPoseToReview = (state.review?.rigPose ?? []).filter((i) => !i.last);
  return [...(state.review?.toReview ?? []), ...rigPoseToReview]
    .filter((i) => !(pending && pending.asset === i.asset && pending.round === i.round))
    .sort((a, b) => b.newest - a.newest);
}

function showAsset(asset: string, round: string) {
  state.reviewKey = `${asset}|${round}`;
  if (route() === "inbox" && filters().get("asset") !== asset) {
    const params = filters();
    params.set("asset", asset);
    params.delete("batch");
    params.delete("stage");
    state.inboxView = 0;
    history.replaceState(null, "", `${location.pathname}?${params}`);
  }
  const open = openAsset();
  if (open !== null && open !== asset) history.replaceState(null, "", assetHref(asset));
}

const reviewKey = (item: ReviewItem) => `${item.asset}|${item.round}`;

function draft() {
  const key = state.reviewKey ?? "";
  state.drafts[key] ??= { text: "" };
  return state.drafts[key];
}

const onItsWay = new Set<string>();
const sendAgainFor = new Map<string, { again: () => void; why: string }>();
const isRigPoseRound = (round: string) => round.startsWith("rig-pose:");

function takeOverComment(item: ReviewItem) {
  const shown = reviewKey(item);
  if (state.drafts[shown]?.text.trim()) return;
  const pending = state.pending && `${state.pending.asset}|${state.pending.round}`;
  const earlier = Object.keys(state.drafts).findLast((key) => {
    const [asset, round] = key.split("|");
    const isSameImage = asset === item.asset && isRigPoseRound(round) === isRigPoseRound(item.round);
    return isSameImage && key !== shown && key !== pending && !onItsWay.has(key) && state.drafts[key].text.trim();
  });
  if (!earlier) return;
  state.drafts[shown] = state.drafts[earlier];
  delete state.drafts[earlier];
  toast(`${item.asset} has a new version. Look at it, then click your comment to send or change it.`, "error");
}

const keepComment = (box: HTMLTextAreaElement) => {
  const key = box.dataset.belongsTo ?? "";
  state.drafts[key] = { ...state.drafts[key], text: box.value };
};

function currentItem(): ReviewItem | undefined {
  const queue = reviewQueue();
  if (!queue.length) return undefined;
  const wanted = openAsset();
  const kept = queue.findIndex((i) => (wanted === null ? reviewKey(i) === state.reviewKey : i.asset === wanted));
  if (wanted !== null && kept < 0) return undefined;
  state.reviewIndex = kept >= 0 ? kept : Math.min(Math.max(state.reviewIndex, 0), queue.length - 1);
  const item = queue[state.reviewIndex];
  showAsset(item.asset, item.round);
  return item;
}

function historyList(history: Decision[]): string {
  if (!history.length)
    return `<div class="history"><div class="label">History</div><ul><li>No decision yet</li></ul></div>`;
  return `<div class="history"><div class="label">History</div><ul>${[...history]
    .reverse()
    .map((d) => {
      const failed = Object.entries(d.notified ?? {})
        .filter(([, ok]) => !ok)
        .map(([n]) => n);
      return `<li>${esc(new Date(d.at).toLocaleString())} · <b class="${d.decision === "approved" ? "status-closed" : ""}">${esc(d.decision)}</b> · round ${esc(d.round)}${d.comment ? ` · ${esc(d.comment)}` : ""}${Object.entries(
        d.view_comments,
      )
        .map(([v, t]) => ` · <i>${esc(v)}</i>: ${esc(t)}`)
        .join("")}${failed.length ? ` · <span class="down">notify failed: ${esc(failed.join(", "))}</span>` : ""}</li>`;
    })
    .join("")}</ul></div>`;
}

function rigPoseRulesPanel(rules: ViewRules | undefined): string {
  const rig = rules?.rig_pose;
  if (!rig) return "";
  const lines = [
    ...rig.views.map((v) => `<li><b>${esc(v.view)}</b>: ${esc(v.camera)}; ${esc(v.facing)}</li>`),
    ...(rig.pose ? [`<li><b>pose</b>: ${esc(rig.pose)}</li>`] : []),
    ...rig.against.map((rule) => `<li><b>against the concept</b>: ${esc(rule)}</li>`),
    ...(rules.shadow ? [`<li><b>shadow</b>: ${esc(rules.shadow)}</li>`] : []),
    ...(rules.shadow_on_approved
      ? [`<li><b>shadow on an approved image</b>: ${esc(rules.shadow_on_approved)}</li>`]
      : []),
  ];
  return `<details class="rules" open><summary class="label">Rig-pose rules</summary><ul>${lines.join("")}</ul></details>`;
}

function besideImages(title: string, item: ReviewItem | undefined, note: string): string {
  if (!item)
    return note
      ? `<div class="beside"><div class="label">${esc(title)}</div><div class="meta">${esc(note)}</div></div>`
      : "";
  const thumbs = Object.entries(item.views)
    .map(
      ([view, image]) =>
        `<span class="view"><span class="thumb"><img loading="lazy" src="${img(image.path)}" alt="${esc(item.asset)} ${esc(view)}"></span>${esc(view)}</span>`,
    )
    .join("");
  return `<div class="beside"><div class="label">${esc(title)}</div><div class="views">${thumbs}</div><div class="meta">${esc(note)}</div></div>`;
}

function besidePanel(item: ReviewItem): string {
  const review = state.review;
  if (!review) return "";
  if (item.role === "rig-pose") {
    const concept = review.approved.find((i) => i.asset === item.asset);
    return besideImages(
      "Approved concept",
      concept,
      concept ? "locked: it stays the concept art" : "the concept is not approved yet: approve it first",
    );
  }
  const rig = review.rigPose.find((i) => i.asset === item.asset);
  const rigState = { approved: "approved: ready for the 3D step", comment: "commented: waits for a redraw" };
  return besideImages(
    "Rig-pose images",
    rig,
    rig?.last ? rigState[rig.last.decision] : rig ? "to review on their own" : "",
  );
}

function rulesPanel(rules: ViewRules | undefined): string {
  if (!rules) return "";
  const lines = [
    ...rules.views.map((v) => `<li><b>${esc(v.view)}</b>: ${esc(v.camera)}; ${esc(v.facing)}</li>`),
    ...(rules.pose ? [`<li><b>pose</b>: ${esc(rules.pose)}</li>`] : []),
    ...(rules.flat ? [`<li><b>flat</b>: ${esc(rules.flat)}</li>`] : []),
    ...rules.consistency.map((rule) => `<li><b>between views</b>: ${esc(rule)}</li>`),
    `<li><b>framing</b>: ${esc(rules.framing)}</li>`,
    ...(rules.shadow ? [`<li><b>shadow</b>: ${esc(rules.shadow)}</li>`] : []),
    ...(rules.shadow_on_approved
      ? [`<li><b>shadow on an approved image</b>: ${esc(rules.shadow_on_approved)}</li>`]
      : []),
    ...(rules.reason ? [`<li><b>why these views</b>: ${esc(rules.reason)}</li>`] : []),
  ];
  return `<details class="rules"><summary class="label">View rules</summary><ul>${lines.join("")}</ul></details>`;
}

function qaSummary(item: ReviewItem, asset: Asset | undefined): string {
  const found = (state.findings ?? []).filter((f) => f.asset === item.asset);
  const open = found.filter((f) => f.open);
  const views = Object.keys(item.views).length;
  const every = found.length
    ? `<a class="link-row" data-nav href="${esc(routeHref("qa", { status: "all", q: item.asset }))}">${found.length} QA ${found.length === 1 ? "finding" : "findings"} on this asset, ${open.length} open ${icon("next", "sm")}</a>`
    : "";
  if (open.length) {
    return `<div class="qa-warn">${icon("alert", "sm")} <span>${open.length} open QA ${open.length === 1 ? "finding" : "findings"}</span></div>
      <ul class="asset-findings">${open.map((f) => `<li><span class="chip sev-${esc(f.severity)}">${esc(f.view ?? "all views")} · ${esc(f.severity ?? "")}</span> ${esc(f.what ?? "no description in the findings file")}</li>`).join("")}</ul>${every}`;
  }
  if (asset?.qaReview === "waiting")
    return `<div class="qa-warn">${icon("hourglass", "sm")} <span>QA has not reviewed every view yet</span></div>${every}`;
  return `<div class="qa-ok">${icon("approved", "sm")} ${asset?.qaReview === "passed" ? `QA reviewed all ${views} views · no open finding` : "No open QA finding"}</div>${every}`;
}

function reviewView(): string {
  const all = route() === "all";
  const titled = (tools = "") =>
    `${head(tools)}${all ? `<div class="crumb"><a class="btn ghost" data-nav href="${esc(assetHref())}">${icon("back")} Back to the list</a></div>` : `<div class="crumb"><a class="btn ghost" data-nav href="${ROUTE_PATH.inbox}">${icon("back")} Back to the inbox</a></div>`}`;
  if (!state.review) return `${titled()}${waitingFor("review", "Loading the review queue…")}`;
  const queue = reviewQueue();
  const item = currentItem();
  const stepper = queue.length
    ? `<div class="stepper"><button class="btn ghost icon" data-action="prev-asset" aria-label="Previous asset" ${state.reviewIndex === 0 ? "disabled" : ""}>${icon("prev")}</button><span aria-live="polite">${state.reviewIndex + 1} of ${queue.length}</span><div class="bar" title="newest first"><i style="width:${((state.reviewIndex + 1) / queue.length) * 100}%;background:var(--ember)"></i></div><button class="btn ghost icon" data-action="next-asset" aria-label="Next asset" ${state.reviewIndex >= queue.length - 1 ? "disabled" : ""}>${icon("next")}</button></div>`
    : "";
  const header = titled(stepper);
  const banner = state.review.error
    ? `<div class="banner" role="alert">${icon("alert")}<span>${esc(state.review.error)}</span></div>`
    : "";
  if (!item && all)
    return `${header}${banner}<div class="empty">${icon("empty")}<p>${esc(openAsset())} is not a drawn asset in this store.</p></div>`;
  if (!item) {
    return `${header}${banner}${caughtUp(qaBacklog(state.review))}`;
  }
  takeOverComment(item);
  const views = Object.keys(item.views);
  if (!views.includes(state.reviewView)) state.reviewView = views[0];
  const shown = item.views[state.reviewView];
  const rigPose = item.role === "rig-pose";
  const asset = rigPose ? undefined : allAssets().find((a) => a.asset === item.asset);
  const approvedViews = views.filter((v) => item.views[v].approved);
  const recording = state.pending?.asset === item.asset && state.pending.round === item.round;
  const settled = rigPose ? item.last?.decision === "approved" : asset?.status === "approved";
  const conceptFirst = rigPose && !(state.review?.approved ?? []).some((i) => i.asset === item.asset);
  lightboxGroups.review = views.map((v) => ({
    src: versioned(img(item.views[v].path), item.views[v].sha),
    label: `${item.asset} · ${v} · ${item.views[v].round}`,
  }));
  return `${header}${banner}
  <div class="review">
    <div>
      <div class="stage" data-swipe>
        <img src="${versioned(img(shown.path), shown.sha)}" alt="${esc(item.asset)} ${esc(state.reviewView)}" data-lightbox="review" data-index="${views.indexOf(state.reviewView)}">
        <span class="where">${esc(state.reviewView)} · ${views.indexOf(state.reviewView) + 1}/${views.length}</span>
        <button class="nav-btn prev" data-action="prev-view" aria-label="Previous view">${icon("prev")}</button>
        <button class="nav-btn next" data-action="next-view" aria-label="Next view">${icon("next")}</button>
        <button class="chip zoom" data-lightbox="review" data-index="${views.indexOf(state.reviewView)}">${icon("fullscreen", "sm")} fullscreen <kbd>F</kbd></button>
      </div>
      <div class="views" role="group" aria-label="Views">${views
        .map(
          (v, n) =>
            `<button class="view" aria-pressed="${v === state.reviewView}" data-view="${v}"><span class="thumb"><img loading="lazy" src="${versioned(img(item.views[v].path), item.views[v].sha)}" alt=""></span>${esc(v)}${item.views[v].new ? ` <span class="chip new">new</span>` : item.views[v].approved ? ` <span class="chip ok">${icon("approve", "sm")}<span class="sr-only">approved</span></span>` : ""} <kbd>${n + 1}</kbd></button>`,
        )
        .join("")}</div>
    </div>
    <div class="panel">
      <h2>${kindIcon(item.kind)}${esc(item.asset)}${rigPose ? ` <span class="chip">rig pose</span>` : ""}</h2>
      <div class="meta">${esc(item.kind ?? "")} · round ${esc(item.round)} · ${views.length} views · drawn ${time(item.newest)}</div>
      ${asset ? `<div class="meta">${statusChip(asset.status)}${approvedViews.length && !settled ? ` ${approvedViews.length} of ${views.length} views approved` : ""}</div>` : ""}
      ${rigPose ? "" : qaSummary(item, asset)}
      ${besidePanel(item)}
      ${rigPose ? rigPoseRulesPanel(item.rules) : rulesPanel(item.rules)}
      ${provenancePanel(shown.path)}
      ${views.some((v) => item.views[v].new) ? `<div class="meta">${views.filter((v) => item.views[v].new).length} new since the approval: the approved views stay as they are</div>` : ""}
      ${unansweredNote(reviewKey(item))}
      <div class="dock">
        <button class="btn approve block${recording && state.pending?.body.decision === "approve" ? " stamped" : ""}" data-action="approve" ${settled || recording || conceptFirst ? "disabled" : ""}>${icon("approve")} ${recording ? "Recording" : settled ? "Approved" : "Approve"} <kbd>A</kbd></button>
        <button class="btn reject block only-touch" data-action="focus-comment">${icon("comment")} Comment</button>
      </div>
      <label class="label compose-label" for="comment-text">${icon("comment", "sm")} ${approvedViews.length ? "Comment to reopen views" : "Not ok? Comment for a redraw"} <kbd aria-hidden="true">C</kbd></label>
      ${approvedViews.length ? `<p class="meta" id="reopen-rule">Only the views you tag with @ are redrawn: the other approved views stay as they are. A comment with no tag reopens every view.</p>` : ""}
      <textarea id="comment-text" data-belongs-to="${esc(reviewKey(item))}" ${approvedViews.length ? `aria-describedby="reopen-rule" ` : ""}enterkeyhint="enter" autocapitalize="sentences" placeholder="What should the redraw change? Name views with ${views.map((v) => `@${esc(v)}`).join(" ")}">\n${esc(draft().text)}</textarea>
      <div class="tag-menu" id="tag-menu" hidden></div>
      <div class="tag-help" id="tag-help"></div>
      <button class="btn reject block" data-action="comment">${icon("comment")} Send comment <kbd>Ctrl ↵</kbd></button>
      ${historyList(item.history)}
    </div>
  </div>
  <div class="kbar">${icon("keyboard")} <span><kbd>A</kbd> approve</span><span><kbd>C</kbd> comment</span><span><kbd>J</kbd>/<kbd>K</kbd> next / previous asset</span><span><kbd>1</kbd>–<kbd>${views.length}</kbd> or <kbd>←</kbd><kbd>→</kbd> view</span><span><kbd>F</kbd> fullscreen</span><span>${icon("undo", "sm")} <kbd>U</kbd> undo within 10 s</span></div>`;
}

function shownType(): ResultType {
  const opened = galleryAsset();
  return askedType(filters()) ?? (opened === null ? undefined : typesOf(opened)[0]) ?? "2d";
}

const typesOf = (asset: string): ResultType[] => boardRow(asset)?.types ?? ["2d"];

function typeHref(type: ResultType, asset?: string): string {
  const params = filters();
  params.set("type", type);
  for (const opened of ["stage", "model", ...OF_ONE_ASSET]) params.delete(opened);
  if (asset) params.set("asset", asset);
  else params.delete("asset");
  return `${location.pathname}?${params}`;
}

function kindSelect(): string {
  const chosen = filters().get("kind") ?? "";
  const kindOf = new Map<string, string>();
  for (const { asset, kind } of [...allAssets(), ...(state.board?.assets ?? [])])
    if (kind && typesOf(asset).includes(shownType())) kindOf.set(asset, kind);
  const counts = new Map<string, number>(chosen ? [[chosen, 0]] : []);
  for (const kind of kindOf.values()) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  if (counts.size < 2 && !chosen) return "";
  return `<select id="asset-kind" aria-label="Kind"><option value="">All kinds</option>${[...counts]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([kind, count]) =>
        `<option value="${esc(kind)}"${kind === chosen ? " selected" : ""}>${esc(kind)} (${count})</option>`,
    )
    .join("")}</select>`;
}

const knowsTheFindings = () => state.findings !== undefined || state.findingsTried;

function assetFilters(every: Asset[], total: number): string {
  const f = filters();
  const count = (pred: (a: Asset) => boolean) => (state.review ? every.filter(pred).length : "…");
  const chosen =
    ["status", "qa"].filter((key) => f.get(key)).length +
    (PRESET_STATUS[route()] && !f.get("status") ? 1 : 0) +
    (f.get("state") === FOLDED_STATE ? 1 : 0);
  return `<div class="filters assets-bar">
    <label class="search">${icon("search", "sm")}<input type="search" id="asset-search" aria-label="Search assets by name" placeholder="${state.review ? `Search ${total} assets` : "Search assets"}" enterkeyhint="search" value="${esc(f.get("q") ?? "")}"></label>
    ${kindSelect()}
    ${stateSegments()}
    <details class="fold asset-more-filters" data-keep-open="asset-filters"${chosen || state.openFolds.has("asset-filters") ? " open" : ""}><summary>${icon("filter", "sm")} Filters${chosen ? ` · ${chosen}` : ""}</summary>
    <div class="filter-row" role="group" aria-label="More states">${stateButton(FOLDED_STATE, CHIP_LABEL[FOLDED_STATE], "chip")}</div>
    <div class="filter-row" data-keep-scroll="asset-status" role="group" aria-label="Review status">
    ${(Object.keys(STATUS_LABEL) as AssetStatus[]).map((key) => `<button class="chip" aria-pressed="${(f.get("status") ?? PRESET_STATUS[route()]) === key}" data-filter="status" data-value="${key}">${STATUS_LABEL[key]} ${count((a) => a.status === key)}</button>`).join("")}</div>
    <div class="filter-row" data-keep-scroll="asset-qa" role="group" aria-label="QA status">
    ${(Object.keys(QA_LABEL) as QaStatus[]).map((key) => `<button class="chip" aria-pressed="${f.get("qa") === key}" data-filter="qa" data-value="${key}">${QA_LABEL[key]} ${knowsTheFindings() ? count((a) => a.qa === key) : "…"}</button>`).join("")}</div>
    </details>
  </div>`;
}

const STATE_SEGMENTS: [ChipState, string][] = [
  ["waiting-for-you", "Waiting"],
  ["running", "Running"],
  ["blocked", "Blocked"],
  ["failed", "Failed"],
  ["done", "Done"],
];
const FOLDED_STATE: ChipState = "queued";

const boardRows = new WeakMap<AssetBoard, Map<string, AssetBoard["assets"][number]>>();
function boardRow(asset: string) {
  const board = state.board;
  if (!board) return undefined;
  let rows = boardRows.get(board);
  if (!rows) {
    rows = new Map(board.assets.map((row) => [row.asset, row]));
    boardRows.set(board, rows);
  }
  return rows.get(asset);
}

type Tile = { asset: string; kind?: string; image?: string; status?: AssetStatus };

function assetTiles(): Tile[] {
  const reviewed: Tile[] = filteredAssets().map((a) => ({
    asset: a.asset,
    kind: a.kind,
    image: a.views[Object.keys(a.views)[0] ?? ""]?.path,
    status: a.status,
  }));
  const f = filters();
  if (f.get("status") || PRESET_STATUS[route()] || f.get("qa") || f.get("assets")) return reviewed;
  const known = new Set(allAssets().map((a) => a.asset));
  const kind = f.get("kind");
  const chip = f.get("state");
  const query = (f.get("q") ?? "").toLowerCase();
  const pipelineOnly = new Map<string, Tile>();
  for (const row of state.board?.assets ?? [])
    if (
      !known.has(row.asset) &&
      (!kind || row.kind === kind) &&
      (!chip || boardRow(row.asset)?.state === chip) &&
      (!query || row.asset.toLowerCase().includes(query))
    )
      pipelineOnly.set(row.asset, { asset: row.asset, kind: row.kind });
  return [...reviewed, ...pipelineOnly.values()].sort((a, b) => a.asset.localeCompare(b.asset));
}

function stageStrip(asset: string): string {
  const row = boardRow(asset);
  if (!row) return "";
  const { strip, next } = row;
  const cells = [
    ...strip.map(({ step, state }) => ({ step, says: `${step} ${CHIP_LABEL[state]}`, look: `s-${state}`, state })),
    ...(next ? [{ step: next, says: `${next} ${NEXT_ON_OTHERS}`, look: "is-next", state: undefined }] : []),
  ];
  return `<span class="stage-strip" role="img" aria-label="${esc(cells.map(({ says }) => says).join(", ") || "no step yet")}">${cells
    .map(
      ({ step, says, look, state }) =>
        `<span class="cell ${look}" data-step="${esc(step)}"${state ? ` data-state="${state}"` : ""} title="${esc(says)}"></span>`,
    )
    .join("")}</span>`;
}

const assetsIn = (token: ChipState) =>
  new Set(
    (state.board?.assets ?? [])
      .filter(({ asset }) => boardRow(asset)?.state === token && typesOf(asset).includes(shownType()))
      .map(({ asset }) => asset),
  ).size;

const stateButton = (token: ChipState, label: string, className = "") =>
  `<button type="button"${className ? ` class="${className}"` : ""} aria-pressed="${filters().get("state") === token}" data-filter="state" data-value="${token}">${label} <span class="count">${assetsIn(token)}</span></button>`;

const stateSegments = () =>
  `<div class="segmented" data-keep-scroll="asset-state" role="group" aria-label="Pipeline state"><button type="button" aria-pressed="${!filters().get("state")}" data-filter="state" data-value="">All</button>${STATE_SEGMENTS.map(([token, label]) => stateButton(token, label)).join("")}</div>`;

const ASSET_PAGE = 60;
let assetsShown = ASSET_PAGE;

function assetTile(t: Tile): string {
  const row = boardRow(t.asset);
  const type = shownType();
  const preview = type === "3d" ? row?.model?.preview : undefined;
  const path = (row?.kept ? row.picture : t.image) ?? row?.picture;
  const picture =
    type === "3d"
      ? modelPicture(preview, icon("prop"))
      : path
        ? `<img loading="lazy" decoding="async" width="160" height="160" src="${esc(thumbnailOf(path))}" alt="">`
        : `<span class="pic-blank" aria-hidden="true">${esc(t.asset.charAt(0).toUpperCase())}</span>`;
  const open = galleryAsset() === t.asset;
  const clips = type === "3d" ? (row?.model?.animations.length ?? 0) : 0;
  const other = otherType(type);
  const otherSide = typesOf(t.asset).includes(other)
    ? `<a class="chip other-side" data-nav href="${esc(typeHref(other, t.asset))}" aria-label="${esc(t.asset)}: open its ${TYPE_LABEL[other]} side">${TYPE_LABEL[other]} too</a>`
    : "";
  const tick = row ? tickBox(t.asset) : "";
  return `<div class="asset-cell"><a class="gallery-tile asset-tile" data-nav data-asset="${esc(t.asset)}" href="${esc(assetHref(t.asset, "gallery"))}"${open ? ` aria-current="true"` : ""}>
      <span class="pic">${picture}</span>
      <span class="asset-name">${esc(t.asset)}</span>${previewSays(preview)}
      <span class="asset-chips">${row ? stateChip(row.state) : t.status ? statusChip(t.status) : ""}${clips ? `<span class="chip">${clips} ${clips === 1 ? "animation" : "animations"}</span>` : ""}</span>
      ${stageStrip(t.asset)}</a>${tick}${otherSide}</div>`;
}

const hasAModel = () => (state.board?.assets ?? []).some(({ types }) => types.includes("3d"));

function nothingOfType(type: ResultType, counts: TypeCounts): string {
  if (type === "3d" && !hasAModel())
    return emptyState(
      "prop",
      "No 3D model yet",
      "A 3D stage makes one from an approved picture. A model made elsewhere is added with a command:",
      { label: "Open the pipeline", href: ROUTE_PATH.workflow },
      `<pre class="mono add-model">thurcast asset add-model ASSET MODEL.glb --still RENDER.png --project ${esc(PROJECT_ID)}</pre>`,
    );
  const other = otherType(type);
  const elsewhere = counts[other]
    ? `<a class="btn ghost other-type" data-nav href="${esc(typeHref(other))}">Show ${counts[other]} in ${TYPE_LABEL[other]}</a>`
    : "";
  return `<div class="empty">${icon("empty")}<p>No ${TYPE_LABEL[type]} asset matches these filters.</p>${elsewhere}</div>`;
}

function galleryView(): string {
  const type = shownType();
  const every = assetTiles();
  const tiles = every.filter(({ asset }) => typesOf(asset).includes(type));
  const needsTheReview = !tiles.length && (type === "2d" || hasAModel());
  const needsTheFindings = !tiles.length && filters().has("qa");
  if (
    (!state.board && !state.boardTried) ||
    (!state.review && needsTheReview) ||
    (!knowsTheFindings() && needsTheFindings)
  )
    return `${head()}${waitingFor("gallery", "Loading every asset…")}`;
  const names = new Set([...allAssets().map((a) => a.asset), ...(state.board?.assets ?? []).map((row) => row.asset)]);
  if (names.size === 0 && !state.board) return `${head()}${waitingFor("alert", "The assets could not be read.")}`;
  if (names.size === 0 && state.review)
    return `${head(NEW_ASSET)}${emptyState(
      "gallery",
      "No assets yet",
      "This project has no asset: create one here, or list the ones you want in a batch and start a run.",
      { label: "Start a run", href: ROUTE_PATH.workflow },
    )}`;
  const total = [...names].filter((asset) => typesOf(asset).includes(type)).length;
  const counts = countTypes(every.flatMap(({ asset }) => typesOf(asset)));
  const shown = tiles.slice(0, assetsShown);
  const more = tiles.length - shown.length;
  const grid = tiles.length
    ? `<div class="gallery-grid">${shown.map(assetTile).join("")}</div>${more ? `<button type="button" class="btn ghost assets-more" data-action="more-assets">Show ${Math.min(more, ASSET_PAGE)} more of ${more}</button>` : ""}`
    : nothingOfType(type, counts);
  const panel =
    galleryAsset() !== null
      ? `<section id="asset-panel" class="asset-panel asset-view" role="dialog" aria-modal="true" aria-label="Asset ${esc(galleryAsset())}" tabindex="-1">${galleryAssetView(tiles.map(({ asset }) => asset))}</section>`
      : "";
  const actsFromPanel = mainActionOf(galleryAsset() ?? "") !== undefined;
  return `${head(`<span class="sr-only" role="status">${state.review ? `${tiles.length} of ${total} assets shown` : "Loading the rest of the assets"}</span><div class="topbar-actions">${NEW_ASSET}${actsFromPanel ? "" : startRunButton()}</div>`)}
  ${typeTabs(type, state.review ? counts : { "3d": counts["3d"] }, typeHref)}
  ${assetFilters(allAssets(), total)}
  <div class="assets-grid">${grid}</div>${tickedBar(shown.map(({ asset }) => asset))}${panel}`;
}

function stageStepOf(asset: string, stage: string): Step | undefined {
  const runs = state.steps?.assets.find((a) => a.id === asset)?.runs ?? [];
  const steps = runs.flatMap((run) => run.steps.filter((step) => step.kind === "stage" && step.stage === stage));
  return steps.findLast((step) => step.outputs.length) ?? steps.at(-1);
}

function nextForFailed(asset: string, run: Run, step: Step): string {
  if (!state.steps?.runner) return "";
  const standing = state.steps.batches?.find(({ name }) => name === run.batch)?.standing;
  const { rents, ...successor } = state.steps.nextRuns?.[run.batch] ?? {};
  const checked = run.steps.find(({ kind, stage }) => kind === "stage" && stage === step.stage);
  const steps = step.kind === "stage" ? rents : checked?.placement === "rented" ? [step.stage] : undefined;
  const next = { name: run.batch, standing, ...successor, ...(steps ? { rents: { cost: null, steps } } : {}) };
  return failedStepNext(asset, next, step, run.steps);
}

function failureNext(asset: string, name: string): string {
  const runs = state.steps?.assets.find((a) => a.id === asset)?.runs ?? [];
  const run = runs.findLast(({ steps }) => steps.some(({ stage }) => stage === name));
  const step = run?.steps.find(({ stage, state }) => stage === name && state === "failed");
  return run && step ? nextForFailed(asset, run, step) : "";
}

const shownVersions = (asset: string): AssetVersions | undefined => {
  const found = versionsOfAsset(asset);
  return found?.versions.length ? found : undefined;
};

const isRecorded = (asset: string, number: number | undefined) =>
  shownVersions(asset)?.versions.some(({ version }) => version === number) ?? false;

function shownNumber(asset: string): number | undefined {
  const line = lineOf(asset);
  const found = shownVersions(asset);
  if (!line && !(lineProblem(asset) && found)) return undefined;
  const params = filters();
  const asked = { version: params.get("version"), model: params.get("model"), stage: params.get("stage") };
  const needsTheSteps = asked.version === null && (asked.model !== null || asked.stage !== null);
  if (needsTheSteps && !versionsOfAsset(asset)) return undefined;
  const versions = (line ?? found)?.versions.map(({ version }) => version) ?? [];
  const current = line ? line.current : (found?.opensOn ?? null);
  return chosenVersion({ versions, current, held: found?.held ?? [] }, asked);
}

const shownEntry = (asset: string): LineEntry | undefined =>
  lineOf(asset)?.versions.find(({ version }) => version === shownNumber(asset));

const asShown = ({ version, at, why, changed }: LineEntry): ShownVersion => ({
  version,
  at,
  comment: why?.said ?? null,
  started_from: changed?.since ?? null,
});

function shownVersion(asset: string): ShownVersion | undefined {
  const entry = shownEntry(asset);
  const recorded = shownVersions(asset)?.versions.find(({ version }) => version === shownNumber(asset));
  return recorded ?? (entry && asShown(entry));
}

function versionsWithQueued(asset: string): AssetVersions | undefined {
  const found = shownVersions(asset);
  const queued = lineOf(asset)?.versions.filter(({ version }) => !isRecorded(asset, version)) ?? [];
  return found && { ...found, versions: [...found.versions, ...queued.map(asShown)] };
}

const stepsShown = (asset: string): StepFacts[] => shownVersions(asset)?.steps.get(shownNumber(asset) ?? 0) ?? [];

function givenLabel(asset: string, stage: string): string | undefined {
  const label = stageStepOf(asset, stage)?.label;
  return label === stage ? undefined : label;
}

function assetStations(asset: string): Station[] {
  const { strip = [], next } = boardRow(asset) ?? {};
  return stationsOf(versionsWithQueued(asset), shownNumber(asset), strip, next).map((station) =>
    station.facts ? station : { ...station, label: givenLabel(asset, station.stage) ?? station.label },
  );
}

function chosenStation(asset: string): Station | undefined {
  const reached = assetStations(asset).filter(({ chip }) => chip);
  const params = filters();
  const asked = reached.filter(({ stage }) => stage === params.get("stage"));
  return (
    asked.find(({ round }) => round === params.get("round")) ??
    asked.at(-1) ??
    reached.find(({ chip }) => chip !== "done") ??
    reached.at(-1)
  );
}

const gateLink = (asset: string) =>
  `<a class="btn" data-nav href="${esc(routeHref("inbox", { asset }))}">${icon("review")} <span><span class="wide-only">Open in </span>Review</span></a>`;

const assetDrawing = (asset: string): Drawing => ({
  thumb: thumbnailOf,
  picture: img,
  blank: boardRow(asset)?.model ? icon("prop") : esc(asset.charAt(0).toUpperCase()),
});

function assetStages(asset: string): string {
  const row = boardRow(asset);
  const why = (state: ChipState, reason: string) => `<p class="muted asset-why">${stateChip(state)} ${esc(reason)}</p>`;
  const stations = assetStations(asset);
  const refused =
    row?.state === "failed" && !stations.some(({ chip }) => chip === "failed") ? why(row.state, row.detail) : "";
  const problem = shownVersions(asset) ? undefined : versionsOfAsset(asset)?.problem;
  const unread = problem ? `<p class="muted">What made each step could not be read: ${esc(problem)}</p>` : "";
  const version = shownVersion(asset);
  if (isRecorded(asset, version?.version) && !shownVersions(asset)?.steps.has(version?.version ?? 0))
    return `${version ? versionInFull(version) : ""}<p class="muted" role="status">Loading the steps…</p>`;
  const now = chosenStation(asset);
  if (!now) return `${refused}${unread}`;
  const stationHref = ({ stage, round }: Station) => {
    const isOnlyOne = stations.filter((station) => station.stage === stage).length === 1;
    return hrefHere({
      stage,
      round: isOnlyOne ? null : (round ?? null),
      version: version ? String(version.version) : null,
    });
  };
  return `${refused}${version ? versionInFull(version) : ""}${unread}<nav class="asset-stages" aria-label="Steps">${stepLine(stations, now, assetDrawing(asset), stationHref)}</nav>
  <section class="asset-stage" data-stage="${esc(now.stage)}" aria-label="${esc(now.label)}">
    ${now.chip && now.reason ? why(now.chip, now.reason) : ""}${now.chip === "failed" ? failureNext(asset, now.stage) : ""}
    ${stepBlock(asset, now)}
    ${now.chip === "waiting-for-you" && state.steps?.runner ? `<div class="stage-actions">${gateLink(asset)}</div>` : ""}
  </section>`;
}

function assetAgents(asset: string): string {
  return doorsPanel(
    doorsOf(["assets.timeline", "assets.provenance", "pipeline.rerun", "pipeline.only"], {
      project: projectInAddress(),
      fill: { ASSET: asset, STAGE: chosenStation(asset)?.stage },
    }),
    "The same asset for an agent",
  );
}

function ranStep(asset: string, { stage, round, facts }: Station): Step | undefined {
  if (!shownVersions(asset)) return stageStepOf(asset, stage);
  const runs = state.steps?.assets.find(({ id }) => id === asset)?.runs ?? [];
  const steps = runs.flatMap((run) => run.steps.filter((step) => step.kind === "stage" && step.stage === stage));
  return facts ? steps.findLast((step) => step.round === round) : steps.at(-1);
}

function stepBlock(asset: string, station: Station): string {
  const { stage: name, facts } = station;
  const ran = ranStep(asset, station);
  const made = facts ? whatMadeIt(facts, ran?.run?.cost) : `<h3>${esc(station.label)}</h3>`;
  const block = (inside: string) => `<div class="asset-step" data-step="${esc(name)}">${made}${inside}</div>`;
  if (!state.steps)
    return block(
      state.stepsFailed
        ? `<p class="muted" role="alert">The steps could not be loaded. Open the asset again to retry.</p>`
        : `<p class="muted" role="status">Loading the steps…</p>`,
    );
  const outputs: StepFile[] = facts?.files.map((file) => ({ ...file, url: fileUrl(file.path) })) ?? ran?.outputs ?? [];
  const fold = `files:${asset}:${name}:${station.round ?? ""}`;
  const fileLink = (file: StepFile) =>
    `<a class="stage-file mono" href="${esc(file.url)}" target="_blank" rel="noopener">${esc(file.name)}</a>${isShownModel(file) ? modelLink(asset, file) : ""}`;
  const files = outputs.length
    ? fileList(outputs.map(fileLink), { key: fold, isOpen: state.openFolds.has(fold) })
    : `<p class="muted">No file yet.</p>`;
  const log = ran?.log ? `<details class="log"><summary>Log</summary><pre>${esc(ran.log)}</pre></details>` : "";
  const source = outputs.find((file) => file.media === "image")?.path ?? outputs[0]?.path;
  const round = facts?.round ?? (ran?.outputs.length ? ran.round : undefined);
  return block(`${files}${log}${source ? provenancePanel(source, { namesTheRun: false }) : ""}
    <div class="stage-actions">${round ? rerunButton(asset, name, round) : ""}<button class="btn ghost" data-action="stage-only" data-asset="${esc(asset)}" data-stage="${esc(name)}">${icon("runs", "sm")} Run only this step</button></div>`);
}

let heroView: { asset: string; type: ResultType; view?: string } | undefined;

const isShownModel = ({ media, place, url }: StepFile) => media === "model" && place !== "missing" && Boolean(url);

function modelLink(asset: string, { name, path }: StepFile): string {
  const kept = galleryAsset() === asset ? Object.fromEntries(filters()) : {};
  const href = routeHref("gallery", { ...kept, type: "3d", asset, model: path });
  return `<a class="stage-model" data-nav href="${esc(href)}">Show ${esc(name)} in 3D</a>`;
}

type ModelFile = Pick<StepFile, "name" | "path" | "url">;

const recordedModels = (asset: string): ModelVersion[] =>
  state.timelineOf === asset && typeof state.timeline === "object" ? state.timeline.models : [];

function waitsInVersion(asset: string, number: number): boolean {
  const { state: standing, stage, round } = boardRow(asset) ?? {};
  const held = versionsOfAsset(asset)?.held ?? [];
  return (
    standing === "waiting-for-you" &&
    held.some((each) => each.version === number && each.step === stage && each.round === round)
  );
}

function rowOf(asset: string, shownFile: string | undefined): string {
  const line = lineOf(asset);
  const entry = shownEntry(asset);
  if (!line || !entry) return "";
  const { current } = line;
  const isComparable = entry.results.length > 0 && isRecorded(asset, entry.version);
  const isOlder = current !== null && current !== entry.version;
  const other = { round: null, model: null, picture: null };
  return versionRow({
    line,
    shown: entry.version,
    shownFile,
    waitsForYou: waitsInVersion(asset, entry.version),
    compareWithCurrent: isComparable && isOlder ? hrefHere({ compare: pairText(entry.version, current) }) : undefined,
    links: {
      version: (version) => hrefHere({ ...other, version: String(version) }),
      made: (version, kind, path) =>
        hrefHere({ ...other, version: String(version), [kind]: path, ...(kind === "model" ? { type: "3d" } : {}) }),
    },
  });
}

function fromAnotherVersion(asset: string, path: string | undefined, what: string): string {
  const found = shownVersions(asset);
  const current = shownNumber(asset);
  const owner = path && found ? ownerOf(found, path) : undefined;
  if (!owner || current === undefined || owner.version === current || !found?.steps.has(current)) return "";
  const isKept = stepsShown(asset).some(({ files }) => files.some((file) => file.path === path));
  return isKept
    ? ""
    : `<p class="note other-version">Version ${current} has no ${what} of its own: this is the one of Version ${owner.version}.</p>`;
}

const modelFile = (path: string): ModelFile => ({ path, name: path.split("/").at(-1) ?? path, url: fileUrl(path) });

function finishedModel(asset: string): ModelFile | undefined {
  const asked = filters().get("model");
  const newest = boardRow(asset)?.model?.model;
  const line = lineOf(asset);
  const entry = shownEntry(asset);
  const ofVersion = line && entry ? modelIn(line, entry, [asked, newest]) : undefined;
  if (ofVersion && (asked === null || ofVersion.path === asked)) return modelFile(ofVersion.path);
  const ofSteps = resultModel(stepsShown(asset), newest);
  if (asked === null && ofSteps) return modelFile(ofSteps.path);
  if (asked === null && entry) return undefined;
  const runs = state.steps?.assets.find(({ id }) => id === asset)?.runs ?? [];
  const made = runs.flatMap((run) => run.steps.flatMap((step) => step.outputs)).filter(isShownModel);
  const models: ModelFile[] = [
    ...recordedModels(asset).map(({ name, path }) => ({ name, path, url: fileUrl(path) })),
    ...made,
  ];
  const found = models.findLast((file) => file.path === asked);
  if (!found && asked && state.timelineOf !== asset) return undefined;
  return found ?? (ofVersion ? modelFile(ofVersion.path) : models.findLast((file) => file.path === newest));
}

const MOST_PICTURES = 12;

type ShownPicture = { view: string; path: string };

const viewIn = (path: string) => (path.split("/").at(-1) ?? path).replace(/\.[^.]+$/, "");

function picturesOfSteps(asset: string, drawn: ShownPicture[]): ShownPicture[] {
  const made = resultPictures(stepsShown(asset));
  const isOfThisVersion = drawn.some(({ path }) => made.some((file) => file.path === path));
  if (isOfThisVersion || !made.length) return drawn;
  const rounds = state.timelineOf === asset && typeof state.timeline === "object" ? state.timeline.rounds : [];
  const views = new Map(rounds.flatMap(({ images }) => images.map(({ path, view }) => [path, view] as const)));
  return made.slice(0, MOST_PICTURES).map(({ path }) => ({ path, view: views.get(path) ?? viewIn(path) }));
}

function recordedStill(asset: string, { version, preview, results }: LineEntry): string | undefined {
  const steps = shownVersions(asset)?.steps.get(version);
  if (!steps) return undefined;
  const files = [...results.flatMap(({ tries }) => tries), ...steps.flatMap((step) => step.files)];
  const isMissing = files.some(({ path, place }) => path === preview && place === "missing");
  return isMissing ? undefined : (preview ?? undefined);
}

function versionPictures(asset: string, drawn: ShownPicture[]): { pictures: ShownPicture[]; first?: ShownPicture } {
  const entry = shownEntry(asset);
  const isRead = shownVersions(asset)?.steps.has(entry?.version ?? 0) ?? false;
  const known = isRead ? picturesOfSteps(asset, drawn) : drawn;
  const showsRender = shownType() === "2d" || finishedModel(asset) === undefined;
  const own = entry && pictureIn(entry, filters().get("picture"));
  const path = own ?? (entry && showsRender ? recordedStill(asset, entry) : undefined);
  if (!path) return { pictures: known };
  const first = known.find((picture) => picture.path === path);
  if (first) return { pictures: known, first };
  const ofLine = { path, view: viewIn(path) };
  const others = isRead ? known.filter(({ view }) => view !== ofLine.view) : [];
  return { pictures: [ofLine, ...others].slice(0, MOST_PICTURES), first: ofLine };
}

function pictureLabel(asset: string, { view, path }: ShownPicture): string {
  const found = shownVersions(asset);
  const owner = found && ownerOf(found, path);
  return owner ? `${view} · Version ${owner.version}` : view;
}

function assetHero(id: string, drawn: ShownPicture[]): string {
  if (filters().has("version") && !lineOf(id) && !lineProblem(id))
    return `<div class="asset-hero">${waitingFor("gallery", "Loading the version…")}</div>`;
  const entry = shownEntry(id);
  const wasRead = entry !== undefined || shownVersions(id) !== undefined;
  const stepsProblem = versionsOfAsset(id)?.problem;
  const problem = wasRead ? (lineProblem(id) ?? stepsProblem) : undefined;
  const outdated = problem
    ? `<p class="note other-version" role="status">The versions could not be read: ${esc(problem)}</p>`
    : "";
  const hero = (stage: string, shownFile?: string) =>
    `<div class="asset-hero" data-keep-scroll="asset-hero:${esc(id)}">${outdated}${stage}${rowOf(id, shownFile)}</div>`;
  const line = lineOf(id);
  const files = line && entry && [modelIn(line, entry, []), pictureIn(entry, null), recordedStill(id, entry)];
  const hasFile = files?.some((file) => file !== undefined);
  if (entry && !hasFile) {
    const isListed = entry.results.some(({ tries }) => tries.some(({ path }) => path === entry.preview));
    const mayHaveStill = entry.preview !== null && !isListed;
    const isLookedFor = mayHaveStill && !shownVersions(id)?.steps.has(entry.version);
    const looking = stepsProblem ? "" : "Loading the version…";
    return hero(`<div class="asset-lit no-result"><p>${esc(isLookedFor ? looking : noResultText(entry))}</p></div>`);
  }
  const { pictures: current, first } = versionPictures(id, drawn);
  lightboxGroups.gallery = current.map((i) => ({
    src: img(i.path),
    label: `${id} · ${pictureLabel(id, i)}`,
    view: i.view,
  }));
  const model = finishedModel(id);
  const type = shownType();
  const picked = heroView?.asset === id && heroView.type === type ? heroView : undefined;
  const chosen = picked?.view;
  const showsModel = model !== undefined && (picked ? chosen === undefined : type === "3d");
  const shown = current.find((i) => i.view === chosen) ?? first ?? current[0];
  const index = shown ? current.indexOf(shown) : 0;
  const path = shown?.path ?? boardRow(id)?.picture;
  const label = shown ? pictureLabel(id, shown) : "";
  const picture = path
    ? `<img data-keep="hero:${esc(path)}" decoding="async" width="640" height="640" src="${esc(img(path))}" alt="">`
    : `<span class="pic-blank" aria-hidden="true">${esc(id.charAt(0).toUpperCase())}</span>`;
  const stage = showsModel
    ? turntableSlot(model.url, id, "turntable-slot", shownNumber(id))
    : shown
      ? `<button class="asset-lit" data-turntable data-lightbox="gallery" data-index="${index}" aria-label="${esc(id)}, ${esc(label)}, larger">${picture}<span class="tag">${esc(label)}</span></button>`
      : `<span class="asset-lit" data-turntable>${picture}</span>`;
  const modelChip = model
    ? `<button type="button" class="chip" data-action="hero-model" aria-pressed="${showsModel}">3D model</button>`
    : "";
  const viewChip = (view: string, label: string, pressed: boolean) =>
    `<button type="button" class="chip" data-action="hero-view" data-view="${esc(view)}" aria-pressed="${pressed}">${esc(label)}</button>`;
  const stills =
    current.length > 1
      ? current.map((i, n) => viewChip(i.view, i.view, !showsModel && n === index)).join("")
      : model && path
        ? viewChip(current[0]?.view ?? "", "Picture", !showsModel)
        : "";
  const views = stills ? `<div class="gallery-views" role="group" aria-label="Views">${modelChip}${stills}</div>` : "";
  const note = showsModel ? fromAnotherVersion(id, model.path, "3D model") : fromAnotherVersion(id, path, "picture");
  return hero(`${note}${stage}${views}`, showsModel ? model.path : path);
}

const showsAssetDetails = () => state.assetDetails ?? filters().has("stage");

function neighbourLinks(id: string, listed: string[]): string {
  const at = listed.indexOf(id);
  if (at < 0) return "";
  const step = (to: string | undefined, way: "next" | "previous", label: string, key: string, face: IconKey) =>
    to
      ? `<a class="btn ghost" data-nav data-go="${way}" href="${esc(typeHref(shownType(), to))}" aria-label="${label}: ${esc(to)}" title="${label} (${key})">${icon(face)}</a>`
      : `<button type="button" class="btn ghost" data-go="${way}" aria-label="${label}" disabled>${icon(face)}</button>`;
  return `<nav class="asset-neighbours" aria-label="Assets of the list">${step(listed[at - 1], "previous", "Previous asset", "K", "prev")}<span class="note">${at + 1} of ${listed.length}</span>${step(listed[at + 1], "next", "Next asset", "J", "next")}</nav>`;
}

function compareLink(asset: string): string {
  const versions = shownVersions(asset)?.versions ?? [];
  const pair = pairToCompare(
    versions,
    versions.find(({ version }) => version === shownNumber(asset)),
  );
  return pair
    ? `<a class="btn ghost compare-versions" data-nav href="${esc(hrefHere({ compare: pair }))}" aria-label="Compare versions" title="Compare versions">${icon("compare")}<span class="wide-only">Compare versions</span></a>`
    : "";
}

function pickedPair(): string | undefined {
  const [a, b] = document.querySelectorAll<HTMLSelectElement>("#compare-a, #compare-b");
  return a && b ? pairText(a.value, b.value) : undefined;
}

const pairHref = (left: number, right: number) => hrefHere({ compare: pairText(left, right) });

function rowToPick(asset: string, left: number, right: number): string {
  const line = lineOf(asset);
  if (!line) return "";
  const ifRecorded = (version: number, href: string) => (isRecorded(asset, version) ? href : undefined);
  return versionRow({
    line,
    shown: left,
    shownFile: undefined,
    waitsForYou: false,
    compareWithCurrent: undefined,
    links: {
      version: (version) => ifRecorded(version, pairHref(version, version === right ? left : right)),
      made: () => "",
    },
    beside: {
      version: right,
      pick: (version) => ifRecorded(version, pairHref(version === left ? right : left, version)),
    },
  });
}

function swapLink(pair: string): string {
  const [left, right] = pair.split("-").map(Number);
  return left && right
    ? `<a class="btn ghost swap-versions" data-nav href="${esc(pairHref(right, left))}">Swap</a>`
    : "";
}

function comparedVersions(asset: string, pair: string): string {
  const found = shownVersions(asset);
  const open = (version: number) =>
    hrefHere({ compare: null, round: null, model: null, picture: null, version: String(version) });
  const line = lineOf(asset);
  const model = (version: number) => {
    const entry = shownType() === "3d" ? line?.versions.find((each) => each.version === version) : undefined;
    const wanted = [filters().get("model"), boardRow(asset)?.model?.model];
    return line && entry && modelIn(line, entry, wanted)?.path;
  };
  const view = comparisonView(asset, pair, assetDrawing(asset), {
    open,
    versions: found?.versions ?? [],
    says: (version) => (line ? versionSays(line, version) : ""),
    model,
    slot: (path, version) =>
      turntableSlot(fileUrl(path), asset, "compare-model", version, `${asset}, Version ${version}, 3D model`),
    row: (left, right) => rowToPick(asset, left, right),
  });
  return `<div class="asset-compare" data-keep-scroll="asset-compare" tabindex="-1">${view}</div>`;
}

const versionToRegenerate = (asset: string) =>
  state.steps?.runner && !comparedPair() && isRecorded(asset, shownNumber(asset)) ? shownNumber(asset) : undefined;

function mainActionOf(asset: string): "review" | "regenerate" | undefined {
  const timeline = state.timelineOf === asset ? state.timeline : undefined;
  if (typeof timeline === "object" && allAssets().some((each) => each.asset === asset)) return "review";
  const isKnown = state.board && state.review && (typeof timeline === "object" || timeline === "missing");
  const waits = boardRow(asset)?.state === "waiting-for-you";
  return isKnown && !waits && versionToRegenerate(asset) !== undefined ? "regenerate" : undefined;
}

function regenerateOf(asset: string): string {
  const version = versionToRegenerate(asset);
  return version === undefined ? "" : regenerateControl(asset, version, mainActionOf(asset) === "regenerate");
}

type OpenedAsset = { meta?: string; decide?: string; hero: string; details?: string };

function assetWindow(id: string, listed: string[], { meta = "", decide = "", hero, details }: OpenedAsset): string {
  const isOpen = showsAssetDetails();
  const toggle =
    details === undefined
      ? ""
      : `<button type="button" class="btn ghost" data-action="asset-details" aria-label="Details" aria-expanded="${isOpen}" aria-controls="asset-details" title="Steps, pictures, prompt and commands (I)">${icon("advanced")}<span class="wide-only">Details</span></button>`;
  const pair = comparedPair();
  const line = lineOf(id);
  const number = shownNumber(id);
  const now = pair
    ? `<span class="version-now">comparing two versions</span>`
    : line && number !== undefined && line.versions.length > 1
      ? `<span class="version-now">${esc(versionNow(line, number))}</span>`
      : "";
  const entry = shownEntry(id);
  const makeCurrent = line && entry && mayBecomeCurrent(line, entry) ? currentInBar(entry.version) : "";
  const controls = pair
    ? swapLink(pair)
    : `${makeCurrent}${regenerateOf(id)}${neighbourLinks(id, listed)}${compareLink(id)}${toggle}`;
  const closeHref = pair ? hrefHere({ compare: null }) : assetHref(undefined, "gallery");
  const bar = `<header class="asset-bar"><div class="gallery-head"><h2>${esc(id)}</h2><div class="meta">${meta}</div>${now}</div>${decide}${controls}<div class="crumb"><a class="btn ghost" data-nav href="${esc(closeHref)}" aria-label="Close">${icon("close")}<span class="wide-only">Close</span></a></div>${pair ? "" : openRequests(id)}</header>`;
  if (pair) return `${bar}${comparedVersions(id, pair)}`;
  return `${bar}
  <article class="gallery-asset">${hero}${details === undefined ? "" : `<div id="asset-details" class="asset-details" data-keep-scroll="asset-details"${isOpen ? "" : " hidden"}>${details}</div>`}</article>`;
}

function galleryAssetView(listed: string[]): string {
  const id = galleryAsset() ?? "";
  const row = boardRow(id);
  const shown = (opened: OpenedAsset) => assetWindow(id, listed, opened);
  const timeline = state.timelineOf === id ? state.timeline : undefined;
  if (timeline === "failed")
    return shown({
      hero: `<div class="empty" role="alert">${icon("alert")}<p>${esc(id)} could not be loaded. Open it again to retry.</p></div>`,
    });
  if (timeline === "missing")
    return shown(
      row
        ? {
            meta: stateChip(row.state),
            hero: assetHero(id, []),
            details: `${cameFrom(id)}${assetStages(id)}${assetAgents(id)}`,
          }
        : { hero: `<div class="empty">${icon("empty")}<p>${esc(id)} is not an asset in this store.</p></div>` },
    );
  if (!timeline)
    return shown(
      row
        ? { meta: stateChip(row.state), hero: assetHero(id, []), details: waitingFor("gallery", "Loading the asset…") }
        : { hero: waitingFor("gallery", "Loading the asset…") },
    );
  const asset = allAssets().find((a) => a.asset === id);
  const { current } = timeline;
  const found = shownVersions(id);
  const version = shownVersion(id);
  const batch = stepsShown(id).findLast((step) => !step.kept && step.batch)?.batch?.title ?? null;
  const isOneOfMany = (lineOf(id)?.versions.length ?? 0) > 1;
  const rounds = timeline.rounds
    .map((r, n) => {
      lightboxGroups[`round-${n}`] = r.images.map((i) => ({
        src: img(i.path),
        label: `${id} · ${pictureLabel(id, i)}`,
        view: i.view,
      }));
      const owner = r.images.map(({ path }) => found && ownerOf(found, path)).find(Boolean);
      return `<li data-round="${esc(r.round)}"><div class="label">${icon("history", "sm")} ${owner ? esc(ownerText(owner)) : `<span class="not-recorded">version: not recorded</span>`} <span class="faint">· ${esc(new Date(r.at).toLocaleString())}</span>${r.current ? ` <span class="chip new current">current</span>` : ""}</div>
        <div class="strip reel">${r.images.map((i, index) => `<button class="thumb" data-lightbox="round-${n}" data-index="${index}" aria-label="${esc(pictureLabel(id, i))}"><img loading="lazy" decoding="async" width="160" height="160" src="${small(i.path, 160)}" alt=""><span class="tag">${esc(i.view)}</span></button>`).join("")}</div></li>`;
    })
    .join("");
  const waiting = asset?.status === "to-review" || asset?.status === "partly";
  return shown({
    meta: `${row ? stateChip(row.state) : ""}${asset ? ` ${statusChip(asset.status)}${asset.qa === "open" ? ` <span class="chip status-open">${icon("alert", "sm")} ${QA_LABEL.open}</span>` : ""}` : ""} <span class="note">${esc([timeline.kind, ...(version ? (isOneOfMany ? [batch].filter(Boolean) : [ownerText({ version: version.version, batch })]) : [])].join(" · "))}</span>`,
    decide: asset
      ? `<a class="btn approve to-review" data-nav href="${esc(assetHref(id))}">${icon("review")} ${waiting ? "Review it" : `<span><span class="wide-only">Open in </span>Review</span>`}</a>`
      : row?.state === "waiting-for-you" && state.steps?.runner
        ? gateLink(id)
        : "",
    hero: assetHero(id, current),
    details: `${cameFrom(id)}${assetStages(id)}
    <details class="fold asset-rounds" data-keep-open="rounds:${esc(id)}"${state.openFolds.has(`rounds:${id}`) ? " open" : ""}><summary>Pictures by version (${timeline.rounds.length})</summary><ol class="timeline">${rounds}</ol></details>
    ${assetAgents(id)}`,
  });
}

type SettingsSection = { id: Route; label: string };
const PROJECT_SECTIONS: SettingsSection[] = [{ id: "style", label: "Style" }];
const APP_SECTIONS: SettingsSection[] = [
  { id: "rental", label: "GPU rental" },
  { id: "projects", label: "Projects and storage" },
  { id: "access", label: "Access and limits" },
];
const SETTINGS_ANCHOR_PAGE: Record<string, Route> = { compute: "rental", project: "projects" };
const EDITOR_ANCHORS = ["step-kinds", "gates", "storage", "limits"];

function openSettingsPage() {
  const anchor = location.hash.slice(1);
  const page = EDITOR_ANCHORS.includes(anchor)
    ? routeHref("workflow", { gone: "stages" })
    : ROUTE_PATH[SETTINGS_ANCHOR_PAGE[anchor] ?? "style"];
  history.replaceState(null, "", page);
  hashToShow = "";
}

function settingsShell(here: Route, content: string): string {
  const project = state.summary?.project.name ?? "";
  const links = (sections: SettingsSection[], current: Route) =>
    sections
      .map(
        (s) => `<a href="${ROUTE_PATH[s.id]}" data-nav${s.id === current ? ` aria-current="page"` : ""}>${s.label}</a>`,
      )
      .join("");
  const nav = `<div data-scope="project"><h2 class="mono">This project${project ? ` · ${esc(project)}` : ""}</h2>${links(PROJECT_SECTIONS, here)}</div>
    <div data-scope="app"><h2 class="mono">All projects</h2>${links(APP_SECTIONS, here)}</div>`;
  return `<header class="settings-head"><p class="settings-crumb mono">${project ? `${esc(project)} / ` : ""}settings · ${esc(sectionPath())}</p><h1>Settings</h1></header>
<div class="settings-shell"><nav class="settings-nav" aria-label="Settings pages">${nav}</nav><div class="settings-content">${content}</div></div>`;
}

const projectInAddress = () => (BASE.startsWith("/p/") ? decodeURIComponent(BASE.slice(3)) : undefined);

const ideasView = () =>
  ideasPage(
    head,
    waitingFor("ideas", "Loading the ideas…"),
    (capability) => doorsPanel(doorsOf([capability], { project: projectInAddress() }), "The same for an agent"),
    {
      direction: Boolean(state.summary?.counts.directionsWaiting),
      review: waitingForYou(),
      reviewHref: ROUTE_PATH.inbox,
    },
  );

type ToastAction = { label: string; icon?: IconKey; key?: string; run: () => void };

const keepTheMessageInPlace = (event: MouseEvent) => event.preventDefault();

function toast(message: string, tone = "", action?: ToastAction, lastsMs = action ? UNDO_MS : TOAST_MS): HTMLElement {
  const el = document.createElement("div");
  el.className = `toast ${tone}`;
  el.innerHTML = `${icon(tone === "error" ? "alert" : "approved")}<span>${esc(message)}</span>`;
  if (action) {
    const button = document.createElement("button");
    button.className = "btn ghost";
    button.innerHTML = `${icon(action.icon ?? "undo", "sm")} ${esc(action.label)}${action.key ? ` <kbd>${esc(action.key)}</kbd>` : ""}`;
    button.onmousedown = keepTheMessageInPlace;
    button.onclick = () => {
      action.run();
      el.remove();
    };
    el.append(button);
  }
  toasts.append(el);
  if (Number.isFinite(lastsMs)) setTimeout(() => el.remove(), lastsMs);
  return el;
}

const newClick = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function sendDecision<Answer>(
  what: string,
  images: string[],
  send: () => Promise<Answer>,
  unanswered: () => void = () => undefined,
): Promise<Answer> {
  let bar: HTMLElement | undefined;
  const forget = () => {
    bar?.remove();
    for (const image of images) sendAgainFor.delete(image);
  };
  return untilAnswered(
    () => unlessAnotherIsRecorded(send),
    (sendAgain, broken) => {
      const why = (on: string) =>
        broken instanceof AnotherIsRecorded
          ? `Another decision is being recorded, so your decision on ${on} is not recorded yet. Try again in a moment.`
          : `The dashboard has not answered your decision on ${on}. ${MAY_BE_RECORDED}`;
      const again = () => {
        forget();
        sendAgain();
        render();
        regions.main.focus({ preventScroll: true });
      };
      forget();
      for (const image of images) sendAgainFor.set(image, { again, why: why("this image") });
      bar = toast(why(what), "error", { label: "Try again", icon: "send", run: again }, Number.POSITIVE_INFINITY);
      unanswered();
      render();
    },
  ).finally(forget);
}

const MAY_BE_RECORDED = "It may be recorded or not. Try again: it is recorded only once.";

const unansweredNote = (image: string) =>
  sendAgainFor.has(image)
    ? `<div class="unanswered"><p class="problem">${esc(sendAgainFor.get(image)?.why ?? "")}</p><button class="btn block" data-action="send-again" data-image="${esc(image)}">${icon("send")} Try again</button></div>`
    : "";

function refuseWhileUnanswered(asset: string) {
  toast(`Your decision on ${asset} is still being recorded. Wait for it, then decide again.`, "error");
}

async function commit(pending: Pending) {
  const decided = `${pending.asset}|${pending.round}`;
  onItsWay.add(decided);
  pending.bar?.remove();
  let recorded = false;
  const res = await sendDecision(pending.asset, [decided], () =>
    post(`${BASE}/api/decisions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Decision-Id": pending.click },
      body: JSON.stringify(pending.body),
      keepalive: true,
    }),
  );
  if (!res.ok) {
    const { error } = (await res.json().catch(() => ({ error: res.statusText }))) as { error: string };
    toast(`Not recorded: ${error}`, "error");
  } else {
    recorded = true;
  }
  onItsWay.delete(decided);
  const draft = state.drafts[decided];
  const written = draft?.text.trim();
  if (!recorded) showAsset(pending.asset, pending.round);
  else if (draft?.refused && written === pending.body.text)
    toast(
      `Your first comment on ${pending.asset} is recorded. The second one has the same words and was not sent. It is kept in its box.`,
      "error",
    );
  else if (written === pending.body.text) delete state.drafts[decided];
  else if (written && pending.body.decision === "approve")
    toast(
      `${pending.asset} is approved. Your comment on it was not sent.${isRigPoseRound(pending.round) ? "" : " It is kept on the page of the asset."}`,
      "error",
    );
  if (state.pending === pending) state.pending = undefined;
  try {
    state.review = await getJson<Review>("/api/review");
    state.summary = await getJson<Summary>("/api/summary");
    if (route() === "inbox") await loadInbox();
  } catch {}
  render();
}

const isUnanswered = (item: ReviewItem) =>
  onItsWay.has(reviewKey(item)) ||
  [...state.writing].some(({ images }) =>
    images.some(
      ({ item: sent }) => sent.stage === IMAGE_REVIEW_STAGE && reviewKey(item) === `${sent.asset}|${sent.round}`,
    ),
  );

function flushPending() {
  const pending = state.pending;
  if (!pending || onItsWay.has(`${pending.asset}|${pending.round}`)) return;
  clearTimeout(pending.timer);
  void commit(pending);
}

let onScreen: { decides?: string; seen: Map<string, string[]> } = { seen: new Map() };

function rememberWhatIsShown() {
  const seen = new Map<string, string[]>();
  onScreen = { seen };
  if (route() === "inbox") {
    const listed = listedInInbox();
    onScreen.decides = listed && tileKey(listed.item);
    for (const item of undecidedIn(state.inbox)) seen.set(tileKey(item), shasToDecide(item));
    for (const { decided } of state.inbox?.groups ?? [])
      for (const image of decided) seen.set(tileKey(image), shasOfRound(image));
  } else if (reviewing()) {
    const item = currentItem();
    if (!item) return;
    onScreen.decides = reviewKey(item);
    seen.set(reviewKey(item), shasOfViews(item));
  }
}

function refuseWhatIsNotShown() {
  const shown = onScreen.decides?.split("|")[0] ?? "this image";
  toast(`Not recorded: the page had moved on from ${shown}. Look again, then decide.`, "error");
  render();
}

function decide(kind: "approve" | "comment") {
  const item = currentItem();
  if (onScreen.decides !== (item && reviewKey(item))) return refuseWhatIsNotShown();
  if (!item) return;
  const settled = (state.review?.approved ?? []).some((i) => i.asset === item.asset && i.round === item.round);
  if (kind === "approve" && (settled || (state.pending?.asset === item.asset && state.pending.round === item.round)))
    return;
  const body: Record<string, unknown> = {
    asset: item.asset,
    round: item.round,
    decision: kind,
    seen: onScreen.seen.get(reviewKey(item)),
  };
  if (kind === "comment") {
    const text = draft().text.trim();
    const unknown = viewTags(text).filter((t) => !Object.keys(item.views).includes(t));
    if (unknown.length) {
      toast(`Unknown view tag ${unknown.map((t) => `@${t}`).join(", ")}.`, "error");
      return;
    }
    const dangling = danglingTag(text);
    if (dangling) {
      toast(`@${dangling} needs text after it.`, "error");
      return;
    }
    if (!text) {
      toast("Write what the redraw should change first.", "error");
      (document.getElementById("comment-text") as HTMLTextAreaElement).focus();
      return;
    }
    body.text = text;
  }
  flushPending();
  void writeHeld();
  if (isUnanswered(item)) {
    if (kind === "comment") draft().refused = true;
    return refuseWhileUnanswered(item.asset);
  }
  if (kind === "comment") draft().refused = false;
  const pending: Pending = {
    click: newClick(),
    asset: item.asset,
    round: item.round,
    body,
    label: kind === "approve" ? "Approved" : "Comment sent",
    timer: 0,
  };
  pending.timer = window.setTimeout(() => void commit(pending), UNDO_MS);
  state.pending = pending;
  state.reviewView = "front";
  const next = reviewQueue()[state.reviewIndex + 1];
  if (openAsset() !== null && next) showAsset(next.asset, next.round);
  pending.bar = toast(`${pending.label}: ${item.asset}`, "", {
    label: "Undo",
    run: () => {
      clearTimeout(pending.timer);
      if (state.pending === pending) state.pending = undefined;
      showAsset(pending.asset, pending.round);
      render();
    },
  });
  render();
  regions.main.focus({ preventScroll: true });
}

function undo() {
  const pending = state.pending;
  if (!pending || onItsWay.has(`${pending.asset}|${pending.round}`)) return;
  clearTimeout(pending.timer);
  state.pending = undefined;
  showAsset(pending.asset, pending.round);
  pending.bar?.remove();
  toast(`Undone: ${pending.asset}`);
  render();
}

function stepView(delta: number) {
  const item = currentItem();
  if (!item) return;
  const views = Object.keys(item.views);
  state.reviewView = views[(views.indexOf(state.reviewView) + delta + views.length) % views.length];
  render();
}

function stepAsset(delta: number) {
  const queue = reviewQueue();
  state.reviewIndex = Math.min(Math.max(state.reviewIndex + delta, 0), Math.max(queue.length - 1, 0));
  state.reviewKey = undefined;
  const target = queue[state.reviewIndex];
  if (target) showAsset(target.asset, target.round);
  state.reviewView = "front";
  render();
}

function stepInboxView(delta: number) {
  const listed = listedInInbox();
  const count = listed ? inboxPictures(listed.item).length : 0;
  if (count < 2) return;
  state.compared = undefined;
  state.inboxView = (state.inboxView + delta + count) % count;
  render();
}

function stepInboxItem(delta: number) {
  const listed = listedInInbox();
  if (!listed) return;
  const queue = waitingInList();
  const shown = queue.indexOf(listed.item);
  const at = shown < 0 ? placeOfNewer(queue, listed.item) - (delta > 0 ? 1 : 0) : shown;
  const next = queue[Math.min(Math.max(at + delta, 0), queue.length - 1)];
  if (next && next !== listed.item) pickInInbox(next);
}

async function pickInReview(holder: HTMLElement, clicked?: HTMLElement) {
  const listed = listedInInbox();
  if (!listed || state.asking) return;
  state.asking = true;
  const after = neighbourOf(listed.item);
  const place = location.search;
  let holds = true;
  const letGo = () => {
    if (holds) state.asking = false;
    holds = false;
  };
  try {
    await pickDesign(holder, clicked, letGo);
  } finally {
    const stillWaits = after && waitingItems().some(({ item }) => tileKey(item) === tileKey(after));
    if (holds || location.search === place) moveOnFrom(listed.item, stillWaits ? after : undefined);
    letGo();
  }
}

const placeOfNewer = (queue: InboxItem[], item: InboxItem) =>
  queue.findIndex((each) => decisionOf(each) === decisionOf(item));

function neighbourOf(item: InboxItem): InboxItem | undefined {
  const queue = waitingInList();
  const at = queue.indexOf(item);
  return at < 0 ? (queue[placeOfNewer(queue, item)] ?? queue[0]) : (queue[at + 1] ?? queue[at - 1]);
}

function forgetEmptyLists() {
  const waiting = new Set(
    everythingThatWaits().flatMap(({ item: { type }, label }) => [
      modeScope({}),
      modeScope({ type }),
      modeScope({ type, step: label }),
    ]),
  );
  for (const scope of defaultModes.keys()) if (!waiting.has(scope)) defaultModes.delete(scope);
  settleReviewAddress();
}

function settleReviewAddress() {
  if (route() !== "inbox") return;
  const params = filters();
  const before = params.toString();
  for (const [key, value] of [
    ["list", reviewStep()],
    ["type", reviewType()],
  ] as const)
    value === undefined ? params.delete(key) : params.set(key, value);
  if (params.toString() !== before)
    history.replaceState(null, "", `${location.pathname}${params.size ? `?${params}` : ""}`);
}

const imageCount = (n: number) => `${n} ${n === 1 ? "image" : "images"}`;

const namedImage = (item: InboxItem) => (isReplacedImage(item) ? `${item.asset}: ${replacedText(item)}` : item.asset);

function heldText(images: HeldImage[]): string {
  const [first] = images;
  const what = images.length === 1 ? namedImage(first.item) : imageCount(images.length);
  if (first.decision === "redo") return `Redo asked for ${what}`;
  if (images.every(({ decision }) => decision === "qa-passed")) return `QA passed for ${what}`;
  const too = images.flatMap(({ item }) => item.decidesToo ?? []);
  return `Approved ${what}${tooInShort(too, images.length === 1)}`;
}

function bulkBody(images: HeldImage[], comment: string): string {
  const groups = new Map<string, object & { assets: string[]; seen: Record<string, string[] | undefined> }>();
  for (const { item, decision, seed, try: picked, seen } of images) {
    const shared = {
      decision,
      round: item.round,
      stage: item.stage,
      ...(seed === undefined ? {} : { seed }),
      ...(picked === undefined ? {} : { try: picked }),
    };
    const key = JSON.stringify(shared);
    const group = groups.get(key) ?? { ...shared, assets: [], seen: {} };
    group.assets.push(item.asset);
    group.seen[item.asset] = seen;
    groups.set(key, group);
  }
  return JSON.stringify({ groups: [...groups.values()], comment });
}

const MOST_BYTES_SENT_ON_LEAVING = 60_000;
const bytesOf = (images: HeldImage[], comment: string) => new Blob([bulkBody(images, comment)]).size;

function survivesLeaving(): boolean {
  const sending = [...state.writing].map(({ images, comment }) => bytesOf(images, comment));
  return sending.reduce((sum, bytes) => sum + bytes, 0) <= MOST_BYTES_SENT_ON_LEAVING;
}

function hold(decided: HeldImage[], comment: string, from: Held["from"], search: string): boolean {
  const images = decided.map((image) => ({
    ...image,
    seen: image.seen ?? onScreen.seen.get(tileKey(image.item)) ?? [],
  }));
  if (bytesOf(images, comment) > MOST_BYTES_SENT_ON_LEAVING) {
    toast("This decision is too large to send at once: select fewer images or shorten the note.", "error");
    return false;
  }
  void writeHeld();
  const bar = toast(heldText(images), "", { label: "Undo", key: "Z", run: undoHeld }, Number.POSITIVE_INFINITY);
  bar.dataset.held = "";
  state.held = {
    click: newClick(),
    images,
    comment,
    from,
    search,
    bar,
    timer: window.setTimeout(() => void writeHeld(), HOLD_MS),
  };
  return true;
}

function undoHeld() {
  const { held } = state;
  if (!held) return;
  clearTimeout(held.timer);
  held.bar.remove();
  state.held = undefined;
  if (held.from === "grid" && !state.gridNote) selectAgain(held, held.images);
  if (route() === "inbox") history.replaceState(null, "", `${location.pathname}${held.search}`);
  const [undone] = held.images;
  if (held.from === "one" && undone) state.inboxAt = tileKey(undone.item);
  announcer.textContent = "Undone.";
  render();
}

function selectAgain(held: Held, images: HeldImage[]) {
  state.gridSelected = new Map(images.map(({ item, seen = [] }) => [tileKey(item), seen]));
  state.gridNote = held.note;
  document.getElementById("grid-note")?.blur();
}

const UNCONFIRMED_KEY = `review-unconfirmed:${PROJECT_ID}:`;

function rememberUnconfirmed(images: HeldImage[]): string {
  const key = `${UNCONFIRMED_KEY}${newClick()}`;
  try {
    localStorage.setItem(key, JSON.stringify(images.map(({ item }) => tileKey(item))));
  } catch (error) {
    console.warn("a decision lost while the page closes will not be reported", error);
  }
  return key;
}

const undecidedIn = (inbox: Inbox | undefined): InboxItem[] => [
  ...(inbox?.groups ?? []).flatMap(({ items }) => items),
  ...(inbox?.replaced ?? []),
];

async function reportUnconfirmed() {
  const kept = Object.keys(localStorage).filter((key) => key.startsWith(UNCONFIRMED_KEY));
  if (!kept.length) return;
  const sent = kept.flatMap((key) => JSON.parse(localStorage.getItem(key) ?? "[]") as string[]);
  const inbox = await getJson<Inbox>("/api/inbox?settled=1");
  for (const key of kept) localStorage.removeItem(key);
  const waiting = new Set(undecidedIn(inbox).map(tileKey));
  const lost = sent.filter((key) => waiting.has(key)).length;
  if (lost) toastNotRecorded(lost, sent.length, "the page closed before the dashboard answered");
}

function toastUntilClosed(message: string) {
  toast(message, "error", { label: "Close", icon: "close", run: () => undefined }, Number.POSITIVE_INFINITY);
}

function toastNotRecorded(lost: number, sent: number, reason: string) {
  const count = lost === sent ? imageCount(lost) : `${lost} of ${imageCount(sent)}`;
  toastUntilClosed(`${count} ${lost === 1 ? "was" : "were"} not recorded: ${reason}. Decide again.`);
}

const toastNotCopied = (reason: string) =>
  toastUntilClosed(`Recorded, but not every picture was copied into the project folder: ${reason}`);

async function sendHeld({ click, images, comment }: Held): Promise<NotRecorded[]> {
  const allFailed = (error: string): NotRecorded[] =>
    images.map(({ item: { asset, round, stage } }) => ({ asset, round, stage, error }));
  try {
    let attempts = 0;
    const reviewed = images.filter(({ item }) => item.stage === IMAGE_REVIEW_STAGE);
    const res = await sendDecision(
      images.length === 1 ? images[0].item.asset : imageCount(images.length),
      reviewed.map(({ item }) => `${item.asset}|${item.round}`),
      () => {
        attempts += 1;
        return post(`${BASE}/api/stage-reviews/bulk`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Decision-Id": click },
          body: bulkBody(images, comment),
          keepalive: survivesLeaving(),
        }).catch(async (broken) => {
          if (attempts > 1) throw broken;
          await getJson<Inbox>("/api/inbox?settled=1");
          await refreshReview();
          if (attempts > 1) throw broken;
          return undefined;
        });
      },
    );
    if (!res) throw new Error("no connection");
    const answer = (await res.json().catch(() => ({}))) as {
      failed?: NotRecorded[];
      not_copied?: string[];
      error?: string;
    };
    if (answer.not_copied) toastNotCopied(answer.not_copied.join("; "));
    return res.ok && answer.failed ? answer.failed : allFailed(answer.error ?? `the dashboard answered ${res.status}`);
  } catch {
    return allFailed("this page could not reach the dashboard").map((image) => ({ ...image, unanswered: true }));
  }
}

async function writeHeld() {
  const { held } = state;
  if (!held) return;
  clearTimeout(held.timer);
  held.bar.remove();
  state.held = undefined;
  state.writing.add(held);
  const unconfirmed = rememberUnconfirmed(held.images);
  const answered = await sendHeld(held);
  const refused = new Set(answered.map(tileKey));
  const recorded = held.images.filter(({ item }) => !refused.has(tileKey(item)));
  leaveInbox(recorded.map(({ item }) => item));
  for (const { item } of recorded) forgetNotes(`${item.asset}|${item.round}|${item.stage}`);
  await refreshReview().catch(() => undefined);
  state.writing.delete(held);
  localStorage.removeItem(unconfirmed);
  forgetEmptyLists();
  const waiting = new Set(undecidedIn(state.inbox).map(tileKey));
  const failed = answered.filter((image) => !image.unanswered || waiting.has(tileKey(image)));
  if (failed.length) {
    const lost = new Set(failed.map(tileKey));
    const choosing = state.gridSelected.size > 0 || state.gridNote !== undefined;
    if (held.from === "grid" && !choosing)
      selectAgain(
        held,
        held.images.filter(({ item }) => lost.has(tileKey(item))),
      );
    toastNotRecorded(failed.length, held.images.length, failed[0].error);
  }
  render();
}

function leaveInbox(items: InboxItem[]) {
  const gone = new Set(items.map(tileKey));
  for (const group of state.inbox?.groups ?? []) group.items = group.items.filter((item) => !gone.has(tileKey(item)));
  if (state.inbox) state.inbox.replaced = state.inbox.replaced.filter((item) => !gone.has(tileKey(item)));
}

async function refreshReview() {
  state.summary = await getJson<Summary>("/api/summary");
  [state.steps, state.review] = await Promise.all([
    getJson<StepsReport>("/api/steps"),
    getJson<Review>("/api/review"),
    loadInbox(),
  ]);
}

function decideShown(image: Omit<HeldImage, "label">, comment = "") {
  const listed = listedInInbox();
  if (!listed) return;
  if (onItsWay.has(tileKey(image.item))) return refuseWhileUnanswered(image.item.asset);
  const after = neighbourOf(listed.item);
  const params = filters();
  if (!params.has("batch")) pointAt(params, listed.item);
  state.compared = undefined;
  if (hold([{ ...image, label: listed.label }], comment, "one", `?${params}`) && image.decision !== "redo") playStamp();
  forgetEmptyLists();
  moveOnFrom(listed.item, after);
}

async function decideStep(holder: HTMLElement, action: string) {
  const listed = listedInInbox();
  if (state.asking) return;
  if (!listed || holder.dataset.asset !== listed.item.asset) return refuseWhatIsNotShown();
  const key = holder.dataset.step ?? "";
  const seen = onScreen.seen.get(tileKey(listed.item));
  const item = { ...listed.item, round: holder.dataset.round ?? "", stage: holder.dataset.stage ?? "" };
  const comment = (state.stepNotes[key] ?? "").trim();
  if (action !== "step-redo") {
    const picked = holder.querySelector<HTMLInputElement>("[data-step-try]:checked")?.value;
    const decision = action === "step-qa" ? "qa-passed" : "approved";
    const choice =
      decision === "approved" ? { seed: state.stepSeeds[key], try: picked ? Number(picked) : undefined } : {};
    return decideShown({ item, decision, ...choice }, comment);
  }
  if (!comment) return holder.querySelector<HTMLTextAreaElement>("textarea")?.focus();
  const confirmed = await askOnce(() =>
    confirmEstimate(
      { asset: item.asset, stage: item.stage },
      `Redo ${item.stage} of ${item.asset}?`,
      "Ask for the redo",
    ),
  );
  if (!confirmed) return;
  if (listedInInbox()?.item.asset === item.asset) return decideShown({ item, decision: "redo", seen }, comment);
  toast(`Not recorded: ${item.asset} no longer waits here.`, "error");
}

async function askOnce(ask: () => Promise<boolean>): Promise<boolean> {
  state.asking = true;
  try {
    return await ask();
  } catch (error) {
    toast(`Nothing sent: ${(error as Error).message}`, "error");
    return false;
  } finally {
    state.asking = false;
  }
}

function selectedInGrid(): Listed[] {
  return waitingItems().filter(({ item }) => state.gridSelected.has(tileKey(item)));
}

function decideSelected(
  decision: "approved" | "redo",
  comment = "",
  selected = selectedInGrid(),
  seen = state.gridSelected,
) {
  const images = selected.map(
    ({ item, label }): HeldImage => ({
      item,
      label,
      seen: seen.get(tileKey(item)),
      decision: decision === "approved" && item.gate === "qa" ? "qa-passed" : decision,
    }),
  );
  if (!images.length || !hold(images, comment, "grid", location.search)) return;
  if (state.held) state.held.note = state.gridNote;
  forgetEmptyLists();
  state.gridSelected.clear();
  state.gridNote = undefined;
  render();
  regions.main.focus({ preventScroll: true });
}

async function redoSelected() {
  if (state.asking || !selectedInGrid().length) return;
  const comment = (state.gridNote ?? "").trim();
  if (!comment) {
    state.gridNote ??= "";
    render();
    return document.getElementById("grid-note")?.focus();
  }
  const seen = new Map(state.gridSelected);
  const selected = selectedInGrid();
  if (!(await askOnce(() => confirmRedo(selected, comment)))) return;
  const waiting = new Set(waitingItems().map(({ item }) => tileKey(item)));
  const stillWaits = ({ item }: Listed) => waiting.has(tileKey(item));
  const gone = selected.filter((image) => !stillWaits(image)).map(({ item }) => item.asset);
  if (gone.length)
    toast(`Not recorded: ${gone.join(", ")} no longer ${gone.length === 1 ? "waits" : "wait"} here.`, "error");
  decideSelected("redo", comment, selected.filter(stillWaits), seen);
}

async function confirmRedo(images: Listed[], comment: string): Promise<boolean> {
  const res = await fetch(`${BASE}/api/stage-reviews/bulk/estimate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: bulkBody(
      images.map((image) => ({ ...image, decision: "redo" })),
      comment,
    ),
  });
  const answer = (await res.json()) as { estimates: RunEstimate[]; error?: string };
  if (!res.ok) throw new Error(answer.error ?? `${res.status}`);
  const question = `<h3>Ask for a redo of ${imageCount(images.length)}?</h3>${estimateNote(combined(answer.estimates))}`;
  return Boolean(await choose(question, "Ask for a redo"));
}

const selectShown = (key: string) => state.gridSelected.set(key, onScreen.seen.get(key) ?? []);

function toggleTile(key: string, extend: boolean) {
  const keys = waitingInList().map(tileKey);
  const from = keys.indexOf(state.gridAnchor ?? "");
  const to = keys.indexOf(key);
  if (extend && from >= 0) for (const each of keys.slice(Math.min(from, to), Math.max(from, to) + 1)) selectShown(each);
  else if (!state.gridSelected.delete(key)) selectShown(key);
  state.gridAnchor = key;
  render();
}

function clearSelection() {
  state.gridSelected.clear();
  state.gridNote = undefined;
  render();
}

function showList(label: string | undefined, list: ReviewList = "waiting") {
  state.inboxAt = undefined;
  const type = reviewType();
  const params = new URLSearchParams({ ...typeAsked(), ...(label ? { list: label } : {}) });
  const isEmpty = !everythingThatWaits().some(
    (listed) => listed.label === label && (!type || listed.item.type === type),
  );
  if (list !== "waiting" || (label && isEmpty)) params.set("show", list);
  history.replaceState(null, "", `${location.pathname}${params.size ? `?${params}` : ""}`);
  settleReviewAddress();
  state.inboxView = 0;
  render();
}

async function redoDecided(key: string) {
  const image = inboxGroups()
    .flatMap(({ decided }) => decided)
    .find((each) => tileKey(each) === key);
  if (!image || state.asking) return;
  const { asset, round, stage } = image;
  if (onItsWay.has(key)) return refuseWhileUnanswered(asset);
  const shown = onScreen.seen.get(key);
  const seen = shown?.length ? shown : undefined;
  const comment = (state.stepNotes[key] ?? "").trim();
  if (state.redoOf !== key || !comment) {
    state.redoOf = key;
    render();
    return document.getElementById(`decided-note-${key}`)?.focus();
  }
  if (!(await askOnce(() => confirmEstimate({ asset, stage }, `Redo ${stage} of ${asset}?`, "Ask for the redo"))))
    return;
  void writeHeld();
  onItsWay.add(key);
  try {
    const click = newClick();
    const res = await sendDecision(asset, [key], () =>
      post(`${BASE}/api/stage-reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Decision-Id": click },
        body: JSON.stringify({ asset, round, stage, decision: "redo", comment, seen }),
      }),
    );
    const answer = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(answer.error ?? `${res.status}`);
  } catch (error) {
    onItsWay.delete(key);
    toast(`Not recorded: ${(error as Error).message}`, "error");
    return render();
  }
  onItsWay.delete(key);
  const written = (state.stepNotes[key] ?? "").trim();
  forgetNotes(key);
  if (state.redoOf === key) state.redoOf = undefined;
  if (!written || written === comment) toast(`Redo asked for ${asset}`);
  else
    toastUntilClosed(
      `Redo asked for ${asset} with the note “${comment}”. The note was changed since, and was not sent: “${written}”`,
    );
  await refreshReview().catch(() => undefined);
  render();
}

function chooseMode(mode: ReviewMode) {
  localStorage.setItem(REVIEW_MODE_KEY, mode);
  showList(reviewStep());
}

function moveOnFrom(decided: InboxItem, next: InboxItem | undefined) {
  if (route() !== "inbox") return render();
  state.inboxAt = undefined;
  const params = filters();
  const stillWaits =
    decided.why === undefined && waitingItems().some(({ item }) => decisionOf(item) === decisionOf(decided));
  if (!stillWaits) {
    for (const opened of ["asset", "batch", "stage"]) params.delete(opened);
    if (next) {
      state.inboxAt = tileKey(next);
      pointAt(params, next);
    }
    history.replaceState(null, "", `${location.pathname}${params.size ? `?${params}` : ""}`);
  }
  state.inboxView = 0;
  state.inboxStill = false;
  render();
}

function imageItem(listed: Listed): ReviewItem | undefined {
  return reviewQueue().find((i) => i.asset === listed.item.asset && i.round === listed.item.round);
}

let lightboxOpener: HTMLElement | undefined;

function openLightbox(group: string, index: number) {
  const images = lightboxGroups[group];
  if (!images?.length) return;
  if (!state.lightbox)
    lightboxOpener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  state.lightbox = { images, index, zoomed: false };
  renderLightbox();
}

function closeLightbox() {
  state.lightbox = undefined;
  renderLightbox();
  const selector = lightboxOpener && focusSelector(lightboxOpener);
  const opener = lightboxOpener?.isConnected
    ? lightboxOpener
    : selector
      ? regions.main.querySelector<HTMLElement>(selector)
      : undefined;
  opener?.focus({ preventScroll: true });
  lightboxOpener = undefined;
}

function renderLightbox() {
  const box = state.lightbox;
  document.documentElement.style.overflow = box ? "hidden" : "";
  if (!box) {
    lightbox.hidden = true;
    patch(lightbox, "");
    return;
  }
  const current = box.images[box.index];
  lightbox.hidden = false;
  patch(
    lightbox,
    `<header><span class="ellipsis">${esc(current.label)}</span><span class="chips"><span class="mono">${box.index + 1} / ${box.images.length}</span><button class="btn ghost icon" data-action="close-lightbox" aria-label="Close the viewer">${icon("close")}</button></span></header>
    <div class="frame ${box.zoomed ? "zoomed" : ""}" data-action="zoom" data-swipe="lightbox" data-keep-scroll="lightbox"><img src="${current.src}" alt="${esc(current.label)}"></div>
    <footer>${provenancePanel(storePathOf(current.src), { namesTheRun: galleryAsset() === null })}${box.images.length > 1 ? `<button class="btn ghost icon" data-action="lb-prev" aria-label="Previous image">${icon("prev")}</button>${box.images.map((im, i) => `<button class="chip" aria-pressed="${i === box.index}" data-lb="${i}">${esc(im.view ?? im.label.split(" · ").at(-1) ?? i + 1)}</button>`).join("")}<button class="btn ghost icon" data-action="lb-next" aria-label="Next image">${icon("next")}</button>` : ""}</footer>`,
  );
  if (!lightbox.contains(document.activeElement))
    lightbox.querySelector<HTMLElement>("[data-action=close-lightbox]")?.focus();
}

function centreZoomedImage() {
  const frame = lightbox.querySelector<HTMLElement>(".frame.zoomed");
  if (!frame) return;
  const centre = () =>
    frame.scrollTo((frame.scrollWidth - frame.clientWidth) / 2, (frame.scrollHeight - frame.clientHeight) / 2);
  centre();
  frame.querySelector("img")?.decode().then(centre, centre);
}

function stepLightbox(delta: number) {
  const box = state.lightbox;
  if (!box) return;
  box.index = (box.index + delta + box.images.length) % box.images.length;
  box.zoomed = false;
  renderLightbox();
}

function trapFocus(event: KeyboardEvent) {
  const stops = [...lightbox.querySelectorAll<HTMLElement>("button")];
  const first = stops[0];
  const last = stops.at(-1);
  if (!first || !last) return;
  const active = document.activeElement;
  if (event.shiftKey && (active === first || !lightbox.contains(active))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || !lightbox.contains(active))) {
    event.preventDefault();
    first.focus();
  }
}

const openRowMenus = () => [...document.querySelectorAll<HTMLDetailsElement>("details.row-menu[open]")];

function closeRowMenusOutside(target: Node) {
  for (const menu of openRowMenus()) if (!menu.contains(target)) menu.open = false;
}

function closeRowMenuOnEscape(): boolean {
  const menus = openRowMenus();
  const focusIdle = !document.activeElement || document.activeElement === document.body;
  const menu = menus.find((m) => m.contains(document.activeElement)) ?? (focusIdle ? menus[0] : undefined);
  if (!menu) return false;
  menu.open = false;
  menu.querySelector<HTMLElement>(":scope > summary")?.focus();
  return true;
}

document.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  closeRowMenusOutside(target);
  if (state.switcherOpen && !target.closest(".switcher")) {
    closeSwitcher();
  }
  const nav = target.closest<HTMLAnchorElement>("a[data-nav]");
  if (nav && !event.metaKey && !event.ctrlKey) {
    event.preventDefault();
    if (nav.matches(".asset-view .crumb a")) return closeAsset();
    if (nav.matches(".stage-model, .version-entry a, .version-try")) heroView = undefined;
    if (nav.matches(".stage-model") && narrowWindow.matches) state.assetDetails = false;
    navigate((event.shiftKey ? nav.dataset.shiftHref : undefined) ?? nav.getAttribute("href") ?? "/");
    if (nav.matches(".line-step")) document.querySelector(".asset-stage")?.scrollIntoView({ block: "nearest" });
    return;
  }
  const lb = target.closest<HTMLElement>("[data-lightbox]");
  if (lb) return openLightbox(lb.dataset.lightbox ?? "", Number(lb.dataset.index ?? 0));
  const action = target.closest<HTMLElement>("[data-action]")?.dataset.action;
  if (
    handleCapabilityAction(action, target) ||
    handleIdeasAction(action, target) ||
    handleRentalAction(action, target) ||
    handleRegenerateAction(action, target) ||
    handleSettingsAction(action, target, state.settings)
  )
    return;
  if (event.detail > 0 && target.closest(".rv-decide, .rv-film, .rv-source, [data-action=inbox-view]"))
    regions.main.focus({ preventScroll: true });
  const box = state.lightbox;
  switch (action) {
    case "style-propose":
      state.styleEditOpen = true;
      render();
      document.querySelector(".style-edit")?.scrollIntoView({ block: "start" });
      return;
    case "inbox-pick":
      return pickInInbox(itemOf(target.closest<HTMLElement>("[data-key]")?.dataset.key));
    case "compare": {
      const source = target.closest<HTMLElement>("[data-compare]")?.dataset.compare as Source;
      if (event.detail === 0) compareWith(state.compared?.source === source ? undefined : source);
      return;
    }
    case "inbox-model":
      state.compared = undefined;
      state.inboxStill = false;
      return render();
    case "inbox-view":
      state.compared = undefined;
      state.inboxStill = true;
      state.inboxView = Number(target.closest<HTMLElement>("[data-index]")?.dataset.index ?? 0);
      return render();
    case "inbox-approve-images":
    case "inbox-redo-images": {
      const listed = listedInInbox();
      if (onScreen.decides !== (listed && tileKey(listed.item))) return refuseWhatIsNotShown();
      const item = listed && imageItem(listed);
      if (!item) return toast("These views are not in the review list yet. Reload the page.", "error");
      if (action === "inbox-approve-images")
        return event.detail > 1 ? undefined : void decideShown({ item: listed.item, decision: "approved" });
      state.reviewKey = reviewKey(item);
      return navigate(ROUTE_PATH.review);
    }
    case "prev-asset":
      return stepAsset(-1);
    case "next-asset":
      return stepAsset(1);
    case "approve":
      return decide("approve");
    case "comment":
      return decide("comment");
    case "send-again":
      return sendAgainFor.get(target.dataset.image ?? "")?.again();
    case "focus-comment":
      return document.getElementById("comment-text")?.focus();
    case "prev-view":
      return stepView(-1);
    case "next-view":
      return stepView(1);
    case "toggle-run-asset": {
      const asset = target.closest<HTMLElement>("[data-run-asset]")?.dataset.runAsset ?? "";
      if (!state.runAssetsOpen.delete(asset)) state.runAssetsOpen.add(asset);
      return render();
    }
    case "more-run-assets":
      state.runAssetsShown += RUN_ASSETS_PAGE;
      return render();
    case "toggle-run": {
      const key = target.closest<HTMLElement>("[data-run]")?.dataset.run;
      state.runOpen = state.runOpen === key ? undefined : key;
      return render();
    }
    case "stage-pick":
      return pickStage(target.closest<HTMLElement>("[data-row]")?.dataset.row);
    case "stage-close":
      return pickStage(undefined);
    case "start-run": {
      const { batch } = target.dataset;
      return void startRun(batch ? { batch } : {});
    }
    case "start-run-copy":
      return void copyStartCommands(target);
    case "run-filter":
      state.runFilter = (target.closest<HTMLElement>("[data-filter]")?.dataset.filter ?? "all") as RunFilter;
      state.runAssetsShown = RUN_ASSETS_PAGE;
      return render();
    case "step-approve":
    case "step-qa":
    case "step-redo": {
      const holder = target.closest<HTMLElement>("[data-step]");
      const secondClickOnApprove = event.detail > 1 && action !== "step-redo";
      if (holder && !secondClickOnApprove) void decideStep(holder, action);
      return;
    }
    case "step-pick": {
      const holder = target.closest<HTMLElement>("[data-step]");
      const clicked = target.closest<HTMLElement>("[data-action]") ?? undefined;
      if (holder) void (route() === "inbox" ? pickInReview(holder, clicked) : pickDesign(holder, clicked));
      return;
    }
    case "review-list": {
      const label = target.closest<HTMLElement>("[data-list]")?.dataset.list;
      return showList(label === reviewStep() ? undefined : label, shownList());
    }
    case "review-show":
      return showList(
        reviewStep(),
        REVIEW_LISTS.find((list) => list === target.closest<HTMLElement>("[data-show]")?.dataset.show),
      );
    case "decided-redo":
      return void redoDecided(target.closest<HTMLElement>("[data-key]")?.dataset.key ?? "");
    case "decided-cancel":
      state.redoOf = undefined;
      return render();
    case "review-mode":
      return chooseMode(target.closest<HTMLElement>("[data-mode]")?.dataset.mode === "grid" ? "grid" : "one");
    case "review-size":
      localStorage.setItem(IN_GAME_SIZE_KEY, target.closest<HTMLElement>("[data-size]")?.dataset.size ?? "");
      return render();
    case "grid-tile":
      return toggleTile(target.closest<HTMLElement>("[data-key]")?.dataset.key ?? "", event.shiftKey);
    case "grid-all":
      for (const item of waitingInList()) selectShown(tileKey(item));
      return render();
    case "grid-clear":
      return clearSelection();
    case "grid-approve":
      return decideSelected("approved");
    case "grid-redo":
      return void redoSelected();
    case "more-assets":
      assetsShown += ASSET_PAGE;
      return render();
    case "asset-details":
      state.assetDetails = Boolean(target.closest(".version-reading")) || !showsAssetDetails();
      return render();
    case "hero-view":
      heroView = {
        asset: galleryAsset() ?? "",
        type: shownType(),
        view: target.closest<HTMLElement>("[data-view]")?.dataset.view ?? "",
      };
      return render();
    case "hero-model":
      heroView = { asset: galleryAsset() ?? "", type: shownType() };
      return render();
    case "stage-only": {
      const button = target.closest<HTMLElement>("[data-action]");
      if (button) void runStageOnly(button);
      return;
    }
    case "run-stop-after": {
      const batch = target.closest<HTMLElement>("[data-batch]")?.dataset.batch ?? "";
      void sendRunAction(
        "batches/stop-after",
        { batch, stage: SHAPE_STAGE },
        `batch ${batch} stops after ${SHAPE_STAGE}`,
      );
      return;
    }
    case "stop-waiting":
      void sendRunAction("runs/stop-waiting", {}, "The run stops waiting");
      return;
    case "release-into-run": {
      const batch = target.dataset.batch ?? "";
      target.closest("dialog")?.close("cancel");
      return void sendRunAction("batches/resume", { batch }, `batch ${batch} released`).then(() => startRun());
    }
    case "start-rented": {
      const batch = target.dataset.batch ?? "";
      target.closest("dialog")?.close("cancel");
      return void startRun({ batch });
    }
    case "run-release": {
      const batch = target.closest<HTMLElement>("[data-batch]")?.dataset.batch ?? "";
      void sendRunAction("batches/resume", { batch }, `batch ${batch} released`);
      return;
    }
    case "more":
      state.findingsShown += FINDINGS_PAGE;
      return render();
    case "close-lightbox":
      return closeLightbox();
    case "copy-prompt":
      return void copyPrompt(target);
    case "rerun": {
      const button = target.closest<HTMLElement>("[data-action]");
      if (button) void rerunFromHere(button);
      return;
    }
    case "zoom":
      if (box) box.zoomed = !box.zoomed;
      renderLightbox();
      return centreZoomedImage();
    case "lb-prev":
      return stepLightbox(-1);
    case "lb-next":
      return stepLightbox(1);
  }
  const lbIndex = target.closest<HTMLElement>("[data-lb]");
  if (lbIndex && box) {
    const index = Number(lbIndex.dataset.lb);
    if (index !== box.index) box.zoomed = false;
    box.index = index;
    return renderLightbox();
  }
  const tagOption = target.closest<HTMLElement>("[data-tag]");
  if (tagOption) return insertTag(tagOption.dataset.tag ?? "", true);
  const view = target.closest<HTMLElement>("[data-view]");
  if (view) {
    state.reviewView = view.dataset.view ?? "front";
    if (draft().text.trim()) return insertTag(state.reviewView, false);
    return render();
  }
  const filter = target.closest<HTMLElement>("[data-filter]");
  if (filter) return setFilter(filter.dataset.filter ?? "", filter.dataset.value);
  const range = target.closest<HTMLElement>("[data-range]");
  if (range) {
    state.chartRange = Number(range.dataset.range);
    return render();
  }
});

const LONGEST_CLICK_MS = 350;
let comparePress: { source: Source; again: boolean; at: number } | undefined;
let comparesWithKey = false;

document.addEventListener("pointerdown", (event) => {
  const source = (event.target as Element).closest?.<HTMLElement>("[data-compare]")?.dataset.compare as Source;
  if (!source || event.button !== 0) return;
  comparePress = { source, again: state.compared?.source === source, at: event.timeStamp };
  compareWith(source);
});

document.addEventListener("pointerup", (event) => {
  if (!comparePress) return;
  const { source, again, at } = comparePress;
  comparePress = undefined;
  const isClick =
    event.timeStamp - at < LONGEST_CLICK_MS &&
    (event.target as Element).closest?.<HTMLElement>("[data-compare]")?.dataset.compare === source;
  compareWith(isClick && !again ? source : undefined);
});

function endCompareHeld() {
  if (!comparePress && !comparesWithKey) return;
  comparePress = undefined;
  comparesWithKey = false;
  compareWith(undefined);
}
document.addEventListener("pointercancel", endCompareHeld);
window.addEventListener("blur", endCompareHeld);
document.addEventListener("keyup", (event) => {
  if (event.key.toLowerCase() === "c" && comparesWithKey) endCompareHeld();
});

function compareWhileHeld() {
  const thumbnail = regions.main.querySelector<HTMLElement>("[data-compare]");
  if (!thumbnail) return;
  comparesWithKey = true;
  compareWith(thumbnail.dataset.compare as Source);
}

document.addEventListener("contextmenu", (event) => {
  if ((event.target as Element).closest?.("[data-compare]")) event.preventDefault();
});

document.addEventListener("dblclick", (event) => {
  const tile = (event.target as HTMLElement).closest<HTMLElement>(".rv-tile");
  if (tile) pickInInbox(itemOf(tile.dataset.key));
});

document.addEventListener("input", (event) => {
  const target = event.target as HTMLElement;
  if (target.id === "grid-note") state.gridNote = (target as HTMLTextAreaElement).value;
  if (target instanceof HTMLInputElement && target.dataset.compare !== undefined) {
    target.closest<HTMLElement>(".compare")?.style.setProperty("--split", `${target.value}%`);
  }
  if (target.id === "comment-text") {
    keepComment(target as HTMLTextAreaElement);
    state.caret = (target as HTMLTextAreaElement).selectionStart;
    updateTagHints();
  }
  if (target.id === "finding-search" || target.id === "asset-search")
    setFilter("q", (target as HTMLInputElement).value || undefined);
});

document.addEventListener("change", (event) => {
  const target = event.target as HTMLElement;
  const pair = target.matches("#compare-a, #compare-b") && pickedPair();
  if (pair) return navigate(hrefHere({ compare: pair }));
  if (target.id === "finding-kind" || target.id === "asset-kind")
    setFilter("kind", (target as HTMLSelectElement).value || undefined);
});

document.addEventListener("keydown", (event) => {
  const typing =
    event.target instanceof HTMLTextAreaElement ||
    (event.target instanceof HTMLInputElement && !event.target.closest(".mv-moment")) ||
    event.target instanceof HTMLSelectElement;
  if (state.switcherOpen && event.key === "Escape") {
    closeSwitcher();
    document.querySelector<HTMLElement>("#bar .switcher summary")?.focus();
    return;
  }
  if (state.lightbox) {
    if (event.key === "Escape" || event.key === "f") closeLightbox();
    else if (event.key === "ArrowRight" || event.key === "ArrowLeft") stepLightbox(event.key === "ArrowRight" ? 1 : -1);
    else if (event.key === "Tab") trapFocus(event);
    return;
  }
  if (document.querySelector("dialog[open]")) return;
  if (event.key === "Escape" && closeRowMenuOnEscape()) {
    event.preventDefault();
    return;
  }
  if (event.key === "Escape" && !event.isComposing && document.querySelector(".idea-panel")) {
    handleIdeasAction("idea-close", document.body);
    return;
  }
  const leavesComparison = event.key === "Escape" && Boolean(comparedPair());
  if (galleryAsset() !== null && (leavesComparison || !isTyping(event.target))) return assetKey(event);
  if (route() === "inbox") return inboxKey(event, typing);
  if (!reviewing()) return;
  if (typing) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (!(event.target as HTMLTextAreaElement).readOnly) decide("comment");
    } else if (event.key === "Escape") (event.target as HTMLElement).blur();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const item = currentItem();
  const views = item ? Object.keys(item.views) : [];
  const digit = Number(event.key);
  if (digit >= 1 && digit <= views.length) {
    state.reviewView = views[digit - 1];
    return render();
  }
  const keys: Record<string, () => void> = {
    a: () => decide("approve"),
    c: () => document.getElementById("comment-text")?.focus(),
    j: () => stepAsset(1),
    k: () => stepAsset(-1),
    ArrowRight: () => stepView(1),
    ArrowLeft: () => stepView(-1),
    f: () => item && openLightbox("review", views.indexOf(state.reviewView)),
    u: undo,
  };
  const run = keys[event.key];
  if (run) {
    event.preventDefault();
    run();
  }
});

function assetKey(event: KeyboardEvent) {
  if (event.key === "Escape") return closeCurrentWords() ? undefined : closeAsset();
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const press = (selector: string) => document.querySelector<HTMLElement>(`.asset-view ${selector}`)?.click();
  const next = () => press("[data-go=next]");
  const previous = () => press("[data-go=previous]");
  const hasItsOwnEnds = event.target instanceof Element && event.target.closest(".asset-details, input");
  const movesItsOwnEnds = hasItsOwnEnds && ["Home", "End"].includes(event.key);
  const keys: Record<string, () => void> = {
    ...(movesItsOwnEnds ? {} : versionKeys()),
    c: () => press(".compare-versions"),
    j: next,
    k: previous,
    i: () => press(".asset-bar [data-action=asset-details]"),
  };
  const pictureKeys = { ArrowRight: next, ArrowLeft: previous };
  const run = (turntableSlotOnPage() ? keys : { ...keys, ...pictureKeys })[event.key];
  if (!run) return;
  event.preventDefault();
  run();
}

function inboxKey(event: KeyboardEvent, typing: boolean) {
  const target = event.target as HTMLElement;
  if (event.key === "Escape" && target.id === "grid-note") return target.blur();
  if (event.key === "Escape" && state.compared) return compareWith(undefined);
  if (typing || event.repeat || state.switcherOpen || event.ctrlKey || event.metaKey || event.altKey) return;
  const press = (selector: string) => document.querySelector<HTMLElement>(`.inbox-detail :is(${selector})`)?.click();
  const tile = target.closest<HTMLElement>(".rv-tile");
  if (event.key === "Enter" && tile) {
    event.preventDefault();
    return pickInInbox(itemOf(tile.dataset.key));
  }
  const control = target.closest("button, a, summary");
  if (event.key === " " && control && !control.matches("[data-compare]")) return;
  const both: Record<string, () => void> = {
    g: () => document.querySelector<HTMLElement>('[data-action=review-mode][aria-pressed="false"]')?.click(),
    z: undoHeld,
  };
  const inGrid: Record<string, () => void> = {
    a: () => gridBar.querySelector<HTMLElement>("[data-action=grid-approve]")?.click(),
    r: () => gridBar.querySelector<HTMLElement>("[data-action=grid-redo]")?.click(),
    Escape: clearSelection,
  };
  const zoom = document.querySelector<HTMLElement>(".rv-zoom");
  const oneByOne: Record<string, () => void> = {
    a: () => press("[data-action=step-approve], [data-action=step-qa], [data-action=inbox-approve-images]"),
    r: () => {
      const note = document.querySelector<HTMLElement>(".inbox-detail textarea");
      if (note) note.focus();
      else press("[data-action=inbox-redo-images]");
    },
    c: compareWhileHeld,
    ...(zoom ? { " ": () => zoom.click() } : {}),
    ArrowRight: () => stepInboxItem(1),
    ArrowLeft: () => stepInboxItem(-1),
  };
  const decidesOne = document.querySelector(".inbox-detail") ? oneByOne : {};
  const keys: Record<string, () => void> = { ...both, ...(gridBar.isConnected ? inGrid : decidesOne) };
  const run = keys[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (!run) return;
  event.preventDefault();
  run();
}

const SWIPE_MIN_PX = 50;
const SWIPE_SIDEWAYS_RATIO = 1.5;
type Point = { x: number; y: number };
const pointOf = ({ clientX, clientY }: Touch): Point => ({ x: clientX, y: clientY });

function finishSwipe(zone: string, from: Point, to: Point) {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * SWIPE_SIDEWAYS_RATIO) return;
  const step = dx < 0 ? 1 : -1;
  if (zone === "inbox") stepInboxView(step);
  else if (zone !== "lightbox") stepView(step);
  else if (!state.lightbox?.zoomed) stepLightbox(step);
}

let forgetSwipe = new AbortController();
document.addEventListener(
  "touchstart",
  ({ target, touches }) => {
    forgetSwipe.abort();
    const zone = (target as HTMLElement).closest<HTMLElement>("[data-swipe]")?.dataset.swipe;
    if (zone === undefined || touches.length !== 1) return;
    const from = pointOf(touches[0]);
    forgetSwipe = new AbortController();
    target?.addEventListener(
      "touchend",
      (event) => finishSwipe(zone, from, pointOf((event as TouchEvent).changedTouches[0])),
      { passive: true, once: true, signal: forgetSwipe.signal },
    );
  },
  { passive: true },
);

function readChart(event: Event) {
  const hit = (event.target as Element).closest?.<SVGElement>(".chart .hit");
  if (!hit || state.chartPick === Number(hit.dataset.pick)) return;
  state.chartPick = Number(hit.dataset.pick);
  for (const other of document.querySelectorAll(".chart .hit.on")) other.classList.remove("on");
  hit.classList.add("on");
  const readout = document.querySelector(".chart-readout");
  if (readout) readout.textContent = hit.dataset.readout ?? "";
  painted.delete(regions.main);
}
document.addEventListener("pointerdown", readChart);
document.addEventListener("pointermove", readChart);

document.addEventListener("pointerdown", (event) => {
  if ((event.target as Element).closest?.("[data-tag]")) event.preventDefault();
});
document.addEventListener("mousedown", (event) => {
  if ((event.target as Element).closest?.("[data-tag]")) event.preventDefault();
});

function rememberFold(fold: HTMLDetailsElement, isOpen: boolean) {
  const { fold: name, batch = "", keepOpen } = fold.dataset;
  if (name === "doneRowsOpen") state.doneRowsOpen = isOpen;
  if (name === "stageCountsOpen") state.stageCountsOpen = isOpen;
  if (name === "fullAnswer") state.fullAnswersOpen[isOpen ? "add" : "delete"](batch);
  if (name === "styleEditOpen") state.styleEditOpen = isOpen;
  if (keepOpen) state.openFolds[isOpen ? "add" : "delete"](keepOpen);
  if (fold.matches(".provenance")) state.provenanceOpen = isOpen;
  if (fold.matches(".switcher") && isOpen !== state.switcherOpen) toggleSwitcher(isOpen);
}

document.addEventListener(
  "click",
  ({ target }) => {
    const fold = target instanceof Element ? target.closest("summary")?.parentElement : undefined;
    if (fold instanceof HTMLDetailsElement) rememberFold(fold, !fold.open);
  },
  true,
);
document.addEventListener(
  "toggle",
  ({ target }) => {
    if (target instanceof HTMLDetailsElement) rememberFold(target, target.open);
  },
  true,
);

const touchLayout = matchMedia("(pointer: coarse), (max-width: 760px), (max-height: 500px)");
function followComposer() {
  const composing = document.activeElement?.id === "comment-text" && touchLayout.matches;
  if (composing === app.classList.contains("composing")) return;
  app.classList.toggle("composing", composing);
  if (composing) document.querySelector(".compose-label")?.scrollIntoView({ block: "start" });
}
document.addEventListener("focusin", () => setTimeout(followComposer));
document.addEventListener("focusout", () => setTimeout(followComposer));

window.addEventListener("popstate", () => {
  isGoingBack = false;
  void onRoute();
});
window.addEventListener("pagehide", flushPending);
window.addEventListener("pagehide", () => void writeHeld());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") void writeHeld();
  if (!document.hidden && isAway && !liveSource) connect();
  if (document.hidden && liveSource) leave();
});

const whatIsCounted = ({ counts, reviewDigest, keptAt }: Summary) => JSON.stringify([counts, reviewDigest, keptAt]);

let liveSource: EventSource | undefined;
let isAway = false;
window.addEventListener("pagehide", leave);
window.addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  if (!liveSource) connect();
  render();
});

function disconnect() {
  liveSource?.close();
  liveSource = undefined;
}

function leave() {
  disconnect();
  isAway = true;
}

function connect() {
  disconnect();
  if (document.hidden) {
    isAway = true;
    return;
  }
  const source = new EventSource(`${BASE}/events`);
  liveSource = source;
  source.addEventListener("update", (event) => {
    const { summary, monitor, device } = JSON.parse((event as MessageEvent).data) as {
      summary: Summary;
      monitor: Monitor;
      device?: Device;
    };
    mustReadTrackAgain ||=
      state.monitor !== undefined && JSON.stringify(state.monitor.latest) !== JSON.stringify(monitor.latest);
    state.device = device;
    const before = state.summary && whatIsCounted(state.summary);
    if (JSON.stringify(state.summary) !== JSON.stringify(summary)) forgetReads();
    state.summary = summary;
    state.monitor = monitor;
    state.live = true;
    state.lastUpdate = Date.now();
    const composing = document.activeElement instanceof HTMLTextAreaElement;
    const cameBack = isAway && !composing;
    isAway &&= composing;
    mustReadTrackAgain ||= cameBack;
    const changed = cameBack || (before ? before !== whatIsCounted(summary) : !pageLoaded && loadsInFlight === 0);
    if (changed && route() !== "workflow") {
      const r = route();
      if (r === "qa" && !cameBack) state.findings = undefined;
      if (r === "review" && !composing && !cameBack) state.review = undefined;
      const readsAgain = cameBack ? !inSettings(r) : ASSET_ROUTES.includes(r) && !(r === "all" && composing);
      load(readsAgain).catch(() => {
        isAway ||= cameBack;
      });
    } else if (lineMissesAChoice()) void loadAssetVersions(true);
    void refreshWorkflow();
    if (state.switcherOpen && changed) toggleSwitcher(true);
    const active = document.activeElement;
    const typing =
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLInputElement ||
      active instanceof HTMLSelectElement;
    if (
      route() === "style" &&
      state.summary?.palette &&
      !typing &&
      (changed || Date.now() - state.paletteAt > 30_000)
    ) {
      state.paletteAt = Date.now();
      getJson<PaletteState>("/api/palette")
        .then((palette) => {
          state.palette = palette;
          const now = document.activeElement;
          if (
            !(now instanceof HTMLTextAreaElement || now instanceof HTMLInputElement || now instanceof HTMLSelectElement)
          )
            render();
        })
        .catch(() => undefined);
    }
    if (!typing) render();
  });
  source.addEventListener("still", (event) => {
    const { model, preview } = JSON.parse((event as MessageEvent).data) as { model: string; preview: ModelPreview };
    for (const row of state.board?.assets ?? []) if (row.model?.model === model) row.model.preview = preview;
    for (const { items, decided, failed } of state.inbox?.groups ?? [])
      for (const image of [...items, ...decided, ...failed]) if (image.model === model) image.preview = preview;
    const { paths = [], answers, next } = state.paths ?? {};
    const drawn = [
      ...paths.flatMap(({ steps }) => steps.flatMap(({ shown }) => shown)),
      ...(answers?.finished.shown ?? []),
    ];
    for (const each of [...drawn, ...(next ? [next] : [])]) if (each.model === model) each.preview = preview;
    showStill(model, preview);
    showStillInLine(model, preview);
    render();
  });
  source.onopen = () => {
    if (!state.live && state.lastUpdate) announcer.textContent = "Live updates are back.";
    state.live = true;
    void readStillsMissedOffline();
  };
  source.onerror = () => {
    if (state.live) announcer.textContent = "Live updates stopped. Reconnecting.";
    state.live = false;
    render();
  };
}

const WORKFLOW_RETRY_MS = 5000;
let workflowRetry: number | undefined;
let workflowFetching = false;
let trackShownFor: string | undefined;
let mustReadTrackAgain = false;

const trackIsBehind = () => mustReadTrackAgain || !state.paths || trackShownFor !== JSON.stringify(state.summary);

function refreshWorkflowSoon() {
  clearTimeout(workflowRetry);
  workflowRetry = setTimeout(() => void refreshWorkflow(), WORKFLOW_RETRY_MS);
}

async function refreshWorkflow() {
  if (route() !== "workflow" || !trackIsBehind()) return;
  const typing = document.activeElement instanceof HTMLTextAreaElement;
  const isBusy = typing || state.stepSending || workflowFetching || loadsInFlight > 0 || !pageLoaded;
  if (document.hidden || isBusy) return refreshWorkflowSoon();
  workflowFetching = true;
  try {
    await loadTrackDetails();
  } catch {
    refreshWorkflowSoon();
  } finally {
    workflowFetching = false;
  }
}

initSettings({ base: BASE, toast, refresh: () => void load(true) });
initVersionRow(render);
initMakeCurrent({
  base: BASE,
  toast,
  render,
  refresh: async () => {
    void load(true, false);
    await loadAssetVersions(true);
  },
});
initRental({ base: BASE, toast, refresh: render });
initCapabilities({ base: BASE, toast, render });
initNewAsset({
  base: BASE,
  toast,
  render,
  inspected: galleryAsset,
  openAsset: (asset) => {
    navigate(routeHref("gallery", { asset }));
    void load(true);
  },
});
initRegenerate({
  base: BASE,
  toast,
  render,
  refresh: () => void load(true),
  openActivity: () => navigate(ROUTE_PATH.runs),
  shownAsset: galleryAsset,
});
initIdeas({
  base: BASE,
  toast,
  render,
  navigate,
  shownTab: () => (route() === "ideas" ? filters().get("tab") : null),
  openIdea: () => (route() === "ideas" ? filters().get("idea") : null),
  isSheet: () => sheetWindow.matches,
  thumbnailOf: (path) => thumbnailOf(path),
});
setInterval(() => {
  if (route() === "ideas" && !document.hidden) refreshIdeasPage().catch(() => undefined);
}, IDEAS_REFRESH_MS);
setInterval(refreshAgo, 1000);
if (sectionPath() === "/") history.replaceState(null, "", ROUTE_PATH.workflow);
if (filters().get("gone") === "agents") {
  history.replaceState(null, "", ROUTE_PATH.workflow);
  toast("The Agents page is gone. Talk to your agent in its own program.");
}
const LONGEST_WAIT_FOR_PICTURES_MS = 3000;
const LONGEST_WAIT_FOR_IDEAS_MS = 3000;

function picturesInViewDrawn() {
  const inView = [...document.images].filter((image) => image.getBoundingClientRect().top < innerHeight);
  return Promise.race([
    Promise.allSettled(inView.map((image) => image.decode())),
    new Promise((resolve) => setTimeout(resolve, LONGEST_WAIT_FOR_PICTURES_MS)),
  ]);
}

async function addIcons() {
  const holder = document.createElement("div");
  holder.hidden = true;
  holder.innerHTML = await fetch("/icons.svg").then((res) => res.text());
  document.body.prepend(holder);
}

async function loadSummary() {
  state.summary = await getJson<Summary>("/api/summary").catch(() => state.summary);
  state.summaryTried = true;
}

async function loadNames() {
  state.names = await getJson<ProjectNames>("/api/projects");
  render();
}

function ideasLeftOrLate() {
  return new Promise<void>((resolve) => {
    stopWaitingForIdeas = resolve;
    setTimeout(resolve, LONGEST_WAIT_FOR_IDEAS_MS);
  });
}

async function readListAgain() {
  const rowOfOpened = () => JSON.stringify(boardRow(galleryAsset() ?? ""));
  const before = rowOfOpened();
  await load(true, false).catch(() => undefined);
  if (rowOfOpened() !== before) await loadAssetVersions(true);
}

async function startWithTheGrid() {
  addIcons().catch(() => undefined);
  loadNames().catch(() => undefined);
  const startsOnIdeas = route() === "ideas";
  const drawn = onRoute().then(picturesInViewDrawn);
  await (startsOnIdeas ? Promise.race([drawn, ideasLeftOrLate()]) : drawn);
  await loadSummary();
  if (onAssetGrid()) await readListAgain();
  else if (route() === "ideas") render();
  else onRoute();
  connect();
}

function start() {
  if (onGrid()) return startWithTheGrid();
  connect();
  return Promise.all([addIcons().catch(() => undefined), loadSummary()]).then(onRoute);
}
queueMicrotask(start);
reportUnconfirmed().catch(() => undefined);

function applyChanges(colours: Swatch[], accents: { name: string; hex: string }[], changes: Change[]) {
  let preview = colours.map((c) => ({ ...c, mark: "" }));
  const accentPreview = accents.map((a) => ({ name: a.name, hex: a.hex, mark: "" }));
  for (const change of changes) {
    if (change.op === "add")
      preview.push({ role: change.role ?? "", name: change.name ?? "", hex: change.hex ?? "#000000", mark: "added" });
    if (change.op === "remove")
      preview = preview.map((c) => (c.role === change.role && c.name === change.name ? { ...c, mark: "removed" } : c));
    if (change.op === "adjust")
      preview = preview.map((c) =>
        c.role === change.role && c.name === change.name
          ? { ...c, hex: change.hex ?? c.hex, name: change.rename ?? c.name, mark: "changed" }
          : c,
      );
    if (change.op === "accent")
      for (const a of accentPreview) if (a.name === change.name) Object.assign(a, { hex: change.hex, mark: "changed" });
  }
  return { preview, accentPreview };
}

function describeChange(c: Change): string {
  const dot = (hex?: string) => (hex ? `<i class="dot" style="background:${safeHex(hex)}"></i>` : "");
  switch (c.op) {
    case "add":
      return `add ${dot(c.hex)}<b>${esc(c.name)}</b> to ${esc(c.role)} <span class="mono">${esc(c.hex)}</span>`;
    case "remove":
      return `remove <b>${esc(c.name)}</b> from ${esc(c.role)}`;
    case "adjust":
      return `adjust <b>${esc(c.name)}</b>${c.hex ? ` to ${dot(c.hex)}<span class="mono">${esc(c.hex)}</span>` : ""}${c.rename ? `, renamed ${esc(c.rename)}` : ""}`;
    case "accent":
      return `accent <b>${esc(c.name)}</b> becomes ${dot(c.hex)}<span class="mono">${esc(c.hex)}</span>`;
    case "reassign":
      return `give ${c.asset ? `asset <b>${esc(c.asset)}</b>` : `kind <b>${esc(c.kind)}</b>`} the accent <b>${esc(c.accent)}</b>`;
    default:
      return `accent spread: ${esc(c.text)}`;
  }
}

function upsert(change: Change) {
  const changes = state.draft2.changes.filter(
    (c) =>
      !(
        c.op === change.op &&
        c.role === change.role &&
        c.name === change.name &&
        ["adjust", "accent", "remove"].includes(c.op)
      ),
  );
  state.draft2.changes = [...changes, change];
}

function swatchGrid(swatches: (Swatch & { mark?: string })[], editable: boolean): string {
  const roles = [...new Set(swatches.map((s) => s.role))];
  return roles
    .map(
      (role) =>
        `<div class="swatch-role"><div class="label">${esc(role)}</div><div class="swatches">${swatches
          .filter((s) => s.role === role)
          .map(
            (s) =>
              `<div class="swatch ${esc(s.mark ?? "")}"><span class="chip-colour" style="background:${safeHex(s.hex)}"></span><div><b>${esc(s.name)}</b><div class="mono">${esc(s.hex)}${s.mark ? ` · ${esc(s.mark)}` : ""}</div></div>${
                editable && s.mark !== "added"
                  ? `<input type="color" value="${safeHex(s.hex)}" data-adjust-role="${esc(s.role)}" data-adjust-name="${esc(s.name)}" aria-label="Adjust ${esc(s.name)}" title="adjust"><button class="btn ghost icon" data-remove-role="${esc(s.role)}" data-remove-name="${esc(s.name)}" aria-label="Remove ${esc(s.name)}" title="remove">${icon("remove", "sm")}</button>`
                  : ""
              }</div>`,
          )
          .join("")}</div></div>`,
    )
    .join("");
}

const STATUS_TONE: Record<string, string> = { proposed: "wait", sampled: "warn", accepted: "ok", rejected: "attn" };

const START_STATES: ChipState[] = ["waiting-for-you", "running", "queued", "blocked", "failed", "done"];

function projectState(p: Pick<StartProject, "id" | "assets" | "neverRun" | "states">): string {
  const command = (text: string) => `<code class="mono">${esc(text)}</code>`;
  if (p.assets === 0)
    return `<p class="start-next">This project has no assets yet, so no step ran. <a data-nav href="${ROUTE_PATH.ideas}">Start on Ideas</a>: add what you have, confirm a direction, then create the first assets. Or list them in a batch file and run ${command(`thurcast batch add my-assets.json --project ${p.id}`)}.</p>`;
  if (p.neverRun === p.assets)
    return `<p class="start-next">${p.assets} ${p.assets === 1 ? "asset" : "assets"} listed, nothing has run yet. Previews run on this machine's GPU at no cost: start them with ${command(`thurcast batch run --all --project ${p.id}`)} or from the board.</p>`;
  return `<div class="start-states">${START_STATES.filter((chip) => p.states[chip] > 0)
    .map((chip) => stateChip(chip, { count: p.states[chip] }))
    .join("")}</div>`;
}

const STYLE_PICTURES_PER_KIND = 4;

function styleViews(): { kind: string; shots: string }[] {
  const byKind = new Map<string, AssetBoard["assets"]>();
  for (const a of state.board?.assets ?? [])
    if (a.picture) byKind.set(a.kind, [...(byKind.get(a.kind) ?? []), a].slice(0, STYLE_PICTURES_PER_KIND));
  return [...byKind].map(([kind, assets]) => ({
    kind,
    shots: assets
      .map((a) => `<figure>${pic(a.asset, a.picture)}<figcaption>${esc(a.asset)}</figcaption></figure>`)
      .join(""),
  }));
}

function styleView(): string {
  const pal = state.summary?.palette ? state.palette : undefined;
  return settingsShell(
    "style",
    styleBody({
      project: projectInAddress(),
      profile: state.summary?.project.profile,
      direction: directionInSettings(`${BASE}/ideas`),
      colours: state.summary?.palette ? (pal?.colours ?? []).map((c) => ({ name: c.name, hex: safeHex(c.hex) })) : null,
      accents: (pal?.accents ?? []).map((a) => ({ name: a.name, hex: safeHex(a.hex) })),
      views: styleViews(),
      editOpen: state.styleEditOpen,
      canPropose: pal?.canPropose ?? false,
      palette: state.summary?.palette ? paletteView() : "",
    }),
  );
}

function paletteView(): string {
  const pal = state.palette;
  if (!pal) return waitingFor("palette", "Loading the palette…");
  const { preview, accentPreview } = applyChanges(pal.colours, pal.accents, state.draft2.changes);
  const accents = pal.accents
    .map((a) => {
      const shown = accentPreview.find((p) => p.name === a.name);
      const drawn = a.assets.filter((x) => x.image);
      lightboxGroups[`acc-${a.name}`] = drawn.map((x) => ({
        src: img(x.image as string),
        label: `${x.asset} · ${a.name} · ${x.round ?? ""}`,
      }));
      return `<div class="card accent ${shown?.mark ?? ""}" style="--accent:${safeHex(shown?.hex ?? a.hex)}">
        <div class="accent-head"><span class="glow"></span><div><b>${esc(a.name)}</b><div class="mono">${esc(shown?.hex ?? a.hex)}${shown?.mark ? " · changed" : ""}</div></div><span class="big">${a.count}</span>
        ${pal.canPropose ? `<input type="color" value="${safeHex(shown?.hex ?? a.hex)}" data-accent="${esc(a.name)}" aria-label="Change the accent ${esc(a.name)}" title="change this accent">` : ""}</div>
        <div class="chips">${Object.entries(a.byKind)
          .sort((x, y) => y[1] - x[1])
          .slice(0, 6)
          .map(([kind, n]) => `<span class="chip">${kindIcon(kind)}${esc(kind)} ${n}</span>`)
          .join(
            "",
          )}${Object.keys(a.byKind).length > 6 ? `<span class="chip">+${Object.keys(a.byKind).length - 6} kinds</span>` : ""}</div>
        <div class="strip">${drawn
          .slice(0, 6)
          .map((x, n) => thumb(x.image as string, x.asset, `acc-${a.name}`, n))
          .join("")}</div>
        <div class="mono">${drawn.length} drawn · ${a.assets.length - drawn.length} planned</div></div>`;
    })
    .join("");
  const d = state.draft2;
  const roles = [...new Set(pal.colours.map((x) => x.role))];
  const editor = pal.canPropose
    ? `<div class="card proposal">
      <h2>${icon("swatch")} Propose a change</h2>
      <p class="muted">Pick a colour on any swatch or accent above to adjust it, or use the rows below. Nothing changes the style guide: saving sends the proposal to the generator, which samples it and records its status.</p>
      <div class="row"><select id="pp-role" aria-label="Role of the new colour">${roles.map((r) => `<option ${r === d.role ? "selected" : ""}>${esc(r)}</option>`).join("")}</select><input id="pp-name" aria-label="New colour name" placeholder="new colour name" value="${esc(d.name)}"><input type="color" id="pp-hex" aria-label="New colour" value="${safeHex(d.hex)}"><button class="btn ghost" data-action="pp-add">${icon("add", "sm")} Add colour</button></div>
      <div class="row"><input id="pp-target" list="pp-targets" aria-label="Asset or kind to reassign" placeholder="asset id or kind" value="${esc(d.target)}"><datalist id="pp-targets">${[...new Set(pal.accents.flatMap((a) => a.assets.flatMap((x) => [x.kind, x.asset])))].map((v) => `<option value="${esc(v)}">`).join("")}</datalist>
        <select id="pp-accent" aria-label="Accent to give it">${pal.accents.map((a) => `<option ${a.name === d.accent ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select><button class="btn ghost" data-action="pp-reassign">${icon("add", "sm")} Reassign accent</button></div>
      <div class="row"><input id="pp-spread" aria-label="Accent spread rule" placeholder="accent spread, e.g. favour greens for props" value="${esc(d.spread)}"><button class="btn ghost" data-action="pp-spread">${icon("add", "sm")} Add rule</button></div>
      <ul class="changes">${d.changes.map((ch, i) => `<li>${describeChange(ch)} <button class="btn ghost icon" data-drop-change="${i}" aria-label="Drop this change" title="drop">${icon("close", "sm")}</button></li>`).join("") || `<li class="faint">No change yet</li>`}</ul>
      <textarea id="pp-note" aria-label="Note for the generator" placeholder="Why? Anything the generator should know">${esc(d.note)}</textarea>
      <button class="btn approve block" data-action="pp-save" ${d.changes.length && !state.saving ? "" : "disabled"}>${icon("send")} ${state.saving ? "Sending…" : "Send proposal"}</button>
    </div>`
    : "";
  const proposals = pal.proposals.length
    ? `<div class="card"><h2>${icon("prompt")} Proposals</h2><ul class="proposals">${[...pal.proposals]
        .reverse()
        .map(
          (p) =>
            `<li><div><b>${esc(p.id)}</b> <span class="badge ${STATUS_TONE[p.status] ?? ""}">${esc(p.status)}</span> <span class="mono">${esc(new Date(p.at).toLocaleString())}</span></div>${p.note ? `<p>${esc(p.note)}</p>` : ""}<ul>${(p.changes ?? []).map((ch) => `<li>${describeChange(ch)}</li>`).join("")}</ul></li>`,
        )
        .join("")}</ul></div>`
    : "";
  return `${pal.error ? `<div class="banner" role="alert" style="margin-top:14px">${icon("alert")}<span>${esc(pal.error)}</span></div>` : ""}
    <div class="card"><h2>${icon("palette")} Palette${d.changes.length ? ` <span class="badge wait">preview with ${d.changes.length} change${d.changes.length > 1 ? "s" : ""}</span>` : ""}</h2>${swatchGrid(preview, pal.canPropose)}</div>
    <h2 class="section">${icon("vfx")} Glowing accents</h2><div class="accents">${accents}</div>
    ${editor}${proposals}`;
}

async function saveProposal() {
  if (state.saving) return;
  const sent = { changes: [...state.draft2.changes], note: state.draft2.note };
  state.saving = true;
  render();
  try {
    const res = await post(`${BASE}/api/palette/proposals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sent),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
    if (!res.ok) {
      toast(`Not sent: ${body.error ?? res.statusText}`, "error");
    } else {
      toast(`Proposal ${body.id} sent`);
      const d = state.draft2;
      d.changes = d.changes.filter((c) => !sent.changes.includes(c));
      if (d.note === sent.note) d.note = "";
    }
  } catch {
    toast("Not sent: the dashboard could not be reached.", "error");
  }
  state.saving = false;
  state.palette = await getJson<PaletteState>("/api/palette");
  render();
}

document.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const remove = target.closest<HTMLElement>("[data-remove-role]");
  if (remove) {
    upsert({ op: "remove", role: remove.dataset.removeRole, name: remove.dataset.removeName });
    return render();
  }
  const drop = target.closest<HTMLElement>("[data-drop-change]");
  if (drop) {
    state.draft2.changes.splice(Number(drop.dataset.dropChange), 1);
    return render();
  }
  const d = state.draft2;
  switch (target.closest<HTMLElement>("[data-action]")?.dataset.action) {
    case "pp-add":
      if (!d.name.trim()) return toast("Name the new colour first.", "error");
      d.changes.push({ op: "add", role: d.role || state.palette?.colours[0]?.role, name: d.name.trim(), hex: d.hex });
      d.name = "";
      return render();
    case "pp-reassign": {
      const value = d.target.trim();
      if (!value) return toast("Name an asset or a kind first.", "error");
      const known = state.palette?.accents ?? [];
      const isKind = known.some((a) => value in a.byKind);
      const isAsset = known.some((a) => a.assets.some((x) => x.asset === value));
      if (!isKind && !isAsset) return toast(`No asset or kind named ${value}.`, "error");
      d.changes.push({
        op: "reassign",
        ...(isKind ? { kind: value } : { asset: value }),
        accent: d.accent || state.palette?.accents[0]?.name,
      });
      d.target = "";
      return render();
    }
    case "pp-spread":
      if (!d.spread.trim()) return;
      d.changes.push({ op: "spread", text: d.spread.trim() });
      d.spread = "";
      return render();
    case "secret-forget":
      forgetSecret();
      toast("This browser no longer keeps the dashboard secret.");
      return render();
    case "pp-save":
      return void saveProposal();
  }
});

document.addEventListener("input", (event) => {
  const t = event.target as HTMLInputElement;
  const d = state.draft2;
  const fields: Record<string, keyof typeof d> = {
    "pp-name": "name",
    "pp-hex": "hex",
    "pp-target": "target",
    "pp-spread": "spread",
    "pp-note": "note",
    "pp-role": "role",
    "pp-accent": "accent",
  };
  const key = fields[t.id];
  if (key && key !== "changes") (d as Record<string, unknown>)[key] = t.value;
});

document.addEventListener("change", (event) => {
  const t = event.target as HTMLInputElement;
  if (t.dataset.adjustName) {
    upsert({ op: "adjust", role: t.dataset.adjustRole, name: t.dataset.adjustName, hex: t.value });
    render();
  }
  if (t.dataset.accent) {
    upsert({ op: "accent", name: t.dataset.accent, hex: t.value });
    render();
  }
  if (t.id === "pp-role" || t.id === "pp-accent")
    (state.draft2 as Record<string, unknown>)[t.id === "pp-role" ? "role" : "accent"] = t.value;
});

const GB = 1024 ** 3;
const gb = (bytes: number) => `${(bytes / GB).toFixed(bytes >= 100 * GB ? 0 : 1)} GB`;
const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
const uptimeText = (seconds: number) => `${Math.floor(seconds / 86400)} d ${Math.floor((seconds % 86400) / 3600)} h`;

function spark(values: (number | null)[], tone: string): string {
  const points = values.map((v) => v ?? 0);
  if (points.length < 2) return "";
  const { line, area } = sparkPath(points.map((v) => Math.max(v, 0)).concat([]), 200, 40);
  return `<svg class="spark" viewBox="0 0 200 40" preserveAspectRatio="none" style="--tone:${tone}"><path class="area" d="${area}"/><path class="line" d="${line}"/></svg>`;
}

function meter(value: number, tone: string): string {
  return `<div class="bar"><i style="width:${Math.min(100, Math.max(0, value))}%;background:${tone}"></i></div>`;
}

function deviceView(): string {
  if (!state.summary?.device) return "";
  const d = state.device;
  if (!d || d.pending)
    return `<div class="card device-wait"><div class="label">${icon("gpu", "sm")} Device</div><p class="mono">Measuring…</p></div>`;
  const g = d.gpu;
  const memoryPct = share(d.memory.used, d.memory.total);
  const diskUsed = d.disk ? share(d.disk.total - d.disk.free, d.disk.total) : 0;
  const gpuCard = `<div class="card"><div class="label">${icon("gpu", "sm")} GPU ${g.name ? `<span class="mono">${esc(g.name)}</span>` : ""}</div>
    ${
      g.available
        ? `<div class="kpi">${g.utilisation ?? "?"}<small> % busy</small></div>${meter(g.utilisation ?? 0, "var(--ember)")}
           <div class="mono" style="margin-top:6px">VRAM ${g.memoryUsed !== undefined ? (g.memoryUsed / 1024).toFixed(1) : "?"} / ${g.memoryTotal !== undefined ? (g.memoryTotal / 1024).toFixed(1) : "?"} GB · ${g.temperature ?? "?"} °C · ${g.power !== undefined ? Math.round(g.power) : "?"} / ${g.powerLimit !== undefined ? Math.round(g.powerLimit) : "?"} W</div>
           ${spark(d.history.gpu, "var(--ember)")}`
        : `<div class="kpi">${g.busy ? "In use" : "Idle"}</div><div class="mono down" style="margin-top:6px">Metrics unavailable: ${esc(g.reason ?? "unknown")}</div>`
    }
    ${g.users.map((u) => `<div class="mono ellipsis" style="margin-top:6px" title="${esc(u.command)}">${u.pid} · ${esc(u.command)}</div>`).join("")}</div>`;
  const cpuCard = `<div class="card"><div class="label">${icon("chart", "sm")} CPU${d.cpu.temperature !== undefined ? ` <span class="mono">${d.cpu.temperature.toFixed(0)} °C</span>` : ""}</div>
    <div class="kpi">${d.cpu.overall}<small> % · ${d.cpu.cores.length} cores</small></div>
    <div class="cores">${d.cpu.cores.map((c, i) => `<i title="core ${i}: ${c} %" style="--load:${Math.min(100, c)}%"></i>`).join("")}</div>
    ${spark(d.history.cpu, "var(--arcane)")}</div>`;
  const memoryCard = `<div class="card"><div class="label">${icon("coverage", "sm")} Memory</div>
    <div class="kpi">${memoryPct}<small> % of ${gb(d.memory.total)}</small></div>${meter(memoryPct, "var(--moss)")}
    <div class="mono" style="margin-top:6px">${gb(d.memory.used)} used · swap ${gb(d.memory.swapUsed)} / ${gb(d.memory.swapTotal)}</div>
    ${spark(d.history.memory, "var(--moss)")}</div>`;
  const diskCard = d.disk
    ? `<div class="card"><div class="label">${icon("images", "sm")} Asset store disk</div>
      <div class="kpi">${gb(d.disk.free)}<small> free of ${gb(d.disk.total)}</small></div>${meter(diskUsed, diskUsed > 90 ? "var(--blood)" : "var(--gold)")}
      <div class="mono" style="margin-top:6px">${diskUsed} % used · up ${uptimeText(d.uptime)}</div></div>`
    : "";
  return `<div class="cards device">${gpuCard}${cpuCard}${memoryCard}${diskCard}</div>`;
}

function danglingTag(text: string): string | undefined {
  const pieces = text.split(/(?:^|\s)@(\w+)/);
  for (let i = pieces.length - 2; i >= 1; i -= 2) {
    const after = pieces.slice(i + 1).filter((_, n) => n % 2 === 0);
    if (!/[\p{L}\p{N}]/u.test(after.join(" "))) return pieces[i];
  }
  return undefined;
}

const viewTags = (text: string) => [...text.matchAll(/(^|\s)@(\w+)/g)].map((m) => m[2].toLowerCase());

function updateTagHints() {
  const field = document.getElementById("comment-text") as HTMLTextAreaElement | null;
  const help = document.getElementById("tag-help");
  const menu = document.getElementById("tag-menu");
  const item = currentItem();
  if (!field || !help || !menu || !item) return;
  const views = Object.keys(item.views);
  const written = [...new Set(viewTags(field.value))];
  const caret = field.selectionStart ?? field.value.length;
  const typing = /(^|\s)@(\w*)$/.exec(field.value.slice(0, caret));
  const typed = typing && !/^\w/.test(field.value.slice(caret)) ? typing[2].toLowerCase() : undefined;
  const unknown = written.filter((t) => !views.includes(t) && !(t === typed && views.some((v) => v.startsWith(t))));
  const tags = written.filter((t) => views.includes(t));
  for (const button of document.querySelectorAll<HTMLElement>(".views .view"))
    button.classList.toggle("tagged", tags.includes(button.dataset.view ?? ""));
  const dangling = document.activeElement === field ? undefined : danglingTag(field.value);
  help.innerHTML = unknown.length
    ? `<span class="down">${icon("alert", "sm")}<span>Unknown ${unknown.map((t) => `@${esc(t)}`).join(", ")}: this asset has ${views.map((v) => `@${esc(v)}`).join(" ")}</span></span>`
    : dangling
      ? `<span class="down">${icon("alert", "sm")}<span>@${esc(dangling)} needs text after it</span></span>`
      : tags.length
        ? `${icon("comment", "sm")}<span>For ${tags.map((t) => `<b>${esc(t)}</b>`).join(", ")}${field.value.split(/(?:^|\s)@\w+/)[0].trim() ? ", and the text before the first tag for the whole asset" : ""}</span>`
        : `${icon("comment", "sm")}<span>Applies to the whole asset. Type @ to name a view, or click a thumbnail.</span>`;
  const options = typing ? views.filter((v) => v.startsWith(typing[2].toLowerCase())) : [];
  menu.hidden = !options.length || field.readOnly || document.activeElement !== field;
  menu.innerHTML = options
    .map(
      (v, i) =>
        `<button class="tag-option ${i === 0 ? "on" : ""}" data-tag="${esc(v)}" tabindex="-1"><img src="${img(item.views[v].path)}" alt="">@${esc(v)}</button>`,
    )
    .join("");
}

function insertTag(view: string, completing: boolean) {
  const field = document.getElementById("comment-text") as HTMLTextAreaElement | null;
  if (!field) return;
  const text = field.value;
  const caret = completing ? (field.selectionStart ?? text.length) : Math.min(state.caret || text.length, text.length);
  let start = caret;
  if (completing) {
    const typing = /(^|\s)@(\w*)$/.exec(text.slice(0, caret));
    if (typing) start = caret - typing[2].length - 1;
  }
  const lead = start > 0 && !/\s$/.test(text.slice(0, start)) ? " " : "";
  const tag = `${lead}@${view} `;
  field.value = text.slice(0, start) + tag + text.slice(caret);
  keepComment(field);
  state.caret = start + tag.length;
  if (!completing) render();
  const live = document.getElementById("comment-text") as HTMLTextAreaElement;
  live.focus();
  live.setSelectionRange(state.caret, state.caret);
  updateTagHints();
}

document.addEventListener(
  "keydown",
  (event) => {
    const menu = document.getElementById("tag-menu");
    if (!(event.target instanceof HTMLTextAreaElement) || event.target.id !== "comment-text" || !menu || menu.hidden)
      return;
    const options = [...menu.querySelectorAll<HTMLElement>("[data-tag]")];
    const current = Math.max(
      0,
      options.findIndex((o) => o.classList.contains("on")),
    );
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      const next = (current + (event.key === "ArrowDown" ? 1 : options.length - 1)) % options.length;
      options.forEach((o, i) => {
        o.classList.toggle("on", i === next);
      });
    } else if ((event.key === "Enter" && !event.ctrlKey && !event.metaKey) || event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      insertTag(options[current].dataset.tag ?? "", true);
    } else if (event.key === "Escape") {
      event.stopPropagation();
      menu.hidden = true;
    }
  },
  true,
);

document.addEventListener("selectionchange", () => {
  const field = document.activeElement;
  if (field instanceof HTMLTextAreaElement && field.id === "comment-text") {
    state.caret = field.selectionStart;
    updateTagHints();
  }
});

document.addEventListener("focusout", (event) => {
  if (event.target instanceof HTMLTextAreaElement && event.target.id === "comment-text") setTimeout(updateTagHints);
});

const RUN_FILTERS: { key: RunFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "review", label: "To review" },
  { key: "failed", label: "Failed" },
  { key: "running", label: "Running" },
];
const money = (usd: number) => `$${usd.toFixed(2)}`;
const clock = (iso: string | undefined) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "short", timeStyle: "medium" }) : "";
const span = (seconds: number) =>
  seconds < 60
    ? `${Math.round(seconds)} s`
    : seconds < 3600
      ? `${Math.round(seconds / 60)} min`
      : `${(seconds / 3600).toFixed(1)} h`;

const BYTE_UNITS = ["B", "kB", "MB", "GB"];

function bytesText(bytes: number): string {
  const power = Math.min(BYTE_UNITS.length - 1, bytes > 0 ? Math.floor(Math.log10(bytes) / 3) : 0);
  return `${power ? (bytes / 1000 ** power).toFixed(1) : bytes} ${BYTE_UNITS[power]}`;
}

function transfersText({ files, bytes, retries }: Rental["transfers"]): string {
  if (!files && !retries) return "";
  const retried = retries ? `, ${retries} ${retries === 1 ? "retry" : "retries"}` : "";
  return `outputs back: ${files} ${files === 1 ? "file" : "files"}, ${bytesText(bytes)}${retried}`;
}

function withTransfers(transfers: Rental["transfers"]): string {
  const text = transfersText(transfers);
  return text ? ` · ${esc(text)}` : "";
}

function paidTimeLine(time: Rental["paid_time"]): string {
  if (!time) return "";
  const parts = `start-up ${span(time.startup)} · load ${span(time.model_load)} · compute ${span(time.compute)} · waiting ${span(time.waiting)} · files moving ${span(time.sending)}`;
  return `<span class="mono note paid-time">card computed ${Math.round(time.compute_share * 100)} % of the paid time: ${parts}</span>`;
}

function rentalsCard(rentals: Rentals): string {
  if (!rentals.instances.length && rentals.ceiling === null) return "";
  const live = rentals.instances.filter((i) => i.state !== "deleted");
  const forgotten = live.filter((i) => i.forgotten);
  const used = rentals.ceiling ? Math.min(100, (rentals.spent / rentals.ceiling) * 100) : 0;
  const row = (i: Rental) =>
    `<li class="rental ${i.forgotten ? "forgotten" : ""}"><span class="ellipsis"><b>${esc(i.gpu_type || "GPU")}</b>${i.gpu_count > 1 ? ` × ${i.gpu_count}` : ""} <span class="mono">${esc(i.id ?? i.name)}</span></span>
      <span class="badge s-${i.state === "deleted" ? "done" : i.forgotten ? "failed" : "running"}">${i.forgotten ? "Forgotten" : esc(i.state)}</span>
      <span class="mono">${money(i.cost)} · ${span(i.seconds)} · ${money(i.price_per_hour)}/h</span>
      <span class="mono note">batch ${esc(i.batch)}${i.stages.length ? ` · ${esc(i.stages.join(", "))}` : ""} · since ${esc(clock(i.created_at))}${withTransfers(i.transfers)}</span>${paidTimeLine(i.paid_time)}</li>`;
  return `<section class="card rentals" aria-label="Rented GPUs">
    <div class="label">${icon("rental", "sm")} Rented GPUs ${rentals.enabled ? "" : `<span class="mono note">rentals disabled</span>`}</div>
    ${forgotten.length ? `<p class="alert" role="alert">${icon("alert", "sm")} ${forgotten.length} rented ${forgotten.length === 1 ? "GPU is" : "GPUs are"} still running with no batch running: delete ${forgotten.length === 1 ? "it" : "them"} or run the watchdog.</p>` : ""}
    ${rentals.unreadable.length ? `<p class="alert" role="alert">${icon("alert", "sm")} ${rentals.unreadable.length} rental ${rentals.unreadable.length === 1 ? "record cannot" : "records cannot"} be read, so a pod may be billing unseen: ${esc(rentals.unreadable.join(", "))}</p>` : ""}
    <div class="kpi">${money(rentals.spent)}<small> spent${rentals.ceiling === null ? ", no ceiling set" : ` of ${money(rentals.ceiling)}`}</small></div>
    ${rentals.ceiling === null ? "" : `<div class="bar" role="img" aria-label="${Math.round(used)}% of the ceiling spent"><i style="width:${used}%;background:${used > 80 ? "var(--ember)" : "var(--moss)"}"></i></div>`}
    ${used > 80 ? `<p class="ceiling-warning" role="alert">${icon("alert", "sm")} Past 80 % of the ceiling: a new pod may be refused.</p>` : ""}
    <div class="mono note">${live.length} running now · ${rentals.instances.length} rented in all${rentals.unreadable.length ? ` · ${rentals.unreadable.length} unreadable records` : ""}</div>
    ${rentals.instances.length ? `<ul class="rental-list">${[...live, ...rentals.instances.filter((i) => i.state === "deleted").reverse()].map(row).join("")}</ul>` : ""}
  </section>`;
}

function stageTable(report: StepsReport): string {
  const stages = new Map<string, Record<ChipState | "review", number>>();
  for (const asset of report.assets)
    for (const run of asset.runs)
      for (const step of run.steps) {
        const counts = stages.get(step.stage) ?? {
          queued: 0,
          running: 0,
          "waiting-for-you": 0,
          blocked: 0,
          done: 0,
          failed: 0,
          review: 0,
        };
        if (step.kind === "stage") counts[step.chip] += 1;
        else if (step.gate !== "qa" && awaitsReview(run.steps, step)) counts.review += 1;
        else if (step.chip === "failed") counts.failed += 1;
        stages.set(step.stage, counts);
      }
  if (!stages.size) return "";
  return `<section class="card stage-card" aria-label="Steps by stage"><div class="label">${icon("runs", "sm")} By stage</div>
    <div class="table-scroll"><table class="stage-table"><thead><tr><th scope="col">Stage</th><th scope="col">Queued</th><th scope="col">Running</th><th scope="col">Blocked</th><th scope="col">Done</th><th scope="col">Failed</th><th scope="col">To review</th></tr></thead>
    <tbody>${[...stages]
      .map(
        ([stage, c]) =>
          `<tr><th scope="row">${esc(stage)}</th><td>${c.queued}</td><td>${c.running}</td><td>${c.blocked}</td><td>${c.done}</td><td class="${c.failed ? "bad" : ""}">${c.failed}</td><td class="${c.review ? "hot" : ""}">${c.review}</td></tr>`,
      )
      .join("")}</tbody></table></div></section>`;
}

function filesBlock(title: string, files: StepFile[], group: string, asset?: string): string {
  if (!files.length) return "";
  const images = files.filter((f) => f.media === "image" && f.url);
  lightboxGroups[group] = images.map((f) => ({ src: f.url, label: f.name }));
  const tile = (f: StepFile) => {
    if (f.media === "image" && f.url)
      return `<button class="thumb" data-lightbox="${esc(group)}" data-index="${images.indexOf(f)}" data-place="${f.place}" title="${FILE_PLACE[f.place]}"><img loading="lazy" src="${esc(f.url)}" alt="${esc(f.name)}"><span class="tag">${esc(f.name)} · ${FILE_PLACE[f.place]}</span></button>`;
    const label = `${f.media === "model" ? "3D model" : "file"} · ${f.name} · ${FILE_PLACE[f.place]}`;
    const turn = asset && isShownModel(f) ? modelLink(asset, f) : "";
    return f.url
      ? `<a class="btn ghost file" href="${esc(f.url)}" download>${esc(label)}</a>${turn}`
      : `<span class="mono">${esc(label)}</span>`;
  };
  return `<div class="files"><div class="mono note">${title}</div><div class="file-row">${files.map(tile).join("")}</div></div>`;
}

const GATE_2_STAGE = "cutout";
const SEED_OUTPUT = /(?:^|\/)seed-(\d+)[.-][^/]*$/;

function seedsToKeep(run: Run, step: Step): number[] {
  if (!state.steps?.keepsASeed || step.kind !== "gate" || step.stage !== GATE_2_STAGE) return [];
  const cutout = run.steps.find((s) => s.kind === "stage" && s.stage === GATE_2_STAGE);
  const seeds = (cutout?.outputs ?? []).flatMap((file) => {
    const seed = SEED_OUTPUT.exec(file.path)?.[1];
    return seed ? [Number(seed)] : [];
  });
  return [...new Set(seeds)].sort((a, b) => a - b);
}

function seedPicker(key: string, asset: string, seeds: number[]): string {
  if (seeds.length === 0) return "";
  const choices = seeds
    .map(
      (seed) =>
        `<label class="seed-choice"><input type="radio" name="seed-${esc(key)}" value="${seed}" data-step-seed="${esc(key)}" ${state.stepSeeds[key] === seed ? "checked" : ""}> Seed ${seed}</label>`,
    )
    .join("");
  return `<fieldset class="seed-pick"><legend class="mono note">Keep one HQ seed of ${esc(asset)} for batch B</legend><div class="row">${choices}</div></fieldset>`;
}

const WINNER_STAGE = "winner";

function tryPicker(key: string, asset: string, run: Run, step: Step): string {
  if (step.kind !== "gate" || step.stage !== WINNER_STAGE) return "";
  const winner = run.steps.find((s) => s.kind === "stage" && s.stage === WINNER_STAGE && s.round === step.round);
  if (!winner?.tries) return "";
  const { automatic, tries } = winner.tries;
  const picked = state.stepTries[key] ?? automatic;
  const choices = tries
    .map((entry) => {
      const front = winner.outputs.find((file) => file.name === `try-${entry.try}-front.png`);
      const silhouette = front?.url && versioned(front.url, front.sha256);
      return `<label class="seed-choice try-choice"><input type="radio" name="try-${esc(key)}" value="${entry.try}" data-step-try="${esc(key)}" ${picked === entry.try ? "checked" : ""}>${silhouette ? `<img src="${esc(silhouette)}" alt="Front silhouette of try ${entry.try}" width="44" height="44">` : ""} Try ${entry.try} · ${Math.round(entry.score * 100)} % match${entry.try === automatic ? " · automatic" : ""}</label>`;
    })
    .join("");
  return `<fieldset class="seed-pick"><legend class="mono note">Texture one shape try of ${esc(asset)}: the best silhouette match unless you pick another</legend><div class="row">${choices}</div></fieldset>`;
}

const PREVIEW_STAGE = "preview";
const SHAPE_STAGE = "shape";
const DESIGN_FILE = /^design-(\d+)\.png$/;

type Design = { design: string; url: string; seen: string };
type PreviewRound = { round: string; designs: StepFile[] };
type DesignRound = { round: string; designs: Design[] };
type PastPick = { round: string; design: number; current: boolean; started: string[] };

const designsIn = (files: StepFile[]): Design[] =>
  files.flatMap((file) => {
    const design = DESIGN_FILE.exec(file.name)?.[1];
    return design && file.url ? [{ design, url: versioned(file.url, file.sha256), seen: seenSha(file.sha256) }] : [];
  });

function designRoundsOf(asset: string, run: Run, step: Step): DesignRound[] {
  const recorded = state.steps?.assets.find((a) => a.id === asset)?.previews ?? [];
  const rounds = recorded.map(({ round, designs }) => ({ round, designs: designsIn(designs) }));
  if (rounds.some(({ designs }) => designs.length)) return rounds.filter(({ designs }) => designs.length);
  const current = designsIn(run.steps.find((s) => s.kind === "stage" && s.stage === step.stage)?.outputs ?? []);
  return current.length ? [{ round: step.round ?? "", designs: current }] : [];
}

const designCount = (n: number) => `${n} ${n === 1 ? "design" : "designs"}`;

function pickHistory(asset: string, picks: PastPick[], busy: boolean): string {
  const [current] = picks;
  if (!current) return "";
  const named = (pick: PastPick) => `Design ${pick.design} of round ${pick.round}`;
  const isCurrent = (pick: PastPick) => pick.round === current.round && pick.design === current.design;
  const items = picks
    .map(
      (pick, index) =>
        `<li data-pick="${esc(pick.round)}/${pick.design}">${esc(named(pick))}${index === 0 ? " · leads" : ""}${isCurrent(pick) ? "" : ` <button class="btn" data-action="step-pick" data-round="${esc(pick.round)}" data-design="${pick.design}" ${busy ? "disabled" : ""}>Restore</button>`}</li>`,
    )
    .join("");
  const warning = current.started.length
    ? `<p class="alert" data-pick-warning>${icon("alert", "sm")} ${esc(named(current))} already started ${esc(current.started.join(", "))}. A new pick replaces it, stops its batch A if that would still draw, and keeps its outputs.</p>`
    : "";
  return `<div data-pick-history><p class="mono note">Picks of ${esc(asset)}, newest first</p><ul class="pick-history">${items}</ul>${warning}</div>`;
}

function designPicks(
  asset: string,
  rounds: DesignRound[],
  step: Step,
  key: string,
  busy: boolean,
  waits: boolean,
): string {
  const picks = state.steps?.assets.find((a) => a.id === asset)?.picks ?? [];
  const pick =
    (round: string) =>
    ({ design, url, seen }: Design) =>
      `<figure class="design"><img loading="lazy" src="${esc(url)}" alt="Design ${esc(design)} of ${esc(asset)}, round ${esc(round)}"><button class="btn approve" data-action="step-pick" data-round="${esc(round)}" data-design="${esc(design)}" data-seen="${esc(seen)}" ${busy ? "disabled" : ""}>${icon("approve", "sm")} Pick design ${esc(design)}</button></figure>`;
  const several = rounds.length > 1;
  const groups = rounds
    .map(
      ({ round, designs }, index) =>
        `<p class="mono note" data-design-round="${esc(round)}">Round ${esc(round)}${several && index === 0 ? ", the newest" : ""} · ${designCount(designs.length)}</p><div class="designs">${designs.map(pick(round)).join("")}</div>`,
    )
    .join("");
  const lead = picks.length
    ? "Gate 1: pick again from any round, or restore an earlier pick."
    : `Gate 1: pick one design${several ? " from any round" : ""}. Batch A redraws it in high quality.`;
  return `<div class="step-actions" data-step="${esc(key)}" data-asset="${esc(asset)}" data-round="${esc(step.round ?? "")}" data-stage="${esc(step.stage)}">
    <p class="mono note">${lead}</p>
    ${unansweredNote(key)}
    ${pickHistory(asset, picks, busy)}
    ${groups}
    ${waits ? redoDesigns(asset, key, busy) : ""}</div>`;
}

const redoDesigns = (asset: string, key: string, busy: boolean) =>
  `<textarea id="step-note-${esc(key)}" data-step-note="${esc(key)}" rows="2" aria-label="What to change in the designs of ${esc(asset)}" placeholder="What to change, to draw new designs">${esc(state.stepNotes[key] ?? "")}</textarea>
    <div class="row"><button class="btn reject" data-action="step-redo" ${busy ? "disabled" : ""}>${icon("comment", "sm")} None of these: draw new designs</button></div>`;

function picksAgain(asset: string, run: Run, step: Step): boolean {
  const steps = state.steps?.assets.find((a) => a.id === asset);
  const isPreviewGate = (s: Step) => s.kind === "gate" && s.stage === PREVIEW_STAGE && s.gate === "owner";
  const newestPreviewRun = steps?.runs.findLast((r) => r.steps.some(isPreviewGate));
  return isPreviewGate(step) && Boolean(steps?.picks?.length) && newestPreviewRun === run;
}

const isFirstToReview = ({ steps }: Run, step: Step) =>
  steps.find((each) => canBeReviewed(steps, each)) === step && !step.notAsked;

const decideInReview = (asset: string, run: Run, step: Step) =>
  `<p class="mono note decide-in-review"><a href="${esc(routeHref("inbox", { asset, batch: run.batch, ...(isFirstToReview(run, step) ? {} : { stage: step.stage }) }))}" data-nav>${icon("approve", "sm")} Decide in Review</a></p>`;

const stepDecision = (asset: string, run: Run, step: Step) =>
  canBeReviewed(run.steps, step) ? decideInReview(asset, run, step) : stepActions(asset, run, step);

function decidesTooLine(asset: string, others: DecidedToo[] = []): string {
  if (!others.length) return "";
  const made = (state.steps?.assets.find(({ id }) => id === asset)?.runs ?? [])
    .flatMap(({ steps }) => steps)
    .filter(({ kind }) => kind === "stage");
  return `<div class="decides-too">${others
    .map((other) => {
      const file = other.void
        ? undefined
        : made
            .filter(({ round, stage }) => round === other.round && stage === other.stage)
            .flatMap(({ outputs }) => outputs)
            .find(({ media, url }) => media === "image" && url);
      const picture = file
        ? `<img loading="lazy" src="${esc(versioned(thumbnailOf(file.path), file.sha256))}" alt="${esc(`${other.stage} of ${asset}, round ${other.round}`)}">`
        : "";
      return `<p>${picture}<span>${esc(tooInFull(other))}</span></p>`;
    })
    .join("")}</div>`;
}

function stepActions(
  asset: string,
  run: Run,
  step: Step,
  around = (note: string, buttons: string) => `${note}<div class="row">${buttons}</div>`,
): string {
  if (state.steps?.live && step.gate === "owner" && awaitsReview(run.steps, step))
    return `<p class="mono note"><a href="${ROUTE_PATH.review}" data-nav>${icon("approve", "sm")} Approve or comment in the image review</a></p>`;
  if (!state.steps?.runner || !(canBeReviewed(run.steps, step) || picksAgain(asset, run, step))) return "";
  const key = `${asset}|${step.round}|${step.stage}`;
  const busy = onItsWay.has(key);
  const rounds = step.stage === PREVIEW_STAGE && step.gate === "owner" ? designRoundsOf(asset, run, step) : [];
  if (rounds.length) return designPicks(asset, rounds, step, key, busy, canBeReviewed(run.steps, step));
  const seeds = seedsToKeep(run, step);
  const waitsForSeed = seeds.length > 0 && state.stepSeeds[key] === undefined;
  return `<div class="step-actions" data-step="${esc(key)}" data-asset="${esc(asset)}" data-round="${esc(step.round ?? "")}" data-stage="${esc(step.stage)}">
    ${seedPicker(key, asset, seeds)}
    ${tryPicker(key, asset, run, step)}
    ${around(
      `${decidesTooLine(asset, step.decidesToo)}<textarea id="step-note-${esc(key)}" data-step-note="${esc(key)}" rows="2" aria-label="What to change on ${esc(step.stage)} of ${esc(asset)}" placeholder="What to change, for a redo">${esc(state.stepNotes[key] ?? "")}</textarea>`,
      `<button class="btn approve" data-action="${step.gate === "qa" ? "step-qa" : "step-approve"}" ${busy || waitsForSeed ? "disabled" : ""}>${icon("approve", "sm")} ${step.gate === "qa" ? "Pass QA" : "Approve"}</button>
    <button class="btn reject" data-action="step-redo" ${busy ? "disabled" : ""}>${icon("comment", "sm")} Ask for a redo</button>`,
    )}</div>`;
}

const isPoint = (point: unknown): point is [number, number] =>
  Array.isArray(point) && point.length === 2 && point.every((n) => typeof n === "number" && Number.isFinite(n));

function seriesChart(name: string, given: unknown): string {
  const points = Array.isArray(given) ? given.filter(isPoint) : [];
  if (points.length < 2) return "";
  const width = 240;
  const height = 48;
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const at = ([x, y]: [number, number]) =>
    `${(((x - x0) / (x1 - x0 || 1)) * width).toFixed(1)},${(height - 4 - ((y - y0) / (y1 - y0 || 1)) * (height - 8)).toFixed(1)}`;
  const last = points.at(-1) as [number, number];
  return `<figure class="series"><svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${esc(name)} over ${points.length} points, last ${esc(last[1])} at ${esc(last[0])}"><path class="line" d="M${points.map(at).join(" L")}"/></svg><figcaption class="mono note">${esc(name)} ${esc(last[1])} at ${esc(last[0])} · range ${esc(y0)} to ${esc(y1)}</figcaption></figure>`;
}

function progressBlock(step: Step, group: string): string {
  const p = step.progress;
  if (!p) return "";
  const share = p.step !== undefined && p.total ? Math.min(100, (p.step / p.total) * 100) : undefined;
  return `<div class="progress-block">
    ${share !== undefined ? `<div class="bar" role="progressbar" aria-valuenow="${Math.round(share)}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(step.label)} progress"><i style="width:${share}%;background:var(--arcane)"></i></div>` : ""}
    <div class="mono note">${[p.step !== undefined ? `${p.unit ?? "step"} ${p.step}${p.total ? ` of ${p.total}` : ""}` : "", p.gpu_memory_mib !== undefined ? `GPU memory ${p.gpu_memory_mib} MiB` : "", p.message && (p.silent_since ?? p.since) ? `${p.message} since ${clock(p.silent_since ?? p.since)}` : (p.message ?? ""), p.last_sign_at ? `last sign of life ${clock(p.last_sign_at)}` : ""].filter(Boolean).map(esc).join(" · ")}</div>
    ${Object.entries(p.series)
      .map(([name, points]) => seriesChart(name, points))
      .join("")}
    ${filesBlock("Latest samples", p.samples, `${group}-samples`)}</div>`;
}

const scalar = (value: unknown) => typeof value === "number" || typeof value === "string" || typeof value === "boolean";

function metricsBlock(metrics: Record<string, unknown> | undefined): string {
  if (!metrics) return "";
  const plain = Object.entries(metrics).filter(([, v]) => scalar(v));
  const verdict = typeof metrics.verdict === "string" ? metrics.verdict : undefined;
  const dataset = metrics.dataset as { files?: { path?: string; held_out?: boolean }[] } | undefined;
  const files = Array.isArray(dataset?.files) ? dataset.files : [];
  const evaluation = metrics.evaluation;
  const rows =
    typeof evaluation === "object" && evaluation !== null
      ? Object.entries(evaluation as Record<string, { baseline?: unknown; candidate?: unknown }>)
      : [];
  const series = Object.entries(metrics.series && typeof metrics.series === "object" ? metrics.series : {}) as [
    string,
    [number, number][],
  ][];
  return `${verdict ? `<p class="verdict"><span class="badge s-done">Verdict</span> ${esc(verdict)}</p>` : ""}
    ${
      plain.filter(([k]) => k !== "verdict").length
        ? `<div class="mono note">${plain
            .filter(([k]) => k !== "verdict")
            .map(([k, v]) => `${esc(k)} ${esc(v)}`)
            .join(" · ")}</div>`
        : ""
    }
    ${series.map(([name, points]) => seriesChart(name, points)).join("")}
    ${rows.length ? `<div class="table-scroll"><table class="stage-table"><thead><tr><th scope="col">Measure</th><th scope="col">Baseline</th><th scope="col">This run</th></tr></thead><tbody>${rows.map(([name, r]) => `<tr><th scope="row">${esc(name)}</th><td>${esc(r?.baseline ?? "")}</td><td>${esc(r?.candidate ?? "")}</td></tr>`).join("")}</tbody></table></div>` : ""}
    ${files.length ? `<details class="log"><summary>Dataset · ${files.length} files, ${files.filter((f) => f.held_out).length} held out</summary><ul class="checks">${files.map((f) => `<li>${f.held_out ? `<span class="badge s-running">held out</span>` : ""} <span class="mono">${esc(f.path ?? "")}</span></li>`).join("")}</ul></details>` : ""}`;
}

function stepItem(asset: string, run: Run, step: Step, index: number): string {
  const seconds =
    step.run?.seconds ??
    (step.started_at && step.ended_at ? (Date.parse(step.ended_at) - Date.parse(step.started_at)) / 1000 : undefined);
  const when = [
    step.started_at ? `started ${clock(step.started_at)}` : "",
    step.ended_at ? `${step.kind === "gate" ? "decided" : "ended"} ${clock(step.ended_at)}` : "",
    seconds !== undefined ? `took ${span(seconds)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const group = `run-${asset}-${run.batch}-${index}`;
  const checks = step.checks.length
    ? `<ul class="checks">${step.checks.map((c) => `<li class="${c.passed ? "ok" : "bad"}">${icon(c.passed ? "approve" : "alert", "sm")} ${esc(c.name)}: ${esc(c.value ?? "not measured")} (limit ${esc(c.limit)}) ${c.passed ? "" : `· ${esc(c.message)}`}</li>`).join("")}</ul>`
    : "";
  const findings = step.findings.length
    ? `<ul class="checks">${step.findings.map((f) => `<li class="${f.status === "open" ? "bad" : "ok"}">${icon("qa", "sm")} ${esc(f.severity)} · ${esc(f.source)} · ${esc(f.status)}: ${esc(f.what)}</li>`).join("")}</ul>`
    : "";
  const decisions = step.decisions.length
    ? `<ul class="checks">${step.decisions.map((d) => `<li>${icon("history", "sm")} ${esc(d.decision)} by ${esc(d.by)}, ${esc(clock(d.at))}${d.comment ? `: ${esc(d.comment)}` : ""}${d.said ? ` · ${esc(d.said)}` : ""}</li>`).join("")}</ul>`
    : "";
  const metrics = metricsBlock(step.metrics);
  const where =
    step.kind === "stage" && (step.placement || step.rental)
      ? `<p class="mono note">${icon(step.rental ? "rental" : "gpu", "sm")} ${esc(step.placement ?? "")}${step.rental ? ` · ${esc(step.rental.gpu_type)} pod ${esc(step.rental.id ?? step.rental.name)}, ${esc(step.rental.state)}, ${money(step.rental.cost)}${step.rental.forgotten ? " · forgotten" : ""}${withTransfers(step.rental.transfers)}` : ""}</p>`
      : "";
  return `<li class="step s-${step.state} kind-${step.kind}">
    <div class="step-head">${stateChip(step.chip, { ...(step.notAsked ? { said: step.notAsked.why } : {}), percent: stepPercent(step), ahead: step.ahead, startsIn: step.startsIn })}<b>${esc(step.kind === "gate" ? `${step.stage}: ${step.label}` : step.label)}</b>${step.round ? `<span class="mono note">${esc(step.round)}</span>` : ""}</div>
    <p class="mono note">${esc(step.detail)}${when ? ` · ${esc(when)}` : ""}</p>
    ${where}${progressBlock(step, group)}
    ${step.error ? `<p class="alert">${icon("alert", "sm")} ${esc(step.error)}</p>` : ""}${nextForFailed(asset, run, step)}
    ${filesBlock("Inputs", step.inputs, `${group}-in`)}${filesBlock("Outputs", step.outputs, `${group}-out`, asset)}
    ${metrics}${checks}${findings}${decisions}${stepDecision(asset, run, step)}${state.steps?.runner && step.kind === "stage" && step.round && step.outputs.length ? rerunButton(asset, step.stage, step.round) : ""}
    ${step.log ? `<details class="log"><summary>Log</summary><pre>${esc(step.log)}</pre></details>` : ""}
  </li>`;
}

function runMatches(run: Run): boolean {
  switch (state.runFilter) {
    case "review":
      return run.steps.some((step) => awaitsReview(run.steps, step));
    case "failed":
      return run.state === "refused" || run.steps.some((step) => step.state === "failed");
    case "running":
      return run.steps.some((step) => step.state === "running");
    default:
      return true;
  }
}

function runRow(asset: StepsReport["assets"][number], run: Run): string {
  const key = `${asset.id}|${run.batch}`;
  const open = state.runOpen === key;
  const strip = run.steps
    .map(
      (step) =>
        `<span class="dot s-${step.chip} kind-${step.kind}" title="${esc(`${step.stage} ${step.kind === "gate" ? step.label : ""}: ${CHIP_LABEL[step.chip]}`)}"></span>`,
    )
    .join("");
  const { chip, step: now } = runChip(run);
  const cost = chip === "failed" ? ` · <span data-run-cost>its batch cost ${usd(run.batch_cost ?? 0)}</span>` : "";
  return `<li class="run" data-run="${esc(key)}">
    <button class="run-head" data-action="toggle-run" aria-expanded="${open}">${kindBadge(asset.kind)}<span class="ellipsis"><b>${esc(asset.id)}</b> <span class="mono note">${esc(run.batch)} · ${esc(run.state)}${cost}</span></span><span class="step-dots" aria-hidden="true">${strip}</span>${stateChip(chip, { percent: now && stepPercent(now), ahead: now?.ahead, startsIn: now?.startsIn })}<span class="mono note ellipsis now">${esc(now ? `${now.stage}${now.kind === "gate" ? ` ${now.label}` : ""}` : run.state === "refused" ? "refused" : "every step done")}</span></button>
    ${runActions(run)}
    ${open ? `${run.refusal ? `<p class="alert">${icon("alert", "sm")} ${esc(run.refusal)}</p>` : ""}<ol class="steps">${run.steps.map((step, i) => stepItem(asset.id, run, step, i)).join("")}</ol>` : ""}
  </li>`;
}

function runAssetRow(asset: StepsReport["assets"][number], runs: Run[]): string {
  const open = state.runAssetsOpen.has(asset.id);
  const chips = runs.map((run) => runChip(run).chip);
  const count = (chip: ChipState) => chips.filter((c) => c === chip).length;
  const lead = CHIP_ORDER.find((chip) => chip !== "failed" && count(chip) > 0);
  const latest = runs.at(-1);
  const last = latest && runChip(latest).step?.stage;
  return `<li class="run-asset" data-run-asset="${esc(asset.id)}">
    <button class="run-asset-head" data-action="toggle-run-asset" aria-expanded="${open}">${pic(asset.id, asset.picture ?? pictureOf(asset.id))}<b class="ellipsis">${esc(asset.id)}</b><span class="mono note ellipsis">${runs.length} ${runs.length === 1 ? "run" : "runs"}${last ? ` · at ${esc(last)}` : ""}</span><span class="sp"></span>${count("failed") ? stateChip("failed", { count: count("failed") }) : ""}${lead ? stateChip(lead, { count: count(lead) }) : ""}<span class="run-asset-caret" aria-hidden="true">▸</span></button>
    ${open ? `<ul class="runs" aria-label="Runs of ${esc(asset.id)}">${runs.map((run) => runRow(asset, run)).join("")}</ul>` : ""}
  </li>`;
}

const REFUSED_WORDS: Record<RefusedStart["cause"], (gpu: string) => string> = {
  "no stock": (gpu) => `RunPod did not have ${gpu} free.`,
  stopped: () => "it was stopped.",
  limit: () => "it would go over a spending limit.",
  "batch limit": () =>
    "it would go over the limit written in this batch. Another run ends the same way unless the price falls.",
  "agent cap": () => "an agent started this run, and it was not allowed to rent.",
  key: () => "a key is missing, or is not allowed to do this.",
  other: (gpu) => `RunPod did not rent out ${gpu}.`,
};

const LOST_WORDS: Partial<Record<RefusedStart["cause"], string>> = {
  stopped: "it was stopped.",
  limit: "a spending limit was reached.",
  "batch limit": "the limit written in this batch was reached.",
};

const A_CENT = 0.01;
const costText = (cost: number) => (cost < A_CENT ? `less than ${usd(A_CENT)}` : usd(cost));

function chargedText({ cause, cost, mayBeUp }: RefusedStart): string {
  if (mayBeUp) return " A machine may still be up and billed.";
  if (cost !== undefined) return ` The machine that was started cost ${costText(cost)}.`;
  return cause === "other" ? "" : " Nothing was charged.";
}

function refusedText(name: string, refusal: RefusedStart): string {
  const { cause, gpu_type, others, attempts, at, cost, mayBeUp, said } = refusal;
  const open = state.fullAnswersOpen.has(name) ? " open" : "";
  const hadAMachine = mayBeUp || cost !== undefined;
  const began = hadAMachine ? "No further job was done" : "Not started";
  const why = hadAMachine
    ? (LOST_WORDS[cause] ?? "the machine did not start in time, or was lost.")
    : REFUSED_WORDS[cause](gpuNames(gpu_type, others));
  return `<p>${began}: ${esc(why)}${esc(chargedText(refusal))}</p>
    <p class="note">Tried ${counted(attempts, "time", "times")}, last at ${esc(clock(at))}.</p>
    <details class="fold" data-fold="fullAnswer" data-batch="${esc(name)}"${open}><summary data-action="full-answer" data-batch="${esc(name)}">Full answer</summary><p class="mono">${esc(said)}</p></details>`;
}

const gpuNames = (gpu: string, others: number) => `an ${gpu}${others ? ` or one of ${others} other types` : ""}`;

function waitingText(wait: RentalWait): string {
  const until = wait.until ? ` The wait ends ${esc(clock(wait.until))}.` : "";
  return `<p>It starts by itself when ${esc(gpuNames(wait.gpu_type, wait.fallback_gpus?.length ?? 0))} is free. Asked ${counted(wait.attempts, "time", "times")} since ${esc(clock(wait.since))}.${until} Nothing is charged while it waits.</p>`;
}

const settingsLink = (label: string) => `<a class="btn" href="${BASE}/settings/rental" data-nav>${label}</a>`;
const rowButton = (action: string, batch: string, label: string) =>
  `<button type="button" class="btn" data-action="${action}" data-batch="${esc(batch)}" aria-label="${label}: ${esc(batch)}">${label}</button>`;

const startLabel = ({ standing, refusal }: BatchStanding) => {
  if (standing === "ready to start") return "Start a run";
  return refusal?.cause === "agent cap" ? "Start it yourself" : "Try again";
};

function nextForBatch(batch: BatchStanding): string {
  const { name, step, later, failedCheck } = batch;
  const steps: Record<NonNullable<typeof step>, () => string> = {
    release: () => rowButton("run-release", name, "Release"),
    start: () => rowButton("start-run", name, startLabel(batch)),
    "stop waiting": () => rowButton("stop-waiting", name, "Stop waiting"),
    review: () => `<a class="btn" href="${BASE}/review" data-nav>Review</a>`,
    limits: () => settingsLink("Open the spending limits"),
    keys: () => settingsLink("Open the rental keys"),
    "rental settings": () => settingsLink("Open the rental settings"),
    machine: () => `<a class="btn" href="${ROUTE_PATH.machine}#rentals" data-nav>Open the rented machines</a>`,
    rerun: () =>
      `<a class="btn" href="${esc(assetHref(failedCheck?.asset, "gallery"))}" data-nav>Open ${esc(failedCheck?.asset ?? "the asset")}</a>`,
  };
  return step ? steps[step]() : later ? `<p class="note">${esc(later)}</p>` : "";
}

function nextOfFailedJobs(batch: string): string {
  const { maybe_made: maybe, rents } = state.steps?.nextRuns?.[batch] ?? {};
  if (!maybe) return "The next run tries again.";
  const cost = rents ? ` ${rentsFor({ cost: null, steps: rents })}.` : "";
  return `${mayBeMade(maybe)}${cost} The button shows the plan and the cost, and asks before it starts.`;
}

function checksText({ failedCheck }: BatchStanding): string {
  const others = (failedCheck?.count ?? 0) - 1;
  return failedCheck
    ? `<p>The check of ${esc(failedCheck.stage)} did not pass for ${esc(failedCheck.asset)}${others > 0 ? `, and ${counted(others, "other check", "other checks")} did not pass` : ""}. A new run does not repeat it: change its settings on the page of the asset and queue it again.</p>`
    : "";
}

function failedText(batch: BatchStanding): string {
  const { name, stages, failedCheck } = batch;
  const jobs = stages.failed - (failedCheck?.count ?? 0);
  return `${jobs > 0 ? `<p>${counted(jobs, "job", "jobs")} failed. ${nextOfFailedJobs(name)}</p>` : ""}${checksText(batch)}`;
}

function batchText(batch: BatchStanding, wait: RentalWait | undefined): string {
  const { name, standing, reason, refusal, step, redone_by: newer, maybe_by: unsure } = batch;
  const refused = refusal ? refusedText(name, refusal) : "";
  if (newer) return `${refused}<p>${nothingToRunAgain(name, newer)}</p>${checksText(batch)}`;
  if (unsure) return `${refused}<p>${inDoubt(name, unsure, state.steps?.maybe_made?.[name])}</p>${checksText(batch)}`;
  if (refused) return refused;
  if (standing === "waiting for a machine" && wait) return waitingText(wait);
  if (standing === "failed") return failedText(batch);
  if (step === "release")
    return `<p>Nothing starts until you release it.${reason ? ` <span class="note">${esc(reason)}</span>` : ""}</p>`;
  if (batch.cut_short) return `<p>${esc(batch.cut_short)}</p>`;
  const isExplainedBelow = standing === "ready to start" && batch.later !== undefined;
  return reason && !isExplainedBelow ? `<p>${esc(reason)}</p>` : "";
}

function batchRow(batch: BatchStanding, waits: RentalWait[]): string {
  const { name, standing, stages } = batch;
  const failed = stages.failed ? `, ${stages.failed} failed` : "";
  const wait = waits.find((each) => each.batch === name && each.ended === undefined);
  return `<li class="batch-row" tabindex="-1" data-batch-row="${esc(name)}" data-standing="${esc(standing)}">
    <div class="batch-row-head"><b>${esc(name)}</b><span class="batch-standing">${esc(standing)}</span><span class="mono note">${stages.done} of ${counted(stages.total, "job", "jobs")} done${failed}</span></div>
    ${batchText(batch, wait)}
    ${nextForBatch(batch)}
  </li>`;
}

const batchRows = ({ batches = [], waits = [] }: StepsReport): string =>
  batches.length
    ? `<ul class="batch-rows" aria-label="Batches">${batches.map((batch) => batchRow(batch, waits)).join("")}</ul>`
    : "";

function announceBatches() {
  const batches = state.steps?.batches;
  if (!batches || route() !== "runs") return;
  const before = state.announcedStandings;
  state.announcedStandings = new Map(batches.map(({ name, standing }) => [name, standing]));
  if (!before) return;
  const changed = batches.filter(({ name, standing }) => before.get(name) !== standing);
  const ended = [...before.keys()].filter((name) => !batches.some((batch) => batch.name === name));
  const news = [
    ...changed.map(({ name, standing }) => `${name}: ${standing}`),
    ...ended.map((name) => `${name}: no longer open`),
  ];
  if (news.length) announcer.textContent = `${news.join(". ")}.`;
}

let runOrderHeld: string[] = [];

function runsSection(): string {
  const report = state.steps;
  const tools = `<div class="segmented" role="group" aria-label="Show runs">${RUN_FILTERS.map((f) => `<button type="button" data-action="run-filter" data-filter="${f.key}" aria-pressed="${state.runFilter === f.key}">${f.label}</button>`).join("")}</div>`;
  const section = (body: string, shown = "") =>
    `<section id="runs" aria-labelledby="runs-title">${sectionHead("runs", "Runs", shown)}${body}</section>`;
  if (!report) return section(waitingFor("queue", "Loading the runs…"));
  if (!report.runner && !report.live)
    return section(
      waitingFor(
        "runs",
        "This project's store is not a runner store yet. Its runs appear here once the runner writes to it.",
      ),
    );
  const listed = needsSomeoneFirst(
    report.assets.map((asset) => ({ asset, runs: asset.runs.filter(runMatches) })).filter(({ runs }) => runs.length),
  );
  const groups = state.runAssetsOpen.size ? inTheOrderHeld(listed, runOrderHeld, ({ asset }) => asset.id) : listed;
  runOrderHeld = groups.map(({ asset }) => asset.id);
  const lastOpen = groups.findLastIndex((g) => state.runAssetsOpen.has(g.asset.id));
  const shown = groups.slice(0, Math.max(state.runAssetsShown, lastOpen + 1));
  const rows = shown.map(({ asset, runs }) => runAssetRow(asset, runs)).join("");
  const more = groups.length - shown.length;
  return section(
    `${batchRows(report)}<details class="fold stage-counts" data-fold="stageCountsOpen"${state.stageCountsOpen ? " open" : ""}><summary>Counts by stage</summary>${stageTable(report)}</details>
    ${rows ? `<ul class="run-assets" aria-label="Runs by asset">${rows}</ul>${more ? `<div class="more"><button class="btn ghost" data-action="more-run-assets">Show ${Math.min(RUN_ASSETS_PAGE, more)} more assets</button></div>` : ""}` : waitingFor("empty", state.runFilter === "all" ? "No batch in the queue yet." : "No run matches this filter.")}`,
    tools,
  );
}

const PLACE_NAME: Record<PathPlace, string> = {
  local: "this machine",
  cpu: "this machine's CPU",
  rented: "rented GPU",
};
const placesText = (places: PathPlace[]) => places.map((place) => PLACE_NAME[place]).join(", ");
const commandName = (name: string) => `<code class="mono command-name">${esc(name)}</code>`;

function shownTrack(): Track | undefined {
  const track = state.summary?.track;
  if (!track || !state.paths) return track;
  const shownAt = new Map(state.paths.paths.flatMap(({ steps }) => steps.map(({ name, shown }) => [name, shown])));
  return {
    ...track,
    paths: track.paths.map((path) => ({
      ...path,
      steps: path.steps.map((step) => ({ ...step, shown: shownAt.get(step.name) })),
    })),
  };
}

const picturesOf = new WeakMap<Review, Map<string, Record<string, { path: string }>>>();
function viewsOf(asset: string): Record<string, { path: string }> {
  const review = state.review;
  if (!review) return {};
  let views = picturesOf.get(review);
  if (!views) {
    views = new Map(allAssets().map((a) => [a.asset, a.views]));
    picturesOf.set(review, views);
  }
  return views.get(asset) ?? {};
}

const graphPictures = new WeakMap<WorkflowGraph, Map<string, string>>();
function pictureOf(asset: string): string | undefined {
  const graph = state.workflow;
  let pictures = graph && graphPictures.get(graph);
  if (graph && !pictures) {
    pictures = new Map(
      graph.nodes.flatMap((node) => node.assets.flatMap((a) => (a.picture ? [[a.asset, a.picture] as const] : []))),
    );
    graphPictures.set(graph, pictures);
  }
  return pictures?.get(asset) ?? Object.values(viewsOf(asset))[0]?.path;
}

function pic(asset: string, path = pictureOf(asset), width: 160 | 320 = 160): string {
  return `<span class="pic" title="${esc(asset)}">${
    path
      ? `<img loading="lazy" decoding="async" src="${path.endsWith(".png") ? small(path, width) : fileUrl(path)}" alt="${esc(asset)}">`
      : `<span class="pic-blank" role="img" aria-label="${esc(asset)}">${firstLetter(asset)}</span>`
  }</span>`;
}

const firstLetter = (asset: string) => esc(asset.charAt(0).toUpperCase());

const modelPic = (asset: string, preview: ModelPreview | undefined) =>
  `<span class="pic" role="img" aria-label="${esc(asset)}" title="${esc(asset)}">${modelPicture(preview, firstLetter(asset))}</span>`;

const picOf = ({ asset, picture, model, preview }: PathAsset) =>
  model ? modelPic(asset, preview) : pic(asset, picture);

const PICTURES_SHOWN = 3;
const RESERVED_PICTURE = `<span class="pic" aria-hidden="true"></span>`;

const picturesOrTheirSpace = (assets: PathAsset[] | undefined, count: number) =>
  assets ? assets.map(picOf).join("") : RESERVED_PICTURE.repeat(Math.min(count, PICTURES_SHOWN));

const shelf = (assets: PathAsset[] | undefined, count: number) =>
  `<span class="station-pics">${picturesOrTheirSpace(assets, count)}${count > PICTURES_SHOWN ? `<span class="more">+${count - PICTURES_SHOWN}</span>` : ""}</span>`;

const jobsAt = ({ counts }: TrackStep) => CHIP_ORDER.reduce((sum, chip) => sum + counts[chip], 0);

function station(step: TrackStep): string {
  const { name, counts, percent, where, shown, blocked, silent_since: silentSince } = step;
  const meta = placesText(where);
  const states = CHIP_ORDER.filter((chip) => counts[chip] > 0);
  const isPicked = filters().get("stage") === name;
  return `<li class="stage-row station${cannotRun(step) ? " greyed" : ""}${counts["waiting-for-you"] > 0 ? " is-gate" : ""}" data-row="${esc(name)}" data-step-name="${esc(name)}" data-assets="${jobsAt(step)}">
    <button class="stage-col" type="button" data-action="stage-pick" aria-pressed="${isPicked}">
    ${shelf(shown, jobsAt(step))}<span class="station-node" aria-hidden="true"></span>
    <b class="row-label">${stepIcon(step.makes)} ${esc(name)}</b>
    <span class="note row-meta" title="${esc(meta)}">${esc(meta)}</span>
    <span class="row-counts">${states.map((chip) => `<span class="station-count s-${chip}" data-state="${chip}">${esc(withPercent(`${counts[chip]} ${CHIP_LABEL[chip]}`, chip === "running" ? percent : undefined))}</span>`).join("")}</span>
    </button>
    ${blocked.length ? `<span class="row-reason">${icon("alert", "sm")} Blocked: ${esc(blocked.join("; "))}</span>` : ""}
    ${silentSince ? `<span class="row-reason">${icon("alert", "sm")} No answer from the machine since ${esc(time(Date.parse(silentSince)))}</span>` : ""}
  </li>`;
}

const FEWEST_COLUMNS = 5;

function pathLines({ paths }: Track): string {
  const lines = paths.filter(({ steps }) => steps.length);
  const columns = Math.max(FEWEST_COLUMNS, ...lines.map(({ steps }) => steps.length));
  return lines
    .map((path) => {
      const quiet = path.approval === "none asked" ? `<span class="note">no approval asked</span>` : "";
      const heading = lines.length > 1 ? `<h3>${esc(path.label)}</h3>` : "";
      return `<section class="path-line" data-path="${esc(path.id)}" aria-label="${esc(path.label)}">${heading || quiet ? `<header>${heading}${quiet}</header>` : ""}<ol class="workflow-simple track" aria-label="Steps" style="--stages: ${columns}">${path.steps.map((step) => station(step)).join("")}</ol></section>`;
    })
    .join("");
}

function pickedStep({ paths }: Track): { step: TrackStep; path: TrackPath } | undefined {
  const picked = filters().get("stage");
  return paths.flatMap((path) => path.steps.map((step) => ({ step, path }))).find(({ step }) => step.name === picked);
}

function pickStage(id: string | undefined) {
  const params = filters();
  if (id && params.get("stage") !== id) params.set("stage", id);
  else params.delete("stage");
  history.replaceState(null, "", `${location.pathname}${params.size ? `?${params}` : ""}`);
  render();
  if (!params.has("stage")) return;
  loadOpenPanels().catch(readTrackLater);
  if (narrowWindow.matches) scrollTo(0, 0);
}

function hereNow(step: TrackStep): string {
  const count = jobsAt(step);
  if (!count) return `<div class="stage-here"><span class="note">No asset is here now.</span></div>`;
  const pictures = step.shown
    ? step.shown
        .map(
          (each) =>
            `<a data-nav href="${esc(routeHref("runs", { run: `${each.asset}|${each.batch}` }))}" aria-label="${esc(each.asset)}: its run">${picOf(each)}</a>`,
        )
        .join("")
    : picturesOrTheirSpace(undefined, count);
  const here = state.wholeRow?.id === step.name ? state.wholeRow.assets : undefined;
  const all = here ? ` data-nav href="${esc(routeHref("all", { assets: here.join(",") }))}"` : "";
  return `<div class="stage-here"><span class="station-pics">${pictures}</span><span class="note">${count} here now</span><a class="btn ghost"${all}>See all</a></div>`;
}

function stagePanelFor({ step, path }: { step: TrackStep; path: TrackPath }): string {
  const { counts } = step;
  return stagePanel({
    name: step.name,
    makes: step.makes,
    ran: step.ran,
    where: placesText(step.where),
    position: `Step ${path.steps.indexOf(step) + 1} of ${path.steps.length}`,
    now: counts.running ? "runs now" : counts["waiting-for-you"] ? "waits for you" : "",
    here: hereNow(step),
    project: projectInAddress(),
  });
}

const nothingWaits = () => state.summary !== undefined && !state.summary.next;

const MINIS_SHOWN = 4;

function nextDecision(): string {
  const next = state.summary?.next;
  const title = `<h3>Your next decision</h3>`;
  if (!next)
    return `<section class="next-decision panel is-quiet" aria-label="Your next decision">${title}<p class="note">${state.summary ? "Nothing waits for you. An asset comes here when it reaches a gate." : "Loading…"}</p></section>`;
  const { asset, round, label, pictures, model } = next;
  const waiting = state.paths?.next;
  const picture = !model
    ? pic(asset, pictures[0], 320)
    : waiting?.model === model
      ? modelPic(asset, waiting.preview)
      : RESERVED_PICTURE;
  const minis = pictures
    .slice(0, MINIS_SHOWN)
    .map((path, at) => pic(`${asset} ${at + 1}`, path))
    .join("");
  return `<section class="next-decision panel" aria-label="Your next decision">${picture}
    <div class="next-body">${title}<h2>${esc(asset)}</h2><p class="note">${esc(label)} · round ${esc(round)}</p>
    ${minis ? `<div class="next-minis">${minis}</div>` : ""}
    <a class="btn approve big" data-nav href="${esc(routeHref("inbox", { asset }))}">Review ${waitingForYou()} ${icon("approve", "sm")}</a></div></section>`;
}

const FITS_ON_ONE_LINE = 40;

function cutToOneLine(line: string, whole: string, key: string): string {
  if (whole.length <= FITS_ON_ONE_LINE && !whole.includes("\n")) return `<span class="cut-whole">${esc(whole)}</span>`;
  return `<details class="cut" data-keep-open="${esc(key)}"${state.openFolds.has(key) ? " open" : ""}><summary data-fold="${esc(key)}"><span class="cut-line">${esc(line)}</span><span class="note cut-more">show all</span><span class="note cut-less">show less</span></summary><span class="cut-whole">${esc(whole)}</span></details>`;
}

function problemOf(problem: Problem): string {
  const { name, title, standing, reason, failure } = problem;
  const texts = state.paths?.texts[name];
  const refusal =
    standing === "refused"
      ? `<div class="problem">${title ? esc(title) : commandName(name)} was refused${reason ? `: ${cutToOneLine(reason, texts?.reason ?? reason, `refusal:${name}`)}` : ""}</div>`
      : "";
  const boxed = (said: string) => `<div data-problem="${esc(name)}">${said}</div>`;
  if (!failure) return boxed(refusal);
  const { asset, step, kind, ran, error, others } = failure;
  const made = { kind: "stage" as const, stage: step, state: "done" };
  const next = failedStepNext(asset, problem, { kind, stage: step, state: "failed", ran }, [made]);
  const said = cutToOneLine(error, texts?.error ?? error, `error:${name}`);
  return boxed(
    `<div class="problem">${commandName(asset)} ${commandName(step)}<br>${said}</div>${next}${others ? `<p class="note">${counted(others, "other failure", "other failures")} in this batch.</p>` : ""}${refusal}`,
  );
}

function failedPanel({ failed, refused, problemBatches, firstProblems }: Track): string {
  const kinds = Object.entries({ Failed: failed, Refused: refused }).filter(([, count]) => count > 0);
  if (!kinds.length) return "";
  const heading = kinds.map(([word, count]) => `${word} <span class="mono">${count}</span>`).join(" ");
  const label = kinds.map(([word]) => word).join(" and ");
  const more = problemBatches - firstProblems.length;
  return `<section class="panel" aria-label="${label}"><h3>${heading}</h3>${firstProblems.map(problemOf).join("")}${more > 0 ? `<a class="btn ghost" data-nav href="${ROUTE_PATH.runs}">See ${counted(more, "more batch", "more batches")} on Activity</a>` : ""}</section>`;
}

const REASONS_SHOWN = 3;

function blockedPanel({ paths, blocked }: Track): string {
  if (!blocked) return "";
  const reasons = paths
    .flatMap(({ steps }) => steps)
    .flatMap((step) => step.blocked.map((reason) => `<li>${commandName(step.name)}: ${esc(reason)}</li>`));
  const more = reasons.length - REASONS_SHOWN;
  const shown = [...reasons.slice(0, REASONS_SHOWN), ...(more > 0 ? [`<li>and ${more} more</li>`] : [])];
  return `<section class="panel" aria-label="Blocked"><h3>Blocked <span class="mono">${blocked}</span> ${blocked === 1 ? "asset" : "assets"}</h3><p class="note">They wait for a rerun or a fix before they move on.</p>${shown.length ? `<ul class="blocked-why">${shown.join("")}</ul>` : ""}<a class="btn ghost" data-nav href="${esc(routeHref("gallery", { state: "blocked" }))}">See them in Assets</a></section>`;
}

function restPanels(track: Track): string {
  const { finished } = track;
  return `<div class="pipeline-side">
    <section class="panel" aria-label="Finished"><h3>Finished</h3>${finished ? shelf(state.paths?.answers.finished.shown, finished) : `<p class="note">Nothing has finished yet.</p>`}</section>
    ${failedPanel(track)}${blockedPanel(track)}
  </div>`;
}

function leadLine({ running }: Track): string {
  const waiting = waitingForYou();
  return `${waiting} ${waiting === 1 ? "asset waits" : "assets wait"} for you. ${counted(running, "job is", "jobs are")} running.`;
}

const START_DOORS = ["pipeline.queue", "pipeline.run"];
const START_ROUTE = "/api/runs/start";
const ASSETS_NAMED = 8;

type PlannedStage = { stage: string; label: string; assets: string[]; where: string };
type RunPlan = {
  batches: number;
  jobs: number;
  stages: PlannedStage[];
  rental: {
    projected: number;
    spent: number;
    ceiling: number | null;
    waitSeconds: number;
    pricePerHour: number;
    limit: number | null;
  } | null;
  problems: string[];
  refused: string | null;
  onHold: { batch: string; jobs: number }[];
  by_name: RentedBatch[];
};
type RentedBatch = {
  batch: string;
  title: string;
  jobs: number;
  projected_cost: number | null;
  problem: string | null;
};

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function assetNames(assets: string[]): string {
  const named = assets.slice(0, ASSETS_NAMED).join(", ");
  return assets.length > ASSETS_NAMED ? `${named} and ${assets.length - ASSETS_NAMED} more` : named;
}

const plannedRow = (planned: PlannedStage) =>
  `<li data-run-stage="${esc(planned.stage)}"><b>${esc(planned.label)}</b> <span>${counted(planned.assets.length, "asset", "assets")}: ${esc(assetNames(planned.assets))}</span> <span class="note">${esc(planned.where)}</span></li>`;

function rentalLine(rental: NonNullable<RunPlan["rental"]>): string {
  const ceiling = rental.ceiling === null ? "no ceiling set" : `ceiling ${usd(rental.ceiling)}`;
  return `<p class="start-run-estimate">Renting: about ${usd(rental.projected)} estimated${rental.limit === null ? "" : `, limited to ${usd(rental.limit)}`}${rental.pricePerHour > 0 ? `, at up to ${usd(rental.pricePerHour)} per hour` : ""}. Spent so far ${usd(rental.spent)}, ${ceiling}.</p>
    <p class="start-run-wait">If no machine is free, the run waits for one for up to ${span(rental.waitSeconds)}. Waiting costs nothing, and you can stop it on the Activity page.</p>`;
}

const unreadPlan = (reason: string): RunPlan => ({
  batches: 0,
  jobs: 0,
  stages: [],
  rental: null,
  problems: [],
  refused: `the plan could not be read: ${reason}`,
  onHold: [],
  by_name: [],
});

const heldInDialog = ({ onHold }: RunPlan) =>
  onHold.length
    ? `<p>On hold, not part of this run:</p><ul class="start-run-held">${onHold.map(({ batch, jobs }) => `<li><span><b>${esc(batch)}</b> <span class="note">${counted(jobs, "job", "jobs")}</span></span><button type="button" class="btn" data-action="release-into-run" data-batch="${esc(batch)}" aria-label="Release: ${esc(batch)}">Release</button></li>`).join("")}</ul>`
    : "";

const rentedRow = ({ batch, title, jobs, projected_cost, problem }: RentedBatch) =>
  `<li><span><b>${esc(title)}</b> <span class="note">${counted(jobs, "job", "jobs")}, ${projected_cost === null ? "cost not known" : `about ${usd(projected_cost)}`}${problem ? `: ${esc(problem)}` : ""}</span></span><button type="button" class="btn" data-action="start-rented" data-batch="${esc(batch)}" aria-label="Start only: ${esc(title)}">Start only this</button></li>`;

const rentedInDialog = ({ by_name }: RunPlan) =>
  by_name.length
    ? `<p>These rent a machine, so each starts alone and is not part of this run:</p><ul class="start-run-rented">${by_name.map(rentedRow).join("")}</ul>`
    : "";

const startRunDialog = (plan: RunPlan, read: boolean) =>
  `<h3>Start a run</h3>
  <div class="start-run-plan">
    ${plan.stages.length ? `<p>Next:</p><ul class="start-run-stages">${plan.stages.map(plannedRow).join("")}</ul>` : ""}
    ${read ? `<p class="start-run-queue">${counted(plan.jobs, "job", "jobs")} of ${counted(plan.batches, "batch", "batches")} can start now.</p>` : ""}
    ${plan.rental ? rentalLine(plan.rental) : ""}
    ${plan.problems.map((problem) => `<p class="note start-run-problem">${esc(problem)}</p>`).join("")}
    ${rentedInDialog(plan)}
    ${heldInDialog(plan)}
    ${plan.refused ? `<p class="start-run-refusal" role="alert">Cannot start: ${esc(plan.refused)}.</p>` : ""}
  </div>
  <p><button type="button" class="copy-link" data-action="start-run-copy">Copy commands</button> to run it by hand.</p>`;

async function refusalOf(res: Response | undefined): Promise<string> {
  const data = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
  return data?.error ?? `refused: ${res?.status ?? "no answer"}`;
}

type RunChoice = { batch?: string };

async function readPlan(chosen: RunChoice): Promise<{ plan: RunPlan; read: boolean }> {
  const res = await controlled(`${BASE}${START_ROUTE}`, { body: { dry_run: true, ...chosen } }).catch(() => undefined);
  return res?.ok
    ? { plan: (await res.json()) as RunPlan, read: true }
    : { plan: unreadPlan(await refusalOf(res)), read: false };
}

async function startRun(asked: RunChoice = {}) {
  const first = await readPlan(asked);
  const [onlyRented, ...others] = first.plan.by_name;
  const chosen = first.plan.jobs === 0 && onlyRented && others.length === 0 ? { batch: onlyRented.batch } : asked;
  const { plan, read } = chosen === asked ? first : await readPlan(chosen);
  const form = await choose(startRunDialog(plan, read), "Start the run", {
    className: "start-run",
    confirmDisabled: plan.refused !== null,
  });
  if (!form) return;
  const res = await controlled(`${BASE}${START_ROUTE}`, { body: chosen }).catch(() => undefined);
  if (!res?.ok) return toast(`Run not started: ${await refusalOf(res)}`, "error");
  toast(`Run started: ${counted(plan.jobs, "job", "jobs")}`);
  if (route() !== "runs") navigate(`${BASE}/activity`);
  void load(true);
}

async function copyStartCommands(target: HTMLElement) {
  const loaded = await loadCapabilities().then(
    () => true,
    () => false,
  );
  if (!loaded) return toast("Could not load the commands: thurcast capabilities prints them", "error");
  const doors = doorsOf(START_DOORS, { project: projectInAddress(), fill: { FILE: "my-assets.json" } });
  const holder = target.closest("p");
  if (holder && !holder.closest("dialog")?.querySelector(".start-run-commands"))
    holder.insertAdjacentHTML(
      "afterend",
      `<p class="note">List the assets in a batch file, queue it, then start it by its name. With --all, every batch that rents nothing starts.</p><pre class="mono start-run-commands">${esc(doors.cli)}</pre>`,
    );
  if (!window.isSecureContext || !navigator.clipboard) return;
  const copied = await navigator.clipboard.writeText(doors.cli).then(
    () => true,
    () => false,
  );
  toast(copied ? "Commands copied" : "Could not copy the commands", copied ? undefined : "error");
}

const NEW_ASSET = `<button type="button" class="btn" data-action="new-asset">New asset</button>`;
const startRunButton = (tone = "approve") =>
  `<button type="button" class="btn ${tone} start-run" data-action="start-run">Start a run</button>`;

const placeIntro = (line: string, lead: string, tools = "") =>
  `<p class="place-crumb mono">${esc(state.summary?.project.name ?? "")} / ${esc(line)}</p>${head(tools)}<p class="place-lead">${esc(lead)}</p>`;

function inBatch(listed: { item: InboxItem; label: string }, batch: string | undefined) {
  const { item } = listed;
  const run =
    batch === undefined
      ? undefined
      : state.steps?.assets.find((a) => a.id === item.asset)?.runs.find((r) => r.batch === batch);
  if (item.batch === batch && run?.steps.some((s) => s.stage === item.stage && canBeReviewed(run.steps, s)))
    return listed;
  const gate = run?.steps.find((s) => canBeReviewed(run.steps, s));
  if (!run || !gate || (gate.stage === item.stage && run.batch === item.batch)) return listed;
  return {
    item: { ...item, batch: run.batch, stage: gate.stage, round: gate.round ?? run.round, decidesToo: gate.decidesToo },
    label: state.inbox?.labels[gate.stage] ?? gate.label,
  };
}

const RUNNER_AWAY = "The runner is not reachable, so nothing can be decided now.";
const approveWithoutRunner = `<div class="rv-dock"><div class="rv-decide"><button type="button" class="btn approve main-action" data-action="step-approve" disabled aria-describedby="runner-away">${icon("approve", "sm")} Approve</button></div><p class="note" id="runner-away">${RUNNER_AWAY}</p></div>`;

function inboxDetail(item: InboxItem, label: string): string {
  const top = `<p class="mono inbox-gate">${esc(label)} · round ${esc(item.round)}</p><h2>${esc(item.asset)}</h2>`;
  const sources = sourcesPanel(item);
  if (item.stage === IMAGE_REVIEW_STAGE)
    return `${top}${sources}<p>Its drawn views wait for your approval or a comment.</p><div class="rv-dock"><div class="rv-decide"><button type="button" class="btn approve" data-action="inbox-approve-images">${icon("approve", "sm")} Approve</button><button type="button" class="btn reject" data-action="inbox-redo-images">${icon("comment", "sm")} Ask for a redo</button></div></div>`;
  const run = state.steps?.assets.find((a) => a.id === item.asset)?.runs.find((r) => r.batch === item.batch);
  const step = run?.steps.find((s) => s.kind === "gate" && s.stage === item.stage && canBeReviewed(run.steps, s));
  if (!run || !step)
    return `${top}${sources}${state.steps?.runner === false ? approveWithoutRunner : waitingFor("review", "Loading…")}`;
  const next = run.steps.find((s) => s.kind === "stage" && s.stage !== item.stage && s.state !== "done");
  const node = next && state.workflow?.nodes.find((n) => n.stage === next.stage);
  const nextText = `<div class="inbox-next-text"><b>${next ? `Then: ${esc(next.label)}` : "Then: this run is done"}</b>${node?.estimate ? `<span class="mono note" data-estimate>${esc(estimateText(node.estimate))}</span>` : `<span class="note">Nothing else runs after this decision.</span>`}</div>`;
  const actions = stepActions(
    item.asset,
    run,
    step,
    (note, buttons) => `<div class="rv-dock">${note}<div class="rv-decide">${buttons}</div></div>`,
  );
  const doors = doorsOf(item.stage === PREVIEW_STAGE ? ["review.inbox", "review.pick"] : ["review.stage"], {
    project: state.summary?.project.id,
    fill: { ASSET: item.asset, ROUND: item.round, STAGE: item.stage },
  });
  return `${top}${sources}<div class="inbox-next">${nextText}</div>${actions || approveWithoutRunner}${doorsPanel(doors, "The same decision for an agent")}`;
}

const qaBacklog = (review: { waitingQa: unknown[]; openFindings: unknown[] }) =>
  review.waitingQa.length || review.openFindings.length
    ? `Nothing waits for you here, while ${review.waitingQa.length} ${review.waitingQa.length === 1 ? "asset waits" : "assets wait"} for QA and ${review.openFindings.length} ${review.openFindings.length === 1 ? "has" : "have"} open findings.`
    : undefined;

const caughtUp = (sentence = "Nothing waits for you: a decision lands here when an asset reaches a gate.") =>
  emptyState("approved", "All caught up", sentence, {
    label: "Watch the pipeline",
    href: ROUTE_PATH.workflow,
  });

const IMAGE_REVIEW_STAGE = "image review";

type Picture = { view: string; url: string; path: string; sha: string };
type Source = "earlier" | "subject";
type Listed = { item: InboxItem; label: string };

function outputsToDecide(item: InboxItem): StepFile[] {
  const run = state.steps?.assets.find((a) => a.id === item.asset)?.runs.find((r) => r.batch === item.batch);
  return run?.steps.find((s) => s.kind === "stage" && s.stage === item.stage)?.outputs ?? [];
}

const shasOfViews = ({ views }: ReviewItem) => Object.values(views).map(({ sha }) => seenSha(sha));

function shasToDecide(item: InboxItem): string[] {
  if (item.stage !== IMAGE_REVIEW_STAGE) return outputsToDecide(item).map(({ sha256 }) => seenSha(sha256));
  const drawn = viewsToDecide(item);
  return drawn ? shasOfViews(drawn) : [];
}

const shasOfRound = ({ asset, round, stage }: DecidedImage) =>
  (state.steps?.assets.find(({ id }) => id === asset)?.runs ?? [])
    .flatMap(({ steps }) => steps)
    .filter((step) => step.kind === "stage" && step.stage === stage && step.round === round)
    .slice(-1)
    .flatMap(({ outputs }) => outputs.map(({ sha256 }) => seenSha(sha256)));

const viewsToDecide = (item: InboxItem) =>
  [...(state.review?.toReview ?? []), ...(state.review?.rigPose ?? [])].find(
    (i) => i.asset === item.asset && i.round === item.round,
  );

const modelToDecide = (item: InboxItem) => outputsToDecide(item).findLast(isShownModel);

const turntableSlot = (url: string, asset: string, className: string, version?: number, says = `${asset}, 3D model`) =>
  `<div class="${className}" data-turntable data-model="${esc(url)}" data-label="${esc(asset)}, 3D model" data-says="${esc(says)}"${version === undefined ? "" : ` data-version="${version}"`}></div>`;

function inboxPictures(item: InboxItem): Picture[] {
  if (item.stage === IMAGE_REVIEW_STAGE) {
    return Object.entries(viewsToDecide(item)?.views ?? {}).map(([view, { path, sha }]) => ({
      view,
      url: versioned(img(path), sha),
      path,
      sha,
    }));
  }
  return outputsToDecide(item)
    .filter((file) => file.media === "image" && file.url)
    .map((file) => ({
      view: file.name.replace(/\.[^.]+$/, ""),
      url: versioned(file.url, file.sha256),
      path: file.path,
      sha: file.sha256,
    }));
}

function namedByAddress(items: Listed[], leftOut: Listed[]): Listed[] {
  const [asset, batch, stage] = ["asset", "batch", "stage"].map((key) => filters().get(key));
  const own = items.filter(({ item }) => item.asset === asset);
  const inItsBatch = own.filter(({ item }) => item.batch === batch);
  const exact = inItsBatch.filter(({ item }) => item.stage === stage);
  if (exact.length) return exact;
  const replaced = leftOut.filter(
    ({ item }) => item.asset === asset && item.batch === batch && (stage === null || item.stage === stage),
  );
  if (stage !== null && replaced.length) return replaced;
  if (inItsBatch.length) return inItsBatch;
  return replaced.length ? replaced : own;
}

const itemsOfAsked = () =>
  namedByAddress(
    (state.inbox?.groups ?? []).flatMap(({ label, items }) => items.map((item) => ({ item, label }))),
    (state.inbox?.replaced ?? []).map(listedReplaced),
  );

type ReviewFilter = { type?: ResultType; step?: string };

function reviewFilter(): ReviewFilter {
  const params = filters();
  const own = itemsOfAsked();
  const asked = askedType(params);
  const type = own.length && !own.some(({ item }) => item.type === asked) ? undefined : asked;
  const step = params.get("list");
  if (step === null) return { type };
  const groupIn = (images: ImageOfStep[]) => {
    const isShown = (each: ResultType) =>
      (type === undefined || each === type) &&
      (!own.length || own.some(({ item, label }) => label === step && item.type === each));
    return RESULT_TYPES.find((each) => isShown(each) && images.some((i) => i.label === step && i.type === each));
  };
  const found =
    groupIn(imagesIn(shownList())) ?? (params.has("show") ? groupIn(REVIEW_LISTS.flatMap(imagesIn)) : undefined);
  return found ? { type: found, step } : { type };
}

const reviewType = () => reviewFilter().type;
const reviewStep = () => reviewFilter().step;

function inboxGroups(): InboxGroup[] {
  const { type, step } = reviewFilter();
  const ofType = (image: { type: ResultType }) => !type || image.type === type;
  return (state.inbox?.groups ?? [])
    .filter(({ label }) => step === undefined || label === step)
    .map((group) => ({
      ...group,
      items: group.items.filter(ofType),
      decided: group.decided.filter(ofType),
      failed: group.failed.filter(ofType),
    }));
}

type ImageOfStep = { type: ResultType; label: string };

const imagesIn = (list: ReviewList): ImageOfStep[] =>
  list === "waiting"
    ? everythingThatWaits().map(({ item, label }) => ({ type: item.type, label }))
    : (state.inbox?.groups ?? []).flatMap((group) => group[list].map(({ type }) => ({ type, label: group.label })));

function reviewTypes(images: { type: ResultType }[]): string {
  const shown = reviewType();
  const counts = countTypes(images.map(({ type }) => type));
  return shown || (counts["2d"] && counts["3d"]) ? typeSwitch(shown, counts) : "";
}

const decisionOf = ({ asset, type }: Pick<InboxItem, "asset" | "type">) => `${asset}|${type}`;

function everythingThatWaits(): Listed[] {
  const decided = new Set(
    [...state.writing, ...(state.held ? [state.held] : [])].flatMap(({ images }) =>
      images.filter(({ item }) => item.why === undefined).map(({ item }) => decisionOf(item)),
    ),
  );
  const waits = ({ asset, type, round }: InboxItem) =>
    !decided.has(decisionOf({ asset, type })) &&
    !(state.pending?.asset === asset && state.pending.round === round) &&
    !onItsWay.has(`${asset}|${round}`);
  const listed = (state.inbox?.groups ?? []).flatMap(({ label, items }) =>
    items.filter(waits).map((item) => ({ item, label })),
  );
  return RESULT_TYPES.flatMap((type) => listed.filter(({ item }) => item.type === type));
}

function waitingItems(): Listed[] {
  const { type, step } = reviewFilter();
  return everythingThatWaits().filter(
    ({ item, label }) => (!type || item.type === type) && (step === undefined || label === step),
  );
}

function everythingLeftOut(): (InboxItem & ReplacedImage)[] {
  const deciding = new Set(
    [...state.writing, ...(state.held ? [state.held] : [])].flatMap(({ images }) =>
      images.map(({ item }) => tileKey(item)),
    ),
  );
  return (state.inbox?.replaced ?? []).filter(
    (item) => !deciding.has(tileKey(item)) && !onItsWay.has(`${item.asset}|${item.round}`),
  );
}

function replacedItems(): (InboxItem & ReplacedImage)[] {
  const type = reviewType();
  return everythingLeftOut().filter((item) => !type || item.type === type);
}

const listedReplaced = (item: InboxItem): Listed => ({
  item,
  label: state.inbox?.labels[item.stage] ?? item.stage,
});

function stillShown(items: Listed[]): Listed | undefined {
  const params = filters();
  const [asset, batch, stage] = ["asset", "batch", "stage"].map((key) => params.get(key));
  const step = reviewStep();
  return [...items, ...replacedItems().map(listedReplaced)].find(
    ({ item, label }) =>
      tileKey(item) === state.inboxAt &&
      (asset === null || asset === item.asset) &&
      (batch === null || batch === item.batch) &&
      (stage === null || stage === item.stage) &&
      (asset !== null || step === undefined || step === label),
  );
}

function listedInInbox(): Listed | undefined {
  const items = waitingItems();
  const shown = stillShown(items);
  if (shown) return shown;
  if (filters().has("asset")) return namedByAddress(items, replacedItems().map(listedReplaced))[0];
  return items[0];
}

const tileKey = ({ asset, round, stage }: Pick<InboxItem, "asset" | "round" | "stage">) => `${asset}|${round}|${stage}`;

const shownList = (): ReviewList => REVIEW_LISTS.find((list) => list === filters().get("show")) ?? "waiting";

const EVERYTHING = "All";

function reviewScope(): string {
  const { type, step } = reviewFilter();
  return step ?? (type ? TYPE_LABEL[type] : EVERYTHING);
}

function reviewCounts(): ReviewCounts {
  const groups = inboxGroups();
  const count = (list: "decided" | "failed") => groups.reduce((sum, group) => sum + group[list].length, 0);
  return { waiting: waitingItems().length, decided: count("decided"), failed: count("failed") };
}

const waitingInList = (): InboxItem[] => waitingItems().map(({ item }) => item);

type ReviewMode = "one" | "grid";
const REVIEW_MODE_KEY = `review-mode:${PROJECT_ID}`;
const IN_GAME_SIZE_KEY = `review-in-game-size:${PROJECT_ID}`;
const DEFAULT_IN_GAME_SIZE = 64;
const GRID_DEFAULT_MAX_PX = 512;
const defaultModes = new Map<string, ReviewMode>();

const inGameSize = () =>
  IN_GAME_SIZES.find((size) => String(size) === localStorage.getItem(IN_GAME_SIZE_KEY)) ?? DEFAULT_IN_GAME_SIZE;

const modeScope = ({ type, step }: ReviewFilter) => JSON.stringify([type ?? null, step ?? null]);

function defaultMode(queue: InboxItem[]): ReviewMode {
  const scope = modeScope(reviewFilter());
  const known = defaultModes.get(scope);
  if (known) return known;
  const isSmall = ({ width, height }: InboxItem) =>
    width !== null && height !== null && Math.max(width, height) <= GRID_DEFAULT_MAX_PX;
  const mode = queue.every(isSmall) ? "grid" : "one";
  defaultModes.set(scope, mode);
  return mode;
}

function reviewMode(queue: InboxItem[]): ReviewMode {
  if (filters().has("asset")) return "one";
  const kept = localStorage.getItem(REVIEW_MODE_KEY);
  return kept === "one" || kept === "grid" ? kept : defaultMode(queue);
}

function needsOneByOne(runs: Map<string, Run[]>, item: InboxItem): boolean {
  if (item.stage === IMAGE_REVIEW_STAGE) return false;
  const run = runs.get(item.asset)?.find((r) => r.batch === item.batch);
  const step = run?.steps.find((s) => s.kind === "gate" && s.stage === item.stage && awaitsReview(run.steps, s));
  if (!run || !step) return false;
  const made = run.steps.find((s) => s.kind === "stage" && s.stage === item.stage);
  if (!made?.outputs.some((file) => file.media === "image" && file.url)) return true;
  const decidedElsewhere = Boolean(state.steps?.live) && step.gate === "owner";
  const picksADesign =
    step.stage === PREVIEW_STAGE && step.gate === "owner" && designRoundsOf(item.asset, run, step).length > 0;
  return decidedElsewhere || picksADesign || step.stage === WINNER_STAGE || seedsToKeep(run, step).length > 0;
}

function canShowGrid(queue: InboxItem[]): boolean {
  const runs = new Map(state.steps?.assets.map((asset) => [asset.id, asset.runs]));
  return !queue.some((item) => needsOneByOne(runs, item));
}

const modeSwitch = (mode: ReviewMode) =>
  `<div class="segmented rv-mode" role="group" aria-label="View">${(
    [
      ["one", "One by one"],
      ["grid", "Grid"],
    ] as const
  )
    .map(
      ([id, label]) =>
        `<button type="button" data-action="review-mode" data-mode="${id}" aria-pressed="${id === mode}">${label}</button>`,
    )
    .join("")}</div>`;

const sizeSwitch = () =>
  `<div class="rv-sizes"><span class="note" id="rv-sizes-label">In-game size</span><div class="segmented" role="group" aria-labelledby="rv-sizes-label">${IN_GAME_SIZES.map(
    (size) =>
      `<button type="button" data-action="review-size" data-size="${size}" aria-pressed="${size === inGameSize()}">${size} px</button>`,
  ).join("")}</div></div>`;

const GRID_KEYS = `<p class="rv-keys note">Click to select · <kbd>Shift</kbd> click for a range · <kbd>Enter</kbd> opens one · <kbd>A</kbd> approve · <kbd>R</kbd> ask for a redo · <kbd>Z</kbd> undo · <kbd>Esc</kbd> clear · <kbd>G</kbd> one by one</p>`;

function previewToDecide(item: InboxItem): ModelPreview | undefined {
  const { preview } = item;
  if (!preview?.address) return preview;
  return { ...preview, address: withVersion(preview.address, shasToDecide(item).join(".")) };
}

function tilePicture(item: InboxItem): TilePicture | undefined {
  const preview = previewToDecide(item);
  if (preview) {
    const { address, shows, says } = preview;
    const sizes = address ? { large: address.replace("w=160", "w=320"), inGame: address } : null;
    return { sizes, shows, says };
  }
  const picture = inboxPictures(item)[0];
  if (!picture) return undefined;
  const hasThumbnail = picture.path.endsWith(".png");
  const at = (width: 160 | 320) => (hasThumbnail ? versioned(small(picture.path, width), picture.sha) : picture.url);
  return { sizes: { large: at(320), inGame: at(160) } };
}

function showGrid(kept: { focus: HTMLElement | undefined; scroll: number }) {
  const slot = regions.main.querySelector<HTMLElement>("[data-grid]");
  if (!slot) return;
  const queue = waitingInList();
  const items = new Map(queue.map((item) => [tileKey(item), item]));
  for (const [key, seen] of state.gridSelected) {
    const item = items.get(key);
    if (!item || seen.join() !== shasToDecide(item).join()) state.gridSelected.delete(key);
  }
  const pictureOf = (key: string) => {
    const item = items.get(key) as InboxItem;
    const picture = tilePicture(item);
    return item.decidesToo ? { sizes: null, ...picture, decidesToo: tooOnATile(item.decidesToo) } : picture;
  };
  dockGrid(
    slot,
    queue.map((item) => ({ key: tileKey(item), asset: item.asset, when: clock(item.at ?? undefined) })),
    state.gridSelected,
    pictureOf,
    kept,
  );
  patch(gridBar, gridBarHtml(queue));
}

function tooInTheGrid(queue: InboxItem[]): string {
  const too = queue
    .filter((item) => state.gridSelected.has(tileKey(item)))
    .flatMap(({ decidesToo = [] }) => decidesToo);
  return too.length ? `<p class="decides-too">${esc(tooInTotal(too))}</p>` : "";
}

function gridBarHtml(queue: InboxItem[]): string {
  const n = state.gridSelected.size;
  const runnerAway = state.steps?.runner === false && queue.some((item) => item.stage !== IMAGE_REVIEW_STAGE);
  const off = n === 0 || runnerAway ? "disabled" : "";
  const note =
    state.gridNote === undefined
      ? ""
      : `<textarea id="grid-note" rows="2" aria-label="What to change on the selected images" placeholder="What to change, for a redo">${esc(state.gridNote)}</textarea>`;
  return `<div class="rv-bar-select"><b class="rv-picked" role="status">${n} selected</b><button type="button" class="btn ghost" data-action="grid-all">Select all ${queue.length}</button>${n ? `<button type="button" class="btn ghost" data-action="grid-clear">Clear</button>` : ""}</div>${note}${tooInTheGrid(queue)}
    <div class="rv-bar-decide"><button type="button" class="btn approve main-action" data-action="grid-approve" ${off}>${icon("approve", "sm")} Approve${n ? ` ${n}` : ""}</button><button type="button" class="btn reject" data-action="grid-redo" ${off}>${icon("comment", "sm")} Ask for a redo${n ? ` of ${n}` : ""}</button></div>
    ${runnerAway ? `<p class="note rv-bar-why">${RUNNER_AWAY}</p>` : ""}`;
}

function stepFilter(list: ReviewList): string {
  const images = imagesIn(list);
  const [only, ...others] = new Set(images.map((image) => image.type));
  const { type = others.length ? undefined : only, step: shown } = reviewFilter();
  if (!type) return "";
  const counts = new Map<string, number>();
  for (const image of images) if (image.type === type) counts.set(image.label, (counts.get(image.label) ?? 0) + 1);
  if (counts.size < 2 && shown === undefined) return "";
  if (shown !== undefined && !counts.has(shown)) counts.set(shown, 0);
  return `<div class="rv-gates" role="group" aria-label="Steps">${[...counts]
    .map(
      ([label, count]) =>
        `<button type="button" data-gate-tab data-action="review-list" data-list="${esc(label)}" aria-pressed="${label === shown}">${esc(label)} <em>${count}</em></button>`,
    )
    .join("")}</div>`;
}

function reviewHead(list: ReviewList, tools = ""): string {
  const counts = reviewCounts();
  return `${head(`${countsLine(reviewScope(), counts)}${stepFilter(list)}${tools}${progressBar(counts)}`)}<div class="rv-switches">${reviewTypes(imagesIn(list))}${listSwitch(list, counts)}</div>`;
}

const rowPicture = (path: string | null, preview?: ModelPreview) =>
  preview
    ? modelPicture(preview, icon("prop"))
    : path
      ? `<img loading="lazy" src="${esc(path.endsWith(".png") ? small(path, 160) : img(path))}" alt="">`
      : icon("review");

function decidedActions(image: DecidedImage, key: string): string {
  if (image.decision === "redo") return "";
  if (!state.steps?.runner || image.stage === IMAGE_REVIEW_STAGE)
    return `<a class="btn ghost" data-nav href="${esc(routeHref("all", { asset: image.asset }))}">Open its image review</a>`;
  const cancel =
    state.redoOf === key ? `<button type="button" class="btn ghost" data-action="decided-cancel">Cancel</button>` : "";
  return `${cancel}<button type="button" class="btn reject" data-action="decided-redo" data-key="${esc(key)}" aria-label="Ask for a redo of ${esc(image.stage)} of ${esc(image.asset)}">${icon("comment", "sm")} Ask for a redo</button>`;
}

function decidedList(images: DecidedImage[]): string[] {
  return images.map((image) => {
    const key = tileKey(image);
    const asks = state.redoOf === key && image.decision !== "redo";
    return decidedRow(image, {
      picture: rowPicture(image.picture, image.preview),
      when: clock(image.at),
      actions: decidedActions(image, key),
      note: `${asks ? redoNote(key, image, state.stepNotes[key] ?? "") : ""}${unansweredNote(key)}`,
    });
  });
}

function jobsThatFailed(batch: BatchStanding): BatchStanding {
  const failed = batch.stages.failed - (batch.failedCheck?.count ?? 0);
  return { ...batch, stages: { ...batch.stages, failed }, failedCheck: undefined };
}

function failedNext(image: FailedImage): { batch: string; next: string } {
  if (image.check)
    return {
      batch: `<p class="note">A new run does not repeat it: change its settings on the page of the asset and queue it again.</p>`,
      next: `<a class="btn" data-nav href="${esc(routeHref("gallery", { asset: image.asset }))}">Open ${esc(image.asset)}</a>`,
    };
  const batch = state.steps?.batches?.find(({ name }) => name === image.batch);
  const wait = state.steps?.waits?.find((each) => each.batch === image.batch && each.ended === undefined);
  const activity = `<a class="btn ghost" data-nav href="${esc(routeHref("runs", { run: `${image.asset}|${image.batch}` }))}">Open in Activity</a>`;
  return {
    batch: batch ? batchText(jobsThatFailed(batch), wait) : "",
    next: batch ? `${nextForBatch(batch)}${batch.step ? "" : activity}` : activity,
  };
}

function failedList(images: FailedImage[]): string[] {
  return images.map((image) => {
    const run = state.steps?.assets.find(({ id }) => id === image.asset)?.runs.find((r) => r.batch === image.batch);
    const made = run?.steps.find((step) => step.kind === "stage" && step.stage === image.stage);
    const picture = made?.outputs.find(({ media }) => media === "image")?.path ?? null;
    return failedRow(image, { picture: rowPicture(picture, image.preview), ...failedNext(image) });
  });
}

const settledLinks = (asset: string | null): string =>
  listsHolding(state.inbox?.groups ?? [], asset)
    .map(({ label, list }) => {
      const images = (state.inbox?.groups ?? []).flatMap((group): { asset: string; type: ResultType }[] =>
        group.label === label ? group[list] : [],
      );
      const type = images.find((image) => image.asset === asset)?.type;
      const href = routeHref("inbox", { list: label, show: list, ...(type ? { type } : {}) });
      return `<a class="btn" data-nav href="${esc(href)}">Show it in ${esc(label)}, ${list === "decided" ? "Decided" : "Failed"}</a>`;
    })
    .join("");

function settledList(list: "decided" | "failed"): string {
  const groups = inboxGroups();
  const rows =
    list === "decided"
      ? decidedList(groups.flatMap(({ decided }) => decided).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)))
      : failedList(groups.flatMap(({ failed }) => failed));
  const name = list === "decided" ? "Decided images" : "Failed images";
  return rows.length ? listRows(name, rows) : nothingIn(list, reviewScope());
}

const thumbnailOf = (path: string) => (path.endsWith(".png") ? small(path, 160) : fileUrl(path));

const shownPicture = (pictures: Picture[]): Picture | undefined =>
  pictures[Math.min(state.inboxView, Math.max(pictures.length - 1, 0))];

function sourcePath({ earlier, subject }: InboxItem, source: Source, shown: Picture | undefined): string | undefined {
  if (source === "subject") return subject && "picture" in subject ? subject.picture : undefined;
  const isSameView = (path: string) => path.split("/").at(-1) === shown?.path.split("/").at(-1);
  return earlier?.pictures.find(isSameView) ?? earlier?.pictures[0];
}

const comparedWith = (item: InboxItem): Source | undefined =>
  state.compared?.item === tileKey(item) ? state.compared.source : undefined;

function sourcesPanel(item: InboxItem): string {
  const { earlier, subject } = item;
  if (!earlier && !subject) return "";
  const shown = shownPicture(inboxPictures(item));
  const thumbnail = (source: Source, label: string) => {
    const path = sourcePath(item, source, shown);
    return path
      ? `<button type="button" class="rv-source" data-action="compare" data-compare="${source}" aria-pressed="${comparedWith(item) === source}"><img loading="lazy" draggable="false" src="${esc(thumbnailOf(path))}" alt=""><span>${esc(label)}</span></button>`
      : "";
  };
  const thumbnails = [
    ...(earlier ? [thumbnail("earlier", `Round ${earlier.round}`)] : []),
    thumbnail("subject", "Subject"),
  ].join("");
  const asked = earlier
    ? `<div class="rv-earlier"><p><b>Round ${esc(item.round)} asked:</b> ${esc(earlier.note)}</p></div>`
    : "";
  const described =
    subject && "text" in subject ? `<p class="rv-subject"><b>Subject</b> <span>${esc(subject.text)}</span></p>` : "";
  return `<div class="rv-sources">${asked}${thumbnails ? `<div class="rv-source-row">${thumbnails}</div>` : ""}${described}</div>`;
}

function stagePicture(item: InboxItem, pictures: Picture[]): string {
  const shown = shownPicture(pictures);
  const source = comparedWith(item);
  const other = source && sourcePath(item, source, shown);
  if (!shown && !other) return icon("review");
  const label = other
    ? `${source === "earlier" ? `Earlier round ${item.earlier?.round}` : "Subject"}, not the image to decide`
    : [shown?.view, `round ${item.round}`, ...(item.at ? [clock(item.at)] : [])].join(" · ");
  lightboxGroups.inbox = other
    ? [{ src: fileUrl(other), label: `${item.asset} · ${label}` }]
    : pictures.map(({ url, view }) => ({ src: url, label: `${item.asset} · round ${item.round} · ${view}` }));
  const index = other || !shown ? 0 : pictures.indexOf(shown);
  return `<button type="button" class="rv-zoom" data-keep="stage" data-lightbox="inbox" data-index="${index}" aria-label="Show it at full size"><img draggable="false" src="${esc(other ? fileUrl(other) : shown?.url)}" alt="${esc(`${item.asset} ${other ? label : shown?.view}`)}"></button><span class="tag mono${other ? " rv-comparing" : ""}">${esc(label)}</span>`;
}

function inboxStage(item: InboxItem, pictures: Picture[]): string {
  const model = state.inboxStill ? undefined : modelToDecide(item);
  const shown = model ? undefined : shownPicture(pictures);
  const others = pictures
    .map((p, i) =>
      p === shown
        ? ""
        : `<button type="button" data-action="inbox-view" data-index="${i}" aria-label="Show the ${esc(p.view)} view"><img src="${esc(p.url)}" alt=""><span class="tag mono">${esc(p.view)}</span></button>`,
    )
    .join("");
  const dots =
    pictures.length > (model ? 0 : 1)
      ? `<div class="rv-dots" role="group" aria-label="Views">${pictures.map((p, i) => `<button type="button" data-action="inbox-view" data-index="${i}" aria-label="${esc(p.view)}" aria-pressed="${p === shown}"></button>`).join("")}</div>`
      : "";
  const modelButton =
    !model && modelToDecide(item)
      ? `<button type="button" class="btn rv-model" data-action="inbox-model">${icon("prop", "sm")} Turn the 3D model</button>`
      : "";
  if (model)
    return `<div class="rv-stage rv-turns">${turntableSlot(versioned(model.url, model.sha256), item.asset, "rv-turntable")}<div class="rv-shown">${comparedWith(item) ? stagePicture(item, pictures) : ""}</div></div>
    ${others ? `<div class="rv-others">${others}</div>` : ""}${dots}`;
  return `<div class="rv-stage" data-swipe="inbox"><div class="rv-shown">${stagePicture(item, pictures)}</div>${modelButton}</div>
    ${others ? `<div class="rv-others">${others}</div>` : ""}${dots}`;
}

function compareWith(source: Source | undefined) {
  const item = listedInInbox()?.item;
  const frame = regions.main.querySelector<HTMLElement>(".rv-shown");
  if (!item || !frame) return;
  state.compared = source && { item: tileKey(item), source };
  const showsModelAlone = !source && frame.closest(".rv-turns");
  frame.innerHTML = showsModelAlone ? "" : stagePicture(item, inboxPictures(item));
  for (const thumbnail of regions.main.querySelectorAll<HTMLElement>("[data-compare]"))
    thumbnail.setAttribute("aria-pressed", String(thumbnail.dataset.compare === source));
  painted.delete(regions.main);
}

function playStamp() {
  const stage = regions.main.querySelector(".rv-stage");
  if (!stage || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const { left, top, width, height } = stage.getBoundingClientRect();
  const stamp = document.createElement("span");
  stamp.className = "rv-stamp";
  stamp.setAttribute("aria-hidden", "true");
  Object.assign(stamp.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  stamp.append(Object.assign(document.createElement("span"), { textContent: "Approved" }));
  stamp.addEventListener("animationend", () => stamp.remove());
  document.body.append(stamp);
}

function inboxFilm(listed: Listed, queue: InboxItem[]): string {
  return `<div class="rv-film" data-keep-scroll="film" data-gate-stage="${esc(listed.item.stage)}">${queue
    .map((item) => {
      const [picture] = inboxPictures(item);
      const preview = previewToDecide(item);
      const says = preview?.says ? `: ${preview.says}` : "";
      const inside = preview
        ? `${modelPicture(preview, icon("prop"))}${preview.shows === "picture" ? `<span class="film-says" aria-hidden="true">picture</span>` : ""}`
        : picture
          ? `<img loading="lazy" src="${esc(versioned(thumbnailOf(picture.path), picture.sha))}" alt="">`
          : icon("review");
      return `<button type="button" class="inbox-item" data-keep="film:${esc(tileKey(item))}" data-action="inbox-pick" data-asset="${esc(item.asset)}" data-key="${esc(tileKey(item))}" aria-pressed="${item === listed.item}" aria-label="${esc(`${item.asset}${says}`)}">${inside}</button>`;
    })
    .join("")}</div>${ONE_BY_ONE_KEYS}`;
}

const ONE_BY_ONE_KEYS = `<p class="rv-keys note"><kbd>←</kbd> <kbd>→</kbd> to move · hold <kbd>C</kbd> to compare · <kbd>Space</kbd> full size · <kbd>A</kbd> approve · <kbd>R</kbd> ask for a redo · <kbd>Z</kbd> undo · <kbd>G</kbd> grid</p>`;

function keepCurrentInFilm() {
  const current = regions.main.querySelector<HTMLElement>('.rv-film .inbox-item[aria-pressed="true"]');
  const film = current?.parentElement;
  if (current && film && state.filmAt !== current.dataset.asset)
    film.scrollLeft = current.offsetLeft - film.offsetLeft - (film.clientWidth - current.offsetWidth) / 2;
  state.filmAt = current?.dataset.asset;
}

const sizeText = ({ type, width, height }: InboxItem) =>
  type === "2d" && width && height ? ` · ${width} × ${height} px` : "";

const REPLACED_LIST = "replaced";
const MISSING_LIST = "missing";
const typeAsked = (): { type?: ResultType } => {
  const type = reviewType();
  return type ? { type } : {};
};
const isMissing = ({ missing }: ReplacedImage) => missing !== undefined;
const leftOutHref = (show: string) => routeHref("inbox", { show, ...typeAsked() });

function leftOut(): string {
  const items = replacedItems();
  const missing = items.filter(isMissing).length;
  return `${missingLine(missing, leftOutHref(MISSING_LIST))}${leftOutLine(items.length - missing, leftOutHref(REPLACED_LIST))}`;
}

function replacedList(isOfMissing: boolean): string {
  const isListed = (item: ReplacedImage) => isMissing(item) === isOfMissing;
  const rows = replacedItems()
    .filter(isListed)
    .map((item) =>
      replacedRow(item, {
        picture: rowPicture(inboxPictures(item)[0]?.path ?? null, item.preview),
        when: clock(item.at ?? undefined),
        open: routeHref("inbox", { asset: item.asset, batch: item.batch, stage: item.stage }),
      }),
    );
  const back = `<a class="btn ghost" data-nav href="${esc(routeHref("inbox", typeAsked()))}">${icon("back")} Back to the queue</a>`;
  const says = isOfMissing
    ? `${rows.length} without ${rows.length === 1 ? "its file" : "their files"}. Bring the file back and it asks again, or open it and ask for a redo.`
    : `${rows.length} ${rows.length === 1 ? "result" : "results"} left out, newest first. None is approved or rejected.`;
  const label = isOfMissing ? "Results without a file" : "Results left out";
  return `${head(`<p class="rv-counts">${says}</p>`)}<div class="rv-switches">${reviewTypes(everythingLeftOut().filter(isListed))}${back}</div>${rows.length ? listRows(label, rows) : ""}`;
}

function inboxView(): string {
  if (!state.inbox) return `${head()}${waitingFor("review", "Loading the inbox…")}`;
  const list = shownList();
  const show = filters().get("show");
  if (show === REPLACED_LIST || show === MISSING_LIST) return replacedList(show === MISSING_LIST);
  if (!state.inbox.groups.length && !listedInInbox()) return `${head()}${leftOut()}${caughtUp()}`;
  if (list !== "waiting") return `${reviewHead(list)}${settledList(list)}`;
  if (!listedInInbox() && !waitingItems().length)
    return `${reviewHead(list)}${leftOut()}${reviewType() || reviewStep() !== undefined ? nothingIn(list, reviewScope()) : caughtUp()}`;
  const asked = filters().get("asset");
  const listed = listedInInbox();
  const picked = listed && inBatch(listed, filters().get("batch") ?? undefined);
  if (!listed || !picked)
    return `${head()}<section class="inbox-missing panel" aria-label="Decision"><p>${esc(asked ?? "")} waits on no one here: it was decided.</p>${settledLinks(asked)}<a class="btn" data-nav href="${ROUTE_PATH.inbox}">Show what waits</a></section>`;
  state.inboxAt = tileKey(listed.item);
  const queue = waitingInList();
  const offersGrid = canShowGrid(queue);
  const mode = offersGrid ? reviewMode(queue) : "one";
  const top = `${reviewHead(list, offersGrid ? modeSwitch(mode) : "")}${leftOut()}`;
  if (mode === "grid" && isReplacedImage(listed.item)) {
    state.inboxAt = undefined;
    return inboxView();
  }
  if (mode === "grid")
    return state.steps
      ? `${top}<div class="rv-grid-tools">${sizeSwitch()}${GRID_KEYS}</div><div data-grid style="--in-game: ${inGameSize()}px"></div>`
      : `${top}${waitingFor("review", "Loading the images…")}`;
  const pictures = inboxPictures(picked.item);
  return `${top}<div class="rv">
    ${inboxStage(picked.item, pictures)}
    <section class="inbox-detail" aria-label="Decision" data-batch="${esc(picked.item.batch)}">${placeInQueue(listed.item, queue)}${inboxDetail(picked.item, picked.label)}</section>
  </div>${inboxFilm(listed, queue)}`;
}

function placeInQueue(item: InboxItem, queue: InboxItem[]): string {
  if (isReplacedImage(item)) return replacedNote(item);
  return `<p class="note rv-count">${queue.indexOf(item) + 1} of ${queue.length}${sizeText(item)}</p>`;
}

const isReplacedImage = (item: InboxItem): item is InboxItem & ReplacedImage => item.why !== undefined;

function whatIsShown({ paths }: Track, assets: number): string {
  const lengths = paths.flatMap(({ steps }) => steps.length || []);
  const steps = lengths.reduce((sum, length) => sum + length, 0);
  const lines = steps ? [counted(lengths.length, "path", "paths"), counted(steps, "step", "steps")] : [];
  return [...lines, counted(assets, "asset", "assets")].join(" · ");
}

const editorGone = () =>
  filters().get("gone") === "stages"
    ? `<p class="note editor-gone">The stages editor is gone: a step is what ran. <a data-nav href="${ROUTE_PATH.gallery}">Open an asset</a> to see its steps.</p>`
    : "";

function workflowView(): string {
  const { summary } = state;
  const track = shownTrack();
  if (!summary || !track)
    return `${placeIntro("pipeline", track ? leadLine(track) : "")}${waitingFor("queue", "Loading the pipeline…")}`;
  const { project, assets, neverRun, counts } = summary;
  const firstUse =
    neverRun === assets
      ? `<section class="panel first-use" data-project="${esc(project.id)}">${projectState({ ...summary, id: project.id, states: counts.states })}</section>`
      : "";
  const tools = `<div class="workflow-tools">${startRunButton(nothingWaits() ? "approve" : "ghost")}</div>`;
  const picked = pickedStep(track);
  const lines = track.paths.length ? pathLines(track) : `<p class="mono note">No run is in the queue yet.</p>`;
  return `${placeIntro(whatIsShown(track, assets), leadLine(track), tools)}${editorGone()}${firstUse}<div class="pipeline-body${picked ? " has-stage" : ""}">${lines}
    <div class="pipeline-lower">${nextDecision()}${picked ? stagePanelFor(picked) : restPanels(track)}</div></div>`;
}

async function askWithEstimate(
  query: Record<string, string>,
  what: string,
  ok: string,
  more = "",
): Promise<HTMLFormElement | undefined> {
  const res = await readShared(`${BASE}/api/estimate?${new URLSearchParams(query)}`);
  const found = (await res.json().catch(() => ({}))) as RunEstimate | null | { error?: string };
  if (!res.ok) {
    toast(`No estimate, nothing sent: ${(found as { error?: string } | null)?.error ?? res.status}`, "error");
    return undefined;
  }
  return choose(
    `<h3>${esc(what)}</h3>${estimateNote(found as RunEstimate | null, galleryAsset() === null ? "stage" : "step")}${more}`,
    ok,
  );
}

async function confirmEstimate(query: Record<string, string>, what: string, ok: string): Promise<boolean> {
  return Boolean(await askWithEstimate(query, what, ok));
}

function rerunButton(asset: string, stage: string, round: string): string {
  return `<button class="btn ghost" data-action="rerun" data-asset="${esc(asset)}" data-stage="${esc(stage)}" data-round="${esc(round)}">${icon("runs", "sm")} Rerun from here</button>`;
}

type Scalar = string | number | boolean;
const isScalar = (value: unknown): value is Scalar => ["string", "number", "boolean"].includes(typeof value);

function paramField(name: string, value: Scalar): string {
  const field = `name="param:${esc(name)}" aria-label="${esc(name)}"`;
  const input =
    typeof value === "boolean"
      ? `<input type="checkbox" ${field}${value ? " checked" : ""}>`
      : `<input type="${typeof value === "number" ? "number" : "text"}"${typeof value === "number" ? ' step="any"' : ""} ${field} value="${esc(String(value))}">`;
  return `<label class="param"><span class="mono">${esc(name)}</span>${input}</label>`;
}

function editedParams(form: HTMLFormElement, params: Record<string, unknown>): Record<string, unknown> {
  const data = new FormData(form);
  return Object.fromEntries(
    Object.entries(params).map(([name, value]) => {
      if (!isScalar(value)) return [name, value];
      if (typeof value === "boolean") return [name, data.has(`param:${name}`)];
      const given = String(data.get(`param:${name}`) ?? "");
      if (typeof value === "number") return [name, given.trim() === "" ? value : Number(given)];
      return [name, given];
    }),
  );
}

function versionThatMade(asset: string, stage: string, round: string): number | undefined {
  const isIt = (step: StepFacts) => !step.kept && step.step === stage && step.round === round;
  return [...(shownVersions(asset)?.steps ?? [])].find(([, steps]) => steps.some(isIt))?.[0];
}

async function rerunFromHere(button: HTMLElement) {
  const asset = button.dataset.asset ?? "";
  const stage = button.dataset.stage ?? "";
  const query = new URLSearchParams({ asset, stage, round: button.dataset.round ?? "" });
  const res = await readShared(`${BASE}/api/stages/rerun?${query}`);
  const source = (await res.json().catch(() => ({}))) as {
    round?: string;
    params?: Record<string, unknown>;
    error?: string;
  };
  if (!res.ok || !source.params || !source.round) {
    toast(`Nothing sent: ${source.error ?? res.status}`, "error");
    return;
  }
  const { params, round } = source;
  const version = galleryAsset() === asset ? versionThatMade(asset, stage, round) : undefined;
  const kind = version ? "version" : "round";
  const name = nameOnPage(asset, stage);
  const rerun = version ? `Version ${version}` : `round ${round}`;
  const fields = Object.entries(params).flatMap(([name, value]) => (isScalar(value) ? [paramField(name, value)] : []));
  const form = await askWithEstimate(
    { asset, stage, alone: "true" },
    `Rerun ${name} of ${asset} from ${rerun}?`,
    "Queue the rerun",
    `<p class="note">It runs as a new ${kind}; ${esc(rerun)} stays as it is. Change at least one param, such as the seed: the same params give the job already produced.</p><div class="rerun-params">${fields.join("") || `<p class="note">This step records no param to change.</p>`}</div>`,
  );
  if (!form) return;
  await sendRunAction(
    "stages/rerun",
    { asset, stage, round, params: editedParams(form, params) },
    `${name} of ${asset} queued again as a new ${kind}`,
  );
}

async function readTrackAgain() {
  await loadSummary();
  await loadTrackDetails();
}

async function sendRunAction(path: string, body: object, done: string) {
  try {
    const res = await post(`${BASE}/api/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const answer = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(answer.error ?? `${res.status}`);
    toast(done);
    if (route() === "workflow") await readTrackAgain();
    else state.steps = await getJson<StepsReport>("/api/steps");
  } catch (error) {
    toast(`Not sent: ${(error as Error).message}`, "error");
  }
  render();
}

const nameOnPage = (asset: string, stage: string): string =>
  (galleryAsset() === asset && assetStations(asset).find((station) => station.stage === stage)?.label) || stage;

async function runStageOnly(button: HTMLElement) {
  const asset = button.dataset.asset ?? "";
  const stage = button.dataset.stage ?? "";
  const name = nameOnPage(asset, stage);
  if (!(await confirmEstimate({ asset, stage, alone: "true" }, `Run only ${name} of ${asset}?`, "Run it alone")))
    return;
  await sendRunAction("stages/only", { asset, stage }, `${name} of ${asset} queued alone`);
}

const HOLDS: string[] = ["queued", "waiting"];

function runActions(run: Run): string {
  if (state.steps?.made_again?.[run.batch]) return "";
  const batch = esc(run.batch);
  if (run.state === "stopped") {
    const stillHolds = run.stopAfter && run.stop !== `stopped after ${run.stopAfter}`;
    const note = stillHolds ? `<span class="mono note">Then stops after ${esc(run.stopAfter)}</span>` : "";
    return `<div class="row run-actions">${note}<button class="btn" data-action="run-release" data-batch="${batch}">${icon("runs", "sm")} Release</button></div>`;
  }
  if (run.stopAfter && HOLDS.includes(run.state))
    return `<div class="row run-actions"><span class="mono note">Stops after ${esc(run.stopAfter)}</span><button class="btn ghost" data-action="run-release" data-batch="${batch}">Don't stop</button></div>`;
  const stages = run.steps.filter((s) => s.kind === "stage");
  const shape = stages.findIndex((s) => s.stage === SHAPE_STAGE);
  const shapeAhead = shape >= 0 && shape < stages.length - 1 && stages[shape]?.state !== "done";
  return HOLDS.includes(run.state) && shapeAhead
    ? `<div class="row run-actions"><button class="btn ghost" data-action="run-stop-after" data-batch="${batch}">Stop after ${SHAPE_STAGE}</button></div>`
    : "";
}

function forgetNotes(key: string) {
  delete state.stepNotes[key];
  delete state.stepSeeds[key];
  delete state.stepTries[key];
}

async function pickDesign(holder: HTMLElement, clicked?: HTMLElement, unanswered: () => void = () => undefined) {
  const key = holder.dataset.step ?? "";
  const asset = holder.dataset.asset ?? "";
  const design = Number(clicked?.dataset.design);
  const round = clicked?.dataset.round || (holder.dataset.round ?? "");
  const query = { asset, round, design: String(design) };
  if (!(await confirmEstimate(query, `Pick design ${design} of ${asset}?`, "Pick it"))) return;
  void writeHeld();
  state.stepSending = key;
  onItsWay.add(key);
  render();
  try {
    const click = newClick();
    const body = JSON.stringify({
      asset,
      round,
      design,
      seen: clicked?.dataset.seen ? [clicked.dataset.seen] : undefined,
      replace: Boolean(holder.querySelector("[data-pick-warning]")),
      restore: Boolean(clicked?.closest("[data-pick-history]")),
    });
    const res = await sendDecision(
      asset,
      [key],
      () =>
        post(`${BASE}/api/designs/pick`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Decision-Id": click },
          body,
        }),
      () => {
        if (state.stepSending === key) state.stepSending = undefined;
        unanswered();
      },
    );
    const answer = (await res.json().catch(() => ({}))) as {
      error?: string;
      waiting?: string;
      not_copied?: string;
    };
    if (!res.ok) throw new Error(answer.error ?? `${res.status}`);
    if (answer.not_copied) toastNotCopied(answer.not_copied);
    const written = (state.stepNotes[key] ?? "").trim();
    forgetNotes(key);
    if (written) toastUntilClosed(`A design of ${asset} was picked. Your note was not sent: “${written}”`);
    toast(`${holder.dataset.stage} of ${asset}: design ${design} picked${answer.waiting ? `: ${answer.waiting}` : ""}`);
    if (route() === "workflow") return await readTrackAgain();
    state.steps = await getJson<StepsReport>("/api/steps");
    state.summary = await getJson<Summary>("/api/summary");
    await loadInbox();
  } catch (error) {
    toast(`Not recorded: ${(error as Error).message}`, "error");
  } finally {
    if (state.stepSending === key) state.stepSending = undefined;
    onItsWay.delete(key);
    render();
  }
}

document.addEventListener("change", (event) => {
  const field = event.target;
  if (field instanceof HTMLInputElement && field.dataset.stepSeed !== undefined) {
    state.stepSeeds[field.dataset.stepSeed] = Number(field.value);
    render();
  }
  if (field instanceof HTMLInputElement && field.dataset.stepTry !== undefined) {
    state.stepTries[field.dataset.stepTry] = Number(field.value);
    render();
  }
});

document.addEventListener("input", (event) => {
  const field = event.target;
  if (field instanceof HTMLTextAreaElement && field.dataset.stepNote !== undefined)
    state.stepNotes[field.dataset.stepNote] = field.value;
});

const RUNS_REFRESH_MS = 5000;
const STEPS_ROUTES: Route[] = ["runs", "machine"];
setInterval(() => {
  const typing = document.activeElement instanceof HTMLTextAreaElement;
  if (!STEPS_ROUTES.includes(route()) || typing || state.stepSending || document.hidden) return;
  getJson<StepsReport>("/api/steps")
    .then((report) => {
      if (JSON.stringify(report) === JSON.stringify(state.steps)) return;
      state.steps = report;
      render();
    })
    .catch(() => undefined);
}, RUNS_REFRESH_MS);

function appSettingsView(here: Route, body: (settings: AppSettings) => string): string {
  return settingsShell(here, state.settings ? body(state.settings) : waitingFor("settings", "Loading settings…"));
}
