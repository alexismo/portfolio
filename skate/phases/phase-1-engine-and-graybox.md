# Phase 1 — Shared PS1 Engine, Asset Loading Screen & Playable Graybox

> **Goal:** Refactor the PS1 rendering primitives into a shared, zero-regression module, scaffold the completely isolated `/skate` Easter-egg route with a real-time byte-progress asset loading screen, and ship a playable 3-lane graybox skateboarding runner with regular-stance movement, hopping, ducking, and non-fatal obstacle stumble recovery.
>
> **Parent Plan:** [PLAN.md](../PLAN.md) · **Next Phase:** [Phase 2 — Kickers, Gestures & Rig](./phase-2-kickers-gestures-and-rig.md)

---

## Deliverables Overview

| Deliverable | Path | Purpose |
| --- | --- | --- |
| Shared PS1 material helper | `src/scripts/ps1/ps1-material.js` | `createPS1Material()` extracted from `ps1-character.js` |
| Shared PS1 post-process shaders | `src/scripts/ps1/ps1-post.js` | `PS1_POST_VERT` & `PS1_POST_FRAG` (4×4 Bayer + RGB555) |
| Refactored character viewer | `src/scripts/character/ps1-character.js` | Imports shared PS1 modules; zero visual/API regression |
| Standalone route | `src/pages/skate.astro` | Full-viewport `100dvh` Easter-egg entry (0 KB added to main site) |
| Standalone stylesheet | `src/styles/skate.css` | Canvas layout, safe areas, loading screen, monochrome pill UI |
| Progress-tracked asset loader | `src/scripts/game/engine/loader.js` | Streaming `fetch()` byte-progress + `GLTFLoader.parseAsync()` + cache |
| Loading screen UI | `src/scripts/game/ui/loading-screen.js` | Chunky PS1 progress bar, `%`, status text, error/retry |
| Low-res PS1 game renderer | `src/scripts/game/engine/renderer.js` | `240–270px` render target, `THREE.Fog`, sky dome, `ResizeObserver` |
| Fixed-timestep loop | `src/scripts/game/engine/loop.js` | `1/60s` step, `dt <= 0.05s`, smooth `timeScale` dilation, auto-pause |
| Unified input controller | `src/scripts/game/engine/input.js` | Touch swipes + keyboard parity + clean gesture-capture handoff |
| Top-level game orchestrator | `src/scripts/game/skate-game.js` | FSM, lifecycle, mounting, cleanup/disposal |
| Skater entity (graybox rig) | `src/scripts/game/entities/skater.js` | Winter/Summer skin loader, regular stance, placeholder deck, physics |
| Track streamer & colliders | `src/scripts/game/levels/track-streamer.js`, `src/scripts/game/entities/obstacles.js` | 30m modular chunk pool, `low`/`high`/`full`/`moving`/`kicker` colliders |

---

## 1.1 Shared PS1 Core Extraction (Zero Regression)

Extract the existing PS1 rendering code from [ps1-character.js](../../src/scripts/character/ps1-character.js) without altering any existing `/about` or `/character` behavior:

### `src/scripts/ps1/ps1-material.js`
- Export `createPS1Material(sourceMat, sharedUniforms, options = {})`:
  - Applies `THREE.NearestFilter` on `magFilter`/`minFilter`, `generateMipmaps = false`, `colorSpace = THREE.SRGBColorSpace` on `sourceMat?.map`.
  - Uses `THREE.MeshLambertMaterial` with optional overrides:
    - `side = THREE.DoubleSide` (default matches `ps1-character.js`; allow `THREE.FrontSide` on opaque world chunks for fill-rate savings).
    - `vertexColors = false` (enable `true` on Gouraud-shaded city geometry).
    - `fog = true` (default `true` so world geometry fades naturally into `THREE.Fog`).
    - `emissive` / `emissiveMap` pass-through (used later for neon signs, glowing word letters, Mount Royal Cross).
  - Preserves exact vertex shader clip-space snapping (`uSnapGrid`, `uSnapEnabled`) and affine UV interpolation (`uAffineStrength`, `vAffineUv`, `vAffineW`).
  - Unique `customProgramCacheKey` incorporating `fog` / `vertexColors` flags (e.g. `"alexis-ps1-lambert-v2"`).
- Export `createPS1Uniforms({ snapHeight = 180, affineStrength = 0.58, enabled = true } = {})` helper so callers don't duplicate uniform boilerplate.

