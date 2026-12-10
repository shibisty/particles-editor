/**
 * Ready-made scenes. The classic ones re-create the effects of particles-training (Unity
 * "Visual Effects with Particles": embers, sprite-sheet fire, flamethrower, electrical sparks
 * with trails and bounces, waterfall, rain with sub-emitters, rate over distance); the SPH ones
 * use the solvers (dam break as in Splash / Galaxy Engine, buoyant fire, explosion).
 */

import type { NodeDef } from '@blueprintsjs/core';
import { PARTICLE_NODES, createParticleGraph, type ParticleGraph } from '@blueprintsjs/particles';
import { defaultScene, type EmitterDoc, type Project, type SceneSettings } from './sim/World';

type Step = [type: string, props?: Record<string, unknown>, id?: string];
interface Chain {
  on: string;
  id?: string;
  steps: Step[];
}
interface Graph {
  chains: Chain[];
  /** Pure / extra nodes: [type, props, id]. */
  extra?: Step[];
  /** Data links: [fromId, fromPin, toId, toPin]. */
  links?: [string, string, string, string][];
  /** Hand placement: id → [anchor id, dx, dy] (applied after the automatic layout). */
  place?: Record<string, [string, number, number]>;
}

const DEFS = new Map<string, NodeDef>(PARTICLE_NODES.map((d) => [d.type, d]));

function pins(type: string): number {
  const d = DEFS.get(type);
  if (!d) return 3;
  const p = typeof d.ports === 'function' ? d.ports({}) : d.ports;
  return Math.max(p.inputs.length, p.outputs.length) + (d.props?.length || 0) * 0.6;
}

