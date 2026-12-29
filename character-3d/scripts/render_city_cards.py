"""
Render 3 authentic PS1-styled widescreen (560x240) city preview cards for the
/skate THPS level-select carousel directly from the exported game GLBs, with:
  - Painted PS1 sky backdrops (clouds, golden dusk sun, Nordic aurora, neon stars)
  - Montréal: Mount Royal + Cross on RIGHT, Jacques Cartier back-skyline, STM bus, BIXI riders & pedestrians
  - Umeå: "Grön eld" green glass sculpture in front of Rådhuset, passing SJ train & pedestrians
  - Shanghai: Dense Pudong back-skyline, real multi-colored Chinese neon signs, taxis/EVs/delivery scooters & sidewalk crowd

Run via headless Blender:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python \
    character-3d/scripts/render_city_cards.py
"""

import math
import os
import numpy as np
import bpy
from mathutils import Vector

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
GLB_DIR = os.path.join(REPO_ROOT, "public", "game")
OUT_DIR = os.path.join(REPO_ROOT, "src", "images", "skate")

RES_X = 560
RES_Y = 240


def hex_to_linear(hex_str):
    hex_str = hex_str.lstrip("#")
    vals = [int(hex_str[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]

    def srgb_to_lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (srgb_to_lin(vals[0]), srgb_to_lin(vals[1]), srgb_to_lin(vals[2]), 1.0)


def hex_rgb01(hex_str):
    hex_str = hex_str.lstrip("#")
    return np.array([int(hex_str[i : i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float32)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def create_packed_rgba_img(name, rgb_topdown):
    h, w, _ = rgb_topdown.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.flipud(np.clip(rgb_topdown, 0.0, 1.0))
    img.pixels.foreach_set(rgba.ravel())
    img.pack()
    return img


def paint_sky_backdrop(city_id):
    """Build a crisp painted PS1 skybox plane image (512x256, top-down numpy)."""
    W, H = 512, 256
    buf = np.zeros((H, W, 3), dtype=np.float32)
    rng = np.random.default_rng({"montreal": 11, "umea": 22, "shanghai": 33}[city_id])

    if city_id == "montreal":
        stops = [
            (0.0, hex_rgb01("#1e3564")),
            (0.32, hex_rgb01("#3f6398")),
            (0.58, hex_rgb01("#9f6c78")),
            (0.80, hex_rgb01("#ea9a60")),
            (1.0, hex_rgb01("#f8ca82")),
        ]
    elif city_id == "umea":
        stops = [
            (0.0, hex_rgb01("#162646")),
            (0.38, hex_rgb01("#2b4674")),
            (0.70, hex_rgb01("#7f87ac")),
            (0.90, hex_rgb01("#cbb0b8")),
            (1.0, hex_rgb01("#e4cbc2")),
        ]
    else:
        stops = [
            (0.0, hex_rgb01("#07081a")),
            (0.38, hex_rgb01("#14153c")),
            (0.68, hex_rgb01("#341a5e")),
            (0.88, hex_rgb01("#642474")),
            (1.0, hex_rgb01("#2c2a6c")),
        ]

    for y in range(H):
        t = y / (H - 1)
        col = stops[-1][1]
        for i in range(len(stops) - 1):
            t0, c0 = stops[i]
            t1, c1 = stops[i + 1]
            if t0 <= t <= t1:
                k = (t - t0) / max(1e-4, t1 - t0)
                col = c0 * (1.0 - k) + c1 * k
                break
        buf[y, :] = col

    yy, xx = np.mgrid[0:H, 0:W]

    def add_glow(cx, cy, rad, color_hex, strength=0.6):
        c = hex_rgb01(color_hex)
        d = np.hypot(xx - cx, yy - cy) / rad
        m = np.clip(1.0 - d, 0.0, 1.0) ** 2.0 * strength
        buf[:] = np.clip(buf + m[:, :, None] * c, 0.0, 1.0)

    def add_cloud(cx, cy, rx, ry, body_hex, rim_hex, puffs=5):
        body = hex_rgb01(body_hex)
        rim = hex_rgb01(rim_hex)
        for i in range(puffs):
            t = i / max(1, puffs - 1)
            px = cx + (t - 0.5) * rx * 1.4
            py = cy - math.sin(t * math.pi) * ry * 0.45
            pr = ry * (0.65 + math.sin(t * math.pi) * 0.48)
            dr = np.hypot((xx - px) / (pr * 1.35), (yy - (py + pr * 0.28)) / (pr * 0.62))
            buf[dr < 1.0] = buf[dr < 1.0] * 0.35 + rim * 0.65
            db = np.hypot((xx - px) / (pr * 1.28), (yy - py) / (pr * 0.64))
            buf[db < 1.0] = buf[db < 1.0] * 0.28 + body * 0.72

    if city_id == "montreal":
        add_glow(280, 210, 140, "#ffcf7c", 0.52)
        add_cloud(96, 138, 62, 22, "#c6786e", "#ffd48c", 5)
        add_cloud(260, 118, 76, 26, "#c0726b", "#ffda9a", 6)
        add_cloud(420, 142, 68, 22, "#b56c6a", "#ffc884", 5)
        add_cloud(180, 168, 56, 13, "#a86464", "#ffdca0", 4)
    elif city_id == "umea":
        # Subtle painted mint/teal northern aurora ribbon
        for y_off, col_hex, alpha in ((58, "#58f0bc", 0.28), (82, "#78dcff", 0.20)):
            band_y = y_off + np.sin(xx * 0.018) * 14.0
            m = np.exp(-((yy - band_y) / 16.0) ** 2) * alpha
            buf[:] = np.clip(buf + m[:, :, None] * hex_rgb01(col_hex), 0.0, 1.0)
        for _ in range(55):
            sx, sy = int(rng.integers(0, W)), int(rng.integers(0, int(H * 0.48)))
            buf[sy : sy + 2, sx : sx + 2] = (0.95, 0.98, 1.0)
        add_glow(256, 220, 160, "#ffe4c8", 0.36)
        add_cloud(108, 152, 68, 14, "#8694b4", "#e6d2d8", 5)
        add_cloud(316, 146, 82, 16, "#7f90b2", "#ebd4d8", 6)
        add_cloud(440, 164, 58, 12, "#7c8cae", "#e6d0d0", 4)
    else:
        add_glow(140, 214, 155, "#ff3ca8", 0.36)
        add_glow(265, 222, 165, "#32dcff", 0.30)
        add_glow(410, 210, 145, "#ff48b8", 0.32)
        for _ in range(90):
            sx, sy = int(rng.integers(0, W)), int(rng.integers(0, int(H * 0.56)))
            c = (0.72, 0.96, 1.0) if rng.random() > 0.5 else (1.0, 0.80, 0.94)
            buf[sy : sy + 2, sx : sx + 2] = c
        add_cloud(110, 134, 72, 18, "#2a1b52", "#ff4eb0", 5)
        add_cloud(285, 118, 84, 21, "#251a4d", "#40d8ff", 6)
        add_cloud(432, 144, 68, 17, "#2c1c56", "#ff52b8", 5)

    return create_packed_rgba_img(f"sky_{city_id}", buf)


def add_sky_plane(city_id, dist_y=155.0, z_center=26.0, width=320.0, height=118.0):
    img = paint_sky_backdrop(city_id)
    mat = bpy.data.materials.new(f"SkyPlaneMat_{city_id}")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    emit.inputs["Strength"].default_value = 1.0
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest"
    nt.links.new(tex.outputs["Color"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])

    bpy.ops.mesh.primitive_plane_add(
        size=1.0,
        location=(0.0, dist_y, z_center),
        rotation=(math.radians(90.0), 0.0, 0.0),
    )
    plane = bpy.context.active_object
    plane.name = f"SkyPlane_{city_id}"
    plane.scale = (width, height, 1.0)
    plane.data.materials.append(mat)
    return plane


def configure_render(scene, fallback_hex):
    for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
        try:
            scene.render.engine = eng
            break
        except TypeError:
            continue

    scene.render.resolution_x = RES_X
    scene.render.resolution_y = RES_Y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.filter_size = 0.01

    try:
        scene.eevee.taa_render_samples = 8
    except AttributeError:
        pass
    try:
        scene.eevee.use_bloom = False
    except AttributeError:
        pass

    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.12

    world = bpy.data.worlds.new("CityWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_to_linear(fallback_hex)
        bg.inputs["Strength"].default_value = 1.0


def set_ps1_textures():
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        nt = mat.node_tree
        for node in nt.nodes:
            if node.type == "TEX_IMAGE":
                node.interpolation = "Closest"
            elif node.type == "BSDF_PRINCIPLED":
                if "Roughness" in node.inputs and not node.inputs["Roughness"].is_linked:
                    node.inputs["Roughness"].default_value = 0.9
                if "Specular IOR Level" in node.inputs:
                    node.inputs["Specular IOR Level"].default_value = 0.08


def make_color_mat(name, color_hex, roughness=0.95, emission_strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    lin = hex_to_linear(color_hex)
    bsdf.inputs["Base Color"].default_value = lin
    bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.05
    if emission_strength > 0 and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = lin
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_plane(name, loc, scale_xy, mat):
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (scale_xy[0], scale_xy[1], 1.0)
    obj.data.materials.append(mat)
    return obj


def add_box(name, loc, dims, mat):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = dims
    obj.data.materials.append(mat)
    return obj


def add_pedestrian(name, loc, top_hex, pants_hex, skin_hex, hair_hex):
    """Simple crisp low-poly PS1 sidewalk pedestrian figure matching billboard archetypes."""
    top_m = make_color_mat(f"{name}_top", top_hex, roughness=0.9)
    pants_m = make_color_mat(f"{name}_pants", pants_hex, roughness=0.9)
    skin_m = make_color_mat(f"{name}_skin", skin_hex, roughness=0.85)
    hair_m = make_color_mat(f"{name}_hair", hair_hex, roughness=0.9)
    x, y, z = loc
    add_box(f"{name}_legs", (x, y, z + 0.42), (0.36, 0.22, 0.84), pants_m)
    add_box(f"{name}_torso", (x, y, z + 1.12), (0.48, 0.28, 0.62), top_m)
    add_box(f"{name}_head", (x, y, z + 1.56), (0.28, 0.26, 0.30), skin_m)
    add_box(f"{name}_hair", (x, y, z + 1.72), (0.31, 0.28, 0.14), hair_m)


def add_camera(loc, target, lens=22.0):
    cam_data = bpy.data.cameras.new("CityCam")
    cam_data.lens = lens
    cam_data.clip_start = 0.1
    cam_data.clip_end = 420.0
    cam_obj = bpy.data.objects.new("CityCam", cam_data)
    bpy.context.scene.collection.objects.link(cam_obj)
    cam_obj.location = Vector(loc)
    direction = Vector(target) - Vector(loc)
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam_obj
    return cam_obj


def add_sun(name, rot_deg, energy, color_hex):
    ld = bpy.data.lights.new(name, type="SUN")
    ld.energy = energy
    ld.color = hex_to_linear(color_hex)[:3]
    ld.use_shadow = True
    ld.angle = math.radians(12.0)
    lo = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(lo)
    lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)
    return lo


def add_area(name, loc, target, energy, color_hex, size=14.0):
    ld = bpy.data.lights.new(name, type="AREA")
    ld.energy = energy
    ld.color = hex_to_linear(color_hex)[:3]
    ld.size = size
    lo = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(lo)
    lo.location = Vector(loc)
    direction = Vector(target) - Vector(loc)
    lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return lo


def import_glb_map(glb_name):
    before = set(bpy.context.scene.objects)
    path = os.path.join(GLB_DIR, glb_name)
    bpy.ops.import_scene.gltf(filepath=path)
    set_ps1_textures()
    by_name = {}
    for obj in bpy.context.scene.objects:
        if obj in before:
            continue
        if obj.type == "MESH":
            obj.hide_render = True
            by_name[obj.name] = obj
    print(f"[import] {glb_name}: {sorted(by_name.keys())}")
    return by_name


def place(by_name, name, loc, rot_z_deg=0.0, scale=1.0):
    src = by_name.get(name)
    if not src:
        print(f"[warn] missing mesh: {name}")
        return None
    dup = src.copy()
    dup.data = src.data
    dup.hide_render = False
    dup.location = Vector(loc)
    dup.rotation_euler = (0.0, 0.0, math.radians(rot_z_deg))
    if isinstance(scale, tuple):
        dup.scale = scale
    else:
        dup.scale = (scale, scale, scale)
    bpy.context.scene.collection.objects.link(dup)
    return dup


def boost_emission(obj, strength=1.15):
    if not obj:
        return
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = nt.nodes.get("Principled BSDF")
        tex = next((n for n in nt.nodes if n.type == "TEX_IMAGE"), None)
        if bsdf and tex and "Emission Color" in bsdf.inputs:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = strength


def add_road_strip(road_hex, curb_hex, flank_l_hex, flank_r_hex, stripe_hex, length=130.0, y_center=48.0):
    road_mat = make_color_mat("Road", road_hex)
    curb_mat = make_color_mat("Curb", curb_hex)
    flank_l = make_color_mat("FlankL", flank_l_hex)
    flank_r = make_color_mat("FlankR", flank_r_hex)
    stripe_mat = make_color_mat("Stripe", stripe_hex, emission_strength=0.1)

    add_plane("RoadPlane", (0, y_center, 0.0), (7.6, length), road_mat)
    add_box("CurbL", (-4.4, y_center, 0.12), (1.6, length, 0.24), curb_mat)
    add_box("CurbR", (4.4, y_center, 0.12), (1.6, length, 0.24), curb_mat)
    add_plane("FlankL", (-24.0, y_center, 0.0), (38.0, length), flank_l)
    add_plane("FlankR", (24.0, y_center, 0.0), (38.0, length), flank_r)

    for lx in (-1.25, 1.25):
        y = 0.0
        while y < length - 8.0:
            add_plane(f"Stripe_{lx}_{y}", (lx, y, 0.02), (0.14, 3.2), stripe_mat)
            y += 7.5


def render_montreal():
    clear_scene()
    scene = bpy.context.scene
    configure_render(scene, "#1e3564")
    add_sky_plane("montreal", dist_y=155.0, z_center=34.0, width=360.0, height=76.0)
    m = import_glb_map("landmarks_montreal.glb")

    add_road_strip("#3d3e44", "#7b7e86", "#585550", "#3e5932", "#d4be82")
    add_sun("Sun", (58, 12, -38), 3.4, "#ffda9e")
    add_area("SkyFill", (-18, 2, 16), (2, 18, 3), 240, "#8eb8e8", size=24)

    # Left: Mile End triplexes + spiral stairs + Bagel Shop + foreground kicker/cone
    place(m, "Mtl_TriplexA", (-8.0, 12.0, 0.0))
    place(m, "Mtl_SpiralStairs", (-5.0, 12.0, 0.0))
    place(m, "Mtl_BagelShop", (-8.2, 24.5, 0.0))
    place(m, "Mtl_TriplexB", (-8.0, 36.0, 0.0))
    place(m, "Mtl_OrangeCone", (-2.1, 8.2, 0.0), rot_z_deg=15)
    place(m, "Mtl_RoadworkKicker", (-1.9, 13.5, 0.0))

    # Right: Mount Royal ridge + Cross + lush park trees + BIXI rack + STM bus driving down!
    place(m, "Mtl_BixiRack", (5.2, 9.2, 0.0))
    place(m, "Mtl_StmShelter", (5.6, 17.5, 0.0), rot_z_deg=180)
    place(m, "Mtl_ParkTree", (7.8, 12.5, 0.0), rot_z_deg=15, scale=1.18)
    place(m, "Mtl_ParkTree", (8.2, 24.0, 0.0), rot_z_deg=95, scale=1.28)
    place(m, "Mtl_ParkTree", (9.6, 36.0, 0.0), rot_z_deg=175, scale=1.42)
    place(m, "Mtl_MountRoyalRidge", (34.0, 68.0, -1.0), rot_z_deg=172, scale=0.78)
    cross = place(m, "Mtl_MountRoyalCross", (27.5, 62.0, 10.6), rot_z_deg=170, scale=0.68)
    boost_emission(cross, 2.2)

    # Driving STM buses + BIXI cyclists riding by!
    place(m, "Mtl_StmBus", (2.6, 20.5, 0.0), rot_z_deg=174)
    place(m, "Mtl_BixiRider", (-3.1, 11.2, 0.0), rot_z_deg=0, scale=1.05)
    place(m, "Mtl_BixiRider", (3.3, 12.8, 0.0), rot_z_deg=180, scale=1.05)
    place(m, "Mtl_BixiRider", (-3.0, 26.0, 0.0), rot_z_deg=0, scale=1.05)

    # Sidewalk pedestrians
    add_pedestrian("MP1", (-5.2, 9.4, 0.0), "#d93b32", "#24304a", "#f0c8a8", "#3d2618")
    add_pedestrian("MP2", (-5.5, 19.2, 0.0), "#289fa8", "#1f2432", "#e8c4a0", "#1a1c24")
    add_pedestrian("MP3", (5.2, 13.8, 0.0), "#f2c12e", "#2a2e38", "#8d5b3e", "#161214")
    add_pedestrian("MP4", (5.6, 26.5, 0.0), "#7c2c40", "#202430", "#b07452", "#2d1d16")

    # Layered downtown skyline + deep Jacques Cartier Bridge back-skyline
    place(m, "Mtl_DowntownSkyline", (-2.0, 88.0, -1.0), rot_z_deg=0, scale=0.66)
    place(m, "Mtl_BackSkyline", (0.0, 118.0, -1.5), rot_z_deg=0, scale=0.78)

    add_camera((-0.6, 0.8, 2.55), (1.0, 28.0, 5.4), lens=22.5)
    out = os.path.join(OUT_DIR, "city-montreal.png")
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print(f"[rendered] {out}")


def render_umea():
    clear_scene()
    scene = bpy.context.scene
    configure_render(scene, "#162646")
    add_sky_plane("umea", dist_y=155.0, z_center=36.0, width=360.0, height=80.0)
    m = import_glb_map("landmarks_umea.glb")

    add_road_strip("#5c616c", "#8e939e", "#6f737d", "#6f737d", "#d9dde4")
    add_sun("Sun", (52, -16, 40), 2.1, "#ffe0b8")
    add_area("NordicFill", (16, 2, 18), (0, 20, 4), 120, "#8ab4e6", size=24)

    place(m, "Umea_NordicFacadeA", (-9.4, 13.0, 0.0))
    place(m, "Umea_NordicFacadeB", (-9.6, 28.0, 0.0))
    place(m, "Umea_GalleriaFacade", (9.6, 15.0, 0.0), rot_z_deg=180)
    place(m, "Umea_NordicFacadeA", (9.6, 30.0, 0.0), rot_z_deg=180)

    for side, y_pos, rot, sc in [
        (-5.8, 9.5, 18, 1.05),
        (5.9, 10.5, 72, 1.08),
        (-6.2, 22.0, 140, 1.18),
        (6.3, 24.0, 210, 1.22),
        (-6.8, 36.0, 60, 1.24),
        (6.9, 38.0, 195, 1.28),
    ]:
        place(m, "Umea_SilverBirch", (side, y_pos, 0.0), rot_z_deg=rot, scale=sc)

    arch = place(m, "Umea_LightCableArch", (0.0, 12.0, 0.0), scale=1.14)
    boost_emission(arch, 0.55)
    place(m, "Umea_CafePlanter", (-2.2, 7.6, 0.0))
    place(m, "Umea_TimberKicker", (2.1, 13.8, 0.0))
    place(m, "Umea_BikeRackRow", (5.0, 7.8, 0.0))

    # Heroic "Grön eld" emerald glass sculpture right in front of Rådhuset + passing SJ train!
    place(m, "Umea_TownHall", (0.0, 82.0, -0.4), scale=0.68)
    place(m, "Umea_GronEld", (0.5, 52.0, 0.0), rot_z_deg=10, scale=1.28)
    sj = place(m, "Umea_SJTrain", (-3.5, 66.0, 0.2), rot_z_deg=0, scale=0.92)
    boost_emission(sj, 0.4)

    # Sidewalk pedestrians
    add_pedestrian("UP1", (-5.2, 11.2, 0.0), "#f2c12e", "#2a2e38", "#f0c8a8", "#3d2618")
    add_pedestrian("UP2", (-5.6, 20.4, 0.0), "#d93b32", "#24304a", "#c88e68", "#261b14")
    add_pedestrian("UP3", (5.2, 12.4, 0.0), "#426a9c", "#2a2e36", "#f5d4bc", "#a86832")
    add_pedestrian("UP4", (5.6, 24.5, 0.0), "#2a3c34", "#322e2b", "#6e442c", "#141010")

    add_camera((0.4, 0.5, 2.45), (0.0, 36.0, 6.2), lens=22.0)
    out = os.path.join(OUT_DIR, "city-umea.png")
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print(f"[rendered] {out}")


def render_shanghai():
    clear_scene()
    scene = bpy.context.scene
    configure_render(scene, "#07081a")
    add_sky_plane("shanghai", dist_y=158.0, z_center=40.0, width=380.0, height=84.0)
    m = import_glb_map("landmarks_shanghai.glb")

    road_mat = make_color_mat("ShRoad", "#191c2b")
    curb_mat = make_color_mat("ShCurb", "#394264")
    sidewalk_mat = make_color_mat("ShWalk", "#24283b")
    water_mat = make_color_mat("ShWater", "#10284c", roughness=0.45, emission_strength=0.45)
    stripe_mat = make_color_mat("ShStripe", "#4ce0ff", emission_strength=0.9)

    add_plane("ShRoadPlane", (0, 28, 0.0), (7.6, 62.0), road_mat)
    add_box("ShCurbL", (-4.4, 28, 0.12), (1.6, 62.0, 0.24), curb_mat)
    add_box("ShCurbR", (4.4, 28, 0.12), (1.6, 62.0, 0.24), curb_mat)
    add_plane("ShWalkL", (-11.8, 28, 0.02), (13.2, 62.0), sidewalk_mat)
    add_plane("ShWalkR", (11.8, 28, 0.02), (13.2, 62.0), sidewalk_mat)
    add_plane("HuangpuWater", (0, 74, -3.2), (220.0, 96.0), water_mat)
    bank_mat = make_color_mat("ShBank", "#14182b")
    add_plane("PudongBank", (0, 118, -3.1), (260.0, 48.0), bank_mat)

    for lx in (-1.25, 1.25):
        y = 0.0
        while y < 56.0:
            add_plane(f"ShStripe_{lx}_{y}", (lx, y, 0.02), (0.14, 3.2), stripe_mat)
            y += 7.5

    add_sun("Moon", (55, 22, -28), 1.8, "#b8d0ff")
    add_area("NeonPink", (-16, 10, 12), (0, 20, 4), 480, "#ff4ca8", size=22)
    add_area("NeonCyan", (16, 8, 12), (0, 20, 4), 420, "#38d9ff", size=22)

    # Flanking Nanjing Road towers + dense multi-colored REAL Chinese neon vertical signs!
    b_a = place(m, "Sh_NanjingBldgA", (-13.0, 16.0, -0.5), scale=0.9)
    b_b = place(m, "Sh_NanjingBldgB", (13.0, 19.0, -0.5), rot_z_deg=180, scale=0.9)
    boost_emission(b_a, 0.8)
    boost_emission(b_b, 0.8)
    s_a1 = place(m, "Sh_NeonSignClusterA", (-7.9, 15.5, -0.6), rot_z_deg=0, scale=0.92)
    s_b1 = place(m, "Sh_NeonSignClusterB", (-8.1, 28.0, -0.4), rot_z_deg=0, scale=0.92)
    s_b2 = place(m, "Sh_NeonSignClusterB", (7.9, 17.0, -0.6), rot_z_deg=180, scale=0.92)
    s_a2 = place(m, "Sh_NeonSignClusterA", (8.1, 29.5, -0.4), rot_z_deg=180, scale=0.92)
    for so in (s_a1, s_b1, s_b2, s_a2):
        boost_emission(so, 1.0)

    # City cars & electric delivery scooters replacing the old bus/tram!
    car_a = place(m, "Sh_CityCarA", (2.3, 14.5, 0.0), rot_z_deg=0)
    car_b = place(m, "Sh_CityCarB", (-2.2, 25.0, 0.0), rot_z_deg=180)
    sc_a = place(m, "Sh_DeliveryRider", (3.2, 9.6, 0.0), rot_z_deg=0)
    sc_b = place(m, "Sh_DeliveryRiderB", (-3.2, 16.5, 0.0), rot_z_deg=180)
    for vo in (car_a, car_b, sc_a, sc_b):
        boost_emission(vo, 0.72)

    # Diverse sidewalk pedestrian crowd lining both Nanjing Road sides!
    ped_specs = [
        (-5.1, 8.2, "#d93b32", "#24304a", "#f0c8a8", "#3d2618"),
        (-5.9, 11.4, "#f2c12e", "#2a2e38", "#8d5b3e", "#161214"),
        (-5.2, 15.0, "#289fa8", "#1f2432", "#e8c4a0", "#1a1c24"),
        (-6.1, 19.6, "#d88ca4", "#3c5478", "#f5d4bc", "#a86832"),
        (-5.4, 24.8, "#426a9c", "#2a2e36", "#6e442c", "#141010"),
        (5.1, 9.0, "#3a4152", "#1e222a", "#c88e68", "#261b14"),
        (5.9, 12.6, "#7c2c40", "#202430", "#b07452", "#2d1d16"),
        (5.3, 16.8, "#2a3c34", "#322e2b", "#e0b088", "#1c1a1c"),
        (6.0, 21.5, "#d93b32", "#24304a", "#f0c8a8", "#1a1c24"),
        (5.4, 26.2, "#f2c12e", "#2a2e38", "#e8c4a0", "#3d2618"),
    ]
    for i, (px, py, top, pants, skin, hair) in enumerate(ped_specs):
        add_pedestrian(f"SP{i}", (px, py, 0.02), top, pants, skin, hair)

    # Glowing Huangpu barge
    barge = place(m, "Sh_RiverBarge", (-10.0, 52.0, -3.0), rot_z_deg=8)
    boost_emission(barge, 1.0)

    # Pudong Supertall Trio + dense glowing back-skyline behind them!
    pearl = place(m, "Sh_OrientalPearl", (-18.5, 104.0, -3.1), scale=0.72)
    opener = place(m, "Sh_BottleOpener", (0.0, 110.0, -3.1), scale=0.68)
    twisty = place(m, "Sh_TwistyTower", (18.5, 106.0, -3.1), scale=0.68)
    back_sky = place(m, "Sh_PudongBackSkyline", (0.0, 128.0, -3.2), scale=0.82)
    for to in (pearl, opener, twisty, back_sky):
        boost_emission(to, 1.05)

    add_camera((-0.2, 0.4, 2.65), (0.0, 48.0, 12.2), lens=20.0)
    out = os.path.join(OUT_DIR, "city-shanghai.png")
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print(f"[rendered] {out}")


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    render_montreal()
    render_umea()
    render_shanghai()
    print("[done] Rendered all 3 painted THPS city preview cards.")


if __name__ == "__main__":
    main()
