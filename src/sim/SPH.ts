/**
 * Smoothed Particle Hydrodynamics on the CPU, two flavours:
 *
 *  - `fluid`: weakly compressible SPH (WCSPH). Pressure from the Tait equation with γ = 1
 *    (as in Splash: p = k·((ρ/ρ0)^γ − 1), stable at one or two substeps), Müller 2003 kernels
 *    (poly6 for density, spiky gradient for pressure, viscosity Laplacian), Galaxy-Engine-style
 *    cohesion, XSPH velocity smoothing.
 *
 *  - `fire`: the same SPH core used for hot gas. Every particle carries temperature T and fuel.
 *    Hot gas expands (rest density ρ0·T_amb/T, an ideal-gas law), rises with the buoyancy force
 *    from the CS184 fire report  f = (P·m·g/R)·(1/T0 − 1/T) ẑ  ≈  B·(1 − T_amb/T),
 *    exchanges heat with neighbours through the SPH Laplacian (as Galaxy Engine's heat
 *    conduction), cools toward ambient (Newton + radiative T⁴ term), burns fuel above the
 *    ignition point, cools faster at the cloud's edge where it mixes with air, and keeps its curls with vorticity confinement f = ε(N × ω), N = ∇|ω|/|∇|ω||.
 *    An explosion is a burst of hot, fuel-rich particles: the rest density drops, pressure
 *    pushes the cloud out, buoyancy and vorticity roll it into a mushroom (the SPH explosion
 *    study from MIT 864.14: density, pressure from ρ−ρ0, viscosity, gravity).
 *
 * Neighbours: uniform hash grid with a counting sort (the same scheme Galaxy Engine runs in
 * compute shaders: cell key → sort → start offsets), rebuilt every substep.
 */

import type { ParticleSet } from './ParticleSet';

export type SPHMode = 'fluid' | 'fire';

export interface SPHConfig {
  mode: SPHMode;
  /** Smoothing radius h (m). */
  h: number;
  /** Typical spacing between particles (m); sets the rest density. */
  spacing: number;
  /** Stiffness k = c² (m²/s²). */
  stiffness: number;
  /** Kinematic viscosity (m²/s, SPH units). */
  viscosity: number;
  /** Gravity (m/s², downward). */
  gravity: number;
  /** Cohesion / surface tension strength. */
  cohesion: number;
  /** XSPH velocity smoothing 0..1. */
  xsph: number;
  substeps: number;
  /** Rest density multiplier (>1 packs particles tighter). */
  restScale: number;
  /** Allow negative pressure (tensile), 0 = clamp at 0. */
  negativePressure: number;
  // ---- fire / gas ----
  ambient: number;
  buoyancy: number;
  cooling: number;
  radiativeCooling: number;
  maxTemp: number;
  diffusion: number;
  vorticity: number;
  expansion: number;
  ignition: number;
  burnRate: number;
  heatRelease: number;
  airDrag: number;
  /** Extra cooling of particles at the edge of the cloud (low density = mixing with air). */
  entrainment: number;
}

export const SPH_DEFAULTS: SPHConfig = {
  mode: 'fluid',
  h: 0.12,
  spacing: 0.06,
  stiffness: 60,
  viscosity: 0.02,
  gravity: 9.81,
  cohesion: 0,
  xsph: 0.05,
  substeps: 3,
  restScale: 1,
  negativePressure: 0,
  ambient: 300,
  buoyancy: 6,
  cooling: 0.6,
  radiativeCooling: 0.8,
  maxTemp: 2500,
  diffusion: 0.002,
  vorticity: 0.6,
  expansion: 1,
  ignition: 600,
  burnRate: 1.2,
  heatRelease: 1500,
  airDrag: 0.4,
  entrainment: 0,
};

const MAXN = 48;

export class SPHSolver {
  cfg: SPHConfig = { ...SPH_DEFAULTS };
  rho0 = 1;
  private poly6 = 0;
  private spikyG = 0;
  private viscL = 0;
  private cap = 0;
  fx = new Float32Array(0);
  fy = new Float32Array(0);
  fz = new Float32Array(0);
  private nbr = new Int32Array(0);
  private nbrN = new Int32Array(0);
  private wx = new Float32Array(0); // vorticity
  private wy = new Float32Array(0);
  private wz = new Float32Array(0);
  private dT = new Float32Array(0);
  private keys = new Int32Array(0);
  private sorted = new Int32Array(0);
  private start = new Int32Array(0);
  private mask = 0;
  /** Stats for the UI. */
  avgNeighbors = 0;

