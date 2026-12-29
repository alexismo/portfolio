"""
Build Level 1 Montréal (Avenue du Parc NW -> SE) PS1 landmark pack:
  - public/game/landmarks_montreal.glb  (< 220 KB, single 256x256 packed atlas)
  - character-3d/renders/montreal_assets.png (verification contact sheet)

Run headless:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python character-3d/scripts/build_level_montreal.py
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
OUT_GLB = os.path.join(OUT_GAME_DIR, "landmarks_montreal.glb")
SHEET_PATH = os.path.join(RENDER_DIR, "montreal_assets.png")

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
    bsdf.inputs["Roughness"].default_value = 0.92
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.06
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if emissive_color is not None and emissive_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emissive_color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emissive_strength
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_montreal_atlas():
    """256x256 packed atlas (top-down numpy; Blender V = 1 - y/256)."""
    W, H = 256, 256
    buf = np.zeros((H, W, 3), dtype=np.float32)
    rng = np.random.default_rng(101)

    def fill_noise(y0, y1, x0, x1, base, amp=0.04):
        n = rng.uniform(-amp, amp, size=(y1 - y0, x1 - x0, 1)).astype(np.float32)
        buf[y0:y1, x0:x1] = np.clip(np.array(base, dtype=np.float32) + n, 0.0, 1.0)

    # Row 0 (y 0..64, Blender V 0.75..1.0):
    # [0,0] Red brick triplex w/ warm windows
    fill_noise(0, 64, 0, 64, (0.58, 0.25, 0.19), 0.04)
    for y in range(4, 64, 8):
        buf[y : y + 1, 0:64] *= 0.80
    for wy in (12, 30, 48):
        for wx in (10, 28, 46):
            lit = rng.random() > 0.35
            buf[wy : wy + 11, wx : wx + 9] = (0.98, 0.82, 0.50) if lit else (0.16, 0.18, 0.23)

    # [0,1] Ochre/grey stone triplex w/ warm windows
    fill_noise(0, 64, 64, 128, (0.64, 0.58, 0.49), 0.04)
    for wy in (12, 30, 48):
        for wx in (74, 92, 110):
            lit = rng.random() > 0.45
            buf[wy : wy + 11, wx : wx + 9] = (0.98, 0.84, 0.56) if lit else (0.15, 0.19, 0.24)

    # [0,2] Safety orange + white construction stripes
    buf[0:64, 128:192] = (0.96, 0.40, 0.09)
    for y in range(0, 64):
        for x in range(128, 192):
            if ((x - 128) + y) % 24 < 9:
                buf[y, x] = (0.95, 0.95, 0.96)

    # [0,3] Pure safety orange cone (top) & white reflective stripe (mid)
    buf[0:64, 192:256] = (0.97, 0.38, 0.07)
    buf[22:34, 192:256] = (0.96, 0.96, 0.98)

    # Row 1 (y 64..128, Blender V 0.50..0.75):
    # [1,0] STM white bus w/ green & blue stripe
    buf[64:128, 0:64] = (0.92, 0.93, 0.95)
    buf[82:96, 0:64] = (0.14, 0.22, 0.30)  # windows
    buf[100:106, 0:64] = (0.04, 0.62, 0.84)  # STM blue
    buf[106:112, 0:64] = (0.52, 0.78, 0.26)  # STM green

    # [1,1] Wrought iron black / dark steel
    fill_noise(64, 128, 64, 128, (0.13, 0.14, 0.17), 0.02)

    # [1,2] Mile End bagel shop warm awning (red/cream stripes)
    for x in range(128, 192):
        stripe = ((x - 128) // 8) % 2 == 0
        buf[64:102, x] = (0.76, 0.18, 0.16) if stripe else (0.97, 0.93, 0.84)
    buf[102:128, 128:192] = (0.98, 0.82, 0.45)  # warm glowing window below

    # [1,3] BIXI red/black + concrete
    buf[64:96, 192:256] = (0.78, 0.14, 0.16)
    buf[96:128, 192:256] = (0.18, 0.19, 0.22)

    # Row 2 (y 128..192, Blender V 0.25..0.50):
    # [2,0] Mount Royal golden-green foliage
    fill_noise(128, 192, 0, 64, (0.28, 0.46, 0.22), 0.06)

    # [2,1] Tree bark / dark wood
    fill_noise(128, 192, 64, 128, (0.28, 0.20, 0.14), 0.04)

    # [2,2] Plywood construction ramp (warm tan + white arrow)
    fill_noise(128, 192, 128, 192, (0.76, 0.58, 0.36), 0.04)
    buf[136:146, 154:166] = (0.96, 0.96, 0.97)
    buf[146:182, 157:163] = (0.96, 0.96, 0.97)

    # [2,3] Concrete / sidewalk / cornice stone
    fill_noise(128, 192, 192, 256, (0.58, 0.57, 0.55), 0.03)

    # Row 3 (y 192..256, Blender V 0.0..0.25):
    # [3,0] Downtown skyline glass w/ golden dusk lit floors
    fill_noise(192, 256, 0, 64, (0.18, 0.22, 0.30), 0.03)
    for y in range(198, 252, 6):
        if rng.random() > 0.28:
            buf[y : y + 2, 4:60] = (0.95, 0.78, 0.52)

    # [3,1] Warm Mount Royal Cross emissive white
    buf[192:256, 64:128] = (1.0, 0.98, 0.92)

    # [3,2] Place des Arts finish banner (bold dark/white chevron)
    buf[192:256, 128:192] = (0.10, 0.11, 0.14)
    for x in range(128, 192, 16):
        buf[204:244, x : x + 8] = (0.97, 0.97, 0.98)

    # [3,3] Glass / teal bus shelter
    fill_noise(192, 256, 192, 256, (0.36, 0.56, 0.68), 0.03)

    return create_packed_img("montreal_atlas", buf)


def uv_cell(row, col, pad=0.01):
    """Map atlas (row 0=top..3=bot, col 0..3) -> Blender (u0, v0, u1, v1)."""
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
                # Map V strictly along world Z (vertical) and U horizontally so stripes/floors stay level!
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


def build_stm_bus_texture():
    """Dedicated 256x256 PS1 texture for STM Nova Bus LFS Hybrid (40-205)."""
    W, H = 256, 256
    buf = np.zeros((H, W, 3), dtype=np.float32)

    WHITE = np.array((0.94, 0.95, 0.96), dtype=np.float32)
    GREY_SKIRT = np.array((0.52, 0.54, 0.58), dtype=np.float32)
    STM_BLUE = np.array((0.00, 0.49, 0.78), dtype=np.float32)
    STM_YELLOW = np.array((0.95, 0.84, 0.11), dtype=np.float32)
    STM_GREEN = np.array((0.06, 0.59, 0.33), dtype=np.float32)
    GLASS = np.array((0.15, 0.20, 0.25), dtype=np.float32)
    GLASS_HI = np.array((0.30, 0.38, 0.46), dtype=np.float32)
    BLACK = np.array((0.07, 0.08, 0.10), dtype=np.float32)
    AMBER = np.array((0.98, 0.66, 0.16), dtype=np.float32)
    RED = np.array((0.86, 0.16, 0.14), dtype=np.float32)
    SILVER = np.array((0.72, 0.75, 0.79), dtype=np.float32)

    # Tiny 3x5 pixel bitmap glyphs for crisp PS1 bus markings
    GLYPHS = {
        "0": ["111", "101", "101", "101", "111"],
        "2": ["111", "001", "111", "100", "111"],
        "4": ["101", "101", "111", "001", "001"],
        "5": ["111", "100", "111", "001", "111"],
        "7": ["111", "001", "010", "010", "010"],
        "9": ["111", "101", "111", "001", "111"],
        "-": ["000", "000", "111", "000", "000"],
        " ": ["000", "000", "000", "000", "000"],
        "A": ["010", "101", "111", "101", "101"],
        "B": ["110", "101", "110", "101", "110"],
        "D": ["110", "101", "101", "101", "110"],
        "E": ["111", "100", "110", "100", "111"],
        "H": ["101", "101", "111", "101", "101"],
        "I": ["111", "010", "010", "010", "111"],
        "M": ["10001", "11011", "10101", "10001", "10001"],
        "N": ["101", "111", "111", "111", "101"],
        "R": ["110", "101", "110", "101", "101"],
        "S": ["111", "100", "111", "001", "111"],
        "T": ["111", "010", "010", "010", "010"],
        "U": ["101", "101", "101", "101", "111"],
        "V": ["101", "101", "101", "101", "010"],
        "Y": ["101", "101", "010", "010", "010"],
    }

    def draw_text(text, x0, y0, color, scale=1, gap=1):
        cx = x0
        for ch in text:
            g = GLYPHS.get(ch.upper(), GLYPHS[" "])
            gw = len(g[0])
            for ry, row in enumerate(g):
                for rx, bit in enumerate(row):
                    if bit == "1":
                        y1, y2 = max(0, y0 + ry * scale), min(H, y0 + (ry + 1) * scale)
                        x1, x2 = max(0, cx + rx * scale), min(W, cx + (rx + 1) * scale)
                        buf[y1:y2, x1:x2] = color
            cx += (gw + gap) * scale

    def seg_dist(px, py, x0, y0, x1, y1):
        vx, vy = x1 - x0, y1 - y0
        l2 = vx * vx + vy * vy
        t = np.clip(((px - x0) * vx + (py - y0) * vy) / l2, 0.0, 1.0)
        return np.hypot(px - (x0 + t * vx), py - (y0 + t * vy))

    # --- TOP HALF (y: 0..128, x: 0..256): SIDE ELEVATION (front x=0 -> rear x=255) ---
    buf[0:104, 0:256] = WHITE
    buf[104:128, 0:256] = GREY_SKIRT
    buf[102:105, 0:256] = BLACK * 1.4  # rub rail trim
    buf[120:128, 0:256] = GREY_SKIRT * 0.85

    # Diagonal STM blue front band sweeping behind driver window to lower bumper
    yy, xx = np.mgrid[0:128, 0:256]
    diag_blue = (xx < 96 - yy * 0.72) & (yy < 104)
    buf[0:128, 0:256][diag_blue] = STM_BLUE
    buf[0:24, 0:82] = STM_BLUE  # upper header behind cab

    # Window band (driver cab + 4 wide bay windows + rear door)
    win_boxes = [
        (4, 30, 26, 74),    # driver cab
        (46, 30, 86, 86),   # bay 1
        (90, 30, 130, 86),  # bay 2
        (134, 30, 174, 86), # rear door bay
        (178, 30, 232, 86), # rear bay (partially covered by chevron)
    ]
    for x0, y0, x1, y1 in win_boxes:
        buf[y0 - 2 : y1 + 2, x0 - 2 : x1 + 2] = BLACK
        buf[y0:y1, x0:x1] = GLASS
        # subtle top sky reflection band
        buf[y0 : y0 + 10, x0:x1] = GLASS_HI
        # vertical mullions
        mid = (x0 + x1) // 2
        buf[y0:y1, mid - 1 : mid + 1] = BLACK

    # Iconic overlapping rounded STM chevrons on rear half (blue + yellow -> green overlap!)
    d_blue = np.minimum(
        seg_dist(xx, yy, 146, 62, 198, 22),
        seg_dist(xx, yy, 146, 62, 198, 102),
    )
    d_yellow = np.minimum(
        seg_dist(xx, yy, 184, 62, 236, 22),
        seg_dist(xx, yy, 184, 62, 236, 102),
    )
    mask_blue = (d_blue <= 19.0) & (yy >= 4) & (yy < 103)
    mask_yellow = (d_yellow <= 19.0) & (yy >= 4) & (yy < 103)
    mask_green = mask_blue & mask_yellow
    buf[0:128, 0:256][mask_blue & ~mask_green] = STM_BLUE
    buf[0:128, 0:256][mask_yellow & ~mask_green] = STM_YELLOW
    buf[0:128, 0:256][mask_green] = STM_GREEN

    # Crisp roof upper-band labels & side markers
    draw_text("40-205", 10, 10, WHITE, scale=1, gap=1)
    draw_text("HYBRIDE", 50, 10, WHITE, scale=1, gap=1)
    draw_text("STM", 112, 10, STM_BLUE, scale=2, gap=1)
    # 3 small black upper-rear roof vents & lower engine louver slats
    for vx in (224, 233, 242):
        buf[6:12, vx : vx + 6] = BLACK
    for ly in range(44, 88, 5):
        buf[ly : ly + 2, 240:251] = BLACK * 1.8
    # Amber side marker dots
    for mx in (6, 128, 248):
        buf[96:100, mx : mx + 4] = AMBER

    # Vertical panel seam lines on skirt
    for sx in (42, 88, 132, 176, 222):
        buf[105:126, sx : sx + 1] = BLACK * 1.6

    # --- BOTTOM-LEFT (y: 128..256, x: 0..128): FRONT ELEVATION ---
    buf[128:256, 0:128] = WHITE
    buf[128:150, 0:128] = STM_BLUE  # upper brow
    # 3 orange roof clearance lights
    for cx in (46, 62, 78):
        buf[131:135, cx : cx + 5] = AMBER
    # Black LED destination box ("97 Avenue-du")
    buf[142:162, 10:118] = BLACK
    draw_text("97 AVE", 18, 146, AMBER, scale=2, gap=2)
    # Wide tinted windshield + wipers
    buf[164:208, 8:120] = BLACK
    buf[167:205, 11:117] = GLASS
    buf[167:179, 11:117] = GLASS_HI
    buf[167:205, 62:66] = BLACK
    # Diagonal black wiper blades
    for k in range(28):
        buf[203 - k, 28 + k : 30 + k] = BLACK
        buf[203 - k, 96 - k : 98 - k] = BLACK
    # Blue cheek panels + white lower center nose w/ 40-205
    buf[206:244, 0:128] = STM_BLUE
    # White trapezoid center panel
    fy, fx = np.mgrid[128:256, 0:128]
    center_white = (fy >= 208) & (fy <= 240) & (np.abs(fx - 64) <= 38 - (fy - 208) * 0.25)
    buf[128:256, 0:128][center_white] = WHITE
    draw_text("40-205", 41, 218, STM_BLUE, scale=2, gap=1)
    # Bright angled headlights
    buf[223:233, 10:28] = BLACK
    buf[225:231, 12:26] = (0.98, 0.98, 0.94)
    buf[223:233, 100:118] = BLACK
    buf[225:231, 102:116] = (0.98, 0.98, 0.94)
    # Chunky black front bumper
    buf[240:256, 0:128] = BLACK

    # --- BOTTOM-RIGHT UPPER (y: 128..192, x: 128..256): REAR ELEVATION ---
    buf[128:192, 128:256] = WHITE
    buf[128:138, 128:256] = STM_BLUE
    buf[174:184, 128:256] = GREY_SKIRT
    buf[184:192, 128:256] = BLACK
    buf[140:170, 128:142] = STM_BLUE
    buf[140:170, 242:256] = STM_YELLOW
    buf[144:162, 148:236] = BLACK * 1.4
    buf[146:160, 150:234] = GLASS
    for tx in (134, 244):
        buf[152:168, tx : tx + 6] = RED
        buf[146:152, tx : tx + 6] = AMBER

    # --- BOTTOM-RIGHT LOWER LEFT (y: 192..256, x: 128..192): ROOF ---
    buf[192:256, 128:192] = WHITE * 0.94
    buf[202:214, 138:182] = GREY_SKIRT * 1.15
    buf[224:246, 138:182] = GREY_SKIRT * 1.15
    for gx in range(142, 178, 4):
        buf[204:212, gx : gx + 2] = BLACK * 1.8

    # --- BOTTOM-RIGHT LOWER RIGHT (y: 192..256, x: 192..256): WHEEL ---
    buf[192:256, 192:256] = BLACK
    wy, wx = np.mgrid[192:256, 192:256]
    wr = np.hypot(wx - 224.0, wy - 224.0)
    buf[192:256, 192:256][(wr >= 11.0) & (wr <= 18.0)] = SILVER
    buf[192:256, 192:256][wr < 11.0] = GREY_SKIRT * 0.85
    buf[192:256, 192:256][wr < 4.5] = BLACK
    for i in range(8):
        a = (i / 8.0) * 2.0 * math.pi
        lx = int(round(224 + math.cos(a) * 14))
        ly = int(round(224 + math.sin(a) * 14))
        buf[ly - 1 : ly + 1, lx - 1 : lx + 1] = BLACK

    return create_packed_img("stm_bus_atlas", buf)


def build_stm_bus(bus_mat):
    """Sculpted low-poly Nova Bus LFS Hybrid matching reference 40-205."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")

    # UV sub-rects (Blender V = 1 - y/256)
    uv_side = (0.004, 0.504, 0.996, 0.996)     # top half (u=0 front -> u=1 rear)
    uv_front = (0.008, 0.008, 0.492, 0.492)    # bottom-left
    uv_rear = (0.508, 0.258, 0.992, 0.492)     # bottom-right upper
    uv_roof = (0.515, 0.015, 0.735, 0.235)     # bottom-right lower-left
    uv_wheel = (0.755, 0.005, 0.995, 0.245)    # bottom-right lower-right
    uv_black = (0.02, 0.02, 0.08, 0.04)        # front bumper black swatch
    uv_silver = (0.87, 0.12, 0.88, 0.13)       # silver rim swatch

    hw = 0.88   # width 1.76m
    yf = -2.35  # front (-Y Blender -> +Z Three.js facing incoming player)
    yr = 2.35   # rear
    zb = 0.24   # lower skirt bottom
    zt = 2.48   # roofline

    # Slightly sloped Nova Bus front brow/windshield profile
    b0 = bm.verts.new((-hw, yf, zb))
    b1 = bm.verts.new((hw, yf, zb))
    b2 = bm.verts.new((hw, yr, zb))
    b3 = bm.verts.new((-hw, yr, zb))
    t0 = bm.verts.new((-hw + 0.03, yf + 0.14, zt))
    t1 = bm.verts.new((hw - 0.03, yf + 0.14, zt))
    t2 = bm.verts.new((hw, yr, zt))
    t3 = bm.verts.new((-hw, yr, zt))

    def map_quad(verts, coords):
        f = bm.faces.new(verts)
        for loop, c in zip(f.loops, coords):
            loop[uv].uv = c
        return f

    # Front (-Y): u=0 left (-X), u=1 right (+X), v=bottom->top
    map_quad((b0, b1, t1, t0), [(uv_front[0], uv_front[1]), (uv_front[2], uv_front[1]), (uv_front[2], uv_front[3]), (uv_front[0], uv_front[3])])
    # Rear (+Y):
    map_quad((b2, b3, t3, t2), [(uv_rear[0], uv_rear[1]), (uv_rear[2], uv_rear[1]), (uv_rear[2], uv_rear[3]), (uv_rear[0], uv_rear[3])])
    # Right side (+X): front (b1/t1) -> u=0, rear (b2/t2) -> u=1
    map_quad((b1, b2, t2, t1), [(uv_side[0], uv_side[1]), (uv_side[2], uv_side[1]), (uv_side[2], uv_side[3]), (uv_side[0], uv_side[3])])
    # Left side (-X): front (b0/t0) -> u=0, rear (b3/t3) -> u=1
    map_quad((b3, b0, t0, t3), [(uv_side[2], uv_side[1]), (uv_side[0], uv_side[1]), (uv_side[0], uv_side[3]), (uv_side[2], uv_side[3])])
    # Roof (+Z) & bottom (-Z)
    map_quad((t0, t1, t2, t3), [(uv_roof[0], uv_roof[1]), (uv_roof[2], uv_roof[1]), (uv_roof[2], uv_roof[3]), (uv_roof[0], uv_roof[3])])
    map_quad((b3, b2, b1, b0), [(uv_black[0], uv_black[1]), (uv_black[2], uv_black[1]), (uv_black[2], uv_black[3]), (uv_black[0], uv_black[3])])

    # Roof hybrid pods (white HVAC + rear battery pack fairing) + tiny exhaust pipe
    add_box(bm, uv, (0.0, -0.78, 2.58), (1.16, 1.35, 0.22), uv_roof)
    add_box(bm, uv, (0.0, 0.92, 2.56), (1.42, 2.25, 0.18), uv_roof)
    add_box(bm, uv, (0.58, 2.26, 2.66), (0.10, 0.26, 0.10), uv_silver)

    # Chunky black front & rear bumpers
    add_box(bm, uv, (0.0, yf - 0.06, 0.34), (1.80, 0.18, 0.22), uv_black)
    add_box(bm, uv, (0.0, yr + 0.05, 0.34), (1.80, 0.14, 0.22), uv_black)

    # Side mirrors on front corners
    for sx in (-1.0, 1.0):
        add_box(bm, uv, (sx * 0.98, yf + 0.22, 1.92), (0.20, 0.05, 0.05), uv_black)
        add_box(bm, uv, (sx * 1.05, yf + 0.20, 1.78), (0.08, 0.12, 0.32), uv_black)

    # 4 octagonal cylindrical wheels with radial wheel-rim endcaps
    rot_w = Matrix.Rotation(math.pi / 2.0, 4, "Y")
    uc, vc = 0.5 * (uv_wheel[0] + uv_wheel[2]), 0.5 * (uv_wheel[1] + uv_wheel[3])
    ur, vr = 0.46 * (uv_wheel[2] - uv_wheel[0]), 0.46 * (uv_wheel[3] - uv_wheel[1])
    wheel_r = 0.36
    for wy in (-1.28, 1.18):
        for wx in (-0.82, 0.82):
            m = Matrix.Translation((wx, wy, wheel_r)) @ rot_w
            res = bmesh.ops.create_cone(
                bm, cap_ends=True, cap_tris=False, segments=8,
                radius1=wheel_r, radius2=wheel_r, depth=0.22, matrix=m,
            )
            wverts = set(res["verts"])
            for f in bm.faces:
                if all(v in wverts for v in f.verts):
                    if abs(f.normal.x) > 0.65:
                        for loop in f.loops:
                            dy = (loop.vert.co.y - wy) / wheel_r
                            dz = (loop.vert.co.z - wheel_r) / wheel_r
                            loop[uv].uv = (uc + dy * ur, vc + dz * vr)
                    else:
                        for loop in f.loops:
                            loop[uv].uv = (0.05, 0.03)

    return finalize_mesh("Mtl_StmBus", bm, bus_mat)


