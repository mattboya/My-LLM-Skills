---
name: 3d-asset-batch
description: Use when the user types /3d-asset-batch (or $3d-asset-batch in Codex) to bulk-generate 3D game assets via the local RTX 3090 pipeline (TRELLIS.2 / Hunyuan3D-2) or headless Blender, run deterministic checks, render 2x2 diagnostic QA contact sheets, and output a batch_manifest.json for /3d-asset-qa.
argument-hint: |-
  [concepts-folder-or-spec]   run a batch using saved .3d-pipeline.json (or run interactive setup first)
  --reconfigure               re-ask the project setup questions and update .3d-pipeline.json
  status                      check active GPU jobs and recent batch_manifest.json status
  help                        show usage and subcommands
disable-model-invocation: true
---

# /3d-asset-batch

Bulk-generate 3D game assets (from 2D concept art via the local RTX 3090 server or procedural headless Blender), verify every asset deterministically, render a 2x2 diagnostic QA contact sheet per prop, and write `batch_manifest.json` so [`/3d-asset-qa`](../3d-asset-qa) (optimized for Claude Opus 5.5 `xhigh`) can visually inspect and surgically repair any defects.

Optimized for **GPT-6.1 Sol (`xhigh`)** (or fast batch-engineering models). Pairs with:
- [`gamedev/rtx3090-image-to-3d`](../rtx3090-image-to-3d) — underlying local FastAPI server and model rules (`trellis2` and `hunyuan3d`).
- [`gamedev/blender-bpy`](../blender-bpy) — mandatory headless Blender (`bpy` / `bmesh`) performance rules.
- [`gamedev/3d-asset-qa`](../3d-asset-qa) — Phase 2 visual QA and surgical repair skill.

## Cross-Client Compatibility (Claude Code, Codex, Antigravity)

- **Claude Code / Antigravity:** The user types `/3d-asset-batch …`. Use `AskUserQuestion` (or `ask_question` in Antigravity) for interactive setup questions.
- **Codex:** The user types `$3d-asset-batch …`. For interactive setup questions, output one concise message with numbered questions, lettered options, and the recommended choice marked `(Recommended)`, then wait for the user's reply.

---

## Input

`$ARGUMENTS` is the text after the command. Check these first, before Step 1:

- `help` as the only word → print this table as-is (a table, not a code block, so long lines wrap inside their column), then stop. Read no config, check no server, start no job, write no file.

  | Command | What it does |
  |---|---|
  | `/3d-asset-batch` | Run a batch on the input folder saved in `.3d-pipeline.json`. With no config yet, it asks the setup questions once (engine, folders, art style, quality) and saves them. |
  | `/3d-asset-batch <folder or spec>` | Run a batch on that concepts folder, or on the images and specs you name. |
  | `/3d-asset-batch --reconfigure` | Ask the setup questions again and update `.3d-pipeline.json`. |
  | `/3d-asset-batch status` | Read-only: is the server up, what is the GPU doing, and what did the last batch produce. Starts nothing. |
  | `/3d-asset-batch help` | This list. |

  Each run writes `batch_manifest.json` and a 2x2 QA contact sheet per asset. Then `/3d-asset-qa` audits the sheets and repairs defects. In Codex, type `$3d-asset-batch`.

- `status` as the only word → read-only, then stop. Never start the server, a GPU job or Blender, and ask no questions.
  1. Run `python F:/Code/ai-3d-pipeline/integrations/asset_client.py health` (use `$ASSET_PIPELINE_HOME` in place of `F:/Code/ai-3d-pipeline` when it is set). Say whether the server is up and which model is the default. If it is unreachable, say so and go on.
  2. Run `monitor.bat --once` in the pipeline folder. Give the stage, progress and ETA of any running job, and the GPU's VRAM and temperature.
  3. If `.3d-pipeline.json` and `<output_dir>/batch_manifest.json` both exist, give `generated_at`, the number of assets, how many have `verify_passed`, and how many still have `needs_review_reasons`. Otherwise say which one is missing (no config: `/3d-asset-batch` sets it up).

---

## Step 1: Project Discovery & Interactive Intake (`.3d-pipeline.json`)

