/**
 * The scene: emitters compiled from blueprints, stepped together. Sub-emitters route through
 * `subEmit(name, …)`. Each emitter's graph is compiled with `compileParticles` (@blueprintsjs/particles)
 * and run with `ctx = { E: emitter, W: world, P: lib }`.
 */

import type { Diagnostic, NodeRegistry } from '@blueprintsjs/core';
import { compileParticles, type ParticleGraph } from '@blueprintsjs/particles';
import { Emitter } from './Emitter';
import { lib } from './lib';
import { curl3, simplex3 } from './noise';

export interface EmitterDoc {
  id: string;
  name: string;
  enabled: boolean;
  blueprint: ParticleGraph;
}

export interface SceneSettings {
  background: string;
  ground: boolean;
  bloom: number;
  exposure: number;
  ambientTemp: number;
  timeScale: number;
  /** Show emitter gizmos (bounds, colliders, axes). */
  gizmos?: boolean;
  camera?: { yaw: number; pitch: number; dist: number; target: [number, number, number] };
}

export interface Project {
  format: 'particles-system';
  version: 1;
  name: string;
  emitters: EmitterDoc[];
  scene: SceneSettings;
}

export const defaultScene = (): SceneSettings => ({
  background: '#0d0f14',
  ground: true,
  bloom: 0.8,
  exposure: 1,
  ambientTemp: 300,
  timeScale: 1,
});

export interface CompiledInfo {
  id: string;
  code: string;
  diagnostics: Diagnostic[];
  error: string | null;
}

const P = { ...lib, curl3, simplex3, tmp: new Float32Array(4) };

/** Water plane drawn by the renderer; ripples come from graph events ("Ripple on water"). */
export interface WaterCfg {
  level: number;
  color: string;
  /** Ring wave speed (m/s), wavelength (m), decay (1/s). */
  speed: number;
  wavelength: number;
  decay: number;
  /** Small ambient waves. */
  chop: number;
  /** Size of the square around the origin where ripples are drawn (m). */
  area: number;
}

export interface Ripple {
  x: number;
  z: number;
  t0: number;
  amp: number;
}

export const MAX_RIPPLES = 8192;

/** Point light from a flame: lights sphere-rendered particles (wax, handles). */
export interface PointLight {
  x: number;
  y: number;
  z: number;
  color: string;
  intensity: number;
  range: number;
  flicker: number;
  /** Intensity this frame (with flicker). */
  current: number;
}

/**
 * Where collisions sound: a module exported by the sound editor (`*.sound.js`, `createSound()`), see
 * World.soundImpact. Packed impact: x, y, z relative to the listener (y up, −z ahead), speed into the surface,
 * mass (kg), size (m), liquid (1 / 0), restitution.
 */
export interface SoundSink {
  impacts(channel: string, data: Float32Array, span: number): void;
}

export class World {
  emitters: Emitter[] = [];
  compiled = new Map<string, CompiledInfo>();
  time = 0;
  scene: SceneSettings = defaultScene();
  /** Simulation time spent last frame, ms. */
  stepMs = 0;
  water: WaterCfg | null = null;
  light: PointLight | null = null;

  setLight(x: number, y: number, z: number, color: string, intensity: number, range: number, flicker: number): void {
    const cur = this.light?.current ?? intensity;
    this.light = { x, y, z, color, intensity, range: Math.max(0.01, range), flicker, current: cur };
  }
  ripples: Ripple[] = [];

  setWater(cfg: Partial<WaterCfg>): void {
    this.water = { level: 0, color: '#0c1a24', speed: 0.3, wavelength: 0.06, decay: 1.2, chop: 0.3, area: 8, ...(this.water || {}), ...cfg };
  }

  addRipple(x: number, z: number, amp: number): void {
    this.ripples.push({ x, z, t0: this.time, amp });
    if (this.ripples.length > MAX_RIPPLES) this.ripples.splice(0, this.ripples.length - MAX_RIPPLES);
  }

  constructor(private registry: NodeRegistry) {}

  /** Sound of the collisions (null — silent). */
  sound: SoundSink | null = null;
  /** The listener: the camera's position and yaw (rad); impacts are sent relative to it. */
  listener = { x: 0, y: 1.7, z: 6, yaw: 0 };
  private soundBuf = new Map<string, number[]>();

