---
name: rtx3090-image-to-3d
description: Generate game-ready 3D assets (FBX/GLB with LODs, UCX_ collision, base-colour, normal and PBR metallic/roughness textures) from a concept image using the local RTX 3090 pipeline at F:\Code\ai-3d-pipeline (Hunyuan3D-2 or Microsoft TRELLIS.2). Use when the user asks to create, generate or "make a 3D model / prop / mesh / game asset" from an image, sprite or concept art, or wants to batch-produce props for a game project. Includes a review loop that compares the asset with the concept image, scores it against a rubric, and repairs or regenerates it until it passes.
argument-hint: |-
  <image and what to make>   build a game-ready 3D asset from a concept image
  help                       list what this skill can do; starts nothing
---

# Local 3D asset pipeline (RTX 3090: Hunyuan3D-2 or TRELLIS.2, then headless Blender)

This skill was built for, and tested on, one Windows PC with an NVIDIA RTX 3090 (24 GB VRAM). The paths
and timings below are from that PC. The skill only drives the pipeline. The server, the client and the
Blender clean-up are a separate project, which must be installed on the computer that runs the job.

## Help (`/rtx3090-image-to-3d help`)

This skill has no sub-commands: you ask for what you want in words. `help` as the only word → print this table as-is (a table, not a code block, so long lines wrap inside their column), then stop. Don't check the server and don't start a job.

| Ask | What happens |
|---|---|
| "Make a 3D model from this image" | Checks the server (starts it if it is down), picks the model, preps the image, builds, verifies the files, then runs the review loop against the concept image (pass mark 85, up to 3 builds). |
| "…with trellis2" or "…with hunyuan3d" | Uses that model. If you name none, it picks: `trellis2` for fine detail and real metal, `hunyuan3d` for painted or matte art. |
| "…as a draft" or "…at hero quality" | Sets the quality preset: `draft` (1.5k triangles), `standard` (3k, the default), `hero` (20k, with a baked normal map). |
| "…and skip the review" | Builds and verifies once. No review loop. |
| "Make these props" (several images) | The same steps for each prop, with all jobs for one model run before the other. For a whole folder with QA contact sheets, use `/3d-asset-batch`. |
| "Is the server up?" or "What is the GPU doing?" | Runs `asset_client.py health` and `monitor.bat --once`. Starts nothing. |
| "Cancel that job" | Runs `asset_client.py cancel <job_id>`. |
| `/rtx3090-image-to-3d help` | This list. |

Output is `SM_<Name>.fbx` and `.glb`, LOD files, `UCX_` collision and textures, in the folder you name. Rules for the Blender clean-up are in `blender-bpy`.

On another computer, two environment variables replace the built-in values:
- `ASSET_PIPELINE_HOME`: the pipeline folder. Check it first (`echo $ASSET_PIPELINE_HOME` in bash,
  `$env:ASSET_PIPELINE_HOME` in PowerShell). If it is set, use it in place of `F:\Code\ai-3d-pipeline` in
  every command below.
- `ASSET_PIPELINE_URL`: the server address. `asset_client.py` reads it itself.

| What | Where |
|---|---|
| Service (FastAPI) | `http://127.0.0.1:8000` |
| Pipeline home | `F:\Code\ai-3d-pipeline` |
| Client | `F:\Code\ai-3d-pipeline\integrations\asset_client.py` (standard library only; any Python 3.8+) |

The same skill folder is linked for Claude Code, Codex and Antigravity. The commands work in PowerShell
and in bash.

Notes for sandboxed agents:
- The client needs to reach `127.0.0.1:8000`, and the server writes files into `--out-dir`.
- If `health` says the server is unreachable but the user says it is running, the sandbox is probably
  blocking localhost. Re-run the command with network access (or outside the sandbox) before you
  conclude that the server is down.
- A build takes minutes. Run it in the background, or with a timeout of at least 15 minutes.

## 1. Check the service
```bash
python F:/Code/ai-3d-pipeline/integrations/asset_client.py health
```
The output includes `default_backend`, and for each model (`backends`) whether it is `installed` and
`alive`.

