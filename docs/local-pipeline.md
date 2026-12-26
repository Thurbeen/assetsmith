# Local pipeline

The `thurcast` command turns a text prompt, or a concept image, into a game-ready low-poly 3D model on one local GPU: a simple mesh (2,000 triangles by default) that carries its detail in a texture, a normal map and an outline. Open weights only; no paid service or account.

```text
prompt ──► concept ──► views ──► cutout ──► shape ──► game ──► game.glb
image  ─┘  FLUX.2     FLUX.2    BiRefNet    TripoSG   Blender (bpy): smooth, decimate to budget,
           klein 4B   klein     (each view) 1.5B      UV unwrap, 4-view texture bake, normal map
                                                      from the raw mesh, outline shell, humanoid rig
           (redraws   edit:                           previews: front, three-quarter, side, back
           an image)  back, left, right
```

Each stage runs as its own process, so the GPU is free between stages. Its outputs sit in the asset folder next to `asset.json`, which keeps every stage's params, status, metrics and timing. Re-running a stage marks the later ones stale. The asset commands without `asset` (`thurcast new`, `thurcast run <folder>`, and so on) print a line naming the new form and still run until the next release.

`views.sides` picks the views to draw, from `back`, `left`, `right` and `top` (seen from directly above). The default is the three side views; later stages use only those three, so `top` is a reference image for modelling.

`views.<side>_shape` names an image in the asset folder, such as a plain outline of a hex tile seen from above. That side is then drawn from the front and the shape image together, so a rigid object keeps an exact outline in a view the model would not otherwise rotate to.

`thurcast asset guide <folder>` renders those images in flat grey from the asset's proxy mesh (`raw.glb` from the shape stage), or from a flat slab with `--proxy slab` for a tile with no mesh yet, and sets `views.<side>_shape`. Run the views stage again to redraw from them. It needs no GPU.

The concept and views stages take several asset folders in one process (`python -m thurcast.stages.concept <folder>...`, then `views`), loading each model once for the batch. A failing asset is recorded as failed and the others go on. Once `thurcast setup` has fetched the weights, `HF_HUB_OFFLINE=1` skips the Hugging Face update check.

The work folder with `asset.json` is not a production store: the store has one `manifest.json` per asset, as the [store contract](store-contract.md) says.

## Install

