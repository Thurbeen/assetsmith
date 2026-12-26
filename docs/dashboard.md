# Dashboard

`dashboard/` serves a web page for one or more projects, each an asset store. Every page and route of a project lives under `/p/<project id>/`, such as `/p/harbor/review`. A URL without the prefix answers for the first project. The `thurcast` command line calls the same operations in-process (see [local pipeline](local-pipeline.md)).

```sh
(cd core && npm ci)
cd dashboard
npm ci && npm run build
node src/server.ts --config dashboard.json --host 127.0.0.1 --port 8780 --allowed-host dashboard.example
npm test
```

It needs Node 26 or later, which runs the TypeScript server directly. `--port 0` binds a free port and the line the server prints once it listens names it; the tests start every server this way, so two test files never share a port.

The server answers only requests addressed to `--host`, a loopback name or a name given with `--allowed-host`, and answers any other `Host` with 421. This stops a web page from reaching it through DNS rebinding. Behind a proxy or on a tailnet, list every name people use, and send the port in the `Host` header.

## Config

The config is private: keep it outside the repository. The server reads `--config`, else `THURCAST_DASHBOARD_CONFIG`, else `$XDG_CONFIG_HOME/thurcast/dashboard.json` when it exists. A config with no `projects` list describes one project, id `default`, whose store is `--store`, else `THURCAST_STORE`, else the config's `store` key; with none of them the server refuses to start that project. Paths are relative to the store unless absolute, and `~/` is the home folder. Every section is optional.

```json
{
  "title": "Example project",
  "project_config": "example.json",
  "batch_a": "example-batch-a.json",
  "batch_b": "example-batch-b.json",
  "progress": { "coverage": "_pipeline/coverage.json", "manifests": "_pipeline/manifests", "done": "_pipeline/logs" },
  "qa": { "findings": "/path/to/findings.json", "reviewed": "/path/to/sheets/index-*.json" },
  "review": {
    "decisions": "_pipeline/approvals.json",
    "notify": [{ "name": "generator", "command": ["my-notifier", "send", "generator"], "intro": "Queue a redraw." }]
  },
  "fleet": { "access": { "secret_file": "~/.config/thurcast/fleet-secret" } },
  "palette": { "proposals": "_pipeline/palette-proposals.json", "notify": [{ "name": "generator", "command": ["my-notifier", "send", "generator"] }] }
}
```

The files other tools write or read:

