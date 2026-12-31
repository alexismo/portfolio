const SVG_NS = "http://www.w3.org/2000/svg";
const VIEW_SIZE = 240;
const VIEW_CENTER = 120;
const VIEW_HALF = 100.8; // 120 * 0.84 -> exact match to guideRect.half = radius * 0.84
const RING_RADIUS = 112;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const FLASH_DURATION = 0.42;

const DIR_DEG = {
  up: 0,
  right: 90,
  down: 180,
  left: -90,
};

const KEYCAP_ARROW_COLORS = {
  done: { fill: "#05070b", stroke: "#05070b", hi: "#2a2010" },
  active: { fill: "#ffffff", stroke: "#05070b", hi: "#ffd43b" },
  idle: { fill: "#e6eef6", stroke: "#05070b", hi: "#ffffff" },
};

function buildKeycapArrowSvg(dir, state = "idle") {
  const deg = DIR_DEG[dir] ?? 0;
  const { fill, stroke, hi } = KEYCAP_ARROW_COLORS[state] || KEYCAP_ARROW_COLORS.idle;
  const svg = svgEl("svg", {
    class: "skate-trick-keycap-svg",
    viewBox: "0 0 64 64",
    focusable: "false",
    "aria-hidden": "true",
  });
  const g = svgEl("g", { transform: `rotate(${deg} 32 32)` });
  g.append(
    svgEl("path", {
      d: "M32 7 L58 53 L32 42 L6 53 Z",
      fill,
      stroke,
      "stroke-width": 5,
      "stroke-linejoin": "round",
    }),
    svgEl("path", {
      d: "M32 13 L51 47 L32 39 Z",
      fill: hi,
      opacity: 0.24,
    })
  );
  svg.appendChild(g);
  return svg;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  return node;
}

