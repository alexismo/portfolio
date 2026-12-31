import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js?skate-webgpu";

/**
 * Streaming byte-progress asset loader with in-memory GLTF caching so
 * /skate tracks real download progress and replays skip network fetches.
 */
export function createAssetLoader() {
  const gltfLoader = new GLTFLoader();
  const gltfCache = new Map();
  const bufferCache = new Map();

  const hasCached = (url) => gltfCache.has(url) || bufferCache.has(url);
  const getCached = (url) => gltfCache.get(url) ?? bufferCache.get(url) ?? null;

  async function fetchWithProgress(url, onBytes, signal) {
    const res = await fetch(url, { signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} loading ${url}`);
    }

    const contentLengthHeader = res.headers.get("content-length");
    const parsedTotal = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : 0;
    const total = Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : 0;

    if (!res.body || typeof res.body.getReader !== "function") {
      const buf = await res.arrayBuffer();
      onBytes(buf.byteLength, total || buf.byteLength);
      return buf;
    }

    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        onBytes(received, total);
      }
    }

    const merged = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    onBytes(received, total || received);
    return merged.buffer;
  }

  async function loadManifest(manifest, onProgress, { signal } = {}) {
    const items = Array.isArray(manifest) ? manifest : [];
    const totalCount = items.length;
    if (totalCount === 0) {
      onProgress?.({
        percent: 100,
        loadedCount: 0,
        totalCount: 0,
        currentLabel: "Ready",
        bytesLoaded: 0,
        bytesTotal: 0,
      });
      return {};
    }

    const totalWeight = items.reduce((sum, item) => sum + (item.weight || 1), 0);
    const itemFractions = new Array(totalCount).fill(0);
    const itemBytesLoaded = new Array(totalCount).fill(0);
    const itemBytesTotal = new Array(totalCount).fill(0);
    let loadedCount = 0;
    let currentLabel = items[0].label || items[0].key;
    let rafPending = false;
    let finished = false;

    const emit = () => {
      if (!onProgress) return;
      let weightedSum = 0;
      let bytesLoaded = 0;
      let bytesTotal = 0;
      let allHaveByteTotal = true;

      for (let i = 0; i < totalCount; i += 1) {
        weightedSum += (items[i].weight || 1) * itemFractions[i];
        bytesLoaded += itemBytesLoaded[i];
        if (itemBytesTotal[i] > 0) {
          bytesTotal += itemBytesTotal[i];
        } else if (!hasCached(items[i].url)) {
          allHaveByteTotal = false;
        }
      }

      const rawFraction =
        allHaveByteTotal && bytesTotal > 0
          ? bytesLoaded / bytesTotal
          : weightedSum / Math.max(totalWeight, 1);

      const percent = Math.max(
        0,
        Math.min(100, Math.round(rawFraction * 100))
      );

      onProgress({
        percent,
        loadedCount,
        totalCount,
        currentLabel,
        bytesLoaded,
        bytesTotal: allHaveByteTotal ? bytesTotal : 0,
      });
    };

    const scheduleEmit = () => {
      if (rafPending || finished || !onProgress) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        if (!finished) emit();
      });
    };

    const results = {};
    emit();

    for (let i = 0; i < totalCount; i += 1) {
      const item = items[i];
      currentLabel = item.label || item.key;

      if (item.kind === "gltf" && gltfCache.has(item.url)) {
        itemFractions[i] = 1;
        loadedCount += 1;
        results[item.key] = gltfCache.get(item.url);
        scheduleEmit();
        continue;
      }
      if (item.kind === "arrayBuffer" && bufferCache.has(item.url)) {
        itemFractions[i] = 1;
        loadedCount += 1;
        results[item.key] = bufferCache.get(item.url);
        scheduleEmit();
        continue;
      }

      scheduleEmit();

      let buffer;
      try {
        buffer = await fetchWithProgress(
          item.url,
          (loaded, total) => {
            itemBytesLoaded[i] = loaded;
            if (total > 0) {
              itemBytesTotal[i] = total;
              itemFractions[i] = Math.min(0.95, loaded / total);
            } else {
              itemFractions[i] = Math.min(0.85, itemFractions[i] + 0.12);
            }
            scheduleEmit();
          },
          signal
        );
      } catch (err) {
        finished = true;
        throw {
          key: item.key,
          url: item.url,
          message: err?.message || `Failed to load ${item.label || item.key}`,
        };
      }

      if (item.kind === "arrayBuffer") {
        bufferCache.set(item.url, buffer);
        results[item.key] = buffer;
      } else {
        try {
          const gltf = await gltfLoader.parseAsync(buffer, "");
          gltfCache.set(item.url, gltf);
          results[item.key] = gltf;
        } catch (err) {
          finished = true;
          throw {
            key: item.key,
            url: item.url,
            message: `Failed to parse ${item.label || item.key}`,
            cause: err,
          };
        }
      }

      itemFractions[i] = 1;
      loadedCount += 1;
      scheduleEmit();
    }

    finished = true;
    emit();
    return results;
  }

  return {
    loadManifest,
    hasCached,
    getCached,
    dispose: () => {
      gltfCache.clear();
      bufferCache.clear();
    },
  };
}
