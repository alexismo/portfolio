import * as THREE from "three";

const PED_COUNT = 8;
const CELL_W = 64;
const CELL_H = 128;

// 8 diverse pixel-art PS1 pedestrian archetypes
const ARCHETYPES = [
  { skin: "#f0c8a8", hair: "#3d2618", hairStyle: "short", top: "#d93b32", pants: "#24304a", shoe: "#e8e8ec", acc: "backpack" },
  { skin: "#8d5b3e", hair: "#161214", hairStyle: "curly", top: "#f2c12e", pants: "#2a2e38", shoe: "#302826", acc: "tote" },
  { skin: "#e8c4a0", hair: "#1a1c24", hairStyle: "bob", top: "#289fa8", pants: "#1f2432", shoe: "#f0f2f4", acc: "none" },
  { skin: "#c88e68", hair: "#261b14", hairStyle: "cap", cap: "#254880", top: "#3a4152", pants: "#1e222a", shoe: "#18181a", acc: "briefcase" },
  { skin: "#f5d4bc", hair: "#a86832", hairStyle: "bun", top: "#d88ca4", pants: "#3c5478", shoe: "#ede6df", acc: "bags" },
  { skin: "#6e442c", hair: "#141010", hairStyle: "beanie", cap: "#d64526", top: "#426a9c", pants: "#2a2e36", shoe: "#d8dce0", acc: "headphones" },
  { skin: "#e0b088", hair: "#1c1a1c", hairStyle: "short", top: "#2a3c34", pants: "#322e2b", shoe: "#1c1c1c", acc: "scarf" },
  { skin: "#b07452", hair: "#2d1d16", hairStyle: "bob", top: "#7c2c40", pants: "#202430", shoe: "#c8a882", acc: "coffee" },
];

