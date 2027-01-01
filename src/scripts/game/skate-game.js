import { createAssetLoader } from "./engine/loader.js";
import { createAudioEngine } from "./engine/audio.js";
import { createGameRenderer } from "./engine/renderer.js";
import { createGameLoop } from "./engine/loop.js";
import { createInputController } from "./engine/input.js";
import { createGrindBalanceState, stepGrindBalance } from "./engine/grind-balance.js";
import { createLoadingScreen } from "./ui/loading-screen.js";
import { createMenuNavigator } from "./ui/menu-nav.js";
import { createPS1UiCanvas } from "./ui/ui-canvas.js";
import { createSkater } from "./entities/skater.js";
import { createCollectibleManager } from "./entities/collectibles.js";
import { aabbIntersects } from "./entities/obstacles.js";
import { createTrackStreamer, prepareLevelTemplates } from "./levels/track-streamer.js";
import { LEVELS, LEVEL_BY_ID } from "./levels/level-registry.js";
import { createLevelGenClient } from "./levels/level-gen-client.js";
import { TRICK_BY_ID, AIR_TRICK_IDS } from "./tricks/trick-registry.js";
import { GRIND_TRICK_BY_ID, GRIND_TRICK_IDS } from "./tricks/grind-registry.js";
import { createTrickBag } from "./tricks/trick-bag.js";
import { createGestureOverlay } from "./tricks/gesture-overlay.js";
import { createGestureRecognizer } from "./tricks/gesture-recognizer.js";

const SKIN_STORAGE_KEY = "about-character-skin";
const SKINS = [
  { id: "winter", label: "Winter", glbUrl: "/character/alexis_ps1.glb" },
  { id: "summer", label: "Summer", glbUrl: "/character/alexis_ps1_summer.glb" },
];

const CORE_ASSETS = [
  { key: "skateAnims", label: "Skate animations", url: "/game/alexis_ps1_skate_anims.glb", weight: 2, kind: "gltf" },
  { key: "skateboard", label: "PS1 skateboard", url: "/game/skateboard_ps1.glb", weight: 1, kind: "gltf" },
  { key: "collectibles", label: "City pickups", url: "/game/collectibles_ps1.glb", weight: 1, kind: "gltf" },
];

function getSavedSkinId() {
  try {
    const val = window.sessionStorage.getItem(SKIN_STORAGE_KEY);
    return SKINS.some((s) => s.id === val) ? val : "winter";
  } catch {
    return "winter";
  }
}

function saveSkinId(id) {
  try {
    window.sessionStorage.setItem(SKIN_STORAGE_KEY, id);
  } catch {
    // Ignore storage failures
  }
}

