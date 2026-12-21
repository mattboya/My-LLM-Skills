# /3d-asset-batch

A generalized Phase 1 bulk 3D asset generation skill for Claude Code (`/3d-asset-batch`), Codex (`$3d-asset-batch`), and Google Antigravity (`/3d-asset-batch`).

Designed to be run with **GPT-6.1 Sol (`xhigh`)** (or any high-throughput coding model) as your **Batch Factory Engineer**, preparing a complete asset folder, diagnostic contact sheets, and a structured `batch_manifest.json` for Phase 2 QA via [`/3d-asset-qa`](../3d-asset-qa) (run with **Claude Opus 5.5 (`xhigh`)**).

## What It Does

1. **Interactive Project Intake (`.3d-pipeline.json`):**
   - Automatically detects whether your current repository is **Unreal Engine 5** (`*.uproject`), **Unity** (`ProjectSettings/ProjectVersion.txt`), or **Godot 4** (`project.godot`).
   - On the first run in a project, asks you to confirm your **Input Concept Folder**, **Output Asset Folder**, **Art Style** (`mixed`, `realistic`, or `stylized`), and **Default Quality Preset** (`draft`, `standard`, `hero`).
   - Saves your answers to `.3d-pipeline.json` in the project root so future runs start immediately without re-asking.
   - For **Unity** projects, automatically installs `Assets/Editor/UcxColliderPostprocessor.cs` if missing so `UCX_` collision hulls convert into convex `MeshCollider` components on import.
2. **Input Image Conditioning:**
   - Pre-conditions 2D concept images (alpha de-haloing at `>160` and 85% square canvas framing) so `trellis2` and `hunyuan3d` maximize voxel resolution and avoid crusty border geometry.
3. **Hardware-Safe Batching (RTX 3090 24 GB VRAM):**
   - Groups all `trellis2` jobs together and all `hunyuan3d` jobs together so the server never wastes 40s–90s swapping weights back and forth between props.
   - Completes all GPU generation before starting headless Blender renders so Blender and TRELLIS.2 never fight over VRAM or system RAM.
4. **Deterministic Verification & 2x2 Diagnostic Contact Sheets:**
   - Runs `verify_assets.py` on every generated prop.
   - Runs `scripts/render_qa_sheet.py` in a **single headless Blender process** (using `bpy.data.batch_remove` and `bpy.data.orphans_purge` between assets) to generate a `1024x1024` 2x2 diagnostic sheet (`qa_renders/<AssetName>_QA.png`) showing front + forward-axis arrow, back view, wireframe overlay, and top-down alignment.
   - Writes `<output_dir>/batch_manifest.json` for [`/3d-asset-qa`](../3d-asset-qa).

## Commands

```text
/3d-asset-batch                         Run a batch using .3d-pipeline.json (or launch interactive intake on first run)
/3d-asset-batch <folder-or-spec-list>   Run a batch on a specific concept folder or prop list
/3d-asset-batch --reconfigure           Re-run the interactive project setup questions and update .3d-pipeline.json
/3d-asset-batch status                  Check local server health, active GPU job status, and latest manifest summary
/3d-asset-batch help                    Show command reference
```
*(In Codex, use `$3d-asset-batch` instead of `/3d-asset-batch`.)*

## Files

| File | Purpose |
|---|---|
| `SKILL.md` | Complete Phase 1 instructions: interactive intake, engine presets, RTX 3090 batching rules, verification, and manifest schema. |
| `scripts/render_qa_sheet.py` | Headless Blender script that renders 2x2 QA contact sheets for all assets in `batch_manifest.json` in one process. |
| `agents/openai.yaml` | Codex metadata (`allow_implicit_invocation: false`). |

## Self-Test

Run the standalone self-test to verify the manifest validator and camera framing math:

```bash
python gamedev/3d-asset-batch/scripts/render_qa_sheet.py --selftest
```
