# Pipeline

## No pipeline is defined first

A project defines no list of stages. Run a step, and it is recorded: with a [batch](runner.md#a-batch), or with [`thurcast step run`](#plug-in-a-new-step) for a tool of your own. The steps of an asset are what really ran ([versions of an asset](#versions-of-an-asset)), and `thurcast asset steps ASSET` prints them. To redo an asset, [regenerate](regenerate.md) it.

### Where a batch runs

A batch stage says itself where it runs, in `placement`, `gpu`, `account`, `storage`, `parallel` and `timeout_min` ([runner](runner.md#a-batch)). With no `placement` it runs locally.

A pipeline saved by an earlier release, `_pipeline/pipeline.json`, used to fill the settings a batch left out. So that no queued batch moves, they are carried over once:

- **When:** the first time a command, the runner or the dashboard reads or adds to the queue of a store with a saved pipeline. A runner does it as it starts. While one works on the store, or when the store cannot be written, a read only shows the settings and writes nothing.
- **What:** each batch in the queue that is not done gets the settings its saved stage would have filled, in its own file `_pipeline/queue/<name>.json`, only where the batch leaves them out. None of them is part of the job key, so no finished job runs again.
- **Once:** `_pipeline/pipeline-carried-over.json` records it.
- **Not carried over:** a batch that is done, and a batch made later, also one that a new approval at gate 1 or gate 2 makes again from its template. They run where the file or the template says, else locally: write `placement` in a template whose stages rent. A batch added while the carry-over waits for a run to end is placed locally too, and still takes the other saved settings.

The way back: nothing writes, changes or deletes `pipeline.json`, and the release before this one reads it again. The project config keys `pipeline`, `workflow.lanes` and `workflow.gates` are still accepted, and ignored.

The carry-over, `core/src/runner/carry-over.ts`, is the only reader of a saved pipeline. The stages editor in Settings is gone, and its old addresses open the Pipeline page, which says so.

## Icons

A step wears the icon of what it made, a picture or a 3D model, from `RESULT_ICONS` in `dashboard/web/icons.ts`, and a plain one when it has made neither. The icons come from [Lucide](https://lucide.dev) (`lucide-static`, ISC licence, copied to `dist/icons.LICENSE.txt`). The build inlines only the icons it uses, and they draw in `currentColor`, so they take the state colour of what holds them.

## What the commands print

| Command | Prints |
| --- | --- |
| `thurcast board show` | One block per [path](#paths): its label, `no approval asked` when none of its steps has an owner gate, its steps with their counts and where they run, and its batches in the words of `thurcast status`. |
| `thurcast gate list` | Each step that waits for a decision, under the step's own name, first run first, and `no step waits for a decision` when none does. Every gate is the person's. It lists the assets and the pictures their batch made, and the same decisions as `thurcast status`: both list a decision that waits in an older batch too, unless a newer version [replaced](#what-review-asks-for) it, and count each asset once for its pictures and once for its models, as the Review queue does. Under a model it names each picture that the approval decides too, as `thurcast status` does. |
| `thurcast status` | `no approval asked` on the line of a batch when none of its steps has an owner gate (`"approval": "none asked"` in the JSON). |

```console
$ thurcast board show --text
weave to dye (2 steps)
  steps
    weave  1 waiting for you, 2 done, local
    dye  2 queued, 1 blocked, rented
  batches
    rugs-1  waiting for you, 3 of 6 jobs done, $0.40
```

## Paths

`pathsOf` in `core/src/paths.ts` reads the steps report, and `GET /p/<project>/api/paths` serves its answer. A path is the set of batches that share a step name, directly or through another batch. Its steps come from the batches, in the order of their `needs`. A path is named by its one step, or by its first and its last with their count: `weave to dye (2 steps)`.

A step counts each asset once, at the latest batch that has the step, so a job done again is not counted twice. Its counts follow the states of the graph: a QA gate that waits counts as queued, a job whose runner ended counts as running until the next run, and a job that failed stays failed when its batch is stopped, as in `thurcast status`. The line of the batch says who it really waits for. Review can ask about an older batch than the one a step counts: when the newer one failed or was stopped, the older picture still waits. Then the title line and "Your next decision" count that asset, and its step shows the newer job as failed or blocked. A [version a person keeps](#the-current-version) that waits shows on its step as waiting, unless the newer job failed or runs. A step after a gate that a newer version replaced stays blocked on that approval, because a person can still approve the older version.

The line of a batch covers its own jobs, also those that a later batch has too, and says how many those are: `1 taken over by a later batch`. So a batch can show a failure there, or be ready to start, when `thurcast status`, which reads the latest job, no longer lists it. A refused batch has no steps, so it is a path of its own with no word on approval.

`shown` of a step names its first three assets, the ones that need attention first, `percent` is how far its running jobs are, `blocked` gives the reasons of its blocked jobs, and `silent_since` is when a rented machine last answered, once that is too long ago. `where` is the place its jobs ran, from the record of each run (the place asked for, when an old record has none), and the place asked for while none ran; `ran` says whether any did. `failure` of a batch names its first failed job, the error and how many others failed. `replaced_by` names the batch that took its place, when its stop reason does (`replaced by rugs-2: ...`) and that batch exists. `redone_by` names the batches that [made what it has left](#work-that-later-batches-made).

`answers` sums it up: what runs and where, how many assets wait for the person (the Review queue's number), what failed, how many assets are blocked, how many finished (done at every last step they have, one per branch of the path), the first batch that waits, and the spend against the ceiling. The dashboard's answer also has a picture of each asset it names.

### Work that later batches made

A batch that failed, was stopped or released, was cut short or was refused a machine can have jobs left that later work of the same asset covers. Each job is judged alone, against all later results of the asset. There are three outcomes:

| Outcome | When | What happens |
| --- | --- | --- |
| Made again | the store shows that a later result is the missing one | no button and no command; its name is refused; `--again` starts it |
| In doubt | the asset has a later model, and the store cannot tell whether it is the missing one | the same, and the page says which model that is and what differs |
| Still to make | no later model, or the later ones are known to be of other pictures while the job takes the current one, or a person asked for a redo | offered, with the later model named, what differs and the cost |

The jobs that count are those that a run would start or reach after them, as the runner plans it, and each redo that a person asked for. So a check that did not pass, a step that waits for an approval of a result that is already there, one whose given file changed, one that lacks the pinned shape try of its winner, one behind the step where the batch stops, and the steps behind these do not count. A step behind a job that the run makes first does count, also when a person must approve that job in between. A batch is offered when at least one of these jobs is still to make; it then runs whole. It is made again when all of them are, and in doubt otherwise. A queued batch that no run has tried is offered as it is, unless it repeats a job that failed in another batch and the first rule (below) holds it back: then `--again` starts it.

**Each result and each job is judged by itself.** A result that several batches show is one result, named after the batch that made it. It is later than a job when it was made after the job was last tried, after the batch of the job was queued and after the inputs of the job were made. What happened to other jobs does not matter. The tries of a batch are read from its own entries in the journal of the runner: batches with exactly the same job share one record, and a later batch in the same round writes over it. So a try by another batch is no try of this one. When a runner was killed after such a job had finished, its result waits in the job folder and the next run takes it: nothing is made again, so that job does not hold its batch back.

**A later result fits a missing job** when it was not refused, a batch that shows it was not stopped and finished all its steps for that asset with their files in the store, and it is one of these:

- a step of the same name;
- a 3D model under another step name, made by the same tool with the same settings and the same input files in the same roles. The seed and the comments of a redo may differ. A job that still waits for a failed one has no input files yet: it counts when the later batch made the same chain of steps;
- a model [added by hand](dashboard.md#2d-and-3d) with the very picture that the missing job takes (the same file content).

A later model **may be** a job when it does not fit, but nothing tells it apart: any later model, except that a job which takes only the current picture is told apart from models that come from other versions.

**The rule**, which does not depend on the order of the batches: look at all the ways to give later results to the jobs they fit, each to one job at most, that serve as many jobs as possible.

- A job is **made again** when it is served in every one of these ways.
- It is **in doubt** when it is served in some of them only, or when one of them leaves over a model that may be it.
- Otherwise it is **still to make**.

So a model that surely belongs to one job puts no other job in doubt, unless the first rule (below) holds the batch back. One model that may be either of two jobs puts both in doubt, although one of them is surely not made: `--again` starts the batch when the rest is still wanted. `core/test/pairing-rule.test.ts` compares the code with a reference that tries every way, in every order of the batches.

**The current picture** of an asset is the picture of the version that the person [keeps](#the-current-version) and, without one, the approved picture of the newest version that has one. A new model of an older picture can make such a version. A job that takes an older picture was overtaken, so it is in doubt once a later model exists. Keep that older version again, and the job is on offer again. Only a picture of another version proves a difference. An earlier picture of the same version, a picture that belongs to no version of the asset and a record without a picture all leave the job in doubt. A result whose file is not found, for example on a disk that is not connected, also leaves the job in doubt: it is not paid again by itself.

What was made on a rented machine counts also while rentals are off. `core/src/finished-elsewhere.ts` finds the batches whose steps a later batch finished, by the names of the steps. `core/src/replaced-batches.ts` asks it first and can only add to it: what it holds back is still to make in two cases only, a redo that a person asked for since, and a job that takes the current picture itself and no older one, while every file behind each later model is traced to another version. For this exception every later model counts: also one that surely belongs to another job, that the store cannot date, or that was refused and still has its files. One that was sent back and waits for its redo has none, so it does not count. A model that the batch shows as its own result does not, also when a later batch made it from the same job. The answer is the same for the lists, `thurcast status`, the dry run, the page and the start of a run, and a run [refuses](runner.md#which-batches-a-run-starts) a batch that is made again or in doubt unless it is asked for with `--again`. In the JSON answers, `made_again` holds the batches (`redone_by`, `maybe_by` when in doubt, or `replaced_by`) and `maybe_made` the sentences about what differs.

A redo that a person asked for (a send-back, a Regenerate, or a job that was cut short and released) is work that is left, so such a batch is never called made again. A step of the same name does count whatever its settings are, and so does a model that was passed over for an older version: `--again` starts the batch all the same. A failed job is offered whatever came later when the store does not say when it failed.

## Steps

`stepsReport(store)` in `core/src/steps.ts` turns a store into the steps of every run, read-only, and `GET /p/<project>/api/steps` serves them to the Activity page. Nothing in the dashboard names a stage: any stage a batch names gives steps.

```text
queue entry (batch, its stages)   manifest records    reviews.json, findings.json   events.jsonl, logs/, jobs/<key>/progress.json
            │                            │                        │                               │
            └──────────────┬─────────────┴────────────────────────┴───────────────────────────────┘
                           ▼
              stepsReport(store)  ──►  per asset, per run (batch):  [stage, its gate] × each stage of the batch
                           │
                           ▼
              GET /p/<project>/api/steps  ──►  Activity page, Review
```

Each stage of a run gives two steps: `<stage>`, done once its outputs are recorded, and `<stage>.gate`, done once the stage reached what its gate needs (`checked`, `qa-passed` or `approved`). A store with no `_pipeline/store.json` is not a runner store; if it holds version 1 or batch manifests it is a [live store](#live-stores).

A ready step's `ahead` counts the jobs the runner starts before it, from the runner's own `runOrder`. The runner plans again after every job, so a job a finishing stage unlocks can still go first, and a live rental session, which starts its own jobs first, is not reflected.

### Versions of an asset

An asset is the steps that were really run for it, read from its manifest alone: no list of stages orders or names them. `core/src/versions.ts` groups them in versions and orders the steps of each one by their needs, joined by the sha256 of their inputs and outputs, then by the time they started.

- The first steps are Version 1. A redo, or a rerun of a step that its starting version already has, starts the next version. Any other step joins the version that made its inputs, or the newest version when nothing in the asset made them. The steps of one batch that run again together are one version.
- A step made from an earlier version's result keeps the steps before it: the new version lists them as kept, and they point at the records of the earlier one.
- A version carries the redo comment that led to it. Its time and cost count its own steps only, with the number of steps that recorded none.
- A round written before versions gets its number by the same rule each time it is read, step by step: a step made after a redo could then land in the first round.

`thurcast asset steps ASSET [--version N]` prints the versions and the steps of one, each with its model and revision, place and GPU, time and cost; a missing fact reads `not recorded`. `thurcast asset compare ASSET [N] [M]` puts two versions step under step, by default the two newest, says [what differs in the settings](#what-differs-in-the-settings), and draws one sheet of the pictures of the steps that ran again; `--sheet` draws the preview of each version instead. `GET /p/<project>/api/asset-steps?asset=ID&version=N` and `GET /p/<project>/api/asset-compare?asset=ID&a=N&b=M` serve the same answers to a page, without the sheet and without absolute paths.

### The line of versions

`thurcast asset versions ASSET` and `GET /p/<project>/api/asset-versions?asset=ID` give every version of an asset at once, oldest first. `core/src/version-line.ts` makes the line from one manifest, and nothing is written.

| Field | What it holds |
| --- | --- |
| `state` | `queued`, `running`, `failed`, `stopped`, `redo asked`, `checked`, `approved`, `chosen by NAME` for [the choice of an agent](#what-review-asks-for), `nothing asked, not continued`, `replaced by Version N` or `asked after Version N, which you keep` ([what Review asks for](#what-review-asks-for)). A step whose check did not pass makes the version `failed`, and a QA pass reads `checked`. Once a person has approved the 3D result, or the picture of a version that has no model, the version reads `approved`, although a step before it failed, was stopped or had a redo asked; `fault` still names that step. The approval of a picture settles only previews and pictures: a 3D step that failed still shows. What comes after the approval still shows: a redo, a step that runs, fails or is stopped, a step that waits for the person. The choice of an agent has no such effect, and none of this changes the current version. |
| `results` | A list with a `kind` for each: today `picture` and `model`, and `furthest` marks the one that stands for the version. Each has its `tries`, such as two seeds, with the path of the file and of its preview; at most 8 are listed, and `try_count` counts all. On the route, `small` is the address of a small preview: for a model it is the [preview](dashboard.md#preview-of-a-3d-model) every card shows, `shows` tells the `model` from the `picture` it was made from, or says `nothing`, with a `tag` of `null`, while a model that has no picture waits to be drawn, and `says` gives the words to show with it. Models that one program made in one batch by several steps are tries of one result, except a model that another step used. |
| `kept` | The steps taken from an earlier version, which lists their results. |
| `why` | The comment of a regenerate, else the redo comment this version answers, with where it was said. `null` when neither is recorded. |
| `changed` | What differs from the version it started from: [settings](#what-differs-in-the-settings), inputs, model, place, program, steps. An input that the version made again itself under the same name is not listed; under another name, such as that of another seed, it is, unless the same draw only wrote its picture under a new name. An empty `list` says that nothing recorded differs; `recorded: false` says that a record holds no settings. At most 8 changes are listed, fewer when their text is long or the asset has many versions, and `more` counts the rest. |
| `moved` | A list with one entry for each listed try of the model that the version made, with its `path`: its clips against the model of the version it started from, or else of the nearest older version with one, `since`: `added`, `replaced` with the `old` and `new` length, `same` and `removed`. `tried` names the try when there are several; the page shows the entry of the model on show. A clip is the same when its name and its keys are. `not_read` names the versions whose model file is `missing` on this computer or cannot be read. Empty without a model of its own. Each try of a model has its `clips`, each with a `name` and its `seconds`, or `null` when the file is not read. |
| `fault` | Why it failed or was stopped. It is shown on that version only. |
| `made_with` | The program or model, its short revision, the place and the GPU, with the time and the cost of the version's own steps. A fact that is not recorded is `null`. |
| `current` | Whether it is the [current version](#the-current-version). `kept_version` beside `versions` holds the record of a kept one. |

A batch that is queued shows as a version as soon as it would start one, dated when it was queued but never before a recorded run. A step that needs the result of another queued step shows once that one has run. The line trusts the hashes in the manifest and opens no picture. Of a model it reads only the clips, and the server keeps them by the recorded hash with the size and the date of the file; a file it cannot read, or one with more than 128 MiB of animation keys, reads "clips not read" and is tried again at the next request. It hashes no file, so an approval of a file that changed on disk still reads `approved` here, and a queued batch whose pinned file changed still reads `queued`; `asset steps` and `store verify` hash the files. Each preview has the `address` of its 160 px picture and the `tag` the server answers with, so a page asks again only for a preview whose tag changed. The route compresses its answer for a client that accepts gzip, as a browser does.

### What differs in the settings

`core/src/setting-differences.ts` compares the settings of two runs of a step for `asset compare`, `asset versions` and their routes. It goes into lists and objects and never prints one as raw text. Each difference has its `field`, a `text` to read, and the same facts as data:

| `what` | Data | `text` |
| --- | --- | --- |
| `value` | `old`, `new`; one that was not set is absent, and a list or an object is only counted | `seed 41 → 57` |
| `words` | `added` and `removed`, each a list of runs of neighbouring words; `more_added` and `more_removed` count the words left out | `prompt + “a thin wire” − “thick iron”` |
| `rewritten` | `new`, the first words; `more` counts the rest. More than half of the words changed | `new prompt “An anvil on a stump” and 40 more words` |
| `files` | `added` and `removed`, counted by hash: a renamed file is no change | `style pictures: + 1, − 1` |
| `entries` | `added` and `removed`, counted | `draws: + 1` |
| `order`, `spacing` | none | `style pictures: another order` |

A list of short values is told like words, one run for each value. The fields of a draw are `prompt`, `style pictures` (its `references`; `reference pictures` when one of them can be the subject that is redrawn) and `draw seed`, with `of back.png` after them when there are several draws. Any other field is named by its path, such as `sampler.cfg`. The name of the picture a draw writes is not a setting. A picture told here is not listed again as an input. A text too long to match word by word, or one of very many in a step, lists the words that only one side has.

`asset compare` holds these in `changed.settings` of each step, and its steps carry no raw settings: `asset steps` has them. In the line of versions they are entries of `changed.list`, beside `input`, `model`, `place`, `program`, `added` and `left out`.

### What Review asks for

A person decides at most two things about an asset: its picture, and its 3D result. The 3D result is the last model of a version that its batch asks a person about, once no later model step with an owner gate is still to run. An asset that stays 2D has one decision. Review asks only for the newest version of an asset that has a result: the newest picture, and the newest model. An older version that still waits is neither approved nor rejected: it reads `replaced by Version N`, and no count of what waits includes it. A new picture replaces no model, and a new model no picture. The approval of a 3D result settles every waiting picture drawn before it, in its version or an older one, also designs of which none was picked yet, and no picture drawn after it. The settled ones say so: they read `covered by the 3D approval of Version N`, no count includes them, and nothing is approved in their name. A newer version replaces an older result once it asks for a result of its own, or has made that step or a later one; until then, and when it failed or its batch was stopped or refused before a decision, the older one still asks.

A waiting picture blocks the 3D steps until the person decides on it, or says to go on without deciding: `thurcast asset go-on ASSET... --words "..."`, or `--kind KIND` for every asset of a kind; one that cannot go on is left out with the reason. That approves nothing, and holds, the agent cap, the allowance and the ceilings stay as they are. It names the exact picture: a picture that is drawn again blocks again. When the picture and a model made from it both wait, they are one item: approve it, redo the model, or redo the picture. A model counts as made from the picture that its record names in `metrics.made_from_picture`. An older model, which names none, counts as made from a picture of its own version that was drawn before it, so a cutout of the picture is enough. A picture of a newer version, or one drawn after the model, asks by itself. When an earlier review of the picture is void, the item says so.

In a chat, `thurcast approve` records the person's decision for named assets, `--kind picture`, `--kind model` or `--all`. `--dry-run` prints the list and an id; the same call with `--listed ID --words "..." --session NAME` approves that list and nothing else, and names what it left out. With a [bulk folder](runner.md#bulk-storage), an approval copies its pictures into the project folder; the list says how many and how large. An undo removes the copies that its own approval made, when the bulk folder still has the same file, and names each one it leaves. `thurcast approve undo CALL` withdraws the whole call, is refused when one of its results has a later decision, and keeps a result that something was made from. A decision from the command line takes `--seen VALUE`, which `thurcast sheet` prints for each stage from the bytes of its files: it is refused when a file was made again since. An agent must give it with every review and pick of the person; a person who types in a terminal may leave it out, and so may an agent for its own choice. In the core command line `--words` always needs it.

A [version a person keeps](#the-current-version) comes first. While its own result waits, that is the one Review asks for, and the newest one reads `asked after Version N, which you keep`. Every other version that waits reads `replaced by Version N`, N being the newest. Once the kept one is decided, the newest one asks. A picture that a 3D approval covers, and a step between the two decisions, stay unasked on a kept version too. A step that the newest version took over from an older one also reads `replaced by Version N` until then.

```text
picture ──► views ──► cutout ──► shape tries ──► winner ──► texture ──► game model
   ▲          └─────────┴───────────┬──────────────┴───────────┘            ▲
 person        an owner gate here asks nobody and still holds:            person
               the next step starts only when it is ordered by name
```

An owner gate that a batch puts on views, a cutout, a mask, the winner, an own step or an earlier model asks nobody. It still blocks: the result reads `nothing asked, not continued`, no count includes it, and nothing after it starts, not in a run for its batch, nor in one for another batch. Thurcast never picks a seed or a try by itself. `thurcast status` names the command that goes on, as the `next` of the batch:

```sh
thurcast review approve ASSET ROUND views --comment "WHY"
thurcast review approve ASSET ROUND cutout --seed N --comment "WHY"
thurcast review approve ASSET ROUND winner --try best --comment "WHY"
```

The line names the `batch_b` setting first when a kept seed needs it and the dashboard config has none. When the asset already has its one texture, it gives that reason and no command. A choice for a batch that is stopped or on hold releases nothing: a seed or a try is written into that batch, the answer says that it is still stopped, and `thurcast batch resume BATCH` starts it with the choice.

Such a choice is no approval. An agent's choice needs its reason and is recorded under the agent's own name, never as the owner: it reads `chosen by session NAME: WHY`, is not copied with the approved images, and counts for no [adapter](adapters.md) round. A person's choice is recorded as the owner's.

A picture asks when the batch that drew it has an owner gate; a 3D result too. A later model step under a name of its own, one that is not `shape`, `texture`, `retopo`, `bake`, `rig` or `game`, does not hold the question about the model before it back, so both ask. A model whose own gate is its checks asks nobody, also when it is the last one: it reads `not asked: checks only`. The rule only takes questions away. A QA gate is not a person's decision: `status` and `gate list` name it, and no count includes it. The gate of a step is read from its batch in the queue, also while that batch is refused; when that batch is gone, the last model of the version counts as its 3D result. An old store is read by the same rule and not rewritten: its old approvals stay shown as they are, and an update starts, queues and releases nothing in it.

An approval of a 3D result starts none of the steps and batches that still wait for the picture. A regenerate that a person asks for may keep a covered picture: its batch then needs that picture on its checks only. A covered picture is no approval by hand: it is not copied with the approved images, and counts for no [adapter](adapters.md) round.

`whatReviewAsks` in `core/src/review-asks.ts` holds the rule, over what `undecidedIn` in `core/src/asked-steps.ts` finds. The report of the steps writes its answer on each gate as `notAsked`, and the Review queue, the menu, the cards of the Assets page, `thurcast status`, `thurcast gate list` and `thurcast board show` read it there, so they give one number. Nothing is stored for a replaced version, and a gate never passes because of it: a later step still needs the approval of the version it uses. A person can still approve a replaced version or ask for a redo of it. A step that the newest version keeps from an older one is not replaced.

### The words of the person

A Fleet Task records a decision of the person only with `--session NAME`, the chat, and `--words "..."`, what the person said there. That holds for `review approve`, `review redo`, `gate pick`, `gate repick`, `gate restore`, `approve`, `approve undo`, `asset go-on` and `asset current`, and in the core command line for `gate-2 approve` and `winner approve`. Without both the command is refused and nothing changes. The record reads `owner, through Fleet Task NAME, session NAME`, with the words. A post to the page's routes that names a Fleet Task is refused too, since it carries no words; the Task's own choice stays possible. `core/src/said.ts` holds both checks: `saidByThePerson` for the commands and `inThePersonsName` for the routes.

A step that asks nobody can stay the Task's own choice: `thurcast review approve ... --comment "WHY"` without `--words` records it under the Task's name. With `--words` it is the person's.

The words of a review or a pick are in `_pipeline/review-notes.json`, those of `asset current` and `approve undo` in `_pipeline/stated-decisions.jsonl`. `run list` gives them as `said` on each decision, and the Pipeline page shows them. A decision that an agent recorded without words stays valid and reads `words not recorded`.

A pick, a seed or a try whose batch cannot be queued is recorded once: the same command again only queues the batch. The same approval or QA pass sent again, from a second tab or after a restart, is recorded once too: when the newest decision on the step is the same in every word, and for the same files, it is the answer. It is recorded again when a redo was asked on the asset since, or a step of it failed, was stopped or did not pass its check since: then it says that the result is still good. A redo sent again is an entry of its own, because a redo whose run failed can be asked again.

### The current version

The current version of an asset is the newest one that has a result and no step that failed, stopped or is running, else the newest that has a result, unless a person kept another. `thurcast asset current ASSET N` keeps Version N, and `thurcast asset current ASSET --newest` follows the newest again. A version with no result is refused.

| Uses the current version | Does not |
| --- | --- |
| the picture and the model in the asset lists, `asset list`, `run list`, `run show` and `sheet asset`; the version the asset page and `asset steps` open on; the version that `asset regenerate`, `batch rerun`, `step run --from` and `asset add-model` start from when none is named | a batch that is already queued or running, which keeps the files it was given; `batch only`, which runs a step of such a batch; a gate and the next decision, which show the result that waits for a decision |

- While the retry of a failed step is queued, that step counts as queued, not failed. A version can read `replaced by Version N` and be current: the state says what Review asks about, step by step.
- With no kept version, `asset steps` and `asset regenerate` take the newest version, also when it failed. The asset page opens the current one.
- A kept version stays current when a newer one is made, and also when one of its own steps failed or runs again. A step it does not hold is refused as a start, never taken from a later version.
- Making a version current approves nothing, changes no recorded review, queues nothing and moves no file. It only puts that version first in [what Review asks for](#what-review-asks-for). An approval never changes the current version. The answer of each gives the other state.
- It is a person's decision: typed in a terminal, or recorded by an agent with `--session NAME` once the person said so. The asset page marks the current version in its row of versions, opens on it, compares the others with it, and has a [control](dashboard.md#an-opened-asset) that changes it. The route `POST /p/<project>/api/asset-current` is there for a person's call, and refuses an agent's. Inside a Fleet Task the command needs `--session NAME` and `--words "..."`, as [the other decisions of the person](#the-words-of-the-person) do.

`_pipeline/current.json` holds one entry for each kept version ([store contract](store-contract.md)), and each change adds a `thurcast.asset.current` event to `_pipeline/events.jsonl`. An earlier Thurcast ignores the file. `core/src/current-version.ts` is the one place that reads it.

### Batch titles

People read a batch by its title: the one given with `--title`, else one made from its steps and assets each time it is read, such as `Picture for 28 assets` or `Shape, Reduce for lantern`. Equal titles are told apart by the date, then by a number. The date is the UTC day on every machine, because a command takes the title as the name of the batch (`core/src/runner/titles.ts`). The JSON of the reports has `title` beside `name`, and every command that takes a batch accepts either.

### Plug in a new step

A step that one asset needs takes no batch file and no stage definition. `thurcast step run` runs any program as a step and records it:

```sh
thurcast step run lantern "Reduce to 6 000 triangles" --tool mesh-reduce@0.3.1 --from shape --set triangles=6000 -- mesh-reduce {in} {out}
```

It queues a batch of one stage and runs it, or leaves it queued while another run works on the store. The stage id is a slug of the name, here `reduce-to-6-000-triangles`, and `thurcast run show` shows the name; the asset page shows the id. `ownStepBatch` in `core/src/own-step.ts` writes the batch, and the in-process stage `own-step` runs the command.

| In the record | From |
| --- | --- |
| `tool` | `--tool` |
| `params` | `command`, the words as typed, and each `--set` value, which the command reads as `THURCAST_SET_<KEY>` |
| `inputs` | the outputs of the newest result of `--from`, as `<step>/<file>`, and each `--input` file, by its name |
| `outputs` | every file the command left in `{out}` |

A command that ends with another exit code than 0 fails the step: the end of its output is the error, and the log is kept. The result waits for the owner's approval. `thurcast batch rerun ASSET STEP --set KEY=VALUE` replays the recorded command with the changed value. The step runs on the CPU, or with `--gpu` on the local GPU, and never on a rented one.

For a step that many assets share, write a worker. Add the stage to a batch with its worker and its `gate`; the step then shows with its state, times, files, checks and log.

To show progress while it runs, the worker writes `progress.json` in its job folder, beside `job.json`, as often as it likes, to a temporary file then renamed, as for `result.json`. Every key is optional:

```json
{
  "step": 300, "total": 1000, "unit": "step", "message": "",
  "gpu_memory_mib": 7100,
  "series": { "loss": [[100, 0.9], [200, 0.6], [300, 0.45]] },
  "samples": ["checkpoints/step-300.png"]
}
```

`series` holds named curves of `[x, y]` points; `samples` holds paths inside the job folder. For a job on a rented machine the runner writes the file; `silent_since` in it is the time of the last answer, there only while the machine gives none. `last_sign_at` is the time the worker's step last moved, when the worker reports it.

To show more once it is done, put it in the result's `metrics`: a scalar shows as text, `series` as above, `verdict` as the verdict, `evaluation` maps each measure to `{ "baseline": …, "candidate": … }`, and `dataset.files` lists `{ "path", "sha256", "held_out" }`.

A project of the dashboard config can rename and reorder steps: `"steps": { "labels": { "train": "Style training" }, "gates": { "owner": "Owner verdict" }, "order": ["concept", "views"] }`.

### Where an asset stands

`GET /p/<project>/api/workflow` places each asset at a step. Its steps are the ones the store recorded, first run first (`recordedSteps` in `core/src/recorded-steps.ts`), so an empty store has none. A run's position is its first open step: a failed step first, then a done stage whose owner approval waits, then a running step, then the first queued one. An asset sits where a run of it waits on an approval, in any batch, else where its latest run is. An approval turns void when the file it approved changes, and the asset moves back to the gate.

`workflowGraph` in `core/src/workflow-graph.ts` draws the same steps: a node per stage a run uses and per gate, an edge per `needs`. A step that no batch names is not in the graph, and the graph of an empty store is empty.

### Gate 2

Gate 2 keeps one seed of the HQ concepts and their views, by their cutouts. It asks nobody, and batch B is queued only when somebody keeps a seed by name: `thurcast review approve ASSET ROUND cutout --seed N --comment "WHY"` when the dashboard config names `batch_b`, or `gate-2 approve` (`node core/src/cli.ts --help`), or the gate 2 card, which opens from the results Review leaves out. `approveGate2` in `core/src/gate-2.ts`:

- records one `approved` review of every cutout output, so changing any of them voids it and batch B waits;
- queues batch B from the template, named `<template name>-<asset>`, with the kept seed's cutouts pinned as inputs;
- replaces batch B when approved again, and is refused while a runner works on the store, because the runner holds the queued batch B in memory and would write it back.

### Shape tries and the winner

Batch B (`batchBTemplate` in `core/src/shape-tries.ts`) runs N `shape` tries from the kept seed, a `winner` stage that scores each try's silhouette against the approved views, and one `texture` of the try somebody picks by name (`thurcast review approve ASSET ROUND winner --try N`, or `--try best` for the best score).

Exactly one texture job runs per asset. `approveWinner` writes the mesh pin before the review, so the texture never starts without a mesh, and refuses a new pick once the texture ran. The runner holds a stage that needs `winner` until exactly one `shape/try-<n>.glb` is pinned and it is one of the winner's own inputs, so a pin left from another seed textures nothing. The plain stage approval is refused on the winner, since it names no try.

### Review a stage

`thurcast review redo ASSET --what picture|model` finds the step itself: the picture or the 3D result that Review asks about, else the newest one. A redo of the model leaves the picture as it is, and a redo of the picture draws a new one.

A stage review appends to `_pipeline/reviews.json`. The entry names every output of the stage with the sha256 the manifest holds, so changing a file afterwards voids the decision. A store that is not a runner store is refused with 409, so the dashboard never writes a store the runner does not own.

### Live stores

`core/src/live-steps.ts` maps what a live store's scripts and the Python pipeline write onto the same steps, read-only.

| Source | Gives |
| --- | --- |
| `_pipeline/manifests/<name>.json` | one run per asset and round, named after the batch |
| `<asset>/work/<round>/asset.json` | each stage's state, `metrics`, `error`, and `started_at`/`ended_at` in UTC |
| `<asset>/manifest.json` (version 1) | each stage's output files and their sha256 |
| `_pipeline/logs/` | the stage's `<stage>.log` in the work folder, else the newest `batch-<round>-<stage>-*.log`, else `<batch>.log`; `<batch>.done` marks a batch that ended |
| `qa.findings`, `qa.reviewed` | the QA gate; a finding whose `queued_as` names the round marks the run as its redraw |
| `_pipeline/approvals.json` | the owner gate: the latest entry for the asset and round |

Approvals of a live store stay on the Review page. A stage with a `started_at` and no later `ended_at` is running unless `<batch>.done` was written after it started. Older records have neither: `ended_at` is then `finished` read as local time.

The dashboard keeps one report per project, and the answers made from it, until a file of the store, its bulk folder or a file the project's config names changes, or the runner starts or stops. Before each answer it compares the size and times of those files. It follows a linked folder too, so a link from the store to a large folder or a slow disk slows down that project's reports. While a step runs or a rented machine is up, the report is also read again after 4 seconds, because its costs and times move with the clock. Each project's reports are computed in a thread of their own (`dashboard/src/report-worker.ts`), so small answers and other projects do not wait for them. Each answer has an `ETag`; asked again with `If-None-Match`, an answer that did not change comes back as 304 with no body.

### What the runner keeps for it

- `_pipeline/events.jsonl`: every event the runner publishes, with `at`, whether or not Fleet is on the `PATH`.
- `_pipeline/logs/<job key>.log`: the job's `worker.log`, kept when the job folder is removed. An in-process stage that fails writes its error there.