export async function initSkateGame() {
  const appEl = document.getElementById("skate-app");
  const viewportEl = document.getElementById("skate-viewport");
  const uiLayerEl = document.getElementById("skate-ui-layer");
  const gestureOverlayEl = document.getElementById("skate-gesture-overlay");
  const loadingEl = document.getElementById("skate-loading-screen");
  const startEl = document.getElementById("skate-start-screen");
  const hudEl = document.getElementById("skate-hud");
  const toastEl = document.getElementById("skate-toast");
  const countdownEl = document.getElementById("skate-countdown");
  const completeEl = document.getElementById("skate-complete-screen");
  const pauseDialog = document.getElementById("skate-pause-dialog");
  const balanceMeterEl = document.getElementById("skate-balance-meter");
  const balanceArrowEl = balanceMeterEl?.querySelector("[data-balance-arrow]") || null;
  const balanceLabelEl = balanceMeterEl?.querySelector("[data-balance-label]") || null;
  const balanceSliderEl = document.getElementById("skate-balance-slider");
  const balanceTrackEl = balanceSliderEl?.querySelector("[data-balance-track]") || null;
  const balanceThumbEl = balanceSliderEl?.querySelector("[data-balance-thumb]") || null;

  if (!appEl || !viewportEl) return null;

  const winterThumb = appEl.dataset.skinWinterThumb || "";
  const summerThumb = appEl.dataset.skinSummerThumb || "";
  const cityImages = {
    montreal: appEl.dataset.cityMontrealImg || "",
    umea: appEl.dataset.cityUmeaImg || "",
    shanghai: appEl.dataset.cityShanghaiImg || "",
  };
  let arrowFlashTimer = 0;

  const loader = createAssetLoader();
  const audio = createAudioEngine();
  audio.preloadCore();

  const onFirstUserGesture = () => audio.unlock();
  const setFocusNavVisible = (visible) => {
    if (visible) appEl.dataset.focusNav = "true";
    else delete appEl.dataset.focusNav;
  };
  const onPointerDownFocus = () => setFocusNavVisible(false);
  window.addEventListener("pointerdown", onFirstUserGesture, { passive: true });
  window.addEventListener("pointerdown", onPointerDownFocus, { passive: true });
  window.addEventListener("keydown", onFirstUserGesture);

  const loadingScreen = createLoadingScreen(loadingEl);
  let gameRenderer = null;
  try {
    gameRenderer = await createGameRenderer(viewportEl, {
      pixelHeight: 256,
      ps1Enabled: true,
    });
  } catch (err) {
    console.error("Failed to initialize /skate renderer:", err);
    loadingScreen.showError(
      err?.message || "Couldn't initialize 3D scene.",
      () => window.location.reload()
    );
    return null;
  }

  const uiCanvas = await createPS1UiCanvas({
    appEl,
    uiLayerEl,
    pixelHeight: 400,
    ps1Enabled: gameRenderer.isPS1Enabled(),
  });
  const gestureOverlay = gestureOverlayEl
    ? createGestureOverlay(gestureOverlayEl, { onDirty: () => uiCanvas.markDirty() })
    : null;

  let activeLevel = LEVELS[0];
  let activeRunSeed = null;
  let collectiblesGltf = null;
  let track = null;
  let collectibles = null;
  let skater = null;
  let heroScene = null;
  let heroRequestId = 0;
  let lastBellAtMs = 0;
  const trickBag = createTrickBag(AIR_TRICK_IDS);
  const grindBag = createTrickBag(GRIND_TRICK_IDS);
  const levelGen = createLevelGenClient();

  let state = "boot-loading";
  let activeSkinId = getSavedSkinId();
  let score = 0;
  let distance = 0;
  let combo = 1;
  let maxCombo = 1;
  let kickersHit = 0;
  let tricksLanded = 0;
  let stumbles = 0;
  let wordBonusEarned = false;
  let toastTimer = 0;
  let countdownTimer = 0;
  let countdownStep = 0;
  let disposed = false;
  let keyboardAssist = false;
  let kickerCtx = null;
  let grindCtx = null;
  let sliderBalanceInput = 0;
  let sliderPointerId = null;

  // Relative offset chase + dramatic low-angle trick & grind camera state
  const camState = {
    offX: 0,
    offY: 3.05,
    offZ: 6.4,
    lookX: 0,
    lookY: 1.05,
    lookZ: -5.2,
    roll: 0,
    initialized: false,
  };
  const trickCam = {
    mode: "none", // "none" | "stage1" | "stage1-pop" | "stage2" | "stage2-showcase"
    side: 1,
    toggle: 1,
    elapsed: 0,
    holdTimer: 0,
    landLinger: -1,
  };
  const grindCam = {
    active: false,
    side: 1,
    toggle: 1,
    elapsed: 0,
    linger: 0,
    profile: null,
  };

  const prefersReducedMotion = () =>
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);

  const pickSafeSide = (laneIndex, flipCenter = false) => {
    if (laneIndex === 2) return -1;
    if (laneIndex === 0) return 1;
    if (flipCenter || trickCam.mode === "none") trickCam.toggle *= -1;
    return trickCam.toggle;
  };

  const pickGrindCameraSide = (laneIndex, profile) => {
    if (laneIndex === 2) return -1;
    if (laneIndex === 0) return 1;
    if (profile?.preferredSide) return profile.preferredSide;
    grindCam.toggle *= -1;
    return grindCam.toggle;
  };

  const resetTrickCamera = () => {
    trickCam.mode = "none";
    trickCam.elapsed = 0;
    trickCam.holdTimer = 0;
    trickCam.landLinger = -1;
  };

  const resetGrindCamera = () => {
    grindCam.active = false;
    grindCam.elapsed = 0;
    grindCam.linger = 0;
    grindCam.profile = null;
  };

  const snapChaseCamera = () => {
    camState.initialized = false;
    resetTrickCamera();
    resetGrindCamera();
  };

  /**
   * Peek the next rail trick from the shuffle-bag ("bag of marbles") and prime
   * its skeletal animation before the skater arrives at the next rail.
   */
  const primeNextGrind = () => {
    const nextId = grindBag.peek();
    const nextTrick = GRIND_TRICK_BY_ID[nextId] || GRIND_TRICK_BY_ID["50-50"];
    skater?.primeGrind(nextTrick);
    return nextTrick;
  };

  const hideGrindUi = () => {
    if (balanceMeterEl) {
      balanceMeterEl.hidden = true;
      balanceMeterEl.classList.remove("is-danger");
    }
    if (balanceSliderEl) {
      balanceSliderEl.hidden = true;
      balanceSliderEl.setAttribute("aria-valuenow", "0");
    }
    if (balanceThumbEl) balanceThumbEl.style.left = "50%";
    sliderBalanceInput = 0;
    sliderPointerId = null;
    audio.updateGrind({ active: false, speed: 0, isSlide: false });
    uiCanvas.markDirty();
  };

  const syncGrindUi = (balance, danger, grindPts, label = "GRIND") => {
    if (balanceArrowEl) {
      const deg = (balance * 48).toFixed(1);
      balanceArrowEl.setAttribute("transform", `rotate(${deg} 110 156)`);
    }
    if (balanceMeterEl) {
      balanceMeterEl.classList.toggle("is-danger", Boolean(danger));
    }
    if (balanceLabelEl) {
      balanceLabelEl.textContent = `${label} +${Math.floor(grindPts).toLocaleString("en-US")}`;
    }
    uiCanvas.markDirty();
  };

  const updateSliderFromPointer = (clientX) => {
    if (!balanceTrackEl) return;
    const rect = balanceTrackEl.getBoundingClientRect();
    if (!rect.width) return;
    const norm = Math.max(-1, Math.min(1, ((clientX - rect.left) / rect.width) * 2 - 1));
    sliderBalanceInput = norm;
    if (balanceThumbEl) {
      balanceThumbEl.style.left = `${(50 + norm * 46).toFixed(1)}%`;
    }
    balanceSliderEl?.setAttribute("aria-valuenow", String(Math.round(norm * 100)));
  };

  const onSliderDown = (e) => {
    sliderPointerId = e.pointerId;
    updateSliderFromPointer(e.clientX);
  };
  const onSliderMove = (e) => {
    if (sliderPointerId === null || e.pointerId !== sliderPointerId) return;
    updateSliderFromPointer(e.clientX);
  };
  const onSliderUp = (e) => {
    if (sliderPointerId === null || e.pointerId !== sliderPointerId) return;
    sliderPointerId = null;
    sliderBalanceInput = 0;
    if (balanceThumbEl) balanceThumbEl.style.left = "50%";
    balanceSliderEl?.setAttribute("aria-valuenow", "0");
  };
  balanceSliderEl?.addEventListener("pointerdown", onSliderDown);
  window.addEventListener("pointermove", onSliderMove, { passive: true });
  window.addEventListener("pointerup", onSliderUp);
  window.addEventListener("pointercancel", onSliderUp);

  const startRailGrind = (rail, overrideTrickId = null) => {
    if (!skater || !track || !rail) return;
    if (kickerCtx) cancelKickerSlowMo(true);
    const trickId =
      overrideTrickId && GRIND_TRICK_BY_ID[overrideTrickId]
        ? overrideTrickId
        : grindBag.draw();
    const trick = GRIND_TRICK_BY_ID[trickId] || GRIND_TRICK_BY_ID["50-50"];
    const groundY = track.getGroundHeight(skater.getState().z);
    skater.startGrind(rail, groundY, trick);
    const balState = createGrindBalanceState();
    grindCtx = {
      rail,
      trick,
      balState,
      points: 0,
      labelTimer: 0,
    };
    grindCam.active = true;
    grindCam.elapsed = 0;
    grindCam.linger = 0;
    grindCam.profile = trick.camera;
    grindCam.side = pickGrindCameraSide(rail.lane ?? skater.getState().laneIndex ?? 1, trick.camera);

    if (balanceMeterEl) balanceMeterEl.hidden = false;
    if (balanceSliderEl) {
      const showSlider =
        input.getInputSource() === "touch" ||
        Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
      balanceSliderEl.hidden = !showSlider;
    }
    audio.play("grind-lock", { bus: "world", volume: 0.9 });
    navigator.vibrate?.(18);
    syncGrindUi(balState.balance, false, 0, trick.shortLabel);
    showToast(trick.shortLabel, 850);
  };

  const endRailGrind = (reason) => {
    if (!grindCtx) return;
    const pts = Math.floor(grindCtx.points);
    const balSide = Math.sign(grindCtx.balState.balance || 1);
    const trick = grindCtx.trick || GRIND_TRICK_BY_ID["50-50"];
    grindCtx = null;
    hideGrindUi();

    if (reason === "bail") {
      resetGrindCamera();
      skater?.bailFromGrind(balSide);
      combo = 1;
      stumbles += 1;
      audio.play("collide-stumble", { bus: "world", volume: 0.9 });
      navigator.vibrate?.([30, 40, 24]);
      showToast("BAILED!", 950);
    } else if (reason === "complete") {
      grindCam.active = false;
      grindCam.linger = 0.28;
      skater?.finishGrind();
      const bonus = trick.basePoints * combo;
      score += bonus;
      tricksLanded += 1;
      combo = Math.min(20, combo + 1);
      maxCombo = Math.max(maxCombo, combo);
      audio.play("trick-combo-chime", { bus: "ui", volume: 0.8 });
      audio.play("skate-land", { bus: "world", volume: 0.72 });
      showToast(`${trick.shortLabel}! +${pts + bonus}`, 1150);
    } else if (reason === "ollie") {
      grindCam.active = false;
      grindCam.linger = 0.22;
      skater?.ollieOffGrind();
      const bonus = Math.round(trick.basePoints * 0.5) * combo;
      score += bonus;
      tricksLanded += 1;
      combo = Math.min(20, combo + 1);
      maxCombo = Math.max(maxCombo, combo);
      audio.play("skate-hop", { bus: "world", volume: 0.82 });
      showToast(`${trick.shortLabel} +${pts + bonus}`, 900);
    }
    primeNextGrind();
  };

  // HUD refs
  let hudScoreEl = null;
  let hudComboEl = null;
  let hudProgressFill = null;
  let hudWordSlots = [];

  const setState = (next) => {
    state = next;
    appEl.dataset.state = next;
    if (startEl) startEl.hidden = next !== "start-screen";
    if (hudEl) {
      hudEl.hidden =
        next !== "running" &&
        next !== "level-intro" &&
        next !== "level-finish" &&
        next !== "paused";
      hudEl.inert = next === "paused";
    }
    if (pauseDialog) pauseDialog.hidden = next !== "paused";
    if (completeEl) completeEl.hidden = next !== "level-complete";
    if (countdownEl && next !== "level-intro") countdownEl.hidden = true;
    if (next !== "running" && grindCtx) {
      grindCtx = null;
      hideGrindUi();
    }
    uiCanvas.markDirty();
  };

  const showToast = (msg, durationMs = 1100) => {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    uiCanvas.markDirty();
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
      toastTimer = 0;
      uiCanvas.markDirty();
    }, durationMs);
  };

  const syncWordSlots = (mask = 0) => {
    for (let i = 0; i < hudWordSlots.length; i += 1) {
      hudWordSlots[i].classList.toggle("is-lit", (mask & (1 << i)) !== 0);
    }
    uiCanvas.markDirty();
  };

  const syncHud = () => {
    const trackLen = track?.trackLength || activeLevel.trackLength;
    if (hudScoreEl) hudScoreEl.textContent = Math.floor(score).toLocaleString("en-US");
    if (hudComboEl) {
      hudComboEl.textContent = `×${combo}`;
      hudComboEl.hidden = combo <= 1;
    }
    if (hudProgressFill) {
      const pct = Math.min(100, Math.max(0, (distance / trackLen) * 100));
      hudProgressFill.style.width = `${pct.toFixed(1)}%`;
    }
    uiCanvas.markDirty();
  };

  const cancelKickerSlowMo = (snapSpeed = true) => {
    gestureRecognizer?.cancel();
    gestureOverlay?.hide();
    skater?.setKickerPreload(false);
    audio.setSlowMo(false);
    kickerCtx = null;
    resetTrickCamera();
    if (snapSpeed) loop.snapTimeScale(1);
    if (state === "running") input.setMode("gameplay");
  };

  const resolveStage1Success = (ctx) => {
    gestureRecognizer?.cancel();
    gestureOverlay?.triggerMatchFlash("OLLIE +250");
    audio.setSlowMo(false);
    audio.play("trick-ollie-launch", { bus: "world", volume: 0.92 });
    navigator.vibrate?.(18);
    loop.hitStop(60);
    loop.snapTimeScale(1.0);

    kickersHit += 1;
    tricksLanded += 1;
    combo = Math.min(8, combo + 1);
    maxCombo = Math.max(maxCombo, combo);
    const ollieTrick = TRICK_BY_ID.ollie;
    const pts = ollieTrick.basePoints;
    score += pts;

    skater?.launchFromKicker(ctx.kicker.launchVy || 12.2, 0.9, ollieTrick);
    showToast(`OLLIE +${pts}`, 950);

    trickCam.mode = "stage1-pop";
    trickCam.holdTimer = 2.4;
    trickCam.landLinger = -1;

    const stage2TrickId = ctx.kicker.stage2Trick || trickBag.draw();
    if (stage2TrickId && TRICK_BY_ID[stage2TrickId]) {
      kickerCtx = {
        stage: 0,
        kicker: ctx.kicker,
        stage2TrickId,
        trick: null,
        remainingRealSec: 0,
        comboPoints: pts,
        comboLabels: ["OLLIE"],
        awaitingStage2: true,
      };
    } else {
      kickerCtx = null;
    }
    input.setMode("gameplay");
  };

  const resolveStage1Miss = (ctx) => {
    gestureRecognizer?.cancel();
    gestureOverlay?.hide();
    audio.setSlowMo(false);
    audio.play("trick-miss", { bus: "world", volume: 0.78 });
    loop.snapTimeScale(1.0);
    skater?.launchFromKicker(5.2, 0.0, null);
    showToast("FLAT ROLL-OFF", 800);
    kickerCtx = null;
    resetTrickCamera();
    input.setMode("gameplay");
  };

  const resolveStage2Success = (ctx) => {
    const trick = ctx.trick;
    gestureRecognizer?.cancel();
    gestureOverlay?.triggerMatchFlash(`${trick.shortLabel} +${trick.basePoints}`);
    audio.setSlowMo(false);
    audio.playTrickExecution(trick.id);
    navigator.vibrate?.(24);
    loop.hitStop(45);
    loop.snapTimeScale(1.0);

    tricksLanded += 1;
    combo = Math.min(8, combo + 1);
    maxCombo = Math.max(maxCombo, combo);
    const totalComboPts = (ctx.comboPoints + trick.basePoints) * combo;
    score += totalComboPts - ctx.comboPoints;

    const airBoost =
      trick.tier >= 3
        ? Math.max(1.25, ctx.kicker.heightBoost || 1.15)
        : ctx.kicker.heightBoost || 1.15;
    skater?.startAirTrick(trick, airBoost);
    showToast(`OLLIE + ${trick.shortLabel} ×${combo}`, 1350);
    trickCam.mode = "stage2-showcase";
    trickCam.holdTimer = 2.6;
    trickCam.landLinger = -1;
    kickerCtx = null;
    input.setMode("gameplay");
  };

  const resolveStage2Miss = () => {
    gestureRecognizer?.cancel();
    gestureOverlay?.hide();
    audio.setSlowMo(false);
    loop.snapTimeScale(1.0);
    kickerCtx = null;
    resetTrickCamera();
    input.setMode("gameplay");
  };

  const gestureRecognizer = gestureOverlayEl
    ? createGestureRecognizer({
        canvasEl: gestureOverlayEl,
        targetEl: appEl,
        isKeyboardAssistEnabled: () => keyboardAssist,
        onStrokeUpdate: (pointers, locked) => gestureOverlay?.setStrokes(pointers, locked),
        onInputProgress: (progress) => gestureOverlay?.setInputProgress(progress),
        onInputDetected: (src) => {
          audio.unlock();
          input.setInputSource(src);
        },
        onStepOk: () => audio.play("trick-step-ok", { bus: "ui", volume: 0.7 }),
        onStepErr: () => audio.play("trick-step-err", { bus: "ui", volume: 0.65 }),
        onExtendTimer: (extraSec) => {
          if (kickerCtx) kickerCtx.remainingRealSec += extraSec;
          gestureOverlay?.extendTimer(extraSec);
        },
        onMatch: () => {
          if (!kickerCtx) return;
          if (kickerCtx.stage === 1) resolveStage1Success(kickerCtx);
          else if (kickerCtx.stage === 2) resolveStage2Success(kickerCtx);
        },
      })
    : null;

  const beginStage1Ollie = (kicker) => {
    const ollie = TRICK_BY_ID.ollie;
    const maxRealSec = 1.75;
    audio.play("slowmo-enter", { bus: "ui", volume: 0.85 });
    audio.setSlowMo(true);
    loop.setTimeScaleTarget(0.25, 0.12);
    skater?.setKickerPreload(true);
    trickCam.side = pickSafeSide(skater?.getState()?.laneIndex ?? 1, false);
    trickCam.mode = "stage1";
    trickCam.elapsed = 0;
    trickCam.holdTimer = 0;
    input.setMode("gesture");
    const rect = gestureOverlay?.show(ollie, {
      stage: 1,
      maxRealSec,
      assistMode: keyboardAssist,
      inputMode: input.getInputSource(),
    });
    const info = gestureRecognizer?.begin(ollie, rect);
    kickerCtx = {
      stage: 1,
      kicker,
      trick: ollie,
      remainingRealSec: maxRealSec,
      comboPoints: 0,
      comboLabels: [],
      awaitingStage2: false,
      sequential: Boolean(info?.sequential),
    };
  };

  const beginStage2AirTrick = (prevCtx) => {
    const trick = TRICK_BY_ID[prevCtx.stage2TrickId || prevCtx.kicker?.stage2Trick];
    if (!trick) {
      kickerCtx = null;
      return;
    }
    const isFine = Boolean(window.matchMedia?.("(pointer: fine)")?.matches);
    const hasLongSeq = (trick.keySeq?.length || 0) >= 4;
    const isDualStickGp =
      trick.gamepad?.type === "dual-stick" && input.getInputSource() === "gamepad";
    const maxRealSec =
      isDualStickGp || (trick.fingers === 2 && isFine)
        ? 2.6
        : trick.fingers === 2 || hasLongSeq
          ? 2.15
          : 1.75;
    audio.play("slowmo-enter", { bus: "ui", volume: 0.75 });
    audio.setSlowMo(true);
    loop.setTimeScaleTarget(0.2, 0.1);
    trickCam.side = pickSafeSide(skater?.getState()?.laneIndex ?? 1, true);
    trickCam.mode = "stage2";
    trickCam.elapsed = 0;
    trickCam.holdTimer = 0;
    input.setMode("gesture");
    const rect = gestureOverlay?.show(trick, {
      stage: 2,
      maxRealSec,
      sequential: trick.fingers === 2 && isFine,
      assistMode: keyboardAssist,
      inputMode: input.getInputSource(),
    });
    gestureRecognizer?.begin(trick, rect);
    kickerCtx = {
      stage: 2,
      kicker: prevCtx.kicker,
      trick,
      remainingRealSec: maxRealSec,
      comboPoints: prevCtx.comboPoints,
      comboLabels: prevCtx.comboLabels,
      awaitingStage2: false,
    };
  };

  const disposeHeroScene = () => {
    heroRequestId += 1;
    if (!heroScene) return;
    gameRenderer.scene.remove(heroScene.group);
    heroScene.dispose?.();
    heroScene.disposeTemplates?.();
    heroScene = null;
  };

  const mountHeroScene = (levelDef, levelGltf) => {
    disposeHeroScene();
    if (!levelDef?.buildHeroScene || !levelGltf) return;
    const { templateMap, disposeMaterials } = prepareLevelTemplates(
      levelGltf,
      gameRenderer.worldUniforms
    );
    const built = levelDef.buildHeroScene(templateMap, gameRenderer.worldUniforms);
    if (!built) {
      disposeMaterials();
      return;
    }
    gameRenderer.scene.add(built.group);
    heroScene = { ...built, disposeTemplates: disposeMaterials };
  };

  const loadAndMountHeroScene = async (levelDef) => {
    gameRenderer.setEnvironment(levelDef.environment);
    if (loader.hasCached(levelDef.landmarksUrl)) {
      mountHeroScene(levelDef, loader.getCached(levelDef.landmarksUrl));
      return;
    }
    const reqId = (heroRequestId += 1);
    try {
      const res = await loader.loadManifest([
        {
          key: "landmarks",
          label: `${levelDef.name} scene`,
          url: levelDef.landmarksUrl,
          weight: 1,
          kind: "gltf",
        },
      ]);
      if (disposed || reqId !== heroRequestId || state !== "start-screen") return;
      mountHeroScene(levelDef, res.landmarks);
    } catch (err) {
      console.error("Failed to load hero scene:", err);
    }
  };

  const disposeActiveLevel = () => {
    collectibles?.dispose();
    collectibles = null;
    track?.dispose();
    track = null;
  };

  const mountLevel = (levelDef, levelGltf = null, { seed } = {}) => {
    disposeHeroScene();
    disposeActiveLevel();
    activeLevel = levelDef;
    if (levelDef.environment) {
      gameRenderer.setEnvironment(levelDef.environment);
    }

    const runData = levelGen.takeRun(levelDef.id, { seed });
    activeRunSeed = runData?.seed ?? null;

    track = createTrackStreamer({
      scene: gameRenderer.scene,
      worldUniforms: gameRenderer.worldUniforms,
      levelDef,
      levelGltf,
      runData,
      onMovingApproach: () => {
        const now = performance.now();
        if (now - lastBellAtMs >= 2600) {
          lastBellAtMs = now;
          audio.play("car-honk", { bus: "world", volume: 0.72 });
        }
      },
    });
    audio.setCityAmbience(levelDef.id);

    collectibles = createCollectibleManager({
      scene: gameRenderer.scene,
      worldUniforms: gameRenderer.worldUniforms,
      collectiblesGltf,
      pickupMeshName: levelDef.pickupMeshName,
      pickups: runData ? runData.pickups : levelDef.pickups || [],
      word: levelDef.word || "",
      wordLetters: runData ? runData.wordLetters : levelDef.wordLetters || [],
      onPickup: ({ points, streak }) => {
        score += points;
        audio.playPickup(streak);
        navigator.vibrate?.(8);
      },
      onLetterPickup: ({ char, points, bonus, lettersMask, wordComplete }) => {
        score += points + bonus;
        syncWordSlots(lettersMask);
        audio.play(wordComplete ? "word-complete" : "letter-collect", {
          bus: "ui",
          volume: wordComplete ? 0.92 : 0.88,
        });
        navigator.vibrate?.(28);
        if (wordComplete) {
          wordBonusEarned = true;
          showToast(`${levelDef.word}! +${bonus}`, 1800);
        } else {
          showToast(`"${char}" +${points}`, 950);
        }
      },
    });

    buildHudDOM();
  };

  const syncPauseButtons = () => {
    const assistBtn = pauseDialog?.querySelector('[data-pause-action="toggle-assist"]');
    if (assistBtn) {
      assistBtn.setAttribute("aria-pressed", String(keyboardAssist));
      assistBtn.textContent = keyboardAssist ? "Tricks: Tap / Keys" : "Tricks: Draw";
    }
    const soundBtn = pauseDialog?.querySelector('[data-pause-action="toggle-sound"]');
    if (soundBtn) {
      const on = !audio.isMuted();
      soundBtn.setAttribute("aria-pressed", String(on));
      soundBtn.textContent = on ? "Sound: On" : "Sound: Off";
    }
    uiCanvas.markDirty();
  };

  const menuNav = createMenuNavigator({
    getActiveContext: () => {
      if (state === "paused" && pauseDialog && !pauseDialog.hidden) {
        return {
          container: pauseDialog,
          defaultSelector: '[data-pause-action="resume"]',
        };
      }
      if (state === "level-complete" && completeEl && !completeEl.hidden) {
        return {
          container: completeEl,
          defaultSelector: "[data-complete-next]",
        };
      }
      if (state === "start-screen" && startEl && !startEl.hidden) {
        return {
          container: startEl,
          defaultSelector: "[data-start-play]",
        };
      }
      if (
        (state === "boot-loading" || state === "level-loading") &&
        loadingEl &&
        !loadingEl.hidden
      ) {
        return {
          container: loadingEl,
          defaultSelector: "[data-loading-retry]",
        };
      }
      return null;
    },
    onFocusMove: () => {
      audio.unlock();
      audio.play("ui-select", { bus: "ui", volume: 0.52 });
    },
    onRadioMove: (groupEl, delta) => {
      if (groupEl?.dataset?.cityCarousel === undefined) return false;
      stepCityCarousel(delta, { focusRadio: true, showFocusRing: true });
      return true;
    },
  });

  const openPause = () => {
    if (state !== "running" && state !== "level-intro") return;
    if (kickerCtx && (kickerCtx.stage === 1 || kickerCtx.stage === 2)) {
      cancelKickerSlowMo(true);
    }
    setState("paused");
    audio.setPaused(true);
    audio.play("ui-pause-open", { bus: "ui", volume: 0.78 });
    input.setMode("ui");
    syncPauseButtons();
    menuNav.focusDefault({ notify: false });
    uiCanvas.markDirty();
  };

  const closePause = () => {
    if (state === "paused") {
      audio.setPaused(false);
      audio.play("ui-pause-close", { bus: "ui", volume: 0.78 });
      setState(countdownStep > 0 ? "level-intro" : "running");
      input.setMode(countdownStep > 0 ? "ui" : "gameplay");
    }
  };

  const cycleCityFromShoulder = (delta) => {
    if (state !== "start-screen") return;
    const hadCityFocus = Boolean(
      document.activeElement?.matches?.("[data-start-city]")
    );
    stepCityCarousel(delta, {
      focusRadio: hadCityFocus,
      showFocusRing: hadCityFocus,
    });
  };

  const input = createInputController(appEl, {
    onLaneLeft: () => skater?.changeLane(-1),
    onLaneRight: () => skater?.changeLane(1),
    onHop: () => {
      if (grindCtx) endRailGrind("ollie");
      else skater?.hop();
    },
    onDuck: () => skater?.duck(),
    isGrinding: () => Boolean(grindCtx),
    onPause: () => {
      if (state === "paused") closePause();
      else openPause();
    },
    onInputSourceChange: (src) => {
      appEl.dataset.inputMode = src;
      if (src === "gamepad") setFocusNavVisible(true);
      gestureOverlay?.setInputMode(src);
    },
    onGamepadConnect: () => {
      audio.unlock();
      audio.play("ui-controller", { bus: "ui", volume: 0.8 });
      setFocusNavVisible(true);
      if (input.getMode() === "ui" && !menuNav.isFocusInsideActive()) {
        menuNav.focusDefault({ notify: false });
      }
      showToast("Controller connected", 1400);
    },
    onKeyboardNav: () => {
      setFocusNavVisible(true);
    },
    isFocusInMenu: () => menuNav.isFocusInsideActive(),
    onUiMove: (dir) => {
      audio.unlock();
      setFocusNavVisible(true);
      menuNav.move(dir);
    },
    onUiConfirm: () => {
      audio.unlock();
      menuNav.activate();
    },
    onUiStart: () => {
      audio.unlock();
      if (state === "paused") closePause();
      else menuNav.activate();
    },
    onUiCancel: () => {
      audio.unlock();
      if (state === "paused") {
        closePause();
      } else if (state === "level-complete") {
        audio.play("ui-pause-close", { bus: "ui", volume: 0.75 });
        goToStartScreen();
      }
    },
    onUiShoulderPrev: () => cycleCityFromShoulder(-1),
    onUiShoulderNext: () => cycleCityFromShoulder(1),
  });
  appEl.dataset.inputMode = input.getInputSource();
  gestureOverlay?.setInputMode(input.getInputSource());

  const pauseActions = pauseDialog?.querySelector(".skate-dialog-actions");
  if (pauseActions && !pauseActions.querySelector('[data-pause-action="toggle-sound"]')) {
    const soundBtn = document.createElement("button");
    soundBtn.type = "button";
    soundBtn.className = "skate-pill";
    soundBtn.dataset.pauseAction = "toggle-sound";
    soundBtn.setAttribute("aria-pressed", String(!audio.isMuted()));
    soundBtn.textContent = audio.isMuted() ? "Sound: Off" : "Sound: On";
    const menuBtn = pauseActions.querySelector('[data-pause-action="menu"]');
    pauseActions.insertBefore(soundBtn, menuBtn || null);
  }
  if (pauseActions && !pauseActions.querySelector('[data-pause-action="toggle-assist"]')) {
    const assistBtn = document.createElement("button");
    assistBtn.type = "button";
    assistBtn.className = "skate-pill";
    assistBtn.dataset.pauseAction = "toggle-assist";
    assistBtn.setAttribute("aria-pressed", "false");
    assistBtn.textContent = "Tricks: Draw";
    const menuBtn = pauseActions.querySelector('[data-pause-action="menu"]');
    pauseActions.insertBefore(assistBtn, menuBtn || null);
  }

  let pressedPauseBackdrop = false;
  const onPauseBackdropDown = (e) => {
    pressedPauseBackdrop = e.target === pauseDialog;
  };
  pauseDialog?.addEventListener("pointerdown", onPauseBackdropDown);
  pauseDialog?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pause-action]");
    if (!btn) {
      if (e.target === pauseDialog && pressedPauseBackdrop) closePause();
      pressedPauseBackdrop = false;
      return;
    }
    pressedPauseBackdrop = false;
    const action = btn.dataset.pauseAction;
    if (action === "resume") {
      closePause();
    } else if (action === "restart") {
      audio.setPaused(false);
      audio.play("ui-confirm", { bus: "ui", volume: 0.85 });
      startLevelRun(activeLevel);
    } else if (action === "toggle-assist") {
      keyboardAssist = !keyboardAssist;
      audio.play("ui-toggle", { bus: "ui", volume: 0.72 });
      syncPauseButtons();
      syncStartButtons();
    } else if (action === "toggle-sound") {
      audio.unlock();
      audio.setMuted(!audio.isMuted());
      if (!audio.isMuted()) audio.play("ui-toggle", { bus: "ui", volume: 0.75 });
      syncPauseButtons();
      syncStartButtons();
    } else if (action === "menu") {
      audio.setPaused(false);
      audio.play("ui-pause-close", { bus: "ui", volume: 0.75 });
      goToStartScreen();
    }
  });

  const buildHudDOM = () => {
    if (!hudEl) return;
    const wordHtml = (activeLevel.word || "")
      .split("")
      .map((ch) => `<span class="skate-word-slot">${ch}</span>`)
      .join("");
    hudEl.innerHTML = `
      <div class="skate-hud-progress"><div class="skate-hud-progress-fill"></div></div>
      <div class="skate-hud-bar">
        <div class="skate-hud-score-col">
          <div class="skate-hud-score">0</div>
        </div>
        <div class="skate-hud-word" aria-label="Word letters ${activeLevel.word}">${wordHtml}</div>
        <div class="skate-hud-right">
          <span class="skate-hud-badge" data-hud-combo hidden>×1</span>
          <button type="button" class="skate-pill skate-pill--icon" data-hud-pause aria-label="Pause game">II</button>
        </div>
      </div>
    `;
    hudScoreEl = hudEl.querySelector(".skate-hud-score");
    hudComboEl = hudEl.querySelector("[data-hud-combo]");
    hudProgressFill = hudEl.querySelector(".skate-hud-progress-fill");
    hudWordSlots = Array.from(hudEl.querySelectorAll(".skate-word-slot"));
    hudEl.querySelector("[data-hud-pause]")?.addEventListener("click", openPause);
  };

  const syncStartButtons = () => {
    const assistBtn = startEl?.querySelector("[data-start-assist]");
    if (assistBtn) {
      assistBtn.setAttribute("aria-pressed", String(keyboardAssist));
      assistBtn.textContent = keyboardAssist ? "Tap tricks" : "Draw tricks";
    }
    const soundBtn = startEl?.querySelector("[data-start-sound]");
    if (soundBtn) {
      const on = !audio.isMuted();
      soundBtn.setAttribute("aria-pressed", String(on));
      soundBtn.textContent = on ? "Sound" : "Muted";
    }
  };

  const syncSkinChips = (busyId = null) => {
    if (!startEl) return;
    for (const chip of startEl.querySelectorAll(".skate-skin-chip[data-skin]")) {
      const id = chip.dataset.skin;
      chip.setAttribute("aria-pressed", String(id === activeSkinId));
      if (id === busyId) chip.setAttribute("aria-busy", "true");
      else chip.removeAttribute("aria-busy");
    }
    uiCanvas.markDirty();
  };

  const handleSkinSelect = async (skinId) => {
    if (!skater || skinId === activeSkinId) return;
    const def = SKINS.find((s) => s.id === skinId);
    if (!def) return;
    syncSkinChips(skinId);
    try {
      const res = await loader.loadManifest([
        { key: "skin", label: `${def.label} skin`, url: def.glbUrl, weight: 1, kind: "gltf" },
      ]);
      if (disposed) return;
      skater.setSkin(def.id, res.skin);
      activeSkinId = def.id;
      saveSkinId(def.id);
      audio.play("ui-select", { bus: "ui", volume: 0.75 });
    } catch (err) {
      console.error("Failed to switch skin:", err);
      showToast("Couldn't load skin", 1400);
    } finally {
      syncSkinChips(null);
    }
  };

  const flashCarouselArrow = (delta) => {
    if (!startEl || !delta) return;
    const prevBtn = startEl.querySelector("[data-carousel-prev]");
    const nextBtn = startEl.querySelector("[data-carousel-next]");
    prevBtn?.classList.remove("is-pressed");
    nextBtn?.classList.remove("is-pressed");
    const target = delta < 0 ? prevBtn : nextBtn;
    if (!target) return;
    // Force reflow so rapid presses replay cleanly
    void target.offsetWidth;
    target.classList.add("is-pressed");
    if (arrowFlashTimer) window.clearTimeout(arrowFlashTimer);
    arrowFlashTimer = window.setTimeout(() => {
      prevBtn?.classList.remove("is-pressed");
      nextBtn?.classList.remove("is-pressed");
      arrowFlashTimer = 0;
    }, 170);
  };

  const syncCityButtons = ({ dir = 0, announce = false } = {}) => {
    if (!startEl) return;
    const activeIdx = Math.max(
      0,
      LEVELS.findIndex((l) => l.id === activeLevel.id)
    );
    for (const btn of startEl.querySelectorAll("[data-start-city]")) {
      const isActive = btn.dataset.startCity === activeLevel.id;
      btn.setAttribute("aria-checked", String(isActive));
      btn.tabIndex = isActive ? 0 : -1;
      btn.hidden = !isActive;
      if (isActive && dir !== 0) {
        btn.dataset.slideDir = dir > 0 ? "next" : "prev";
      } else if (!isActive) {
        delete btn.dataset.slideDir;
      }
      const pips = btn.querySelectorAll(".thps-city-pip");
      pips.forEach((pip, i) => {
        pip.classList.toggle("is-active", i === activeIdx);
      });
    }
    const cityShort = activeLevel.name.split(",")[0];
    const playBtn = startEl.querySelector("[data-start-play]");
    if (playBtn) {
      playBtn.setAttribute("aria-label", `Drop in — ${cityShort}`);
    }
    if (announce) {
      const statusEl = startEl.querySelector("[data-city-status]");
      if (statusEl) {
        statusEl.textContent = `${cityShort}, ${activeIdx + 1} of ${LEVELS.length}`;
      }
    }
    uiCanvas.markDirty();
  };

  const handleCitySelect = (cityId, { dir = 0, announce = false } = {}) => {
    const next = LEVEL_BY_ID[cityId];
    if (!next || next.id === activeLevel.id) return;
    activeLevel = next;
    if (track) {
      disposeActiveLevel();
      skater?.reset({ trackPreview: true, victory: false, groundY: 0 });
    }
    syncCityButtons({ dir, announce });
    audio.play("ui-select", { bus: "ui", volume: 0.75 });
    audio.setCityAmbience(activeLevel.id);
    loadAndMountHeroScene(activeLevel);
  };

  const stepCityCarousel = (
    delta,
    { focusRadio = false, showFocusRing = false } = {}
  ) => {
    const idx = LEVELS.findIndex((l) => l.id === activeLevel.id);
    const nextIdx = (idx + delta + LEVELS.length) % LEVELS.length;
    const nextLevel = LEVELS[nextIdx];
    flashCarouselArrow(delta);
    handleCitySelect(nextLevel.id, { dir: delta, announce: true });
    if (focusRadio) {
      if (showFocusRing) setFocusNavVisible(true);
      const nextBtn = startEl?.querySelector(
        `[data-start-city="${nextLevel.id}"]`
      );
      nextBtn?.focus({ preventScroll: true });
    }
  };

  const buildStartScreenDOM = () => {
    if (!startEl) return;
    const activeIdx = Math.max(
      0,
      LEVELS.findIndex((l) => l.id === activeLevel.id)
    );
    const cityCardsHtml = LEVELS.map((lvl) => {
      const isActive = lvl.id === activeLevel.id;
      const cityShort = lvl.name.split(",")[0];
      const imgSrc = cityImages[lvl.id] || "";
      const pipsHtml = LEVELS.map(
        (_, i) =>
          `<span class="thps-city-pip${i === activeIdx ? " is-active" : ""}"></span>`
      ).join("");
      return `
        <button
          type="button"
          role="radio"
          class="thps-city-card"
          data-start-city="${lvl.id}"
          aria-checked="${isActive}"
          tabindex="${isActive ? 0 : -1}"
          ${isActive ? "" : "hidden"}
        >
          ${imgSrc ? `<img class="thps-city-card-img" src="${imgSrc}" alt="" draggable="false" />` : ""}
          <span class="thps-city-card-scanlines" aria-hidden="true"></span>
          <span class="thps-city-card-scrim" aria-hidden="true"></span>
          <span class="thps-city-card-name">${cityShort}</span>
          <span class="thps-city-pips" aria-hidden="true">${pipsHtml}</span>
        </button>
      `;
    }).join("");

    const activeShort = activeLevel.name.split(",")[0];
    startEl.innerHTML = `
      <div class="skate-start-top">
        <h1 class="skate-start-title"><span class="thps-wordmark">SKATE</span></h1>
        <div class="skate-start-controls">
          <button type="button" class="skate-pill skate-pill--compact" data-start-sound aria-pressed="${!audio.isMuted()}">${audio.isMuted() ? "Muted" : "Sound"}</button>
        </div>
      </div>
      <div class="skate-start-bottom">
        <div class="thps-city-carousel">
          <button type="button" class="thps-carousel-arrow thps-carousel-arrow--prev" data-carousel-prev tabindex="-1" aria-label="Previous city">
            <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
              <defs>
                <linearGradient id="thps-arrow-grad-l" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#ff8c33" />
                  <stop offset="52%" stop-color="#f04a1d" />
                  <stop offset="100%" stop-color="#a82406" />
                </linearGradient>
              </defs>
              <path d="M7 32 L53 6 L42 32 L53 58 Z" fill="url(#thps-arrow-grad-l)" stroke="#05070b" stroke-width="5" stroke-linejoin="round" />
              <path d="M13 32 L47 13 L39 32 Z" fill="#ffd8a8" opacity="0.45" />
            </svg>
          </button>
          <div class="thps-carousel-frame">
            <div class="thps-city-radiogroup" role="radiogroup" aria-label="Choose city" data-city-carousel>
              ${cityCardsHtml}
            </div>
          </div>
          <button type="button" class="thps-carousel-arrow thps-carousel-arrow--next" data-carousel-next tabindex="-1" aria-label="Next city">
            <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
              <defs>
                <linearGradient id="thps-arrow-grad-r" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#ff8c33" />
                  <stop offset="52%" stop-color="#f04a1d" />
                  <stop offset="100%" stop-color="#a82406" />
                </linearGradient>
              </defs>
              <path d="M57 32 L11 6 L22 32 L11 58 Z" fill="url(#thps-arrow-grad-r)" stroke="#05070b" stroke-width="5" stroke-linejoin="round" />
              <path d="M51 32 L17 13 L25 32 Z" fill="#ffd8a8" opacity="0.45" />
            </svg>
          </button>
          <p class="visually-hidden" role="status" aria-live="polite" data-city-status></p>
        </div>
        <div class="skate-skin-row" role="group" aria-label="Character skin">
          <button type="button" class="skate-skin-chip" data-skin="winter" aria-pressed="${activeSkinId === "winter"}">
            <span class="skate-skin-thumb">${winterThumb ? `<img src="${winterThumb}" alt="" role="presentation" />` : ""}</span>
            <span>Winter</span>
          </button>
          <button type="button" class="skate-skin-chip" data-skin="summer" aria-pressed="${activeSkinId === "summer"}">
            <span class="skate-skin-thumb">${summerThumb ? `<img src="${summerThumb}" alt="" role="presentation" />` : ""}</span>
            <span>Summer</span>
          </button>
        </div>
        <button type="button" class="thps-drop-in-btn" data-start-play aria-label="Drop in — ${activeShort}">
          <span class="thps-drop-in-text">Drop in</span>
        </button>
      </div>
    `;

    startEl.querySelector("[data-start-play]")?.addEventListener("click", () => {
      audio.unlock();
      audio.play("ui-confirm", { bus: "ui", volume: 0.85 });
      startLevelRun(activeLevel);
    });
    startEl.querySelector("[data-start-sound]")?.addEventListener("click", () => {
      audio.unlock();
      audio.setMuted(!audio.isMuted());
      if (!audio.isMuted()) audio.play("ui-toggle", { bus: "ui", volume: 0.75 });
      syncStartButtons();
      syncPauseButtons();
    });
    startEl.querySelector("[data-carousel-prev]")?.addEventListener("click", () => {
      audio.unlock();
      stepCityCarousel(-1);
    });
    startEl.querySelector("[data-carousel-next]")?.addEventListener("click", () => {
      audio.unlock();
      stepCityCarousel(1);
    });

    const radioGroup = startEl.querySelector("[data-city-carousel]");
    let swipeStart = null;
    radioGroup?.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      swipeStart = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    radioGroup?.addEventListener("pointerup", (e) => {
      if (!swipeStart || swipeStart.id !== e.pointerId) return;
      const dx = e.clientX - swipeStart.x;
      const dy = e.clientY - swipeStart.y;
      swipeStart = null;
      if (Math.abs(dx) >= 36 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        audio.unlock();
        stepCityCarousel(dx < 0 ? 1 : -1);
      }
    });
    radioGroup?.addEventListener("pointercancel", () => {
      swipeStart = null;
    });
    radioGroup?.addEventListener("keydown", (e) => {
      if (e.code === "Home" || e.code === "End") {
        e.preventDefault();
        audio.unlock();
        const targetIdx = e.code === "Home" ? 0 : LEVELS.length - 1;
        const currIdx = LEVELS.findIndex((l) => l.id === activeLevel.id);
        if (targetIdx !== currIdx) {
          const dir = targetIdx > currIdx ? 1 : -1;
          flashCarouselArrow(dir);
          handleCitySelect(LEVELS[targetIdx].id, { dir, announce: true });
        }
        setFocusNavVisible(true);
        startEl
          .querySelector(`[data-start-city="${activeLevel.id}"]`)
          ?.focus({ preventScroll: true });
      }
    });

    for (const btn of startEl.querySelectorAll("[data-start-city]")) {
      btn.addEventListener("click", () => {
        audio.unlock();
        handleCitySelect(btn.dataset.startCity, { announce: true });
      });
    }
    for (const chip of startEl.querySelectorAll(".skate-skin-chip[data-skin]")) {
      chip.addEventListener("click", () => handleSkinSelect(chip.dataset.skin));
    }
    syncStartButtons();
    syncCityButtons();
    uiCanvas.markDirty();
  };

  const showCompleteScreen = () => {
    if (!completeEl) return;
    const c = collectibles?.getCounts() || {
      pickupsCollected: 0,
      pickupsTotal: 0,
      lettersCollected: 0,
      lettersTotal: activeLevel.word.length,
    };
    const currIdx = LEVELS.findIndex((l) => l.id === activeLevel.id);
    const nextLevel = LEVELS[(currIdx + 1) % LEVELS.length];
    completeEl.innerHTML = `
      <div class="skate-complete-card">
        <h1 class="skate-complete-title">${activeLevel.name}</h1>
        <dl class="skate-complete-stats">
          <dt>Score</dt><dd>${Math.floor(score).toLocaleString("en-US")}</dd>
          <dt>${activeLevel.pickupLabel}</dt><dd>${c.pickupsCollected} / ${c.pickupsTotal}</dd>
          <dt>${activeLevel.word}</dt><dd>${c.lettersCollected} / ${c.lettersTotal}${wordBonusEarned ? " ★" : ""}</dd>
          <dt>Tricks landed</dt><dd>${tricksLanded}</dd>
          <dt>Max combo</dt><dd>×${maxCombo}</dd>
          <dt>Stumbles</dt><dd>${stumbles}</dd>
        </dl>
        <div class="skate-complete-actions">
          <button type="button" class="skate-pill skate-pill--solid skate-pill--wide" data-complete-next>Next city: ${nextLevel.name.split(",")[0]} →</button>
          <button type="button" class="skate-pill skate-pill--wide" data-complete-replay>Replay</button>
          <button type="button" class="skate-pill skate-pill--wide" data-complete-menu>Back to menu</button>
        </div>
      </div>
    `;
    completeEl.querySelector("[data-complete-next]")?.addEventListener("click", () => {
      audio.unlock();
      audio.play("ui-confirm", { bus: "ui", volume: 0.85 });
      startLevelRun(nextLevel);
    });
    completeEl.querySelector("[data-complete-replay]")?.addEventListener("click", () => {
      audio.unlock();
      audio.play("ui-confirm", { bus: "ui", volume: 0.85 });
      startLevelRun(activeLevel);
    });
    completeEl.querySelector("[data-complete-menu]")?.addEventListener("click", () => {
      audio.unlock();
      audio.play("ui-pause-close", { bus: "ui", volume: 0.75 });
      goToStartScreen();
    });
    audio.play("run-finish", { bus: "ui", volume: 0.92 });
    setState("level-complete");
    input.setMode("ui");
    if (input.getInputSource() !== "touch") {
      menuNav.focusDefault({ notify: false });
    }
    uiCanvas.markDirty();
  };

  const beginCountdown = () => {
    track?.reset();
    collectibles?.reset();
    grindBag.reset();
    snapChaseCamera();
    skater?.startIntro({
      groundY: track ? track.getGroundHeight(11.5) : 0,
    });
    primeNextGrind();
    score = 0;
    distance = 0;
    combo = 1;
    maxCombo = 1;
    kickersHit = 0;
    tricksLanded = 0;
    stumbles = 0;
    wordBonusEarned = false;
    countdownStep = 3;
    countdownTimer = 0.55;
    syncWordSlots(0);
    syncHud();
    if (countdownEl) {
      countdownEl.textContent = "3";
      countdownEl.hidden = false;
    }
    audio.play("run-count-tick", { bus: "ui", volume: 0.8 });
    setState("level-intro");
    input.setMode("ui");
    uiCanvas.markDirty();
  };

  const startLevelRun = async (levelDef) => {
    cancelKickerSlowMo(true);
    grindCtx = null;
    resetGrindCamera();
    hideGrindUi();
    if (loader.hasCached(levelDef.landmarksUrl)) {
      mountLevel(levelDef, loader.getCached(levelDef.landmarksUrl));
      beginCountdown();
      return;
    }

    setState("level-loading");
    input.setMode("ui");
    loadingScreen.show(levelDef.loadingTitle || `Loading ${levelDef.name}…`);
    try {
      const res = await loader.loadManifest(
        [{ key: "landmarks", label: `${levelDef.name} landmarks`, url: levelDef.landmarksUrl, weight: 1, kind: "gltf" }],
        (progress) => loadingScreen.update(progress)
      );
      if (disposed) return;
      mountLevel(levelDef, res.landmarks);
      loadingScreen.hide();
      beginCountdown();
    } catch (err) {
      if (disposed) return;
      console.error("Failed to load level:", err);
      loadingScreen.showError(err?.message || `Couldn't load ${levelDef.name}.`, () => startLevelRun(levelDef));
      if (input.getInputSource() !== "touch") {
        menuNav.focusDefault({ notify: false });
      }
    }
  };

  const goToStartScreen = () => {
    cancelKickerSlowMo(true);
    grindCtx = null;
    resetGrindCamera();
    hideGrindUi();
    snapChaseCamera();
    disposeActiveLevel();
    skater?.reset({
      trackPreview: true,
      victory: false,
      groundY: 0,
    });
    score = 0;
    distance = 0;
    combo = 1;
    maxCombo = 1;
    kickersHit = 0;
    tricksLanded = 0;
    stumbles = 0;
    wordBonusEarned = false;
    countdownStep = 0;
    setState("start-screen");
    input.setMode("ui");
    syncSkinChips(null);
    syncCityButtons();
    if (input.getInputSource() !== "touch") {
      menuNav.focusDefault({ notify: false });
    }
    audio.setPaused(false);
    audio.setCityAmbience(activeLevel.id);
    loadAndMountHeroScene(activeLevel);
  };

  const handleCollisions = () => {
    if (!skater || !track) return;
    const s = skater.getState();
    const sBox = skater.getAABB();

    // Active rail lock-on (jump onto rail) or head-on rail hint (grounded bump)
    if (!grindCtx && (s.grindCooldown ?? 0) <= 0) {
      for (const rail of track.getActiveRails()) {
        if (s.z > rail.startZ + 0.6 || s.z < rail.endZ + 1.5) continue;
        const gY = track.getGroundHeight(s.z);
        const railTop = gY + (rail.height || 0.74);
        if (
          !s.grounded &&
          Math.abs(s.x - rail.x) <= 0.85 &&
          s.y >= railTop - 0.35 &&
          s.y <= railTop + 1.45 &&
          s.vy <= 2.5
        ) {
          startRailGrind(rail);
          return;
        }
        if (
          s.grounded &&
          Math.abs(s.x - rail.x) < 0.5 &&
          Math.abs(s.z - rail.startZ) < 1.1 &&
          !rail.bumped
        ) {
          if (skater.triggerStumble(false)) {
            rail.bumped = true;
            stumbles += 1;
            combo = 1;
            audio.play("collide-stumble", { bus: "world", volume: 0.78 });
            showToast("JUMP TO GRIND!", 950);
            return;
          }
        }
      }
    }

    if (!kickerCtx && !grindCtx) {
      for (const kicker of track.getActiveKickers()) {
        if (kicker.triggered) continue;
        const lead = kicker.triggerLead || 7.5;
        if (
          s.laneIndex === kicker.lane &&
          s.grounded &&
          s.z <= kicker.worldZ + lead &&
          s.z >= kicker.worldZ + 0.4
        ) {
          kicker.triggered = true;
          beginStage1Ollie(kicker);
          break;
        }
      }
    }

    for (const obs of track.getActiveObstacles()) {
      if (obs.hit) continue;
      const gY = track.getGroundHeight(obs.worldZ);
      const oBox = track.getColliderBounds(obs, obs.worldZ, gY);
      if (!oBox) continue;
      if (!aabbIntersects(sBox, oBox)) continue;

      const xOverlap = Math.min(sBox.maxX, oBox.maxX) - Math.max(sBox.minX, oBox.minX);
      const isSideClip = xOverlap < 0.34 && s.laneIndex !== s.prevLaneIndex;
      if (skater.triggerStumble(isSideClip)) {
        if (kickerCtx) cancelKickerSlowMo(true);
        else resetTrickCamera();
        obs.hit = true;
        stumbles += 1;
        combo = 1;
        audio.play(isSideClip ? "collide-side-clip" : "collide-stumble", {
          bus: "world",
          volume: isSideClip ? 0.82 : 0.9,
        });
        navigator.vibrate?.([28, 35, 20]);
        showToast(isSideClip ? "SIDE CLIP" : "STUMBLE!", 850);
      }
    }
  };

  let latestGpSnapshot = input.getGamepadSnapshot();

  const loop = createGameLoop({
    onFrameInput: ({ rawDt }) => {
      latestGpSnapshot = input.pollGamepad(rawDt);
      if (
        state === "running" &&
        kickerCtx &&
        (kickerCtx.stage === 1 || kickerCtx.stage === 2)
      ) {
        gestureRecognizer?.pollGamepad(latestGpSnapshot, rawDt);
      }
    },
    onFixedUpdate: ({ simDt, realDt, elapsed }) => {
      if (!skater || state === "paused") return;

      if (state === "level-intro") {
        countdownTimer -= realDt;
        if (countdownTimer <= 0) {
          countdownStep -= 1;
          if (countdownStep > 0) {
            if (countdownEl) countdownEl.textContent = String(countdownStep);
            audio.play("run-count-tick", { bus: "ui", volume: 0.8 });
            countdownTimer = 0.55;
            uiCanvas.markDirty();
          } else {
            if (countdownEl) countdownEl.textContent = "GO!";
            audio.play("run-count-go", { bus: "ui", volume: 0.9 });
            skater?.finishIntroAndPush(2);
            setState("running");
            input.setMode("gameplay");
            window.setTimeout(() => {
              if (countdownEl) countdownEl.hidden = true;
              uiCanvas.markDirty();
            }, 320);
          }
        }
        const introZ = skater.getState().z;
        skater.update({
          simDt: realDt,
          realDt,
          groundY: track ? track.getGroundHeight(introZ) : 0,
          trackLength: track?.trackLength || activeLevel.trackLength,
          running: false,
          intro: true,
        });
        track?.update(skater.getState().z, 0, elapsed);
        const introState = skater.getState();
        audio.updateRoll({
          active: introState.boardOnGround,
          grounded: introState.boardOnGround,
          speed: introState.speed,
          surface: activeLevel.id === "umea" ? "cobble" : "asphalt",
        });
        return;
      }

      if (state === "running" && track) {
        const sBefore = skater.getState();
        const groundY = track.getGroundHeight(sBefore.z);
        const groundSlope = track.getGroundHeight(sBefore.z - 4.0) - groundY;
        skater.update({
          simDt,
          realDt,
          groundY,
          groundSlope,
          trackLength: track.trackLength,
          running: true,
        });

        const s = skater.getState();
        distance = Math.min(track.trackLength, Math.max(0, -s.z));
        score += s.speed * simDt * 1.4;

        if (grindCtx) {
          const steer = Math.max(-1, Math.min(1, input.getBalanceInput() + sliderBalanceInput));
          const res = stepGrindBalance(grindCtx.balState, steer, simDt);
          skater.setGrindBalance(res.balance);
          const tickRate = grindCtx.trick?.tickRate || 180;
          const tickPts = tickRate * simDt * combo;
          grindCtx.points += tickPts;
          score += tickPts;
          audio.updateGrind({
            active: true,
            speed: s.speed,
            isSlide: Boolean(grindCtx.trick?.isSlide),
          });
          syncGrindUi(
            res.balance,
            res.danger,
            grindCtx.points,
            grindCtx.trick?.shortLabel || "GRIND"
          );
          if (res.bailed) {
            endRailGrind("bail");
          } else if (s.z <= grindCtx.rail.endZ + 0.35) {
            endRailGrind("complete");
          }
        } else {
          audio.updateGrind({ active: false, speed: 0, isSlide: false });
          // Pre-prime the next bag-of-marbles rail trick before the skater reaches an upcoming rail
          let bestApproachBlend = 0;
          if ((s.grindCooldown ?? 0) <= 0 && !kickerCtx) {
            for (const rail of track.getActiveRails()) {
              if (s.z <= rail.startZ + 18 && s.z >= rail.endZ + 1.5) {
                primeNextGrind();
                if (
                  !s.grounded &&
                  !s.isKickerAir &&
                  Math.abs(s.x - rail.x) <= 1.15 &&
                  s.z <= rail.startZ + 7.5
                ) {
                  const gY = track.getGroundHeight(s.z);
                  const railTop = gY + (rail.height || 0.74);
                  const distZ = Math.max(0, s.z - rail.startZ);
                  const zFactor = Math.max(0, Math.min(1, 1 - distZ / 7.0));
                  const hDist = Math.abs(s.y - railTop);
                  const hFactor = Math.max(0, Math.min(1, 1 - hDist / 1.8));
                  const blend = zFactor * 0.55 + hFactor * 0.45;
                  if (blend > bestApproachBlend) bestApproachBlend = blend;
                }
              }
            }
          }
          skater.setGrindApproach(bestApproachBlend);
        }

        if (kickerCtx) {
          if (kickerCtx.stage === 1 || kickerCtx.stage === 2) {
            kickerCtx.remainingRealSec -= realDt;
            if (kickerCtx.remainingRealSec <= 0) {
              if (kickerCtx.stage === 1) resolveStage1Miss(kickerCtx);
              else resolveStage2Miss();
            }
          } else if (kickerCtx.awaitingStage2) {
            if (s.grounded) kickerCtx = null;
            else if (s.y >= groundY + 0.72 && s.vy > 0) beginStage2AirTrick(kickerCtx);
          }
        }

        track.update(s.z, simDt, elapsed);
        collectibles?.update({
          simDt,
          realDt,
          elapsed,
          skaterState: s,
          getGroundHeight: track.getGroundHeight,
        });
        handleCollisions();
        audio.updateRoll({
          active: true,
          grounded: s.grounded && !s.grinding,
          speed: s.speed,
          surface: activeLevel.id === "umea" ? "cobble" : "asphalt",
        });
        syncHud();

        if (distance >= track.trackLength) {
          cancelKickerSlowMo(true);
          if (grindCtx) {
            grindCtx = null;
            resetGrindCamera();
            hideGrindUi();
          }
          setState("level-finish");
          input.setMode("ui");
          audio.updateRoll({ active: false, grounded: false, speed: 0 });
          skater.startFinishSequence({ groundY: track.getGroundHeight(s.z) });
        }
        return;
      }

      if (state === "level-finish" && track) {
        const sFinish = skater.getState();
        skater.update({
          simDt: realDt,
          realDt,
          groundY: track.getGroundHeight(sFinish.z),
          trackLength: track.trackLength,
          running: false,
          finish: true,
        });
        track.update(skater.getState().z, 0, elapsed);
        return;
      }

      if (state === "level-complete" && track) {
        track.update(skater.getState().z, 0, elapsed);
      }

      audio.updateRoll({ active: false, grounded: false, speed: 0 });
      skater.update({
        simDt: realDt * 0.75,
        realDt,
        groundY: track ? track.getGroundHeight(skater.getState().z) : 0,
        trackLength: track?.trackLength || activeLevel.trackLength,
        running: false,
      });
    },
    onRender: ({ realDt, elapsed }) => {
      const cam = gameRenderer.camera;
      const reducedMotion = prefersReducedMotion();

      if (skater) {
        const s = skater.getState();
        if (state === "start-screen" || state === "boot-loading" || state === "level-loading") {
          heroScene?.update?.(elapsed, cam);
          const orbit = Math.sin(elapsed * 0.45) * 0.42;
          if (Math.abs(cam.fov - 52) > 0.05) {
            cam.fov = 52;
            cam.updateProjectionMatrix();
          }
          cam.position.set(s.x + orbit, s.y + 1.32, s.z + 3.45);
          cam.lookAt(s.x, s.y + 0.62, s.z - 0.5);
        } else if (state === "level-complete") {
          const orbit = Math.sin(elapsed * 0.55) * 0.85;
          if (Math.abs(cam.fov - 48) > 0.05) {
            cam.fov = 48;
            cam.updateProjectionMatrix();
          }
          cam.position.set(s.x + orbit, s.y + 1.65, s.z + 4.35);
          cam.lookAt(s.x, s.y + 0.98, s.z);
        } else {
          const inFinish = state === "level-finish";
          const inSlowMo =
            !inFinish && Boolean(kickerCtx && (kickerCtx.stage === 1 || kickerCtx.stage === 2));
          if (!inSlowMo && trickCam.mode !== "none") {
            if (state !== "running") {
              resetTrickCamera();
            } else {
              trickCam.holdTimer -= realDt;
              if (trickCam.holdTimer <= 0) {
                resetTrickCamera();
              } else if (s.grounded && !s.activeTrick && !kickerCtx?.awaitingStage2) {
                if (trickCam.landLinger < 0) {
                  trickCam.landLinger = 0.14;
                } else {
                  trickCam.landLinger -= realDt;
                  if (trickCam.landLinger <= 0) resetTrickCamera();
                }
              }
            }
          }
          if (inSlowMo || trickCam.mode !== "none") {
            trickCam.elapsed += realDt;
          }

          if (state !== "running") {
            resetGrindCamera();
          } else if (grindCtx) {
            grindCam.elapsed += realDt;
          } else if (grindCam.linger > 0) {
            grindCam.elapsed += realDt;
            grindCam.linger = Math.max(0, grindCam.linger - realDt);
            if (grindCam.linger <= 0) grindCam.profile = null;
          }

          const groundY = track ? track.getGroundHeight(s.z) : 0;
          const isStage2 = !inFinish && (kickerCtx?.stage === 2 || trickCam.mode === "stage2-showcase");
          const isStage1 = !inFinish && (kickerCtx?.stage === 1 || trickCam.mode === "stage1-pop");
          const isGrindCam =
            !inFinish && !isStage1 && !isStage2 && Boolean(grindCtx || grindCam.linger > 0) && Boolean(grindCam.profile);

          let tOffX;
          let tOffY;
          let tOffZ;
          let tLookX;
          let tLookY;
          let tLookZ;
          let tFov;
          let tRoll;
          let damp;

          if (inFinish) {
            tOffX = 0.25;
            tOffY = 1.55;
            tOffZ = 4.1;
            tLookX = 0;
            tLookY = 0.96;
            tLookZ = 0;
            tFov = 48;
            tRoll = 0;
            damp = 4.6;
          } else if (isStage2) {
            const orbit = reducedMotion ? 0 : Math.sin(trickCam.elapsed * 1.7) * 0.32;
            tOffX = trickCam.side * 1.56 + orbit * 0.4;
            tOffY = Math.max(groundY + 0.46 - s.y, -0.12);
            tOffZ = 1.82 - (reducedMotion ? 0 : Math.min(0.3, trickCam.elapsed * 0.18));
            tLookX = 0;
            tLookY = 0.32;
            tLookZ = 0.0;
            tFov = 34;
            tRoll = reducedMotion ? 0 : -trickCam.side * 0.12;
            damp = 10.0;
          } else if (isStage1) {
            const orbit = reducedMotion ? 0 : Math.sin(trickCam.elapsed * 1.4) * 0.22;
            tOffX = trickCam.side * 1.46 + orbit * 0.35;
            tOffY = Math.max(groundY + 0.44 - s.y, 0.62);
            tOffZ = 2.05 - (reducedMotion ? 0 : Math.min(0.26, trickCam.elapsed * 0.16));
            tLookX = 0;
            tLookY = 0.34;
            tLookZ = -0.18;
            tFov = 36;
            tRoll = reducedMotion ? 0 : -trickCam.side * 0.095;
            damp = 9.5;
          } else if (isGrindCam) {
            const p = grindCam.profile;
            const sweepK = reducedMotion ? 0 : 1 - Math.exp(-grindCam.elapsed * 1.25);
            const orbit = reducedMotion ? 0 : Math.sin(grindCam.elapsed * 1.6) * 0.14;
            const balLean = grindCtx ? grindCtx.balState.balance : 0;
            tOffX = grindCam.side * p.sideX + orbit;
            tOffY = Math.max(groundY + 0.38 - s.y, p.offY);
            tOffZ = p.offZ + (p.sweepZ || 0) * sweepK;
            tLookX = 0;
            tLookY = p.lookY;
            tLookZ = p.lookZ;
            tFov = p.fov;
            tRoll = reducedMotion ? 0 : -grindCam.side * p.roll - balLean * 0.045;
            damp = grindCtx ? 12.5 : 5.0;
          } else {
            const aheadY = track ? track.getGroundHeight(s.z - 6.0) : s.y;
            const lookYWorld = Math.max(s.y, aheadY) * 0.55 + Math.min(s.y, aheadY) * 0.45 + 1.05;
            tOffX = -0.38 * s.x;
            tOffY = 3.05;
            tOffZ = 6.4;
            tLookX = -0.55 * s.x;
            tLookY = lookYWorld - s.y;
            tLookZ = -5.2;
            tFov = 52;
            tRoll = 0;
            damp = 6.2;
          }

          if (!camState.initialized) {
            camState.offX = tOffX;
            camState.offY = tOffY;
            camState.offZ = tOffZ;
            camState.lookX = tLookX;
            camState.lookY = tLookY;
            camState.lookZ = tLookZ;
            camState.roll = tRoll;
            camState.initialized = true;
            cam.fov = tFov;
            cam.updateProjectionMatrix();
          } else {
            const k = 1 - Math.exp(-damp * realDt);
            camState.offX += (tOffX - camState.offX) * k;
            camState.offY += (tOffY - camState.offY) * k;
            camState.offZ += (tOffZ - camState.offZ) * k;
            camState.lookX += (tLookX - camState.lookX) * k;
            camState.lookY += (tLookY - camState.lookY) * k;
            camState.lookZ += (tLookZ - camState.lookZ) * k;
            camState.roll += (tRoll - camState.roll) * k;

            const fovRate = tFov < cam.fov ? 9.0 : 6.5;
            if (Math.abs(cam.fov - tFov) > 0.04) {
              cam.fov += (tFov - cam.fov) * (1 - Math.exp(-fovRate * realDt));
              cam.updateProjectionMatrix();
            }
          }

          cam.position.set(s.x + camState.offX, s.y + camState.offY, s.z + camState.offZ);
          cam.lookAt(s.x + camState.lookX, s.y + camState.lookY, s.z + camState.lookZ);
          if (Math.abs(camState.roll) > 1e-4) cam.rotateZ(camState.roll);
        }
      }

      gameRenderer.render();
      uiCanvas.requestPaint();
      gestureOverlay?.update(realDt);
    },
    onVisibilityPause: () => {
      if (state === "running" || state === "level-intro") {
        openPause();
      }
    },
  });

  Object.defineProperty(window, "__skateDebug", {
    configurable: true,
    get: () => {
      const s = skater?.getState() || {};
      const stats = gameRenderer.getStats();
      const c = collectibles?.getCounts() || {};
      return {
        state,
        level: activeLevel.id,
        runSeed: activeRunSeed,
        levelGenStatus: levelGen.getStatus(),
        trickBagRemaining: trickBag.remaining(),
        grindBagRemaining: grindBag.remaining(),
        primedGrind: s.primedGrindTrick ?? grindBag.peek(),
        activeGrindTrick: s.activeGrindTrick ?? null,
        grindPrimeBlend: Number((s.grindPrimeBlend ?? 0).toFixed(2)),
        grindCamActive: Boolean(grindCtx || grindCam.linger > 0),
        skin: activeSkinId,
        ps1Enabled: gameRenderer.isPS1Enabled(),
        rendererBackend: gameRenderer.getBackend?.() || "webgl2",
        uiCanvasBackend: uiCanvas.getStatus?.().backend || "dom",
        htmlInCanvas: uiCanvas.isSupported?.() ?? uiCanvas.supported,
        htmlInCanvasReason: uiCanvas.getStatus?.().reason || "",
        htmlInCanvasStatus: uiCanvas.getStatus?.() || null,
        keyboardAssist,
        z: s.z ?? 0,
        x: s.x ?? 0,
        y: s.y ?? 0,
        lane: s.laneIndex ?? 1,
        speed: s.speed ?? 0,
        anim: s.currentAnim ?? null,
        activeTrick: s.activeTrick ?? null,
        kickerStage: kickerCtx?.stage ?? null,
        trickCamMode: trickCam.mode,
        camFov: Number(gameRenderer.camera.fov.toFixed(1)),
        score: Math.floor(score),
        distance: Math.floor(distance),
        combo,
        pickups: c.pickupsCollected ?? 0,
        pickupsTotal: c.pickupsTotal ?? 0,
        lettersCollected: c.lettersCollected ?? 0,
        lettersTotal: c.lettersTotal ?? 0,
        lettersMask: c.lettersMask ?? 0,
        inputMode: input.getInputSource(),
        gamepadConnected: Boolean(latestGpSnapshot?.connected),
        gamepadId: latestGpSnapshot?.id || "",
        gamepadMapping: latestGpSnapshot?.mapping || "",
        secureContext:
          typeof window !== "undefined" ? Boolean(window.isSecureContext) : true,
        drawCalls: stats.drawCalls,
        triangles: stats.triangles,
      };
    },
  });

  const boot = async () => {
    setState("boot-loading");
    loadingScreen.show("Loading skater & board…");

    const initialSkin = SKINS.find((s) => s.id === activeSkinId) || SKINS[0];
    try {
      const loaded = await loader.loadManifest(
        [
          {
            key: "skin",
            label: `${initialSkin.label} character`,
            url: initialSkin.glbUrl,
            weight: 1.5,
            kind: "gltf",
          },
          ...CORE_ASSETS,
          {
            key: "initialLandmarks",
            label: `${activeLevel.name} scene`,
            url: activeLevel.landmarksUrl,
            weight: 1,
            kind: "gltf",
          },
        ],
        (progress) => loadingScreen.update(progress)
      );

      if (disposed) return;
      collectiblesGltf = loaded.collectibles;

      skater = createSkater({
        scene: gameRenderer.scene,
        heroUniforms: gameRenderer.heroUniforms,
        initialSkinId: initialSkin.id,
        skinGltf: loaded.skin,
        skateboardGltf: loaded.skateboard,
        skateAnimsGltf: loaded.skateAnims,
        onPush: () => audio.play("skate-push", { bus: "world", volume: 0.72 }),
        onCarve: () => audio.play("skate-carve", { bus: "world", volume: 0.58 }),
        onHop: () => audio.play("skate-hop", { bus: "world", volume: 0.82 }),
        onDuck: () => audio.play("skate-duck", { bus: "world", volume: 0.65 }),
        onLand: (hard) =>
          audio.play("skate-land", { bus: "world", volume: hard ? 0.9 : 0.62 }),
        onBoardDrop: () =>
          audio.play("skate-land", { bus: "world", volume: 0.72 }),
        onPowerslide: () =>
          audio.play("skate-powerslide", { bus: "world", volume: 0.9 }),
        onFinishPop: () =>
          audio.play("skate-tail-pop", { bus: "world", volume: 0.85 }),
        onFinishCatch: () =>
          audio.play("skate-board-catch", { bus: "world", volume: 0.82 }),
        onFinishComplete: () => {
          if (state === "level-finish") {
            skater.setVictoryMode(true);
            showCompleteScreen();
          }
        },
      });
      primeNextGrind();

      gameRenderer.setEnvironment(activeLevel.environment);
      audio.setCityAmbience(activeLevel.id);
      mountHeroScene(activeLevel, loaded.initialLandmarks);
      buildStartScreenDOM();
      loadingScreen.hide();
      setState("start-screen");
      levelGen.prewarmAll();
      if (input.getInputSource() !== "touch") {
        menuNav.focusDefault({ notify: false });
      }
    } catch (err) {
      if (disposed) return;
      console.error("Failed to boot /skate:", err);
      loadingScreen.showError(err?.message || "Couldn't load game assets.", boot);
      if (input.getInputSource() !== "touch") {
        menuNav.focusDefault({ notify: false });
      }
    }
  };

  loop.start();
  boot();

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    if (toastTimer) window.clearTimeout(toastTimer);
    cancelKickerSlowMo(true);
    grindCtx = null;
    hideGrindUi();
    balanceSliderEl?.removeEventListener("pointerdown", onSliderDown);
    window.removeEventListener("pointermove", onSliderMove);
    window.removeEventListener("pointerup", onSliderUp);
    window.removeEventListener("pointercancel", onSliderUp);
    window.removeEventListener("pointerdown", onFirstUserGesture);
    window.removeEventListener("pointerdown", onPointerDownFocus);
    window.removeEventListener("keydown", onFirstUserGesture);
    audio.dispose();
    gestureRecognizer?.dispose();
    gestureOverlay?.dispose();
    loop.dispose();
    input.dispose();
    skater?.dispose();
    disposeHeroScene();
    disposeActiveLevel();
    levelGen.dispose();
    loader.dispose();
    uiCanvas.dispose();
    gameRenderer.dispose();
    pauseDialog?.removeEventListener("pointerdown", onPauseBackdropDown);
    delete window.__skateDebug;
  };

  window.addEventListener("pagehide", cleanup, { once: true });
  return { cleanup };
}
