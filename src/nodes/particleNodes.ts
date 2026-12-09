/**
 * Particle-system blocks for blueprintsjs.
 *
 * Compiled code conventions:
 *  - `ctx.E` — the emitter runtime (see sim/Emitter.ts), `ctx.W` — the world, `ctx.P` — helpers.
 *  - Particle events compile to `ctx.E.on('update', function (__S, __i, __dt) { … })`; inside,
 *    blocks read and write the particle's attributes as `__S.<attr>[__i]` (structure of arrays).
 *  - Gradients and curves are parsed once into look-up tables kept in blueprint state.
 */

import { defineNode, type CompileContext, type NodeDef, type PinDef, type PropDef } from 'blueprintsjs';
import { parseColor } from '../sim/lib';
import { TEXTURES } from '../render/textureList';

const EXEC_IN: PinDef = { id: 'exec', type: 'exec' };
const THEN: PinDef = { id: 'then', type: 'exec' };

/** Russian titles/descriptions collected from the definitions (fed to the editor's Text). */
export const RU: Record<string, string> = {};

const C = {
  events: '#b33',
  emitter: '#7a4fc9',
  spawn: '#2f7d4a',
  update: '#2a6aa8',
  render: '#b0662a',
  sph: '#1f8a8a',
  data: '#555d6b',
};

const n = (id: string, label: string, def: number): PinDef => ({ id, type: 'number', label, default: def });
const b = (id: string, label: string, def: boolean): PinDef => ({ id, type: 'boolean', label, default: def });
const s = (id: string, label: string, def: string): PinDef => ({ id, type: 'string', label, default: def });
const sel = (id: string, label: string, options: string[], def: string): PropDef => ({
  id, type: 'select', label, default: def, options: options.map((value) => ({ value })),
});

interface Base {
  type: string;
  category: string;
  title: string;
  ru: string;
  description?: string;
  ruDesc?: string;
  keywords?: string[];
  color?: string;
  props?: PropDef[];
}

function reg(def: NodeDef, x: Base): NodeDef {
  RU[`node.${x.type}`] = x.ru;
  if (x.ruDesc) RU[`desc.${x.type}`] = x.ruDesc;
  return def;
}

/** Exec block: exec in → code → then. */
function action(x: Base & { inputs: PinDef[]; outputs?: PinDef[]; code: (c: CompileContext) => string }): NodeDef {
  return reg(
    defineNode({
      type: x.type,
      category: x.category,
      title: x.title,
      description: x.description,
      keywords: x.keywords,
      color: x.color,
      props: x.props,
      ports: { inputs: [EXEC_IN, ...x.inputs], outputs: [THEN, ...(x.outputs || [])] },
      compile: (c) => [x.code(c), c.next('then')].filter((l) => l && l.trim()).join('\n'),
    }),
    x,
  );
}

/** Pure block: data in → expressions out. */
function pure(x: Base & { inputs: PinDef[]; outputs: PinDef[]; expr: (c: CompileContext) => Record<string, string> }): NodeDef {
  return reg(
    defineNode({
      type: x.type,
      category: x.category,
      title: x.title,
      description: x.description,
      keywords: x.keywords,
      color: x.color,
      props: x.props,
      ports: { inputs: x.inputs, outputs: x.outputs },
      compile: (c) => ({ outputs: x.expr(c) }),
    }),
    x,
  );
}

const indent = (code: string) =>
  code
    .split('\n')
    .map((l) => (l.trim() ? '  ' + l : l))
    .join('\n');

// ============================================================================= events

function particleEvent(type: string, kind: string, title: string, ru: string, description: string, ruDesc: string, order = 0): NodeDef {
  return reg(
    defineNode({
      type,
      category: 'ps.events',
      title,
      description,
      event: true,
      order,
      color: C.events,
      ports: { inputs: [], outputs: [{ id: 'then', type: 'exec' }] },
      compile: (c) => `ctx.E.on(${c.lit(kind)}, function (__S, __i, __dt) {\n${indent(c.next('then'))}\n});`,
    }),
    { type, category: 'ps.events', title, ru, ruDesc },
  );
}

const onStart = reg(
  defineNode({
    type: 'ps.onStart',
    category: 'ps.events',
    title: 'On emitter start',
    description: 'Runs once when the simulation starts or restarts: configure the emitter here (main, shape, rate, renderer, solvers).',
    event: true,
    order: 100,
    color: C.events,
    ports: { inputs: [], outputs: [{ id: 'then', type: 'exec' }] },
    compile: (c) => c.next('then'),
  }),
  {
    type: 'ps.onStart', category: 'ps.events', title: '', ru: 'Старт эмиттера',
    ruDesc: 'Один раз при запуске/перезапуске симуляции: здесь настраиваются модули эмиттера (основное, форма, эмиссия, рендер, решатели SPH).',
  },
);

const onFrame = reg(
  defineNode({
    type: 'ps.onFrame',
    category: 'ps.events',
    title: 'Every frame',
    description: 'Runs once per simulation frame, before emission (move the emitter, change the rate over time…).',
    event: true,
    color: C.events,
    ports: {
      inputs: [],
      outputs: [
        { id: 'then', type: 'exec' },
        { id: 'time', type: 'number', label: 'Time' },
        { id: 'dt', type: 'number', label: 'Delta time' },
      ],
    },
    compile: (c) =>
      `ctx.E.on("frame", function (__t, __dt) {\n${indent([c.set('time', '__t'), c.set('dt', '__dt'), c.next('then')].filter((l) => l.trim()).join('\n'))}\n});`,
  }),
  { type: 'ps.onFrame', category: 'ps.events', title: '', ru: 'Каждый кадр', ruDesc: 'Раз в кадр до эмиссии: двигать эмиттер, менять темп со временем и т. п.' },
);

const onSpawn = particleEvent('ps.onSpawn', 'spawn', 'On particle spawn', 'При рождении частицы',
  'Runs for every new particle (Initialize): lifetime, size, colour, velocity, temperature…',
  'Для каждой новой частицы (инициализация): время жизни, размер, цвет, скорость, температура…');
const onUpdate = particleEvent('ps.onUpdate', 'update', 'Particle update', 'Обновление частицы',
  'Runs for every living particle each frame, before integration: forces, noise, colour/size over lifetime.',
  'Для каждой живой частицы каждый кадр, до интегрирования: силы, шум, цвет/размер по времени жизни.');
const onDeath = particleEvent('ps.onDeath', 'death', 'On particle death', 'При смерти частицы',
  'Runs when a particle dies (lifetime over, killed, collision kill). Typical use: sub-emitters.',
  'Когда частица умирает (кончилось время, убита, погибла при столкновении). Обычно — суб-эмиттеры.');
const onCollision = particleEvent('ps.onCollision', 'collision', 'On particle collision', 'При столкновении',
  'Runs when a particle hits the ground, a sphere collider or the bounds (needs a Collision or Bounds block).',
  'Когда частица ударяется о землю, сферу или границы (нужен блок «Столкновения» или «Границы»).');

// ============================================================================= emitter modules

const mainNode = action({
  type: 'ps.main', category: 'ps.emitter', title: 'Main', ru: 'Основное', color: C.emitter,
  description: 'Main module: max particles, duration of a cycle, looping, prewarm, start delay.',
  ruDesc: 'Главный модуль: максимум частиц, длительность цикла, цикличность, предпрогрев, задержка старта.',
  inputs: [n('max', 'Max particles', 1000), n('duration', 'Duration', 5), b('looping', 'Looping', true), b('prewarm', 'Prewarm', false), n('delay', 'Start delay', 0)],
  code: (c) => `ctx.E.setMain(${c.in('max')}, ${c.in('duration')}, ${c.in('looping')}, ${c.in('prewarm')}, ${c.in('delay')});`,
});

const rateNode = action({
  type: 'ps.rate', category: 'ps.emitter', title: 'Rate over time', ru: 'Эмиссия: частиц в секунду', color: C.emitter,
  keywords: ['emission', 'spawn', 'rate'],
  ruDesc: 'Сколько частиц рождается в секунду. Можно вызывать каждый кадр для изменения темпа.',
  inputs: [n('rate', 'Per second', 20)],
  code: (c) => `ctx.E.setRate(${c.in('rate')});`,
});

const rateDistNode = action({
  type: 'ps.rateDistance', category: 'ps.emitter', title: 'Rate over distance', ru: 'Эмиссия по расстоянию', color: C.emitter,
  ruDesc: 'Частиц на метр пути эмиттера (дым ракеты, пыль от бега). Стоит на месте — не излучает.',
  inputs: [n('perMeter', 'Per meter', 10)],
  code: (c) => `ctx.E.setRateDistance(${c.in('perMeter')});`,
});

const burstNode = action({
  type: 'ps.burst', category: 'ps.emitter', title: 'Burst', ru: 'Залп', color: C.emitter,
  ruDesc: 'Залп частиц в момент времени цикла; можно повторять (циклы, интервал).',
  inputs: [n('time', 'Time', 0), n('count', 'Count', 30), n('cycles', 'Cycles', 1), n('interval', 'Interval', 0.1)],
  code: (c) => `ctx.E.addBurst(${c.in('time')}, ${c.in('count')}, ${c.in('cycles')}, ${c.in('interval')});`,
});

const emitNowNode = action({
  type: 'ps.emitNow', category: 'ps.emitter', title: 'Emit now', ru: 'Выпустить сейчас', color: C.emitter,
  ruDesc: 'Сразу выпускает N частиц из формы эмиттера.',
  inputs: [n('count', 'Count', 10)],
  code: (c) => `ctx.E.burst(${c.in('count')});`,
});

const shapeNode = action({
  type: 'ps.shape', category: 'ps.emitter', title: 'Shape', ru: 'Форма', color: C.emitter,
  ruDesc: 'Форма излучения: точка, сфера, полусфера, конус (ось +Y), окружность, диск, ребро, box. Начальная скорость — вдоль направления формы.',
  props: [
    sel('shape', 'Shape', ['point', 'sphere', 'hemisphere', 'cone', 'circle', 'disc', 'edge', 'box'], 'cone'),
    sel('from', 'Emit from', ['volume', 'surface'], 'volume'),
  ],
  inputs: [
    n('radius', 'Radius', 0.2), n('angle', 'Angle', 25), n('arc', 'Arc', 360),
    n('sx', 'Box X', 1), n('sy', 'Box Y', 1), n('sz', 'Box Z', 1),
    n('speedMin', 'Speed min', 1), n('speedMax', 'Speed max', 2), n('randomDir', 'Random direction', 0),
  ],
  code: (c) =>
    `ctx.E.setShape({ type: ${c.lit(c.prop('shape'))}, from: ${c.lit(c.prop('from'))}, radius: ${c.in('radius')}, angle: ${c.in('angle')}, arc: ${c.in('arc')}, sx: ${c.in('sx')}, sy: ${c.in('sy')}, sz: ${c.in('sz')}, speedMin: ${c.in('speedMin')}, speedMax: ${c.in('speedMax')}, randomDir: ${c.in('randomDir')} });`,
});

