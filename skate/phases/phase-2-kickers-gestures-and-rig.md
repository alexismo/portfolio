# Phase 2 — Two-Stage Slow-Mo Kickers, Multi-Touch Gesture System & Blender Skate Assets

> **Goal:** Build the signature two-stage slow-motion kicker combo loop (**Ollie** launch → mid-air trick combo), author cleaned-up symmetrical geometric vector paths from the 8 reference drawings in [`skate/gestures/`](../gestures/), implement concurrent 1-finger and 2-finger multi-touch recognition (plus desktop sequential fallback), and export the real PS1 skateboard, regular-stance animation pack, and city collectible GLBs from Blender.
>
> **Parent Plan:** [PLAN.md](../PLAN.md) · **Prev:** [Phase 1](./phase-1-engine-and-graybox.md) · **Next:** [Phase 3 — Montréal](./phase-3-level-montreal.md)

---

## Deliverables Overview

| Deliverable | Path | Purpose |
| --- | --- | --- |
| Cleaned-up 8-trick registry | `src/scripts/game/tricks/trick-registry.js` | Normalized geometric polylines, scores, clip & `BoardPivot` curves |
| Multi-touch gesture recognizer | `src/scripts/game/tricks/gesture-recognizer.js` | Concurrent 1- and 2-finger Pointer Events matcher + desktop fallback |
| Gesture guide canvas overlay | `src/scripts/game/tricks/gesture-overlay.js` | Dashed ghost paths, pulsing dots, animated beads, `"2 FINGERS"` badge |
| Two-stage kicker controller | integrated in `skate-game.js` + `skater.js` | Approach trigger, Stage 1 Ollie slow-mo, lip pop, Stage 2 air slow-mo |
| Blender skate asset generator | `character-3d/scripts/build_skate_assets.py` | Builds skateboard, 14 regular-stance clips & 3 city collectibles |
| Exported skateboard GLB | `public/game/skateboard_ps1.glb` | `~200 tris`, `128×128` nearest texture |
| Exported skate animation GLB | `public/game/alexis_ps1_skate_anims.glb` | 14 clips on exact 22-bone armature (`~120–180 KB`) |
| Exported collectibles GLB | `public/game/collectibles_ps1.glb` | Bagel, Little Crown, Shengjianbao Dumpling meshes |

---

## 2.1 Two-Stage Kicker Slow-Motion State Machine

Each kicker obstacle carries metadata:
```ts
type KickerSpec = {
  lane: 0 | 1 | 2;
  z: number;                // Lip position
  rampLength: number;       // Default 3.4m
  triggerLead: number;      // Approach trigger lead before lip (default 7.0m)
  stage2Trick: string | null; // null = Stage-1-only tutorial kicker (Ollie)
  heightBoost?: number;     // Optional mega-kicker multiplier (1.0 default, 1.35 bridge/finale)
};
```

### Exact Timing & Physics Curve
1. **Approach (`Stage 1: Ollie`):**
   - Triggered when `skater.lane === kicker.lane` and `z` enters `[kicker.z + triggerLead, kicker.z + 0.5]`.
   - `loop.setTimeScaleTarget(0.25, 0.12)` — smooth dilation gives `~1.5s` real-time window (`~0.38s` sim-time) while skater rolls up the slope and compresses knees (`SkateCrouch`).
   - Camera shifts slightly closer & lower (`offset: [0, +2.3, +4.9]`, `fov: 52 → 48`).
   - `input.setMode("gesture")`, `gestureOverlay.showTrick("ollie", { stage: 1, maxRealSec: 1.5 })`.
2. **Stage 1 Result:**
   - **Matched:** `loop.hitStop(60)`, snap `timeScale → 1.0`, launch skater at `vy = 12.2 * heightBoost` (`~1.05s` base hang time reaching `~3.1m` peak height — cleanly clears buses & grabs high word letters). Award **`+250` pts**, start combo chain (`combo = ["Ollie"]`, `multiplier = 1`), play `TrickOllie`.
   - **Missed / Expired:** flat roll-off / tiny hop (`vy = 5.2`), skip Stage 2, no crash, misses high word letters.
