/**
 * Runtime of one emitter. Its behaviour comes from a compiled blueprint: event nodes register
 * handlers (`on('spawn'|'update'|'death'|'collision'|'frame', fn)`), configuration nodes call
 * the setters below once on start (Shuriken-like modules: Main, Emission, Shape, Renderer,
 * Trails, Collision) or every frame.
 */

import { compact, createParticleSet, resizeParticleSet, type ParticleSet } from './ParticleSet';
import { SPHSolver, type SPHConfig } from './SPH';

export type ParticleFn = (S: ParticleSet, i: number, dt: number) => void;
export type FrameFn = (t: number, dt: number) => void;

export type ShapeType = 'point' | 'sphere' | 'hemisphere' | 'cone' | 'circle' | 'box' | 'edge' | 'disc';

export interface ShapeCfg {
  type: ShapeType;
  radius: number;
  /** Cone half-angle, degrees. */
  angle: number;
  /** Box size. */
  sx: number;
  sy: number;
  sz: number;
  /** volume | surface */
  from: 'volume' | 'surface';
  speedMin: number;
  speedMax: number;
  /** 0 = shape direction, 1 = fully random direction. */
  randomDir: number;
  /** Arc for circle/cone/sphere, degrees. */
  arc: number;
}

export type BlendMode = 'additive' | 'alpha' | 'premultiplied';
export type RenderMode = 'billboard' | 'stretched' | 'horizontal' | 'vertical' | 'sphere' | 'fluid' | 'surface' | 'none';

export interface RendererCfg {
  blend: BlendMode;
  mode: RenderMode;
  texture: string;
  cols: number;
  rows: number;
  /** life: frame by normalized age; random: random per particle; fixed: `frame`; attr: particle.frame. */
  sheet: 'life' | 'random' | 'fixed' | 'attr';
  cycles: number;
  frame: number;
  /** Stretched billboard: length scale and speed scale (Unity Length/Speed Scale). */
  lengthScale: number;
  speedScale: number;
  sort: boolean;
  sizeScale: number;
  /** Fluid surface colour (render mode `fluid`). */
  fluidColor: string;
  /** Additive glow intensity multiplier (HDR). */
  intensity: number;
  order: number;
}

export interface TrailCfg {
  enabled: boolean;
  points: number;
  minDist: number;
  width: number;
  /** Width at the tail relative to the head (0 = taper to a point). */
  tailWidth: number;
  /** Alpha at the tail. */
  tailAlpha: number;
  hideParticles: boolean;
  intensity: number;
}

export interface CollisionCfg {
  ground: boolean;
  groundY: number;
  bounce: number;
  friction: number;
  /** Fraction of lifetime lost per hit. */
  lifeLoss: number;
  kill: boolean;
  radiusScale: number;
  spheres: { x: number; y: number; z: number; r: number }[];
}

export interface BoundsCfg {
  enabled: boolean;
  min: [number, number, number];
  max: [number, number, number];
  damping: number;
  friction: number;
}

export interface Burst {
  time: number;
  count: number;
  cycles: number;
  interval: number;
  fired: number;
}

interface SpawnRequest {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  count: number;
  inherit: number;
}

export interface EmitterHost {
  ambient(): number;
}

export const defaultShape = (): ShapeCfg => ({
  type: 'cone', radius: 0.2, angle: 25, sx: 1, sy: 1, sz: 1, from: 'volume', speedMin: 1, speedMax: 2, randomDir: 0, arc: 360,
});
export const defaultRenderer = (): RendererCfg => ({
  blend: 'additive', mode: 'billboard', texture: 'soft', cols: 1, rows: 1, sheet: 'life', cycles: 1, frame: 0,
  lengthScale: 2, speedScale: 0, sort: false, sizeScale: 1, fluidColor: '#2a7fd4', intensity: 1, order: 0,
});
export const defaultTrails = (): TrailCfg => ({
  enabled: false, points: 12, minDist: 0.02, width: 0.05, tailWidth: 0, tailAlpha: 0, hideParticles: false, intensity: 1,
});
export const defaultCollision = (): CollisionCfg => ({
  ground: false, groundY: 0, bounce: 0.4, friction: 0.1, lifeLoss: 0, kill: false, radiusScale: 0.5, spheres: [],
});
export const defaultBounds = (): BoundsCfg => ({
  enabled: false, min: [-1, 0, -1], max: [1, 2, 1], damping: 0.3, friction: 0.05,
});