function pointsToSvgD(pts) {
  if (!pts || pts.length === 0) return "";
  let d = "";
  for (let i = 0; i < pts.length; i += 1) {
    const x = (VIEW_CENTER + pts[i][0] * VIEW_HALF).toFixed(1);
    const y = (VIEW_CENTER + pts[i][1] * VIEW_HALF).toFixed(1);
    d += i === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`;
  }
  return d;
}

function buildDialNode(label, isSmall) {
  const size = isSmall ? 112 : 176;
  const r = isSmall ? 46 : 72;
  const c = size * 0.5;

  const wrap = el("div", `skate-trick-dial${isSmall ? " is-small" : ""}`);
  const svg = svgEl("svg", {
    class: "skate-trick-dial-svg",
    viewBox: `0 0 ${size} ${size}`,
    focusable: "false",
  });

  const bg = svgEl("circle", {
    cx: c,
    cy: c,
    r,
    fill: "rgba(11, 14, 20, 0.9)",
    stroke: "#05070b",
    "stroke-width": 10,
  });
  const rim = svgEl("circle", {
    cx: c,
    cy: c,
    r,
    fill: "none",
    stroke: "#536980",
    "stroke-width": 5,
  });
  const rimHi = svgEl("circle", {
    cx: c,
    cy: c,
    r: r - 1.5,
    fill: "none",
    stroke: "#a6bdd4",
    "stroke-width": 2,
    opacity: 0.75,
  });
  const centerLabel = svgEl("text", {
    x: c,
    y: c + 1,
    "text-anchor": "middle",
    "dominant-baseline": "central",
    class: "skate-trick-dial-letter",
    "font-size": isSmall ? 22 : 34,
  });
  centerLabel.textContent = label;

  const guideGroup = svgEl("g");
  const puckRim = svgEl("circle", {
    cx: c,
    cy: c,
    r: isSmall ? 9.5 : 12,
    fill: "#05070b",
  });
  const puck = svgEl("circle", {
    cx: c,
    cy: c,
    r: isSmall ? 7.5 : 9.5,
    fill: "#ff8a2b",
    stroke: "#ffffff",
    "stroke-width": 2.5,
  });

  svg.append(bg, rim, rimHi, centerLabel, guideGroup, puckRim, puck);
  const stepsEl = el("div", "skate-trick-dial-steps");
  wrap.append(svg, stepsEl);

  return { wrap, c, r, rim, centerLabel, guideGroup, puckRim, puck, stepsEl };
}

function updateDialNode(dial, { steps, currentStep, sx, sy, stepLabels, animTime }) {
  const doneAll = steps.length > 0 && currentStep >= steps.length;
  const ringR = dial.r * 0.8;
  dial.rim.setAttribute("stroke", doneAll ? "#ffd43b" : "#536980");
  dial.centerLabel.setAttribute("fill", doneAll ? "#ffd43b" : "rgba(166, 189, 212, 0.45)");

  while (dial.guideGroup.firstChild) dial.guideGroup.removeChild(dial.guideGroup.firstChild);

  if (steps.length > 1) {
    const d = steps
      .map((pt, i) => {
        const wx = (dial.c + pt[0] * ringR).toFixed(1);
        const wy = (dial.c + pt[1] * ringR).toFixed(1);
        return i === 0 ? `M ${wx} ${wy}` : `L ${wx} ${wy}`;
      })
      .join(" ");
    dial.guideGroup.appendChild(
      svgEl("path", {
        d,
        fill: "none",
        stroke: doneAll ? "#ffd43b" : "#536980",
        "stroke-width": 5,
        "stroke-dasharray": doneAll ? "none" : "7 5",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      })
    );
  }

  const activeTarget = steps[currentStep];
  if (activeTarget) {
    const fromX = currentStep > 0 ? dial.c + steps[currentStep - 1][0] * ringR : dial.c;
    const fromY = currentStep > 0 ? dial.c + steps[currentStep - 1][1] * ringR : dial.c;
    const toX = dial.c + activeTarget[0] * ringR;
    const toY = dial.c + activeTarget[1] * ringR;
    dial.guideGroup.appendChild(
      svgEl("line", {
        x1: fromX.toFixed(1),
        y1: fromY.toFixed(1),
        x2: toX.toFixed(1),
        y2: toY.toFixed(1),
        stroke: "#ff8a2b",
        "stroke-width": 6,
        "stroke-dasharray": "7 5",
        "stroke-linecap": "round",
      })
    );
  }

  for (let i = 0; i < steps.length; i += 1) {
    const wx = dial.c + steps[i][0] * ringR;
    const wy = dial.c + steps[i][1] * ringR;
    const done = i < currentStep;
    const active = i === currentStep;
    const pulse = active ? 1 + Math.sin(animTime * 8) * 0.2 : 1;
    const baseR = dial.r < 54 ? 7.5 : 10.5;
    dial.guideGroup.appendChild(
      svgEl("circle", {
        cx: wx.toFixed(1),
        cy: wy.toFixed(1),
        r: ((active ? baseR + 2.5 : baseR) * pulse).toFixed(1),
        fill: done ? "#ffffff" : active ? "#ffd43b" : "#536980",
        stroke: "#05070b",
        "stroke-width": active ? 3 : 2.5,
      })
    );
  }

  const mag = Math.min(1, Math.hypot(sx, sy));
  const ang = Math.atan2(sy, sx);
  const px = (dial.c + Math.cos(ang) * mag * dial.r).toFixed(1);
  const py = (dial.c + Math.sin(ang) * mag * dial.r).toFixed(1);
  dial.puckRim.setAttribute("cx", px);
  dial.puckRim.setAttribute("cy", py);
  dial.puck.setAttribute("cx", px);
  dial.puck.setAttribute("cy", py);

  const labelText = stepLabels?.length ? stepLabels.join(" → ") : "";
  dial.stepsEl.textContent = labelText;
  dial.stepsEl.classList.toggle("is-done", doneAll);
}

/**
 * THPS orange + steel-grey HTML + inline SVG slowdown & trick prompt overlay
 * mounted inside `#skate-ui-layer` so it runs through the HTML-in-Canvas PS1
 * shader (pixelation, Bayer 4x4 dither, RGB555 quantization, scanlines) with
 * full DOM/SVG fallback and unified touch, keyboard, and gamepad rendering.
 */
export function createGestureOverlay(containerEl, { onDirty } = {}) {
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
  let guideRect = { cx: 0, cy: 0, radius: 148, half: 124.32 };
  let lastKbSig = "";
  let lastGpSig = "";
  let gpNodes = null;

  // --- Build persistent THPS DOM tree once ---
  while (containerEl.firstChild) containerEl.removeChild(containerEl.firstChild);

  const slowmoFx = el("div", "skate-slowmo-fx");
  slowmoFx.hidden = true;
  const slowmoTopBar = el("div", "skate-slowmo-bar skate-slowmo-bar--top");
  const slowmoBotBar = el("div", "skate-slowmo-bar skate-slowmo-bar--bottom");
  const slowmoTag = el("div", "skate-slowmo-tag", "SLOW-MO");
  slowmoFx.append(slowmoTopBar, slowmoBotBar, slowmoTag);

  const stageEl = el("div", "skate-trick-stage");
  stageEl.hidden = true;

  const headerEl = el("div", "skate-trick-header");
  const badgeEl = el("div", "skate-trick-badge");
  const titleEl = el("div", "skate-trick-title");
  headerEl.append(badgeEl, titleEl);

  const podEl = el("div", "skate-trick-pod");

  const ringSvg = svgEl("svg", {
    class: "skate-trick-ring-svg",
    viewBox: `0 0 ${VIEW_SIZE} ${VIEW_SIZE}`,
    focusable: "false",
  });
  const bgCircle = svgEl("circle", {
    cx: VIEW_CENTER,
    cy: VIEW_CENTER,
    r: RING_RADIUS + 4,
    fill: "rgba(11, 14, 20, 0.84)",
    stroke: "#05070b",
    "stroke-width": 8,
  });
  const trackCircle = svgEl("circle", {
    cx: VIEW_CENTER,
    cy: VIEW_CENTER,
    r: RING_RADIUS,
    fill: "none",
    stroke: "#536980",
    "stroke-width": 10,
  });
  const trackHighlight = svgEl("circle", {
    cx: VIEW_CENTER,
    cy: VIEW_CENTER,
    r: RING_RADIUS + 2,
    fill: "none",
    stroke: "#a6bdd4",
    "stroke-width": 2,
    opacity: 0.72,
  });
  const timerArc = svgEl("circle", {
    cx: VIEW_CENTER,
    cy: VIEW_CENTER,
    r: RING_RADIUS,
    fill: "none",
    stroke: "#ff8a2b",
    "stroke-width": 10,
    "stroke-linecap": "round",
    "stroke-dasharray": RING_CIRCUMFERENCE.toFixed(2),
    "stroke-dashoffset": "0",
    transform: `rotate(-90 ${VIEW_CENTER} ${VIEW_CENTER})`,
  });
  const touchGroup = svgEl("g", { class: "skate-trick-touch-group" });
  ringSvg.append(bgCircle, trackCircle, trackHighlight, timerArc, touchGroup);

  const keysEl = el("div", "skate-trick-keys");
  keysEl.hidden = true;

  const gamepadEl = el("div", "skate-trick-gamepad");
  gamepadEl.hidden = true;

  podEl.append(ringSvg, keysEl, gamepadEl);
  stageEl.append(headerEl, podEl);

  const flashEl = el("div", "skate-trick-flash");
  flashEl.hidden = true;
  const flashRingEl = el("div", "skate-trick-flash-ring");
  const flashLabelEl = el("div", "skate-trick-flash-label");
  flashEl.append(flashRingEl, flashLabelEl);

  containerEl.append(slowmoFx, stageEl, flashEl);

  const computeGuideRect = () => {
    const size = Math.max(276, Math.min(400, Math.min(width * 0.82, height * 0.5)));
    const radius = size * 0.5;
    guideRect = {
      cx: width * 0.5,
      cy: Math.max(radius + 135, Math.min(height - radius - 26, height * 0.64)),
      radius,
      half: radius * 0.84,
    };

    const left = `${guideRect.cx.toFixed(1)}px`;
    const top = `${guideRect.cy.toFixed(1)}px`;
    const podSize = `${(radius * 2).toFixed(1)}px`;

    stageEl.style.left = left;
    stageEl.style.top = top;
    podEl.style.width = podSize;
    podEl.style.height = podSize;

    flashEl.style.left = left;
    flashEl.style.top = top;
    flashRingEl.style.width = podSize;
    flashRingEl.style.height = podSize;
  };

  const resize = () => {
    const parent = containerEl.parentElement;
    width = Math.max(1, containerEl.clientWidth || parent?.clientWidth || window.innerWidth || 1);
    height = Math.max(1, containerEl.clientHeight || parent?.clientHeight || window.innerHeight || 1);
    computeGuideRect();
  };

  const resizeObs = new ResizeObserver(() => {
    resize();
    if (activeTrick || flashTimer > 0) onDirty?.();
  });
  resizeObs.observe(containerEl);
  resize();

  const markDirty = () => onDirty?.();

  const syncVisibility = () => {
    const visible = Boolean(activeTrick) || flashTimer > 0;
    containerEl.hidden = !visible;
    slowmoFx.hidden = !activeTrick;
    stageEl.hidden = !activeTrick;
    flashEl.hidden = flashTimer <= 0;
    containerEl.style.pointerEvents = "none";
    containerEl.style.touchAction = "none";
    containerEl.setAttribute("aria-hidden", activeTrick ? "false" : "true");
  };

  const updateHeader = () => {
    if (!activeTrick) return;
    titleEl.textContent = activeTrick.shortLabel;

    let label = "";
    let hot = false;
    if (inputMode === "keyboard") {
      label = assistMode ? "PRESS SPACE" : "ARROWS / WASD";
      hot = true;
    } else if (inputMode === "gamepad") {
      label = assistMode ? "PRESS A / ✕" : activeTrick.gamepad?.badge || "CONTROLLER";
      hot = true;
    } else if (activeTrick.fingers === 2) {
      label = sequential
        ? lockedPaths.size === 0
          ? "STROKE 1 OF 2"
          : "STROKE 2 OF 2"
        : "2 FINGERS";
      hot = !sequential || lockedPaths.size > 0;
    } else if (stageNum === 2) {
      label = "AIR COMBO";
      hot = false;
    } else if (assistMode) {
      label = "TAP / SPACE";
      hot = true;
    }

    badgeEl.hidden = !label;
    badgeEl.textContent = label;
    badgeEl.classList.toggle("is-hot", hot);
  };

  const renderKeyboardPrompt = () => {
    const { keyIndex = 0, keyErrorTimer = 0 } = inputProgress;
    const isErr = keyErrorTimer > 0;
    const sig = `${activeTrick.id}|${assistMode ? 1 : 0}|${keyIndex}|${isErr ? 1 : 0}`;
    if (sig === lastKbSig) return;
    lastKbSig = sig;

    while (keysEl.firstChild) keysEl.removeChild(keysEl.firstChild);

    if (assistMode) {
      keysEl.appendChild(el("div", "skate-trick-pill is-hot", "SPACE"));
      return;
    }

    const seq = activeTrick.keySeq || [];
    keysEl.classList.toggle("is-many", seq.length >= 4);
    const rows = seq.length > 4 ? [seq.slice(0, 3), seq.slice(3)] : [seq];
    let globalIdx = 0;

    for (const row of rows) {
      const rowEl = el("div", "skate-trick-key-row");
      for (const dir of row) {
        const done = globalIdx < keyIndex;
        const active = globalIdx === keyIndex;
        const state = done ? "done" : active ? "active" : "idle";
        const cap = el("div", "skate-trick-keycap");
        cap.setAttribute("aria-label", dir);
        cap.appendChild(buildKeycapArrowSvg(dir, state));
        if (done) cap.classList.add("is-done");
        else if (active) {
          cap.classList.add("is-active");
          if (isErr) cap.classList.add("is-error");
        }
        rowEl.appendChild(cap);
        globalIdx += 1;
      }
      keysEl.appendChild(rowEl);
    }

    keysEl.appendChild(el("div", "skate-trick-hint", "OR DRAW WITH MOUSE"));
  };

  const ensureGamepadStructure = () => {
    const spec = activeTrick?.gamepad;
    const sig = `${activeTrick?.id || ""}|${assistMode ? 1 : 0}|${spec?.type || "none"}`;
    if (sig === lastGpSig && gpNodes) return;
    lastGpSig = sig;

    while (gamepadEl.firstChild) gamepadEl.removeChild(gamepadEl.firstChild);

    if (assistMode || !spec) {
      const pill = el("div", "skate-trick-pill is-hot", "A / ✕");
      gamepadEl.appendChild(pill);
      gpNodes = { type: "assist" };
      return;
    }

    if (spec.type === "stick") {
      const holdPill = spec.holdLabel ? el("div", "skate-trick-pill", spec.holdLabel) : null;
      if (holdPill) gamepadEl.appendChild(holdPill);
      const dial = buildDialNode(spec.stick === "right" ? "R" : "L", false);
      gamepadEl.appendChild(dial.wrap);
      gpNodes = { type: "stick", holdPill, dial };
      return;
    }

    if (spec.type === "dual-stick") {
      const row = el("div", "skate-trick-dials");
      const left = buildDialNode("L", true);
      const right = buildDialNode("R", true);
      row.append(left.wrap, right.wrap);
      gamepadEl.appendChild(row);
      gpNodes = { type: "dual-stick", left, right };
      return;
    }

    if (spec.type === "chord") {
      const labels = spec.labels || [];
      const pills = [];
      for (let i = 0; i < labels.length; i += 1) {
        const pill = el("div", "skate-trick-pill", labels[i]);
        pills.push(pill);
        gamepadEl.appendChild(pill);
        if (i < labels.length - 1) {
          gamepadEl.appendChild(el("div", "skate-trick-chord-plus", "+"));
        }
      }
      gpNodes = { type: "chord", pills };
    }
  };

  const renderGamepadPrompt = () => {
    ensureGamepadStructure();
    const spec = activeTrick?.gamepad;
    if (!gpNodes || !spec || assistMode) return;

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

    if (gpNodes.type === "stick") {
      if (gpNodes.holdPill) {
        gpNodes.holdPill.classList.toggle("is-hot", Boolean(gpHoldMet));
      }
      const useRight = spec.stick === "right";
      updateDialNode(gpNodes.dial, {
        steps: spec.steps || [],
        currentStep: gpStickStep,
        sx: useRight ? gpRx : gpLx,
        sy: useRight ? gpRy : gpLy,
        stepLabels: spec.stepLabels || [],
        animTime,
      });
    } else if (gpNodes.type === "dual-stick") {
      updateDialNode(gpNodes.left, {
        steps: spec.left?.steps || [],
        currentStep: gpLeftStep,
        sx: gpLx,
        sy: gpLy,
        stepLabels: spec.left?.stepLabels || [],
        animTime,
      });
      updateDialNode(gpNodes.right, {
        steps: spec.right?.steps || [],
        currentStep: gpRightStep,
        sx: gpRx,
        sy: gpRy,
        stepLabels: spec.right?.stepLabels || [],
        animTime,
      });
    } else if (gpNodes.type === "chord") {
      gpNodes.pills.forEach((pill, i) => {
        pill.classList.toggle("is-hot", Boolean(gpGroupMet[i]));
      });
    }
  };

  const renderTouchPrompt = () => {
    while (touchGroup.firstChild) touchGroup.removeChild(touchGroup.firstChild);
    const beadU = (animTime % 1.15) / 1.15;

    for (let pIdx = 0; pIdx < activeTrick.rawPaths.length; pIdx += 1) {
      const pts = activeTrick.rawPaths[pIdx];
      if (!pts?.length) continue;
      const isLocked = lockedPaths.has(pIdx);
      const d = pointsToSvgD(pts);

      // Thick dark casing behind dashed guide
      touchGroup.appendChild(
        svgEl("path", {
          d,
          fill: "none",
          stroke: "#05070b",
          "stroke-width": isLocked ? 22 : 20,
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
        })
      );
      touchGroup.appendChild(
        svgEl("path", {
          d,
          fill: "none",
          stroke: isLocked ? "#ffd43b" : "#a6bdd4",
          "stroke-width": isLocked ? 14 : 12,
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          "stroke-dasharray": isLocked ? undefined : "18 14",
        })
      );

      // Bold directional arrowhead at end of path
      if (pts.length >= 2) {
        const endPt = pts[pts.length - 1];
        let prevIdx = pts.length - 2;
        while (
          prevIdx > 0 &&
          Math.hypot(endPt[0] - pts[prevIdx][0], endPt[1] - pts[prevIdx][1]) < 0.04
        ) {
          prevIdx -= 1;
        }
        const prevPt = pts[prevIdx];
        const dx = endPt[0] - prevPt[0];
        const dy = endPt[1] - prevPt[1];
        const dLen = Math.hypot(dx, dy);
        if (dLen > 1e-4) {
          const ux = dx / dLen;
          const uy = dy / dLen;
          const ex = VIEW_CENTER + endPt[0] * VIEW_HALF;
          const ey = VIEW_CENTER + endPt[1] * VIEW_HALF;
          const headLen = 24;
          const headHalfW = 15;
          const tipX = ex + ux * (headLen * 0.55);
          const tipY = ey + uy * (headLen * 0.55);
          const baseX = ex - ux * (headLen * 0.45);
          const baseY = ey - uy * (headLen * 0.45);
          const leftX = baseX - uy * headHalfW;
          const leftY = baseY + ux * headHalfW;
          const rightX = baseX + uy * headHalfW;
          const rightY = baseY - ux * headHalfW;
          touchGroup.appendChild(
            svgEl("polygon", {
              points: `${tipX.toFixed(1)},${tipY.toFixed(1)} ${leftX.toFixed(1)},${leftY.toFixed(1)} ${rightX.toFixed(1)},${rightY.toFixed(1)}`,
              fill: isLocked ? "#ffd43b" : "#a6bdd4",
              stroke: "#05070b",
              "stroke-width": 3.5,
              "stroke-linejoin": "round",
            })
          );
        }
      }

      if (!isLocked) {
        const pulse = 1 + Math.sin(animTime * 8) * 0.18;
        const sx = VIEW_CENTER + pts[0][0] * VIEW_HALF;
        const sy = VIEW_CENTER + pts[0][1] * VIEW_HALF;

        touchGroup.appendChild(
          svgEl("circle", {
            cx: sx.toFixed(1),
            cy: sy.toFixed(1),
            r: (24 * pulse).toFixed(1),
            fill: "none",
            stroke: "#f04a1d",
            "stroke-width": 4.5,
            opacity: 0.92,
          })
        );
        touchGroup.appendChild(
          svgEl("circle", {
            cx: sx.toFixed(1),
            cy: sy.toFixed(1),
            r: (16.5 * pulse).toFixed(1),
            fill: "#ffd43b",
            stroke: "#05070b",
            "stroke-width": 4,
          })
        );

        const idxF = beadU * (pts.length - 1);
        const i0 = Math.floor(idxF);
        const i1 = Math.min(pts.length - 1, i0 + 1);
        const lt = idxF - i0;
        const bx = VIEW_CENTER + (pts[i0][0] + (pts[i1][0] - pts[i0][0]) * lt) * VIEW_HALF;
        const by = VIEW_CENTER + (pts[i0][1] + (pts[i1][1] - pts[i0][1]) * lt) * VIEW_HALF;
        touchGroup.appendChild(
          svgEl("circle", {
            cx: bx.toFixed(1),
            cy: by.toFixed(1),
            r: 13.5,
            fill: "#ff8a2b",
            stroke: "#05070b",
            "stroke-width": 3.5,
          })
        );
        touchGroup.appendChild(
          svgEl("circle", {
            cx: bx.toFixed(1),
            cy: by.toFixed(1),
            r: 6.5,
            fill: "#ffd43b",
          })
        );
      }
    }

    for (const entry of currentPointers.values()) {
      const pts = entry.points;
      if (!pts || pts.length < 2) continue;
      const d = pointsToSvgD(pts);
      touchGroup.appendChild(
        svgEl("path", {
          d,
          fill: "none",
          stroke: "#ff8a2b",
          "stroke-width": 18,
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
        })
      );
      touchGroup.appendChild(
        svgEl("path", {
          d,
          fill: "none",
          stroke: "#ffffff",
          "stroke-width": 10,
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
        })
      );
    }
  };

  const renderFrame = () => {
    if (flashTimer > 0) {
      const p = 1 - flashTimer / FLASH_DURATION;
      const alpha = Math.max(0, 1 - p);
      flashRingEl.style.opacity = alpha.toFixed(3);
      flashRingEl.style.transform = `translate(-50%, -50%) scale(${(0.95 + p * 0.45).toFixed(3)})`;
      flashLabelEl.textContent = flashLabel;
      flashLabelEl.style.opacity = Math.min(1, alpha * 1.45).toFixed(3);
      flashLabelEl.style.transform = `translate(-50%, ${( -50 - p * 22).toFixed(1)}%) skewX(-10deg)`;
    }

    if (!activeTrick) return;

    const frac = maxSec > 0 ? Math.max(0, Math.min(1, remainingSec / maxSec)) : 0;
    timerArc.setAttribute("stroke-dashoffset", (RING_CIRCUMFERENCE * (1 - frac)).toFixed(2));
    const urgent = frac < 0.3;
    timerArc.setAttribute("stroke", urgent ? "#ff3b1f" : "#ff8a2b");
    slowmoFx.classList.toggle("is-urgent", urgent);

    updateHeader();

    touchGroup.style.display = inputMode === "touch" ? "" : "none";
    keysEl.hidden = inputMode !== "keyboard";
    gamepadEl.hidden = inputMode !== "gamepad";

    if (inputMode === "keyboard") {
      renderKeyboardPrompt();
    } else if (inputMode === "gamepad") {
      renderGamepadPrompt();
    } else {
      renderTouchPrompt();
    }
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
    lastKbSig = "";
    lastGpSig = "";
    gpNodes = null;
    currentPointers = new Map();
    lockedPaths = new Set();

    syncVisibility();
    resize();
    renderFrame();
    markDirty();
    return guideRect;
  };

  const setInputMode = (mode) => {
    if (mode === "touch" || mode === "keyboard" || mode === "gamepad") {
      if (mode === inputMode) return;
      inputMode = mode;
      if (activeTrick) {
        lastKbSig = "";
        lastGpSig = "";
        renderFrame();
        markDirty();
      }
    }
  };

  const setInputProgress = (progress) => {
    if (!progress) return;
    inputProgress = progress;
    if (activeTrick) markDirty();
  };

  const extendTimer = (extraSec = 0.6) => {
    remainingSec += extraSec;
    maxSec = Math.max(maxSec, remainingSec);
    if (activeTrick) markDirty();
  };

  const setStrokes = (pointersMap, lockedSet) => {
    currentPointers = pointersMap || new Map();
    lockedPaths = lockedSet || new Set();
    if (activeTrick) markDirty();
  };

  const triggerMatchFlash = (label) => {
    flashTimer = FLASH_DURATION;
    flashLabel = label || (activeTrick?.shortLabel ?? "TRICK!");
    activeTrick = null;
    syncVisibility();
    renderFrame();
    markDirty();
  };

  const hide = () => {
    const wasVisible = Boolean(activeTrick) || flashTimer > 0;
    activeTrick = null;
    flashTimer = 0;
    currentPointers = new Map();
    lockedPaths = new Set();
    lastKbSig = "";
    lastGpSig = "";
    gpNodes = null;
    syncVisibility();
    if (wasVisible) markDirty();
  };

  const update = (realDt) => {
    const hadFlash = flashTimer > 0;
    if (!activeTrick && !hadFlash) return;

    animTime += realDt;
    if (flashTimer > 0) flashTimer = Math.max(0, flashTimer - realDt);
    if (activeTrick) {
      remainingSec = Math.max(0, remainingSec - realDt);
    }

    syncVisibility();
    if (activeTrick || flashTimer > 0) {
      renderFrame();
    }
    markDirty();
  };

  const dispose = () => {
    resizeObs.disconnect();
    hide();
    while (containerEl.firstChild) containerEl.removeChild(containerEl.firstChild);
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