def build_all_landmarks(mat, emissive_mat, bus_mat):
    objs = []
    # UV cells
    UV_BRICK = uv_cell(0, 0)
    UV_STONE = uv_cell(0, 1)
    UV_STRIPE = uv_cell(0, 2)
    UV_CONE = uv_cell(0, 3)
    UV_BUS = uv_cell(1, 0)
    UV_IRON = uv_cell(1, 1)
    UV_AWNING = uv_cell(1, 2)
    UV_BIXI = uv_cell(1, 3)
    UV_LEAF = uv_cell(2, 0)
    UV_BARK = uv_cell(2, 1)
    UV_PLYWOOD = uv_cell(2, 2)
    UV_CONCRETE = uv_cell(2, 3)
    UV_SKYLINE = uv_cell(3, 0)
    UV_CROSS = uv_cell(3, 1)
    UV_FINISH = uv_cell(3, 2)
    UV_GLASS = uv_cell(3, 3)

    # 1. Mtl_TriplexA (red brick + cornice + exterior balcony)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 5.2), (6.4, 10.5, 10.4), UV_BRICK)
    add_box(bm, uv, (0, 0, 10.65), (6.8, 10.8, 0.55), UV_CONCRETE)
    add_box(bm, uv, (3.45, 0, 3.6), (0.7, 8.6, 0.2), UV_IRON)
    add_box(bm, uv, (3.45, 0, 6.8), (0.7, 8.6, 0.2), UV_IRON)
    objs.append(finalize_mesh("Mtl_TriplexA", bm, mat))

    # 2. Mtl_TriplexB (ochre stone + cornice)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 6.0), (6.2, 9.8, 12.0), UV_STONE)
    add_box(bm, uv, (0, 0, 12.25), (6.5, 10.1, 0.5), UV_IRON)
    add_box(bm, uv, (3.3, 0, 4.0), (0.65, 7.6, 0.2), UV_IRON)
    objs.append(finalize_mesh("Mtl_TriplexB", bm, mat))

    # 3. Mtl_SpiralStairs (iconic Montréal black wrought-iron spiral staircase)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 2.2), (0.14, 0.14, 4.4), UV_IRON)  # center pole
    for i in range(9):
        a = i * 0.52
        z = 0.25 + i * 0.42
        add_box(bm, uv, (math.cos(a) * 0.55, math.sin(a) * 0.55, z), (0.95, 0.28, 0.08), UV_IRON, (0, 0, a))
        add_box(bm, uv, (math.cos(a) * 0.96, math.sin(a) * 0.96, z + 0.45), (0.06, 0.06, 0.85), UV_IRON)
    add_box(bm, uv, (0, 0, 3.6), (1.8, 1.8, 0.14), UV_IRON)
    objs.append(finalize_mesh("Mtl_SpiralStairs", bm, mat))

    # 4. Mtl_BagelShop (Mile End storefront + warm striped awning)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 4.4), (6.0, 9.5, 8.8), UV_BRICK)
    add_box(bm, uv, (3.65, 0, 2.95), (1.6, 8.0, 0.45), UV_AWNING, (0, 0.35, 0))
    add_box(bm, uv, (3.1, 0, 1.35), (0.25, 7.6, 2.2), UV_AWNING)
    objs.append(finalize_mesh("Mtl_BagelShop", bm, mat))

    # 5. Mtl_ParkTree (faceted deciduous tree)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    res_t = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.28, radius2=0.18, depth=2.6, matrix=Matrix.Translation((0, 0, 1.3)))
    set_face_uv_rect(bm, uv, set(res_t["verts"]), UV_BARK)
    res_c1 = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.95, matrix=Matrix.Translation((0, 0, 3.85)))
    set_face_uv_rect(bm, uv, set(res_c1["verts"]), UV_LEAF)
    res_c2 = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.35, matrix=Matrix.Translation((0.9, 0.6, 4.55)))
    set_face_uv_rect(bm, uv, set(res_c2["verts"]), UV_LEAF)
    objs.append(finalize_mesh("Mtl_ParkTree", bm, mat))

    # 6. Mtl_MountRoyalRidge (wooded slope backdrop for Act 2 right side, fits cleanly inside 30m chunk)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    y_segs = 3
    ridge_len = 29.6
    seg_len = ridge_len / y_segs
    for si in range(y_segs):
        y_center = -ridge_len * 0.5 + (si + 0.5) * seg_len
        res_r = bmesh.ops.create_cube(
            bm,
            size=1.0,
            matrix=Matrix.Translation((0, y_center, 8.5)) @ Matrix.Diagonal((26.0, seg_len, 17.0, 1.0)),
        )
        for v in res_r["verts"]:
            if v.co.z > 8.0 and v.co.x > 0:
                v.co.z -= 7.5  # slopes down toward avenue (+X)
            elif v.co.z > 8.0:
                v.co.z += 5.5 + math.sin(v.co.y * 0.21) * 2.2
        set_face_uv_rect(bm, uv, set(res_r["verts"]), UV_LEAF)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.01)
    objs.append(finalize_mesh("Mtl_MountRoyalRidge", bm, mat))

    # 7. Mtl_MountRoyalCross (bright emissive white truss cross!)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 11.0), (1.35, 1.35, 22.0), UV_CROSS)
    add_box(bm, uv, (0, 0, 15.8), (10.5, 1.35, 1.35), UV_CROSS)
    objs.append(finalize_mesh("Mtl_MountRoyalCross", bm, emissive_mat))

    # 8. Mtl_BixiRack
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 0.12), (0.85, 3.8, 0.24), UV_BIXI)
    for dy in (-1.2, 0.0, 1.2):
        add_box(bm, uv, (0.0, dy, 0.65), (0.28, 0.14, 0.95), UV_BIXI)
        add_box(bm, uv, (-0.35, dy, 0.52), (0.55, 0.12, 0.55), UV_CONCRETE)
    objs.append(finalize_mesh("Mtl_BixiRack", bm, mat))

    # 9. Mtl_StmShelter
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 2.55), (1.9, 4.2, 0.18), UV_IRON)
    add_box(bm, uv, (-0.82, 0, 1.28), (0.12, 4.0, 2.55), UV_GLASS)
    for dy in (-1.9, 1.9):
        add_box(bm, uv, (0.82, dy, 1.28), (0.12, 0.12, 2.55), UV_IRON)
    objs.append(finalize_mesh("Mtl_StmShelter", bm, mat))

    # 10. Mtl_StmBus (sculpted Nova Bus LFS Hybrid 40-205 with dedicated 256x256 texture)
    objs.append(build_stm_bus(bus_mat))

    # 11. Mtl_OrangeCone (low obstacle)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 0.04), (0.48, 0.48, 0.08), UV_IRON)
    res_k = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.20, radius2=0.05, depth=0.62, matrix=Matrix.Translation((0, 0, 0.39)))
    set_face_uv_rect(bm, uv, set(res_k["verts"]), UV_CONE)
    objs.append(finalize_mesh("Mtl_OrangeCone", bm, mat))

    # 12. Mtl_Sawhorse (low orange/white striped barrier)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 0.48), (1.45, 0.14, 0.32), UV_STRIPE)
    add_box(bm, uv, (-0.56, 0, 0.30), (0.10, 0.42, 0.60), UV_IRON)
    add_box(bm, uv, (0.56, 0, 0.30), (0.10, 0.42, 0.60), UV_IRON)
    objs.append(finalize_mesh("Mtl_Sawhorse", bm, mat))

    # 13. Mtl_Scaffolding (high duck obstacle, clearance under 1.28m)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (0, 0, 1.66), (1.92, 0.85, 0.62), UV_PLYWOOD)
    add_box(bm, uv, (0, 0, 1.38), (1.95, 0.88, 0.14), UV_STRIPE)
    add_box(bm, uv, (-0.88, 0, 0.95), (0.12, 0.12, 1.9), UV_IRON)
    add_box(bm, uv, (0.88, 0, 0.95), (0.12, 0.12, 1.9), UV_IRON)
    objs.append(finalize_mesh("Mtl_Scaffolding", bm, mat))

    # 14. Mtl_RoadworkKicker (sloped plywood ramp climbing toward +Y Blender -> -Z glTF!)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    hw = 0.90
    hl = 1.70
    h = 0.94
    v0 = bm.verts.new((-hw, -hl, 0.0))
    v1 = bm.verts.new((hw, -hl, 0.0))
    v2 = bm.verts.new((hw, hl, 0.0))
    v3 = bm.verts.new((-hw, hl, 0.0))
    v4 = bm.verts.new((-hw, hl, h))
    v5 = bm.verts.new((hw, hl, h))
    f_top = bm.faces.new((v0, v1, v5, v4))
    for loop, c in zip(f_top.loops, [(UV_PLYWOOD[0], UV_PLYWOOD[1]), (UV_PLYWOOD[2], UV_PLYWOOD[1]), (UV_PLYWOOD[2], UV_PLYWOOD[3]), (UV_PLYWOOD[0], UV_PLYWOOD[3])]):
        loop[uv].uv = c
    f_back = bm.faces.new((v2, v3, v4, v5))
    set_face_uv_rect(bm, uv, set(f_back.verts), UV_STRIPE)
    for tri in ((v0, v4, v3), (v1, v2, v5)):
        f = bm.faces.new(tri)
        for loop in f.loops:
            loop[uv].uv = (0.5 * (UV_STRIPE[0] + UV_STRIPE[2]), 0.5 * (UV_STRIPE[1] + UV_STRIPE[3]))
    objs.append(finalize_mesh("Mtl_RoadworkKicker", bm, mat))

    # 15. Mtl_DowntownSkyline (distant SE vista: PVM + 1000 DLG + wider tower cluster)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    # Place Ville Marie cruciform tower
    add_box(bm, uv, (-6, 0, 22), (10, 4.5, 44), UV_SKYLINE)
    add_box(bm, uv, (-6, 0, 21.9), (4.5, 10, 43.8), UV_SKYLINE)
    add_box(bm, uv, (-6, 0, 45.2), (1.2, 1.2, 3.0), UV_CROSS)
    # 1000 De La Gauchetière sloped crown
    add_box(bm, uv, (8, -2, 24), (11, 9.5, 48), UV_SKYLINE)
    add_box(bm, uv, (8, -2, 50.5), (7.5, 7.5, 6.0), UV_SKYLINE, (0.35, 0, 0))
    # Surrounding downtown towers
    add_box(bm, uv, (-20, 4, 16), (9, 8, 32), UV_SKYLINE)
    add_box(bm, uv, (-32, 8, 13), (8.5, 8, 26), UV_SKYLINE)
    add_box(bm, uv, (-44, 6, 10), (9.5, 8, 20), UV_SKYLINE)
    add_box(bm, uv, (22, 3, 18), (9.5, 9, 36), UV_SKYLINE)
    add_box(bm, uv, (35, 7, 14), (8.5, 8, 28), UV_SKYLINE)
    add_box(bm, uv, (0, 8, 13), (8, 7, 26), UV_SKYLINE)
    objs.append(finalize_mesh("Mtl_DowntownSkyline", bm, mat))

    # 16. Mtl_FinishArch (Place des Arts gantry)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    add_box(bm, uv, (-4.3, 0, 3.1), (0.68, 0.68, 6.2), UV_IRON)
    add_box(bm, uv, (4.3, 0, 3.1), (0.68, 0.68, 6.2), UV_IRON)
    add_box(bm, uv, (0, 0, 5.7), (9.4, 0.72, 1.25), UV_FINISH)
    objs.append(finalize_mesh("Mtl_FinishArch", bm, mat))

    # 17. Mtl_BixiRider (animated BIXI bicycle + cyclist facing +Y Blender -> -Z glTF)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    UV_STONE = uv_cell(2, 3)
    # Front & rear wheels
    for wy in (-0.56, 0.56):
        rw = bmesh.ops.create_cone(
            bm, cap_ends=True, segments=8, radius1=0.33, radius2=0.33, depth=0.09,
            matrix=Matrix.Translation((0, wy, 0.33)) @ Euler((0, math.pi * 0.5, 0), "XYZ").to_matrix().to_4x4()
        )
        set_face_uv_rect(bm, uv, set(rw["verts"]), UV_IRON)
    # Classic BIXI silver/red frame, handlebars, front basket
    add_box(bm, uv, (0, 0.0, 0.54), (0.11, 1.05, 0.14), UV_STONE)
    add_box(bm, uv, (0, -0.18, 0.78), (0.11, 0.11, 0.44), UV_BIXI, (0.2, 0, 0))
    add_box(bm, uv, (0, 0.42, 0.80), (0.10, 0.10, 0.52), UV_STONE, (-0.18, 0, 0))
    add_box(bm, uv, (0, 0.40, 1.04), (0.58, 0.08, 0.08), UV_IRON)
    add_box(bm, uv, (0, 0.62, 0.84), (0.34, 0.24, 0.24), UV_BIXI)  # red front basket
    # Seated cyclist (hips, legs, torso leaned forward, arms, head, helmet)
    add_box(bm, uv, (-0.14, -0.06, 0.68), (0.16, 0.16, 0.52), UV_IRON, (0.28, 0, 0))
    add_box(bm, uv, (0.14, 0.04, 0.56), (0.16, 0.16, 0.48), UV_IRON, (-0.15, 0, 0))
    add_box(bm, uv, (0, -0.06, 1.18), (0.40, 0.28, 0.52), UV_BRICK, (0.28, 0, 0))
    add_box(bm, uv, (-0.23, 0.18, 1.14), (0.12, 0.44, 0.12), UV_BRICK, (-0.42, 0, 0))
    add_box(bm, uv, (0.23, 0.18, 1.14), (0.12, 0.44, 0.12), UV_BRICK, (-0.42, 0, 0))
    add_box(bm, uv, (0, 0.08, 1.56), (0.24, 0.24, 0.26), UV_STONE)
    # Bright helmet
    rh = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.17, matrix=Matrix.Translation((0, 0.08, 1.69)))
    set_face_uv_rect(bm, uv, set(rh["verts"]), UV_BIXI)
    objs.append(finalize_mesh("Mtl_BixiRider", bm, mat))

    # 18. Mtl_BackSkyline (deep twilight horizon towers + Jacques Cartier Bridge arch)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    back_towers = [
        (-58, 0, 14, 14, 10, 28),
        (-42, 4, 22, 12, 10, 44),
        (-24, 6, 18, 13, 10, 36),
        (-10, 8, 28, 12, 10, 56),
        (6, 7, 24, 13, 10, 48),
        (22, 6, 30, 11, 10, 60),
        (38, 4, 20, 13, 10, 40),
        (54, 2, 16, 14, 10, 32),
    ]
    for (tx, ty, tz, sx, sy, sz) in back_towers:
        add_box(bm, uv, (tx, ty, tz), (sx, sy, sz), UV_SKYLINE)
    # Iconic Jacques Cartier Bridge cantilevered steel arch spanning behind east downtown
    add_box(bm, uv, (-26, -6, 11.5), (56.0, 1.8, 1.6), UV_IRON)
    for i in range(9):
        t = i / 8.0
        px = -52.0 + t * 52.0
        arch_h = 8.5 + math.sin(t * math.pi) * 16.0
        add_box(bm, uv, (px, -6, 11.5 + arch_h * 0.5), (1.1, 1.1, arch_h), UV_IRON)
        if i % 2 == 0:
            add_box(bm, uv, (px, -6.9, 12.6), (0.9, 0.5, 0.9), UV_CROSS)
    # Arched top chord segments
    for i in range(8):
        t0, t1 = i / 8.0, (i + 1) / 8.0
        x0, x1 = -52.0 + t0 * 52.0, -52.0 + t1 * 52.0
        z0 = 20.0 + math.sin(t0 * math.pi) * 16.0
        z1 = 20.0 + math.sin(t1 * math.pi) * 16.0
        ang = math.atan2(z1 - z0, x1 - x0)
        add_box(bm, uv, (0.5 * (x0 + x1), -6, 0.5 * (z0 + z1)), (math.hypot(x1 - x0, z1 - z0) + 0.5, 1.2, 1.2), UV_IRON, (0, -ang, 0))
    objs.append(finalize_mesh("Mtl_BackSkyline", bm, mat))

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
        out = os.path.join(RENDER_DIR, f"_tmp_mtl_{name}.png")
        bc.point_camera(cam, loc, target)
        scene.render.filepath = out
        bpy.ops.render.render(write_still=True)
        tmp.append(out)

    by_name = {o.name: o for o in objs}
    # Layout temporary display positions without altering export origin
    by_name["Mtl_SpiralStairs"].location = (3.8, -1.5, 0)
    by_name["Mtl_BagelShop"].location = (0, 11.5, 0)
    shot("mileend", [by_name["Mtl_TriplexA"], by_name["Mtl_SpiralStairs"], by_name["Mtl_BagelShop"]], (16.0, -14.0, 9.0), (0.5, 4.0, 4.5))

    by_name["Mtl_MountRoyalCross"].location = (-4.0, 0, 14.0)
    by_name["Mtl_ParkTree"].location = (10.0, -10.0, 0)
    shot("mountroyal", [by_name["Mtl_MountRoyalRidge"], by_name["Mtl_MountRoyalCross"], by_name["Mtl_ParkTree"]], (42.0, -28.0, 18.0), (0.0, 0.0, 14.0))

    by_name["Mtl_OrangeCone"].location = (-2.6, -2.5, 0)
    by_name["Mtl_Sawhorse"].location = (0.0, -2.5, 0)
    by_name["Mtl_RoadworkKicker"].location = (2.8, -2.0, 0)
    shot("roadwork", [by_name["Mtl_StmBus"], by_name["Mtl_OrangeCone"], by_name["Mtl_Sawhorse"], by_name["Mtl_RoadworkKicker"]], (7.5, -8.5, 4.2), (0.2, -1.0, 1.0))

    shot("skyline", [by_name["Mtl_DowntownSkyline"]], (0.0, -68.0, 22.0), (0.0, 0.0, 22.0))

    # Dedicated 2-angle STM bus verification sheet (front 3/4 + side profile)
    bus_obj = by_name["Mtl_StmBus"]
    hide_all()
    bus_obj.hide_render = False
    bus_obj.location = (0, 0, 0)
    bus_tmp = []
    p_bf = os.path.join(RENDER_DIR, "_tmp_stm_front.png")
    bc.point_camera(cam, (3.6, -5.8, 2.15), (0.0, -0.35, 1.28))
    scene.render.filepath = p_bf
    bpy.ops.render.render(write_still=True)
    bus_tmp.append(p_bf)
    p_bs = os.path.join(RENDER_DIR, "_tmp_stm_side.png")
    bc.point_camera(cam, (6.8, 0.0, 1.55), (0.0, 0.0, 1.32))
    scene.render.filepath = p_bs
    bpy.ops.render.render(write_still=True)
    bus_tmp.append(p_bs)
    bus_sheet = os.path.join(RENDER_DIR, "stm_bus_verify.png")
    bc.make_contact_sheet(bus_tmp, cols=2, rows=1, out_path=bus_sheet)
    print(f"[render] Saved {bus_sheet}")
    for p in bus_tmp:
        try:
            os.remove(p)
        except OSError:
            pass

    # Reset locations
    for o in objs:
        o.location = (0, 0, 0)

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
    img = build_montreal_atlas()
    bus_img = build_stm_bus_texture()
    mat = make_atlas_mat("MontrealAtlas_PS1", img)
    emissive_mat = make_atlas_mat("MontrealCross_Emissive", img, emissive_color=(1.0, 0.96, 0.88), emissive_strength=1.8)
    bus_mat = make_atlas_mat("MontrealStmBus_PS1", bus_img)
    objs = build_all_landmarks(mat, emissive_mat, bus_mat)

    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
    print(f"[montreal] Built {len(objs)} meshes ({total_tris} tris total)")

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
