import { generateProceduralRun } from "./level-generator.js";
import { PROCEDURAL_CONFIG_BY_ID } from "./city-procedural-configs.js";

self.addEventListener("message", (event) => {
  const msg = event?.data;
  if (!msg || msg.type !== "generate") return;

  const { requestId, cityId, seed } = msg;
  const config = PROCEDURAL_CONFIG_BY_ID[cityId];
  if (!config) {
    self.postMessage({
      type: "error",
      requestId,
      cityId,
      message: `Unknown city config: ${cityId}`,
    });
    return;
  }

  try {
    const run = generateProceduralRun(config, { seed });
    // Post only plain JSON-serializable data across the worker boundary
    self.postMessage({
      type: "generated",
      requestId,
      cityId,
      run: {
        seed: run.seed,
        specs: run.specs,
        pickups: run.pickups,
        wordLetters: run.wordLetters,
      },
    });
  } catch (err) {
    self.postMessage({
      type: "error",
      requestId,
      cityId,
      message: err?.message || String(err),
    });
  }
});
