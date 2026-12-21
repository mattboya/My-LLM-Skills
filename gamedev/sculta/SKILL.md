---
name: sculta
description: Build simple game props from primitives with Sculta, a small headless 3D modeling CLI and MCP server (wrong-nebula/sculta), instead of headless Blender. Use when modeling a prop from boxes, cylinders and boolean cuts, authoring a UCX_ collider for such a prop, exporting it to GLB, or rendering a quick 2x2 preview; also when installing Sculta or connecting its MCP server. Not for cleaning, decimating or re-texturing AI-generated meshes (use blender-bpy).
argument-hint: |-
  <prop or task>   model, preview or export a primitive-built prop with Sculta
  help             list what this skill covers; writes no files
---

# Sculta: fast primitive props, colliders and previews

Sculta (wrong-nebula/sculta, GPL-3.0) is a 3 MB Rust binary with a declarative modeling language (Sculta-Pipe), manifold booleans, GLB export and a preview renderer that needs no GPU. It starts in milliseconds, where headless Blender takes seconds.

Use Sculta for props that you **build** from primitives. Use Blender ([`blender-bpy`](../blender-bpy)) for meshes that you **receive** from an image-to-3D model. Every Sculta step below names its Blender fallback.

Licence: calling the `sculta` CLI or MCP server from a skill is fine. Never copy Sculta's source or binaries into this repository.

## Help (`/sculta help`)

`help` as the only word → print this table as-is, then stop. Write no files.

| Section | What it covers |
|---|---|
| 1 | When to use Sculta and when to use Blender, with measured times. |
| 2 | Install on macOS, Linux and Windows, with the checksum check. |
| 3 | The pipe language: primitives, operations, selectors, parts. |
| 4 | Prop recipes: a primitive prop, a boolean cut, a `UCX_` collider, a 2x2 preview, a grounded GLB. |
| 5 | Check the output: the status line, `--critique`, `--json`, the preview. |
| 6 | MCP server setup. |
| `/sculta help` | This list. |

## 1. Sculta or Blender

Measured on 2026-12-17 on an Apple Silicon Mac, Sculta 0.4.7. Each time is the median of 15 runs of the whole process (start, model, write, exit), after one warm-up run.

| Task | Sculta (measured) | Blender | Use |
|---|---|---|---|
| Primitive prop (beveled crate) → GLB | 5.5 ms | Not measured here (Blender is not installed on this Mac). Sculta's README claims 1,307 ms for headless Blender 5.3; `blender-bpy` §4 estimates 2.5–4.5 s per cold start. | **Sculta** |
| Boolean cut (plate, 5 holes) → GLB | 9.3 ms | Not measured | **Sculta** |
| Prop + authored `UCX_` collider → one GLB | 5.7 ms | Not measured | **Sculta**, for props built from primitives |
| 2x2 preview PNG, 512 px | 7.0 ms | Not measured | **Sculta**, for props built from primitives |
| Boolean → GLB + 2x2 preview | 11.6 ms | Not measured | **Sculta** |
| `UCX_` convex hull of an existing mesh | Not possible: Sculta has no hull operation. | — | **Blender** (`blender-bpy` §6) |
| AI mesh (40k tris): load + `decimate(0.25)` → GLB | 251 ms, but the result **loses its UVs and texture** | Not measured | **Blender** (`blender-bpy` §2 keeps UV seams) |
| AI mesh (40k tris): `sculta inspect` | 1,337 ms | Not measured | Blender, inside the batch process that already has the mesh open |

What Sculta can't do, so these stay in Blender:

- **Textured AI meshes.** A plain `load()` keeps the base-colour texture, but `decimate()` drops the UVs and the image, and `load()` drops normal, metallic-roughness and occlusion maps. The image-to-3D pipeline makes all three.
- **Convex hulls of a given mesh.** No `convex_hull` operation exists. For a prop you model in Sculta, author the collider as a primitive instead (§4.3).
- **The 2x2 QA contact sheet** of `/3d-asset-batch` (forward arrow, wireframe, PBR). Sculta's `quad` preview shows front, right, top and iso views only.

Blender numbers come from the RTX 3090 PC; they were not measured for this table. If you measure them, add them to the table.

## 2. Install

Releases: `https://github.com/wrong-nebula/sculta/releases`. Each archive holds `sculta` (CLI) and `sculta-mcp` (MCP server). Check the SHA-256 before you run anything.

