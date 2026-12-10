# Extending

## Code layout

```
src/
├── main.ts                 UI: panels, emitter list, graph editor, frame loop, sound
├── presets.ts              presets and the graph builder (graph(), emitter(), prop(), halo())
├── sim/
│   ├── ParticleSet.ts      particle attributes (structure of arrays)
│   ├── Emitter.ts          emission, shapes, integration, collisions, trails
│   ├── SPH.ts              SPH solvers
│   ├── World.ts            scene: graph compilation, sub-emitters, water, light, sound
│   ├── lib.ts              gradients, curves, black body, colours (ctx.P)
│   └── noise.ts            simplex and curl noise
├── render/
│   ├── Renderer.ts         WebGL2: particles, trails, fluid, surfaces, water, bloom
│   ├── textures.ts         loading and procedural textures
│   └── camera.ts           orbit camera
└── ui/styles.css
scripts/gen-nodes.mjs       generator of docs/nodes.md
```

The blocks themselves are the `@blueprintsjs/particles` package in the blueprintsjs monorepo
(`npm/blueprintsjs/packages/particles`):

```
src/
├── nodes.ts                all particle blocks (English titles, descriptions, pins)
├── plugin.ts               the `particles` graph type, createParticleRegistry, compileParticles
├── categories.ts           palette sections and their colours
├── textures.ts             texture list of the Renderer block
├── color.ts                parseColor (colours baked at compile time)
├── editor/index.ts         particlesEditor(): the JavaScript tab, variables
└── locales/ru.ts           Russian titles, descriptions and labels
test/particles.test.ts      every block compiles; registry, editor, locale checks
```

The app gets everything from it: `createParticleRegistry()` (scripting plus particles), `particlesEditor()` for the
graph editor, the `ru` dictionary, `compileParticles()` in `World.ts` and `TEXTURES` in `render/textures.ts`.

## Your own block

A block is a script node of `@blueprintsjs/dom` (`defineNode`) plus a `compile` function that returns JS code. A block
for everyone goes into the package; one for this app only can be passed to the registry.

**In the package** (`packages/particles/src/nodes.ts`), use the helpers `action` (a block with exec in and out) and
`pure` (a pure block):

```ts
const bounceUp = action({
  type: 'ps.bounceUp',               // stable id: stored in saved projects
  category: 'ps.update',             // palette section
  title: 'Bounce up', color: C.update,
  description: 'Throws the particle up when it is below the level.',
  inputs: [n('level', 'Level', 0), n('speed', 'Speed', 2)],
  code: (c) => `if (__S.py[__i] < ${c.in('level')}) __S.vy[__i] = ${c.in('speed')};`,
});
```

Then:

1. add the block to the `PARTICLE_NODES` array (at the end of `nodes.ts`);
2. add the Russian texts to `locales/ru.ts`: `'node.ps.bounceUp': 'Подбросить'`, `'desc.ps.bounceUp': '…'` and new pin
   labels `'label.Level': 'Уровень'` (the test fails when one is missing);
3. `npm test` in the monorepo, then `npm run docs:nodes` here — the block appears in the reference.

**In the app only**, pass the block to the registry in `main.ts`. It must belong to the particle graph type:

```ts
import { defineNode } from '@blueprintsjs/dom';
import { PARTICLES, createParticleRegistry } from '@blueprintsjs/particles';

const bounceUp = defineNode({
  type: 'app.bounceUp', category: 'ps.update', graph: PARTICLES, title: 'Bounce up',
  ports: { inputs: [{ id: 'exec', type: 'exec' }, { id: 'level', type: 'number', label: 'Level', default: 0 }],
           outputs: [{ id: 'then', type: 'exec' }] },
  compile: (c) => `if (__S.py[__i] < ${c.in('level')}) __S.vy[__i] = 2;\n${c.next('then')}`,
});
const registry = createParticleRegistry([bounceUp]);
```

Russian texts for it go into a dictionary placed before the others: `createText({ 'node.app.bounceUp': 'Подбросить' },
particlesRu, domRu, editorRu)`.

Rules for the code `compile` returns:

- inside particle events `__S` (attribute arrays), `__i` (index) and `__dt` (step) are available; the emitter is
  `ctx.E`, the scene `ctx.W`, helpers `ctx.P`;
- input values only through `c.in('pin')`, strings and settings through `c.lit(...)`;
- the code must be ES5 (no `let`, arrow functions or template strings **in the output**; the TypeScript around it can
  use anything);
- anything expensive (parsing a gradient, building a table) — once via `c.state('name', 'expression')`, not per particle;
- add forces to `__S.ax/ay/az` — they apply in the integration step; write colour to `r g b a` and size to `size`.

A new emitter or scene method goes into `Emitter.ts` / `World.ts`, and the block just calls it:
`` code: (c) => `ctx.E.myMethod(${c.in('x')});` ``.

## Your own texture

1. Put a PNG into `public/textures/` (alpha is the sprite shape; for RGB textures without alpha, take alpha from
   brightness).
2. Add a line to `TEXTURES` in `packages/particles/src/textures.ts`, and its Russian label to `locales/ru.ts`:

   ```ts
   { id: 'embers', label: 'Embers (4×4)', file: 'embers.png', cols: 4, rows: 4 },
   // ru.ts: 'label.Embers (4×4)': 'Угольки (4×4)',
   ```

The texture appears in the Renderer block list. The tile count is filled in automatically.

## Your own preset

In `presets.ts` an emitter is described as chains of blocks — `graph()` places and wires the blocks itself:

```ts
const sparks = emitter('Искры', {
  chains: [
    { on: 'ps.onStart', steps: [
      ['ps.main', { max: 500 }],
      ['ps.shape', { shape: 'cone', angle: 30, speedMin: 2, speedMax: 4 }],
      ['ps.rate', { rate: 60 }],
      ['ps.renderer', { mode: 'stretched', blend: 'additive', texture: 'glow', intensity: 3 }],
    ] },
    { on: 'ps.onSpawn', steps: [['ps.setLifetime', { min: 0.5, max: 1 }], ['ps.setColor', { color: '#ffc060', intensity: 3 }]] },
    { on: 'ps.onUpdate', steps: [['ps.gravity', {}], ['ps.colorOverLife', { gradient: '0:#ffffff, 1:#ff200000' }]] },
  ],
  // pure blocks and data wires: extra: [[type, props, id]], links: [[from, pin, to, pin]]
  // hand placement: place: { id: [anchorId, dx, dy] }
});
```

Values in `props` are both settings and input values (by pin id). Build the project with `project(name, emitters,
scene)` and add it to the `PRESETS` array (`id` is used in the `#preset=…` link).

## Block reference

`docs/nodes.md` is generated from the block definitions:

```sh
npm run docs:nodes
```

`scripts/gen-nodes.mjs` bundles `@blueprintsjs/particles` and its Russian dictionary with esbuild (it comes with Vite).
It uses the monorepo source when it is there. It writes titles, descriptions, inputs with defaults, settings and
outputs.
