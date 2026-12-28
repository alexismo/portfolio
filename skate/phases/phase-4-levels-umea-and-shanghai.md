# Phase 4 — Level 2 (Umeå, Sweden) & Level 3 (Shanghai, China)

> **Goal:** Build and lazy-load the remaining two handcrafted city levels — **Level 2: Umeå** (westward along **Kungsgatan → Rådhusesplanaden**, Little Crowns, **`DESIGN`**) and **Level 3: Shanghai** (**Pudong supertall skyline trio → Huangpu River cable-stayed bridge → neon Nanjing Road**, Shengjianbao Dumplings, **`TOKEN`**) — including multi-elevation bridge track support, moving tram obstacles, and the final two-finger & special tricks.
>
> **Parent Plan:** [PLAN.md](../PLAN.md) · **Prev:** [Phase 3 — Montréal](./phase-3-level-montreal.md) · **Next:** [Phase 5 — UI, Audio & QA](./phase-5-ui-audio-and-polish.md)

---

## Deliverables Overview

| Deliverable | Path | Purpose |
| --- | --- | --- |
| Umeå level module | `src/scripts/game/levels/level-umea.js` | Palette, fog, 3-act 48-chunk script, Crowns & `DESIGN` |
| Umeå landmark GLB | `public/game/landmarks_umea.glb` | Silver birches, Kungsgatan facades, galleria, Rådhuset Town Hall |
| Umeå Blender script | `character-3d/scripts/build_level_umea.py` | Procedural Nordic low-poly pack + `256×256` atlas |
| Shanghai level module | `src/scripts/game/levels/level-shanghai.js` | Elevation curve, Pudong trio, bridge, Nanjing Rd, Tram, Dumplings & `TOKEN` |
| Shanghai landmark GLB | `public/game/landmarks_shanghai.glb` | Oriental Pearl, Bottle Opener, Twisty Bldg, Bridge pylons, Tram, neon signs |
| Shanghai Blender script | `character-3d/scripts/build_level_shanghai.py` | Procedural Shanghai low-poly pack + emissive neon `256×256` atlas |
| Elevation & moving entity upgrades | `track-streamer.js`, `obstacles.js` | Supports `getGroundHeight(z)` vertical bridge arc + `moving` lane obstacles |

---

## 4.1 Level 2 — Umeå, Sweden (`DESIGN`, Little Crowns)

### Direction, Atmosphere & Palette
- **Route & Heading:** Skating **westward along Kungsgatan** straight toward **Rådhusesplanaden** (`0m → 1,450m`, ~48 chunks of 30m).
- **Lighting & Sky (Nordic Golden / Blue-Hour):**
  - Sky zenith: crisp slate Nordic blue (`#2e476e`) fading into cool soft rose-gold low sun horizon (`#8ca4bd` with subtle warm west-horizon glow `#e5b98b` right behind Rådhuset!).
  - `THREE.Fog(0x7c93ad, 44, 116)`.
  - Key sun light: soft low golden `#ffe6bf` (`2.1`) from directly ahead-left framing the Town Hall spire.
  - Hemi fill: `#a9c2e8` / `#3e3a38` (`0.95`). Rim: crisp icy blue `#9ad6ff` (`1.3`).
- **Surface:** Pale granite/cobblestone Nordic pedestrian boulevard (`#8d9096` / `#6c7078` paver grid) with warm glowing café storefront reflections and darker curb strips.

### Umeå Landmark Pack (`public/game/landmarks_umea.glb`, `< 200 KB`)
Shared `256×256` nearest-neighbor atlas:
- `SilverBirch` (instanced): iconic white-bark trunk with crisp black horizontal lenticels + airy golden-green faceted canopy (*Björkarnas stad* — City of Birches).
- `NordicFacadeA/B`: warm yellow/ochre, terracotta, and cream timber-and-brick Kungsgatan storefronts with warm emissive café windows.
- `GalleriaFacade`: sleek glass-and-light-frame arcade stretch (Utopia / MVG feel).
- `BikeRackRow`: low commuter bike rack (`low` / curb prop).
- `CafePlanter`: timber outdoor café terrace planter (`low` / `full` obstacle).
- `GraniteBollard`: short Nordic stone bollard (`low` hop obstacle).
- `DeliveryVan`: compact white urban delivery van (`full` lane blocker).
- `LightCableArch`: overhead suspended Nordic street-lamp arch / string lights (`high` duck obstacle).
- `TimberKicker`: clean Nordic light-wood street-plaza kicker ramp.
- `UmeaTownHall` (distant west vista): unmistakable red-brick **Rådhuset** with stepped gable facade, steep dark copper roof, central clocktower & slender spire framing the finish arch near the Umeälven river glimpse.
- `FinishArchUmea`: clean birch-and-brass minimal finish banner.

