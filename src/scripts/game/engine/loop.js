const FIXED_DT = 1 / 60;
const MAX_RAW_DT = 0.05;

/**
 * Fixed-timestep simulation loop supporting smooth timeScale dilation
 * (for Stage 1 / Stage 2 slow-motion kickers), brief lip hit-stops, and
 * automatic pause when the document tab is hidden.
 */
export function createGameLoop({
  onFrameInput,
  onFixedUpdate,
  onRender,
  onVisibilityPause,
}) {
  let rafId = 0;
  let running = false;
  let disposed = false;
  let lastTimeMs = 0;
  let accumulator = 0;
  let elapsed = 0;

  let timeScale = 1;
  let targetTimeScale = 1;
  let scaleEaseRate = 12;
  let hitStopRemaining = 0;

  const setTimeScaleTarget = (nextScale, easeSec = 0.12) => {
    targetTimeScale = Math.max(0.05, Math.min(2.0, nextScale));
    scaleEaseRate = easeSec > 0.001 ? 1 / easeSec : 1000;
  };

  const snapTimeScale = (nextScale = 1) => {
    timeScale = Math.max(0.05, Math.min(2.0, nextScale));
    targetTimeScale = timeScale;
  };

  const hitStop = (realMs = 60) => {
    hitStopRemaining = Math.max(hitStopRemaining, realMs / 1000);
  };

  const frame = (nowMs) => {
    if (!running || disposed) return;
    rafId = requestAnimationFrame(frame);

    if (lastTimeMs === 0) {
      lastTimeMs = nowMs;
      onFrameInput?.({ rawDt: 0, elapsed });
      onRender?.({ realDt: 0, simDt: 0, timeScale, elapsed });
      return;
    }

    const rawDt = Math.min(MAX_RAW_DT, Math.max(0, (nowMs - lastTimeMs) / 1000));
    lastTimeMs = nowMs;
    elapsed += rawDt;

    // Poll controller/input once per animation frame so hit-stops, pause,
    // loading/retry states, and high-refresh monitors all behave consistently.
    onFrameInput?.({ rawDt, elapsed });

    // Smoothly approach target timeScale in real time
    const alpha = 1 - Math.exp(-scaleEaseRate * 3.0 * rawDt);
    timeScale += (targetTimeScale - timeScale) * alpha;
    if (Math.abs(targetTimeScale - timeScale) < 0.004) {
      timeScale = targetTimeScale;
    }

    if (hitStopRemaining > 0) {
      hitStopRemaining = Math.max(0, hitStopRemaining - rawDt);
      onRender?.({ realDt: rawDt, simDt: 0, timeScale, elapsed });
      return;
    }

    accumulator += rawDt;
    while (accumulator >= FIXED_DT) {
      const simDt = FIXED_DT * timeScale;
      onFixedUpdate?.({ simDt, realDt: FIXED_DT, timeScale, elapsed });
      accumulator -= FIXED_DT;
    }

    onRender?.({ realDt: rawDt, simDt: rawDt * timeScale, timeScale, elapsed });
  };

  const onVisibilityChange = () => {
    if (document.hidden && running) {
      onVisibilityPause?.();
    } else if (!document.hidden) {
      lastTimeMs = 0;
      accumulator = 0;
    }
  };

  document.addEventListener("visibilitychange", onVisibilityChange);

  const start = () => {
    if (running || disposed) return;
    running = true;
    lastTimeMs = 0;
    accumulator = 0;
    rafId = requestAnimationFrame(frame);
  };

  const stop = () => {
    running = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const dispose = () => {
    disposed = true;
    stop();
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };

  return {
    start,
    stop,
    setTimeScaleTarget,
    snapTimeScale,
    hitStop,
    getTimeScale: () => timeScale,
    dispose,
  };
}
