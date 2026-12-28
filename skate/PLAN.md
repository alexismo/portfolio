# PS1 Skate Runner — Game Plan & Technical Specification

> **Status:** Planning & specification only (no game implementation files created yet).
> Grounded in the existing portfolio codebase (`Astro 7`, `Three.js 0.170`, Blender 4.5 LTS character pipeline, and the PS1 shader/dither renderer in [ps1-character.js](../src/scripts/character/ps1-character.js)).

---

## 1. High-Level Concept & Design Decisions

A standalone, **Easter-egg** mobile-first 3D **PlayStation 1–aesthetic skateboarding runner** combining the fast three-lane momentum, obstacle dodging, and collectible flow of *Subway Surfers* with the kickers, slow-motion trick execution, and style combos of arcade skateboarding games (*Tony Hawk's Pro Skater* / *Skate* / *True Skate*).

Players skate (**regular stance**) as the existing low-poly PS1 3D character (**Winter** or **Summer** skin) down three handcrafted, finite-length real-world city tracks—**Montréal**, **Umeå**, and **Shanghai**—collecting abundant city-themed pickups, hunting special floating letters that spell a word per city, and hitting kickers that trigger **two-stage slow-motion gesture combos** (single-finger and two-finger multi-touch).

### Confirmed Product Decisions
1. **Route & Isolation (`/skate`):** Standalone Easter egg at `/skate` (`src/pages/skate.astro`). Zero game JS, CSS, or 3D assets imported into `Base.astro`, `main.css`, or any other portfolio route so the main site carries zero extra weight. Includes a real-time **Asset Loading Screen** tracking download progress (`0% → 100%`) on boot and on lazy city-pack loads.
2. **Word-to-City Mapping:**
   - **Montréal, QC** → **Bagels** + **`INTERACTION`** (11 letters)
   - **Umeå, Sweden** → **Little Crowns** + **`DESIGN`** (6 letters)
   - **Shanghai, China** → **Shengjianbao Dumplings** + **`TOKEN`** (5 letters)
3. **Kicker Flow:** **Two-stage combo** — Stage 1 prompts the **Ollie** (`top → down → back up`) off the kicker lip; landing Stage 1 smoothly opens Stage 2 mid-air slow-mo for a flip, grab, shuvit, spin, or special trick.
4. **Collision / Run Rule:** **Never fail the run** — no hearts, no Game Over. Hitting an obstacle plays a quick PS1 stumble/bail animation, resets the active combo multiplier, briefly drops speed, grants brief invulnerability blink, and lets every player finish the city.
5. **Skater Stance:** **Regular** (left foot forward on nose, right foot back on tail).
6. **Trick Gestures:** All **8** trick gesture drawings saved in [`./gestures/`](./gestures/) — **6 single-finger** tricks and **2 simultaneous two-finger multi-touch** tricks (`180 / 360 Spin` and `360 Flip`).

### Core Design Pillars
- **Authentic PS1 Craft:** Low internal resolution (`~240–270p`) with nearest-neighbor upscaling, vertex jitter, affine texture warping, 4×4 Bayer ordered dithering, 15-bit RGB555 color quantization, and classic distance fog—shared directly with `/about`.
- **Zero-Bloat Easter Egg:** Navigating to any normal portfolio page downloads zero bytes of game code or city geometry. Every asset on `/skate` loads behind a crisp progress-tracked loading screen.
- **Tactile Mobile-First Controls:** One-thumb swipes for lane switching, hopping, and ducking, flowing naturally into 1-finger and 2-finger gesture tracing during kicker slow-motion (with full desktop parity).
- **Real-City Sense of Place:** Each track follows an actual street axis and compass direction with recognizable low-poly landmarks, local obstacles, lighting/fog palettes, and skyline silhouettes.

---

## 2. Visual Direction — PlayStation 1 Aesthetic

The game reuses and extends the PS1 rendering pipeline from [ps1-character.js](../src/scripts/character/ps1-character.js):

| Pipeline Feature | Spec for Game | Notes |
| --- | --- | --- |
| **Internal Resolution** | `240–270px` vertical (dynamic aspect, CSS `image-rendering: pixelated`) | Crisp chunky pixels on both portrait mobile & landscape desktop |
| **Vertex Snapping** | Clip-space NDC grid snap (`snapHeight ≈ 180` world, `200` skater/board) | Slightly tighter snap on hero skater so tricks stay readable while buildings jitter authentically |
| **Affine Texture Warping** | `uAffineStrength ≈ 0.55` world props/ground, `0.45` skater | Subdivide long road/bridge quads every `~4–6m` so road markings warp authentically without breaking perspective |
| **Texture Filtering** | `THREE.NearestFilter`, mipmaps disabled, `128×128` / `256×256` palettes | Crisp pixel texels, tiny download size |
| **Lighting & Shading** | `MeshLambertMaterial` + vertex colors (Gouraud-style) + per-city directional/hemi/rim rig + blob ground shadow | No heavy real-time shadow maps; fast on mobile GPU |
| **Post-Processing** | Shared `PS1_POST_FRAG` 4×4 Bayer ordered dither + 15-bit RGB555 (`31` color steps) | Full-screen opaque render target (skybox + fog rendered inside the same PS1 pass) |
| **PS1 Distance Fog** | `THREE.Fog` matching each city's sky horizon color (`near: 45m`, `far: 115m`) | Classic PS1 draw-distance haze that masks chunk streaming seamlessly |
| **UI / HUD Styling** | Portfolio typography (`proxima-vara` via `font-variation-settings`), thick `2px` white-line monochrome pills & active white inversions matching [about.css](../src/styles/about.css) + crisp PS1 score/combo pops | Zero green accents; respects `prefers-reduced-motion` |

---

## 3. Game Flow, Asset Loading & State Machine

```mermaid
stateDiagram-v2
    [*] --> BootLoading : "Open /skate"
    BootLoading --> StartScreen : "Core assets 100% loaded"

    StartScreen --> LevelLoading : "Select city + Press Play"
    LevelLoading --> LevelIntro : "City GLB pack 100% loaded (cached on replay)"
    LevelIntro --> Running : "2s fly-in & countdown (3-2-1-GO)"

    state Running {
        [*] --> Cruising
        Cruising --> LaneSwitch : "Swipe L/R"
        LaneSwitch --> Cruising
        Cruising --> Hopping : "Swipe Up"
        Hopping --> Cruising
        Cruising --> Ducking : "Swipe Down"
        Ducking --> Cruising
        Cruising --> KickerStage1_Ollie : "Enter kicker zone"
        KickerStage1_Ollie --> AirbornePlain : "Missed / late"
        KickerStage1_Ollie --> AirborneOllie : "Ollie matched (Stage-1-only kicker)"
        KickerStage1_Ollie --> KickerStage2_AirTrick : "Ollie matched (combo kicker)"
        KickerStage2_AirTrick --> AirborneTrick : "2nd gesture matched (+combo)"
        KickerStage2_AirTrick --> AirborneOllie : "Timer expired (safe Ollie land)"
        AirborneTrick --> Landing : "Touch down"
        AirborneOllie --> Landing : "Touch down"
        AirbornePlain --> Landing : "Touch down"
        Landing --> Cruising : "Clean land (+speed burst)"
        Cruising --> StumbleRecover : "Obstacle hit (never fails run)"
        StumbleRecover --> Cruising : "0.75s bail + 1.2s invuln blink"
    }

    Running --> Paused : "Pause / tab hidden"
    Paused --> Running : "Resume"
    Paused --> StartScreen : "Quit to menu"

    Running --> LevelComplete : "Cross finish arch"
    LevelComplete --> StartScreen : "Menu"
    LevelComplete --> LevelIntro : "Replay (cached)"
    LevelComplete --> LevelLoading : "Next City"
```

### 3.1 Asset Loading Screen (`BootLoading` & `LevelLoading`)
Because `/skate` is an Easter egg that must **never weigh down the rest of the site**, all game scripts and 3D assets load strictly on `/skate` with a live progress-tracked loading screen:
- **Progress Tracking Architecture:** Uses `THREE.LoadingManager` paired with streaming `fetch()` `Content-Length` byte tracking (`ReadableStream` reader) when available, falling back smoothly to item-count progress if `Content-Length` is missing (e.g., compressed CDN responses).
- **UI Elements (monochrome portfolio pill style on dark PS1 backdrop):**
  - Chunky pixel-stepped horizontal progress bar (`0% → 100%`).
  - Numeric percentage (`font-variant-numeric: tabular-nums`) and byte/asset counter (e.g. `Loading skater & board… 3 / 5`).
  - Per-city flavor status lines during `LevelLoading` (e.g. `Loading Avenue du Parc…`, `Loading Kungsgatan…`, `Loading Pudong & Nanjing Road…`).
- **Two Loading Phases:**
  1. **Boot Load (first visit to `/skate`):** Active character skin GLB (`~141–146 KB`, often already cached from `/about`), `alexis_ps1_skate_anims.glb`, `skateboard_ps1.glb`, and `collectibles_ps1.glb`. Target: `< 600 KB`.
  2. **Lazy City Pack Load (on clicking Play for a city):** Downloads only that city's landmark GLB (`landmarks_montreal.glb`, `landmarks_umea.glb`, or `landmarks_shanghai.glb`). Cached in memory + browser HTTP cache so replaying a city skips straight to `LevelIntro`.
- **Resilience:** Friendly retry button if a fetch fails offline or times out, and smooth fade transition into the live 3D Start Screen once Boot Load hits 100%.

### 3.2 Start Screen
Displayed before any level starts over the live PS1 WebGL canvas:
- **3D Hero Backdrop:** Regular-stance skater idling beside/on their PS1 skateboard against a stylized preview backdrop matching the highlighted city.
- **Skin Switcher:** Reuses the existing **Winter** ([alexis_ps1.glb](../public/character/alexis_ps1.glb)) and **Summer** ([alexis_ps1_summer.glb](../public/character/alexis_ps1_summer.glb)) skins and reads/writes the same `about-character-skin` key in `sessionStorage` so outfits carry seamlessly between `/about` and `/skate`.
- **City Selector (3 Cards):**
  1. **Montréal, QC** — Avenue du Parc (`INTERACTION`)
  2. **Umeå, Sweden** — Kungsgatan → Rådhusesplanaden (`DESIGN`)
  3. **Shanghai, China** — Pudong → Huangpu Bridge → Nanjing Rd (`TOKEN`)
  - Each card shows best score, highest collectible count, max combo, and lit/unlit slots for that city's word letters (persisted in `localStorage`).
- **Actions:** Primary white pill **Play** button, **Tricks** guide drawer (displays all 8 gesture diagrams including `1 FINGER` / `2 FINGERS` badges), and **Sound / PS1 FX** toggles.

---

## 4. Core Gameplay Mechanics

### 4.1 Track & Movement Model
- **3 Primary Lanes:** Left (`x = -2.1m`), Center (`x = 0m`), Right (`x = +2.1m`), with smooth spring-damped carving (`~140ms` transition), torso lean, and tilted skateboard trucks.
- **Forward Speed Curve:** Starts approachable (`~14 m/s`) and ramps smoothly over the track (`~21 m/s`), with brief speed bursts after landing clean kicker tricks.
- **Finite Real-City Tracks:** Each city is a structured ~75–95 second run (`~1,450–1,550m`) with 3 authored landmark acts culminating in a finish arch.
- **Never Fail the Run (Zero-Game-Over Arcade Flow):**
  - No hearts, no lives counter, no Game Over state.
  - **Glancing side-clip** on lane switch: sparks + brief stumble + combo reset (keeps momentum).
  - **Direct obstacle collision:** comical PS1 tumble/bail animation (`~0.75s`), resets active combo multiplier, briefly drops speed (`~45%` recovering over `~1.0s`), and grants brief invulnerability blink (`~1.2s`) so players always reach the finish arch while chasing high scores, max combos, full collectible runs, and all word letters.
- **Basic Controls:**
  - **Mobile (Primary):** Swipe Left/Right = lane change; Swipe Up = small hop over low obstacles (curbs, cones, bollards); Swipe Down = crouch/duck under overhead beams/scaffolding (or fast-fall from a regular hop).
  - **Desktop (Parity):** `←`/`→` or `A`/`D` lanes, `↑`/`W`/`Space` hop, `↓`/`S` duck, **click-drag** on canvas for kicker gestures (plus sequential fallback for 2-finger tricks and optional keyboard accessibility toggle).

### 4.2 Collectibles & Word Hunt
Each level features two collectible tiers:

1. **Plentiful City Collectibles (`~180–240` per level):**
   - Placed in readable rhythmic ribbons guiding lane lines, sweeping across kicker arcs, and rewarding clean carving.
   - Consecutive pickups build a **Flow Streak** (ascending chime pitch + subtle board glow).
2. **Special Word Letter Collectibles (1 word per level):**
   - Larger, glowing, slowly bobbing 3D extruded PS1 block letters with a high-contrast halo and distinct fanfare chime.
   - Placed in rewarding spots—some along tricky lane weaves, others **floating high above kicker arcs** so nailing Stage 1 **Ollie** (and Stage 2 combos) snags them.
   - Collecting all letters in a single run awards a **Word Complete Bonus** (`+5,000 pts`) and permanently lights those letters on the Start Screen city badge.

| Level | City | Plentiful Collectible | Word Collectible | Letters |
| --- | --- | --- | --- | --- |
| **1** | **Montréal, QC** | **Bagels** (spinning golden sesame torus) | **`I N T E R A C T I O N`** | 11 |
| **2** | **Umeå, Sweden** | **Little Crowns** (spinning 5-point gold crown) | **`D E S I G N`** | 6 |
| **3** | **Shanghai, China** | **Shengjianbao Dumplings** (crispy golden base, white bun top, sesame & scallion) | **`T O K E N`** | 5 |

---

## 5. Level Design & Real-World City Specs

### Level 1 — Montréal, QC (`INTERACTION`)
- **Route & Heading:** Bombing downhill on **Avenue du Parc** from **northwest → southeast** (Mile End / Fairmount down past Jeanne-Mance Park & Mount Royal slope toward downtown).
- **Atmosphere & Palette:** Crisp late-afternoon golden sun, warm brick reds, dark asphalt, leafy park greens, iconic **safety orange** construction accents, downtown towers rising in the SE haze.
- **Acts & Landmarks:**
  1. **Act 1 — Mile End / Fairmount (0–450m):** Brick triplexes with classic **wrought-iron spiral exterior staircases** on the left (east), wood-fired bagel shop awning glow, parked cars, BIXI racks. Letters: `I`, `N`, `T`, `E`. Early tutorial kickers are Stage 1 **Ollie**-only before introducing two-stage combos.
  2. **Act 2 — Mont-Royal & Jeanne-Mance (450–1,050m):** Opens on the right (west/SW) to the rising wooded slope of **Mount Royal**, the illuminated **Mount Royal Cross** silhouette on the ridge, Tam-Tams / Cartier Monument flank, broad tree canopy, and fast downhill two-stage combo kickers. Letters: `R`, `A`, `C`, `T`.
  3. **Act 3 — Lower Parc & Downtown Approach (1,050–1,550m):** Denser urban avenue, STM bus shelters, Montréal orange construction zones (barricades, detour signs, roadwork kickers), **Place Ville Marie & 1000 De La Gauchetière** skyline straight ahead, finish banner near Place des Arts. Letters: `I`, `O`, `N`.
- **Signature Obstacles:** Orange Montréal construction cones & sawhorses (hop/dodge), STM city bus (tall lane blocker), BIXI dock row, overhead scaffolding (duck), wooden construction ramp kickers.

### Level 2 — Umeå, Sweden (`DESIGN`)
- **Route & Heading:** Cruising **westward along Kungsgatan** straight toward **Rådhusesplanaden** (central Umeå).
- **Atmosphere & Palette:** Crisp Nordic golden/blue-hour sky, warm yellow/ochre & terracotta timber/brick facades, pale stone pedestrian paving, white-bark **silver birch trees** (*Björkarnas stad* — City of Birches), warm glowing café windows and string lights.
- **Acts & Landmarks:**
  1. **Act 1 — East Kungsgatan (0–450m):** Pedestrian-friendly Nordic boulevard lined with alternating silver birches, cozy wood-and-brick storefronts, bike stands, and hanging street lamps. Letters: `D`, `E`.
  2. **Act 2 — Central Kungsgatan / Utopia & MVG Stretch (450–1,000m):** Wider shopping promenade with glowing glass galleria facades, café terrace railings, stone planter benches, and rhythmic timber/plaza combo kickers. Letters: `S`, `I`.
  3. **Act 3 — Rådhusesplanaden Approach (1,000–1,450m):** Opens into the grand birch-framed **Rådhusesplanaden** esplanade, with the landmark red-brick **Umeå Town Hall (Rådhuset)** and clocktower/spire ahead (and glimpses toward the Umeälven river) framing the finish arch. Letters: `G`, `N`.
- **Signature Obstacles:** Parked commuter bikes & racks, outdoor café wooden planters, delivery vans, low granite bollards (hop), overhead Nordic street-light cables/arches (duck), plaza steps & timber kickers.

### Level 3 — Shanghai, China (`TOKEN`)
- **Route & Heading:** Starting with the iconic **Pudong / Lujiazui skyline** framed right in view (**Oriental Pearl Tower**, **Shanghai World Financial Center / "Bottle Opener"**, and **Shanghai Tower / "Twisty Building"**), blasting across a sweeping **bridge over the Huangpu River**, and dropping directly onto bustling **Nanjing Road**.
- **Atmosphere & Palette:** Vibrant dusk-to-neon twilight—deep indigo-magenta sky, warm gold/cyan/red neon reflections, shimmering water below the bridge, electric spectacle as the finale level.
- **Acts & Landmarks:**
  1. **Act 1 — Pudong / Lujiazui Launch (0–420m):** Elevated promenade starting right facing the iconic supertall trio—**Oriental Pearl Tower** (stacked spheres + needle), **Bottle Opener** (trapezoidal sky-aperture), and **Twisty Building** (spiraling tower)—with wide marble plazas and launch kickers onto the bridge approach. Letters: `T`, `O`.
  2. **Act 2 — Huangpu River Bridge Crossing (420–950m):** Sweeping cable-stayed bridge high above the **Huangpu River** with diagonal suspension cables, lit bridge pylons, glowing river barges drifting below, and high-speed mega-kickers prompting Tier 2–3 two-finger combos against the skyline. Letters: `K`, `E`.
  3. **Act 3 — Nanjing Road Finale (950–1,550m):** Off-ramp onto **Nanjing Road**—dense glowing vertical neon signs, classic Bund-era stonework blending into digital billboards, the iconic **Nanjing Road sightseeing mini-tram** (moving lane obstacle), street-food carts, and a grand neon finish gate. Letter: `N`.
- **Signature Obstacles:** Sightseeing mini-tram (slowly cruising in one lane), delivery e-scooters, neon street-vendor carts, bridge maintenance barriers, overhead neon gantry arches (duck), elevated bridge-deck & plaza kickers.

---

## 6. Two-Stage Kicker Slow-Mo & Multi-Touch Gesture Trick System

### 6.1 Two-Stage Combo Flow
```mermaid
flowchart LR
    A["Enter Kicker Zone (6-8m before lip)"] --> B["Stage 1 Slow-Mo (timeScale 1.0 -> 0.25, ~1.5s)"]
    B --> C{"Ollie Gesture Matched? (top -> down -> up)"}
    C -- "No / Late" --> D["Flat Roll-Off / Small Hop (Skips Stage 2)"]
    C -- "Yes (+250)" --> E["60ms Lip Pop + High Launch Arc"]
    E --> F{"Combo Kicker?"}
    F -- "No (early tutorial)" --> G["Clean Ollie Landing"]
    F -- "Yes" --> H["Stage 2 Mid-Air Slow-Mo (timeScale 1.0 -> 0.20, ~1.5-2.0s)"]
    H --> I{"Air Trick Gesture Matched? (1 or 2 fingers)"}
    I -- "No / Late" --> G
    I -- "Yes (+Trick Bonus)" --> J["Snap 1.0x + Trick Anim & Board Spin/Flip"]
    J --> K["Clean Combo Land (+Multiplier & Speed Burst)"]
```

- **Stage 1 — Kicker Launch (`Ollie`):**
  - Triggers automatically `~6–8m` before the kicker lip when the skater is in the kicker's lane.
  - Eases `timeScale` from `1.0 → 0.25` over `120ms`, giving `~1.5s` real-time window while the skater visibly crouches onto the tail.
  - Matching fires a crisp `60ms` hit-stop pop, launches the skater onto the high arc (`+250 pts`), and snags mid/high floating word letters.
  - Missing Stage 1 performs a flat roll-off / tiny hop and skips Stage 2 cleanly.
- **Stage 2 — Mid-Air Trick Combo:**
  - On combo kickers, as the skater climbs toward apex after a successful Stage 1 Ollie, a second slow-mo window opens (`timeScale: 1.0 → 0.20`, `~1.5–1.8s` for 1-finger tricks, `~2.0s` for 2-finger tricks / desktop sequential mode).
  - Displays the prompted air-trick gesture path (any of the 7 non-Ollie tricks).
  - Matching snaps time back to `1.0`, triggers the matching skater clip + independent `BoardPivot` rotation/flip curve, and awards `Ollie + <Trick>` combo points + combo multiplier + clean landing speed burst.
  - Missing Stage 2 still lands the Ollie safely (keeps Stage 1 points, no bail).
- **Camera Drama:** Lowers slightly and punches FOV gently during slow-mo; snaps back on launch/catch.

### 6.2 Complete 8-Trick Gesture Roster (Reference Drawings in `./gestures/`)

| Trick Name | Reference Image | Fingers | Role | Tier / City Intro | Base Pts | Gesture Path Geometry | Regular-Stance Animation & `BoardPivot` Kinematics |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Ollie** | [ollie.png](./gestures/ollie.png) | **1 finger** | Stage 1 Launch | Starter (Montréal Act 1) | `250` | Vertical stroke: start at **top**, drag straight **down**, reverse straight **back up** (`↓ ↑`) | Right foot pops tail, left foot slides up nose; board pitches up ~35° and levels out |
| **Pop Shuvit** | [pop-shuvit.png](./gestures/pop-shuvit.png) | **1 finger** | Stage 2 Air Trick | Tier 1 (Montréal Act 1–2) | `350` | Single lower-left curved **scoop** sweeping down-right (`╰`) | Right foot scoops tail; `BoardPivot` yaws `180°` around Y beneath tucked knees |
| **Kickflip** | [kickflip.png](./gestures/kickflip.png) | **1 finger** | Stage 2 Air Trick | Tier 2 (Montréal Act 2) | `500` | Vertical **stem** going up into a **left-side flick loop** returning to center | Left toe flicks off nose-left; `BoardPivot` rolls `360°` lengthwise (Z-axis) |
| **Heelflip** | [heelflip.png](./gestures/heelflip.png) | **1 finger** | Stage 2 Air Trick | Tier 2 (Montréal Act 2 / Umeå) | `500` | Vertical **stem** going up into a **right-side flick loop** returning to center | Left heel kicks off nose-right; `BoardPivot` rolls `-360°` lengthwise (opposite Kickflip) |
| **Indy / Melon Grab** | [indy-grab.png](./gestures/indy-grab.png) | **1 finger** | Stage 2 Air Trick | Tier 2 (Montréal / Umeå) | `450` | Horizontal stroke right then sharp **hook curving down-left** (`┐`) | Knees tuck high while hand reaches down and grabs deck rail (`TrickGrab` pose held) |
| **180 / 360 Spin** | [180-360-spin.png](./gestures/180-360-spin.png) | **2 fingers** (simultaneous) | Stage 2 Air Trick | Tier 3 (Umeå / Shanghai) | `650` | Two **opposing curved rotation arcs** (upper-left arc + lower-right arc) traced together | Full skater + `BoardPivot` group yaw rotation (`180°` or `360°` on mega-kickers) |
| **360 Flip (Tre Flip)** | [360-flip.png](./gestures/360-flip.png) | **2 fingers** (simultaneous) | Stage 2 Air Trick | Tier 3 (Shanghai Act 1–2) | `750` | Left/upper **zig-curve front flick** + lower-right curved **tail scoop** traced together | Right foot scoops `360°` yaw + left toe flicks `360°` roll simultaneously (`BoardPivot` dual-axis) |
| **Signature Special** | [signature-special.png](./gestures/signature-special.png) | **1 finger** | Stage 2 Finale Air Trick | Special (Shanghai Mega-Kickers) | `1,000` | Continuous **5-point star** (`★`) traced in one unbroken stroke | High-altitude signature flourish + golden PS1 spark burst + celebratory catch |

> **Cleaned-Up Vector Path Note:** The 8 drawings in [`skate/gestures/`](./gestures/) serve as shape and direction references rather than literal paths to trace verbatim. During Phase 2, we will author cleaned-up, smooth, symmetrical geometric vector paths (straightened stems, crisp arcs, balanced star proportions, rounded corners) for both the on-screen gesture guide and the normalized polylines in `trick-registry.js`.

### 6.3 Multi-Touch Gesture Recognizer Architecture (`gesture-recognizer.js`)
Zero external libraries, purely Pointer Events (`pointerdown`, `pointermove`, `pointerup`, `pointercancel`) with `touch-action: none` on the gameplay canvas:
- **Concurrent Pointer Tracking:** Maintains `Map<pointerId, Stroke>` so 1-finger and 2-finger strokes are recorded independently in real time without touch interference.
- **Single-Finger Matching (6 tricks):**
  1. Resample the active stroke to `N = 32` equidistant points.
  2. Normalize scale **preserving aspect ratio** (critical so vertical gestures like **Ollie** and **Kickflip**/**Heelflip** loops aren't distorted into squares) and translate centroid to origin.
  3. Score against the prompted trick's template using weighted point-to-point Euclidean distance + per-segment tangent cosine similarity (rejects reversed strokes).
  4. **Early-Completion Trigger:** As soon as the finger enters the endpoint tolerance with a passing path score, immediately fire the trick without waiting for finger lift—feels ultra-snappy on touchscreens.
- **Two-Finger Simultaneous Matching (2 tricks: `180 / 360 Spin`, `360 Flip`):**
  1. Requires **two concurrent active pointers** (assigned to Path A and Path B automatically by nearest start region, so finger order never matters).
  2. Validates each finger's normalized curve against its matching arc/stroke template **plus** relative motion (e.g., opposing angular delta for `180 / 360 Spin`, synchronized flick + scoop timing for `360 Flip`).
  3. **Desktop / Single-Pointer Fallback:** On fine-pointer devices (`@media (pointer: fine)` or single-mouse drag), automatically allows drawing Path A then Path B **sequentially** with a slight slow-mo extension (`+0.6s`) so desktop players can still land every trick.
- **On-Screen Gesture Guide UI (`gesture-overlay.js`):**
  - Crisp 2D Canvas overlay centered in the lower-middle ergonomic thumb zone.
  - Bold white dashed ghost path, pulsing start dot(s), animated directional bead(s), shrinking slow-mo radial timer ring, and live glowing ink following each finger.
  - Two-finger tricks display twin pulsing start dots, dual synchronized moving beads, and a clear **`2 FINGERS`** pill badge.
  - On match confirmation: path flashes gold/bright white with a crisp PS1 trick pop (`OLLIE +250` → `OLLIE + KICKFLIP ×2`).

---

## 7. Character, Skateboard & Regular-Stance Animation Pipeline

### 7.1 Reusing Existing 3D Character Models
Both existing models share the exact 22-bone armature built in [build_character.py](../character-3d/scripts/build_character.py) and [build_summer_skin.py](../character-3d/scripts/build_summer_skin.py):
- **Armature:** `Root → Hips → Spine → Chest → Neck → Head`, `Shoulder/UpperArm/ForeArm/Hand` (`.L`/`.R`), `UpperLeg/LowerLeg/Foot/Toe` (`.L`/`.R`).
- **Models:** [alexis_ps1.glb](../public/character/alexis_ps1.glb) (`141 KB`) and [alexis_ps1_summer.glb](../public/character/alexis_ps1_summer.glb) (`146 KB`).
- **Bone-Remapping Loader:** Reuses the skin-swapping pattern from [ps1-character.js](../src/scripts/character/ps1-character.js), automatically supporting any future skins.

### 7.2 Skateboard Model & `BoardPivot` Rig
- **Low-Poly PS1 Skateboard (`public/game/skateboard_ps1.glb`, `~180–240` tris):**
  - Curved popsicle deck (nose/tail kicks), dark grip tape top, custom graphic underside, 2 simple metal trucks, 4 spinning wheels with nearest-neighbor texture.
  - Parented under an independent `BoardPivot` node beneath the skater root so flips (Z-axis roll), shuvits (Y-axis yaw), and pops (X-axis pitch) spin cleanly beneath the skater's tucked feet.

### 7.3 Dedicated Regular-Stance Skate Animation Pack
Authored via a new Blender script (`character-3d/scripts/build_skate_assets.py`) onto the exact 22-bone armature (`public/game/alexis_ps1_skate_anims.glb`, target `~120–180 KB`). **All clips use Regular stance** (left foot forward on nose, right foot back on tail, torso angled slightly right when travelling along `-Z`):
- **Locomotion:** `StartIdle` (relaxed stance beside/on board), `SkateCruise` (regular stance, bent knees, balanced arms), `SkatePush` (right foot kicks off ground behind tail), `SkateCarveL` / `SkateCarveR` (banked lean into lane switches), `SkateCrouch` (duck/kicker preload).
- **Tricks:** `TrickOllie` (right foot pops tail, left foot slides up nose), `TrickFlip` (tuck + hover + stomp catch — paired with procedural `BoardPivot` curves for **Kickflip** left-toe roll, **Heelflip** right-heel roll, **Pop Shuvit** tail scoop, and **360 Flip** dual-axis spin), `TrickGrab` (hand reaches down to deck rail), `TrickSpin` (body twists with board for `180/360`), `TrickSpecial` (high-air signature pose).
- **Outcomes:** `SkateLand` (knee absorption), `SkateBail` (quick comical PS1 tumble for non-fatal obstacle hits), `SkateVictory` (arms-up board-held celebration on finish line).

---

## 8. Technical Architecture & Isolated File Layout

### 8.1 Shared PS1 Core Refactor (Non-Breaking)
Extract the pure PS1 shader & post-processing helpers from [ps1-character.js](../src/scripts/character/ps1-character.js) into a small shared module so `/about`, `/character`, and `/skate` stay visually identical:
- `src/scripts/ps1/ps1-material.js` — `createPS1Material()` (vertex snap + affine UV + nearest-neighbor texture)
- `src/scripts/ps1/ps1-post.js` — `PS1_POST_VERT`, `PS1_POST_FRAG` (4×4 Bayer dither + RGB555 quantization)

### 8.2 Proposed File Layout (Zero Site-Wide Bloat)
```text
skate/
  PLAN.md                             # This game plan & technical specification
  gestures/                           # Reference trick gesture drawings (6 1-finger, 2 2-finger)
    ollie.png
    pop-shuvit.png
    kickflip.png
    heelflip.png
    indy-grab.png
    180-360-spin.png
    360-flip.png
    signature-special.png
src/
  pages/
    skate.astro                       # Standalone Easter-egg route (/skate); zero imports in Base.astro
  styles/
    skate.css                         # Loading screen, start screen, HUD, gesture overlay, safe areas
  scripts/
    ps1/
      ps1-material.js                 # Shared PS1 Lambert material + vertex snap + affine UV
      ps1-post.js                     # Shared PS1 Bayer dither + RGB555 post-pass
    game/
      skate-game.js                   # Top-level bootstrap, state machine, lifecycle & disposal
      engine/
        loader.js                     # THREE.LoadingManager + byte-progress tracker + city cache
        renderer.js                   # Low-res RenderTarget + PS1 post-pass + fog/skybox
        loop.js                       # Fixed-timestep simulation + smooth two-stage timeScale dilation
        input.js                      # Unified touch swipe + multi-touch pointer + keyboard input
        audio.js                      # Lightweight procedural Web Audio PS1-style SFX
      entities/
        skater.js                     # Winter/Summer GLB + regular-stance anims + BoardPivot
        collectibles.js               # Pooled InstancedMesh city pickups + 3D word letters
        obstacles.js                  # Colliders (low/high/full-lane/moving) + 2-stage kicker triggers
      tricks/
        trick-registry.js             # Data-driven 8-trick definitions + normalized gesture polylines
        gesture-recognizer.js         # Multi-touch (1 & 2 finger) resampler & matcher + sequential fallback
        gesture-overlay.js            # 2D Canvas on-screen guide, twin beads, "2 FINGERS" badge & ink
      levels/
        track-streamer.js             # Modular 30m chunk pooling, spawn placement, finish arch
        level-montreal.js             # Parc Ave NW->SE, Mile End, Mont-Royal, Bagels, INTERACTION
        level-umea.js                 # Kungsgatan W->Rådhusesplanaden, Birches, Crowns, DESIGN
        level-shanghai.js             # Pudong trio, Huangpu Bridge, Nanjing Rd, Shengjianbao, TOKEN
      ui/
        loading-screen.js             # Progress bar, % readout, asset/city status, retry state
        start-screen.js               # City selector, skin sync, Tricks drawer, localStorage records
        hud.js                        # Score, combo, word letter tracker, pause, level complete summary
character-3d/
  scripts/
    build_skate_assets.py             # Blender script: board, regular-stance anims, pickups & landmarks
public/
  game/
    alexis_ps1_skate_anims.glb        # Regular-stance skate & trick animations (22-bone armature)
    skateboard_ps1.glb                # Low-poly PS1 skateboard
    collectibles_ps1.glb              # Bagel, Crown, Shengjianbao meshes
    landmarks_montreal.glb            # Spiral stairs, Mont-Royal cross, PVM skyline, STM shelter
    landmarks_umea.glb                # Birch trees, Kungsgatan facades, Rådhuset Town Hall
    landmarks_shanghai.glb            # Oriental Pearl, SWFC, Shanghai Tower, Bridge pylons, Tram
```

### 8.3 Performance & Mobile Budgets
- **Main Portfolio Impact:** `0 KB` added to `/`, `/about`, `/blog`, or any existing route.
- **Active Draw Calls:** `< 45` per frame (via `InstancedMesh` for collectibles, trees, streetlights, cones, and merged chunk meshes).
- **Active Triangles on Screen:** `< 15,000` tris (skater ~2,200 + board ~240 + ~8 visible track chunks).
- **Boot Transfer Budget:** `< 600 KB` (reuses cached character GLB + skate anims + board + pickups); city landmark packs lazy-load on selection.
- **Touch & Viewport Hygiene:** `touch-action: none` scoped strictly to gameplay canvas; `100dvh` layout with `env(safe-area-inset-*)` padding; automatic pause on `visibilitychange`.

---

## 9. Phased Implementation Roadmap

Each phase has a detailed, implementation-ready engineering plan under [`./phases/`](./phases/):

1. **[Phase 1 — Shared PS1 Engine, Loading Screen & Playable Graybox](./phases/phase-1-engine-and-graybox.md)**
   - Extract shared PS1 material/post modules without regressing `/about` or `/character`.
   - Scaffold isolated `/skate` route, progress-tracked asset loading screen (`loader.js` + `loading-screen.js`), fixed-timestep loop, 3-lane track streamer, regular-stance skater + placeholder board, swipes/keys, hops, ducks, and non-fatal stumble recovery.
2. **[Phase 2 — Two-Stage Slow-Mo Kickers, Multi-Touch Gestures & Skate Rig](./phases/phase-2-kickers-gestures-and-rig.md)**
   - Build `timeScale` dilation for Stage 1 (**Ollie**) and Stage 2 (mid-air trick combo), 2D Canvas gesture guide overlay (1-finger + 2-finger beads & badge), and multi-touch `gesture-recognizer.js` with desktop sequential fallback.
   - Author cleaned-up, symmetrical geometric vector paths based on the 8 references in [`./gestures/`](./gestures/) and populate `trick-registry.js` (used for both the on-screen guide overlay and stroke matching).
   - Author Blender skateboard model & regular-stance skate/trick animation pack (`build_skate_assets.py`).
3. **[Phase 3 — Level 1: Montréal (Avenue du Parc NW → SE)](./phases/phase-3-level-montreal.md)**
   - Build Montréal palette, fog/sky, Mile End triplexes/spiral stairs, Mont-Royal slope & cross, orange construction zones, downtown skyline, spinning **Bagels**, and **`INTERACTION`**.
4. **[Phase 4 — Level 2 (Umeå) & Level 3 (Shanghai)](./phases/phase-4-levels-umea-and-shanghai.md)**
   - Build lazy-loaded Umeå pack (Kungsgatan silver birches → Rådhusesplanaden & Town Hall, **Little Crowns**, **`DESIGN`**).
   - Build lazy-loaded Shanghai pack (Oriental Pearl / Bottle Opener / Twisty Building → Huangpu River cable-stayed bridge → neon Nanjing Road & tram, **Shengjianbao**, **`TOKEN`**).
5. **[Phase 5 — Start Screen, HUD, Audio & Cross-Device QA](./phases/phase-5-ui-audio-and-polish.md)**
   - Build live 3D Start Screen, skin sync (`about-character-skin`), Tricks guide drawer showing all 8 gesture diagrams, `localStorage` best scores/words, procedural Web Audio SFX, optional mobile haptic taps (`navigator.vibrate`), desktop keyboard accessibility fallback, and verification on `390×844` mobile & `1280×800` desktop.
