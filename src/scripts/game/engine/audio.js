const MUTE_STORAGE_KEY = "skate-muted";
export const PICKUP_MIN_SEMITONES = -7;   // warm fifth below original sample (~0.667x)
export const PICKUP_MAX_SEMITONES = 17;   // bright two-octave rise (~2.67x)
export const MAX_PICKUP_STREAK = 42;      // longest unbroken collectible sequence (Montréal)

export function computePickupPitchRate(streak = 1, maxStreak = MAX_PICKUP_STREAK) {
  const denom = Math.max(1, maxStreak - 1);
  const step = Math.max(0, Math.min(denom, Math.floor(streak) - 1));
  const t = step / denom;
  const semitones =
    PICKUP_MIN_SEMITONES + t * (PICKUP_MAX_SEMITONES - PICKUP_MIN_SEMITONES);
  return Math.pow(2, semitones / 12);
}

/**
 * Real audio files currently present in public/game/sfx/.
 * Any sound ID not listed here automatically uses a clean procedural PS1
 * Web Audio fallback so zero 404 requests occur and dropping in new files
 * later is a one-line addition.
 */
export const AUDIO_FILES = {
  "ui-select": "/game/sfx/ui-select.mp3",
  "ui-confirm": "/game/sfx/ui-confirm.mp3",
  "run-count-tick": "/game/sfx/run-count-tick.mp3",
  "run-count-go": "/game/sfx/run-count-go.mp3",
  "run-finish": "/game/sfx/run-finish.mp3",
  "skate-roll-asphalt": "/game/sfx/skate-roll-asphalt.mp3",
  "skate-roll-cobble": "/game/sfx/skate-roll-cobble.mp3",
  "skate-push": "/game/sfx/skate-push.mp3",
  "skate-carve-1": "/game/sfx/skate-carve-1.mp3",
  "skate-carve-2": "/game/sfx/skate-carve-2.mp3",
  "skate-carve-3": "/game/sfx/skate-carve-3.mp3",
  "skate-carve-4": "/game/sfx/skate-carve-4.mp3",
  "skate-hop": "/game/sfx/skate-hop.mp3",
  "skate-duck": "/game/sfx/skate-duck.mp3",
  "skate-land": "/game/sfx/skate-land.mp3",
  "skate-powerslide": "/game/sfx/skate-powerslide.mp3",
  "slowmo-enter": "/game/sfx/slowmo-enter.mp3",
  "slowmo-bed": "/game/sfx/slowmo-bed.mp3",
  "pickup-collect": "/game/sfx/pickup-collect.mp3",
  "letter-collect": "/game/sfx/letter-collect.mp3",
  "amb-montreal": "/game/sfx/amb-montreal.mp3",
  "amb-umea": "/game/sfx/amb-umea.mp3",
  "amb-shanghai": "/game/sfx/amb-shanghai.mp3",
  "car-honk-1": "/game/sfx/car-honk-1.mp3",
  "car-honk-2": "/game/sfx/car-honk-2.mp3",
  "car-honk-3": "/game/sfx/car-honk-3.mp3",
  "car-honk-4": "/game/sfx/car-honk-4.mp3",
};

export const AUDIO_VARIANTS = {
  "skate-carve": ["skate-carve-1", "skate-carve-2", "skate-carve-3", "skate-carve-4"],
  "car-honk": ["car-honk-1", "car-honk-2", "car-honk-3", "car-honk-4"],
};

/**
 * Pick a random variant index without repeating lastIndex when multiple variants exist.
 */
export function pickRandomVariant(variants, lastIndex = -1, rng = Math.random) {
  if (!Array.isArray(variants) || variants.length === 0) return null;
  if (variants.length === 1) return { id: variants[0], index: 0 };

  const hasValidLast =
    typeof lastIndex === "number" && lastIndex >= 0 && lastIndex < variants.length;
  const poolSize = hasValidLast ? variants.length - 1 : variants.length;
  let pick = Math.floor(rng() * poolSize);
  if (pick >= poolSize) pick = poolSize - 1;
  if (pick < 0) pick = 0;
  const index = hasValidLast && pick >= lastIndex ? pick + 1 : pick;
  return { id: variants[index], index };
}

