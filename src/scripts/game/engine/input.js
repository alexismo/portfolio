const MIN_SWIPE_PX = 24;
const MAX_SWIPE_MS = 420;
const AXIS_DOMINANCE = 1.35;

const EMPTY_BUTTONS = {
  a: false,
  b: false,
  x: false,
  y: false,
  lb: false,
  rb: false,
  lt: false,
  rt: false,
  dUp: false,
  dDown: false,
  dLeft: false,
  dRight: false,
  start: false,
};

const SONY_ID_RE = /dualshock|dualsense|054c|wireless controller/i;

function btnPressed(gp, idx) {
  const b = gp?.buttons?.[idx];
  if (typeof b === "number") return b > 0.5;
  return Boolean(b && (b.pressed || b.value > 0.5));
}

function rawAxis(axes, idx) {
  if (!axes || idx < 0 || idx >= axes.length) return 0;
  const val = axes[idx];
  return Number.isFinite(val) ? val : 0;
}

/**
 * Decode a macOS/Chromium HID hat-switch axis (typically axes[9]) into D-pad booleans.
 * Resting centered hat values (e.g. 3.2857) fall outside [-1.05, 1.05] and return all false.
 */
export function decodeHatAxis(val) {
  const out = { dUp: false, dDown: false, dLeft: false, dRight: false };
  if (!Number.isFinite(val) || val < -1.05 || val > 1.05) return out;
  const tol = 0.15;
  if (Math.abs(val - -1.0) <= tol) {
    out.dUp = true;
  } else if (Math.abs(val - -0.714) <= tol) {
    out.dUp = true;
    out.dRight = true;
  } else if (Math.abs(val - -0.429) <= tol) {
    out.dRight = true;
  } else if (Math.abs(val - -0.143) <= tol) {
    out.dDown = true;
    out.dRight = true;
  } else if (Math.abs(val - 0.143) <= tol) {
    out.dDown = true;
  } else if (Math.abs(val - 0.429) <= tol) {
    out.dDown = true;
    out.dLeft = true;
  } else if (Math.abs(val - 0.714) <= tol) {
    out.dLeft = true;
  } else if (Math.abs(val - 1.0) <= tol) {
    out.dUp = true;
    out.dLeft = true;
  }
  return out;
}

/**
 * Normalize both standard-mapped and non-standard HID gamepads (including macOS
 * DualSense/DualShock raw axes & hat-switch D-pad) into a unified snapshot shape.
 */
export function normalizeGamepad(gp, baseline = null) {
  const axes = gp?.axes || [];
  const base =
    baseline ||
    Array.from(axes, (v) => (Number.isFinite(v) ? v : 0));
  const isStandard = gp?.mapping === "standard";
  const isSonyRaw = !isStandard && SONY_ID_RE.test(gp?.id || "");

  let lx = rawAxis(axes, 0);
  let ly = rawAxis(axes, 1);
  let rx = 0;
  let ry = 0;
  let ryIdx = 3;

  if (isStandard) {
    rx = rawAxis(axes, 2);
    ry = rawAxis(axes, 3);
  } else {
    const triggerIn34 =
      axes.length >= 6 &&
      (isSonyRaw ||
        (Number.isFinite(base[3]) &&
          base[3] < -0.85 &&
          Number.isFinite(base[4]) &&
          base[4] < -0.85));
    ryIdx = triggerIn34 ? 5 : 3;
    rx = rawAxis(axes, 2);
    ry = rawAxis(axes, ryIdx);
  }

  let dUp = btnPressed(gp, 12);
  let dDown = btnPressed(gp, 13);
  let dLeft = btnPressed(gp, 14);
  let dRight = btnPressed(gp, 15);

  if (!isStandard && !dUp && !dDown && !dLeft && !dRight) {
    if (axes.length >= 10) {
      const hat = decodeHatAxis(axes[9]);
      dUp = hat.dUp;
      dDown = hat.dDown;
      dLeft = hat.dLeft;
      dRight = hat.dRight;
    } else if (axes.length >= 8) {
      const hx = axes[6];
      const hy = axes[7];
      if (Number.isFinite(hx) && Math.abs(base[6] ?? 0) <= 1.05) {
        if (hx < -0.5) dLeft = true;
        else if (hx > 0.5) dRight = true;
      }
      if (Number.isFinite(hy) && Math.abs(base[7] ?? 0) <= 1.05) {
        if (hy < -0.5) dUp = true;
        else if (hy > 0.5) dDown = true;
      }
    }
  }

  const buttons = isSonyRaw
    ? {
        a: btnPressed(gp, 1),
        b: btnPressed(gp, 2),
        x: btnPressed(gp, 0),
        y: btnPressed(gp, 3),
        lb: btnPressed(gp, 4),
        rb: btnPressed(gp, 5),
        lt: btnPressed(gp, 6),
        rt: btnPressed(gp, 7),
        start: btnPressed(gp, 9) || btnPressed(gp, 8),
        dUp,
        dDown,
        dLeft,
        dRight,
      }
    : {
        a: btnPressed(gp, 0),
        b: btnPressed(gp, 1),
        x: btnPressed(gp, 2),
        y: btnPressed(gp, 3),
        lb: btnPressed(gp, 4),
        rb: btnPressed(gp, 5),
        lt: btnPressed(gp, 6),
        rt: btnPressed(gp, 7),
        start: isStandard ? btnPressed(gp, 9) : btnPressed(gp, 9) || btnPressed(gp, 8),
        dUp,
        dDown,
        dLeft,
        dRight,
      };

  const anyBtn = Object.values(buttons).some(Boolean);
  const stickActivity = isStandard
    ? Math.max(Math.abs(lx), Math.abs(ly), Math.abs(rx), Math.abs(ry)) > 0.38
    : Math.max(
        Math.abs(lx - (base[0] ?? 0)),
        Math.abs(ly - (base[1] ?? 0)),
        Math.abs(rx - (base[2] ?? 0)),
        Math.abs(ry - (base[ryIdx] ?? 0))
      ) > 0.38;
  const hasActivity = anyBtn || stickActivity;

  return { lx, ly, rx, ry, buttons, hasActivity };
}