let seq = 0;
export function uid(prefix = 'em'): string {
  seq++;
  return `${prefix}_${Date.now().toString(36)}${seq.toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
}

export function graph(name: string, g: Graph): ParticleGraph {
  const nodes: ParticleGraph['nodes'] = [];
  const links: ParticleGraph['links'] = [];
  let k = 0;
  let y = 40;
  const pos = new Map<string, [number, number]>();
  for (const ch of g.chains) {
    const evId = ch.id || `n${++k}`;
    nodes.push({ id: evId, type: ch.on, pos: [40, y] });
    pos.set(evId, [40, y]);
    let prev = evId;
    let x = 40 + 260;
    let maxH = 80;
    for (const [type, props, id] of ch.steps) {
      const nid = id || `n${++k}`;
      nodes.push({ id: nid, type, pos: [x, y], props: props ? { ...props } : undefined });
      pos.set(nid, [x, y]);
      links.push({ from: [prev, 'then'], to: [nid, 'exec'] });
      prev = nid;
      x += 290;
      maxH = Math.max(maxH, 70 + pins(type) * 26);
    }
    y += maxH + 40;
  }
  let ex = 40;
  for (const [type, props, id] of g.extra || []) {
    const nid = id || `n${++k}`;
    // under the node it feeds, if any
    const to = (g.links || []).find((l) => l[0] === nid);
    const at = to && pos.get(to[2]);
    const p: [number, number] = at ? [at[0] - 120 + (ex % 3) * 30, y] : [ex, y];
    nodes.push({ id: nid, type, pos: p, props: props ? { ...props } : undefined });
    ex += 240;
  }
  for (const [a, ap, b, bp] of g.links || []) links.push({ from: [a, ap], to: [b, bp] });
  if (g.place) {
    const at = new Map(nodes.map((n) => [n.id, n]));
    for (const [id, [anchor, dx, dy]] of Object.entries(g.place)) {
      const n = at.get(id), a = at.get(anchor);
      if (n && a) n.pos = [a.pos[0] + dx, a.pos[1] + dy];
    }
  }
  return createParticleGraph({ name, nodes, links });
}

function emitter(name: string, g: Graph, layout = false): EmitterDoc & { layout?: boolean } {
  return { id: uid(), name, enabled: true, blueprint: graph(name, g), ...(layout ? { layout: true } : {}) };
}

function project(name: string, emitters: EmitterDoc[], scene: Partial<SceneSettings> = {}): Project {
  return { format: 'particles-system', version: 1, name, emitters, scene: { ...defaultScene(), ...scene } };
}

// ----------------------------------------------------------------------------- building blocks

const embers = (name = 'Угли', y = 0.1, rate = 25): EmitterDoc =>
  emitter(name, {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 500, prewarm: true }],
        ['ps.shape', { shape: 'cone', radius: 0.3, angle: 40, speedMin: 1, speedMax: 2 }],
        ['ps.rate', { rate }],
        ['ps.renderer', { mode: 'stretched', blend: 'additive', texture: 'glow', lengthScale: 3, speedScale: 0.06, intensity: 2, order: 2 }],
        ['ps.transform', { y }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 1.5, max: 3 }],
        ['ps.setSize', { min: 0.025, max: 0.05 }],
        ['ps.setColor', { color: '#ffb040', intensity: 4 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.noise', { strength: 1.5, frequency: 1.2, scroll: 0.5 }],
        ['ps.drag', { k: 1 }],
        ['ps.force', { x: 0, y: 0.9, z: 0 }],
        ['ps.colorOverLife', { gradient: '0:#ffffff00, 0.1:#ffffff, 0.6:#ff8030, 1:#ff200000' }],
      ] },
    ],
  });

// ----------------------------------------------------------------------------- presets

function campfire(): Project {
  const fire = emitter('Пламя', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 300, prewarm: true }],
        ['ps.shape', { shape: 'disc', radius: 0.22, speedMin: 0.2, speedMax: 0.5 }],
        ['ps.rate', { rate: 45 }],
        ['ps.renderer', { mode: 'billboard', blend: 'additive', texture: 'flame_round', sheet: 'life', cycles: 1, intensity: 1.6, order: 1 }],
        ['ps.transform', { y: 0.05 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 0.8, max: 1.2 }],
        ['ps.setSize', { min: 0.55, max: 0.85 }],
        ['ps.setRotation', { min: -12, max: 12 }],
        ['ps.setColor', { color: '#ffd8a8', intensity: 2 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.force', { x: 0, y: 1.6, z: 0 }],
        ['ps.noise', { strength: 1.2, frequency: 1.5, scroll: 1 }],
        ['ps.sizeOverLife', { curve: 'custom', custom: '0:0.4, 0.25:1, 1:0.35', from: 0, to: 1 }],
        ['ps.colorOverLife', { gradient: '0:#ffffff00, 0.15:#ffffff, 0.7:#ffffffc0, 1:#ffffff00' }],
      ] },
    ],
  });
  const smoke = emitter('Дым', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 200, prewarm: true }],
        ['ps.shape', { shape: 'disc', radius: 0.3, speedMin: 0.3, speedMax: 0.6 }],
        ['ps.rate', { rate: 10 }],
        ['ps.renderer', { mode: 'billboard', blend: 'alpha', texture: 'smoke_puff', sheet: 'life', sort: true, order: 0 }],
        ['ps.transform', { y: 0.7 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 3, max: 4 }],
        ['ps.setSize', { min: 0.6, max: 0.9 }],
        ['ps.setRotation', { min: 0, max: 360, wmin: -20, wmax: 20 }],
        ['ps.setColor', { color: '#3a3632', alpha: 0.6 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.force', { x: 0.1, y: 0.5, z: 0 }],
        ['ps.noise', { strength: 0.6, frequency: 0.8, scroll: 0.3 }],
        ['ps.drag', { k: 0.3 }],
        ['ps.sizeOverLife', { curve: 'linear', from: 1, to: 3 }],
        ['ps.alphaOverLife', { fadeIn: 0.2, fadeOut: 0.6 }],
      ] },
    ],
  });
  return project('Костёр (спрайт-лист + угли + дым)', [smoke, fire, embers()]);
}

function sparks(): Project {
  const e = emitter('Искры', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 800 }],
        ['ps.shape', { shape: 'cone', radius: 0.02, angle: 35, speedMin: 3, speedMax: 6 }],
        ['ps.rate', { rate: 25 }],
        ['ps.burst', { time: 0.5, count: 30, cycles: 3, interval: 1.2 }],
        ['ps.transform', { x: -1, y: 2, z: 0, rz: -105 }],
        ['ps.renderer', { mode: 'billboard', blend: 'additive', texture: 'glow', intensity: 3 }],
        ['ps.trails', { points: 10, minDist: 0.01, width: 0.025, tailWidth: 0, tailAlpha: 0, intensity: 3 }],
        ['ps.collision', { ground: true, bounce: 0.4, friction: 0.15 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 0.8, max: 1.4 }],
        ['ps.setSize', { min: 0.04, max: 0.06 }],
        ['ps.setColor', { color: '#fff2a0', color2: '#ffc040', intensity: 3 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.gravity', { g: 9.81, mult: 1.2 }],
        ['ps.colorOverLife', { gradient: '0:#ffffff, 0.5:#ffd070, 1:#ff602000' }],
      ] },
    ],
  });
  return project('Электрические искры (шлейфы + отскок)', [e]);
}

function flamethrower(): Project {
  const fire = emitter('Огнемёт', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 900 }],
        ['ps.shape', { shape: 'cone', radius: 0.03, angle: 6, speedMin: 8, speedMax: 10 }],
        ['ps.rate', { rate: 130 }],
        ['ps.transform', { x: -2, y: 1.2, rz: -90 }],
        ['ps.renderer', { mode: 'billboard', blend: 'additive', texture: 'flame_round', sheet: 'random', intensity: 1.2, order: 1 }],
        ['ps.collision', { ground: true, bounce: 0.2, friction: 0.5 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 0.6, max: 0.9 }],
        ['ps.setSize', { min: 0.15, max: 0.25 }],
        ['ps.setRotation', { min: 0, max: 360, wmin: -90, wmax: 90 }],
        ['ps.setColor', { color: '#ffd8a0', intensity: 2 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.drag', { k: 1.2 }],
        ['ps.force', { x: 0, y: 2.5, z: 0 }],
        ['ps.noise', { strength: 1.5, frequency: 1.2, scroll: 1 }],
        ['ps.sizeOverLife', { curve: 'easeOut', from: 0.4, to: 4 }],
        ['ps.colorOverLife', { gradient: '0:#9fc8ff00, 0.05:#ffffff, 0.5:#ffb060, 0.85:#80402080, 1:#20100800' }],
      ] },
      { on: 'ps.onDeath', steps: [['ps.subEmit', { target: 'Дым огнемёта', count: 1, inherit: 0.4, chance: 0.5 }]] },
    ],
  });
  const smoke = emitter('Дым огнемёта', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 600 }],
        ['ps.rate', { rate: 0 }],
        ['ps.shape', { shape: 'point', speedMin: 0, speedMax: 0.2 }],
        ['ps.renderer', { mode: 'billboard', blend: 'alpha', texture: 'smoke_puff', sheet: 'life', sort: true, order: 0 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 1.5, max: 2.5 }],
        ['ps.setSize', { min: 0.6, max: 1 }],
        ['ps.setRotation', { min: 0, max: 360, wmin: -30, wmax: 30 }],
        ['ps.setColor', { color: '#2a2624', alpha: 0.5 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.drag', { k: 1 }],
        ['ps.force', { x: 0, y: 0.8, z: 0 }],
        ['ps.sizeOverLife', { curve: 'linear', from: 1, to: 2.5 }],
        ['ps.alphaOverLife', { fadeIn: 0.1, fadeOut: 0.7 }],
      ] },
    ],
  });
  return project('Огнемёт (суб-эмиттер дыма)', [smoke, fire], { ground: true });
}

function waterfall(): Project {
  const stream = emitter('Поток', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 1500, prewarm: true }],
        ['ps.shape', { shape: 'box', sx: 2, sy: 0.05, sz: 0.05, speedMin: 1, speedMax: 1.4 }],
        ['ps.rate', { rate: 130 }],
        ['ps.transform', { y: 3, rx: 90 }],
        ['ps.renderer', { mode: 'billboard', blend: 'alpha', texture: 'soft' }],
        ['ps.trails', { points: 14, minDist: 0.05, width: 0.1, tailWidth: 0.3, tailAlpha: 0, hideParticles: true, intensity: 1 }],
        ['ps.collision', { ground: true, kill: true }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 2, max: 2 }],
        ['ps.setSize', { min: 0.08, max: 0.08 }],
        ['ps.setColor', { color: '#a8d4ff', alpha: 0.35 }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.gravity', {}], ['ps.noise', { strength: 0.3, frequency: 1, scroll: 0.5 }]] },
      { on: 'ps.onCollision', steps: [['ps.subEmit', { target: 'Брызги', count: 2, chance: 0.6 }]] },
    ],
  });
  const drops = emitter('Капли', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 600, prewarm: true }],
        ['ps.shape', { shape: 'box', sx: 2.2, sy: 0.05, sz: 0.05, speedMin: 1.2, speedMax: 2 }],
        ['ps.rate', { rate: 40 }],
        ['ps.transform', { y: 3, rx: 90 }],
        ['ps.renderer', { mode: 'billboard', blend: 'alpha', texture: 'soft' }],
        ['ps.collision', { ground: true, kill: true }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 2, max: 2 }],
        ['ps.setSize', { min: 0.04, max: 0.07 }],
        ['ps.setColor', { color: '#d8ecff', alpha: 0.7 }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.gravity', {}]] },
    ],
  });
  const splash = emitter('Брызги', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 1500 }],
        ['ps.rate', { rate: 0 }],
        ['ps.shape', { shape: 'hemisphere', radius: 0.05, speedMin: 1, speedMax: 2.5 }],
        ['ps.renderer', { mode: 'billboard', blend: 'alpha', texture: 'soft' }],
        ['ps.collision', { ground: true, kill: true }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 0.4, max: 0.7 }],
        ['ps.setSize', { min: 0.03, max: 0.06 }],
        ['ps.setColor', { color: '#e8f4ff', alpha: 0.8 }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.gravity', {}], ['ps.alphaOverLife', { fadeIn: 0, fadeOut: 0.5 }]] },
    ],
  });
  return project('Водопад (шлейфы + брызги)', [stream, drops, splash], { background: '#0b1016' });
}

function rain(): Project {
  const r = emitter('Дождь', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 3000, prewarm: true }],
        ['ps.shape', { shape: 'box', sx: 8, sy: 0.1, sz: 8, speedMin: 0, speedMax: 0 }],
        ['ps.rate', { rate: 350 }],
        ['ps.transform', { y: 5 }],
        ['ps.renderer', { mode: 'stretched', blend: 'additive', texture: 'soft', lengthScale: 6, speedScale: 0.5, intensity: 0.9 }],
        ['ps.collision', { ground: true, kill: true }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 2, max: 2 }],
        ['ps.setSize', { min: 0.02, max: 0.02 }],
        ['ps.setVelocity', { mode: 'set', x: 0.3, y: -9, z: 0 }],
        ['ps.setColor', { color: '#9ab8d8', alpha: 0.6 }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.gravity', {}]] },
      { on: 'ps.onCollision', steps: [
        ['ps.sound', { channel: 'particles' }],
        ['ps.subEmit', { target: 'Круги', count: 1 }],
        ['ps.subEmit', { target: 'Брызги', count: 3, chance: 0.4 }],
      ] },
    ],
  });
  const ripples = emitter('Круги', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 2000 }],
        ['ps.rate', { rate: 0 }],
        ['ps.shape', { shape: 'point', speedMin: 0, speedMax: 0 }],
        ['ps.renderer', { mode: 'horizontal', blend: 'additive', texture: 'ring', intensity: 0.8 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 0.5, max: 0.7 }],
        ['ps.setSize', { min: 0.05, max: 0.05 }],
        ['ps.setColor', { color: '#bcd6ff', alpha: 0.8 }],
        ['ps.setPosition', { mode: 'add', x: 0, y: 0.005, z: 0 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.sizeOverLife', { curve: 'grow', from: 1, to: 8 }],
        ['ps.alphaOverLife', { fadeIn: 0, fadeOut: 1 }],
      ] },
    ],
  });
  const splash = emitter('Брызги', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 2000 }],
        ['ps.rate', { rate: 0 }],
        ['ps.shape', { shape: 'hemisphere', radius: 0.01, speedMin: 0.8, speedMax: 1.6, randomDir: 0.2 }],
        ['ps.renderer', { mode: 'billboard', blend: 'additive', texture: 'soft', intensity: 0.8 }],
        ['ps.collision', { ground: true, kill: true }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 0.3, max: 0.5 }],
        ['ps.setSize', { min: 0.02, max: 0.035 }],
        ['ps.setColor', { color: '#cfe4ff', alpha: 0.8 }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.gravity', {}]] },
    ],
  });
  return project('Дождь (столкновения → суб-эмиттеры)', [r, ripples, splash], { background: '#0a0d12', bloom: 0.5 });
}

function rocket(): Project {
  const path = (prefix: string): Pick<Graph, 'extra' | 'links'> & { chain: Chain } => ({
    chain: { on: 'ps.onFrame', id: `${prefix}f`, steps: [['ps.position', {}, `${prefix}p`]] },
    extra: [
      ['code.expression', { expression: 'Math.cos(a * 0.9) * 2.2' }, `${prefix}x`],
      ['code.expression', { expression: '1.4 + Math.sin(a * 1.8) * 0.5' }, `${prefix}y`],
      ['code.expression', { expression: 'Math.sin(a * 0.9) * 2.2' }, `${prefix}z`],
    ],
    links: [
      [`${prefix}f`, 'time', `${prefix}x`, 'a'],
      [`${prefix}f`, 'time', `${prefix}y`, 'a'],
      [`${prefix}f`, 'time', `${prefix}z`, 'a'],
      [`${prefix}x`, 'result', `${prefix}p`, 'x'],
      [`${prefix}y`, 'result', `${prefix}p`, 'y'],
      [`${prefix}z`, 'result', `${prefix}p`, 'z'],
    ],
  });
  const a = path('a');
  const flame = emitter('Реактивная струя', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 300 }],
        ['ps.shape', { shape: 'sphere', radius: 0.03, speedMin: 0.2, speedMax: 0.5 }],
        ['ps.rate', { rate: 200 }],
        ['ps.renderer', { mode: 'billboard', blend: 'additive', texture: 'glow', intensity: 2.5, order: 1 }],
      ] },
      a.chain,
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 0.15, max: 0.3 }],
        ['ps.setSize', { min: 0.15, max: 0.25 }],
        ['ps.setColor', { color: '#ffd080', intensity: 3 }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.sizeOverLife', { curve: 'linear', from: 1, to: 0 }]] },
    ],
    extra: a.extra,
    links: a.links,
  });
  const b = path('b');
  const smoke = emitter('Дымный след', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 1500 }],
        ['ps.rate', { rate: 0 }],
        ['ps.rateDistance', { perMeter: 25 }],
        ['ps.shape', { shape: 'sphere', radius: 0.05, speedMin: 0.1, speedMax: 0.3 }],
        ['ps.renderer', { mode: 'billboard', blend: 'alpha', texture: 'smoke_puff', sheet: 'life', sort: true, order: 0 }],
      ] },
      b.chain,
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 2.5, max: 3.5 }],
        ['ps.setSize', { min: 0.25, max: 0.35 }],
        ['ps.setRotation', { min: 0, max: 360, wmin: -40, wmax: 40 }],
        ['ps.setColor', { color: '#c8c4bc', alpha: 0.55 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.force', { x: 0, y: 0.35, z: 0 }],
        ['ps.noise', { strength: 0.4, frequency: 1, scroll: 0.3 }],
        ['ps.drag', { k: 0.5 }],
        ['ps.sizeOverLife', { curve: 'linear', from: 1, to: 4 }],
        ['ps.alphaOverLife', { fadeIn: 0.05, fadeOut: 0.7 }],
      ] },
    ],
    extra: b.extra,
    links: b.links,
  });
  return project('Ракета (эмиссия по расстоянию)', [smoke, flame], { background: '#10141c' });
}

function sphDam(): Project {
  const w = emitter('Вода', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 6000, duration: 1000, looping: false }],
        ['ps.rate', { rate: 0 }],
        ['ps.sphFluid', { h: 0.12, spacing: 0.06, stiffness: 60, viscosity: 0.02, gravity: 9.81, cohesion: 0, xsph: 0.05, substeps: 2 }],
        ['ps.bounds', { minX: -1, minY: 0, minZ: -0.45, maxX: 1, maxY: 3, maxZ: 0.45, damping: 0.2, friction: 0.02 }],
        ['ps.sphereCollider', { x: 0.35, y: 0.15, z: 0, r: 0.22 }],
        ['ps.fillBox', { x0: -0.95, y0: 0.03, z0: -0.42, x1: -0.3, y1: 1.1, z1: 0.42, spacing: 0.06, jitter: 0.1 }],
        ['ps.renderer', { mode: 'fluid', blend: 'alpha', fluidColor: '#2f8de0' }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 1e9, max: 1e9 }],
        ['ps.setSize', { min: 0.1, max: 0.1 }],
        ['ps.setColor', { color: '#3a8ee8' }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.colorBySpeed', { gradient: '0:#1f5fb8, 0.6:#3aa0ff, 1:#e8f6ff', min: 0, max: 3 }]] },
    ],
  });
  return project('SPH: обрушение плотины (поверхность жидкости)', [w], { bloom: 0.3, camera: { yaw: 0.35, pitch: 0.45, dist: 3.6, target: [0, 0.4, 0] } });
}

function sphFountain(): Project {
  const w = emitter('Фонтан', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 3500 }],
        ['ps.shape', { shape: 'cone', radius: 0.05, angle: 8, speedMin: 3.6, speedMax: 4 }],
        ['ps.rate', { rate: 260 }],
        ['ps.transform', { x: -0.6, y: 0.1, rz: -25 }],
        ['ps.sphFluid', { h: 0.12, spacing: 0.06, stiffness: 50, viscosity: 0.03, gravity: 9.81, cohesion: 0.5, xsph: 0.08, substeps: 3 }],
        ['ps.bounds', { minX: -1, minY: 0, minZ: -0.6, maxX: 1, maxY: 4, maxZ: 0.6, damping: 0.2, friction: 0.02 }],
        ['ps.renderer', { mode: 'sphere', blend: 'alpha' }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 1e9, max: 1e9 }],
        ['ps.setSize', { min: 0.075, max: 0.075 }],
        ['ps.setColor', { color: '#3a8ee8' }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.colorBySpeed', { gradient: '0:#1a4fa0, 0.5:#3aa0ff, 1:#f0faff', min: 0.2, max: 3.5 }]] },
    ],
  });
  return project('SPH: фонтан в бассейне (сферы, цвет по скорости)', [w], { bloom: 0.2, camera: { yaw: 0.5, pitch: 0.35, dist: 4, target: [0, 0.6, 0] } });
}

function sphFire(): Project {
  const f = emitter('SPH-огонь', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 2500, prewarm: true }],
        ['ps.shape', { shape: 'disc', radius: 0.3, speedMin: 0.3, speedMax: 0.6 }],
        ['ps.rate', { rate: 320 }],
        ['ps.transform', { y: 0.12 }],
        ['ps.sphFire', { h: 0.3, spacing: 0.1, stiffness: 2, viscosity: 0.06, gravity: 0, ambient: 300, buoyancy: 4, cooling: 0.55, radiativeCooling: 0.8, maxTemp: 2500, diffusion: 0.002, vorticity: 0.8, expansion: 0.6, ignition: 600, burnRate: 1.2, heatRelease: 1500, airDrag: 1.8, entrainment: 0.8, substeps: 2 }],
        ['ps.renderer', { mode: 'billboard', blend: 'alpha', texture: 'smoke', sort: true, order: 0 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 2.5, max: 3.5 }],
        ['ps.setSize', { min: 0.35, max: 0.5 }],
        ['ps.setTemperature', { min: 1200, max: 1600 }],
        ['ps.setFuel', { min: 0.6, max: 1 }],
        ['ps.setRotation', { min: 0, max: 360, wmin: -60, wmax: 60 }],
        ['ps.setColor', { color: '#ffffff' }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.colorByTemperature', { mode: 'blackbody', smoke: '#2a2a2acc', tMin: 700, tMax: 2200, intensity: 4 }],
        ['ps.sizeOverLife', { curve: 'linear', from: 0.7, to: 1.6 }],
        ['ps.alphaOverLife', { fadeIn: 0.05, fadeOut: 0.4 }],
      ] },
    ],
  });
  return project('SPH: огонь (плавучесть, горение, остывание в дым)', [f, embers('Искры', 0.2, 18)], { background: '#0b0c10', bloom: 1 });
}

function sphExplosion(): Project {
  const fireball = emitter('Огненный шар', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 2500, duration: 6 }],
        ['ps.rate', { rate: 0 }],
        ['ps.burst', { time: 0, count: 1300, cycles: 1 }],
        ['ps.shape', { shape: 'sphere', radius: 0.6, speedMin: 1, speedMax: 3 }],
        ['ps.transform', { y: 0.45 }],
        ['ps.sphFire', { h: 0.45, spacing: 0.14, stiffness: 1, viscosity: 0.08, gravity: 0.4, ambient: 300, buoyancy: 5, cooling: 0.35, radiativeCooling: 0.4, maxTemp: 3000, diffusion: 0.003, vorticity: 1.2, expansion: 0.6, ignition: 500, burnRate: 1.5, heatRelease: 1500, airDrag: 2.5, entrainment: 2.5, substeps: 2 }],
        ['ps.renderer', { mode: 'billboard', blend: 'alpha', texture: 'smoke', sort: true, order: 1 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 4.5, max: 5.8 }],
        ['ps.setSize', { min: 0.45, max: 0.7 }],
        ['ps.setTemperature', { min: 2000, max: 3000 }],
        ['ps.setFuel', { min: 0, max: 0.8 }],
        ['ps.randomVelocity', { min: 2, max: 5, up: 0.35 }],
        ['ps.setRotation', { min: 0, max: 360, wmin: -50, wmax: 50 }],
        ['ps.setColor', { color: '#ffffff' }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.colorByTemperature', { mode: 'blackbody', smoke: '#262422d0', tMin: 650, tMax: 2300, intensity: 5 }],
        ['ps.sizeOverLife', { curve: 'grow', from: 0.5, to: 2.2 }],
        ['ps.alphaOverLife', { fadeIn: 0.02, fadeOut: 0.35 }],
      ] },
    ],
  });
  const debris = emitter('Обломки', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 300, duration: 6 }],
        ['ps.rate', { rate: 0 }],
        ['ps.burst', { time: 0, count: 70 }],
        ['ps.shape', { shape: 'hemisphere', radius: 0.2, speedMin: 6, speedMax: 11 }],
        ['ps.transform', { y: 0.3 }],
        ['ps.renderer', { mode: 'billboard', blend: 'additive', texture: 'glow', intensity: 1.5, order: 2 }],
        ['ps.trails', { points: 16, minDist: 0.03, width: 0.05, tailWidth: 0, tailAlpha: 0, intensity: 2 }],
        ['ps.collision', { ground: true, bounce: 0.3, friction: 0.4 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 2, max: 3.5 }],
        ['ps.setSize', { min: 0.06, max: 0.1 }],
        ['ps.setColor', { color: '#ffffff' }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.gravity', {}],
        ['ps.drag', { k: 0.2 }],
        ['ps.colorOverLife', { gradient: '0:#ffd080*6, 0.4:#ff6020*3, 1:#40100000', multiply: false }],
      ] },
    ],
  });
  const shock = emitter('Ударная волна', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 4, duration: 6 }],
        ['ps.rate', { rate: 0 }],
        ['ps.burst', { time: 0, count: 1 }],
        ['ps.shape', { shape: 'point', speedMin: 0, speedMax: 0 }],
        ['ps.transform', { y: 0.03 }],
        ['ps.renderer', { mode: 'horizontal', blend: 'additive', texture: 'ring', intensity: 2, order: 3 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 0.7, max: 0.7 }],
        ['ps.setSize', { min: 0.5, max: 0.5 }],
        ['ps.setColor', { color: '#ffd8a8' }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.sizeOverLife', { curve: 'easeOut', from: 1, to: 18 }],
        ['ps.alphaOverLife', { fadeIn: 0, fadeOut: 0.9 }],
      ] },
    ],
  });
  const flash = emitter('Вспышка', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 4, duration: 6 }],
        ['ps.rate', { rate: 0 }],
        ['ps.burst', { time: 0, count: 1 }],
        ['ps.shape', { shape: 'point', speedMin: 0, speedMax: 0 }],
        ['ps.transform', { y: 0.5 }],
        ['ps.renderer', { mode: 'billboard', blend: 'additive', texture: 'glow', intensity: 1, order: 4 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 0.35, max: 0.35 }],
        ['ps.setSize', { min: 5, max: 5 }],
        ['ps.setColor', { color: '#fff0c0', intensity: 6 }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.alphaOverLife', { fadeIn: 0, fadeOut: 1 }]] },
    ],
  });
  const dust = emitter('Пыль', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 300, duration: 6 }],
        ['ps.rate', { rate: 0 }],
        ['ps.burst', { time: 0.05, count: 120 }],
        ['ps.shape', { shape: 'circle', radius: 0.4, speedMin: 3, speedMax: 5 }],
        ['ps.transform', { y: 0.15 }],
        ['ps.renderer', { mode: 'billboard', blend: 'alpha', texture: 'dust_puff', sheet: 'random', sort: true, order: 0 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 2.5, max: 4 }],
        ['ps.setSize', { min: 0.4, max: 0.7 }],
        ['ps.setRotation', { min: 0, max: 360, wmin: -30, wmax: 30 }],
        ['ps.setColor', { color: '#6b5d4e', alpha: 0.6 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.drag', { k: 1.5 }],
        ['ps.force', { x: 0, y: 0.3, z: 0 }],
        ['ps.sizeOverLife', { curve: 'linear', from: 1, to: 3 }],
        ['ps.alphaOverLife', { fadeIn: 0.1, fadeOut: 0.6 }],
      ] },
    ],
  });
  return project('SPH: взрыв (огненный шар → гриб, обломки, ударная волна)', [dust, fireball, debris, shock, flash], {
    background: '#0c0d11', bloom: 1, camera: { yaw: 0.5, pitch: 0.15, dist: 11, target: [0, 3, 0] },
  });
}

function galaxy(): Project {
  const stars = emitter('Звёзды', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 12000, duration: 10, prewarm: true }],
        ['ps.shape', { shape: 'disc', radius: 3.5, speedMin: 0, speedMax: 0.05 }],
        ['ps.rate', { rate: 1200 }],
        ['ps.transform', { y: 1 }],
        ['ps.renderer', { mode: 'billboard', blend: 'additive', texture: 'glow', intensity: 1.5 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 8, max: 10 }],
        ['ps.setSize', { min: 0.02, max: 0.06 }],
        ['ps.orbitalVelocity', { mode: 'kepler', gm: 6 }],
        ['ps.randomVelocity', { min: 0, max: 0.06 }],
        ['ps.setColor', { color: '#9fc4ff', color2: '#ffd2a0', intensity: 2 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.attractor', { x: 0, y: 1, z: 0, strength: 6, falloff: 'inverseSquare', kill: 0.1 }],
        ['ps.alphaOverLife', { fadeIn: 0.1, fadeOut: 0.2 }],
      ] },
    ],
  });
  const core = emitter('Ядро', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 100, prewarm: true }],
        ['ps.shape', { shape: 'sphere', radius: 0.12, speedMin: 0, speedMax: 0.05 }],
        ['ps.rate', { rate: 30 }],
        ['ps.transform', { y: 1 }],
        ['ps.renderer', { mode: 'billboard', blend: 'additive', texture: 'glow', intensity: 1 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 1, max: 1.5 }],
        ['ps.setSize', { min: 0.5, max: 0.8 }],
        ['ps.setColor', { color: '#ffd9a0', intensity: 2 }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.alphaOverLife', { fadeIn: 0.3, fadeOut: 0.5 }]] },
    ],
  });
  return project('Галактика (орбиты + аттрактор, как в Galaxy Engine)', [stars, core], { background: '#05060a', ground: false, bloom: 1.2, camera: { yaw: 0.3, pitch: 0.7, dist: 8, target: [0, 1, 0] } });
}


function dropSplash(): Project {
  const water = '#c4dcec';
  const drop = emitter('Капля', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 4, duration: 3 }],
        ['ps.rate', { rate: 0 }],
        ['ps.burst', { time: 0, count: 1 }],
        ['ps.shape', { shape: 'point', speedMin: 0, speedMax: 0 }],
        ['ps.transform', { y: 0.62 }],
        ['ps.waterSurface', { level: 0, color: '#0b1820', speed: 0.28, wavelength: 0.05, decay: 1.1, chop: 0.4, area: 3 }],
        ['ps.collision', { ground: true, groundY: 0, kill: true, radiusScale: 0.5 }],
        ['ps.renderer', { mode: 'fluid', blend: 'alpha', fluidColor: water, order: 1 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 5, max: 5 }],
        ['ps.setSize', { min: 0.085, max: 0.085 }],
        ['ps.setVelocity', { mode: 'set', x: 0, y: -0.5, z: 0 }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.gravity', {}]] },
      { on: 'ps.onCollision', steps: [
        ['ps.subEmit', { target: 'Корона', count: 1100 }],
        ['ps.subEmit', { target: 'Брызги', count: 24 }],
        ['ps.subEmit', { target: 'Круги', count: 2 }],
        ['ps.ripple', { amp: 0.006 }],
      ] },
    ],
  });
  const crown = emitter('Корона', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 3000, duration: 3 }],
        ['ps.rate', { rate: 0 }],
        ['ps.shape', { shape: 'circle', radius: 0.065, speedMin: 1, speedMax: 1 }],
        ['ps.sphFluid', { h: 0.025, spacing: 0.012, stiffness: 0, viscosity: 0.0002, gravity: 9.81, cohesion: 0, xsph: 0.03, substeps: 1 }],
        ['ps.collision', { ground: true, groundY: -0.005, kill: true, radiusScale: 0 }],
        ['ps.renderer', { mode: 'fluid', blend: 'alpha', fluidColor: water, order: 2 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 1.4, max: 1.8 }],
        ['ps.setSize', { min: 0.026, max: 0.03 }],
        ['ps.setPosition', { mode: 'add', x: 0, y: -0.035, z: 0 }],
        ['ps.splashVelocity', { radial: 0.45, up: 1.45, spread: 0.85, lobes: 16, lobeAmp: 0.4, jitter: 0.03 }],
      ] },
      { on: 'ps.onUpdate', id: 'up', steps: [
        ['flow.branch', {}, 'br'],
      ] },
    ],
    extra: [
      ['ps.getVelocity', {}, 'gv'],
      ['ps.getPosition', {}, 'gp'],
      ['logic.compare', { op: '<', b: 0.35 }, 'c1'],
      ['logic.compare', { op: '>', b: 0.085 }, 'c2'],
      ['ps.chance', { p: 0.04 }, 'ch'],
      ['logic.and', {}, 'a1'],
      ['logic.and', {}, 'a2'],
      ['ps.subEmit', { target: 'Брызги', count: 1, inherit: 1 }, 'se'],
      ['ps.kill', {}, 'kl'],
    ],
    links: [
      ['gv', 'y', 'c1', 'a'],
      ['gp', 'y', 'c2', 'a'],
      ['c1', 'result', 'a1', 'a'],
      ['c2', 'result', 'a1', 'b'],
      ['a1', 'result', 'a2', 'a'],
      ['ch', 'value', 'a2', 'b'],
      ['a2', 'result', 'br', 'condition'],
      ['br', 'true', 'se', 'exec'],
      ['se', 'then', 'kl', 'exec'],
    ],
    // tip droplets: "near the top of a lobe (y > 0.085), hardly rising (vy < 0.35), 4 % per frame" → emit a droplet, kill
    place: {
      gv: ['up', 0, 110], gp: ['up', 0, 260], ch: ['up', 0, 380],
      c1: ['up', 250, 110], c2: ['up', 250, 260],
      a1: ['up', 500, 170], a2: ['up', 730, 250],
      br: ['up', 980, 0], se: ['up', 1220, 0], kl: ['up', 1480, 0],
    },
  });
  const drops = emitter('Брызги', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 600, duration: 3 }],
        ['ps.rate', { rate: 0 }],
        ['ps.shape', { shape: 'circle', radius: 0.08, speedMin: 1, speedMax: 1 }],
        ['ps.collision', { ground: true, groundY: -0.01, kill: true, radiusScale: 0 }],
        ['ps.renderer', { mode: 'fluid', blend: 'alpha', fluidColor: water, order: 3 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 1.2, max: 1.6 }],
        ['ps.setSize', { min: 0.016, max: 0.028 }],
        ['ps.splashVelocity', { radial: 0.7, up: 1.9, spread: 0.35, lobes: 16, lobeAmp: 0.5, jitter: 0.2 }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.gravity', {}]] },
      { on: 'ps.onCollision', steps: [['ps.ripple', { amp: 0.0015, chance: 0.7 }]] },
    ],
  });
  const rings = emitter('Круги', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 8, duration: 3 }],
        ['ps.rate', { rate: 0 }],
        ['ps.shape', { shape: 'point', speedMin: 0, speedMax: 0 }],
        ['ps.renderer', { mode: 'horizontal', blend: 'additive', texture: 'ring', intensity: 0.25, order: 4 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 1.1, max: 1.4 }],
        ['ps.setSize', { min: 0.12, max: 0.16 }],
        ['ps.setPosition', { mode: 'set', x: 0, y: 0.002, z: 0 }],
        ['ps.setColor', { color: '#e4f2ff', alpha: 0.35 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.sizeOverLife', { curve: 'easeOut', from: 1, to: 7 }],
        ['ps.alphaOverLife', { fadeIn: 0, fadeOut: 1 }],
      ] },
    ],
  });
  return project('Капля: корона всплеска', [drop, crown, drops, rings], {
    background: '#1e242c', ground: false, gizmos: false, bloom: 0.35, timeScale: 0.35,
    camera: { yaw: 0, pitch: 0.22, dist: 0.5, target: [0, 0.07, 0] },
  });
}


function rainOnWater(): Project {
  const rain = emitter('Капли дождя', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 4000, prewarm: true }],
        ['ps.shape', { shape: 'box', sx: 7, sy: 0.1, sz: 7, speedMin: 0, speedMax: 0 }],
        ['ps.rate', { rate: 800 }],
        ['ps.transform', { y: 4 }],
        ['ps.waterSurface', { level: 0, color: '#0a161e', speed: 0.3, wavelength: 0.045, decay: 1.6, chop: 0.6, area: 8 }],
        ['ps.renderer', { mode: 'stretched', blend: 'additive', texture: 'soft', lengthScale: 6, speedScale: 0.5, intensity: 0.7, order: 1 }],
        ['ps.collision', { ground: true, groundY: 0, kill: true, radiusScale: 0 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 2, max: 2 }],
        ['ps.setSize', { min: 0.012, max: 0.02 }],
        ['ps.setVelocity', { mode: 'set', x: 0.25, y: -7, z: 0.1 }],
        ['ps.setColor', { color: '#b8cde0', alpha: 0.55 }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.gravity', {}]] },
      { on: 'ps.onCollision', steps: [
        ['ps.sound', { channel: 'particles' }],
        ['ps.ripple', { amp: 0.006 }],
        ['ps.subEmit', { target: 'Мини-корона', count: 6, chance: 0.5 }],
      ] },
    ],
  });
  const crown = emitter('Мини-корона', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 5000 }],
        ['ps.rate', { rate: 0 }],
        ['ps.shape', { shape: 'circle', radius: 0.008, speedMin: 1, speedMax: 1 }],
        ['ps.renderer', { mode: 'stretched', blend: 'additive', texture: 'soft', lengthScale: 1.5, speedScale: 0.4, intensity: 0.8, order: 2 }],
        ['ps.collision', { ground: true, groundY: 0, kill: true, radiusScale: 0 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 0.25, max: 0.4 }],
        ['ps.setSize', { min: 0.008, max: 0.014 }],
        ['ps.setPosition', { mode: 'add', x: 0, y: 0.003, z: 0 }],
        ['ps.splashVelocity', { radial: 0.35, up: 0.9, spread: 0.5, lobes: 6, lobeAmp: 0.5, jitter: 0.25 }],
        ['ps.setColor', { color: '#d8e8f6', alpha: 0.7 }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.gravity', {}], ['ps.alphaOverLife', { fadeIn: 0, fadeOut: 0.4 }]] },
    ],
  });
  return project('Дождь над водой (сотни капель → круги)', [rain, crown], {
    background: '#1a2028', ground: false, gizmos: false, bloom: 0.4,
    camera: { yaw: 0.3, pitch: 0.28, dist: 3.6, target: [0, 0.4, 0] },
  });
}


/** Static prop from sphere particles (wax, handle, basket). */
function prop(name: string, color: string, cyl: Record<string, number>, size: number, max = 3000, mode = 'sphere'): EmitterDoc {
  return emitter(name, {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max, duration: 1000, looping: false }],
        ['ps.rate', { rate: 0 }],
        // particles queued by sub-emitters (wax drips) land exactly where they are sent
        ['ps.shape', { shape: 'point', speedMin: 0, speedMax: 0 }],
        ['ps.fillCylinder', cyl],
        ['ps.renderer', { mode, blend: 'alpha', order: -1, fluidColor: color }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 1e9, max: 1e9 }],
        ['ps.setSize', { min: size, max: size }],
        ['ps.setColor', { color }],
      ] },
    ],
  });
}

/** One long-lived glow sprite that flickers: the light the flame throws around it. */
function halo(name: string, y: number, size: number, color: string, alpha: number, speed: number, amount: number): EmitterDoc {
  return emitter(name, {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 2, duration: 1000, looping: false }],
        ['ps.rate', { rate: 0 }],
        ['ps.burst', { time: 0, count: 1 }],
        ['ps.shape', { shape: 'point', speedMin: 0, speedMax: 0 }],
        ['ps.transform', { y }],
        ['ps.renderer', { mode: 'billboard', blend: 'additive', texture: 'glow', intensity: 1, order: 1 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 1e9, max: 1e9 }],
        ['ps.setSize', { min: size, max: size }],
        ['ps.setColor', { color, alpha }],
      ] },
      { on: 'ps.onUpdate', steps: [['ps.flicker', { speed, alpha: amount, size: amount * 0.25 }]] },
    ],
  });
}

function torch(): Project {
  const H = 1.52;
  const flame = emitter('Пламя', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 200, prewarm: true }],
        ['ps.shape', { shape: 'disc', radius: 0.05, speedMin: 0.2, speedMax: 0.4 }],
        ['ps.rate', { rate: 110 }],
        ['ps.transform', { y: H - 0.02 }],
        ['ps.pointLight', { x: 0, y: H + 0.1, z: 0, color: '#ff9a4a', intensity: 3.5, range: 0.6, flicker: 0.25 }],
        ['ps.renderer', { mode: 'billboard', blend: 'additive', texture: 'flame_round', sheet: 'life', intensity: 0.9, order: 2 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 0.5, max: 0.8 }],
        ['ps.setSize', { min: 0.32, max: 0.48 }],
        ['ps.setRotation', { min: -8, max: 8 }],
        ['ps.setColor', { color: '#ffd8a8', intensity: 1.6 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.force', { x: 0, y: 2.6, z: 0 }],
        ['ps.noise', { strength: 0.9, frequency: 2.5, scroll: 2 }],
        ['ps.drag', { k: 1.4 }],
        ['ps.sizeOverLife', { curve: 'custom', custom: '0:0.45, 0.2:1, 1:0.25', from: 0, to: 1 }],
        ['ps.colorOverLife', { gradient: '0:#ffffff00, 0.08:#ffffff, 0.55:#ffd0a0, 1:#ff602000' }],
      ] },
    ],
  });
  const core = emitter('Ядро пламени', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 100, prewarm: true }],
        ['ps.shape', { shape: 'sphere', radius: 0.04, speedMin: 0.1, speedMax: 0.2 }],
        ['ps.rate', { rate: 60 }],
        ['ps.transform', { y: H }],
        ['ps.renderer', { mode: 'billboard', blend: 'additive', texture: 'glow', intensity: 1, order: 3 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 0.25, max: 0.4 }],
        ['ps.setSize', { min: 0.08, max: 0.12 }],
        ['ps.setColor', { color: '#fff0c8', alpha: 0.5, intensity: 1.2 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.force', { x: 0, y: 1.5, z: 0 }],
        ['ps.sizeOverLife', { curve: 'linear', from: 1, to: 0.3 }],
        ['ps.alphaOverLife', { fadeIn: 0.2, fadeOut: 0.5 }],
      ] },
    ],
  });
  const sparks = emitter('Искры', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 300, prewarm: true }],
        ['ps.shape', { shape: 'cone', radius: 0.05, angle: 35, speedMin: 0.8, speedMax: 2.2 }],
        ['ps.rate', { rate: 18 }],
        ['ps.burst', { time: 0.3, count: 12, cycles: 4, interval: 1.1 }],
        ['ps.transform', { y: H + 0.03 }],
        ['ps.renderer', { mode: 'stretched', blend: 'additive', texture: 'glow', lengthScale: 3, speedScale: 0.08, intensity: 3, order: 4 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 1, max: 2.2 }],
        ['ps.setSize', { min: 0.012, max: 0.025 }],
        ['ps.setColor', { color: '#ffc060', intensity: 4 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.noise', { strength: 2.5, frequency: 1.8, scroll: 0.8 }],
        ['ps.drag', { k: 0.8 }],
        ['ps.force', { x: 0, y: 0.9, z: 0 }],
        ['ps.colorOverLife', { gradient: '0:#ffffff, 0.3:#ffd080, 0.8:#ff6020, 1:#ff200000' }],
      ] },
    ],
  });
  const smoke = emitter('Дым', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 60, prewarm: true }],
        ['ps.shape', { shape: 'sphere', radius: 0.05, speedMin: 0.2, speedMax: 0.4 }],
        ['ps.rate', { rate: 6 }],
        ['ps.transform', { y: H + 0.35 }],
        ['ps.renderer', { mode: 'billboard', blend: 'alpha', texture: 'smoke_puff', sheet: 'life', sort: true, order: 0 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 2.5, max: 3.5 }],
        ['ps.setSize', { min: 0.3, max: 0.45 }],
        ['ps.setRotation', { min: 0, max: 360, wmin: -25, wmax: 25 }],
        ['ps.setColor', { color: '#1c1814', alpha: 0.45 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.force', { x: 0, y: 0.6, z: 0 }],
        ['ps.noise', { strength: 0.5, frequency: 1, scroll: 0.4 }],
        ['ps.sizeOverLife', { curve: 'linear', from: 1, to: 3 }],
        ['ps.alphaOverLife', { fadeIn: 0.2, fadeOut: 0.6 }],
      ] },
    ],
  });
  return project('Факел (пламя, искры, дым, свет)', [
    prop('Древко', '#6a4224', { x: 0, z: 0, radius: 0.022, y0: 0.3, y1: 1.38, spacing: 0.009, shell: 0.014 }, 0.026, 6000, 'surface'),
    prop('Корзина', '#3a322a', { x: 0, z: 0, radius: 0.055, y0: 1.36, y1: 1.5, spacing: 0.01, shell: 0.016 }, 0.03, 4000, 'surface'),
    halo('Отсвет', H + 0.08, 2.4, '#ff8a30', 0.22, 7, 0.35),
    smoke, flame, core, sparks,
  ], { background: '#0b0907', ground: false, gizmos: false, bloom: 0.9, camera: { yaw: 0.2, pitch: 0.05, dist: 2.7, target: [0, 1.45, 0] } });
}


/** Wax runs: a drip head slides down the side, slows, and leaves wax particles in the wax-runs emitter ("Натёки"). */
function waxRuns(color: string, size: number): EmitterDoc {
  return emitter('Натёки', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 8000, duration: 1000, looping: false }],
        ['ps.rate', { rate: 0 }],
        ['ps.shape', { shape: 'point', speedMin: 0, speedMax: 0 }],
        ['ps.renderer', { mode: 'surface', blend: 'alpha', order: -1, fluidColor: color }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 1e9, max: 1e9 }],
        ['ps.setSize', { min: size * 0.85, max: size * 1.15 }],
        ['ps.setVelocity', { mode: 'set', x: 0, y: 0, z: 0 }],
        ['ps.setColor', { color }],
      ] },
    ],
  });
}

function waxDrips(top: number, radius: number): EmitterDoc {
  return emitter('Стекающий воск', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 40, duration: 30, prewarm: true }],
        ['ps.rate', { rate: 0.3 }],
        ['ps.shape', { shape: 'circle', radius, speedMin: 0, speedMax: 0 }],
        ['ps.transform', { y: top }],
        ['ps.renderer', { mode: 'none' }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 2.5, max: 9 }],
        ['ps.setSize', { min: 0.02, max: 0.02 }],
        ['ps.setVelocity', { mode: 'set', x: 0, y: -0.05, z: 0 }, 'sv'],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.drag', { k: 0.35 }],
        ['ps.subEmit', { target: 'Натёки', count: 1, chance: 0.6 }],
      ] },
      { on: 'ps.onDeath', steps: [['ps.subEmit', { target: 'Натёки', count: 4 }]] },
    ],
    extra: [['ps.random', { min: -0.075, max: -0.025 }, 'rv']],
    links: [['rv', 'value', 'sv', 'y']],
  });
}

function candle(): Project {
  const W = 0.455;
  const flame = emitter('Пламя свечи', {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 200, prewarm: true }],
        ['ps.shape', { shape: 'sphere', radius: 0.004, speedMin: 0.02, speedMax: 0.06 }],
        ['ps.rate', { rate: 200 }],
        ['ps.transform', { y: W }],
        ['ps.pointLight', { x: 0, y: W + 0.04, z: 0, color: '#ffb060', intensity: 3.4, range: 0.5, flicker: 0.08 }],
        ['ps.renderer', { mode: 'billboard', blend: 'additive', texture: 'soft', intensity: 0.45, order: 2 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 0.36, max: 0.46 }],
        ['ps.setSize', { min: 0.04, max: 0.046 }],
        ['ps.setColor', { color: '#ffffff' }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.force', { x: 0, y: 3.4, z: 0 }],
        ['ps.drag', { k: 5 }],
        ['ps.noise', { strength: 0.06, frequency: 3, scroll: 2 }],
        ['ps.sizeOverLife', { curve: 'custom', custom: '0:0.5, 0.25:1, 1:0.15', from: 0, to: 1 }],
        ['ps.colorOverLife', { gradient: '0:#2040ff, 0.12:#5070ff*0.8, 0.25:#fff0d0*1.6, 0.6:#ffcc66*1.4, 0.9:#ff7020, 1:#ff400000', multiply: false }],
      ] },
    ],
  });
  return project('Свеча (пламя, ореол, тёплый свет)', [
    prop('Воск', '#f2e6cc', { x: 0, z: 0, radius: 0.05, y0: 0, y1: 0.42, spacing: 0.008, shell: 0.016 }, 0.026, 8000, 'surface'),
    waxRuns('#f2e6cc', 0.013),
    waxDrips(0.414, 0.0605),
    prop('Фитиль', '#1a1410', { x: 0, z: 0, radius: 0.003, y0: 0.42, y1: W, spacing: 0.008 }, 0.008, 20),
    halo('Ореол', W + 0.05, 0.9, '#ffb060', 0.18, 3, 0.15),
    flame,
  ], { background: '#0a0806', ground: false, gizmos: false, bloom: 0.8, camera: { yaw: 0.15, pitch: 0.12, dist: 1.05, target: [0, 0.33, 0] } });
}

export function newEmitter(name: string): EmitterDoc {
  return emitter(name, {
    chains: [
      { on: 'ps.onStart', steps: [
        ['ps.main', { max: 1000 }],
        ['ps.shape', { shape: 'cone', radius: 0.1, angle: 25, speedMin: 1.5, speedMax: 2.5 }],
        ['ps.rate', { rate: 40 }],
        ['ps.renderer', { mode: 'billboard', blend: 'additive', texture: 'glow', intensity: 1.5 }],
      ] },
      { on: 'ps.onSpawn', steps: [
        ['ps.setLifetime', { min: 1.5, max: 2.5 }],
        ['ps.setSize', { min: 0.08, max: 0.15 }],
        ['ps.setColor', { color: '#7fc8ff', color2: '#c58bff', intensity: 2 }],
      ] },
      { on: 'ps.onUpdate', steps: [
        ['ps.gravity', { mult: 0.3 }],
        ['ps.sizeOverLife', { curve: 'linear', from: 1, to: 0 }],
        ['ps.alphaOverLife', { fadeIn: 0.05, fadeOut: 0.5 }],
      ] },
    ],
  });
}

export const PRESETS: { id: string; name: string; make: () => Project }[] = [
  { id: 'campfire', name: 'Костёр (спрайт-лист, угли, дым)', make: campfire },
  { id: 'sparks', name: 'Электрические искры (шлейфы, отскок)', make: sparks },
  { id: 'flamethrower', name: 'Огнемёт (суб-эмиттер дыма)', make: flamethrower },
  { id: 'waterfall', name: 'Водопад (шлейфы, брызги)', make: waterfall },
  { id: 'rain', name: 'Дождь (столкновения → круги и брызги)', make: rain },
  { id: 'rocket', name: 'Ракета (эмиссия по расстоянию)', make: rocket },
  { id: 'sph-dam', name: 'SPH: обрушение плотины', make: sphDam },
  { id: 'sph-fountain', name: 'SPH: фонтан', make: sphFountain },
  { id: 'drop-splash', name: 'Капля: корона всплеска', make: dropSplash },
  { id: 'torch', name: 'Факел (torch light)', make: torch },
  { id: 'candle', name: 'Свеча (candle light)', make: candle },
  { id: 'rain-water', name: 'Дождь над водой (сотни капель)', make: rainOnWater },
  { id: 'sph-fire', name: 'SPH: огонь', make: sphFire },
  { id: 'sph-explosion', name: 'SPH: взрыв', make: sphExplosion },
  { id: 'galaxy', name: 'Галактика', make: galaxy },
];
