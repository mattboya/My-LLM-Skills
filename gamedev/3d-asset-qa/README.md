# /3d-asset-qa

A generalized Phase 2 Technical Artist QA and surgical repair skill for Claude Code (`/3d-asset-qa`), Codex (`$3d-asset-qa`), and Google Antigravity (`/3d-asset-qa`).

Designed to be run with **Claude Opus 5.5 (`xhigh`)** after [`/3d-asset-batch`](../3d-asset-batch) (run with **GPT-6.1 Sol `xhigh`**) has completed bulk asset generation and rendered the 2x2 diagnostic contact sheets.

## What It Does

1. **Multimodal Turnaround Inspection:**
   - Reads `.3d-pipeline.json` and `<output_dir>/batch_manifest.json`.
   - Visually compares every asset's 2x2 diagnostic contact sheet (`qa_renders/<AssetName>_QA.png`) against its original 2D concept image to catch:
     - **Orientation / Facing Offsets:** `trellis2` meshes generated 90° or 180° off the green forward axis arrow.
     - **PBR Metallic Blowouts:** Stylized/matte art misclassified by `trellis2` as `1.0` metallic dark copper.
     - **Stalled or Missing Deep LODs:** Internal `trellis2` micro-tunnels preventing `LOD1..N` decimation.
     - **Scale, Grounding, Shading, or `UCX_` Collision Misalignment.**
2. **Single-Process Headless `bpy`/`bmesh` Surgical Repair:**
   - Generates a structured `repair_plan.json` and runs `scripts/repair_batch_assets.py` inside a **single headless Blender process**.
   - Follows all [`gamedev/blender-bpy`](../blender-bpy) optimizations: direct C-matrix rotations, NumPy `foreach_get`/`foreach_set` vertex grounding, micro-tunnel island pruning, UV-seam-protected Collapse decimation, `set_sharp_from_angle` smooth shading, and `UCX_SM_<Name>` convex hull regeneration.
   - Clamps and updates both `textures/T_<Name>_ORM.png` (Unreal/Godot) and `textures/T_<Name>_MetallicSmoothness.png` (Unity) in place.
3. **Closed-Loop Verification:**
   - Re-runs `verify_assets.py` to confirm `RESULT: PASS`.
   - Re-renders the diagnostic contact sheets and visually confirms the repair before updating `batch_manifest.json`.

## Commands

```text
/3d-asset-qa                      Audit and repair all flagged/defective assets in batch_manifest.json
/3d-asset-qa <AssetName ...>      Audit and repair only the specified asset(s)
/3d-asset-qa --audit-only         Visually inspect all contact sheets and print the QA Audit Table without modifying files
/3d-asset-qa help                 Show command reference
```
*(In Codex, use `$3d-asset-qa` instead of `/3d-asset-qa`.)*

## Files

| File | Purpose |
|---|---|
| `SKILL.md` | Complete Phase 2 QA checklist, defect-to-operation mapping, and closed-loop verification workflow. |
| `scripts/repair_batch_assets.py` | Headless Blender surgical repair engine (`rotate_*`, `ground_and_center`, `clamp_metallic`, `roughness_floor`, `rebuild_lods`, `rebuild_ucx`, `smooth_angle_deg`). |
| `agents/openai.yaml` | Codex metadata (`allow_implicit_invocation: false`). |

## Self-Test

Run the standalone self-test to verify the repair plan schema validator and PBR ORM channel clamping math:

```bash
python gamedev/3d-asset-qa/scripts/repair_batch_assets.py --selftest
```
