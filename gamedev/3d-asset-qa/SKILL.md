---
name: 3d-asset-qa
description: Use when the user types /3d-asset-qa (or $3d-asset-qa in Codex) to visually audit a 3D asset batch's 2x2 diagnostic contact sheets alongside batch_manifest.json and apply surgical headless Blender (bpy / bmesh) repairs for orientation, metallic blowouts, missing LODs, and UCX_ collision hulls.
argument-hint: |-
  [AssetName ...]   audit and repair all assets in batch_manifest.json (or only the named assets)
  --audit-only      inspect contact sheets and print the QA Audit Table without modifying files
  help              show usage and options
disable-model-invocation: true
---

# /3d-asset-qa

Phase 2 Lead Technical Artist QA and surgical repair skill. Reads `.3d-pipeline.json` and `<output_dir>/batch_manifest.json` produced by [`/3d-asset-batch`](../3d-asset-batch), visually inspects every asset's 2x2 diagnostic contact sheet (`qa_renders/<AssetName>_QA.png`) alongside its original 2D concept image, and runs a single headless Blender (`bpy` / `bmesh`) repair pass to fix defects.

Optimized for **Claude Opus 5.5 (`xhigh`)** (whose multimodal visual-to-spatial reasoning and `bpy`/`bmesh` mastery excel at diagnosing turnaround renders and authoring surgical fixes).

Pairs with:
- [`gamedev/3d-asset-batch`](../3d-asset-batch) — Phase 1 bulk generator and contact-sheet renderer.
- [`gamedev/blender-bpy`](../blender-bpy) — mandatory headless Blender performance rules.
- [`gamedev/rtx3090-image-to-3d`](../rtx3090-image-to-3d) — local RTX 3090 pipeline and output contract.
- [`gamedev/sculta`](../sculta) — fast modeling of props built from primitives. Only for those props: AI-generated assets stay in Blender (see Step 4).

---

## Input

`$ARGUMENTS` is the text after the command. Check this first, before Step 1:

- `help` as the only word → print this table as-is (a table, not a code block, so long lines wrap inside their column), then stop. Read no config or manifest, open no contact sheet, change no file.

  | Command | What it does |
  |---|---|
  | `/3d-asset-qa` | Audit every asset in `batch_manifest.json` (it needs `.3d-pipeline.json`): show the QA Audit Table, then repair the defects in one headless Blender pass, re-verify, re-render the sheets and score again. |
  | `/3d-asset-qa <AssetName> […]` | The same, for only the assets you name. |
  | `/3d-asset-qa --audit-only [AssetName …]` | Show the QA Audit Table and stop. Changes no asset files. |
  | `/3d-asset-qa help` | This list. |

  Run `/3d-asset-batch` first: it builds the assets and writes `batch_manifest.json` and the contact sheets this skill reads. In Codex, type `$3d-asset-qa`.

---

## Step 1: Load Project Config & Manifest

1. Read `.3d-pipeline.json` in the current project root.
   - If `.3d-pipeline.json` is missing, ask the user for the path to `batch_manifest.json` (or offer to initialize `.3d-pipeline.json`) via `AskUserQuestion` (or numbered choices in Codex).
2. Read `<output_dir>/batch_manifest.json`.
   - If specific `AssetName` arguments were passed, filter the audit to those assets; otherwise audit every asset in `batch_manifest.json`.

---

## Step 2: Multimodal Visual & Technical Audit

For each asset in scope, inspect:
1. Its manifest entry (`model_used`, `lod_tri_counts`, `actual_bbox_m`, `target_height_m`, `verify_passed`, `warnings`, `needs_review_reasons`).
2. Its original 2D concept image (`concept_image_path`).
3. Its 2x2 diagnostic contact sheet (`qa_renders/<AssetName>_QA.png`):
   - **Top-Left (`3/4 Front + Green Forward Arrow`):** Does the front of the mesh align with the bright green `-Y` forward arrow, or did `trellis2` generate it facing 90° / 180° off-axis, tilted, or floating above/below ground?
   - **Top-Right (`3/4 Back`):** Did the AI invent clean backside geometry, or are there severe silhouette/PBR blowouts?
   - **Bottom-Left (`3/4 Wireframe Overlay`):** Is the decimated topology clean and preserving UV seams, or are there jagged holes / un-decimated density spikes?
   - **Bottom-Right (`Top-Down Ortho`):** Are the X/Y footprint proportions faithful to the concept, or is the mesh skewed?

### Measured comparison with the concept

For every asset that has a `concept_image_path`, also run the comparison script from `rtx3090-image-to-3d`
(about 7 s per asset, no GPU):
```bash
python "~/.agents/skills/rtx3090-image-to-3d/scripts/compare_to_concept.py" compare <AssetName> "<abs_output_dir>" --concept "<concept_image_path>" --review-dir "<review_dir outside the engine's import folder>"
python "~/.agents/skills/rtx3090-image-to-3d/scripts/compare_to_concept.py" snapshot <AssetName> "<abs_output_dir>" --attempt <N> --review-dir "<same review_dir>"
```
It writes `compare.png` (concept beside the asset from the matched view, a silhouette difference, and back,
side and top views) and `metrics.json` (`silhouette_iou`, matched facing, colour difference, metallic mean).
Score the asset with the rubric in `rtx3090-image-to-3d/SKILL.md` section 6.2, and add the score and the
lowest criterion to the QA Audit Table.

### Five Core Defect Patterns to Check