  /** A collision for the sound (block "Impact sound"); size 0 — a sphere of water (liquid) or stone of the mass. */
  soundImpact(channel: string, x: number, y: number, z: number, speed: number, mass: number, size: number, liquid: number, e: number): void {
    if (!this.sound || !(speed > 0) || !(mass > 0)) return;
    const L = this.listener;
    const dx = x - L.x;
    const dz = z - L.z;
    // the camera looks along −(sin yaw, cos yaw): right = (cos yaw, −sin yaw), ahead = −z of the listener
    const c = Math.cos(L.yaw);
    const s = Math.sin(L.yaw);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const D = size > 0 ? size : Math.cbrt((6 * mass) / (Math.PI * (liquid ? 1000 : 2500)));
    let buf = this.soundBuf.get(channel);
    if (!buf) this.soundBuf.set(channel, (buf = []));
    if (buf.length < 8 * 4096) buf.push(lx, y - L.y, lz, speed, mass, D, liquid ? 1 : 0, e);
  }

  private flushSound(dt: number): void {
    if (!this.sound) return;
    for (const [ch, buf] of this.soundBuf) {
      if (!buf.length) continue;
      this.sound.impacts(ch, Float32Array.from(buf), dt);
      buf.length = 0;
    }
  }

  ambient(): number {
    return this.scene.ambientTemp;
  }

  find(name: string): Emitter | undefined {
    return this.emitters.find((e) => e.name === name) || this.emitters.find((e) => e.id === name);
  }

  /** Sub-emitter: queue `count` particles in emitter `name` at a position. */
  subEmit(name: string, x: number, y: number, z: number, vx: number, vy: number, vz: number, count: number, inherit: number): void {
    const e = this.find(name);
    if (e) e.request(x, y, z, vx, vy, vz, count, inherit);
  }

  /** Compiles and starts every enabled emitter of the project. */
  load(project: Project): void {
    this.scene = { ...defaultScene(), ...project.scene };
    this.emitters = [];
    this.compiled.clear();
    this.time = 0;
    this.water = null;
    this.light = null;
    this.ripples = [];
    const runs: [Emitter, (root: unknown, ctx: unknown) => unknown][] = [];
    for (const doc of project.emitters) {
      if (!doc.enabled) continue;
      const em = new Emitter(doc.id, doc.name, this);
      const info: CompiledInfo = { id: doc.id, code: '', diagnostics: [], error: null };
      try {
        const res = compileParticles(doc.blueprint, this.registry, { comments: true });
        info.code = res.code;
        info.diagnostics = res.diagnostics;
        // eslint-disable-next-line no-new-func
        const run = new Function(`return (${res.code});`)() as (root: unknown, ctx: unknown) => unknown;
        runs.push([em, run]);
      } catch (e) {
        info.error = String((e as Error).message || e);
        em.error = info.error;
      }
      this.compiled.set(doc.id, info);
      this.emitters.push(em);
    }
    // all emitters exist before any graph runs (sub-emitters may reference each other)
    for (const [em, run] of runs) {
      try {
        run(typeof document !== 'undefined' ? document : null, { params: {}, E: em, W: this, P });
        em.began();
      } catch (e) {
        em.error = String((e as Error).message || e);
        const info = this.compiled.get(em.id);
        if (info) info.error = em.error;
      }
    }
    for (const em of this.emitters) if (em.prewarm && em.looping && !em.error) this.prewarm(em);
    this.emitters.sort((a, b) => a.renderer.order - b.renderer.order);
  }

  private prewarm(em: Emitter): void {
    const dt = 1 / 30;
    for (let t = 0; t < em.duration; t += dt) this.stepEmitter(em, dt);
  }

  private stepEmitter(em: Emitter, dt: number): void {
    if (em.error) return;
    try {
      em.step(dt);
    } catch (e) {
      em.error = String((e as Error).message || e);
      const info = this.compiled.get(em.id);
      if (info) info.error = em.error;
    }
  }

  step(dt: number): void {
    const t0 = performance.now();
    this.time += dt;
    for (const em of this.emitters) this.stepEmitter(em, dt);
    if (this.light) {
      const L = this.light;
      const f = 0.6 * simplex3(this.time * 7, 3.1, 0) + 0.4 * simplex3(this.time * 17, 8.3, 0);
      L.current = Math.max(0, L.intensity * (1 + L.flicker * f));
    }
    this.flushSound(dt);
    if (this.ripples.length && this.time - this.ripples[0].t0 > 3) this.ripples = this.ripples.filter((r) => this.time - r.t0 < 3);
    this.stepMs = performance.now() - t0;
  }

  get particleCount(): number {
    let n = 0;
    for (const e of this.emitters) n += e.S.count;
    return n;
  }
}