const transformNode = action({
  type: 'ps.transform', category: 'ps.emitter', title: 'Emitter transform', ru: 'Трансформ эмиттера', color: C.emitter,
  ruDesc: 'Положение и поворот эмиттера (градусы). Конус по умолчанию смотрит вверх (+Y).',
  inputs: [n('x', 'X', 0), n('y', 'Y', 0), n('z', 'Z', 0), n('rx', 'Rotate X', 0), n('ry', 'Rotate Y', 0), n('rz', 'Rotate Z', 0)],
  code: (c) => `ctx.E.setPosition(${c.in('x')}, ${c.in('y')}, ${c.in('z')});\nctx.E.setRotation(${c.in('rx')}, ${c.in('ry')}, ${c.in('rz')});`,
});

const positionNode = action({
  type: 'ps.position', category: 'ps.emitter', title: 'Set emitter position', ru: 'Позиция эмиттера', color: C.emitter,
  ruDesc: 'Двигает эмиттер (например, в «Каждый кадр» по синусу времени).',
  inputs: [n('x', 'X', 0), n('y', 'Y', 0), n('z', 'Z', 0)],
  code: (c) => `ctx.E.setPosition(${c.in('x')}, ${c.in('y')}, ${c.in('z')});`,
});

const rendererNode = action({
  type: 'ps.renderer', category: 'ps.render', title: 'Renderer', ru: 'Рендер', color: C.render,
  ruDesc: 'Режим (billboard, stretched, horizontal, sphere; fluid — поверхность жидкости; surface — гладкая непрозрачная поверхность цвета «Цвет жидкости», освещённая точечным светом: воск, глина), смешивание, текстура и анимация спрайт-листа (Texture Sheet Animation).',
  props: [
    sel('mode', 'Mode', ['billboard', 'stretched', 'horizontal', 'vertical', 'sphere', 'fluid', 'surface', 'none'], 'billboard'),
    sel('blend', 'Blend', ['additive', 'alpha', 'premultiplied'], 'additive'),
    { id: 'texture', type: 'select', label: 'Texture', default: 'soft', options: TEXTURES.map((t) => ({ value: t.id, label: t.label })) },
    sel('sheet', 'Sheet animation', ['life', 'random', 'fixed', 'attr'], 'life'),
    { id: 'sort', type: 'boolean', label: 'Sort by depth', default: false },
    { id: 'fluidColor', type: 'string', label: 'Fluid colour', default: '#2a7fd4' },
  ],
  inputs: [
    n('cols', 'Tiles X', 0), n('rows', 'Tiles Y', 0), n('cycles', 'Cycles', 1), n('frame', 'Frame', 0),
    n('lengthScale', 'Length scale', 2), n('speedScale', 'Speed scale', 0), n('sizeScale', 'Size scale', 1),
    n('intensity', 'Intensity', 1), n('order', 'Draw order', 0),
  ],
  code: (c) => {
    const tex = TEXTURES.find((t) => t.id === c.prop('texture')) || TEXTURES[0];
    const cols = c.linked('cols') ? c.in('cols') : `(${c.in('cols')} || ${tex.cols})`;
    const rows = c.linked('rows') ? c.in('rows') : `(${c.in('rows')} || ${tex.rows})`;
    return `ctx.E.setRenderer({ mode: ${c.lit(c.prop('mode'))}, blend: ${c.lit(c.prop('blend'))}, texture: ${c.lit(tex.id)}, sheet: ${c.lit(c.prop('sheet'))}, sort: ${c.lit(!!c.prop('sort'))}, fluidColor: ${c.lit(c.prop('fluidColor'))}, cols: ${cols}, rows: ${rows}, cycles: ${c.in('cycles')}, frame: ${c.in('frame')}, lengthScale: ${c.in('lengthScale')}, speedScale: ${c.in('speedScale')}, sizeScale: ${c.in('sizeScale')}, intensity: ${c.in('intensity')}, order: ${c.in('order')} });`;
  },
});

const trailsNode = action({
  type: 'ps.trails', category: 'ps.render', title: 'Trails', ru: 'Шлейфы', color: C.render,
  ruDesc: 'Шлейфы за частицами (Trails): число точек, ширина у головы и хвоста, прозрачность хвоста.',
  props: [{ id: 'hideParticles', type: 'boolean', label: 'Hide particles', default: false }],
  inputs: [n('points', 'Points', 12), n('minDist', 'Min vertex distance', 0.02), n('width', 'Width', 0.05), n('tailWidth', 'Tail width', 0), n('tailAlpha', 'Tail alpha', 0), n('intensity', 'Intensity', 1)],
  code: (c) =>
    `ctx.E.setTrails({ enabled: true, hideParticles: ${c.lit(!!c.prop('hideParticles'))}, points: ${c.in('points')}, minDist: ${c.in('minDist')}, width: ${c.in('width')}, tailWidth: ${c.in('tailWidth')}, tailAlpha: ${c.in('tailAlpha')}, intensity: ${c.in('intensity')} });`,
});

const collisionNode = action({
  type: 'ps.collision', category: 'ps.emitter', title: 'Collision', ru: 'Столкновения', color: C.emitter,
  ruDesc: 'Плоскость земли: отскок, трение, потеря жизни за удар, гибель при ударе. Вызывает событие «При столкновении».',
  props: [{ id: 'ground', type: 'boolean', label: 'Ground plane', default: true }, { id: 'kill', type: 'boolean', label: 'Kill on hit', default: false }],
  inputs: [n('groundY', 'Ground Y', 0), n('bounce', 'Bounce', 0.4), n('friction', 'Friction', 0.1), n('lifeLoss', 'Lifetime loss', 0), n('radiusScale', 'Radius scale', 0.5)],
  code: (c) =>
    `ctx.E.setCollision({ ground: ${c.lit(!!c.prop('ground'))}, kill: ${c.lit(!!c.prop('kill'))}, groundY: ${c.in('groundY')}, bounce: ${c.in('bounce')}, friction: ${c.in('friction')}, lifeLoss: ${c.in('lifeLoss')}, radiusScale: ${c.in('radiusScale')} });`,
});

const sphereColNode = action({
  type: 'ps.sphereCollider', category: 'ps.emitter', title: 'Sphere collider', ru: 'Сфера-коллайдер', color: C.emitter,
  ruDesc: 'Добавляет сферу, об которую ударяются частицы (параметры отскока — из «Столкновения»).',
  inputs: [n('x', 'X', 0), n('y', 'Y', 0.5), n('z', 'Z', 0), n('r', 'Radius', 0.3)],
  code: (c) => `ctx.E.addSphereCollider(${c.in('x')}, ${c.in('y')}, ${c.in('z')}, ${c.in('r')});`,
});

const boundsNode = action({
  type: 'ps.bounds', category: 'ps.emitter', title: 'Bounds box', ru: 'Границы (контейнер)', color: C.emitter,
  ruDesc: 'Ящик, из которого частицы не выходят (стенки отражают с затуханием и трением) — сосуд для SPH-жидкости.',
  inputs: [n('minX', 'Min X', -1), n('minY', 'Min Y', 0), n('minZ', 'Min Z', -0.5), n('maxX', 'Max X', 1), n('maxY', 'Max Y', 3), n('maxZ', 'Max Z', 0.5), n('damping', 'Damping', 0.3), n('friction', 'Friction', 0.05)],
  code: (c) =>
    `ctx.E.setBounds({ enabled: true, min: [${c.in('minX')}, ${c.in('minY')}, ${c.in('minZ')}], max: [${c.in('maxX')}, ${c.in('maxY')}, ${c.in('maxZ')}], damping: ${c.in('damping')}, friction: ${c.in('friction')} });`,
});

const fillBoxNode = action({
  type: 'ps.fillBox', category: 'ps.emitter', title: 'Fill box with particles', ru: 'Заполнить объём', color: C.emitter,
  ruDesc: 'Создаёт частицы на решётке внутри ящика (начальный объём жидкости, «обрушение плотины»). Для SPH шаг = spacing решателя.',
  inputs: [n('x0', 'Min X', -0.9), n('y0', 'Min Y', 0.05), n('z0', 'Min Z', -0.4), n('x1', 'Max X', -0.2), n('y1', 'Max Y', 1), n('z1', 'Max Z', 0.4), n('spacing', 'Spacing', 0.06), n('jitter', 'Jitter', 0.1)],
  code: (c) => `ctx.E.fillBox(${c.in('x0')}, ${c.in('y0')}, ${c.in('z0')}, ${c.in('x1')}, ${c.in('y1')}, ${c.in('z1')}, ${c.in('spacing')}, ${c.in('jitter')});`,
});

// ============================================================================= SPH

const sphFluidNode = action({
  type: 'ps.sphFluid', category: 'ps.sph', title: 'SPH fluid', ru: 'SPH: жидкость', color: C.sph,
  keywords: ['water', 'fluid', 'liquid', 'sph'],
  description: 'Weakly compressible SPH (Tait p = k((ρ/ρ0)^γ−1), γ=1), viscosity, cohesion, XSPH. Use with Bounds and Fill box.',
  ruDesc: 'Слабосжимаемая SPH-жидкость: давление по Тейту (γ=1, как в Splash), вязкость, когезия (Galaxy Engine), XSPH-сглаживание. Вместе с «Границы» и «Заполнить объём».',
  inputs: [
    n('h', 'Smoothing radius', 0.12), n('spacing', 'Spacing', 0.06), n('stiffness', 'Stiffness', 60), n('viscosity', 'Viscosity', 0.02),
    n('gravity', 'Gravity', 9.81), n('cohesion', 'Cohesion', 0), n('xsph', 'XSPH', 0.05), n('substeps', 'Substeps', 3), n('restScale', 'Rest density scale', 1),
  ],
  code: (c) =>
    `ctx.E.setSPH({ mode: "fluid", h: ${c.in('h')}, spacing: ${c.in('spacing')}, stiffness: ${c.in('stiffness')}, viscosity: ${c.in('viscosity')}, gravity: ${c.in('gravity')}, cohesion: ${c.in('cohesion')}, xsph: ${c.in('xsph')}, substeps: ${c.in('substeps')}, restScale: ${c.in('restScale')} });`,
});

