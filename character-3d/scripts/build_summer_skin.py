"""
Headless Blender pipeline for the Alexis Morin "Summer" PS1 3D skin.

Builds:
  - Unified sculpted low-poly Summer mesh sharing the exact 22-bone armature
    from build_character.py so all 13 animations and props work seamlessly:
      * Baseball cap (cream/beige dome + curved suede-brown brim)
      * Tortoiseshell Wayfarer sunglasses with tinted lenses & temple arms
      * White pocket t-shirt (short sleeves + bare forearms)
      * Khaki chino shorts + bare lower legs & ankles
      * Low-top black athletic sneakers
  - Non-overlapping semantic UV atlas (512x512 -> 256x256 supersampled bake)
  - Saves character-3d/alexis_ps1_summer.blend
  - Exports skin-only GLB (mesh + skeleton + WebP texture, no animations)
    to character-3d/export/alexis_ps1_summer.glb and public/character/alexis_ps1_summer.glb
  - Renders turnaround_summer.png inspection sheet
  - Renders matching 192x192 skin thumbnail chips:
      * src/images/character/skin-winter.png
      * src/images/character/skin-summer.png
"""

import math
import os
import shutil
import sys
import numpy as np
import bpy
import bmesh
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import build_character as bc

BASE_DIR = bc.BASE_DIR
SUMMER_REF_PATH = os.path.join(BASE_DIR, "reference", "turnaround-4up-summer.png")
SUMMER_BLEND_PATH = os.path.join(BASE_DIR, "alexis_ps1_summer.blend")
WINTER_BLEND_PATH = bc.BLEND_PATH
SUMMER_GLB_PATH = os.path.join(bc.EXPORT_DIR, "alexis_ps1_summer.glb")
PUBLIC_SUMMER_GLB_PATH = os.path.abspath(
    os.path.join(BASE_DIR, "..", "public", "character", "alexis_ps1_summer.glb")
)
SUMMER_ALBEDO_512 = os.path.join(bc.TEX_DIR, "alexis_ps1_summer_albedo_512.png")
SUMMER_ALBEDO_256 = os.path.join(bc.TEX_DIR, "alexis_ps1_summer_albedo.png")
SUMMER_UV_LAYOUT = os.path.join(bc.RENDER_DIR, "uv_layout_summer.png")
SUMMER_TURNAROUND = os.path.join(bc.RENDER_DIR, "turnaround_summer.png")

CHIP_DIR = os.path.abspath(os.path.join(BASE_DIR, "..", "src", "images", "character"))
os.makedirs(CHIP_DIR, exist_ok=True)
os.makedirs(os.path.dirname(PUBLIC_SUMMER_GLB_PATH), exist_ok=True)
WINTER_CHIP_PATH = os.path.join(CHIP_DIR, "skin-winter.png")
SUMMER_CHIP_PATH = os.path.join(CHIP_DIR, "skin-summer.png")

# Scale matched identically to Winter (1.80m / 954px)
SCALE_M_PER_PX = 1.80 / 954.0

# Measured from 2000x1125 turnaround-4up-summer.png (alpha > 128)
SUMMER_VIEWS = {
    "front": {"cx": 282.0, "x0": 50, "x1": 515, "max_y": 1045.0},
    "back": {"cx": 778.0, "x0": 545, "x1": 1012, "max_y": 1045.0},
    "left": {"cx": 1282.0, "x0": 1165, "x1": 1378, "max_y": 1046.0},
    "right": {"cx": 1716.0, "x0": 1622, "x1": 1835, "max_y": 1046.0},
}

HEAD_Z_OFFSET = -0.028
# Every facial landmark in turnaround-4up-summer.png sits +0.032m higher than Winter's
SUMMER_HEAD_PHOTO_SHIFT = 0.032

# Non-overlapping semantic UV atlas boxes
UV_HEAD = (0.02, 0.56, 0.44, 0.98)
UV_CAP_CROWN = (0.46, 0.78, 0.72, 0.98)
UV_CAP_BRIM = (0.46, 0.64, 0.60, 0.76)
UV_SUNGLASSES = (0.62, 0.64, 0.72, 0.76)
UV_NECK = (0.02, 0.49, 0.14, 0.54)
UV_TORSO_F = (0.74, 0.64, 0.85, 0.98)
UV_TORSO_B = (0.87, 0.64, 0.98, 0.98)
UV_PELVIS_F = (0.74, 0.52, 0.85, 0.62)
UV_PELVIS_B = (0.87, 0.52, 0.98, 0.62)
UV_ARM_L = (0.02, 0.28, 0.23, 0.47)
UV_ARM_R = (0.25, 0.28, 0.46, 0.47)
UV_HAND_L = (0.48, 0.29, 0.59, 0.48)
UV_HAND_R = (0.61, 0.29, 0.72, 0.48)
UV_LEG_L = (0.02, 0.02, 0.23, 0.26)
UV_LEG_R = (0.25, 0.02, 0.46, 0.26)
UV_BOOT_L = (0.48, 0.02, 0.72, 0.26)
UV_BOOT_R = (0.74, 0.02, 0.98, 0.26)


def add_closed_box(mb, center, size, part, uv_rect, rot_euler=(0.0, 0.0, 0.0)):
    """Add an outward-wound 6-face rectangular prism mapped cleanly to uv_rect."""
    cx, cy, cz = center
    hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    rot = Euler(rot_euler, "XYZ").to_matrix()
    local_corners = [
        Vector((-hx, -hy, -hz)),  # 0
        Vector((hx, -hy, -hz)),   # 1
        Vector((hx, hy, -hz)),    # 2
        Vector((-hx, hy, -hz)),   # 3
        Vector((-hx, -hy, hz)),   # 4
        Vector((hx, -hy, hz)),    # 5
        Vector((hx, hy, hz)),     # 6
        Vector((-hx, hy, hz)),    # 7
    ]
    vids = [mb.add_vert(Vector((cx, cy, cz)) + (rot @ c), part) for c in local_corners]
    u0, v0, u1, v1 = uv_rect
    quad_uv = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
    faces = [
        (0, 1, 5, 4),  # front (-Y)
        (2, 3, 7, 6),  # back (+Y)
        (3, 0, 4, 7),  # right (-X)
        (1, 2, 6, 5),  # left (+X)
        (4, 5, 6, 7),  # top (+Z)
        (3, 2, 1, 0),  # bottom (-Z)
    ]
    for f in faces:
        mb.add_face([vids[i] for i in f], part, quad_uv)


def add_cap_brim(mb, uv_box):
    """Flatter, squarer low-poly Ciele 5-panel camper visor (tan with crisp white edge binding)."""
    u0, v0, u1, v1 = uv_box
    # Sub-regions inside UV_CAP_BRIM:
    #   top half = tan top + white perimeter binding encoded in (tu, tv)
    #   bottom half = slightly darker tan underside + white perimeter binding
    top_uv = (u0, v0 + (v1 - v0) * 0.52, u1, v1)
    bot_uv = (u0, v0, u1, v0 + (v1 - v0) * 0.48)

    n_u = 10  # across width (-X to +X)
    n_v = 4   # back-to-front (head attachment to visor tip)
    thickness = 0.0075

    top_grid = []
    bot_grid = []
    for iv in range(n_v + 1):
        tv = iv / n_v  # 0 = attached at forehead, 1 = front tip
        t_row = []
        b_row = []
        for iu in range(n_u + 1):
            tu = (iu / n_u) * 2.0 - 1.0  # -1..+1
            # Squarer camper-cap visor outline (gentle rounded front corners via tu^4)
            half_w = 0.095 * (1.0 - 0.12 * (tv ** 2.0))
            x = tu * half_w
            y_base = -0.094 + 0.036 * (tu * tu)
            # Flatter front edge (tu^4 stays wide/flat across center, rounds at outer corners)
            y_tip = -0.204 + 0.044 * (abs(tu) ** 3.2)
            y = y_base + (y_tip - y_base) * tv
            # Gentle upward tilt at center + arched sides (reveals visor underside & clear forehead strip)
            z_photo = 1.718 - 0.020 * (tu * tu) + 0.004 * tv
            z_top = z_photo + HEAD_Z_OFFSET + thickness * 0.5
            z_bot = z_photo + HEAD_Z_OFFSET - thickness * 0.5
            t_row.append(mb.add_vert((x, y, z_top), "cap_brim"))
            b_row.append(mb.add_vert((x, y, z_bot), "cap_brim"))
        top_grid.append(t_row)
        bot_grid.append(b_row)

    def interp_uv(box, s, t):
        bu0, bv0, bu1, bv1 = box
        return (bu0 + (bu1 - bu0) * s, bv0 + (bv1 - bv0) * t)

    # Top & bottom faces mapped continuously in (s=iu/n_u, t=iv/n_v)
    for iv in range(n_v):
        tv0, tv1 = iv / n_v, (iv + 1) / n_v
        for iu in range(n_u):
            tu0, tu1 = iu / n_u, (iu + 1) / n_u
            mb.add_face(
                (top_grid[iv][iu], top_grid[iv][iu + 1], top_grid[iv + 1][iu + 1], top_grid[iv + 1][iu]),
                "cap_brim",
                (
                    interp_uv(top_uv, tu0, tv0),
                    interp_uv(top_uv, tu1, tv0),
                    interp_uv(top_uv, tu1, tv1),
                    interp_uv(top_uv, tu0, tv1),
                ),
            )
            mb.add_face(
                (bot_grid[iv][iu], bot_grid[iv + 1][iu], bot_grid[iv + 1][iu + 1], bot_grid[iv][iu + 1]),
                "cap_brim",
                (
                    interp_uv(bot_uv, tu0, tv0),
                    interp_uv(bot_uv, tu0, tv1),
                    interp_uv(bot_uv, tu1, tv1),
                    interp_uv(bot_uv, tu1, tv0),
                ),
            )

    # Rim faces mapped straight onto the crisp white binding edge (s=0.01..0.03)
    rim_uv = (
        interp_uv(top_uv, 0.01, 0.96),
        interp_uv(top_uv, 0.03, 0.96),
        interp_uv(top_uv, 0.03, 0.99),
        interp_uv(top_uv, 0.01, 0.99),
    )
    for iu in range(n_u):
        mb.add_face((top_grid[n_v][iu], top_grid[n_v][iu + 1], bot_grid[n_v][iu + 1], bot_grid[n_v][iu]), "cap_brim", rim_uv)
        mb.add_face((top_grid[0][iu + 1], top_grid[0][iu], bot_grid[0][iu], bot_grid[0][iu + 1]), "cap_brim", rim_uv)
    for iv in range(n_v):
        mb.add_face((top_grid[iv + 1][n_u], top_grid[iv][n_u], bot_grid[iv][n_u], bot_grid[iv + 1][n_u]), "cap_brim", rim_uv)
        mb.add_face((top_grid[iv][0], top_grid[iv + 1][0], bot_grid[iv + 1][0], bot_grid[iv][0]), "cap_brim", rim_uv)