### 3-Act Track Script (`DESIGN` — 6 Letters, `~190` Little Crowns)
1. **Act 1 — East Kungsgatan (`0m → 450m`, Chunks 0–14):**
   - Alternating silver birches, warm timber storefronts, commuter bike stands, warm overhead lamp cables.
   - Introduces brisk rhythmic weaving (`15 → 17.5 m/s`), combo kickers featuring **`Pop Shuvit`** and **`Indy / Melon Grab`**.
   - Letters: **`D`** (`z = -170m`, ground center lane after crisp bollard hop), **`E`** (`z = -360m`, high arc over `Pop Shuvit` kicker).
2. **Act 2 — Central Kungsgatan / Galleria Stretch (`450m → 1,000m`, Chunks 15–32):**
   - Wider glass galleria facades, café terrace railings, stone planters, delivery van lane blockers.
   - **Introduces the first 2-finger simultaneous trick:** **`180 / 360 Spin`** (`2 fingers`, opposing curved rotation arcs) on prominent wide plaza kickers (`-720m`, `-900m`) alongside `Kickflip`/`Heelflip`.
   - Letters: **`S`** (`z = -580m`, high arc over `Kickflip` kicker), **`I`** (`z = -810m`, crisp lane duck beneath string-light arch).
3. **Act 3 — Rådhusesplanaden Approach (`1,000m → 1,450m`, Chunks 33–47):**
   - Avenue opens dramatically into the grand birch-lined **Rådhusesplanaden** esplanade! Red-brick **Rådhuset** clocktower grows sharply straight ahead against the soft golden western horizon.
   - High-speed finale combo kickers (`18.5 → 21 m/s`) featuring **`180 / 360 Spin`** and **`Heelflip`**.
   - Letters: **`G`** (`z = -1140m`, apex of `180 / 360 Spin` kicker framing Rådhuset!), **`N`** (`z = -1340m`, final clean crown ribbon leading under the birch finish arch).

---

## 4.2 Level 3 — Shanghai, China (`TOKEN`, Shengjianbao Dumplings)

### Direction, Atmosphere & Palette
- **Route & Heading:** Elevated **Pudong / Lujiazui launch** with the supertall skyline trio framed dead ahead → sweeping **bridge crossing over the Huangpu River** → drop straight onto electric **Nanjing Road** (`0m → 1,550m`, ~52 chunks of 30m).
- **Lighting & Sky (Electric Dusk-to-Neon Twilight):**
  - Sky zenith: deep indigo-violet (`#0e1026`) → electric magenta/purple-blue horizon (`#2d1a4a` with warm cyan/gold city glow band).
  - `THREE.Fog(0x1f173b, 48, 126)`.
  - Key light: cool moonlit lavender-blue `#b8c8ff` (`1.6`) + vibrant warm neon rim `#ff66aa` (`1.5`) + cyan side bounce `#38e8ff` (`1.1`) so the skater pops brilliantly against dark neon streets.
  - Emissive atlas channel drives crisp glowing pink/cyan/red/gold neon signage, Oriental Pearl Tower spheres, bridge lights, and Huangpu barge windows without expensive bloom shaders (optional subtle low-res glow halos).

### Vertical Track Elevation Support (`getGroundHeight(z)`)
Enhance `track-streamer.js` & `skater.js` so Shanghai features a dramatic, authentic vertical bridge arc while keeping lanes & collisions trivial:
- `0m → -420m` (Pudong promenade): smooth elevated deck `y = +4.0m`.
- `-420m → -540m` (Bridge approach ramp): smooth cosine climb `+4.0m → +11.5m`.
- `-540m → -820m` (Huangpu bridge crest): gentle arched span peaking at `y = +14.0m`, sweeping wide view of the river below!
- `-820m → -960m` (Bridge off-ramp): thrilling downhill descent `+14.0m → 0.0m` (camera pitches subtly down for speed rush!).
- `-960m → -1550m` (Nanjing Road): flat bustling boulevard at `y = 0.0m`.
- **Implementation:** Single pure function `getGroundHeight(z)` queried by chunk builder, obstacle placer, collectible ribbon placer, skater gravity floor, and chase camera! Zero complex physics meshes needed.

### Shanghai Landmark Pack (`public/game/landmarks_shanghai.glb`, `< 260 KB`)
- **Pudong Supertall Trio (pinned distant vista in Act 1, visible on start frame!):**
  - `OrientalPearlTower`: tripod legs, signature stacked pink-magenta & silver spheres, upper pod, slender needle spire (`~240 tris`).
  - `BottleOpenerSWFC`: sleek tapered dark-blue glass tower with unmistakable glowing **trapezoidal sky aperture** near crown (`~120 tris`).
  - `TwistyShanghaiTower`: gracefully tapering **spiraling glass silhouette** (`~160 tris`, twisted cylinder-prism rings with glowing spiral fin ribs).
- **Bridge & River:**
  - `BridgePylon`: towering lit H-frame / A-frame cable-stayed pylon spanning over the track (`~140 tris`).
  - `BridgeCables`: crisp thin glowing diagonal cable planes flanking lanes (`~60 tris`).
  - `HuangpuWaterPlane`: subdivided dark-indigo shimmer plane at `y = -4m` scrolling UV slowly (`~64 tris`).
  - `RiverBarge`: low-poly glowing cruise barge gliding below along `X` (`~40 tris`).
