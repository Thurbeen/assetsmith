# Runner

The runner queues batches, runs each job through a worker and records the outputs in the store. Its code is in `core/src/runner/` and its commands in `core/src/cli.ts`. It builds on the [store contract](store-contract.md).

The runner writes only to a store that holds `_pipeline/store.json`, which `init` creates in an empty folder. It refuses a batch that names an asset whose manifest is version 1.

```sh
cd core
npm ci
npm test               # the runner against fake workers, on temporary stores
npm run test:python    # needs `uv sync --locked` in the repository
npm run test:klein     # needs `uv sync --locked` in workers/klein
```

## Commands

```sh
node src/cli.ts init --store ~/assets                   # mark an empty folder as a runner store
node src/cli.ts queue add batch.json --store ~/assets   # check a batch and queue it
node src/cli.ts queue --store ~/assets                  # the batches and their states
node src/cli.ts run --store ~/assets                    # start nothing: list what is ready and its cost
node src/cli.ts run --batch NAME --store ~/assets       # run every job of one batch that can start
node src/cli.ts run --all --store ~/assets              # run every ready batch that rents nothing
node src/cli.ts run --dry-run --store ~/assets          # what a run would rent and its projected cost
node src/cli.ts rentals --store ~/assets                # rental spend against the ceiling
node src/cli.ts rentals watchdog --store ~/assets       # delete rented instances that outlived their batch
node src/cli.ts status --store ~/assets                 # every stage of every asset
node src/cli.ts stop --batch NAME --reason TEXT --store ~/assets
node src/cli.ts resume --batch NAME --store ~/assets
```

Each takes `--json`. `--store` defaults to `THURCAST_STORE`.

| Exit code | Meaning |
| --- | --- |
| 0 | no job failed; jobs may still wait on an approval or on the GPU, listed under `waiting` |
| 1 | a job failed, a batch was refused, a rented instance was refused, was lost with work left or could not be deleted, or the store is not the runner's |
| 2 | wrong usage, or the store is not a folder |
| 3 | the command itself failed |
| 4 | `run` named no batch: it listed the ready batches and started nothing |

`run` works through the queue once and ends. Running it again is always safe: it continues where the last run stopped. There is no time limit per job.

### Which batches a run starts

