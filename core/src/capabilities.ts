import { NAME } from "./compat.ts";

export const AREAS = ["pipeline", "review", "assets", "agents", "rental", "storage", "projects"] as const;
export type Area = (typeof AREAS)[number];

export type Capability = {
  id: string;
  area: Area;
  does: string;
  pages: string[];
  file: string | null;
  commands: string[];
  core: string[];
  routes: string[];
  limit?: string;
};

export type Plumbing = { route: string; serves: string };

export const CORE_CLI = "node core/src/cli.ts";
export const AGENT_TASK_HEADER = `x-${NAME}-task`;

export type Note = { title: string; text: string };

export const NOTES: Note[] = [
  {
    title: "How an agent is told apart",
    text: `A request is an agent's when it carries the ${AGENT_TASK_HEADER} header or does not come from the page. The command line always counts as an agent.`,
  },
  {
    title: "What stops an agent",
    text: "The agent cap is per machine and is checked when a run asks for one: a run an agent started rents no machine over it. What queues work answers with the estimate and a warning when that start would be refused, and a person can start it on the page. Rentals are switched on by a person: on the page, or with rental on typed in a terminal.",
  },
  {
    title: "What changes live",
    text: "GET /events streams every update to the page, and the runner appends the same events to _pipeline/events.jsonl.",
  },
];

const REVIEWS_FILE = "_pipeline/reviews.json";
const PERSON = "a person only: the page's x-thurcast-fleet header and an allowed login";
const AGENT_CAP =
  "an agent's answer carries a warning when its run would be refused a machine: the agent cap is checked when a machine is rented";

const entry = (
  id: string,
  area: Area,
  does: string,
  doors: Partial<Omit<Capability, "id" | "area" | "does">>,
): Capability => ({ id, area, does, pages: [], file: null, commands: [], core: [], routes: [], ...doors });

