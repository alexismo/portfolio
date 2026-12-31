import {
  RESAMPLE_COUNT,
  normalizePreserveAspect,
  pathLength,
  resample,
} from "./trick-registry.js";

/**
 * Map Arrow / WASD KeyboardEvent.code to canonical directional token.
 */
export function keyCodeToDir(code) {
  if (code === "ArrowUp" || code === "KeyW") return "up";
  if (code === "ArrowDown" || code === "KeyS") return "down";
  if (code === "ArrowLeft" || code === "KeyA") return "left";
  if (code === "ArrowRight" || code === "KeyD") return "right";
  return null;
}

function groupPressed(buttons, group) {
  if (!buttons || !group) return false;
  return group.some((name) => Boolean(buttons[name]));
}

function advanceStickSteps(steps, stepIdx, sx, sy) {
  if (!Array.isArray(steps) || stepIdx >= steps.length) return stepIdx;
  const target = steps[stepIdx];
  const mag = Math.hypot(sx, sy);
  if (mag >= 0.52) {
    const nx = sx / mag;
    const ny = sy / mag;
    const tLen = Math.hypot(target[0], target[1]) || 1;
    const dot = nx * (target[0] / tLen) + ny * (target[1] / tLen);
    if (dot >= 0.72) {
      return stepIdx + 1;
    }
  }
  return stepIdx;
}

/**
 * Pure state-machine step for Gamepad tricks (Left-Stick rotations/flicks,
 * Dual-Stick Left + Right gestures for advanced tricks, and legacy chords).
 * Returns { matched: boolean, activity: boolean }.
 */
export function evaluateGamepadTrickState(trick, gpState, snapshot) {
  const spec = trick?.gamepad;
  if (!spec || !snapshot?.connected) {
    return { matched: false, activity: false };
  }

  const buttons = snapshot.buttons || {};
  const lx = snapshot.lx ?? 0;
  const ly = snapshot.ly ?? 0;
  const rx = snapshot.rx ?? 0;
  const ry = snapshot.ry ?? 0;
  const lMag = Math.hypot(lx, ly);
  const rMag = Math.hypot(rx, ry);
  gpState.lx = lx;
  gpState.ly = ly;
  gpState.rx = rx;
  gpState.ry = ry;

  const anyBtn = Object.values(buttons).some(Boolean);
  const activity = anyBtn || lMag > 0.35 || rMag > 0.35;

  if (spec.type === "stick") {
    const hasHold = Array.isArray(spec.holdGroup) && spec.holdGroup.length > 0;
    const holdMet = !hasHold || groupPressed(buttons, spec.holdGroup);
    gpState.holdMet = holdMet;

    if (!holdMet) {
      return { matched: false, activity };
    }

    const useRight = spec.stick === "right";
    const sx = useRight ? rx : lx;
    const sy = useRight ? ry : ly;
    const steps = spec.steps || [];
    gpState.stickStep = advanceStickSteps(steps, gpState.stickStep ?? 0, sx, sy);
    return { matched: gpState.stickStep >= steps.length, activity };
  }

  if (spec.type === "dual-stick") {
    const leftSteps = spec.left?.steps || [];
    const rightSteps = spec.right?.steps || [];
    gpState.leftStep = advanceStickSteps(leftSteps, gpState.leftStep ?? 0, lx, ly);
    gpState.rightStep = advanceStickSteps(rightSteps, gpState.rightStep ?? 0, rx, ry);
    const matched =
      leftSteps.length > 0 &&
      rightSteps.length > 0 &&
      gpState.leftStep >= leftSteps.length &&
      gpState.rightStep >= rightSteps.length;
    return { matched, activity };
  }

  if (spec.type === "chord") {
    const groups = spec.groups || [];
    const met = groups.map((g) => groupPressed(buttons, g));
    gpState.groupMet = met;

    // Prevent falsely completing if every required button was already held at window open
    if (!gpState.chordArmed) {
      if (!met.every(Boolean)) {
        gpState.chordArmed = true;
      } else {
        return { matched: false, activity };
      }
    }

    if (met.length > 0 && met.every(Boolean)) {
      return { matched: true, activity: true };
    }
    return { matched: false, activity };
  }

  return { matched: false, activity };
}

/**
 * Score a candidate polyline against a pre-normalized template polyline.
 * Returns { score: 0..1, distScore, dirScore }.
 */
