# Phase 5 — Start Screen, HUD, Procedural Audio, Persistence & Cross-Device QA

> **Goal:** Wrap the complete 3-city skate game in a cohesive monochrome PS1-meets-portfolio shell — live 3D Start Screen synced with `/about` character skins, clean minimal HUD, Tricks guide `<dialog>`, `localStorage` progression, zero-asset procedural Web Audio SFX, mobile haptics, accessibility fallbacks, and final cross-device QA confirming `0 KB` impact on the main portfolio.
>
> **Parent Plan:** [PLAN.md](../PLAN.md) · **Prev:** [Phase 4 — Umeå & Shanghai](./phase-4-levels-umea-and-shanghai.md)

---

## Deliverables Overview

| Deliverable | Path | Purpose |
| --- | --- | --- |
| Start screen module | `src/scripts/game/ui/start-screen.js` | Live 3D backdrop, Winter/Summer skin toggle, 3 city cards, Play |
| HUD & end-screen module | `src/scripts/game/ui/hud.js` | Minimal score/word HUD, trick popups, pause dialog, Level Complete |
| Tricks guide dialog | inside `start-screen.js` / `skate.astro` | Shows all 8 cleaned-up SVG gesture diagrams + `1 FINGER` / `2 FINGERS` pills |
| Progress persistence helper | `src/scripts/game/engine/storage.js` | Safe `localStorage["skate-progress-v1"]` + `sessionStorage["about-character-skin"]` sync |
| Procedural Web Audio engine | `src/scripts/game/engine/audio.js` | Zero-download PS1 SFX (wheel roll, pop, catch, chimes, slow-mo sweep, fanfare) |
| Final polish & QA pass | `src/styles/skate.css` + browser verification | Mobile `390×844` & desktop `1280×800`, reduced motion, bundle audit |

---

## 5.1 Persistence Schema (`src/scripts/game/engine/storage.js`)

Safe try/catch wrappers (never throws in private browsing or restricted iframes):
- **Skin sync (shared with `/about`):** reads & writes `sessionStorage.getItem("about-character-skin")` (`"winter" | "summer"`). Choosing Summer in `/about` automatically launches `/skate` in Summer, and swapping skins on `/skate` carries back to `/about`.
- **Game records (`localStorage["skate-progress-v1"]`):**
  ```json
  {
    "version": 1,
    "settings": {
      "muted": false,
      "ps1Fx": true,
      "reducedMotion": false,
      "keyboardTrickAssist": false
    },
    "levels": {
      "montreal": { "bestScore": 0, "bestPickups": 0, "maxCombo": 0, "lettersMask": 0, "completed": false },
      "umea":     { "bestScore": 0, "bestPickups": 0, "maxCombo": 0, "lettersMask": 0, "completed": false },
      "shanghai": { "bestScore": 0, "bestPickups": 0, "maxCombo": 0, "lettersMask": 0, "completed": false }
    }
  }
  ```
  - `lettersMask`: compact integer bitmask of uniquely collected letter slots across best/lifetime runs (`(1 << 11) - 1` = all `INTERACTION` letters lit on the Start Screen card).

---

## 5.2 Start Screen (`src/scripts/game/ui/start-screen.js`)