/**
 * Select the most appropriate connected gamepad slot across all slots instead of
 * blindly locking onto pads[0] (which can be an idle/virtual HID device on macOS).
 */
export function selectActiveGamepad(pads, state) {
  if (!state.baselines) state.baselines = new Map();
  const connectedEntries = [];
  const connectedIndices = new Set();

  if (pads) {
    for (let i = 0; i < pads.length; i += 1) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      const idx = typeof gp.index === "number" ? gp.index : i;
      connectedIndices.add(idx);
      if (!state.baselines.has(idx)) {
        state.baselines.set(
          idx,
          Array.from(gp.axes || [], (v) => (Number.isFinite(v) ? v : 0))
        );
      }
      const norm = normalizeGamepad(gp, state.baselines.get(idx));
      connectedEntries.push({ gp, norm, index: idx });
    }
  }

  for (const key of Array.from(state.baselines.keys())) {
    if (!connectedIndices.has(key)) state.baselines.delete(key);
  }

  if (connectedEntries.length === 0) {
    state.activePadIndex = null;
    return null;
  }

  // Dynamically switch immediately to any connected pad with active input
  const activeWithInput = connectedEntries.find((e) => e.norm.hasActivity);
  if (activeWithInput) {
    state.activePadIndex = activeWithInput.index;
    return activeWithInput;
  }

  // Keep current active pad if still connected
  if (state.activePadIndex !== null && state.activePadIndex !== undefined) {
    const existing = connectedEntries.find((e) => e.index === state.activePadIndex);
    if (existing) return existing;
  }

  // Prefer first standard-mapped pad with full controls
  const standardPad = connectedEntries.find(
    (e) => e.gp.mapping === "standard" && (e.gp.buttons?.length || 0) >= 10
  );
  if (standardPad) {
    state.activePadIndex = standardPad.index;
    return standardPad;
  }

  const capablePad = connectedEntries.find(
    (e) => (e.gp.buttons?.length || 0) > 0 || (e.gp.axes?.length || 0) >= 2
  );
  if (capablePad) {
    state.activePadIndex = capablePad.index;
    return capablePad;
  }

  state.activePadIndex = connectedEntries[0].index;
  return connectedEntries[0];
}

function getConnectedGamepads(state) {
  if (typeof navigator === "undefined") return [];
  const getter =
    typeof navigator.getGamepads === "function"
      ? () => navigator.getGamepads()
      : typeof navigator.webkitGetGamepads === "function"
        ? () => navigator.webkitGetGamepads()
        : null;
  if (!getter) return [];
  try {
    return getter() || [];
  } catch (err) {
    if (err?.name === "SecurityError") {
      state.secureContextBlocked = true;
    }
    return [];
  }
}

