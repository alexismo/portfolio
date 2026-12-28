const MIN_SWIPE_PX = 28;
const MAX_SWIPE_MS = 280;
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

function btnPressed(gp, idx) {
  const b = gp?.buttons?.[idx];
  return Boolean(b && (b.pressed || b.value > 0.5));
}

function readFirstGamepad() {
  if (typeof navigator === "undefined" || !navigator.getGamepads) return null;
  const pads = navigator.getGamepads();
  if (!pads) return null;
  for (let i = 0; i < pads.length; i += 1) {
    if (pads[i] && pads[i].connected) return pads[i];
  }
  return null;
}

/**
 * Unified touch swipe + keyboard + standard Gamepad input controller with
 * automatic modality tracking ("touch" | "keyboard" | "gamepad") and explicit
 * mode gating so slow-mo trick windows cleanly own trick inputs.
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
  } = {}
) {
  let mode = "ui"; // "gameplay" | "gesture" | "ui"
  let activePointer = null;
  let lastInputSource =
    typeof window !== "undefined" &&
    window.matchMedia?.("(pointer: coarse)")?.matches
      ? "touch"
      : "keyboard";

  let lastGpSnapshot = {
    connected: false,
    lx: 0,
    ly: 0,
    rx: 0,
    ry: 0,
    buttons: { ...EMPTY_BUTTONS },
  };
  let prevButtons = { ...EMPTY_BUTTONS };
  let lxLatch = 0; // -1 | 0 | +1
  let lyLatch = 0; // -1 | 0 | +1
  let uiHeldDir = null; // "up" | "down" | "left" | "right" | null
  let uiRepeatTimer = 0;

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
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (activePointer !== null) return;
    activePointer = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startT: performance.now(),
      fired: false,
    };
  };

  const onPointerMove = (e) => {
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
      fire(dx < 0 ? onLaneLeft : onLaneRight);
    } else if (absY >= MIN_SWIPE_PX && absY > absX * AXIS_DOMINANCE) {
      activePointer.fired = true;
      fire(dy < 0 ? onHop : onDuck);
    }
  };

  const endPointer = (e) => {
    if (!activePointer || e.pointerId !== activePointer.id) return;
    activePointer = null;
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
      fire(onLaneLeft);
    } else if (code === "ArrowRight" || code === "KeyD") {
      e.preventDefault();
      fire(onLaneRight);
    } else if (code === "ArrowUp" || code === "KeyW" || code === "Space") {
      e.preventDefault();
      fire(onHop);
    } else if (code === "ArrowDown" || code === "KeyS") {
      e.preventDefault();
      fire(onDuck);
    }
  };

  const onGpConnected = (e) => {
    setInputSource("gamepad");
    onGamepadConnect?.(e?.gamepad?.id || "Controller");
  };

  const onGpDisconnected = () => {
    lastGpSnapshot = {
      connected: false,
      lx: 0,
      ly: 0,
      rx: 0,
      ry: 0,
      buttons: { ...EMPTY_BUTTONS },
    };
    prevButtons = { ...EMPTY_BUTTONS };
    lxLatch = 0;
    lyLatch = 0;
    uiHeldDir = null;
    uiRepeatTimer = 0;
  };

  const pollGamepad = (dt = 1 / 60) => {
    const gp = readFirstGamepad();
    if (!gp) {
      if (lastGpSnapshot.connected) onGpDisconnected();
      return lastGpSnapshot;
    }

    const lx = gp.axes?.[0] ?? 0;
    const ly = gp.axes?.[1] ?? 0;
    const rx = gp.axes?.[2] ?? 0;
    const ry = gp.axes?.[3] ?? 0;

    const buttons = {
      a: btnPressed(gp, 0),
      b: btnPressed(gp, 1),
      x: btnPressed(gp, 2),
      y: btnPressed(gp, 3),
      lb: btnPressed(gp, 4),
      rb: btnPressed(gp, 5),
      lt: btnPressed(gp, 6),
      rt: btnPressed(gp, 7),
      start: btnPressed(gp, 9),
      dUp: btnPressed(gp, 12),
      dDown: btnPressed(gp, 13),
      dLeft: btnPressed(gp, 14),
      dRight: btnPressed(gp, 15),
    };

    const rising = (k) => buttons[k] && !prevButtons[k];
    const anyBtn = Object.values(buttons).some(Boolean);
    const anyStick = Math.max(Math.abs(lx), Math.abs(ly), Math.abs(rx), Math.abs(ry)) > 0.35;
    if (anyBtn || anyStick) {
      setInputSource("gamepad");
    }

    // Update left-stick directional latches
    const prevLxLatch = lxLatch;
    const prevLyLatch = lyLatch;
    if (Math.abs(lx) < 0.3) lxLatch = 0;
    else if (lx < -0.55) lxLatch = -1;
    else if (lx > 0.55) lxLatch = 1;

    if (Math.abs(ly) < 0.3) lyLatch = 0;
    else if (ly < -0.62) lyLatch = -1;
    else if (ly > 0.62) lyLatch = 1;

    const stickLeftEdge = lxLatch === -1 && prevLxLatch !== -1;
    const stickRightEdge = lxLatch === 1 && prevLxLatch !== 1;
    const stickUpEdge = lyLatch === -1 && prevLyLatch !== -1;
    const stickDownEdge = lyLatch === 1 && prevLyLatch !== 1;

    if ((mode === "gameplay" || mode === "gesture") && rising("start")) {
      fire(onPause);
    } else if (mode === "gameplay") {
      if (rising("dLeft") || stickLeftEdge) fire(onLaneLeft);
      if (rising("dRight") || stickRightEdge) fire(onLaneRight);
      if (rising("a") || rising("dUp") || stickUpEdge) fire(onHop);
      if (rising("b") || rising("dDown") || stickDownEdge) fire(onDuck);
    } else if (mode === "ui") {
      let nextDir = null;
      if (buttons.dUp) nextDir = "up";
      else if (buttons.dDown) nextDir = "down";
      else if (buttons.dLeft) nextDir = "left";
      else if (buttons.dRight) nextDir = "right";
      else if (Math.abs(ly) >= Math.abs(lx)) {
        if (ly < -0.6) nextDir = "up";
        else if (ly > 0.6) nextDir = "down";
      } else {
        if (lx < -0.55) nextDir = "left";
        else if (lx > 0.55) nextDir = "right";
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
      lx,
      ly,
      rx,
      ry,
      buttons,
      rising: risingButtons,
    };
    return lastGpSnapshot;
  };

  targetEl.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerup", endPointer);
  window.addEventListener("pointercancel", endPointer);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("gamepadconnected", onGpConnected);
  window.addEventListener("gamepaddisconnected", onGpDisconnected);

  const setMode = (nextMode) => {
    mode = nextMode;
    if (mode !== "gameplay") {
      activePointer = null;
    }
    if (mode !== "ui") {
      uiHeldDir = null;
      uiRepeatTimer = 0;
    }
  };

  const dispose = () => {
    targetEl.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", endPointer);
    window.removeEventListener("pointercancel", endPointer);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("gamepadconnected", onGpConnected);
    window.removeEventListener("gamepaddisconnected", onGpDisconnected);
  };

  return {
    setMode,
    getMode: () => mode,
    getInputSource: () => lastInputSource,
    setInputSource,
    pollGamepad,
    getGamepadSnapshot: () => lastGpSnapshot,
    dispose,
  };
}