Shown over the live PS1 WebGL canvas (with zero dimming wall covering the hero skater):
- **Live 3D Preview:** Regular-stance skater playing `StartIdle` on/beside their PS1 skateboard, gently rotating camera against a simplified backdrop vignette matching the currently selected city card (Montréal warm brick + cross glow, Umeå birches + Rådhuset, Shanghai Pudong trio!).
- **Top Bar:** Minimal game title (**"Skate"** in bold `proxima-vara` `font-variation-settings: var(--ff-bold)`), subtle `"← Back"` link to `/`, and compact icon pills for **Sound**, **PS1 FX**, and **Tricks Guide**.
- **Skin Toggle:** Reuses the exact thick `2px` white-line monochrome pill style from `/about`'s skin modal (`Winter` / `Summer` chips with circular thumbnails from `src/images/character/skin-winter.png` & `skin-summer.png`). Switching skins swaps the live 3D model immediately (loading the other GLB via `loader.js` with a quick inline spinner if not cached yet).
- **3-City Selector Cards (horizontal scroll/snap on narrow mobile, 3-col grid on desktop):**
  - Displays City Name, Route Subtitle (`Parc Ave NW → SE`, `Kungsgatan → Rådhusesplanaden`, `Pudong → Nanjing Rd`), collectible icon label (`Bagels`, `Crowns`, `Shengjianbao`), best score (`tabular-nums`), and **lit/unlit letter slots** for `INTERACTION` / `DESIGN` / `TOKEN`.
