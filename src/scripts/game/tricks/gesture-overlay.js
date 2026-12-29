const DIR_ARROW = {
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
};

/**
 * Full-viewport DPR-scaled 2D Canvas overlay rendering the slow-mo trick prompt
 * tailored automatically to the active input modality:
 *   - "touch": dashed ghost paths, pulsing start dots, beads, live ink trails
 *   - "keyboard": monochrome directional keycap sequence (Arrows / WASD)
 *   - "gamepad": Left-Stick rotation dial or Dual-Stick (L + R) rotation dials
 */
export function createGestureOverlay(canvasEl) {
  const ctx = canvasEl.getContext("2d");
  let activeTrick = null;
  let stageNum = 1;
  let maxSec = 1.6;
  let remainingSec = 1.6;
  let animTime = 0;
  let sequential = false;
  let assistMode = false;
  let inputMode = "touch"; // "touch" | "keyboard" | "gamepad"
  let inputProgress = {
    keyIndex: 0,
    keyErrorTimer: 0,
    gpStickStep: 0,
    gpLeftStep: 0,
    gpRightStep: 0,
    gpLx: 0,
    gpLy: 0,
    gpRx: 0,
    gpRy: 0,
    gpHoldMet: false,
    gpGroupMet: [],
  };
  let flashTimer = 0;
  let flashLabel = "";
  let currentPointers = new Map();
  let lockedPaths = new Set();

  let width = 1;
  let height = 1;
  let guideRect = { cx: 0, cy: 0, radius: 110, half: 90 };

  const computeGuideRect = () => {
    const size = Math.max(206, Math.min(286, Math.min(width * 0.62, height * 0.36)));
    const radius = size * 0.5;
    guideRect = {
      cx: width * 0.5,
      cy: Math.min(height - radius - 42, height * 0.66),
      radius,
      half: radius * 0.78,
    };
  };

  const resize = () => {
    width = Math.max(1, canvasEl.clientWidth || window.innerWidth);
    height = Math.max(1, canvasEl.clientHeight || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasEl.width = Math.round(width * dpr);
    canvasEl.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    computeGuideRect();
  };

  const resizeObs = new ResizeObserver(resize);
  resizeObs.observe(canvasEl);
  resize();

  const toScreen = (pt) => [
    guideRect.cx + pt[0] * guideRect.half,
    guideRect.cy + pt[1] * guideRect.half,
  ];

  const drawPill = (label, cx, cy, solid = true) => {
    ctx.save();
    ctx.font = '700 12px "proxima-vara", sans-serif';
    const textW = ctx.measureText(label).width;
    const padX = 12;
    const h = 24;
    const w = textW + padX * 2;
    const r = h * 0.5;
    const x = cx - w * 0.5;
    const y = cy - h * 0.5;

    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = solid ? "#ffffff" : "rgba(9, 9, 12, 0.85)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();

    ctx.fillStyle = solid ? "#09090c" : "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, cx, cy + 0.5);
    ctx.restore();
  };

  const show = (trick, opts = {}) => {
    activeTrick = trick;
    stageNum = opts.stage ?? 1;
    maxSec = opts.maxRealSec ?? 1.6;
    remainingSec = maxSec;
    sequential = Boolean(opts.sequential);
    assistMode = Boolean(opts.assistMode);
    if (opts.inputMode) inputMode = opts.inputMode;
    animTime = 0;
    currentPointers = new Map();
    lockedPaths = new Set();
    canvasEl.style.pointerEvents = "auto";
    canvasEl.style.touchAction = "none";
    canvasEl.setAttribute("aria-hidden", "false");
    resize();
    return guideRect;
  };

  const setInputMode = (mode) => {
    if (mode === "touch" || mode === "keyboard" || mode === "gamepad") {
      inputMode = mode;
    }
  };

  const setInputProgress = (progress) => {
    if (progress) inputProgress = progress;
  };

  const extendTimer = (extraSec = 0.6) => {
    remainingSec += extraSec;
    maxSec = Math.max(maxSec, remainingSec);
  };

  const setStrokes = (pointersMap, lockedSet) => {
    currentPointers = pointersMap || new Map();
    lockedPaths = lockedSet || new Set();
  };

  const triggerMatchFlash = (label) => {
    flashTimer = 0.42;
    flashLabel = label || (activeTrick?.shortLabel ?? "TRICK!");
    activeTrick = null;
    canvasEl.style.pointerEvents = "none";
    canvasEl.style.touchAction = "";
    canvasEl.setAttribute("aria-hidden", "true");
  };

  const hide = () => {
    activeTrick = null;
    currentPointers = new Map();
    lockedPaths = new Set();
    canvasEl.style.pointerEvents = "none";
    canvasEl.style.touchAction = "";
    canvasEl.setAttribute("aria-hidden", "true");
  };

  const drawKeyboardPrompt = (cx, cy, radius) => {
    const seq = activeTrick.keySeq || [];
    const { keyIndex = 0, keyErrorTimer = 0 } = inputProgress;

    if (assistMode) {
      drawPill("SPACE", cx, cy, true);
      return;
    }

    const count = seq.length;
    const rows = count > 4 ? [seq.slice(0, 3), seq.slice(3)] : [seq];
    const capSize = count >= 4 ? 42 : 48;
    const gap = 9;
    let globalIdx = 0;

    const totalH = rows.length * capSize + (rows.length - 1) * gap;
    let rowY = cy - totalH * 0.5;

    for (let r = 0; r < rows.length; r += 1) {
      const row = rows[r];
      const rowW = row.length * capSize + (row.length - 1) * gap;
      let x = cx - rowW * 0.5;

      for (let c = 0; c < row.length; c += 1) {
        const dir = row[c];
        const done = globalIdx < keyIndex;
        const active = globalIdx === keyIndex;
        const shakeX =
          active && keyErrorTimer > 0 ? Math.sin(keyErrorTimer * 55) * 6 : 0;

        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x + shakeX, rowY, capSize, capSize, 10);
        if (done) {
          ctx.fillStyle = "#ffffff";
          ctx.strokeStyle = "#ffffff";
        } else if (active) {
          ctx.fillStyle = "rgba(255, 226, 122, 0.16)";
          ctx.strokeStyle = keyErrorTimer > 0 ? "#ff6b6b" : "#ffe27a";
          ctx.shadowColor = keyErrorTimer > 0 ? "rgba(255,107,107,0.7)" : "rgba(255,226,122,0.7)";
          ctx.shadowBlur = 10;
        } else {
          ctx.fillStyle = "rgba(9, 9, 12, 0.78)";
          ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
        }
        ctx.lineWidth = active ? 3 : 2;
        ctx.fill();
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.font = `800 ${capSize * 0.52}px "proxima-vara", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = done ? "#09090c" : active ? "#ffe27a" : "rgba(255,255,255,0.85)";
        ctx.fillText(DIR_ARROW[dir] || dir, x + shakeX + capSize * 0.5, rowY + capSize * 0.52);
        ctx.restore();

        x += capSize + gap;
        globalIdx += 1;
      }
      rowY += capSize + gap;
    }

    ctx.save();
    ctx.font = '600 11px "proxima-vara", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(255, 255, 255, 0.65)";
    ctx.fillText("or draw with mouse", cx, cy + radius * 0.62);
    ctx.restore();
  };

  const drawStickDial = (dialCx, dialCy, dialR, { label, steps, currentStep, sx, sy, stepLabels }) => {
    const doneAll = steps.length > 0 && currentStep >= steps.length;

    ctx.save();
    // Outer stick dial
    ctx.beginPath();
    ctx.arc(dialCx, dialCy, dialR, 0, Math.PI * 2);
    ctx.fillStyle = doneAll ? "rgba(255, 226, 122, 0.16)" : "rgba(9, 9, 12, 0.68)";
    ctx.fill();
    ctx.lineWidth = doneAll ? 3.5 : 2;
    ctx.strokeStyle = doneAll ? "#ffe27a" : "rgba(255, 255, 255, 0.45)";
    if (doneAll) {
      ctx.shadowColor = "rgba(255, 226, 122, 0.7)";
      ctx.shadowBlur = 10;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Subtle stick label ("L" / "R") in center
    if (label) {
      ctx.font = `800 ${Math.max(12, Math.round(dialR * 0.34))}px "proxima-vara", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = doneAll ? "#ffe27a" : "rgba(255, 255, 255, 0.28)";
      ctx.fillText(label, dialCx, dialCy + 0.5);
    }

    // Connected dashed guide path between waypoints in rotation order
    if (steps.length > 1) {
      ctx.beginPath();
      ctx.setLineDash([5, 4]);
      const p0 = [
        dialCx + steps[0][0] * (dialR * 0.84),
        dialCy + steps[0][1] * (dialR * 0.84),
      ];
      ctx.moveTo(p0[0], p0[1]);
      for (let i = 1; i < steps.length; i += 1) {
        ctx.lineTo(
          dialCx + steps[i][0] * (dialR * 0.84),
          dialCy + steps[i][1] * (dialR * 0.84)
        );
      }
      ctx.strokeStyle = doneAll ? "rgba(255, 226, 122, 0.85)" : "rgba(255, 255, 255, 0.28)";
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Active dashed guide segment to next waypoint
    const activeTarget = steps[currentStep];
    if (activeTarget) {
      const fromPt =
        currentStep > 0
          ? [
              dialCx + steps[currentStep - 1][0] * (dialR * 0.84),
              dialCy + steps[currentStep - 1][1] * (dialR * 0.84),
            ]
          : [dialCx, dialCy];
      const toPt = [
        dialCx + activeTarget[0] * (dialR * 0.84),
        dialCy + activeTarget[1] * (dialR * 0.84),
      ];
      ctx.beginPath();
      ctx.setLineDash([5, 4]);
      ctx.moveTo(fromPt[0], fromPt[1]);
      ctx.lineTo(toPt[0], toPt[1]);
      ctx.strokeStyle = "#ffe27a";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Waypoint markers around rim
    for (let i = 0; i < steps.length; i += 1) {
      const wx = dialCx + steps[i][0] * (dialR * 0.84);
      const wy = dialCy + steps[i][1] * (dialR * 0.84);
      const done = i < currentStep;
      const active = i === currentStep;
      const pulse = active ? 1 + Math.sin(animTime * 8) * 0.22 : 1;
      const baseR = dialR < 45 ? 5.5 : 8;

      ctx.beginPath();
      ctx.arc(wx, wy, (active ? baseR + 2 : baseR) * pulse, 0, Math.PI * 2);
      ctx.fillStyle = done ? "#ffffff" : active ? "#ffe27a" : "rgba(255,255,255,0.34)";
      ctx.fill();
    }

    // Live analog stick dot
    const mag = Math.min(1, Math.hypot(sx, sy));
    const ang = Math.atan2(sy, sx);
    const dotX = dialCx + Math.cos(ang) * mag * dialR;
    const dotY = dialCy + Math.sin(ang) * mag * dialR;
    ctx.beginPath();
    ctx.arc(dotX, dotY, dialR < 45 ? 6 : 8, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "rgba(255,255,255,0.85)";
    ctx.shadowBlur = 8;
    ctx.fill();
    ctx.restore();

    if (stepLabels?.length) {
      ctx.save();
      ctx.font = `700 ${dialR < 45 ? 11 : 13}px "proxima-vara", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = doneAll ? "#ffe27a" : "rgba(255,255,255,0.9)";
      ctx.fillText(stepLabels.join("→"), dialCx, dialCy + dialR + (dialR < 45 ? 15 : 18));
      ctx.restore();
    }
  };

  const drawGamepadPrompt = (cx, cy, radius) => {
    const spec = activeTrick.gamepad;
    if (assistMode || !spec) {
      drawPill("A / ✕", cx, cy, true);
      return;
    }

    const {
      gpStickStep = 0,
      gpLeftStep = 0,
      gpRightStep = 0,
      gpLx = 0,
      gpLy = 0,
      gpRx = 0,
      gpRy = 0,
      gpHoldMet = false,
      gpGroupMet = [],
    } = inputProgress;

    if (spec.type === "stick") {
      const dialR = guideRect.half * 0.68;
      const dialCy = spec.holdLabel ? cy + 8 : cy - 6;

      if (spec.holdLabel) {
        drawPill(spec.holdLabel, cx, dialCy - dialR - 22, gpHoldMet);
      }

      const useRight = spec.stick === "right";
      drawStickDial(cx, dialCy, dialR, {
        label: useRight ? "R" : "L",
        steps: spec.steps || [],
        currentStep: gpStickStep,
        sx: useRight ? gpRx : gpLx,
        sy: useRight ? gpRy : gpLy,
        stepLabels: spec.stepLabels || [],
      });
      return;
    }

    if (spec.type === "dual-stick") {
      const dialR = Math.max(30, Math.min(44, radius * 0.34));
      const dialOffset = Math.min(radius * 0.46, dialR + 10);
      const dialCy = cy - 8;

      drawStickDial(cx - dialOffset, dialCy, dialR, {
        label: "L",
        steps: spec.left?.steps || [],
        currentStep: gpLeftStep,
        sx: gpLx,
        sy: gpLy,
        stepLabels: spec.left?.stepLabels || [],
      });
      drawStickDial(cx + dialOffset, dialCy, dialR, {
        label: "R",
        steps: spec.right?.steps || [],
        currentStep: gpRightStep,
        sx: gpRx,
        sy: gpRy,
        stepLabels: spec.right?.stepLabels || [],
      });
      return;
    }

    if (spec.type === "chord") {
      const labels = spec.labels || [];
      const spacing = 42;
      const startY = cy - ((labels.length - 1) * spacing) * 0.5;
      for (let i = 0; i < labels.length; i += 1) {
        const py = startY + i * spacing;
        drawPill(labels[i], cx, py, Boolean(gpGroupMet[i]));
        if (i < labels.length - 1) {
          ctx.save();
          ctx.font = '700 14px "proxima-vara", sans-serif';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "rgba(255,255,255,0.72)";
          ctx.fillText("+", cx, py + spacing * 0.5);
          ctx.restore();
        }
      }
    }
  };

  const drawTouchPrompt = () => {
    const beadU = (animTime % 1.15) / 1.15;
    for (let pIdx = 0; pIdx < activeTrick.rawPaths.length; pIdx += 1) {
      const pts = activeTrick.rawPaths[pIdx];
      const isLocked = lockedPaths.has(pIdx);

      ctx.save();
      ctx.beginPath();
      const s0 = toScreen(pts[0]);
      ctx.moveTo(s0[0], s0[1]);
      for (let i = 1; i < pts.length; i += 1) {
        const sp = toScreen(pts[i]);
        ctx.lineTo(sp[0], sp[1]);
      }
      ctx.strokeStyle = isLocked ? "#ffe27a" : "rgba(255, 255, 255, 0.52)";
      ctx.lineWidth = isLocked ? 7 : 6;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (!isLocked) ctx.setLineDash([11, 9]);
      ctx.stroke();
      ctx.setLineDash([]);

      if (!isLocked) {
        const pulse = 1 + Math.sin(animTime * 8) * 0.2;
        ctx.beginPath();
        ctx.arc(s0[0], s0[1], 10 * pulse, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(s0[0], s0[1], 15 * pulse, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
        ctx.lineWidth = 2;
        ctx.stroke();

        const idxF = beadU * (pts.length - 1);
        const i0 = Math.floor(idxF);
        const i1 = Math.min(pts.length - 1, i0 + 1);
        const lt = idxF - i0;
        const bx = pts[i0][0] + (pts[i1][0] - pts[i0][0]) * lt;
        const by = pts[i0][1] + (pts[i1][1] - pts[i0][1]) * lt;
        const bs = toScreen([bx, by]);
        ctx.beginPath();
        ctx.arc(bs[0], bs[1], 7, 0, Math.PI * 2);
        ctx.fillStyle = "#ffe27a";
        ctx.fill();
      }
      ctx.restore();
    }

    for (const entry of currentPointers.values()) {
      const pts = entry.points;
      if (pts.length < 2) continue;
      ctx.save();
      ctx.beginPath();
      const first = toScreen(pts[0]);
      ctx.moveTo(first[0], first[1]);
      for (let i = 1; i < pts.length; i += 1) {
        const p = toScreen(pts[i]);
        ctx.lineTo(p[0], p[1]);
      }
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 8;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.shadowColor = "rgba(255, 255, 255, 0.8)";
      ctx.shadowBlur = 10;
      ctx.stroke();
      ctx.restore();
    }
  };

  const update = (realDt) => {
    animTime += realDt;
    if (flashTimer > 0) flashTimer = Math.max(0, flashTimer - realDt);
    if (activeTrick) {
      remainingSec = Math.max(0, remainingSec - realDt);
    }

    ctx.clearRect(0, 0, width, height);

    if (flashTimer > 0) {
      const p = 1 - flashTimer / 0.42;
      const alpha = Math.max(0, 1 - p);
      ctx.save();
      ctx.beginPath();
      ctx.arc(guideRect.cx, guideRect.cy, guideRect.radius * (0.95 + p * 0.42), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(1, 6 * (1 - p));
      ctx.stroke();

      ctx.font = '800 22px "proxima-vara", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, alpha * 1.4).toFixed(3)})`;
      ctx.shadowColor = "rgba(0,0,0,0.65)";
      ctx.shadowBlur = 10;
      ctx.fillText(flashLabel, guideRect.cx, guideRect.cy - 8 * p);
      ctx.restore();
    }

    if (!activeTrick) return;

    const { cx, cy, radius } = guideRect;

    // 1. Dark radial scrim disk + timer ring
    ctx.save();
    const grad = ctx.createRadialGradient(cx, cy, radius * 0.25, cx, cy, radius * 1.08);
    grad.addColorStop(0, "rgba(9, 9, 12, 0.78)");
    grad.addColorStop(0.84, "rgba(9, 9, 12, 0.62)");
    grad.addColorStop(1, "rgba(9, 9, 12, 0.0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.08, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, radius - 4, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.lineWidth = 4;
    ctx.stroke();

    const frac = maxSec > 0 ? Math.max(0, Math.min(1, remainingSec / maxSec)) : 0;
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 4, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * frac);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();

    // 2. Top badges tailored to input modality
    const titleY = cy - radius - 22;
    ctx.save();
    ctx.font = '800 18px "proxima-vara", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "rgba(0,0,0,0.75)";
    ctx.shadowBlur = 8;
    ctx.fillText(activeTrick.shortLabel, cx, titleY);
    ctx.restore();

    if (inputMode === "keyboard") {
      drawPill(assistMode ? "PRESS SPACE" : "ARROWS / WASD", cx, titleY - 26, true);
    } else if (inputMode === "gamepad") {
      drawPill(
        assistMode ? "PRESS A / ✕" : activeTrick.gamepad?.badge || "CONTROLLER",
        cx,
        titleY - 26,
        true
      );
    } else if (activeTrick.fingers === 2) {
      const badge = sequential
        ? lockedPaths.size === 0
          ? "STROKE 1 OF 2"
          : "STROKE 2 OF 2"
        : "2 FINGERS";
      drawPill(badge, cx, titleY - 26, !sequential || lockedPaths.size > 0);
    } else if (stageNum === 2) {
      drawPill("AIR COMBO", cx, titleY - 26, false);
    } else if (assistMode) {
      drawPill("TAP / SPACE", cx, titleY - 26, true);
    }

    // 3. Modality-specific inner prompt
    if (inputMode === "keyboard") {
      drawKeyboardPrompt(cx, cy, radius);
    } else if (inputMode === "gamepad") {
      drawGamepadPrompt(cx, cy, radius);
    } else {
      drawTouchPrompt();
    }
  };

  const dispose = () => {
    resizeObs.disconnect();
    hide();
  };

  return {
    show,
    hide,
    update,
    setInputMode,
    setInputProgress,
    extendTimer,
    setStrokes,
    triggerMatchFlash,
    getGuideRect: () => guideRect,
    getRemainingSec: () => remainingSec,
    dispose,
  };
}