const sphFireNode = action({
  type: 'ps.sphFire', category: 'ps.sph', title: 'SPH fire / explosion', ru: 'SPH: огонь / взрыв', color: C.sph,
  keywords: ['fire', 'smoke', 'gas', 'explosion', 'buoyancy', 'vorticity', 'sph'],
  description: 'SPH hot gas: thermal expansion, buoyancy B(1−T0/T), heat diffusion, cooling, combustion of fuel, vorticity confinement.',
  ruDesc: 'SPH горячего газа (SPH «тянется вверх»): тепловое расширение ρ0·T0/T, плавучесть B·(1−T0/T), теплопроводность, остывание (Ньютон + T⁴), горение топлива, остывание краёв облака от подмеса воздуха, vorticity confinement. Задайте частицам температуру и топливо.',
  inputs: [
    n('h', 'Smoothing radius', 0.25), n('spacing', 'Spacing', 0.12), n('stiffness', 'Stiffness', 8), n('viscosity', 'Viscosity', 0.05),
    n('gravity', 'Gravity', 0), n('ambient', 'Ambient temp', 300), n('buoyancy', 'Buoyancy', 6), n('cooling', 'Cooling', 0.6),
    n('radiativeCooling', 'Radiative cooling', 0.8), n('maxTemp', 'Max temp', 2500), n('diffusion', 'Heat diffusion', 0.002),
    n('vorticity', 'Vorticity', 0.6), n('expansion', 'Expansion', 1), n('ignition', 'Ignition temp', 600), n('burnRate', 'Burn rate', 1.2),
    n('heatRelease', 'Heat release', 1500), n('airDrag', 'Air drag', 0.4), n('entrainment', 'Entrainment', 0), n('substeps', 'Substeps', 2),
  ],
  code: (c) =>
    `ctx.E.setSPH({ mode: "fire", h: ${c.in('h')}, spacing: ${c.in('spacing')}, stiffness: ${c.in('stiffness')}, viscosity: ${c.in('viscosity')}, gravity: ${c.in('gravity')}, ambient: ${c.in('ambient')}, buoyancy: ${c.in('buoyancy')}, cooling: ${c.in('cooling')}, radiativeCooling: ${c.in('radiativeCooling')}, maxTemp: ${c.in('maxTemp')}, diffusion: ${c.in('diffusion')}, vorticity: ${c.in('vorticity')}, expansion: ${c.in('expansion')}, ignition: ${c.in('ignition')}, burnRate: ${c.in('burnRate')}, heatRelease: ${c.in('heatRelease')}, airDrag: ${c.in('airDrag')}, entrainment: ${c.in('entrainment')}, substeps: ${c.in('substeps')}, xsph: 0 });`,
});

// ============================================================================= initialize (per particle)

const P_ = (a: string) => `__S.${a}[__i]`;
const rnd = (c: CompileContext, a: string, bb: string) => `(${c.in(a)} + Math.random() * (${c.in(bb)} - ${c.in(a)}))`;

const lifetimeNode = action({
  type: 'ps.setLifetime', category: 'ps.spawn', title: 'Set lifetime', ru: 'Время жизни', color: C.spawn,
  ruDesc: 'Случайное время жизни между min и max (сек).',
  inputs: [n('min', 'Min', 1), n('max', 'Max', 2)],
  code: (c) => `${P_('life')} = ${rnd(c, 'min', 'max')};`,
});

const sizeNode = action({
  type: 'ps.setSize', category: 'ps.spawn', title: 'Set size', ru: 'Размер', color: C.spawn,
  ruDesc: 'Начальный размер (м), случайный между min и max. «По времени жизни» умножает именно его.',
  inputs: [n('min', 'Min', 0.1), n('max', 'Max', 0.2)],
  code: (c) => `${P_('size')} = ${P_('size0')} = ${rnd(c, 'min', 'max')};`,
});

function colorExpr(c: CompileContext, pin: string, out: string): string {
  if (!c.linked(pin)) {
    const raw = String((c.node.props || {})[pin] ?? '#ffffff');
    const col = parseColor(raw);
    return `var ${out} = [${col.r.toFixed(5)}, ${col.g.toFixed(5)}, ${col.b.toFixed(5)}, ${col.a.toFixed(4)}];`;
  }
  return `var ${out} = (function (k) { return [k.r, k.g, k.b, k.a]; })(ctx.P.parseColor(${c.in(pin)}));`;
}

const colorNode = action({
  type: 'ps.setColor', category: 'ps.spawn', title: 'Set colour', ru: 'Цвет', color: C.spawn,
  ruDesc: 'Начальный цвет (#rrggbb или #rrggbbaa). Если задан второй цвет — случайный между ними. Интенсивность >1 даёт HDR-свечение для bloom.',
  inputs: [s('color', 'Colour', '#ffffff'), s('color2', 'Colour 2', ''), n('alpha', 'Alpha', 1), n('intensity', 'Intensity', 1)],
  code: (c) => {
    const two = c.linked('color2') || String((c.node.props || {}).color2 ?? '').trim() !== '';
    const lines = [`(function () {`, '  ' + colorExpr(c, 'color', 'a')];
    if (two) lines.push('  ' + colorExpr(c, 'color2', 'b'), '  var t = Math.random();', '  a = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];');
    lines.push(
      `  var k = ${c.in('intensity')};`,
      `  __S.r[__i] = __S.cr[__i] = a[0] * k; __S.g[__i] = __S.cg[__i] = a[1] * k; __S.b[__i] = __S.cb[__i] = a[2] * k;`,
      `  __S.a[__i] = __S.ca[__i] = a[3] * ${c.in('alpha')};`,
      `})();`,
    );
    return lines.join('\n');
  },
});

const velocityNode = action({
  type: 'ps.setVelocity', category: 'ps.spawn', title: 'Set velocity', ru: 'Скорость', color: C.spawn,
  ruDesc: 'Задать или прибавить скорость (м/с).',
  props: [sel('mode', 'Mode', ['add', 'set'], 'add')],
  inputs: [n('x', 'X', 0), n('y', 'Y', 1), n('z', 'Z', 0)],
  code: (c) => {
    const op = c.prop('mode') === 'set' ? '=' : '+=';
    return `${P_('vx')} ${op} ${c.in('x')}; ${P_('vy')} ${op} ${c.in('y')}; ${P_('vz')} ${op} ${c.in('z')};`;
  },
});

const randVelNode = action({
  type: 'ps.randomVelocity', category: 'ps.spawn', title: 'Random velocity', ru: 'Случайная скорость', color: C.spawn,
  ruDesc: 'Скорость в случайном направлении (сфера, с поднятием вверх 0..1).',
  props: [sel('mode', 'Mode', ['add', 'set'], 'add')],
  inputs: [n('min', 'Speed min', 0), n('max', 'Speed max', 1), n('up', 'Upward bias', 0)],
  code: (c) => {
    const op = c.prop('mode') === 'set' ? '=' : '+=';
    return [
      `(function () {`,
      `  var u = Math.random() * 2 - 1, a = Math.random() * 6.2831853, q = Math.sqrt(1 - u * u);`,
      `  var x = Math.cos(a) * q, y = u, z = Math.sin(a) * q, bias = ${c.in('up')};`,
      `  y = y * (1 - bias) + bias; var l = Math.sqrt(x * x + y * y + z * z) || 1;`,
      `  var sp = ${rnd(c, 'min', 'max')} / l;`,
      `  ${P_('vx')} ${op} x * sp; ${P_('vy')} ${op} y * sp; ${P_('vz')} ${op} z * sp;`,
      `})();`,
    ].join('\n');
  },
});

const rotationNode = action({
  type: 'ps.setRotation', category: 'ps.spawn', title: 'Set rotation', ru: 'Поворот', color: C.spawn,
  ruDesc: 'Начальный угол (градусы) и угловая скорость (град/с), случайные в диапазонах.',
  inputs: [n('min', 'Angle min', 0), n('max', 'Angle max', 360), n('wmin', 'Spin min', 0), n('wmax', 'Spin max', 0)],
  code: (c) => `${P_('rot')} = ${rnd(c, 'min', 'max')} * 0.0174533; ${P_('rotv')} = ${rnd(c, 'wmin', 'wmax')} * 0.0174533;`,
});

const tempNode = action({
  type: 'ps.setTemperature', category: 'ps.spawn', title: 'Set temperature', ru: 'Температура', color: C.spawn,
  ruDesc: 'Температура частицы в кельвинах (для SPH-огня и цвета по температуре).',
  inputs: [n('min', 'Min', 1500), n('max', 'Max', 2000)],
  code: (c) => `${P_('temp')} = ${rnd(c, 'min', 'max')};`,
});

const fuelNode = action({
  type: 'ps.setFuel', category: 'ps.spawn', title: 'Set fuel', ru: 'Топливо', color: C.spawn,
  ruDesc: 'Сколько топлива несёт частица: сгорая выше точки воспламенения, выделяет тепло.',
  inputs: [n('min', 'Min', 0.5), n('max', 'Max', 1)],
  code: (c) => `${P_('fuel')} = ${rnd(c, 'min', 'max')};`,
});

const offsetNode = action({
  type: 'ps.setPosition', category: 'ps.spawn', title: 'Set position', ru: 'Позиция частицы', color: C.spawn,
  ruDesc: 'Сдвинуть или задать позицию частицы.',
  props: [sel('mode', 'Mode', ['add', 'set'], 'add')],
  inputs: [n('x', 'X', 0), n('y', 'Y', 0), n('z', 'Z', 0)],
  code: (c) => {
    const op = c.prop('mode') === 'set' ? '=' : '+=';
    return `${P_('px')} ${op} ${c.in('x')}; ${P_('py')} ${op} ${c.in('y')}; ${P_('pz')} ${op} ${c.in('z')};`;
  },
});