| Defect Pattern | How to Spot It | Surgical Fix Operation (`repair_plan.json`) |
|---|---|---|
| **1. Orientation / Facing Offset** | Asset faces 90° left/right or 180° away from the green forward arrow in Top-Left quadrant. | `"rotate_yaw_deg": 90.0` (or `-90.0`, `180.0`), `"ground_and_center": true` |
| **2. PBR Metallic Blowout (`trellis2`)** | Stylized/painted wood, stone, or cloth looks like dark metallic copper (`metallic ~ 1.0`). | `"clamp_metallic": 0.1` (or `0.0` for pure matte), `"roughness_floor": 0.65` |
| **3. Missing Deep LODs / Micro-Tunnels** | `lod_tri_counts` has fewer LODs than required or stalled high due to `trellis2` internal tunnels. | `"rebuild_lods": [1500, 750]` (cleans interior micro-tunnel islands < 25 faces & runs UV-safe collapse decimation) |
| **4. Scale / Pivot Drift** | `actual_bbox_m` height differs from `target_height_m` by >5%, or base isn't grounded at `Z=0`. | `"scale_to_height_m": <target>`, `"ground_and_center": true` |
| **5. Shading Faceting / Bad Collision** | Faceted low-poly normals or misaligned `UCX_SM_<Name>` hull after rotation/scaling. | `"smooth_angle_deg": 35.0`, `"rebuild_ucx": true` |

---

## Step 3: Present the QA Audit Table

Before touching any files, output a concise **QA Audit Table**:

| Asset | Model | Visual & Technical Findings | Planned Surgical Operations |
|---|---|---|---|
| `SM_<Name>` | `trellis2` | Facing +90° off-axis; painted wood reads as copper; missing LOD2 | `rotate_yaw_deg: -90`, `clamp_metallic: 0.1`, `rebuild_lods: [1500, 750]`, `rebuild_ucx: true` |

If `--audit-only` was passed, stop here after printing the table.

---

## Step 4: Execute Surgical Repairs in One Headless Blender Process

1. **Standard Repairs (`scripts/repair_batch_assets.py`):**
   Write `<output_dir>/repair_plan.json`:
   ```json
   {
     "output_dir": "<abs_output_dir>",
     "engine": "unreal | unity | godot",
     "repairs": [
       {
         "asset_name": "IronCrate",
         "reason": "Rotated 90 deg yaw and metallic blowout on painted wood",
         "operations": {
           "rotate_yaw_deg": -90.0,
           "ground_and_center": true,
           "clamp_metallic": 0.1,
           "roughness_floor": 0.65,
           "rebuild_lods": [1500, 750],
           "rebuild_ucx": true,
           "smooth_angle_deg": 35.0
         }
       }
     ]
   }
   ```
   Execute the bundled repair runner in a single headless Blender call:
   ```bash
   blender -b -P "~/.agents/skills/3d-asset-qa/scripts/repair_batch_assets.py" -- --plan "<abs_output_dir>/repair_plan.json"
   ```
2. **Props built from primitives (no AI mesh, no texture maps): rebuild them in Sculta.**
   If the asset in the manifest is a procedural prop (boxes, cylinders, boolean cuts, flat materials), fix its script and rebuild it with [`sculta`](../sculta) §4: a facing fix is a `rot(0, 0, 90)` in the script, the collider is an authored `UCX_` primitive (§4.3), and `--pivot base` with `align_z0(0)` grounds it. Each rebuild takes milliseconds, and its status line must show `WT=ok NM=0 B=0`. Then continue with Step 5.
   Blender fallback for every one of these steps (Sculta not installed, or the prop needs more than Sculta has): item 1 above, or a custom script under item 3.
   Do **not** send AI-generated assets (TRELLIS, Hunyuan3D) through Sculta: its `decimate()` drops UVs and textures, `load()` drops normal and metallic-roughness maps, and it cannot hull an existing mesh. They stay on item 1.
3. **Custom Procedural / BMesh Surgery (when an asset needs bespoke geometry edits):**
   If a procedural Blender asset or hero prop requires custom `bmesh` sculpting, modifier stack adjustments, or concave multi-hull decomposition (`hull_volume / mesh_volume >= 1.35` per `gamedev/blender-bpy/SKILL.md` Section 6), write a custom headless script following all rules in `gamedev/blender-bpy/SKILL.md` (zero `bpy.ops` in loops, NumPy `foreach_get`/`foreach_set`, `set_sharp_from_angle`).

---

## Step 5: Re-Verify & Re-Render Updated Contact Sheets

1. **Run `verify_assets.py` on every modified asset:**
   ```bash
   F:/Code/ai-3d-pipeline/venv/Scripts/python.exe F:/Code/ai-3d-pipeline/verify_assets.py <AssetName> "<abs_output_dir>"
   ```
   Confirm `RESULT: PASS` for each.
2. **Re-render the 2x2 Contact Sheets for modified assets:**
   Run `render_qa_sheet.py` from `3d-asset-batch` on a filtered manifest (or the updated `batch_manifest.json`) and visually inspect the new `qa_renders/<AssetName>_QA.png` images to confirm:
   - The asset now aligns with the green `-Y` forward arrow.
   - PBR roughness/metallic response matches the concept art.
   - Wireframe topology and LOD counts pass cleanly.
3. **Compare and score again:**
   Run `compare_to_concept.py compare` and `snapshot` again for every modified asset and score the new attempt
   with the same rubric. If an asset is still below the pass mark, follow sections 6.3 and 6.4 of
   `rtx3090-image-to-3d/SKILL.md`: repair again, or rebuild within the build limit, then keep the attempt with
   the highest score (`restore --attempt <best N>`). Never keep a repair that lowered the score.
4. **Update `batch_manifest.json`:**
   Update `verify_passed`, `lod_tri_counts`, `actual_bbox_m`, and clear resolved `needs_review_reasons`. Report final status to the user.
