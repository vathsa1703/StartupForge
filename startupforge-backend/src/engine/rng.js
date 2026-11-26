'use strict';

/**
 * Seeded randomness. Every simulation has a seed; each month derives its own
 * stream from (seed, month, purpose). Replaying the same decisions therefore
 * gives the same outcome, which is what makes scores fair and comparable.
 */

function hashSeed(parts) {
  // FNV-1a over the joined parts
  let h = 2166136261;
  const s = parts.map(String).join('|');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createRng(...parts) {
  const next = mulberry32(hashSeed(parts));
  const rng = {
    next,
    /** uniform float in [min, max) */
    range: (min, max) => min + (max - min) * next(),
    /** uniform integer in [min, max] */
    int: (min, max) => Math.floor(min + (max - min + 1) * next()),
    chance: (p) => next() < p,
    /** normal distribution (Box-Muller) */
    normal: (mean = 0, sd = 1) => {
      let u = 0;
      let v = 0;
      while (u === 0) u = next();
      while (v === 0) v = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    pick: (arr) => arr[Math.floor(next() * arr.length)],
  };
  return rng;
}

function newSeed() {
  return Math.floor(Math.random() * 2 ** 31).toString(36) + Date.now().toString(36);
}

module.exports = { createRng, hashSeed, newSeed };