If the service is down, start it. Startup takes about 10 s; models load on the first job that needs them.
```bash
cmd /c "F:\Code\ai-3d-pipeline\start_server.bat"   # long-running: launch it in the background
```
Only one GPU job runs at a time, and extra jobs wait in a queue. Never start a second server.

## 2. Choose the model (`--model`)
| | `hunyuan3d` (Hunyuan3D-2, server default) | `trellis2` (Microsoft TRELLIS.2-4B) |
|---|---|---|
| Material | base colour only (metallic 0 / roughness 0.8) | PBR: base colour + metallic + roughness maps |
| Strengths | colour stays close to painted, matte concepts | sharper detail (trim, gems, rivets), saturated colour, tidier invented back sides |
| Weaknesses | colour can look washed out | may read stylised art as metal; may face 90° off; deepest LODs may be skipped |
| Hero time (warm) | 3-10 min, peak ~10 GB VRAM | ~3-3.5 min, peak 3.5-8.6 GB VRAM |

How to choose:
- If the user names a model, use it.
- For hero props with fine detail or real metal, prefer `trellis2`.
- For painted or matte concepts where the exact colour matters, prefer `hunyuan3d`.
- If a hero prop could go either way, make both (`<Name>` and `<Name>_T2`) and compare them.

Run all jobs for one model before switching to the other. Each switch reloads the weights (~40 s
Hunyuan3D-2, ~90 s TRELLIS.2). While it is loaded, the TRELLIS.2 worker holds about 25 GB of system RAM.

## 3. Prepare the input image
The image is the spec, so its quality caps the asset's quality:
- one object in a 3/4 view from slightly above, with the whole object in frame and nothing cropped
- flat, even lighting: no cast shadows and no dramatic rim light, because they bake into the geometry
  and the texture
- a transparent PNG or a plain background (the background is removed automatically)
- 1024 px square or larger

No local text-to-image model is installed. If the user only has a description, ask them for an image, or
generate one with a tool they approve.

## 4. Submit and wait
```bash
python F:/Code/ai-3d-pipeline/integrations/asset_client.py build <image.png> <AssetName> \
    --out-dir <absolute path inside this project> --quality standard --height <metres> [--model trellis2]
```
- `AssetName`: PascalCase; letters, digits and underscores only. Output: `SM_<AssetName>.fbx/.glb`.
- `--out-dir`: always an absolute path inside the current project, e.g. Unity `Assets/Art/Generated`,
  an Unreal import folder, or a Godot `res://` folder on disk.
- `--height`: always a real-world height in metres (crate ~1.0, door ~2.1, barrel ~1.1, chest ~0.9).
  Without it the asset comes out about 2 m tall.
- Omit `--model` to use the server default (`default_backend` from `health`).
- Other flags: `--tris`, `--lods`, `--bake-normals <px>`, `--seed`, `--no-texture`.

Quality presets (the same for both models, except where noted):

| `--quality` | LOD0 tris | LODs | Normal map | hunyuan3d | trellis2 |
|---|---|---|---|---|---|
| `draft` | 1.5k | 1 | - | ~1 min | 512 voxels, 1024 px textures |
| `standard` | 3k | 2 | - | ~2 min | 1024 voxels, 2048 px textures |
| `hero` | 20k | 3 | 2048 px, baked from the high-poly | 3-10 min (150k-face high-poly) | ~3-3.5 min (1024 voxels, 4096 px PBR, 200k-face high-poly) |

The trellis2 draft and standard presets have not been timed; they are faster than hero.

Do not ask TRELLIS.2 for 1536 voxels (`resolution=1536` in the Python API). It does not fit in 24 GB. The
job runs out of memory, retries at 1024 and sets `result.warning`, and the failed attempt wastes about
8 minutes.

To submit from a project's Python script instead:
```python
import sys; sys.path.insert(0, r"F:\Code\ai-3d-pipeline\integrations")
from asset_client import build_asset
job = build_asset("concept.png", "Barrel", out_dir=r"<abs out dir>", target_tris=3000, height=1.1)
job = build_asset("hero.png", "Throne", model="trellis2", quality="hero", out_dir=r"<abs out dir>", height=1.6)
```

