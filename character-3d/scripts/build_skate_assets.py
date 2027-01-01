"""
Build PlayStation 1 skateboarding game assets using the portfolio's existing
22-bone character rig from build_character.py:
  1. public/game/skateboard_ps1.glb        (~210 tris, 128x128 WebP texture, 4 named wheels)
  2. public/game/alexis_ps1_skate_anims.glb (14 regular-stance clips on 22-bone armature)
  3. public/game/collectibles_ps1.glb      (Bagel, Crown, Shengjianbao + 12 beveled block letters)
  4. character-3d/renders/skate_assets_sheet.png (verification contact sheet)

Run headless:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python character-3d/scripts/build_skate_assets.py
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
WINTER_BLEND = os.path.join(REPO_ROOT, "character-3d", "alexis_ps1.blend")

BOARD_GLB = os.path.join(OUT_GAME_DIR, "skateboard_ps1.glb")
ANIMS_GLB = os.path.join(OUT_GAME_DIR, "alexis_ps1_skate_anims.glb")
COLLECTIBLES_GLB = os.path.join(OUT_GAME_DIR, "collectibles_ps1.glb")
SHEET_PATH = os.path.join(RENDER_DIR, "skate_assets_sheet.png")

os.makedirs(OUT_GAME_DIR, exist_ok=True)
os.makedirs(RENDER_DIR, exist_ok=True)


def clear_all_objects():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def create_packed_png_image(name, rgb_topdown):
    """Create a Blender packed image from a (H, W, 3) float32 [0..1] top-down array."""
    h, w, _ = rgb_topdown.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.flipud(np.clip(rgb_topdown, 0.0, 1.0))
    img.pixels.foreach_set(rgba.ravel())
    img.pack()
    return img


def make_ps1_mat(name, img):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.92
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.08
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_uv_box_faces(bm, uv_layer, verts, u0, v0, u1, v1):
    """Assign a uniform UV sub-rect to all newly added faces."""
    for f in bm.faces:
        if all(v in verts for v in f.verts):
            n = len(f.loops)
            if n == 4:
                uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
            elif n == 3:
                uvs = [(u0, v0), (u1, v0), (0.5 * (u0 + u1), v1)]
            else:
                uvs = [(0.5 * (u0 + u1), 0.5 * (v0 + v1))] * n
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv


def add_solid_box(bm, uv_layer, center, size, uv_rect, rot_x=0.0, rot_y=0.0, rot_z=0.0):
    u0, v0, u1, v1 = uv_rect
    sx, sy, sz = size
    mat = (
        Matrix.Translation(Vector(center))
        @ Euler((rot_x, rot_y, rot_z), "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((sx, sy, sz, 1.0))
    )
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = set(res["verts"])
    make_uv_box_faces(bm, uv_layer, verts, u0, v0, u1, v1)
    return verts


# ---------------------------------------------------------------------------
# 1. Low-Poly PS1 Skateboard (nose +Y Blender -> -Z glTF, top at z = 0.092)
# ---------------------------------------------------------------------------
def build_skateboard_texture():
    w, h = 128, 128
    buf = np.zeros((h, w, 3), dtype=np.float32)

    # Top-left quadrant (0..64, 0..64): dark grip tape with grain + white nose stripe
    buf[0:64, 0:64] = (0.10, 0.11, 0.13)
    rng = np.random.default_rng(42)
    noise = rng.uniform(-0.035, 0.035, size=(64, 64, 1)).astype(np.float32)
    buf[0:64, 0:64] = np.clip(buf[0:64, 0:64] + noise, 0.04, 0.25)
    # Crisp white nose indicator stripe near top edge
    buf[10:14, 10:54] = (0.94, 0.94, 0.96)
    # 4 subtle bolt dots near nose & tail
    for by in (16, 20, 44, 48):
        for bx in (24, 40):
            buf[by : by + 2, bx : bx + 2] = (0.62, 0.64, 0.68)

    # Top-right quadrant (0..64, 64..128): underside custom monochrome graphic
    buf[0:64, 64:128] = (0.92, 0.92, 0.94)
    buf[0:18, 64:128] = (0.08, 0.09, 0.11)
    buf[46:64, 64:128] = (0.08, 0.09, 0.11)
    # Diagonal bold PS1 accent stripe
    for y in range(64):
        for x in range(64, 128):
            if 18 <= y < 46:
                d = (y - 32) + ((x - 96) * 0.45)
                if -5 < d < 5:
                    buf[y, x] = (0.08, 0.09, 0.11)

    # Bottom-left (64..128, 0..64): maple veneer wood edge
    buf[64:128, 0:64] = (0.72, 0.56, 0.36)
    for y in range(64, 128, 4):
        buf[y : y + 1, 0:64] = (0.58, 0.42, 0.26)

    # Bottom-right (64..128, 64..128): split silver trucks (top) & cream wheels (bottom)
    buf[64:96, 64:128] = (0.72, 0.75, 0.80)
    buf[96:128, 64:128] = (0.93, 0.89, 0.78)
    buf[110:116, 64:128] = (0.74, 0.70, 0.60)  # subtle bearing/tread band

    return create_packed_png_image("skateboard_ps1_albedo", buf)


def build_skateboard():
    img = build_skateboard_texture()
    mat = make_ps1_mat("Skateboard_PS1", img)

    root = bpy.data.objects.new("SkateboardRoot", None)
    bpy.context.collection.objects.link(root)

    # Deck mesh (curved popsicle profile along Y, width along X)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # UV sub-rects (Blender V=0 is bottom, V=1 is top)
    uv_grip = (0.02, 0.52, 0.48, 0.98)
    uv_under = (0.52, 0.52, 0.98, 0.98)
    uv_wood = (0.02, 0.02, 0.48, 0.48)
    uv_truck = (0.52, 0.27, 0.98, 0.48)
    uv_wheel = (0.52, 0.02, 0.98, 0.23)

    # Deck cross-section stations along Y: (y, half_width, z_center)
    stations = [
        (-0.405, 0.052, 0.114),
        (-0.375, 0.090, 0.105),
        (-0.315, 0.105, 0.091),
        (-0.220, 0.105, 0.085),
        (0.220, 0.105, 0.085),
        (0.315, 0.105, 0.091),
        (0.375, 0.090, 0.105),
        (0.405, 0.052, 0.114),
    ]
    half_t = 0.007

    top_rings = []
    bot_rings = []
    for y, hw, zc in stations:
        tl = bm.verts.new((-hw, y, zc + half_t))
        tr = bm.verts.new((hw, y, zc + half_t))
        bl = bm.verts.new((-hw, y, zc - half_t))
        br = bm.verts.new((hw, y, zc - half_t))
        top_rings.append((tl, tr, y))
        bot_rings.append((bl, br, y))

    for i in range(len(stations) - 1):
        tl0, tr0, y0 = top_rings[i]
        tl1, tr1, y1 = top_rings[i + 1]
        bl0, br0, _ = bot_rings[i]
        bl1, br1, _ = bot_rings[i + 1]

        vt0 = 0.52 + ((y0 + 0.405) / 0.81) * 0.46
        vt1 = 0.52 + ((y1 + 0.405) / 0.81) * 0.46

        ft = bm.faces.new((tl0, tr0, tr1, tl1))
        for loop, uv in zip(ft.loops, [(0.02, vt0), (0.48, vt0), (0.48, vt1), (0.02, vt1)]):
            loop[uv_layer].uv = uv

        fb = bm.faces.new((br0, bl0, bl1, br1))
        for loop, uv in zip(fb.loops, [(0.52, vt0), (0.98, vt0), (0.98, vt1), (0.52, vt1)]):
            loop[uv_layer].uv = uv

        fl = bm.faces.new((bl0, tl0, tl1, bl1))
        for loop, uv in zip(fl.loops, [(0.02, 0.02), (0.48, 0.02), (0.48, 0.48), (0.02, 0.48)]):
            loop[uv_layer].uv = uv

        fr = bm.faces.new((tr0, br0, br1, tr1))
        for loop, uv in zip(fr.loops, [(0.02, 0.02), (0.48, 0.02), (0.48, 0.48), (0.02, 0.48)]):
            loop[uv_layer].uv = uv

    # End caps (tail i=0, nose i=-1)
    ftail = bm.faces.new((bot_rings[0][0], bot_rings[0][1], top_rings[0][1], top_rings[0][0]))
    for loop in ftail.loops:
        loop[uv_layer].uv = (0.25, 0.25)
    fnose = bm.faces.new((top_rings[-1][0], top_rings[-1][1], bot_rings[-1][1], bot_rings[-1][0]))
    for loop in fnose.loops:
        loop[uv_layer].uv = (0.25, 0.25)

    # Trucks (baseplates + hangers) at y = ±0.215
    for ty in (-0.215, 0.215):
        add_solid_box(bm, uv_layer, (0.0, ty, 0.068), (0.056, 0.072, 0.018), uv_truck)
        add_solid_box(bm, uv_layer, (0.0, ty, 0.036), (0.048, 0.034, 0.044), uv_truck)
        add_solid_box(bm, uv_layer, (0.0, ty, 0.028), (0.205, 0.022, 0.022), uv_truck)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    deck_mesh = bpy.data.meshes.new("SkateboardDeck")
    bm.to_mesh(deck_mesh)
    bm.free()

    deck_obj = bpy.data.objects.new("SkateboardDeck", deck_mesh)
    deck_obj.data.materials.append(mat)
    deck_obj.parent = root
    bpy.context.collection.objects.link(deck_obj)

    # 4 separate octagonal wheels centered on their own axle origins for spinning!
    wheel_specs = [
        ("Wheel_FL", (-0.104, 0.215, 0.028)),
        ("Wheel_FR", (0.104, 0.215, 0.028)),
        ("Wheel_BL", (-0.104, -0.215, 0.028)),
        ("Wheel_BR", (0.104, -0.215, 0.028)),
    ]
    wheel_objs = []
    for wname, wpos in wheel_specs:
        wbm = bmesh.new()
        wuv = wbm.loops.layers.uv.new("UVMap")
        rot = Matrix.Rotation(math.pi / 2.0, 4, "Y")
        bmesh.ops.create_cone(
            wbm,
            cap_ends=True,
            cap_tris=False,
            segments=8,
            radius1=0.028,
            radius2=0.028,
            depth=0.032,
            matrix=rot,
        )
        for f in wbm.faces:
            for loop in f.loops:
                loop[wuv].uv = (0.75, 0.12)
        bmesh.ops.recalc_face_normals(wbm, faces=wbm.faces)
        wm = bpy.data.meshes.new(wname)
        wbm.to_mesh(wm)
        wbm.free()
        wo = bpy.data.objects.new(wname, wm)
        wo.location = wpos
        wo.data.materials.append(mat)
        wo.parent = root
        bpy.context.collection.objects.link(wo)
        wheel_objs.append(wo)

    return root, deck_obj, wheel_objs


# ---------------------------------------------------------------------------
# 2. Regular-Stance Skate Animation Pack (14 clips on exact 22-bone armature)
# ---------------------------------------------------------------------------
def build_skate_animations(arm_obj):
    """
    In Blender space (matching build_character.py):
      +X = character LEFT (rotates forward to -Z in Three.js regular stance!)
      -X = character RIGHT (tail foot)
      -Y = chest front
      +Z = up
    Foot IK targets are relative to ground (z=0.125 is standing ankle height).
    """
    rest_mats, rest_heads, rest_tails = bc.get_rest_data(arm_obj)
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()

    actions = {}

    def smooth(x):
        x = max(0.0, min(1.0, x))
        return x * x * (3.0 - 2.0 * x)

    def make_action(name, n_frames, pose_fn, step=3):
        act = bpy.data.actions.new(name=name)
        act.use_fake_user = True
        arm_obj.animation_data.action = act
        frames = list(range(1, n_frames + 1, step))
        if frames[-1] != n_frames:
            frames.append(n_frames)
        for f in frames:
            t = (f - 1) / float(n_frames - 1) if n_frames > 1 else 0.0
            bc.apply_pose(arm_obj, rest_mats, rest_heads, rest_tails, pose_fn(t))
            bc.keyframe_all_bones(arm_obj, f)
        for fc in act.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "LINEAR"
        actions[name] = (act, n_frames)
        print(f"[skate-anim] Built {name}: {n_frames} frames ({n_frames/30.0:.2f}s)")

    # Shared regular-stance feet (shifted heelside +Y so boot mid-soles sit dead-center on deck y=0)
    FOOT_NOSE = (0.205, 0.064, 0.125)
    FOOT_TAIL = (-0.220, 0.072, 0.125)
    POLE_L = (0.34, -0.95, 0.10)
    POLE_R = (-0.34, -0.95, 0.10)

    def pose_start_idle(t):
        a = t * 2.0 * math.pi
        b = math.sin(a)
        return {
            "hips_loc": (0.010 * b, 0.0, -0.022 + 0.006 * math.sin(a * 2.0)),
            "hips_rot": (0.0, 1.5 * b, -3.0),
            "spine_rot": (1.0, -1.0 * b, 2.0),
            "chest_rot": (1.0, 1.2 * b, 2.0),
            "neck_rot": (0.0, 0.0, 0.0),
            "head_rot": (-2.0 + 2.2 * b, 0.0, 3.0 * math.sin(a * 0.5)),
            "arm_L": ((0.18, -0.04, -0.98), (0.14, -0.14, -0.97), (0.08, -0.14, -0.98), 0.0),
            "arm_R": ((-0.27, -0.12, -0.93), (-0.20, -0.36, -0.89), (-0.14, -0.32, -0.92), 0.0),
            "arms_follow_chest": True,
            "foot_L": (0.145, -0.02, 0.125),
            "foot_R": (-0.155, 0.02, 0.125),
            "pole_L": POLE_L,
            "pole_R": POLE_R,
        }

    def pose_cruise(t):
        a = t * 2.0 * math.pi
        bob = math.sin(a)
        sway = math.cos(a)
        return {
            "hips_loc": (0.012 * sway, -0.015, -0.072 + 0.010 * bob),
            "hips_rot": (7.0, 3.0 * sway, -4.0),
            "spine_rot": (6.0, -2.0 * sway, 10.0),
            "chest_rot": (4.0, 2.0 * sway, 14.0),
            "neck_rot": (-3.0, 0.0, 18.0),
            "head_rot": (-5.0 + 2.0 * bob, -2.0 * sway, 38.0),
            "arm_L": ((0.64, -0.14, -0.62), (0.72, -0.26, -0.35), (0.70, -0.22, -0.25), 0.0),
            "arm_R": ((-0.62, 0.04, -0.66), (-0.68, -0.12, -0.45), (-0.62, -0.10, -0.35), 0.0),
            "arms_follow_chest": True,
            "foot_L": FOOT_NOSE,
            "foot_R": FOOT_TAIL,
            "pole_L": POLE_L,
            "pole_R": POLE_R,
            "foot_yaw_L": 18.0,
            "foot_yaw_R": -8.0,
        }

    def pose_throw_down(t):
        # Regular-stance run-and-throw-down modeled on VLSkate (4:34-4:36):
        #   0.00..0.44: brisk sprint holding vertical board nose in Hand.L
        #   0.44..0.66: release board tail-first; right foot plants, left leg lifts & sweeps forward
        #   0.66..1.00: left foot steps onto front bolts -> right foot onto tail -> blend into SkateCruise
        def lerp(a, b, k):
            return a + (b - a) * k

        def lerp3(a, b, k):
            return (lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k))

        def lerp_pose(p0, p1, k):
            out = {}
            for key in p0:
                v0 = p0[key]
                v1 = p1.get(key, 0.0 if isinstance(v0, (int, float)) else v0)
                if isinstance(v0, bool):
                    out[key] = v1 if k >= 0.5 else v0
                elif isinstance(v0, (int, float)):
                    out[key] = lerp(v0, v1, k)
                elif len(v0) == 4 and isinstance(v0[0], tuple):
                    out[key] = (
                        lerp3(v0[0], v1[0], k),
                        lerp3(v0[1], v1[1], k),
                        lerp3(v0[2], v1[2], k),
                        lerp(v0[3], v1[3], k),
                    )
                else:
                    out[key] = lerp3(v0, v1, k)
            return out

        cruise0 = pose_cruise(0.0)

        if t < 0.44:
            # 2.5 brisk running strides ending with right foot forward (-Y) planting and left trailing (+Y)
            u = t / 0.44
            phase = u * 2.5 * math.pi
            s = math.sin(phase)
            bounce = abs(math.cos(phase))
            # s > 0 => right forward, left back (matches end at u=1 where sin(2.5*pi) = +1!)
            r_y = -0.26 * s
            l_y = 0.26 * s
            r_z = 0.125 + 0.11 * max(0.0, -math.cos(phase)) * (1.0 - smooth((u - 0.8) / 0.2))
            l_z = 0.125 + 0.13 * max(0.0, math.cos(phase)) + 0.05 * max(0.0, s)
            # Left arm steadies board nose beside left hip/thigh; right arm pumps opposite right leg
            arm_r_fwd = -s
            return {
                "hips_loc": (0.015 * s, -0.02, -0.055 + 0.022 * bounce),
                "hips_rot": (10.0, 2.5 * s, -4.0 * s),
                "spine_rot": (10.0, -1.5 * s, 5.0 * s),
                "chest_rot": (6.0, -1.0 * s, 6.0 * s),
                "neck_rot": (-8.0, 0.0, -3.0 * s),
                "head_rot": (-10.0, 0.0, 0.0),
                "arm_L": (
                    (0.20, -0.18, -0.96),
                    (0.14, -0.44, -0.89),
                    (0.08, -0.46, -0.88),
                    0.0,
                ),
                "arm_R": (
                    (-0.24, -0.32 * arm_r_fwd - 0.08, -0.90),
                    (-0.20, -0.66 * max(-0.2, arm_r_fwd) - 0.26, -0.66),
                    (-0.14, -0.62 * max(-0.2, arm_r_fwd) - 0.24, -0.68),
                    0.0,
                ),
                "arms_follow_chest": False,
                "foot_L": (0.145, l_y, l_z),
                "foot_R": (-0.145, r_y, r_z),
                "pole_L": (0.18, -1.0, 0.08),
                "pole_R": (-0.18, -1.0, 0.08),
                "foot_pitch_L": 18.0 * max(0.0, s),
                "foot_pitch_R": -10.0 * max(0.0, s),
                "foot_yaw_L": 0.0,
                "foot_yaw_R": 0.0,
            }

        if t < 0.66:
            # Release board tail-first: right foot firmly planted, left leg sweeps forward over deck,
            # right arm swings wide/up for counterbalance
            u = smooth((t - 0.44) / 0.22)
            # Peak knee lift mid-sweep
            lift_arc = math.sin(u * math.pi)
            l_y = lerp(0.26, -0.18, u)
            l_z = lerp(0.30, 0.26, u) + 0.08 * lift_arc
            # Left hand drops open to release nose at start, then lifts out-left for balance
            rel = smooth((t - 0.44) / 0.08)
            bal = smooth((t - 0.50) / 0.16)
            return {
                "hips_loc": (lerp(0.015, -0.025, u), lerp(-0.02, -0.04, u), lerp(-0.055, -0.105, u)),
                "hips_rot": (lerp(10.0, 14.0, u), lerp(2.5, -6.0, u), lerp(-4.0, 5.0, u)),
                "spine_rot": (lerp(10.0, 14.0, u), lerp(-1.5, 4.0, u), lerp(5.0, 4.0, u)),
                "chest_rot": (lerp(6.0, 8.0, u), lerp(-1.0, 3.0, u), lerp(6.0, 4.0, u)),
                "neck_rot": (lerp(-8.0, -11.0, u), 0.0, 0.0),
                "head_rot": (lerp(-10.0, -12.0, u), 0.0, 0.0),
                "arm_L": (
                    lerp3((0.20, -0.18, -0.96), lerp3((0.24, -0.34, -0.91), (0.62, -0.22, -0.75), bal), rel),
                    lerp3((0.14, -0.44, -0.89), lerp3((0.22, -0.52, -0.82), (0.72, -0.28, -0.60), bal), rel),
                    lerp3((0.08, -0.46, -0.88), lerp3((0.18, -0.54, -0.82), (0.68, -0.26, -0.62), bal), rel),
                    0.0,
                ),
                "arm_R": (
                    lerp3((-0.24, -0.40, -0.88), (-0.78, -0.14, -0.26), u),
                    lerp3((-0.20, -0.68, -0.64), (-0.86, -0.10, -0.14), u),
                    lerp3((-0.14, -0.64, -0.68), (-0.84, -0.08, -0.16), u),
                    0.0,
                ),
                "arms_follow_chest": False,
                "foot_L": (lerp(0.145, 0.10, u), l_y, l_z),
                "foot_R": (lerp(-0.145, -0.15, u), lerp(-0.26, -0.10, u), 0.125),
                "pole_L": (0.20, -1.0, 0.12),
                "pole_R": (-0.22, -1.0, 0.08),
                "foot_pitch_L": lerp(18.0, -8.0, u),
                "foot_pitch_R": 0.0,
                "foot_yaw_L": 0.0,
                "foot_yaw_R": 0.0,
            }

        # Beat 3 (0.66..1.00): left foot stomps front bolts first -> right foot lifts onto tail -> blend into SkateCruise
        step_l = smooth((t - 0.66) / 0.11)
        step_r_lift = smooth((t - 0.74) / 0.14)
        turn_blend = smooth((t - 0.68) / 0.26)
        comp = math.sin(smooth((t - 0.76) / 0.24) * math.pi)
        r_arc = math.sin(step_r_lift * math.pi)
        step_pose = {
            "hips_loc": (lerp(-0.025, 0.0, step_l), lerp(-0.04, -0.015, step_r_lift), -0.085 - 0.055 * comp),
            "hips_rot": (12.0 + 4.0 * comp, -4.0 * (1.0 - step_r_lift), 4.0),
            "spine_rot": (12.0 + 2.0 * comp, 2.0 * (1.0 - step_r_lift), 4.0),
            "chest_rot": (6.0, 2.0 * (1.0 - step_r_lift), 4.0),
            "neck_rot": (-9.0, 0.0, 0.0),
            "head_rot": (-10.0, 0.0, 0.0),
            "arm_L": (
                (0.66, -0.20, -0.68),
                (0.76, -0.26, -0.44),
                (0.72, -0.24, -0.40),
                0.0,
            ),
            "arm_R": (
                (-0.74, -0.10, -0.42),
                (-0.82, -0.12, -0.32),
                (-0.78, -0.10, -0.34),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (lerp(0.10, 0.02, step_l), lerp(-0.18, -0.19, step_l), lerp(0.26, 0.125, step_l)),
            "foot_R": (lerp(-0.15, -0.02, step_r_lift), lerp(-0.10, 0.21, step_r_lift), 0.125 + 0.12 * r_arc),
            "pole_L": (0.20, -1.0, 0.10),
            "pole_R": (-0.22, -1.0, 0.10),
            "foot_pitch_L": lerp(-8.0, 0.0, step_l),
            "foot_pitch_R": 14.0 * r_arc,
            "foot_yaw_L": 0.0,
            "foot_yaw_R": 0.0,
        }
        return lerp_pose(step_pose, cruise0, turn_blend)

    def pose_push(t):
        # Regular-stance power push modeled on Skate IQ (5:56-6:02, mirrored goofy -> regular):
        #   0.00..0.24: pivot front foot forward (+80 deg), reach right foot past nose beside front wheels
        #   0.24..0.40: deep squat over front truck, plant right forefoot beside front-to-mid board
        #   0.40..0.62: stay low, explosive backward drive to full extension with plantarflexion + toe flex
        #   0.62..0.78: high kickback follow-through behind tail with peak forward torso hinge
        #   0.78..1.00: smooth recovery arc back onto FOOT_TAIL & SkateCruise(0.0)
        def lerp(a, b, k):
            return a + (b - a) * k

        def lerp3(a, b, k):
            return (lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k))

        def lerp_arm(a0, a1, k):
            return (
                lerp3(a0[0], a1[0], k),
                lerp3(a0[1], a1[1], k),
                lerp3(a0[2], a1[2], k),
                lerp(a0[3], a1[3], k),
            )

        def lerp_pose(p0, p1, k):
            out = {}
            for key in p0:
                v0 = p0[key]
                v1 = p1.get(key, 0.0 if isinstance(v0, (int, float)) else v0)
                if isinstance(v0, bool):
                    out[key] = v1 if k >= 0.5 else v0
                elif isinstance(v0, (int, float)):
                    out[key] = lerp(v0, v1, k)
                elif len(v0) == 4 and isinstance(v0[0], tuple):
                    out[key] = lerp_arm(v0, v1, k)
                else:
                    out[key] = lerp3(v0, v1, k)
            return out

        # Convert cruise0 arm directions into world space so arms_follow_chest stays False (zero snapping)
        cruise0 = pose_cruise(0.0)
        c_hips_wrot = bc.euler_mat(*cruise0["hips_rot"])
        c_spine_wrot = c_hips_wrot @ bc.euler_mat(*cruise0["spine_rot"])
        c_chest_wrot = c_spine_wrot @ bc.euler_mat(*cruise0["chest_rot"])
        c_arm_L_w = (
            tuple(c_chest_wrot @ Vector(cruise0["arm_L"][0])),
            tuple(c_chest_wrot @ Vector(cruise0["arm_L"][1])),
            tuple(c_chest_wrot @ Vector(cruise0["arm_L"][2])),
            cruise0["arm_L"][3],
        )
        c_arm_R_w = (
            tuple(c_chest_wrot @ Vector(cruise0["arm_R"][0])),
            tuple(c_chest_wrot @ Vector(cruise0["arm_R"][1])),
            tuple(c_chest_wrot @ Vector(cruise0["arm_R"][2])),
            cruise0["arm_R"][3],
        )

        # Shared keyframe pose dicts (world-space arms)
        p_cruise = {
            **cruise0,
            "arm_L": c_arm_L_w,
            "arm_R": c_arm_R_w,
            "arms_follow_chest": False,
            "foot_pitch_L": 0.0,
            "foot_pitch_R": 0.0,
            "toe_bend_L": 0.0,
            "toe_bend_R": 0.0,
        }

        # Key 1 (t=0.24): Forward reach past nose, front foot pivoted longitudinal over front bolts
        p_reach = {
            "hips_loc": (0.130, -0.025, -0.175),
            "hips_rot": (18.0, 2.0, 66.0),
            "spine_rot": (11.0, 0.0, 2.0),
            "chest_rot": (7.0, 0.0, 0.0),
            "neck_rot": (-14.0, 0.0, 0.0),
            "head_rot": (-14.0, 0.0, 0.0),
            "arm_L": (
                (0.46, -0.12, -0.88),
                (0.58, -0.16, -0.80),
                (0.56, -0.14, -0.82),
                0.0,
            ),
            "arm_R": (
                (-0.44, -0.14, -0.88),
                (-0.34, -0.16, -0.92),
                (-0.30, -0.14, -0.94),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (0.205, 0.005, 0.125),
            "foot_R": (0.39, -0.22, 0.140),
            "pole_L": (0.96, -0.24, 0.12),
            "pole_R": (0.95, -0.28, 0.10),
            "foot_yaw_L": 80.0,
            "foot_yaw_R": 84.0,
            "foot_pitch_L": 0.0,
            "foot_pitch_R": -12.0,
            "toe_bend_L": 0.0,
            "toe_bend_R": 0.0,
        }

        # Key 2 (t=0.40): Deep squat over front truck, forefoot/ball-first contact beside front-to-mid board
        p_plant = {
            "hips_loc": (0.160, -0.032, -0.225),
            "hips_rot": (24.0, 2.0, 68.0),
            "spine_rot": (14.0, 0.0, 0.0),
            "chest_rot": (10.0, 0.0, 0.0),
            "neck_rot": (-20.0, 0.0, 0.0),
            "head_rot": (-20.0, 0.0, 0.0),
            "arm_L": (
                (0.06, 0.04, -0.99),
                (0.14, 0.00, -0.99),
                (0.12, -0.02, -0.99),
                0.0,
            ),
            "arm_R": (
                (0.28, -0.18, -0.94),
                (0.30, -0.20, -0.93),
                (0.26, -0.18, -0.95),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (0.205, 0.005, 0.125),
            "foot_R": (0.16, -0.22, 0.070),
            "pole_L": (0.96, -0.24, 0.12),
            "pole_R": (0.95, -0.28, 0.10),
            "foot_yaw_L": 80.0,
            "foot_yaw_R": 84.0,
            "foot_pitch_L": 0.0,
            "foot_pitch_R": 12.0,
            "toe_bend_L": 0.0,
            "toe_bend_R": -10.0,
        }

        # Key 3 (t=0.62): Explosive backward drive to near-full extension, strong plantarflexion & toe-flex
        p_drive = {
            "hips_loc": (0.148, -0.026, -0.220),
            "hips_rot": (28.0, 2.0, 68.0),
            "spine_rot": (16.0, 0.0, 0.0),
            "chest_rot": (12.0, 0.0, 0.0),
            "neck_rot": (-23.0, 0.0, 0.0),
            "head_rot": (-23.0, 0.0, 0.0),
            "arm_L": (
                (-0.68, -0.02, -0.73),
                (-0.76, -0.02, -0.65),
                (-0.74, -0.02, -0.67),
                0.0,
            ),
            "arm_R": (
                (0.50, -0.20, -0.84),
                (0.32, -0.14, -0.94),
                (0.28, -0.12, -0.95),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (0.205, 0.005, 0.125),
            "foot_R": (-0.36, -0.22, 0.105),
            "pole_L": (0.96, -0.24, 0.12),
            "pole_R": (0.95, -0.28, 0.10),
            "foot_yaw_L": 80.0,
            "foot_yaw_R": 84.0,
            "foot_pitch_L": 0.0,
            "foot_pitch_R": 36.0,
            "toe_bend_L": 0.0,
            "toe_bend_R": -32.0,
        }

        # Key 4 (t=0.78): High kickback follow-through behind tail, peak forward torso hinge
        p_kick = {
            "hips_loc": (0.135, -0.022, -0.212),
            "hips_rot": (30.0, 2.0, 66.0),
            "spine_rot": (17.0, 0.0, 0.0),
            "chest_rot": (12.0, 0.0, 0.0),
            "neck_rot": (-24.0, 0.0, 0.0),
            "head_rot": (-24.0, 0.0, 0.0),
            "arm_L": (
                (-0.74, -0.04, -0.67),
                (-0.84, -0.04, -0.54),
                (-0.82, -0.04, -0.57),
                0.0,
            ),
            "arm_R": (
                (0.46, -0.22, -0.86),
                (0.20, -0.14, -0.97),
                (0.16, -0.12, -0.98),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (0.205, 0.005, 0.125),
            "foot_R": (-0.44, -0.18, 0.40),
            "pole_L": (0.96, -0.24, 0.12),
            "pole_R": (0.95, -0.28, 0.10),
            "foot_yaw_L": 80.0,
            "foot_yaw_R": 84.0,
            "foot_pitch_L": 0.0,
            "foot_pitch_R": 28.0,
            "toe_bend_L": 0.0,
            "toe_bend_R": 0.0,
        }

        if t < 0.24:
            u = smooth(t / 0.24)
            pose = lerp_pose(p_cruise, p_reach, u)
            # Clear ground smoothly during swing forward
            rx, ry, rz = pose["foot_R"]
            pose["foot_R"] = (rx, ry, rz + 0.040 * math.sin(u * math.pi))
            return pose
        if t < 0.40:
            u = smooth((t - 0.24) / 0.16)
            return lerp_pose(p_reach, p_plant, u)
        if t < 0.62:
            # Linear/crisp power drive keeps ground speed believable
            u = (t - 0.40) / 0.22
            pose = lerp_pose(p_plant, p_drive, u)
            # Keep ball of foot kissing concrete cleanly across the drive
            rx, ry, rz = pose["foot_R"]
            pose["foot_R"] = (rx, ry, max(0.068, rz - 0.006 * math.sin(u * math.pi)))
            return pose
        if t < 0.78:
            u = smooth((t - 0.62) / 0.16)
            return lerp_pose(p_drive, p_kick, u)
        u = smooth((t - 0.78) / 0.22)
        pose = lerp_pose(p_kick, p_cruise, u)
        # Keep right foot arcing cleanly above tail/deck on return
        rx, ry, rz = pose["foot_R"]
        pose["foot_R"] = (rx, ry, rz + 0.045 * math.sin(u * math.pi))
        return pose

    def pose_carve_l(t):
        s = math.sin(t * math.pi)
        return {
            "hips_loc": (0.0, 0.035 * s, -0.095 - 0.018 * s),
            "hips_rot": (-10.0 * s, 8.0 * s, -6.0),
            "spine_rot": (6.0, -5.0 * s, 10.0),
            "chest_rot": (4.0, -4.0 * s, 14.0),
            "neck_rot": (-3.0, 0.0, 18.0),
            "head_rot": (-4.0, 5.0 * s, 38.0),
            "arm_L": ((0.76, 0.14, -0.45), (0.88, -0.02, -0.18), (0.82, 0.04, -0.12), 0.0),
            "arm_R": ((-0.60, -0.18, -0.62), (-0.66, -0.28, -0.35), (-0.58, -0.22, -0.25), 0.0),
            "arms_follow_chest": True,
            "foot_L": FOOT_NOSE,
            "foot_R": FOOT_TAIL,
            "pole_L": (0.34, -0.92, 0.12),
            "pole_R": (-0.34, -0.92, 0.12),
            "foot_yaw_L": 18.0,
        }

    def pose_carve_r(t):
        s = math.sin(t * math.pi)
        return {
            "hips_loc": (0.0, -0.042 * s, -0.098 - 0.020 * s),
            "hips_rot": (16.0 * s, -8.0 * s, -6.0),
            "spine_rot": (10.0 * s, 4.0 * s, 10.0),
            "chest_rot": (6.0 * s, 4.0 * s, 14.0),
            "neck_rot": (-6.0, 0.0, 18.0),
            "head_rot": (-6.0, -5.0 * s, 38.0),
            "arm_L": ((0.60, -0.28, -0.58), (0.64, -0.40, -0.30), (0.58, -0.32, -0.20), 0.0),
            "arm_R": ((-0.74, 0.12, -0.48), (-0.82, -0.04, -0.24), (-0.76, 0.02, -0.16), 0.0),
            "arms_follow_chest": True,
            "foot_L": FOOT_NOSE,
            "foot_R": FOOT_TAIL,
            "pole_L": (0.34, -0.92, 0.12),
            "pole_R": (-0.34, -0.92, 0.12),
            "foot_yaw_L": 18.0,
        }

    def pose_crouch(t):
        # Deep "Crouching Tiger" pre-pop squat matching reference:
        # Fast weighted drop-in (no upward hitch) -> steady deep hold with cushioned settle
        def lerp(a, b, k):
            return a + (b - a) * k

        def lerp3(a, b, k):
            return (lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k))

        drop = 0.35 + 0.65 * smooth(t / 0.32)
        arm_drop = 0.30 + 0.70 * smooth(t / 0.38)
        settle = math.sin(smooth((t - 0.32) / 0.46) * math.pi) * 0.015 if 0.32 < t < 0.78 else 0.0

        hip_y = lerp(0.02, 0.135, drop) + settle * 0.4
        hip_z = lerp(-0.10, -0.430, drop) - settle

        return {
            "hips_loc": (0.0, hip_y, hip_z),
            "hips_rot": (lerp(8.0, 22.0, drop), 0.0, lerp(0.0, 4.0, drop)),
            "spine_rot": (lerp(8.0, 24.0, drop), 0.0, lerp(10.0, 12.0, drop)),
            "chest_rot": (lerp(6.0, 22.0, drop), 0.0, lerp(14.0, 14.0, drop)),
            "neck_rot": (lerp(-6.0, -18.0, drop), 0.0, 14.0),
            "head_rot": (lerp(-8.0, -24.0, drop), 0.0, lerp(30.0, 18.0, drop)),
            "arm_L": (
                lerp3((0.46, -0.18, -0.87), (0.14, -0.14, -0.98), arm_drop),
                lerp3((0.52, -0.24, -0.82), (0.22, -0.18, -0.96), arm_drop),
                lerp3((0.48, -0.20, -0.85), (0.18, -0.14, -0.97), arm_drop),
                0.0,
            ),
            "arm_R": (
                lerp3((-0.34, -0.18, -0.92), (0.10, -0.16, -0.98), arm_drop),
                lerp3((-0.32, -0.26, -0.91), (0.26, -0.18, -0.95), arm_drop),
                lerp3((-0.28, -0.22, -0.93), (0.22, -0.12, -0.97), arm_drop),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (FOOT_NOSE[0], FOOT_NOSE[1] - 0.004, 0.125),
            "foot_R": (FOOT_TAIL[0], FOOT_TAIL[1] + 0.004, 0.125),
            "pole_L": (0.42, -0.95, 0.22),
            "pole_R": (0.10, -0.95, 0.22),
            "foot_yaw_L": 28.0,
            "foot_yaw_R": 12.0,
        }

    def ollie_board_curve(t):
        """Shared board pitch (rad, +nose up) & vertical lift (m) matching JS ollieBoardCurve(u)."""
        u = max(0.0, min(1.0, t))
        if u < 0.16:
            pitch = 0.72 * math.sin((u / 0.16) * (math.pi * 0.5))
        elif u < 0.50:
            pitch = 0.72 * (1.0 - smooth((u - 0.16) / 0.34))
        elif u < 0.72:
            pitch = -0.15 * math.sin(((u - 0.50) / 0.22) * (math.pi * 0.5))
        elif u < 0.94:
            pitch = -0.15 * (1.0 - smooth((u - 0.72) / 0.22))
        else:
            pitch = 0.0
        lift = 0.25 * (math.sin(u * math.pi) ** 0.72) if 0.0 < u < 1.0 else 0.0
        return pitch, lift

    def indy_grab_board_curve(t):
        """Shared Indy Grab board pitch (+nose up), roll (+toeside up), & lift matching JS indyGrabBoardCurve(u)."""
        u = max(0.0, min(1.0, t))
        if u < 0.22:
            tuck = smooth(u / 0.22)
        elif u <= 0.74:
            tuck = 1.0
        else:
            tuck = 1.0 - smooth((u - 0.74) / 0.26)
        return 0.16 * tuck, 0.14 * tuck, 0.30 * tuck

    def pose_ollie(t):
        # Reference slow-mo Ollie (https://www.youtube.com/shorts/gK3c2ypeMRs):
        # Fast tail snap (+41 deg) with asymmetric legs -> symmetric high-tucked leveled apex -> smooth touchdown
        def lerp(a, b, k):
            return a + (b - a) * k

        def lerp3(a, b, k):
            return (lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k))

        pitch_x, lift_y = ollie_board_curve(t)
        sin_p = math.sin(pitch_x)
        fl_z = 0.125 + lift_y + 0.215 * sin_p
        fr_z = 0.125 + lift_y - 0.215 * sin_p

        # Front foot slides forward into nose pocket during pop and stays there until touchdown
        slide = smooth(t / 0.20) * (1.0 - smooth((t - 0.80) / 0.20))
        fl_x = lerp(0.165, 0.245, slide)
        fr_x = FOOT_TAIL[0]

        # Hip rise matches explosive pop into compact tucked apex
        if t < 0.16:
            hip_z = lerp(-0.10, -0.015, smooth(t / 0.16))
        elif t < 0.50:
            hip_z = lerp(-0.015, -0.04, smooth((t - 0.16) / 0.34))
        else:
            hip_z = lerp(-0.04, -0.095, smooth((t - 0.50) / 0.50))

        # Torso hinges slightly forward (~16 deg) at apex, head watches the board
        tuck = math.sin(min(1.0, max(0.0, t)) * math.pi)
        arm_up = smooth(t / 0.22) * (1.0 - smooth((t - 0.72) / 0.28))

        # Front ankle rolls down/forward to drag grip; back ankle snaps tail down
        pop_env = math.sin(min(1.0, t / 0.30) * math.pi) if t < 0.30 else 0.0
        foot_pitch_l = -22.0 * pop_env - math.degrees(pitch_x) * 0.35
        foot_pitch_r = 26.0 * pop_env - math.degrees(pitch_x) * 0.25

        return {
            "hips_loc": (0.02 * (t - 0.2), -0.02, hip_z),
            "hips_rot": (8.0 + 4.0 * tuck, -3.0 * pop_env, -2.0),
            "spine_rot": (6.0 + 2.0 * tuck, 0.0, 10.0),
            "chest_rot": (4.0, 0.0, 14.0),
            "neck_rot": (-2.0 - 4.0 * tuck, 0.0, 18.0),
            "head_rot": (6.0 + 4.0 * tuck, 0.0, 34.0),
            "arm_L": (
                lerp3((0.52, -0.18, -0.78), (0.86, -0.10, 0.22), arm_up),
                lerp3((0.58, -0.26, -0.64), (0.94, -0.14, 0.16), arm_up),
                lerp3((0.54, -0.22, -0.68), (0.92, -0.12, 0.14), arm_up),
                0.0,
            ),
            "arm_R": (
                lerp3((-0.44, -0.12, -0.82), (-0.84, 0.02, 0.20), arm_up),
                lerp3((-0.50, -0.20, -0.70), (-0.92, -0.06, 0.14), arm_up),
                lerp3((-0.46, -0.18, -0.74), (-0.90, -0.06, 0.12), arm_up),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (fl_x, FOOT_NOSE[1], max(0.115, fl_z)),
            "foot_R": (fr_x, FOOT_TAIL[1], max(0.115, fr_z)),
            "pole_L": (0.46, -0.94, 0.28 + 0.16 * tuck),
            "pole_R": (-0.42, -0.94, 0.26 + 0.16 * tuck),
            "foot_pitch_L": foot_pitch_l,
            "foot_pitch_R": foot_pitch_r,
            "foot_yaw_L": 18.0 + 8.0 * pop_env,
            "foot_yaw_R": -8.0,
        }

    def pose_flip(t):
        # High knee tuck clearing BoardPivot for Kickflip/Heelflip/Shuvit/360Flip
        arc = math.sin(t * math.pi)
        return {
            "hips_loc": (0.0, -0.02, -0.04 + 0.08 * arc),
            "hips_rot": (12.0 + 6.0 * arc, 0.0, -4.0),
            "spine_rot": (8.0 + 6.0 * arc, 0.0, 10.0),
            "chest_rot": (6.0, 0.0, 16.0),
            "neck_rot": (-6.0, 0.0, 16.0),
            "head_rot": (-10.0, 0.0, 34.0),
            "arm_L": ((0.78, -0.06, 0.12 + 0.35 * arc), (0.86, -0.18, 0.32 * arc), (0.82, -0.12, 0.26 * arc), 0.0),
            "arm_R": ((-0.78, 0.08, 0.12 + 0.35 * arc), (-0.86, -0.10, 0.32 * arc), (-0.80, -0.06, 0.26 * arc), 0.0),
            "arms_follow_chest": True,
            "foot_L": (0.24, 0.04, 0.16 + 0.30 * arc),
            "foot_R": (-0.23, 0.08, 0.16 + 0.28 * arc),
            "pole_L": (0.46, -0.92, 0.32),
            "pole_R": (-0.46, -0.92, 0.32),
            "foot_pitch_L": -22.0 * arc,
            "foot_pitch_R": 18.0 * arc,
            "foot_yaw_L": 18.0,
        }

    def pose_grab(t):
        # Regular-stance Indy Grab (modeled on @alexmauershreds reference, mirrored goofy -> regular):
        #   - Compact knee-to-chest tuck + deep forward torso fold
        #   - Both feet stay glued to deck top using exact indy_grab_board_curve(t)
        #   - Back hand (Hand.R) drops between/in front of knees via 2-bone IK to grip toeside rail
        #   - Front arm (Hand.L) bent ~90 deg for counterbalance
        def lerp3(a, b, k):
            return (
                a[0] + (b[0] - a[0]) * k,
                a[1] + (b[1] - a[1]) * k,
                a[2] + (b[2] - a[2]) * k,
            )

        u = max(0.0, min(1.0, t))
        if u < 0.22:
            tuck = smooth(u / 0.22)
        elif u <= 0.74:
            tuck = 1.0
        else:
            tuck = 1.0 - smooth((u - 0.74) / 0.26)

        pitch_x, roll_z, lift_y = indy_grab_board_curve(u)
        cos_p, sin_p = math.cos(pitch_x), math.sin(pitch_x)
        cos_r, sin_r = math.cos(roll_z), math.sin(roll_z)

        # Feet locked tightly to griptape accounting for lift, pitch (+nose up), roll (+toeside up)
        fl_x = FOOT_NOSE[0] * cos_p
        fl_y = FOOT_NOSE[1] * cos_r
        fl_z = 0.125 + lift_y + FOOT_NOSE[0] * sin_p - FOOT_NOSE[1] * sin_r

        fr_x = FOOT_TAIL[0] * cos_p
        fr_y = FOOT_TAIL[1] * cos_r
        fr_z = 0.125 + lift_y + FOOT_TAIL[0] * sin_p - FOOT_TAIL[1] * sin_r

        hips_loc = (-0.015 * tuck, 0.135 * tuck, -0.055 - 0.085 * tuck)
        hips_rot = (8.0 + 18.0 * tuck, -4.0 * tuck, -4.0 + 10.0 * tuck)
        spine_rot = (6.0 + 16.0 * tuck, -2.0 * tuck, 10.0)
        chest_rot = (4.0 + 14.0 * tuck, -2.0 * tuck, 14.0)
        neck_rot = (-2.0 + 6.0 * tuck, 0.0, 14.0)
        head_rot = (4.0 + 18.0 * tuck, 0.0, 22.0)

        # Exact FK chain for UpperArm.R head matching bc.apply_pose()
        hips_wrot = bc.euler_mat(*hips_rot)
        spine_wrot = hips_wrot @ bc.euler_mat(*spine_rot)
        chest_wrot = spine_wrot @ bc.euler_mat(*chest_rot)

        hips_rest_h = rest_heads["Hips"]
        spine_rest_h = rest_heads["Spine"]
        chest_rest_h = rest_heads["Chest"]
        ua_r_rest_h = rest_heads["UpperArm.R"]

        hips_w = hips_rest_h + Vector(hips_loc)
        spine_w = hips_w + hips_wrot @ (spine_rest_h - hips_rest_h)
        chest_w = spine_w + spine_wrot @ (chest_rest_h - spine_rest_h)
        shoulder_world = chest_w + chest_wrot @ (ua_r_rest_h - chest_rest_h)

        # Toeside rail target between the feet in armature space
        rail_x = 0.01
        rail_y = -0.105 * cos_r - 0.010
        rail_z = (0.092 - 0.080) + lift_y + 0.105 * sin_r

        grab_wrist = Vector((rail_x, rail_y - 0.028, rail_z + 0.092))
        open_wrist = Vector((-0.44, -0.22, 0.90))
        grab_k = smooth(min(1.0, u / 0.24)) * (1.0 - smooth((u - 0.72) / 0.24))
        wrist_target = open_wrist.lerp(grab_wrist, grab_k)

        l_ua_r = (rest_tails["UpperArm.R"] - rest_heads["UpperArm.R"]).length
        l_fa_r = (rest_tails["ForeArm.R"] - rest_heads["ForeArm.R"]).length
        elbow_pos = bc.solve_leg_ik(
            shoulder_world,
            wrist_target,
            Vector((-0.35, -0.75, 0.25)),
            l_ua_r,
            l_fa_r,
        )

        upper_r = (elbow_pos - shoulder_world).normalized()
        fore_r = (wrist_target - elbow_pos).normalized()
        grab_hand_dir = (Vector((rail_x, rail_y + 0.012, rail_z + 0.002)) - wrist_target).normalized()
        open_hand_dir = fore_r.copy()
        hand_r = open_hand_dir.lerp(grab_hand_dir, grab_k).normalized()

        # Front counterbalance arm (Arm.L): bent ~90 deg forward-out beside left knee
        arm_l_upper = lerp3((0.76, -0.12, -0.58), (0.58, -0.28, -0.76), tuck)
        arm_l_fore = lerp3((0.86, -0.18, -0.10), (0.38, -0.58, -0.72), tuck)
        arm_l_hand = lerp3((0.82, -0.14, -0.05), (0.30, -0.62, -0.72), tuck)

        return {
            "hips_loc": hips_loc,
            "hips_rot": hips_rot,
            "spine_rot": spine_rot,
            "chest_rot": chest_rot,
            "neck_rot": neck_rot,
            "head_rot": head_rot,
            "arm_L": (arm_l_upper, arm_l_fore, arm_l_hand, 0.0),
            "arm_R": (tuple(upper_r), tuple(fore_r), tuple(hand_r), -14.0 * grab_k),
            "arms_follow_chest": False,
            "foot_L": (fl_x, fl_y, fl_z),
            "foot_R": (fr_x, fr_y, fr_z),
            "pole_L": (0.58, -0.92, 0.26),
            "pole_R": (-0.54, -0.92, 0.26),
            "foot_pitch_L": -math.degrees(roll_z),
            "foot_pitch_R": -math.degrees(roll_z),
            "foot_yaw_L": 18.0,
            "foot_yaw_R": -8.0,
        }

    def pose_spin(t):
        arc = math.sin(t * math.pi)
        return {
            "hips_loc": (0.0, -0.01, -0.05 + 0.05 * arc),
            "hips_rot": (8.0, 0.0, 12.0 * math.sin(t * 2.0 * math.pi)),
            "spine_rot": (6.0, 0.0, 16.0 * math.sin(t * 2.0 * math.pi)),
            "chest_rot": (6.0, 0.0, 18.0),
            "neck_rot": (-4.0, 0.0, 12.0),
            "head_rot": (-6.0, 0.0, 26.0),
            "arm_L": ((0.38, -0.64, -0.45), (0.12, -0.82, 0.18), (0.06, -0.76, 0.22), 0.0),
            "arm_R": ((-0.38, -0.64, -0.45), (-0.12, -0.82, 0.18), (-0.06, -0.76, 0.22), 0.0),
            "arms_follow_chest": True,
            "foot_L": (0.21, 0.06, 0.15 + 0.20 * arc),
            "foot_R": (-0.21, 0.06, 0.15 + 0.20 * arc),
            "pole_L": POLE_L,
            "pole_R": POLE_R,
            "foot_yaw_L": 18.0,
        }

    def pose_special(t):
        # Wide-armed airborne hero silhouette (Christ Air-inspired) for Shanghai star finale
        arc = smooth(min(1.0, t / 0.22)) * smooth(min(1.0, (1.0 - t) / 0.22))
        return {
            "hips_loc": (0.0, 0.0, -0.02 + 0.08 * arc),
            "hips_rot": (-10.0 * arc, 0.0, 0.0),
            "spine_rot": (-10.0 * arc, 0.0, 8.0),
            "chest_rot": (-8.0 * arc, 0.0, 12.0),
            "neck_rot": (6.0 * arc, 0.0, 14.0),
            "head_rot": (8.0 * arc, 0.0, 28.0),
            "arm_L": ((0.95, -0.10, 0.24 * arc - 0.1), (0.98, -0.06, 0.18 * arc), (0.98, -0.04, 0.16 * arc), 0.0),
            "arm_R": ((-0.95, -0.10, 0.24 * arc - 0.1), (-0.98, -0.06, 0.18 * arc), (-0.98, -0.04, 0.16 * arc), 0.0),
            "arms_follow_chest": True,
            "foot_L": (0.22 + 0.14 * arc, 0.02, 0.15 + 0.22 * arc),
            "foot_R": (-0.22 - 0.14 * arc, 0.10, 0.15 + 0.22 * arc),
            "pole_L": POLE_L,
            "pole_R": POLE_R,
        }

    def pose_land(t):
        # Symmetric impact absorption matching Ollie reference landing compression
        comp = math.sin(t * math.pi)
        return {
            "hips_loc": (0.0, 0.06 * comp, -0.075 - 0.145 * comp),
            "hips_rot": (7.0 + 9.0 * comp, 0.0, -2.0),
            "spine_rot": (6.0 + 8.0 * comp, 0.0, 10.0),
            "chest_rot": (4.0 + 6.0 * comp, 0.0, 14.0),
            "neck_rot": (-3.0 - 4.0 * comp, 0.0, 18.0),
            "head_rot": (2.0 + 6.0 * comp, 0.0, 36.0),
            "arm_L": (
                (0.46 - 0.16 * comp, -0.24 - 0.10 * comp, -0.78 - 0.12 * comp),
                (0.52 - 0.22 * comp, -0.34 - 0.10 * comp, -0.64 - 0.14 * comp),
                (0.48 - 0.20 * comp, -0.28 - 0.08 * comp, -0.68 - 0.14 * comp),
                0.0,
            ),
            "arm_R": (
                (-0.42 + 0.18 * comp, -0.18 - 0.14 * comp, -0.82 - 0.08 * comp),
                (-0.44 + 0.22 * comp, -0.28 - 0.12 * comp, -0.70 - 0.10 * comp),
                (-0.40 + 0.18 * comp, -0.24 - 0.10 * comp, -0.74 - 0.10 * comp),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": FOOT_NOSE,
            "foot_R": FOOT_TAIL,
            "pole_L": (0.42, -0.95, 0.18),
            "pole_R": (-0.38, -0.95, 0.18),
            "foot_yaw_L": 18.0,
            "foot_yaw_R": -8.0,
        }

    def pose_bail(t):
        osc = math.sin(t * 4.0 * math.pi)
        dip = math.sin(t * math.pi)
        return {
            "hips_loc": (0.05 * osc, 0.04 * dip, -0.06 - 0.18 * dip),
            "hips_rot": (-22.0 * dip, 18.0 * osc, 12.0 * osc),
            "spine_rot": (-16.0 * dip, -14.0 * osc, 6.0),
            "chest_rot": (-12.0 * dip, 10.0 * osc, 8.0),
            "neck_rot": (10.0 * dip, 0.0, 10.0),
            "head_rot": (14.0 * dip, -12.0 * osc, 22.0),
            "arm_L": ((0.68, 0.30 * osc, 0.55 + 0.30 * osc), (0.74, 0.25 * osc, 0.65), (0.72, 0.20 * osc, 0.68), 0.0),
            "arm_R": ((-0.68, -0.30 * osc, 0.55 - 0.30 * osc), (-0.74, -0.25 * osc, 0.65), (-0.72, -0.20 * osc, 0.68), 0.0),
            "arms_follow_chest": True,
            "foot_L": (0.24, -0.08 * dip, 0.14 + 0.14 * max(0.0, osc) * dip),
            "foot_R": (-0.24, 0.08 * dip, 0.14 + 0.14 * max(0.0, -osc) * dip),
            "pole_L": POLE_L,
            "pole_R": POLE_R,
        }

    def pose_victory(t):
        # Standing on asphalt facing camera: Hand.L holds caught board at left side,
        # Hand.R raised triumphantly pumping/waving with happy bounce!
        a = t * 2.0 * math.pi
        bounce = abs(math.sin(a * 2.0))
        wave = math.sin(a * 2.0)
        return {
            "hips_loc": (0.015 * wave, 0.0, -0.025 + 0.028 * bounce),
            "hips_rot": (0.0, 2.5 * wave, -2.0),
            "spine_rot": (-2.0 * bounce, -1.5 * wave, 2.0),
            "chest_rot": (-3.0 * bounce, -2.0 * wave, 3.0),
            "neck_rot": (0.0, 1.5 * wave, 0.0),
            "head_rot": (-5.0 + 3.0 * bounce, 3.0 * wave, 4.0 * math.sin(a)),
            "shoulder_lift_R": 22.0,
            "arm_L": (
                (0.28, -0.10, -0.95),
                (0.22, -0.34, -0.91),
                (0.16, -0.32, -0.93),
                0.0,
            ),
            "arm_R": (
                (-0.74, -0.18, 0.64),
                (-0.24 + 0.18 * wave, -0.12, 0.96),
                (-0.22 + 0.22 * wave, -0.10, 0.96),
                38.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (0.16, -0.02, 0.125),
            "foot_R": (-0.16, 0.02, 0.125),
            "pole_L": (0.28, -0.95, 0.08),
            "pole_R": (-0.28, -0.95, 0.08),
            "foot_yaw_L": 0.0,
            "foot_yaw_R": 0.0,
        }

    def pose_powerslide(t):
        # 4-phase finish sequence (66 frames / 2.20s at 30fps):
        #   0.00..0.42: hard 90-deg frontside powerslide crouch braking facing camera
        #   0.42..0.56: rise as front foot (foot_L) steps off onto ground, foot_R shifts onto tail
        #   0.56..0.78: crisp tail stomp kick-up, Hand.L reaches down to catch popping board nose
        #   0.78..1.00: smooth blend into pose_victory(0.0) holding board in Hand.L
        def lerp(a, b, k):
            return a + (b - a) * k

        def lerp3(a, b, k):
            return (lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k))

        def lerp_arm(a0, a1, k):
            return (
                lerp3(a0[0], a1[0], k),
                lerp3(a0[1], a1[1], k),
                lerp3(a0[2], a1[2], k),
                lerp(a0[3], a1[3], k),
            )

        def lerp_pose(p0, p1, k):
            out = {}
            for key in p0:
                v0 = p0[key]
                v1 = p1.get(key, 0.0 if isinstance(v0, (int, float)) else v0)
                if isinstance(v0, bool):
                    out[key] = v1 if k >= 0.5 else v0
                elif isinstance(v0, (int, float)):
                    out[key] = lerp(v0, v1, k)
                elif len(v0) == 4 and isinstance(v0[0], tuple):
                    out[key] = lerp_arm(v0, v1, k)
                else:
                    out[key] = lerp3(v0, v1, k)
            return out

        def model_y_at(u):
            return 0.080 * (1.0 - smooth((u - 0.42) / 0.26))

        def ground_z_at(u):
            return 0.125 - model_y_at(u)

        def deck_z_at(u):
            return 0.125 + (0.080 - model_y_at(u))

        cruise0 = pose_cruise(0.0)
        c_hips_wrot = bc.euler_mat(*cruise0["hips_rot"])
        c_spine_wrot = c_hips_wrot @ bc.euler_mat(*cruise0["spine_rot"])
        c_chest_wrot = c_spine_wrot @ bc.euler_mat(*cruise0["chest_rot"])
        c_arm_L_w = (
            tuple(c_chest_wrot @ Vector(cruise0["arm_L"][0])),
            tuple(c_chest_wrot @ Vector(cruise0["arm_L"][1])),
            tuple(c_chest_wrot @ Vector(cruise0["arm_L"][2])),
            cruise0["arm_L"][3],
        )
        c_arm_R_w = (
            tuple(c_chest_wrot @ Vector(cruise0["arm_R"][0])),
            tuple(c_chest_wrot @ Vector(cruise0["arm_R"][1])),
            tuple(c_chest_wrot @ Vector(cruise0["arm_R"][2])),
            cruise0["arm_R"][3],
        )

        p_cruise = {
            **cruise0,
            "arm_L": c_arm_L_w,
            "arm_R": c_arm_R_w,
            "arms_follow_chest": False,
            "shoulder_lift_R": 0.0,
            "foot_pitch_L": 0.0,
            "foot_pitch_R": 0.0,
            "foot_yaw_R": -8.0,
        }

        p_slide = {
            "hips_loc": (-0.04, -0.07, -0.24),
            "hips_rot": (14.0, 6.0, 0.0),
            "spine_rot": (10.0, -4.0, 4.0),
            "chest_rot": (6.0, -2.0, 4.0),
            "neck_rot": (-6.0, 0.0, 0.0),
            "head_rot": (-6.0, 0.0, 0.0),
            "shoulder_lift_R": 0.0,
            "arm_L": (
                (0.86, -0.18, -0.32),
                (0.94, -0.12, -0.08),
                (0.92, -0.10, -0.04),
                0.0,
            ),
            "arm_R": (
                (-0.88, -0.14, -0.28),
                (-0.95, -0.10, -0.06),
                (-0.92, -0.08, -0.02),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": FOOT_NOSE,
            "foot_R": FOOT_TAIL,
            "pole_L": (0.42, -0.95, 0.20),
            "pole_R": (-0.38, -0.95, 0.20),
            "foot_yaw_L": 14.0,
            "foot_yaw_R": -10.0,
            "foot_pitch_L": 0.0,
            "foot_pitch_R": 0.0,
        }

        p_step = {
            "hips_loc": (0.04, -0.03, -0.08),
            "hips_rot": (6.0, -4.0, 0.0),
            "spine_rot": (6.0, 2.0, 2.0),
            "chest_rot": (4.0, 2.0, 2.0),
            "neck_rot": (-3.0, 0.0, 0.0),
            "head_rot": (-2.0, 0.0, 0.0),
            "shoulder_lift_R": 0.0,
            "arm_L": (
                (0.46, -0.24, -0.84),
                (0.38, -0.34, -0.86),
                (0.32, -0.30, -0.89),
                0.0,
            ),
            "arm_R": (
                (-0.56, -0.14, -0.80),
                (-0.62, -0.12, -0.76),
                (-0.58, -0.10, -0.78),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (0.22, -0.05, ground_z_at(0.56)),
            "foot_R": (-0.33, 0.06, deck_z_at(0.56)),
            "pole_L": (0.30, -0.95, 0.14),
            "pole_R": (-0.34, -0.95, 0.14),
            "foot_yaw_L": 8.0,
            "foot_yaw_R": -8.0,
            "foot_pitch_L": 0.0,
            "foot_pitch_R": 0.0,
        }

        p_stomp = {
            "hips_loc": (0.02, -0.02, -0.10),
            "hips_rot": (12.0, -6.0, 2.0),
            "spine_rot": (10.0, -4.0, 2.0),
            "chest_rot": (8.0, -2.0, 2.0),
            "neck_rot": (-6.0, 0.0, 0.0),
            "head_rot": (6.0, 0.0, 0.0),
            "shoulder_lift_R": 0.0,
            "arm_L": (
                (0.32, -0.34, -0.88),
                (0.26, -0.44, -0.86),
                (0.20, -0.40, -0.89),
                0.0,
            ),
            "arm_R": (
                (-0.62, -0.12, -0.76),
                (-0.68, -0.10, -0.72),
                (-0.64, -0.08, -0.74),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (0.20, -0.04, ground_z_at(0.64)),
            "foot_R": (-0.30, 0.06, ground_z_at(0.64) + 0.015),
            "pole_L": (0.30, -0.95, 0.16),
            "pole_R": (-0.32, -0.95, 0.16),
            "foot_yaw_L": 4.0,
            "foot_yaw_R": -4.0,
            "foot_pitch_L": 0.0,
            "foot_pitch_R": 24.0,
        }

        p_caught = {
            "hips_loc": (0.01, -0.01, -0.045),
            "hips_rot": (4.0, -2.0, 0.0),
            "spine_rot": (4.0, 0.0, 2.0),
            "chest_rot": (2.0, 0.0, 2.0),
            "neck_rot": (-2.0, 0.0, 0.0),
            "head_rot": (-2.0, 0.0, 0.0),
            "shoulder_lift_R": 4.0,
            "arm_L": (
                (0.28, -0.26, -0.92),
                (0.24, -0.42, -0.87),
                (0.18, -0.38, -0.90),
                0.0,
            ),
            "arm_R": (
                (-0.52, -0.16, -0.82),
                (-0.58, -0.16, -0.78),
                (-0.54, -0.14, -0.80),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": (0.16, -0.02, 0.125),
            "foot_R": (-0.16, 0.02, 0.125),
            "pole_L": (0.28, -0.95, 0.08),
            "pole_R": (-0.28, -0.95, 0.08),
            "foot_yaw_L": 0.0,
            "foot_yaw_R": 0.0,
            "foot_pitch_L": 0.0,
            "foot_pitch_R": 0.0,
        }

        vic0 = pose_victory(0.0)
        vic0["foot_pitch_L"] = 0.0
        vic0["foot_pitch_R"] = 0.0

        u = max(0.0, min(1.0, t))
        if u < 0.18:
            return lerp_pose(p_cruise, p_slide, smooth(u / 0.18))
        if u < 0.42:
            # Slight braking bounce hold during powerslide skid
            s = math.sin(((u - 0.18) / 0.24) * math.pi)
            pose = dict(p_slide)
            hx, hy, hz = p_slide["hips_loc"]
            pose["hips_loc"] = (hx + 0.02 * s, hy, hz - 0.015 * s)
            return pose
        if u < 0.56:
            k = smooth((u - 0.42) / 0.14)
            pose = lerp_pose(p_slide, p_step, k)
            flx, fly, _ = pose["foot_L"]
            pose["foot_L"] = (flx, fly, lerp(deck_z_at(u), ground_z_at(u), k) + 0.04 * math.sin(k * math.pi))
            frx, fry, _ = pose["foot_R"]
            pose["foot_R"] = (frx, fry, deck_z_at(u))
            return pose
        if u < 0.64:
            k = smooth((u - 0.56) / 0.08)
            pose = lerp_pose(p_step, p_stomp, k)
            flx, fly, _ = pose["foot_L"]
            pose["foot_L"] = (flx, fly, ground_z_at(u))
            frx, fry, _ = pose["foot_R"]
            pose["foot_R"] = (frx, fry, lerp(deck_z_at(u), ground_z_at(u) + 0.015, k))
            return pose
        if u < 0.78:
            k = smooth((u - 0.64) / 0.14)
            pose = lerp_pose(p_stomp, p_caught, k)
            flx, fly, _ = pose["foot_L"]
            pose["foot_L"] = (flx, fly, lerp(ground_z_at(u), 0.125, k))
            frx, fry, _ = pose["foot_R"]
            pose["foot_R"] = (frx, fry, lerp(ground_z_at(u) + 0.015, 0.125, k) + 0.06 * math.sin(k * math.pi))
            return pose
        return lerp_pose(p_caught, vic0, smooth((u - 0.78) / 0.22))

    # --- 6 Bespoke Rail Grind & Slide Animations (36 frames / 1.2s seamless loops) ---
    def _grind_feet_for_tilt(pitch_x, roll_z, nose_x=FOOT_NOSE[0], tail_x=FOOT_TAIL[0], y_shift=0.0):
        """Compute exact Blender armature-space ankle targets glued to a pitched/rolled deck."""
        cos_p, sin_p = math.cos(pitch_x), math.sin(pitch_x)
        cos_r, sin_r = math.cos(roll_z), math.sin(roll_z)
        ny = FOOT_NOSE[1] + y_shift
        ty = FOOT_TAIL[1] + y_shift
        fl = (
            nose_x * cos_p,
            ny * cos_r,
            0.125 + nose_x * sin_p - ny * sin_r,
        )
        fr = (
            tail_x * cos_p,
            ty * cos_r,
            0.125 + tail_x * sin_p - ty * sin_r,
        )
        return fl, fr

    def pose_grind_5050(t):
        # 50-50 Grind: both trucks locked straight on rail, athletic low crouch, wide balance arms
        a = t * 2.0 * math.pi
        sway = math.sin(a)
        bob = math.cos(a * 2.0)
        fl, fr = _grind_feet_for_tilt(0.0, 0.0)
        return {
            "hips_loc": (0.015 * sway, 0.035 + 0.012 * sway, -0.195 + 0.012 * bob),
            "hips_rot": (16.0 + 2.0 * bob, 4.0 * sway, -2.0),
            "spine_rot": (12.0, -3.5 * sway, 8.0),
            "chest_rot": (8.0, 3.0 * sway, 12.0),
            "neck_rot": (-10.0, 0.0, 18.0),
            "head_rot": (-12.0 + 2.0 * bob, -3.0 * sway, 38.0),
            "arm_L": (
                (0.88, -0.14 + 0.08 * sway, -0.26 + 0.14 * sway),
                (0.96, -0.18 + 0.06 * sway, -0.06 + 0.16 * sway),
                (0.95, -0.16, -0.04 + 0.14 * sway),
                0.0,
            ),
            "arm_R": (
                (-0.88, 0.06 - 0.08 * sway, -0.28 - 0.14 * sway),
                (-0.96, -0.06 - 0.06 * sway, -0.08 - 0.16 * sway),
                (-0.95, -0.08, -0.06 - 0.14 * sway),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": fl,
            "foot_R": fr,
            "pole_L": (0.42, -0.95, 0.22),
            "pole_R": (-0.42, -0.95, 0.22),
            "foot_yaw_L": 18.0,
            "foot_yaw_R": -8.0,
        }

    def pose_grind_50(t):
        # 5-0 Grind: back truck locked on rail, nose pitched +20.6 deg UP, weight leaned back over tail
        a = t * 2.0 * math.pi
        sway = math.sin(a)
        bob = math.cos(a * 2.0)
        pitch_x = 0.36
        fl, fr = _grind_feet_for_tilt(pitch_x, 0.0, nose_x=0.195, tail_x=-0.235)
        f_roll = -math.degrees(pitch_x)
        return {
            "hips_loc": (-0.125 + 0.015 * sway, 0.030, -0.210 + 0.012 * bob),
            "hips_rot": (12.0, -11.0 + 3.0 * sway, -4.0),
            "spine_rot": (8.0, -5.0 - 2.0 * sway, 10.0),
            "chest_rot": (5.0, 2.0 * sway, 14.0),
            "neck_rot": (-6.0, 4.0, 18.0),
            "head_rot": (-8.0, 6.0, 38.0),
            "shoulder_lift_L": 14.0,
            "arm_L": (
                (0.78, -0.18, 0.34 + 0.12 * sway),
                (0.84, -0.26, 0.44 + 0.14 * sway),
                (0.80, -0.22, 0.46 + 0.14 * sway),
                0.0,
            ),
            "arm_R": (
                (-0.84, 0.10, -0.44 - 0.10 * sway),
                (-0.92, -0.04, -0.34 - 0.12 * sway),
                (-0.90, -0.06, -0.32 - 0.12 * sway),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": fl,
            "foot_R": fr,
            "pole_L": (0.46, -0.94, 0.28),
            "pole_R": (-0.34, -0.95, 0.22),
            "foot_yaw_L": 20.0,
            "foot_yaw_R": -10.0,
            "foot_roll_L": f_roll,
            "foot_roll_R": f_roll,
        }

    def pose_grind_nose(t):
        # Nosegrind: front truck locked on rail, tail pitched +20.6 deg UP (nose down), weight forward over nose
        a = t * 2.0 * math.pi
        sway = math.sin(a)
        bob = math.cos(a * 2.0)
        pitch_x = -0.36
        fl, fr = _grind_feet_for_tilt(pitch_x, 0.0, nose_x=0.235, tail_x=-0.195)
        f_roll = -math.degrees(pitch_x)
        return {
            "hips_loc": (0.135 + 0.014 * sway, 0.025, -0.205 + 0.012 * bob),
            "hips_rot": (16.0, 12.0 + 3.0 * sway, -4.0),
            "spine_rot": (12.0, 4.0 - 2.0 * sway, 10.0),
            "chest_rot": (8.0, -3.0 + 2.0 * sway, 14.0),
            "neck_rot": (-10.0, -4.0, 18.0),
            "head_rot": (-10.0, -6.0, 38.0),
            "shoulder_lift_R": 14.0,
            "arm_L": (
                (0.84, -0.26, -0.44 + 0.10 * sway),
                (0.90, -0.30, -0.32 + 0.12 * sway),
                (0.88, -0.26, -0.28 + 0.12 * sway),
                0.0,
            ),
            "arm_R": (
                (-0.78, 0.14, 0.36 - 0.12 * sway),
                (-0.86, 0.06, 0.44 - 0.14 * sway),
                (-0.84, 0.04, 0.46 - 0.14 * sway),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": fl,
            "foot_R": fr,
            "pole_L": (0.36, -0.95, 0.22),
            "pole_R": (-0.46, -0.94, 0.30),
            "foot_yaw_L": 22.0,
            "foot_yaw_R": -12.0,
            "foot_roll_L": f_roll,
            "foot_roll_R": f_roll,
        }

    def pose_grind_crook(t):
        # Crooked Grind: front truck pinched crooked (-30 deg yaw, tail kicked up -18.3 deg pitch, -10.3 deg roll)
        # Weight stacked over front truck, shoulders & head counter-rotated toward direction of travel (+Z)
        a = t * 2.0 * math.pi
        sway = math.sin(a)
        bob = math.cos(a * 2.0)
        pitch_x = -0.32
        roll_z = -0.18
        fl, fr = _grind_feet_for_tilt(pitch_x, roll_z, nose_x=0.240, tail_x=-0.195)
        f_roll = -math.degrees(pitch_x)
        f_pitch = -math.degrees(roll_z)
        return {
            "hips_loc": (0.140 + 0.014 * sway, -0.020, -0.225 + 0.012 * bob),
            "hips_rot": (18.0, 10.0 + 2.5 * sway, 8.0),
            "spine_rot": (12.0, 3.0 - 2.0 * sway, 18.0),
            "chest_rot": (8.0, -2.0 + 2.0 * sway, 22.0),
            "neck_rot": (-10.0, -4.0, 20.0),
            "head_rot": (-10.0, -5.0, 34.0),
            "shoulder_lift_R": 16.0,
            "arm_L": (
                (0.76, -0.44, -0.42 + 0.10 * sway),
                (0.82, -0.48, -0.26 + 0.12 * sway),
                (0.80, -0.46, -0.22 + 0.12 * sway),
                0.0,
            ),
            "arm_R": (
                (-0.82, 0.24, 0.40 - 0.12 * sway),
                (-0.88, 0.18, 0.46 - 0.14 * sway),
                (-0.86, 0.16, 0.48 - 0.14 * sway),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": fl,
            "foot_R": fr,
            "pole_L": (0.44, -0.95, 0.22),
            "pole_R": (-0.42, -0.92, 0.32),
            "foot_yaw_L": 28.0,
            "foot_yaw_R": -12.0,
            "foot_pitch_L": f_pitch,
            "foot_pitch_R": f_pitch,
            "foot_roll_L": f_roll,
            "foot_roll_R": f_roll,
        }

    def pose_grind_smith(t):
        # Backside Smith Grind: back truck locked on rail, nose dipped -25.2 deg DOWN beside rail (-33 deg yaw, +16 deg roll)
        # Weight crouched deeply BACK over the back truck while front leg stomps down onto the dipped nose!
        a = t * 2.0 * math.pi
        sway = math.sin(a)
        bob = math.cos(a * 2.0)
        pitch_x = -0.44
        roll_z = 0.28
        fl, fr = _grind_feet_for_tilt(pitch_x, roll_z, nose_x=0.225, tail_x=-0.225)
        f_roll = -math.degrees(pitch_x)
        f_pitch = -math.degrees(roll_z)
        return {
            "hips_loc": (-0.145 + 0.014 * sway, 0.072, -0.245 + 0.012 * bob),
            "hips_rot": (16.0, -10.0 + 2.5 * sway, 8.0),
            "spine_rot": (10.0, -4.0 - 2.0 * sway, 16.0),
            "chest_rot": (6.0, 2.0 * sway, 22.0),
            "neck_rot": (-8.0, 4.0, 22.0),
            "head_rot": (-8.0, 5.0, 34.0),
            "shoulder_lift_L": 14.0,
            "arm_L": (
                (0.76, -0.36, 0.30 + 0.12 * sway),
                (0.84, -0.42, 0.38 + 0.14 * sway),
                (0.82, -0.40, 0.40 + 0.14 * sway),
                0.0,
            ),
            "arm_R": (
                (-0.84, 0.28, -0.38 - 0.10 * sway),
                (-0.92, 0.16, -0.26 - 0.12 * sway),
                (-0.90, 0.14, -0.24 - 0.12 * sway),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": fl,
            "foot_R": fr,
            "pole_L": (0.48, -0.94, 0.18),
            "pole_R": (-0.36, -0.95, 0.28),
            "foot_yaw_L": 22.0,
            "foot_yaw_R": -12.0,
            "foot_pitch_L": f_pitch,
            "foot_pitch_R": f_pitch,
            "foot_roll_L": f_roll,
            "foot_roll_R": f_roll,
        }

    def pose_grind_boardslide(t):
        # Backside Boardslide: board 90 deg perpendicular across rail, chest facing forward (-Y Blender -> -Z Three.js)
        # Deep centered crouch with classic counter-rotated shoulders and wide trail-balanced arms!
        a = t * 2.0 * math.pi
        sway = math.sin(a)
        bob = math.cos(a * 2.0)
        roll_z = 0.04
        fl, fr = _grind_feet_for_tilt(0.0, roll_z, nose_x=0.220, tail_x=-0.220)
        f_pitch = -math.degrees(roll_z)
        return {
            "hips_loc": (0.018 * sway, 0.045, -0.245 + 0.014 * bob),
            "hips_rot": (18.0 + 2.0 * bob, 4.0 * sway, -6.0),
            "spine_rot": (12.0, -3.0 * sway, -12.0),
            "chest_rot": (8.0, 2.5 * sway, -12.0),
            "neck_rot": (-10.0, 0.0, 14.0),
            "head_rot": (-12.0 + 2.0 * bob, -2.5 * sway, 16.0),
            "arm_L": (
                (0.84, -0.36 + 0.08 * sway, -0.18 + 0.14 * sway),
                (0.92, -0.32 + 0.06 * sway, 0.02 + 0.16 * sway),
                (0.90, -0.28, 0.06 + 0.14 * sway),
                0.0,
            ),
            "arm_R": (
                (-0.84, 0.28 - 0.08 * sway, -0.22 - 0.14 * sway),
                (-0.92, 0.18 - 0.06 * sway, -0.02 - 0.16 * sway),
                (-0.90, 0.14, 0.02 - 0.14 * sway),
                0.0,
            ),
            "arms_follow_chest": False,
            "foot_L": fl,
            "foot_R": fr,
            "pole_L": (0.44, -0.95, 0.24),
            "pole_R": (-0.44, -0.95, 0.24),
            "foot_yaw_L": 14.0,
            "foot_yaw_R": -14.0,
            "foot_pitch_L": f_pitch,
            "foot_pitch_R": f_pitch,
        }

    make_action("StartIdle", 48, pose_start_idle)
    make_action("SkateThrowDown", 50, pose_throw_down, step=2)
    make_action("SkateCruise", 36, pose_cruise)
    make_action("SkatePush", 30, pose_push, step=2)
    make_action("SkateCarveL", 24, pose_carve_l)
    make_action("SkateCarveR", 24, pose_carve_r)
    make_action("SkateCrouch", 20, pose_crouch, step=2)
    make_action("TrickOllie", 26, pose_ollie, step=2)
    make_action("TrickFlip", 28, pose_flip)
    make_action("TrickGrab", 28, pose_grab, step=2)
    make_action("TrickSpin", 30, pose_spin)
    make_action("TrickSpecial", 34, pose_special)
    make_action("SkateLand", 16, pose_land, step=2)
    make_action("SkateBail", 28, pose_bail)
    make_action("SkatePowerslide", 66, pose_powerslide, step=2)
    make_action("SkateVictory", 48, pose_victory)
    make_action("Grind5050", 36, pose_grind_5050, step=3)
    make_action("Grind50", 36, pose_grind_50, step=3)
    make_action("GrindNose", 36, pose_grind_nose, step=3)
    make_action("GrindCrook", 36, pose_grind_crook, step=3)
    make_action("GrindSmith", 36, pose_grind_smith, step=3)
    make_action("GrindBoardslide", 36, pose_grind_boardslide, step=3)

    return actions


# ---------------------------------------------------------------------------
# 3. City Collectibles + 12 Low-Poly 3D Word Letters
# ---------------------------------------------------------------------------
def build_collectibles_texture():
    w, h = 128, 128
    buf = np.zeros((h, w, 3), dtype=np.float32)

    # Top-left (0..64, 0..64): Montréal Bagel (golden crust + sesame specks)
    buf[0:64, 0:64] = (0.78, 0.50, 0.21)
    rng = np.random.default_rng(7)
    for _ in range(180):
        x = int(rng.integers(0, 62))
        y = int(rng.integers(0, 62))
        buf[y : y + 2, x : x + 2] = (0.97, 0.90, 0.72) if rng.random() > 0.22 else (0.35, 0.20, 0.08)

    # Top-right (0..64, 64..128): Swedish Gold Crown
    buf[0:64, 64:128] = (0.96, 0.77, 0.16)
    buf[48:64, 64:128] = (0.82, 0.60, 0.10)
    buf[22:30, 88:104] = (0.18, 0.45, 0.85)  # subtle Swedish blue gem band

    # Bottom-left (64..128, 0..64): Shengjianbao (white steamed top + crispy golden bottom + scallions)
    buf[64:102, 0:64] = (0.96, 0.94, 0.89)
    buf[102:128, 0:64] = (0.72, 0.42, 0.14)
    for _ in range(60):
        x = int(rng.integers(2, 60))
        y = int(rng.integers(66, 94))
        buf[y : y + 2, x : x + 2] = (0.20, 0.58, 0.22) if rng.random() > 0.45 else (0.18, 0.15, 0.12)

    # Bottom-right (64..128, 64..128): Word Letters (bright warm white/gold)
    buf[64:128, 64:128] = (1.0, 0.95, 0.76)

    return create_packed_png_image("collectibles_ps1_albedo", buf)


def build_bagel(mat):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    segs_maj = 10
    segs_min = 6
    R = 0.22
    r = 0.095
    rings = []
    for i in range(segs_maj):
        theta = (i / segs_maj) * 2.0 * math.pi
        ct, st = math.cos(theta), math.sin(theta)
        ring = []
        for j in range(segs_min):
            phi = (j / segs_min) * 2.0 * math.pi
            cp, sp = math.cos(phi), math.sin(phi)
            x = (R + r * cp) * ct
            z = (R + r * cp) * st
            y = r * sp * 0.78
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)
    for i in range(segs_maj):
        r0 = rings[i]
        r1 = rings[(i + 1) % segs_maj]
        for j in range(segs_min):
            jn = (j + 1) % segs_min
            f = bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
            for loop, coord in zip(f.loops, [(0.05, 0.55), (0.45, 0.55), (0.45, 0.95), (0.05, 0.95)]):
                loop[uv].uv = coord
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Collectible_Bagel")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Collectible_Bagel", mesh)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


def build_crown(mat):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    # 5-point hollow low-poly crown band
    n = 10
    r_base = 0.21
    r_top = 0.25
    inner = 0.165
    z_bot = -0.14
    outer_b, outer_t, inner_b, inner_t = [], [], [], []
    for i in range(n):
        a = (i / n) * 2.0 * math.pi
        ca, sa = math.cos(a), math.sin(a)
        is_peak = (i % 2 == 0)
        z_t = 0.18 if is_peak else 0.02
        outer_b.append(bm.verts.new((r_base * ca, r_base * sa, z_bot)))
        outer_t.append(bm.verts.new((r_top * ca, r_top * sa, z_t)))
        inner_b.append(bm.verts.new((inner * ca, inner * sa, z_bot)))
        inner_t.append(bm.verts.new((inner * ca, inner * sa, z_t)))
    for i in range(n):
        ni = (i + 1) % n
        faces = [
            bm.faces.new((outer_b[i], outer_b[ni], outer_t[ni], outer_t[i])),
            bm.faces.new((inner_b[ni], inner_b[i], inner_t[i], inner_t[ni])),
            bm.faces.new((outer_t[i], outer_t[ni], inner_t[ni], inner_t[i])),
            bm.faces.new((inner_b[i], inner_b[ni], outer_b[ni], outer_b[i])),
        ]
        for f in faces:
            for loop, coord in zip(f.loops, [(0.55, 0.55), (0.95, 0.55), (0.95, 0.95), (0.55, 0.95)]):
                loop[uv].uv = coord
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Collectible_Crown")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Collectible_Crown", mesh)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


def build_shengjianbao(mat):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    # Squashed pleated dumpling bun with flat crispy base
    segs = 8
    rings = [
        (0.0, 0.14),
        (0.11, 0.12),
        (0.22, 0.02),
        (0.24, -0.09),
        (0.18, -0.14),
    ]
    top_v = bm.verts.new((0.0, 0.0, rings[0][1]))
    bot_v = bm.verts.new((0.0, 0.0, rings[-1][1]))
    ring_vs = []
    for r, z in rings[1:]:
        rv = []
        for i in range(segs):
            a = (i / segs) * 2.0 * math.pi
            rv.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
        ring_vs.append((rv, z))
    for i in range(segs):
        ni = (i + 1) % segs
        f = bm.faces.new((top_v, ring_vs[0][0][i], ring_vs[0][0][ni]))
        for loop in f.loops:
            loop[uv].uv = (0.24, 0.36)
    for ri in range(len(ring_vs) - 1):
        r0, z0 = ring_vs[ri]
        r1, z1 = ring_vs[ri + 1]
        v0 = 0.04 if z0 < -0.04 else 0.30
        v1 = 0.04 if z1 < -0.04 else 0.30
        for i in range(segs):
            ni = (i + 1) % segs
            f = bm.faces.new((r0[i], r1[i], r1[ni], r0[ni]))
            for loop, coord in zip(f.loops, [(0.04, v0), (0.04, v1), (0.46, v1), (0.46, v0)]):
                loop[uv].uv = coord
    for i in range(segs):
        ni = (i + 1) % segs
        f = bm.faces.new((bot_v, ring_vs[-1][0][ni], ring_vs[-1][0][i]))
        for loop in f.loops:
            loop[uv].uv = (0.24, 0.06)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Collectible_Shengjianbao")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Collectible_Shengjianbao", mesh)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


def build_word_letter(char, mat):
    """Build crisp low-poly extruded 3D block letter facing -Y Blender (+Z glTF)."""
    curve = bpy.data.curves.new(name=f"LetterCurve_{char}", type="FONT")
    curve.body = char
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.size = 0.96
    curve.extrude = 0.14
    curve.bevel_depth = 0.02
    curve.bevel_resolution = 0
    curve.resolution_u = 2

    tmp = bpy.data.objects.new(f"Letter_{char}", curve)
    bpy.context.collection.objects.link(tmp)
    tmp.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
    bpy.context.view_layer.update()

    deps = bpy.context.evaluated_depsgraph_get()
    eval_obj = tmp.evaluated_get(deps)
    mesh = bpy.data.meshes.new_from_object(eval_obj)
    mesh.name = f"Letter_{char}"
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.data.curves.remove(curve, do_unlink=True)

    # Bake +90° X rotation directly into vertices so geometry stands upright facing -Y (glTF +Z)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.rotate(
        bm,
        verts=bm.verts,
        cent=(0.0, 0.0, 0.0),
        matrix=Matrix.Rotation(math.pi / 2.0, 3, "X"),
    )
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for loop in f.loops:
            loop[uv].uv = (0.75, 0.25)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(f"Letter_{char}", mesh)
    obj.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


# ---------------------------------------------------------------------------
# Verification Contact Sheet
# ---------------------------------------------------------------------------
def render_contact_sheet(board_root, collectibles, arm_obj, winter_mesh, actions):
    scene = bpy.context.scene
    cam_obj, ground, lights = bc.setup_render_scene(scene, res_x=420, res_y=420, samples=14)
    tmp_files = []

    def hide_all():
        board_root.hide_render = True
        for c in board_root.children_recursive:
            c.hide_render = True
        for o in collectibles:
            o.hide_render = True
        if winter_mesh:
            winter_mesh.hide_render = True

    def render_tile(name, loc, target):
        p = os.path.join(RENDER_DIR, f"_tmp_{name}.png")
        bc.point_camera(cam_obj, loc, target)
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        tmp_files.append(p)
        return p

    # Tile 1: Skateboard 3/4 view
    hide_all()
    board_root.hide_render = False
    for c in board_root.children_recursive:
        c.hide_render = False
    render_tile("board", (0.78, -0.82, 0.56), (0.0, 0.0, 0.06))

    # Tile 2: Bagel, Crown, Shengjianbao side by side + 2 upright sample letters above
    hide_all()
    pos_map = [(-0.62, 0.0, 0.22), (0.0, 0.0, 0.22), (0.62, 0.0, 0.22)]
    for idx, o in enumerate(collectibles[:3]):
        o.hide_render = False
        o.location = pos_map[idx]
    if len(collectibles) > 5:
        for letter_obj, lx in ((collectibles[3], -0.45), (collectibles[5], 0.45)):
            letter_obj.hide_render = False
            letter_obj.location = (lx, 0.35, 0.95)
    render_tile("pickups", (0.0, -2.35, 0.78), (0.0, 0.0, 0.56))

    # Tiles 3-6: Front-facing StartIdle (mall grab!) + 3 regular-stance riding poses
    pose_tiles = [
        ("StartIdle", 1),
        ("SkatePush", 14),
        ("TrickOllie", 13),
        ("TrickGrab", 14),
    ]
    if winter_mesh and arm_obj:
        board_root.hide_render = False
        for c in board_root.children_recursive:
            c.hide_render = False
        winter_mesh.hide_render = False
        for o in collectibles:
            o.hide_render = True
        for act_name, frame in pose_tiles:
            act, _ = actions[act_name]
            arm_obj.animation_data.action = act
            scene.frame_set(frame)
            if act_name == "StartIdle":
                # Front-facing mall grab: underside & silver trucks face -Y toward camera
                arm_obj.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
                arm_obj.location = Vector((0.0, 0.0, 0.0))
                bpy.context.view_layer.update()
                hand_r = arm_obj.pose.bones.get("Hand.R")
                if hand_r is not None:
                    grip = arm_obj.matrix_world @ hand_r.tail
                else:
                    grip = Vector((-0.42, -0.10, 0.78))
                grip = grip + Vector((-0.025, -0.025, 0.02))
                rot = Euler((-math.pi / 2.0, -0.09, -0.18), "XYZ")
                board_root.rotation_euler = rot
                truck_local = Vector((0.0, -0.215, 0.036))
                truck_local.rotate(rot)
                board_root.location = grip - truck_local
                render_tile(act_name, (-0.12, -2.95, 1.15), (-0.08, 0.0, 0.90))
            else:
                board_root.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
                board_root.location = Vector((0.0, 0.0, 0.0))
                arm_obj.rotation_euler = Euler((0.0, 0.0, -math.pi * 0.5), "XYZ")
                arm_obj.location = Vector((0.0, 0.0, 0.088))
                render_tile(act_name, (2.15, -1.55, 1.48), (0.0, 0.0, 0.92))
        board_root.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        board_root.location = Vector((0.0, 0.0, 0.0))

        # Dedicated 2-angle crouch verification sheet (side-3/4 profile & rear-chase game angle)
        crouch_tmp = []
        act, _ = actions["SkateCrouch"]
        arm_obj.animation_data.action = act
        scene.frame_set(12)
        board_root.rotation_euler = Euler((0.0, 0.0, math.pi), "XYZ")
        board_root.location = Vector((0.0, 0.0, 0.0))
        arm_obj.rotation_euler = Euler((0.0, 0.0, -math.pi * 0.5), "XYZ")
        arm_obj.location = Vector((0.0, 0.0, 0.088))
        # Tile A: side 3/4 profile matching reference video silhouette
        p_side = os.path.join(RENDER_DIR, "_tmp_crouch_side.png")
        bc.point_camera(cam_obj, (2.25, -0.85, 0.95), (0.0, 0.0, 0.62))
        scene.render.filepath = p_side
        bpy.ops.render.render(write_still=True)
        crouch_tmp.append(p_side)
        # Tile B: rear-chase game camera angle (nose travels toward -Y Blender -> -Z Three.js)
        p_rear = os.path.join(RENDER_DIR, "_tmp_crouch_rear.png")
        bc.point_camera(cam_obj, (0.35, 2.75, 1.48), (0.0, -0.25, 0.62))
        scene.render.filepath = p_rear
        bpy.ops.render.render(write_still=True)
        crouch_tmp.append(p_rear)
        crouch_sheet = os.path.join(RENDER_DIR, "crouch_verify.png")
        bc.make_contact_sheet(crouch_tmp, cols=2, rows=1, out_path=crouch_sheet)
        print("[render] Saved:", crouch_sheet)
        for p in crouch_tmp:
            try:
                os.remove(p)
            except OSError:
                pass

        # 4-tile verification sheet for SkateThrowDown + SkatePush from rear-chase game angle
        td_tmp = []
        td_frames = [
            ("td_run", "SkateThrowDown", 12, "hold"),
            ("td_drop", "SkateThrowDown", 28, "drop"),
            ("td_step", "SkateThrowDown", 38, "flat"),
            ("td_push", "SkatePush", 12, "push"),
        ]
        for label, act_name, frame, board_mode in td_frames:
            act, _ = actions[act_name]
            arm_obj.animation_data.action = act
            scene.frame_set(frame)
            if board_mode == "push":
                board_root.rotation_euler = Euler((0.0, 0.0, math.pi), "XYZ")
                board_root.location = Vector((0.0, 0.0, 0.0))
                arm_obj.rotation_euler = Euler((0.0, 0.0, -math.pi * 0.5), "XYZ")
                arm_obj.location = Vector((0.0, 0.0, 0.080))
                bpy.context.view_layer.update()
                bc.point_camera(cam_obj, (0.55, 2.75, 1.38), (0.0, -0.1, 0.78))
            else:
                arm_obj.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
                arm_obj.location = Vector((0.0, 0.0, 0.0))
                bpy.context.view_layer.update()
                if board_mode == "hold":
                    hand_l = arm_obj.pose.bones.get("Hand.L")
                    grip = arm_obj.matrix_world @ hand_l.tail if hand_l else Vector((0.26, -0.10, 0.76))
                    rot = Euler((1.28, -0.16, -0.14), "XYZ")
                    board_root.rotation_euler = rot
                    nose_local = Vector((0.0, 0.36, 0.09))
                    nose_local.rotate(rot)
                    board_root.location = grip - nose_local
                elif board_mode == "drop":
                    rot = Euler((0.50, 0.0, math.pi), "XYZ")
                    board_root.rotation_euler = rot
                    board_root.location = Vector((0.08, -0.18, 0.24))
                else:
                    board_root.rotation_euler = Euler((0.0, 0.0, math.pi), "XYZ")
                    board_root.location = Vector((0.0, -0.16, 0.0))
                bc.point_camera(cam_obj, (0.55, 2.65, 1.38), (0.0, 0.0, 0.78))
            p_td = os.path.join(RENDER_DIR, f"_tmp_{label}.png")
            scene.render.filepath = p_td
            bpy.ops.render.render(write_still=True)
            td_tmp.append(p_td)
        td_sheet = os.path.join(RENDER_DIR, "throwdown_verify.png")
        bc.make_contact_sheet(td_tmp, cols=2, rows=2, out_path=td_sheet)
        print("[render] Saved:", td_sheet)
        for p in td_tmp:
            try:
                os.remove(p)
            except OSError:
                pass

        # 4-tile toeside verification sheet for TrickOllie + SkateLand (matching Short camera angle)
        def sample_ollie_curve(u):
            u = max(0.0, min(1.0, u))
            if u < 0.16:
                pitch = 0.72 * math.sin((u / 0.16) * (math.pi * 0.5))
            elif u < 0.50:
                t2 = (u - 0.16) / 0.34
                s2 = t2 * t2 * (3.0 - 2.0 * t2)
                pitch = 0.72 * (1.0 - s2)
            elif u < 0.72:
                pitch = -0.15 * math.sin(((u - 0.50) / 0.22) * (math.pi * 0.5))
            elif u < 0.94:
                t2 = (u - 0.72) / 0.22
                s2 = t2 * t2 * (3.0 - 2.0 * t2)
                pitch = -0.15 * (1.0 - s2)
            else:
                pitch = 0.0
            lift = 0.25 * (math.sin(u * math.pi) ** 0.72) if 0.0 < u < 1.0 else 0.0
            return pitch, lift

        ol_tmp = []
        ol_tiles = [
            ("ol_pop", "TrickOllie", 5, 4.0 / 25.0),
            ("ol_mid", "TrickOllie", 9, 8.0 / 25.0),
            ("ol_apex", "TrickOllie", 14, 13.0 / 25.0),
            ("ol_land", "SkateLand", 8, None),
        ]
        for label, act_name, frame, u_val in ol_tiles:
            act, _ = actions[act_name]
            arm_obj.animation_data.action = act
            scene.frame_set(frame)
            arm_obj.rotation_euler = Euler((0.0, 0.0, -math.pi * 0.5), "XYZ")
            arm_obj.location = Vector((0.0, 0.0, 0.088))
            if u_val is not None:
                pitch_x, lift_y = sample_ollie_curve(u_val)
                board_root.rotation_euler = Euler((pitch_x, 0.0, math.pi), "XYZ")
                board_root.location = Vector((0.0, 0.0, lift_y))
            else:
                board_root.rotation_euler = Euler((0.0, 0.0, math.pi), "XYZ")
                board_root.location = Vector((0.0, 0.0, 0.0))
            bpy.context.view_layer.update()
            # Toeside 3/4 view matching https://www.youtube.com/shorts/gK3c2ypeMRs
            bc.point_camera(cam_obj, (-2.85, -0.95, 0.96), (0.0, 0.0, 0.88))
            p_ol = os.path.join(RENDER_DIR, f"_tmp_{label}.png")
            scene.render.filepath = p_ol
            bpy.ops.render.render(write_still=True)
            ol_tmp.append(p_ol)
        ol_sheet = os.path.join(RENDER_DIR, "ollie_verify.png")
        bc.make_contact_sheet(ol_tmp, cols=2, rows=2, out_path=ol_sheet)
        print("[render] Saved:", ol_sheet)
        for p in ol_tmp:
            try:
                os.remove(p)
            except OSError:
                pass

        # 8-frame toeside profile contact sheet for SkatePush (4x2, Skate IQ study)
        pu_cs_tmp = []
        pu_cs_frames = [1, 5, 9, 13, 17, 20, 23, 30]
        act_pu, _ = actions["SkatePush"]
        arm_obj.animation_data.action = act_pu
        board_root.rotation_euler = Euler((0.0, 0.0, math.pi), "XYZ")
        board_root.location = Vector((0.0, 0.0, 0.0))
        arm_obj.rotation_euler = Euler((0.0, 0.0, -math.pi * 0.5), "XYZ")
        arm_obj.location = Vector((0.0, 0.0, 0.080))
        for frame in pu_cs_frames:
            scene.frame_set(frame)
            bpy.context.view_layer.update()
            bc.point_camera(cam_obj, (-3.35, -0.20, 0.90), (0.0, -0.05, 0.78))
            p_cs = os.path.join(RENDER_DIR, f"_tmp_pu_cs_{frame:02d}.png")
            scene.render.filepath = p_cs
            bpy.ops.render.render(write_still=True)
            pu_cs_tmp.append(p_cs)
        pu_cs_sheet = os.path.join(RENDER_DIR, "push_contact_sheet.png")
        bc.make_contact_sheet(pu_cs_tmp, cols=4, rows=2, out_path=pu_cs_sheet)
        print("[render] Saved:", pu_cs_sheet)
        for p in pu_cs_tmp:
            try:
                os.remove(p)
            except OSError:
                pass

        # 4-tile verification sheet for fixed SkatePush (toeside + rear-chase angles)
        pu_tmp = []
        pu_tiles = [
            ("pu_reach", 7, (-3.10, -0.55, 0.92)),
            ("pu_plant_rear", 12, (0.55, 2.75, 1.32)),
            ("pu_drive", 19, (-3.10, -0.55, 0.92)),
            ("pu_kick_rear", 23, (0.55, 2.75, 1.32)),
        ]
        for label, frame, cam_loc in pu_tiles:
            scene.frame_set(frame)
            bpy.context.view_layer.update()
            bc.point_camera(cam_obj, cam_loc, (0.0, 0.0, 0.72))
            p_pu = os.path.join(RENDER_DIR, f"_tmp_{label}.png")
            scene.render.filepath = p_pu
            bpy.ops.render.render(write_still=True)
            pu_tmp.append(p_pu)
        pu_sheet = os.path.join(RENDER_DIR, "push_verify.png")
        bc.make_contact_sheet(pu_tmp, cols=2, rows=2, out_path=pu_sheet)
        print("[render] Saved:", pu_sheet)
        for p in pu_tmp:
            try:
                os.remove(p)
            except OSError:
                pass

        # 8-tile verification sheet for TrickGrab (Indy Grab lock & rail contact)
        def sample_indy_curve(u):
            u = max(0.0, min(1.0, u))
            if u < 0.22:
                t2 = u / 0.22
                tuck = t2 * t2 * (3.0 - 2.0 * t2)
            elif u <= 0.74:
                tuck = 1.0
            else:
                t2 = (u - 0.74) / 0.26
                tuck = 1.0 - t2 * t2 * (3.0 - 2.0 * t2)
            return 0.16 * tuck, 0.14 * tuck, 0.30 * tuck

        ig_tmp = []
        ig_tiles = [
            ("ig_f01", 1, (-3.25, -0.15, 0.96), (0.0, 0.0, 0.80)),
            ("ig_f06", 6, (-3.25, -0.15, 0.96), (0.0, 0.0, 0.80)),
            ("ig_f14", 14, (-3.25, -0.15, 0.96), (0.0, 0.0, 0.80)),
            ("ig_f28", 28, (-3.25, -0.15, 0.96), (0.0, 0.0, 0.80)),
            ("ig_close", 14, (-1.45, -0.55, 0.68), (0.0, 0.0, 0.50)),
            ("ig_front3q", 14, (-1.55, -2.10, 0.92), (0.0, 0.0, 0.72)),
            ("ig_rear", 14, (0.55, 2.55, 1.32), (0.0, 0.0, 0.78)),
            ("ig_rel", 24, (-3.25, -0.15, 0.96), (0.0, 0.0, 0.80)),
        ]
        act_ig, _ = actions["TrickGrab"]
        arm_obj.animation_data.action = act_ig
        arm_obj.rotation_euler = Euler((0.0, 0.0, -math.pi * 0.5), "XYZ")
        arm_obj.location = Vector((0.0, 0.0, 0.080))
        for label, frame, cam_loc, tgt in ig_tiles:
            scene.frame_set(frame)
            pitch_x, roll_z, lift_y = sample_indy_curve((frame - 1) / 27.0)
            board_root.rotation_euler = Euler((pitch_x, -roll_z, math.pi), "XYZ")
            board_root.location = Vector((0.0, 0.0, lift_y))
            bpy.context.view_layer.update()
            bc.point_camera(cam_obj, cam_loc, tgt)
            p_ig = os.path.join(RENDER_DIR, f"_tmp_{label}.png")
            scene.render.filepath = p_ig
            bpy.ops.render.render(write_still=True)
            ig_tmp.append(p_ig)
        ig_sheet = os.path.join(RENDER_DIR, "indy_grab_verify.png")
        bc.make_contact_sheet(ig_tmp, cols=4, rows=2, out_path=ig_sheet)
        print("[render] Saved:", ig_sheet)
        for p in ig_tmp:
            try:
                os.remove(p)
            except OSError:
                pass

        # 8-tile verification sheet for SkatePowerslide -> catch -> SkateVictory
        def _smooth01(v):
            c = max(0.0, min(1.0, v))
            return c * c * (3.0 - 2.0 * c)

        ps_tmp = []
        ps_tiles = [
            ("ps_f01", "SkatePowerslide", 1),
            ("ps_f14", "SkatePowerslide", 14),
            ("ps_f28", "SkatePowerslide", 28),
            ("ps_f36", "SkatePowerslide", 36),
            ("ps_f42", "SkatePowerslide", 42),
            ("ps_f48", "SkatePowerslide", 48),
            ("ps_f58", "SkatePowerslide", 58),
            ("ps_vic", "SkateVictory", 12),
        ]
        for label, act_name, frame in ps_tiles:
            act_ps, n_ps = actions[act_name]
            arm_obj.animation_data.action = act_ps
            scene.frame_set(frame)
            if act_name == "SkateVictory":
                turn_k = 1.0
                model_y = 0.0
                u_val = 1.0
            else:
                u_val = (frame - 1) / float(max(1, n_ps - 1))
                turn_k = _smooth01(u_val / 0.24)
                model_y = 0.080 * (1.0 - _smooth01((u_val - 0.42) / 0.26))

            arm_obj.rotation_euler = Euler((0.0, 0.0, -math.pi * 0.5 * (1.0 - turn_k)), "XYZ")
            arm_obj.location = Vector((0.0, 0.0, model_y))
            bpy.context.view_layer.update()

            hold_rot = Euler((math.pi * 0.5, 0.0, math.pi), "XYZ").to_quaternion()
            flat_rot = Euler((0.0, 0.0, math.pi + math.pi * 0.5 * turn_k), "XYZ").to_quaternion()
            hand_l = arm_obj.pose.bones.get("Hand.L")
            grip_w = (arm_obj.matrix_world @ hand_l.tail) if hand_l else Vector((0.36, -0.08, 0.80))
            truck_off = Vector((0.0, 0.215, -0.036))
            truck_off.rotate(hold_rot)
            hold_loc = grip_w - truck_off

            if u_val < 0.55:
                board_root.rotation_mode = "QUATERNION"
                board_root.rotation_quaternion = flat_rot
                board_root.location = Vector((0.0, 0.0, 0.0))
            elif u_val < 0.72:
                k_pop = _smooth01((u_val - 0.55) / 0.17)
                board_root.rotation_mode = "QUATERNION"
                board_root.rotation_quaternion = flat_rot.slerp(hold_rot, k_pop)
                board_root.location = Vector((0.0, 0.0, 0.0)).lerp(hold_loc, k_pop)
            else:
                board_root.rotation_mode = "QUATERNION"
                board_root.rotation_quaternion = hold_rot
                board_root.location = hold_loc

            bpy.context.view_layer.update()
            bc.point_camera(cam_obj, (0.25, -3.55, 1.48), (0.0, 0.0, 0.88))
            p_ps = os.path.join(RENDER_DIR, f"_tmp_{label}.png")
            scene.render.filepath = p_ps
            bpy.ops.render.render(write_still=True)
            ps_tmp.append(p_ps)
        board_root.rotation_mode = "XYZ"
        ps_sheet = os.path.join(RENDER_DIR, "powerslide_verify.png")
        bc.make_contact_sheet(ps_tmp, cols=4, rows=2, out_path=ps_sheet)
        print("[render] Saved:", ps_sheet)
        for p in ps_tmp:
            try:
                os.remove(p)
            except OSError:
                pass

        # 2-tile verification sheet for SkateCruise stance (rear chase + elevated toeside 3/4)
        cr_tmp = []
        act_cr, _ = actions["SkateCruise"]
        arm_obj.animation_data.action = act_cr
        board_root.rotation_euler = Euler((0.0, 0.0, math.pi), "XYZ")
        board_root.location = Vector((0.0, 0.0, 0.0))
        arm_obj.rotation_euler = Euler((0.0, 0.0, -math.pi * 0.5), "XYZ")
        arm_obj.location = Vector((0.0, 0.0, 0.080))
        scene.frame_set(1)
        bpy.context.view_layer.update()
        for label, cam_loc, tgt in [
            ("cr_rear", (0.0, -2.35, 1.15), (0.0, 0.0, 0.25)),
            ("cr_3q", (-1.55, -0.85, 0.78), (0.0, 0.0, 0.16)),
        ]:
            bc.point_camera(cam_obj, cam_loc, tgt)
            p_cr = os.path.join(RENDER_DIR, f"_tmp_{label}.png")
            scene.render.filepath = p_cr
            bpy.ops.render.render(write_still=True)
            cr_tmp.append(p_cr)
        cr_sheet = os.path.join(RENDER_DIR, "cruise_stance_verify.png")
        bc.make_contact_sheet(cr_tmp, cols=2, rows=1, out_path=cr_sheet)
        print("[render] Saved:", cr_sheet)
        for p in cr_tmp:
            try:
                os.remove(p)
            except OSError:
                pass
        board_root.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        board_root.location = Vector((0.0, 0.0, 0.0))

    bc.make_contact_sheet(tmp_files, cols=3, rows=2, out_path=SHEET_PATH)
    for p in tmp_files:
        try:
            os.remove(p)
        except OSError:
            pass
    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.objects.remove(ground, do_unlink=True)
    for lo in lights:
        bpy.data.objects.remove(lo, do_unlink=True)


def render_grind_verify_sheet(board_root, arm_obj, winter_mesh, actions):
    """Render a 3x2 contact sheet showing all 6 rail grind/slide animations locked onto a PS1 rail."""
    if not (winter_mesh and arm_obj):
        return
    scene = bpy.context.scene
    cam_obj, ground, lights = bc.setup_render_scene(scene, res_x=480, res_y=420, samples=14)

    # Build temporary PS1 rail matching obstacles.js (width 0.20m, yellow top strip 0.22m, height 0.74m)
    rail_h = 0.74
    rail_top_z = rail_h + 0.034
    rail_objs = []

    def make_solid_mat(name, color):
        m = bpy.data.materials.new(name=name)
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (*color, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.65
        return m

    mat_metal = make_solid_mat("_RailMetal", (0.65, 0.74, 0.83))
    mat_top = make_solid_mat("_RailTop", (1.0, 0.83, 0.23))
    mat_post = make_solid_mat("_RailPost", (0.15, 0.19, 0.25))

    def add_rail_box(name, loc, scale, mat):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
        obj = bpy.context.active_object
        obj.name = name
        obj.scale = scale
        obj.data.materials.append(mat)
        rail_objs.append(obj)

    add_rail_box("_RailBar", (0.0, 0.0, rail_h - 0.06), (0.20, 4.4, 0.12), mat_metal)
    add_rail_box("_RailTopStrip", (0.0, 0.0, rail_h + 0.012), (0.22, 4.44, 0.045), mat_top)
    for py in (-1.5, 0.0, 1.5):
        add_rail_box(f"_RailPost_{py}", (0.0, py, rail_h * 0.5 - 0.03), (0.12, 0.12, rail_h), mat_post)

    board_root.hide_render = False
    for c in board_root.children_recursive:
        c.hide_render = False
    winter_mesh.hide_render = False

    # (label, clip, pitch_x, yaw_y, roll_z, contact_local_blender, cam_loc, cam_tgt)
    # Reminder: in Blender verify space, travel forward = -Y, right/toeside = -X, left/heelside = +X, up = +Z
    grind_tiles = [
        ("g_5050", "Grind5050", 0.0, 0.0, 0.0, (0.0, 0.0, 0.024), (-3.15, 1.85, 1.62), (0.0, -0.10, 1.45)),
        ("g_50", "Grind50", 0.36, 0.0, 0.0, (0.0, -0.215, 0.024), (-3.25, 1.45, 1.56), (0.0, -0.05, 1.48)),
        ("g_nose", "GrindNose", -0.36, 0.0, 0.0, (0.0, 0.215, 0.024), (-3.25, 1.45, 1.56), (0.0, -0.05, 1.48)),
        ("g_crook", "GrindCrook", -0.32, -0.52, -0.18, (0.0, 0.215, 0.024), (-3.05, 1.85, 1.54), (0.0, -0.05, 1.45)),
        ("g_smith", "GrindSmith", -0.44, -0.58, 0.28, (0.0, -0.215, 0.018), (-3.20, 1.55, 1.46), (0.0, -0.05, 1.42)),
        ("g_bsboard", "GrindBoardslide", 0.0, math.pi * 0.5, 0.04, (0.0, 0.0, 0.076), (-2.95, -2.15, 1.56), (0.0, 0.0, 1.42)),
    ]

    gr_tmp = []
    board_root.rotation_mode = "QUATERNION"
    for label, clip_name, pitch_x, yaw_y, roll_z, contact_bl, cam_loc, cam_tgt in grind_tiles:
        act, _ = actions[clip_name]
        arm_obj.animation_data.action = act
        scene.frame_set(10)

        # Match Three.js Euler(pitchX, yawY, rollZ, 'YXZ')
        m_board = (
            Matrix.Rotation(yaw_y, 4, "Z")
            @ Matrix.Rotation(math.pi, 4, "Z")
            @ Matrix.Rotation(pitch_x, 4, "X")
            @ Matrix.Rotation(-roll_z, 4, "Y")
        )
        c_world = m_board @ Vector(contact_bl)
        board_loc = Vector((-c_world.x, 0.0, rail_top_z - c_world.z))

        board_root.rotation_quaternion = m_board.to_quaternion()
        board_root.location = board_loc

        arm_obj.rotation_euler = Euler((0.0, 0.0, -math.pi * 0.5 + yaw_y), "XYZ")
        arm_obj.location = board_loc + Vector((0.0, 0.0, 0.080))
        bpy.context.view_layer.update()

        bc.point_camera(cam_obj, cam_loc, cam_tgt)
        p_gr = os.path.join(RENDER_DIR, f"_tmp_{label}.png")
        scene.render.filepath = p_gr
        bpy.ops.render.render(write_still=True)
        gr_tmp.append(p_gr)

    board_root.rotation_mode = "XYZ"
    board_root.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
    board_root.location = Vector((0.0, 0.0, 0.0))

    gr_sheet = os.path.join(RENDER_DIR, "grind_tricks_verify.png")
    bc.make_contact_sheet(gr_tmp, cols=3, rows=2, out_path=gr_sheet)
    print("[render] Saved:", gr_sheet)
    for p in gr_tmp:
        try:
            os.remove(p)
        except OSError:
            pass
    for ro in rail_objs:
        bpy.data.objects.remove(ro, do_unlink=True)
    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.objects.remove(ground, do_unlink=True)
    for lo in lights:
        bpy.data.objects.remove(lo, do_unlink=True)


def export_glb(filepath, objects, include_anims=False, include_materials=True):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_skins=include_anims,
        export_animations=include_anims,
        export_animation_mode="NLA_TRACKS" if include_anims else "ACTIONS",
        export_materials="EXPORT" if include_materials else "NONE",
        export_image_format="WEBP" if include_materials else "NONE",
        export_image_quality=88,
        export_image_webp_fallback=False,
        export_frame_range=False,
        export_force_sampling=include_anims,
        export_frame_step=3,
        export_optimize_animation_size=include_anims,
        export_optimize_animation_keep_anim_armature=include_anims,
        export_nla_strips=include_anims,
    )
    print(f"[export] {filepath} ({os.path.getsize(filepath)/1024:.1f} KB)")


def main():
    grinds_only = "--grinds-only" in sys.argv
    clear_all_objects()
    bpy.context.scene.render.fps = 30

    # 1. Build Skateboard (export unless --grinds-only)
    print("[board] Building PS1 skateboard...")
    board_root, deck_obj, wheel_objs = build_skateboard()
    board_tris = sum(len(p.vertices) - 2 for p in deck_obj.data.polygons)
    for w in wheel_objs:
        board_tris += sum(len(p.vertices) - 2 for p in w.data.polygons)
    print(f"[board] Total tris: {board_tris}")
    if not grinds_only:
        export_glb(BOARD_GLB, [board_root, deck_obj, *wheel_objs], include_anims=False, include_materials=True)

    # 2. Build & export Collectibles + 12 Word Letters GLB
    all_collectibles = []
    if not grinds_only:
        print("[collectibles] Building Bagel, Crown, Shengjianbao, and 12 word letters...")
        col_img = build_collectibles_texture()
        col_mat = make_ps1_mat("Collectibles_PS1", col_img)
        bagel = build_bagel(col_mat)
        crown = build_crown(col_mat)
        bun = build_shengjianbao(col_mat)
        letter_chars = sorted(set("INTERACTIONDESIGNTOKEN"))
        letters = [build_word_letter(ch, col_mat) for ch in letter_chars]
        all_collectibles = [bagel, crown, bun, *letters]
        export_glb(COLLECTIBLES_GLB, all_collectibles, include_anims=False, include_materials=True)

    # 3. Create 22-bone armature matching build_character.py & export all 22 skate animations
    print("[anims] Building 22 regular-stance skate animations (including 6 rail tricks)...")
    arm_obj = bc.create_armature()
    actions = build_skate_animations(arm_obj)
    bc.set_nla_tracks(arm_obj, actions, list(actions.keys()), mute=False)
    arm_obj.animation_data.action = None
    export_glb(ANIMS_GLB, [arm_obj], include_anims=True, include_materials=False)
    bc.set_nla_tracks(arm_obj, actions, list(actions.keys()), mute=True)

    # 4. Append Winter mesh briefly for visual verification contact sheet
    winter_mesh = None
    if os.path.exists(WINTER_BLEND):
        with bpy.data.libraries.load(WINTER_BLEND, link=False) as (data_from, data_to):
            data_to.objects = [n for n in data_from.objects if "Alexis" in n or "Mesh" in n or "Character" in n]
        for obj in data_to.objects:
            if obj is not None and obj.type == "MESH":
                bpy.context.collection.objects.link(obj)
                winter_mesh = obj
                winter_mesh.parent = arm_obj
                for mod in winter_mesh.modifiers:
                    if mod.type == "ARMATURE":
                        mod.object = arm_obj
                break

    if grinds_only:
        print("[render] Rendering 6 rail grind/slide verification contact sheet...")
        render_grind_verify_sheet(board_root, arm_obj, winter_mesh, actions)
    else:
        print("[render] Rendering skate assets contact sheet...")
        render_contact_sheet(board_root, all_collectibles, arm_obj, winter_mesh, actions)
        render_grind_verify_sheet(board_root, arm_obj, winter_mesh, actions)
        print("[done] Saved:", SHEET_PATH)


if __name__ == "__main__":
    main()