export const CAPABILITIES: Capability[] = [
  entry(
    "pipeline.board",
    "pipeline",
    "See the paths the batches make: each step with its counts, and each batch with where it stands",
    {
      pages: ["/pipeline", "/assets"],
      commands: ["board show"],
      routes: ["GET /api/paths", "GET /api/board", "GET /api/workflow/graph"],
    },
  ),
  entry(
    "pipeline.status",
    "pipeline",
    "Know in one answer what runs, what waits and for whom, what failed and why, and what rentals cost",
    {
      pages: ["/activity"],
      commands: ["status"],
      core: ["status"],
      routes: ["GET /api/status", "GET /api/workflow"],
    },
  ),
  entry("pipeline.queue", "pipeline", "Queue a batch of assets, or list the queue", {
    pages: ["/pipeline"],
    file: "_pipeline/queue/BATCH.json",
    commands: ["batch add FILE [--title TEXT] [--hold]", "batch list"],
    core: ["queue add FILE", "queue"],
  }),
  entry("pipeline.run", "pipeline", "Run one batch by its name, or every ready batch that rents nothing", {
    pages: ["/pipeline", "/activity"],
    commands: ["batch run [BATCH]", "batch run BATCH --again", "batch run --all"],
    core: ["run [--batch NAME]", "run --batch NAME --again", "run --all"],
    routes: ["POST /api/runs/start"],
    limit:
      "without a name the command starts nothing: it lists the ready batches with their projected cost and exits 4, and the route starts only the batches that rent nothing; a batch that rents starts only by its name, when the store's settings allow it; a batch whose work later batches made, or may have made, is left out or refused with their names, and only its name with --again, which the route does not take, makes it once more; the route is for a person only and refuses while a runner or a GPU stage runs or past the ceiling",
  }),
  entry("pipeline.stop-waiting", "pipeline", "End the wait of a run for a rented machine", {
    pages: ["/activity"],
    commands: ["batch stop-waiting"],
    core: ["rentals stop-waiting"],
    routes: ["POST /api/runs/stop-waiting"],
  }),
  entry("pipeline.stop", "pipeline", "Stop a batch, keeping its job folders", {
    pages: ["/activity"],
    commands: ["batch stop BATCH --reason TEXT"],
    core: ["stop --batch NAME --reason TEXT"],
  }),
  entry("pipeline.resume", "pipeline", "Resume a stopped or held batch", {
    pages: ["/activity"],
    commands: ["batch resume BATCH"],
    core: ["resume --batch NAME"],
    routes: ["POST /api/batches/resume"],
    limit: AGENT_CAP,
  }),
  entry("pipeline.stop-after", "pipeline", "Hold a batch once it finishes a stage", {
    pages: ["/activity"],
    commands: ["batch stop-after BATCH [STAGE]"],
    routes: ["POST /api/batches/stop-after"],
  }),
  entry("pipeline.only", "pipeline", "Run one stage of one asset alone", {
    pages: ["/assets"],
    commands: ["batch only ASSET STAGE"],
    routes: ["POST /api/stages/only"],
    limit: AGENT_CAP,
  }),
  entry("pipeline.rerun", "pipeline", "Rerun a stage of an asset with changed params", {
    pages: ["/assets"],
    commands: ["batch rerun-params ASSET STAGE [ROUND]", "batch rerun ASSET STAGE [ROUND] --set KEY=VALUE"],
    routes: ["GET /api/stages/rerun", "POST /api/stages/rerun"],
    limit: AGENT_CAP,
  }),
  entry("pipeline.estimate", "pipeline", "Know where a redo or a stage run alone would go and what it would cost", {
    pages: ["/assets"],
    commands: ["estimate redo ASSET STAGE", "estimate only ASSET STAGE"],
    routes: ["GET /api/estimate"],
  }),
  entry("pipeline.runs", "pipeline", "List every run of every asset and the state of its steps", {
    pages: ["/activity"],
    commands: ["run list"],
    routes: ["GET /api/steps"],
  }),
  entry("pipeline.gpu", "pipeline", "Watch the local GPU, the queue and the runner live", {
    pages: ["/activity"],
    routes: ["GET /api/monitor", "GET /api/device"],
  }),
  entry("pipeline.events", "pipeline", "Follow every update as it happens", {
    pages: ["/pipeline"],
    file: "_pipeline/events.jsonl",
    routes: ["GET /events"],
  }),
  entry("pipeline.adapters", "pipeline", "See and train the adapter loops that learn from approvals", {
    core: ["adapters", "adapters init LOOP TEMPLATE [--every N]"],
  }),
  entry("review.inbox", "review", "See every asset waiting at a human gate, once", {
    pages: ["/review"],
    commands: ["gate list"],
    routes: ["GET /api/inbox", "GET /api/review"],
  }),
  entry(
    "review.sheet",
    "review",
    "See designs, two rounds, one asset's pictures or its versions as one image to show in a chat",
    {
      pages: ["/review", "/assets"],
      file: "sheets/ in the tool's cache folder, never the store",
      commands: [
        "sheet previews [ASSET...] [--round ROUND]",
        "sheet compare ASSET ROUND ROUND",
        "sheet asset ASSET",
        "sheet versions ASSET",
      ],
    },
  ),
  entry("review.pick", "review", "Pick a design at gate 1, pick again or restore an earlier pick", {
    pages: ["/review"],
    file: REVIEWS_FILE,
    commands: [
      "estimate pick ASSET ROUND DESIGN",
      "gate pick ASSET ROUND DESIGN --seen VALUE",
      "gate repick ASSET ROUND DESIGN --seen VALUE",
      "gate restore ASSET ROUND DESIGN [--seen VALUE]",
    ],
    routes: ["GET /api/estimate?asset=ASSET&round=ROUND&design=DESIGN", "POST /api/designs/pick"],
    limit: AGENT_CAP,
  }),
  entry("review.stage", "review", "Approve a stage, ask for a redo with a note, or pass QA", {
    pages: ["/review"],
    file: REVIEWS_FILE,
    commands: [
      "review approve ASSET ROUND STAGE --seen VALUE [--comment TEXT] [--seed N] [--try N|best]",
      "review redo ASSET ROUND STAGE --seen VALUE --comment TEXT",
      "review pass ASSET ROUND STAGE",
    ],
    routes: ["POST /api/stage-reviews"],
    limit: "the person's decision: a Fleet Task is refused without --session and the person's words",
  }),
  entry("review.missing", "review", "List the results that nobody can judge because their file is missing", {
    pages: ["/review"],
    commands: ["asset missing"],
  }),
  entry(
    "review.many",
    "review",
    "Approve everything that waits, a list of assets or one kind of result, and undo the call",
    {
      file: REVIEWS_FILE,
      commands: [
        "approve ASSET --dry-run",
        "approve --kind KIND --dry-run",
        "approve --all --dry-run",
        "approve --all --listed ID --words TEXT --session NAME",
        "approve undo CALL --session NAME [--words TEXT]",
      ],
      limit:
        "the person's decision: the call approves only the list that --dry-run printed, and keeps the person's words; the page's bulk route refuses an agent",
    },
  ),
  entry("review.go-on", "review", "Make the 3D model from a picture that still waits for the person", {
    file: "_pipeline/go-on.json",
    commands: ["asset go-on ASSET --words TEXT --session NAME", "asset go-on --kind KIND --words TEXT --session NAME"],
    limit: "the person's decision, recorded with their words; it approves nothing and changes no hold or money limit",
  }),
  entry(
    "pipeline.final",
    "pipeline",
    "Draw concept images on a rented GPU, from a list or from picked previews, and see their cost",
    {
      commands: [
        "final queue [--list FILE] [--asset ID] [--gpu TYPE] [--any-gpu] [--max-price USD] [--as-written] [--hold] [--max-cost USD]",
        "final report BATCH",
      ],
      core: [
        "final queue --project FILE [--list FILE] [--asset ID] [--gpu TYPE] [--any-gpu] [--max-price USD] [--as-written] [--hold] [--max-cost USD]",
        "final report --batch NAME",
      ],
      limit: AGENT_CAP,
    },
  ),
  entry("pipeline.dense", "pipeline", "Make dense 3D shapes from pictures on a rented GPU", {
    core: [
      "dense queue --project FILE --list FILE [--seeds N,N] [--models NAME,NAME] [--resolution 1024|1536] [--triangles N] [--gpu TYPE] [--max-cost USD] [--revision SHA] [--hold]",
    ],
    limit: AGENT_CAP,
  }),
  entry("review.gate-2", "review", "Approve the views at gate 2 and keep one seed", {
    pages: ["/review"],
    core: ["gate-2 approve ASSET ROUND TEMPLATE --seed N"],
  }),
  entry("review.winner", "review", "Approve the shape try that gets textured", {
    pages: ["/review"],
    core: ["winner approve ASSET ROUND [--try N]"],
  }),
  entry("review.images", "review", "Approve or comment on an asset's images", {
    pages: ["/review"],
    file: "_pipeline/approvals.json",
    routes: ["POST /api/decisions"],
  }),
  entry("review.findings", "review", "Read the QA findings of each asset", {
    pages: ["/activity"],
    file: "_pipeline/findings.json",
    routes: ["GET /api/findings"],
  }),
  entry("review.palette", "review", "See the colour palette and propose a change", {
    pages: ["/settings/style"],
    file: "_pipeline/palette-proposals.json",
    routes: ["GET /api/palette", "POST /api/palette/proposals"],
  }),
  entry("assets.ideas", "assets", "Collect images, GIFs, assets and written ideas as drafts, in groups", {
    pages: ["/ideas"],
    file: "_pipeline/references.json and _pipeline/references/",
    commands: [
      "idea list",
      "idea add [FILE] --title TEXT",
      "idea add-asset ASSET",
      "idea edit ID --note TEXT",
      "idea ready ID...",
      "idea unready ID...",
      "idea pin ID...",
      "idea unpin ID...",
      "idea remove ID",
      "idea group FROM TO",
    ],
    routes: [
      "GET /api/references",
      "GET /reference/PATH",
      "POST /api/references",
      "POST /api/references/upload",
      "POST /api/references/edit",
      "POST /api/references/remove",
      "POST /api/references/group",
    ],
    limit:
      "an agent changes drafts only; ready and pinned are the person's decisions, made on the page or recorded by idea ready and idea pin once the person said so in a chat; a write needs the dashboard secret",
  }),
  entry("assets.direction", "assets", "Propose and confirm the artistic direction new assets are drawn with", {
    pages: ["/ideas"],
    file: "_pipeline/direction.json",
    commands: [
      "direction show",
      "direction draft",
      "direction propose FILE",
      "direction confirm VERSION",
      "direction dismiss VERSION",
    ],
    routes: [
      "GET /api/direction",
      "GET /api/direction/draft",
      "POST /api/direction/propose",
      "POST /api/direction/decide",
    ],
    limit:
      "confirming or dismissing is the person's decision, made on the page or recorded by direction confirm and direction dismiss once the person said so in a chat; the route refuses any other caller",
  }),
  entry("assets.create", "assets", "Queue the first designs of a new asset, drawn from the ready ideas", {
    pages: ["/assets", "/ideas"],
    file: "_pipeline/queue/previews-ASSET.json",
    commands: ["asset create NAME --kind KIND --prompt TEXT --use ID"],
    routes: ["POST /api/assets/create", "GET /api/asset/origin?id=ASSET"],
    limit: "needs a store the runner owns; at most three pictures lend their style to one image",
  }),
  entry("assets.list", "assets", "Propose a list of assets from the ready ideas, edit it and create the ticked ones", {
    pages: ["/ideas"],
    file: "_pipeline/proposals.json",
    commands: [
      "asset proposals",
      "asset propose [FILE]",
      "asset edit-proposal ID --name NAME --prompt TEXT",
      "asset create-listed ID",
      "asset create-listed --all",
      "asset dismiss ID...",
      "asset dismiss --family TEXT",
    ],
    routes: ["GET /api/proposals", "POST /api/proposals", "POST /api/proposals/edit", "POST /api/proposals/create"],
    limit:
      "an agent proposes and edits rows; creating assets from the list and dismissing rows are the person's decisions, made on the page or recorded by asset create-listed and asset dismiss once the person said so in a chat; a dismissed row stays in the file",
  }),
  entry("assets.links", "assets", "Record which ideas an existing asset comes from, without drawing anything", {
    pages: ["/ideas", "/assets"],
    file: "_pipeline/proposals.json",
    commands: ["asset link ASSET --use ID", "asset link FILE", "asset unlink ASSET [ID...]"],
    routes: ["POST /api/asset/link", "POST /api/asset/unlink"],
    limit: "an agent proposes the links and a person corrects them; a link is not a use, so draft ideas may be linked",
  }),
  entry(
    "assets.types",
    "assets",
    "See the 2D pictures and the 3D models apart, with a count each, and filter by kind",
    {
      pages: ["/assets", "/review"],
      commands: ["asset list --type 3d --kind KIND"],
      routes: ["GET /api/board"],
    },
  ),
  entry("assets.add-model", "assets", "Add a finished .glb made elsewhere as an asset's 3D result, to review", {
    pages: ["/assets"],
    file: "ASSET/references/",
    commands: ["asset add-model ASSET MODEL.glb --still RENDER.png"],
    limit: "the files are copied, nothing is rented, and the result waits for a person like any other",
  }),
  entry(
    "assets.stills",
    "assets",
    "Make the preview of the current 3D model of every asset that has none, ahead of the page",
    {
      pages: ["/assets", "/review", "/ideas"],
      file: "model-stills/ in the cache of this computer, never in the store",
      commands: ["asset stills [ASSET...]"],
      limit: "one at a time, on the processor and never on the GPU; it needs Blender on this computer",
    },
  ),
  entry("assets.own-step", "assets", "Run a program of your own as a recorded step of an asset, to review and repeat", {
    pages: ["/assets"],
    file: "ASSET/STEP/",
    commands: ["step run ASSET NAME --tool NAME@VERSION -- COMMAND"],
    limit: "it runs on this computer and never rents; a GPU step waits for the one GPU",
  }),
  entry("assets.timeline", "assets", "See one asset's rounds, stages and reviews", {
    pages: ["/assets"],
    file: "ASSET/manifest.json",
    commands: ["run show ASSET"],
    routes: ["GET /api/asset?id=ASSET"],
  }),
  entry("assets.steps", "assets", "See what made an asset: its versions, and each step of one with its facts", {
    pages: ["/assets"],
    file: "ASSET/manifest.json",
    commands: ["asset steps ASSET [--version N]"],
    routes: ["GET /api/asset-steps?asset=ASSET&version=N"],
    limit: "a fact a record does not hold reads not recorded",
  }),
  entry("assets.versions", "assets", "See every version of an asset on one line: what changed, why, and its result", {
    file: "ASSET/manifest.json",
    commands: ["asset versions ASSET"],
    routes: ["GET /api/asset-versions?asset=ASSET"],
    limit:
      "it reads that asset's manifest, the queue, the reviews and the clips of its models, and hashes no file: store verify checks the files",
  }),
  entry(
    "assets.current",
    "assets",
    "Keep an older version of an asset as the current one, or follow the newest again",
    {
      pages: ["/assets"],
      file: "_pipeline/current.json",
      commands: ["asset current ASSET N", "asset current ASSET --newest"],
      routes: ["POST /api/asset-current"],
      limit:
        "it is the person's decision, recorded by the command once the person said so in a chat; the route is for a person; it approves, deletes and runs nothing",
    },
  ),
  entry("assets.compare", "assets", "Compare two versions of an asset step by step, with one sheet of their pictures", {
    pages: ["/assets"],
    file: "ASSET/manifest.json",
    commands: ["asset compare ASSET [N] [M] [--sheet]"],
    routes: ["GET /api/asset-compare?asset=ASSET&a=N&b=M"],
    limit: "the route gives the comparison without the sheet, which only the command draws",
  }),
  entry(
    "assets.regenerate",
    "assets",
    "Make a new version of a whole asset from what is wrong with it, and keep the old one",
    {
      pages: ["/assets"],
      file: "ASSET/manifest.json",
      commands: [
        'asset regenerate ASSET --comment "TEXT" --set STEP.KEY=VALUE',
        'asset regenerate ASSET --comment "TEXT" --new-seed --dry-run',
        "asset regenerate --request ID --new-seed",
      ],
      routes: ["GET /api/regenerate/plan?assets=ASSET,ASSET", "POST /api/regenerate"],
      limit:
        "only the settings that are named change; one that rents is queued on hold with its cost; it approves nothing",
    },
  ),
  entry("assets.regenerate-requests", "assets", "List what a person asked to regenerate, and close a request", {
    pages: ["/assets"],
    file: "_pipeline/regenerate-requests.json",
    commands: ["asset requests", 'asset request-dismiss ID --reason "TEXT"'],
    routes: ["GET /api/regenerate/requests", "POST /api/regenerate/dismiss"],
    limit: "a request is recorded by a person and approves nothing; the route that closes one is for a person",
  }),
  entry("assets.files", "assets", "Open a file, an image or a thumbnail from the store", {
    pages: ["/assets"],
    routes: ["GET /file/PATH", "GET /img/PATH", "GET /thumb/PATH"],
  }),
  entry("assets.provenance", "assets", "Read how a file was made", {
    pages: ["/assets"],
    file: "inside each PNG and .glb",
    routes: ["GET /api/provenance?path=PATH"],
  }),
  entry("assets.verify", "assets", "Check every file a manifest names against its hash", {
    commands: ["store verify"],
    core: ["verify"],
  }),
  entry("assets.check", "assets", "Measure a model or an image against the game's budgets", {
    core: [
      "check mesh MODEL",
      "check uv MODEL --texture-size N --padding PIXELS",
      "check texture MAP.png",
      "check silhouette RENDER.png CONCEPT.png",
      "check lod LOD0 LOD1",
    ],
  }),
  entry("assets.folder", "assets", "Make and tune one asset in a work folder, without the store", {
    file: "ASSET/asset.json",
    commands: [
      "asset new NAME --prompt TEXT",
      "asset run DIR",
      "asset stage STAGE DIR --set STAGE.KEY=VALUE",
      "asset rig-pose DIR IMAGE",
      "asset show DIR",
      "asset inspect DIR",
      "asset guide DIR",
    ],
  }),
  entry("assets.profiles", "assets", "List the style profiles and their params", {
    pages: ["/settings/style"],
    file: "PROJECT.project.json in the private profile folder",
    commands: ["profiles"],
  }),
  entry("assets.setup", "assets", "Fetch the model code and weights a local run needs", {
    commands: ["setup"],
  }),
  entry("assets.ui", "assets", "Start the single-asset web interface", {
    commands: ["ui"],
  }),
  entry("agents.access", "agents", "See who may act on the page, and what an agent may spend", {
    pages: ["/settings/access"],
    file: "the dashboard config: fleet.access, fleet.audit, fleet.actions_per_minute",
    commands: ["settings get"],
    routes: ["GET /api/settings"],
  }),
  entry("rental.switch", "rental", "Turn GPU rental on or off and set its spending ceiling", {
    pages: ["/settings/rental"],
    file: "_pipeline/settings.json: rentals.enabled, rentals.ceiling, rentals.agentCap",
    commands: ["settings set rentals off", "rental on", "rental ceiling USD", "rental agent-cap USD"],
    routes: ["POST /api/settings/rentals"],
    limit:
      "an agent switches rentals off only; on, the ceiling and the agent cap are the person's: on and the ceiling on the page, all three typed in a terminal and confirmed",
  }),
  entry("rental.grant", "rental", "Grant agents a budget for rented machines until a time, and revoke it", {
    file: "_pipeline/rentals/grants/",
    commands: ["rental grant USD --hours N", "rental revoke", "status"],
    limit:
      "only a person grants or revokes, typed in a terminal and confirmed; refused inside a Fleet Task, with --session and without a terminal",
  }),
  entry("rental.key", "rental", "Save, remove or test the rental provider's key", {
    pages: [],
    file: "the OS keychain",
    routes: ["POST /api/settings/rental-key", "POST /api/settings/rental-key/remove", "POST /api/settings/rental-test"],
    limit: PERSON,
  }),
  entry(
    "rental.accounts",
    "rental",
    "List the providers and accounts, add or remove an account, and set the order and each account's ceiling",
    {
      pages: ["/settings/rental"],
      file: "_pipeline/settings.json: rentals.accounts, rentals.order",
      commands: [
        "rental provider list",
        "rental account list",
        "rental account add",
        "rental account remove",
        "rental order ID...",
      ],
      routes: [
        "GET /api/settings/rental",
        "POST /api/settings/rental/accounts",
        "POST /api/settings/rental/accounts/ID/remove",
        "POST /api/settings/rental/accounts/ID/ceiling",
        "POST /api/settings/rental/order",
      ],
    },
  ),
  entry(
    "rental.account-key",
    "rental",
    "Save an account's key, test it without renting, and switch the account on or off",
    {
      pages: ["/settings/rental"],
      file: "the OS keychain, one entry per account",
      commands: ["rental account key", "rental account test", "rental account enable", "rental account disable"],
      routes: [
        "POST /api/settings/rental/accounts/ID/key",
        "POST /api/settings/rental/accounts/ID/test",
        "POST /api/settings/rental/accounts/ID/enable",
        "POST /api/settings/rental/accounts/ID/disable",
      ],
      limit: "an account switches on only with a key",
    },
  ),
  entry(
    "rental.secret",
    "rental",
    "Save, check or remove the Hugging Face token that rented GPUs download models with",
    {
      file: "the OS keychain",
      core: ["secret save huggingface", "secret check huggingface", "secret remove huggingface"],
    },
  ),
  entry("rental.spend", "rental", "See what rented GPUs cost and which are still alive", {
    pages: ["/activity"],
    file: "_pipeline/rentals/",
    commands: ["rental spend", "batch run [BATCH] --dry-run"],
    core: ["rentals", "run --dry-run"],
  }),
  entry("rental.watchdog", "rental", "Delete every rented GPU that outlived its batch", {
    commands: ["rental watchdog"],
    core: ["rentals watchdog"],
  }),
  entry("storage.show", "storage", "See the settings: rentals, the ceiling, the key and the folders", {
    pages: ["/settings/projects", "/settings/rental", "/settings"],
    commands: ["settings get"],
    routes: ["GET /api/settings"],
  }),
  entry("storage.roots", "storage", "Move the store, the bulk folder or the default bulk root", {
    pages: ["/settings/projects"],
    file: "the dashboard config: store, bulk, bulk_root",
    commands: [
      "settings set store PATH --check",
      "settings set bulk PATH --confirm-empty",
      "settings set bulk-root PATH",
    ],
    routes: ["POST /api/settings/roots"],
    limit: "refused while a run holds the store",
  }),
  entry("storage.init", "storage", "Mark an empty folder as a store the runner may write", {
    core: ["init"],
  }),
  entry("projects.list", "projects", "List the projects", {
    pages: ["/settings/projects"],
    file: "the dashboard config: projects",
    commands: ["project list"],
    routes: ["GET /api/projects", "GET /api/start"],
  }),
  entry("projects.show", "projects", "See a project's kinds and what waits for review", {
    pages: ["/pipeline"],
    commands: ["project show"],
    routes: ["GET /api/summary"],
  }),
  entry("projects.create", "projects", "Create a project, as the setup wizard does", {
    pages: ["/settings/projects"],
    file: "the dashboard config: projects",
    commands: ["project create ID --name NAME --profile PROFILE --store PATH"],
    routes: ["GET /api/onboarding", "POST /api/onboarding/project"],
  }),
  entry("projects.rules", "projects", "Check a project file and print its view rules and prompts", {
    core: ["project check FILE", "project rules FILE ASSET KIND", "project prompts FILE ASSET KIND PROMPT"],
  }),
  entry(
    "projects.capabilities",
    "projects",
    "List everything the tool can do, with its page, file, command and route",
    {
      pages: [],
      commands: ["capabilities"],
      core: ["capabilities"],
      routes: ["GET /api/capabilities"],
    },
  ),
];

