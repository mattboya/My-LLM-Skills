#!/usr/bin/env python3
"""
compare_to_concept.py - measure and show how closely a generated asset matches its concept image.

Run it with any Python 3.8+ (it finds Blender and re-launches itself inside it):

  python compare_to_concept.py compare  <AssetName> <out-dir> --concept <image> [--attempt N] [--review-dir DIR]
  python compare_to_concept.py snapshot <AssetName> <out-dir> [--attempt N] [--review-dir DIR]
  python compare_to_concept.py restore  <AssetName> <out-dir> --attempt N [--review-dir DIR]
  python compare_to_concept.py selftest

compare   Sweeps a camera around <out-dir>/SM_<AssetName>.glb, keeps the view whose silhouette overlaps
          the concept best, and writes into <review-dir>/<AssetName>/attempt_<N>/:
            compare.png   3x2 sheet, 512 px panels:
                          top:    concept | asset from the matched view | silhouette difference
                          bottom: asset back | asset side | asset top
                          (difference panel: grey = both, red = concept only, blue = asset only)
            metrics.json  silhouette_iou, matched camera pose, aspect error, colour difference,
                          metallic / roughness statistics, triangle count, bounding box
          The last stdout line is "COMPARE_JSON <metrics>".
snapshot  Copies the asset's files (FBX, GLB, LODs, textures) into attempt_<N>/files/ so a later
          rebuild or repair cannot destroy this attempt.
restore   Copies attempt_<N>/files/ back over the asset in <out-dir>.

<review-dir> defaults to <out-dir>/reviews. In a game project, point it outside the folder the engine
imports, or the engine will import the snapshot copies too.
"""
import argparse
import glob
import json
import math
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

try:
    import bpy  # noqa: F401
    IN_BLENDER = True
except ImportError:
    IN_BLENDER = False

PANEL = 512
NORM = 256
SWEEP_PX = 160
FINAL_PX = 768
BG_GREY = 0.42
TEXTURE_SUFFIXES = ("BaseColor", "Normal", "ORM", "MetallicSmoothness")


# --------------------------------------------------------------------------- shared helpers
def find_blender() -> str:
    env = os.getenv("BLENDER_PATH")
    if env and Path(env).is_file():
        return env
    home = Path(os.getenv("ASSET_PIPELINE_HOME") or r"F:\Code\ai-3d-pipeline")
    dotenv = home / ".env"
    if dotenv.is_file():
        for line in dotenv.read_text(encoding="utf-8", errors="replace").splitlines():
            if line.strip().startswith("BLENDER_PATH="):
                p = line.split("=", 1)[1].strip().strip('"')
                if Path(p).is_file():
                    return p
    candidates = glob.glob(r"C:\Program Files\Blender Foundation\Blender*\blender.exe")

    def version_key(p):
        m = re.search(r"Blender\s*([\d.]+)", p)
        return tuple(int(x) for x in m.group(1).split(".") if x) if m else (0,)

    if candidates:
        return max(candidates, key=version_key)
    which = shutil.which("blender")
    if which:
        return which
    raise FileNotFoundError("Blender not found. Set BLENDER_PATH.")


def review_root(out_dir: Path, review_dir, name: str) -> Path:
    return (Path(review_dir) if review_dir else out_dir / "reviews") / name


def existing_attempts(root: Path):
    nums = []
    for p in root.glob("attempt_*"):
        m = re.fullmatch(r"attempt_(\d+)", p.name)
        if m and p.is_dir():
            nums.append(int(m.group(1)))
    return sorted(nums)


def asset_files(out_dir: Path, name: str):
    """Exactly this asset's files (SM_Crate must not match SM_Crate_T2)."""
    files = []
    lod = re.compile(re.escape(f"SM_{name}_LOD") + r"\d+\.fbx$", re.IGNORECASE)
    if out_dir.is_dir():
        for p in sorted(out_dir.iterdir()):
            if p.is_file() and (p.name in (f"SM_{name}.fbx", f"SM_{name}.glb") or lod.fullmatch(p.name)):
                files.append(p)
    for suffix in TEXTURE_SUFFIXES:
        t = out_dir / "textures" / f"T_{name}_{suffix}.png"
        if t.is_file():
            files.append(t)
    return files


