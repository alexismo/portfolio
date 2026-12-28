# Phase 3 — Level 1: Montréal, QC (Avenue du Parc NW → SE)

> **Goal:** Ship the first complete, handcrafted city level — bombing downhill **northwest → southeast on Avenue du Parc** past Mile End triplexes, Mount Royal & Jeanne-Mance Park, and Montréal orange construction zones into the downtown skyline — featuring spinning **Bagels** (`~210`) and the **`INTERACTION`** word hunt (`11` letters).
>
> **Parent Plan:** [PLAN.md](../PLAN.md) · **Prev:** [Phase 2](./phase-2-kickers-gestures-and-rig.md) · **Next:** [Phase 4 — Umeå & Shanghai](./phase-4-levels-umea-and-shanghai.md)

---

## Deliverables Overview

| Deliverable | Path | Purpose |
| --- | --- | --- |
| Collectible system | `src/scripts/game/entities/collectibles.js` | Pooled `InstancedMesh` ribbons + glowing 3D word letters + Flow Streak |
| Montréal level module | `src/scripts/game/levels/level-montreal.js` | Palette, fog, 3-act 52-chunk script, kickers, bagels & `INTERACTION` |
| Montréal landmark GLB | `public/game/landmarks_montreal.glb` | Triplexes, spiral stairs, Mount Royal Cross, STM bus, orange cones, skyline |
| Blender builder extension | `character-3d/scripts/build_level_montreal.py` | Procedural low-poly landmarks + shared `256×256` atlas |
| Verification render | `character-3d/renders/montreal_assets.png` | Contact sheet of all Montréal props & skyline silhouettes |

---

## 3.1 Visual Direction, Lighting & Slope Profile

- **Compass Direction:** NW → SE downhill Avenue du Parc (`-Z` forward).
- **Subtle Downhill Slope Feel:** Slight visual grade (`-1.5°` gentle pitch feeling in Act 1–2 via horizon/skybox framing and tilted curb/facade lines) giving that classic downhill bombing rush without complicating ground collision math (logical road `y = 0` inside Montréal keeps physics rock-solid).
- **Atmosphere & Fog:**
  - Sky gradient: warm crisp late-afternoon blue zenith (`#3c6291`) → golden amber horizon (`#e0a472`).
  - `THREE.Fog(0xdca06f, 45, 118)` matching horizon so distant chunks fade smoothly into warm golden haze.
  - Key sun light: `#ffdca8` (intensity `2.4`) raking from the right/west across the avenue (casting rich side contrast onto brick facades & orange cones).
  - Hemi fill: sky `#a9c4e6` / ground `#3d3028` (intensity `0.85`).
  - Crisp cool rim light: `#7ab8e8` (`1.2`) separating the skater silhouette cleanly from warm brick.
- **Road Surface:** Dark weathered asphalt (`#2a2b30`) with painted double-yellow center divider, white dashed lane lines, subtle pothole patches, crosswalk zebras, and concrete sidewalks subdivided every `5m` for authentic PS1 affine warping.

---

## 3.2 Montréal Landmark Asset Pack (`public/game/landmarks_montreal.glb`)

All meshes share **one `256×256` nearest-neighbor texture atlas** (brick red/ochre/stone variants, wrought iron black, STM white/blue/green stripe, safety orange/white hazard stripes, bagel shop warm awning, concrete, bark/foliage, illuminated cross white). Keep total GLB `< 220 KB`.

| Mesh Name | Side / Role | Approx Tris | Visual Details |
| --- | --- | --- | --- |
| `TriplexBrickA/B` | Left (east) & Act 1 | `~180` | 3-story Montréal brick rowhouses, cornice roofline, recessed dark windows |
| `SpiralStaircase` | Left (east) & Act 1 | `~160` | Iconic black wrought-iron **exterior spiral staircase** & balcony railings |
| `BagelShopAwning` | Act 1 landmark | `~90` | Warm glowing brick corner storefront (Fairmount/St-Viateur homage) |
| `ParkTree` | Instanced (Jeanne-Mance / Mt-Royal) | `~70` | Low-poly faceted deciduous tree canopy with rich golden-green vertex shading |
| `MountRoyalRidge` | Right (west/SW) backdrop | `~220` | Rising wooded hill strip running along Act 2 flank |
| `MountRoyalCross` | Right ridge icon | `~80` | Classic truss **Mont-Royal Cross** with bright emissive white glow cutting through golden dusk |
| `BixiRack` | Sidewalk / `low` obstacle | `~110` | Row of sleek black/red BIXI dock posts + docked commuter bikes |
| `StmBusShelter` | Sidewalk prop | `~70` | Glass/steel shelter frame with lit route map poster |
| `StmBus` | `full` lane blocker | `~160` | Iconic white STM city bus with green/blue swoosh stripe & warm windows |
| `OrangeCone` | Instanced `low` obstacle | `~24` | Classic Montréal **safety-orange traffic cone** with white reflective band |
| `DetourSawhorse` | `low` obstacle | `~44` | Orange/white striped construction barrier |
| `ScaffoldingArch` | `high` duck obstacle | `~96` | Steel sidewalk scaffolding with plywood ceiling & orange warning tape |
| `RoadworkKicker` | `kicker` ramp | `~56` | Plywood construction ramp propped on orange sawhorse supports + arrow decal |
| `DowntownSkyline` | Distant SE vista | `~280` | **Place Ville Marie** (cruciform tower + beacon), **1000 De La Gauchetière** (sloped crown), surrounding towers |
| `FinishArchMtl` | Track end (`z = -1550m`) | `~110` | Place des Arts–inspired finish gantry banner with golden spotlights |