Linux with an NVIDIA GPU of 8 GB or more, [uv](https://docs.astral.sh/uv/) and git.

```sh
uv sync
uv run thurcast setup          # TripoSG code + weights (about 30 GB in ~/.cache)
```

`THURCAST_HOME` moves the TripoSG checkout (default `~/.cache/thurcast`); weights use the Hugging Face cache.

## Use

```sh
uv run thurcast asset new dwarf --prompt "a stocky dwarf blacksmith with a leather apron" --run
uv run thurcast asset new viking --image concept.png --prompt "Keep the horned helmet. Remove the axe." --run
uv run thurcast asset stage shape work/dwarf --set shape.seed=7     # re-run one stage with a new param
uv run thurcast asset run work/dwarf --from game                     # then the stages after it
uv run thurcast asset show work/dwarf                                # status, params, metrics (JSON)
uv run thurcast asset rig-pose work/dwarf left.png --view left       # then: asset run work/dwarf --from cutout
uv run thurcast ui                                             # web interface on http://127.0.0.1:7860
```

## The app from the command line

The same `thurcast` command does what the dashboard and the desktop app do, on the projects of the dashboard config (`--config FILE`, else the config the app reads; `--project ID`, else the first project). Each command calls the function the app's route calls, so both give the same answer. `thurcast capabilities --json` lists every command with its pages, file and routes, and `--help` after a noun or a command shows its usage. These commands need Node and `npm ci` in `core/` and `dashboard/`.

`thurcast status` is the one answer to "where are we": what runs and where, what waits for a person with the command that decides it, each failed stage or failed check with its reason and the command that comes next (none when [later batches made the work](pipeline.md#work-that-later-batches-made)), each batch with its standing (ready to start, on hold, stopped, waiting for a machine, or refused with what the provider answered) and how many of its stages are done, the rented machines still up, how many assets have [2D pictures and 3D models](dashboard.md#2d-and-3d), one line on the [ideas](direction.md#the-asset-list) when the project has any, and what rentals have cost against the ceiling and the agent cap.

Output is JSON when stdout is not a terminal or with `--json`, else lines for a person; `--text` prints those lines also when stdout is not a terminal. Exit codes: 0 done, 1 refused (the error says why, as the app would) or a `batch run` with a failed job or a refused batch, 2 wrong usage or a config that cannot be read, 3 a crash, 4 a `batch run` without a batch, which lists the ready batches and starts nothing ([the answer](runner.md#which-batches-a-run-starts)). With `--json`, an error is `{"error": "..."}` on stderr.

Every command line call counts as an agent's, as a call from outside the dashboard page does, except the five [commands only a person types](rental.md#commands-only-a-person-types) in a terminal: under `FLEET_TASK` it is named after that Task. A decision typed on the command line (a pick, an approval, a redo) is therefore recorded as `owner, through Fleet Task NAME, session NAME` with [the words of the person](pipeline.md#the-words-of-the-person), `owner, through session NAME` with `--session NAME`, or `owner, through an agent on the command line`; only a decision made on the page is recorded as `owner`, and a QA pass is recorded under the caller's own name. Since every call counts as an agent's, `thurcast batch run` rents no machine whose projected cost is over `rentals.agentCap` ([when it is checked](rental.md#estimates-and-the-agent-cap)). A command that queues work answers with `estimate` when it would rent, and with `warning` when that start would be refused, as the route does; `--text` prints both as lines. A person can start it on the page. Only the app switches rentals on. A dashboard that is already running picks up a moved storage root at its next start. The [skill](../.agents/skills/thurcast/SKILL.md) teaches an agent to run the pipeline through these commands.

### Paid batches and checks

| Command | What it answers |
| --- | --- |
| `thurcast batch run [BATCH] --dry-run` | What would start and where, what it would rent, its projected cost, the batch limit, the store ceiling, the agent cap, what is spent, and what would refuse it. A batch that is refused is listed as a problem and stops no other. It asks the provider nothing and does not look for the rental key or a worker's secrets, so it cannot say that one is missing or a GPU is out of stock. It rents nothing and queues nothing. |
| `thurcast batch add FILE --hold` | Queues a batch on hold. Nothing of it runs until `thurcast batch resume BATCH`. A run an agent starts is still held to the agent cap. |
| `thurcast final queue`, `thurcast final report BATCH` | [Final images](final-images.md) of the project. |
| `thurcast rental spend` | What rented machines cost against the ceiling, per account and per machine, and the machines with no deletion on record. |
| `thurcast rental watchdog` | Deletes the rented machines of this store that outlived their batch. It exits 1 when the provider could not be asked. |
| `thurcast store verify` | Whether every file a manifest names still has its hash. |

### Pictures in a chat

`thurcast sheet` draws one PNG that an agent can show in its chat, so a person can choose without opening the dashboard:

| Command | The sheet |
| --- | --- |
| `thurcast sheet previews [ASSET...] [--round ROUND]` | A row per asset and a numbered cell per design, from its newest preview round or from `ROUND`. Without `ASSET`, every asset that has one. |
| `thurcast sheet compare ASSET ROUND ROUND` | Two preview rounds of one asset side by side, a row per design. |
| `thurcast sheet asset ASSET` | The newest picture of each stage and view of one asset, or those of the [version a person keeps](pipeline.md#the-current-version), after its previews, with its round; a stage sent back for a redo shows its last picture until the new one is drawn. Turntable frames and mattes are left out. |
| `thurcast sheet versions ASSET` | Every version of one asset, oldest first, with its number, its state and the preview of its furthest result; a version that made nothing keeps its place and reads `no result`. |

A sheet is at most 2048 px wide, four cells to a row. More than 8000 px of height is refused, with a command that asks for less. The file goes in `~/.cache/thurcast/sheets` (under `$XDG_CACHE_HOME` when it is set), which keeps the newest 50; the store is never written.

The answer gives the sheet's absolute path and size, a legend (`cells`: asset, round, design or stage and view, and the absolute path of the original), and `left_out`, the assets with no preview to show. A picture that cannot be decoded keeps its cell, marked `unreadable`. The answer holds no link to the dashboard: the host and port are arguments of the server, not part of the config.

`thurcast run list` and `thurcast gate list` give each file's absolute path as `file`, beside its store-relative `path`; a file missing on this machine has no `file`.

## Profiles

A profile holds what one game needs. `generic` is the default; any other profile overrides parts of it. `subject` changes only the concept and views wording: one subject on a plain light grey background, with view prompts that fit any subject, not only characters.

A profile that belongs to one project stays out of this repository. Put its TOML file in the private profile folder: `$THURCAST_PROFILES`, else `$XDG_CONFIG_HOME/thurcast/profiles` (`~/.config/thurcast/profiles`). `thurcast profiles` lists the bundled and the private profiles together, and a private profile wins over a bundled one of the same name. A profile for every project goes in `src/thurcast/profiles/`.

An asset created with `--project <config> --kind <kind>` takes its concept, redraw and view prompts, and its views, from that [project config](project-config.md): the core prints them with `node core/src/cli.ts project prompts`, so the view and pose rules are written once. Its profile still gives every other param. Without `--project`, the profile's prompts apply as before. Building those prompts needs Node and `npm ci` in `core/`.

`thurcast profiles` prints every profile and its params; the bundled ones are in `src/thurcast/profiles/`. The outline is a second, single-sided material in the same skinned mesh, so it follows the rig in any glTF viewer. Toon or rim lighting is the game engine's shader, not part of the `.glb`.

## VRAM

Measured on an NVIDIA RTX 2080 with 8 GB: each stage peaks under 6 GiB (TripoSG shape is the largest, at 5.6 GiB), so only one GPU stage runs at a time. Blender runs on the CPU.

## Models and licences

| Model | Licence |
| --- | --- |
| [FLUX.2 klein 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) | Apache 2.0 |
| [Z-Image-Turbo](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo) (optional: `concept.model`) | Apache 2.0 |
| [BiRefNet](https://huggingface.co/ZhengPeng7/BiRefNet) | MIT |
| [TripoSG](https://github.com/VAST-AI-Research/TripoSG) | MIT |

The revisions are pinned in the stage that loads each model. TripoSG's `diso` CUDA extension is replaced by scikit-image marching cubes, so no CUDA compiler is needed.

### Licences

A model or tool joins the pipeline only if its code and weights allow commercial use in the EU, with no revenue cap and no gate. That rules out:

- the open Hunyuan3D models, UltraShape, BPT and HY-Motion: Tencent's community licence does not apply in the EU, UK or South Korea;
- FLUX.2 klein 9B, MeshAnything V2, PartPacker, SeqTex and RigAnything: non-commercial;
- Stability's models: free only under $1M yearly revenue, and gated;
- motion models trained on HumanML3D or AMASS (MDM, MoMask, T2M-GPT, MotionGPT): non-commercial training data;
- GVHMR and MotionStreamer: their licence excludes entertainment animation;
- NVIDIA's nvdiffrast and nvdiffrec, which TRELLIS.2 and Pixal3D install by default: non-commercial. Textures are baked in Blender instead.

Two GPL-3.0 packages are imported: Blender (`bpy`) by the `game` stage and the Blender worker, and PyMeshLab by the `shape` stage. The repository holds none of their code, and thurcast's own code stays [MIT](../LICENSE). A bundle of thurcast with these packages must follow the GPL.

Every other GPL tool, such as QuadWild-BiMDF, runs only as a separate process that writes a file thurcast reads; none of its code is linked or imported.
