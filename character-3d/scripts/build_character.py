"""
Headless Blender pipeline for Alexis Morin low-poly PS1 3D character.

Builds:
  - Unified sculpted low-poly humanoid mesh (~1,100-1,500 tris) from 4-up reference measurements
  - Non-overlapping semantic UV atlas (higher texel density on head/face)
  - 512x512 -> 256x256 supersampled multi-view orthographic photo projection baker
  - 22-bone humanoid armature with explicit smooth normalized skin weights
  - 12 seamlessly looping friendly animations with analytical 2-bone leg IK foot grounding:
      Idle, Wave, Thinking, Waiting, ArmSwing, Dashboard, Aha, Notes, Whiteboard, Magic, Talk, Showcase
  - Saves .blend, exports .glb (NearestFilter texture, skins, all 12 Actions)
  - Renders inspection sheets: turnaround.png, wireframe.png, uv_layout.png, poses_sheet.png
"""

import math
import os
import sys
import numpy as np
import bpy
import bmesh
from mathutils import Vector, Matrix, Quaternion, Euler

# ---------------------------------------------------------------------------
# Paths & Reference Alignment Constants
# ---------------------------------------------------------------------------
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
BASE_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
REF_PATH = os.path.join(BASE_DIR, "reference", "turnaround-4up.png")
TEX_DIR = os.path.join(BASE_DIR, "textures")
RENDER_DIR = os.path.join(BASE_DIR, "renders")
EXPORT_DIR = os.path.join(BASE_DIR, "export")
BLEND_PATH = os.path.join(BASE_DIR, "alexis_ps1.blend")
GLB_PATH = os.path.join(EXPORT_DIR, "alexis_ps1.glb")
ANIM_GLB_PATH = os.path.join(EXPORT_DIR, "alexis_ps1_animations.glb")
ALBEDO_512_PATH = os.path.join(TEX_DIR, "alexis_ps1_albedo_512.png")
ALBEDO_256_PATH = os.path.join(TEX_DIR, "alexis_ps1_albedo.png")
UV_LAYOUT_PATH = os.path.join(RENDER_DIR, "uv_layout.png")

INITIAL_ANIMATIONS = ("Idle", "Wave")

for d in (TEX_DIR, RENDER_DIR, EXPORT_DIR):
    os.makedirs(d, exist_ok=True)

# Measured from 2000x1125 turnaround-4up.png (alpha > 128)
CHAR_HEIGHT = 1.80
IMG_W = 2000
IMG_H = 1125
MAX_Y_PX = 1046.0
MIN_Y_PX = 90.0
SCALE_M_PER_PX = CHAR_HEIGHT / (MAX_Y_PX - MIN_Y_PX)  # ~0.0018828 m/px

# Exact horizontal centers (px) and x bounds per view
VIEWS = {
    "front": {"cx": 262.0, "x0": 20, "x1": 500, "max_y": 1046.0},
    "back": {"cx": 760.0, "x0": 528, "x1": 992, "max_y": 1045.0},
    "left": {"cx": 1260.0, "x0": 1150, "x1": 1370, "max_y": 1045.0},
    "right": {"cx": 1743.0, "x0": 1635, "x1": 1850, "max_y": 1045.0},
}

# ---------------------------------------------------------------------------
# Reset Scene
# ---------------------------------------------------------------------------
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 30
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    return scene


# ---------------------------------------------------------------------------
# Reference Image Loading & Morphological Erosion
# ---------------------------------------------------------------------------
def load_reference_rgba(path):
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size[0], img.size[1]
    pixels = np.array(img.pixels[:], dtype=np.float32).reshape((h, w, 4))
    # Blender stores bottom-to-top; flip vertically so row 0 is top of PNG
    pixels = np.flipud(pixels).copy()
    bpy.data.images.remove(img)
    return pixels


def erode_mask(mask, iters=2):
    out = mask.copy()
    for _ in range(iters):
        padded = np.pad(out, 1, mode="constant", constant_values=False)
        out = (
            padded[1:-1, 1:-1]
            & padded[:-2, 1:-1]
            & padded[2:, 1:-1]
            & padded[1:-1, :-2]
            & padded[1:-1, 2:]
        )
    return out


# ---------------------------------------------------------------------------
# Low-Poly Mesh Builder Helpers
# ---------------------------------------------------------------------------
class MeshBuilder:
    def __init__(self):
        self.verts = []
        self.faces = []
        self.face_parts = []
        self.face_uvs = []
        self.vert_parts = []

    def add_vert(self, p, part):
        idx = len(self.verts)
        self.verts.append(Vector(p))
        self.vert_parts.append(part)
        return idx

    def add_face(self, indices, part, uvs):
        self.faces.append(tuple(indices))
        self.face_parts.append(part)
        self.face_uvs.append(tuple(uvs))

    def add_ring_tube(
        self,
        rings,
        part,
        uv_box,
        angles=None,
        cap_bottom=False,
        cap_top=False,
        v_flip=False,
        u_wrap=True,
        v_coords=None,
        close_u_seam=True,
    ):
        """
        rings: list of list of Vector (each ring has n vertices)
        uv_box: (u0, v0, u1, v1)
        """
        n_rings = len(rings)
        n_seg = len(rings[0])
        u0, v0, u1, v1 = uv_box
        ring_vids = []
        for r_pts in rings:
            rids = [self.add_vert(pt, part) for pt in r_pts]
            ring_vids.append(rids)

        if v_coords is None:
            v_coords = [i / max(1, n_rings - 1) for i in range(n_rings)]
        if v_flip:
            v_coords = [1.0 - vc for vc in v_coords]

        if angles is None:
            u_vals = [j / n_seg for j in range(n_seg + 1)]
        else:
            u_vals = list(angles)

        for r in range(n_rings - 1):
            vr0 = v0 + (v1 - v0) * v_coords[r]
            vr1 = v0 + (v1 - v0) * v_coords[r + 1]
            for j in range(n_seg):
                jn = (j + 1) % n_seg
                ua = u0 + (u1 - u0) * u_vals[j]
                ub = u0 + (u1 - u0) * (u_vals[j + 1] if close_u_seam else u_vals[j + 1])
                v00 = ring_vids[r][j]
                v10 = ring_vids[r][jn]
                v11 = ring_vids[r + 1][jn]
                v01 = ring_vids[r + 1][j]
                self.add_face(
                    (v00, v10, v11, v01),
                    part,
                    ((ua, vr0), (ub, vr0), (ub, vr1), (ua, vr1)),
                )

        if cap_bottom:
            c = sum(rings[0], Vector((0, 0, 0))) / n_seg
            cid = self.add_vert(c, part)
            uc = (u0 + u1) * 0.5
            vc = v0 + (v1 - v0) * v_coords[0]
            for j in range(n_seg):
                jn = (j + 1) % n_seg
                ua = u0 + (u1 - u0) * u_vals[j]
                ub = u0 + (u1 - u0) * u_vals[j + 1]
                self.add_face(
                    (cid, ring_vids[0][jn], ring_vids[0][j]),
                    part,
                    ((uc, vc), (ub, vc), (ua, vc)),
                )

        if cap_top:
            c = sum(rings[-1], Vector((0, 0, 0))) / n_seg
            cid = self.add_vert(c, part)
            uc = (u0 + u1) * 0.5
            vc = v0 + (v1 - v0) * v_coords[-1]
            for j in range(n_seg):
                jn = (j + 1) % n_seg
                ua = u0 + (u1 - u0) * u_vals[j]
                ub = u0 + (u1 - u0) * u_vals[j + 1]
                self.add_face(
                    (cid, ring_vids[-1][j], ring_vids[-1][jn]),
                    part,
                    ((uc, vc), (ua, vc), (ub, vc)),
                )

        return ring_vids


def ellipse_ring(cx, cy, z, rx, ry, n=12, angle_offset=0.0, deform_fn=None):
    """CCW ring viewed from +Z; j=0 starts at +Y (back) so seam is at back."""
    pts = []
    for j in range(n):
        theta = angle_offset + (2.0 * math.pi * j) / n
        # theta=0 -> +Y (back), theta=pi/2 -> +X (char left), theta=pi -> -Y (front), theta=3pi/2 -> -X (char right)
        sx = math.sin(theta)
        sy = math.cos(theta)
        x = cx + rx * sx
        y = cy + ry * sy
        dz = 0.0
        if deform_fn is not None:
            x, y, dz = deform_fn(theta, x, y, z)
        pts.append(Vector((x, y, z + dz)))
    return pts


def oriented_ring(center, axis_dir, up_hint, rx, ry, n=8, angle_offset=0.0):
    """Ring perpendicular to axis_dir, starting on -up_hint (underside seam)."""
    fwd = Vector(axis_dir).normalized()
    side = fwd.cross(Vector(up_hint)).normalized()
    up = side.cross(fwd).normalized()
    pts = []
    for j in range(n):
        theta = angle_offset + (2.0 * math.pi * j) / n
        # theta=0 at -up (underside seam), sweeps through side, +up, -side
        p = Vector(center) + side * (rx * math.sin(theta)) - up * (ry * math.cos(theta))
        pts.append(p)
    return pts


def add_split_panel_tube(
    mb, rings, part, front_uv, back_uv, cap_bottom=False, cap_top=False, v_coords=None
):
    """
    Create a tube whose UV is split cleanly into two planar panels:
      - FRONT panel (faces facing -Y): mapped to front_uv = (u0, v0, u1, v1)
      - BACK panel  (faces facing +Y): mapped to back_uv = (u0, v0, u1, v1)
    Wait: ring starts at theta=0 (+Y back), goes CCW via +X (left), pi (-Y front), 3pi/2 (-X right).
    With even n_seg (e.g., 12), indices [0..3] & [9..12] are BACK half, [3..9] are FRONT half.
    """
    n_rings = len(rings)
    n_seg = len(rings[0])
    assert n_seg % 4 == 0, "n_seg must be multiple of 4"
    q = n_seg // 4  # 3 for n_seg=12

    ring_vids = [[mb.add_vert(pt, part) for pt in r_pts] for r_pts in rings]
    if v_coords is None:
        v_coords = [i / max(1, n_rings - 1) for i in range(n_rings)]

    def map_panel_u(j, is_front):
        theta = (2.0 * math.pi * j) / n_seg
        if is_front:
            # theta in [pi/2 .. 3pi/2]; sin goes +1 (+X, viewer right in FRONT) -> 0 -> -1 (-X, viewer left)
            # In FRONT photo, viewer left (-X) is u0, viewer right (+X) is u1
            t = 0.5 + 0.5 * math.sin(theta)
            u0, v0, u1, v1 = front_uv
            return u0 + (u1 - u0) * t
        else:
            # Back view: viewer left (+X) is u0, viewer right (-X) is u1
            t = 0.5 - 0.5 * math.sin(theta)
            u0, v0, u1, v1 = back_uv
            return u0 + (u1 - u0) * t

    for r in range(n_rings - 1):
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            # Midpoint angle classifies face as front (-Y) or back (+Y)
            mid_theta = (2.0 * math.pi * (j + 0.5)) / n_seg
            is_front = math.cos(mid_theta) < 0.0
            uv_box = front_uv if is_front else back_uv
            _, v0, _, v1 = uv_box
            vr0 = v0 + (v1 - v0) * v_coords[r]
            vr1 = v0 + (v1 - v0) * v_coords[r + 1]
            ua = map_panel_u(j, is_front)
            ub = map_panel_u(jn, is_front)
            # Ensure proper outward winding: CCW from outside -> (v00, v01, v11, v10)? Wait:
            # theta increases CCW from +Z: +Y -> +X -> -Y -> -X.
            # On ring bottom (r) -> next (jn) is CCW around +Z; ring top (r+1) is +Z.
            # (r,j) -> (r+1,j) -> (r+1,jn) -> (r,jn) has cross = up x tangent = INWARD!
            # (r,j) -> (r,jn) -> (r+1,jn) -> (r+1,j) has cross = tangent x up = OUTWARD!
            # Wait: check at theta=0 (+Y): tangent toward +X (+1,0,0), up=(0,0,1).
            # tangent x up = (1,0,0)x(0,0,1) = (0,-1,0) = INWARD!
            # Because sin(theta), cos(theta) goes CLOCKWISE from +Z!
            # So (r,j) -> (r+1,j) -> (r+1,jn) -> (r,jn) has cross = (0,0,1)x(1,0,0) = (0,+1,0) = OUTWARD!
            mb.add_face(
                (ring_vids[r][j], ring_vids[r + 1][j], ring_vids[r + 1][jn], ring_vids[r][jn]),
                part,
                ((ua, vr0), (ua, vr1), (ub, vr1), (ub, vr0)),
            )

    if cap_bottom:
        c = sum(rings[0], Vector((0, 0, 0))) / n_seg
        cid = mb.add_vert(c, part)
        u0, v0, u1, v1 = front_uv
        uc, vc = (u0 + u1) * 0.5, v0 + 0.01
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            # Normal should point -Z: (r0,j) -> (r0,jn) is +X at +Y; cross(cid->j, cid->jn) = +Y x +X = -Z!
            mb.add_face((cid, ring_vids[0][j], ring_vids[0][jn]), part, ((uc, vc), (uc, vc), (uc, vc)))

    if cap_top:
        c = sum(rings[-1], Vector((0, 0, 0))) / n_seg
        cid = mb.add_vert(c, part)
        u0, v0, u1, v1 = front_uv
        uc, vc = (u0 + u1) * 0.5, v1 - 0.01
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            # Normal should point +Z
            mb.add_face((cid, ring_vids[-1][jn], ring_vids[-1][j]), part, ((uc, vc), (uc, vc), (uc, vc)))

    return ring_vids