### `src/scripts/ps1/ps1-post.js`
- Export `PS1_POST_VERT`, `PS1_POST_FRAG`, and `createPS1PostMaterial({ rt, pixelHeight, ditherStrength, colorSteps, exposure, opaque })`:
  - Add `uniform float uOpaque;` (`0.0` for `/about` transparent overlay, `1.0` for `/skate` opaque full-screen scene).
  - When `uOpaque < 0.5`: keep exact existing alpha discard + un-premultiply (`texel.rgb / max(texel.a, 0.05)`).
  - When `uOpaque >= 0.5`: skip alpha discard/division, output `vec4(color, 1.0)` so sky domes and dark twilight fog never lose contrast or edge alpha.
- Update [ps1-character.js](../../src/scripts/character/ps1-character.js) to import `createPS1Material`, `PS1_POST_VERT`, and `PS1_POST_FRAG`. Keep `mountPS1Character()`'s options and returned API identical.

---

## 1.2 Standalone `/skate` Route & Zero-Bloat Isolation

### `src/pages/skate.astro`
- Do **not** wrap in `Base.astro` (avoids pulling Header/Footer/lightbox scripts and ensures zero game assets ever appear in any shared bundle).
- Minimal `<html lang="en">` document importing only:
  - `../styles/reset-2.css`
  - `../styles/fonts.css`
  - `../styles/skate.css`
- Declares viewport meta (`width=device-width, initial-scale=1, viewport-fit=cover`) and `theme-color: #09090c`.
- Root DOM skeleton:
  ```html
  <main id="skate-app" class="skate-app" data-state="boot-loading">
    <div id="skate-viewport" class="skate-viewport" aria-label="PS1 Skate Game"></div>
    <canvas id="skate-gesture-canvas" class="skate-gesture-canvas" aria-hidden="true"></canvas>
    <div id="skate-hud" class="skate-hud" hidden></div>
    <div id="skate-start-screen" class="skate-overlay" hidden></div>
    <div id="skate-loading-screen" class="skate-overlay skate-loading" role="status" aria-live="polite"></div>
    <dialog id="skate-pause-dialog" class="skate-dialog" closedby="any"></dialog>
    <dialog id="skate-tricks-dialog" class="skate-dialog" closedby="any"></dialog>
    <div id="skate-complete-screen" class="skate-overlay" hidden></div>
    <script>
      import { initSkateGame } from "../scripts/game/skate-game.js";
      initSkateGame();
    </script>
  </main>
  ```
- Note: Use `<link rel="preload" as="fetch" crossorigin="anonymous">` only inside `skate.astro` if desired for the skate animation bundle; never add anything to `Base.astro`.

### `src/styles/skate.css`
- Define minimal local root tokens matching `main.css` (`--dark-grey: #09090c`, `--grey: #161619`, `--white: #fff`, `--text: var(--white)`, `--ff: "proxima-vara", sans-serif`, `--ff-reg`, `--ff-semi`, `--ff-bold`).
- `html, body, .skate-app`: `height: 100dvh; overflow: hidden; background: var(--dark-grey); color: var(--white); font-family: var(--ff);`.
- `.skate-viewport canvas`: `width: 100%; height: 100%; display: block; image-rendering: pixelated; touch-action: none;`.
- `.skate-overlay`: safe-area padding (`padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left))`).
- Pill button style mirrors `.aboutLink` / `.character-skin-chip` from [about.css](../../src/styles/about.css) (`border: 2px solid var(--white)`, `border-radius: 100vmax`, solid white active inversion, `var(--ff-bold)`, monochrome white `:focus-visible` outline — zero green accents).

---

## 1.3 Real-Time Asset Loading Screen

### `src/scripts/game/engine/loader.js`
Exports `createAssetLoader()`:
- Internal caches: `gltfCache = new Map()` (keyed by URL), `bufferCache = new Map()`, shared `GLTFLoader` instance.
- `loadManifest(manifest, onProgress)`:
  - `manifest` is an array of `{ key, label, url, weight, kind: "gltf" | "arrayBuffer" }`.
  - Streams each uncached URL using `fetch(url)` + `response.body.getReader()`:
    - Reads `Content-Length` header if present and computes real byte progress (`receivedBytes / totalBytes`).
    - Falls back cleanly to weighted item completion when `Content-Length` is absent or `0` (e.g., Brotli/gzip proxies).
  - Parses GLBs via `loader.parseAsync(buffer, "")` and caches the result so replaying any city skips network & parse cost immediately.
  - Emits `{ percent, loadedCount, totalCount, currentLabel, bytesLoaded, bytesTotal }` throttled via `requestAnimationFrame` so the bar updates smoothly without thrashing DOM.
  - Rejects with structured `{ key, url, message }` on non-2xx or network errors so the loading screen can show a Retry button.