export function scoreStrokeAgainstTemplate(rawUserPoints, templateNormalizedPts) {
  if (!rawUserPoints || rawUserPoints.length < 3) {
    return { score: 0, distScore: 0, dirScore: 0 };
  }
  const resampled = resample(rawUserPoints, RESAMPLE_COUNT);
  const norm = normalizePreserveAspect(resampled);

  let distSum = 0;
  for (let i = 0; i < RESAMPLE_COUNT; i += 1) {
    distSum += Math.hypot(
      norm[i][0] - templateNormalizedPts[i][0],
      norm[i][1] - templateNormalizedPts[i][1]
    );
  }
  const avgDist = distSum / RESAMPLE_COUNT;
  const distScore = Math.max(0, Math.min(1, 1 - avgDist / 0.85));

  let cosSum = 0;
  let validSegs = 0;
  for (let i = 0; i < RESAMPLE_COUNT - 1; i += 1) {
    const ux = norm[i + 1][0] - norm[i][0];
    const uy = norm[i + 1][1] - norm[i][1];
    const tx = templateNormalizedPts[i + 1][0] - templateNormalizedPts[i][0];
    const ty = templateNormalizedPts[i + 1][1] - templateNormalizedPts[i][1];
    const uLen = Math.hypot(ux, uy);
    const tLen = Math.hypot(tx, ty);
    if (uLen < 1e-4 || tLen < 1e-4) continue;
    cosSum += (ux * tx + uy * ty) / (uLen * tLen);
    validSegs += 1;
  }
  const avgCos = validSegs > 0 ? cosSum / validSegs : 0;
  const dirScore = Math.max(0, Math.min(1, (avgCos + 0.2) / 1.2));

  return {
    score: 0.55 * distScore + 0.45 * dirScore,
    distScore,
    dirScore,
  };
}

/**
 * Unified trick recognizer listening simultaneously to:
 *   - Touch/Mouse 1-finger & 2-finger gesture drawing
 *   - Keyboard directional key sequences (Arrows / WASD)
 *   - Controller (Gamepad) Right-Stick flicks & shoulder/face chords
 */
