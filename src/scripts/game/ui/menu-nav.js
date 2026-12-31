function centerX(rect) {
  return (rect.left + rect.right) / 2;
}

function centerY(rect) {
  return (rect.top + rect.bottom) / 2;
}

function isSameRow(a, b) {
  const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  if (overlapY > 0) return true;
  return Math.abs(centerY(a) - centerY(b)) <= Math.max(a.height, b.height) * 0.55;
}

function rowTolerance(a, b) {
  return Math.max(6, Math.min(a.height, b.height) * 0.45);
}

/**
 * Pure 2D spatial focus selector for keyboard and controller menu navigation.
 * Prefers nearest same-row elements horizontally (wrapping within the row) and
 * nearest target-row elements vertically (wrapping top/bottom), favoring the
 * currently pressed option when a wide control spans multiple options.
 */
export function findNextFocusable(current, candidates, dir) {
  if (!current || !Array.isArray(candidates) || candidates.length === 0) return null;

  const currCx = centerX(current);
  const currCy = centerY(current);
  const others = candidates.filter((c) => c && c.id !== current.id);
  if (others.length === 0) return null;

  if (dir === "left" || dir === "right") {
    const sameRow = others.filter((c) => isSameRow(current, c));
    if (sameRow.length === 0) return null;

    const inDir = sameRow.filter((c) => {
      const dx = centerX(c) - currCx;
      return dir === "left" ? dx < -4 : dx > 4;
    });

    if (inDir.length > 0) {
      inDir.sort((a, b) => {
        const dxDiff = Math.abs(centerX(a) - currCx) - Math.abs(centerX(b) - currCx);
        if (dxDiff !== 0) return dxDiff;
        return Math.abs(centerY(a) - currCy) - Math.abs(centerY(b) - currCy);
      });
      return inDir[0];
    }

    // Wrap within the same row
    sameRow.sort((a, b) => (dir === "right" ? centerX(a) - centerX(b) : centerX(b) - centerX(a)));
    return sameRow[0];
  }

  if (dir === "up" || dir === "down") {
    const inDir = others.filter((c) => {
      const tol = rowTolerance(current, c);
      return dir === "up" ? centerY(c) < currCy - tol : centerY(c) > currCy + tol;
    });

    const pickBestInBand = (list, bandKeyFn) => {
      let minVal = Infinity;
      for (const c of list) {
        const v = bandKeyFn(c);
        if (v < minVal) minVal = v;
      }
      const rowBand = list.filter((c) => bandKeyFn(c) <= minVal + 28);
      let best = null;
      let bestScore = Infinity;
      for (const c of rowBand) {
        const gapX = Math.max(0, current.left - c.right, c.left - current.right);
        const dx = Math.abs(centerX(c) - currCx);
        const activeBonus = c.pressed && gapX === 0 ? -120 : 0;
        const score = gapX * 3 + dx * 0.5 + activeBonus;
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
      return best;
    };

    if (inDir.length > 0) {
      return pickBestInBand(inDir, (c) => Math.abs(centerY(c) - currCy));
    }

    // Wrap vertically to opposite extreme row
    return pickBestInBand(others, (c) => (dir === "down" ? centerY(c) : -centerY(c)));
  }

  return null;
}

const FOCUSABLE_SELECTOR =
  'button:not(:disabled):not([tabindex="-1"]), a[href]:not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

function getVisibleFocusables(container) {
  if (!container) return [];
  const nodes = container.querySelectorAll(FOCUSABLE_SELECTOR);
  const visible = [];
  for (const el of nodes) {
    if (el.hidden || el.closest("[hidden]")) continue;
    const style = window.getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none") continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    visible.push(el);
  }
  return visible;
}

function toRectDescriptor(el, id) {
  const r = el.getBoundingClientRect();
  return {
    id,
    left: r.left,
    right: r.right,
    top: r.top,
    bottom: r.bottom,
    width: r.width,
    height: r.height,
    pressed:
      el.getAttribute("aria-pressed") === "true" ||
      el.getAttribute("aria-checked") === "true",
    el,
  };
}

/**
 * Spatial focus navigator across active /skate menu surfaces.
 */
export function createMenuNavigator({ getActiveContext, onFocusMove, onRadioMove } = {}) {
  const focusEl = (el, { notify = false } = {}) => {
    if (!el || typeof el.focus !== "function") return false;
    el.focus({ preventScroll: true });
    el.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    if (notify) onFocusMove?.(el);
    return true;
  };

  const focusDefault = ({ notify = false } = {}) => {
    const ctx = getActiveContext?.();
    if (!ctx?.container) return false;
    const focusables = getVisibleFocusables(ctx.container);
    if (focusables.length === 0) return false;

    let target = null;
    if (ctx.defaultSelector) {
      const candidate = ctx.container.querySelector(ctx.defaultSelector);
      if (candidate && focusables.includes(candidate)) {
        target = candidate;
      }
    }
    return focusEl(target || focusables[0], { notify });
  };

  const move = (dir) => {
    const ctx = getActiveContext?.();
    if (!ctx?.container) return false;
    const focusables = getVisibleFocusables(ctx.container);
    if (focusables.length === 0) return false;

    const active = document.activeElement;
    const currIdx = active ? focusables.indexOf(active) : -1;
    if (currIdx === -1) {
      return focusDefault({ notify: true });
    }

    if (
      (dir === "left" || dir === "right") &&
      active?.getAttribute?.("role") === "radio"
    ) {
      const group = active.closest('[role="radiogroup"]');
      if (group && typeof onRadioMove === "function") {
        return Boolean(onRadioMove(group, dir === "right" ? 1 : -1));
      }
    }

    const descriptors = focusables.map((el, idx) => toRectDescriptor(el, idx));
    const current = descriptors[currIdx];
    const next = findNextFocusable(current, descriptors, dir);
    if (!next || next.el === active) return false;

    return focusEl(next.el, { notify: true });
  };

  const activate = () => {
    const ctx = getActiveContext?.();
    if (!ctx?.container) return false;
    const focusables = getVisibleFocusables(ctx.container);
    if (focusables.length === 0) return false;

    let target = null;
    if (document.activeElement && focusables.includes(document.activeElement)) {
      target = document.activeElement;
    } else if (ctx.defaultSelector) {
      const candidate = ctx.container.querySelector(ctx.defaultSelector);
      if (candidate && focusables.includes(candidate)) target = candidate;
    }
    if (!target) target = focusables[0];

    if (document.activeElement !== target) {
      focusEl(target, { notify: false });
    }
    target.click();
    return true;
  };

  const isFocusInsideActive = () => {
    const ctx = getActiveContext?.();
    return Boolean(
      ctx?.container &&
        document.activeElement &&
        ctx.container.contains(document.activeElement)
    );
  };

  return {
    focusDefault,
    move,
    activate,
    isFocusInsideActive,
  };
}