def add_sunglasses(mb, uv_box):
    """Distinct 3D low-poly rounded-square sunglasses: matte dark upper frame, amber lower rim, dark-brown lenses."""
    u0, v0, u1, v1 = uv_box
    mid_v = v0 + (v1 - v0) * 0.50
    frame_uv = (u0, mid_v + 0.004, u1, v1)   # Two-tone: dark matte top (62%) -> warm amber/tortoise bottom (38%)
    dark_frame_uv = (u0, mid_v + (v1 - mid_v) * 0.58, u1, v1)  # Matte dark top region for bridge/temples
    lens_uv = (u0, v0, u1, mid_v - 0.004)    # Bottom half of island = warm dark-brown lens + glint

    z_eye = 1.660 + HEAD_Z_OFFSET
    y_front = -0.123

    # Left (+X) and right (-X) lenses + wrap frames angled slightly to hug face curve
    for side in (-1.0, 1.0):
        cx = 0.038 * side
        yaw = -0.19 * side  # wrap gently back toward temples
        # Outer two-tone rounded-square frame block (raised over eyes right at brow line)
        add_closed_box(
            mb,
            center=(cx, y_front, z_eye),
            size=(0.062, 0.010, 0.043),
            part="sunglasses",
            uv_rect=frame_uv,
            rot_euler=(0.05, 0.0, yaw),
        )
        # Slightly proud front tinted lens face (separate quad in lens_uv for crisp PS1 contrast)
        rot = Euler((0.05, 0.0, yaw), "XYZ").to_matrix()
        lhx, lhz = 0.0245, 0.0155
        ly = -0.0058
        corners = [
            Vector((-lhx, ly, -lhz)),
            Vector((lhx, ly, -lhz * 0.92)),
            Vector((lhx * 1.06, ly, lhz)),
            Vector((-lhx * 1.06, ly, lhz)),
        ]
        if side < 0:
            corners = [
                Vector((-lhx, ly, -lhz * 0.92)),
                Vector((lhx, ly, -lhz)),
                Vector((lhx * 1.06, ly, lhz)),
                Vector((-lhx * 1.06, ly, lhz)),
            ]
        vids = [mb.add_vert(Vector((cx, y_front, z_eye)) + (rot @ c), "sunglasses") for c in corners]
        mb.add_face(
            vids,
            "sunglasses",
            ((lens_uv[0], lens_uv[1]), (lens_uv[2], lens_uv[1]), (lens_uv[2], lens_uv[3]), (lens_uv[0], lens_uv[3])),
        )
        # Upper corner lug & slim straight matte dark temple arm resting cleanly above ear
        add_closed_box(
            mb,
            center=(0.072 * side, y_front + 0.011, z_eye + 0.010),
            size=(0.018, 0.013, 0.009),
            part="sunglasses",
            uv_rect=dark_frame_uv,
            rot_euler=(0.0, 0.0, -0.35 * side),
        )
        add_closed_box(
            mb,
            center=(0.088 * side, -0.044, z_eye + 0.005),
            size=(0.006, 0.130, 0.0075),
            part="sunglasses",
            uv_rect=dark_frame_uv,
            rot_euler=(-0.06, 0.0, -0.13 * side),
        )

    # Center nose bridge (matte dark)
    add_closed_box(
        mb,
        center=(0.0, y_front - 0.004, z_eye + 0.010),
        size=(0.022, 0.010, 0.0075),
        part="sunglasses",
        uv_rect=dark_frame_uv,
    )