const orbitalNode = action({
  type: 'ps.orbitalVelocity', category: 'ps.spawn', title: 'Orbital velocity', ru: 'Орбитальная скорость', color: C.spawn,
  keywords: ['galaxy', 'orbit', 'kepler'],
  ruDesc: 'Скорость по касательной вокруг оси Y через центр (галактический диск, как в Galaxy Engine). «kepler»: v = √(GM/r), «constant»: v = GM.',
  props: [sel('mode', 'Mode', ['kepler', 'constant', 'rigid'], 'kepler')],
  inputs: [n('x', 'Center X', 0), n('z', 'Center Z', 0), n('gm', 'GM', 6)],
  code: (c) => {
    const m = c.prop('mode');
    const v = m === 'constant' ? 'k' : m === 'rigid' ? 'k * r' : 'Math.sqrt(k / r)';
    return `(function () { var dx = ${P_('px')} - ${c.in('x')}, dz = ${P_('pz')} - ${c.in('z')}, r = Math.sqrt(dx * dx + dz * dz) + 0.05, k = ${c.in('gm')}; var v = ${v}; ${P_('vx')} += -dz / r * v; ${P_('vz')} += dx / r * v; })();`;
  },
});

const splashNode = action({
  type: 'ps.splashVelocity', category: 'ps.spawn', title: 'Splash velocity', ru: 'Скорость всплеска', color: C.spawn,
  keywords: ['crown', 'splash', 'drop', 'milk'],
  ruDesc: 'Корона всплеска: радиальная скорость берётся из текущего направления частицы (форма «окружность»), вертикальная — случайная доля от «Вверх», с модуляцией cos(N·θ): N зубцов короны. Ниже по стенке — медленнее, поэтому залп выстраивается в сплошной лист.',
  inputs: [n('radial', 'Radial speed', 0.6), n('up', 'Up speed', 2), n('spread', 'Sheet spread', 0.7), n('lobes', 'Lobes', 14), n('lobeAmp', 'Lobe amplitude', 0.35), n('jitter', 'Jitter', 0.05)],
  code: (c) =>
    [
      `(function () {`,
      `  var vx = ${P_('vx')}, vz = ${P_('vz')}, l = Math.sqrt(vx * vx + vz * vz) || 1, th = Math.atan2(vz, vx);`,
      `  var k = 1 - ${c.in('spread')} * Math.random();`,
      `  var lobe = 1 + ${c.in('lobeAmp')} * Math.pow(Math.abs(Math.cos(${c.in("lobes")} * th * 0.5)), 6) * 2 - ${c.in('lobeAmp')} * 0.5;`,
      `  var up = ${c.in('up')} * k * lobe, rad = ${c.in('radial')} * (0.6 + 0.4 * k), j = ${c.in('jitter')};`,
      `  ${P_('vx')} = vx / l * rad + (Math.random() - 0.5) * j; ${P_('vz')} = vz / l * rad + (Math.random() - 0.5) * j;`,
      `  ${P_('vy')} = up + (Math.random() - 0.5) * j;`,
      `})();`,
    ].join('\n'),
});

const waveNode = action({
  type: 'ps.ringWave', category: 'ps.update', title: 'Ring wave', ru: 'Кольцевая волна', color: C.update,
  keywords: ['ripple', 'wave', 'surface', 'pool'],
  ruDesc: 'Двигает частицу по высоте: затухающая круговая волна от центра, стартует в момент «Старт» каждого цикла «Период» (времени эмиттера). Для поверхности воды под каплей.',
  inputs: [n('x', 'Center X', 0), n('z', 'Center Z', 0), n('base', 'Base Y', 0), n('amp', 'Amplitude', 0.012), n('length', 'Wavelength', 0.07), n('speed', 'Speed', 0.35), n('decay', 'Decay', 1.5), n('start', 'Start', 0.35), n('period', 'Period', 3)],
  code: (c) =>
    [
      `(function () {`,
      `  var P = ${c.in('period')}, tau = (P > 0 ? ctx.E.time % P : ctx.E.time) - ${c.in('start')};`,
      `  var dx = ${P_('px')} - ${c.in('x')}, dz = ${P_('pz')} - ${c.in('z')}, r = Math.sqrt(dx * dx + dz * dz), y = 0;`,
      `  if (tau > 0) { var front = ${c.in('speed')} * tau, d = r - front; if (d < 0.02) {`,
      `    var env = Math.exp(-${c.in('decay')} * tau) * Math.exp(-d * d / (0.25 * ${c.in('length')} * ${c.in('length')} + (front * front) * 0.3)) / (1 + r * 6);`,
      `    y = ${c.in('amp')} * env * Math.cos(6.2831853 * d / ${c.in('length')}); } }`,
      `  ${P_('py')} = ${c.in('base')} + y; ${P_('vx')} = 0; ${P_('vy')} = 0; ${P_('vz')} = 0;`,
      `})();`,
    ].join('\n'),
});

const waterNode = action({
  type: 'ps.waterSurface', category: 'ps.render', title: 'Water surface', ru: 'Водная гладь', color: C.render,
  keywords: ['water', 'pool', 'lake', 'ripple'],
  ruDesc: 'Плоскость воды на высоте «Уровень Y»: отражения, френель, блик, лёгкая рябь. Круги на ней создаёт блок «Волна на воде» — их рисуется тысячи (карта высот в квадрате «Область волн» вокруг начала координат).',
  props: [{ id: 'color', type: 'string', label: 'Deep colour', default: '#0c1a24' }],
  inputs: [n('level', 'Base Y', 0), n('speed', 'Speed', 0.3), n('wavelength', 'Wavelength', 0.06), n('decay', 'Decay', 1.2), n('chop', 'Chop', 0.3), n('area', 'Ripple area', 8)],
  code: (c) => `ctx.W.setWater({ level: ${c.in('level')}, color: ${c.lit(c.prop('color'))}, speed: ${c.in('speed')}, wavelength: ${c.in('wavelength')}, decay: ${c.in('decay')}, chop: ${c.in('chop')}, area: ${c.in('area')} });`,
});

const rippleNode = action({
  type: 'ps.ripple', category: 'ps.update', title: 'Ripple on water', ru: 'Волна на воде', color: C.update,
  keywords: ['water', 'ripple', 'wave', 'drop'],
  ruDesc: 'Пускает кольцевую волну по «Водной глади» из позиции частицы (обычно в «При столкновении»). Шанс 0..1 — чтобы не каждая частица.',
  inputs: [n('amp', 'Amplitude', 0.004), n('chance', 'Chance', 1)],
  code: (c) => `if (Math.random() < ${c.in('chance')}) ctx.W.addRipple(${P_('px')}, ${P_('pz')}, ${c.in('amp')});`,
});

const fillCylNode = action({
  type: 'ps.fillCylinder', category: 'ps.emitter', title: 'Fill cylinder with particles', ru: 'Заполнить цилиндр', color: C.emitter,
  keywords: ['candle', 'torch', 'prop', 'static'],
  ruDesc: 'Частицы на решётке внутри вертикального цилиндра («Оболочка» > 0 — только поверхность и верх: меньше частиц, глаже). С режимом рендера «sphere» и без сил получается статичный предмет: воск свечи, древко факела, корзина.',
  inputs: [n('x', 'X', 0), n('z', 'Z', 0), n('radius', 'Radius', 0.05), n('y0', 'Min Y', 0), n('y1', 'Max Y', 0.4), n('spacing', 'Spacing', 0.015), n('shell', 'Shell', 0)],
  code: (c) => `ctx.E.fillCylinder(${c.in('x')}, ${c.in('z')}, ${c.in('radius')}, ${c.in('y0')}, ${c.in('y1')}, ${c.in('spacing')}, ${c.in('shell')});`,
});

const flickerNode = action({
  type: 'ps.flicker', category: 'ps.update', title: 'Flicker', ru: 'Мерцание', color: C.update,
  keywords: ['light', 'glow', 'candle', 'torch', 'fire'],
  ruDesc: 'Живое мерцание света: прозрачность и размер колеблются по шуму во времени (у каждой частицы своя фаза). Для ореолов огня.',
  inputs: [n('speed', 'Speed', 6), n('alpha', 'Alpha amount', 0.3), n('size', 'Size amount', 0.1)],
  code: (c) =>
    [
      `(function () {`,
      `  var t = ctx.E.time * ${c.in('speed')}, k = ${P_('seed')} * 37.0;`,
      `  var f = 0.6 * ctx.P.simplex3(t, k, 0.0) + 0.4 * ctx.P.simplex3(t * 2.7, k, 11.0);`,
      `  ${P_('a')} = ${P_('ca')} * Math.max(0, 1 + ${c.in('alpha')} * f);`,
      `  ${P_('size')} = ${P_('size0')} * Math.max(0, 1 + ${c.in('size')} * f);`,
      `})();`,
    ].join('\n'),
});

const lightNode = action({
  type: 'ps.pointLight', category: 'ps.render', title: 'Point light', ru: 'Точечный свет', color: C.render,
  keywords: ['light', 'candle', 'torch', 'flicker'],
  ruDesc: 'Тёплый точечный свет пламени с мерцанием: освещает частицы в режиме «sphere» (воск, древко, корзина). Один на сцену.',
  props: [{ id: 'color', type: 'string', label: 'Colour', default: '#ffa04a' }],
  inputs: [n('x', 'X', 0), n('y', 'Y', 1), n('z', 'Z', 0), n('intensity', 'Intensity', 3), n('range', 'Range', 0.5), n('flicker', 'Flicker', 0.2)],
  code: (c) => `ctx.W.setLight(${c.in('x')}, ${c.in('y')}, ${c.in('z')}, ${c.lit(c.prop('color'))}, ${c.in('intensity')}, ${c.in('range')}, ${c.in('flicker')});`,
});

const soundNode = action({
  type: 'ps.sound', category: 'ps.update', title: 'Impact sound', ru: 'Звук удара', color: C.update,
  keywords: ['sound', 'audio', 'impact', 'collision', 'rain', 'звук'],
  description:
    'Sends the collision to the sound loaded with "Sound…" (a module of the sound editor): position, speed into the surface (attribute vimp, written by the collision), mass, size, liquid. Put it in "On collision". Channel — the Particle Impacts node of the sound graph.',
  ruDesc:
    'Передаёт удар частицы в звук, загруженный кнопкой «Звук…» (модуль редактора звука): положение, скорость в поверхность (атрибут vimp — его пишет столкновение), масса, размер, жидкость. Ставить в «При столкновении». Канал — узел «Удары частиц» в графе звука. Размер 0 — шар воды (жидкость) или камня этой массы.',
  props: [{ id: 'channel', type: 'string', label: 'Channel', default: 'particles' }],
  inputs: [n('mass', 'Mass, kg', 0.00003), n('size', 'Size, m', 0), b('liquid', 'Liquid', true), n('restitution', 'Restitution', 0), n('chance', 'Chance', 1)],
  code: (c) =>
    `if (Math.random() < ${c.in('chance')}) ctx.W.soundImpact(${c.lit(String(c.prop('channel') || 'particles'))}, ${P_('px')}, ${P_('py')}, ${P_('pz')}, ${P_('vimp')}, ${c.in('mass')}, ${c.in('size')}, (${c.in('liquid')}) ? 1 : 0, ${c.in('restitution')});`,
});