- Boot manifest (Phase 1 graybox loads active skin only; Phase 2 adds board, anims, pickups):
  1. Active character skin (`sessionStorage.getItem("about-character-skin") === "summer"` → `/character/alexis_ps1_summer.glb`, else `/character/alexis_ps1.glb`, weight `1`).
  2. (Phase 2+) `/game/alexis_ps1_skate_anims.glb`, `/game/skateboard_ps1.glb`, `/game/collectibles_ps1.glb`.
- City manifests (`loadCityPack(cityId, onProgress)`): lazy-loads only the chosen city's landmark GLB pack on Play.

### `src/scripts/game/ui/loading-screen.js`
- `createLoadingScreen(container)` returning `{ show(title), update(progress), showError(message, onRetry), hide() }`.
- Renders:
  - Title (`"Loading skater…"` on boot, `"Heading to Avenue du Parc…"` / `"Kungsgatan…"` / `"Pudong & Nanjing Road…"` on city load).
  - Stepped horizontal PS1 progress bar (`height: 14px`, `2px solid var(--white)` outer frame, crisp white segmented fill with `steps(20, end)` feel).
  - `tabular-nums` percentage readout (`0% → 100%`) + item label (`e.g. "Character model · 2 / 4"`).
  - Accessible `role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="..."`.
  - Clean Retry button on error.

---

## 1.4 Core Engine Modules

### `src/scripts/game/engine/renderer.js`
- Creates `WebGLRenderer({ antialias: false, alpha: false, powerPreference: "high-performance" })`, `SRGBColorSpace`.
- Internal resolution: `pixelHeight = 256` (adjustable `240` on low-power / portrait mobile, `270` on desktop). Width = `Math.max(1, Math.round(pixelHeight * aspect))`.
- Offscreen `WebGLRenderTarget` (`NearestFilter`, `RGBAFormat`, `depthBuffer: true`, `stencilBuffer: false`) + `createPS1PostMaterial({ opaque: true, ditherStrength: 1.55, colorSteps: 31.0, exposure: 1.08 })`.
- Separate snap uniforms:
  - `worldUniforms`: `snapHeight: 180`, `affineStrength: 0.55`.
  - `heroUniforms`: `snapHeight: 205`, `affineStrength: 0.45` (keeps skater face & board edges readable while background warps authentically).