/**
 * Unified touch swipe + keyboard + Gamepad input controller with
 * automatic modality tracking ("touch" | "keyboard" | "gamepad"),
 * standard & non-standard HID normalization, multi-slot switching,
 * and post-trick stick neutral gating.
 */
export function createInputController(
  targetEl,
  {
    onLaneLeft,
    onLaneRight,
    onHop,
    onDuck,
    onPause,
    onInputSourceChange,
    onGamepadConnect,
    onUiMove,
    onUiConfirm,
    onUiCancel,
    onUiStart,
    onUiShoulderPrev,
    onUiShoulderNext,
    onKeyboardNav,
    isFocusInMenu,
    isGrinding,
  } = {}
) {
  let mode = "ui"; // "gameplay" | "gesture" | "ui"
  const heldKeys = { left: false, right: false };
  let activePointer = null;
  let lastInputSource =
    typeof window !== "undefined" &&
    window.matchMedia?.("(pointer: coarse)")?.matches
      ? "touch"
      : "keyboard";

  const padState = {
    baselines: new Map(),
    activePadIndex: null,
    secureContextBlocked: false,
  };
  const notifiedPadIndices = new Set();

  let lastGpSnapshot = {
    connected: false,
    id: "",
    mapping: "",
    index: null,
    lx: 0,
    ly: 0,
    rx: 0,
    ry: 0,
    buttons: { ...EMPTY_BUTTONS },
    rising: { ...EMPTY_BUTTONS },
    secureContextBlocked: false,
  };
  let prevButtons = { ...EMPTY_BUTTONS };
  let lxLatch = 0; // -1 | 0 | +1
  let lyLatch = 0; // -1 | 0 | +1
  let uiHeldDir = null; // "up" | "down" | "left" | "right" | null
  let uiRepeatTimer = 0;
  let waitStickNeutral = false;
  let waitStickNeutralTimer = 0;

  const fire = (cb) => {
    if (typeof cb === "function") cb();
  };

  const setInputSource = (src) => {
    if (src !== "touch" && src !== "keyboard" && src !== "gamepad") return;
    if (lastInputSource === src) return;
    lastInputSource = src;
    onInputSourceChange?.(src);
  };

  const onPointerDown = (e) => {
    if (e.pointerType === "touch" || e.pointerType === "pen") {
      setInputSource("touch");
    }
    if (mode !== "gameplay") return;
    if (e.target?.closest?.('button, a, [role="radio"], [role="slider"], dialog, [role="dialog"]')) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const now = performance.now();
    if (activePointer !== null && now - activePointer.startT > 1500) {
      activePointer = null;
    }
    if (activePointer !== null) return;
    activePointer = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startT: now,
      fired: false,
    };
  };

  const evaluateSwipe = (e) => {
    if (!activePointer || e.pointerId !== activePointer.id) return;
    if (activePointer.fired || mode !== "gameplay") return;

    const dt = performance.now() - activePointer.startT;
    if (dt > MAX_SWIPE_MS) return;

    const dx = e.clientX - activePointer.startX;
    const dy = e.clientY - activePointer.startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (absX >= MIN_SWIPE_PX && absX > absY * AXIS_DOMINANCE) {
      activePointer.fired = true;
      if (!isGrinding?.()) {
        fire(dx < 0 ? onLaneLeft : onLaneRight);
      }
    } else if (absY >= MIN_SWIPE_PX && absY > absX * AXIS_DOMINANCE) {
      activePointer.fired = true;
      fire(dy < 0 ? onHop : onDuck);
    }
  };

  const onPointerMove = (e) => {
    evaluateSwipe(e);
  };

  const onPointerUp = (e) => {
    if (!activePointer || e.pointerId !== activePointer.id) return;
    evaluateSwipe(e);
    activePointer = null;
  };

  const onPointerCancel = (e) => {
    if (!activePointer || e.pointerId !== activePointer.id) return;
    activePointer = null;
  };

  const onTouchMove = (e) => {
    if (mode !== "gameplay" && mode !== "gesture") return;
    if (!e.cancelable) return;
    if (e.target?.closest?.(".skate-complete-card, .skate-dialog")) return;
    e.preventDefault();
  };

  const onKeyDown = (e) => {
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    const code = e.code;
    const isDirKey =
      code === "ArrowLeft" ||
      code === "ArrowRight" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "KeyA" ||
      code === "KeyD" ||
      code === "KeyW" ||
      code === "KeyS";
    const isUiNavKey = isDirKey || code === "Tab";

    if (code === "ArrowLeft" || code === "KeyA") heldKeys.left = true;
    if (code === "ArrowRight" || code === "KeyD") heldKeys.right = true;

    if (e.repeat && !(mode === "ui" && isDirKey)) return;

    if (isUiNavKey || code === "Space" || code === "Enter") {
      setInputSource("keyboard");
    }

    if (mode === "ui" && code === "Tab") {
      fire(onKeyboardNav);
      return;
    }

    if (code === "Escape") {
      if (mode === "gameplay" || mode === "gesture") {
        e.preventDefault();
        fire(onPause);
      } else if (mode === "ui") {
        e.preventDefault();
        fire(onUiCancel);
      }
      return;
    }

    if (code === "KeyP") {
      if (mode === "gameplay" || mode === "gesture") {
        e.preventDefault();
      }
      fire(onPause);
      return;
    }

    if (mode === "ui") {
      if (code === "ArrowUp" || code === "KeyW") {
        e.preventDefault();
        fire(onKeyboardNav);
        onUiMove?.("up");
      } else if (code === "ArrowDown" || code === "KeyS") {
        e.preventDefault();
        fire(onKeyboardNav);
        onUiMove?.("down");
      } else if (code === "ArrowLeft" || code === "KeyA") {
        e.preventDefault();
        fire(onKeyboardNav);
        onUiMove?.("left");
      } else if (code === "ArrowRight" || code === "KeyD") {
        e.preventDefault();
        fire(onKeyboardNav);
        onUiMove?.("right");
      } else if (code === "Enter" || code === "Space") {
        if (isFocusInMenu?.()) {
          if (code === "Space" && document.activeElement?.tagName === "A") {
            e.preventDefault();
            document.activeElement.click();
          }
          // Otherwise let native button/link activation fire once.
        } else {
          e.preventDefault();
          fire(onKeyboardNav);
          fire(onUiConfirm);
        }
      }
      return;
    }

    if (mode !== "gameplay") return;

    if (code === "ArrowLeft" || code === "KeyA") {
      e.preventDefault();
      if (!isGrinding?.()) fire(onLaneLeft);
    } else if (code === "ArrowRight" || code === "KeyD") {
      e.preventDefault();
      if (!isGrinding?.()) fire(onLaneRight);
    } else if (code === "ArrowUp" || code === "KeyW" || code === "Space") {
      e.preventDefault();
      fire(onHop);
    } else if (code === "ArrowDown" || code === "KeyS") {
      e.preventDefault();
      fire(onDuck);
    }
  };

  const onKeyUp = (e) => {
    const code = e.code;
    if (code === "ArrowLeft" || code === "KeyA") heldKeys.left = false;
    if (code === "ArrowRight" || code === "KeyD") heldKeys.right = false;
  };

  const onWindowBlur = () => {
    heldKeys.left = false;
    heldKeys.right = false;
  };

  const notifyPadIfNew = (index, id) => {
    if (notifiedPadIndices.has(index)) return;
    notifiedPadIndices.add(index);
    setInputSource("gamepad");
    onGamepadConnect?.(id || "Controller");
  };

  const onGpConnected = (e) => {
    const idx = typeof e?.gamepad?.index === "number" ? e.gamepad.index : 0;
    padState.activePadIndex = idx;
    notifyPadIfNew(idx, e?.gamepad?.id);
  };

  const onGpDisconnected = (e) => {
    const discIdx = typeof e?.gamepad?.index === "number" ? e.gamepad.index : null;
    if (discIdx !== null) {
      notifiedPadIndices.delete(discIdx);
      padState.baselines.delete(discIdx);
      if (padState.activePadIndex === discIdx) padState.activePadIndex = null;
    } else {
      notifiedPadIndices.clear();
      padState.baselines.clear();
      padState.activePadIndex = null;
    }
    lastGpSnapshot = {
      connected: false,
      id: "",
      mapping: "",
      index: null,
      lx: 0,
      ly: 0,
      rx: 0,
      ry: 0,
      buttons: { ...EMPTY_BUTTONS },
      rising: { ...EMPTY_BUTTONS },
      secureContextBlocked: padState.secureContextBlocked,
    };
    prevButtons = { ...EMPTY_BUTTONS };
    lxLatch = 0;
    lyLatch = 0;
    uiHeldDir = null;
    uiRepeatTimer = 0;
    waitStickNeutral = false;
    waitStickNeutralTimer = 0;
  };

  const pollGamepad = (dt = 1 / 60) => {
    const pads = getConnectedGamepads(padState);
    const selected = selectActiveGamepad(pads, padState);
    if (!selected) {
      if (lastGpSnapshot.connected) {
        onGpDisconnected();
      } else {
        lastGpSnapshot.secureContextBlocked = padState.secureContextBlocked;
      }
      return lastGpSnapshot;
    }

    const { gp, norm, index } = selected;
    const { lx, ly, rx, ry, buttons, hasActivity } = norm;

    notifyPadIfNew(index, gp.id);

    const prevIndex = lastGpSnapshot.index;
    const switchedPad = lastGpSnapshot.connected && prevIndex !== index;
    if (switchedPad) {
      prevButtons = { ...EMPTY_BUTTONS };
      lxLatch = 0;
      lyLatch = 0;
      uiHeldDir = null;
      uiRepeatTimer = 0;
    }

    const rising = (k) => buttons[k] && !prevButtons[k];
    if (hasActivity) {
      setInputSource("gamepad");
    }

    // Post-trick Left-Stick bleed guard so completing a Left-Stick trick while tilted
    // does not immediately carve/hop/duck on the first frame back in gameplay.
    if (waitStickNeutral) {
      waitStickNeutralTimer -= dt;
      if (Math.hypot(lx, ly) < 0.3 || waitStickNeutralTimer <= 0) {
        waitStickNeutral = false;
        waitStickNeutralTimer = 0;
      }
    }

    // Update left-stick directional latches with responsive thresholds
    const prevLxLatch = lxLatch;
    const prevLyLatch = lyLatch;
    if (Math.abs(lx) < 0.25) lxLatch = 0;
    else if (lx < -0.48) lxLatch = -1;
    else if (lx > 0.48) lxLatch = 1;

    if (Math.abs(ly) < 0.25) lyLatch = 0;
    else if (ly < -0.52) lyLatch = -1;
    else if (ly > 0.52) lyLatch = 1;

    const stickLeftEdge = !waitStickNeutral && lxLatch === -1 && prevLxLatch !== -1;
    const stickRightEdge = !waitStickNeutral && lxLatch === 1 && prevLxLatch !== 1;
    const stickUpEdge = !waitStickNeutral && lyLatch === -1 && prevLyLatch !== -1;
    const stickDownEdge = !waitStickNeutral && lyLatch === 1 && prevLyLatch !== 1;

    if ((mode === "gameplay" || mode === "gesture") && rising("start")) {
      fire(onPause);
    } else if (mode === "gameplay") {
      if (!isGrinding?.()) {
        if (rising("dLeft") || stickLeftEdge) fire(onLaneLeft);
        if (rising("dRight") || stickRightEdge) fire(onLaneRight);
      }
      if (rising("a") || rising("dUp") || stickUpEdge) fire(onHop);
      if (rising("b") || rising("dDown") || stickDownEdge) fire(onDuck);
    } else if (mode === "ui") {
      let nextDir = null;
      if (buttons.dUp) nextDir = "up";
      else if (buttons.dDown) nextDir = "down";
      else if (buttons.dLeft) nextDir = "left";
      else if (buttons.dRight) nextDir = "right";
      else {
        const absX = Math.abs(lx);
        const absY = Math.abs(ly);
        const releaseThreshold = 0.24;
        if (uiHeldDir === "up" && ly < -releaseThreshold && absY >= absX * 0.85) {
          nextDir = "up";
        } else if (uiHeldDir === "down" && ly > releaseThreshold && absY >= absX * 0.85) {
          nextDir = "down";
        } else if (uiHeldDir === "left" && lx < -releaseThreshold && absX >= absY * 0.85) {
          nextDir = "left";
        } else if (uiHeldDir === "right" && lx > releaseThreshold && absX >= absY * 0.85) {
          nextDir = "right";
        } else if (absY >= absX) {
          if (ly < -0.48) nextDir = "up";
          else if (ly > 0.48) nextDir = "down";
        } else {
          if (lx < -0.48) nextDir = "left";
          else if (lx > 0.48) nextDir = "right";
        }
      }

      if (nextDir !== uiHeldDir) {
        uiHeldDir = nextDir;
        if (nextDir) {
          onUiMove?.(nextDir);
          uiRepeatTimer = 0.36;
        }
      } else if (uiHeldDir) {
        uiRepeatTimer -= dt;
        if (uiRepeatTimer <= 0) {
          onUiMove?.(uiHeldDir);
          uiRepeatTimer = 0.14;
        }
      }

      if (rising("a")) fire(onUiConfirm);
      else if (rising("start")) fire(onUiStart);
      else if (rising("b")) fire(onUiCancel);
      else if (rising("lb")) fire(onUiShoulderPrev);
      else if (rising("rb")) fire(onUiShoulderNext);
    }

    if (mode !== "ui") {
      uiHeldDir = null;
      uiRepeatTimer = 0;
    }

    const risingButtons = {};
    for (const k of Object.keys(buttons)) {
      risingButtons[k] = rising(k);
    }

    prevButtons = buttons;
    lastGpSnapshot = {
      connected: true,
      id: gp.id || "",
      mapping: gp.mapping || "",
      index,
      lx,
      ly,
      rx,
      ry,
      buttons,
      rising: risingButtons,
      secureContextBlocked: padState.secureContextBlocked,
    };
    return lastGpSnapshot;
  };

  targetEl?.addEventListener?.("pointerdown", onPointerDown);
  targetEl?.addEventListener?.("touchmove", onTouchMove, { passive: false });
  window?.addEventListener?.("pointermove", onPointerMove, { passive: true });
  window?.addEventListener?.("pointerup", onPointerUp);
  window?.addEventListener?.("pointercancel", onPointerCancel);
  window?.addEventListener?.("keydown", onKeyDown);
  window?.addEventListener?.("keyup", onKeyUp);
  window?.addEventListener?.("blur", onWindowBlur);
  window?.addEventListener?.("gamepadconnected", onGpConnected);
  window?.addEventListener?.("gamepaddisconnected", onGpDisconnected);

  const setMode = (nextMode) => {
    const prevMode = mode;
    mode = nextMode;
    if (prevMode === "gesture" && nextMode === "gameplay") {
      waitStickNeutral = true;
      waitStickNeutralTimer = 0.28;
      // Sync latches so whatever direction the stick currently holds doesn't fire an edge
      lxLatch = lastGpSnapshot.lx < -0.48 ? -1 : lastGpSnapshot.lx > 0.48 ? 1 : 0;
      lyLatch = lastGpSnapshot.ly < -0.52 ? -1 : lastGpSnapshot.ly > 0.52 ? 1 : 0;
    }
    if (mode !== "gameplay") {
      activePointer = null;
      heldKeys.left = false;
      heldKeys.right = false;
    }
    if (mode !== "ui") {
      uiHeldDir = null;
      uiRepeatTimer = 0;
    }
  };

  const dispose = () => {
    targetEl?.removeEventListener?.("pointerdown", onPointerDown);
    targetEl?.removeEventListener?.("touchmove", onTouchMove);
    window?.removeEventListener?.("pointermove", onPointerMove);
    window?.removeEventListener?.("pointerup", onPointerUp);
    window?.removeEventListener?.("pointercancel", onPointerCancel);
    window?.removeEventListener?.("keydown", onKeyDown);
    window?.removeEventListener?.("keyup", onKeyUp);
    window?.removeEventListener?.("blur", onWindowBlur);
    window?.removeEventListener?.("gamepadconnected", onGpConnected);
    window?.removeEventListener?.("gamepaddisconnected", onGpDisconnected);
  };

  const getBalanceInput = () => {
    let val = 0;
    if (heldKeys.left) val -= 1;
    if (heldKeys.right) val += 1;
    if (lastGpSnapshot.connected) {
      if (lastGpSnapshot.buttons?.dLeft) val -= 1;
      if (lastGpSnapshot.buttons?.dRight) val += 1;
      const lx = lastGpSnapshot.lx || 0;
      if (Math.abs(lx) > 0.14) val += lx;
    }
    return Math.max(-1, Math.min(1, val));
  };

  return {
    setMode,
    getMode: () => mode,
    getInputSource: () => lastInputSource,
    setInputSource,
    pollGamepad,
    getGamepadSnapshot: () => lastGpSnapshot,
    getBalanceInput,
    dispose,
  };
}