const ATTR_OPTIONS = ['px', 'py', 'pz', 'vx', 'vy', 'vz', 'size', 'r', 'g', 'b', 'a', 'rot', 'rotv', 'temp', 'fuel', 'life', 'age', 'mass', 'frame', 'c1', 'c2'];

const setAttrNode = action({
  type: 'ps.setAttribute', category: 'ps.spawn', title: 'Set attribute', ru: 'Задать атрибут', color: C.spawn,
  ruDesc: 'Любой атрибут частицы: set / add / multiply / min / max. c1, c2 — свои значения.',
  props: [sel('attr', 'Attribute', ATTR_OPTIONS, 'c1'), sel('op', 'Operation', ['set', 'add', 'multiply', 'min', 'max'], 'set')],
  inputs: [n('value', 'Value', 0)],
  code: (c) => {
    const a = String(c.prop('attr'));
    if (!ATTR_OPTIONS.includes(a)) {
      c.warn('Unknown attribute');
      return '';
    }
    const t = P_(a), v = c.in('value');
    switch (c.prop('op')) {
      case 'add': return `${t} += ${v};`;
      case 'multiply': return `${t} *= ${v};`;
      case 'min': return `${t} = Math.min(${t}, ${v});`;
      case 'max': return `${t} = Math.max(${t}, ${v});`;
      default: return `${t} = ${v};`;
    }
  },
});

// ============================================================================= update (per particle)

const gravityNode = action({
  type: 'ps.gravity', category: 'ps.update', title: 'Gravity', ru: 'Гравитация', color: C.update,
  ruDesc: 'Ускорение вниз g × множитель (Gravity Modifier). Отрицательный множитель — тянет вверх.',
  inputs: [n('g', 'g', 9.81), n('mult', 'Modifier', 1)],
  code: (c) => `${P_('ay')} -= ${c.in('g')} * ${c.in('mult')};`,
});

const forceNode = action({
  type: 'ps.force', category: 'ps.update', title: 'Add force', ru: 'Сила', color: C.update,
  ruDesc: 'Постоянное ускорение (м/с²), например ветер или подъём.',
  inputs: [n('x', 'X', 0), n('y', 'Y', 1), n('z', 'Z', 0)],
  code: (c) => `${P_('ax')} += ${c.in('x')}; ${P_('ay')} += ${c.in('y')}; ${P_('az')} += ${c.in('z')};`,
});

const dragNode = action({
  type: 'ps.drag', category: 'ps.update', title: 'Drag', ru: 'Сопротивление', color: C.update,
  ruDesc: 'Гасит скорость: v *= 1 − k·dt.',
  inputs: [n('k', 'Drag', 1)],
  code: (c) => `(function (f) { ${P_('vx')} *= f; ${P_('vy')} *= f; ${P_('vz')} *= f; })(Math.max(0, 1 - ${c.in('k')} * __dt));`,
});

const noiseNode = action({
  type: 'ps.noise', category: 'ps.update', title: 'Curl noise', ru: 'Шум (curl)', color: C.update,
  keywords: ['turbulence', 'noise'],
  ruDesc: 'Бездивергентный curl-шум (модуль Noise): сила, частота, скорость прокрутки. Режим «velocity» сдвигает напрямую.',
  props: [sel('mode', 'Mode', ['force', 'velocity'], 'force')],
  inputs: [n('strength', 'Strength', 1), n('frequency', 'Frequency', 1), n('scroll', 'Scroll speed', 0.5)],
  code: (c) => {
    const f = c.in('frequency');
    const call = `ctx.P.curl3(${P_('px')} * ${f}, ${P_('py')} * ${f} - ctx.E.time * ${c.in('scroll')}, ${P_('pz')} * ${f} + ${P_('seed')} * 0.0, ctx.P.tmp);`;
    if (c.prop('mode') === 'velocity')
      return `${call}\n(function (k) { ${P_('px')} += ctx.P.tmp[0] * k; ${P_('py')} += ctx.P.tmp[1] * k; ${P_('pz')} += ctx.P.tmp[2] * k; })(${c.in('strength')} * __dt);`;
    return `${call}\n(function (k) { ${P_('ax')} += ctx.P.tmp[0] * k; ${P_('ay')} += ctx.P.tmp[1] * k; ${P_('az')} += ctx.P.tmp[2] * k; })(${c.in('strength')});`;
  },
});

const vortexNode = action({
  type: 'ps.vortex', category: 'ps.update', title: 'Vortex', ru: 'Вихрь', color: C.update,
  keywords: ['galaxy', 'swirl', 'tornado'],
  ruDesc: 'Закрутка вокруг вертикальной оси (смерч, галактика) + притяжение к оси.',
  inputs: [n('x', 'Center X', 0), n('z', 'Center Z', 0), n('strength', 'Strength', 3), n('pull', 'Pull', 0.5)],
  code: (c) =>
    [
      `(function () {`,
      `  var dx = ${P_('px')} - ${c.in('x')}, dz = ${P_('pz')} - ${c.in('z')}, r = Math.sqrt(dx * dx + dz * dz) + 1e-4;`,
      `  var s = ${c.in('strength')} / r, p = ${c.in('pull')} / r;`,
      `  ${P_('ax')} += -dz * s - dx * p; ${P_('az')} += dx * s - dz * p;`,
      `})();`,
    ].join('\n'),
});

const attractorNode = action({
  type: 'ps.attractor', category: 'ps.update', title: 'Point attractor', ru: 'Аттрактор', color: C.update,
  keywords: ['gravity', 'galaxy', 'black hole'],
  ruDesc: 'Притяжение к точке (отрицательная сила — отталкивание). Спад: нет, линейный, 1/r² (как в Galaxy Engine). Радиус гибели убивает частицы у центра.',
  props: [sel('falloff', 'Falloff', ['none', 'linear', 'inverseSquare'], 'inverseSquare')],
  inputs: [n('x', 'X', 0), n('y', 'Y', 1), n('z', 'Z', 0), n('strength', 'Strength', 2), n('radius', 'Radius', 0), n('kill', 'Kill radius', 0)],
  code: (c) => {
    const fo = c.prop('falloff');
    const mag = fo === 'none' ? 'k' : fo === 'linear' ? '(R > 0 ? k * Math.max(0, 1 - d / R) : k)' : 'k / (d * d + 0.05)';
    return [
      `(function () {`,
      `  var dx = ${c.in('x')} - ${P_('px')}, dy = ${c.in('y')} - ${P_('py')}, dz = ${c.in('z')} - ${P_('pz')};`,
      `  var d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-5, k = ${c.in('strength')}, R = ${c.in('radius')};`,
      `  if (R > 0 && d > R) return;`,
      `  if (d < ${c.in('kill')}) { ${P_('dead')} = 1; return; }`,
      `  var m = ${mag} / d;`,
      `  ${P_('ax')} += dx * m; ${P_('ay')} += dy * m; ${P_('az')} += dz * m;`,
      `})();`,
    ].join('\n');
  },
});

const limitNode = action({
  type: 'ps.limitVelocity', category: 'ps.update', title: 'Limit velocity', ru: 'Ограничить скорость', color: C.update,
  ruDesc: 'Если скорость выше предела, гасит её (Dampen 0..1).',
  inputs: [n('max', 'Max speed', 5), n('dampen', 'Dampen', 0.5)],
  code: (c) =>
    `(function () { var v = Math.sqrt(${P_('vx')} * ${P_('vx')} + ${P_('vy')} * ${P_('vy')} + ${P_('vz')} * ${P_('vz')}), m = ${c.in('max')}; if (v > m) { var f = 1 - (1 - m / v) * ${c.in('dampen')}; ${P_('vx')} *= f; ${P_('vy')} *= f; ${P_('vz')} *= f; } })();`,
});

const CURVES = ['linear', 'inverse', 'easeIn', 'easeOut', 'easeInOut', 'smoothstep', 'bell', 'fadeInOut', 'sqrt', 'grow', 'shrink', 'custom'];
const curveState = (c: CompileContext, prop = 'curve', customProp = 'custom') =>
  c.state('curve', `ctx.P.curve(${c.lit(c.prop(prop))}, ${c.lit(c.prop(customProp))})`);
const NAGE = `(${P_('age')} / ${P_('life')})`;

const sizeLifeNode = action({
  type: 'ps.sizeOverLife', category: 'ps.update', title: 'Size over lifetime', ru: 'Размер по времени жизни', color: C.update,
  ruDesc: 'size = начальный × lerp(от, до, кривая(возраст)). Кривая «custom»: «0:0, 0.2:1, 1:0».',
  props: [sel('curve', 'Curve', CURVES, 'linear'), { id: 'custom', type: 'string', label: 'Custom curve', default: '0:0, 0.2:1, 1:0.6' }],
  inputs: [n('from', 'From', 1), n('to', 'To', 0)],
  code: (c) => {
    const lut = curveState(c);
    return `(function (f, t) { ${P_('size')} = ${P_('size0')} * (f + (t - f) * ${lut}[ctx.P.ci(${NAGE})]); })(${c.in('from')}, ${c.in('to')});`;
  },
});

const gradState = (c: CompileContext, prop = 'gradient') => c.state('grad', `ctx.P.gradient(${c.lit(c.prop(prop))})`);