const DEG = Math.PI / 180;

export class Emitter {
  readonly id: string;
  name: string;
  S: ParticleSet;
  host: EmitterHost;

  max = 2000;
  duration = 5;
  looping = true;
  prewarm = false;
  startDelay = 0;

  rate = 10;
  rateDistance = 0;
  bursts: Burst[] = [];

  pos: [number, number, number] = [0, 0, 0];
  rot: [number, number, number] = [0, 0, 0];
  private prevPos: [number, number, number] = [0, 0, 0];
  /** Rotation matrix (row major 3×3) from `rot`. */
  private m = [1, 0, 0, 0, 1, 0, 0, 0, 1];

  shape = defaultShape();
  renderer = defaultRenderer();
  trails = defaultTrails();
  collision = defaultCollision();
  bounds = defaultBounds();
  sph: SPHSolver | null = null;

  spawnFns: ParticleFn[] = [];
  updateFns: ParticleFn[] = [];
  deathFns: ParticleFn[] = [];
  collisionFns: ParticleFn[] = [];
  frameFns: FrameFn[] = [];

  time = 0;
  dt = 0;
  private emitAcc = 0;
  private distAcc = 0;
  private cycle = -1;
  private requests: SpawnRequest[] = [];
  error: string | null = null;
  /** Particles spawned this frame (stats). */
  spawned = 0;
  stepMs = 0;

  constructor(id: string, name: string, host: EmitterHost) {
    this.id = id;
    this.name = name;
    this.host = host;
    this.S = createParticleSet(this.max, 0);
  }

  // ------------------------------------------------------------------ API for compiled nodes

  on(kind: 'spawn' | 'update' | 'death' | 'collision', fn: ParticleFn): void;
  on(kind: 'frame', fn: FrameFn): void;
  on(kind: string, fn: ParticleFn | FrameFn): void {
    if (kind === 'spawn') this.spawnFns.push(fn as ParticleFn);
    else if (kind === 'update') this.updateFns.push(fn as ParticleFn);
    else if (kind === 'death') this.deathFns.push(fn as ParticleFn);
    else if (kind === 'collision') this.collisionFns.push(fn as ParticleFn);
    else if (kind === 'frame') this.frameFns.push(fn as FrameFn);
  }

  setMain(max: number, duration: number, looping: boolean, prewarm: boolean, delay: number): void {
    this.max = Math.max(1, Math.min(200000, Math.floor(max) || 1));
    this.duration = Math.max(0.01, duration || 5);
    this.looping = !!looping;
    this.prewarm = !!prewarm;
    this.startDelay = Math.max(0, delay || 0);
    if (this.S.capacity !== this.max) this.S = resizeParticleSet(this.S, this.max);
  }

  setRate(rate: number): void {
    this.rate = Math.max(0, rate || 0);
  }

  setRateDistance(perMeter: number): void {
    this.rateDistance = Math.max(0, perMeter || 0);
  }

  addBurst(time: number, count: number, cycles: number, interval: number): void {
    this.bursts.push({ time: Math.max(0, time || 0), count: Math.max(0, count | 0), cycles: Math.max(1, cycles | 0), interval: Math.max(0.01, interval || 0.01), fired: 0 });
  }

  setShape(s: Partial<ShapeCfg>): void {
    this.shape = { ...this.shape, ...s };
  }

  setPosition(x: number, y: number, z: number): void {
    this.pos[0] = x;
    this.pos[1] = y;
    this.pos[2] = z;
  }