| Command | Starts |
| --- | --- |
| `run` | nothing; it lists the ready batches and exits 4 |
| `run --batch NAME` | that batch, also when it rents, under the [checks of a rental](rental.md#a-rented-batch-starts-by-its-name) |
| `run --batch NAME --again` | that batch, also when later batches made all it has left, or may have |
| `run --all` | every ready batch with no rented stage; it names the ready ones that rent and leaves them out |

`thurcast batch run`, `thurcast batch run BATCH` and `thurcast batch run --all` do the same. A name together with `--all` is wrong usage (exit 2). A batch on hold or stopped is neither listed nor started, with or without its name, until it is resumed. `--dry-run` without a name still plans every queued batch, and with `--all` only those that rent nothing.

**Work that later batches made is not made twice.** When later batches [made all that a failed batch has left](pipeline.md#work-that-later-batches-made), `run` does not list it as ready, `run --all` leaves it out and names those batches, and its own name is refused with the reason (exit 1) before anything is rented or run. The same holds when a later model may be the missing one and the store cannot tell; the reason then says so. Only its name together with `--again` starts it. When that new try fails, the work asked for is left once more, so the batch is tried again like any failed one: a batch that rents by its name, one that rents nothing also by `--all`. `--again` with `--all`, or without a name, is wrong usage. It passes no hold, ceiling, agent cap or allowance. The runner asks at the start of the run, while it holds the store's lock, and with `--all` once more when the turn of a batch comes. It is the same for a batch that rents and one that runs on this computer. `run --dry-run --batch NAME` says that a run would refuse it, and with `--again` what would be paid once more.

With `--json`, `started` tells the two answers apart:

- **Listed, exit 4:** `{"started": false, "ready": [...], "made_again": [...], "projected_cost": 0.18, "next": {"one": "...", "all_local": "..."}}`. Each entry of `ready` has `batch`, `title`, `jobs` (those that can start now), `where` (the places its steps run), `rents`, `projected_cost`, `problem` (why a run would refuse it, the agent cap included, or why its cost is not known; else `null`) and `command`, which starts it. `projected_cost` is `null` when no price is known, and the total leaves that batch out: such a batch can still start, at the price the provider gives then. A batch that a run would refuse whole, such as one that rents while rentals are off, has `jobs` 0 and no cost. Each entry of `made_again` has `batch`, `by` (the later batches), `reason`, and `in_doubt` when the store cannot tell whether they made it.
- **Started, exit 0 or 1:** the report of the run with `"started": true`. With `--all` it also has `left`, the ready batches that rent, in the shape of `ready`. `made_again` names the batches it left out because later batches made their work.

## A batch

A batch names its assets, its stages in order and the workers that run them. Its schema is `core/schemas/batch.schema.json`.

```json
{
  "version": 2,
  "name": "props-1",
  "project": "Example Game",
  "round": "r1",
  "workers": {
    "klein": {
      "transport": { "kind": "http", "url": "http://127.0.0.1:8188" },
      "tool": { "name": "klein", "version": "1.0.0" },
      "image": "sha256:<digest of the worker image>",
      "variants": { "default": { "min_vram_mib": 7500 }, "full": { "min_vram_mib": 24000 } }
    },
    "game": {
      "transport": { "kind": "subprocess", "argv": ["node", "/repo/core/src/runner/workers/python-stage.ts", "/repo/.venv/bin/python"] },
      "tool": { "name": "thurcast-python", "version": "0.1.0" },
      "image": null,
      "variants": { "default": { "min_vram_mib": 0 } }
    }
  },
  "stages": [
    { "stage": "concept", "worker": "klein", "needs": [], "params": { "steps": 28 }, "gate": "owner", "placement": "local" },
    { "stage": "game", "worker": "game", "needs": ["concept"], "params": {}, "gate": "checks", "placement": "local" }
  ],
  "assets": [{ "id": "anvil", "kind": "prop", "params": { "concept": { "prompt": "an anvil", "seed": 7 } } }]
}
```

- A stage's inputs are every output of the stages it `needs`, named `<stage>/<file>`. An asset's `params.<stage>` are laid over the stage's `params`.
- An asset's `inputs.<stage>` adds an input no stage of the batch produces, such as an image approved in an earlier batch, by `file` and `sha256`. While the file on disk differs, the stage waits.
- An asset's `brief` keeps what the asset is drawn from, so a later batch starts from the same brief (see [gate 1](image-worker.md#designs-and-gate-1)).
- An asset's `approved` lists stages of earlier batches (`stage`, `round`) that must stay `approved`; while one is not, the batch waits.
- A batch's `title` and a stage's `label` are optional names for people. Without a `label` a stage shows its id.
- `gate` is what a stage's outputs must reach before a later stage uses them: `checks` needs `checked`, `qa` needs `qa-passed`, `owner` needs `approved`.
- `placement` is `local`, `cpu`, `rented` or `auto`. `cpu` never takes the GPU. `rented` follows [Rented GPUs](rental.md). `auto` runs on the local card when the variant fits and fails the job otherwise: it never rents. Left out, it means `local`. `gpu`, `storage`, `parallel` and `timeout_min` are optional too. An earlier release filled them from a [saved pipeline](pipeline.md#no-pipeline-is-defined-first).
- A worker declares the VRAM of each variant; a job picks one with `params.variant`, else `default`. A variant above 0 MiB makes it a GPU job.

## The job and its key

A job is one stage of one asset. Its key is the sha256 of the canonical JSON (sorted keys, no white space) of:

```json
{ "stage": "…", "asset": "…", "inputs": { "<name>": "<sha256>" }, "params": {}, "tool": { "name": "…", "version": "…" }, "image": "sha256:… or null" }
```

The round, batch, placement and commit are not hashed. A job some batch already produced, in any round, is skipped; changing one param, one input byte, the tool version or the image makes a new job. A seed is a param. The runner trusts the tool version a batch declares, and for a wrapped Python stage the profiles it reads are not in the key.

## Order, rounds and failures

- **Order.** Redo requests first, then jobs of assets that already have a produced stage, then first stages of new assets.
- **Rounds.** A produced record is never rewritten: when the batch's round already holds one, outputs go to `<round>-2`, `<round>-3`.
- **Failure.** A failed job is recorded as `failed` with its `error`. Later stages of that asset wait; other assets go on. The next `run` tries it again.
- **A killed runner.** The next run waits for the workers it left running, takes a valid result they left, and otherwise starts the job again.

### Stage states

```text
queued ─► running ─► produced ─► checked ─► qa-passed ─► approved
  ▲          │                      └────────────┴──────────┴─► redo ─► a new round
  │          ├─► failed (retried by the next run)
  │          └─► stopped (by `stop`, held by every run)
  └───────────────────┘ resume
```

The runner sets `running`, `failed`, `produced` and `checked`. A result can carry `checks`. When all pass, `checked` follows `produced`. When one fails, the runner opens a finding in `_pipeline/findings.json` and the stage stays `produced`: later stages wait until an owner approves its files or asks for a redo. `qa-passed`, `approved` and `redo` come from `_pipeline/reviews.json`, written by the dashboard and the QA agents.

### Reviews

A review entry decides the output files it names, each with the sha256 that was reviewed. The latest entry per file wins. `by` is `owner`, `owner, through NAME` for a decision an agent recorded for the person, or the name of the agent alone for its own choice between the two decisions, with the reason in `comment`. The runner writes no review. A person decides at most two things about an asset: its picture, and its 3D result ([what Review asks for](pipeline.md#what-review-asks-for)). What an approval of `thurcast approve` has besides, the id of its call and the words of the person, is in `review-notes.json`. `approve undo` moves the entry there, so `reviews.json` no longer holds it. `approve`, `approve undo` and `asset go-on` replace a linked file and leave the file it points at as it was.

| A stage is | When |
| --- | --- |
| `approved` | every output has a counting `approved` decision |
| `qa-passed` | every output has a counting `approved` or `qa-passed` decision |
| `redo` | any output has a counting `redo` decision |
| `checked` | otherwise, when no check failed |
| `produced` | otherwise |

A decision counts only while its sha256, the manifest's and the file's on disk agree. Once the bytes change, `status` shows `approval void: <file> changed`. A file in neither the store nor its bulk folder reads `was not found`, with `(no bulk folder given)` when the reader was given none. A redo asked for when the file is already gone or changed has `file_was_lost` and counts all the same, so a lost result can be made again. An older redo without it stays void and starts nothing. A redo runs the stage again with the comments in `params.redo_comments`.

A later round answers a redo too: once another round of the same asset and stage, created after the redo request, is `checked` or beyond, or was itself sent back for a redo, the runner plans nothing more for the redo. That round may come from another batch, with other params. `status` notes `redo of <round> answered by <later round>`, and on the Activity page the stage and its gate say `answered by <later round>`. The answer is read from the manifest each time; `reviews.json` keeps the redo request as it was written.

## Bulk storage

A bulk root is a folder on a large local disk that is not synced. `--bulk PATH` or `BULK_ROOT` names it; otherwise the runner takes it from the dashboard config (`bulk`, or `<bulk_root>/<project id>`). Without one, `run` warns and writes into the store. A program that opens a store in its own process and names no bulk folder reads and writes with the one of the config entry that has exactly this `store`, else with none; it does not look at `BULK_ROOT`. A batch with a rented stage, finished or not, is refused while its bulk folder does not exist, so a run rents nothing for a disk that is not mounted. The check looks for the folder, not for the mount: name a folder inside the disk rather than its mount point, and keep the mount point unwritable while the disk is away, because a local stage creates a missing bulk folder.

With a bulk root, new outputs go to `<bulk root>/<asset>/<stage>/<round>/<file>` and job folders to `<bulk root>/_pipeline/jobs/`. The store keeps manifests, reviews, approvals and the queue. When a stage is approved, its images are copied into the store so they stay synced; meshes stay on the bulk disk. The runner never moves or deletes a file already in the store.

## Stopping a batch

A worker or runner killed by hand leaves its stages `running` in the manifest. `status`, the Pipeline page and the Activity page do not repeat that: such a stage reads `stopped, not finished` once no runner holds the store, and the next `run` makes it. While another run works, it reads so once its rented machine has been deleted for 5 minutes, since a live run normally needs less than that to record what it lost. This is worked out on each read and changes no file. Still shown as recorded: the versions of an asset, the state of the batch in the core `status`, and a stage of this computer while a later run works on something else.

`stop` records that a batch is not to go on:

```sh
node src/cli.ts stop --batch turns-1 --reason "the card is needed for something else" --store ~/assets
node src/cli.ts resume --batch turns-1 --store ~/assets
```

- `stop` marks the batch's running stages `stopped` with the reason. A batch that has not started a stage can be stopped too, so another one can take its place. `stop` kills nothing and keeps every job folder. It is refused while a runner holds the store, and for a batch that is done or already stopped.
- `run` starts no job of a stopped batch or a stopped record, and lists them under `waiting`.
- `resume` sets them back to `queued`; the next `run` starts them in a fresh job folder. A stage record is shared by every batch that asks for the same job, so resuming one batch frees the record for all of them.

## Stopping after a stage, and running one stage alone

A batch with `stop_after: "<stage>"` runs up to that stage. Once every asset has it done, the batch becomes `stopped` with the reason `stopped after <stage>`, and its later stages stay held: the Activity page and the graph show them blocked with that reason. `resume` releases them: it clears `stop_after`, and the next `run` runs them. A batch a person stopped keeps its `stop_after` through `resume`. Before the batch reaches its stop, `resume` cancels the hold. A hold with no stage after it is refused, and so is a hold on a batch that is already stopped: resume it first. A rented pod is sized and kept only for the stages before the stop. The dashboard and `thurcast batch stop-after` set `stop_after` on a queued batch (`shape` by default); it is refused while a runner holds the store.

Running one stage alone queues a new batch, `<batch>.<asset>.<stage>`, from the newest batch that runs that stage for that asset: that one asset, that stage and the stages it needs, and nothing after it. The stages it needs must already be done in the batch's round, so only that one job runs; otherwise it is refused with the reason the runner would wait, such as `retopo is not produced yet`. A stage already produced in the round is refused too: ask for a redo. The estimate and the warning of the agent cap apply as to any other run (`GET /api/estimate` with `alone=true`).

Rerunning a stage queues it alone again, as `<batch>.<asset>.<stage>.rerun-<n>`, with the params of its record in a round (when no round is given, the one of the [current version](pipeline.md#the-current-version) a person kept, else the newest that produced it) and the edits laid over them. It starts from the newest batch that could have made the record, one with the same tool, image and pinned files, and prefers one of the record's own round; when none is left in the queue, it starts from the newest batch that runs the stage. A changed param is a new job key, so the job runs into a new round, such as `r1-2`, and the earlier round is not touched. The same params name the job already produced, and are refused: change a param, such as the seed, or ask for a redo. The estimate and the warning apply as to a stage run alone.

## Provenance in the files

When the runner takes a stage's outputs from its job folder, it writes the job's provenance into each PNG and `.glb`: `run` (the batch), `round`, `stage`, `asset`, `job_key`, `params_sha256` (the sha256 of the job's params as canonical JSON), `tool` and the `tool_versions` the worker reported. A PNG holds it as JSON in a `tEXt` chunk with the keyword `thurcast`, a `.glb` in `asset.extras.thurcast`. The pixels and the mesh are not changed. The stamp goes into the store's copy, and the manifest records its sha256; the file in the job folder stays as `result.json` names it, so a result left by a run that stopped can still be adopted. An output that is one of the job's inputs, unchanged, keeps the stamp of the stage that made it. A file of another format, or one that does not parse as its extension says, is left as it is.

The stamp does not say where the job ran, for how long or at what cost. The runner records that in the manifest, in the stage's [`run`](store-contract.md#what-ran-a-step), and `thurcast run show ASSET --text` prints it. A failed job has it too, with the model, the tool versions and the metrics its worker reported.

## Workers

Every transport carries `job.json` and `result.json` (`core/schemas/job.schema.json`, `job-result.schema.json`). A worker sees its job folder and nothing else of the store:

```text
_pipeline/jobs/<job key>/
  job.json                written by the runner
  inputs/<stage>/<file>   copies of the inputs
  out/                    the worker writes its outputs here
  result.json             status, outputs with sha256, metrics, model revision, tool versions, optionally the GPU (device)
  progress.json           optional: see [steps](pipeline.md#plug-in-a-new-step)
```

| Transport | How a job runs |
| --- | --- |
| `subprocess` | `<argv…> <path of job.json>`, in the job folder. Write `result.json` to a temporary file and rename it. Output goes to `worker.log`. |
| `http` | `GET <url>/jobs/<key>` (404 unknown, 202 running, with the worker's `phase` when it says one: `load`, `compute` or `io`; 200 result), then `POST <url>/jobs` with the job and poll every `poll_ms` (default 1000). With `"batch": N`, up to N jobs of one batch, worker and variant go in one `POST <url>/batches` with `{"jobs": […]}`. On a rented instance, inputs and outputs travel by `PUT …/inputs/<name>` and `GET …/outputs/<path>` ([Rented GPUs](rental.md)). On a rented machine, `DELETE <url>/jobs/<key>` then removes a finished job's files; a worker without it keeps them |
| `in-process` | `{ "kind": "in-process", "stage": "views" }` runs a stage of `core/src/stages/` in the runner's process. |

`core/src/runner/workers/python-stage.ts` wraps a stage of the Python pipeline (`python -m thurcast.stages.<stage>`) as a subprocess worker. Its job params are `profile`, `prompt` and the stage's own params.

## The GPU

- **One lock.** A GPU job holds the lock named by `THURCAST_GPU_LOCK` (default `thurcast-gpu`). A second runner waits. The lock is a Linux abstract socket, freed by the kernel when the runner dies.
- **The probe.** Before a GPU job, the runner asks `nvidia-smi` which processes hold memory. One at 256 MiB or more holds the job, listed as waiting with its name and pid; a desktop compositor stays under that. When `nvidia-smi` fails or takes more than 10 seconds, the GPU job fails. An HTTP worker may answer `GET <url>/gpu` with `{"pids": […]}` so its own idle model is not counted. A worker in a container reports pids `nvidia-smi` on the host does not show, so the probe holds its next job.

## Events

`run` publishes through `fleet event publish` to the board `BOARD` names in `core/src/runner/events.ts`, and skips with one line on stderr when `fleet` is not on the `PATH`. A failed publish never fails a job. Every event is also appended to `_pipeline/events.jsonl`. When a job folder is removed, its `worker.log` is kept as `_pipeline/logs/<job key>.log`.

| Type | When |
| --- | --- |
| `thurcast.batch.started`, `.resumed` | before a batch's first job in a run |
| `thurcast.batch.released` | when a stopped or held batch is released; it still counts as one that later work may cover |
| `thurcast.stage.running` | a worker is about to start |
| `thurcast.stage.produced`, `.checked` | the outputs are recorded |
| `thurcast.stage.failed`, `.stopped` | a job failed, or `stop` recorded a stop |
| `thurcast.batch.finished`, `.refused` | a batch ran a job or changed state, or broke a rule |
| `thurcast.rental.*` | see [Rented GPUs](rental.md#events) |

Events go to the Fleet board `thurcast` and to `events.jsonl`. Readers also accept the event types of earlier releases found in older journals; [Deprecations](deprecations.md) lists them.

The subject is `<asset>/<stage>` or the batch name; the correlation is the batch name. The data is in `core/schemas/event.schema.json`.