def build_summer_mesh():
    mb = bc.MeshBuilder()

    # ------------------------------------------------------------------
    # 1. HEAD (same sculpted anatomy as Winter; upper hair tucked under cap)
    # ------------------------------------------------------------------
    def head_deform(theta, x, y, z):
        zp = z - HEAD_Z_OFFSET
        front_fac = max(0.0, -math.cos(theta))
        side_fac = abs(math.sin(theta))
        abs_sin = abs(math.sin(theta))

        # Sculpted nose
        if 1.592 <= zp <= 1.678 and front_fac > 0.45:
            nose_tip = math.exp(-((zp - 1.622) / 0.019) ** 2)
            nose_bridge = math.exp(-((zp - 1.652) / 0.022) ** 2) * 0.55
            nose_theta = math.exp(-((abs_sin) / 0.24) ** 2) * (front_fac ** 1.2)
            y -= 0.032 * max(nose_tip, nose_bridge) * nose_theta
            if 1.608 <= zp <= 1.635 and 0.14 <= abs_sin <= 0.34:
                y -= 0.006 * math.exp(-((zp - 1.620) / 0.012) ** 2)

        # Cheekbones & smile fullness
        if 1.595 <= zp <= 1.648 and front_fac > 0.2:
            cheek_z = math.exp(-((zp - 1.618) / 0.024) ** 2)
            cheek_t = math.exp(-((abs_sin - 0.58) / 0.22) ** 2)
            y -= 0.010 * cheek_z * cheek_t * front_fac
            x += math.copysign(0.007 * cheek_z * cheek_t, x)

        if 1.568 <= zp <= 1.608 and front_fac > 0.3:
            mouth_z = math.exp(-((zp - 1.586) / 0.018) ** 2)
            mouth_t = math.exp(-((abs_sin) / 0.46) ** 2) * front_fac
            y -= 0.012 * mouth_z * mouth_t

        # Chin dip + chin + jaw taper
        if 1.554 <= zp <= 1.576 and front_fac > 0.4:
            dip_z = math.exp(-((zp - 1.564) / 0.009) ** 2)
            dip_t = math.exp(-((abs_sin) / 0.34) ** 2) * front_fac
            y += 0.006 * dip_z * dip_t

        if zp < 1.595:
            chin_z = max(0.0, 1.0 - abs(zp - 1.544) / 0.036)
            chin_f = (front_fac ** 2.0) * math.exp(-((abs_sin) / 0.45) ** 2)
            y -= 0.017 * chin_z * chin_f
            jaw_t = max(0.0, min(1.0, (zp - 1.522) / 0.073))
            x *= 0.86 + 0.14 * jaw_t

        # Ears (slightly lower/clear of cap brim & sunglasses temples)
        if 1.622 <= zp <= 1.682 and side_fac > 0.86:
            ear_z = math.exp(-((zp - 1.650) / 0.022) ** 2)
            x += math.copysign(0.017 * ear_z, x)
            y += 0.010 * ear_z

        return x, y, 0.0

    head_specs_raw = [
        (1.528, 0.000, -0.028, 0.048, 0.062),
        (1.552, 0.000, -0.028, 0.062, 0.076),
        (1.584, 0.000, -0.024, 0.076, 0.088),
        (1.618, 0.000, -0.018, 0.085, 0.096),
        (1.652, 0.000, -0.013, 0.089, 0.102),
        (1.686, 0.000, -0.010, 0.090, 0.103),
        # Keep forehead at full width beneath raised/tilted Ciele cap
        (1.716, 0.000, -0.010, 0.091, 0.103),
        # Tucked neatly inside cap crown above exposed forehead
        (1.736, 0.000, -0.012, 0.086, 0.098),
        (1.762, 0.000, -0.014, 0.074, 0.084),
        (1.784, 0.000, -0.014, 0.050, 0.058),
    ]
    head_specs = [(z + HEAD_Z_OFFSET, cx, cy, rx, ry) for (z, cx, cy, rx, ry) in head_specs_raw]
    head_rings = [bc.ellipse_ring(cx, cy, z, rx, ry, n=16, deform_fn=head_deform) for (z, cx, cy, rx, ry) in head_specs]
    head_vs = [0.00, 0.11, 0.24, 0.37, 0.50, 0.62, 0.74, 0.85, 0.94, 1.00]
    bc.add_cyl_tube_outward(mb, head_rings, "head", UV_HEAD, cap_bottom=True, cap_top=True, v_coords=head_vs)

    # ------------------------------------------------------------------
    # 2. CIELE 5-PANEL RUNNING CAP CROWN + CAMPER BRIM + BACK STRAP
    # ------------------------------------------------------------------
    def cap_deform(theta, x, y, z):
        zp = z - HEAD_Z_OFFSET
        back_fac = max(0.0, math.cos(theta))
        front_fac = max(0.0, -math.cos(theta))
        # Tilt cap gently back: lift front rim for clear forehead strip, dip rear snug over back of head
        rim_falloff = max(0.0, 1.0 - (zp - 1.704) / 0.08)
        dz = (0.012 * front_fac - 0.014 * back_fac) * rim_falloff
        # Slightly boxier/flatter front panel for authentic Ciele 5-panel silhouette
        if front_fac > 0.35 and 1.704 <= zp <= 1.796:
            y -= 0.004 * front_fac
        return x, y, dz

    cap_specs_raw = [
        (1.704, 0.000, -0.006, 0.097, 0.109),  # Cap band rim
        (1.734, 0.000, -0.005, 0.099, 0.112),  # Lower crown (top of white trim band)
        (1.766, 0.000, -0.004, 0.096, 0.109),  # Mid crown (front white panel top)
        (1.796, 0.000, -0.003, 0.084, 0.096),  # Boxier 5-panel upper shoulder
        (1.820, 0.000, -0.002, 0.056, 0.064),  # Top panel
        (1.832, 0.000, -0.002, 0.022, 0.026),  # Flat top panel center
    ]
    cap_specs = [(z + HEAD_Z_OFFSET, cx, cy, rx, ry) for (z, cx, cy, rx, ry) in cap_specs_raw]
    cap_rings = [bc.ellipse_ring(cx, cy, z, rx, ry, n=16, deform_fn=cap_deform) for (z, cx, cy, rx, ry) in cap_specs]
    bc.add_cyl_tube_outward(mb, cap_rings, "cap_crown", UV_CAP_CROWN, cap_bottom=True, cap_top=True)

    add_cap_brim(mb, UV_CAP_BRIM)

    # Small rear buckle / webbing strap bump on back of Ciele cap
    add_closed_box(
        mb,
        center=(0.0, 0.103, 1.694 + HEAD_Z_OFFSET),
        size=(0.072, 0.012, 0.014),
        part="cap_strap",
        uv_rect=(UV_SUNGLASSES[0], UV_SUNGLASSES[1] + 0.002, UV_SUNGLASSES[0] + 0.02, UV_SUNGLASSES[1] + 0.02),
    )

    # ------------------------------------------------------------------
    # 3. TORTOISESHELL WAYFARER SUNGLASSES
    # ------------------------------------------------------------------
    add_sunglasses(mb, UV_SUNGLASSES)

    # ------------------------------------------------------------------
    # 4. NECK
    # ------------------------------------------------------------------
    neck_specs = [
        (1.455, 0.000, 0.008, 0.066, 0.070),
        (1.494, 0.000, -0.004, 0.061, 0.065),
        (1.530, 0.000, -0.014, 0.057, 0.061),
    ]
    neck_rings = [bc.ellipse_ring(cx, cy, z, rx, ry, n=10) for (z, cx, cy, rx, ry) in neck_specs]
    bc.add_cyl_tube_outward(mb, neck_rings, "neck", UV_NECK, cap_bottom=False, cap_top=False)

    # ------------------------------------------------------------------
    # 5. WHITE POCKET T-SHIRT TORSO (slightly trimmer than knit sweater)
    # ------------------------------------------------------------------
    def torso_deform(theta, x, y, z):
        dz = 0.0
        if math.cos(theta) > 0 and 1.10 < z < 1.38:
            y += 0.010 * math.cos(theta)
        if math.cos(theta) < 0 and 1.12 < z < 1.34:
            y -= 0.009 * (-math.cos(theta))
        if 1.36 <= z <= 1.43 and abs(math.sin(theta)) > 0.7:
            x *= 1.04
        if z >= 1.460 and math.cos(theta) > 0.0:
            dz += 0.018 * math.cos(theta)
        return x, y, dz

    torso_specs = [
        (0.854, 0.000, 0.010, 0.184, 0.120),  # Tee hem
        (0.925, 0.000, 0.008, 0.188, 0.126),  # Lower belly
        (1.015, 0.000, 0.008, 0.182, 0.128),  # Waist
        (1.105, 0.000, 0.010, 0.176, 0.130),  # Ribcage
        (1.195, 0.000, 0.012, 0.184, 0.132),  # Armpit base
        (1.292, 0.000, 0.014, 0.204, 0.130),  # Upper chest
        (1.402, 0.000, 0.016, 0.208, 0.114),  # Shoulders
        (1.472, 0.000, 0.014, 0.092, 0.088),  # Tee crewneck collar
    ]
    torso_rings = [bc.ellipse_ring(cx, cy, z, rx, ry, n=12, deform_fn=torso_deform) for (z, cx, cy, rx, ry) in torso_specs]
    bc.add_split_panel_tube(mb, torso_rings, "torso", UV_TORSO_F, UV_TORSO_B, cap_bottom=True, cap_top=True)

    # ------------------------------------------------------------------
    # 6. KHAKI SHORTS PELVIS (smooth flat-front aligned flush with shorts thighs)
    # ------------------------------------------------------------------
    def pelvis_deform(theta, x, y, z):
        front_fac = max(0.0, -math.cos(theta))
        if front_fac > 0.25:
            # Align front plane flush with leg_L/R shorts front (~y=-0.078..-0.084) so
            # there is neither a center V-cleft nor a horizontal overhang shelf at z=0.715
            target_y = -0.082
            if z < 0.74:
                target_y = -0.076
            elif z > 0.80:
                target_y = -0.092
            flat = math.exp(-((math.sin(theta)) / 0.75) ** 2)
            y = y * (1.0 - 0.65 * flat) + target_y * (0.65 * flat)
        return x, y, 0.0

    pelvis_specs = [
        (0.715, 0.000, 0.010, 0.176, 0.092),
        (0.765, 0.000, 0.010, 0.184, 0.100),
        (0.818, 0.000, 0.010, 0.186, 0.108),
        (0.870, 0.000, 0.010, 0.184, 0.114),
    ]
    pelvis_rings = [bc.ellipse_ring(cx, cy, z, rx, ry, n=12, deform_fn=pelvis_deform) for (z, cx, cy, rx, ry) in pelvis_specs]
    bc.add_split_panel_tube(mb, pelvis_rings, "pelvis", UV_PELVIS_F, UV_PELVIS_B, cap_bottom=True, cap_top=True)

    # ------------------------------------------------------------------
    # 7. SHORT-SLEEVE TEE + BARE TANNED ARMS (same arm centerline as Winter)
    # ------------------------------------------------------------------
    for side_sign, part, uv_box in [(1.0, "arm_L", UV_ARM_L), (-1.0, "arm_R", UV_ARM_R)]:
        arm_stations = [
            ((0.130 * side_sign, 0.014, 1.355), 0.062, 0.068),  # Socket
            ((0.190 * side_sign, 0.014, 1.350), 0.070, 0.074),  # Shoulder tee
            ((0.228 * side_sign, 0.013, 1.280), 0.068, 0.072),  # Mid tee sleeve
            ((0.246 * side_sign, 0.012, 1.236), 0.066, 0.069),  # Tee sleeve cuff outer (matches photo z=1.24)
            ((0.250 * side_sign, 0.012, 1.228), 0.050, 0.054),  # Crisp hem step to bare arm
            ((0.278 * side_sign, 0.012, 1.150), 0.049, 0.053),  # Bare upper arm
            ((0.305 * side_sign, 0.014, 1.075), 0.048, 0.052),  # Bare elbow
            ((0.330 * side_sign, 0.010, 1.015), 0.047, 0.050),  # Upper forearm
            ((0.362 * side_sign, 0.004, 0.945), 0.041, 0.044),  # Mid forearm
            ((0.386 * side_sign, 0.000, 0.892), 0.035, 0.038),  # Wrist
            ((0.394 * side_sign, -0.002, 0.868), 0.032, 0.034), # Wrist join
        ]
        arm_rings = []
        for idx, (c, rx, ry) in enumerate(arm_stations):
            if idx == 0:
                d = Vector(arm_stations[1][0]) - Vector(c)
            elif idx == len(arm_stations) - 1:
                d = Vector(c) - Vector(arm_stations[-2][0])
            else:
                d = Vector(arm_stations[idx + 1][0]) - Vector(arm_stations[idx - 1][0])
            ring = bc.oriented_ring(c, d, (0, -1, 0), rx, ry, n=8)
            if side_sign < 0:
                ring = list(reversed(ring))
            arm_rings.append(ring)
        bc.add_cyl_tube_outward(mb, arm_rings, part, uv_box, cap_bottom=True, cap_top=True)

    # ------------------------------------------------------------------
    # 8. HANDS (exact same size/position as Winter so props fit cleanly)
    # ------------------------------------------------------------------
    for side_sign, part, uv_box in [(1.0, "hand_L", UV_HAND_L), (-1.0, "hand_R", UV_HAND_R)]:
        u0, v0, u1, v1 = uv_box
        palm_stations = [
            ((0.394 * side_sign, -0.002, 0.872), 0.025, 0.040),
            ((0.405 * side_sign, -0.003, 0.826), 0.028, 0.056),
            ((0.415 * side_sign, -0.005, 0.774), 0.024, 0.054),
            ((0.411 * side_sign, -0.006, 0.722), 0.015, 0.036),
        ]
        palm_rings = [bc.ellipse_ring(c[0], c[1], c[2], rx, ry, n=6) for (c, rx, ry) in palm_stations]
        bc.add_cyl_tube_outward(mb, palm_rings, part, (u0, v0, u1, v0 + (v1 - v0) * 0.78), cap_bottom=True, cap_top=True)

        thumb_stations = [
            ((0.386 * side_sign, -0.032, 0.838), 0.020, 0.021),
            ((0.373 * side_sign, -0.056, 0.798), 0.017, 0.017),
            ((0.368 * side_sign, -0.064, 0.764), 0.012, 0.012),
        ]
        thumb_rings = [bc.ellipse_ring(c[0], c[1], c[2], rx, ry, n=5) for (c, rx, ry) in thumb_stations]
        bc.add_cyl_tube_outward(mb, thumb_rings, part, (u0, v0 + (v1 - v0) * 0.79, u1, v1), cap_bottom=True, cap_top=True)

    # ------------------------------------------------------------------
    # 9. KHAKI CHINO SHORTS THIGHS + BARE KNEES, CALVES & ANKLES
    #    (upper shorts tucked cleanly behind pelvis front — no center V-cleft!)
    # ------------------------------------------------------------------
    for side_sign, part, uv_box in [(1.0, "leg_L", UV_LEG_L), (-1.0, "leg_R", UV_LEG_R)]:
        leg_specs = [
            (0.088, 0.118 * side_sign, 0.016, 0.036, 0.044),  # Inside sneaker collar
            (0.145, 0.118 * side_sign, 0.014, 0.039, 0.048),  # Black ankle sock top (matches photo z=0.16)
            (0.220, 0.118 * side_sign, 0.014, 0.048, 0.058),  # Lower calf
            (0.305, 0.116 * side_sign, 0.020, 0.056, 0.066),  # Calf muscle
            (0.385, 0.115 * side_sign, 0.010, 0.050, 0.058),  # Below knee
            (0.440, 0.114 * side_sign, 0.004, 0.052, 0.060),  # Bare knee
            (0.510, 0.110 * side_sign, 0.004, 0.054, 0.062),  # Lower bare thigh
            (0.570, 0.105 * side_sign, 0.005, 0.055, 0.064),  # Just under shorts hem (matches photo z=0.58)
            (0.582, 0.105 * side_sign, 0.006, 0.074, 0.082),  # Crisp khaki shorts hem step
            (0.665, 0.104 * side_sign, 0.008, 0.079, 0.084),  # Mid shorts (aligned flush with pelvis front)
            (0.768, 0.102 * side_sign, 0.012, 0.076, 0.082),  # Tucked cleanly inside pelvis (no front poke-through)
        ]
        leg_rings = [bc.ellipse_ring(cx, cy, z, rx, ry, n=8) for (z, cx, cy, rx, ry) in leg_specs]
        bc.add_cyl_tube_outward(mb, leg_rings, part, uv_box, cap_bottom=True, cap_top=True)

    # ------------------------------------------------------------------
    # 10. LOW-TOP BLACK ATHLETIC SNEAKERS (flat sole at z=0.0, low collar at z=0.105)
    # ------------------------------------------------------------------
    for side_sign, part, uv_box in [(1.0, "boot_L", UV_BOOT_L), (-1.0, "boot_R", UV_BOOT_R)]:
        def shoe_deform(theta, x, y, z, s=side_sign):
            splay = math.radians(8.0) * s
            cx0 = 0.130 * s
            cy0 = -0.015
            dx = x - cx0
            dy = y - cy0
            rx = dx * math.cos(splay) - dy * math.sin(splay)
            ry = dx * math.sin(splay) + dy * math.cos(splay)
            return cx0 + rx, cy0 + ry, 0.0

        shoe_specs = [
            (0.000, 0.130 * side_sign, -0.032, 0.056, 0.140),  # Flat sole bottom
            (0.028, 0.130 * side_sign, -0.032, 0.058, 0.142),  # Athletic midsole edge
            (0.062, 0.128 * side_sign, -0.022, 0.054, 0.128),  # Low mesh upper
            (0.090, 0.122 * side_sign, 0.010, 0.048, 0.086),   # Tongue / instep
            (0.106, 0.119 * side_sign, 0.018, 0.045, 0.068),   # Low padded ankle collar
        ]
        shoe_rings = [bc.ellipse_ring(cx, cy, z, rx, ry, n=10, deform_fn=shoe_deform) for (z, cx, cy, rx, ry) in shoe_specs]
        bc.add_cyl_tube_outward(mb, shoe_rings, part, uv_box, cap_bottom=True, cap_top=True)

    # Build Blender mesh object
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    part_layer = bm.faces.layers.int.new("part_id")

    part_names = [
        "head", "cap_crown", "cap_brim", "cap_strap", "sunglasses", "neck", "torso", "pelvis",
        "arm_L", "arm_R", "hand_L", "hand_R",
        "leg_L", "leg_R", "boot_L", "boot_R",
    ]
    part_to_id = {name: i for i, name in enumerate(part_names)}

    bm_verts = [bm.verts.new(p) for p in mb.verts]
    bm.verts.ensure_lookup_table()

    for f_idx, f_part, f_uv in zip(mb.faces, mb.face_parts, mb.face_uvs):
        try:
            bf = bm.faces.new([bm_verts[i] for i in f_idx])
            bf[part_layer] = part_to_id[f_part]
            bf.smooth = f_part not in ("cap_brim", "cap_strap", "sunglasses")
            for loop, uv in zip(bf.loops, f_uv):
                loop[uv_layer].uv = uv
        except ValueError:
            pass

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # Split cap-bottom / pelvis seam edges so bottom-cap downward normals NEVER darken
    # the front center of the khaki shorts (prevents the front wedge/V shadow!)
    pelvis_id = part_to_id["pelvis"]
    split_edges = []
    for e in bm.edges:
        if len(e.link_faces) == 2:
            f0, f1 = e.link_faces[0], e.link_faces[1]
            if f0[part_layer] == pelvis_id and f1[part_layer] == pelvis_id:
                n0z = f0.normal.z
                n1z = f1.normal.z
                if (n0z < -0.65 and n1z > -0.35) or (n1z < -0.65 and n0z > -0.35):
                    split_edges.append(e)
    if split_edges:
        bmesh.ops.split_edges(bm, edges=split_edges)

    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method="BEAUTY", ngon_method="BEAUTY")
    bm.normal_update()

    mesh_data = bpy.data.meshes.new("Alexis_Summer_Mesh")
    bm.to_mesh(mesh_data)
    bm.free()

    obj = bpy.data.objects.new("Alexis_Summer_Mesh", mesh_data)
    bpy.context.collection.objects.link(obj)
    return obj, part_names