def add_cyl_tube_outward(mb, rings, part, uv_box, cap_bottom=False, cap_top=False, v_coords=None):
    """
    Outward-wound cylindrical tube where ring points proceed clockwise from +Z
    (theta=0 at +Y back, pi/2 at +X left, pi at -Y front, 3pi/2 at -X right).
    Maps u from 0 (theta=0, +Y back) -> 0.5 (theta=pi, -Y front) -> 1.0 (back seam).
    Wait: facing front (-Y), viewer left is -X (theta=1.5pi), viewer right is +X (theta=0.5pi).
    So reverse u order (u goes 1.0 -> 0.0) so front face isn't mirrored!
    """
    n_rings = len(rings)
    n_seg = len(rings[0])
    u0, v0, u1, v1 = uv_box
    ring_vids = [[mb.add_vert(pt, part) for pt in r_pts] for r_pts in rings]
    if v_coords is None:
        v_coords = [i / max(1, n_rings - 1) for i in range(n_rings)]

    for r in range(n_rings - 1):
        vr0 = v0 + (v1 - v0) * v_coords[r]
        vr1 = v0 + (v1 - v0) * v_coords[r + 1]
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            # Reverse u so viewer-left (-X) has lower u than viewer-right (+X) on front face
            ua = u1 - (u1 - u0) * (j / n_seg)
            ub = u1 - (u1 - u0) * ((j + 1) / n_seg)
            mb.add_face(
                (ring_vids[r][j], ring_vids[r + 1][j], ring_vids[r + 1][jn], ring_vids[r][jn]),
                part,
                ((ua, vr0), (ua, vr1), (ub, vr1), (ub, vr0)),
            )

    if cap_bottom:
        c = sum(rings[0], Vector((0, 0, 0))) / n_seg
        cid = mb.add_vert(c, part)
        uc, vc = (u0 + u1) * 0.5, v0 + 0.01
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            mb.add_face((cid, ring_vids[0][j], ring_vids[0][jn]), part, ((uc, vc), (uc, vc), (uc, vc)))

    if cap_top:
        c = sum(rings[-1], Vector((0, 0, 0))) / n_seg
        cid = mb.add_vert(c, part)
        uc, vc = (u0 + u1) * 0.5, v1 - 0.01
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            mb.add_face((cid, ring_vids[-1][jn], ring_vids[-1][j]), part, ((uc, vc), (uc, vc), (uc, vc)))

    return ring_vids


def build_character_mesh():
    mb = MeshBuilder()

    # Semantic UV atlas boxes (generous padding to avoid bleed)
    UV_HEAD = (0.02, 0.56, 0.50, 0.98)       # High texel density for crisp smiling face!
    UV_NECK = (0.02, 0.50, 0.16, 0.55)
    UV_TORSO_F = (0.53, 0.62, 0.74, 0.97)
    UV_TORSO_B = (0.76, 0.62, 0.97, 0.97)
    UV_PELVIS_F = (0.53, 0.52, 0.74, 0.61)
    UV_PELVIS_B = (0.76, 0.52, 0.97, 0.61)
    UV_ARM_L = (0.02, 0.29, 0.25, 0.48)
    UV_ARM_R = (0.27, 0.29, 0.50, 0.48)
    UV_HAND_L = (0.53, 0.30, 0.64, 0.49)
    UV_HAND_R = (0.66, 0.30, 0.77, 0.49)
    UV_LEG_L = (0.02, 0.02, 0.25, 0.26)
    UV_LEG_R = (0.27, 0.02, 0.50, 0.26)
    UV_BOOT_L = (0.53, 0.02, 0.74, 0.26)
    UV_BOOT_R = (0.76, 0.02, 0.97, 0.26)
    UV_HAIR_TOP = (0.19, 0.50, 0.48, 0.55)

    # ------------------------------------------------------------------
    # 1. HEAD (lowered by HEAD_Z_OFFSET=-0.028 for natural neck length;
    #          16 radial segs x 10 rings for real 3D faceted facial planes)
    # ------------------------------------------------------------------
    HEAD_Z_OFFSET = -0.028

    def head_deform(theta, x, y, z):
        # Evaluate facial anatomy in photo-reference height coordinates
        zp = z - HEAD_Z_OFFSET
        # theta=pi is front (-Y), theta=0 is back (+Y)
        front_fac = max(0.0, -math.cos(theta))
        side_fac = abs(math.sin(theta))
        back_fac = max(0.0, math.cos(theta))
        sin_t = math.sin(theta)
        abs_sin = abs(sin_t)

        # 1) Sculpted protruding nose (bridge down to tip)
        if 1.592 <= zp <= 1.678 and front_fac > 0.45:
            # Stronger at tip (1.622), gently tapering up bridge toward 1.662
            nose_tip = math.exp(-((zp - 1.622) / 0.019) ** 2)
            nose_bridge = math.exp(-((zp - 1.652) / 0.022) ** 2) * 0.55
            nose_theta = math.exp(-((abs_sin) / 0.24) ** 2) * (front_fac ** 1.2)
            y -= 0.032 * max(nose_tip, nose_bridge) * nose_theta
            # Subtle nasal-wing bevel
            if 1.608 <= zp <= 1.635 and 0.14 <= abs_sin <= 0.34:
                y -= 0.006 * math.exp(-((zp - 1.620) / 0.012) ** 2)

        # 2) Subtle brow ridge overhang above recessed eye sockets
        if 1.670 <= zp <= 1.702 and front_fac > 0.4:
            brow_z = math.exp(-((zp - 1.685) / 0.013) ** 2)
            brow_t = math.exp(-((abs_sin) / 0.58) ** 2) * front_fac
            y -= 0.012 * brow_z * brow_t

        if 1.644 <= zp <= 1.676 and front_fac > 0.4:
            eye_z = math.exp(-((zp - 1.660) / 0.013) ** 2)
            eye_t = math.exp(-((abs_sin - 0.34) / 0.18) ** 2) * front_fac
            y += 0.010 * eye_z * eye_t

        # 3) Rounded zygomatic cheekbones & smile fullness
        if 1.595 <= zp <= 1.648 and front_fac > 0.2:
            cheek_z = math.exp(-((zp - 1.618) / 0.024) ** 2)
            cheek_t = math.exp(-((abs_sin - 0.58) / 0.22) ** 2)
            y -= 0.010 * cheek_z * cheek_t * front_fac
            x += math.copysign(0.007 * cheek_z * cheek_t, x)

        # 4) Rounded mouth/muzzle fullness (so smile curves around a 3D volume)
        if 1.568 <= zp <= 1.608 and front_fac > 0.3:
            mouth_z = math.exp(-((zp - 1.586) / 0.018) ** 2)
            mouth_t = math.exp(-((abs_sin) / 0.46) ** 2) * front_fac
            y -= 0.012 * mouth_z * mouth_t

        # 5) Subtle dip beneath lower lip + prominent chin + tapered jawline
        if 1.554 <= zp <= 1.576 and front_fac > 0.4:
            dip_z = math.exp(-((zp - 1.564) / 0.009) ** 2)
            dip_t = math.exp(-((abs_sin) / 0.34) ** 2) * front_fac
            y += 0.006 * dip_z * dip_t

        if zp < 1.595:
            chin_z = max(0.0, 1.0 - abs(zp - 1.544) / 0.036)
            chin_f = (front_fac ** 2.0) * math.exp(-((abs_sin) / 0.45) ** 2)
            y -= 0.017 * chin_z * chin_f
            # Crisp jaw taper toward ears
            jaw_t = max(0.0, min(1.0, (zp - 1.522) / 0.073))
            x *= 0.86 + 0.14 * jaw_t

        # 6) Sculpted hair swept volume at top/front
        if zp >= 1.71:
            hair_lift = (zp - 1.71) / 0.09
            if front_fac > 0.2:
                y -= 0.017 * front_fac * (1.0 - hair_lift * 0.45)
                x += 0.009 * hair_lift
            if back_fac > 0.2:
                y += 0.011 * back_fac * (1.0 - hair_lift * 0.4)

        # 7) Distinct low-poly ears
        if 1.622 <= zp <= 1.688 and side_fac > 0.86:
            ear_z = math.exp(-((zp - 1.652) / 0.024) ** 2)
            x += math.copysign(0.017 * ear_z, x)
            y += 0.011 * ear_z

        return x, y, 0.0

    head_specs_raw = [
        (1.528, 0.000, -0.028, 0.048, 0.062),  # Chin base
        (1.552, 0.000, -0.028, 0.062, 0.076),  # Chin / lower jaw
        (1.584, 0.000, -0.024, 0.076, 0.088),  # Mouth / smile
        (1.618, 0.000, -0.018, 0.085, 0.096),  # Cheeks / nose base
        (1.652, 0.000, -0.013, 0.090, 0.103),  # Nose bridge / eyes / ears
        (1.686, 0.000, -0.010, 0.092, 0.106),  # Brow ridge
        (1.720, 0.000, -0.010, 0.092, 0.105),  # Forehead / hairline
        (1.756, 0.002, -0.014, 0.089, 0.101),  # Upper hair
        (1.786, 0.003, -0.018, 0.066, 0.076),  # Crown hair
        (1.802, 0.003, -0.018, 0.028, 0.032),  # Top tuft
    ]
    head_specs = [(z + HEAD_Z_OFFSET, cx, cy, rx, ry) for (z, cx, cy, rx, ry) in head_specs_raw]
    head_rings = [ellipse_ring(cx, cy, z, rx, ry, n=16, deform_fn=head_deform) for (z, cx, cy, rx, ry) in head_specs]
    # Allocate taller v span to the face (1.53..1.74 photo height)
    head_vs = [0.00, 0.11, 0.24, 0.37, 0.50, 0.62, 0.74, 0.85, 0.94, 1.00]
    add_cyl_tube_outward(mb, head_rings, "head", UV_HEAD, cap_bottom=True, cap_top=True, v_coords=head_vs)

    # ------------------------------------------------------------------
    # 2. NECK (shortened naturally: z = 1.455 .. 1.530, tucked inside collar & jaw)
    # ------------------------------------------------------------------
    neck_specs = [
        (1.455, 0.000, 0.008, 0.068, 0.072),  # Collar base (inside sweater)
        (1.494, 0.000, -0.004, 0.062, 0.066),  # Mid neck
        (1.530, 0.000, -0.014, 0.058, 0.062),  # Upper neck (inside head)
    ]
    neck_rings = [ellipse_ring(cx, cy, z, rx, ry, n=10) for (z, cx, cy, rx, ry) in neck_specs]
    add_cyl_tube_outward(mb, neck_rings, "neck", UV_NECK, cap_bottom=False, cap_top=False)

    # ------------------------------------------------------------------
    # 3. SWEATER TORSO (z = 0.848 .. 1.472 front / 1.494 back crewneck)
    # ------------------------------------------------------------------
    def torso_deform(theta, x, y, z):
        dz = 0.0
        # Slight back fullness for natural standing posture
        if math.cos(theta) > 0:
            if 1.10 < z < 1.38:
                y += 0.012 * math.cos(theta)
        # Subtle chest flatness/shape in front
        if math.cos(theta) < 0:
            if 1.12 < z < 1.34:
                y -= 0.010 * (-math.cos(theta))
        # Slight squaring of shoulders
        if 1.36 <= z <= 1.43:
            side = abs(math.sin(theta))
            if side > 0.7:
                x *= 1.05
        # Raise back of crewneck collar slightly like a real knit sweater
        if z >= 1.460 and math.cos(theta) > 0.0:
            dz += 0.022 * math.cos(theta)
        return x, y, dz

    torso_specs = [
        (0.848, 0.000, 0.010, 0.194, 0.128),  # Sweater hem
        (0.920, 0.000, 0.008, 0.200, 0.136),  # Lower belly
        (1.010, 0.000, 0.008, 0.192, 0.138),  # Waist
        (1.100, 0.000, 0.010, 0.184, 0.140),  # Lower chest/ribcage
        (1.190, 0.000, 0.012, 0.192, 0.142),  # Armpit base
        (1.290, 0.000, 0.014, 0.214, 0.138),  # Upper chest
        (1.402, 0.000, 0.016, 0.218, 0.120),  # Shoulder ridge
        (1.472, 0.000, 0.014, 0.095, 0.090),  # Knit collar (snug around shortened neck)
    ]
    torso_rings = [ellipse_ring(cx, cy, z, rx, ry, n=12, deform_fn=torso_deform) for (z, cx, cy, rx, ry) in torso_specs]
    add_split_panel_tube(mb, torso_rings, "torso", UV_TORSO_F, UV_TORSO_B, cap_bottom=True, cap_top=True)

    # ------------------------------------------------------------------
    # 4. PELVIS (z = 0.715 .. 0.865, 12 radial segs, 4 rings)
    # ------------------------------------------------------------------
    pelvis_specs = [
        (0.715, 0.000, 0.008, 0.184, 0.116),  # Crotch level
        (0.765, 0.000, 0.010, 0.192, 0.126),  # Lower hip
        (0.818, 0.000, 0.010, 0.194, 0.128),  # Upper hip
        (0.868, 0.000, 0.010, 0.188, 0.122),  # Tucked under sweater hem
    ]
    pelvis_rings = [ellipse_ring(cx, cy, z, rx, ry, n=12) for (z, cx, cy, rx, ry) in pelvis_specs]
    add_split_panel_tube(mb, pelvis_rings, "pelvis", UV_PELVIS_F, UV_PELVIS_B, cap_bottom=True, cap_top=True)

    # ------------------------------------------------------------------
    # 5. ARMS / SLEEVES (Left +X, Right -X, 8 radial segs, 9 axial rings)
    #    Matches exact measured A-pose centerline
    # ------------------------------------------------------------------
    for side_sign, part, uv_box in [(1.0, "arm_L", UV_ARM_L), (-1.0, "arm_R", UV_ARM_R)]:
        # (center_xyz, rx_width, ry_depth) from shoulder socket to wrist cuff
        arm_stations = [
            ((0.130 * side_sign, 0.014, 1.355), 0.064, 0.072),  # Deep inside torso shoulder socket
            ((0.190 * side_sign, 0.014, 1.350), 0.072, 0.078),  # Shoulder pivot cap
            ((0.242 * side_sign, 0.013, 1.250), 0.070, 0.074),  # Upper arm
            ((0.278 * side_sign, 0.012, 1.150), 0.068, 0.072),  # Above elbow
            ((0.305 * side_sign, 0.014, 1.075), 0.064, 0.066),  # Elbow center
            ((0.330 * side_sign, 0.010, 1.015), 0.060, 0.062),  # Below elbow
            ((0.362 * side_sign, 0.004, 0.945), 0.052, 0.054),  # Forearm
            ((0.386 * side_sign, 0.000, 0.892), 0.044, 0.046),  # Pre-cuff
            ((0.394 * side_sign, -0.002, 0.868), 0.036, 0.038),  # Wrist cuff
        ]
        arm_rings = []
        for idx, (c, rx, ry) in enumerate(arm_stations):
            if idx == 0:
                d = Vector(arm_stations[1][0]) - Vector(c)
            elif idx == len(arm_stations) - 1:
                d = Vector(c) - Vector(arm_stations[-2][0])
            else:
                d = Vector(arm_stations[idx + 1][0]) - Vector(arm_stations[idx - 1][0])
            # Ring perpendicular to arm axis (d points down-outward)
            ring = oriented_ring(c, d, (0, -1, 0), rx, ry, n=8)
            if side_sign < 0:
                ring = list(reversed(ring))
            arm_rings.append(ring)
        add_cyl_tube_outward(mb, arm_rings, part, uv_box, cap_bottom=True, cap_top=True)

    # ------------------------------------------------------------------
    # 6. HANDS (Scaled ~1.3x larger chunky low-poly palm + finger paddle + thumb)
    # ------------------------------------------------------------------
    for side_sign, part, uv_box in [(1.0, "hand_L", UV_HAND_L), (-1.0, "hand_R", UV_HAND_R)]:
        u0, v0, u1, v1 = uv_box
        # Palm/finger paddle aligned with wrist extending gently downward (total length ~0.150m)
        palm_stations = [
            ((0.394 * side_sign, -0.002, 0.872), 0.025, 0.040),  # Wrist join
            ((0.405 * side_sign, -0.003, 0.826), 0.028, 0.056),  # Mid palm
            ((0.415 * side_sign, -0.005, 0.774), 0.024, 0.054),  # Knuckles
            ((0.411 * side_sign, -0.006, 0.722), 0.015, 0.036),  # Fingertips
        ]
        palm_rings = []
        for idx, (c, rx, ry) in enumerate(palm_stations):
            # rx is thickness (along X), ry is width (along Y front-to-back)
            ring = ellipse_ring(c[0], c[1], c[2], rx, ry, n=6)
            palm_rings.append(ring)
        add_cyl_tube_outward(mb, palm_rings, part, (u0, v0, u1, v0 + (v1 - v0) * 0.78), cap_bottom=True, cap_top=True)

        # Distinct chunky protruding low-poly thumb wedge on inner-front side
        thumb_stations = [
            ((0.386 * side_sign, -0.032, 0.838), 0.020, 0.021),
            ((0.373 * side_sign, -0.056, 0.798), 0.017, 0.017),
            ((0.368 * side_sign, -0.064, 0.764), 0.012, 0.012),
        ]
        thumb_rings = [ellipse_ring(c[0], c[1], c[2], rx, ry, n=5) for (c, rx, ry) in thumb_stations]
        add_cyl_tube_outward(mb, thumb_rings, part, (u0, v0 + (v1 - v0) * 0.79, u1, v1), cap_bottom=True, cap_top=True)

    # ------------------------------------------------------------------
    # 7. LEGS / JEANS (Left +X, Right -X, 8 radial segs, 10 rings)
    # ------------------------------------------------------------------
    for side_sign, part, uv_box in [(1.0, "leg_L", UV_LEG_L), (-1.0, "leg_R", UV_LEG_R)]:
        leg_specs = [
            (0.145, 0.118 * side_sign, 0.014, 0.046, 0.056),  # Ankle cuff
            (0.220, 0.118 * side_sign, 0.014, 0.054, 0.064),  # Lower shin
            (0.300, 0.116 * side_sign, 0.018, 0.058, 0.068),  # Calf
            (0.375, 0.115 * side_sign, 0.012, 0.057, 0.066),  # Below knee
            (0.430, 0.114 * side_sign, 0.004, 0.060, 0.068),  # Knee center
            (0.485, 0.112 * side_sign, 0.002, 0.064, 0.072),  # Above knee
            (0.560, 0.104 * side_sign, 0.004, 0.070, 0.078),  # Mid thigh
            (0.640, 0.099 * side_sign, 0.008, 0.078, 0.086),  # Upper thigh
            (0.720, 0.096 * side_sign, 0.010, 0.084, 0.096),  # Hip join
            (0.768, 0.095 * side_sign, 0.010, 0.086, 0.098),  # Inside pelvis
        ]
        leg_rings = [ellipse_ring(cx, cy, z, rx, ry, n=8) for (z, cx, cy, rx, ry) in leg_specs]
        add_cyl_tube_outward(mb, leg_rings, part, uv_box, cap_bottom=True, cap_top=True)

    # ------------------------------------------------------------------
    # 8. BLUNDSTONE CHELSEA BOOTS (Left +X, Right -X, flat sole at z=0.0)
    # ------------------------------------------------------------------
    for side_sign, part, uv_box in [(1.0, "boot_L", UV_BOOT_L), (-1.0, "boot_R", UV_BOOT_R)]:
        def boot_deform(theta, x, y, z, s=side_sign):
            # Slight outward foot splay (~8 deg)
            splay = math.radians(8.0) * s
            cx0 = 0.130 * s
            cy0 = -0.015
            dx = x - cx0
            dy = y - cy0
            rx = dx * math.cos(splay) - dy * math.sin(splay)
            ry = dx * math.sin(splay) + dy * math.cos(splay)
            return cx0 + rx, cy0 + ry, 0.0

        # Sculpted Chelsea boot profile (flat sole at z=0.0, heel at +Y, toe at -Y)
        boot_specs = [
            # (z, cx, cy, rx, ry)
            (0.000, 0.130 * side_sign, -0.032, 0.056, 0.140),  # Sole bottom
            (0.032, 0.130 * side_sign, -0.032, 0.058, 0.142),  # Sole welt edge
            (0.068, 0.128 * side_sign, -0.022, 0.054, 0.130),  # Vamp / toe box
            (0.112, 0.122 * side_sign, 0.010, 0.048, 0.088),   # Instep slope
            (0.155, 0.119 * side_sign, 0.018, 0.046, 0.068),   # Boot shaft
            (0.174, 0.119 * side_sign, 0.018, 0.044, 0.064),   # Shaft top
        ]
        boot_rings = [ellipse_ring(cx, cy, z, rx, ry, n=10, deform_fn=boot_deform) for (z, cx, cy, rx, ry) in boot_specs]
        add_cyl_tube_outward(mb, boot_rings, part, uv_box, cap_bottom=True, cap_top=True)

    # ------------------------------------------------------------------
    # Create Blender Mesh Object & Triangulate
    # ------------------------------------------------------------------
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    part_layer = bm.faces.layers.int.new("part_id")
    vpart_layer = bm.verts.layers.int.new("vpart_id")

    part_names = [
        "head", "neck", "torso", "pelvis",
        "arm_L", "arm_R", "hand_L", "hand_R",
        "leg_L", "leg_R", "boot_L", "boot_R",
    ]
    part_to_id = {name: i for i, name in enumerate(part_names)}

    bm_verts = []
    for p, vp in zip(mb.verts, mb.vert_parts):
        bv = bm.verts.new(p)
        bv[vpart_layer] = part_to_id[vp]
        bm_verts.append(bv)
    bm.verts.ensure_lookup_table()

    for f_idx, f_part, f_uv in zip(mb.faces, mb.face_parts, mb.face_uvs):
        try:
            bf = bm.faces.new([bm_verts[i] for i in f_idx])
            bf[part_layer] = part_to_id[f_part]
            bf.smooth = True
            for loop, uv in zip(bf.loops, f_uv):
                loop[uv_layer].uv = uv
        except ValueError:
            pass

    # Recalculate outward normals cleanly per island, then triangulate
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method="BEAUTY", ngon_method="BEAUTY")

    # Ensure no degenerate normals
    bm.normal_update()

    mesh_data = bpy.data.meshes.new("Alexis_Mesh")
    bm.to_mesh(mesh_data)
    bm.free()

    obj = bpy.data.objects.new("Alexis_Mesh", mesh_data)
    bpy.context.collection.objects.link(obj)

    return obj, part_names