- **Nanjing Road & Obstacles:**
  - `NanjingBuildingA/B`: Bund-era lower stonework meeting modern vertical glass towers wrapped in bright emissive vertical **neon signs** (Chinese-inspired geometric sign blocks, gold/red/cyan/magenta).
  - `NeonGantryArch`: glowing overhead neon street arch (`high` duck obstacle).
  - `SightseeingTram`: iconic **Nanjing Road mini-tram** (`moving` lane obstacle — cruises slowly along `Z` at `4.5 m/s` toward or away from skater with headlights & glowing windows, clearly readable 100m away!).
  - `EScooter`: delivery e-scooter obstacle (`low`/`full` compact obstacle).
  - `StreetFoodCart`: steaming glowing vendor cart (`full` lane blocker).
  - `PlazaKicker`: marble/neon-trimmed launch ramp (`kicker`).
  - `FinishArchShanghai`: grand neon gate at `z = -1550m`.

### 3-Act Track Script (`TOKEN` — 5 Letters, `~220` Shengjianbao Dumplings)
1. **Act 1 — Pudong / Lujiazui Launch (`0m → 420m`, Chunks 0–13):**
   - **Opening hero shot:** On countdown `3-2-1-GO`, all three iconic skyscrapers (**Oriental Pearl Tower**, **Bottle Opener**, **Twisty Building**) rise heroically straight in view ahead/right above the elevated marble promenade!
   - Smooth introduction (`16.5 → 18.5 m/s`) with neon launch kickers prompting **`Kickflip`** and **`Pop Shuvit`**.
   - Letters: **`T`** (`z = -180m`, ground center sprint framed cleanly beneath the Oriental Pearl), **`O`** (`z = -360m`, elevated launch kicker feeding right onto the bridge climb!).
2. **Act 2 — Huangpu River Bridge Crossing (`420m → 950m`, Chunks 14–31):**
   - Sweeping climb and exhilarating downhill crest high over the **Huangpu River** with glowing cable-stayed pylons overhead, lit river barges gliding below, and **mega-kickers (`heightBoost: 1.35`)** launching the skater skyward!
   - **Signature Tier 3 Two-Finger Combos:** **`360 Flip (Tre Flip)`** (`z = -590m`) and **`180 / 360 Spin (full 360°!)`** (`z = -770m`).
   - Letters: **`K`** (`z = -590m`, peak of mega `360 Flip` kicker!), **`E`** (`z = -770m`, peak of mega `360 Spin` kicker descending off the bridge!).
3. **Act 3 — Nanjing Road Finale (`950m → 1,550m`, Chunks 32–51):**
   - Thrilling drop directly onto glowing **Nanjing Road** (`19.5 → 22 m/s`!).
   - Dense vertical neon canyons, moving **sightseeing mini-tram** obstacles (2 clearly telegraphed single-lane encounters), neon gantry ducks, street food carts.
   - **Finale Mega-Kicker (`z = -1390m`):** prompts the **`Signature Special`** (1-finger continuous **5-point star `★`**, `1,000` base pts + golden PS1 spark explosion)!
   - Letter: **`N`** (`z = -1390m`, floating high inside the golden arc of the **`Signature Special`** kicker, followed by a celebratory dumpling sprint into the neon finish gate).

---

## 4.3 Level Switching & Memory Hygiene
- When switching from Montréal → Umeå → Shanghai (or replaying), `skate-game.js` runs `currentLevel.dispose()` which:
  - Removes and disposes transient chunk geometry, custom cloned materials, and instanced buffers.
  - **Retains** cached GLB buffers inside `loader.js` so revisiting any city is instant and never re-fetches.
  - Resets fog, sky dome gradient, lighting rig, and `getGroundHeight` callback cleanly.

---

## 4.4 Phase 4 Verification & Exit Criteria
- [ ] Both `landmarks_umea.glb` and `landmarks_shanghai.glb` pass Blender contact sheet inspection (birches + Rådhuset unmistakable; Oriental Pearl + Bottle Opener + Twisty Building unmistakable together on frame 0!).
- [ ] Shanghai's `getGroundHeight(z)` elevation transition feels silky smooth (no camera pop, no ground clipping, kickers & dumplings align precisely to slope).
- [ ] Moving sightseeing mini-tram on Nanjing Road collides accurately, telegraphs well ahead, and never creates an impossible 3-lane wall.
- [ ] All 6 **`DESIGN`** letters and all 5 **`TOKEN`** letters are reachable and verified.
- [ ] Lazy loading shows the progress screen on first visit to Umeå/Shanghai and skips straight to `LevelIntro` on replay.
- [ ] Switching between all 3 cities repeatedly leaks zero GPU buffers/draw calls (`renderer.info.memory` stable).