def bake_summer_texture(obj, part_names, ref_rgba, bake_size=512, out_size=256):
    img_h, img_w, _ = ref_rgba.shape
    fg_raw = ref_rgba[:, :, 3] > 0.50
    fg_mask = bc.erode_mask(fg_raw, iters=2)
    fg_soft = bc.erode_mask(fg_raw, iters=1)
    rgb = ref_rgba[:, :, :3].astype(np.float32)

    mesh = obj.data
    uv_layer = mesh.uv_layers["UVMap"].data
    part_attr = mesh.attributes["part_id"].data

    color_buf = np.zeros((bake_size, bake_size, 3), dtype=np.float32)
    valid_buf = np.zeros((bake_size, bake_size), dtype=bool)
    covered_buf = np.zeros((bake_size, bake_size), dtype=bool)
    island_buf = np.full((bake_size, bake_size), -1, dtype=np.int32)

    def sample_view(view_name, px, py, use_soft=False):
        ix = int(round(px))
        iy = int(round(py))
        vinfo = SUMMER_VIEWS[view_name]
        if ix < vinfo["x0"] or ix > vinfo["x1"] or iy < 0 or iy >= img_h:
            return None
        m = fg_soft if use_soft else fg_mask
        if not m[iy, ix]:
            return None
        return rgb[iy, ix]

    def sample_nearest_in_view(view_name, px, py, max_r=20):
        ix = int(round(px))
        iy = int(round(py))
        vinfo = SUMMER_VIEWS[view_name]
        x0 = max(vinfo["x0"], ix - max_r)
        x1 = min(vinfo["x1"], ix + max_r)
        y0 = max(0, iy - max_r)
        y1 = min(img_h - 1, iy + max_r)
        sub_m = fg_mask[y0 : y1 + 1, x0 : x1 + 1]
        if not sub_m.any():
            return None
        ys, xs = np.nonzero(sub_m)
        dists = (xs + x0 - px) ** 2 + (ys + y0 - py) ** 2
        best = int(np.argmin(dists))
        return rgb[y0 + ys[best], x0 + xs[best]]

    def project_point(part_name, pos, norm, uv_coord):
        x, y, z = float(pos[0]), float(pos[1]), float(pos[2])
        nx, ny, nz = float(norm[0]), float(norm[1]), float(norm[2])
        u, v = float(uv_coord[0]), float(uv_coord[1])
        WARM_SKIN = np.array([0.80, 0.62, 0.50], dtype=np.float32)

        # Clean procedural Ciele 5-panel camper visor: warm tan + stitching arcs + crisp white perimeter binding
        if part_name == "cap_brim":
            mid_v = UV_CAP_BRIM[1] + (UV_CAP_BRIM[3] - UV_CAP_BRIM[1]) * 0.50
            u0b, v0b, u1b, v1b = UV_CAP_BRIM
            lu = (u - u0b) / max(1e-5, u1b - u0b)
            if v >= mid_v:
                tv_lo = v0b + (v1b - v0b) * 0.52
                lv = (v - tv_lo) / max(1e-5, v1b - tv_lo)
                # White edge binding along front tip (lv > 0.87) and left/right sides (lu < 0.08 or lu > 0.92)
                if lv > 0.86 or lu < 0.08 or lu > 0.92:
                    return np.array([0.92, 0.92, 0.93], dtype=np.float32), True
                # Warm camel/tan cotton twill with subtle concentric stitch lines
                stitch = 0.0
                for sv in (0.28, 0.48, 0.68):
                    if abs(lv - sv) < 0.022:
                        stitch = -0.055
                grain = 0.018 * math.sin(lu * 95.0) * math.cos(lv * 65.0)
                return np.clip(np.array([0.65 + stitch + grain, 0.51 + stitch * 0.85 + grain, 0.35 + stitch * 0.7 + grain], dtype=np.float32), 0.0, 1.0), True
            else:
                bv_hi = v0b + (v1b - v0b) * 0.48
                lv = (v - v0b) / max(1e-5, bv_hi - v0b)
                if lv > 0.86 or lu < 0.08 or lu > 0.92:
                    return np.array([0.84, 0.84, 0.86], dtype=np.float32), True
                return np.array([0.44, 0.33, 0.22], dtype=np.float32), True

        # Black webbing strap / buckle on rear of Ciele cap
        if part_name == "cap_strap":
            return np.array([0.08, 0.08, 0.09], dtype=np.float32), True

        # Clean procedural two-tone frame (matte dark top -> warm amber/tortoise bottom) + warm dark-brown lenses
        if part_name == "sunglasses":
            mid_v = UV_SUNGLASSES[1] + (UV_SUNGLASSES[3] - UV_SUNGLASSES[1]) * 0.50
            if v >= mid_v:
                lt = (u - UV_SUNGLASSES[0]) / (UV_SUNGLASSES[2] - UV_SUNGLASSES[0])
                lv = (v - mid_v) / (UV_SUNGLASSES[3] - mid_v)
                dark_top = np.array([0.085, 0.075, 0.070], dtype=np.float32)
                if lv > 0.38:
                    # Matte dark charcoal-black upper brow/bridge/temples
                    return dark_top, True
                # Smooth fade from dark brow into warm amber/honey tortoiseshell lower rim
                amber = np.array([0.54, 0.31, 0.12], dtype=np.float32)
                speck = 0.5 + 0.5 * math.sin(lt * 20.0 + math.cos(lv * 18.0) * 1.8)
                lower_col = amber * (0.78 + 0.28 * speck)
                blend = max(0.0, min(1.0, (0.38 - lv) / 0.18))
                return np.clip(dark_top * (1.0 - blend) + lower_col * blend, 0.0, 1.0), True
            else:
                lu = (u - UV_SUNGLASSES[0]) / (UV_SUNGLASSES[2] - UV_SUNGLASSES[0])
                lv = (v - UV_SUNGLASSES[1]) / (mid_v - UV_SUNGLASSES[1])
                base = np.array([0.11, 0.068, 0.048], dtype=np.float32)
                # Subtle warm PS1 specular glint across dark-brown tinted lens
                diag = abs((lu * 0.9 + lv * 0.7) - 0.90)
                if diag < 0.08:
                    base = base + np.array([0.22, 0.23, 0.25], dtype=np.float32)
                elif abs((lu * 0.9 + lv * 0.7) - 0.72) < 0.035:
                    base = base + np.array([0.10, 0.11, 0.13], dtype=np.float32)
                return np.clip(base, 0.0, 1.0), True

        hair_col = None
        head_zp = None
        if part_name in ("head", "cap_crown"):
            zp = z - HEAD_Z_OFFSET
            head_zp = zp
            if part_name == "head":
                hair_grain = 0.028 * math.sin(x * 310.0 + z * 260.0) * math.cos(y * 280.0 - z * 190.0)
                side_t = max(0.0, min(1.0, (0.045 - y) / 0.065))
                back_hair = np.array([0.22, 0.15, 0.10], dtype=np.float32)
                side_hair = np.array([0.33, 0.23, 0.16], dtype=np.float32)
                hair_col = np.clip(back_hair * (1.0 - side_t) + side_hair * side_t + hair_grain, 0.0, 1.0)
                if zp > 1.678:
                    hair_col = hair_col * 0.85

            if part_name == "head" and zp < 1.565 and ny > 0.35:
                return WARM_SKIN * 0.94, True
            if part_name == "head" and ny < -0.15 and zp > 1.678:
                # Clean warm forehead skin above raised sunglasses (avoids baked brim shadow!)
                forehead = np.array([0.79, 0.60, 0.49], dtype=np.float32)
                if zp > 1.708:
                    # Subtle soft visor shadow right near the raised cap brim
                    shade = max(0.84, 1.0 - (zp - 1.708) * 3.8)
                    forehead = forehead * shade
                return forehead, True
            if part_name == "head":
                # Keep ears & face untouched; replace back/upper-side skull cap-bleed with short brown hair
                if (zp > 1.638 and y > 0.015) or (zp > 1.645 and ny > 0.20):
                    return hair_col, True
                if zp > 1.680 and ny >= -0.15:
                    return hair_col, True
                # Shift sampling height +0.032m so Summer chin/mouth/nose/eyes match Winter's 3D landmarks
                z = zp + SUMMER_HEAD_PHOTO_SHIFT
            else:
                z = zp
            if part_name == "cap_crown":
                # Procedural Ciele 5-panel running cap matching uploaded photos (tilted slightly back)
                WHITE = np.array([0.90, 0.90, 0.91], dtype=np.float32)
                WHITE_LOGO = np.array([0.77, 0.78, 0.80], dtype=np.float32)
                TAN = np.array([0.69, 0.56, 0.40], dtype=np.float32)
                BROWN = np.array([0.23, 0.14, 0.10], dtype=np.float32)
                BLACK = np.array([0.07, 0.07, 0.08], dtype=np.float32)

                # Align panel thresholds with the tilted cap crown
                z_eff = zp - 0.012 * max(0.0, -ny) + 0.012 * max(0.0, ny)

                # Subtle waffle-mesh dot modulation for tan/brown breathable panels
                waffle = 0.032 * math.sin(x * 240.0 + y * 240.0) * math.cos(z * 240.0 - x * 180.0)
                tan_col = np.clip(TAN + waffle, 0.0, 1.0)
                brown_col = np.clip(BROWN + waffle * 0.65, 0.0, 1.0)

                # Top crown panel & front-to-back center seam
                if z_eff >= 1.778:
                    if abs(x) <= 0.056:
                        if abs(x) < 0.003:
                            return tan_col * 0.88, True
                        return tan_col * (0.94 + 0.06 * max(0.0, nz)), True
                    if y < -0.055 and z_eff < 1.786:
                        return WHITE, True
                    return brown_col, True

                # White front panel (|x| <= 0.068, front facing y < -0.025)
                if y < -0.025 and abs(x) <= 0.068 and z_eff < 1.778:
                    if 1.734 <= z_eff <= 1.756 and -0.042 <= x <= 0.042:
                        gz = int(((z_eff - 1.734) / 0.022) * 5)
                        bmp = [
                            "11101011101000111",
                            "10000010001000100",
                            "10001011001000110",
                            "10001010001000100",
                            "11101011101110111",
                        ]
                        bx = int(((x + 0.042) / 0.084) * 17)
                        bz = 4 - max(0, min(4, gz))
                        if 0 <= bx < 17 and bmp[bz][bx] == "1":
                            return WHITE_LOGO, True
                    twill = 0.015 * math.sin(z * 320.0)
                    return np.clip(WHITE + twill, 0.0, 1.0), True

                # Rear center panel (tan mesh + small black woven "ciele" tag + black strap cutout)
                if y > 0.030 and abs(x) <= 0.054:
                    if 1.708 <= z_eff <= 1.736 and abs(x) <= 0.016:
                        if 1.719 <= z_eff <= 1.725 and abs(x) <= 0.011:
                            return WHITE * 0.92, True
                        return BLACK, True
                    if z_eff < 1.708 and abs(x) <= 0.034:
                        return np.array([0.11, 0.10, 0.10], dtype=np.float32), True
                    if abs(x) < 0.003:
                        return tan_col * 0.88, True
                    return tan_col, True

                # Left & right side panels: espresso brown mesh above crisp white lower trim band
                if z_eff <= 1.728:
                    return WHITE, True
                return brown_col, True

        if part_name in ("hand_L", "hand_R"):
            s = 1.0 if part_name == "hand_L" else -1.0
            cx_h, cy_h, cz_h = 0.402 * s, -0.004, 0.815
            x = cx_h + (x - cx_h) * 0.72
            y = cy_h + (y - cy_h) * 0.72
            z = cz_h + (z - cz_h) * 0.72

        # Summer photo's A-pose arms sit slightly closer to torso than Winter's
        if part_name in ("arm_L", "arm_R"):
            x = x * 0.91

        # Prevent dark shadow/rim bleed on horizontal garment hem undersides
        if part_name in ("arm_L", "arm_R") and 1.225 <= z <= 1.242 and nz < -0.45:
            return np.array([0.72, 0.73, 0.76], dtype=np.float32), True
        if part_name in ("leg_L", "leg_R") and 0.568 <= z <= 0.588 and nz < -0.45:
            return np.array([0.46, 0.40, 0.34], dtype=np.float32), True

        if part_name in ("boot_L", "boot_R") and z < 0.015 and nz < -0.5:
            return np.array([0.08, 0.08, 0.09], dtype=np.float32), True
        if part_name in ("boot_L", "boot_R") and z > 0.100 and nz > 0.5:
            return np.array([0.08, 0.08, 0.10], dtype=np.float32), True  # Black ankle sock opening

        # Keep sneaker side/upper cleanly athletic black + crisp off-white midsole (no white bg bleed)
        if part_name in ("boot_L", "boot_R"):
            if z < 0.028:
                # Subtle athletic off-white/grey midsole
                shade = 0.88 if ny > 0.2 else 1.0
                return np.array([0.62, 0.60, 0.57], dtype=np.float32) * shade, True
            if z >= 0.028:
                # Dark mesh upper with subtle specular bevel variation
                highlight = 0.05 * max(0.0, -ny) * (1.0 if 0.045 < z < 0.080 else 0.0)
                return np.array([0.09 + highlight, 0.09 + highlight, 0.11 + highlight], dtype=np.float32), True

        # Semantic view routing
        if part_name in ("torso", "pelvis", "arm_L", "arm_R", "hand_L", "hand_R"):
            allowed = ("front", "back")
            exp_p = 1.5
        elif part_name == "leg_L":
            allowed = ("front", "back", "left") if (nx > -0.25 and z < 0.66) else ("front", "back")
            exp_p = 2.0
        elif part_name == "leg_R":
            allowed = ("front", "back", "right") if (nx < 0.25 and z < 0.66) else ("front", "back")
            exp_p = 2.0
        elif part_name == "boot_L":
            allowed = ("front", "back", "left") if nx > -0.25 else ("front", "back")
            exp_p = 1.8
        elif part_name == "cap_crown":
            # Exclude front view on cap_crown so brown brim never leaks onto cream dome
            allowed = ("back", "left", "right")
            exp_p = 2.0
        else:
            allowed = ("front", "back", "left", "right")
            exp_p = 2.2

        def is_clean_neck_skin(col):
            # Reject bright white t-shirt pixels & dark hair/shadow pixels
            if min(col[0], col[1], col[2]) > 0.76:
                return False
            avg = (col[0] + col[1] + col[2]) / 3.0
            if col[0] < 0.52 or avg < 0.42:
                return False
            return True

        acc = np.zeros(3, dtype=np.float32)
        wsum = 0.0
        neck_t = max(0.0, min(1.0, (z - 1.455) / (1.530 - 1.455)))

        for vname in allowed:
            vinfo = SUMMER_VIEWS[vname]
            if part_name == "neck":
                z_use = (1.495 + neck_t * 0.030) if vname == "front" else (1.522 + neck_t * 0.030)
            else:
                z_use = z
            py = vinfo["max_y"] - z_use / SCALE_M_PER_PX
            if vname == "front":
                w_raw = max(0.0, -ny)
                px = vinfo["cx"] + x / SCALE_M_PER_PX
            elif vname == "back":
                w_raw = max(0.0, ny)
                px = vinfo["cx"] - x / SCALE_M_PER_PX
            elif vname == "left":
                w_raw = max(0.0, nx)
                px = vinfo["cx"] + y / SCALE_M_PER_PX
            else:
                w_raw = max(0.0, -nx)
                px = vinfo["cx"] - y / SCALE_M_PER_PX

            if w_raw <= 1e-4:
                continue
            c = sample_view(vname, px, py)
            if c is None:
                continue
            if part_name == "neck" and not is_clean_neck_skin(c):
                continue
            w = w_raw ** exp_p
            acc += c * w
            wsum += w

        if wsum > 1e-6:
            col = acc / wsum
            # Guard against any bright neutral white/beige cap pixels bleeding along the back/side hairline
            if part_name == "head" and head_zp is not None and head_zp > 1.625 and ny > -0.15:
                if col[2] > 0.40 and (col[0] - col[2]) < 0.22:
                    return hair_col, True
            # Soften harsh dark front crotch/fly shadows on khaki chino shorts so front reads clean & flat
            if part_name == "pelvis" and ny < -0.25:
                khaki_mid = np.array([0.60, 0.53, 0.45], dtype=np.float32)
                lum = float(0.299 * col[0] + 0.587 * col[1] + 0.114 * col[2])
                if z < 0.815 and abs(x) < 0.095:
                    zone = max(0.0, min(1.0, (0.815 - z) / 0.065)) * (1.0 - abs(x) / 0.095)
                    col = col * (1.0 - 0.82 * zone) + khaki_mid * (0.82 * zone)
                if abs(x) < 0.024 and lum < 0.52:
                    # Subtle tailored fly seam instead of dark crease
                    col = col * 0.25 + khaki_mid * 0.75
                elif lum < 0.46:
                    col = col * 0.30 + khaki_mid * 0.70
            elif part_name in ("leg_L", "leg_R") and z > 0.62 and ny < -0.25 and abs(x) < 0.105:
                khaki_mid = np.array([0.59, 0.52, 0.44], dtype=np.float32)
                lum = float(0.299 * col[0] + 0.587 * col[1] + 0.114 * col[2])
                if lum < 0.48:
                    col = col * 0.28 + khaki_mid * 0.72
            return col, True

        if part_name == "neck":
            return WARM_SKIN * (0.94 if ny > 0.2 else 1.0), True
        if part_name == "cap_crown":
            return np.array([0.82, 0.78, 0.72], dtype=np.float32), True

        best_v = max(allowed, key=lambda vn: {"front": -ny, "back": ny, "left": nx, "right": -nx}[vn])
        vinfo = SUMMER_VIEWS[best_v]
        py = vinfo["max_y"] - z / SCALE_M_PER_PX
        if best_v == "front":
            px = vinfo["cx"] + x / SCALE_M_PER_PX
        elif best_v == "back":
            px = vinfo["cx"] - x / SCALE_M_PER_PX
        elif best_v == "left":
            px = vinfo["cx"] + y / SCALE_M_PER_PX
        else:
            px = vinfo["cx"] - y / SCALE_M_PER_PX
        max_r = 28 if part_name in ("arm_L", "arm_R", "hand_L", "hand_R", "head") else 18
        c = sample_nearest_in_view(best_v, px, py, max_r=max_r)
        if c is not None:
            return c, True

        return None, False

    verts_co = np.array([v.co[:] for v in mesh.vertices], dtype=np.float32)
    verts_no = np.array([v.normal[:] for v in mesh.vertices], dtype=np.float32)
    uv_edges_for_overlay = []

    for poly in mesh.polygons:
        pid = int(part_attr[poly.index].value)
        pname = part_names[pid]
        li = poly.loop_indices
        if len(li) != 3:
            continue
        vids = [mesh.loops[k].vertex_index for k in li]
        uvs = [uv_layer[k].uv[:] for k in li]
        uv_edges_for_overlay.append(uvs)

        pts2d = [(u * (bake_size - 1), (1.0 - v) * (bake_size - 1)) for (u, v) in uvs]
        (x0, y0), (x1, y1), (x2, y2) = pts2d
        minx = max(0, int(math.floor(min(x0, x1, x2))))
        maxx = min(bake_size - 1, int(math.ceil(max(x0, x1, x2))))
        miny = max(0, int(math.floor(min(y0, y1, y2))))
        maxy = min(bake_size - 1, int(math.ceil(max(y0, y1, y2))))

        denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(denom) < 1e-8:
            continue

        p0, p1, p2 = verts_co[vids[0]], verts_co[vids[1]], verts_co[vids[2]]
        n0, n1, n2 = verts_no[vids[0]], verts_no[vids[1]], verts_no[vids[2]]
        uv0, uv1, uv2 = np.array(uvs[0]), np.array(uvs[1]), np.array(uvs[2])

        eps = -0.02
        for py_i in range(miny, maxy + 1):
            fy = float(py_i)
            for px_i in range(minx, maxx + 1):
                fx = float(px_i)
                w0 = ((y1 - y2) * (fx - x2) + (x2 - x1) * (fy - y2)) / denom
                w1 = ((y2 - y0) * (fx - x2) + (x0 - x2) * (fy - y2)) / denom
                w2 = 1.0 - w0 - w1
                if w0 >= eps and w1 >= eps and w2 >= eps:
                    cw0, cw1, cw2 = max(0.0, w0), max(0.0, w1), max(0.0, w2)
                    cs = cw0 + cw1 + cw2
                    cw0, cw1, cw2 = cw0 / cs, cw1 / cs, cw2 / cs
                    pos = cw0 * p0 + cw1 * p1 + cw2 * p2
                    nrm = cw0 * n0 + cw1 * n1 + cw2 * n2
                    nlen = np.linalg.norm(nrm)
                    if nlen > 1e-6:
                        nrm = nrm / nlen
                    uvc = cw0 * uv0 + cw1 * uv1 + cw2 * uv2
                    covered_buf[py_i, px_i] = True
                    island_buf[py_i, px_i] = pid
                    c, ok = project_point(pname, pos, nrm, uvc)
                    if ok:
                        color_buf[py_i, px_i] = c
                        valid_buf[py_i, px_i] = True

    # Inpaint uncovered pixels inside same island
    for _ in range(18):
        missing = covered_buf & (~valid_buf)
        if not missing.any():
            break
        acc = np.zeros_like(color_buf)
        cnt = np.zeros((bake_size, bake_size), dtype=np.float32)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)):
            sh_c = np.roll(np.roll(color_buf, dy, axis=0), dx, axis=1)
            sh_v = np.roll(np.roll(valid_buf, dy, axis=0), dx, axis=1)
            sh_i = np.roll(np.roll(island_buf, dy, axis=0), dx, axis=1)
            take = missing & sh_v & (sh_i == island_buf)
            acc[take] += sh_c[take]
            cnt[take] += 1.0
        filled = missing & (cnt > 0)
        color_buf[filled] = acc[filled] / cnt[filled, None]
        valid_buf[filled] = True

    still = covered_buf & (~valid_buf)
    if still.any():
        color_buf[still] = np.array([0.22, 0.22, 0.25], dtype=np.float32)
        valid_buf[still] = True

    # Bleed dilation into background
    cur_c = color_buf.copy()
    cur_v = valid_buf.copy()
    for _ in range(10):
        empty = ~cur_v
        if not empty.any():
            break
        acc = np.zeros_like(cur_c)
        cnt = np.zeros((bake_size, bake_size), dtype=np.float32)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            sh_c = np.roll(np.roll(cur_c, dy, axis=0), dx, axis=1)
            sh_v = np.roll(np.roll(cur_v, dy, axis=0), dx, axis=1)
            take = empty & sh_v
            acc[take] += sh_c[take]
            cnt[take] += 1.0
        filled = empty & (cnt > 0)
        cur_c[filled] = acc[filled] / cnt[filled, None]
        cur_v[filled] = True

    # Subtle PS1 saturation & contrast lift matched to Winter
    lum = (0.299 * cur_c[:, :, 0] + 0.587 * cur_c[:, :, 1] + 0.114 * cur_c[:, :, 2])[:, :, None]
    cur_c = lum + (cur_c - lum) * 1.12
    cur_c = np.clip((cur_c - 0.5) * 1.06 + 0.505, 0.0, 1.0)
    cur_c[~cur_v] = np.array([0.10, 0.11, 0.13], dtype=np.float32)

    def save_png(arr, path):
        h, w, _ = arr.shape
        img = bpy.data.images.new(os.path.basename(path), width=w, height=h, alpha=False)
        rgba = np.ones((h, w, 4), dtype=np.float32)
        rgba[:, :, :3] = np.flipud(arr)
        img.pixels.foreach_set(rgba.ravel())
        img.filepath_raw = path
        img.file_format = "PNG"
        img.save()
        return img

    img512 = save_png(cur_c, SUMMER_ALBEDO_512)
    bpy.data.images.remove(img512)

    factor = bake_size // out_size
    c256 = np.clip(cur_c.reshape(out_size, factor, out_size, factor, 3).mean(axis=(1, 3)), 0.0, 1.0)
    img256 = save_png(c256, SUMMER_ALBEDO_256)
    img256.pack()

    # UV layout preview
    uv_vis = cur_c.copy()
    edge_col = np.array([0.20, 1.00, 0.85], dtype=np.float32)
    for uvs in uv_edges_for_overlay:
        pts = [(u * (bake_size - 1), (1.0 - v) * (bake_size - 1)) for (u, v) in uvs]
        for a, b in ((pts[0], pts[1]), (pts[1], pts[2]), (pts[2], pts[0])):
            steps = max(1, int(max(abs(b[0] - a[0]), abs(b[1] - a[1]))))
            xs = np.clip(np.linspace(a[0], b[0], steps + 1).astype(np.int32), 0, bake_size - 1)
            ys = np.clip(np.linspace(a[1], b[1], steps + 1).astype(np.int32), 0, bake_size - 1)
            uv_vis[ys, xs] = edge_col
    img_uv = save_png(uv_vis, SUMMER_UV_LAYOUT)
    bpy.data.images.remove(img_uv)

    print(f"[summer bake] Covered pixels: {covered_buf.sum()} / {bake_size*bake_size} ({100*covered_buf.mean():.1f}%)")
    return img256