# ---------------------------------------------------------------------------
# Supersampled Multi-View 4-Up Photo Projection Baker (512 -> 256)
# ---------------------------------------------------------------------------
def bake_ps1_texture(obj, part_names, ref_rgba, bake_size=512, out_size=256):
    img_h, img_w, _ = ref_rgba.shape
    fg_raw = ref_rgba[:, :, 3] > 0.50
    fg_mask = erode_mask(fg_raw, iters=2)
    fg_soft = erode_mask(fg_raw, iters=1)
    rgb = ref_rgba[:, :, :3].astype(np.float32)

    mesh = obj.data
    uv_layer = mesh.uv_layers["UVMap"].data
    part_attr = mesh.attributes["part_id"].data

    # Buffers at bake_size
    color_buf = np.zeros((bake_size, bake_size, 3), dtype=np.float32)
    valid_buf = np.zeros((bake_size, bake_size), dtype=bool)
    covered_buf = np.zeros((bake_size, bake_size), dtype=bool)
    island_buf = np.full((bake_size, bake_size), -1, dtype=np.int32)

    def sample_view(view_name, px, py, use_soft=False):
        ix = int(round(px))
        iy = int(round(py))
        vinfo = VIEWS[view_name]
        if ix < vinfo["x0"] or ix > vinfo["x1"] or iy < 0 or iy >= img_h:
            return None
        m = fg_soft if use_soft else fg_mask
        if not m[iy, ix]:
            return None
        return rgb[iy, ix]

    def sample_nearest_in_view(view_name, px, py, max_r=14):
        ix = int(round(px))
        iy = int(round(py))
        vinfo = VIEWS[view_name]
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

    def project_point(part_name, pos, norm):
        x, y, z = float(pos[0]), float(pos[1]), float(pos[2])
        nx, ny, nz = float(norm[0]), float(norm[1]), float(norm[2])
        HEAD_Z_OFFSET = -0.028
        WARM_SKIN_FALLBACK = np.array([0.82, 0.65, 0.56], dtype=np.float32)

        # Compensate head Z for lowered head mesh so 4-up facial features stay 100% aligned
        if part_name == "head":
            z = z - HEAD_Z_OFFSET
            # Prevent brown nape hairline smudge below actual hairline on back of head
            if z < 1.565 and ny > 0.35:
                return WARM_SKIN_FALLBACK * 0.94, True

        # Map enlarged hands back toward photo hand center so larger hands get clean warm skin
        if part_name in ("hand_L", "hand_R"):
            s = 1.0 if part_name == "hand_L" else -1.0
            cx_h, cy_h, cz_h = 0.402 * s, -0.004, 0.815
            x = cx_h + (x - cx_h) * 0.72
            y = cy_h + (y - cy_h) * 0.72
            z = cz_h + (z - cz_h) * 0.72

        # Choose allowed views per semantic part to eliminate arm ghosting!
        if part_name in ("torso", "pelvis"):
            allowed = ("front", "back")
            exp_p = 1.6
        elif part_name in ("arm_L", "arm_R", "hand_L", "hand_R"):
            allowed = ("front", "back")
            exp_p = 1.4
        elif part_name == "leg_L":
            # Inner thigh (-X facing) and upper thigh (occluded by hanging hands in side views) use front/back only
            allowed = ("front", "back", "left") if (nx > -0.25 and z < 0.66) else ("front", "back")
            exp_p = 2.0
        elif part_name == "leg_R":
            # Inner thigh (+X facing) and upper thigh (occluded by hanging hands in side views) use front/back only
            allowed = ("front", "back", "right") if (nx < 0.25 and z < 0.66) else ("front", "back")
            exp_p = 2.0
        elif part_name == "boot_L":
            allowed = ("front", "back", "left") if nx > -0.25 else ("front", "back")
            exp_p = 1.8
        elif part_name == "boot_R":
            allowed = ("front", "back", "right") if nx < 0.25 else ("front", "back")
            exp_p = 1.8
        else:
            # head, neck: use all 4 views for crisp profile & smiling face!
            allowed = ("front", "back", "left", "right")
            exp_p = 2.4

        # Special clean handling for top of head (hair), neck skin, and boot soles
        if part_name == "head" and z > 1.775 and nz > 0.55:
            # Sample crown hair color cleanly from upper-middle back/front hair
            c = sample_view("back", VIEWS["back"]["cx"] - x / SCALE_M_PER_PX, VIEWS["back"]["max_y"] - 1.755 / SCALE_M_PER_PX, True)
            if c is not None:
                return c, True
        if part_name in ("boot_L", "boot_R") and z < 0.015 and nz < -0.5:
            return np.array([0.07, 0.07, 0.08], dtype=np.float32), True
        if part_name in ("boot_L", "boot_R") and z > 0.165 and nz > 0.5:
            return np.array([0.08, 0.09, 0.12], dtype=np.float32), True

        def is_clean_neck_skin(col):
            # Reject teal knit collar (blue >= 0.88*red) and dark/brown hair/shadow pixels
            return not (col[2] > col[0] * 0.88 or col[0] < 0.56 or (col[0] + col[1] + col[2]) / 3.0 < 0.45)

        acc = np.zeros(3, dtype=np.float32)
        wsum = 0.0

        neck_t = max(0.0, min(1.0, (z - 1.455) / (1.530 - 1.455)))
        for vname in allowed:
            vinfo = VIEWS[vname]
            if part_name == "neck":
                # Sample verified clean skin bands separately for front vs back/sides
                if vname == "front":
                    z_use = 1.468 + neck_t * (1.500 - 1.468)
                else:
                    z_use = 1.525 + neck_t * (1.552 - 1.525)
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
                # LEFT_SIDE photo faces viewer left (-X -> -Y forward in Blender)
                px = vinfo["cx"] + y / SCALE_M_PER_PX
            else:  # right
                w_raw = max(0.0, -nx)
                # RIGHT_SIDE photo faces viewer right (+X -> -Y forward in Blender)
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
            return acc / wsum, True

        # Clean fallback for neck: never grab brown nape hair or teal collar!
        if part_name == "neck":
            shade = 0.94 if ny > 0.2 else 1.0
            return WARM_SKIN_FALLBACK * shade, True

        # Fallback: nearest foreground pixel in dominant allowed view
        best_v = None
        best_dot = -1.0
        for vname in allowed:
            d = {"front": -ny, "back": ny, "left": nx, "right": -nx}[vname]
            if d > best_dot:
                best_dot = d
                best_v = vname
        if best_v is not None:
            vinfo = VIEWS[best_v]
            py = vinfo["max_y"] - z / SCALE_M_PER_PX
            if best_v == "front":
                px = vinfo["cx"] + x / SCALE_M_PER_PX
            elif best_v == "back":
                px = vinfo["cx"] - x / SCALE_M_PER_PX
            elif best_v == "left":
                px = vinfo["cx"] + y / SCALE_M_PER_PX
            else:
                px = vinfo["cx"] - y / SCALE_M_PER_PX
            # Slightly higher tolerance for head underside / chin / arm edges
            max_r = 26 if part_name in ("arm_L", "arm_R", "hand_L", "hand_R", "head") else 18
            c = sample_nearest_in_view(best_v, px, py, max_r=max_r)
            if c is not None:
                return c, True

        return None, False

    # Vertex positions and smooth normals
    verts_co = np.array([v.co[:] for v in mesh.vertices], dtype=np.float32)
    verts_no = np.array([v.normal[:] for v in mesh.vertices], dtype=np.float32)

    # Rasterize every UV triangle into bake_size x bake_size buffer (v=0 at bottom -> row = (1-v)*(H-1))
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

        # Convert UV to top-down pixel coords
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

        eps = -0.02  # Slightly expand triangle edges to seal hairline gaps
        for py_i in range(miny, maxy + 1):
            fy = py_i + 0.0
            for px_i in range(minx, maxx + 1):
                fx = px_i + 0.0
                w0 = ((y1 - y2) * (fx - x2) + (x2 - x1) * (fy - y2)) / denom
                w1 = ((y2 - y0) * (fx - x2) + (x0 - x2) * (fy - y2)) / denom
                w2 = 1.0 - w0 - w1
                if w0 >= eps and w1 >= eps and w2 >= eps:
                    # Clamp slightly for clean interpolation
                    cw0 = max(0.0, w0)
                    cw1 = max(0.0, w1)
                    cw2 = max(0.0, w2)
                    cs = cw0 + cw1 + cw2
                    cw0, cw1, cw2 = cw0 / cs, cw1 / cs, cw2 / cs
                    pos = cw0 * p0 + cw1 * p1 + cw2 * p2
                    nrm = cw0 * n0 + cw1 * n1 + cw2 * n2
                    nlen = np.linalg.norm(nrm)
                    if nlen > 1e-6:
                        nrm = nrm / nlen
                    covered_buf[py_i, px_i] = True
                    island_buf[py_i, px_i] = pid
                    c, ok = project_point(pname, pos, nrm)
                    if ok:
                        color_buf[py_i, px_i] = c
                        valid_buf[py_i, px_i] = True

    # Inpaint uncovered pixels inside covered triangles from neighbor valid pixels of same island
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

    # Fill any still-missing covered texels (fallback neutral dark)
    still = covered_buf & (~valid_buf)
    if still.any():
        color_buf[still] = np.array([0.22, 0.22, 0.25], dtype=np.float32)
        valid_buf[still] = True

    # 8-pass UV island bleed dilation into empty background pixels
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

    # Gentle PS1 color lift: slight saturation & contrast pop so Fair Isle sweater & smile sing
    lum = (0.299 * cur_c[:, :, 0] + 0.587 * cur_c[:, :, 1] + 0.114 * cur_c[:, :, 2])[:, :, None]
    cur_c = lum + (cur_c - lum) * 1.12
    cur_c = np.clip((cur_c - 0.5) * 1.08 + 0.51, 0.0, 1.0)
    # Set unfilled far background to subtle charcoal so atlas looks tidy
    bg_mask = ~cur_v
    cur_c[bg_mask] = np.array([0.10, 0.11, 0.13], dtype=np.float32)

    def save_png_rgb(arr_topdown, path):
        h, w, _ = arr_topdown.shape
        img = bpy.data.images.new(os.path.basename(path), width=w, height=h, alpha=False)
        rgba = np.ones((h, w, 4), dtype=np.float32)
        rgba[:, :, :3] = np.flipud(arr_topdown)
        img.pixels.foreach_set(rgba.ravel())
        img.filepath_raw = path
        img.file_format = "PNG"
        img.save()
        return img

    # Save 512 debug texture
    img512 = save_png_rgb(cur_c, ALBEDO_512_PATH)
    bpy.data.images.remove(img512)

    # Box-downsample 512 -> 256 for crisp PS1 albedo texture
    factor = bake_size // out_size
    c256 = cur_c.reshape(out_size, factor, out_size, factor, 3).mean(axis=(1, 3))
    c256 = np.clip(c256, 0.0, 1.0)
    img256 = save_png_rgb(c256, ALBEDO_256_PATH)
    img256.pack()

    # Save UV Layout visualization (512x512 with crisp cyan triangle edges)
    uv_vis = cur_c.copy()
    def draw_line(buf, p0, p1, col):
        x0, y0 = p0
        x1, y1 = p1
        steps = max(1, int(max(abs(x1 - x0), abs(y1 - y0))))
        xs = np.linspace(x0, x1, steps + 1).astype(np.int32)
        ys = np.linspace(y0, y1, steps + 1).astype(np.int32)
        xs = np.clip(xs, 0, bake_size - 1)
        ys = np.clip(ys, 0, bake_size - 1)
        buf[ys, xs] = col

    edge_col = np.array([0.20, 1.00, 0.85], dtype=np.float32)
    for uvs in uv_edges_for_overlay:
        pts = [(u * (bake_size - 1), (1.0 - v) * (bake_size - 1)) for (u, v) in uvs]
        draw_line(uv_vis, pts[0], pts[1], edge_col)
        draw_line(uv_vis, pts[1], pts[2], edge_col)
        draw_line(uv_vis, pts[2], pts[0], edge_col)

    img_uv = save_png_rgb(uv_vis, UV_LAYOUT_PATH)
    bpy.data.images.remove(img_uv)

    print(f"[bake] Covered pixels: {covered_buf.sum()} / {bake_size*bake_size} ({100*covered_buf.mean():.1f}%)")
    return img256


