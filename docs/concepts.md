# How it works

## Scene, emitters, graphs

A **project** is a scene (background, bloom, camera…) and a list of **emitters**. Every emitter has its own particle
buffer and its own **graph** (a blueprintsjs blueprint). The graph draws nothing by itself: it defines how the emitter
is set up and what happens to each particle. Any change to a graph recompiles and restarts the whole scene (about
0.25 s after the edit).

```
Project
├── Scene: background, ground, bloom, exposure, ambient temperature, time scale, camera
└── Emitters
    ├── "Flame"   → graph → JS function → event handlers + settings
    ├── "Sparks"  → …
    └── "Smoke"   → …
```

Emitters can talk to each other by name: the "Emit into emitter" block queues particles of another emitter at the
position of the current particle (that is how rain makes ripples and splashes, and the flamethrower makes smoke).

## Events

| Event | When | Typical use |
|---|---|---|
| **On emitter start** | Once at (re)start | Configure modules: Main, Shape, Rate, Burst, Renderer, Trails, Collision, Bounds, SPH solvers, Water surface, Point light. Particles can be created right away: Fill box, Fill cylinder. |
| **Every frame** | Once per frame, before emission | Move the emitter, change the rate. Outputs: time and step. |
| **On particle spawn** | For every new particle | Lifetime, size, colour, velocity, temperature, fuel… |
| **Particle update** | For every live particle, every frame | Forces, noise, colour and size over lifetime, conditions. |
| **On particle death** | When a particle dies | Sub-emitters (a burst at the end of life, smoke after a flame). |
| **On particle collision** | Hitting the ground, a sphere or a bounds wall | Splashes, water ripples, impact sound. |

The order of blocks in a chain is the order of execution. One event can have several chains.

## The frame step

The simulation advances in fixed steps of 1/60 s (smaller in slow motion), up to four steps per rendered frame.
One emitter step:

1. emitter time += dt; **Every frame**;
2. **emission**: rate over time, rate over distance (along the emitter path since the last frame), bursts by cycle
   time, the sub-emitter queue. For each new particle: defaults → point and direction from the shape → shape speed →
   **On particle spawn**; with continuous emission the particle is also moved by a random fraction of the step so the
   stream does not come in clumps;
3. for each particle: age += dt, acceleration is reset; if the lifetime is over — death, otherwise **Particle update**;
   killed particles get **On particle death**; dead ones are removed;
4. **physics** (with substeps if there is SPH): SPH computes density, pressure and forces →
   `velocity += (acceleration + SPH) · h`, `position += velocity · h`, rotation += angular velocity · h → collisions
   (ground, spheres, bounds) → **On particle collision**;
5. deaths from collisions; trail points are recorded.

Graph forces (gravity, force, noise, vortex, attractor) **add to the acceleration** and act in step 4. "Drag",
"Limit velocity" and "Set velocity" change the velocity immediately.

## Particle attributes

Particles are stored as a set of `Float32Array`s — one per attribute (structure of arrays). Read them with the
"Particle position / velocity / age / temperature" and "Particle attribute" blocks, write them with "Set attribute" and
the specialised blocks.

| Attribute | Meaning | Default at spawn |
|---|---|---|
| `px py pz` | Position, m | from the shape |
| `vx vy vz` | Velocity, m/s | shape direction × shape speed |
| `ax ay az` | Acceleration of this step (sum of graph forces) | 0 |
| `age`, `life` | Age and lifetime, s | 0, 2 |
| `size`, `size0` | Current and start size, m | 0.1 |
| `r g b a` | Current colour (linear, may exceed 1 — HDR for bloom) | 1 |
| `cr cg cb ca` | Start colour ("Colour over lifetime" and "Flicker" multiply it) | 1 |
| `rot`, `rotv` | Angle (rad) and angular velocity (rad/s) | 0 |
| `temp`, `fuel` | Temperature (K) and fuel | ambient temperature, 0 |
| `dens`, `press` | SPH density and pressure (read-only) | — |
| `mass` | Mass | 1 |
| `frame` | Sprite-sheet frame for the `attr` animation mode (−1 — automatic) | −1 |
| `seed` | Constant random number 0…1 | random |
| `c1`, `c2` | Free custom values | 0 |
| `hits` | Collision count | 0 |
| `vimp` | Speed into the surface at the last hit, m/s (for sound) | 0 |
| `dead` | 1 — dies this frame | 0 |