  setRotation(rx: number, ry: number, rz: number): void {
    this.rot = [rx, ry, rz];
    const cx = Math.cos(rx * DEG), sx = Math.sin(rx * DEG);
    const cy = Math.cos(ry * DEG), sy = Math.sin(ry * DEG);
    const cz = Math.cos(rz * DEG), sz = Math.sin(rz * DEG);
    // R = Ry · Rx · Rz
    this.m = [
      cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx,
      cx * sz, cx * cz, -sx,
      -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx,
    ];
  }

  setRenderer(r: Partial<RendererCfg>): void {
    this.renderer = { ...this.renderer, ...r };
  }

  setTrails(t: Partial<TrailCfg>): void {
    this.trails = { ...this.trails, ...t };
    const L = this.trails.enabled ? Math.max(2, Math.min(64, this.trails.points | 0)) : 0;
    if (L !== this.S.trailLen) this.S = resizeParticleSet(this.S, this.S.capacity, L);
  }

  setCollision(c: Partial<CollisionCfg>): void {
    this.collision = { ...this.collision, ...c, spheres: this.collision.spheres };
  }

  addSphereCollider(x: number, y: number, z: number, r: number): void {
    this.collision.spheres.push({ x, y, z, r: Math.max(0.001, r) });
  }

  setBounds(b: Partial<BoundsCfg>): void {
    this.bounds = { ...this.bounds, ...b, enabled: b.enabled ?? true };
  }

  setSPH(cfg: Partial<SPHConfig>): void {
    if (!this.sph) this.sph = new SPHSolver();
    this.sph.configure(cfg);
  }

  /** Emit `count` particles now from the shape. */
  burst(count: number): void {
    this.spawn(Math.max(0, count | 0), null);
  }

  /** Queue particles at a world position (sub-emitters). */
  request(x: number, y: number, z: number, vx: number, vy: number, vz: number, count: number, inherit: number): void {
    if (count > 0) this.requests.push({ x, y, z, vx, vy, vz, count: count | 0, inherit });
  }

  /** Spawn a single particle at an exact position with a velocity (used by "Emit grid" etc.). */
  spawnAt(x: number, y: number, z: number, vx: number, vy: number, vz: number): number {
    const S = this.S;
    if (S.count >= S.capacity) return -1;
    const i = S.count++;
    this.initParticle(i);
    S.px[i] = x; S.py[i] = y; S.pz[i] = z;
    S.vx[i] = vx; S.vy[i] = vy; S.vz[i] = vz;
    for (const f of this.spawnFns) f(S, i, this.dt);
    this.spawned++;
    return i;
  }