3. **Mid-Air (`Stage 2: Air Trick Combo`):**
   - If `kicker.stage2Trick !== null` and Stage 1 succeeded, trigger Stage 2 once skater crosses `25%` ascent (`vy > 0 && y > kickerLipY + 0.65`).
   - `loop.setTimeScaleTarget(0.20, 0.10)`. Real-time window: `1.6s` (1-finger trick), `2.0s` (2-finger trick or desktop sequential mode).
   - `gestureOverlay.showTrick(kicker.stage2Trick, { stage: 2, maxRealSec })`.
4. **Stage 2 Result:**
   - **Matched:** snap `timeScale → 1.0`, fire skater clip + `BoardPivot` rotation/flip curve synchronized to remaining air time, push trick onto combo (`["Ollie", trick.name]`, `multiplier += 1`), pop banner (`OLLIE + KICKFLIP ×2`).
   - **Missed / Expired:** snap `timeScale → 1.0`, keep Stage 1 **Ollie** safe landing (no bail, no lost points).
5. **Landing:**
   - Play `SkateLand` knee absorption, grant brief `1.2s` speed burst (`+22%`) if Stage 2 succeeded, flush combo score (`sum(basePts) * multiplier`) with crisp floating popup, return `input.setMode("gameplay")`, ease camera back to cruising framing.

---

## 2.2 Cleaned-Up Geometric Vector Trick Registry (`trick-registry.js`)

The 8 PNGs in [`skate/gestures/`](../gestures/) are **shape and direction references only**. Author clean, smooth, symmetrical geometric vector paths in normalized `[-1, 1]` Y-down canvas space (matching screen pointer coordinates) — **no raw hand-drawn jitter**. Each trick defines:
- `paths`: array of 1 (single-finger) or 2 (two-finger) smooth polyline arrays sampled from clean Bezier/arc formulas.
- `guideSvgPath`: matching clean SVG path string(s) for rendering in both the in-game guide and the Phase 5 Tricks drawer.
- `boardAnim`: procedural `BoardPivot` rotation keyframes (`pitchX`, `yawY`, `rollZ`, `posY`) so every trick spins cleanly under the skater's tucked feet.