const colorLifeNode = action({
  type: 'ps.colorOverLife', category: 'ps.update', title: 'Colour over lifetime', ru: 'Цвет по времени жизни', color: C.update,
  ruDesc: 'Градиент «позиция:цвет», через запятую; альфа — #rrggbbaa; «*4» после цвета — HDR-яркость. Умножается на начальный цвет.',
  props: [
    { id: 'gradient', type: 'string', label: 'Gradient', default: '0:#ffffff00, 0.1:#ffffff, 0.7:#ff8a2a, 1:#30303000' },
    { id: 'multiply', type: 'boolean', label: 'Multiply by start colour', default: true },
  ],
  inputs: [],
  code: (c) => {
    const g = gradState(c);
    const m = !!c.prop('multiply');
    const base = (ch: string, k: number) => (m ? `${P_('c' + ch)} * ${g}[o + ${k}]` : `${g}[o + ${k}]`);
    return `(function (o) { ${P_('r')} = ${base('r', 0)}; ${P_('g')} = ${base('g', 1)}; ${P_('b')} = ${base('b', 2)}; ${P_('a')} = ${base('a', 3)}; })(ctx.P.gi(${NAGE}));`;
  },
});

const alphaLifeNode = action({
  type: 'ps.alphaOverLife', category: 'ps.update', title: 'Fade in / out', ru: 'Появление / угасание', color: C.update,
  ruDesc: 'Прозрачность по жизни: доля времени на появление и на угасание.',
  inputs: [n('fadeIn', 'Fade in', 0.1), n('fadeOut', 'Fade out', 0.3)],
  code: (c) =>
    `(function (t, fi, fo) { ${P_('a')} = ${P_('ca')} * Math.max(0, Math.min(1, fi > 0 ? t / fi : 1, fo > 0 ? (1 - t) / fo : 1)); })(${NAGE}, ${c.in('fadeIn')}, ${c.in('fadeOut')});`,
});

const colorSpeedNode = action({
  type: 'ps.colorBySpeed', category: 'ps.update', title: 'Colour by speed', ru: 'Цвет по скорости', color: C.update,
  ruDesc: 'Градиент по скорости частицы (пена у быстрой воды, раскалённые искры).',
  props: [{ id: 'gradient', type: 'string', label: 'Gradient', default: '0:#1a4fa0, 0.6:#3aa0ff, 1:#e8f6ff' }],
  inputs: [n('min', 'Min speed', 0), n('max', 'Max speed', 4)],
  code: (c) => {
    const g = gradState(c);
    return `(function () { var v = Math.sqrt(${P_('vx')} * ${P_('vx')} + ${P_('vy')} * ${P_('vy')} + ${P_('vz')} * ${P_('vz')}), lo = ${c.in('min')}, hi = ${c.in('max')}; var o = ctx.P.gi((v - lo) / Math.max(1e-5, hi - lo)); ${P_('r')} = ${g}[o]; ${P_('g')} = ${g}[o + 1]; ${P_('b')} = ${g}[o + 2]; ${P_('a')} = ${P_('ca')} * ${g}[o + 3]; })();`;
  },
});

const colorTempNode = action({
  type: 'ps.colorByTemperature', category: 'ps.update', title: 'Colour by temperature', ru: 'Цвет по температуре', color: C.update,
  keywords: ['fire', 'blackbody', 'heat'],
  ruDesc: 'Огонь → дым: «blackbody» — цвет абсолютно чёрного тела (K) × яркость, смешанный с цветом дыма по нагреву; «gradient» — свой градиент по нормированной температуре.',
  props: [
    sel('mode', 'Mode', ['blackbody', 'gradient'], 'blackbody'),
    { id: 'gradient', type: 'string', label: 'Gradient', default: '0:#1a1a1a00, 0.15:#3a3a3a88, 0.35:#ff4a0a*2, 0.7:#ffa030*4, 1:#fff4d0*8' },
    { id: 'smoke', type: 'string', label: 'Smoke colour', default: '#2a2a2acc' },
  ],
  inputs: [n('tMin', 'Glow from', 700), n('tMax', 'Glow full', 2200), n('intensity', 'Intensity', 4)],
  code: (c) => {
    const t = `((${P_('temp')} - ${c.in('tMin')}) / Math.max(1, ${c.in('tMax')} - ${c.in('tMin')}))`;
    if (c.prop('mode') === 'gradient') {
      const g = gradState(c);
      return `(function (o) { ${P_('r')} = ${g}[o]; ${P_('g')} = ${g}[o + 1]; ${P_('b')} = ${g}[o + 2]; ${P_('a')} = ${P_('ca')} * ${g}[o + 3]; })(ctx.P.gi(${t}));`;
    }
    const sm = parseColor(String(c.prop('smoke') || '#2a2a2acc'));
    return [
      `(function () {`,
      `  var x = Math.max(0, Math.min(1, ${t})), g = x * x, k = ${c.in('intensity')} * g, q = ctx.P.tmp;`,
      `  ctx.P.blackbody(${P_('temp')}, q, 0);`,
      `  ${P_('r')} = ${sm.r.toFixed(4)} * (1 - g) + q[0] * k; ${P_('g')} = ${sm.g.toFixed(4)} * (1 - g) + q[1] * k; ${P_('b')} = ${sm.b.toFixed(4)} * (1 - g) + q[2] * k;`,
      `  ${P_('a')} = ${P_('ca')} * (${sm.a.toFixed(3)} + (1 - ${sm.a.toFixed(3)}) * Math.min(1, x * 3));`,
      `})();`,
    ].join('\n');
  },
});

const heatNode = action({
  type: 'ps.addHeat', category: 'ps.update', title: 'Add heat', ru: 'Нагрев', color: C.update,
  ruDesc: 'Прибавляет температуру в секунду (поджиг у источника, раскалённая лава).',
  inputs: [n('rate', 'K per second', 500)],
  code: (c) => `${P_('temp')} += ${c.in('rate')} * __dt;`,
});

const frameNode = action({
  type: 'ps.spriteFrame', category: 'ps.render', title: 'Sprite frame', ru: 'Кадр спрайта', color: C.render,
  ruDesc: 'Кадр спрайт-листа для режима анимации «attr».',
  inputs: [n('frame', 'Frame', 0)],
  code: (c) => `${P_('frame')} = ${c.in('frame')};`,
});

const killNode = action({
  type: 'ps.kill', category: 'ps.update', title: 'Kill particle', ru: 'Убить частицу', color: C.update,
  ruDesc: 'Частица умирает в этом кадре (сработает «При смерти»).',
  inputs: [],
  code: () => `${P_('dead')} = 1;`,
});

const subEmitNode = action({
  type: 'ps.subEmit', category: 'ps.update', title: 'Emit into emitter', ru: 'Суб-эмиттер', color: C.update,
  keywords: ['sub emitter', 'spawn', 'trigger'],
  ruDesc: 'Выпускает частицы другого эмиттера (по имени) в позиции этой частицы. Наследование скорости 0..1, вероятность 0..1.',
  props: [{ id: 'target', type: 'string', label: 'Emitter name', default: 'Sub', required: true }],
  inputs: [n('count', 'Count', 1), n('inherit', 'Inherit velocity', 0), n('chance', 'Chance', 1)],
  code: (c) =>
    `if (Math.random() < ${c.in('chance')}) ctx.W.subEmit(${c.lit(c.prop('target'))}, ${P_('px')}, ${P_('py')}, ${P_('pz')}, ${P_('vx')}, ${P_('vy')}, ${P_('vz')}, ${c.in('count')}, ${c.in('inherit')});`,
});

// ============================================================================= data (pure)

const posOut = (pfx: string): PinDef[] => ['x', 'y', 'z'].map((a) => ({ id: a, type: 'number', label: (pfx + ' ' + a.toUpperCase()).trim() }));

const particlePos = pure({
  type: 'ps.getPosition', category: 'ps.data', title: 'Particle position', ru: 'Позиция частицы', color: C.data,
  inputs: [], outputs: posOut(''),
  expr: () => ({ x: P_('px'), y: P_('py'), z: P_('pz') }),
});

const particleVel = pure({
  type: 'ps.getVelocity', category: 'ps.data', title: 'Particle velocity', ru: 'Скорость частицы', color: C.data,
  inputs: [], outputs: [...posOut('V'), { id: 'speed', type: 'number', label: 'Speed' }],
  expr: () => ({ x: P_('vx'), y: P_('vy'), z: P_('vz'), speed: `Math.sqrt(${P_('vx')} * ${P_('vx')} + ${P_('vy')} * ${P_('vy')} + ${P_('vz')} * ${P_('vz')})` }),
});

const particleAge = pure({
  type: 'ps.getAge', category: 'ps.data', title: 'Particle age', ru: 'Возраст частицы', color: C.data,
  inputs: [],
  outputs: [{ id: 'nage', type: 'number', label: 'Normalized age' }, { id: 'age', type: 'number', label: 'Age' }, { id: 'life', type: 'number', label: 'Lifetime' }],
  expr: () => ({ nage: NAGE, age: P_('age'), life: P_('life') }),
});

const particleThermo = pure({
  type: 'ps.getThermo', category: 'ps.data', title: 'Particle temperature', ru: 'Температура частицы', color: C.data,
  inputs: [],
  outputs: [{ id: 'temp', type: 'number', label: 'Temperature' }, { id: 'fuel', type: 'number', label: 'Fuel' }, { id: 'density', type: 'number', label: 'Density' }, { id: 'pressure', type: 'number', label: 'Pressure' }],
  expr: () => ({ temp: P_('temp'), fuel: P_('fuel'), density: P_('dens'), pressure: P_('press') }),
});

const particleAttr = pure({
  type: 'ps.getAttribute', category: 'ps.data', title: 'Particle attribute', ru: 'Атрибут частицы', color: C.data,
  props: [sel('attr', 'Attribute', [...ATTR_OPTIONS, 'seed', 'hits', 'dens', 'press', 'size0'], 'seed')],
  inputs: [], outputs: [{ id: 'value', type: 'number', label: 'Value' }],
  expr: (c) => ({ value: P_(String(c.prop('attr') || 'seed')) }),
});

const timeNode = pure({
  type: 'ps.time', category: 'ps.data', title: 'Time', ru: 'Время', color: C.data,
  inputs: [],
  outputs: [{ id: 'time', type: 'number', label: 'Emitter time' }, { id: 'dt', type: 'number', label: 'Delta time' }, { id: 'world', type: 'number', label: 'World time' }],
  expr: () => ({ time: 'ctx.E.time', dt: 'ctx.E.dt', world: 'ctx.W.time' }),
});

const emitterPosNode = pure({
  type: 'ps.emitterPosition', category: 'ps.data', title: 'Emitter position', ru: 'Позиция эмиттера', color: C.data,
  inputs: [], outputs: posOut(''),
  expr: () => ({ x: 'ctx.E.pos[0]', y: 'ctx.E.pos[1]', z: 'ctx.E.pos[2]' }),
});

