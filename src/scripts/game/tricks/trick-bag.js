import { AIR_TRICK_IDS } from "./trick-registry.js";

function fisherYatesShuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Fisher-Yates "bag of marbles" (shuffle-bag) trick selector.
 * Every trick in `pool` is drawn once before the bag refills, with
 * cross-refill repeat prevention so back-to-back draws never repeat.
 */
export function createTrickBag(
  pool = AIR_TRICK_IDS,
  { rng = Math.random, preventRepeatAcrossRefill = true } = {}
) {
  const sourcePool = Array.isArray(pool) && pool.length > 0 ? [...pool] : [...AIR_TRICK_IDS];
  let bag = [];
  let lastDrawn = null;

  const refill = () => {
    bag = [...sourcePool];
    fisherYatesShuffle(bag, rng);
    // draw() pops from the end of `bag`, so guard bag[bag.length - 1].
    if (
      preventRepeatAcrossRefill &&
      bag.length > 1 &&
      lastDrawn !== null &&
      bag[bag.length - 1] === lastDrawn
    ) {
      const swapIdx = Math.floor(rng() * (bag.length - 1));
      const tmp = bag[bag.length - 1];
      bag[bag.length - 1] = bag[swapIdx];
      bag[swapIdx] = tmp;
    }
  };

  const draw = () => {
    if (bag.length === 0) refill();
    const next = bag.pop();
    lastDrawn = next;
    return next;
  };

  const peek = () => {
    if (bag.length === 0) refill();
    return bag[bag.length - 1];
  };

  const reset = () => {
    bag = [];
    lastDrawn = null;
  };

  return {
    draw,
    peek,
    remaining: () => bag.length,
    reset,
    getPool: () => [...sourcePool],
  };
}