| Key | The file |
| --- | --- |
| `project_config`, `batch_a`, `batch_b` | The [project config](project-config.md) and the batch templates a pick at [gate 1](image-worker.md#designs-and-gate-1) and an approval at [gate 2](pipeline.md#gate-2) queue. A relative path is read from the private profile folder (`$THURCAST_PROFILES`, else `~/.config/thurcast/profiles`). Without `batch_a`, a pick is recorded, no batch is queued, and the answer says to set it and pick again. |
| `progress.coverage` | Written by a live store's generator: `rows` of `id`, `kind`, `status`, `round` (a round plus single-view rounds, such as `r1+r1-top`) and the `present` views. In a single-view round, `views/<round>/concept_<view>.png` wins over `concept.png`. |
| `progress.manifests`, `progress.done` | `<name>.json` with `round` and `assets` (`id`, `views`, `description`, optionally `accent`), and `<name>.done` once it ran. |
| `progress.running`, `driver`, `driver_env`, `queue_file` | A regular expression on process command lines whose group 1 names the manifest running now; the process that runs the queue and its environment variable that lists it; the queue file read when the driver is not running. |
| `qa.findings`, `qa.reviewed` | Written by the QA agent: findings (`asset`, `view`, `round`, `file`, `severity`, `status`, `what`, `fix`, `queued_as`; a finding with no `view` covers every view of its round), and a glob of files listing the images it looked at as `asset`, `view`, `round`. An asset whose views QA has not all listed never reaches the review queue. |
| `review.decisions` | Written by the dashboard, read by the generator: see [review decisions](#review-decisions). |
| `review.notify`, `palette.notify` | Commands run on every comment or proposal, with `intro` and the message as the last argument. |
| `palette.assign` | `crc32`: an asset with no drawn accent is planned to get `accents[crc32(id) % count]`. A manifest asset's `accent` records the accent it was drawn with, and wins. |
| `palette.proposals` | `{"version": 1, "proposals": [{"id", "at", "status", "note", "changes", "notified"}]}`. The dashboard never edits the palette: it appends a proposal, and the generator records its status (`proposed`, `sampled`, `accepted`, `rejected`). |

## Several projects

A `projects` list makes one dashboard for several stores. Each entry takes the keys above plus `id` (lower-case letters, digits and dashes; it is the URL), `name`, `store`, `bulk` and `profile`. `fleet` and `device` sit at the top level and are shared. A top-level `bulk_root` gives a project with no `bulk` the folder `<bulk_root>/<project id>` ([bulk storage](runner.md#bulk-storage)); its runner must take the same folder. With a `projects` list, `--store` is an error and `THURCAST_STORE` is ignored.

```json
{
  "projects": [
    { "id": "meadow", "name": "Meadow", "store": "~/stores/meadow", "profile": "meadow-style" },
    { "id": "harbor", "name": "Harbor", "store": "~/stores/harbor", "profile": "harbor-style" }
  ],
  "bulk_root": "~/bulk"
}
```

## Fonts

The page sets its titles in Bricolage Grotesque, its text in Inter and its numbers and paths in JetBrains Mono. The dashboard serves all three itself, so the browser and the desktop app draw the same type without a network. They are in `dashboard/web/fonts/`, each with its SIL Open Font License, and the build copies them to `dist/`: Inter 4.1 and Bricolage Grotesque 1.001 as variable fonts, and JetBrains Mono 2.304 in regular and bold. Bricolage Grotesque has no tagged release upstream, so its woff2 is converted from the file in the Google Fonts repository (`ofl/bricolagegrotesque`). To update one, take the woff2 and the licence from the font's latest release and keep the file names.

## Look

The ground is graphite in four tones (`--g0` to `--g3`). Surfaces differ by tone, not by outline. Coral (`--coral`) marks the one main action of a page and nothing else: every page holds exactly one coral control at rest, except two tabs of Ideas, which have none because an agent changes them: a board that holds ideas, and a direction in force with no proposal. When the action cannot run, it stays coral, disabled, with the reason beside it. The current place is a quiet tone with a marker in the project's colour. Three motions, all stopped under `prefers-reduced-motion`: what waits for you breathes, an asset turns under the pointer and a decision stamps. Review at zero and a project with no asset each draw one sentence and one button (`dashboard/web/empty-state.ts`).

## Words

Every page and the `thurcast` command use the same words, so that what a person reads on the page is what they say in an agent's chat.

- **A job or an asset** has one of six states, written this way: failed, waiting for you, running, queued, blocked, done. `web/states.ts` holds the names, the order and the chip (`stateChip`), and the chip of a blocked job carries its reason.
- **A batch** has the standing `thurcast status` prints: on hold, ready to start, waiting for you, waiting for a machine, running, refused, stopped, failed, done.
- **Waiting for you** is the one head for what needs the person, and its count is the Review queue's on every page.
- **A name** on a card is the text the command accepts: the asset id, the batch name, the idea's short name. It is in the mono face and can be selected.
- **Wanted** is the word for an asset that waits on the asset list and is not created yet. It is not a state and has no chip.
- **A failed step says what happens next**, and the command for the chat: a failed job is tried again by the next run (`thurcast batch run BATCH`), unless its batch is stopped, on hold or refused; a check that did not pass is not repeated by a new run and needs a rerun with other settings (`thurcast batch rerun ASSET STAGE --set KEY=VALUE`). When later batches made all that the batch has left, it names them and gives no command.
- **An agent's work** is marked "by" and the agent's name.
- A control that an agent's chat replaced is removed, not kept beside its command.

## Places and routes

The menu is an icon rail with the project's mark, the six places (Ideas, Pipeline, Review, Assets, Activity, Settings) and the machine pulse, one button that opens Activity › Machine and spend; the project switcher sits at the top of the page. It lists each project with its mark, its waiting count and up to three pictures, and keeps the page you are on when you switch. The waiting count is the Review queue's, the same number the Review badge, the Pipeline's next decision and the tab title show. Ideas (`/ideas`) is where a project starts: a [board](direction.md#what-the-board-shows) of images, GIFs and written [ideas](direction.md) to look at and decide on. An agent adds and edits them with [`thurcast idea`](direction.md#ideas), and the page has no field for that. First on the board, "Waiting for you" links to a direction to confirm and to the Review queue with its count; the line is absent when nothing waits. A group with an asset is a row: its ideas, newest first, twelve at a time, beside the assets that come from them. The ideas of every group with no asset share one dense grid, "No asset yet", where each card names its group. The search and the state narrow the board, and the search also finds a group by the name of its assets. A row folds, which the browser remembers, and Mark group ready is the one action on a group. An idea opens in a panel, a full sheet on a phone: it shows the idea as text, the assets that come from it and Copy for the chat, and More holds Draft or Ready, Lead the direction and Remove. Reading needs no secret; the first decision asks for it, and with no `fleet.access` in the config the board says that changes are off. Only a person marks an idea ready or makes it lead. The [Direction tab](direction.md#the-direction-tab) shows the direction in force and a proposal as text, marks what the proposal changes, and lets a person confirm or dismiss it; a dot on Ideas in the menu says one waits. An agent proposes and changes a direction with `thurcast direction`. Settings › Style shows the direction in force and links there. The board reads the library again every 5 seconds, so an idea an agent adds shows up by itself. On a phone in portrait the places are a bottom bar, each with its name, and the top bar holds the mark, the project's name and the machine, and stays on screen as the page scrolls; the switcher opens as a sheet from the bottom. Settings has one page per concern. Activity has three tabs: Runs, one row per asset with 25 assets at a time; Findings (`?tab=qa`: one row per finding that opens its card, Open, Closed and Accepted as a segment, the other filters behind Filters); and Machine and spend (`?tab=machine`: the spend, the local GPU and the runner, then folds for the rented GPUs and the spend per account, the GPU and the queue, the coverage by kind and the device details). Projects and storage gives each project one row with its store and its size; its profile and folders sit behind Edit. The old Runs address and `#runs` open Runs; the old Monitor and Overview addresses, `#gpu` and `#rentals` open Machine and spend with that fold open. `thurcast capabilities --json` and `GET /api/capabilities` list every page, file, command and route, so this page does not. There is no page of agents: a person talks to their agent in its own program, and the page is for looking and deciding. The old addresses of the Agents page open Pipeline, which says so once. Every For agents panel (file, CLI, API) on every page is one fold, closed at rest. A tile on the 2D side of Assets shows a picture of the asset, such as its concept or its final image, and its first letter while it has none. The small pictures are kept in `~/.cache/thurcast/thumbnails` (under `$XDG_CACHE_HOME` when it is set), about 256 MiB at most, the oldest removed first; the folder can be deleted at any time. Assets filters by state with one 6-segment control (All, Waiting, Running, Blocked, Failed, Done); Queued, the review status and QA sit behind Filters, and the kind is a menu beside the search when the project has more than one. [2D and 3D](#2d-and-3d) are two tabs. [An opened asset](#an-opened-asset) fills the window.

### 2D and 3D

Whether a result is 2D or 3D is read from its files (`core/src/result-type.ts`), so nobody fills it in: a stage that makes or judges a model file is 3D, any other picture is 2D. An asset is on the 3D side when it has a model. It is on the 2D side when it has a picture result, or no model yet. An asset with both is on both sides, and a mark on its card opens the other one.

| Where | What `type=2d` or `type=3d` in the address does |
| --- | --- |
| Assets | Picks the tab. Without it, 2D is shown, or 3D when the opened asset has only a model. A 3D card shows the [preview of its model](#preview-of-a-3d-model). |
| Review | Keeps only those results. Without it everything that waits is shown, so no decision is hidden. The switch appears when the shown list holds both types. |

`kind=` narrows both tabs. `thurcast asset list --type 3d --kind KIND` gives the same list with absolute paths and the names of each model's animations, and `thurcast status` counts both sides.

`thurcast asset add-model ASSET MODEL.glb --still RENDER.png` adds a model made elsewhere. It copies the files into the asset's `references/` folder and queues a batch of one `game` stage that runs in-process, which gives the result a round, a place on the board and a review. The `.glb` must hold its textures and buffers. A model packed with Draco, Meshopt or KTX2 is refused, because the viewer has no decoder for it.

### Preview of a 3D model

```text
still in the cache of this computer ──► shown
        │ none
picture the model was made from, "The picture, not the model yet" ──► the model joins the line
        │ none
placeholder that says why
```

`dashboard/src/model-previews.ts` decides it, for the cards of Assets, Review and Ideas and for `small` in `GET /api/asset-versions`. Each answer carries the address and the words, so a card asks only for its image, as it scrolls into view.

- The card shows the model of the asset's current version: the newest version that has a model and no step that failed, stopped or is running, unless a person [kept another](pipeline.md#the-current-version). The version line marks the current version by the same rule, for any result. It also counts queued work, so the two can differ while the retry of a failed step is queued.
- Every still is drawn by the same maker, the [`still` operation](blender-worker.md#still) of the Blender worker, on a transparent ground. The page puts the same ground, `--preview-ground`, behind all of them. A render recorded with a model stays in the store and in the asset's versions, but no card shows it.
- The line draws one model at a time with the [Blender worker](blender-worker.md#still), at the lowest priority and on the CPU, so it never takes the GPU from a stage. A request never waits for it: it gets the picture, and open pages receive a `still` event on `/events` once the still is made.
- A still is made once for each model file, by its sha256, and again when the maker changes. A model with a glow texture has its own maker name, `look-2-glow`, so when the look of glow changed only those models were drawn again. The stills of the first maker are removed when the next one is drawn, and deleting the folder is always safe. `mesh.glb` is drawn for its textures. Over 256 MB, the untextured `coarse.glb` beside it is drawn instead.
- A card that keeps the picture says why: the model file is not on this computer, it is too large, Blender is missing, or Blender's own error. A model Blender could not draw is not tried again until its file changes.
- `thurcast asset stills [ASSET...]` makes the one of the model of each asset's current version ahead, also for a model that came with a render: one PNG per such model more than before. `--again` retries those that failed.

The files are in `~/.cache/thurcast/model-stills` (under `$XDG_CACHE_HOME` when it is set), outside the store. See [derived files](store-contract.md#derived-files).

### An opened asset

On Assets, an asset opens over the whole window: its picture, or the model of its newest version, else the one its card shows (read through `GET /file/PATH`) in the [3D viewer](#3d-viewer). `?asset=NAME` opens the same view directly.

| Control | Key | What it does |
| --- | --- | --- |
| Close | `Escape` | Returns to the list at the same place, as the browser's Back button does, however many assets were seen since. |
| Previous and next | `K` and `J`, or the left and right arrows on a picture | Goes through the list as it is filtered. |
| Details | `I` | Shows or hides the steps of the shown version, the pictures of every version, where the asset came from and the commands: beside the asset, or in its place on a phone. An address with `stage=` opens with them shown. |
| Older and newer version | `P` and `N`, `Home` and `End` | Shows the version before or after, the oldest or the newest. A filter on the row narrows them. |
| Compare versions | `C` | Puts two versions side by side. Shown when the asset has two versions or more. |
| Regenerate… | | Makes a new version from what is wrong with this one. See [Regenerate](#regenerate). |

**Steps.** Details starts with one line of the steps that made the shown version, in the order they ran. Each step has its picture, its name, its state and three facts: the model and its short revision (or the tool and its version), where it ran with its GPU, and its time and cost. A fact no record holds reads "not recorded". A step made elsewhere reads "made outside Thurcast", and a step the version took over reads "kept from Version N". On the newest version, the steps that wait to run follow. Pressing a step shows what made it under the line: the full revision, the licence, every recorded setting, the machine and the memory used, what the cost counts, who started it and when, and the comment it answers, then its files, its log, Rerun from here and Run only this step. A step with many files shows how many there are and the first six, and one press shows the rest. A step you ran with `thurcast step run` has the name you gave it.

**Versions.** With two versions or more, a row under the asset lists every one from the oldest to the newest, with a small preview, its date, its state and one line: the comment that led to it, else the first thing that changed. The current version has a white edge and the word "current". A version that failed or was stopped keeps its place with "no result". A model shows the same small preview as its card, with its words when it is not the model itself. The state is printed as the version line gives it, such as "replaced by Version 3". Pressing a version changes the picture or the model, the lines under the row and the steps together, and `version=N` in the address keeps it. A model keeps its angle and zoom from one version to the next. A version without a model shows its picture.

The lines under the row say, for the version on show, its tries, which clips its model added, replaced, kept or lost since the model before it (**Moved**), what changed from the version it started from, why, and what made it. A failed version says its fault. A fact no record holds reads "not recorded", and a link opens every step in Details. The head of the row counts the versions and offers those with a model, those with clips, the approved ones, and the failed or stopped ones. The row reads `GET /api/asset-versions` once for all versions, asks only for the previews in view, and reads the steps of the version on show.

**Make current.** An older or newer version that has a result and is not the [current version](pipeline.md#the-current-version) has **Make Version N current…**: in the bar, or under the row on a phone. The page first says what will use that version and what stays, and changes nothing until you confirm; `Escape` and Cancel close the words. Afterwards the row marks the new current version, and the lines under it say when you kept it, in which chat session or Fleet Task when an agent recorded it, which versions are newer and whether it is approved. **Undo** puts back what was current before, and **Follow the newest again** ends the choice; it stays there for as long as the version is kept. When a newer version is made later, the bar names it. Nothing is approved, deleted or run. The page sends `POST /p/<project>/api/asset-current`, the same change as `thurcast asset current`, and an open page shows a choice made in a chat by itself.

An address with only `model=` or `stage=` opens the newest version that holds that file or that step, and an address with none of them opens the [current version](pipeline.md#the-current-version). Rounds keep their stored names in addresses and files; the page names versions and batch titles instead.

**Compare.** `compare=1-2` in the address shows the results of the two versions side by side, as pictures (a 3D model shows its render, or without one the last picture before it) or, on the 3D side when both versions hold a model, as two 3D views with one camera: turn, move or zoom either and the other follows, and a key of the viewer changes the look of both. Both have one clock too: a clip played, paused, stepped or moved on one side is at the same time on the other. When its two lengths differ, the longer one sets the clock and the shorter one waits at its end. The row of versions picks the two: a click takes a version for the left, `Shift` and a click for the right, `P` and `N` move the left one, and **Swap** changes the sides. Under them comes each step with what differs: the words added to and removed from a prompt, other settings old → new, model, place, time and cost. A step with nothing changed reads "same settings", and a kept step appears once. With three versions or more, a list on each side picks the version. `Escape` and Close return to the asset. The page reads `GET /api/asset-steps` and `GET /api/asset-compare`, the same reports as `thurcast asset steps` and `thurcast asset compare`.

### Regenerate

**Regenerate…** on an opened asset opens a sheet for the asset and the version on show. On the Assets list, tick several assets and press **Regenerate…** to give them one comment. The rules are those of [thurcast asset regenerate](regenerate.md). "What is wrong?" is required. Then choose:

| Choice | What happens |
| --- | --- |
| Ask my agent to work out the changes | The comment is recorded as a request. Nothing is queued. |
| Same settings, another seed | The new version is queued and run at once. |
| I change the settings myself | The recorded settings of each step that can run again become fields. Only the ones you changed are sent, and the new version is queued and run at once. |

**Start from** keeps the steps before the one you pick. The plan says for each step whether it runs again, is kept, waits or cannot be repeated, with the reason, and where it runs. For several assets the cost is on top and the plan of each asset is folded.

When a step rents a GPU, the plan shows the expected cost and the limits, and the button reads **Queue on hold**. Nothing is rented until you release the batch on Activity and start a run. A new version that rents nothing starts alone: other batches in the queue stay there. It stays queued, and the page says why, when another run works on the store, when a step may rent a GPU, or when several assets with different steps need a batch each. Nothing is approved: every result waits for its review.

`Escape` closes the sheet and keeps what you typed until you leave the page or open the sheet for other assets. An open request shows as a line on the asset, and **Withdraw** closes it. Only a person can send from the sheet or withdraw: the page uses `POST /api/regenerate` and `POST /api/regenerate/dismiss`, and both refuse an agent.

### 3D viewer

One viewer (`dashboard/web/turntable.ts`) shows every model: an opened 3D asset, a 3D result in Review, and a model file of any stage through its Show in 3D link, which `model=PATH` in the address keeps.

| Control | What it does |
| --- | --- |
| Turn, zoom, move | Drag, scroll or pinch, and right-drag or two fingers. Buttons on the stage zoom, move with one finger, reset and fill the window. With the model focused: the arrows turn, Shift and an arrow move, `+` and `-` zoom, `0` resets. In full screen no key reaches the page behind, and Escape leaves it. |
| Front, Side, Back, Three-quarter | One press gives the view. |
| Texture, Colours, No texture, Mesh only (`1` to `4`) | The surface as made, its flat material colours, plain grey under the same light, or the lines of the mesh alone with no surface behind them. Texture and Colours are offered only when the file has them. |
| Triangle lines (`5`) | The edges of the triangles over the surface. |
| Parts and more | Each part with its triangle count, to hide or show. The skeleton and back faces appear only when the file has them. |
| Animations | Each clip of the file by its name: one press plays it from its beginning, and the chosen one is marked. Another version of the asset goes on with the clip of that name at the same time; a version without it stays at rest and says "Version 3 has no clip walk". A model without clips shows no such row. |
| Play or pause (`Space`), previous and next frame (`,` and `.`), the time bar | Stops at any moment and goes frame by frame, at the rate the file's keys fit: 24, 25, 30 or 60 a second, else 30. With the bar focused, the arrows step by a frame. |
| Loop, speed | Loop starts as the file says, in `extras.loop` of the animation, else on. With it off the clip stays at its end. Half and quarter speed stay for the next clip. |

The view, triangle lines, back faces and skeleton choices stay from one model to the next, in the browser. An asset with several versions lists them above the model. One press shows another version from the same side, at the same zoom and with the same look, so the difference stands out.

A list beside or under the model gives its triangles, vertices, meshes, materials, textures with their size, bones, animations, dimensions and file size. It counts what is drawn, so a mesh used twice counts twice, and says so when the file has no texture, bones or animations. Dimensions are in metres, the unit of a `.glb`. three.js and the model load only when a model is opened and are freed when it closes. The model turns by itself until it is handled, and again after a reset, but never under reduced motion or off screen, and nothing is drawn while nothing moves. A clip never plays by itself, and playing one holds the camera still.

`CAPABILITIES` in `core/src/capabilities.ts` lists each capability once. `test/capabilities.test.ts` reads the routes from `src/server.ts` and its sub-routers, and the verbs from both command lines. It fails when a route or a verb has no entry, or when an entry names something that does not exist. A route that only the page uses goes in `PAGE_PLUMBING`, and every POST route needs its body in `POST_BODIES`. `test/docs.test.ts` fails when a doc names a route that is not in the registry, or links to a missing file or heading.

An asset's state is the first of failed, waiting for you, running, queued, blocked and done among the steps of its latest run; it is waiting for you before any other state when [Review asks](pipeline.md#what-review-asks-for) for one of its versions (`assetChip` in `core/src/workflow-graph.ts`). Each state's colours are four tokens in `:root` of `web/app.css`, and `test/state-tokens.test.ts` fails on a state rule that has a colour of its own.

### Pipeline page

The steps on the page are the ones batches ran or run, so a batch of any step shows, and a store with no batch shows none. The page draws what it has first. The track waits for one small report, and each address is read once per load:

```text
GET api/summary ─► steps, counts, reasons, next decision ─► GET api/paths?pictures ─► pictures
                                                                       │
                                        a step opens ─► GET api/workflow/graph?row=STEP ─► its asset list
```

- **A line of steps** per [path](pipeline.md#paths), in the order of their `needs`. With several paths each line has its label above it, and `no approval asked` beside the label when none of its steps has an owner gate. A step shows up to three assets, where its jobs ran, its counts, why it is blocked and since when a rented machine gives no answer. A step is gold, with a diamond, while at least one of its jobs waits for you. A step is dim when it is blocked and none of its jobs ran.
- **Pictures**: a step that makes 3D models shows the preview the Assets page has of the current model of each asset, and so does Finished. An asset with no picture and no preview shows its first letter.
- **Your next decision**: the first asset of the Review queue with its picture, or the preview of the model that waits, and the button that opens Review.
- **Finished**, **Failed** and **Blocked**. Failed counts the failed jobs, as the steps and `thurcast status` do, and says which job failed, why and what happens next. A batch that was refused is counted beside it as Refused. Blocked gives each step's reason. An error is cut to one line, and `show all` opens the rest in place. A run that rents a machine says so beside its command and names the steps that need one, with the projected cost of `thurcast batch run BATCH --dry-run`, or `cost: see the dry run` when no price is known. A batch that [a newer one replaced](pipeline.md#paths) is not offered again: the panel names the newer batch. Neither is a batch when all it has left has a newer result: the panel names the batches that made them. Activity and Assets say the same, and give no cost.
- **The step panel**: pressing a step shows what it made, where it ran and the assets that are at it now. It changes nothing.

The stages editor is gone. Its old addresses open this page with one line that says so and links to Assets. On a phone in portrait the steps are stacked.

Three facts are not on this page. A command shows each:

| Fact | Where it is |
| --- | --- |
| The rounds of an [adapter loop](adapters.md): the kept one and the approvals to the next | `node core/src/cli.ts adapters --store STORE`. The batch of a round is on Activity like any batch. |
| What a stage would cost | `thurcast estimate only ASSET STAGE` for one asset, `thurcast batch run` lists every ready batch with its cost and starts nothing. On the page, Run only this stage asks with the estimate. |
| How many jobs of a step this machine runs at once | `slots` of each step in `thurcast run list --json`. The running jobs are counted on the step and in `thurcast board show`. |

- The summary carries `track`: the lines with the counts and reasons of each step, and the first failures. It also carries the next decision, so a live update moves them without a request. The page reads `GET api/paths?pictures`, the assets each step names with their pictures, again only when an update says something else than what it shows, or when a hidden tab comes back.
- `GET api/steps` takes `stage`, `batch` and `state`, each more than once. It answers the assets that have a step of that name and state in that batch, each as the whole report gives it. `state` is one of the six states of a job. The page does not read it.
- `dashboard/test/pipeline-load-browser.test.ts` holds the page to this on a store of 564 assets: the reports, their bytes, and the settled page.

### Requests of an open page

- An open page has one request in flight for each address: whoever needs the same address shares its answer. A read made after a write is answered, or after a live update that changed the summary, is a new request.
- A hidden tab closes its event stream and its timers ask nothing. Decisions that wait to be sent are still written. When the tab is shown again, the page connects once and reads what it shows again. The settings pages do not, to keep what was typed in them.
- `dashboard/test/one-request-browser.test.ts` counts the requests.

## Agents and spend

A pick, an approval, a redo or a stage run counts as an agent's when it carries the `x-thurcast-task` header or does not come from the page (no same-origin `Origin`). A pick, an approval or a redo that names a Fleet Task is refused here: it needs [the words of the person](pipeline.md#the-words-of-the-person), through the command. Any other is queued either way, and the answer has `estimate` when it would rent. An agent's answer also has `warning` when its own run would be refused a machine: `rentals.agentCap` is checked [when a machine is rented](rental.md#estimates-and-the-agent-cap). A person on the page is asked to confirm with the estimate first.

Only a person starts a run on the page, with Start a run on the Pipeline page or with [Regenerate now](#regenerate), and that run is not held to the agent cap. `POST /api/runs/start` runs the batch its `batch` names or, without one, every ready batch that rents nothing. A batch whose work [later batches made](pipeline.md#work-that-later-batches-made) is refused by its name with 409 and the names of those batches, and left out otherwise; the page cannot start it, only `thurcast batch run BATCH --again` can. The dialog lists each ready batch that rents apart, with its cost and its own **Start only this**, which opens the plan of that one batch; when the only ready batch is one that rents, the dialog opens on its plan at once. The page sends that batch's name. The Start a run dialog plans as `batch run --dry-run` does: a batch that is refused is named and stops no other, a redo that waits in a done batch counts, and a job that needs a busy local GPU waits for it. The run then starts `batch run` detached, with the person's name in `THURCAST_RUN_STARTED_BY` for that one process, and answers started once that run holds the runner lock or has exited with code 0. A run that exits with another code fails at once; one that has done neither after 10 s is stopped, and the dialog says it did not start. `THURCAST_RUN_LOCK_WAIT_MS` sets another wait, in milliseconds, from 1 to 60000.

## Who may act

```json
"fleet": {
  "access": { "secret_file": "~/.config/thurcast/fleet-secret", "tailnet_logins": ["someone@example.test"] },
  "audit": "~/.local/state/thurcast/fleet-actions.jsonl",
  "actions_per_minute": 20
}
```

- A login in `access.tailnet_logins`, read from `Tailscale-User-Login` only on a connection from loopback, which is where `tailscale serve` connects from.
- A caller sending the content of `access.secret_file` as `X-Thurcast-Secret`. The file is read on every request, so it changes without a restart. The page asks for the secret at the first action and keeps it in the browser's local storage, for every tab and later visits, until **Forget the secret** on Settings › Access and limits; untick **Keep it in this browser** to keep it for one tab. A secret the dashboard refuses is dropped at once. Anyone who can use that browser profile can read it.
- The [desktop app](desktop-app.md), with the launch token it passes in `THURCAST_APP_TOKEN`.

These requests also need `X-Thurcast-Fleet: 1`, which another site cannot send without a CORS preflight the dashboard never answers, plus JSON and the page's origin. At most 20 settings changes and run starts go through a minute (`actions_per_minute`), and every action is appended to `audit` without its text. The other `fleet` keys of earlier releases (`command`, `labels`, `orchestration`, `terminal_view`, `terminal_input`, `templates`, `spawn`) are ignored: the dashboard opens no terminal and starts, steers or lists no agent.

The trust boundary is the machine's user account: any process of that user can already read the secret file. Another user on the same machine could connect over loopback and forge `Tailscale-User-Login`, so on a shared machine leave `tailnet_logins` empty and use the secret alone. Only `tailscale serve` may forward to the dashboard over loopback. `GET /api/settings` shows store and config paths to whoever reaches the port.

## Setup wizard

With no config, no `--store` and no `THURCAST_STORE`, the server starts anyway and serves only the wizard at `/welcome`. It shows install and login commands to copy and never downloads or runs an installer or sees a credential. Its progress is kept in `onboarding.json` beside the config. Creating a project appends it to the config's `projects` list, written whole and renamed, and is refused when the folders overlap another project's, are not empty, or the config describes a single store. The new project then opens on Ideas.

## Starting a project

A new project opens on an empty Ideas board with one button, Copy for the chat, which copies the start of the sentence that asks an agent for the first ideas. The usual order is:

| Step | Page | Command |
| --- | --- | --- |
| Add ideas | `/ideas` shows them; a person marks them ready | `thurcast idea add`, then `thurcast idea ready` once the person said so |
| Confirm the direction | `/ideas?tab=direction` | `thurcast direction draft` and `direction propose`; a person confirms |
| Create the first assets | `/ideas?tab=assets` | `thurcast asset propose`; a person creates from the list. `thurcast asset create` queues one asset |

Marking, confirming, creating and starting a run on the page need one of the callers in [Who may act](#who-may-act). In a config with no `fleet` block, that is the desktop app alone.

No step is required: assets can be created without an idea or a direction. Creating queues the previews; Start a run on Pipeline draws them. [Ideas and artistic direction](direction.md) lists each file, command and route.

## Settings

Settings has four pages: Style for the project, then GPU rental, Projects and storage, and Access and limits for every project. The project's store and bulk folders are on Projects and storage.

Access and limits (`/settings/access`) shows who may act, whether renting is on and up to what ceiling, the agent cap, and the audit file with the rate limit. It changes nothing itself: renting is changed on GPU rental, the agent cap with `thurcast rental agent-cap USD`, and the rest in the config.

Style, GPU rental and Projects and storage show what is set first and open an editor only on request. Style shows the palette, the glowing accents, the profile and up to four pictures of each kind; the colour pickers and the proposal open behind Edit palette or Propose a change. GPU rental shows the renting switch, the spend against `rentals.ceiling` and each account's enabled switch. An account is added in a dialog, and its key, test, order, ceiling and removal are in its row menu. The store ceiling opens in a dialog behind Change the ceiling; an empty amount removes it, and nothing is rented without one. Projects and storage shows each project with its mark, its folders, its asset count and up to three pictures; the folder changes open behind the project's Edit, and the default bulk root behind its own fold.

A folder change writes `store`, `bulk` or `bulk_root` in the config and never moves, copies or deletes a file: a synced store loses its server copy of any file moved out of it, so moving is left to the person. The previous config is first copied to `$XDG_STATE_HOME/<config folder name>/config-backups/`, never beside it. A change is refused while a run of the project holds the runner lock or one of its batches runs or waits.

Renting is switched on, and the store ceiling set, only by a person, on the page or with the [commands only a person types](rental.md#commands-only-a-person-types): `POST /api/settings/rentals` with `enabled: true` or a `ceiling` is refused with 403 when it names a Fleet Task or does not come from the dashboard page, and a body with both is refused with 400. Test on an account asks the provider to check the key and rents nothing. An account cannot be switched on without a key, and one with an instance not deleted on record cannot be removed.

Each account's key is its own keychain entry; the older single key lives under `service thurcast kind rental provider runpod` and still serves the first RunPod account. `thurcast run` reads the same entry when `RUNPOD_API_KEY` is unset ([rental](rental.md#settings)). The key goes to `secret-tool` on stdin, never in an argument, file or log; `THURCAST_SECRET_TOOL` names another program. The settings actions need one of the callers in [Who may act](#who-may-act) and a `fleet` block in the config: without one they are refused, for the desktop app too.

## Review page

Review opens on everything that waits, as one run: the pictures first, then the 3D results. **All**, **2D** and **3D** choose the group, each with its count. In a group with several steps, one filter per step narrows it, by the name its batch gave it; a step with nothing to list is not shown, and a second click on the filter gives the whole group again. The count of the selected filter, the "n of m" beside the picture, "To decide m" and the line under the title ("All: 8 decided, 19 waiting for you, 1 failed") are the same number. What waits drops as soon as you decide, and Undo gives it back; what is decided goes up when the decision is written, after its 6 seconds of Undo. The numbers are the same after a reload and in another browser. `thurcast status` and `thurcast gate list` count the same decisions, without the results that wait only for QA. The Review badge in the menu counts only what waits for you.

A person decides at most two things about an asset: its picture, and its 3D result. The 3D result is the last model of a version that its batch asks a person about, once no later model step with an owner gate is still to run. An asset that stays 2D has one decision. An owner gate between the two asks nobody and still holds: its result reads `nothing asked, not continued`, is listed with the results left out, and opens there to be decided all the same. Review asks only for the newest version of an asset that has a result: the newest picture, and the newest model. An older version that still waits is neither approved nor rejected: it reads `replaced by Version N`, and no count of what waits includes it. A version a person keeps as the current one is asked for first, and the newest one after it. A new picture replaces no model, and a new model no picture. The approval of a 3D result settles every waiting picture drawn before it, in its version or an older one, also designs of which none was picked yet, and no picture drawn after it. The settled ones say so: they read `covered by the 3D approval of Version N`, no count includes them, and nothing is approved in their name. A newer version replaces an older result once it asks for a result of its own, or has made that step or a later one; until then, and when it failed or its batch was stopped or refused before a decision, the older one still asks. The rule is in [what Review asks for](pipeline.md#what-review-asks-for). One line says how many results are left out, and its link (`/review?show=replaced`) lists them, each with its date and an Open link to decide it all the same.

Going on without the picture, one item for a picture and its model, and approvals from a chat are in [what Review asks for](pipeline.md#what-review-asks-for).

When the approval of a model also decides a picture, the page says so before the button: `This also approves the picture.` with the picture beside it, or `This also settles STAGE of ROUND without approving it.` for a choice that is still open. In the grid the tile says it under the name, and the bar counts them for the selection. The message with Undo names the picture too. `GET /api/inbox` lists these pictures as `decidesToo` on the item, and `GET /api/steps` on the step.

The newest round comes first; the images of one round keep the order of their batch. A new result joins an open page by itself: a newer version takes the place of the older one in the list, any other goes to the end of its step until you open Review again. The image you look at and the note you type stay, also when a newer version replaces that image: the page then says so, and a decision counts for the image shown. A hidden tab asks for nothing and catches up when you come back to it.

There are three lists, each with the count of the chosen group or step:

| List | What it shows |
| --- | --- |
| To decide | The images that wait for you, in the grid or one by one, as below. |
| Decided | The last decision a person recorded about each asset and step, newest first, also at a step whose batch asks nobody: its picture, stage and round, the decision (approved, redo or QA passed), who recorded it, when, and its note. A redo that has not run yet says that it waits for a run. |
| Failed | Each image whose stage or automatic check failed: its stage, its batch and the recorded reason, with the next step. |

On an approved image in Decided, **Ask for a redo** opens the note, then asks you to confirm the estimate, then records the redo at once, with no Undo. In Failed, the next step is the one Activity shows for the batch: Try again opens the Start a run dialog, and nothing starts before you confirm there. A failed check links to the page of the asset, where you change its settings and queue it again. With no next step, the row links to Activity. Failed lists each failed step of the version that [Review asks for](pipeline.md#what-review-asks-for), also when its batch asks nobody about that step. `thurcast status` counts failed jobs, and Review lists the failures of what it asks about, so a failure of a version that a newer one replaced is in `thurcast status` and on Activity only. The address keeps the group, the step and the list (`/review?type=2d&list=STEP&show=decided`); with `list=STEP` alone the group is the one of that step, or 2D first when the step has both. When a step empties while you work, Review goes on with the rest of its group; an address that names only a step with nothing waiting shows everything. A link to an asset that no longer waits leads to its list.

In To decide, the switch **One by one / Grid** (key `G`) changes the view, and the browser remembers it per project. Until you choose, a list opens in the grid when every image in it is 512 px or smaller on both sides, and one by one otherwise. A link to one asset (`/review?asset=ID`) always opens that asset one by one. A list has no grid when a decision in it needs a choice (a design, a seed or a shape try) or an item has no picture.

One by one, the panel beside the picture says where the image is in the list and its size in pixels ("3 of 19 · 1024 × 768 px"). It also shows what the store recorded about it, and shows nothing for what is not recorded:

- **The earlier round**, for an image that was redone: what the redo asked, word for word ("Round r1-2 asked: …"), and the picture it was asked on.
- **The subject**: the picture the image was drawn from, or the text when it was drawn from words only. A picture that only lent its style is not a subject.

To compare in place, click the thumbnail of the subject or of the earlier round: it takes the place of the image in the large frame, under a label that names it. Click it again or press `Escape` to go back, or keep it pressed to look only until you let go. A decision always applies to the image, whatever the frame shows. A click on the large picture opens it at full size in the viewer, where the decision keys do nothing. The strip below holds every waiting image of the list and scrolls sideways.

| Key, one by one | What it does |
| --- | --- |
| `←` `→` | Move along the list |
| `C`, held | Show the earlier round, or the subject when there is none |
| `Space` | Open the picture at full size; `Escape` closes it. When `Tab` put the focus on a button, press that button; on a thumbnail to compare, `Enter` compares and `Space` still opens the picture |
| `A` | Approve |
| `R` | Put the cursor in the redo note |
| `Z` | Undo the last decision |
| `G` | Go to the grid |

On a phone, Approve and Ask for a redo stay fixed above the menu. The first tap on Ask for a redo opens the note, the next one sends it.

The grid shows every waiting image of the list. Each tile shows the image large and, in its corner on a dark ground, at the size it has in the game: 48, 64 or 96 px, 64 at first, remembered in the browser. The pictures are thumbnails and load as you scroll. A tile of a 3D model that does not show the model is marked "picture" or "no preview", and its tooltip says why.

| To do this | Do that |
| --- | --- |
| Select or deselect an image | Click or tap it |
| Select a range | `Shift` click its last image |
| Select the whole list | Select all N |
| Clear the selection | `Escape`, or Clear |
| Open an image one by one | `Enter` or double-click |
| Approve the selection | Approve N, or `A` |
| Ask for a redo of the selection | Ask for a redo of N, or `R` |
| Undo the last decision | Undo, or `Z` |

A redo of several images takes one note, which each image gets, and one confirmation with the estimate for the whole selection. Nothing is sent before you confirm.

After Approve or Ask for a redo, in both views, the images leave the list and a bar offers Undo for 6 seconds. The decision is written when the bar closes or when you make the next decision. Undo puts the images back, selected as they were, with the note. When you have typed another note since, your selection and that note stay instead. Picking a design is written at once: its history has Restore.

```mermaid
stateDiagram-v2
  [*] --> Waiting
  Waiting --> Held: decide
  Held --> Waiting: Undo
  Held --> Sent: 6 s, the next decision, or the page is left
  Sent --> Recorded: the dashboard confirms
  Sent --> Waiting: it fails, with an error that counts the images
```

Closing, reloading or hiding the page during the 6 seconds writes the decision; it does not drop it. When a write fails, only the images that were not recorded come back, and an error that stays until you close it says how many. When the dashboard does not answer at all, the error says that the page could not check, and the next visit does. When the page closed before the dashboard answered, the next visit checks the list and shows the same error for the images that still wait. A browser sends at most 64 KiB from a page that closes, so a decision larger than 60,000 bytes is refused before anything is held.

The page sends every decision of a selection in one request, `POST /api/stage-reviews/bulk`, and gets back the images that were refused, each with its reason. `POST /api/stage-reviews/bulk/estimate` takes the same body and records nothing. A decision counts only for what was on screen. The page sends `seen`, the first 12 characters of the sha256 of each file it showed: a list in `POST /api/stage-reviews`, `POST /api/decisions` and `POST /api/designs/pick`, and a list by asset in each group of a bulk decision. The dashboard answers 409 and records nothing for an image that was drawn again since. A request without `seen` is not checked: the `thurcast` command sends none, nor does the page when it restores an earlier pick, which shows no picture, or asks a redo of a decided image whose round is no longer in the report. Only the page may send many decisions at once: an agent gets 403 and sends them one at a time, so the rental cap applies to each. `GET /api/inbox?settled=1` answers once the decisions being written are recorded. `GET /api/inbox` gives each item the `width` and `height` in pixels of its largest PNG sides, or `null` when they are unknown. An item can also have `earlier` (`round`, `note` and `pictures`: the round a redo was asked on, what it asked and its picture paths) and `subject` (`{ "picture": PATH }` or `{ "text": TEXT }`: what the image was drawn from); each is absent when the store records none. Each of its groups also has `decided` (`asset`, `round`, `stage`, `picture`, `decision`, `by`, `at`, `note`, and `waitsForARun` on a redo that has not run) and `failed` (`asset`, `batch`, `round`, `stage`, `reason`, and `check` when an automatic check did not pass). A group can have no waiting item; `total` counts only the waiting ones.

## Review decisions

An asset is images told apart by the sha256 hashes in its `manifest.json`. It enters the review queue once QA has reviewed every current view with no open finding. It stays approved while every current image has a hash its approved round had, whatever the round is called now, so a round must never be redrawn in place. A comment on approved views reopens only the views it tags (`@front`, `@back`, …); a comment with no tag, or with text before the first tag, reopens all of them. A view missing at approval time can still be drawn in a new round: the asset comes back to the queue with that view new, and the approval stays in its history.

To answer fast, the page hashes a reviewed or pinned file again only when its size, its modification or change time, or its inode changed, and never keeps the hash of a file written in the last two seconds. The runner and `thurcast status` hash every file every time: they are the authority when the page and a command disagree, for instance on a network or FAT mount that keeps no change time.

The decisions file is the record the generator reads. It is written to a temporary file and renamed, and a file that does not parse is never overwritten:

```json
{"version": 1, "entries": [
  {"asset": "rock", "round": "r2", "views": ["front", "back"], "decision": "comment",
   "comment": "make it bigger", "view_comments": {"back": "no face on the back"},
   "text": "make it bigger @back no face on the back", "reopens": ["back"],
   "at": "2026-12-15T17:02:29+00:00", "notified": {"generator": true}}
]}
```

The latest entry for an asset and round decides. A comment is written first without `notified`, which is added once the notify commands ran. The page has no login: serve it on a private network only.

The page sends each decision with an id made at the click, in the `Decision-Id` header. A repeat of that id gets the first answer and records nothing. Two clicks are two decisions, also with the same words.

A decision with no answer after 30 seconds, or whose connection broke, may be recorded or not. The page then says so in a message that names the image, and beside the image on its own page, in its row of the decided list or above its designs. When another program is recording a decision, the page says so at once: yours is not recorded yet. **Try again** sends the same decision with the same id, so it is recorded once. An answer that comes late still counts. When the connection breaks on a decision of the review queue, the page first reads the queue again: an image that still waits there comes back to be decided, and the message appears only if that read fails too.

Two equal redos of a stage that both wait give one job. A redo asked after the first has run gives a new one.

## Run it as a service

A systemd user unit, `~/.config/systemd/user/thurcast-dashboard.service`:

```ini
[Unit]
Description=thurcast dashboard

[Service]
WorkingDirectory=%h/src/thurcast/dashboard
ExecStart=/usr/bin/node src/server.ts --host 127.0.0.1 --port 8780 --reuse-port
Restart=always

[Install]
WantedBy=default.target
```

```sh
systemctl --user daemon-reload
systemctl --user enable --now thurcast-dashboard
```

A restart leaves a short gap. To redeploy with none, use `--reuse-port`, which binds with `SO_REUSEPORT` (Linux, not macOS) so two instances share the port:

1. Start a second instance with the same arguments under another unit name, such as `systemd-run --user --unit=thurcast-dashboard-bridge`. `systemd-run` does not expand `%h`: give absolute paths.
2. Wait until `ss -ltn` shows two listeners on the port.
3. Restart the main unit and wait for two listeners again.
4. Stop the bridge.

On SIGTERM the dashboard closes its listener at once, so the kernel sends new connections to the other instance, answers the requests in flight, ends its event streams (the page reopens them) and exits within 10 seconds. Keep the overlap short: each instance serialises writes to the decisions file only within its own process.