**macOS (Apple Silicon)** — run and checked on 2026-12-17:

```bash
mkdir -p ~/Downloads/sculta && cd ~/Downloads/sculta
gh release download v0.4.7 -R wrong-nebula/sculta -p 'sculta-macos-aarch64.tar.gz' -p 'sculta-macos-aarch64.sha256'
shasum -a 256 sculta-macos-aarch64.tar.gz   # must equal the first line of sculta-macos-aarch64.sha256
tar -xzf sculta-macos-aarch64.tar.gz
install -m 755 sculta sculta-mcp ~/.local/bin/
sculta --version                             # sculta 0.4.7
```

Intel Macs use `sculta-macos-x86_64.tar.gz`. Linux uses `sculta-linux-x86_64-musl.tar.gz` or `sculta-linux-aarch64-musl.tar.gz` with the same steps (`sha256sum` instead of `shasum -a 256`). Not run here.

**Windows (the RTX 3090 PC)** — PowerShell. Not run here:

```powershell
gh release download v0.4.7 -R wrong-nebula/sculta -p 'sculta-windows-x86_64.zip' -p 'sculta-windows-x86_64.sha256'
(Get-FileHash .\sculta-windows-x86_64.zip -Algorithm SHA256).Hash.ToLower()   # must equal the hash in the .sha256 file
Expand-Archive .\sculta-windows-x86_64.zip -DestinationPath "$env:LOCALAPPDATA\sculta"
# Add $env:LOCALAPPDATA\sculta to PATH, open a new terminal, then:
sculta --version
```

## 3. The pipe language

`sculta spec` prints the whole language in 13 lines; `sculta spec --topic <deform|curves|uv|remesh|scene>` prints a topic. Read it before writing a script. The essentials:

- **Z is up, units are metres** (`units("cm")` to change). GLB export converts to Y-up metres.
- **Front is −Y**, as in Blender. In the exported glTF it is +Z.
- `name = expr | op | op` makes a named **part**. Names that start with `_` are helpers and are not exported.
- **Primitives:** `box(sx,sy,sz)`, `cyl(r,h,segs=32)`, `cone(r0,r1,h)`, `sphere(r)`, `torus(R,r)`, `pipe(ro,ri,h)`, `extrude2d([(x,y),...],z0,z1)`, `revolve(...)`, `loft(...)`. All take `at=(x,y,z)` and `z0=`. Primitives are centred on the origin unless you give `z0=`.
- **Booleans:** `add(b, at=)`, `cut(b, at=)`, `intersect(b)`. `at=` takes a list of positions to repeat the cut: `cut(cyl(0.02, 0.2), at=[(0.15,0.1,0), (-0.15,0.1,0)])`. Booleans are strict: a result that is not watertight is an error (exit 3).
- **Selectors** pick edges or faces by meaning, not by index:
  - edges for `bevel(edges, w, segs)`: `vertical`, `top_rim`, `bottom_rim`, `outer_rim`, `sharp`, `seam`, `all`;
  - faces for `extrude`, `inset`: `top`, `bottom`, `sides`, `front`, `back`, `left`, `right`, `all`.
- **Placement:** `move(x,y,z)`, `rot(rx,ry,rz)`, `align_z0(0)` (sit on the ground), `on(base)`, `radial(n, r=)`, `array(n, step)`, `mirror(x)`.
- **Materials:** `mat("wood", color=(r,g,b), metallic=0, roughness=0.5)`.

Traps found while testing:

- `inset(top, amt, depth=d)`: a **positive** `depth` raises the inner face; use a negative `depth` for a recess. A part that a raised face swallows gives no error: it just disappears. Always look at the preview.
- `add()` takes only `at=`. Put `z0=` on the primitive: `add(cyl(0.015, 0.03, z0=0.075) | radial(6, r=0.15))`.
- An `inset` border wider than a face is an error that names the largest width that fits. Errors give the line and a hint; read them.
- Without `--scene`, only the **last-modified part** is exported. Use `--scene` when the file has more than one part (a prop and its collider).

## 4. Prop recipes

Each recipe was run with Sculta 0.4.7, and its GLB was checked with an independent parser: valid glTF 2.0, every edge shared by exactly two triangles.

### 4.1 Primitive prop → GLB

