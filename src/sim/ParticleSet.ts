/**
 * Particles stored as structure-of-arrays (Float32Array per attribute), like the flattened
 * arrays Galaxy Engine builds for its SPH pass. Compiled graphs read and write these directly:
 * `__S.px[__i]`, `__S.vy[__i] += …`.
 */

export const ATTRS = [
  'px', 'py', 'pz', // position
  'vx', 'vy', 'vz', // velocity
  'ax', 'ay', 'az', // acceleration accumulated this step
  'age', 'life', // seconds
  'size', 'size0', // current size / size set on spawn
  'r', 'g', 'b', 'a', // current colour (linear, may exceed 1 = HDR)
  'cr', 'cg', 'cb', 'ca', // base colour set on spawn
  'rot', 'rotv', // rotation (rad), angular velocity (rad/s)
  'temp', 'fuel', // temperature (K), fuel for combustion
  'dens', 'press', // SPH density and pressure (read-only for graphs)
  'mass',
  'frame', // sprite-sheet frame (-1 = automatic)
  'seed', // stable random 0..1
  'c1', 'c2', // custom values
  'hits', // collision counter
  'vimp', // speed into the surface at the last collision, m/s (sound of the impact)
  'dead', // 1 = killed this frame
] as const;

export type Attr = (typeof ATTRS)[number];

export type ParticleSet = { [K in Attr]: Float32Array } & {
  count: number;
  capacity: number;
  /** Trail history: capacity × trailLen × 3, ring buffer per particle. */
  trail: Float32Array;
  trailHead: Int32Array;
  trailCount: Int32Array;
  trailLen: number;
};

export function createParticleSet(capacity: number, trailLen = 0): ParticleSet {
  const s: Record<string, unknown> = { count: 0, capacity, trailLen };
  for (const a of ATTRS) s[a] = new Float32Array(capacity);
  s.trail = new Float32Array(Math.max(1, capacity * trailLen * 3));
  s.trailHead = new Int32Array(capacity);
  s.trailCount = new Int32Array(capacity);
  return s as ParticleSet;
}

/** Grow keeping the live particles. */
export function resizeParticleSet(s: ParticleSet, capacity: number, trailLen = s.trailLen): ParticleSet {
  const n = createParticleSet(capacity, trailLen);
  const c = Math.min(s.count, capacity);
  for (const a of ATTRS) n[a].set(s[a].subarray(0, c));
  n.count = c;
  return n;
}

/** Copy particle j into slot i (used when removing dead ones). */
export function moveParticle(s: ParticleSet, from: number, to: number): void {
  for (let k = 0; k < ATTRS.length; k++) {
    const arr = s[ATTRS[k]];
    arr[to] = arr[from];
  }
  const L = s.trailLen;
  if (L > 0) {
    s.trail.copyWithin(to * L * 3, from * L * 3, (from + 1) * L * 3);
    s.trailHead[to] = s.trailHead[from];
    s.trailCount[to] = s.trailCount[from];
  }
}

/** Removes particles flagged `dead`, keeping order stable enough (swap with last). */
export function compact(s: ParticleSet): void {
  let i = 0;
  while (i < s.count) {
    if (s.dead[i] > 0) {
      const last = s.count - 1;
      if (i !== last) moveParticle(s, last, i);
      s.count--;
    } else i++;
  }
}
