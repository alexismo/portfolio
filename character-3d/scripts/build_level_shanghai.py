"""
Build Level 3 Shanghai (Pudong -> Huangpu Bridge -> Nanjing Road) PS1 landmark pack:
  - public/game/landmarks_shanghai.glb      (< 260 KB, single 256x256 packed atlas)
  - character-3d/renders/shanghai_assets.png (verification contact sheet)

Run headless:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python character-3d/scripts/build_level_shanghai.py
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
OUT_GLB = os.path.join(OUT_GAME_DIR, "landmarks_shanghai.glb")
SHEET_PATH = os.path.join(RENDER_DIR, "shanghai_assets.png")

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


def make_atlas_mat(name, img, emissive_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.85
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.12
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if emissive_strength > 0.0:
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emissive_strength
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_shanghai_atlas():
    """256x256 neon-twilight packed atlas (top-down numpy; Blender V = 1 - y/256)."""
    W, H = 256, 256
    buf = np.zeros((H, W, 3), dtype=np.float32)
    rng = np.random.default_rng(303)

    def fill_noise(y0, y1, x0, x1, base, amp=0.03):
        n = rng.uniform(-amp, amp, size=(y1 - y0, x1 - x0, 1)).astype(np.float32)
        buf[y0:y1, x0:x1] = np.clip(np.array(base, dtype=np.float32) + n, 0.0, 1.0)

    # Row 0 (y 0..64):
    # [0,0] Pearl silver-lavender concrete/steel
    fill_noise(0, 64, 0, 64, (0.76, 0.78, 0.88), 0.03)

    # [0,1] Oriental Pearl hot magenta-pink sphere glow
    fill_noise(0, 64, 64, 128, (0.98, 0.24, 0.62), 0.03)
    buf[26:38, 64:128] = (1.0, 0.74, 0.90)

    # [0,2] SWFC dark blue-steel glass curtain wall
    fill_noise(0, 64, 128, 192, (0.14, 0.24, 0.42), 0.03)
    for y in range(4, 64, 8):
        buf[y : y + 1, 128:192] = (0.34, 0.56, 0.82)

    # [0,3] Shanghai Tower swirling cyan-glass curtain wall
    fill_noise(0, 64, 192, 256, (0.18, 0.36, 0.54), 0.03)
    for y in range(0, 64, 6):
        buf[y : y + 2, 192:256] = (0.48, 0.88, 1.0)

    # Row 1 (y 64..128):
    # [1,0] Bright electric cyan neon
    fill_noise(64, 128, 0, 64, (0.16, 0.92, 1.0), 0.02)

    # [1,1] Nanjing Road Building A (dark glass + gold/red vertical neon signs)
    fill_noise(64, 128, 64, 128, (0.12, 0.13, 0.22), 0.03)
    for y in range(70, 126, 8):
        for x in (70, 88, 106):
            lit = rng.random() > 0.35
            if lit:
                buf[y : y + 4, x : x + 12] = (1.0, 0.82, 0.36) if rng.random() > 0.4 else (0.98, 0.28, 0.34)

    # [1,2] Nanjing Road Building B (indigo glass + cyan/magenta neon bands)
    fill_noise(64, 128, 128, 192, (0.11, 0.14, 0.28), 0.03)
    for y in range(72, 126, 9):
        c = (0.20, 0.92, 1.0) if (y // 9) % 2 == 0 else (1.0, 0.28, 0.72)
        buf[y : y + 3, 134:186] = c

    # [1,3] Vertical neon sign block (red + gold geometric glyphs)
    buf[64:128, 192:256] = (0.86, 0.12, 0.22)
    for y in range(70, 122, 12):
        buf[y : y + 7, 204:244] = (1.0, 0.86, 0.28)
        buf[y + 2 : y + 5, 212:236] = (0.86, 0.12, 0.22)

    # Row 2 (y 128..192):
    # [2,0] Bridge pylon sleek steel-white + indigo accent
    fill_noise(128, 192, 0, 64, (0.82, 0.86, 0.95), 0.03)
    buf[152:166, 0:64] = (0.24, 0.88, 1.0)

    # [2,1] Dark gunmetal / steel frame
    fill_noise(128, 192, 64, 128, (0.14, 0.15, 0.22), 0.02)

    # [2,2] Sightseeing mini-tram red & gold body + lit windows
    buf[128:192, 128:192] = (0.80, 0.12, 0.18)
    buf[144:162, 128:192] = (1.0, 0.90, 0.56)  # bright lit windows
    buf[164:170, 128:192] = (0.98, 0.80, 0.28)  # gold trim

    # [2,3] Plaza kicker marble w/ neon cyan launch arrow
    fill_noise(128, 192, 192, 256, (0.22, 0.24, 0.34), 0.03)
    buf[136:146, 218:230] = (0.22, 0.94, 1.0)
    buf[146:182, 221:227] = (0.22, 0.94, 1.0)
    buf[128:192, 192:198] = (1.0, 0.28, 0.72)
    buf[128:192, 250:256] = (1.0, 0.28, 0.72)

    # Row 3 (y 192..256):
    # [3,0] Food cart warm glowing awning
    for x in range(0, 64):
        stripe = (x // 8) % 2 == 0
        buf[192:222, x] = (0.92, 0.22, 0.20) if stripe else (1.0, 0.90, 0.62)
    buf[222:256, 0:64] = (0.98, 0.78, 0.42)

    # [3,1] E-scooter yellow/black delivery body
    buf[192:224, 64:128] = (0.98, 0.82, 0.16)
    buf[224:256, 64:128] = (0.14, 0.16, 0.20)

    # [3,2] Neon Nanjing Road finish banner
    buf[192:256, 128:192] = (0.12, 0.10, 0.24)
    buf[192:202, 128:192] = (0.20, 0.94, 1.0)
    buf[246:256, 128:192] = (1.0, 0.26, 0.70)
    for x in range(134, 190, 14):
        buf[208:240, x : x + 7] = (1.0, 0.90, 0.42)

    # [3,3] Warm gold headlight / barge glow
    buf[192:256, 192:256] = (1.0, 0.92, 0.56)

    return create_packed_img("shanghai_atlas", buf)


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


def build_all_landmarks(mat, emissive_mat):
    objs = []
    UV_PEARL_STEEL = uv_cell(0, 0)
    UV_PEARL_PINK = uv_cell(0, 1)
    UV_SWFC = uv_cell(0, 2)
    UV_TWISTY = uv_cell(0, 3)
    UV_CYAN = uv_cell(1, 0)
    UV_BLDG_A = uv_cell(1, 1)
    UV_BLDG_B = uv_cell(1, 2)
    UV_NEON_RED = uv_cell(1, 3)
    UV_PYLON = uv_cell(2, 0)
    UV_DARK = uv_cell(2, 1)
    UV_TRAM = uv_cell(2, 2)
    UV_KICKER = uv_cell(2, 3)
    UV_CART = uv_cell(3, 0)
    UV_SCOOTER = uv_cell(3, 1)
    UV_FINISH = uv_cell(3, 2)
    UV_GOLD = uv_cell(3, 3)

    # 1. Sh_OrientalPearl (tripod legs + stacked pink/silver spheres + spire)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    # 3 diagonal tripod legs
    for i in range(3):
        a = i * (2.0 * math.pi / 3.0)
        bx, by = math.cos(a) * 6.2, math.sin(a) * 6.2
        add_box(bm, uv, (bx * 0.55, by * 0.55, 8.2), (1.3, 1.3, 17.5), UV_PEARL_STEEL, (math.sin(a) * 0.34, -math.cos(a) * 0.34, 0.0))
    # 3 vertical central columns
    for i in range(3):
        a = i * (2.0 * math.pi / 3.0) + 0.52
        add_box(bm, uv, (math.cos(a) * 1.9, math.sin(a) * 1.9, 25.5), (1.1, 1.1, 34.0), UV_PEARL_STEEL)
    # Lower big magenta sphere
    s1 = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=5.6, matrix=Matrix.Translation((0, 0, 16.0)))
    set_face_uv_rect(bm, uv, set(s1["verts"]), UV_PEARL_PINK)
    # Middle magenta sphere
    s2 = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=3.9, matrix=Matrix.Translation((0, 0, 39.5)))
    set_face_uv_rect(bm, uv, set(s2["verts"]), UV_PEARL_PINK)
    # Upper neck connecting middle sphere -> top space pod -> spire
    add_box(bm, uv, (0, 0, 45.8), (1.45, 1.45, 9.2), UV_PEARL_STEEL)
    # Top space pod
    s3 = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.9, matrix=Matrix.Translation((0, 0, 48.5)))
    set_face_uv_rect(bm, uv, set(s3["verts"]), UV_PEARL_PINK)
    # Needle spire
    sp = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.65, radius2=0.10, depth=18.0, matrix=Matrix.Translation((0, 0, 58.0)))
    set_face_uv_rect(bm, uv, set(sp["verts"]), UV_CYAN)
    objs.append(finalize_mesh("Sh_OrientalPearl", bm, emissive_mat))

    # 2. Sh_BottleOpener (SWFC w/ unmistakable open trapezoidal sky aperture!)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    # Solid lower tower up to z = 44
    add_box(bm, uv, (0, 0, 22.0), (12.0, 9.6, 44.0), UV_SWFC)
    # Left & right piers framing the iconic open sky hole (z = 44..56, gap x = -3.4..+3.4)
    add_box(bm, uv, (-4.6, 0, 50.0), (2.6, 8.6, 12.0), UV_SWFC)
    add_box(bm, uv, (4.6, 0, 50.0), (2.6, 8.6, 12.0), UV_SWFC)
    # Glowing cyan inner frame highlighting the bottle-opener aperture
    add_box(bm, uv, (-3.15, 0, 50.0), (0.35, 8.75, 11.8), UV_CYAN)
    add_box(bm, uv, (3.15, 0, 50.0), (0.35, 8.75, 11.8), UV_CYAN)
    add_box(bm, uv, (0, 0, 44.15), (6.6, 8.8, 0.35), UV_CYAN)
    # Top bridge handle closing the aperture
    add_box(bm, uv, (0, 0, 57.6), (11.2, 7.6, 3.2), UV_SWFC)
    add_box(bm, uv, (0, 0, 55.85), (6.6, 8.2, 0.35), UV_CYAN)
    objs.append(finalize_mesh("Sh_BottleOpener", bm, emissive_mat))

    # 3. Sh_TwistyTower (Shanghai Tower spiraling tapering tiers)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    tiers = 8
    total_h = 70.0
    tier_h = total_h / tiers
    for i in range(tiers):
        t = i / (tiers - 1)
        r = 7.4 * (1.0 - 0.44 * t)
        z_mid = (i + 0.5) * tier_h
        twist = t * math.pi * 0.78
        m = (
            Matrix.Translation((0, 0, z_mid))
            @ Euler((0, 0, twist), "XYZ").to_matrix().to_4x4()
            @ Matrix.Diagonal((r * 1.15, r * 0.90, tier_h * 0.99, 1.0))
        )
        res = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=1.0, radius2=0.92, depth=1.0, matrix=m)
        set_face_uv_rect(bm, uv, set(res["verts"]), UV_TWISTY)
        # Glowing spiral accent fin edge
        fx = math.cos(twist) * (r * 1.06)
        fy = math.sin(twist) * (r * 0.85)
        add_box(bm, uv, (fx, fy, z_mid), (0.65, 0.65, tier_h * 0.94), UV_CYAN, (0, 0, twist))
    objs.append(finalize_mesh("Sh_TwistyTower", bm, emissive_mat))

    # 4. Sh_BridgePylon (towering lit H-frame spanning all 3 lanes)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (-5.5, 0, 12.0), (1.15, 1.4, 24.0), UV_PYLON)
    add_box(bm, uv, (5.5, 0, 12.0), (1.15, 1.4, 24.0), UV_PYLON)
    add_box(bm, uv, (0, 0, 11.5), (11.2, 1.1, 1.35), UV_PYLON)
    add_box(bm, uv, (0, 0, 21.8), (11.2, 1.25, 1.55), UV_PYLON)
    add_box(bm, uv, (-5.5, 0, 24.4), (0.55, 0.55, 0.85), UV_CYAN)
    add_box(bm, uv, (5.5, 0, 24.4), (0.55, 0.55, 0.85), UV_CYAN)
    objs.append(finalize_mesh("Sh_BridgePylon", bm, emissive_mat))

    # 5. Sh_BridgeCables (29.6m side barrier + glowing stay ribs — zero overlap in 30m chunk!)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (-4.9, 0, 0.72), (0.32, 29.6, 1.2), UV_DARK)
    add_box(bm, uv, (4.9, 0, 0.72), (0.32, 29.6, 1.2), UV_DARK)
    add_box(bm, uv, (-4.9, 0, 1.38), (0.38, 29.6, 0.16), UV_CYAN)
    add_box(bm, uv, (4.9, 0, 1.38), (0.38, 29.6, 0.16), UV_PEARL_PINK)
    for dy in (-10.0, 0.0, 10.0):
        add_box(bm, uv, (-5.1, dy, 4.8), (0.12, 0.12, 7.6), UV_CYAN, (0.32, 0, 0))
        add_box(bm, uv, (5.1, dy, 4.8), (0.12, 0.12, 7.6), UV_CYAN, (-0.32, 0, 0))
    objs.append(finalize_mesh("Sh_BridgeCables", bm, emissive_mat))

    # 6. Sh_RiverBarge (illuminated Huangpu cruise boat)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 0.85), (14.0, 4.2, 1.7), UV_DARK)
    add_box(bm, uv, (0, 0, 2.25), (10.5, 3.2, 1.1), UV_GOLD)
    add_box(bm, uv, (0, 0, 3.0), (8.2, 2.6, 0.35), UV_CYAN)
    objs.append(finalize_mesh("Sh_RiverBarge", bm, emissive_mat))

    # 7. Sh_NanjingBldgA (dark glass tower + protruding vertical red/gold neon sign)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 9.0), (6.8, 11.2, 18.0), UV_BLDG_A)
    add_box(bm, uv, (3.85, -1.5, 8.2), (1.1, 0.55, 8.4), UV_NEON_RED)
    add_box(bm, uv, (3.6, 3.0, 3.8), (0.7, 3.8, 0.45), UV_CYAN)
    objs.append(finalize_mesh("Sh_NanjingBldgA", bm, emissive_mat))

    # 8. Sh_NanjingBldgB (indigo glass tower + cyan/magenta neon fins)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 10.5), (6.4, 10.4, 21.0), UV_BLDG_B)
    add_box(bm, uv, (3.65, 1.2, 9.5), (0.95, 0.5, 7.6), UV_PEARL_PINK)
    add_box(bm, uv, (3.5, -2.8, 4.2), (0.7, 3.2, 0.5), UV_GOLD)
    objs.append(finalize_mesh("Sh_NanjingBldgB", bm, emissive_mat))

    # 9. Sh_NeonGantry (high duck obstacle clearing under 1.28m)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (-0.88, 0, 1.05), (0.14, 0.14, 2.1), UV_DARK)
    add_box(bm, uv, (0.88, 0, 1.05), (0.14, 0.14, 2.1), UV_DARK)
    add_box(bm, uv, (0, 0, 1.66), (1.94, 0.36, 0.62), UV_PEARL_PINK)
    add_box(bm, uv, (0, 0, 1.36), (1.98, 0.40, 0.14), UV_CYAN)
    objs.append(finalize_mesh("Sh_NeonGantry", bm, emissive_mat))

    # 10. Sh_SightseeingTram (iconic red/gold Nanjing Road mini-tram, moving obstacle!)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 1.18), (1.64, 3.3, 2.02), UV_TRAM)
    add_box(bm, uv, (0, 0, 2.26), (1.42, 2.9, 0.18), UV_GOLD)
    # Bright headlights facing -Y (glTF +Z toward approaching skater)
    add_box(bm, uv, (-0.52, -1.67, 0.62), (0.28, 0.10, 0.24), UV_GOLD)
    add_box(bm, uv, (0.52, -1.67, 0.62), (0.28, 0.10, 0.24), UV_GOLD)
    for wy in (-1.0, 1.0):
        for wx in (-0.78, 0.78):
            add_box(bm, uv, (wx, wy, 0.28), (0.18, 0.54, 0.54), UV_DARK)
    objs.append(finalize_mesh("Sh_SightseeingTram", bm, emissive_mat))

    # 11. Sh_EScooter (low hop obstacle)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 0.12), (0.42, 0.96, 0.16), UV_DARK)
    add_box(bm, uv, (0, -0.22, 0.44), (0.44, 0.44, 0.40), UV_SCOOTER)
    add_box(bm, uv, (0, 0.36, 0.42), (0.14, 0.14, 0.56), UV_DARK)
    add_box(bm, uv, (0, 0.36, 0.68), (0.52, 0.10, 0.10), UV_SCOOTER)
    objs.append(finalize_mesh("Sh_EScooter", bm, mat))

    # 12. Sh_StreetFoodCart (full lane blocker)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 0.92), (1.68, 2.2, 1.56), UV_CART)
    add_box(bm, uv, (0, 0, 2.28), (1.82, 2.4, 0.32), UV_NEON_RED)
    add_box(bm, uv, (-0.74, -1.0, 1.58), (0.12, 0.12, 1.15), UV_DARK)
    add_box(bm, uv, (0.74, -1.0, 1.58), (0.12, 0.12, 1.15), UV_DARK)
    add_box(bm, uv, (-0.74, 1.0, 1.58), (0.12, 0.12, 1.15), UV_DARK)
    add_box(bm, uv, (0.74, 1.0, 1.58), (0.12, 0.12, 1.15), UV_DARK)
    objs.append(finalize_mesh("Sh_StreetFoodCart", bm, emissive_mat))

    # 13. Sh_PlazaKicker (marble + neon-trimmed launch ramp climbing toward +Y Blender -> -Z glTF)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    hw, hl, h = 0.92, 1.72, 0.96
    v0 = bm.verts.new((-hw, -hl, 0.0))
    v1 = bm.verts.new((hw, -hl, 0.0))
    v2 = bm.verts.new((hw, hl, 0.0))
    v3 = bm.verts.new((-hw, hl, 0.0))
    v4 = bm.verts.new((-hw, hl, h))
    v5 = bm.verts.new((hw, hl, h))
    f_top = bm.faces.new((v0, v1, v5, v4))
    for loop, c in zip(f_top.loops, [
        (UV_KICKER[0], UV_KICKER[1]),
        (UV_KICKER[2], UV_KICKER[1]),
        (UV_KICKER[2], UV_KICKER[3]),
        (UV_KICKER[0], UV_KICKER[3]),
    ]):
        loop[uv].uv = c
    f_back = bm.faces.new((v2, v3, v4, v5))
    set_face_uv_rect(bm, uv, set(f_back.verts), UV_CYAN)
    for tri in ((v0, v4, v3), (v1, v2, v5)):
        f = bm.faces.new(tri)
        for loop in f.loops:
            loop[uv].uv = (0.5 * (UV_PEARL_PINK[0] + UV_PEARL_PINK[2]), 0.5 * (UV_PEARL_PINK[1] + UV_PEARL_PINK[3]))
    objs.append(finalize_mesh("Sh_PlazaKicker", bm, emissive_mat))

    # 14. Sh_FinishArch (grand neon Nanjing Road finish gate)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (-4.35, 0, 3.3), (0.72, 0.72, 6.6), UV_DARK)
    add_box(bm, uv, (4.35, 0, 3.3), (0.72, 0.72, 6.6), UV_DARK)
    add_box(bm, uv, (0, 0, 6.0), (9.6, 0.76, 1.38), UV_FINISH)
    objs.append(finalize_mesh("Sh_FinishArch", bm, emissive_mat))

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
        out = os.path.join(RENDER_DIR, f"_tmp_sh_{name}.png")
        bc.point_camera(cam, loc, target)
        scene.render.filepath = out
        bpy.ops.render.render(write_still=True)
        tmp.append(out)

    by_name = {o.name: o for o in objs}
    # Tile 1: Pudong Supertall Trio side by side!
    by_name["Sh_OrientalPearl"].location = (-20.0, 0.0, 0.0)
    by_name["Sh_BottleOpener"].location = (0.0, 4.0, 0.0)
    by_name["Sh_TwistyTower"].location = (20.0, 2.0, 0.0)
    shot("pudong_trio", [by_name["Sh_OrientalPearl"], by_name["Sh_BottleOpener"], by_name["Sh_TwistyTower"]], (0.0, -118.0, 38.0), (0.0, 2.0, 35.0))

    # Tile 2: Bridge pylon + barge
    by_name["Sh_RiverBarge"].location = (0.0, -10.0, 0.0)
    shot("bridge", [by_name["Sh_BridgePylon"], by_name["Sh_RiverBarge"]], (14.0, -28.0, 12.0), (0.0, -2.0, 10.0))

    # Tile 3: Sightseeing Tram + E-Scooter + Food Cart + Kicker
    by_name["Sh_EScooter"].location = (-2.6, -2.5, 0.0)
    by_name["Sh_StreetFoodCart"].location = (2.8, 0.5, 0.0)
    by_name["Sh_PlazaKicker"].location = (0.0, -4.5, 0.0)
    shot("nanjing_props", [by_name["Sh_SightseeingTram"], by_name["Sh_EScooter"], by_name["Sh_StreetFoodCart"], by_name["Sh_PlazaKicker"]], (8.5, -10.5, 4.5), (0.0, -1.0, 1.1))

    # Tile 4: Nanjing Road neon buildings + gantry
    by_name["Sh_NanjingBldgA"].location = (-6.5, 0.0, 0.0)
    by_name["Sh_NanjingBldgB"].location = (6.5, 0.0, 0.0)
    by_name["Sh_NanjingBldgB"].rotation_euler = Euler((0, 0, math.pi), "XYZ")
    shot("nanjing_street", [by_name["Sh_NanjingBldgA"], by_name["Sh_NanjingBldgB"], by_name["Sh_NeonGantry"]], (0.0, -22.0, 7.5), (0.0, 0.0, 7.0))

    for o in objs:
        o.location = (0, 0, 0)
        o.rotation_euler = (0, 0, 0)

    bc.make_contact_sheet(tmp, cols=2, rows=2, out_path=SHEET_PATH)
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
    img = build_shanghai_atlas()
    mat = make_atlas_mat("ShanghaiAtlas_PS1", img, emissive_strength=0.0)
    emissive_mat = make_atlas_mat("ShanghaiEmissive_PS1", img, emissive_strength=0.72)
    objs = build_all_landmarks(mat, emissive_mat)

    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
    print(f"[shanghai] Built {len(objs)} meshes ({total_tris} tris total)")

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