```
# crate.sculta
crate = box(0.6, 0.6, 0.5) | bevel(all, 0.02, 2) | mat("wood", color=(0.55, 0.38, 0.2), roughness=0.8) | align_z0(0)
```

```bash
sculta eval --pivot base --out crate.glb crate.sculta
```

`align_z0(0)` puts the prop on the ground; `--pivot base` puts its origin at the bottom centre. Together the GLB node has no translation, so the prop sits on the floor when you drop it into Unity.

Blender fallback: build it with `bmesh.ops.create_cube` and a Bevel modifier in one headless process (`blender-bpy` §1, §4).

### 4.2 Boolean cut → GLB

```
# plate.sculta
plate = box(0.4, 0.3, 0.05) | cut(cyl(0.02, 0.2), at=[(0.15, 0.1, 0), (-0.15, 0.1, 0), (0.15, -0.1, 0), (-0.15, -0.1, 0)]) | cut(cyl(0.06, 0.2)) | mat("steel", color=(0.6, 0.6, 0.65), metallic=1, roughness=0.35)
```

```bash
sculta eval --out plate.glb plate.sculta
```

The status line shows `g=5`: genus 5, one per hole. Check that the genus matches the holes you meant to cut.

Blender fallback: a Boolean modifier with the `EXACT` solver, applied through the data API (`blender-bpy` §1).

### 4.3 Prop + `UCX_` collider in one GLB

For a prop you model in Sculta, author the collider as a primitive. It is convex by construction, and you choose its triangle count (Unity's convex colliders allow at most 255).

```
# barrel.sculta
barrel = cyl(0.3, 0.9, segs=24) | bevel(top_rim, 0.03) | bevel(bottom_rim, 0.03) | mat("wood", color=(0.5, 0.33, 0.18))
UCX_barrel = cyl(0.3, 0.9, segs=8)
```

```bash
sculta eval --scene --out barrel.glb barrel.sculta
```

The GLB has two nodes, `barrel` and `UCX_barrel` (28 triangles, checked convex). Only Unreal turns `UCX_` meshes into collision on import; Unity needs the `AssetPostprocessor` in `blender-bpy` §6.

Use one convex primitive only for convex props. For a concave prop (an arch, a chair), make one `UCX_<name>_01`, `_02`, … primitive per convex piece.

Blender fallback, and for any mesh you didn't build: `bmesh.ops.convex_hull` and the concavity ratio in `blender-bpy` §6.

### 4.4 2x2 preview

```bash
sculta render --out crate.png crate.sculta                   # front, right, top, iso; 512 px
sculta eval --out plate.glb --render plate.png plate.sculta  # export and preview in one run
```

Add `--scene` to show every part, `--view iso` for one view, `--size 1024` for a larger image.

Blender fallback: `render_qa_sheet.py` from [`3d-asset-batch`](../3d-asset-batch), which also draws the forward arrow and wireframe.

### 4.5 Check an existing mesh

```bash
sculta inspect model.glb   # watertight, non-manifold, genus, size, planes, wall thickness
```

It works on any GLB, OBJ or STL, but it took 1.3 s on a 40k-triangle mesh. In a Blender batch that already has the mesh loaded, check it there.

## 5. Check the output

- **The status line** after each part: `WT=ok` (watertight), `NM=0` (non-manifold edges), `B=0` (boundary edges), `g=` (genus: holes through the part), `size=`. Anything other than `WT=ok NM=0 B=0` needs a fix.
- **Exit codes:** 0 success, 1 script or I/O error, 2 bad flag, 3 manifold check failed.
- `--critique` adds craftsmanship and part-contact checks. It prints nothing extra when the model is clean.
- `--json` prints the same facts as JSON (`watertight`, `non_manifold_edges`, `genus`, `volume`, …) for scripts.
- **Look at the preview** every time. Geometry swallowed by a union gives no error.

## 6. MCP server

`sculta-mcp` is a stdio MCP server with four tools: `eval`, `inspect`, `tx` (snapshots) and `export`. Tested on 2026-12-17 with a stdio client: it answered `initialize` and `tools/list`, and `eval` with `out: ["crate.glb"]` wrote the GLB into the server's working directory.

Claude Code (not run here; it changes your MCP settings):

```bash
claude mcp add sculta -- sculta-mcp
```

Other clients: a stdio server with command `sculta-mcp` and no arguments. Use the CLI for one-shot builds, and the MCP server when you change a model step by step in one conversation.