---

## 3.3 Track Script — 3 Acts (`0m → 1,550m`, ~52 Chunks of 30m)

Each act has distinct visual density, obstacle cadence, speed target, and letter positions:

### Act 1 — Mile End / Fairmount (`0m → 450m`, Chunks 0–14)
- **Visuals:** Narrow brick triplex canyons with **spiral exterior staircases** lining the left side, glowing bagel shop awning near `z = -120m`, parked cars on curb outside playable lanes, BIXI racks.
- **Gameplay:** Onboarding cadence (`14 → 16 m/s`). Simple single-lane cones & sawhorses, 1 gentle scaffolding duck, **2 Stage-1-only Ollie tutorial kickers** (`z = -195m`, `-330m`).
- **Word Letters (`I`, `N`, `T`, `E`):**
  - `I` — `z = -90m`, Center lane, ground height (effortless first pickup teaches glowing letter reward).
  - `N` — `z = -195m`, Center lane, **floating at `y = 2.6m` above Tutorial Kicker #1** (rewards Ollie!).
  - `T` — `z = -285m`, Right lane, just past a staggered cone weave.
  - `E` — `z = -380m`, Left lane, right after a clean scaffolding duck.
- **Bagels:** `~65` arranged in guiding ribbons & kicker arcs.

### Act 2 — Mont-Royal & Jeanne-Mance (`450m → 1,050m`, Chunks 15–34)
- **Visuals:** Right (west/SW) opens into broad green park lawn, instanced trees, the wooded slope of **Mount Royal**, **Cartier Monument** pedestal flank, and the glowing **Mount Royal Cross** towering prominently on the ridge from `z = -520m` to `-1000m`. Left keeps Avenue du Parc trees & apartment blocks.
- **Gameplay:** Speed ramps `16 → 19.5 m/s`. Introduces **Two-Stage Combo Kickers** progressively:
  - Kicker at `-540m`: Ollie → **`Pop Shuvit`** (1 finger)
  - Kicker at `-690m`: Ollie → **`Kickflip`** (1 finger)
  - Kicker at `-840m`: Ollie → **`Heelflip`** (1 finger)
  - Kicker at `-975m`: Ollie → **`Indy / Melon Grab`** (1 finger)
- **Word Letters (`R`, `A`, `C`, `T`):**
  - `R` — `z = -540m`, high arc above Pop Shuvit kicker.
  - `A` — `z = -690m`, high arc above Kickflip kicker.
  - `C` — `z = -840m`, center gap just before Heelflip launch (or above peak).
  - `T` — `z = -975m`, apex above Indy Grab kicker framing the Mount Royal Cross behind!
- **Bagels:** `~85` sweeping across wide downhill carving S-lines.

### Act 3 — Lower Parc & Downtown Approach (`1,050m → 1,550m`, Chunks 35–51)
- **Visuals:** Denser avenue blocks, STM bus shelters, Montréal's iconic orange construction gauntlets, **Place Ville Marie** & **1000 De La Gauchetière** skyline growing sharply on the horizon (pinned beyond fog `fog: false` on distant skyline layer with soft golden silhouette tint!). Finish arch near `z = -1550m`.
- **Gameplay:** Peak speed `19.5 → 21 m/s`. Mix of STM city bus lane blockers, scaffolding ducks, double-lane cone slaloms, and rapid roadwork combo kickers mixing Tier 1–2 tricks (`Kickflip`, `Heelflip`, `Pop Shuvit`, `Indy Grab`).
- **Word Letters (`I`, `O`, `N`):**
  - `I` — `z = -1140m`, Right lane weave beside parked STM bus.
  - `O` — `z = -1320m`, high arc above roadwork `Kickflip` kicker.
  - `N` — `z = -1465m`, final center sprint ribbon leading straight into the Place des Arts finish arch.
- **Bagels:** `~60` tight high-speed ribbons.

---

## 3.4 Collectibles System (`src/scripts/game/entities/collectibles.js`)

- **City Pickups (`InstancedMesh`):**
  - Single `InstancedMesh` per level (`maxCount = 260`, 1 draw call for ALL bagels!).
  - Gentle bob (`sin(t * 3 + z * 0.4) * 0.08`) + spin (`rotation.y = t * 2.4 + idx * 0.3`).
  - Generous arcade pickup radius (`dx < 0.95m, dy < 1.15m, dz < 1.15m`) so fast lane carving feels buttery.
  - **Flow Streak:** consecutive pickups within `1.2s` escalate audio chime pitch along a pentatonic scale and subtly glow the board underside.
- **3D Word Letters:**
  - Individual meshes with golden/white emissive rim + rotating flat billboard halo ring (`depthWrite: false`) so letters pop unmistakably against warm brick & fog.
  - Collecting a letter triggers: instant particle burst (8 low-poly diamond sparks), distinct chime, HUD word slot pop animation, and updates active-run progress (`11 / 11` awards `+5,000` **Word Complete Bonus**).

---

## 3.5 Phase 3 Verification & Exit Criteria
- [ ] `landmarks_montreal.glb` renders cleanly in Blender contact sheet (brick triplexes, spiral stairs, Mount Royal Cross, STM bus, orange cones, skyline silhouettes).
- [ ] All 11 letters of **`INTERACTION`** are physically reachable (every elevated letter tested against exact Stage 1 Ollie trajectory `vy = 12.2, g = -24`).
- [ ] `~210` bagels render in **1 draw call**; total frame draw calls `< 45`, active tris `< 15,000` on `390×844` mobile & `1280×800` desktop.
- [ ] Finish arch cleanly transitions to `LevelComplete` state.