def cmd_snapshot(a) -> int:
    out_dir = Path(a.out_dir).resolve()
    root = review_root(out_dir, a.review_dir, a.name)
    attempts = existing_attempts(root)
    n = a.attempt if a.attempt is not None else (attempts[-1] if attempts else 1)
    dest = root / f"attempt_{n}" / "files"
    files = asset_files(out_dir, a.name)
    if not files:
        print(f"[snapshot] no files found for SM_{a.name} in {out_dir}")
        return 1
    if dest.exists():
        shutil.rmtree(dest)
    for f in files:
        target = dest / f.relative_to(out_dir)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(f, target)
    print(f"[snapshot] attempt {n}: {len(files)} file(s) -> {dest}")
    return 0


def cmd_restore(a) -> int:
    out_dir = Path(a.out_dir).resolve()
    src = review_root(out_dir, a.review_dir, a.name) / f"attempt_{a.attempt}" / "files"
    if not src.is_dir():
        print(f"[restore] no snapshot at {src}")
        return 1
    # Remove the current files first so a LOD or texture the restored attempt lacks does not linger.
    for f in asset_files(out_dir, a.name):
        f.unlink()
    count = 0
    for f in sorted(src.rglob("*")):
        if f.is_file():
            target = out_dir / f.relative_to(src)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(f, target)
            count += 1
    print(f"[restore] attempt {a.attempt}: {count} file(s) -> {out_dir}")
    return 0


# --------------------------------------------------------------------------- image maths (NumPy only)
def flood_background(bg_like):
    """Pixels of bg_like that connect to the image border (4-neighbour flood fill)."""
    import numpy as np

    reach = np.zeros_like(bg_like)
    reach[0], reach[-1], reach[:, 0], reach[:, -1] = bg_like[0], bg_like[-1], bg_like[:, 0], bg_like[:, -1]
    while True:
        grow = reach.copy()
        grow[1:] |= reach[:-1]
        grow[:-1] |= reach[1:]
        grow[:, 1:] |= reach[:, :-1]
        grow[:, :-1] |= reach[:, 1:]
        grow &= bg_like
        if (grow == reach).all():
            return reach
        reach = grow


def concept_mask(arr):
    """Foreground mask of the concept: its alpha channel, else everything that is not border-coloured
    background. Returns (mask, method)."""
    import numpy as np

    alpha = arr[..., 3]
    if (alpha < 0.5).mean() > 0.01:
        return alpha > 0.5, "alpha"
    rgb = arr[..., :3]
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    bg = np.median(border, axis=0)
    bg_like = np.abs(rgb - bg).max(axis=2) < 0.10
    return ~flood_background(bg_like), "background-colour"


def bbox_of(mask):
    import numpy as np

    rows = np.where(mask.any(axis=1))[0]
    cols = np.where(mask.any(axis=0))[0]
    if len(rows) == 0:
        return None
    return rows[0], rows[-1] + 1, cols[0], cols[-1] + 1