Check the current project root for `.3d-pipeline.json`.
- If `.3d-pipeline.json` **exists** and `--reconfigure` was **not** passed: read it, print a one-line summary of the active config (`Engine`, `Input Dir`, `Output Dir`, `Art Style`, `Default Quality`), and proceed directly to **Step 2**.
- If `.3d-pipeline.json` **does not exist** (or `--reconfigure` was passed):
  1. **Auto-detect the game engine** by scanning the workspace root:
     - `*.uproject` → **Unreal Engine 5** (`unreal`)
     - `ProjectSettings/ProjectVersion.txt` → **Unity** (`unity`)
     - `project.godot` → **Godot 4** (`godot`)
  2. **Ask the user in a single interactive turn** to confirm or supply any missing settings:
     - **Q1. Target Game Engine:**
       - `(Recommended) <Detected Engine>` (or choose between `Unreal Engine 5`, `Unity`, `Godot 4`).
     - **Q2. Concept Art / Input Directory & Output Asset Directory:**
       - Recommend engine-standard defaults based on detection:
         - **Unreal:** Input `concepts/`, Output `Content/Art/Generated`
         - **Unity:** Input `concepts/`, Output `Assets/Art/Generated`
         - **Godot:** Input `concepts/`, Output `art/generated`
       - Let the user confirm the defaults or specify custom relative/absolute paths.
     - **Q3. Project Art Style (controls default model routing):**
       - `(Recommended) Mixed / Auto-route per prop` (`trellis2` for metallic/detailed hero props, `hunyuan3d` for matte/painted props)
       - `Realistic / PBR-heavy` (prefer `trellis2` for full BaseColor + Metallic + Roughness maps)
       - `Stylized / Hand-painted / Matte` (prefer `hunyuan3d`, or clamp `trellis2` metallic channel to prevent dark-copper blowouts)
     - **Q4. Default Quality Preset:**
       - `(Recommended) standard` (3k tris, 2 LODs)
       - `hero` (20k tris, 3 LODs, 2048px baked normal map)
       - `draft` (1.5k tris, 1 LOD — fast blockout)
  3. **Save `.3d-pipeline.json`** in the project root:
     ```json
     {
       "engine": "unreal | unity | godot",
       "input_dir": "<abs_or_rel_path>",
       "output_dir": "<abs_path_to_output>",
       "art_style": "mixed | realistic | stylized",
       "default_quality": "standard | hero | draft",
       "pipeline_home": "F:/Code/ai-3d-pipeline",
       "blender_exe": "blender"
     }
     ```
     *Note:* Check `$env:ASSET_PIPELINE_HOME` (or `$ASSET_PIPELINE_HOME`) first; if set, use that path for `pipeline_home` instead of `F:/Code/ai-3d-pipeline`.
  4. **Engine Bootstrap Check:**
     - **If `engine == "unity"`:** Check if `Assets/Editor/UcxColliderPostprocessor.cs` exists in the Unity project. If not, automatically create it using the exact C# script from `gamedev/blender-bpy/SKILL.md` (Section 6) so Unity converts `UCX_` meshes into convex `MeshCollider` components on import.

---

## Step 2: Pre-Flight & Input Conditioning

1. **Check Local Pipeline Server:**
   ```bash
   python F:/Code/ai-3d-pipeline/integrations/asset_client.py health
   ```
   If unreachable, start `cmd /c "F:\Code\ai-3d-pipeline\start_server.bat"` in the background and wait ~10s until `health` reports `alive`.
2. **Gather & Condition Input Images:**
   - Scan `input_dir` (or the explicit paths/specs passed in `$ARGUMENTS`).
   - For every 2D concept image, apply the pre-conditioning check from `gamedev/blender-bpy/SKILL.md` (Section 5):
     - Ensure RGBA format, remove semi-transparent alpha halos (`alpha > 160` threshold), and verify an ~85% foreground fill ratio on a square canvas (`>= 1024x1024`) so voxel resolution is not wasted. Save conditioned inputs to `<output_dir>/_conditioned_inputs/<AssetName>.png`.

---

## Step 3: Hardware-Safe Model Grouping & Batch Execution

To protect the RTX 3090 (24 GB VRAM) and avoid wasting 40s–90s reloading model weights between every prop:

