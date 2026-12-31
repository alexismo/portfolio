"""
Build Level 2 Umeå (Kungsgatan -> Rådhusesplanaden) PS1 landmark pack:
  - public/game/landmarks_umea.glb      (< 200 KB, single 256x256 packed atlas)
  - character-3d/renders/umea_assets.png (verification contact sheet)

Run headless:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python character-3d/scripts/build_level_umea.py
"""

import math
import os
import sys
import numpy as np
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import build_character as bc

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GAME_DIR = os.path.join(REPO_ROOT, "public", "game")
RENDER_DIR = os.path.join(REPO_ROOT, "character-3d", "renders")
OUT_GLB = os.path.join(OUT_GAME_DIR, "landmarks_umea.glb")
SHEET_PATH = os.path.join(RENDER_DIR, "umea_assets.png")

os.makedirs(OUT_GAME_DIR, exist_ok=True)
os.makedirs(RENDER_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def create_packed_img(name, rgb_topdown):
    h, w, _ = rgb_topdown.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.flipud(np.clip(rgb_topdown, 0.0, 1.0))
    img.pixels.foreach_set(rgba.ravel())
    img.pack()
    return img


def make_atlas_mat(name, img, emissive_color=None, emissive_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.90
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.08
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if emissive_color is not None and emissive_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emissive_color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emissive_strength
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_umea_atlas():
    """256x256 packed atlas (top-down numpy; Blender V = 1 - y/256)."""
    W, H = 256, 256
    buf = np.zeros((H, W, 3), dtype=np.float32)
    rng = np.random.default_rng(202)

    def fill_noise(y0, y1, x0, x1, base, amp=0.035):
        n = rng.uniform(-amp, amp, size=(y1 - y0, x1 - x0, 1)).astype(np.float32)
        buf[y0:y1, x0:x1] = np.clip(np.array(base, dtype=np.float32) + n, 0.0, 1.0)

    # Row 0 (y 0..64):
    # [0,0] Ochre / mustard Nordic facade w/ warm cafe windows
    fill_noise(0, 64, 0, 64, (0.82, 0.67, 0.36), 0.035)
    for y in range(4, 64, 16):
        buf[y : y + 1, 0:64] *= 0.86
    for wy in (10, 28, 46):
        for wx in (8, 26, 44):
            lit = rng.random() > 0.25
            buf[wy : wy + 12, wx : wx + 10] = (0.99, 0.87, 0.58) if lit else (0.18, 0.22, 0.28)

    # [0,1] Terracotta / cream Nordic facade w/ warm windows
    fill_noise(0, 64, 64, 128, (0.76, 0.44, 0.33), 0.035)
    buf[46:64, 64:128] = (0.90, 0.87, 0.81)  # cream ground floor
    for wy in (10, 28):
        for wx in (72, 90, 108):
            lit = rng.random() > 0.30
            buf[wy : wy + 11, wx : wx + 10] = (0.99, 0.85, 0.54) if lit else (0.18, 0.22, 0.28)
    for wx in (70, 92):
        buf[48:62, wx : wx + 18] = (0.98, 0.86, 0.58)

    # [0,2] Silver birch bark (crisp white w/ black horizontal lenticels)
    fill_noise(0, 64, 128, 192, (0.91, 0.90, 0.88), 0.03)
    for _ in range(34):
        yy = int(rng.integers(2, 62))
        xx = int(rng.integers(128, 180))
        ln = int(rng.integers(6, 16))
        buf[yy : yy + 2, xx : min(192, xx + ln)] = (0.14, 0.14, 0.16)

    # [0,3] Birch golden-green canopy
    fill_noise(0, 64, 192, 256, (0.56, 0.68, 0.30), 0.07)
    for _ in range(45):
        yy = int(rng.integers(0, 60))
        xx = int(rng.integers(192, 252))
        buf[yy : yy + 4, xx : xx + 4] = (0.78, 0.72, 0.28)

    # Row 1 (y 64..128):
    # [1,0] Galleria modern glass & light timber mullions
    fill_noise(64, 128, 0, 64, (0.48, 0.60, 0.70), 0.03)
    for x in range(0, 64, 16):
        buf[64:128, x : x + 3] = (0.82, 0.74, 0.60)
    for y in range(64, 128, 16):
        buf[y : y + 2, 0:64] = (0.82, 0.74, 0.60)
    buf[82:108, 4:60] = np.clip(buf[82:108, 4:60] + np.array([0.22, 0.20, 0.10], dtype=np.float32), 0.0, 1.0)

    # [1,1] Dark slate / copper roof
    fill_noise(64, 128, 64, 128, (0.20, 0.25, 0.28), 0.03)
    for x in range(64, 128, 8):
        buf[64:128, x : x + 1] *= 0.82

    # [1,2] Red brick (Rådhuset Town Hall)
    fill_noise(64, 128, 128, 192, (0.56, 0.21, 0.18), 0.04)
    for y in range(68, 128, 6):
        buf[y : y + 1, 128:192] *= 0.82
    for wy in (78, 96, 112):
        for wx in (136, 152, 168):
            buf[wy : wy + 10, wx : wx + 7] = (0.98, 0.85, 0.56)

    # [1,3] Light birch timber (kicker & planter)
    fill_noise(64, 128, 192, 256, (0.83, 0.70, 0.51), 0.035)
    for y in range(64, 128, 10):
        buf[y : y + 1, 192:256] *= 0.90
    # Crisp white launch arrow
    buf[72:82, 218:230] = (0.97, 0.97, 0.98)
    buf[82:118, 221:227] = (0.97, 0.97, 0.98)

    # Row 2 (y 128..192):
    # [2,0] Pale granite bollard / stone trim
    fill_noise(128, 192, 0, 64, (0.64, 0.66, 0.69), 0.04)

    # [2,1] Dark iron / bike rack / lamp post
    fill_noise(128, 192, 64, 128, (0.15, 0.17, 0.20), 0.02)

    # [2,2] Delivery van white body + blue stripe + windshield
    buf[128:192, 128:192] = (0.93, 0.94, 0.96)
    buf[144:158, 128:192] = (0.16, 0.24, 0.34)
    buf[164:172, 128:192] = (0.20, 0.44, 0.76)

    # [2,3] Warm café planter wood slats (plain, no arrow)
    fill_noise(128, 192, 192, 256, (0.62, 0.44, 0.28), 0.035)
    for y in range(128, 192, 8):
        buf[y : y + 2, 192:256] *= 0.78

    # Row 3 (y 192..256):
    # [3,0] Warm emissive string-light bulbs & clock dial
    buf[192:256, 0:64] = (1.0, 0.92, 0.70)

    # [3,1] Brass / gold trim (Rådhuset spire & finish)
    fill_noise(192, 256, 64, 128, (0.86, 0.71, 0.34), 0.03)

    # [3,2] Clean Nordic finish banner (birch + dark stripe + white chevron)
    buf[192:256, 128:192] = (0.14, 0.19, 0.28)
    for x in range(128, 192, 16):
        buf[204:244, x : x + 8] = (0.98, 0.96, 0.92)
    buf[192:200, 128:192] = (0.86, 0.71, 0.34)
    buf[248:256, 128:192] = (0.86, 0.71, 0.34)

    # [3,3] Cool icy glass (dark skylight / window)
    fill_noise(192, 256, 192, 256, (0.30, 0.42, 0.56), 0.03)

    return create_packed_img("umea_atlas", buf)


def uv_cell(row, col, pad=0.01):
    u0 = col * 0.25 + pad
    u1 = (col + 1) * 0.25 - pad
    v1 = 1.0 - row * 0.25 - pad
    v0 = 1.0 - (row + 1) * 0.25 + pad
    return (u0, v0, u1, v1)


def set_face_uv_rect(bm, uv_layer, verts, rect):
    u0, v0, u1, v1 = rect
    for f in bm.faces:
        if all(v in verts for v in f.verts):
            n = len(f.loops)
            if n == 4:
                zs = [loop.vert.co.z for loop in f.loops]
                zmin, zmax = min(zs), max(zs)
                if zmax - zmin > 1e-4:
                    fn = f.normal
                    if abs(fn.x) >= abs(fn.y):
                        hs = [loop.vert.co.y for loop in f.loops]
                    else:
                        hs = [loop.vert.co.x for loop in f.loops]
                    hmin, hmax = min(hs), max(hs)
                    hspan = max(hmax - hmin, 1e-4)
                    zspan = zmax - zmin
                    for loop, hval, zval in zip(f.loops, hs, zs):
                        u = u0 + ((hval - hmin) / hspan) * (u1 - u0)
                        v = v0 + ((zval - zmin) / zspan) * (v1 - v0)
                        loop[uv_layer].uv = (u, v)
                    continue
                coords = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
            elif n == 3:
                coords = [(u0, v0), (u1, v0), (0.5 * (u0 + u1), v1)]
            else:
                coords = [(0.5 * (u0 + u1), 0.5 * (v0 + v1))] * n
            for loop, c in zip(f.loops, coords):
                loop[uv_layer].uv = c


def add_box(bm, uv_layer, center, size, rect, rot=(0.0, 0.0, 0.0)):
    sx, sy, sz = size
    m = (
        Matrix.Translation(Vector(center))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((sx, sy, sz, 1.0))
    )
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    verts = set(res["verts"])
    set_face_uv_rect(bm, uv_layer, verts, rect)
    return verts


def finalize_mesh(name, bm, mat):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


def build_gron_eld_texture():
    """Dedicated 128x128 PS1 texture for Umeå's 'Grön eld' stacked emerald glass sculpture."""
    W, H = 128, 128
    buf = np.zeros((H, W, 3), dtype=np.float32)
    rng = np.random.default_rng(208)
    for y in range(H):
        t = y / (H - 1)
        # Subtle vertical glass luminescence + horizontal stacked glass pane striations
        base = np.array((0.14 + 0.14 * (1 - t), 0.34 + 0.24 * (1 - t), 0.12 + 0.08 * (1 - t)), dtype=np.float32)
        if y % 3 == 0:
            base *= 0.68
        elif y % 7 == 0:
            base = np.clip(base * 1.38 + np.array((0.06, 0.12, 0.02)), 0.0, 1.0)
        row_var = rng.uniform(-0.04, 0.04, size=(1, W, 1)).astype(np.float32)
        buf[y : y + 1, :] = np.clip(base + row_var, 0.0, 1.0)
    # Brighter chartreuse-lime highlight along the twisted blade edges (left/right U edges)
    for x in range(16):
        k = (1.0 - x / 16.0) * 0.48
        buf[:, x] = np.clip(buf[:, x] + np.array((0.18 * k, 0.36 * k, 0.06 * k)), 0.0, 1.0)
        buf[:, W - 1 - x] = np.clip(buf[:, W - 1 - x] + np.array((0.18 * k, 0.36 * k, 0.06 * k)), 0.0, 1.0)
    # Dark granite base band at bottom
    buf[H - 10 : H, :] = np.array((0.18, 0.20, 0.22), dtype=np.float32)
    return create_packed_img("umea_gron_eld", buf)


def build_sj_train_texture():
    """Dedicated 256x128 PS1 texture for modern Swedish SJ train (charcoal + silver + SJ green)."""
    W, H = 256, 128
    buf = np.zeros((H, W, 3), dtype=np.float32)
    CHARCOAL = np.array((0.15, 0.17, 0.20), dtype=np.float32)
    DARK_ROOF = np.array((0.10, 0.12, 0.15), dtype=np.float32)
    SILVER = np.array((0.72, 0.75, 0.79), dtype=np.float32)
    SJ_GREEN = np.array((0.08, 0.72, 0.30), dtype=np.float32)
    WIN_WARM = np.array((1.0, 0.88, 0.56), dtype=np.float32)
    WIN_DARK = np.array((0.08, 0.11, 0.16), dtype=np.float32)
    HEADLIGHT = np.array((1.0, 0.96, 0.78), dtype=np.float32)

    buf[:, :] = CHARCOAL
    buf[0:22, :] = DARK_ROOF
    buf[92:128, :] = DARK_ROOF * 0.82
    buf[68:76, :] = SILVER
    # Signature bright SJ green accent stripe along skirt & cab nose
    buf[76:82, :] = SJ_GREEN
    # Row of warm glowing passenger windows across the entire carriage length
    for x in range(10, W - 12, 18):
        buf[34:62, x : x + 13] = WIN_DARK
        buf[37:59, x + 2 : x + 11] = WIN_WARM
    # Door green bars every ~84px
    for dx in (86, 170):
        buf[28:92, dx : dx + 4] = SJ_GREEN
    # Subtle glowing headlight band near bottom right edge for front-facing UV reuse
    buf[100:114, 10:34] = HEADLIGHT
    buf[100:114, W - 34 : W - 10] = HEADLIGHT
    return create_packed_img("umea_sj_train", buf)


def build_all_landmarks(mat, emissive_mat, gron_eld_mat, sj_train_mat):
    objs = []
    UV_OCHRE = uv_cell(0, 0)
    UV_TERRA = uv_cell(0, 1)
    UV_BIRCH_BARK = uv_cell(0, 2)
    UV_BIRCH_LEAF = uv_cell(0, 3)
    UV_GALLERIA = uv_cell(1, 0)
    UV_ROOF = uv_cell(1, 1)
    UV_BRICK = uv_cell(1, 2)
    UV_TIMBER_ARROW = uv_cell(1, 3)
    UV_GRANITE = uv_cell(2, 0)
    UV_IRON = uv_cell(2, 1)
    UV_VAN = uv_cell(2, 2)
    UV_PLANTER = uv_cell(2, 3)
    UV_LIGHT = uv_cell(3, 0)
    UV_BRASS = uv_cell(3, 1)
    UV_FINISH = uv_cell(3, 2)

    # 1. Umea_SilverBirch (iconic white trunk w/ black lenticels + golden-green airy canopy)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    res_t = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=6, radius1=0.22, radius2=0.13, depth=3.6,
        matrix=Matrix.Translation((0, 0, 1.8))
    )
    set_face_uv_rect(bm, uv, set(res_t["verts"]), UV_BIRCH_BARK)
    for (cx, cy, cz, r) in ((0.0, 0.0, 4.4, 1.7), (0.85, 0.45, 5.1, 1.15), (-0.75, -0.35, 5.2, 1.1)):
        rc = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r, matrix=Matrix.Translation((cx, cy, cz)))
        set_face_uv_rect(bm, uv, set(rc["verts"]), UV_BIRCH_LEAF)
    objs.append(finalize_mesh("Umea_SilverBirch", bm, mat))

    # 2. Umea_NordicFacadeA (ochre storefront + steep dark copper roof)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 4.8), (6.2, 10.6, 9.6), UV_OCHRE)
    add_box(bm, uv, (0, 0, 10.2), (6.5, 10.9, 1.2), UV_ROOF)
    add_box(bm, uv, (0, 0, 11.2), (4.6, 10.4, 0.9), UV_ROOF)
    objs.append(finalize_mesh("Umea_NordicFacadeA", bm, mat))

    # 3. Umea_NordicFacadeB (terracotta/cream storefront + pitched roof)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 5.4), (6.0, 9.8, 10.8), UV_TERRA)
    add_box(bm, uv, (0, 0, 11.35), (6.4, 10.1, 1.1), UV_ROOF)
    add_box(bm, uv, (3.25, 0, 2.85), (0.8, 8.2, 0.25), UV_IRON)
    objs.append(finalize_mesh("Umea_NordicFacadeB", bm, mat))

    # 4. Umea_GalleriaFacade (modern glass-and-timber Utopia arcade)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 5.8), (6.4, 11.2, 11.6), UV_GALLERIA)
    add_box(bm, uv, (0, 0, 11.9), (6.7, 11.5, 0.6), UV_BRASS)
    add_box(bm, uv, (3.45, 0, 3.6), (0.65, 10.0, 0.3), UV_PLANTER)
    objs.append(finalize_mesh("Umea_GalleriaFacade", bm, mat))

    # 5. Umea_BikeRackRow
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 0.08), (0.9, 3.6, 0.16), UV_GRANITE)
    for dy in (-1.2, -0.4, 0.4, 1.2):
        add_box(bm, uv, (-0.32, dy, 0.5), (0.08, 0.08, 0.72), UV_IRON)
        add_box(bm, uv, (0.32, dy, 0.5), (0.08, 0.08, 0.72), UV_IRON)
        add_box(bm, uv, (0.0, dy, 0.86), (0.72, 0.08, 0.08), UV_IRON)
    objs.append(finalize_mesh("Umea_BikeRackRow", bm, mat))

    # 6. Umea_CafePlanter (low obstacle)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 0.24), (1.42, 0.62, 0.48), UV_PLANTER)
    for dx in (-0.42, 0.0, 0.42):
        rb = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.22, matrix=Matrix.Translation((dx, 0.0, 0.55)))
        set_face_uv_rect(bm, uv, set(rb["verts"]), UV_BIRCH_LEAF)
    objs.append(finalize_mesh("Umea_CafePlanter", bm, mat))

    # 7. Umea_GraniteBollard (low obstacle)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 0.05), (0.56, 0.56, 0.10), UV_IRON)
    rb = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=8, radius1=0.22, radius2=0.18, depth=0.58,
        matrix=Matrix.Translation((0, 0, 0.39))
    )
    set_face_uv_rect(bm, uv, set(rb["verts"]), UV_GRANITE)
    objs.append(finalize_mesh("Umea_GraniteBollard", bm, mat))

    # 8. Umea_DeliveryVan (full lane blocker)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, -0.15, 1.32), (1.72, 3.85, 2.26), UV_VAN)
    add_box(bm, uv, (0, 1.92, 0.92), (1.66, 0.65, 1.46), UV_VAN)
    for wy in (-1.2, 1.3):
        for wx in (-0.80, 0.80):
            add_box(bm, uv, (wx, wy, 0.32), (0.20, 0.62, 0.62), UV_IRON)
    objs.append(finalize_mesh("Umea_DeliveryVan", bm, mat))

    # 9. Umea_LightCableArch (high duck obstacle clearing under 1.28m)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (-0.88, 0, 1.05), (0.12, 0.12, 2.1), UV_IRON)
    add_box(bm, uv, (0.88, 0, 1.05), (0.12, 0.12, 2.1), UV_IRON)
    add_box(bm, uv, (0, 0, 1.62), (1.92, 0.32, 0.56), UV_IRON)
    for dx in (-0.64, -0.22, 0.22, 0.64):
        add_box(bm, uv, (dx, -0.18, 1.42), (0.18, 0.08, 0.18), UV_LIGHT)
        add_box(bm, uv, (dx, 0.18, 1.42), (0.18, 0.08, 0.18), UV_LIGHT)
    objs.append(finalize_mesh("Umea_LightCableArch", bm, mat))

    # 10. Umea_TimberKicker (light birch ramp climbing toward +Y Blender -> -Z glTF)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    hw, hl, h = 0.92, 1.72, 0.94
    v0 = bm.verts.new((-hw, -hl, 0.0))
    v1 = bm.verts.new((hw, -hl, 0.0))
    v2 = bm.verts.new((hw, hl, 0.0))
    v3 = bm.verts.new((-hw, hl, 0.0))
    v4 = bm.verts.new((-hw, hl, h))
    v5 = bm.verts.new((hw, hl, h))
    f_top = bm.faces.new((v0, v1, v5, v4))
    for loop, c in zip(f_top.loops, [
        (UV_TIMBER_ARROW[0], UV_TIMBER_ARROW[1]),
        (UV_TIMBER_ARROW[2], UV_TIMBER_ARROW[1]),
        (UV_TIMBER_ARROW[2], UV_TIMBER_ARROW[3]),
        (UV_TIMBER_ARROW[0], UV_TIMBER_ARROW[3]),
    ]):
        loop[uv].uv = c
    f_back = bm.faces.new((v2, v3, v4, v5))
    set_face_uv_rect(bm, uv, set(f_back.verts), UV_BRASS)
    for tri in ((v0, v4, v3), (v1, v2, v5)):
        f = bm.faces.new(tri)
        for loop in f.loops:
            loop[uv].uv = (0.5 * (UV_PLANTER[0] + UV_PLANTER[2]), 0.5 * (UV_PLANTER[1] + UV_PLANTER[3]))
    objs.append(finalize_mesh("Umea_TimberKicker", bm, mat))

    # 11. Umea_TownHall (iconic red-brick Rådhuset w/ stepped gable, clocktower & spire)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    # Main brick body
    add_box(bm, uv, (0, 0, 8.5), (26.0, 12.0, 17.0), UV_BRICK)
    # Steep dark copper roof wings
    add_box(bm, uv, (-8.5, 0, 19.2), (9.0, 10.6, 4.4), UV_ROOF)
    add_box(bm, uv, (8.5, 0, 19.2), (9.0, 10.6, 4.4), UV_ROOF)
    # Stepped gable bays
    add_box(bm, uv, (0, -0.4, 21.0), (10.2, 12.4, 8.0), UV_BRICK)
    add_box(bm, uv, (0, -0.6, 26.2), (7.0, 10.8, 3.2), UV_BRICK)
    # Central clocktower shaft & glowing clock face
    add_box(bm, uv, (0, -0.6, 33.5), (5.2, 5.2, 12.0), UV_BRICK)
    add_box(bm, uv, (0, -3.3, 35.5), (2.4, 0.35, 2.4), UV_LIGHT)
    # Tapered copper belfry & spire
    r_belf = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=4, radius1=3.8, radius2=0.8, depth=10.5,
        matrix=Matrix.Translation((0, -0.6, 44.7)) @ Euler((0, 0, math.pi * 0.25), "XYZ").to_matrix().to_4x4()
    )
    set_face_uv_rect(bm, uv, set(r_belf["verts"]), UV_ROOF)
    r_spire = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=6, radius1=0.65, radius2=0.06, depth=9.5,
        matrix=Matrix.Translation((0, -0.6, 54.4))
    )
    set_face_uv_rect(bm, uv, set(r_spire["verts"]), UV_BRASS)
    objs.append(finalize_mesh("Umea_TownHall", bm, mat))

    # 12. Umea_FinishArch (clean birch-and-brass minimal gantry)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (-4.3, 0, 3.1), (0.62, 0.62, 6.2), UV_PLANTER)
    add_box(bm, uv, (4.3, 0, 3.1), (0.62, 0.62, 6.2), UV_PLANTER)
    add_box(bm, uv, (0, 0, 5.7), (9.4, 0.68, 1.18), UV_FINISH)
    objs.append(finalize_mesh("Umea_FinishArch", bm, mat))

    # 13. Umea_GronEld ("Grön eld" by Vicke Lindstrand: twin twisted emerald-glass flame blades)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 0.14), (2.7, 1.5, 0.28), (0.05, 0.02, 0.95, 0.06))

    def add_twisted_blade(ox, oy, height, base_w, base_d, twist_total, lean_x=0.0):
        rings = 14
        segs = 8
        ring_verts = []
        for r in range(rings + 1):
            t = r / rings
            z = 0.24 + t * height
            # Taper gracefully into a flame tip
            if t < 0.18:
                width_s = 0.85 + (t / 0.18) * 0.22
            elif t < 0.72:
                width_s = 1.07 - ((t - 0.18) / 0.54) * 0.14
            else:
                width_s = max(0.06, 0.93 * (1.0 - (t - 0.72) / 0.28) ** 0.85)
            twist = t * twist_total
            sway_x = ox + math.sin(t * math.pi) * lean_x
            sway_y = oy + math.sin(t * math.pi * 1.4) * 0.14
            ct, st = math.cos(twist), math.sin(twist)
            verts = []
            for s in range(segs):
                ang = (s / segs) * 2.0 * math.pi
                # Pinched lenticular blade cross-section (sharp edges along X)
                lx = math.cos(ang) * base_w * width_s
                ly = math.sin(ang) * abs(math.sin(ang)) * base_d * width_s
                rx = sway_x + lx * ct - ly * st
                ry = sway_y + lx * st + ly * ct
                verts.append(bm.verts.new((rx, ry, z)))
            ring_verts.append((verts, t))
        for r in range(rings):
            v_lo, t_lo = ring_verts[r]
            v_hi, t_hi = ring_verts[r + 1]
            for s in range(segs):
                sn = (s + 1) % segs
                f = bm.faces.new((v_lo[s], v_lo[sn], v_hi[sn], v_hi[s]))
                u0 = s / segs
                u1 = (s + 1) / segs
                for loop, c in zip(f.loops, [(u0, t_lo), (u1, t_lo), (u1, t_hi), (u0, t_hi)]):
                    loop[uv].uv = c
        # Cap top tip
        top_verts = ring_verts[-1][0]
        ft = bm.faces.new(top_verts)
        for loop in ft.loops:
            loop[uv].uv = (0.5, 0.98)

    add_twisted_blade(-0.72, 0.0, 9.2, 0.62, 0.24, math.radians(175), lean_x=-0.16)
    add_twisted_blade(0.74, 0.12, 8.2, 0.56, 0.22, math.radians(-165), lean_x=0.14)
    objs.append(finalize_mesh("Umea_GronEld", bm, gron_eld_mat))

    # 14. Umea_SJTrain (sleek 3-car Swedish SJ train oriented along X axis)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    car_len = 8.8
    gap = 0.45
    for idx, cx in enumerate((-car_len - gap, 0.0, car_len + gap)):
        res = bmesh.ops.create_cube(
            bm, size=1.0,
            matrix=Matrix.Translation((cx, 0.0, 1.95)) @ Matrix.Diagonal((car_len, 2.75, 2.95, 1.0))
        )
        verts = set(res["verts"])
        for f in bm.faces:
            if all(v in verts for v in f.verts):
                if abs(f.normal.y) > 0.5:
                    xs = [l.vert.co.x for l in f.loops]
                    zs = [l.vert.co.z for l in f.loops]
                    xmin, xmax = min(xs), max(xs)
                    zmin, zmax = min(zs), max(zs)
                    for l in f.loops:
                        u = (l.vert.co.x - xmin) / max(1e-4, xmax - xmin)
                        v = 0.12 + ((l.vert.co.z - zmin) / max(1e-4, zmax - zmin)) * 0.84
                        l[uv].uv = (u, v)
                else:
                    for l in f.loops:
                        l[uv].uv = (0.5, 0.85)
        # Bogies / wheels underneath
        for bx in (cx - 2.6, cx + 2.6):
            add_box(bm, uv, (bx, 0.0, 0.35), (1.8, 2.45, 0.65), (0.1, 0.04, 0.3, 0.14))
        # Subtle roof pantograph on middle car
        if idx == 1:
            add_box(bm, uv, (cx, 0.0, 3.65), (1.4, 1.8, 0.42), (0.2, 0.35, 0.6, 0.45))
    # Aerodynamic sloped noses at both ends
    for side in (-1, 1):
        nx = side * (car_len * 1.5 + gap + 0.8)
        res = bmesh.ops.create_cube(
            bm, size=1.0,
            matrix=Matrix.Translation((nx, 0.0, 1.65)) @ Matrix.Diagonal((1.7, 2.55, 2.25, 1.0))
        )
        verts = set(res["verts"])
        set_face_uv_rect(bm, uv, verts, (0.04, 0.05, 0.16, 0.22))
    objs.append(finalize_mesh("Umea_SJTrain", bm, sj_train_mat))

    return objs