| ID | Trick | Fingers | Stage | Ref Drawing | Cleaned-Up Geometric Definition (Normalized `[-1, 1]`) | Base Pts | Anim Clip + `BoardPivot` Curve |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `ollie` | **Ollie** | `1` | Stage 1 | [ollie.png](../gestures/ollie.png) | Slight double-track vertical stroke: `(−0.05, −0.82) → (−0.05, +0.82)` rounded bottom arc → `(+0.05, −0.82)` (`↓ ↑`) | `250` | `TrickOllie`; `pitchX: 0 → -36° → +12° → 0` |
| `pop-shuvit` | **Pop Shuvit** | `1` | Stage 2 | [pop-shuvit.png](../gestures/pop-shuvit.png) | Smooth lower-left circular quarter-arc scoop: center `(0.0, 0.15)`, radius `0.68`, angle `170° → 75°` sweeping down-right | `350` | `TrickFlip`; `yawY: 0 → +180°` |
| `kickflip` | **Kickflip** | `1` | Stage 2 | [kickflip.png](../gestures/kickflip.png) | Straight vertical stem `(0.18, +0.82) → (0.18, −0.25)`, smooth left-side rounded kite loop up to `(-0.08, -0.82)` curving out to `(-0.56, -0.25)` and returning cleanly across `(0.22, -0.22)` | `500` | `TrickFlip`; `rollZ: 0 → +360°` (left-toe flick) |
| `heelflip` | **Heelflip** | `1` | Stage 2 | [heelflip.png](../gestures/heelflip.png) | Exact horizontal mirror of `kickflip` (`x → -x`): stem `(-0.18, +0.82) → (-0.18, -0.25)` + right-side loop | `500` | `TrickFlip`; `rollZ: 0 → -360°` (left-heel flick) |
| `indy-grab` | **Indy / Melon Grab** | `1` | Stage 2 | [indy-grab.png](../gestures/indy-grab.png) | Horizontal right line `(-0.48, -0.18) → (+0.48, -0.18)`, crisp rounded `90°` corner sweeping down-left along circular arc to `(-0.18, +0.72)` | `450` | `TrickGrab` (held at peak); `rollZ: 0 → +14° → 0` |
| `180-360-spin` | **180 / 360 Spin** | `2` | Stage 2 | [180-360-spin.png](../gestures/180-360-spin.png) | **Path A (top-left arc):** center `(0, 0)`, `r = 0.72`, `195° → 100°` (sweeps clockwise). **Path B (bottom-right arc):** center `(0, 0)`, `r = 0.72`, `15° → -80°` (opposing arc) | `650` | `TrickSpin`; full skater+board group yaw `0 → +180°` (or `+360°` when `heightBoost >= 1.25`) |
| `360-flip` | **360 Flip (Tre Flip)** | `2` | Stage 2 | [360-flip.png](../gestures/360-flip.png) | **Path A (upper-left flick):** clean angled S-curve `(-0.62, -0.58) → (-0.14, -0.18) → (-0.28, +0.28) → (-0.08, +0.58)`. **Path B (lower-right scoop):** smooth arc `(+0.58, -0.12) → (+0.10, +0.72)` | `750` | `TrickFlip`; dual-axis `yawY: 0 → +360°` + `rollZ: 0 → +360°` |
| `signature-special` | **Signature Special** | `1` | Stage 2 | [signature-special.png](../gestures/signature-special.png) | Crisp regular 5-point continuous star (`r = 0.78`), vertex order `216° → 72° → 288° → 144° → 0° → 216°` (one unbroken stroke starting bottom-left) | `1,000` | `TrickSpecial`; golden spark burst + `pitchX`/`yawY` flourish |

---

## 2.3 Multi-Touch Gesture Recognizer & Overlay