def bind_summer_weights(mesh_obj, arm_obj, part_names):
    """Same part-aware weighting as build_character.py, with cap & sunglasses 100% bound to Head."""
    bone_names = [b.name for b in arm_obj.data.bones]
    vgroups = {bn: mesh_obj.vertex_groups.new(name=bn) for bn in bone_names}

    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    part_attr = mesh_obj.data.attributes["part_id"].data
    vert_part_counts = [{} for _ in range(len(mesh_obj.data.vertices))]
    for poly in mesh_obj.data.polygons:
        pid = int(part_attr[poly.index].value)
        for vi in poly.vertices:
            d = vert_part_counts[vi]
            d[pid] = d.get(pid, 0) + 1

    ss = bc.smoothstep
    for v in mesh_obj.data.vertices:
        p = v.co
        d = vert_part_counts[v.index]
        best_pid = max(d.items(), key=lambda kv: kv[1])[0] if d else 0
        pname = part_names[best_pid]
        w = {}

        if pname in ("cap_crown", "cap_brim", "cap_strap", "sunglasses"):
            w["Head"] = 1.0
        elif pname == "head":
            t = ss(1.500, 1.538, p.z)
            w["Head"] = t
            w["Neck"] = 1.0 - t
        elif pname == "neck":
            t = ss(1.455, 1.525, p.z)
            w["Head"] = ss(0.55, 1.0, t) * 0.55
            w["Chest"] = (1.0 - ss(0.0, 0.45, t)) * 0.65
            w["Neck"] = max(0.0, 1.0 - w["Head"] - w["Chest"])
        elif pname == "torso":
            if p.z < 0.94:
                t = ss(0.84, 0.97, p.z)
                w["Spine"] = t
                w["Hips"] = 1.0 - t
            elif p.z < 1.15:
                t = ss(0.97, 1.17, p.z)
                w["Chest"] = t
                w["Spine"] = 1.0 - t
            else:
                w["Chest"] = 1.0
                if abs(p.x) > 0.165 and p.z > 1.25:
                    side = "L" if p.x > 0 else "R"
                    st = ss(0.165, 0.220, abs(p.x)) * ss(1.25, 1.40, p.z) * 0.40
                    w[f"Shoulder.{side}"] = st
                    w["Chest"] = 1.0 - st
        elif pname == "pelvis":
            t = ss(0.74, 0.86, p.z)
            w["Hips"] = 0.65 + 0.35 * t
            if p.z < 0.79 and abs(p.x) > 0.04:
                side = "L" if p.x > 0 else "R"
                lt = (1.0 - ss(0.72, 0.79, p.z)) * ss(0.04, 0.12, abs(p.x)) * 0.45
                w[f"UpperLeg.{side}"] = lt
                w["Hips"] = 1.0 - lt
        elif pname in ("arm_L", "arm_R"):
            side = "L" if pname.endswith("_L") else "R"
            sh_p = arm_obj.data.bones[f"UpperArm.{side}"].head_local
            el_p = arm_obj.data.bones[f"ForeArm.{side}"].head_local
            wr_p = arm_obj.data.bones[f"Hand.{side}"].head_local
            ua_vec = el_p - sh_p
            L_ua = ua_vec.length
            u_ua = ua_vec.normalized()
            fa_vec = wr_p - el_p
            L_fa = fa_vec.length
            u_fa = fa_vec.normalized()
            s_ua = (p - sh_p).dot(u_ua)
            s_fa = (p - el_p).dot(u_fa)
            if s_ua < 0.055:
                t = ss(-0.045, 0.055, s_ua)
                w[f"Shoulder.{side}"] = 1.0 - t
                w[f"UpperArm.{side}"] = t
            elif s_ua < L_ua - 0.05 or s_fa < -0.045:
                w[f"UpperArm.{side}"] = 1.0
            elif s_fa < 0.045:
                t = ss(-0.045, 0.045, s_fa)
                w[f"UpperArm.{side}"] = 1.0 - t
                w[f"ForeArm.{side}"] = t
            elif s_fa < L_fa - 0.035:
                w[f"ForeArm.{side}"] = 1.0
            else:
                t = ss(L_fa - 0.035, L_fa + 0.015, s_fa)
                w[f"ForeArm.{side}"] = 1.0 - t
                w[f"Hand.{side}"] = t
        elif pname in ("hand_L", "hand_R"):
            side = "L" if pname.endswith("_L") else "R"
            t = ss(0.845, 0.875, p.z)
            w[f"ForeArm.{side}"] = t * 0.25
            w[f"Hand.{side}"] = 1.0 - t * 0.25
        elif pname in ("leg_L", "leg_R"):
            side = "L" if pname.endswith("_L") else "R"
            if p.z > 0.68:
                t = ss(0.68, 0.77, p.z)
                w["Hips"] = t * 0.45
                w[f"UpperLeg.{side}"] = 1.0 - t * 0.45
            elif p.z > 0.36:
                t = ss(0.37, 0.49, p.z)
                w[f"UpperLeg.{side}"] = t
                w[f"LowerLeg.{side}"] = 1.0 - t
            else:
                t = ss(0.10, 0.16, p.z)
                w[f"LowerLeg.{side}"] = t
                w[f"Foot.{side}"] = 1.0 - t
        elif pname in ("boot_L", "boot_R"):
            side = "L" if pname.endswith("_L") else "R"
            if p.y < -0.055:
                t = ss(-0.055, -0.105, p.y)
                w[f"Toe.{side}"] = t * 0.85
                w[f"Foot.{side}"] = 1.0 - t * 0.85
            else:
                w[f"Foot.{side}"] = 1.0

        items = [(k, val) for k, val in w.items() if val > 1e-4]
        items.sort(key=lambda kv: -kv[1])
        items = items[:4]
        total = sum(val for _, val in items)
        if total > 0:
            for k, val in items:
                vgroups[k].add([v.index], val / total, "REPLACE")