## 5. Verify before reporting success
Check one asset per call:
```bash
F:/Code/ai-3d-pipeline/venv/Scripts/python.exe F:/Code/ai-3d-pipeline/verify_assets.py <AssetName> <out-dir>
```
- It must print `RESULT: PASS`. Its dimensions are in the FBX's local axes, with Y up.
- Report to the user:
  - the FBX and GLB paths
  - the triangle counts
  - `result.warning`
  - `textured=False`, if it appears
  - fewer LOD files than requested (TRELLIS.2 skips a LOD that cannot shrink further)
- A `PASS` only means the files are well formed. It says nothing about whether the asset looks like the
  concept. Run the review loop in section 6 before you call the asset final.

## 6. Review loop: compare with the concept, then improve
Run this loop for every asset, unless the user asks for a quick draft or says to skip the review. Tell the
user the pass mark and the build limit before the first build.

| Setting | Default | Meaning |
|---|---|---|
| Pass mark | 85 | Use the user's number if they give one (for example 95). |
| Build limit | 3 | GPU builds per asset, including the first. |
| Attempt limit | 6 | Judged states per asset (builds plus repairs). |

The script is `scripts/compare_to_concept.py`, beside this file. It needs Blender but not the GPU, and one
comparison takes about 7 s. An "attempt" is one state of the asset that gets judged.

`<review-dir>` defaults to `<out-dir>/reviews`. In a game project, pass `--review-dir` with a folder that
the engine does not import (for example `<project>/ArtSource/reviews`), because snapshots hold copies of
the FBX and textures.

### 6.1 Compare
```bash
python <skill-dir>/scripts/compare_to_concept.py compare <AssetName> <out-dir> --concept <image.png> [--review-dir <dir>]
```
The script sweeps a camera around the GLB, keeps the view whose silhouette overlaps the concept best, and
writes two files into `<review-dir>/<AssetName>/attempt_<N>/` (`N` counts up by itself):

- `compare.png`, a 3 x 2 sheet:

  | | Left | Middle | Right |
  |---|---|---|---|
  | Top | concept | asset, matched view | silhouette difference: grey = both, red = concept only, blue = asset only |
  | Bottom | asset, back | asset, side | asset, top |

- `metrics.json`, also printed as the last line (`COMPARE_JSON {...}`):

  | Field | How to read it |
  |---|---|
  | `silhouette_iou` | Overlap of the two outlines, 0 to 1. Above 0.90 is a close match and 0.80 to 0.90 is fair. Below 0.80, a part is missing, extra or the wrong size. Unrelated objects still score about 0.65, so this number is not a percentage of likeness. |
  | `matched_view`, `matched_view_facing` | The camera that matched. Azimuth 0 is the asset's front (-Y). A front-view concept that matches from `side` or `back` means the asset faces the wrong way, unless `facing_ambiguous` is true (a symmetric object): then decide from the sheet. |
  | `aspect_error_pct` | Width-to-height difference from the concept. Above 8 means the proportions are off. |
  | `colour_difference` | Mean RGB difference over the shared area, 0 to 1. Lighting adds about 0.10. Above 0.15, compare the colours on the sheet. |
  | `material.metallic` | Mean, and the share of texels above 0.5. A high value on a painted or matte concept is the trellis2 metallic fault. |
  | `warnings` | For example, a concept background that is not plain, which makes `silhouette_iou` unreliable. |

Then save the attempt, so that a later rebuild or repair cannot destroy it:
```bash
python <skill-dir>/scripts/compare_to_concept.py snapshot <AssetName> <out-dir> --attempt <N> [--review-dir <dir>]
```

### 6.2 Judge
If you can start a subagent, give the judging to a fresh one, so that the judge has not seen the build
history and is not marking its own work. Give it only the concept image, `compare.png`, `metrics.json` and
the rubric below. If you cannot start a subagent, judge the attempt yourself, and write the scores before
you read the scores of earlier attempts.