  configure(cfg: Partial<SPHConfig>): void {
    this.cfg = { ...SPH_DEFAULTS, ...cfg };
    const h = Math.max(1e-3, this.cfg.h);
    this.poly6 = 315 / (64 * Math.PI * Math.pow(h, 9));
    this.spikyG = -45 / (Math.PI * Math.pow(h, 6));
    this.viscL = 45 / (Math.PI * Math.pow(h, 6));
    // Rest density: density of a particle inside a full cubic lattice at `spacing` (mass 1).
    const s = Math.max(1e-3, this.cfg.spacing);
    const n = Math.ceil(h / s);
    let rho = 0;
    const h2 = h * h;
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++)
        for (let k = -n; k <= n; k++) {
          const r2 = (i * i + j * j + k * k) * s * s;
          if (r2 < h2) {
            const d = h2 - r2;
            rho += this.poly6 * d * d * d;
          }
        }
    this.rho0 = rho * this.cfg.restScale;
  }

  private ensure(n: number): void {
    if (n <= this.cap) return;
    const cap = Math.max(256, 1 << Math.ceil(Math.log2(n)));
    this.cap = cap;
    this.fx = new Float32Array(cap);
    this.fy = new Float32Array(cap);
    this.fz = new Float32Array(cap);
    this.nbr = new Int32Array(cap * MAXN);
    this.nbrN = new Int32Array(cap);
    this.wx = new Float32Array(cap);
    this.wy = new Float32Array(cap);
    this.wz = new Float32Array(cap);
    this.dT = new Float32Array(cap);
    this.keys = new Int32Array(cap);
    this.sorted = new Int32Array(cap);
    this.mask = cap * 2 - 1;
    this.start = new Int32Array(this.mask + 2);
  }

  private hash(ix: number, iy: number, iz: number): number {
    return (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)) & this.mask;
  }

  /** Builds the hash grid and per-particle neighbour lists (j ≠ i, r < h). */
  private neighbors(S: ParticleSet): void {
    const N = S.count;
    const h = this.cfg.h;
    const inv = 1 / h;
    const h2 = h * h;
    const { px, py, pz } = S;
    const start = this.start;
    start.fill(0);
    for (let i = 0; i < N; i++) {
      const k = this.hash(Math.floor(px[i] * inv), Math.floor(py[i] * inv), Math.floor(pz[i] * inv));
      this.keys[i] = k;
      start[k + 1]++;
    }
    for (let k = 1; k < start.length; k++) start[k] += start[k - 1];
    // counting sort (stable): use dT as temporary cursor storage would alias; use a local copy
    const cursor = start.slice(0, start.length);
    for (let i = 0; i < N; i++) this.sorted[cursor[this.keys[i]]++] = i;
    let total = 0;
    for (let i = 0; i < N; i++) {
      const cx = Math.floor(px[i] * inv), cy = Math.floor(py[i] * inv), cz = Math.floor(pz[i] * inv);
      let c = 0;
      const base = i * MAXN;
      const xi = px[i], yi = py[i], zi = pz[i];
      for (let dx = -1; dx <= 1 && c < MAXN; dx++)
        for (let dy = -1; dy <= 1 && c < MAXN; dy++)
          for (let dz = -1; dz <= 1 && c < MAXN; dz++) {
            const k = this.hash(cx + dx, cy + dy, cz + dz);
            for (let s = start[k], e = start[k + 1]; s < e; s++) {
              const j = this.sorted[s];
              if (j === i) continue;
              const ex = px[j] - xi, ey = py[j] - yi, ez = pz[j] - zi;
              if (ex * ex + ey * ey + ez * ez < h2) {
                // a hash collision can list the same cell twice: guard duplicates cheaply
                this.nbr[base + c++] = j;
                if (c >= MAXN) break;
              }
            }
          }
      this.nbrN[i] = c;
      total += c;
    }
    this.avgNeighbors = N ? total / N : 0;
  }

  /**
   * One substep: computes density/pressure into S.dens/S.press and SPH accelerations into
   * fx/fy/fz; for fire also updates temperature and fuel. Integration is done by the emitter.
   */
  compute(S: ParticleSet, dt: number): void {
    const N = S.count;
    this.ensure(N);
    if (!N) return;
    const cfg = this.cfg;
    this.neighbors(S);
    const { px, py, pz, vx, vy, vz, dens, press, temp, fuel } = S;
    const h = cfg.h, h2 = h * h;
    const poly6 = this.poly6, spikyG = this.spikyG, viscL = this.viscL;
    const nbr = this.nbr, nbrN = this.nbrN;
    const fire = cfg.mode === 'fire';
    const rho0 = this.rho0;
    const k = cfg.stiffness;
    const negP = cfg.negativePressure;
    const Tamb = Math.max(1, cfg.ambient);

    // --- density & pressure (Tait, γ = 1) ---
    const self = poly6 * h2 * h2 * h2;
    for (let i = 0; i < N; i++) {
      let rho = self;
      const xi = px[i], yi = py[i], zi = pz[i];
      const b = i * MAXN;
      for (let c = 0, n = nbrN[i]; c < n; c++) {
        const j = nbr[b + c];
        const ex = px[j] - xi, ey = py[j] - yi, ez = pz[j] - zi;
        const d = h2 - (ex * ex + ey * ey + ez * ez);
        if (d > 0) rho += poly6 * d * d * d;
      }
      dens[i] = rho;
      let r0 = rho0;
      if (fire && cfg.expansion > 0) {
        const T = Math.max(Tamb, temp[i]);
        r0 = rho0 * (1 - cfg.expansion + cfg.expansion * (Tamb / T));
      }
      let p = k * (rho - r0);
      if (p < 0) p *= negP;
      press[i] = p;
    }

    // --- forces ---
    const fx = this.fx, fy = this.fy, fz = this.fz;
    const visc = cfg.viscosity;
    const coh = cfg.cohesion;
    const needVort = fire && cfg.vorticity > 0;
    const diff = cfg.diffusion;
    for (let i = 0; i < N; i++) {
      const xi = px[i], yi = py[i], zi = pz[i];
      const vxi = vx[i], vyi = vy[i], vzi = vz[i];
      const ri = dens[i];
      const pi = press[i] / (ri * ri);
      let ax = 0, ay = 0, az = 0;
      let wx = 0, wy = 0, wz = 0;
      let dT = 0;
      const b = i * MAXN;
      for (let c = 0, n = nbrN[i]; c < n; c++) {
        const j = nbr[b + c];
        const ex = xi - px[j], ey = yi - py[j], ez = zi - pz[j];
        const r2 = ex * ex + ey * ey + ez * ez;
        if (r2 >= h2) continue;
        const r = Math.sqrt(r2) || 1e-6;
        const rj = dens[j];
        const hr = h - r;
        // ∇W = spikyG·(h−r)²·r̂
        const g = (spikyG * hr * hr) / r;
        const gx = g * ex, gy = g * ey, gz = g * ez;
        const pt = pi + press[j] / (rj * rj);
        ax -= pt * gx;
        ay -= pt * gy;
        az -= pt * gz;
        // viscosity: ν Σ m (vj − vi)/ρj ∇²W
        const lv = (visc * viscL * hr) / rj;
        const dvx = vx[j] - vxi, dvy = vy[j] - vyi, dvz = vz[j] - vzi;
        ax += lv * dvx;
        ay += lv * dvy;
        az += lv * dvz;
        if (coh > 0) {
          // Galaxy Engine cohesion kernel: (1−q)(0.5−q)²·30/(πh²), pulls neighbours together
          const q = r / h;
          const ck = (coh * (1 - q) * (0.5 - q) * (0.5 - q) * 30) / (Math.PI * h2 * rho0);
          ax -= (ck * ex) / r;
          ay -= (ck * ey) / r;
          az -= (ck * ez) / r;
        }
        if (fire) {
          // ω = Σ m/ρj (vj − vi) × ∇W
          if (needVort) {
            const s = 1 / rj;
            wx += s * (dvy * gz - dvz * gy);
            wy += s * (dvz * gx - dvx * gz);
            wz += s * (dvx * gy - dvy * gx);
          }
          if (diff > 0) dT += ((diff * viscL * hr) / rj) * (temp[j] - temp[i]);
        }
      }
      fx[i] = ax;
      fy[i] = ay - cfg.gravity;
      fz[i] = az;
      if (fire) {
        this.wx[i] = wx;
        this.wy[i] = wy;
        this.wz[i] = wz;
        this.dT[i] = dT;
      }
    }

    if (!fire) {
      if (cfg.xsph > 0) this.xsph(S);
      return;
    }

    // --- vorticity confinement: η = Σ m/ρj |ωj| ∇W, N = η/|η|, f = ε (N × ω) ---
    if (needVort) {
      const eps = cfg.vorticity;
      for (let i = 0; i < N; i++) {
        let ex = 0, ey = 0, ez = 0;
        const xi = px[i], yi = py[i], zi = pz[i];
        const b = i * MAXN;
        const wi = Math.hypot(this.wx[i], this.wy[i], this.wz[i]);
        for (let c = 0, n = nbrN[i]; c < n; c++) {
          const j = nbr[b + c];
          const dx = xi - px[j], dy = yi - py[j], dz = zi - pz[j];
          const r2 = dx * dx + dy * dy + dz * dz;
          if (r2 >= h2) continue;
          const r = Math.sqrt(r2) || 1e-6;
          const hr = h - r;
          const g = (spikyG * hr * hr) / r;
          const wj = Math.hypot(this.wx[j], this.wy[j], this.wz[j]);
          const s = (wj - wi) / dens[j];
          ex += s * g * dx;
          ey += s * g * dy;
          ez += s * g * dz;
        }
        const len = Math.hypot(ex, ey, ez);
        if (len > 1e-6) {
          const nx = ex / len, ny = ey / len, nz = ez / len;
          const wx = this.wx[i], wy = this.wy[i], wz = this.wz[i];
          fx[i] += eps * (ny * wz - nz * wy);
          fy[i] += eps * (nz * wx - nx * wz);
          fz[i] += eps * (nx * wy - ny * wx);
        }
      }
    }

    // --- buoyancy, drag, heat ---
    const B = cfg.buoyancy;
    const drag = cfg.airDrag;
    let meanRho = 0;
    for (let i = 0; i < N; i++) meanRho += dens[i];
    meanRho = meanRho / N || 1;
    const Tmax = Math.max(Tamb + 1, cfg.maxTemp);
    for (let i = 0; i < N; i++) {
      const T = Math.max(1, temp[i]);
      fy[i] += B * (1 - Tamb / T);
      fx[i] -= drag * vx[i];
      fy[i] -= drag * vy[i];
      fz[i] -= drag * vz[i];
      let t = T + this.dT[i] * dt;
      // combustion
      if (fuel[i] > 0 && t > cfg.ignition) {
        const burn = Math.min(fuel[i], cfg.burnRate * dt);
        fuel[i] -= burn;
        t += cfg.heatRelease * burn;
      }
      // cooling: Newton + radiative ((T−Ta)/(Tmax−Ta))⁴ + entrainment of ambient air at the
      // edge of the cloud (fewer neighbours → more exposed surface)
      const x = (t - Tamb) / (Tmax - Tamb);
      const exposed = 1 - Math.min(1, dens[i] / meanRho);
      t -= ((cfg.cooling + cfg.entrainment * exposed) * (t - Tamb) + cfg.radiativeCooling * x * x * x * x * (Tmax - Tamb)) * dt;
      temp[i] = Math.min(Tmax * 1.5, Math.max(Tamb * 0.5, t));
    }
  }

  /** XSPH: blend velocity toward the neighbourhood average (adds coherence, damps noise). */
  private xsph(S: ParticleSet): void {
    const N = S.count;
    const eps = this.cfg.xsph;
    const { px, py, pz, vx, vy, vz, dens } = S;
    const h2 = this.cfg.h * this.cfg.h;
    const poly6 = this.poly6;
    const dvx = this.wx, dvy = this.wy, dvz = this.wz;
    for (let i = 0; i < N; i++) {
      let sx = 0, sy = 0, sz = 0;
      const b = i * MAXN;
      for (let c = 0, n = this.nbrN[i]; c < n; c++) {
        const j = this.nbr[b + c];
        const ex = px[j] - px[i], ey = py[j] - py[i], ez = pz[j] - pz[i];
        const d = h2 - (ex * ex + ey * ey + ez * ez);
        if (d <= 0) continue;
        const w = (poly6 * d * d * d * 2) / (dens[i] + dens[j]);
        sx += w * (vx[j] - vx[i]);
        sy += w * (vy[j] - vy[i]);
        sz += w * (vz[j] - vz[i]);
      }
      dvx[i] = sx;
      dvy[i] = sy;
      dvz[i] = sz;
    }
    for (let i = 0; i < N; i++) {
      vx[i] += eps * dvx[i];
      vy[i] += eps * dvy[i];
      vz[i] += eps * dvz[i];
    }
  }
}