# ---------------------------------------------------------------------------
# PS1 Material Assignment (Closest / NearestFilter in glTF)
# ---------------------------------------------------------------------------
def assign_ps1_material(obj, tex_img):
    mat = bpy.data.materials.new("Alexis_PS1_Mat")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.86
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.14
    elif "Specular" in bsdf.inputs:
        bsdf.inputs["Specular"].default_value = 0.14

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = tex_img
    tex.interpolation = "Closest"  # Exports as glTF NearestFilter!

    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    obj.data.materials.clear()
    obj.data.materials.append(mat)
    return mat


# ---------------------------------------------------------------------------
# 22-Bone Humanoid Armature
# ---------------------------------------------------------------------------
def create_armature():
    arm_data = bpy.data.armatures.new("Armature")
    arm_obj = bpy.data.objects.new("Armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, connect=False, roll=0.0):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.roll = roll
        if parent is not None:
            b.parent = eb[parent]
            b.use_connect = connect
        return b

    # World spine
    add_bone("Root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.25))
    add_bone("Hips", (0.0, 0.010, 0.800), (0.0, 0.010, 0.940), parent="Root")
    add_bone("Spine", (0.0, 0.010, 0.940), (0.0, 0.012, 1.120), parent="Hips", connect=True)
    add_bone("Chest", (0.0, 0.012, 1.120), (0.0, 0.014, 1.468), parent="Spine", connect=True)
    add_bone("Neck", (0.0, 0.014, 1.468), (0.0, -0.006, 1.522), parent="Chest", connect=True)
    add_bone("Head", (0.0, -0.006, 1.522), (0.0, -0.010, 1.765), parent="Neck", connect=True)

    # Arms (Left +X, Right -X) matching A-pose mesh stations
    for side, s in (("L", 1.0), ("R", -1.0)):
        add_bone(f"Shoulder.{side}", (0.060 * s, 0.014, 1.370), (0.190 * s, 0.014, 1.350), parent="Chest")
        add_bone(f"UpperArm.{side}", (0.190 * s, 0.014, 1.350), (0.305 * s, 0.014, 1.075), parent=f"Shoulder.{side}", connect=True)
        add_bone(f"ForeArm.{side}", (0.305 * s, 0.014, 1.075), (0.394 * s, -0.002, 0.868), parent=f"UpperArm.{side}", connect=True)
        add_bone(f"Hand.{side}", (0.394 * s, -0.002, 0.868), (0.412 * s, -0.006, 0.735), parent=f"ForeArm.{side}", connect=True)

    # Legs (Left +X, Right -X)
    for side, s in (("L", 1.0), ("R", -1.0)):
        add_bone(f"UpperLeg.{side}", (0.098 * s, 0.010, 0.750), (0.114 * s, 0.004, 0.430), parent="Hips")
        add_bone(f"LowerLeg.{side}", (0.114 * s, 0.004, 0.430), (0.119 * s, 0.018, 0.125), parent=f"UpperLeg.{side}", connect=True)
        add_bone(f"Foot.{side}", (0.119 * s, 0.018, 0.125), (0.128 * s, -0.075, 0.032), parent=f"LowerLeg.{side}", connect=True)
        add_bone(f"Toe.{side}", (0.128 * s, -0.075, 0.032), (0.138 * s, -0.155, 0.025), parent=f"Foot.{side}", connect=True)

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


# ---------------------------------------------------------------------------
# Explicit Smooth Part-Aware Skinning (Normalized, Max 4 Influences)
# ---------------------------------------------------------------------------
def smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def bind_and_weight_mesh(mesh_obj, arm_obj, part_names):
    # Create vertex groups for all bones
    bone_names = [b.name for b in arm_obj.data.bones]
    vgroups = {bn: mesh_obj.vertex_groups.new(name=bn) for bn in bone_names}

    # Add armature modifier & parent
    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    # Derive each vertex's semantic part from its connected faces' part_id attribute
    # (bmesh vertex int layers may not map identically across triangulation, whereas face part_id does!)
    part_attr = mesh_obj.data.attributes["part_id"].data
    vert_part_counts = [{} for _ in range(len(mesh_obj.data.vertices))]
    for poly in mesh_obj.data.polygons:
        pid = int(part_attr[poly.index].value)
        for vi in poly.vertices:
            d = vert_part_counts[vi]
            d[pid] = d.get(pid, 0) + 1

    for v in mesh_obj.data.vertices:
        p = v.co
        d = vert_part_counts[v.index]
        best_pid = max(d.items(), key=lambda kv: kv[1])[0] if d else 0
        pname = part_names[best_pid]
        w = {}

        if pname == "head":
            t = smoothstep(1.500, 1.538, p.z)
            w["Head"] = t
            w["Neck"] = 1.0 - t
        elif pname == "neck":
            t = smoothstep(1.455, 1.525, p.z)
            w["Head"] = smoothstep(0.55, 1.0, t) * 0.55
            w["Chest"] = (1.0 - smoothstep(0.0, 0.45, t)) * 0.65
            w["Neck"] = max(0.0, 1.0 - w["Head"] - w["Chest"])
        elif pname == "torso":
            if p.z < 0.94:
                t = smoothstep(0.84, 0.97, p.z)
                w["Spine"] = t
                w["Hips"] = 1.0 - t
            elif p.z < 1.15:
                t = smoothstep(0.97, 1.17, p.z)
                w["Chest"] = t
                w["Spine"] = 1.0 - t
            else:
                w["Chest"] = 1.0
                # Soft pull near shoulders (only Shoulder bone, never UpperArm) to avoid armpit spikes
                if abs(p.x) > 0.165 and p.z > 1.25:
                    side = "L" if p.x > 0 else "R"
                    st = smoothstep(0.165, 0.220, abs(p.x)) * smoothstep(1.25, 1.40, p.z) * 0.40
                    w[f"Shoulder.{side}"] = st
                    w["Chest"] = 1.0 - st
        elif pname == "pelvis":
            t = smoothstep(0.74, 0.86, p.z)
            w["Hips"] = 0.65 + 0.35 * t
            # Slight upper-leg follow-through on outer hips
            if p.z < 0.79 and abs(p.x) > 0.04:
                side = "L" if p.x > 0 else "R"
                lt = (1.0 - smoothstep(0.72, 0.79, p.z)) * smoothstep(0.04, 0.12, abs(p.x)) * 0.45
                w[f"UpperLeg.{side}"] = lt
                w["Hips"] = 1.0 - lt
        elif pname in ("arm_L", "arm_R"):
            side = "L" if pname.endswith("_L") else "R"
            # Axial projection along actual arm bone segments eliminates diagonal shoulder spikes!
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
                t = smoothstep(-0.045, 0.055, s_ua)
                w[f"Shoulder.{side}"] = 1.0 - t
                w[f"UpperArm.{side}"] = t
            elif s_ua < L_ua - 0.05 or s_fa < -0.045:
                w[f"UpperArm.{side}"] = 1.0
            elif s_fa < 0.045:
                t = smoothstep(-0.045, 0.045, s_fa)
                w[f"UpperArm.{side}"] = 1.0 - t
                w[f"ForeArm.{side}"] = t
            elif s_fa < L_fa - 0.035:
                w[f"ForeArm.{side}"] = 1.0
            else:
                t = smoothstep(L_fa - 0.035, L_fa + 0.015, s_fa)
                w[f"ForeArm.{side}"] = 1.0 - t
                w[f"Hand.{side}"] = t
        elif pname in ("hand_L", "hand_R"):
            side = "L" if pname.endswith("_L") else "R"
            t = smoothstep(0.845, 0.875, p.z)
            w[f"ForeArm.{side}"] = t * 0.25
            w[f"Hand.{side}"] = 1.0 - t * 0.25
        elif pname in ("leg_L", "leg_R"):
            side = "L" if pname.endswith("_L") else "R"
            if p.z > 0.68:
                t = smoothstep(0.68, 0.77, p.z)
                w["Hips"] = t * 0.45
                w[f"UpperLeg.{side}"] = 1.0 - t * 0.45
            elif p.z > 0.36:
                t = smoothstep(0.37, 0.49, p.z)
                w[f"UpperLeg.{side}"] = t
                w[f"LowerLeg.{side}"] = 1.0 - t
            else:
                t = smoothstep(0.14, 0.19, p.z)
                w[f"LowerLeg.{side}"] = t
                w[f"Foot.{side}"] = 1.0 - t
        elif pname in ("boot_L", "boot_R"):
            side = "L" if pname.endswith("_L") else "R"
            if p.z > 0.13:
                t = smoothstep(0.13, 0.175, p.z)
                w[f"LowerLeg.{side}"] = t * 0.35
                w[f"Foot.{side}"] = 1.0 - t * 0.35
            elif p.y < -0.055:
                t = smoothstep(-0.055, -0.105, p.y)
                w[f"Toe.{side}"] = t * 0.85
                w[f"Foot.{side}"] = 1.0 - t * 0.85
            else:
                w[f"Foot.{side}"] = 1.0

        # Normalize & keep top 4
        items = [(k, val) for k, val in w.items() if val > 1e-4]
        items.sort(key=lambda kv: -kv[1])
        items = items[:4]
        total = sum(val for _, val in items)
        if total > 0:
            for k, val in items:
                vgroups[k].add([v.index], val / total, "REPLACE")


# ---------------------------------------------------------------------------
# World-Space Rotation Helpers + Analytical 2-Bone Leg IK for Foot Grounding
# ---------------------------------------------------------------------------
def get_rest_data(arm_obj):
    rest_mats = {}
    rest_heads = {}
    rest_tails = {}
    for b in arm_obj.data.bones:
        rest_mats[b.name] = b.matrix_local.to_3x3().copy()
        rest_heads[b.name] = b.head_local.copy()
        rest_tails[b.name] = b.tail_local.copy()
    return rest_mats, rest_heads, rest_tails


def pose_bone_world_delta(pb, rest_mats, world_rot_mat, parent_world_rot_mat=None):
    """
    Set pose_bone rotation_quaternion so its bone frame achieves world_rot_mat @ rest_mat,
    given parent's total world rotation delta (default Identity).
    """
    if parent_world_rot_mat is None:
        parent_world_rot_mat = Matrix.Identity(3)
    R_rest = rest_mats[pb.name]
    R_target = world_rot_mat @ R_rest
    # For bone matrix in pose space:
    # M_pose = M_parent_pose @ M_parent_rest^-1 @ M_rest @ M_basis
    # -> R_basis = R_rest^-1 @ (parent_world_rot_mat^-1 @ R_target)
    #            = R_rest^-1 @ parent_world_rot_mat^-1 @ world_rot_mat @ R_rest
    R_basis = R_rest.transposed() @ (parent_world_rot_mat.transposed() @ world_rot_mat) @ R_rest
    pb.rotation_mode = "QUATERNION"
    pb.rotation_quaternion = R_basis.to_quaternion().normalized()
    return world_rot_mat


def euler_mat(rx_deg=0.0, ry_deg=0.0, rz_deg=0.0):
    """World-space rotation matrix (XYZ degrees in Blender +X left, -Y front, +Z up)."""
    return Euler((math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg)), "XYZ").to_matrix()


def align_vec_mat(src_vec, dst_vec):
    """Shortest-arc rotation matrix taking src_vec onto dst_vec."""
    s = src_vec.normalized()
    d = dst_vec.normalized()
    return s.rotation_difference(d).to_matrix()


def solve_leg_ik(hip_pos, foot_pos, knee_pole_dir, l1, l2):
    """
    Analytical 2-bone IK returning world knee position.
    """
    to_foot = foot_pos - hip_pos
    dist = to_foot.length
    max_reach = l1 + l2 - 0.002
    min_reach = abs(l1 - l2) + 0.02
    dist = max(min_reach, min(max_reach, dist))
    dir_hf = to_foot.normalized()

    # Law of cosines for angle at hip
    cos_a = (l1 * l1 + dist * dist - l2 * l2) / (2.0 * l1 * dist)
    cos_a = max(-1.0, min(1.0, cos_a))
    sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))

    # Build orthonormal bend plane using knee_pole_dir
    bend = knee_pole_dir - dir_hf * knee_pole_dir.dot(dir_hf)
    if bend.length < 1e-5:
        bend = Vector((0.0, -1.0, 0.0))
    bend.normalize()

    knee_pos = hip_pos + (dir_hf * cos_a + bend * sin_a) * l1
    return knee_pos