const randomNode = pure({
  type: 'ps.random', category: 'ps.math', title: 'Random range', ru: 'Случайное число', color: C.data,
  inputs: [n('min', 'Min', 0), n('max', 'Max', 1)], outputs: [{ id: 'value', type: 'number', label: 'Value' }],
  expr: (c) => ({ value: rnd(c, 'min', 'max') }),
});

const curveNode = pure({
  type: 'ps.curve', category: 'ps.math', title: 'Curve', ru: 'Кривая', color: C.data,
  props: [sel('curve', 'Curve', CURVES, 'smoothstep'), { id: 'custom', type: 'string', label: 'Custom curve', default: '0:0, 0.5:1, 1:0' }],
  inputs: [n('t', 't', 0)], outputs: [{ id: 'value', type: 'number', label: 'Value' }],
  expr: (c) => ({ value: `${curveState(c)}[ctx.P.ci(${c.in('t')})]` }),
});

const lerpNode = pure({
  type: 'ps.lerp', category: 'ps.math', title: 'Lerp', ru: 'Интерполяция', color: C.data,
  inputs: [n('a', 'A', 0), n('b', 'B', 1), n('t', 't', 0.5)], outputs: [{ id: 'value', type: 'number', label: 'Value' }],
  expr: (c) => ({ value: `(${c.in('a')} + (${c.in('b')} - ${c.in('a')}) * ${c.in('t')})` }),
});

const remapNode = pure({
  type: 'ps.remap', category: 'ps.math', title: 'Remap', ru: 'Перевести диапазон', color: C.data,
  props: [{ id: 'clamp', type: 'boolean', label: 'Clamp', default: true }],
  inputs: [n('v', 'Value', 0), n('inMin', 'In min', 0), n('inMax', 'In max', 1), n('outMin', 'Out min', 0), n('outMax', 'Out max', 1)],
  outputs: [{ id: 'value', type: 'number', label: 'Value' }],
  expr: (c) => {
    const t = `((${c.in('v')} - ${c.in('inMin')}) / ((${c.in('inMax')} - ${c.in('inMin')}) || 1e-6))`;
    const tt = c.prop('clamp') ? `Math.max(0, Math.min(1, ${t}))` : t;
    return { value: `(${c.in('outMin')} + (${c.in('outMax')} - ${c.in('outMin')}) * ${tt})` };
  },
});

const FUNCS: Record<string, (x: string) => string> = {
  sin: (x) => `Math.sin(${x})`, cos: (x) => `Math.cos(${x})`, abs: (x) => `Math.abs(${x})`, sqrt: (x) => `Math.sqrt(Math.max(0, ${x}))`,
  floor: (x) => `Math.floor(${x})`, fract: (x) => `(${x} - Math.floor(${x}))`, exp: (x) => `Math.exp(${x})`, log: (x) => `Math.log(Math.max(1e-9, ${x}))`,
  negate: (x) => `(-(${x}))`, oneMinus: (x) => `(1 - (${x}))`, saturate: (x) => `Math.max(0, Math.min(1, ${x}))`, square: (x) => `((${x}) * (${x}))`,
};

const funcNode = pure({
  type: 'ps.func', category: 'ps.math', title: 'Function', ru: 'Функция', color: C.data,
  props: [sel('fn', 'Function', Object.keys(FUNCS), 'sin')],
  inputs: [n('x', 'X', 0)], outputs: [{ id: 'value', type: 'number', label: 'Value' }],
  expr: (c) => ({ value: (FUNCS[String(c.prop('fn'))] || FUNCS.sin)(c.in('x')) }),
});

const clampNode = pure({
  type: 'ps.clamp', category: 'ps.math', title: 'Clamp', ru: 'Ограничить', color: C.data,
  inputs: [n('v', 'Value', 0), n('min', 'Min', 0), n('max', 'Max', 1)], outputs: [{ id: 'value', type: 'number', label: 'Value' }],
  expr: (c) => ({ value: `Math.max(${c.in('min')}, Math.min(${c.in('max')}, ${c.in('v')}))` }),
});

const noise3Node = pure({
  type: 'ps.noise3', category: 'ps.math', title: 'Simplex noise', ru: 'Симплекс-шум', color: C.data,
  inputs: [n('x', 'X', 0), n('y', 'Y', 0), n('z', 'Z', 0), n('freq', 'Frequency', 1)], outputs: [{ id: 'value', type: 'number', label: 'Value' }],
  expr: (c) => ({ value: `ctx.P.simplex3(${c.in('x')} * ${c.in('freq')}, ${c.in('y')} * ${c.in('freq')}, ${c.in('z')} * ${c.in('freq')})` }),
});

const chanceNode = pure({
  type: 'ps.chance', category: 'ps.math', title: 'Chance', ru: 'Вероятность', color: C.data,
  inputs: [n('p', 'Probability', 0.5)], outputs: [{ id: 'value', type: 'boolean', label: 'Result' }],
  expr: (c) => ({ value: `(Math.random() < ${c.in('p')})` }),
});

export const PARTICLE_NODES: NodeDef[] = [
  onStart, onFrame, onSpawn, onUpdate, onDeath, onCollision,
  mainNode, rateNode, rateDistNode, burstNode, emitNowNode, shapeNode, transformNode, positionNode, collisionNode, sphereColNode, boundsNode, fillBoxNode, fillCylNode,
  sphFluidNode, sphFireNode,
  rendererNode, trailsNode, frameNode, waterNode, lightNode,
  lifetimeNode, sizeNode, colorNode, velocityNode, randVelNode, rotationNode, tempNode, fuelNode, offsetNode, setAttrNode, orbitalNode, splashNode,
  gravityNode, forceNode, dragNode, noiseNode, vortexNode, attractorNode, limitNode, sizeLifeNode, colorLifeNode, alphaLifeNode, colorSpeedNode, colorTempNode, heatNode, killNode, subEmitNode, waveNode, rippleNode, flickerNode, soundNode,
  particlePos, particleVel, particleAge, particleThermo, particleAttr, timeNode, emitterPosNode,
  randomNode, curveNode, lerpNode, remapNode, funcNode, clampNode, noise3Node, chanceNode,
];

/** English descriptions of the blocks (the editor shows them when it runs in English; docs/nodes.md uses them). */
const EN_DESC: Record<string, string> = {
  'ps.rate': 'How many particles are born per second. Can be called every frame to change the rate over time.',
  'ps.rateDistance': 'Particles per metre the emitter travels (rocket smoke, dust behind a runner). A still emitter emits nothing.',
  'ps.burst': 'A burst of particles at a moment of the cycle; can repeat (cycles, interval).',
  'ps.emitNow': 'Emits N particles from the emitter shape right now.',
  'ps.shape': 'Emission shape: point, sphere, hemisphere, cone (along +Y), circle, disc, edge, box. The start speed points along the shape direction.',
  'ps.transform': 'Emitter position and rotation (degrees). The cone points up (+Y) by default.',
  'ps.position': 'Moves the emitter (for example in "Every frame", by a sine of time).',
  'ps.collision': 'Ground plane: bounce, friction, lifetime lost per hit, kill on hit. Fires the "On particle collision" event.',
  'ps.sphereCollider': 'Adds a sphere the particles collide with (bounce settings come from "Collision").',
  'ps.bounds': 'A box the particles cannot leave (walls reflect with damping and friction) — a container for SPH fluid.',
  'ps.fillBox': 'Creates particles on a lattice inside a box (initial fluid volume, dam break). For SPH use the solver spacing.',
  'ps.fillCylinder': 'Particles on a lattice inside a vertical cylinder ("Shell" > 0 — only the surface and the top: fewer particles, smoother). With the "sphere" or "surface" render mode and no forces it becomes a static prop: candle wax, torch handle, basket.',
  'ps.renderer': 'Mode (billboard, stretched, horizontal, vertical, sphere; fluid — screen-space fluid surface; surface — smooth opaque surface of the fluid colour lit by the point light: wax, clay), blending, texture and sprite-sheet animation.',
  'ps.trails': 'Ribbons behind the particles: number of points, width at the head and the tail, tail alpha.',
  'ps.spriteFrame': 'Sprite-sheet frame for the "attr" sheet animation mode.',
  'ps.waterSurface': 'A water plane at "Base Y": reflections, Fresnel, highlight, light chop. Rings on it come from the "Ripple on water" block — thousands of them (a height map in the "Ripple area" square around the origin).',
  'ps.pointLight': 'A warm flickering point light of a flame: lights particles in the "sphere" and "surface" modes (wax, handle, basket). One per scene.',
  'ps.setLifetime': 'Random lifetime between min and max (seconds).',
  'ps.setSize': 'Start size (m), random between min and max. "Size over lifetime" multiplies this value.',
  'ps.setColor': 'Start colour (#rrggbb or #rrggbbaa). With a second colour — random between them. Intensity > 1 gives HDR glow for bloom.',
  'ps.setVelocity': 'Sets or adds velocity (m/s).',
  'ps.randomVelocity': 'Velocity in a random direction (sphere, with an upward bias 0..1).',
  'ps.setRotation': 'Start angle (degrees) and angular velocity (deg/s), random in the ranges.',
  'ps.setTemperature': 'Particle temperature in kelvins (for SPH fire and colour by temperature).',
  'ps.setFuel': 'How much fuel the particle carries: burning above the ignition point it releases heat.',
  'ps.setPosition': 'Offsets or sets the particle position.',
  'ps.setAttribute': 'Any particle attribute: set / add / multiply / min / max. c1, c2 are free custom values.',
  'ps.orbitalVelocity': 'Tangential velocity around the Y axis through the centre (a galactic disc, as in Galaxy Engine). "kepler": v = √(GM/r), "constant": v = GM, "rigid": v = GM·r.',
  'ps.splashVelocity': 'Splash crown: the radial velocity follows the current particle direction (the "circle" shape), the vertical one is a random share of "Up speed" modulated by cos(N·θ) — N lobes of the crown. Lower on the wall means slower, so the burst lines up into a continuous sheet.',
  'ps.gravity': 'Downward acceleration g × modifier (Gravity Modifier). A negative modifier pulls up.',
  'ps.force': 'Constant acceleration (m/s²), e.g. wind or lift.',
  'ps.drag': 'Damps the velocity: v *= 1 − k·dt.',
  'ps.noise': 'Divergence-free curl noise (the Noise module): strength, frequency, scroll speed. The "velocity" mode moves particles directly.',
  'ps.vortex': 'Swirl around a vertical axis (tornado, galaxy) plus a pull toward the axis.',
  'ps.attractor': 'Pull toward a point (negative strength repels). Falloff: none, linear, 1/r² (as in Galaxy Engine). The kill radius removes particles near the centre.',
  'ps.limitVelocity': 'Damps the velocity above a limit (Dampen 0..1).',
  'ps.sizeOverLife': 'size = start size × lerp(from, to, curve(age)). "custom" curve: "0:0, 0.2:1, 1:0".',
  'ps.colorOverLife': 'Gradient of "position:colour" pairs separated by commas; alpha via #rrggbbaa; "*4" after a colour is HDR brightness. Multiplied by the start colour.',
  'ps.alphaOverLife': 'Alpha over lifetime: share of the life to fade in and to fade out.',
  'ps.colorBySpeed': 'Gradient by particle speed (foam on fast water, white-hot sparks).',
  'ps.colorByTemperature': 'Fire → smoke: "blackbody" — black-body colour of the temperature (K) × intensity, mixed with the smoke colour by heat; "gradient" — your gradient over the normalised temperature.',
  'ps.addHeat': 'Adds temperature per second (ignition near a source, glowing lava).',
  'ps.kill': 'The particle dies this frame ("On particle death" fires).',
  'ps.subEmit': 'Emits particles of another emitter (by name) at this particle position. Inherit velocity 0..1, chance 0..1.',
  'ps.ringWave': 'Moves the particle vertically: a damped circular wave from the centre, starting at "Start" of every "Period" (emitter time). For a particle water surface under a drop.',
  'ps.ripple': 'Starts a ring wave on the "Water surface" at the particle position (usually in "On particle collision"). Chance 0..1 — so that not every particle makes one.',
  'ps.flicker': 'Living light flicker: alpha and size oscillate with noise over time (each particle has its own phase). For glows around fire.',
  'ps.getPosition': 'Position of the current particle.',
  'ps.getVelocity': 'Velocity and speed of the current particle.',
  'ps.getAge': 'Normalised age (0..1), age and lifetime of the current particle.',
  'ps.getThermo': 'Temperature, fuel, SPH density and pressure of the current particle.',
  'ps.getAttribute': 'Any attribute of the current particle.',
  'ps.time': 'Emitter time, time step and scene time.',
  'ps.emitterPosition': 'Current position of the emitter.',
  'ps.random': 'A fresh random number between min and max every time it is evaluated.',
  'ps.curve': 'Evaluates a curve at t (0..1).',
  'ps.lerp': 'Linear interpolation a + (b − a)·t.',
  'ps.remap': 'Maps a value from one range to another (optionally clamped).',
  'ps.func': 'A math function of x: sin, cos, abs, sqrt, floor, fract, exp, log, negate, 1 − x, saturate, square.',
  'ps.clamp': 'Limits a value to [min, max].',
  'ps.noise3': '3D simplex noise (−1..1).',
  'ps.chance': 'True with the given probability.',
};
for (const d of PARTICLE_NODES) if (!d.description && EN_DESC[d.type]) d.description = EN_DESC[d.type];

