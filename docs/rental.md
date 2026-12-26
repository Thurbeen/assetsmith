# Rented GPUs

The runner can run a stage on a GPU rented from a provider account, creating the instance for a batch and deleting it when the batch is done. The code is in `core/src/rental/`: the provider port, the adapter registry, the RunPod adapter, the accounts, the provisioner, the budget guard, the watchdog and the dry run. The tests run against a fake provider in `core/test/rental/`.

The money risk is an instance left running, not the price per hour. Every rule below exists to stop that: nothing is rented until you enable it with a ceiling, the runner deletes an instance as soon as its batch has nothing to run, and the watchdog deletes what a dead runner left behind.

## Settings

A store's settings are in `_pipeline/settings.json` (`core/schemas/settings.schema.json`). A missing file means every default. Every writer of the `rentals` block (the dashboard's settings and rental routes) takes a lock file first, `_pipeline/settings.json.lock`, so two processes writing at once both keep their change. A lock whose process died, or an empty one older than 2 s, is broken; a writer gives up after 10 s and names the lock file.

```json
{
  "version": 2,
  "rentals": {
    "enabled": true,
    "ceiling": 50,
    "minComputeShare": 0.6,
    "prices": { "NVIDIA GeForce RTX 4090": 0.89 }
  }
}
```