def render_sheet(objs):
    scene = bpy.context.scene
    cam, ground, lights = bc.setup_render_scene(scene, res_x=420, res_y=360, samples=12)
    tmp = []

    def hide_all():
        for o in objs:
            o.hide_render = True

    def shot(name, pick, loc, target):
        hide_all()
        for p in pick:
            p.hide_render = False
        out = os.path.join(RENDER_DIR, f"_tmp_umea_{name}.png")
        bc.point_camera(cam, loc, target)
        scene.render.filepath = out
        bpy.ops.render.render(write_still=True)
        tmp.append(out)

    by_name = {o.name: o for o in objs}
    by_name["Umea_SilverBirch"].location = (4.8, -4.0, 0)
    by_name["Umea_GalleriaFacade"].location = (0, 12.0, 0)
    shot("kungsgatan", [by_name["Umea_NordicFacadeA"], by_name["Umea_SilverBirch"], by_name["Umea_GalleriaFacade"]], (18.0, -16.0, 9.5), (0.5, 4.0, 4.8))

    by_name["Umea_GraniteBollard"].location = (-2.6, -2.5, 0)
    by_name["Umea_CafePlanter"].location = (0.0, -2.5, 0)
    by_name["Umea_TimberKicker"].location = (2.8, -2.0, 0)
    shot("obstacles", [by_name["Umea_DeliveryVan"], by_name["Umea_GraniteBollard"], by_name["Umea_CafePlanter"], by_name["Umea_TimberKicker"]], (7.5, -8.5, 4.2), (0.2, -1.0, 1.0))

    shot("lightarch", [by_name["Umea_LightCableArch"], by_name["Umea_BikeRackRow"]], (3.2, -6.2, 2.2), (0.0, 0.0, 1.2))
    shot("townhall", [by_name["Umea_TownHall"], by_name["Umea_GronEld"]], (0.0, -68.0, 22.0), (0.0, 0.0, 22.0))
    by_name["Umea_GronEld"].location = (-8.5, -14.0, 0)
    by_name["Umea_SJTrain"].location = (0.0, 12.0, 0)
    shot("new_assets", [by_name["Umea_GronEld"], by_name["Umea_SJTrain"]], (16.0, -32.0, 8.5), (-1.0, 2.0, 3.5))

    for o in objs:
        o.location = (0, 0, 0)

    bc.make_contact_sheet(tmp, cols=3, rows=2, out_path=SHEET_PATH)
    for p in tmp:
        try:
            os.remove(p)
        except OSError:
            pass
    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.objects.remove(ground, do_unlink=True)
    for lo in lights:
        bpy.data.objects.remove(lo, do_unlink=True)


def main():
    clear_scene()
    img = build_umea_atlas()
    gron_img = build_gron_eld_texture()
    sj_img = build_sj_train_texture()
    mat = make_atlas_mat("UmeaAtlas_PS1", img)
    emissive_mat = make_atlas_mat("UmeaEmissive_PS1", img, emissive_color=(1.0, 0.92, 0.72), emissive_strength=1.4)
    gron_eld_mat = make_atlas_mat("UmeaGronEld_PS1", gron_img)
    sj_train_mat = make_atlas_mat("UmeaSJTrain_PS1", sj_img, emissive_color=(0.8, 0.9, 0.75), emissive_strength=0.35)
    objs = build_all_landmarks(mat, emissive_mat, gron_eld_mat, sj_train_mat)

    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
    print(f"[umea] Built {len(objs)} meshes ({total_tris} tris total)")

    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=86,
        export_image_webp_fallback=False,
    )
    print(f"[export] {OUT_GLB} ({os.path.getsize(OUT_GLB)/1024:.1f} KB)")

    render_sheet(objs)
    print(f"[done] Saved {SHEET_PATH}")


if __name__ == "__main__":
    main()