def set_arm_aim(arm_obj, rest_mats, rest_heads, rest_tails, side, upper_dir, fore_dir, hand_dir, hand_twist_deg, chest_wrot, shoulder_lift_deg=0.0):
    """Aim Shoulder -> UpperArm -> ForeArm -> Hand directly in world directions (smooth wrist inheritance)."""
    pb_sh = arm_obj.pose.bones[f"Shoulder.{side}"]
    pb_ua = arm_obj.pose.bones[f"UpperArm.{side}"]
    pb_fa = arm_obj.pose.bones[f"ForeArm.{side}"]
    pb_ha = arm_obj.pose.bones[f"Hand.{side}"]

    # Optional natural clavicle shrug when lifting arm (+Y axis: +X left lifts on -ry, -X right lifts on +ry)
    sh_delta = Matrix.Identity(3)
    if abs(shoulder_lift_deg) > 1e-3:
        lift_sign = -1.0 if side == "L" else 1.0
        sh_delta = Matrix.Rotation(math.radians(shoulder_lift_deg * lift_sign), 3, "Y")
    sh_wrot = pose_bone_world_delta(pb_sh, rest_mats, sh_delta @ chest_wrot, chest_wrot)

    ua_rest_vec = rest_tails[pb_ua.name] - rest_heads[pb_ua.name]
    ua_wrot = align_vec_mat(ua_rest_vec, Vector(upper_dir))
    pose_bone_world_delta(pb_ua, rest_mats, ua_wrot, sh_wrot)

    fa_rest_vec = rest_tails[pb_fa.name] - rest_heads[pb_fa.name]
    fa_wrot = align_vec_mat(fa_rest_vec, Vector(fore_dir))
    pose_bone_world_delta(pb_fa, rest_mats, fa_wrot, ua_wrot)

    # Compute hand rotation relative to forearm so raised hands inherit roll smoothly without 180-deg flip!
    ha_rest_vec = rest_tails[pb_ha.name] - rest_heads[pb_ha.name]
    ha_inherited = fa_wrot @ ha_rest_vec
    ha_wrot = align_vec_mat(ha_inherited, Vector(hand_dir)) @ fa_wrot
    if abs(hand_twist_deg) > 1e-3:
        twist = Matrix.Rotation(math.radians(hand_twist_deg), 3, Vector(hand_dir).normalized())
        ha_wrot = twist @ ha_wrot
    pose_bone_world_delta(pb_ha, rest_mats, ha_wrot, fa_wrot)


def set_leg_ik_pose(
    arm_obj,
    rest_mats,
    rest_heads,
    rest_tails,
    side,
    hips_loc,
    hips_wrot,
    foot_target_world,
    knee_pole_dir=(0.0, -1.0, 0.0),
    foot_pitch_deg=0.0,
    foot_yaw_deg=0.0,
    toe_bend_deg=0.0,
    foot_roll_deg=0.0,
):
    """Apply analytical 2-bone leg IK so foot stays planted accurately on ground."""
    pb_ul = arm_obj.pose.bones[f"UpperLeg.{side}"]
    pb_ll = arm_obj.pose.bones[f"LowerLeg.{side}"]
    pb_ft = arm_obj.pose.bones[f"Foot.{side}"]
    pb_to = arm_obj.pose.bones[f"Toe.{side}"]

    hips_rest_h = rest_heads["Hips"]
    hip_joint_rest = rest_heads[pb_ul.name]
    hip_joint_world = hips_rest_h + hips_loc + hips_wrot @ (hip_joint_rest - hips_rest_h)

    l1 = (rest_tails[pb_ul.name] - rest_heads[pb_ul.name]).length
    l2 = (rest_tails[pb_ll.name] - rest_heads[pb_ll.name]).length

    knee_world = solve_leg_ik(hip_joint_world, Vector(foot_target_world), Vector(knee_pole_dir), l1, l2)
    ul_vec = knee_world - hip_joint_world
    ll_vec = Vector(foot_target_world) - knee_world

    ul_rest = rest_tails[pb_ul.name] - rest_heads[pb_ul.name]
    ll_rest = rest_tails[pb_ll.name] - rest_heads[pb_ll.name]

    ul_wrot = align_vec_mat(ul_rest, ul_vec)
    pose_bone_world_delta(pb_ul, rest_mats, ul_wrot, hips_wrot)

    ll_wrot = align_vec_mat(ll_rest, ll_vec)
    pose_bone_world_delta(pb_ll, rest_mats, ll_wrot, ul_wrot)

    # Keep foot flat (or pitched/rolled to match tilted skateboard deck) in world space
    ft_wrot = euler_mat(foot_pitch_deg, foot_roll_deg, foot_yaw_deg)
    pose_bone_world_delta(pb_ft, rest_mats, ft_wrot, ll_wrot)

    to_wrot = euler_mat(foot_pitch_deg + toe_bend_deg, foot_roll_deg, foot_yaw_deg)
    pose_bone_world_delta(pb_to, rest_mats, to_wrot, ft_wrot)


def apply_pose(arm_obj, rest_mats, rest_heads, rest_tails, params):
    """Apply a complete character pose dict to arm_obj."""
    hips_loc = Vector(params.get("hips_loc", (0.0, 0.0, 0.0)))
    hips_wrot = euler_mat(*params.get("hips_rot", (0.0, 0.0, 0.0)))
    spine_wrot = hips_wrot @ euler_mat(*params.get("spine_rot", (0.0, 0.0, 0.0)))
    chest_wrot = spine_wrot @ euler_mat(*params.get("chest_rot", (0.0, 0.0, 0.0)))
    neck_wrot = chest_wrot @ euler_mat(*params.get("neck_rot", (0.0, 0.0, 0.0)))
    head_wrot = neck_wrot @ euler_mat(*params.get("head_rot", (0.0, 0.0, 0.0)))

    # Set Root neutral
    pb_root = arm_obj.pose.bones["Root"]
    pb_root.location = Vector((0.0, 0.0, 0.0))
    pb_root.rotation_mode = "QUATERNION"
    pb_root.rotation_quaternion = Quaternion((1.0, 0.0, 0.0, 0.0))

    # Hips location in bone-local frame (for Hips, rest bone points +Z, so local Y is world +Z!)
    pb_hips = arm_obj.pose.bones["Hips"]
    pb_hips.location = rest_mats["Hips"].transposed() @ hips_loc
    pose_bone_world_delta(pb_hips, rest_mats, hips_wrot, Matrix.Identity(3))

    pose_bone_world_delta(arm_obj.pose.bones["Spine"], rest_mats, spine_wrot, hips_wrot)
    pose_bone_world_delta(arm_obj.pose.bones["Chest"], rest_mats, chest_wrot, spine_wrot)
    pose_bone_world_delta(arm_obj.pose.bones["Neck"], rest_mats, neck_wrot, chest_wrot)
    pose_bone_world_delta(arm_obj.pose.bones["Head"], rest_mats, head_wrot, neck_wrot)

    # Arms (default relaxed arms-down stance from A-pose)
    arm_L = params.get("arm_L", ((0.16, -0.02, -0.98), (0.06, -0.22, -0.97), (0.02, -0.24, -0.97), 0.0))
    arm_R = params.get("arm_R", ((-0.16, -0.02, -0.98), (-0.06, -0.22, -0.97), (-0.02, -0.24, -0.97), 0.0))
    # Rotate arm aim vectors with chest yaw/lean optionally if specified
    if params.get("arms_follow_chest", False):
        arm_L = (chest_wrot @ Vector(arm_L[0]), chest_wrot @ Vector(arm_L[1]), chest_wrot @ Vector(arm_L[2]), arm_L[3])
        arm_R = (chest_wrot @ Vector(arm_R[0]), chest_wrot @ Vector(arm_R[1]), chest_wrot @ Vector(arm_R[2]), arm_R[3])

    set_arm_aim(arm_obj, rest_mats, rest_heads, rest_tails, "L", *arm_L, chest_wrot, params.get("shoulder_lift_L", 0.0))
    set_arm_aim(arm_obj, rest_mats, rest_heads, rest_tails, "R", *arm_R, chest_wrot, params.get("shoulder_lift_R", 0.0))

    # Feet IK (rest ankle positions at z=0.125)
    foot_L = params.get("foot_L", (0.122, 0.018, 0.125))
    foot_R = params.get("foot_R", (-0.122, 0.018, 0.125))
    pole_L = params.get("pole_L", (0.20, -1.0, 0.0))
    pole_R = params.get("pole_R", (-0.20, -1.0, 0.0))
    fp_L = params.get("foot_pitch_L", 0.0)
    fp_R = params.get("foot_pitch_R", 0.0)
    fy_L = params.get("foot_yaw_L", 0.0)
    fy_R = params.get("foot_yaw_R", 0.0)
    tb_L = params.get("toe_bend_L", 0.0)
    tb_R = params.get("toe_bend_R", 0.0)
    fr_L = params.get("foot_roll_L", 0.0)
    fr_R = params.get("foot_roll_R", 0.0)

    set_leg_ik_pose(arm_obj, rest_mats, rest_heads, rest_tails, "L", hips_loc, hips_wrot, foot_L, pole_L, fp_L, fy_L, tb_L, fr_L)
    set_leg_ik_pose(arm_obj, rest_mats, rest_heads, rest_tails, "R", hips_loc, hips_wrot, foot_R, pole_R, fp_R, fy_R, tb_R, fr_R)