def fit(mask, rgb=None, size=NORM, pad=16):
    """Crop to the mask's bounding box and scale it (aspect kept) to fit a size x size canvas.
    Returns (mask_canvas, rgb_canvas or None, aspect w/h)."""
    import numpy as np

    out_mask = np.zeros((size, size), dtype=bool)
    out_rgb = np.zeros((size, size, 3), dtype=np.float32) if rgb is not None else None
    box = bbox_of(mask)
    if box is None:
        return out_mask, out_rgb, 1.0
    r0, r1, c0, c1 = box
    m = mask[r0:r1, c0:c1]
    c = rgb[r0:r1, c0:c1] if rgb is not None else None
    h, w = m.shape
    aspect = w / h
    inner = size - 2 * pad
    k = max(h, w) // (inner * 2)  # block-average first when shrinking a lot, to limit aliasing
    if k >= 2:
        hh, ww = (h // k) * k, (w // k) * k
        if hh >= k and ww >= k:
            m = m[:hh, :ww].reshape(hh // k, k, ww // k, k).mean(axis=(1, 3)) > 0.5
            if c is not None:
                c = c[:hh, :ww].reshape(hh // k, k, ww // k, k, 3).mean(axis=(1, 3))
            h, w = m.shape
    scale = inner / max(h, w)
    nh, nw = max(1, int(round(h * scale))), max(1, int(round(w * scale)))
    ri = np.minimum((np.arange(nh) / scale).astype(int), h - 1)
    ci = np.minimum((np.arange(nw) / scale).astype(int), w - 1)
    y0, x0 = (size - nh) // 2, (size - nw) // 2
    out_mask[y0:y0 + nh, x0:x0 + nw] = m[ri][:, ci]
    if c is not None:
        out_rgb[y0:y0 + nh, x0:x0 + nw] = c[ri][:, ci]
    return out_mask, out_rgb, aspect


def iou(a, b):
    union = (a | b).sum()
    return float((a & b).sum() / union) if union else 0.0


def colour_difference(mask_a, rgb_a, mask_b, rgb_b, cell=16):
    """Mean absolute RGB difference between coarse cells that both silhouettes cover (0 = same)."""
    import numpy as np

    n = mask_a.shape[0] // cell
    both = (mask_a & mask_b)[:n * cell, :n * cell].reshape(n, cell, n, cell)
    cover = both.mean(axis=(1, 3))
    use = cover > 0.5
    if not use.any():
        return None, None, None

    def cell_means(rgb):
        w = both[..., None]
        s = (rgb[:n * cell, :n * cell].reshape(n, cell, n, cell, 3) * w).sum(axis=(1, 3))
        return s / np.maximum(both.sum(axis=(1, 3)), 1)[..., None]

    ca, cb = cell_means(rgb_a), cell_means(rgb_b)
    diff = float(np.abs(ca - cb)[use].mean())
    return diff, [round(float(x), 3) for x in ca[use].mean(axis=0)], [round(float(x), 3) for x in cb[use].mean(axis=0)]


def angle_diff(a, b):
    return abs((a - b + 180.0) % 360.0 - 180.0)


def run_selftest() -> int:
    try:
        import numpy as np
    except ImportError:
        print("skip: NumPy not available in this Python (run the selftest through Blender)")
        return 0
    yy, xx = np.mgrid[0:200, 0:300]
    disc = (yy - 100) ** 2 + (xx - 150) ** 2 < 60 ** 2
    arr = np.ones((200, 300, 4), dtype=np.float32)
    arr[disc, :3] = (0.8, 0.1, 0.1)
    mask, method = concept_mask(arr)
    assert method == "background-colour" and iou(mask, disc) > 0.99
    arr[..., 3] = disc
    mask, method = concept_mask(arr)
    assert method == "alpha" and iou(mask, disc) > 0.99
    # The same shape at another size and position must normalise to (almost) the same canvas.
    yy2, xx2 = np.mgrid[0:500, 0:500]
    disc2 = (yy2 - 300) ** 2 + (xx2 - 200) ** 2 < 150 ** 2
    a, _, asp = fit(disc)
    b, _, _ = fit(disc2)
    assert iou(a, b) > 0.95 and abs(asp - 1.0) < 0.05
    square = np.zeros((200, 300), dtype=bool)
    square[40:160, 90:210] = True
    c, _, _ = fit(square)
    assert 0.70 < iou(a, c) < 0.85  # disc inside its bounding square: pi/4
    assert angle_diff(350, 10) == 20 and angle_diff(180, -180) == 0
    print("ok: concept mask (alpha and plain background)")
    print("ok: silhouette normalisation and IoU")
    return 0


# --------------------------------------------------------------------------- Blender side
def compare_in_blender(a) -> int:
    import bpy
    import mathutils
    import numpy as np

    out_dir = Path(a.out_dir).resolve()
    glb = Path(a.glb).resolve() if a.glb else out_dir / f"SM_{a.name}.glb"
    concept = Path(a.concept).resolve()
    for p in (glb, concept):
        if not p.is_file():
            print(f"[compare] missing file: {p}")
            return 1
    root = review_root(out_dir, a.review_dir, a.name)
    attempts = existing_attempts(root)
    n = a.attempt if a.attempt is not None else (attempts[-1] + 1 if attempts else 1)
    dest = root / f"attempt_{n}"
    dest.mkdir(parents=True, exist_ok=True)
    tmp = dest / "_tmp_render.png"

    def load_pixels(path):
        img = bpy.data.images.load(str(path), check_existing=False)
        w, h = img.size
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        bpy.data.images.remove(img)
        return px.reshape(h, w, 4)

    # ---- concept silhouette
    c_arr = load_pixels(concept)
    stride = max(1, max(c_arr.shape[:2]) // 512)
    c_small = c_arr[::stride, ::stride]
    c_mask_small, mask_method = concept_mask(c_small)
    concept_fill = float(c_mask_small.mean())
    c_mask_full = np.repeat(np.repeat(c_mask_small, stride, axis=0), stride, axis=1)[:c_arr.shape[0], :c_arr.shape[1]]
    if c_mask_full.shape != c_arr.shape[:2]:  # image size not a multiple of the stride
        c_arr = c_arr[:c_mask_full.shape[0], :c_mask_full.shape[1]]
    c_norm, c_norm_rgb, c_aspect = fit(c_mask_full, c_arr[..., :3])
    warnings = []
    if concept_fill > 0.90 or concept_fill < 0.03:
        warnings.append(f"concept foreground covers {concept_fill:.0%} of the image: the background is probably "
                        "not plain, so silhouette_iou is unreliable")

    # ---- scene
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=str(glb))
    meshes = [o for o in scene.objects if o.type == "MESH" and not o.name.startswith("UCX_")]
    if not meshes:
        print(f"[compare] no render mesh in {glb}")
        return 1
    bpy.context.view_layer.update()
    mins, maxs, tris = [], [], 0
    for o in meshes:
        me = o.data
        co = np.empty(len(me.vertices) * 3, dtype=np.float32)
        me.vertices.foreach_get("co", co)
        mat = np.array(o.matrix_world, dtype=np.float32)
        world = co.reshape(-1, 3) @ mat[:3, :3].T + mat[:3, 3]
        mins.append(world.min(axis=0))
        maxs.append(world.max(axis=0))
        totals = np.empty(len(me.polygons), dtype=np.int32)
        me.polygons.foreach_get("loop_total", totals)
        tris += int((totals - 2).sum())
    bmin, bmax = np.min(mins, axis=0), np.max(maxs, axis=0)
    center = (bmin + bmax) * 0.5
    radius = max(0.02, 0.5 * float(np.linalg.norm(bmax - bmin)))
    fov = math.radians(30.0)
    dist = radius / math.sin(fov * 0.5) * 1.15

    cam_data = bpy.data.cameras.new("_CMP_Cam")
    cam_data.lens_unit = "FOV"
    cam_data.angle = fov
    cam_data.clip_start, cam_data.clip_end = dist * 0.01, dist * 4.0
    cam = bpy.data.objects.new("_CMP_Cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    def make_sun(name, energy):
        data = bpy.data.lights.new(name, type="SUN")
        data.energy = energy
        obj = bpy.data.objects.new(name, data)
        scene.collection.objects.link(obj)
        return obj

    key, fill_light = make_sun("_CMP_Key", 3.0), make_sun("_CMP_Fill", 1.0)
    world = bpy.data.worlds.new("_CMP_World")
    world.use_nodes = True
    bg_node = world.node_tree.nodes.get("Background")
    if bg_node:
        bg_node.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
        bg_node.inputs["Strength"].default_value = 0.45
    scene.world = world

    def eye_dir(az_deg, el_deg):
        """Azimuth 0 = camera in front of the asset (at -Y, looking +Y); positive turns toward +X."""
        az, el = math.radians(az_deg), math.radians(el_deg)
        return mathutils.Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))

    def set_view(az, el):
        d = eye_dir(az, el)
        cam.location = mathutils.Vector(center.tolist()) + d * dist
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        # Lights travel with the camera: key from upper left, fill from the right.
        key.rotation_euler = eye_dir(az - 35.0, min(el + 30.0, 80.0)).to_track_quat("Z", "Y").to_euler()
        fill_light.rotation_euler = eye_dir(az + 60.0, max(el - 5.0, 5.0)).to_track_quat("Z", "Y").to_euler()

    render = scene.render
    render.film_transparent = True
    settings = render.image_settings
    if hasattr(settings, "media_type"):
        settings.media_type = "IMAGE"
    settings.file_format = "PNG"
    settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    render.filepath = str(tmp)

    def shoot(az, el, px):
        set_view(az, el)
        render.resolution_x = render.resolution_y = px
        render.resolution_percentage = 100
        bpy.ops.render.render(write_still=True)
        return load_pixels(tmp)

    # ---- sweep: silhouettes only, with the fast Workbench engine
    render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "FLAT"

    def score(az, el):
        arr = shoot(az, el, SWEEP_PX)
        m, _, aspect = fit(arr[..., 3] > 0.5)
        return iou(c_norm, m), aspect

    poses = []
    for el in (0.0, 15.0, 30.0, 45.0, 60.0):
        for az in range(-180, 180, 15):
            s, asp = score(float(az), el)
            poses.append((s, float(az), el, asp))
    best = max(poses)
    for d_az in (-7.5, 0.0, 7.5):
        for d_el in (-7.5, 0.0, 7.5):
            if d_az == 0.0 and d_el == 0.0:
                continue
            az = (best[1] + d_az + 180.0) % 360.0 - 180.0
            el = min(max(best[2] + d_el, -10.0), 75.0)
            s, asp = score(az, el)
            poses.append((s, az, el, asp))
    poses.sort(reverse=True)
    best = poses[0]
    best_iou, best_az, best_el, best_aspect = best
    alternatives = []
    for p in poses[1:]:
        if all(angle_diff(p[1], q[1]) >= 30.0 for q in [best] + alternatives):
            alternatives.append(p)
        if len(alternatives) == 2:
            break
    opposite = max((p for p in poses if angle_diff(p[1], best_az) > 120.0), default=None)
    facing_ambiguous = bool(opposite and best_iou - opposite[0] < 0.02)
    off_front = angle_diff(best_az, 0.0)
    facing = "front" if off_front <= 75.0 else ("side" if off_front <= 105.0 else "back")
    print(f"[compare] best view: azimuth {best_az:+.1f}, elevation {best_el:.1f}, silhouette IoU {best_iou:.3f}")

    # ---- final views, textured
    engines = bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items.keys()
    render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
    views = {
        "matched": shoot(best_az, best_el, FINAL_PX),
        "back": shoot(best_az + 180.0, best_el, FINAL_PX),
        "side": shoot(best_az + 90.0, best_el, FINAL_PX),
        "top": shoot(best_az, 89.0, FINAL_PX),
    }
    try:
        tmp.unlink()
    except OSError:
        pass

    m_arr = views["matched"]
    m_norm, m_norm_rgb, _ = fit(m_arr[..., 3] > 0.5, m_arr[..., :3])
    final_iou = iou(c_norm, m_norm)
    col_diff, col_concept, col_asset = colour_difference(c_norm, c_norm_rgb, m_norm, m_norm_rgb)

    # ---- material statistics
    def channel_stats(sock):
        """(mean, share of texels above 0.5, source) for a Principled BSDF scalar input."""
        if not sock.is_linked:
            v = float(sock.default_value)
            return v, float(v > 0.5), "factor"
        link = sock.links[0]
        node, channel = link.from_node, link.from_socket.name
        hops = 0
        while node.type != "TEX_IMAGE" and hops < 4:
            ins = [i for i in node.inputs if i.is_linked]
            if not ins:
                return None, None, "unknown"
            node = ins[0].links[0].from_node
            hops += 1
        if node.type != "TEX_IMAGE" or node.image is None:
            return None, None, "unknown"
        img = node.image
        w, h = img.size
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        idx = {"Red": 0, "Green": 1, "Blue": 2, "R": 0, "G": 1, "B": 2}.get(channel, 0)
        vals = px.reshape(-1, 4)[::7, idx]
        return float(vals.mean()), float((vals > 0.5).mean()), "texture (whole atlas)"

    material = {}
    for o in meshes:
        for mat in o.data.materials:
            if not mat or not mat.node_tree:
                continue
            bsdf = next((nd for nd in mat.node_tree.nodes if nd.type == "BSDF_PRINCIPLED"), None)
            if not bsdf:
                continue
            for label in ("Metallic", "Roughness"):
                mean, high, src = channel_stats(bsdf.inputs[label])
                if mean is not None:
                    material[label.lower()] = {"mean": round(mean, 3), "share_above_0.5": round(high, 3), "source": src}
            break
        if material:
            break

    # ---- sheet
    def panel(rgb, mask):
        m, c, _ = fit(mask, rgb, size=PANEL, pad=28)
        out = np.full((PANEL, PANEL, 3), BG_GREY, dtype=np.float32)
        out[m] = c[m]
        return out

    diff = np.ones((NORM, NORM, 3), dtype=np.float32)
    diff[c_norm & m_norm] = (0.55, 0.55, 0.55)
    diff[c_norm & ~m_norm] = (0.90, 0.20, 0.20)
    diff[~c_norm & m_norm] = (0.20, 0.35, 0.90)
    k = PANEL // NORM
    diff = np.repeat(np.repeat(diff, k, axis=0), k, axis=1)

    def view_panel(key_name):
        arr = views[key_name]
        return panel(arr[..., :3], arr[..., 3] > 0.5)

    top_row = np.concatenate([panel(c_arr[..., :3], c_mask_full), view_panel("matched"), diff], axis=1)
    bottom_row = np.concatenate([view_panel("back"), view_panel("side"), view_panel("top")], axis=1)
    sheet = np.concatenate([bottom_row, top_row], axis=0)  # Blender images start at the bottom row
    for i in range(1, 3):
        sheet[:, i * PANEL - 1:i * PANEL + 1] = 0.1
    sheet[PANEL - 1:PANEL + 1, :] = 0.1
    rgba = np.concatenate([sheet, np.ones(sheet.shape[:2] + (1,), dtype=np.float32)], axis=2)
    sheet_path = dest / "compare.png"
    img = bpy.data.images.new("_CMP_Sheet", width=sheet.shape[1], height=sheet.shape[0], alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = str(sheet_path)
    img.file_format = "PNG"
    img.save()

    def pose_dict(p):
        return {"azimuth_deg": round(p[1], 1), "elevation_deg": round(p[2], 1), "silhouette_iou": round(p[0], 3)}

    metrics = {
        "asset": a.name,
        "attempt": n,
        "glb": str(glb),
        "concept": str(concept),
        "sheet": str(sheet_path),
        "sheet_layout": "top: concept | asset matched view | silhouette difference (grey both, red concept only, "
                        "blue asset only); bottom: asset back | side | top",
        "silhouette_iou": round(final_iou, 3),
        "matched_view": pose_dict(best),
        "matched_view_facing": facing,
        "facing_ambiguous": facing_ambiguous,
        "other_views": [pose_dict(p) for p in alternatives],
        "aspect_concept_w_over_h": round(c_aspect, 3),
        "aspect_asset_w_over_h": round(best_aspect, 3),
        "aspect_error_pct": round(abs(best_aspect / c_aspect - 1.0) * 100.0, 1),
        "colour_difference": None if col_diff is None else round(col_diff, 3),
        "mean_rgb_concept": col_concept,
        "mean_rgb_asset": col_asset,
        "material": material,
        "triangles": tris,
        "bbox_m": [round(float(x), 3) for x in (bmax - bmin)],
        "concept_mask_method": mask_method,
        "concept_fill": round(concept_fill, 3),
        "warnings": warnings,
    }
    (dest / "metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(f"[compare] sheet: {sheet_path}")
    print("COMPARE_JSON " + json.dumps(metrics))
    return 0


# --------------------------------------------------------------------------- entry
def parse(argv):
    parser = argparse.ArgumentParser(description="Compare a generated asset with its concept image.")
    sub = parser.add_subparsers(dest="cmd", required=True)
    for cmd in ("compare", "snapshot", "restore"):
        s = sub.add_parser(cmd)
        s.add_argument("name")
        s.add_argument("out_dir")
        s.add_argument("--attempt", type=int, required=(cmd == "restore"))
        s.add_argument("--review-dir")
        if cmd == "compare":
            s.add_argument("--concept", required=True)
            s.add_argument("--glb", help="GLB to compare (default: <out-dir>/SM_<name>.glb)")
    sub.add_parser("selftest")
    return parser.parse_args(argv)


def main() -> int:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    a = parse(argv)
    if a.cmd == "selftest":
        return run_selftest()
    if a.cmd == "snapshot":
        return cmd_snapshot(a)
    if a.cmd == "restore":
        return cmd_restore(a)
    if IN_BLENDER:
        return compare_in_blender(a)
    proc = subprocess.run([find_blender(), "-b", "--factory-startup", "--python-exit-code", "1",
                           "-P", str(Path(__file__).resolve()), "--", *argv],
                          capture_output=True, text=True, encoding="utf-8", errors="replace")
    lines = proc.stdout.splitlines()
    shown = [l for l in lines if l.startswith(("[compare]", "COMPARE_JSON "))]
    if proc.returncode != 0 or not any(l.startswith("COMPARE_JSON ") for l in shown):
        print("\n".join(lines[-40:]))
        print(proc.stderr[-3000:])
        return proc.returncode or 1
    print("\n".join(shown))
    return 0


if __name__ == "__main__":
    sys.exit(main())
