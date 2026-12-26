import { mountPS1Character } from "./ps1-character.js";
import { initAboutMobileDock } from "./about-mobile-dock.js";

const REST_ANIMS = ["Idle", "Waiting", "ArmSwing"];
const WAVE_DURATION_MS = 2400;
const INITIAL_WAVE_DELAY_MS = 550;
const MIN_REST_MS = 5000;
const MAX_REST_MS = 8000;
const CYCLE_DURATIONS_MS = {
  Dashboard: 4000,
  Aha: 3400,
};
const MOBILE_QUERY = "(max-width: 820px)";
const DESKTOP_HERO_FRAMING = {
  cameraTarget: [0, 0.94, 0],
  cameraPosition: [0.14, 1.16, 4.40],
};
const MOBILE_HERO_FRAMING = {
  cameraTarget: [0, 0.92, 0],
  cameraPosition: [0.12, 1.12, 4.15],
};

export async function initAboutCharacter() {
  const stage = document.getElementById("about-character-stage");
  if (!stage) return null;

  const mobileMq = window.matchMedia(MOBILE_QUERY);
  const initialFraming = mobileMq.matches
    ? MOBILE_HERO_FRAMING
    : DESKTOP_HERO_FRAMING;

  let controller = null;
  try {
    controller = await mountPS1Character(stage, {
      glbUrl: "/character/alexis_ps1.glb",
      animationsGlbUrl: "/character/alexis_ps1_animations.glb",
      initialAnimation: "Idle",
      ps1Enabled: true,
      wireframe: false,
      enableZoom: false,
      minVisibleWidth: 1.15,
      cameraTarget: initialFraming.cameraTarget,
      cameraPosition: initialFraming.cameraPosition,
      animationBounds: {
        default: { minX: -0.55, maxX: 0.55 },
        Wave: { minX: -0.74, maxX: 0.55 },
        Dashboard: { minX: -1.18, maxX: 0.42 },
        Whiteboard: { minX: -1.28, maxX: 0.42 },
        Showcase: { minX: -0.58, maxX: 0.62 },
        ShowcaseLeft: { minX: -0.62, maxX: 0.58 },
      },
      onAnimationChange: (name) => {
        stage.dataset.currentAnim = name;
        stage.dispatchEvent(
          new CustomEvent("about-character:anim", {
            detail: { animation: name },
          })
        );
      },
    });
  } catch (err) {
    console.error("Failed to mount PS1 character on /about:", err);
    return null;
  }

  if (!controller) return null;

  let disposed = false;
  let introActive = false;
  let cycleToken = 0;
  let zoneTimer = 0;
  let lastRestAnim = "Idle";
  let currentResolvedKey = null;
  let animationOverrides = null;

  const mapClip = (name) => animationOverrides?.[name] || name;

  const clearZoneTimer = () => {
    if (zoneTimer) {
      window.clearTimeout(zoneTimer);
      zoneTimer = 0;
    }
  };

  const stopZoneCycle = () => {
    introActive = false;
    cycleToken += 1;
    clearZoneTimer();
  };

  const pickRestAnim = () => {
    const loaded = REST_ANIMS.filter((name) => controller.isAnimationLoaded(name));
    if (loaded.length === 0) return "Idle";
    const candidates =
      loaded.length > 1 ? loaded.filter((name) => name !== lastRestAnim) : loaded;
    const choice = candidates[Math.floor(Math.random() * candidates.length)];
    lastRestAnim = choice;
    return choice;
  };

  const scheduleNextWave = () => {
    if (!introActive || disposed) return;
    const restMs = MIN_REST_MS + Math.random() * (MAX_REST_MS - MIN_REST_MS);
    zoneTimer = window.setTimeout(() => {
      if (!introActive || disposed) return;
      runWaveCycle();
    }, restMs);
  };

  const runWaveCycle = () => {
    if (!introActive || disposed) return;
    controller.setAnimation("Wave", 0.28);
    zoneTimer = window.setTimeout(() => {
      if (!introActive || disposed) return;
      const restAnim = pickRestAnim();
      controller.setAnimation(restAnim, 0.34);
      scheduleNextWave();
    }, WAVE_DURATION_MS);
  };

  const startIntroCycle = (withInitialDelay = true) => {
    stopZoneCycle();
    introActive = true;
    controller.setAnimation("Idle", 0.3);
    const delay = withInitialDelay ? INITIAL_WAVE_DELAY_MS : 250;
    zoneTimer = window.setTimeout(() => {
      if (!introActive || disposed) return;
      runWaveCycle();
    }, delay);
  };

  const startAlternatingCycle = (clips) => {
    stopZoneCycle();
    const myToken = cycleToken;
    let idx = 0;

    const step = () => {
      if (disposed || cycleToken !== myToken) return;
      const clipName = clips[idx];
      controller.setAnimation(clipName, 0.32);
      const dwellMs = CYCLE_DURATIONS_MS[clipName] ?? 3800;
      idx = (idx + 1) % clips.length;
      zoneTimer = window.setTimeout(step, dwellMs);
    };

    step();
  };

  const triggers = Array.from(document.querySelectorAll("[data-anim-trigger]"));

  const resolveActiveTrigger = () => {
    if (window.scrollY < 80) {
      return "intro";
    }
    const anchorY = window.innerHeight * 0.38;
    let bestEl = null;
    for (const el of triggers) {
      const rect = el.getBoundingClientRect();
      if (rect.top <= anchorY) {
        bestEl = el;
      } else {
        break;
      }
    }
    if (!bestEl) return "intro";
    return bestEl.getAttribute("data-anim-trigger") || "intro";
  };

  const syncScrollAnimation = (initial = false) => {
    if (disposed) return;
    const anim = resolveActiveTrigger();

    if (anim === "intro") {
      if (currentResolvedKey === "intro") return;
      currentResolvedKey = "intro";
      startIntroCycle(initial);
    } else {
      const clips = anim
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map(mapClip);
      const resolvedKey = clips.join(",");
      if (resolvedKey === currentResolvedKey) return;
      currentResolvedKey = resolvedKey;
      if (clips.length > 1) {
        startAlternatingCycle(clips);
      } else if (clips.length === 1) {
        stopZoneCycle();
        controller.setAnimation(clips[0], 0.32);
      }
    }
  };

  const setAnimationOverrides = (nextOverrides) => {
    animationOverrides = nextOverrides || null;
    syncScrollAnimation(false);
  };

  let rafPending = false;
  const requestSync = () => {
    if (rafPending || disposed) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      syncScrollAnimation(false);
    });
  };

  window.addEventListener("scroll", requestSync, { passive: true });
  window.addEventListener("resize", requestSync, { passive: true });

  const onMobileFramingChange = (e) => {
    if (disposed) return;
    controller.setDefaultFraming(
      e.matches ? MOBILE_HERO_FRAMING : DESKTOP_HERO_FRAMING,
      true
    );
  };
  mobileMq.addEventListener("change", onMobileFramingChange);

  // Pause rendering when scrolled offscreen down at Side Projects (where Dots 3D runs)
  let stageObserver = null;
  let pauseObserverEnabled = true;
  if ("IntersectionObserver" in window) {
    stageObserver = new IntersectionObserver(
      (entries) => {
        if (!pauseObserverEnabled) return;
        const entry = entries[0];
        if (!entry) return;
        controller.setPaused(!entry.isIntersecting);
      },
      { rootMargin: "200px 0px" }
    );
    stageObserver.observe(stage);
  }

  const setPauseObserverEnabled = (enabled) => {
    pauseObserverEnabled = Boolean(enabled);
    if (!pauseObserverEnabled) {
      controller.setPaused(false);
    }
  };

  // Kick off initial state
  syncScrollAnimation(true);

  const cleanupMobileDock = initAboutMobileDock({
    shell: stage.closest(".about-shell"),
    charCol: stage.closest(".about-character-col"),
    charSticky: stage.closest(".about-character-sticky"),
    stage,
    controller,
    setPauseObserverEnabled,
    setAnimationOverrides,
    factsSection: document.getElementById("about_facts_h"),
    sideProjectsSection: document.getElementById("about_side_projects"),
  });

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    cleanupMobileDock();
    stopZoneCycle();
    window.removeEventListener("scroll", requestSync);
    window.removeEventListener("resize", requestSync);
    mobileMq.removeEventListener("change", onMobileFramingChange);
    stageObserver?.disconnect();
    controller.dispose();
  };

  window.addEventListener("pagehide", cleanup, { once: true });

  return {
    controller,
    stage,
    cleanup,
    setPauseObserverEnabled,
    setAnimationOverrides,
  };
}