export function createGestureRecognizer({
  canvasEl,
  targetEl,
  onMatch,
  onStrokeUpdate,
  onPathLocked,
  onExtendTimer,
  onInputProgress,
  onInputDetected,
  onStepOk,
  onStepErr,
  isKeyboardAssistEnabled = () => false,
}) {
  const inputEl = targetEl || canvasEl;
  let activeTrick = null;
  let guideRect = null;
  let resolved = false;
  let isDesktopSequential = false;
  let activePointers = new Map();
  let lockedPaths = new Set();
  let pointerTypeSeen = "touch";
  let lastMatchedScores = null;

  // Keyboard sequence state
  let keyIndex = 0;
  let keyErrorTimer = 0;

  // Gamepad trick state
  let gpState = {
    stickStep: 0,
    leftStep: 0,
    rightStep: 0,
    lx: 0,
    ly: 0,
    rx: 0,
    ry: 0,
    holdMet: false,
    groupMet: [],
    chordArmed: false,
  };

  const emitProgress = () => {
    onInputProgress?.({
      keyIndex,
      keyErrorTimer,
      gpStickStep: gpState.stickStep,
      gpLeftStep: gpState.leftStep,
      gpRightStep: gpState.rightStep,
      gpLx: gpState.lx,
      gpLy: gpState.ly,
      gpRx: gpState.rx,
      gpRy: gpState.ry,
      gpHoldMet: gpState.holdMet,
      gpGroupMet: gpState.groupMet,
    });
  };

  const resetAltState = () => {
    keyIndex = 0;
    keyErrorTimer = 0;
    gpState = {
      stickStep: 0,
      leftStep: 0,
      rightStep: 0,
      lx: 0,
      ly: 0,
      rx: 0,
      ry: 0,
      holdMet: false,
      groupMet: [],
      chordArmed: false,
    };
    emitProgress();
  };

  const toLocalNorm = (clientX, clientY) => {
    if (!guideRect) return [0, 0];
    return [
      (clientX - guideRect.cx) / guideRect.half,
      (clientY - guideRect.cy) / guideRect.half,
    ];
  };

  const assignPathIndex = (normPt) => {
    if (!activeTrick || activeTrick.fingers === 1) return 0;

    const taken = new Set(lockedPaths);
    for (const p of activePointers.values()) taken.add(p.pathIndex);

    const available = [0, 1].filter((idx) => !taken.has(idx));
    if (available.length === 0) return 0;
    if (available.length === 1) return available[0];

    let bestIdx = available[0];
    let bestDist = Infinity;
    for (const idx of available) {
      const start = activeTrick.rawPaths[idx][0];
      const d = Math.hypot(normPt[0] - start[0], normPt[1] - start[1]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    }
    return bestIdx;
  };

  const tryMatchSingle = (entry, isUp = false) => {
    if (!activeTrick || resolved) return false;
    const pts = entry.points;
    if (pts.length < 4) return false;

    const templateRaw = activeTrick.rawPaths[entry.pathIndex];
    const templateNorm = activeTrick.normalizedPaths[entry.pathIndex];
    const expectedLen = pathLength(templateRaw);
    const userLen = pathLength(pts);
    const endTarget = templateRaw[templateRaw.length - 1];
    const lastPt = pts[pts.length - 1];
    const nearEnd = Math.hypot(lastPt[0] - endTarget[0], lastPt[1] - endTarget[1]) < 0.56;

    if (!isUp && (userLen < expectedLen * 0.72 || !nearEnd)) {
      return false;
    }

    const res = scoreStrokeAgainstTemplate(pts, templateNorm);
    const pass = res.score >= activeTrick.threshold && res.dirScore >= 0.48;
    if (pass) {
      lastMatchedScores = [res.score];
      resolved = true;
      onMatch?.(activeTrick, { scores: lastMatchedScores, source: "touch" });
      return true;
    }
    return false;
  };

  const tryMatchTwoFinger = () => {
    if (!activeTrick || resolved || activeTrick.fingers !== 2) return false;
    const entries = Array.from(activePointers.values());
    const byPath = new Map();
    for (const e of entries) byPath.set(e.pathIndex, e);

    if (byPath.has(0) && byPath.has(1)) {
      const e0 = byPath.get(0);
      const e1 = byPath.get(1);
      if (e0.points.length < 4 || e1.points.length < 4) return false;
      const r0 = scoreStrokeAgainstTemplate(e0.points, activeTrick.normalizedPaths[0]);
      const r1 = scoreStrokeAgainstTemplate(e1.points, activeTrick.normalizedPaths[1]);
      if (
        r0.score >= activeTrick.threshold &&
        r1.score >= activeTrick.threshold &&
        r0.dirScore >= 0.45 &&
        r1.dirScore >= 0.45
      ) {
        const end0 = activeTrick.rawPaths[0][activeTrick.rawPaths[0].length - 1];
        const end1 = activeTrick.rawPaths[1][activeTrick.rawPaths[1].length - 1];
        const last0 = e0.points[e0.points.length - 1];
        const last1 = e1.points[e1.points.length - 1];
        const lenOk =
          pathLength(e0.points) >= pathLength(activeTrick.rawPaths[0]) * 0.68 &&
          pathLength(e1.points) >= pathLength(activeTrick.rawPaths[1]) * 0.68;
        if (
          lenOk &&
          Math.hypot(last0[0] - end0[0], last0[1] - end0[1]) < 0.62 &&
          Math.hypot(last1[0] - end1[0], last1[1] - end1[1]) < 0.62
        ) {
          resolved = true;
          lastMatchedScores = [r0.score, r1.score];
          onMatch?.(activeTrick, { scores: lastMatchedScores, source: "touch" });
          return true;
        }
      }
    }

    return false;
  };

  const emitActiveStrokes = () => {
    onStrokeUpdate?.(activePointers, lockedPaths);
  };

  const onPointerDown = (e) => {
    if (!activeTrick || resolved) return;
    if (e.target?.closest?.('button, a, [role="radio"], [role="slider"], dialog, [role="dialog"]')) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;

    pointerTypeSeen = e.pointerType || "touch";
    if (pointerTypeSeen === "touch" || pointerTypeSeen === "pen") {
      onInputDetected?.("touch");
    }
    if (pointerTypeSeen === "mouse" && activeTrick.fingers === 2) {
      isDesktopSequential = true;
    }

    const pt = toLocalNorm(e.clientX, e.clientY);
    const pathIndex = assignPathIndex(pt);
    activePointers.set(e.pointerId, {
      pointerId: e.pointerId,
      pathIndex,
      points: [pt],
      startTime: performance.now(),
    });
    emitActiveStrokes();
  };

  const onPointerMove = (e) => {
    if (!activeTrick || resolved) return;
    const entry = activePointers.get(e.pointerId);
    if (!entry) return;

    const pt = toLocalNorm(e.clientX, e.clientY);
    const last = entry.points[entry.points.length - 1];
    if (Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 0.025) return;

    entry.points.push(pt);
    emitActiveStrokes();

    if (activeTrick.fingers === 1) {
      tryMatchSingle(entry, false);
    } else if (isDesktopSequential) {
      const res = scoreStrokeAgainstTemplate(
        entry.points,
        activeTrick.normalizedPaths[entry.pathIndex]
      );
      const tmpl = activeTrick.rawPaths[entry.pathIndex];
      const end = tmpl[tmpl.length - 1];
      const nearEnd = Math.hypot(pt[0] - end[0], pt[1] - end[1]) < 0.56;
      if (
        nearEnd &&
        pathLength(entry.points) >= pathLength(tmpl) * 0.72 &&
        res.score >= activeTrick.threshold &&
        res.dirScore >= 0.45
      ) {
        lockedPaths.add(entry.pathIndex);
        activePointers.delete(e.pointerId);
        onPathLocked?.(entry.pathIndex, lockedPaths);
        if (lockedPaths.size === 1) {
          onExtendTimer?.(0.65);
          onStepOk?.();
        }
        emitActiveStrokes();
        if (lockedPaths.size >= 2) {
          resolved = true;
          onMatch?.(activeTrick, { sequential: true, source: "touch" });
        }
      }
    } else {
      tryMatchTwoFinger();
    }
  };

  const onPointerUp = (e) => {
    if (!activeTrick || resolved) return;
    const entry = activePointers.get(e.pointerId);
    if (!entry) return;

    if (activeTrick.fingers === 1) {
      if (isKeyboardAssistEnabled() && entry.points.length <= 2) {
        resolved = true;
        onMatch?.(activeTrick, { assist: true, source: "touch" });
      } else {
        tryMatchSingle(entry, true);
      }
    } else if (isDesktopSequential) {
      const res = scoreStrokeAgainstTemplate(
        entry.points,
        activeTrick.normalizedPaths[entry.pathIndex]
      );
      if (res.score >= activeTrick.threshold && res.dirScore >= 0.45) {
        lockedPaths.add(entry.pathIndex);
        onPathLocked?.(entry.pathIndex, lockedPaths);
        if (lockedPaths.size === 1) {
          onExtendTimer?.(0.65);
          onStepOk?.();
        }
        if (lockedPaths.size >= 2) {
          resolved = true;
          onMatch?.(activeTrick, { sequential: true, source: "touch" });
        }
      }
    } else {
      tryMatchTwoFinger();
    }

    activePointers.delete(e.pointerId);
    emitActiveStrokes();
  };

  const onKeyDown = (e) => {
    if (!activeTrick || resolved || e.repeat) return;
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if (e.code === "Space" || e.code === "Enter") {
      if (isKeyboardAssistEnabled()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        onInputDetected?.("keyboard");
        resolved = true;
        onMatch?.(activeTrick, { assist: true, source: "keyboard" });
      } else if (e.code === "Space") {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      return;
    }

    const dir = keyCodeToDir(e.code);
    if (!dir) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    onInputDetected?.("keyboard");

    const seq = activeTrick.keySeq || [];
    if (!seq.length) return;

    if (dir === seq[keyIndex]) {
      keyIndex += 1;
      keyErrorTimer = 0;
      emitProgress();
      if (keyIndex >= seq.length) {
        resolved = true;
        onMatch?.(activeTrick, { source: "keyboard" });
      } else {
        onStepOk?.();
      }
    } else {
      keyErrorTimer = 0.24;
      emitProgress();
      onStepErr?.();
    }
  };

  const pollGamepad = (snapshot, realDt = 1 / 60) => {
    if (keyErrorTimer > 0) {
      keyErrorTimer = Math.max(0, keyErrorTimer - realDt);
      emitProgress();
    }
    if (!activeTrick || resolved || !snapshot?.connected) return;

    if (isKeyboardAssistEnabled() && snapshot.rising?.a) {
      onInputDetected?.("gamepad");
      resolved = true;
      onMatch?.(activeTrick, { assist: true, source: "gamepad" });
      return;
    }

    const prevStickStep = gpState.stickStep;
    const prevLeftStep = gpState.leftStep;
    const prevRightStep = gpState.rightStep;
    const { matched, activity } = evaluateGamepadTrickState(activeTrick, gpState, snapshot);
    if (activity) onInputDetected?.("gamepad");
    emitProgress();
    if (matched) {
      resolved = true;
      onMatch?.(activeTrick, { source: "gamepad" });
    } else if (
      gpState.stickStep > prevStickStep ||
      gpState.leftStep > prevLeftStep ||
      gpState.rightStep > prevRightStep
    ) {
      onStepOk?.();
    }
  };

  inputEl.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);
  window.addEventListener("keydown", onKeyDown);

  const begin = (trick, rect) => {
    activeTrick = trick;
    guideRect = rect;
    resolved = false;
    activePointers.clear();
    lockedPaths.clear();
    lastMatchedScores = null;
    isDesktopSequential =
      trick.fingers === 2 &&
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(pointer: fine)")?.matches);
    resetAltState();
    emitActiveStrokes();
    return { sequential: isDesktopSequential };
  };

  const setGuideRect = (rect) => {
    guideRect = rect;
  };

  const cancel = () => {
    activeTrick = null;
    resolved = false;
    activePointers.clear();
    lockedPaths.clear();
    resetAltState();
    emitActiveStrokes();
  };

  const dispose = () => {
    cancel();
    inputEl.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    window.removeEventListener("keydown", onKeyDown);
  };

  return {
    begin,
    setGuideRect,
    pollGamepad,
    cancel,
    isSequentialMode: () => isDesktopSequential,
    getPointerType: () => pointerTypeSeen,
    dispose,
  };
}
