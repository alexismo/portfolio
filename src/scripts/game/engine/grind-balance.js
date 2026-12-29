/**
 * Pure active-balance simulation for THPS-style grind rails.
 *
 * `balance` spans [-1, +1]:
 *   -1 = leaning all the way off the left edge (bail)
 *    0 = centered upright
 *   +1 = leaning all the way off the right edge (bail)
 */
export function createGrindBalanceState({ initialSide = 0, rng = Math.random } = {}) {
  const side =
    initialSide !== 0 ? Math.sign(initialSide) : rng() < 0.5 ? -1 : 1;
  return {
    balance: side * 0.14,
    vel: 0,
    nudgeTimer: 0.5 + rng() * 0.25,
    nudgeDir: side,
    elapsed: 0,
    rng,
  };
}

/**
 * Step the balance inverted-pendulum by `dt` seconds with player `steerInput ∈ [-1, 1]`.
 * Hands-off play tips off the rail; active counter-steering keeps the skater balanced.
 */
export function stepGrindBalance(state, steerInput = 0, dt = 1 / 60) {
  const safeDt = Math.max(0, Math.min(0.05, dt));
  const steer = Math.max(-1, Math.min(1, Number.isFinite(steerInput) ? steerInput : 0));

  state.elapsed += safeDt;
  state.nudgeTimer -= safeDt;
  if (state.nudgeTimer <= 0) {
    state.nudgeTimer = 0.45 + state.rng() * 0.4;
    // Flip or reinforce subtle rail-bump perturbation
    if (Math.abs(state.balance) < 0.22) {
      state.nudgeDir = state.rng() < 0.5 ? -1 : 1;
    } else {
      state.nudgeDir = state.rng() < 0.65 ? Math.sign(state.balance) : -Math.sign(state.balance);
    }
    state.vel += state.nudgeDir * 0.42;
  }

  // Slight difficulty ramp on long rails while remaining fair
  const ramp = 1 + Math.min(0.45, state.elapsed * 0.12);
  const leanSign = state.balance === 0 ? state.nudgeDir : Math.sign(state.balance);
  const gravityPull = leanSign * (0.95 + Math.abs(state.balance) * 2.2) * ramp;
  const playerAccel = steer * 5.4;
  const damping = -state.vel * 2.4;

  state.vel += (gravityPull + playerAccel + damping) * safeDt;
  state.vel = Math.max(-3.6, Math.min(3.6, state.vel));
  state.balance += state.vel * safeDt;

  if (Math.abs(state.balance) >= 1.0) {
    state.balance = Math.sign(state.balance);
    return { balance: state.balance, bailed: true, danger: true };
  }

  return {
    balance: state.balance,
    bailed: false,
    danger: Math.abs(state.balance) >= 0.72,
  };
}