Score each criterion from 0 to 10, with one sentence of evidence that names what is seen on the sheet.

| Criterion | Weight | What 10 means | Anchor |
|---|---|---|---|
| Silhouette and proportions | 25 | The outline and the width-to-height ratio match the concept. | `silhouette_iou` >= 0.90: 9-10; 0.85: 8; 0.80: 7; 0.75: 5-6; lower: 4 or less. Move at most 1 point from the anchor, and say why. |
| Parts | 20 | Each distinct part of the concept is present, separate and in the right place. Nothing is fused, missing or added. | Count the parts on the concept, then find each one on the asset. |
| Colour | 15 | Hue, saturation and value match, part by part. | `colour_difference`, `mean_rgb_*` |
| Material | 10 | Matte parts are matte and metal parts are metal. | `material.metallic` |
| Surface detail | 15 | Small features (rivets, trim, gems, panel lines) are present and sharp. | matched view |
| Facing and grounding | 5 | The front faces -Y, and the asset stands upright on the ground. | `matched_view_facing` |
| Back and hidden sides | 10 | The invented sides continue the design with no holes, smears or collapsed geometry. The concept cannot show them, so judge whether they are believable, not whether they match. | back, side and top panels |

Score = sum of (points x weight) / 10, from 0 to 100. The attempt passes when all three are true:
- the score is at or above the pass mark
- no criterion is below 6
- `verify_assets.py` printed `RESULT: PASS`

The judge also returns up to three defects, worst first, each with the criterion it belongs to. Write the
result to `<review-dir>/<AssetName>/attempt_<N>/review.json`:
```json
{"attempt": 2, "score": 81.5, "passed": false,
 "scores": {"silhouette": 8, "parts": 9, "colour": 8, "material": 4, "detail": 9, "facing": 10, "back": 8},
 "evidence": {"material": "Painted orange clay in the concept is dark red metal on the asset; metallic mean 0.99."},
 "defects": [{"criterion": "material", "what": "whole body reads as metal"}],
 "change_made_before_this_attempt": "first build: trellis2, hero"}
```

### 6.3 Improve
Fix the worst defect first, with the cheapest fix that can remove it. Change one thing per attempt, so that
the next score shows whether the change helped.

| Defect | Fix | Cost |
|---|---|---|
| Faces the wrong way | repair: `rotate_yaw_deg`, `ground_and_center`, `rebuild_ucx` | seconds |
| Painted or matte concept came out as metal (trellis2) | repair: `clamp_metallic` 0.0-0.1, `roughness_floor` 0.65 | seconds |
| Wrong height, or not on the ground | repair: `scale_to_height_m`, `ground_and_center` | seconds |
| Missing LOD, faceted shading | repair: `rebuild_lods`, `smooth_angle_deg` | seconds |
| Wrong outline, or a part is missing, fused or added | rebuild with a new `--seed`. If the next build has the same defect, use the other model. | one build |
| Soft or missing small detail, thin parts lost | rebuild one preset higher (`standard` to `hero`), or with `trellis2` | one build |
| Washed-out colour (hunyuan3d) | rebuild with `trellis2` | one build |
| Colour too saturated or too dark (trellis2) | clamp the metallic first. If the colour is still wrong, rebuild with `hunyuan3d`. | seconds, then one build |
| Bad back or hidden sides | rebuild with a new `--seed`, or the other model | one build |
| The concept itself is at fault: cropped object, cast shadows, more than one object, small in frame, busy background | Prepare the image again (section 3): crop or pad to about 85% fill, and remove the background. If that cannot fix it, stop and ask the user for a better concept. | none |

