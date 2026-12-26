const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const SKIN_STORAGE_KEY = "about-character-skin";
const MODAL_VT_NAME = "character-modal-stage";
const CLICK_MAX_DIST_PX = 6;
const CLICK_MAX_MS = 450;

export function getSavedSkin() {
  try {
    return window.sessionStorage.getItem(SKIN_STORAGE_KEY) || "winter";
  } catch {
    return "winter";
  }
}

export function saveSkin(skinId) {
  try {
    window.sessionStorage.setItem(SKIN_STORAGE_KEY, skinId);
  } catch {
    // Ignore storage errors (private browsing, etc.)
  }
}

export function initAboutSkinModal({
  stage,
  charSticky,
  shell,
  dialog,
  controller,
  skins,
  onOpenChange,
}) {
  if (!stage || !charSticky || !dialog || !controller) {
    return { cleanup: () => {}, isOpen: () => false, syncChips: () => {} };
  }

  const stageSlot = dialog.querySelector(".character-modal-stage-slot");
  const closeBtn = dialog.querySelector(".character-modal-close");
  const chips = Array.from(dialog.querySelectorAll(".character-skin-chip[data-skin]"));
  const reducedMotionMq = window.matchMedia(REDUCED_MOTION_QUERY);
  const skinMap = new Map((skins || []).map((s) => [s.id, s]));

  let disposed = false;
  let isOpen = false;
  let isTransitioning = false;
  let downInfo = null;
  let celebrateTimer = 0;
  let activeVt = null;

  const clearCelebrate = () => {
    if (celebrateTimer) {
      window.clearTimeout(celebrateTimer);
      celebrateTimer = 0;
    }
  };

  const syncChips = (activeId, busyId = null) => {
    for (const chip of chips) {
      const id = chip.dataset.skin;
      const isActive = id === activeId;
      chip.classList.toggle("is-active", isActive);
      chip.setAttribute("aria-pressed", isActive ? "true" : "false");
      if (id === busyId) {
        chip.setAttribute("aria-busy", "true");
      } else {
        chip.removeAttribute("aria-busy");
      }
    }
  };

  const runWithVT = (mutateDom, onFinished) => {
    if (
      reducedMotionMq.matches ||
      typeof document.startViewTransition !== "function"
    ) {
      mutateDom();
      onFinished?.();
      return;
    }

    if (activeVt) {
      try {
        activeVt.skipTransition();
      } catch {
        // Ignore already-completed transition
      }
      activeVt = null;
    }

    stage.style.viewTransitionName = MODAL_VT_NAME;
    document.documentElement.classList.add("character-modal-vt-active");

    let vt = null;
    try {
      vt = document.startViewTransition(() => {
        mutateDom();
      });
    } catch {
      stage.style.viewTransitionName = "";
      document.documentElement.classList.remove("character-modal-vt-active");
      mutateDom();
      onFinished?.();
      return;
    }

    activeVt = vt;
    vt.ready.catch(() => {});
    vt.finished
      .catch(() => {})
      .finally(() => {
        if (activeVt === vt) activeVt = null;
        stage.style.viewTransitionName = "";
        document.documentElement.classList.remove("character-modal-vt-active");
        onFinished?.();
      });
  };

  const openModal = () => {
    if (disposed || isOpen || isTransitioning || !stageSlot) return;
    isTransitioning = true;

    const stickyRect = charSticky.getBoundingClientRect();
    const savedHeight = Math.round(stickyRect.height);

    runWithVT(
      () => {
        if (savedHeight > 0) {
          charSticky.style.minHeight = `${savedHeight}px`;
        }
        stageSlot.appendChild(stage);
        isOpen = true;
        if (!dialog.open) {
          dialog.showModal();
        }
        controller.setRestCursor?.("grab");
        onOpenChange?.(true);
        controller.forceResize?.();
        controller.renderNow?.();
      },
      () => {
        isTransitioning = false;
        syncChips(controller.getSkin?.() || "winter");
      }
    );
  };

  const closeModal = () => {
    if (disposed || !isOpen || isTransitioning) return;
    isTransitioning = true;
    clearCelebrate();

    runWithVT(
      () => {
        charSticky.appendChild(stage);
        charSticky.style.minHeight = "";
        isOpen = false;
        if (dialog.open) {
          dialog.close();
        }
        controller.setRestCursor?.("pointer");
        onOpenChange?.(false);
        controller.forceResize?.();
        controller.renderNow?.();
      },
      () => {
        isTransitioning = false;
        dialog.returnValue = "";
      }
    );
  };

  // Click-vs-drag detection on stage (orbiting never opens modal)
  const onStagePointerDown = (e) => {
    if (disposed || isOpen || e.button !== 0) return;
    if (shell?.dataset.mobileDock === "dock") return;
    downInfo = {
      x: e.clientX,
      y: e.clientY,
      t: performance.now(),
      id: e.pointerId,
    };
  };

  const onStagePointerUp = (e) => {
    if (!downInfo || e.pointerId !== downInfo.id) return;
    const dx = e.clientX - downInfo.x;
    const dy = e.clientY - downInfo.y;
    const dt = performance.now() - downInfo.t;
    downInfo = null;
    if (isOpen || shell?.dataset.mobileDock === "dock") return;
    if (Math.hypot(dx, dy) < CLICK_MAX_DIST_PX && dt < CLICK_MAX_MS) {
      openModal();
    }
  };

  const onStagePointerCancel = () => {
    downInfo = null;
  };

  const onStageKeyDown = (e) => {
    if (isOpen || e.target !== stage) return;
    if (shell?.dataset.mobileDock === "dock") return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openModal();
    }
  };

  const onCloseBtnClick = () => {
    closeModal();
  };

  // Intercept Esc & native closedby="any" close requests so reverse VT runs
  const onDialogCancel = (e) => {
    e.preventDefault();
    closeModal();
  };

  // Safety net if dialog closes directly without going through closeModal()
  const onDialogClose = () => {
    if (stage.parentElement !== charSticky) {
      charSticky.appendChild(stage);
      charSticky.style.minHeight = "";
    }
    if (isOpen) {
      isOpen = false;
      isTransitioning = false;
      clearCelebrate();
      controller.setRestCursor?.("pointer");
      onOpenChange?.(false);
      controller.forceResize?.();
      controller.renderNow?.();
    }
    stage.style.viewTransitionName = "";
    document.documentElement.classList.remove("character-modal-vt-active");
    dialog.returnValue = "";
  };

  // Mandatory light-dismiss fallback for browsers without <dialog closedby> (e.g. Safari)
  let pressedOutside = false;
  const isOutsideDialog = (e) => {
    const r = dialog.getBoundingClientRect();
    return (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };
  const onBackdropPointerDown = (e) => {
    pressedOutside = isOutsideDialog(e);
  };
  const onBackdropPointerUp = (e) => {
    if (pressedOutside && isOutsideDialog(e)) {
      closeModal();
    }
    pressedOutside = false;
  };

  const supportsClosedBy = "closedBy" in HTMLDialogElement.prototype;
  if (!supportsClosedBy) {
    dialog.addEventListener("pointerdown", onBackdropPointerDown);
    dialog.addEventListener("pointerup", onBackdropPointerUp);
  }

  // Skin chip click handler
  const onChipClick = async (e) => {
    const chip = e.currentTarget;
    const skinId = chip.dataset.skin;
    const skinDef = skinMap.get(skinId);
    const glbUrl = chip.dataset.glb || skinDef?.glbUrl;
    if (!skinId || !glbUrl || disposed) return;
    if (skinId === controller.getSkin?.()) return;

    syncChips(controller.getSkin?.() || "winter", skinId);
    let ok = false;
    try {
      ok = await controller.setSkin(skinId, glbUrl);
    } catch (err) {
      console.error(`Failed to load skin "${skinId}":`, err);
    }
    if (disposed) return;

    if (ok) {
      saveSkin(skinId);
      syncChips(skinId, null);
      if (!reducedMotionMq.matches && isOpen) {
        clearCelebrate();
        controller.setAnimation?.("Wave", 0.24);
        celebrateTimer = window.setTimeout(() => {
          celebrateTimer = 0;
          if (!disposed && isOpen) {
            controller.setAnimation?.("Idle", 0.34);
          }
        }, 1800);
      }
    } else {
      syncChips(controller.getSkin?.() || "winter", null);
    }
  };

  stage.addEventListener("pointerdown", onStagePointerDown);
  window.addEventListener("pointerup", onStagePointerUp);
  window.addEventListener("pointercancel", onStagePointerCancel);
  stage.addEventListener("keydown", onStageKeyDown);
  closeBtn?.addEventListener("click", onCloseBtnClick);
  dialog.addEventListener("cancel", onDialogCancel);
  dialog.addEventListener("close", onDialogClose);
  for (const chip of chips) {
    chip.addEventListener("click", onChipClick);
  }

  // Initialize chip highlight to match current skin
  syncChips(controller.getSkin?.() || "winter");

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    clearCelebrate();
    if (activeVt) {
      try {
        activeVt.skipTransition();
      } catch {
        // Ignore
      }
      activeVt = null;
    }
    stage.removeEventListener("pointerdown", onStagePointerDown);
    window.removeEventListener("pointerup", onStagePointerUp);
    window.removeEventListener("pointercancel", onStagePointerCancel);
    stage.removeEventListener("keydown", onStageKeyDown);
    closeBtn?.removeEventListener("click", onCloseBtnClick);
    dialog.removeEventListener("cancel", onDialogCancel);
    dialog.removeEventListener("close", onDialogClose);
    if (!supportsClosedBy) {
      dialog.removeEventListener("pointerdown", onBackdropPointerDown);
      dialog.removeEventListener("pointerup", onBackdropPointerUp);
    }
    for (const chip of chips) {
      chip.removeEventListener("click", onChipClick);
    }
    if (stage.parentElement !== charSticky) {
      charSticky.appendChild(stage);
      charSticky.style.minHeight = "";
    }
    stage.style.viewTransitionName = "";
    document.documentElement.classList.remove("character-modal-vt-active");
    if (dialog.open) {
      dialog.close();
    }
  };

  return {
    cleanup,
    isOpen: () => isOpen,
    syncChips,
    openModal,
    closeModal,
  };
}
