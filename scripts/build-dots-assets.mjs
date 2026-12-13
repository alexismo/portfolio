import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = process.cwd();
const SRC_DRAWABLES = path.join(ROOT, "src/assets/dots/drawable");
const SRC_GLB = path.join(ROOT, "src/assets/dots/pixel-watch-5-polished-silver.glb");
const OUT_SPRITE = path.join(ROOT, "public/dots/drawable-sprite.webp");
const OUT_SPRITE_JSON = path.join(ROOT, "src/scripts/dots/drawable-sprite.json");
const OUT_GLB = path.join(ROOT, "public/dots/pixel-watch-5-polished-silver.glb");

async function buildSpriteSheet() {
  const files = fs
    .readdirSync(SRC_DRAWABLES)
    .filter((f) => f.endsWith(".png"))
    .sort();

  const metas = await Promise.all(
    files.map(async (file) => {
      const fullPath = path.join(SRC_DRAWABLES, file);
      const meta = await sharp(fullPath).metadata();
      return {
        name: file.replace(/\.png$/, ""),
        file: fullPath,
        w: meta.width,
        h: meta.height,
      };
    }),
  );

  metas.sort((a, b) => b.h - a.h || b.w - a.w || a.name.localeCompare(b.name));

  const pad = 2;
  const maxW = 980;
  let x = 0;
  let y = 0;
  let rowH = 0;
  let atlasW = 0;
  const placed = [];

  for (const m of metas) {
    if (x > 0 && x + m.w > maxW) {
      x = 0;
      y += rowH + pad;
      rowH = 0;
    }
    placed.push({ ...m, x, y });
    x += m.w + pad;
    atlasW = Math.max(atlasW, x - pad);
    rowH = Math.max(rowH, m.h);
  }

  const atlasH = y + rowH;
  fs.mkdirSync(path.dirname(OUT_SPRITE), { recursive: true });
  fs.mkdirSync(path.dirname(OUT_SPRITE_JSON), { recursive: true });

  await sharp({
    create: {
      width: atlasW,
      height: atlasH,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(placed.map((p) => ({ input: p.file, left: p.x, top: p.y })))
    .webp({ lossless: true, effort: 6 })
    .toFile(OUT_SPRITE);

  const spriteMap = {};
  for (const p of [...placed].sort((a, b) => a.name.localeCompare(b.name))) {
    spriteMap[p.name] = { x: p.x, y: p.y, w: p.w, h: p.h };
  }
  fs.writeFileSync(OUT_SPRITE_JSON, `${JSON.stringify(spriteMap, null, 2)}\n`);

  const bytes = fs.statSync(OUT_SPRITE).size;
  console.log(`Built ${path.relative(ROOT, OUT_SPRITE)} (${atlasW}x${atlasH}, ${placed.length} sprites, ${(bytes / 1024).toFixed(1)} KB)`);
}

function buildMeshoptGlb() {
  fs.mkdirSync(path.dirname(OUT_GLB), { recursive: true });
  execFileSync(
    "npx",
    ["--yes", "@gltf-transform/cli", "meshopt", SRC_GLB, OUT_GLB, "--level", "high"],
    { stdio: "inherit" },
  );
  const bytes = fs.statSync(OUT_GLB).size;
  console.log(`Built ${path.relative(ROOT, OUT_GLB)} (${(bytes / 1024).toFixed(1)} KB)`);
}

await buildSpriteSheet();
buildMeshoptGlb();