The normalised age `age / life` (0…1) is the input of all "… over lifetime" blocks.

## What a graph compiles to

A graph is compiled by `compileParticles` (`@blueprintsjs/particles`, built on the `@blueprintsjs/dom` compiler) into plain JS and run with a `ctx` object:

```js
function (root, ctx) {
  // ctx.E — the emitter, ctx.W — the scene, ctx.P — helpers
  ctx.E.on("spawn", function (__S, __i, __dt) {
    __S.life[__i] = (1.4 + Math.random() * (1.8 - 1.4));      // "Set lifetime"
  });
  ctx.E.on("update", function (__S, __i, __dt) {
    __S.ay[__i] -= 9.81 * 1;                                   // "Gravity"
    if ((__S.vy[__i] < 0.35) && (Math.random() < 0.04)) {      // "Branch" + "Compare" + "Chance"
      ctx.W.subEmit("Брызги", __S.px[__i], __S.py[__i], __S.pz[__i], __S.vx[__i], __S.vy[__i], __S.vz[__i], 1, 1);
      __S.dead[__i] = 1;                                       // "Kill particle"
    }
  });
  // "On emitter start" runs immediately:
  ctx.E.setMain(3000, 3, true, false, 0);
  ctx.E.setRate(0);
}
```

`__S` is the attribute arrays, `__i` the particle index, `__dt` the step. Pure blocks (no white pins) become
expressions right where they are used. Gradients and curves are parsed once into look-up tables (256 entries). See the
code in the **JavaScript** tab under the graph.

### What is available to code

Useful in the "JavaScript" and "Expression" blocks and when [writing your own blocks](extending.md).

**`ctx.E` — the emitter**

| Method | |
|---|---|
| `on(kind, fn)` | `'spawn' | 'update' | 'death' | 'collision'` → `fn(__S, __i, __dt)`; `'frame'` → `fn(time, dt)`. |
| `setMain(max, duration, looping, prewarm, delay)` | The Main module. |
| `setRate(n)`, `setRateDistance(n)`, `addBurst(time, count, cycles, interval)`, `burst(n)` | Emission. |
| `setShape({...})`, `setPosition(x, y, z)`, `setRotation(rx, ry, rz)` | Shape and transform. |
| `setRenderer({...})`, `setTrails({...})` | Renderer and trails. |
| `setCollision({...})`, `addSphereCollider(x, y, z, r)`, `setBounds({...})` | Collisions. |
| `setSPH({...})` | SPH solver ([parameters](sph.md)). |
| `spawnAt(x, y, z, vx, vy, vz)`, `fillBox(...)`, `fillCylinder(...)`, `request(...)` | Creating particles. |
| `time`, `dt`, `pos`, `S` | Emitter time, step, position, particle buffer. |

**`ctx.W` — the scene**: `subEmit(name, x, y, z, vx, vy, vz, count, inherit)`, `setWater({...})`,
`addRipple(x, z, amp)`, `setLight(x, y, z, color, intensity, range, flicker)`,
`soundImpact(channel, x, y, z, speed, mass, size, liquid, restitution)`, `time`.

**`ctx.P` — helpers**: `gradient(spec)` / `gi(t)`, `curve(kind, custom)` / `ci(t)`, `blackbody(K, out, offset)`,
`parseColor(str)`, `simplex3(x, y, z)`, `curl3(x, y, z, out)`, `rand(min, max)`, `tmp` (a scratch `Float32Array(4)`).

## Errors

- **Compile error** (incompatible wires, an empty required input) — the emitter does not start; the problems are listed
  both in the graph editor and in the left panel.
- **Runtime error** (e.g. an exception in a "JavaScript" block) — the emitter stops and the error text appears at the
  bottom of the 3D view. Any graph edit starts it again.