| Setting | Default | Meaning |
| --- | --- | --- |
| `rentals.enabled` | `false` | Nothing is rented unless this is `true`. |
| `rentals.ceiling` | none | The most the store may ever spend on rented instances, in USD, summed over every instance it has rented. No instance is created without it. |
| `rentals.agentCap` | `0` | The most a machine that an agent's run asks for may be projected to cost, in USD. It is checked before every request for a machine. Over it no request is sent, the jobs stay `waiting` with the reason, and it costs nothing. It is checked again when the new machine costs more than the price read before the request: see [a price that rises](#a-price-that-rises-during-the-request). At `0` an agent never starts a rental on its own. Local runs are never capped. See [estimates](#estimates-and-the-agent-cap). |
| `rentals.minComputeShare` | none | A batch whose compute share of its billed seconds is under this (0 to 1) opens a finding. |
| `rentals.idleWindowSeconds` | `0` | How long an instance with nothing to run is kept before deletion. |
| `rentals.startTimeoutSeconds` | `600`, or the worker's `startup_seconds` when that is longer | How long a new instance may take before its worker answers; past it, it is deleted. |
| `rentals.maxInstanceSeconds` | 14400 | The most seconds an instance may exist. The provider is told to stop it then, the runner deletes it, and so does the watchdog. |
| `rentals.gpuWaitSeconds` | 43200 | The longest a run waits for a GPU type the provider has none of. See [waiting for a machine](#waiting-for-a-machine). |
| `rentals.gpuRetrySeconds` | 60 | How long a waiting run pauses before it asks the provider again. |
| `rentals.pollMs` | `1000` | How often a starting instance is asked for its state. |
| `rentals.baseUrl` | `https://api.runpod.io/v2` | Version 2 only: the API of the one RunPod account. The API key is sent to whatever URL is set here. |
| `rentals.prices` | none | USD per hour for one GPU, by RunPod GPU type id. Read only by the dry run. |
| `rentals.accounts` | one RunPod account `runpod` | Version 3: the provider accounts instances may be rented in. See [accounts](#accounts). |
| `rentals.order` | the order of `rentals.accounts` | Version 3: the account ids in the order they are asked. Accounts it leaves out are asked after it. |

## Accounts

Settings version 3 lists the accounts:

```json
{
  "version": 3,
  "rentals": {
    "enabled": true,
    "ceiling": 50,
    "accounts": [
      { "id": "main", "provider": "runpod", "label": "Main", "enabled": true },
      { "id": "spare", "provider": "runpod", "label": "Spare", "ceiling": 10, "enabled": true }
    ],
    "order": ["main", "spare"]
  }
}
```

Each account has an `id`, the `provider` adapter it uses, a `label`, an optional `baseUrl` (the adapter's published URL when absent), an optional `ceiling` in USD and `enabled`. A version 2 file reads as one account with id `runpod`, provider `runpod` and the file's `rentals.baseUrl`; it is written as version 3 only when an account is saved.

A rented stage asks the account its batch stage names in `account`, or, when it names none, each enabled account in `rentals.order` in turn. An account is passed over when it has no key, cannot price the GPU type, would go over its own `ceiling`, or refuses the creation (no capacity, no balance); the next account is asked. `rentals.ceiling` is the total over every account: when it would be passed, no account is asked. The instance records of a version 3 file carry the account (a record without one belongs to the first RunPod account), `rentals` shows what each account spent, and the watchdog lists every account, so an instance left in any of them is found. When an account fails to answer, the watchdog reports it for the first account and for every account that has a key, even when no record is open in it.

Each account's key is one keychain entry: `service thurcast kind rental-account provider <provider> account <id>`. The first RunPod account in `rentals.accounts` also takes `RUNPOD_API_KEY` first and, failing its own entry, the entry from before accounts (`service thurcast kind rental provider runpod`). Keys are read only once rentals are enabled with a ceiling. `THURCAST_SECRET_TOOL` names another program than `secret-tool`, and `THURCAST_KEYCHAIN_SERVICE` another service name for the account entries, which the tests use. The [dashboard's Settings page](dashboard.md#settings) stores keys.

## Providers

A provider is one adapter in `core/src/rental/registry.ts`, implementing the port in `provider.ts`: `createInstance`, `getInstance`, `listInstances`, `deleteInstance`, `priceOf`, `gpuTypes` (the GPU types with at least a worker's `min_vram_mib`) and `verify` (checks the key and rents nothing). RunPod is the one adapter. A new one is one file that passes the shared contract tests in `core/test/rental/provider-contract.ts`; `core/test/rental/fake-adapter.ts` is the in-memory one the suite also runs.

With rentals disabled or no ceiling, `queue add` accepts a batch with a rented stage, so you can dry-run it, and `run` refuses it and names the missing setting.

## A rented batch starts by its name

A batch with a rented stage starts only when it is named, one name per run: `thurcast batch run BATCH`, `run --batch NAME`, or its own **Start only this** in the page's Start a run dialog. The expected cost, the hold, the agent cap, the allowance and the ceilings are checked as below.

- Without a name, `batch run` starts nothing. It lists each ready batch with what it would rent and the total, and exits 4 ([the answer](runner.md#which-batches-a-run-starts)).
- `batch run --all` starts only batches with no rented stage, and names the ready ones that rent with the command for each. No word starts several rented batches.
- A batch whose work later batches made, or may have made, is refused by its name too, before a machine is asked for: only `--again` [starts it](runner.md#which-batches-a-run-starts), under the same limits.
- `POST /api/runs/start` without `batch` does what `--all` does.

## Estimates and the agent cap

Before a run starts, `estimate` in `core/src/estimate.ts` says where it runs (local or rented GPU), how long it takes and what it costs. It reads only the store's history: the duration of a stage is the median of the last 10 runs of the same stage and worker in `_pipeline/events.jsonl`, from `stage.running` to `stage.produced`; the rented cost is the median start-up cost (billed seconds before the worker answered) plus the assets times the median cost per job of the rest, over the last 10 deleted instances of that worker and stage. A stage whose worker is not known yet has no history. With no runs to read, the estimate says "no history yet" and gives no number. A local run costs 0. The dashboard and the CLI share this rule.

The agent cap is checked when a machine is rented, not when work is queued:

```mermaid
flowchart LR
  Q[queue, pick, approve, redo, resume] --> A["queued: estimate, and a warning for an agent"]
  A --> R[a run asks for a machine] --> C{ceilings and batch limit}
  C -- over --> N[no request is sent]
  C -- within --> P{who started the run?}
  P -- a person --> M[the machine is asked for]
  P -- an agent --> K{projected cost within the cap?}
  K -- yes --> M
  K -- no --> N
```

- **Before every request.** `askToRent` in `core/src/rental/allowance.ts` runs for each GPU type, each account and each attempt of a [wait](#waiting-for-a-machine), with the price the provider gives then. The projected cost is that price times `startup_seconds + jobs × seconds_per_job`. For an agent's run it is at least what the last 10 deleted machines of that worker and stage cost for as many jobs, so a batch that states low times is held to the store's history. Without history, the batch's own times count. A `fallback_gpus` type over the cap is passed over and the others are still asked for. Without `fallback_gpus`, the first refusal ends the attempt and no other account is asked. At a cap of `0` an agent is refused whatever the batch states.
- **Per machine.** The cap holds each machine on its own. A run that rents two machines, or a second run, can cost more in all than the cap. The ceilings and the batch limit bound the sum.
- **What queueing answers.** `queue add`, `batch add`, a pick, an approval, a redo, a rerun, a stage alone, a resume and `final queue` without `--hold` queue the work. When it would rent, the answer has `estimate`. For an agent whose start would be refused it also has `warning`: "this would be refused at the start: ...", with the reason, and that a person can start it on the page. The warning comes from the store's history, and for a batch with several GPU types from the dearest one, while the check at the start uses the live price, and the batch file's own times when they cost more. So a run can rent in spite of a warning, or be refused without one.
- **Who counts as a person.** Only a run started on the dashboard page, with **Start a run** or with **Regenerate now** (which starts only a batch that rents nothing), by a caller that `fleet.access` or the desktop app lets in. Every other run is an agent's: `thurcast batch run`, `run` of the core CLI, a run under a Fleet Task or with `--session`, and a run that does not say who started it. It does not matter who queued the batch, so an adapter round that an approval count queues is held to the cap when an agent runs it.
- **Files that cannot be read.** An agent is refused while a budget grant under `_pipeline/rentals/grants/` cannot be read, and the reason names the file. A person's run does not read the grants. A grant file or a use that cannot be read never stops a deletion or a record: the run and the watchdog warn with the file's name when a use was not updated, and go on.
- **What is recorded.** `started_by` in the instance record names the person or the agent whose run asked for the machine.

The dashboard starts the run as a process of its own and names the person to it in `THURCAST_RUN_STARTED_BY`. A Fleet Task or a `--session` name wins over the variable, and a value that is empty or is no caller the config lets in is an agent's. The variable is read once at the start and removed, so no worker, event or session inherits it.

The variable holds back an agent that follows the rules, not one that means to cheat: such an agent has the user's rights and could edit the settings file too. An agent that runs as the same user could set the variable, and nothing prevents that. The ceiling, the batch limit, the maximum age and the provider's own stop still bound what it costs.

## A budget for agents

A person can let agents rent over the agent cap, up to an amount and until a time:

```sh
thurcast rental grant 5 --hours 8
thurcast rental revoke
```

```mermaid
flowchart LR
  G["rental grant, typed by a person"] --> F["grants/ID.json: amount, expiry"]
  A[an agent's run asks for a machine] --> K{within the agent cap?}
  K -- yes --> M[the machine is asked for]
  K -- no --> B{"active grant with enough left?"}
  B -- yes --> U["reserved in grants/ID.uses/, settled at the real cost"] --> M
  B -- no --> N[no request is sent]
```

- **What it holds.** `_pipeline/rentals/grants/<id>.json` has the amount, when it was granted and by whom, and when it expires, at most 168 hours later. Each machine rented under it is a file in `<id>.uses/` with the batch, who started the run, the amount reserved from the projection and, once the machine is deleted, what it cost. What is left is the amount less the settled costs and the open reservations.
- **What still holds.** A grant is never above what is left of the store ceiling when it is given, and every other limit stays: the ceilings, the batch limit, the maximum age and the provider's own stop. One grant is active at a time: a new one ends the one before. Nothing renews a grant, and none exists by default.
- **When it ends.** Expired, used up or revoked, it lets no new machine be rented. A machine that runs then is not stopped: it ends under its batch limit.
- **Where it shows.** `thurcast status` has it under `spend.grant` with every use, and as a `budget` line.

### Commands only a person types

`rental grant`, `rental revoke`, `rental on`, `rental ceiling USD` and `rental agent-cap USD` change what agents may spend, so an agent may not run them. Each one:

- is refused when `FLEET_TASK` is set, when `--session` is given, and when its input or output is not a terminal;
- says what it changes and asks for a word to be typed again: the amount, `revoke` or `on`. Anything else changes nothing.

The refusal comes first, before the arguments or the store are read. A value that can never be accepted is refused before the question. `rental agent-cap 0` sets the cap back: an agent then rents nothing without a budget.

A grant records who gave it. `rental on`, `rental ceiling` and `rental agent-cap` each append a line to `_pipeline/rental-setting-changes.jsonl`: the time, the user name, the setting and its new value. A change on the page is in the dashboard's audit log instead.

Switching rentals off stays open to everyone: `thurcast settings set rentals off`. The HTTP routes do not grant a budget or set the agent cap, and still refuse an agent that turns rentals on or sets the ceiling.

This holds back an agent that follows the rules, not one that means to cheat. An agent that runs as the same user can open a terminal of its own and type the word, or write the settings and grant files directly: nothing prevents that. The [skill](../.agents/skills/thurcast/references/rent.md) forbids it, the grant and the changes file record what was typed and when but not that a person typed it, and the store ceiling, the batch limit, the maximum age and the provider's own stop bound the cost either way.

The Activity page shows what a failed or refused run cost: the cost of its batch's rented instances, 0 when nothing was rented.

## A rented stage

A stage with `"placement": "rented"` runs on a rented instance. Its worker in the [batch](runner.md#a-batch) needs a `rental` block:

```json
"shape": {
  "transport": { "kind": "http", "url": "http://127.0.0.1:8188" },
  "tool": { "name": "shape", "version": "1.0.0" },
  "image": "sha256:<digest of the worker image>",
  "variants": { "default": { "min_vram_mib": 24000 } },
  "rental": {
    "image": "ghcr.io/example/shape-worker@sha256:<digest>",
    "gpu_type": "NVIDIA GeForce RTX 4090",
    "port": 8188,
    "startup_seconds": 120,
    "seconds_per_job": 300,
    "volume": { "id": "<network volume id>", "path": "/weights" }
  }
}
```

- On the instance the runner speaks the same HTTP job contract as locally, to `port`. The link has no authentication and no TLS.
- `startup_seconds` and `seconds_per_job` are your estimates; the budget guard projects cost from them.
- Put the model weights on a network `volume`, so a new instance does not download them again.
- Rented stages that name the same worker share one instance and run back to back. The other fields are in `core/schemas/batch.schema.json`.
- A rented card can run another variant than the local card, and the same seed then draws a different image. Rerun an approved asset on the variant of its approved round.

Two optional fields narrow the machine: `min_ram_gb` is its least memory and `min_cuda` the least CUDA version of its driver. `command` replaces the image's own.

### Secrets on a rented machine

`secrets` in the `rental` block maps an environment variable of the worker to a secret saved with `secret save`: `{ "HF_TOKEN": "huggingface" }`.

```mermaid
flowchart LR
  K[OS keychain] --> A[RunPod account secret, one per machine]
  A --> E[the worker's environment]
  E --> W[the worker answers] --> X[account secret deleted]
```

- The batch, the instance record and the provenance hold the secret's name, never its value, and the runner masks the value in every result and error.
- A run whose secret is not saved rents nothing and says so.
- The account secret is deleted when the worker answers, and also when the machine fails or is deleted. Its name is in the instance record before it is made, so the next run or the watchdog finds and deletes one that was left.
- The account's own API key is never sent to a machine.

## What the runner does

- **Whole batch first.** No instance is created while a job of the stage still waits on a local stage, another worker or an approval. One instance then serves every job of the stage.
- **The next piece beside the transfer.** The card does not wait for files. While one piece is computed, the inputs of the next are sent and it waits in line on the machine, also while the model loads; the finished one is sent back and checked beside the computation. One file moves at a time, and at most three pieces are on the machine: one coming back, one on the card, one in line.

  ```text
  before   card  ▐ A ▌         ▐ B ▌         ▐ C ▌
           files      ▐ A back ▌    ▐ B back ▌    ▐ C back ▌
  now      card  ▐ A ▌▐ B ▌▐ C ▌
           files ▐B up▌▐ A back ▌▐ B back ▌▐ C back ▌
  ```

  A piece counts as made only when its files are home and checked, then it leaves the machine's disk, and the machine is deleted after the last one. A piece is sent ahead only when the ceilings, the batch limit and the maximum age still cover every piece in line at `seconds_per_job` each. `max_job_seconds` starts when the card takes the piece. When the machine is lost or reaches a limit, the pieces the card had taken whose files were not home fail, and those it had not taken stay `waiting`; the next `run` makes those first, and the failed ones after them. A review that arrives meanwhile does not recall a piece in line: it is still computed, and the review holds from the next one on.
- **Budget guard.** Spend is each instance's seconds, from just before creation to deletion, times its price; an instance with no deletion on record counts up to now. Creation is refused when spent plus projected (`startup_seconds + jobs × seconds_per_job`) passes the ceiling; the jobs stay `waiting` and `run` exits 1. Once an instance answers, a timer deletes it when the remaining budget runs out, whatever the runner is doing. Each timer counts only its own instance, so two instances kept alive together by an idle window can pass the ceiling.
- **Batch limit.** `max_cost` in a worker's `rental` block is the most its instances may cost for that batch, over every run of it. Creation is refused past it, and the timer deletes the instance when it is reached, whatever is left under the store's ceiling.
- **Maximum age.** No instance lives longer than `rentals.maxInstanceSeconds`, 4 hours when it is absent. Once it has made a piece, it is deleted before the next one when `seconds_per_job` no longer fits. Its jobs that did not run wait for the next `run`.
- **A stop that needs no runner.** Every instance is created with a stop time: its maximum age, or the moment the money left under the ceilings and the batch limit runs out, whichever is first. RunPod stops the pod at that time (`stopAt`) even when the runner and its machine are dead. A stopped pod is not billed for its GPU, and spend stops counting two minutes after the stop time. An instance whose provider does not confirm the stop time is deleted before any job is sent.
- **A silent worker.** A request without an answer is given up after 30 s (`THURCAST_REQUEST_TIMEOUT_MS`) and sent again, five times in all. A job is sent again only once the worker says that it does not have it. When it never answers, its job fails, the instance is deleted, and the next `run` rents another.
- **A slow or stuck dense piece.** The dense worker gives up a piece that passes [its own limit](dense-shapes.md#a-piece-that-takes-too-long) and goes on. After two in a row the runner deletes the instance.
- **A stuck job.** `max_job_seconds` in a worker's `rental` block is the longest one job may take, with the download and load of the model when the first job does them. Past it the instance is deleted, and the next `run` tries the job again on another. `final queue` sets 900, `dense queue` 1200. Without it a job has no limit of its own.
- **Transfers.** Inputs go up and outputs come back over HTTP, each checked against its sha256 and tried three times. A transfer has no limit in all, only one without progress: it is given up when no byte moves for 30 s (`THURCAST_REQUEST_TIMEOUT_MS`). The runner cannot see the last 4 MiB of an upload leave, so they get up to 84 s more: an upload slower than 50 kB/s can still be cut off. When the third try stops too, the job fails. If any of the three tries got no answer, the instance is deleted even if it still answers other requests, and the next `run` rents another. If the connection only broke each time, the instance is kept when it still answers, and the next job uses it. A job whose outputs do not come back whole fails and nothing of it is kept.
- **What a step says.** The running step says what the runner does: sending an input, preparing the model, drawing or writing the files on the machine, bringing an output back, each with its start time. The worker reports the three in the middle; one that does not is only said to work on the job. About 10 s after an answer is due (a third of the limit, and later at the end of an upload) `thurcast status` and the Pipeline page say "no answer from the machine since 12:36", until it answers. The record's `transfers` count each side as soon as it ends, not when the job ends.
- **A job that hangs.** The dense worker also reports the file it downloads or the ComfyUI step it runs, how far that step is, and its last sign of life. `thurcast status` and the step's page show them while the job runs. When such a job is cut off, its error names the step and the time without a sign of life. However the job ends, the last 16 KB of its ComfyUI log are kept with the step, as for a local job.
- **Deletion.** The instance is deleted once no job of its batch can start, after `idleWindowSeconds`. An instance the provider will not delete keeps counting as spend and makes `run` exit 1.
- **Interruption.** RunPod's API has no spot instances. Any loss of the instance fails the jobs the card had taken whose files were not home; the next `run` rents again, and the job keys mean only what is missing runs again.
- **A stopped runner.** On `SIGINT`, `SIGTERM` or `SIGHUP`, `run` deletes its instances before it exits. The piece on the card and one still coming back are recorded as failed with "the runner was stopped", and pieces in line wait; the next `run` makes them all. A runner killed outright leaves its instance until the next `run` or the watchdog deletes it, or until the provider stops it at its stop time.
- **Local batches.** A run asks the provider nothing unless the queue holds a rented stage, an instance has no deletion on record, or a secret made for one is still to delete.

## A price that rises during the request

RunPod's [create request](https://docs.runpod.io/api-reference-v2/pods/create-a-pod) has no field for a highest price, so the price can rise between the check and the machine.

```text
price read ─► limits ─► secrets stored ─► price read again ─► limits ─► create ─► real price higher?
                        (only a worker with secrets)                              ├─ no ─► the machine is used
                                                                                  └─ yes ─► limits
                                                                                            ├─ hold ─► used at the real price
                                                                                            └─ passed ─► deleted, confirmed gone, refused
```

- The limits are the ceilings, the batch limit, `max_price_per_hour`, the agent cap and a granted budget. A rise that a grant still covers reserves the new price.
- A machine over a limit gets no job. The runner deletes it, asks the provider whether it is gone, and tries up to 4 times. The run or the wait then ends with the limit in the reason, and no other GPU type or account is asked.
- When the provider does not confirm the deletion, the reason says that the machine may still be billed, and its record stays open for the next run or the watchdog.

What remains open:

- The seconds between creation and deletion are billed. They count as spent, and against a grant that the machine was reserved under.
- The runner does not see a price that changes after the machine was created. RunPod's [pricing](https://docs.runpod.io/pods/pricing) and [billing](https://docs.runpod.io/accounts-billing/billing) pages do not say whether the price of a running pod is fixed.
- A price of 0 in RunPod's answer counts as no price: the one read before the request is kept.
- The provider's own stop time is set with the request, from the price read before it. When the real price is higher and the runner is dead, that stop can come after the money under a ceiling runs out. The runner's own timer uses the real price.

## Waiting for a machine

A provider can have no machine of the asked type free. A run started with **Start a run** on the dashboard, or with `run --wait-for-gpu`, then waits and asks again, so a person starts it once. Without the flag the run ends and says why.

```text
Start the run ─► ask for a machine ─► one is free ─► the batch runs
                   ▲        │
                   │        └─► none is free ─► "Waiting for an NVIDIA A40" on Activity
                   └── after gpuRetrySeconds ──────┤
                                                   └─► ends: Stop waiting, gpuWaitSeconds over, the runner stopped
```

- Two answers of RunPod are waited for: no instances are available, and the free machine lacks the resources for the pod. Any other refusal ends the wait, as it ends a run. A price RunPod does not answer for a moment (no connection, 429 or 5xx) is asked again. With two accounts or more, one that refuses for another reason is left out for the rest of the wait.
- Waiting costs nothing: no machine exists. One that another batch left idle is deleted first, whatever `idleWindowSeconds` says. If it cannot be deleted, the run does not wait. Before each attempt the settings and the price are read again and checked against the ceilings, what is left of the batch limit and, for an agent's run, the agent cap. One that no longer allows the machine ends the wait, and so does a machine whose real price passes a limit.
- One attempt runs at a time, so a wait ends with one machine at most. The attempts share one instance record and publish one `thurcast.rental.waiting` event.
- The Activity page has a row for each batch that is not done: what happened last in plain words, with the provider's full answer behind it, and one next step (Release, Start a run, Try again, Stop waiting, or the setting that is missing). A batch on hold can be released from that row, or from the start dialog, also while a run works; start it once that run ends. One whose job was stopped halfway waits until that run ends.
- **Stop waiting** on the Activity page, or `rentals stop-waiting`, ends it. The batch stays in the queue and the next run asks again. A stop in time also keeps that run from waiting for another machine. One that arrives after its wait is over does nothing: it does not end the wait for another machine or of a later run. Once a machine is found there is no wait to stop, and the page shows the machine instead.
- The run is a process of its own. A restart of the dashboard leaves it waiting, and one that was killed is shown as ended.
- The runner works on nothing else in the store while it waits.
- `_pipeline/rentals/waits/<batch>--<worker>.json` holds what the page shows: since when, how many attempts, and why it ended. The next run clears it.

## More than one GPU type

`fallback_gpus` in a worker's `rental` block lists other GPU types that run it. When the provider has none of `gpu_type`, they are asked for in that order, and still one machine is rented. A type is passed over when it costs more than `max_price_per_hour`, or when the batch would pass a ceiling, its limit or, for an agent's run, the agent cap at that price. A dry run and the start dialog show the dearest type that fits. A type the provider refuses for itself is not asked for again in that run, and the others still are. A waiting run asks for all of the rest each time.

## The watchdog

```sh
node src/cli.ts rentals watchdog --store ~/assets   # run it from a timer
node src/cli.ts rentals --store ~/assets            # spent, ceiling, and instances not yet deleted
```

Run the watchdog from a timer whenever rentals are enabled: it is what catches an instance a killed or hung runner left behind.

Every instance is named `thurcast-<store id>-<batch>-<worker>-<time>`, and its record is written before the provider is asked. The store id is in `_pipeline/store.json`. A copy of the store shares that id, so a watchdog run on the copy deletes the original's instances. The watchdog deletes an instance of this store when no runner works on the store, when its batch is not `running`, or when it is older than `rentals.maxInstanceSeconds`. It exits 1 when an instance could not be deleted or the provider could not be asked.

## The dry run

```sh
node src/cli.ts run --dry-run --store ~/assets [--batch NAME | --all]
```

It prints, per batch and worker, the instance it would create, the projected seconds and cost, and what is already spent of the ceiling. It reads prices from `rentals.prices`, else from `price_per_hour` in the worker's `rental` block, and asks the provider nothing, so it works with rentals disabled. A GPU type neither lists is an error.

## The utilisation record

A worker reports `gpu_samples` in its result: one per second with its utilisation, memory and phase (`load`, `compute` or `io`). When an instance is deleted, the runner writes `_pipeline/rentals/batches/<batch>.json` with the batch's billed seconds split into start-up, model load, compute, waiting and idle, and with `sending_seconds`, how long files moved to and from its instances. Files move mostly while the card computes, so those seconds are not a part of the split. `thurcast rental spend` and the Machine and spend tab show the same per machine, with the share of the paid time in which the card computed; there, waiting and idle are one number. When the compute share is under `rentals.minComputeShare`, it opens the finding `rental-compute-share-<batch>`.

## The rentals report

`core/src/rentals-report.ts` reads `_pipeline/rentals/instances/<name>.json` and only reads: it calls no provider. An instance is `forgotten` when it is not deleted while no runner holds the store or its batch is not running. Whether a runner holds the store is read from `/proc/net/unix`, so the dashboard must run in the runner's network namespace: in a container of its own it would see every pod as forgotten. A record that cannot be read counts as forgotten, since it may be a pod still billing. Its `accounts` list each rental account of the store settings in order, with what its instances cost; an instance with no `account` counts for the first RunPod account. The Activity page shows that list when there are two accounts or more; reading it touches no keychain.

## Events

Each change of an instance record is published in the runner's [event stream](runner.md#events) as `thurcast.rental.requested`, `.starting`, `.running`, `.deleted`, `.waiting` or `.refused`. The subject is the instance's name; the correlation is the batch. `deleted` carries why in `ended`: `drained`, `budget`, `max-age`, `interrupted`, `refused`, `stopped`, `start-timeout` or `watchdog`. The watchdog's own deletions are not published.

## RunPod

`core/src/rental/runpod.ts` speaks the RunPod REST API v2 (v1 was retired on 15 November 2026). Quirks to know:

- The worker's address is taken from the pod's `runtime.ports`, as `http://<ip>:<public>` for the `private` port. That mapping is read from RunPod's example, not stated in its docs; check it on the first real run.
- `DELETE` answering 404 counts as deleted. A pod in a list that does not match the published shape is kept by id and name as failed, so someone else's pod cannot break the watchdog.
- A refused creation is followed by a lookup and delete of that name, in case the creation went through after all. The two answers that say there is no machine need no lookup unless their status is 5xx. After one without an answer (no connection, a timeout, 5xx) no other type or account is asked: a machine may exist that is not listed yet. Its record stays open, and the next run or the watchdog deletes the machine or closes the record. A dry run leaves that record out of what was spent.
- `gpuTypes` reads `GET /catalog/gpus` and takes `memory` as GB, the shape of one GPU in `GET /catalog/gpus/{id}`. Check both shapes against a real answer before using `gpuTypes`. `verify` reads `GET /pods?limit=1`, and asks `GET /catalog/gpus` and `GET /account/secrets` only whether the key may read them. A key that may not read secrets passes with a warning.
- A RunPod key needs `catalog:read`, and read and write on pods; a worker with a secret, such as the final images, also needs read and write on secrets. The key test shows the reads only: whether the key may create and delete shows on the first run.
