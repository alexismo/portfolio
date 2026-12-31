import { PROCEDURAL_CONFIG_BY_ID } from "./city-procedural-configs.js";
import { attachChunkLookup, generateProceduralRun } from "./level-generator.js";

const DEFAULT_CITY_IDS = ["montreal", "umea", "shanghai"];

/**
 * Off-main-thread procedural level pre-generator using a Dedicated Module Web Worker.
 * Generates fresh runs for all three cities on the start screen right after assets load,
 * hands them out in 0ms on Drop In / Restart / Replay, and immediately refills the
 * consumed city in the background. Falls back seamlessly to synchronous generation if
 * Web Workers are unavailable.
 */
export function createLevelGenClient({
  cityIds = DEFAULT_CITY_IDS,
  WorkerCtor = typeof Worker !== "undefined" ? Worker : null,
} = {}) {
  const readyRuns = new Map();
  const inFlight = new Map(); // cityId -> requestId
  const pendingResolvers = new Map(); // requestId -> { cityId, resolve }
  let worker = null;
  let workerActive = false;
  let disposed = false;
  let nextReqId = 1;

  const initWorker = () => {
    if (worker || !WorkerCtor) return;
    try {
      // Call literal `new Worker(new URL(...))` for Vite/Rolldown worker bundling
      worker =
        typeof Worker !== "undefined" && WorkerCtor === Worker
          ? new Worker(new URL("./level-gen-worker.js", import.meta.url), {
              type: "module",
            })
          : new WorkerCtor(new URL("./level-gen-worker.js", import.meta.url), {
              type: "module",
            });
      workerActive = true;
      worker.addEventListener("message", (event) => {
        if (disposed) return;
        const msg = event?.data;
        if (!msg) return;
        const entry = pendingResolvers.get(msg.requestId);
        if (entry) pendingResolvers.delete(msg.requestId);
        if (inFlight.get(msg.cityId) === msg.requestId) {
          inFlight.delete(msg.cityId);
        }

        if (msg.type === "generated" && msg.run) {
          const config = PROCEDURAL_CONFIG_BY_ID[msg.cityId];
          const hydrated = attachChunkLookup(msg.run, config?.chunkLength ?? 30);
          readyRuns.set(msg.cityId, hydrated);
          entry?.resolve?.(hydrated);
        } else {
          if (msg.type === "error") {
            console.warn("[level-gen] Worker error:", msg.cityId, msg.message);
          }
          entry?.resolve?.(null);
        }
      });
      worker.addEventListener("error", (err) => {
        console.warn("[level-gen] Worker unavailable; using sync fallback:", err?.message || err);
        workerActive = false;
        inFlight.clear();
        for (const entry of pendingResolvers.values()) entry.resolve?.(null);
        pendingResolvers.clear();
        try {
          worker?.terminate?.();
        } catch {
          // Ignore terminate failures
        }
        worker = null;
      });
    } catch (err) {
      console.warn("[level-gen] Could not spawn Web Worker; using sync fallback:", err);
      worker = null;
      workerActive = false;
    }
  };

  const generateSync = (cityId, seed) => {
    const config = PROCEDURAL_CONFIG_BY_ID[cityId];
    if (!config) return null;
    return generateProceduralRun(config, { seed });
  };

  const prewarmCity = (cityId, { seed } = {}) => {
    if (disposed || !PROCEDURAL_CONFIG_BY_ID[cityId]) return;
    if (readyRuns.has(cityId) || inFlight.has(cityId)) return;

    if (!worker && WorkerCtor) initWorker();
    if (!worker || !workerActive) {
      const run = generateSync(cityId, seed);
      if (run) readyRuns.set(cityId, run);
      return;
    }

    const requestId = nextReqId;
    nextReqId += 1;
    inFlight.set(cityId, requestId);
    pendingResolvers.set(requestId, { cityId, resolve: null });
    worker.postMessage({ type: "generate", requestId, cityId, seed });
  };

  const prewarmAll = () => {
    for (const cityId of cityIds) {
      prewarmCity(cityId);
    }
  };

  const takeRun = (cityId, { seed } = {}) => {
    if (Number.isFinite(seed)) {
      return generateSync(cityId, seed);
    }

    let run = readyRuns.get(cityId) || null;
    if (run) {
      readyRuns.delete(cityId);
    } else {
      run = generateSync(cityId);
    }

    // Immediately refill the next run for this city in the worker
    if (!disposed) {
      prewarmCity(cityId);
    }
    return run;
  };

  const getStatus = () => ({
    workerActive,
    readyCities: Array.from(readyRuns.keys()),
    pendingCities: Array.from(inFlight.keys()),
  });

  const dispose = () => {
    disposed = true;
    readyRuns.clear();
    inFlight.clear();
    pendingResolvers.clear();
    if (worker) {
      try {
        worker.terminate?.();
      } catch {
        // Ignore terminate failures
      }
      worker = null;
    }
    workerActive = false;
  };

  return {
    prewarmAll,
    prewarmCity,
    takeRun,
    getStatus,
    dispose,
  };
}
