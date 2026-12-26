# What is going on, and trying again

`thurcast status --text` answers in one go. Its headings:

| Heading | Meaning | What to do |
| --- | --- | --- |
| `running` | a stage runs now, on this machine or a rented one, since when and what it cost so far | wait; do not start another run |
| `waiting for you` | a decision of the person, with the command that records it, or `on the page: no command yet` | show the pictures, ask, then run that command; without a command, tell the person where it waits |
| `waiting for a machine` | the provider has no machine of that type free; the run asks again by itself and nothing is charged | wait, or tell the person |
| `failed` | a stage ended with an error, or its check did not pass; the reason is on the next line | read it; fix the cause when it names one; then run the `next:` command. `nothing to run again` names the later batches that made the work: leave it. `not offered` names a later model that may be the missing one: ask the person |
| `ready to start` | a batch has jobs that can start | the `next:` command; while another run works, wait for that run first. `stopped, not finished` on the line: its runner ended or its machine was deleted while a stage ran |
| `on hold` | a batch waits on something, named on the line: it was queued with `--hold`, or a person set a hold after a stage | fix what the line names; `thurcast batch resume BATCH` only when asked, since later stages may rent |
| `stopped` | the batch was stopped, by a person or by a new pick; the reason is on the line | `thurcast batch resume BATCH` only when asked |
| `refused` | the batch cannot run, or the provider refused its machine; the reason is on the line | report the reason; when its cause is gone, run the `next:` command |
| `machine up` | a rented machine exists and costs money | expected while its batch runs |
| `machine forgotten` | a rented machine whose batch no longer runs; it still costs money | tell the person at once, with the line of [rent.md](rent.md) that deletes it |
| `machine unknown` | a rental record that cannot be read: a machine may still be up | tell the person at once |
| `problem` | something status could not read, such as the rental settings | report it as written |
| `gpu` | this machine's GPU is busy with something else | wait before a run on this machine |
| `ideas` | how many ideas and drafts, how many wanted assets are not created, how many assets come from no idea | tie the assets with `thurcast asset link FILE`: see [direct.md](direct.md) |
| `spend` | rentals on or off, spent, ceiling, agent cap | quote it when asked what it cost |

Each batch line also counts its stages, as in `27 of 28 stages done, 1 failed`, and says `no approval asked` when none of its stages waits for the person's approval. `--json` gives the same facts with every field: `project`, `store`, `runner`, `batches`, `running`, `waiting`, `failed`, `ideas`, `spend`, `problems`.

## Try again

- A failed stage or a batch the provider refused: `thurcast batch run BATCH` tries it again. Nothing already produced is redone: a job whose result exists is skipped, and a batch whose work later batches made is refused with their names. Do not add `--again` by yourself ([rent.md](rent.md)).
- A batch the provider refused: `status` keeps the reason on its `refused` line. Report it in the person's words (no balance, no machine free, a key without permission), and try again only after the cause is gone.
- An asset that ran well and looks wrong: a new version of it, with [regenerate.md](regenerate.md).
- A stage that failed for its params: `thurcast batch rerun-params ASSET STAGE`, then `thurcast batch rerun ASSET STAGE --set key=value` ([stages.md](stages.md)).
- `cannot reach the worker at http://127.0.0.1:8188`: the image worker of this machine is not running. The report adds a `fix` line that names the worker and the page. Tell the person; `docs/image-worker.md` in the repository says how it is started.

## More detail

- `thurcast run list` lists every asset with its runs, steps, preview rounds and designs.
- `thurcast run show ASSET` gives one asset's runs with the state of each step, its rounds, designs, 3D models by round with the names of their animations, and reviews, also before its first run.
- `thurcast board show --text` prints one block per path, the batches that share a step: its steps with their counts and where they run, and its batches and where each stands. `thurcast run list --text` says where each asset is.
- `thurcast batch list --text` lists the queue.
