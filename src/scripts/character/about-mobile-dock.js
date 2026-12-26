const MOBILE_QUERY = "(max-width: 820px)";
const BOTTOM_NAV_QUERY = "(max-width: 736px)";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const TUCK_PAUSE_DELAY_MS = 320;
const SUBMERGE_OUT_MS = 210;
const EMERGE_DURATION_MS = 330;
const FILLET_DELAY_MS = 90;

const DOCK_FRAMING = {
  cameraTarget: [0, 0.90, 0],
  cameraPosition: [0.56, 1.06, 3.30],
  animationBounds: {
    default: { minX: -0.58, maxX: 0.48 },
    ShowcaseLeft: { minX: -0.78, maxX: 0.56 },
    Dashboard: { minX: -1.10, maxX: 0.46 },
    Whiteboard: { minX: -1.18, maxX: 0.46 },
  },
  minVisibleWidth: 0,
  showShadow: true,
  enableOrbit: false,
};

export function initAboutMobileDock(ctx) {
  const {
    shell,
    charCol,
    charSticky,
    stage,
    controller,
    setPauseObserverEnabled,
    setAnimationOverrides,
    factsSection,
    sideProjectsSection,
    isModalOpen,
  } = ctx || {};

  if (!shell || !charCol || !charSticky || !stage || !controller) {
    const noop = () => {};
    noop.cleanup = noop;
    noop.reapplyFraming = noop;
    return noop;
  }

  let cleaned = false;
  let docked = false;
  let tucked = false;
  let atSideProjects = false;
  let overFacts = false;
  let heroHeight = 0;
  let pauseTimer = 0;
  let emergeTimer = 0;
  let filletTimer = 0;
  let resizeRaf = 0;
  let resizeRaf2 = 0;
  let activeTransition = null;
  let activeToggleTransition = null;
  let vtToken = 0;
  let toggleToken = 0;

  const mobileMq = window.matchMedia(MOBILE_QUERY);
  const bottomNavMq = window.matchMedia(BOTTOM_NAV_QUERY);
  const reducedMotionMq = window.matchMedia(REDUCED_MOTION_QUERY);
  let isMobile = mobileMq.matches;
  let prefersReducedMotion = reducedMotionMq.matches;

  const headerEl = document.querySelector("header.glass");
  const prevHeaderAnchorName = headerEl?.style.anchorName ?? "";
  const prevHeaderVtName = headerEl?.style.viewTransitionName ?? "";

  const prevCharColStyle = charCol.getAttribute("style");
  const prevCharStickyStyle = charSticky.getAttribute("style");
  const prevStageStyle = stage.getAttribute("style");

  const syncNavMergedClass = (merged) => {
    if (!headerEl) return;
    headerEl.classList.toggle(
      "nav-dock-merged",
      Boolean(
        merged &&
          isMobile &&
          bottomNavMq.matches &&
          docked &&
          !atSideProjects &&
          !cleaned
      )
    );
  };

  const syncHeaderAnchor = () => {
    if (!headerEl) return;
    if (bottomNavMq.matches && !cleaned) {
      headerEl.style.anchorName = "--mobile-dock-header";
      headerEl.classList.add("nav-dock-managed");
    } else {
      headerEl.style.anchorName = prevHeaderAnchorName;
      headerEl.classList.remove("nav-dock-managed", "nav-dock-merged");
    }
    syncNavMergedClass(tucked);
  };
  syncHeaderAnchor();

  // Hero bottom sentinel for IntersectionObserver
  const sentinel = document.createElement("div");
  sentinel.className = "about-hero-sentinel";
  sentinel.setAttribute("aria-hidden", "true");
  sentinel.hidden = !isMobile;
  charCol.appendChild(sentinel);

  // Accessible dark-glass tuck / restore button (merges into header.glass when tucked on mobile)
  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "mobile-dock-toggle";
  toggleBtn.setAttribute("aria-label", "Hide character");
  toggleBtn.setAttribute("aria-expanded", "true");
  toggleBtn.setAttribute("aria-hidden", "true");
  toggleBtn.tabIndex = -1;
  toggleBtn.hidden = !isMobile;

  const filletL = document.createElement("span");
  filletL.className = "mobile-dock-fillet";
  filletL.setAttribute("aria-hidden", "true");

  const toggleIcon = document.createElement("span");
  toggleIcon.className = "mobile-dock-toggle-icon";
  toggleIcon.setAttribute("aria-hidden", "true");

  const toggleLabel = document.createElement("span");
  toggleLabel.className = "mobile-dock-toggle-label";
  toggleLabel.textContent = "Show 3D";

  toggleBtn.append(filletL, toggleIcon, toggleLabel);
  shell.appendChild(toggleBtn);

  const clearPauseTimer = () => {
    if (pauseTimer) {
      window.clearTimeout(pauseTimer);
      pauseTimer = 0;
    }
  };

  const clearEmergeTimers = () => {
    if (emergeTimer) {
      window.clearTimeout(emergeTimer);
      emergeTimer = 0;
    }
    if (filletTimer) {
      window.clearTimeout(filletTimer);
      filletTimer = 0;
    }
  };

  const clearResizeRafs = () => {
    if (resizeRaf) {
      window.cancelAnimationFrame(resizeRaf);
      resizeRaf = 0;
    }
    if (resizeRaf2) {
      window.cancelAnimationFrame(resizeRaf2);
      resizeRaf2 = 0;
    }
  };

  const cleanupVtGlobals = () => {
    document.documentElement.classList.remove("dock-vt-active");
    document.documentElement.style.removeProperty("--dock-toggle-vt-dur");
    document.documentElement.style.removeProperty("--dock-toggle-vt-ease");
    charSticky.style.viewTransitionName = "";
    toggleBtn.style.viewTransitionName = "";
    if (headerEl) {
      headerEl.style.viewTransitionName = prevHeaderVtName;
    }
  };

  const cancelToggleAnim = () => {
    toggleToken += 1;
    clearEmergeTimers();
    if (activeToggleTransition) {
      try {
        activeToggleTransition.skipTransition();
      } catch {
        // Ignore already-finished transition errors
      }
      activeToggleTransition = null;
    }
    delete shell.dataset.dockPhase;
    delete shell.dataset.dockFilletHide;
  };

  const scheduleForceResize = () => {
    clearResizeRafs();
    controller.forceResize?.();
    resizeRaf = window.requestAnimationFrame(() => {
      resizeRaf = 0;
      if (cleaned) return;
      controller.forceResize?.();
      resizeRaf2 = window.requestAnimationFrame(() => {
        resizeRaf2 = 0;
        if (cleaned) return;
        controller.forceResize?.();
      });
    });
  };

  const measureHeroHeight = () => {
    if (!isMobile || docked) return;
    const h = Math.round(charCol.getBoundingClientRect().height);
    if (h > 0) {
      heroHeight = h;
      charCol.style.minHeight = `${heroHeight}px`;
    }
  };

  const syncToggleA11y = () => {
    const visible = isMobile && docked && !atSideProjects;
    toggleBtn.setAttribute("aria-hidden", visible ? "false" : "true");
    toggleBtn.tabIndex = visible ? 0 : -1;
    toggleBtn.setAttribute("aria-expanded", tucked ? "false" : "true");
    toggleBtn.setAttribute(
      "aria-label",
      tucked ? "Show character" : "Hide character"
    );
    toggleBtn.setAttribute("title", tucked ? "Show 3D" : "Hide character");
  };

  const syncPauseState = (delayWhenTucking = false) => {
    clearPauseTimer();
    if (!isMobile) {
      setPauseObserverEnabled?.(true);
      return;
    }
    if (!docked) {
      setPauseObserverEnabled?.(true);
      controller.setPaused?.(atSideProjects);
      return;
    }
    setPauseObserverEnabled?.(false);
    if (atSideProjects) {
      controller.setPaused?.(true);
      return;
    }
    if (tucked) {
      if (delayWhenTucking && !prefersReducedMotion) {
        pauseTimer = window.setTimeout(() => {
          pauseTimer = 0;
          if (cleaned || !docked || !tucked || !isMobile) return;
          controller.setPaused?.(true);
        }, TUCK_PAUSE_DELAY_MS);
      } else {
        controller.setPaused?.(true);
      }
      return;
    }
    controller.setPaused?.(false);
  };

  const runCanvasViewTransition = (updateFn) => {
    cancelToggleAnim();
    if (
      prefersReducedMotion ||
      typeof document.startViewTransition !== "function"
    ) {
      updateFn();
      return;
    }

    vtToken += 1;
    const myToken = vtToken;
    if (activeTransition) {
      try {
        activeTransition.skipTransition();
      } catch {
        // Ignore already-finished transition errors
      }
      activeTransition = null;
    }

    document.documentElement.classList.add("dock-vt-active");
    charSticky.style.viewTransitionName = "about-character-canvas";

    let transition = null;
    try {
      transition = document.startViewTransition(() => {
        updateFn();
        controller.forceResize?.();
        controller.renderNow?.();
      });
    } catch {
      cleanupVtGlobals();
      updateFn();
      return;
    }

    activeTransition = transition;
    transition.ready.catch(() => {});
    transition.finished
      .catch(() => {})
      .finally(() => {
        if (myToken !== vtToken) return;
        activeTransition = null;
        cleanupVtGlobals();
      });
  };

  const runToggleVtStep = (myToken, durMs, easing, updateFn) => {
    if (cleaned || myToken !== toggleToken) {
      return Promise.resolve(false);
    }
    document.documentElement.style.setProperty(
      "--dock-toggle-vt-dur",
      `${durMs}ms`
    );
    document.documentElement.style.setProperty(
      "--dock-toggle-vt-ease",
      easing
    );

    let transition = null;
    try {
      transition = document.startViewTransition(() => {
        updateFn();
      });
    } catch {
      updateFn();
      return Promise.resolve(true);
    }

    activeToggleTransition = transition;
    transition.ready.catch(() => {});
    return transition.finished
      .then(() => {
        if (myToken !== toggleToken) return false;
        activeToggleTransition = null;
        return true;
      })
      .catch(() => false);
  };

  const applyMode = (
    nextDocked,
    { force = false, delayTuckPause = false, immediateFraming = false } = {}
  ) => {
    const effectiveDocked = isMobile && nextDocked;
    const changed = effectiveDocked !== docked || force;
    docked = effectiveDocked;

    if (!isMobile) {
      delete shell.dataset.mobileDock;
      delete shell.dataset.dockTucked;
      delete shell.dataset.dockCharHidden;
      delete shell.dataset.dockPhase;
      delete shell.dataset.dockFilletHide;
      delete shell.dataset.dockFilletOpen;
      delete shell.dataset.dockSide;
      delete shell.dataset.dockOverFacts;
      charCol.style.minHeight = "";
      setAnimationOverrides?.(null);
      if (changed) {
        controller.setFramingOverride?.(null, true);
        scheduleForceResize();
      }
      syncToggleA11y();
      syncPauseState(false);
      return;
    }

    if (docked) {
      if (heroHeight > 0) {
        charCol.style.minHeight = `${heroHeight}px`;
      }
      shell.dataset.mobileDock = "dock";
      setAnimationOverrides?.({ Showcase: "ShowcaseLeft" });
    } else {
      delete shell.dataset.mobileDock;
      delete shell.dataset.dockPhase;
      delete shell.dataset.dockFilletHide;
      setAnimationOverrides?.(null);
    }

    if (tucked && docked) {
      shell.dataset.dockTucked = "true";
      shell.dataset.dockCharHidden = "true";
      shell.dataset.dockFilletOpen = "true";
    } else {
      delete shell.dataset.dockTucked;
      delete shell.dataset.dockCharHidden;
      delete shell.dataset.dockFilletOpen;
    }

    if (atSideProjects) {
      shell.dataset.dockSide = "true";
    } else {
      delete shell.dataset.dockSide;
    }

    if (overFacts && docked) {
      shell.dataset.dockOverFacts = "true";
    } else {
      delete shell.dataset.dockOverFacts;
    }

    if (changed) {
      controller.setFramingOverride?.(
        docked ? DOCK_FRAMING : null,
        immediateFraming || prefersReducedMotion
      );
      scheduleForceResize();
    }

    syncNavMergedClass(tucked);
    syncToggleA11y();
    syncPauseState(delayTuckPause);
  };

  const onToggleClick = async () => {
    if (cleaned || !isMobile || !docked || atSideProjects) return;
    const nextTucked = !tucked;

    // Fallback: instant toggle under reduced motion, unsupported API, or tablet band (>736px)
    if (
      prefersReducedMotion ||
      typeof document.startViewTransition !== "function" ||
      !bottomNavMq.matches
    ) {
      cancelToggleAnim();
      tucked = nextTucked;
      if (tucked) {
        shell.dataset.dockTucked = "true";
        shell.dataset.dockCharHidden = "true";
        shell.dataset.dockFilletOpen = "true";
      } else {
        delete shell.dataset.dockTucked;
        delete shell.dataset.dockCharHidden;
        delete shell.dataset.dockFilletOpen;
      }
      syncNavMergedClass(tucked);
      syncToggleA11y();
      syncPauseState(tucked);
      return;
    }

    // Cancel any running hero<->dock or prior toggle transition
    vtToken += 1;
    if (activeTransition) {
      try {
        activeTransition.skipTransition();
      } catch {
        // Ignore already-finished transition errors
      }
      activeTransition = null;
    }
    cancelToggleAnim();
    const myToken = toggleToken;

    if (nextTucked) {
      tucked = true;
      syncToggleA11y();
      delete shell.dataset.dockFilletOpen;

      document.documentElement.classList.add("dock-vt-active");
      toggleBtn.style.viewTransitionName = "mobile-dock-toggle";
      if (headerEl) {
        headerEl.style.viewTransitionName = "mobile-dock-nav";
      }

      // Slide the 3D character away while (-) dives behind header.glass
      shell.dataset.dockCharHidden = "true";

      const phase1Ok = await runToggleVtStep(
        myToken,
        SUBMERGE_OUT_MS,
        "cubic-bezier(0.55, 0.06, 0.68, 0.19)",
        () => {
          shell.dataset.dockPhase = "submerge";
          syncNavMergedClass(false);
        }
      );

      if (!phase1Ok || cleaned || myToken !== toggleToken) {
        if (myToken === toggleToken && !cleaned) {
          delete shell.dataset.dockPhase;
          delete shell.dataset.dockFilletHide;
          shell.dataset.dockTucked = "true";
          shell.dataset.dockFilletOpen = "true";
          syncNavMergedClass(true);
          cleanupVtGlobals();
          syncPauseState(false);
        }
        return;
      }

      // Release header.glass and toggleBtn to live DOM for Phase 2 morphball emergence
      cleanupVtGlobals();
      shell.dataset.dockTucked = "true";
      shell.dataset.dockPhase = "emerge-start";
      delete shell.dataset.dockFilletOpen;

      // Commit the tucked-behind-nav transform before starting the live upward extrusion
      void toggleBtn.offsetWidth;

      shell.dataset.dockPhase = "emerging";
      syncNavMergedClass(true);

      filletTimer = window.setTimeout(() => {
        filletTimer = 0;
        if (cleaned || myToken !== toggleToken || !tucked) return;
        shell.dataset.dockFilletOpen = "true";
      }, FILLET_DELAY_MS);

      emergeTimer = window.setTimeout(() => {
        emergeTimer = 0;
        if (cleaned || myToken !== toggleToken) return;
        delete shell.dataset.dockPhase;
        shell.dataset.dockFilletOpen = "true";
        syncPauseState(false);
      }, EMERGE_DURATION_MS);
    } else {
      // Single fluid upward morphball launch: keep header.glass live so radius animates 0px -> 42px
      tucked = false;
      syncToggleA11y();
      document.documentElement.classList.add("dock-vt-active");
      toggleBtn.style.viewTransitionName = "mobile-dock-toggle";
      if (headerEl) {
        headerEl.style.viewTransitionName = prevHeaderVtName;
      }

      // Hide scoop before the old snapshot so VT morphs strictly from the "Show 3D" nub box
      shell.dataset.dockFilletHide = "true";
      delete shell.dataset.dockFilletOpen;

      delete shell.dataset.dockCharHidden;
      controller.setPaused?.(false);

      await runToggleVtStep(
        myToken,
        340,
        "cubic-bezier(0.22, 1.08, 0.36, 1)",
        () => {
          delete shell.dataset.dockPhase;
          delete shell.dataset.dockTucked;
          syncNavMergedClass(false);
        }
      );

      if (myToken === toggleToken) {
        activeToggleTransition = null;
        delete shell.dataset.dockPhase;
        delete shell.dataset.dockFilletHide;
        syncNavMergedClass(false);
        cleanupVtGlobals();
        syncPauseState(false);
      }
    }
  };

  toggleBtn.addEventListener("click", onToggleClick);

  // Measure initial hero height before switching modes
  if (isMobile) {
    measureHeroHeight();
  }

  // Observe bottom sentinel of charCol to enter/exit dock mode while still visible
  let heroObserver = null;
  if ("IntersectionObserver" in window) {
    heroObserver = new IntersectionObserver(
      (entries) => {
        if (cleaned || !isMobile || isModalOpen?.()) return;
        const entry = entries[0];
        if (!entry) return;
        const rootTop = entry.rootBounds ? entry.rootBounds.top : 220;
        const scrolledPastHero =
          !entry.isIntersecting && entry.boundingClientRect.bottom <= rootTop + 1;

        if (scrolledPastHero && !docked) {
          measureHeroHeight();
          runCanvasViewTransition(() => {
            applyMode(true, { immediateFraming: true });
          });
        } else if (!scrolledPastHero && docked) {
          runCanvasViewTransition(() => {
            applyMode(false, { immediateFraming: true });
          });
          measureHeroHeight();
        } else if (!scrolledPastHero) {
          measureHeroHeight();
        }
      },
      { threshold: 0, rootMargin: "-220px 0px 0px 0px" }
    );
    heroObserver.observe(sentinel);
  }

  // Observe Side Projects section to auto-fade and pause
  let sideObserver = null;
  if (sideProjectsSection && "IntersectionObserver" in window) {
    sideObserver = new IntersectionObserver(
      (entries) => {
        if (cleaned) return;
        const entry = entries[0];
        if (!entry) return;
        atSideProjects = entry.isIntersecting;
        if (isMobile && !isModalOpen?.()) {
          if (atSideProjects) {
            shell.dataset.dockSide = "true";
          } else {
            delete shell.dataset.dockSide;
          }
          syncNavMergedClass(tucked);
          syncToggleA11y();
          syncPauseState(false);
        }
      },
      { rootMargin: "0px 0px -15% 0px", threshold: 0 }
    );
    sideObserver.observe(sideProjectsSection);
  }

  // Observe Facts card so the subtle readability cushion appears only behind the dock
  let factsObserver = null;
  if (factsSection && "IntersectionObserver" in window) {
    factsObserver = new IntersectionObserver(
      (entries) => {
        if (cleaned) return;
        const entry = entries[0];
        if (!entry) return;
        overFacts = entry.isIntersecting;
        if (isMobile && docked && overFacts) {
          shell.dataset.dockOverFacts = "true";
        } else {
          delete shell.dataset.dockOverFacts;
        }
      },
      { rootMargin: "-60% 0px -10% 0px", threshold: 0 }
    );
    factsObserver.observe(factsSection);
  }

  const onMobileChange = (e) => {
    if (cleaned) return;
    isMobile = e.matches;
    sentinel.hidden = !isMobile;
    toggleBtn.hidden = !isMobile;
    syncHeaderAnchor();
    if (isModalOpen?.()) return;
    if (isMobile) {
      const sentinelRect = sentinel.getBoundingClientRect();
      const shouldDock = sentinelRect.bottom <= 221;
      if (!shouldDock) {
        measureHeroHeight();
      }
      applyMode(shouldDock, { force: true, immediateFraming: true });
    } else {
      applyMode(false, { force: true, immediateFraming: true });
    }
  };

  const onBottomNavChange = () => {
    if (cleaned) return;
    syncHeaderAnchor();
  };

  const onReducedMotionChange = (e) => {
    prefersReducedMotion = e.matches;
  };

  const onResize = () => {
    if (cleaned || !isMobile || docked) return;
    measureHeroHeight();
  };

  mobileMq.addEventListener("change", onMobileChange);
  bottomNavMq.addEventListener("change", onBottomNavChange);
  reducedMotionMq.addEventListener("change", onReducedMotionChange);
  window.addEventListener("resize", onResize, { passive: true });

  // Handle mounting while already scrolled past the hero
  if (isMobile) {
    const sentinelRect = sentinel.getBoundingClientRect();
    if (sentinelRect.bottom <= 221) {
      measureHeroHeight();
      applyMode(true, { force: true, immediateFraming: true });
    } else {
      syncToggleA11y();
    }
  }

  function cleanup() {
    if (cleaned) return;
    cleaned = true;

    vtToken += 1;
    if (activeTransition) {
      try {
        activeTransition.skipTransition();
      } catch {
        // Ignore already-finished transition errors
      }
      activeTransition = null;
    }
    cancelToggleAnim();
    cleanupVtGlobals();

    if (headerEl) {
      headerEl.style.anchorName = prevHeaderAnchorName;
      headerEl.style.viewTransitionName = prevHeaderVtName;
      headerEl.classList.remove("nav-dock-managed", "nav-dock-merged");
    }

    clearPauseTimer();
    clearResizeRafs();

    heroObserver?.disconnect();
    sideObserver?.disconnect();
    factsObserver?.disconnect();

    toggleBtn.removeEventListener("click", onToggleClick);
    mobileMq.removeEventListener("change", onMobileChange);
    bottomNavMq.removeEventListener("change", onBottomNavChange);
    reducedMotionMq.removeEventListener("change", onReducedMotionChange);
    window.removeEventListener("resize", onResize);

    sentinel.remove();
    toggleBtn.remove();

    delete shell.dataset.mobileDock;
    delete shell.dataset.dockTucked;
    delete shell.dataset.dockCharHidden;
    delete shell.dataset.dockPhase;
    delete shell.dataset.dockFilletHide;
    delete shell.dataset.dockFilletOpen;
    delete shell.dataset.dockSide;
    delete shell.dataset.dockOverFacts;

    if (prevCharColStyle === null) {
      charCol.removeAttribute("style");
    } else {
      charCol.setAttribute("style", prevCharColStyle);
    }

    if (prevCharStickyStyle === null) {
      charSticky.removeAttribute("style");
    } else {
      charSticky.setAttribute("style", prevCharStickyStyle);
    }

    if (prevStageStyle === null) {
      stage.removeAttribute("style");
    } else {
      stage.setAttribute("style", prevStageStyle);
    }

    setAnimationOverrides?.(null);
    controller.setFramingOverride?.(null, true);
    setPauseObserverEnabled?.(true);
    controller.setPaused?.(false);
    controller.forceResize?.();
  }

  cleanup.reapplyFraming = () => {
    if (cleaned) return;
    controller.setFramingOverride?.(
      isMobile && docked ? DOCK_FRAMING : null,
      true
    );
    syncToggleA11y();
    syncPauseState(false);
  };

  return cleanup;
}