### `src/scripts/game/tricks/gesture-recognizer.js`
Pure Pointer Events, zero dependencies:
- Tracks active concurrent strokes in `activePointers = new Map<number, Point[]>()`.
- **Resampling & Normalization:**
  - `resample(points, N = 32)` → equidistant points along stroke length.
  - `normalizePreserveAspect(points)` → centers centroid to `(0, 0)`, scales uniformly by `max(bboxW, bboxH)` (preserving aspect ratio so vertical Ollie/Kickflip shapes aren't stretched into squares).
- **Similarity Score:**
  - `scoreStroke(userPts, templatePts)`:
    - `distScore`: mean Euclidean point distance (mapped `0..1`, generous tolerance `0.42` for thumb curvature).
    - `dirScore`: mean cosine similarity of segment tangents (`user[i+1]-user[i]` vs `tmpl[i+1]-tmpl[i]`), rejecting reversed strokes cleanly.
    - Combined: `0.55 * distScore + 0.45 * dirScore`. Passing threshold: `>= 0.62` (tunable per trick; star slightly more forgiving at `0.56`).
- **Early Completion Trigger:** While drawing, once `userLength >= 0.75 * expectedLen` and cursor enters endpoint radius (`0.38` normalized), evaluate live; on pass, fire trick immediately without waiting for `pointerup`.
- **Two-Finger Mode (`180-360-spin`, `360-flip`):**
  - On touch devices (`pointerType === "touch"`): requires 2 concurrent pointers. On `pointerdown`, pairs each pointer to Path A or Path B by closest start point (order-independent). Requires both paths to reach passing score while overlapping temporally (`>= 40%` concurrent duration).
  - **Desktop / Single-Pointer Fallback:** Detected when `window.matchMedia("(pointer: fine)").matches` or when `pointerType === "mouse"` lifts Path A cleanly before starting Path B. Locks Path A with a soft white check highlight, extends timer `+0.6s`, and waits for Path B.
- **Accessibility Fallback Toggle:** Optional `"Tap / Keys for Tricks"` mode (toggled on Start Screen) shows key badge (`Space` / `Enter` or directional tap) during slow-mo so players unable to trace multi-touch paths can enjoy every trick.

### `src/scripts/game/tricks/gesture-overlay.js`
- Full-viewport 2D `<canvas>` (`pointer-events: none` during cruising; `pointer-events: auto` + `touch-action: none` strictly during slow-mo).
- `DPR`-scaled (`Math.min(window.devicePixelRatio, 2)`), positioned cleanly in the lower-center ergonomic thumb zone (`size = clamp(210px, 56vw, 290px)`).
- Renders:
  1. Soft dark translucent radial vignette disk behind the guide for guaranteed contrast over bright Shanghai neon or Montréal asphalt.
  2. Shrinking circular slow-mo timer ring around the perimeter.
  3. Bold white dashed ghost path(s) (`lineWidth: 6`, `setLineDash([12, 10])`, rounded caps).
  4. Pulsing start dot(s) (`r = 11px`) and looping animated directional bead(s) riding along each template path at `1.2s` cycle.
  5. Crisp **`2 FINGERS`** pill badge above the ring on `180-360-spin` and `360-flip` (shows `"DRAW 1 OF 2"` / `"DRAW 2 OF 2"` on sequential desktop mode).
  6. Live glowing white ink trails following each active finger/cursor.
  7. Match confirmation: `140ms` crisp bright-white/gold flash + expanding ripple ring + floating PS1 trick callout banner.

---

## 2.4 Blender Skate Assets & Regular-Stance Animation Pack

Create `character-3d/scripts/build_skate_assets.py` importing helpers directly from [build_character.py](../../character-3d/scripts/build_character.py) (`create_armature`, `get_rest_data`, `solve_leg_ik`, `set_leg_ik_pose`, `set_arm_aim`, `apply_pose`, `keyframe_all_bones`, `set_nla_tracks`):

### 1. Low-Poly Skateboard (`public/game/skateboard_ps1.glb`)
- Dimensions: length `0.81m`, width `0.21m`, wheel radius `0.028m`, total standing height `0.092m` (skater feet plant cleanly at `y = 0.092m` relative to board origin).
- Geometry (`~200–240` tris): beveled popsicle deck with `18°` nose/tail kick angles, 2 low-poly metal truck hangers, 4 octagonal cylindrical wheels (separate child nodes `Wheel_FL/FR/BL/BR` for spinning!).
- Texture (`128×128` nearest-neighbor PNG packed in GLB): matte dark grip tape top with subtle wear grain, clean custom graphic underside (bold stripes + minimal emblem matching the portfolio palette), silver trucks, cream urethane wheels.

### 2. Regular-Stance Animation Pack (`public/game/alexis_ps1_skate_anims.glb`)
Exact 22-bone armature matching both [alexis_ps1.glb](../../public/character/alexis_ps1.glb) and [alexis_ps1_summer.glb](../../public/character/alexis_ps1_summer.glb). Target `120–180 KB` (`step=3` keyframe bake, 24 FPS):
- **Regular stance reference:** Forward direction in Blender is `-Y` (`+Z` glTF). Character stands sideways with **Left foot forward** (`-Y` nose, `y ≈ -0.22m`) and **Right foot back** (`+Y` tail, `y ≈ +0.20m`), hips twisted `~ -75°` toward `+X`.

| Clip Name | Frames | Loop | Description |
| --- | --- | --- | --- |
| `StartIdle` | 48 | Yes | Relaxed standing stance, one foot planted on tilted tail, subtle breathing & look-around |
| `SkateCruise` | 36 | Yes | Regular stance, knees bent, low center of gravity, balanced arms drifting subtly |
| `SkatePush` | 32 | Once/Mix | Left foot anchored on nose, right foot drops down beside board, kicks back twice, returns to tail |
| `SkateCarveL` | 24 | Hold/Mix | Weight shifted heel-side/left, knees pressed, arms counter-balancing |
| `SkateCarveR` | 24 | Hold/Mix | Weight shifted toe-side/right, knees pressed, arms counter-balancing |
| `SkateCrouch` | 20 | Hold | Deep duck/kicker preload tuck, elbows tucked, head low |
| `TrickOllie` | 26 | Once | Right foot snaps tail down, left foot slides smoothly up nose, knees tuck high, stomp flat |
| `TrickFlip` | 28 | Once | Compact mid-air hover tuck leaving clearance below feet for `BoardPivot` flips/shuvits + catch stomp |
| `TrickGrab` | 28 | Once | Knees tucked high, right hand reaches cleanly down to grab deck rail |
| `TrickSpin` | 30 | Once | Shoulders wind up, hips follow cleanly with arms tucked for fast spin silhouette |
| `TrickSpecial` | 34 | Once | Dramatic wide-armed airborne hero pose (clean silhouette for Shanghai finale star trick) |
| `SkateLand` | 16 | Once | Quick knee-flex compression absorbing landing impact, snaps back to cruise |
| `SkateBail` | 28 | Once | Comical PS1 stumble: arms windmill, brief hop-tumble, quick recovery pop back upright |
| `SkateVictory` | 48 | Yes | Finish-arch celebration: arms raised high, beaming bounce |

### 3. City Collectibles (`public/game/collectibles_ps1.glb`)
Shared `128×128` nearest-neighbor palette texture, origin centered for clean spinning:
- `Bagel` (~64 tris): low-poly slightly plump torus with golden crust + sesame specks.
- `Crown` (~72 tris): gleaming 5-point Swedish gold crown with subtle bevel.
- `Shengjianbao` (~64 tris): pleated bun dome, crispy golden-brown flat bottom, toasted sesame + green scallion pixel flecks.
- `WordLetter` base material spec: extruded low-poly bevelled block letters (`A, C, D, E, G, I, K, N, O, R, S, T`, ~40–90 tris each) built cleanly in Blender so `INTERACTION`, `DESIGN`, and `TOKEN` all render as crisp PS1 spinning pickups with emissive trim.

### Execution & Visual Check
- Run Blender with `BypassSandbox: true`: `/Applications/Blender.app/Contents/MacOS/Blender --background --python character-3d/scripts/build_skate_assets.py`.
- Output contact sheet `character-3d/renders/skate_assets_sheet.png` showing board, collectibles, and key poses (`SkateCruise`, `SkatePush`, `TrickOllie`, `TrickGrab`, `SkateBail`) with both Winter and Summer skins checked. Inspect via `read_file` before advancing to Phase 3.

---

## 2.5 Phase 2 Verification & Exit Criteria
- [ ] All 8 cleaned-up trick paths render smoothly on the gesture guide canvas (symmetrical, crisp corners, readable at `390×844`).
- [ ] Stage 1 **Ollie** reliably triggers slow-mo, snaps cleanly on `top → down → up`, and misses gracefully on no input.
- [ ] Stage 2 unlocks mid-air on combo kickers; all 6 single-finger tricks pass reliably with thumb strokes and early completion.
- [ ] Both 2-finger tricks (`180 / 360 Spin`, `360 Flip`) pass with simultaneous dual touch AND via desktop sequential fallback.
- [ ] `skateboard_ps1.glb`, `alexis_ps1_skate_anims.glb`, and `collectibles_ps1.glb` load cleanly on both Winter & Summer skins with zero missing bone warnings.
- [ ] Total boot bundle (`character + anims + board + collectibles`) stays `< 600 KB`.