def render_chip(scene, out_path, res=192, samples=20):
    """Render a matching 3/4 portrait/upper-body skin thumbnail chip on dark studio backdrop."""
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"

    world = bpy.data.worlds.new("ChipWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.065, 0.072, 0.090, 1.0)
        bg.inputs["Strength"].default_value = 1.0

    def add_light(name, kind, loc, rot_deg, energy, color, size=1.5):
        ld = bpy.data.lights.new(name, type=kind)
        ld.energy = energy
        ld.color = color
        if kind == "AREA":
            ld.size = size
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        lo.rotation_euler = Euler([math.radians(a) for a in rot_deg], "XYZ")
        bpy.context.collection.objects.link(lo)
        return lo

    lights = [
        add_light("ChipKey", "SUN", (2.0, -3.0, 4.0), (50, 0, -24), 3.1, (1.0, 0.96, 0.90)),
        add_light("ChipRim", "SUN", (-2.0, 3.0, 3.0), (58, 0, 145), 1.9, (0.45, 0.94, 0.88)),
        add_light("ChipFill", "AREA", (0.0, -2.5, 1.4), (82, 0, 0), 38.0, (0.85, 0.92, 1.0), size=2.4),
    ]

    cam_data = bpy.data.cameras.new("ChipCam")
    cam_data.lens = 45.0
    cam_obj = bpy.data.objects.new("ChipCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    # Frame head (with cap) through upper shorts/jeans so outfit is unmistakable at chip size
    bc.point_camera(cam_obj, (0.58, -1.92, 1.38), (0.0, 0.0, 1.24))

    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)

    bpy.data.objects.remove(cam_obj, do_unlink=True)
    for lo in lights:
        bpy.data.objects.remove(lo, do_unlink=True)


def render_summer_turnaround(scene, arm_obj, idle_action):
    cam_obj, ground, lights = bc.setup_render_scene(scene, res_x=420, res_y=560, samples=16)
    arm_obj.animation_data.action = idle_action
    scene.frame_set(24)
    target = (0.0, 0.0, 0.92)
    tmp_files = []
    for label, loc in [
        ("tmp_st0.png", (0.0, -3.55, 1.04)),
        ("tmp_st1.png", (2.35, -2.65, 1.08)),
        ("tmp_st2.png", (3.55, 0.0, 1.04)),
        ("tmp_st3.png", (0.0, 3.55, 1.04)),
    ]:
        p = os.path.join(bc.RENDER_DIR, label)
        bc.point_camera(cam_obj, loc, target)
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        tmp_files.append(p)
    bc.make_contact_sheet(tmp_files, 4, 1, SUMMER_TURNAROUND)
    for p in tmp_files:
        try:
            os.remove(p)
        except OSError:
            pass
    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.objects.remove(ground, do_unlink=True)
    for lo in lights:
        bpy.data.objects.remove(lo, do_unlink=True)


def main():
    scene = bc.reset_scene()
    print("[summer] Loading reference image:", SUMMER_REF_PATH)
    ref_rgba = bc.load_reference_rgba(SUMMER_REF_PATH)

    print("[summer] Building low-poly Summer mesh...")
    mesh_obj, part_names = build_summer_mesh()
    tri_count = sum(len(p.vertices) - 2 for p in mesh_obj.data.polygons)
    print(f"[summer] Verts: {len(mesh_obj.data.vertices)}, Faces (tris): {len(mesh_obj.data.polygons)} ({tri_count} tris)")

    print("[summer] Baking supersampled 512x512 -> 256x256 PS1 albedo texture...")
    tex_img = bake_summer_texture(mesh_obj, part_names, ref_rgba, bake_size=512, out_size=256)
    bc.assign_ps1_material(mesh_obj, tex_img)

    print("[summer] Creating identical 22-bone armature and binding weights...")
    arm_obj = bc.create_armature()
    bind_summer_weights(mesh_obj, arm_obj, part_names)

    # Save .blend (rest pose)
    bpy.ops.wm.save_as_mainfile(filepath=SUMMER_BLEND_PATH)
    print("[summer] Saved:", SUMMER_BLEND_PATH)

    # Export skin-only GLB (mesh + skeleton + WebP texture, zero animations)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj

    bpy.ops.export_scene.gltf(
        filepath=SUMMER_GLB_PATH,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_animations=False,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=88,
        export_image_webp_fallback=False,
    )
    shutil.copy2(SUMMER_GLB_PATH, PUBLIC_SUMMER_GLB_PATH)
    print(f"[summer] Exported: {SUMMER_GLB_PATH} ({os.path.getsize(SUMMER_GLB_PATH)/1024:.1f} KB)")

    # Temporarily pull Idle action from Winter .blend to render consistent posed turnaround & chip
    with bpy.data.libraries.load(WINTER_BLEND_PATH, link=False) as (data_from, data_to):
        if "Idle" in data_from.actions:
            data_to.actions = ["Idle"]
    idle_action = bpy.data.actions.get("Idle")
    if idle_action:
        if arm_obj.animation_data is None:
            arm_obj.animation_data_create()
        arm_obj.animation_data.action = idle_action
        scene.frame_set(24)

    print("[summer] Rendering turnaround sheet:", SUMMER_TURNAROUND)
    render_summer_turnaround(scene, arm_obj, idle_action)

    print("[summer] Rendering Summer chip:", SUMMER_CHIP_PATH)
    render_chip(scene, SUMMER_CHIP_PATH, res=192, samples=20)

    # Open Winter .blend and render matching Winter chip
    print("[winter] Opening Winter blend for matching chip:", WINTER_BLEND_PATH)
    bpy.ops.wm.open_mainfile(filepath=WINTER_BLEND_PATH)
    wscene = bpy.context.scene
    w_arm = bpy.data.objects.get("Armature")
    if w_arm and w_arm.animation_data:
        w_idle = bpy.data.actions.get("Idle")
        if w_idle:
            w_arm.animation_data.action = w_idle
            wscene.frame_set(24)
    print("[winter] Rendering Winter chip:", WINTER_CHIP_PATH)
    render_chip(wscene, WINTER_CHIP_PATH, res=192, samples=20)
    print("[done] Summer skin GLB, turnaround, and both skin chips complete!")


if __name__ == "__main__":
    main()