const CORE_AUDIO_IDS = Object.keys(AUDIO_FILES).filter((id) => !id.startsWith("amb-"));
const LOOP_GUARD_S = 0.1;
const LOOP_PERIODS = {
  "skate-roll-asphalt": 3.0,
  "skate-roll-cobble": 3.0,
  "slowmo-bed": 2.0,
};

function readSavedMuted() {
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function saveMuted(val) {
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, val ? "1" : "0");
  } catch {
    // Ignore storage failures
  }
}

/**
 * Hybrid Web Audio engine for /skate:
 *   - Plays real ElevenLabs recordings for every file in AUDIO_FILES
 *   - Synthesizes clean, tuned PS1-era Web Audio fallbacks for ungenerated cues
 *   - Dual mix buses: uiBus (crisp unfiltered) & worldBus (slow-mo low-pass sweep)
 *   - Speed-mapped seamless wheel-roll loops & pentatonic collectible pitch-stepping
 *   - Persisted Mute toggle (localStorage["skate-muted"])
 */
export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let uiBus = null;
  let worldBus = null;
  let slowMoFilter = null;
  let noiseBuffer = null;
  let disposed = false;

  let muted = typeof window !== "undefined" ? readSavedMuted() : false;
  let paused = false;
  let slowMoActive = false;

  const rawCache = new Map();
  const decodedCache = new Map();
  const fetchPromises = new Map();
  const decodePromises = new Map();
  const lastVariantIndex = new Map();

  let rollSource = null;
  let rollGain = null;
  let rollSurface = null;

  let slowMoSource = null;
  let slowMoGain = null;

  let ambSource = null;
  let ambGain = null;
  let activeAmbCity = null;

  let grindNoiseSrc = null;
  let grindRingOsc = null;
  let grindGain = null;
  let grindFilter = null;
  let ambRequestId = 0;

  const ensureContext = () => {
    if (ctx || disposed) return ctx;
    const AudioCtx =
      typeof window !== "undefined" &&
      (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtx) return null;
    try {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.9;
      masterGain.connect(ctx.destination);

      uiBus = ctx.createGain();
      uiBus.gain.value = 1.0;
      uiBus.connect(masterGain);

      slowMoFilter = ctx.createBiquadFilter();
      slowMoFilter.type = "lowpass";
      slowMoFilter.frequency.value = slowMoActive ? 750 : 16000;
      slowMoFilter.Q.value = 0.7;
      slowMoFilter.connect(masterGain);

      worldBus = ctx.createGain();
      worldBus.gain.value = 1.0;
      worldBus.connect(slowMoFilter);

      // Soft reusable filtered-noise buffer for subtle wood/air transients
      const len = Math.floor(ctx.sampleRate * 0.5);
      noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i += 1) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.06 * w) / 1.06;
        data[i] = w * 0.55 + last * 1.4;
      }
    } catch {
      ctx = null;
    }
    return ctx;
  };

  const fetchRaw = (id) => {
    const url = AUDIO_FILES[id];
    if (!url) return Promise.resolve(null);
    if (rawCache.has(id)) return Promise.resolve(rawCache.get(id));
    if (fetchPromises.has(id)) return fetchPromises.get(id);

    const p = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => {
        if (buf && !disposed) rawCache.set(id, buf);
        return buf;
      })
      .catch(() => null)
      .finally(() => fetchPromises.delete(id));

    fetchPromises.set(id, p);
    return p;
  };

  const getDecoded = async (id) => {
    if (!AUDIO_FILES[id]) return null;
    if (decodedCache.has(id)) return decodedCache.get(id);
    if (decodePromises.has(id)) return decodePromises.get(id);

    const ac = ensureContext();
    if (!ac) return null;

    const p = (async () => {
      const raw = await fetchRaw(id);
      if (!raw || disposed) return null;
      try {
        const decoded = await ac.decodeAudioData(raw.slice(0));
        if (!disposed) decodedCache.set(id, decoded);
        return decoded;
      } catch {
        return null;
      }
    })().finally(() => decodePromises.delete(id));

    decodePromises.set(id, p);
    return p;
  };

  const unlock = () => {
    const ac = ensureContext();
    if (!ac) return;
    if (ac.state === "suspended") {
      ac.resume().catch(() => {});
    }
    if (activeAmbCity && AUDIO_FILES[`amb-${activeAmbCity}`] && !ambSource) {
      startAmbienceNode(activeAmbCity);
    }
    for (const id of CORE_AUDIO_IDS) {
      if (rawCache.has(id) && !decodedCache.has(id)) {
        getDecoded(id);
      }
    }
    if (!decodedCache.has("skate-powerslide")) {
      getDecoded("skate-powerslide");
    }
    if (!decodedCache.has("run-finish")) {
      getDecoded("run-finish");
    }
  };

  const preloadCore = () => {
    for (const id of CORE_AUDIO_IDS) {
      fetchRaw(id);
    }
  };

  // --- Clean Procedural PS1 Fallback Helpers ---
  const playTone = (targetBus, { freq, endFreq = freq, type = "triangle", gain = 0.2, start, dur }) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + dur);
    }
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + Math.min(0.008, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g);
    g.connect(targetBus);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  };

  const playNoise = (targetBus, { freq = 800, endFreq = freq, q = 1.6, gain = 0.2, start, dur }) => {
    if (!noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(freq, start);
    if (endFreq !== freq) {
      bp.frequency.exponentialRampToValueAtTime(Math.max(60, endFreq), start + dur);
    }
    bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + Math.min(0.006, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(targetBus);
    src.start(start);
    src.stop(start + dur + 0.02);
  };

  const playBufferDirect = (buffer, bus, volume, rate, delay) => {
    if (!buffer || disposed || muted || !ctx) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = Math.max(0.25, Math.min(4, rate));
      const g = ctx.createGain();
      g.gain.value = Math.max(0, Math.min(2, volume));
      src.connect(g);
      g.connect(bus === "ui" ? uiBus : worldBus);
      src.start(ctx.currentTime + Math.max(0, delay));
    } catch {
      // Ignore transient errors
    }
  };

  const playSynthFallback = (id, { bus = "world", volume = 1, delay = 0 } = {}) => {
    if (!ctx || disposed || muted) return;
    const dest = bus === "ui" ? uiBus : worldBus;
    const t0 = ctx.currentTime + Math.max(0, delay);
    const v = Math.max(0, Math.min(1.5, volume));

    switch (id) {
      case "ui-toggle":
        if (decodedCache.has("ui-select")) {
          playBufferDirect(decodedCache.get("ui-select"), "ui", 0.72 * v, 1.28, delay);
        } else {
          playTone(dest, { freq: 680, endFreq: 920, type: "sine", gain: 0.16 * v, start: t0, dur: 0.055 });
        }
        break;
      case "ui-pause-open":
        playTone(dest, { freq: 520, endFreq: 390, type: "triangle", gain: 0.18 * v, start: t0, dur: 0.07 });
        playTone(dest, { freq: 390, endFreq: 320, type: "triangle", gain: 0.15 * v, start: t0 + 0.06, dur: 0.09 });
        break;
      case "ui-pause-close":
        playTone(dest, { freq: 340, endFreq: 440, type: "triangle", gain: 0.16 * v, start: t0, dur: 0.07 });
        playTone(dest, { freq: 440, endFreq: 540, type: "triangle", gain: 0.18 * v, start: t0 + 0.06, dur: 0.09 });
        break;
      case "ui-controller":
        playTone(dest, { freq: 523.25, type: "triangle", gain: 0.16 * v, start: t0, dur: 0.1 });
        playTone(dest, { freq: 659.25, type: "triangle", gain: 0.16 * v, start: t0 + 0.07, dur: 0.1 });
        playTone(dest, { freq: 783.99, type: "triangle", gain: 0.18 * v, start: t0 + 0.14, dur: 0.18 });
        break;
      case "run-count-go":
        if (decodedCache.has("run-count-tick")) {
          playBufferDirect(decodedCache.get("run-count-tick"), "ui", 0.9 * v, 1.498, delay);
        }
        playTone(dest, { freq: 523.25, type: "triangle", gain: 0.22 * v, start: t0, dur: 0.3 });
        playTone(dest, { freq: 783.99, type: "sine", gain: 0.2 * v, start: t0, dur: 0.34 });
        break;
      case "run-finish": {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, i) => {
          playTone(dest, { freq: f, type: "triangle", gain: 0.2 * v, start: t0 + i * 0.11, dur: 0.42 });
        });
        playTone(dest, { freq: 261.63, type: "sine", gain: 0.18 * v, start: t0, dur: 0.72 });
        playTone(dest, { freq: 392.0, type: "sine", gain: 0.14 * v, start: t0 + 0.22, dur: 0.55 });
        break;
      }
      case "word-complete": {
        const notes = [523.25, 587.33, 659.25, 783.99, 1046.5];
        notes.forEach((f, i) => {
          playTone(dest, { freq: f, type: "triangle", gain: 0.18 * v, start: t0 + i * 0.08, dur: 0.32 });
        });
        break;
      }
      case "trick-step-ok":
        if (decodedCache.has("ui-select")) {
          playBufferDirect(decodedCache.get("ui-select"), "ui", 0.65 * v, 1.55, delay);
        } else {
          playTone(dest, { freq: 1046.5, type: "sine", gain: 0.15 * v, start: t0, dur: 0.07 });
        }
        break;
      case "trick-step-err":
        playTone(dest, { freq: 185, endFreq: 130, type: "triangle", gain: 0.2 * v, start: t0, dur: 0.09 });
        break;
      case "trick-ollie-launch":
        playNoise(dest, { freq: 920, endFreq: 520, q: 1.8, gain: 0.28 * v, start: t0, dur: 0.05 });
        playTone(dest, { freq: 215, endFreq: 78, type: "sine", gain: 0.32 * v, start: t0, dur: 0.1 });
        playNoise(dest, { freq: 420, endFreq: 1200, q: 1.2, gain: 0.14 * v, start: t0 + 0.02, dur: 0.2 });
        break;
      case "trick-flip-whoosh":
      case "trick-spin":
        playNoise(dest, { freq: 420, endFreq: 1120, q: 1.5, gain: 0.22 * v, start: t0, dur: 0.12 });
        playNoise(dest, { freq: 1050, endFreq: 480, q: 1.4, gain: 0.16 * v, start: t0 + 0.1, dur: 0.13 });
        break;
      case "trick-grab":
        playNoise(dest, { freq: 620, q: 2.0, gain: 0.25 * v, start: t0, dur: 0.055 });
        playTone(dest, { freq: 180, endFreq: 110, type: "sine", gain: 0.18 * v, start: t0, dur: 0.07 });
        break;
      case "trick-special": {
        const chord = [523.25, 659.25, 783.99, 987.77, 1046.5];
        chord.forEach((f, i) => {
          playTone(dest, { freq: f, type: "triangle", gain: 0.16 * v, start: t0 + i * 0.055, dur: 0.42 });
        });
        playTone(dest, { freq: 261.63, type: "sine", gain: 0.22 * v, start: t0, dur: 0.56 });
        playTone(dest, { freq: 392.0, type: "sine", gain: 0.16 * v, start: t0, dur: 0.56 });
        break;
      }
      case "trick-combo-chime":
        playTone(dest, { freq: 659.25, type: "triangle", gain: 0.18 * v, start: t0, dur: 0.11 });
        playTone(dest, { freq: 880.0, type: "sine", gain: 0.2 * v, start: t0 + 0.07, dur: 0.18 });
        break;
      case "trick-miss":
        playTone(dest, { freq: 145, endFreq: 84, type: "triangle", gain: 0.22 * v, start: t0, dur: 0.16 });
        break;
      case "skate-hop":
        playNoise(dest, { freq: 820, q: 2.0, gain: 0.18 * v, start: t0, dur: 0.045 });
        playTone(dest, { freq: 185, endFreq: 90, type: "sine", gain: 0.22 * v, start: t0, dur: 0.075 });
        break;
      case "skate-land":
        playTone(dest, { freq: 135, endFreq: 68, type: "sine", gain: 0.26 * v, start: t0, dur: 0.085 });
        playNoise(dest, { freq: 480, q: 1.8, gain: 0.16 * v, start: t0, dur: 0.055 });
        break;
      case "skate-push":
        playNoise(dest, { freq: 520, endFreq: 340, q: 1.2, gain: 0.12 * v, start: t0, dur: 0.13 });
        break;
      case "skate-carve":
        playNoise(dest, { freq: 1150, endFreq: 780, q: 2.4, gain: 0.09 * v, start: t0, dur: 0.08 });
        break;
      case "skate-duck":
        playNoise(dest, { freq: 380, endFreq: 210, q: 1.1, gain: 0.11 * v, start: t0, dur: 0.11 });
        break;
      case "skate-powerslide":
        playNoise(dest, { freq: 1450, endFreq: 520, q: 3.4, gain: 0.24 * v, start: t0, dur: 0.72 });
        playNoise(dest, { freq: 720, endFreq: 290, q: 1.9, gain: 0.18 * v, start: t0, dur: 0.68 });
        break;
      case "skate-tail-pop":
        playNoise(dest, { freq: 950, endFreq: 500, q: 1.9, gain: 0.26 * v, start: t0, dur: 0.045 });
        playTone(dest, { freq: 210, endFreq: 82, type: "sine", gain: 0.28 * v, start: t0, dur: 0.085 });
        break;
      case "skate-board-catch":
        playNoise(dest, { freq: 620, q: 1.7, gain: 0.24 * v, start: t0, dur: 0.05 });
        playTone(dest, { freq: 165, endFreq: 95, type: "sine", gain: 0.18 * v, start: t0, dur: 0.07 });
        break;
      case "collide-side-clip":
        playTone(dest, { freq: 170, endFreq: 95, type: "triangle", gain: 0.22 * v, start: t0, dur: 0.09 });
        playNoise(dest, { freq: 550, q: 1.6, gain: 0.14 * v, start: t0, dur: 0.08 });
        break;
      case "collide-stumble":
        playTone(dest, { freq: 150, endFreq: 62, type: "triangle", gain: 0.28 * v, start: t0, dur: 0.18 });
        playNoise(dest, { freq: 360, endFreq: 190, q: 1.2, gain: 0.18 * v, start: t0 + 0.02, dur: 0.16 });
        break;
      case "grind-lock":
        playTone(dest, { freq: 880, endFreq: 420, type: "square", gain: 0.13 * v, start: t0, dur: 0.06 });
        playTone(dest, { freq: 1480, endFreq: 1020, type: "triangle", gain: 0.12 * v, start: t0, dur: 0.09 });
        playNoise(dest, { freq: 2400, endFreq: 1200, q: 4.5, gain: 0.18 * v, start: t0, dur: 0.07 });
        break;
      default:
        break;
    }
  };

  const play = (id, { bus = "world", volume = 1, rate = 1, delay = 0 } = {}) => {
    if (disposed || muted) return;
    const ac = ctx;
    if (!ac || ac.state !== "running") return;

    const variants = AUDIO_VARIANTS[id];
    let resolvedId = id;
    let resolvedRate = rate;
    if (variants && variants.length > 0) {
      const picked = pickRandomVariant(variants, lastVariantIndex.get(id));
      if (picked) {
        lastVariantIndex.set(id, picked.index);
        resolvedId = picked.id;
        if (rate === 1) {
          resolvedRate = 0.965 + Math.random() * 0.07;
        }
      }
    }

    if (!AUDIO_FILES[resolvedId]) {
      playSynthFallback(id, { bus, volume, rate: resolvedRate, delay });
      return;
    }

    const cached = decodedCache.get(resolvedId);
    if (cached) {
      playBufferDirect(cached, bus, volume, resolvedRate, delay);
    } else {
      getDecoded(resolvedId).then((buf) => playBufferDirect(buf, bus, volume, resolvedRate, delay));
    }
  };

  const playPickup = (streak = 1) => {
    const rate = computePickupPitchRate(streak);
    play("pickup-collect", { bus: "ui", volume: 0.62, rate });
  };

  const playTrickExecution = (trickId) => {
    if (trickId === "signature-special") {
      play("trick-special", { bus: "ui", volume: 0.92 });
    } else if (trickId === "indy-grab") {
      play("trick-grab", { bus: "world", volume: 0.85 });
    } else if (trickId === "180-360-spin") {
      play("trick-spin", { bus: "world", volume: 0.82 });
    } else {
      play("trick-flip-whoosh", { bus: "world", volume: 0.86 });
    }
    play("trick-combo-chime", { bus: "ui", volume: 0.72, delay: 0.04 });
  };

  const stopNodeSafe = (src) => {
    if (!src) return;
    try {
      src.stop();
    } catch {
      // Already stopped
    }
    try {
      src.disconnect();
    } catch {
      // Ignore
    }
  };

  const startLoopingSource = (src, buf, id) => {
    src.loop = true;
    const period = LOOP_PERIODS[id];
    if (period && buf.duration >= LOOP_GUARD_S + period + 0.02) {
      src.loopStart = LOOP_GUARD_S;
      src.loopEnd = LOOP_GUARD_S + period;
      src.start(ctx.currentTime, LOOP_GUARD_S);
    } else {
      src.start();
    }
  };

  const startRollNode = async (surface) => {
    const ac = ctx;
    if (!ac || disposed) return;
    const id = surface === "cobble" ? "skate-roll-cobble" : "skate-roll-asphalt";
    const buf = await getDecoded(id);
    if (!buf || disposed || rollSurface !== surface || !ctx) return;
    stopNodeSafe(rollSource);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (!rollGain) {
      rollGain = ctx.createGain();
      rollGain.gain.value = 0;
      rollGain.connect(worldBus);
    }
    src.connect(rollGain);
    startLoopingSource(src, buf, id);
    rollSource = src;
  };

  const updateRoll = ({ active, grounded, speed = 14, surface = "asphalt" }) => {
    if (disposed || !ctx || ctx.state !== "running") return;

    if (surface !== rollSurface) {
      rollSurface = surface;
      if (rollSource) {
        stopNodeSafe(rollSource);
        rollSource = null;
      }
      startRollNode(surface);
    } else if (!rollSource && active) {
      startRollNode(surface);
    }

    if (rollGain) {
      const target = active && grounded && !paused && !slowMoActive ? 0.38 : 0;
      rollGain.gain.setTargetAtTime(target, ctx.currentTime, target > 0 ? 0.06 : 0.04);
    }
    if (rollSource) {
      const t = Math.max(0, Math.min(1, (speed - 12) / 12));
      rollSource.playbackRate.setTargetAtTime(0.84 + t * 0.4, ctx.currentTime, 0.08);
    }
  };

  const startSlowMoBed = async () => {
    if (!AUDIO_FILES["slowmo-bed"]) return;
    const ac = ctx;
    if (!ac || disposed || slowMoSource) return;
    const buf = await getDecoded("slowmo-bed");
    if (!buf || disposed || !slowMoActive || !ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (!slowMoGain) {
      slowMoGain = ctx.createGain();
      slowMoGain.gain.value = 0;
      slowMoGain.connect(uiBus);
    }
    src.connect(slowMoGain);
    startLoopingSource(src, buf, "slowmo-bed");
    slowMoSource = src;
    slowMoGain.gain.setTargetAtTime(paused ? 0.04 : 0.28, ctx.currentTime, 0.08);
  };

  const setSlowMo = (enabled) => {
    const next = Boolean(enabled);
    if (next === slowMoActive) return;
    slowMoActive = next;
    if (!ctx) return;
    const now = ctx.currentTime;
    slowMoFilter?.frequency.setTargetAtTime(next ? 750 : 16000, now, next ? 0.09 : 0.06);
    if (next) {
      startSlowMoBed();
      if (slowMoGain) slowMoGain.gain.setTargetAtTime(paused ? 0.04 : 0.28, now, 0.08);
    } else if (slowMoGain) {
      slowMoGain.gain.setTargetAtTime(0, now, 0.06);
      const old = slowMoSource;
      slowMoSource = null;
      if (old) {
        window.setTimeout(() => stopNodeSafe(old), 220);
      }
    }
  };

  const startAmbienceNode = async (cityId) => {
    const id = `amb-${cityId}`;
    if (!AUDIO_FILES[id]) return;
    const reqId = (ambRequestId += 1);
    const buf = await getDecoded(id);
    if (!buf || disposed || reqId !== ambRequestId || activeAmbCity !== cityId || !ctx) return;

    const oldSrc = ambSource;
    const oldGain = ambGain;
    if (oldGain && ctx) {
      oldGain.gain.setTargetAtTime(0, ctx.currentTime, 0.22);
      if (oldSrc) window.setTimeout(() => stopNodeSafe(oldSrc), 850);
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    if (buf.duration > 0.4) {
      src.loopStart = 0.06;
      src.loopEnd = buf.duration - 0.06;
    }
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(g);
    g.connect(worldBus);
    src.start(ctx.currentTime, buf.duration > 0.4 ? 0.06 : 0);
    g.gain.setTargetAtTime(paused ? 0.04 : 0.2, ctx.currentTime, 0.35);

    ambSource = src;
    ambGain = g;
  };

  const setCityAmbience = (cityId) => {
    if (!cityId || cityId === activeAmbCity) return;
    activeAmbCity = cityId;
    if (!AUDIO_FILES[`amb-${cityId}`]) return;
    if (ctx && ctx.state === "running") {
      startAmbienceNode(cityId);
    } else {
      fetchRaw(`amb-${cityId}`);
    }
  };

  const ensureGrindNodes = () => {
    if (!ctx || grindGain) return;
    if (!noiseBuffer) {
      const len = ctx.sampleRate;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      noiseBuffer = buf;
    }
    grindGain = ctx.createGain();
    grindGain.gain.value = 0;
    grindGain.connect(worldBus);

    grindFilter = ctx.createBiquadFilter();
    grindFilter.type = "bandpass";
    grindFilter.frequency.value = 2100;
    grindFilter.Q.value = 4.2;
    grindFilter.connect(grindGain);

    grindNoiseSrc = ctx.createBufferSource();
    grindNoiseSrc.buffer = noiseBuffer;
    grindNoiseSrc.loop = true;
    grindNoiseSrc.connect(grindFilter);
    grindNoiseSrc.start();

    const ringGain = ctx.createGain();
    ringGain.gain.value = 0.08;
    ringGain.connect(grindGain);
    grindRingOsc = ctx.createOscillator();
    grindRingOsc.type = "triangle";
    grindRingOsc.frequency.value = 610;
    grindRingOsc.connect(ringGain);
    grindRingOsc.start();
  };

  const updateGrind = ({ active, speed = 15, isSlide = false }) => {
    if (disposed || !ctx || ctx.state !== "running") return;
    if (active && !grindGain) ensureGrindNodes();
    if (!grindGain) return;
    const now = ctx.currentTime;
    const target = active && !paused && !muted ? (isSlide ? 0.2 : 0.24) : 0;
    grindGain.gain.setTargetAtTime(target, now, active ? 0.03 : 0.04);
    if (active && grindFilter && grindRingOsc) {
      const t = Math.max(0, Math.min(1, (speed - 12) / 12));
      const filterFreq = isSlide ? 950 + t * 520 : 1700 + t * 1100;
      const ringFreq = isSlide ? 260 + t * 120 : 520 + t * 240;
      grindFilter.frequency.setTargetAtTime(filterFreq, now, 0.06);
      grindRingOsc.frequency.setTargetAtTime(ringFreq, now, 0.06);
    }
  };

  const setPaused = (nextPaused) => {
    paused = Boolean(nextPaused);
    if (!ctx) return;
    const now = ctx.currentTime;
    if (paused) {
      rollGain?.gain.setTargetAtTime(0, now, 0.04);
      grindGain?.gain.setTargetAtTime(0, now, 0.03);
      slowMoGain?.gain.setTargetAtTime(0.03, now, 0.06);
      ambGain?.gain.setTargetAtTime(0.04, now, 0.08);
    } else {
      if (slowMoActive) slowMoGain?.gain.setTargetAtTime(0.28, now, 0.08);
      ambGain?.gain.setTargetAtTime(0.2, now, 0.16);
    }
  };

  const setMuted = (nextMuted) => {
    muted = Boolean(nextMuted);
    saveMuted(muted);
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.03);
    }
  };

  const dispose = () => {
    disposed = true;
    ambRequestId += 1;
    stopNodeSafe(rollSource);
    stopNodeSafe(slowMoSource);
    stopNodeSafe(ambSource);
    stopNodeSafe(grindNoiseSrc);
    stopNodeSafe(grindRingOsc);
    rollSource = null;
    slowMoSource = null;
    ambSource = null;
    grindNoiseSrc = null;
    grindRingOsc = null;
    grindGain = null;
    grindFilter = null;
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
    rawCache.clear();
    decodedCache.clear();
  };

  return {
    unlock,
    preloadCore,
    play,
    playPickup,
    playTrickExecution,
    updateRoll,
    updateGrind,
    setSlowMo,
    setCityAmbience,
    setPaused,
    setMuted,
    isMuted: () => muted,
    dispose,
  };
}