function drawPedestrianSprite(ctx, idx, a) {
  const ox = idx * CELL_W;
  const cx = ox + CELL_W / 2;

  // Ground contact shadow pill
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.beginPath();
  ctx.ellipse(cx, 121, 16, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Legs & shoes (slight stride silhouette for lively read)
  ctx.fillStyle = a.pants;
  ctx.fillRect(cx - 10, 74, 9, 40);
  ctx.fillRect(cx + 2, 74, 9, 38);
  ctx.fillStyle = a.shoe;
  ctx.fillRect(cx - 12, 113, 12, 6);
  ctx.fillRect(cx + 1, 111, 12, 6);

  // Backpack drawn behind torso
  if (a.acc === "backpack") {
    ctx.fillStyle = "#2b3648";
    ctx.fillRect(cx + 10, 42, 8, 28);
  }

  // Torso / jacket / coat
  ctx.fillStyle = a.top;
  ctx.fillRect(cx - 14, 38, 28, 38);
  // Subtle PS1 shading stripe down left edge
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(cx - 14, 38, 6, 38);
  // Subtle highlight right side
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.fillRect(cx + 8, 38, 6, 36);

  // Arms
  ctx.fillStyle = a.top;
  ctx.fillRect(cx - 20, 40, 6, 26);
  ctx.fillRect(cx + 14, 40, 6, 25);
  // Hands
  ctx.fillStyle = a.skin;
  ctx.fillRect(cx - 20, 66, 6, 6);
  ctx.fillRect(cx + 14, 65, 6, 6);

  // Accessories
  if (a.acc === "tote") {
    ctx.fillStyle = "#f2eadc";
    ctx.fillRect(cx - 23, 68, 12, 18);
    ctx.fillStyle = "#c44536";
    ctx.fillRect(cx - 23, 74, 12, 4);
  } else if (a.acc === "briefcase") {
    ctx.fillStyle = "#4d3222";
    ctx.fillRect(cx + 12, 70, 14, 12);
    ctx.fillStyle = "#d4b060";
    ctx.fillRect(cx + 17, 74, 4, 3);
  } else if (a.acc === "bags") {
    ctx.fillStyle = "#f05a94";
    ctx.fillRect(cx - 24, 68, 11, 16);
    ctx.fillStyle = "#42c8f0";
    ctx.fillRect(cx + 13, 68, 11, 15);
  } else if (a.acc === "scarf") {
    ctx.fillStyle = "#e6c84c";
    ctx.fillRect(cx - 11, 35, 22, 8);
    ctx.fillRect(cx + 4, 42, 6, 18);
  } else if (a.acc === "coffee") {
    ctx.fillStyle = "#f8f4ee";
    ctx.fillRect(cx + 14, 60, 6, 8);
    ctx.fillStyle = "#6c4830";
    ctx.fillRect(cx + 14, 63, 6, 3);
  }

  // Head
  ctx.fillStyle = a.skin;
  ctx.fillRect(cx - 9, 14, 18, 22);
  // Eyes
  ctx.fillStyle = "#16141a";
  ctx.fillRect(cx - 5, 22, 3, 3);
  ctx.fillRect(cx + 3, 22, 3, 3);

  // Hair / hats
  ctx.fillStyle = a.hair;
  if (a.hairStyle === "short") {
    ctx.fillRect(cx - 10, 10, 20, 9);
    ctx.fillRect(cx - 10, 15, 3, 8);
    ctx.fillRect(cx + 7, 15, 3, 8);
  } else if (a.hairStyle === "curly") {
    ctx.fillRect(cx - 12, 8, 24, 12);
    ctx.fillRect(cx - 13, 14, 5, 10);
    ctx.fillRect(cx + 8, 14, 5, 10);
  } else if (a.hairStyle === "bob") {
    ctx.fillRect(cx - 11, 9, 22, 10);
    ctx.fillRect(cx - 12, 16, 4, 18);
    ctx.fillRect(cx + 8, 16, 4, 18);
  } else if (a.hairStyle === "bun") {
    ctx.fillRect(cx - 10, 11, 20, 8);
    ctx.fillRect(cx - 5, 4, 10, 8);
  } else if (a.hairStyle === "cap") {
    ctx.fillStyle = a.cap || "#254880";
    ctx.fillRect(cx - 10, 9, 20, 9);
    ctx.fillRect(cx - 12, 16, 26, 4);
  } else if (a.hairStyle === "beanie") {
    ctx.fillStyle = a.cap || "#d64526";
    ctx.fillRect(cx - 11, 7, 22, 11);
    ctx.fillRect(cx - 12, 15, 24, 4);
  }

  if (a.acc === "headphones") {
    ctx.fillStyle = "#181c24";
    ctx.fillRect(cx - 12, 19, 3, 9);
    ctx.fillRect(cx + 9, 19, 3, 9);
  }
}

function createPedestrianSheetTexture() {
  const c = document.createElement("canvas");
  c.width = PED_COUNT * CELL_W;
  c.height = CELL_H;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);

  for (let i = 0; i < PED_COUNT; i += 1) {
    drawPedestrianSprite(ctx, i, ARCHETYPES[i]);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Shared factory for diverse low-poly PS1 billboard sidewalk pedestrians.
 */
export function createPedestrianFactory() {
  const sheetTex = createPedestrianSheetTexture();
  const mat = new THREE.MeshBasicMaterial({
    map: sheetTex,
    alphaTest: 0.45,
    transparent: false,
    side: THREE.DoubleSide,
  });

  const geos = [];
  for (let i = 0; i < PED_COUNT; i += 1) {
    const g = new THREE.PlaneGeometry(0.86, 1.72);
    g.translate(0, 0.86, 0);
    const uv = g.attributes.uv;
    const u0 = i / PED_COUNT;
    const u1 = (i + 1) / PED_COUNT;
    for (let k = 0; k < uv.count; k += 1) {
      const origU = uv.getX(k);
      uv.setX(k, origU < 0.5 ? u0 : u1);
    }
    uv.needsUpdate = true;
    geos.push(g);
  }

  const spawnCrowd = (parent, specs) => {
    const walkers = [];
    for (let i = 0; i < specs.length; i += 1) {
      const sp = specs[i];
      const variant = ((sp.variant ?? i) % PED_COUNT + PED_COUNT) % PED_COUNT;
      const mesh = new THREE.Mesh(geos[variant], mat);
      const scale = sp.scale ?? 0.94 + ((i * 7) % 5) * 0.03;
      mesh.scale.setScalar(scale);
      mesh.position.set(sp.x, sp.y ?? 0, sp.z);
      parent.add(mesh);
      walkers.push({
        mesh,
        baseX: sp.x,
        baseY: sp.y ?? 0,
        z: sp.z,
        minZ: sp.minZ ?? sp.z - 12,
        maxZ: sp.maxZ ?? sp.z + 12,
        speed: sp.speed ?? 0,
        dir: sp.dir ?? (i % 2 === 0 ? 1 : -1),
        phase: sp.phase ?? i * 1.15,
      });
    }
    return walkers;
  };

  const updateWalkers = (walkers, elapsed, camera) => {
    if (!walkers || walkers.length === 0) return;
    for (const w of walkers) {
      if (w.speed > 0) {
        const span = Math.max(0.1, w.maxZ - w.minZ);
        const offset = ((w.z - w.minZ) + w.dir * elapsed * w.speed) % span;
        const wrapped = offset < 0 ? offset + span : offset;
        w.mesh.position.z = w.minZ + wrapped;
        w.mesh.position.y = w.baseY + Math.abs(Math.sin(elapsed * 6.5 + w.phase)) * 0.055;
      } else {
        w.mesh.position.y = w.baseY + Math.abs(Math.sin(elapsed * 2.2 + w.phase)) * 0.015;
      }
      if (camera) {
        w.mesh.rotation.y = Math.atan2(
          camera.position.x - w.mesh.position.x,
          camera.position.z - w.mesh.position.z
        );
      }
    }
  };

  const dispose = () => {
    for (const g of geos) g.dispose();
    mat.dispose();
    sheetTex.dispose();
  };

  return {
    spawnCrowd,
    updateWalkers,
    dispose,
  };
}