  /** Fill a box with particles on a lattice (SPH dam break / pool). */
  fillBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, spacing: number, jitter: number): void {
    const s = Math.max(0.005, spacing);
    for (let x = x0; x <= x1; x += s)
      for (let y = y0; y <= y1; y += s)
        for (let z = z0; z <= z1; z += s) {
          const j = jitter * s;
          if (this.spawnAt(x + (Math.random() - 0.5) * j, y + (Math.random() - 0.5) * j, z + (Math.random() - 0.5) * j, 0, 0, 0) < 0) return;
        }
  }

  /** Fill a vertical cylinder with particles on a lattice (candle wax, torch handle). */
  fillCylinder(x: number, z: number, radius: number, y0: number, y1: number, spacing: number, shell = 0): void {
    const s = Math.max(0.003, spacing);
    const r2 = radius * radius;
    const n = Math.floor(radius / s);
    for (let y = y0; y <= y1 + 1e-9; y += s)
      for (let i = -n; i <= n; i++)
        for (let k = -n; k <= n; k++) {
          const dx = i * s, dz = k * s;
          const d2 = dx * dx + dz * dz;
          if (d2 > r2 + 1e-12) continue;
          // hollow: only an outer shell plus the top cap (props only show their surface)
          if (shell > 0 && y < y1 - 2 * s && d2 < (radius - shell) * (radius - shell)) continue;
          // small jitter hides the lattice (no stripes on lit props)
          const j = s * 0.15;
          if (this.spawnAt(x + dx + (Math.random() - 0.5) * j, y + (Math.random() - 0.5) * j, z + dz + (Math.random() - 0.5) * j, 0, 0, 0) < 0) return;
        }
  }

  clear(): void {
    this.S.count = 0;
  }

  // ------------------------------------------------------------------ simulation

  private initParticle(i: number): void {
    const S = this.S;
    S.age[i] = 0;
    S.life[i] = 2;
    S.size[i] = S.size0[i] = 0.1;
    S.r[i] = S.g[i] = S.b[i] = S.a[i] = 1;
    S.cr[i] = S.cg[i] = S.cb[i] = S.ca[i] = 1;
    S.rot[i] = 0;
    S.rotv[i] = 0;
    S.temp[i] = this.host.ambient();
    S.fuel[i] = 0;
    S.dens[i] = 0;
    S.press[i] = 0;
    S.mass[i] = 1;
    S.frame[i] = -1;
    S.seed[i] = Math.random();
    S.c1[i] = S.c2[i] = 0;
    S.hits[i] = 0;
    S.dead[i] = 0;
    S.ax[i] = S.ay[i] = S.az[i] = 0;
    if (S.trailLen) {
      S.trailCount[i] = 0;
      S.trailHead[i] = 0;
    }
  }

  /** Samples the shape: local position and direction. */
  private sample(out: Float32Array): void {
    const sh = this.shape;
    const surf = sh.from === 'surface';
    const arc = Math.max(0, Math.min(360, sh.arc)) * DEG;
    let x = 0, y = 0, z = 0, dx = 0, dy = 1, dz = 0;
    switch (sh.type) {
      case 'point': {
        const v = randDir();
        dx = v[0]; dy = v[1]; dz = v[2];
        break;
      }
      case 'sphere':
      case 'hemisphere': {
        const v = randDir();
        if (sh.type === 'hemisphere') v[1] = Math.abs(v[1]);
        const r = sh.radius * (surf ? 1 : Math.cbrt(Math.random()));
        x = v[0] * r; y = v[1] * r; z = v[2] * r;
        dx = v[0]; dy = v[1]; dz = v[2];
        break;
      }
      case 'cone': {
        const a = Math.random() * arc;
        const rr = sh.radius * (surf ? 1 : Math.sqrt(Math.random()));
        x = Math.cos(a) * rr; z = Math.sin(a) * rr; y = 0;
        // direction: tilt by angle proportional to radial position (Unity cone)
        const t = sh.radius > 0 ? rr / sh.radius : Math.random();
        const tilt = Math.min(89, sh.angle) * DEG * (sh.radius > 0 ? t : Math.sqrt(Math.random()));
        dx = Math.cos(a) * Math.sin(tilt); dz = Math.sin(a) * Math.sin(tilt); dy = Math.cos(tilt);
        break;
      }
      case 'circle':
      case 'disc': {
        const a = Math.random() * arc;
        const rr = sh.radius * (sh.type === 'circle' || surf ? 1 : Math.sqrt(Math.random()));
        x = Math.cos(a) * rr; z = Math.sin(a) * rr;
        if (sh.type === 'circle') { dx = Math.cos(a); dz = Math.sin(a); dy = 0; }
        else { dx = 0; dy = 1; dz = 0; }
        break;
      }
      case 'edge': {
        x = (Math.random() - 0.5) * 2 * sh.radius;
        dx = 0; dy = 1; dz = 0;
        break;
      }
      case 'box': {
        x = (Math.random() - 0.5) * sh.sx;
        y = (Math.random() - 0.5) * sh.sy;
        z = (Math.random() - 0.5) * sh.sz;
        if (surf) {
          const f = Math.floor(Math.random() * 6);
          if (f === 0) x = sh.sx / 2; else if (f === 1) x = -sh.sx / 2;
          else if (f === 2) y = sh.sy / 2; else if (f === 3) y = -sh.sy / 2;
          else if (f === 4) z = sh.sz / 2; else z = -sh.sz / 2;
        }
        dx = 0; dy = 1; dz = 0;
        break;
      }
    }
    if (sh.randomDir > 0) {
      const v = randDir();
      const k = sh.randomDir;
      dx = dx * (1 - k) + v[0] * k; dy = dy * (1 - k) + v[1] * k; dz = dz * (1 - k) + v[2] * k;
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l; dy /= l; dz /= l;
    }
    const m = this.m;
    out[0] = m[0] * x + m[1] * y + m[2] * z;
    out[1] = m[3] * x + m[4] * y + m[5] * z;
    out[2] = m[6] * x + m[7] * y + m[8] * z;
    out[3] = m[0] * dx + m[1] * dy + m[2] * dz;
    out[4] = m[3] * dx + m[4] * dy + m[5] * dz;
    out[5] = m[6] * dx + m[7] * dy + m[8] * dz;
  }

  private tmp = new Float32Array(6);

  /** Spawns `n` from the shape at the emitter (or at a request position). */
  private spawn(n: number, req: SpawnRequest | null, fromPos?: number[], dt = 0): void {
    const S = this.S;
    const t = this.tmp;
    for (let k = 0; k < n; k++) {
      if (S.count >= S.capacity) return;
      const i = S.count++;
      this.initParticle(i);
      this.sample(t);
      const speed = this.shape.speedMin + Math.random() * (this.shape.speedMax - this.shape.speedMin);
      let bx: number, by: number, bz: number;
      if (req) {
        bx = req.x; by = req.y; bz = req.z;
      } else if (fromPos) {
        const f = (k + Math.random()) / n;
        bx = fromPos[0] + (this.pos[0] - fromPos[0]) * f;
        by = fromPos[1] + (this.pos[1] - fromPos[1]) * f;
        bz = fromPos[2] + (this.pos[2] - fromPos[2]) * f;
      } else {
        bx = this.pos[0]; by = this.pos[1]; bz = this.pos[2];
      }
      S.px[i] = bx + t[0];
      S.py[i] = by + t[1];
      S.pz[i] = bz + t[2];
      S.vx[i] = t[3] * speed;
      S.vy[i] = t[4] * speed;
      S.vz[i] = t[5] * speed;
      if (req && req.inherit) {
        S.vx[i] += req.vx * req.inherit;
        S.vy[i] += req.vy * req.inherit;
        S.vz[i] += req.vz * req.inherit;
      }
      for (const f of this.spawnFns) f(S, i, this.dt);
      // spread continuous emission over the frame
      if (dt > 0) {
        const sub = Math.random() * dt;
        S.px[i] += S.vx[i] * sub;
        S.py[i] += S.vy[i] * sub;
        S.pz[i] += S.vz[i] * sub;
        S.age[i] += sub;
      }
      this.spawned++;
    }
  }

  private emitting(): boolean {
    return this.time >= this.startDelay && (this.looping || this.time - this.startDelay < this.duration);
  }

  private emit(dt: number): void {
    const moved = Math.hypot(this.pos[0] - this.prevPos[0], this.pos[1] - this.prevPos[1], this.pos[2] - this.prevPos[2]);
    if (this.emitting()) {
      this.emitAcc += this.rate * dt;
      const n = Math.floor(this.emitAcc);
      this.emitAcc -= n;
      if (n > 0) this.spawn(n, null, undefined, dt);
      if (this.rateDistance > 0) {
        this.distAcc += moved * this.rateDistance;
        const m = Math.floor(this.distAcc);
        this.distAcc -= m;
        if (m > 0) this.spawn(m, null, this.prevPos);
      }
      // bursts (repeat every duration when looping)
      const local = this.time - this.startDelay;
      const cycleT = this.looping ? local % this.duration : local;
      const cycle = this.looping ? Math.floor(local / this.duration) : 0;
      if (cycle !== this.cycle) {
        this.cycle = cycle;
        for (const b of this.bursts) b.fired = 0;
      }
      for (const b of this.bursts) {
        while (b.fired < b.cycles && cycleT >= b.time + b.fired * b.interval) {
          this.spawn(b.count, null);
          b.fired++;
        }
      }
    }
    this.prevPos[0] = this.pos[0];
    this.prevPos[1] = this.pos[1];
    this.prevPos[2] = this.pos[2];
    if (this.requests.length) {
      const reqs = this.requests;
      this.requests = [];
      for (const r of reqs) this.spawn(r.count, r);
    }
  }

  /** Called once after the graph's start code ran. */
  began(): void {
    this.prevPos = [...this.pos];
  }

  /** Restart time and emission (keeps configuration and handlers). */
  restart(): void {
    this.time = 0;
    this.emitAcc = 0;
    this.distAcc = 0;
    this.requests = [];
    this.cycle = -1;
    for (const b of this.bursts) b.fired = 0;
    this.prevPos = [...this.pos];
    this.S.count = 0;
  }

  step(dt: number): void {
    const t0 = performance.now();
    this.dt = dt;
    this.spawned = 0;
    this.time += dt;
    const S = this.S;
    for (const f of this.frameFns) f(this.time, dt);
    this.emit(dt);

    // ---- per-particle update (graph) ----
    const upd = this.updateFns;
    const death = this.deathFns;
    for (let i = 0; i < S.count; i++) {
      S.age[i] += dt;
      S.ax[i] = S.ay[i] = S.az[i] = 0;
      if (S.age[i] >= S.life[i]) S.dead[i] = 1;
      else for (let k = 0; k < upd.length; k++) upd[k](S, i, dt);
      if (S.dead[i] > 0 && death.length) for (let k = 0; k < death.length; k++) death[k](S, i, dt);
    }
    compact(S);

    // ---- physics (with SPH substeps) ----
    const subs = this.sph ? Math.max(1, Math.min(8, this.sph.cfg.substeps | 0)) : 1;
    const h = dt / subs;
    let anyDead = false;
    for (let s = 0; s < subs; s++) {
      let fx: Float32Array | null = null, fy: Float32Array | null = null, fz: Float32Array | null = null;
      if (this.sph) {
        this.sph.compute(S, h);
        fx = this.sph.fx; fy = this.sph.fy; fz = this.sph.fz;
      }
      for (let i = 0; i < S.count; i++) {
        let ax = S.ax[i], ay = S.ay[i], az = S.az[i];
        if (fx) { ax += fx[i]; ay += fy![i]; az += fz![i]; }
        S.vx[i] += ax * h;
        S.vy[i] += ay * h;
        S.vz[i] += az * h;
        S.px[i] += S.vx[i] * h;
        S.py[i] += S.vy[i] * h;
        S.pz[i] += S.vz[i] * h;
        S.rot[i] += S.rotv[i] * h;
        if (this.collide(i)) anyDead = true;
      }
    }
    if (anyDead) {
      if (death.length) for (let i = 0; i < S.count; i++) if (S.dead[i] > 0) for (const f of death) f(S, i, dt);
      compact(S);
    }
    if (S.trailLen) this.recordTrails();
    this.stepMs = performance.now() - t0;
  }

  /** Ground plane, sphere colliders, bounds box. Returns true if the particle was killed. */
  private collide(i: number): boolean {
    const S = this.S;
    const c = this.collision;
    let hit = false;
    const rad = S.size[i] * c.radiusScale;
    if (c.ground && S.py[i] < c.groundY + rad) {
      S.py[i] = c.groundY + rad;
      if (S.vy[i] < 0) {
        S.vimp[i] = -S.vy[i];
        S.vy[i] = -S.vy[i] * c.bounce;
        S.vx[i] *= 1 - c.friction;
        S.vz[i] *= 1 - c.friction;
        hit = true;
      }
    }
    for (let k = 0; k < c.spheres.length; k++) {
      const sp = c.spheres[k];
      const dx = S.px[i] - sp.x, dy = S.py[i] - sp.y, dz = S.pz[i] - sp.z;
      const d = Math.hypot(dx, dy, dz);
      const R = sp.r + rad;
      if (d < R && d > 1e-6) {
        const nx = dx / d, ny = dy / d, nz = dz / d;
        S.px[i] = sp.x + nx * R; S.py[i] = sp.y + ny * R; S.pz[i] = sp.z + nz * R;
        const vn = S.vx[i] * nx + S.vy[i] * ny + S.vz[i] * nz;
        if (vn < 0) {
          S.vimp[i] = -vn;
          S.vx[i] -= (1 + c.bounce) * vn * nx;
          S.vy[i] -= (1 + c.bounce) * vn * ny;
          S.vz[i] -= (1 + c.bounce) * vn * nz;
          S.vx[i] *= 1 - c.friction; S.vy[i] *= 1 - c.friction; S.vz[i] *= 1 - c.friction;
          hit = true;
        }
      }
    }
    const b = this.bounds;
    if (b.enabled) {
      // Galaxy Engine's groundModeBoundary in 3D: reflect with damping, tangential friction
      const keep = 1 - b.friction;
      if (S.px[i] < b.min[0]) { S.px[i] = b.min[0]; if (S.vx[i] < 0) S.vx[i] *= -b.damping; S.vy[i] *= keep; S.vz[i] *= keep; }
      if (S.px[i] > b.max[0]) { S.px[i] = b.max[0]; if (S.vx[i] > 0) S.vx[i] *= -b.damping; S.vy[i] *= keep; S.vz[i] *= keep; }
      if (S.py[i] < b.min[1]) { S.py[i] = b.min[1]; if (S.vy[i] < 0) S.vy[i] *= -b.damping; S.vx[i] *= keep; S.vz[i] *= keep; }
      if (S.py[i] > b.max[1]) { S.py[i] = b.max[1]; if (S.vy[i] > 0) S.vy[i] *= -b.damping; S.vx[i] *= keep; S.vz[i] *= keep; }
      if (S.pz[i] < b.min[2]) { S.pz[i] = b.min[2]; if (S.vz[i] < 0) S.vz[i] *= -b.damping; S.vx[i] *= keep; S.vy[i] *= keep; }
      if (S.pz[i] > b.max[2]) { S.pz[i] = b.max[2]; if (S.vz[i] > 0) S.vz[i] *= -b.damping; S.vx[i] *= keep; S.vy[i] *= keep; }
    }
    if (hit) {
      S.hits[i]++;
      if (c.lifeLoss > 0) S.age[i] += S.life[i] * c.lifeLoss;
      if (c.kill) S.dead[i] = 1;
      for (const f of this.collisionFns) f(S, i, this.dt);
      if (S.age[i] >= S.life[i]) S.dead[i] = 1;
    }
    return S.dead[i] > 0;
  }

  private recordTrails(): void {
    const S = this.S;
    const L = S.trailLen;
    const md2 = this.trails.minDist * this.trails.minDist;
    for (let i = 0; i < S.count; i++) {
      const base = i * L * 3;
      const cnt = S.trailCount[i];
      if (cnt > 0) {
        const last = (S.trailHead[i] - 1 + L) % L;
        const o = base + last * 3;
        const dx = S.px[i] - S.trail[o], dy = S.py[i] - S.trail[o + 1], dz = S.pz[i] - S.trail[o + 2];
        if (dx * dx + dy * dy + dz * dz < md2) continue;
      }
      const o = base + S.trailHead[i] * 3;
      S.trail[o] = S.px[i];
      S.trail[o + 1] = S.py[i];
      S.trail[o + 2] = S.pz[i];
      S.trailHead[i] = (S.trailHead[i] + 1) % L;
      if (cnt < L) S.trailCount[i] = cnt + 1;
    }
  }
}

const _d = [0, 0, 0];
function randDir(): number[] {
  const u = Math.random() * 2 - 1;
  const a = Math.random() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  _d[0] = Math.cos(a) * s;
  _d[1] = u;
  _d[2] = Math.sin(a) * s;
  return _d;
}