def keyframe_all_bones(arm_obj, frame):
    for pb in arm_obj.pose.bones:
        if pb.name == "Root":
            continue
        pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
        if pb.name == "Hips":
            pb.keyframe_insert(data_path="location", frame=frame)


def build_animations(arm_obj):
    rest_mats, rest_heads, rest_tails = get_rest_data(arm_obj)
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()

    actions = {}

    def make_action(name, n_frames, pose_fn, step=3):
        act = bpy.data.actions.new(name=name)
        act.use_fake_user = True
        arm_obj.animation_data.action = act
        frames = list(range(1, n_frames + 1, step))
        if frames[-1] != n_frames:
            frames.append(n_frames)
        for f in frames:
            t = (f - 1) / float(n_frames - 1) if n_frames > 1 else 0.0
            apply_pose(arm_obj, rest_mats, rest_heads, rest_tails, pose_fn(t))
            keyframe_all_bones(arm_obj, f)
        # Ensure clean linear/smooth interpolation
        for fc in act.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "LINEAR"  # Dense 3-frame sampling gives crisp PS1 motion & zero overshoot!
        actions[name] = (act, n_frames)
        print(f"[anim] Built {name}: {n_frames} frames ({n_frames/30.0:.2f}s)")

    # 1. Idle (96 frames / 3.2s): warm, relaxed breathing + micro sway + gentle head tilt
    def pose_idle(t):
        a = t * 2.0 * math.pi
        breath = math.sin(a * 2.0)
        sway = math.sin(a)
        return {
            "hips_loc": (0.014 * sway, 0.0, -0.014 + 0.008 * breath),
            "hips_rot": (1.5 * breath, 2.0 * sway, 2.5 * sway),
            "spine_rot": (1.5 * breath, -1.2 * sway, -1.0 * sway),
            "chest_rot": (-2.0 * breath, -0.8 * sway, 2.0 * math.sin(a + 0.4)),
            "neck_rot": (0.0, 0.0, 0.0),
            "head_rot": (-2.5 * breath + 2.0 * math.sin(a), 3.0 * sway, 5.5 * math.sin(a + 0.6)),
            "arm_L": ((0.14 + 0.02 * breath, -0.02, -0.99), (0.06, -0.26 - 0.04 * breath, -0.96), (0.02, -0.22, -0.97), 0.0),
            "arm_R": ((-0.14 - 0.02 * breath, -0.02, -0.99), (-0.06, -0.26 - 0.04 * breath, -0.96), (-0.02, -0.22, -0.97), 0.0),
            "arms_follow_chest": True,
            "foot_L": (0.125, 0.018, 0.125),
            "foot_R": (-0.125, 0.018, 0.125),
        }

    # 2. Wave (72 frames / 2.4s): cheerful smiling & waving with right hand raised!
    #    Note: -X is character's right (viewer's left in front view).
    def pose_wave(t):
        a = t * 2.0 * math.pi
        wave_osc = math.sin(a * 3.0)
        bounce = abs(math.sin(a * 3.0))
        # Keep hand cheerfully up waving for whole seamless loop
        return {
            "hips_loc": (-0.016 + 0.010 * wave_osc, 0.0, -0.018 + 0.012 * bounce),
            "hips_rot": (0.0, -2.5 + 2.0 * wave_osc, 3.0),
            "spine_rot": (0.0, -3.5 - 1.5 * wave_osc, -2.0),
            "chest_rot": (-3.0, -4.5 - 2.0 * wave_osc, -3.0),
            "neck_rot": (0.0, 2.0, 0.0),
            "head_rot": (-4.0 + 3.0 * bounce, 6.0 + 3.0 * wave_osc, 5.0),
            # Right arm (-X) raised comfortably beside head with natural clavicle lift & open forward palm
            "shoulder_lift_R": 20.0,
            "arm_R": (
                (-0.76, -0.22, 0.61),
                (-0.14 + 0.24 * wave_osc, -0.14, 0.97),
                (-0.16 + 0.30 * wave_osc, -0.12, 0.96),
                52.0,
            ),
            # Left arm (+X) relaxed friendly at side
            "arm_L": ((0.20, -0.04, -0.97), (0.08, -0.32, -0.94), (0.04, -0.30, -0.95), 0.0),
            "arms_follow_chest": False,
            "foot_L": (0.130, 0.018, 0.125),
            "foot_R": (-0.125, 0.018, 0.125),
        }

    # 3. Thinking (120 frames / 4.0s): chin-resting thoughtful pose with left arm supporting right elbow
    def pose_thinking(t):
        a = t * 2.0 * math.pi
        nod = math.sin(a * 2.0)
        shift = math.sin(a)
        return {
            "hips_loc": (0.018 + 0.012 * shift, 0.008, -0.022 + 0.005 * nod),
            "hips_rot": (2.0, 3.0 * shift, -3.5),
            "spine_rot": (4.0 + 1.5 * nod, -1.5 * shift, 2.0),
            "chest_rot": (4.0, -3.0, 3.0),
            "neck_rot": (4.0, 3.0, 0.0),
            # Thoughtful tilted head looking slightly up-right
            "head_rot": (-6.0 + 4.0 * nod, -8.5 + 3.0 * shift, -11.0 + 4.0 * shift),
            # Right arm (-X) elbow tucked forward-down so enlarged fingertips rest cleanly below chin/smile
            "arm_R": (
                (0.22, -0.88, -0.46),
                (0.26, 0.24, 0.78),
                (0.18, 0.22, 0.84),
                0.0,
            ),
            # Left arm (+X) folded across waist supporting right elbow
            "arm_L": (
                (-0.10, -0.78, -0.62),
                (-0.98, -0.10, 0.14),
                (-0.95, 0.05, 0.24),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (0.122, 0.018, 0.125),
            "foot_R": (-0.130, 0.002, 0.125),
        }

    # 4. Waiting (108 frames / 3.6s): friendly clasped hands in front + gentle sway & toe-tap!
    def pose_waiting(t):
        a = t * 2.0 * math.pi
        tap = max(0.0, math.sin(a * 4.0))
        sway = math.sin(a)
        bob = math.sin(a * 2.0)
        return {
            "hips_loc": (0.022 + 0.010 * sway, 0.0, -0.018 + 0.008 * tap),
            "hips_rot": (0.0, 4.0 + 1.5 * sway, -2.5),
            "spine_rot": (1.5, -2.5, 1.5),
            "chest_rot": (-1.5 + 1.2 * bob, -1.5, 2.0 * sway),
            "neck_rot": (0.0, 0.0, 0.0),
            "head_rot": (1.5 * bob, 4.0 * sway, 12.0 * math.sin(a)),
            # Hands gently clasped together in front of sweater hem (right hand nested slightly ahead of left)
            "arm_L": ((0.10, -0.24, -0.96), (-0.76, -0.44, -0.48), (-0.88, -0.12, -0.45), 18.0),
            "arm_R": ((-0.10, -0.24, -0.96), (0.76, -0.48, -0.44), (0.88, -0.08, -0.46), -18.0),
            "arms_follow_chest": False,
            "foot_L": (0.128, 0.018, 0.125),
            "foot_R": (-0.142, -0.010, 0.125 + 0.018 * tap),
            "foot_pitch_R": -16.0 * tap,  # Lift front toe upward cheerfully
            "toe_bend_R": -8.0 * tap,
            "foot_yaw_R": 12.0,
        }

    # 6. ArmSwing (84 frames / 2.8s): playful torso twist & swinging arms (waiting alternate)
    def pose_armswing(t):
        a = t * 2.0 * math.pi
        swing = math.sin(a * 2.0)
        lag = math.sin(a * 2.0 - 0.55)
        bounce = abs(math.cos(a * 2.0))
        twist_rad = math.radians(24.0 * swing)
        # Rotate arm swing around vertical axis with lively forward/back arc
        l_ua = Vector((0.26 + 0.08 * abs(swing), -0.46 * swing, -0.84)).normalized()
        l_fa = Vector((0.18, -0.70 * lag, -0.68)).normalized()
        r_ua = Vector((-0.26 - 0.08 * abs(swing), 0.46 * swing, -0.84)).normalized()
        r_fa = Vector((-0.18, 0.70 * lag, -0.68)).normalized()
        return {
            "hips_loc": (0.024 * swing, 0.0, -0.028 + 0.020 * bounce),
            "hips_rot": (2.0, 2.5 * swing, -10.0 * swing),
            "spine_rot": (2.0, -1.5 * swing, 16.0 * swing),
            "chest_rot": (-2.0, -1.5 * swing, 18.0 * swing),
            "neck_rot": (0.0, 0.0, -10.0 * swing),
            # Head stays smiling & mostly looking forward with cheerful counter-bob
            "head_rot": (-4.0 * bounce, 4.0 * swing, -14.0 * swing),
            "arm_L": (l_ua, l_fa, l_fa, 0.0),
            "arm_R": (r_ua, r_fa, r_fa, 0.0),
            "arms_follow_chest": False,
            "foot_L": (0.145, 0.018, 0.125),
            "foot_R": (-0.145, 0.018, 0.125),
            "foot_yaw_L": -10.0,
            "foot_yaw_R": 10.0,
        }

    # 7. Dashboard (108 frames / 3.6s): leaning in curiously, scanning floating bar charts with magnifying glass
    def pose_dashboard(t):
        a = t * 2.0 * math.pi
        scan = math.sin(a)
        scan_y = math.sin(a * 2.0)
        return {
            "hips_loc": (0.014 * scan, -0.010, -0.018 + 0.008 * math.sin(a * 2.0)),
            "hips_rot": (4.0, 0.0, -4.0 * scan),
            "spine_rot": (5.0, -1.5 * scan, -5.0 * scan),
            "chest_rot": (4.0, -1.0 * scan, -4.0 * scan),
            "neck_rot": (-2.0, 0.0, -2.0 * scan),
            "head_rot": (-4.0 + 3.0 * scan_y, 2.5 * scan, -10.0 * scan),
            # Right arm (-X) holding magnifying glass forward, sweeping smoothly left-to-right across chart bars
            "shoulder_lift_R": 8.0,
            "arm_R": (
                (0.14 - 0.14 * scan, -0.82, -0.54),
                (-0.08 + 0.34 * scan, -0.78, 0.56 + 0.10 * scan_y),
                (-0.06 + 0.22 * scan, -0.68, 0.72 + 0.08 * scan_y),
                12.0,
            ),
            # Left arm (+X) relaxed comfortably slightly forward
            "arm_L": ((0.18, -0.14, -0.97), (0.06, -0.34, -0.93), (0.04, -0.30, -0.95), 0.0),
            "arms_follow_chest": False,
            "foot_L": (0.130, 0.018, 0.125),
            "foot_R": (-0.130, 0.010, 0.125),
        }

    # 8. Aha (90 frames / 3.0s): thoughtful anticipation -> springy eureka pop & upward finger/hand gesture!
    def pose_aha(t):
        def smooth_e(x):
            x = max(0.0, min(1.0, x))
            return x * x * (3.0 - 2.0 * x)

        # Envelope: 0..0.22 thoughtful dip, 0.22..0.36 pop up, 0.36..0.86 hold AHA!, 0.86..1.0 ease back
        if t < 0.22:
            aha = 0.0
            dip = math.sin((t / 0.22) * math.pi)
        elif t < 0.36:
            aha = smooth_e((t - 0.22) / 0.14)
            dip = 0.0
        elif t < 0.86:
            aha = 1.0
            dip = 0.0
        else:
            aha = 1.0 - smooth_e((t - 0.86) / 0.14)
            dip = 0.0

        excite = math.sin(t * 2.0 * math.pi * 4.0) * aha

        # Blend helper for vectors & scalars
        def lerp_v(v0, v1, w):
            return Vector(v0).lerp(Vector(v1), w).normalized()

        ua_R = lerp_v((0.20, -0.84, -0.50), (-0.56, -0.42, 0.71), aha)
        fa_R = lerp_v((0.28, 0.22, 0.80), (-0.10 + 0.06 * excite, -0.24, 0.96), aha)
        ha_R = lerp_v((0.20, 0.20, 0.86), (-0.08 + 0.08 * excite, -0.18, 0.98), aha)

        ua_L = lerp_v((0.14, -0.24, -0.96), (0.42, -0.22, -0.88), aha)
        fa_L = lerp_v((-0.26, -0.46, -0.84), (0.28, -0.58, -0.76), aha)
        ha_L = lerp_v((-0.20, -0.40, -0.88), (0.24, -0.52, -0.82), aha)

        return {
            "hips_loc": (-0.012 * aha, -0.010 * aha, -0.045 * dip + 0.014 * aha + 0.010 * excite),
            "hips_rot": (3.0 * dip - 3.0 * aha, -3.0 * aha, 3.0 * aha),
            "spine_rot": (4.0 * dip - 4.0 * aha, -2.5 * aha, -2.0 * aha),
            "chest_rot": (3.0 * dip - 6.0 * aha, -2.0 * aha, -3.0 * aha),
            "neck_rot": (0.0, 0.0, 0.0),
            "head_rot": (8.0 * dip - 10.0 * aha + 2.5 * excite, 4.0 * aha, 5.0 * aha),
            "shoulder_lift_R": 18.0 * aha,
            "arm_R": (ua_R, fa_R, ha_R, 45.0 * aha),
            "arm_L": (ua_L, fa_L, ha_L, 0.0),
            "arms_follow_chest": False,
            "foot_L": (0.132, 0.018, 0.125),
            "foot_R": (-0.132, 0.018, 0.125),
        }

    # 9. Notes (108 frames / 3.6s): holding open notebook in left hand, scribbling notes with pencil in right hand
    def pose_notes(t):
        a = t * 2.0 * math.pi
        scribble = math.sin(a * 6.0)
        line_step = math.cos(a * 2.0)
        nod = math.sin(a * 3.0)
        return {
            "hips_loc": (0.008 * math.sin(a), 0.0, -0.016 + 0.005 * nod),
            "hips_rot": (2.0, 2.0, 3.0),
            "spine_rot": (4.0, 1.5, 2.0),
            "chest_rot": (5.0, 1.5, 2.0),
            "neck_rot": (6.0, 0.0, 2.0),
            "head_rot": (16.0 + 3.0 * nod, -4.0 * scribble * 0.4, 6.0),
            # Left arm (+X) cradling open notebook steadily in front of lower chest
            "arm_L": (
                (0.14, -0.48, -0.86),
                (-0.52, -0.80, 0.28),
                (-0.58, -0.78, 0.22),
                -24.0,
            ),
            # Right arm (-X) holding pencil angled onto right page, scribbling across lines
            "arm_R": (
                (0.10, -0.56, -0.82),
                (0.52 + 0.09 * scribble, -0.76, 0.22 + 0.05 * line_step),
                (0.56 + 0.14 * scribble, -0.72, 0.18 + 0.06 * line_step),
                16.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (0.128, 0.018, 0.125),
            "foot_R": (-0.128, 0.018, 0.125),
        }

    # 10. Whiteboard (144 frames / 4.8s): idea spark -> turns to whiteboard on viewer's left (-X) drawing flow diagram
    def pose_whiteboard(t):
        a = t * 2.0 * math.pi
        def smooth_e(x):
            x = max(0.0, min(1.0, x))
            return x * x * (3.0 - 2.0 * x)

        # Drawing progress synced with canvas flow diagram:
        # 0.00..0.20 idea spark near chin, 0.20..0.90 drawing flow nodes top-left -> bottom-right, 0.90..1.00 proud nod
        if t < 0.20:
            draw_w = 0.0
            p_x, p_z = 0.0, 0.0
        elif t < 0.90:
            draw_p = (t - 0.20) / 0.70
            draw_w = min(1.0, smooth_e(draw_p * 6.0))
            # Sweep across board: top -> middle diamond -> left/right branches -> bottom goal
            p_x = math.sin(draw_p * math.pi * 4.0) * 0.24
            p_z = 0.30 - draw_p * 0.42 + math.sin(draw_p * math.pi * 6.0) * 0.06
        else:
            back_p = (t - 0.90) / 0.10
            draw_w = 1.0 - smooth_e(back_p)
            p_x, p_z = 0.0, -0.10

        def lerp_v(v0, v1, w):
            return Vector(v0).lerp(Vector(v1), w).normalized()

        # Idea spark pose vs drawing-on-board (-X viewer's left) pose
        ua_R = lerp_v((-0.26, -0.78, -0.56), (-0.72 + p_x * 0.35, -0.56, -0.18 + p_z * 0.7), draw_w)
        fa_R = lerp_v((0.18, 0.16, 0.92), (-0.64 + p_x * 0.7, -0.62, 0.38 + p_z * 0.8), draw_w)
        ha_R = lerp_v((0.12, 0.14, 0.96), (-0.62 + p_x * 0.8, -0.60, 0.40 + p_z * 0.8), draw_w)

        return {
            "hips_loc": (-0.018 * draw_w, 0.0, -0.018 + 0.008 * math.sin(a * 2.0)),
            "hips_rot": (2.0, -2.0, -14.0 * draw_w),
            "spine_rot": (2.0, 0.0, -10.0 * draw_w),
            "chest_rot": (2.0, 0.0, -14.0 * draw_w),
            "neck_rot": (0.0, 0.0, -6.0 * draw_w),
            "head_rot": (-6.0 * (1.0 - draw_w) + 3.0 * draw_w - 2.0 * p_z, 0.0, -16.0 * draw_w - 6.0 * (1.0 - draw_w)),
            "shoulder_lift_R": 12.0 * draw_w,
            "arm_R": (ua_R, fa_R, ha_R, 10.0 * draw_w),
            "arm_L": ((0.18, -0.08, -0.98), (0.06, -0.28, -0.96), (0.04, -0.24, -0.97), 0.0),
            "arms_follow_chest": False,
            "foot_L": (0.132, 0.022, 0.125),
            "foot_R": (-0.132, 0.006, 0.125),
            "foot_yaw_R": 16.0,
        }

    # 11. Magic (108 frames / 3.6s): waving both hands in opposing mystical arcs conjuring glowing particles!
    def pose_magic(t):
        a = t * 2.0 * math.pi
        s1 = math.sin(a * 2.0)
        c1 = math.cos(a * 2.0)
        sway = math.sin(a)
        bounce = math.sin(a * 2.0)
        # Opposing circular figure-8 conjuring paths for Left (+X) and Right (-X) hands
        l_ua = Vector((0.46 + 0.14 * s1, -0.68 - 0.12 * c1, 0.20 + 0.22 * c1)).normalized()
        l_fa = Vector((-0.18 + 0.34 * c1, -0.78, 0.50 + 0.34 * s1)).normalized()
        l_ha = Vector((-0.16 + 0.42 * c1, -0.70, 0.58 + 0.36 * s1)).normalized()

        r_ua = Vector((-0.46 + 0.14 * s1, -0.68 + 0.12 * c1, 0.20 - 0.22 * c1)).normalized()
        r_fa = Vector((0.18 - 0.34 * c1, -0.78, 0.50 - 0.34 * s1)).normalized()
        r_ha = Vector((0.16 - 0.42 * c1, -0.70, 0.58 - 0.36 * s1)).normalized()

        return {
            "hips_loc": (0.022 * sway, -0.008, -0.026 + 0.016 * bounce),
            "hips_rot": (3.0, 3.0 * sway, 5.0 * sway),
            "spine_rot": (2.0 - 2.0 * bounce, -2.0 * sway, -4.0 * sway),
            "chest_rot": (-2.0 + 3.0 * c1, -2.0 * sway, -6.0 * sway),
            "neck_rot": (0.0, 0.0, 0.0),
            "head_rot": (-6.0 + 4.0 * s1, 4.0 * sway, 8.0 * math.sin(a * 2.0)),
            "shoulder_lift_L": 12.0,
            "shoulder_lift_R": 12.0,
            "arm_L": (l_ua, l_fa, l_ha, -30.0 + 18.0 * s1),
            "arm_R": (r_ua, r_fa, r_ha, 30.0 - 18.0 * s1),
            "arms_follow_chest": False,
            "foot_L": (0.148, 0.018, 0.125),
            "foot_R": (-0.148, 0.018, 0.125),
            "foot_yaw_L": -10.0,
            "foot_yaw_R": 10.0,
        }

    # 12. Talk (108 frames / 3.6s): holding microphone near mouth + gesturing & clicking slide clicker!
    def pose_talk(t):
        a = t * 2.0 * math.pi
        talk_bob = math.sin(a * 6.0)
        pan = math.sin(a)
        # Two crisp slide-clicker pulses around t=0.35 and t=0.78
        click1 = math.exp(-((t - 0.35) / 0.055) ** 2)
        click2 = math.exp(-((t - 0.78) / 0.055) ** 2)
        click = min(1.0, click1 + click2)

        return {
            "hips_loc": (0.016 * pan, 0.0, -0.016 + 0.008 * abs(talk_bob)),
            "hips_rot": (1.0, 2.0 * pan, 4.0 * pan),
            "spine_rot": (1.0, -1.0 * pan, 5.0 * pan),
            "chest_rot": (-2.0 + 1.5 * talk_bob, -1.0 * pan, 6.0 * pan),
            "neck_rot": (0.0, 0.0, 0.0),
            "head_rot": (-2.0 + 4.0 * talk_bob, 3.0 * pan, 14.0 * pan),
            # Left arm (+X) holding handheld microphone steadily near chin/mouth
            "arm_L": (
                (0.14, -0.54, -0.83),
                (-0.34, -0.34 + 0.04 * talk_bob, 0.88),
                (-0.28, -0.26, 0.92),
                -15.0,
            ),
            # Right arm (-X) holding slide clicker, gesturing warmly & pressing forward on click beats
            "arm_R": (
                (-0.32 - 0.08 * click, -0.46 - 0.34 * click, -0.82 + 0.16 * click),
                (-0.18 + 0.22 * pan, -0.80 - 0.16 * click, -0.18 + 0.42 * click + 0.18 * talk_bob),
                (-0.16 + 0.18 * pan, -0.86 - 0.12 * click, -0.10 + 0.46 * click + 0.14 * talk_bob),
                12.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (0.132, 0.018, 0.125),
            "foot_R": (-0.132, 0.012, 0.125),
        }

    # 13. Showcase (78 frames / 2.6s): warm short presenting gesture to his left (viewer's right, +X)
    def pose_showcase(t):
        a = t * 2.0 * math.pi
        pulse = math.sin(a * 2.0)
        bounce = pulse * 0.009
        return {
            "hips_loc": (-0.236, -0.008, -0.018 + bounce),
            "hips_rot": (0.0, 0.0, 6.0),
            "spine_rot": (0.0, 0.0, 5.0),
            "chest_rot": (-2.0, 0.0, 12.0),
            "neck_rot": (0.0, 0.0, 2.0),
            # Glance happily between the presented page (+X) and smiling at the viewer
            "head_rot": (-3.0 + 2.0 * math.sin(a * 2.0), 3.0, 14.0 + 10.0 * math.cos(a)),
            "shoulder_lift_L": 10.0,
            "arm_L": (
                (0.86, -0.34, -0.36 + 0.07 * pulse),
                (0.90, -0.34, 0.24 + 0.09 * pulse),
                (0.92, -0.28, 0.28 + 0.11 * pulse),
                -48.0,
            ),
            "arm_R": (
                (0.14, -0.62, -0.77),
                (0.68, -0.66, -0.28 + 0.05 * pulse),
                (0.76, -0.58, -0.22 + 0.05 * pulse),
                12.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (-0.115, 0.010, 0.125),
            "foot_R": (-0.392, 0.022, 0.125),
            "foot_yaw_L": -16.0,
            "foot_yaw_R": 6.0,
        }

    # 14. ShowcaseLeft (78 frames / 2.6s): mirrored presenting gesture to his right (viewer's left, -X)
    def pose_showcase_left(t):
        a = t * 2.0 * math.pi
        pulse = math.sin(a * 2.0)
        bounce = pulse * 0.009
        return {
            "hips_loc": (0.236, -0.008, -0.018 + bounce),
            "hips_rot": (0.0, 0.0, -6.0),
            "spine_rot": (0.0, 0.0, -5.0),
            "chest_rot": (-2.0, 0.0, -12.0),
            "neck_rot": (0.0, 0.0, -2.0),
            # Glance happily between the presented logos (-X) and smiling at the viewer
            "head_rot": (-3.0 + 2.0 * math.sin(a * 2.0), -3.0, -14.0 - 10.0 * math.cos(a)),
            "shoulder_lift_R": 10.0,
            "arm_R": (
                (-0.86, -0.34, -0.36 + 0.07 * pulse),
                (-0.90, -0.34, 0.24 + 0.09 * pulse),
                (-0.92, -0.28, 0.28 + 0.11 * pulse),
                48.0,
            ),
            "arm_L": (
                (-0.14, -0.62, -0.77),
                (-0.68, -0.66, -0.28 + 0.05 * pulse),
                (-0.76, -0.58, -0.22 + 0.05 * pulse),
                -12.0,
            ),
            "arms_follow_chest": False,
            "foot_R": (0.115, 0.010, 0.125),
            "foot_L": (0.392, 0.022, 0.125),
            "foot_yaw_R": 16.0,
            "foot_yaw_L": -6.0,
        }

    make_action("Idle", 97, pose_idle)
    make_action("Wave", 73, pose_wave)
    make_action("Thinking", 121, pose_thinking)
    make_action("Waiting", 109, pose_waiting)
    make_action("ArmSwing", 85, pose_armswing)
    make_action("Dashboard", 109, pose_dashboard)
    make_action("Aha", 91, pose_aha)
    make_action("Notes", 109, pose_notes)
    make_action("Whiteboard", 145, pose_whiteboard)
    make_action("Magic", 109, pose_magic)
    make_action("Talk", 109, pose_talk)
    make_action("Showcase", 79, pose_showcase)
    make_action("ShowcaseLeft", 79, pose_showcase_left)

    # Set NLA tracks cleanly so glTF exporter picks up every single Action deterministically
    arm_obj.animation_data.action = actions["Idle"][0]
    for name, (act, n_frames) in actions.items():
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 1, act)
        strip.action_frame_start = 1
        strip.action_frame_end = n_frames
        track.mute = True  # Mute while rendering single poses via active action

    return actions, (rest_mats, rest_heads, rest_tails)


def set_nla_tracks(arm_obj, actions, track_names, mute=False):
    nla_tracks = arm_obj.animation_data.nla_tracks
    while len(nla_tracks) > 0:
        nla_tracks.remove(nla_tracks[0])
    for name in track_names:
        act, n_frames = actions[name]
        track = nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 1, act)
        strip.action_frame_start = 1
        strip.action_frame_end = n_frames
        track.mute = mute


# ---------------------------------------------------------------------------
# Headless Cycles CPU Rendering & Contact Sheets
# ---------------------------------------------------------------------------
def setup_render_scene(scene, res_x=480, res_y=640, samples=20):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.045, 0.25, 0.21, 1.0)  # Teal studio like reference video
        bg.inputs["Strength"].default_value = 0.85

    # Ground plane with subtle dark grid feel
    bpy.ops.mesh.primitive_plane_add(size=8.0, location=(0.0, 0.0, 0.0))
    ground = bpy.context.active_object
    ground.name = "Preview_Ground"
    gmat = bpy.data.materials.new("GroundMat")
    gmat.use_nodes = True
    gbsdf = gmat.node_tree.nodes["Principled BSDF"]
    gbsdf.inputs["Base Color"].default_value = (0.03, 0.19, 0.16, 1.0)
    gbsdf.inputs["Roughness"].default_value = 0.95
    ground.data.materials.append(gmat)

    # Studio Lights (warm key + cool teal rim + soft fill)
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

    key = add_light("Key", "SUN", (2.0, -3.0, 4.0), (52, 0, -28), 3.0, (1.0, 0.97, 0.92))
    rim = add_light("Rim", "SUN", (-2.0, 3.0, 3.0), (60, 0, 145), 1.6, (0.65, 0.95, 1.0))
    fill = add_light("Fill", "AREA", (0.0, -2.5, 1.2), (82, 0, 0), 35.0, (0.90, 0.95, 1.0), size=2.5)

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 55.0
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    return cam_obj, ground, [key, rim, fill]


def point_camera(cam_obj, loc, target):
    cam_obj.location = Vector(loc)
    direction = Vector(target) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def load_png_as_array(path):
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size[0], img.size[1]
    arr = np.array(img.pixels[:], dtype=np.float32).reshape((h, w, 4))
    arr = np.flipud(arr).copy()
    bpy.data.images.remove(img)
    return arr


def save_array_as_png(arr_topdown, path):
    h, w, c = arr_topdown.shape
    img = bpy.data.images.new(os.path.basename(path), width=w, height=h, alpha=(c == 4))
    if c == 3:
        rgba = np.ones((h, w, 4), dtype=np.float32)
        rgba[:, :, :3] = np.flipud(arr_topdown)
    else:
        rgba = np.flipud(arr_topdown)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


def make_contact_sheet(paths, cols, rows, out_path, pad=8, bg=(0.04, 0.14, 0.12, 1.0)):
    tiles = [load_png_as_array(p) for p in paths]
    th, tw, _ = tiles[0].shape
    W = cols * tw + (cols + 1) * pad
    H = rows * th + (rows + 1) * pad
    canvas = np.zeros((H, W, 4), dtype=np.float32)
    canvas[:, :] = bg
    for idx, tile in enumerate(tiles):
        r = idx // cols
        c = idx % cols
        y0 = pad + r * (th + pad)
        x0 = pad + c * (tw + pad)
        canvas[y0 : y0 + th, x0 : x0 + tw] = tile
    save_array_as_png(canvas, out_path)


def render_verification_sheets(scene, mesh_obj, arm_obj, actions):
    cam_obj, ground, lights = setup_render_scene(scene, res_x=420, res_y=560, samples=16)
    tmp_files = []

    def render_to(name):
        p = os.path.join(RENDER_DIR, name)
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        tmp_files.append(p)
        return p

    # 1. Turnaround sheet (Front, 3/4, Left Side, Back) in Idle pose mid-frame
    arm_obj.animation_data.action = actions["Idle"][0]
    scene.frame_set(24)
    target = (0.0, 0.0, 0.90)
    turn_paths = []
    for label, loc in [
        ("tmp_t0.png", (0.0, -3.55, 1.02)),
        ("tmp_t1.png", (2.35, -2.65, 1.05)),
        ("tmp_t2.png", (3.55, 0.0, 1.02)),
        ("tmp_t3.png", (0.0, 3.55, 1.02)),
    ]:
        point_camera(cam_obj, loc, target)
        turn_paths.append(render_to(label))
    make_contact_sheet(turn_paths, 4, 1, os.path.join(RENDER_DIR, "turnaround.png"))

    # 2. Wireframe overlay sheet (Front & 3/4)
    wire_mod = mesh_obj.modifiers.new("WireOverlay", "WIREFRAME")
    wire_mod.use_replace = False
    wire_mod.thickness = 0.0045
    wire_mod.offset = 1.0
    wire_mod.material_offset = 1
    wmat = bpy.data.materials.new("WireMat")
    wmat.use_nodes = True
    wbsdf = wmat.node_tree.nodes["Principled BSDF"]
    wbsdf.inputs["Base Color"].default_value = (0.03, 0.03, 0.04, 1.0)
    wbsdf.inputs["Roughness"].default_value = 0.95
    mesh_obj.data.materials.append(wmat)

    wire_paths = []
    for label, loc in [
        ("tmp_w0.png", (0.0, -3.45, 1.02)),
        ("tmp_w1.png", (2.20, -2.55, 1.08)),
    ]:
        point_camera(cam_obj, loc, target)
        wire_paths.append(render_to(label))
    make_contact_sheet(wire_paths, 2, 1, os.path.join(RENDER_DIR, "wireframe.png"))

    mesh_obj.modifiers.remove(wire_mod)
    mesh_obj.data.materials.pop(index=1)
    bpy.data.materials.remove(wmat)

    # 3. Poses contact sheet (3x2 grid of non-prop animations at peak frames)
    pose_specs = [
        ("Idle", 24, (1.1, -3.35, 1.00)),
        ("Wave", 14, (0.9, -3.35, 1.02)),
        ("Thinking", 32, (1.25, -3.15, 1.08)),
        ("Waiting", 18, (1.15, -3.35, 1.00)),
        ("ArmSwing", 12, (1.30, -3.35, 1.02)),
        ("Showcase", 39, (0.0, -3.45, 1.05)),
    ]
    pose_paths = []
    for idx, (aname, fnum, cam_loc) in enumerate(pose_specs):
        arm_obj.animation_data.action = actions[aname][0]
        scene.frame_set(fnum)
        point_camera(cam_obj, cam_loc, (0.0, 0.0, 0.90))
        pose_paths.append(render_to(f"tmp_p{idx}.png"))
    make_contact_sheet(pose_paths, 3, 2, os.path.join(RENDER_DIR, "poses_sheet.png"))

    # 4. Prop animations contact sheet (3x2 grid of Dashboard, Aha, Notes, Whiteboard, Magic, Talk)
    prop_pose_specs = [
        ("Dashboard", 28, (1.20, -3.35, 1.05)),
        ("Aha", 48, (1.10, -3.35, 1.05)),
        ("Notes", 24, (1.20, -3.20, 1.08)),
        ("Whiteboard", 64, (1.15, -3.35, 1.05)),
        ("Magic", 22, (1.10, -3.35, 1.05)),
        ("Talk", 38, (1.20, -3.35, 1.05)),
    ]
    prop_paths = []
    for idx, (aname, fnum, cam_loc) in enumerate(prop_pose_specs):
        arm_obj.animation_data.action = actions[aname][0]
        scene.frame_set(fnum)
        point_camera(cam_obj, cam_loc, (0.0, 0.0, 0.90))
        prop_paths.append(render_to(f"tmp_pp{idx}.png"))
    make_contact_sheet(prop_paths, 3, 2, os.path.join(RENDER_DIR, "poses_sheet_props.png"))

    # 5. Showcase 3-frame contact sheet (short gesturing loop to viewer's right)
    showcase_specs = [
        (12, (0.0, -3.45, 1.05)),
        (39, (0.0, -3.45, 1.05)),
        (66, (0.0, -3.45, 1.05)),
    ]
    showcase_paths = []
    arm_obj.animation_data.action = actions["Showcase"][0]
    for idx, (fnum, cam_loc) in enumerate(showcase_specs):
        scene.frame_set(fnum)
        point_camera(cam_obj, cam_loc, (0.0, 0.0, 0.90))
        showcase_paths.append(render_to(f"tmp_sc{idx}.png"))
    make_contact_sheet(showcase_paths, 3, 1, os.path.join(RENDER_DIR, "pose_showcase.png"))

    # 6. ShowcaseLeft 3-frame contact sheet (mirrored gesturing loop to viewer's left)
    showcase_left_paths = []
    arm_obj.animation_data.action = actions["ShowcaseLeft"][0]
    for idx, (fnum, cam_loc) in enumerate(showcase_specs):
        scene.frame_set(fnum)
        point_camera(cam_obj, cam_loc, (0.0, 0.0, 0.90))
        showcase_left_paths.append(render_to(f"tmp_scl{idx}.png"))
    make_contact_sheet(showcase_left_paths, 3, 1, os.path.join(RENDER_DIR, "pose_showcase_left.png"))

    # Cleanup temp preview objects and files
    for p in tmp_files:
        try:
            os.remove(p)
        except OSError:
            pass
    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.objects.remove(ground, do_unlink=True)
    for lo in lights:
        bpy.data.objects.remove(lo, do_unlink=True)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main():
    scene = reset_scene()
    print("[init] Loading reference image:", REF_PATH)
    ref_rgba = load_reference_rgba(REF_PATH)

    print("[mesh] Building low-poly sculpted character mesh...")
    mesh_obj, part_names = build_character_mesh()
    tri_count = sum(len(p.vertices) - 2 for p in mesh_obj.data.polygons)
    print(f"[mesh] Verts: {len(mesh_obj.data.vertices)}, Faces (tris): {len(mesh_obj.data.polygons)} ({tri_count} tris)")

    print("[bake] Baking supersampled 512x512 -> 256x256 PS1 albedo texture...")
    tex_img = bake_ps1_texture(mesh_obj, part_names, ref_rgba, bake_size=512, out_size=256)
    assign_ps1_material(mesh_obj, tex_img)

    print("[rig] Creating 22-bone armature and binding explicit skin weights...")
    arm_obj = create_armature()
    bind_and_weight_mesh(mesh_obj, arm_obj, part_names)

    print("[anim] Building 12 friendly looping skeletal animations...")
    actions, _ = build_animations(arm_obj)

    # Save .blend with all 12 NLA tracks (muted)
    set_nla_tracks(arm_obj, actions, list(actions.keys()), mute=True)
    arm_obj.animation_data.action = actions["Idle"][0]
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print("[save] Saved:", BLEND_PATH)

    # 1. Export base GLB with mesh, 128x128 WebP texture, and only Idle + Wave
    set_nla_tracks(arm_obj, actions, INITIAL_ANIMATIONS, mute=False)
    arm_obj.animation_data.action = None
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj

    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=88,
        export_image_webp_fallback=False,
        export_frame_range=False,
        export_force_sampling=True,
        export_frame_step=3,
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=True,
        export_nla_strips=True,
    )
    print("[export] Exported base GLB:", GLB_PATH, f"({os.path.getsize(GLB_PATH)/1024:.1f} KB)")

    # 2. Export remaining 10 animations bundled into a single animation-only GLB
    extra_names = [name for name in actions.keys() if name not in INITIAL_ANIMATIONS]
    set_nla_tracks(arm_obj, actions, extra_names, mute=False)
    arm_obj.animation_data.action = None

    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj

    bpy.ops.export_scene.gltf(
        filepath=ANIM_GLB_PATH,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_materials="NONE",
        export_image_format="NONE",
        export_frame_range=False,
        export_force_sampling=True,
        export_frame_step=3,
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=True,
        export_nla_strips=True,
    )
    print(f"[export] Exported animation bundle GLB: {ANIM_GLB_PATH} ({os.path.getsize(ANIM_GLB_PATH)/1024:.1f} KB)")

    # Restore all 12 NLA tracks muted for individual pose rendering
    set_nla_tracks(arm_obj, actions, list(actions.keys()), mute=True)

    print("[render] Rendering verification sheets (Cycles CPU)...")
    render_verification_sheets(scene, mesh_obj, arm_obj, actions)
    print("[done] All assets & renders complete!")


if __name__ == "__main__":
    main()