- `PerspectiveCamera(fov = 52, aspect, 0.2, 160)` (wider arcade FOV than `/about`'s portrait `32°` for speed sensation).
- `setEnvironment({ skyTop, skyHorizon, fogColor, fogNear, fogFar, sunColor, sunDir, hemiSky, hemiGround, rimColor })`: configures sky dome gradient mesh (rendered with `fog: false, depthWrite: false` following camera X/Z), `THREE.Fog`, and 3-light PS1 rig.
- `ResizeObserver` keeps canvas aspect, `rt` dimensions, and `uSnapGrid` synchronized.
- `setPS1Enabled(bool)` toggles snapping, affine UV, dithering, and `imageRendering`.

### `src/scripts/game/engine/loop.js`
- Fixed simulation timestep `FIXED_DT = 1 / 60`, accumulator clamped (`rawDt <= 0.05s`).
- `timeScale` controller:
  - `setTimeScaleTarget(scale, easeSec)` smoothly lerps `timeScale` (e.g., `1.0 → 0.25` over `0.12s` for Stage 1 Ollie, `1.0 → 0.20` over `0.10s` for Stage 2 Air Trick).
  - `hitStop(realMs)` freezes simulation updates briefly (`60ms` pop at kicker lip) while still rendering.
  - Passes both `simDt = FIXED_DT * timeScale` (world movement, physics, animation mixer) and `realDt = rawDt` (slow-mo countdown timer, UI rings, camera smoothing).
- Auto-pauses on `document.hidden` (`visibilitychange`) and resets clock on resume so players never teleport.

### `src/scripts/game/engine/input.js`
- Unified pointer + keyboard dispatcher with callback hooks: `onLaneLeft`, `onLaneRight`, `onHop`, `onDuck`.
- Touch swipe thresholds:
  - `MIN_SWIPE_PX = 28`, `MAX_SWIPE_MS = 280`, axis dominance ratio `1.35`.
  - Fires immediately on threshold crossing inside `pointermove` (don't wait for finger lift — makes lane switching feel ultra-snappy).
- Keyboard bindings (preventDefault on Arrows & Space during active play):
  - `ArrowLeft` / `KeyA` → lane left
  - `ArrowRight` / `KeyD` → lane right
  - `ArrowUp` / `KeyW` / `Space` → hop
  - `ArrowDown` / `KeyS` → duck / fast-fall
  - `Escape` / `KeyP` → pause toggle
- `setMode("gameplay" | "gesture" | "ui")`: suppresses swipe actions whenever Phase 2's gesture recognizer owns the screen during slow-mo.

### `src/scripts/game/skate-game.js`
- Top-level FSM states:
  `"boot-loading" | "start-screen" | "level-loading" | "level-intro" | "running" | "paused" | "level-complete"`.
- Mirrors active state to `#skate-app[data-state]`.
- Handles clean `pagehide` / unmount disposal of all WebGL resources, listeners, observers, and RAF handles.

---

## 1.5 Graybox Gameplay (`skater.js`, `track-streamer.js`, `obstacles.js`)

### Coordinate System & Regular Stance Convention
- World forward direction: **`-Z`** (distance progressed = `-skater.z`).
- Lanes: `LANE_X = [-2.1, 0, +2.1]`.
- Chase camera (cruising): offset `(skater.x * 0.65, skater.y + 3.0, skater.z + 6.4)`, looking at `(skater.x * 0.5, skater.y + 1.1, skater.z - 5.2)`.
- **Character Orientation:** Blender `-Y` front exports to glTF `+Z`. To skate in **Regular stance** moving along `-Z`, rotate `modelRoot.rotation.y = -Math.PI * 0.42` (`~ -75°`, left foot/shoulder forward along `-Z`, chest angled toward `+X` right). *Graybox placeholder note:* in Phase 1 before `alexis_ps1_skate_anims.glb` exists, apply the existing `Idle` clip rotated sideways on a simple box-deck skateboard proxy so feel & collisions are testable immediately.

### Skater Physics & Non-Fatal Collision Rules (`skater.js`)
- Lane carving: critically damped spring (`stiffness ≈ 280`, `damping ≈ 28`, ~`140ms` settle) + visual bank roll (`rotation.z`) proportional to lateral velocity.
- Hop: `HOP_VEL = 7.8 m/s`, `GRAVITY = -24 m/s²` (peak `~1.27m`, duration `~0.65s`). Input-buffered (`120ms` window before landing).
- Duck / Fast-fall: while grounded, shrinks AABB height `1.75m → 0.95m` for `0.55s` (cancels early on hop); while airborne from a regular hop, slams downward (`vy = -18 m/s`).
- Base speed curve: ramps linearly `14 m/s → 21 m/s` across the track length.
- **Never-Fail Stumble Recovery:**
  - Side-clip during lane switch (lateral overlap `< 0.35m`): lateral bounce back to previous lane, spark pop, combo reset, brief `0.25s` speed dip (`78%`).
  - Direct hit (`full` / un-hopped `low` / un-ducked `high`): `0.75s` `stumble` state, combo multiplier reset to `1`, speed drops to `55%` recovering smoothly over `1.0s`, followed by `1.2s` invulnerability blink (toggling mesh opacity/visibility at `12 Hz`). **No hearts, no Game Over.**

### Modular Chunk Streamer (`track-streamer.js`) & Colliders (`obstacles.js`)
- `CHUNK_LENGTH = 30m`. Active ring buffer keeps `1` chunk behind camera and `7–8` chunks ahead (`~240m` span, masked cleanly by fog `near: 45m / far: 115m`).
- Graybox chunks subdivide the road surface every `5m` along `Z` so affine UV warping on lane markings looks authentically PS1 without popping.
- Supported obstacle/collider types:
  - `low`: height `0.65m` (clearable by hop or lane switch).
  - `high`: bottom clearance `1.25m` (clearable by duck or lane switch).
  - `full`: height `2.4m+` (must change lane or launch high off kicker).
  - `moving`: lane-bound dynamic obstacle translating along `Z` (used for Shanghai tram).
  - `kicker`: sloped ramp visual + approach trigger zone (`6–8m` before lip) — graybox logs/flashes trigger ready for Phase 2 slow-mo.
- Phase 1 ships a looping/finite `1,200m` graybox test track with labeled low/high/full obstacles and kickers culminating in a simple finish banner.

---

## 1.6 Phase 1 Verification & Exit Criteria
- [ ] `PATH="/Users/alexis/.nvm/versions/node/v22.23.4/bin:$PATH" ASTRO_TELEMETRY_DISABLED=1 npm run build` exits `0`.
- [ ] `/about` and `/character` render identically with zero console errors or visual regressions after PS1 module extraction.
- [ ] Build output check confirms zero `skate`/`game` JS or CSS chunks are imported by `index.html`, `about/index.html`, or `blog/`.
- [ ] `/skate` displays the progress-tracked loading screen (`0% → 100%`) before showing the playable graybox track.
- [ ] On both `1280×800` desktop and `390×844` mobile: lane carving, hop, duck, non-fatal stumble/recovery, finish line, and `< 45` draw calls all pass.