/** Built-in blueprintsjs blocks that make sense inside a particle graph. */
export const KEEP_BUILTINS = new Set([
  'flow.branch', 'flow.sequence', 'flow.doOnce', 'flow.switch',
  'data.string', 'data.number', 'data.boolean', 'var.get', 'var.set',
  'math.op', 'logic.compare', 'logic.and', 'logic.or', 'logic.not',
  'convert.number', 'convert.string', 'string.concat', 'debug.log', 'code.js', 'code.expression',
]);

Object.assign(RU, {
  'cat.ps.events': 'Частицы: события',
  'cat.ps.emitter': 'Эмиттер',
  'cat.ps.spawn': 'Инициализация',
  'cat.ps.update': 'Обновление',
  'cat.ps.render': 'Рендер',
  'cat.ps.sph': 'SPH',
  'cat.ps.data': 'Атрибуты',
  'cat.ps.math': 'Функции',
});

/** Pin / setting labels. */
export const LABELS_RU: Record<string, string> = {
  'Max particles': 'Макс. частиц', Duration: 'Длительность', Looping: 'Цикл', Prewarm: 'Предпрогрев', 'Start delay': 'Задержка старта',
  'Per second': 'В секунду', 'Per meter': 'На метр', Time: 'Время', Count: 'Количество', Cycles: 'Циклы', Interval: 'Интервал',
  Shape: 'Форма', 'Emit from': 'Излучать из', Radius: 'Радиус', Angle: 'Угол', Arc: 'Дуга', 'Box X': 'Box X', 'Box Y': 'Box Y', 'Box Z': 'Box Z',
  'Speed min': 'Скорость мин', 'Speed max': 'Скорость макс', 'Random direction': 'Случайность направления',
  'Rotate X': 'Поворот X', 'Rotate Y': 'Поворот Y', 'Rotate Z': 'Поворот Z',
  Mode: 'Режим', Blend: 'Смешивание', Texture: 'Текстура', 'Sheet animation': 'Анимация листа', 'Sort by depth': 'Сортировка по глубине', 'Fluid colour': 'Цвет жидкости',
  'Tiles X': 'Тайлов X', 'Tiles Y': 'Тайлов Y', Frame: 'Кадр', 'Length scale': 'Растяжение', 'Speed scale': 'Растяжение от скорости', 'Size scale': 'Масштаб размера',
  Intensity: 'Яркость', 'Draw order': 'Порядок отрисовки',
  'Hide particles': 'Скрыть частицы', Points: 'Точек', 'Min vertex distance': 'Мин. шаг точки', Width: 'Ширина', 'Tail width': 'Ширина хвоста', 'Tail alpha': 'Альфа хвоста',
  'Ground plane': 'Плоскость земли', 'Kill on hit': 'Гибель при ударе', 'Ground Y': 'Высота земли', Bounce: 'Отскок', Friction: 'Трение', 'Lifetime loss': 'Потеря жизни', 'Radius scale': 'Масштаб радиуса',
  'Min X': 'Мин X', 'Min Y': 'Мин Y', 'Min Z': 'Мин Z', 'Max X': 'Макс X', 'Max Y': 'Макс Y', 'Max Z': 'Макс Z', Damping: 'Затухание', Spacing: 'Шаг', Jitter: 'Разброс',
  'Smoothing radius': 'Радиус сглаживания h', Stiffness: 'Жёсткость k', Viscosity: 'Вязкость', Gravity: 'Гравитация', Cohesion: 'Когезия', XSPH: 'XSPH', Substeps: 'Подшаги',
  'Rest density scale': 'Масштаб плотности покоя', 'Ambient temp': 'Темп. среды', Buoyancy: 'Плавучесть', Cooling: 'Остывание', 'Radiative cooling': 'Излучение (T⁴)',
  'Max temp': 'Макс. темп.', 'Heat diffusion': 'Теплопроводность', Vorticity: 'Завихрённость', Expansion: 'Расширение', 'Ignition temp': 'Темп. воспламенения',
  'Burn rate': 'Скорость горения', Entrainment: 'Подмес воздуха (края)', 'Heat release': 'Теплота сгорания', 'Air drag': 'Сопротивление воздуха',
  Min: 'Мин', Max: 'Макс', Colour: 'Цвет', 'Colour 2': 'Цвет 2', Alpha: 'Альфа', 'Upward bias': 'Уклон вверх', 'Angle min': 'Угол мин', 'Angle max': 'Угол макс',
  'Spin min': 'Вращение мин', 'Spin max': 'Вращение макс', Attribute: 'Атрибут', Operation: 'Операция', Value: 'Значение',
  g: 'g', Modifier: 'Множитель', Drag: 'Сопротивление', Strength: 'Сила', Frequency: 'Частота', 'Scroll speed': 'Прокрутка',
  'Center X': 'Центр X', 'Center Z': 'Центр Z', Pull: 'Притяжение к оси', Falloff: 'Спад', 'Kill radius': 'Радиус гибели',
  'Max speed': 'Макс. скорость', Dampen: 'Гашение', Curve: 'Кривая', 'Custom curve': 'Своя кривая', From: 'От', To: 'До',
  Gradient: 'Градиент', 'Multiply by start colour': 'Умножать на нач. цвет', 'Fade in': 'Появление', 'Fade out': 'Угасание',
  'Min speed': 'Мин. скорость', 'Smoke colour': 'Цвет дыма', 'Glow from': 'Свечение от (K)', 'Glow full': 'Полное свечение (K)', 'K per second': 'K в секунду',
  'Emitter name': 'Имя эмиттера', 'Inherit velocity': 'Наследовать скорость', Chance: 'Вероятность',
  Speed: 'Скорость', 'Normalized age': 'Норм. возраст', Age: 'Возраст', Lifetime: 'Время жизни', Temperature: 'Температура', Fuel: 'Топливо', Density: 'Плотность', Pressure: 'Давление',
  'Emitter time': 'Время эмиттера', 'Delta time': 'Шаг dt', 'World time': 'Время сцены', 'In min': 'Вход мин', 'In max': 'Вход макс', 'Out min': 'Выход мин', 'Out max': 'Выход макс',
  Channel: 'Канал', 'Mass, kg': 'Масса, кг', 'Size, m': 'Размер, м', Liquid: 'Жидкость', Restitution: 'Упругость',
  GM: 'GM', 'Deep colour': 'Цвет глубины', Chop: 'Рябь', 'Ripple area': 'Область волн, м', 'Alpha amount': 'Сила по альфе', Shell: 'Оболочка', Range: 'Радиус света', Flicker: 'Мерцание', 'Size amount': 'Сила по размеру', 'Radial speed': 'Радиальная скорость', 'Up speed': 'Вверх', 'Sheet spread': 'Растяжка листа', Lobes: 'Зубцов', 'Lobe amplitude': 'Сила зубцов', 'Base Y': 'Уровень Y', Amplitude: 'Амплитуда', Wavelength: 'Длина волны', Decay: 'Затухание', Start: 'Старт', Period: 'Период', Clamp: 'Ограничить', Function: 'Функция', Probability: 'Вероятность', Result: 'Результат', 'V X': 'V X', 'V Y': 'V Y', 'V Z': 'V Z', 'K per s': 'K/с',
};