- **Primary Action:** Centered bottom white pill **`Play`** button (`max-width: 600px`, `font-variation-settings: var(--ff-bold)`, matching `/about`'s Close pill geometry).
- **Tricks Guide `<dialog>`:** Native modal dialog (`closedby="any"` + Safari light-dismiss fallback, `overscroll-behavior: contain` on `:modal`, `overflow: hidden; overscroll-behavior: contain` on `::backdrop` per Modern Web Guidance). Displays all 8 cleaned-up SVG gesture diagrams from `trick-registry.js` with clear **`1 FINGER`** / **`2 FINGERS`** badges, stage tags (`Launch` vs `Air Combo`), and base points, plus the `"Tap / Keys for Tricks"` accessibility toggle.

---

## 5.3 In-Run HUD, Pause & Level Complete (`src/scripts/game/ui/hud.js`)

### Minimal In-Run HUD (Zero Clutter)
- **Top-Left:** Live score (`tabular-nums`, crisp white with subtle dark drop-shadow) + compact combo multiplier badge (only visible while chaining).
- **Top-Center:** Compact word-letter tracker showing each slot of the active word (`I N T E R A C T I O N` / `D E S I G N` / `T O K E N`) — uncollected slots are faint hollow outlines; collected slots pop bright solid white!
- **Top-Right:** Collectible count icon + `tabular-nums` counter + compact **Pause** button (`min 44×44px` touch target).
- **Top Edge Hairline:** Thin `3px` white track progress bar filling left-to-right toward the finish arch.
- **Transient Callouts:** Crisp animated trick/combo banner (`OLLIE +250`, `OLLIE + 360 FLIP ×2`, `WORD COMPLETE +5000!`) fading smoothly in upper-mid frame so it never obscures the skater or gesture guide.

### Native Pause `<dialog>`
- Triggered by Pause button, `Escape`/`KeyP`, or `visibilitychange` when tab loses focus.
- Actions: **`Resume`** (solid white pill), **`Restart`**, **`Tricks`**, **`Quit to Menu`**, plus quick toggles for **Sound** and **PS1 FX**.

### Level Complete Screen
- Skater plays `SkateVictory` in front of the finish arch on the live PS1 canvas while overlay displays:
  - City name + **`Finish!`** headline (`font-variation-settings: var(--ff-bold)`).
  - Tally rows (`tabular-nums` count-up): Run Score, Trick Combos (`maxCombo`), Collectibles (`collected / total`), Word Letters (shows all letters + **`+5,000 WORD BONUS`** when complete), **`NEW BEST`** pill if record beaten.
  - Action pills: **`Next City`** (solid white primary), **`Replay`** (outline pill, instant since cached!), **`Menu`** (outline pill).

---

## 5.4 Procedural Web Audio Engine (`src/scripts/game/engine/audio.js`)

Zero external audio downloads — pure Web Audio API synthesized on demand, unlocked safely on the first user pointer/key gesture:
- **Wheel Roll Bed:** Looping filtered pink-noise buffer routed through a bandpass filter (`220–680 Hz`). Volume & cutoff track forward speed; smoothly ducked to `0` while airborne and during slow-mo.
- **Tail Pop & Lip Launch:** Crisp short wood-snap transient (bandpass noise burst + pitch-drop sine `190 → 75 Hz`).
- **Trick Catch / Clean Land:** Snappy low-mid wooden clack (`140 Hz` impulse + filtered click).
- **City Collectible Pickup:** Warm retro triangle chime stepping upward along a major pentatonic scale (`C5, D5, E5, G5, A5, C6...`) with Flow Streak, resetting after `1.2s` idle.
- **Word Letter Pickup:** Sparkling 3-note ascending triad arpeggio + brief shimmer tail.
- **Word Complete / Level Finish Fanfare:** Classic upbeat PS1-era synth chord flourish.
- **Slow-Mo Dilation Effect:** Master low-pass filter smoothly sweeps `12 kHz → 480 Hz` during Stage 1/2 slow-mo with a soft sub-bass heartbeat pulse, snapping wide open when the trick fires!
- **Stumble / Bail:** Brief low comical thud + descending scrape (gentle, never harsh).
- **Mute Toggle:** Instant gain ramp to `0` persisted in `localStorage`.

---

## 5.5 Accessibility, Haptics & Safety Hygiene
- **Haptics (mobile only):** Subtle guarded `navigator.vibrate?.(ms)` pulses (`12ms` lane pop, `18ms` trick match, `28ms` word letter, `[30, 40, 20]` stumble).
- **Reduced Motion:** Honors `prefers-reduced-motion: reduce` by default (plus manual toggle). Softens camera FOV punch/shake, tones down vertex snap jitter (`snapHeight: 360`), and disables flashing overlays.
- **Keyboard Trick Assist:** When enabled, pressing `Space` / `Enter` or tapping a clean confirm pill completes prompted Stage 1/2 gestures for players unable to draw multi-touch shapes.
- **Focus & Contrast:** Monochrome high-contrast `2px` white `:focus-visible` outlines (`outline-offset: 3px`) across all buttons, chips, and dialogs. Proper `aria-label` / `aria-pressed` / `aria-live="polite"` status announcements.
- **Modern Web Guidance Compliance:** Native `<dialog>` with `closedby="any"` + Safari light-dismiss fallback, `overscroll-behavior: contain` on `:modal`, `overflow: hidden; overscroll-behavior: contain` on `::backdrop`.

---

## 5.6 Final Cross-Device QA Checklist
- [ ] **Main-site zero-bloat audit:** Inspect `dist/` confirming `index.html`, `about/index.html`, `blog/` load `0 KB` of `/skate` scripts, CSS, or GLBs.
- [ ] **Loading screen audit:** Throttled network test confirms smooth `0% → 100%` boot load, lazy city pack load, offline Retry UI, and instant cached replay.
- [ ] **Skin sync audit:** Switching Winter ↔ Summer on `/about` persists into `/skate` and vice versa via `sessionStorage`.
- [ ] **Mobile portrait (`390×844`):** Safe-area padding around notch/home indicator, clean swipe responsiveness, ergonomic thumb-zone gesture overlay, 2-finger simultaneous tricks (`180 / 360 Spin`, `360 Flip`), zero unwanted page scroll or pull-to-refresh.
- [ ] **Desktop (`1280×800`):** Keyboard lane/hop/duck, mouse drag 1-finger tricks, sequential 2-stroke fallback for 2-finger tricks, pause via `Esc`, clean resize handling.
- [ ] **All 3 levels end-to-end:** Montréal (`INTERACTION`, Bagels), Umeå (`DESIGN`, Little Crowns), Shanghai (`TOKEN`, Shengjianbao) all finish cleanly with zero stuck states, zero WebGL console errors, `< 45` draw calls, and stable `renderer.info.memory` across replays.
- [ ] **Production build:** `PATH="/Users/alexis/.nvm/versions/node/v22.23.4/bin:$PATH" ASTRO_TELEMETRY_DISABLED=1 npm run build` passes cleanly with zero errors.