Repairs use the runner from the `3d-asset-qa` skill. Write a `repair_plan.json` (the format is in that
skill's Step 4) and run:
```bash
blender -b -P <skills-dir>/3d-asset-qa/scripts/repair_batch_assets.py -- --plan <out-dir>/repair_plan.json
```
A rebuild uses the same `AssetName` and `--out-dir`, so it overwrites the files; the snapshot keeps the old
attempt. After each repair or rebuild, run `verify_assets.py` again, then go back to 6.1.

### 6.4 Stop
Stop at the first of these:
- An attempt passes.
- The build limit or the attempt limit is reached.
- Two builds that differ in seed or model show the same defect. That defect is a limit of the models, and
  more builds will not remove it.
- The concept is at fault and preparing the image again cannot fix it.

Then:
1. Keep the attempt with the highest score. If it is not the latest one, restore it and verify it again:
   ```bash
   python <skill-dir>/scripts/compare_to_concept.py restore <AssetName> <out-dir> --attempt <best N> [--review-dir <dir>]
   ```
2. Report to the user:
   - a table with one row per attempt: the change made, the score, and the lowest criterion
   - whether the kept attempt passed
   - the defects that remain, and whether each one needs an artist, a better concept or an engine setting
   - the path of the kept attempt's `compare.png`

Do not raise a score to end the loop, and do not report a pass that the rubric did not give.

GPU rules for the loop: one build at a time (section 1). If builds are much slower than the timings in
section 4, check `monitor.bat --once` for thermal throttling before you change anything else.

## 7. Watching a job or the GPU
Live dashboard: `F:\Code\ai-3d-pipeline\monitor.bat`. Text snapshot: `monitor.bat --once`. Both show the
stage, progress, ETA, VRAM, temperature, power, throttling and alerts for stalled jobs.

| Task | Command or file |
|---|---|
| Status of one job | `asset_client.py status <job_id>` |
| Cancel a job | `asset_client.py cancel <job_id>` |
| API log | `logs\server.log` |
| Hunyuan3D-2 worker log | `logs\worker.log` |
| TRELLIS.2 worker log | `logs\worker_trellis2.log` |
| Finished jobs (one line each) | `logs\jobs.jsonl` |

## Output contract
| File | Use |
|---|---|
| `SM_<Name>.fbx` | LOD0 + `UCX_SM_<Name>[_NN]` convex collider(s); Unreal uses `UCX_` meshes as collision automatically |
| `SM_<Name>.glb` | LOD0 with a PBR material (base colour, normal map if baked, metallic/roughness from trellis2); Godot, three.js, Unity glTFast |
| `SM_<Name>_LOD1..N.fbx` | each LOD halves the triangle count |
| `textures/T_<Name>_BaseColor.png` | 2048 px (hunyuan3d); preset size up to 4096 px (trellis2) |
| `textures/T_<Name>_Normal.png` | 2048 px, only when a normal map is baked |
| `textures/T_<Name>_ORM.png` (trellis2) | R = occlusion (1.0), G = roughness, B = metallic: Unreal ORM / glTF layout, sRGB off |
| `textures/T_<Name>_MetallicSmoothness.png` (trellis2) | R = metallic, A = smoothness: Unity Standard / URP Lit metallic map |

Engine notes:
- **Unity:** Unity ignores `UCX_` names. Add a convex MeshCollider that uses the UCX mesh, or a primitive
  collider.
- **Unreal:** import with "Combine Meshes" off. Collision is detected from the `UCX_` meshes.
- **Godot:** prefer the GLB.
- **trellis2 metallic/roughness:** the FBX does not carry them, only the GLB does. In the engine, wire the
  ORM or MetallicSmoothness map yourself.

## Limits to tell the user about
- **Both models:**
  - Topology is triangulated and decimated, not quads with edge flow.
  - Textures are one UV atlas.
  - The back and hidden sides are invented by the model.
  - Hero assets still need an artist pass.
  - Good uses: props, kitbash, blockout and background assets.
- **hunyuan3d:**
  - The material is base colour only, with no real metallic/roughness maps.
  - A de-light model removes the lighting.
  - UV seams are inpainted by AI.
- **trellis2:**
  - Metallic is often predicted at about 1.0 on stylised art; a test locomotive came out dark copper.
    Lower the metallic in the engine if the concept is painted or matte.
  - The model may choose a different forward axis than the concept's view.
  - Its meshes contain many tiny tunnels, so the deepest LOD can stop above its target or be skipped.