1. **Sort the Batch Queue by Model (`trellis2` vs `hunyuan3d`):**
   - Run **ALL `trellis2` jobs** consecutively first, then **ALL `hunyuan3d` jobs** (or vice versa, starting with whichever matches the server's currently loaded `default_backend`).
   - **NEVER** request 1536 voxel resolution on `trellis2` (causes OOM on 24 GB VRAM and wastes ~8 minutes).
   - **NEVER** spawn parallel GPU jobs.
2. **Assign Real-World Heights (`--height`):**
   - Always pass an explicit `--height <meters>` to `asset_client.py build` based on the prop type (e.g., crate `1.0`, barrel `1.1`, door `2.1`, weapon `0.9`, chair `0.95`, mug `0.12`). Never leave it blank (defaults to 2.0m).
3. **Execute Each Build:**
   ```bash
   python F:/Code/ai-3d-pipeline/integrations/asset_client.py build "<conditioned_image.png>" <AssetName> \
       --out-dir "<abs_output_dir>" --quality <quality> --height <meters> --model <trellis2|hunyuan3d>
   ```
4. **Procedural Blender Assets (if requested alongside AI props):**
   - Wait until **all** GPU jobs finish before running heavy Blender scripts so Blender and TRELLIS.2 (~25 GB system RAM, up to 8.6 GB VRAM) never compete for memory.
   - Follow all rules in `gamedev/blender-bpy/SKILL.md`: zero `bpy.ops` in loops, NumPy `foreach_get`/`foreach_set` for grounding pivots, `set_sharp_from_angle` for smooth shading, and concavity-checked `UCX_SM_<Name>` collision hulls.

---

## Step 4: Deterministic Verification (`verify_assets.py`)

For every generated asset, run:
```bash
F:/Code/ai-3d-pipeline/venv/Scripts/python.exe F:/Code/ai-3d-pipeline/verify_assets.py <AssetName> "<abs_output_dir>"
```
Record in memory for the manifest:
- Whether `RESULT: PASS` was printed.
- Triangle counts for `LOD0` and all `LOD1..N` files.
- Bounding box dimensions `(X, Y, Z)` in meters.
- Any `result.warning`, `textured=False`, or skipped deep LODs (`trellis2` sometimes skips deep LODs due to internal micro-tunnels).
- Flag `needs_review_reasons` automatically if:
  - `verify_passed` is `False`
  - Fewer LODs were generated than the quality preset requires
  - `model_used == "trellis2"` and `art_style == "stylized"` (high risk of 1.0 metallic copper blowout or 90° facing offset)

---

## Step 5: Write `batch_manifest.json` & Render 2x2 QA Contact Sheets

1. **Write `<abs_output_dir>/batch_manifest.json`:**
   ```json
   {
     "project_root": "<abs_project_root>",
     "engine": "unreal",
     "output_dir": "<abs_output_dir>",
     "art_style": "stylized",
     "generated_at": "YYYY-MM-DDTHH:MM:SS",
     "assets": [
       {
         "asset_name": "IronCrate",
         "model_used": "trellis2",
         "concept_image_path": "<abs_path_to_concept.png>",
         "fbx_path": "<abs_output_dir>/SM_IronCrate.fbx",
         "glb_path": "<abs_output_dir>/SM_IronCrate.glb",
         "qa_render_path": "<abs_output_dir>/qa_renders/IronCrate_QA.png",
         "target_height_m": 1.0,
         "actual_bbox_m": [0.98, 1.0, 0.99],
         "lod_tri_counts": [2980, 1490],
         "verify_passed": true,
         "warnings": [],
         "needs_review_reasons": ["check_trellis2_facing_and_metallic"]
       }
     ]
   }
   ```
2. **Render Diagnostic Contact Sheets in One Headless Blender Process:**
   Run the bundled helper script (`scripts/render_qa_sheet.py` beside this file) so all assets are rendered in a single Blender process with `fast_reset_scene()` between props:
   ```bash
   blender -b -P "~/.agents/skills/3d-asset-batch/scripts/render_qa_sheet.py" -- --manifest "<abs_output_dir>/batch_manifest.json"
   ```
   *(If `blender` is not on PATH, use the path in `.3d-pipeline.json` or locate Blender under `C:\Program Files\Blender Foundation\`).*
   Each `qa_renders/<AssetName>_QA.png` (`1024x1024`) contains:
   - **Top-Left:** 3/4 Front PBR view + bright green `-Y` forward-axis arrow at world origin.
   - **Top-Right:** 3/4 Back PBR view (exposes AI-invented backside geometry).
   - **Bottom-Left:** 3/4 Front PBR + Wireframe overlay (exposes decimation density & seam tears).
   - **Bottom-Right:** Top-down orthographic silhouette & proportion check.

---

## Step 6: Handoff Summary

Print a concise Markdown summary table showing:
- Every `AssetName`, `Model`, `LOD Tris`, `BBox (m)`, `Verify Status`, and `QA Flags`.
- The exact command to kick off Phase 2 with **Claude Opus 5.5 (`xhigh`)**:
  > Run `/3d-asset-qa` (or `$3d-asset-qa` in Codex) with **Claude Opus 5.5 (`xhigh`)** to visually inspect `qa_renders/` and apply surgical `bpy`/`bmesh` repairs.