export const PAGE_PLUMBING: Plumbing[] = [
  { route: "GET /manifest.webmanifest", serves: "lets a browser install the page as an app" },
  { route: "GET /welcome", serves: "the first-run setup page" },
  { route: "POST /api/onboarding/progress", serves: "where the setup page stopped" },
  { route: "GET /api/home", serves: "the Pipeline page's start report" },
  { route: "POST /api/stage-reviews/bulk", serves: "the decision a person holds on the Review page" },
  { route: "POST /api/stage-reviews/bulk/estimate", serves: "the cost of a redo of several images on the Review page" },
];

export const POST_BODIES: Record<string, string> = {
  "POST /api/asset-current": '{"asset":"ASSET","version?":1,"newest?":true}',
  "POST /api/regenerate":
    '{"mode":"agent|new-seed|settings","assets":["ASSET"],"comment":"TEXT","from?":"STEP","version?":1,"settings?":{"STEP":{"KEY":"VALUE"}}}',
  "POST /api/regenerate/dismiss": '{"id":"ID"}',
  "POST /api/proposals":
    '{"rows?":[{"name":"NAME","kind":"KIND","prompt":"TEXT","entries":["ID"],"subject?":"ID","pose?":"two-legs|four-legs|as-drawn","ends_as?":"2d|3d","family?":"TEXT"}]}',
  "POST /api/asset/link": '{"links":[{"asset":"ASSET","entries":["ID"]}]}',
  "POST /api/asset/unlink": '{"asset":"ASSET","entries?":["ID"]}',
  "POST /api/proposals/create":
    '{"rows":[{"id":"ID","name":"NAME","kind":"KIND","prompt":"TEXT","entries":["ID"],"subject?":"ID","pose?":"two-legs|four-legs|as-drawn"}]}',
  "POST /api/proposals/edit":
    '{"id":"ID","name?":"NAME","kind?":"KIND","prompt?":"TEXT","entries?":["ID"],"subject?":"ID","pose?":"two-legs|four-legs|as-drawn","state?":"proposed|dismissed"}',
  "POST /api/assets/create":
    '{"id":"ASSET","kind":"KIND","prompt":"TEXT","entries?":["ID"],"subject?":"ID","pose?":"two-legs|four-legs|as-drawn","seed?":1,"designs?":3}',
  "POST /api/direction/decide": '{"version":1,"decision":"confirmed|dismissed"}',
  "POST /api/direction/propose":
    '{"style":"TEXT","palette":[{"name":"NAME","hex":"#rrggbb"}],"do":["TEXT"],"dont":["TEXT"]}',
  "POST /api/references":
    '{"title?":"TEXT","group?":"TEXT","note?":"TEXT","source?":"TEXT","tags?":["TEXT"],"takes?":["palette|shape|material|lighting|motion"],"state?":"draft|ready","pinned?":false,"asset?":"ASSET"}',
  "POST /api/references/edit": '{"id":"ID","title?":"TEXT","note?":"TEXT","state?":"draft|ready","pinned?":true}',
  "POST /api/references/group": '{"from":"TEXT","to":"TEXT"}',
  "POST /api/references/remove": '{"id":"ID"}',
  "POST /api/references/upload":
    '"the bytes of one file, with ?title=TEXT&group=TEXT&note=TEXT&source=TEXT&tag=TEXT&take=palette"',
  "POST /api/batches/resume": '{"batch":"BATCH"}',
  "POST /api/batches/stop-after": '{"batch":"BATCH","stage?":"STAGE"}',
  "POST /api/decisions":
    '{"asset":"ASSET","round":"ROUND","decision":"approve|comment","comment?":"TEXT","view_comments?":{"VIEW":"TEXT"},"text?":"TEXT"}',
  "POST /api/designs/pick": '{"asset":"ASSET","round":"ROUND","design":1,"replace?":true,"restore?":true}',
  "POST /api/onboarding/project": '{"id":"ID","name":"NAME","profile":"PROFILE","store":"PATH","bulk?":"PATH"}',
  "POST /api/palette/proposals":
    '{"changes":[{"op":"add|remove|adjust|accent|reassign","role?":"ROLE","name?":"NAME","hex?":"#rrggbb"}],"note?":"TEXT"}',
  "POST /api/runs/start": '{"dry_run?":true,"batch?":"BATCH"}',
  "POST /api/runs/stop-waiting": "{}",
  "POST /api/settings/rental/accounts":
    '{"id":"ID","provider":"PROVIDER","label?":"TEXT","baseUrl?":"URL","ceiling?":25}',
  "POST /api/settings/rental/accounts/ID/ceiling": '{"ceiling?":25}',
  "POST /api/settings/rental/accounts/ID/disable": "{}",
  "POST /api/settings/rental/accounts/ID/enable": "{}",
  "POST /api/settings/rental/accounts/ID/key": '{"key":"KEY"}',
  "POST /api/settings/rental/accounts/ID/remove": "{}",
  "POST /api/settings/rental/accounts/ID/test": "{}",
  "POST /api/settings/rental-key": '{"key":"KEY"}',
  "POST /api/settings/rental-key/remove": "{}",
  "POST /api/settings/rental/order": '{"order":["ID"]}',
  "POST /api/settings/rentals": '{"enabled|ceiling":"true, false, or USD above 0 (null clears it)"}',
  "POST /api/settings/rental-test": "{}",
  "POST /api/settings/roots": '{"store|bulk|bulkRoot":"PATH","check?":true,"confirmEmpty?":true}',
  "POST /api/stage-reviews":
    '{"asset":"ASSET","round":"ROUND","stage":"STAGE","decision":"approved|redo|qa-passed","comment?":"TEXT","seed?":1,"try?":1}',
  "POST /api/stages/only": '{"asset":"ASSET","stage":"STAGE"}',
  "POST /api/stages/rerun": '{"asset":"ASSET","stage":"STAGE","round?":"ROUND","params":{"KEY":"VALUE"}}',
};

export function capabilityTable() {
  return {
    cli: NAME,
    coreCli: CORE_CLI,
    areas: AREAS,
    capabilities: CAPABILITIES,
    notes: NOTES,
    plumbing: PAGE_PLUMBING,
    bodies: POST_BODIES,
  };
}

export function capabilityLines(cli: string, coreCli: string): string[] {
  return AREAS.flatMap((area) => [
    area,
    ...CAPABILITIES.filter((capability) => capability.area === area).flatMap((capability) => [
      `  ${capability.does}${capability.limit ? ` (${capability.limit})` : ""}`,
      ...capability.pages.slice(0, 1).map((page) => `    page  ${page}`),
      ...(capability.file ? [`    file  ${capability.file}`] : []),
      ...capability.commands.map((command) => `    cli   ${cli} ${command}`),
      ...capability.core.map((command) => `    core  ${coreCli} ${command}`),
      ...capability.routes.map((route) => `    api   ${route}`),
    ]),
  ]);
}
