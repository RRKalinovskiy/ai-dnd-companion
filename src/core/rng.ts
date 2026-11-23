/**
 * Deterministic random number generation for the rules engine.
 *
 * This module is platform-agnostic: it has no Node, Electron, React, or
 * browser imports. Callers that need reproducibility pass a seeded Rng into
 * the dice helpers; production code can use Math.random.
 */

/** Returns a number in the range [0, 1). */
export type Rng = () => number

/**
 * mulberry32 — a small, fast, deterministic 32-bit PRNG.
 * The same seed always yields the same sequence.
 */
export function createSeededRng(seed: number): Rng {
  let state = seed >>> 0

  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000
  }
}

/**
 * Rolls a single die with `sides` faces.
 * Returns an integer in the inclusive range [1, sides].
 */
export function rollDie(sides: number, rng: Rng): number {
  if (!Number.isInteger(sides) || sides < 1) {
    throw new RangeError(`Die sides must be a positive integer, received: ${sides}`)
  }

  return Math.floor(rng() * sides) + 1
}
