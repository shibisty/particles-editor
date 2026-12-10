# Particle System Editor

![SPH explosion, splash crown, candle, rain on water](docs/images/hero.jpg)

A browser VFX editor. The behaviour of every emitter is a **[blueprintsjs](https://www.npmjs.com/org/blueprintsjs)
graph** compiled to plain JavaScript and run for every particle. It has Unity Shuriken-style modules, **SPH** for fluids
and hot gas (fire and explosions — SPH that "rises"), screen-space fluid rendering, water with thousands of ripples,
smooth surfaces made of particles, a point light and impact sound. The editor UI is in Russian.

![Editor](docs/images/ui-editor.jpg)

## Features

- **A graph instead of an inspector.** Events "On emitter start", "Every frame", "On spawn", "Update", "On death",
  "On collision" and 72 blocks: shapes, emission, bursts, forces, curl noise, vortices, attractors, colour and size over
  lifetime, gradients, curves, conditions, sub-emitters. Plus the built-in blueprintsjs blocks: branches, variables,
  math, JS expressions. The graph can be read as code in the **JavaScript** tab.
- **SPH fluid**: Tait pressure (γ = 1), viscosity, cohesion, XSPH, containers and colliders.
- **SPH fire and explosions**: temperature and fuel per particle, thermal expansion, buoyancy, combustion, cooling into
  smoke, air entrainment at the edges, vorticity confinement.
- **WebGL2 rendering**: HDR + bloom, billboard / stretched / horizontal / vertical, sprite sheets, trails, spheres,
  screen-space fluid surface, smooth opaque surfaces from particles, a water surface with ripples, a flickering point
  light.
- **Sound**: particle impacts go to a sound module from the sound editor.
- **15 presets**, projects saved as JSON and in the browser.

## Gallery

| | | |
|---|---|---|
| ![](docs/images/preset-sph-explosion.jpg)<br>**SPH: explosion** — fireball, mushroom, debris, shock wave | ![](docs/images/preset-drop-splash.jpg)<br>**Drop** — splash crown, droplets breaking off, ripples | ![](docs/images/preset-candle.jpg)<br>**Candle** — drop-shaped flame, glow, dripping wax |
| ![](docs/images/preset-sph-dam.jpg)<br>**SPH: dam break** — fluid in a container, collider | ![](docs/images/preset-rain-water.jpg)<br>**Rain on water** — hundreds of drops, thousands of rings | ![](docs/images/preset-torch.jpg)<br>**Torch** — flame, sparks, smoke, light |
| ![](docs/images/preset-sph-fire.jpg)<br>**SPH: fire** — burning and cooling into smoke | ![](docs/images/preset-sparks.jpg)<br>**Sparks** — trails and bounces | ![](docs/images/preset-flamethrower.jpg)<br>**Flamethrower** — smoke sub-emitter |
| ![](docs/images/preset-campfire.jpg)<br>**Campfire** — sprite sheet, embers, smoke | ![](docs/images/preset-waterfall.jpg)<br>**Waterfall** — trail ribbons, splashes | ![](docs/images/preset-rain.jpg)<br>**Rain** — collisions → rings |
| ![](docs/images/preset-rocket.jpg)<br>**Rocket** — rate over distance | ![](docs/images/preset-sph-fountain.jpg)<br>**SPH: fountain** — a jet into a pool | ![](docs/images/preset-galaxy.jpg)<br>**Galaxy** — Keplerian orbits |

<table><tr>
<td width="50%"><img src="docs/images/ui-graph.jpg" alt="Graph"><br>The crown graph: a particle near the top of a lobe breaks off into a droplet with 4 % chance.</td>
<td width="50%"><img src="docs/images/ui-code.jpg" alt="Code"><br>The same graph compiled to JavaScript.</td>
</tr></table>

## Quick start

```sh
npm install      # @blueprintsjs/core, dom, editor from npm; @blueprintsjs/particles from the monorepo
npm run dev      # http://localhost:5180
npm run build    # static build in dist/
```

Needs a browser with WebGL2. Open a preset by link: `http://localhost:5180/#preset=sph-explosion`.

> The particle blocks live in the blueprintsjs monorepo as the `@blueprintsjs/particles` package. Until it is published,
> it is linked by a relative path (`file:../../../npm/blueprintsjs/packages/particles`), and `vite.config.ts` and
> `tsconfig.json` use its TypeScript source from there, so it does not need to be built. If you move the project or the
> monorepo, fix the paths in those three files. Once the package is on npm, change the dependency to `^1.0.0` and remove the
> aliases.

## Documentation

| | |
|---|---|
| [Getting started](docs/getting-started.md) | Install, your first emitter in five minutes, Russian UI labels. |
| [Interface](docs/interface.md) | Panels, camera, graph, palette, code, saving. |
| [How it works](docs/concepts.md) | Events, the frame step, particle attributes, what a graph compiles to. |
| [Block reference](docs/nodes.md) | All 72 blocks (generated: `npm run docs:nodes`). |
| [Rendering](docs/rendering.md) | Modes, blending, sprite sheets, trails, bloom, fluid, surfaces, water, light. |
| [SPH](docs/sph.md) | Equations, parameters, tuning, performance. |
| [Presets](docs/presets.md) | What each scene shows and how it is built. |
| [Recipes](docs/recipes.md) | Sub-emitters, splashes, ripples, paths, flicker, dripping, hot gas. |
| [Sound](docs/sound.md) | Connecting a sound module, the "Impact sound" block. |
| [Project format](docs/project-format.md) | Scene and emitter JSON. |
| [Extending](docs/extending.md) | Your own blocks, textures, presets. |

## Credits

- **blueprintsjs** — the graph model (`@blueprintsjs/core`), the editor (`@blueprintsjs/editor`), the compiler
  (`@blueprintsjs/dom`) and the particle blocks (`@blueprintsjs/particles`).
- **particles-training** (the Unity course "Visual Effects with Particles") — modules and effect breakdowns; the
  textures in `public/textures` are converted from its Unity Particle Pack (RGB sheets got alpha from brightness).
- **Galaxy Engine** — PCISPH, materials with temperature, the neighbour hash grid, boundary conditions, cohesion.
- **Splash** — the Tait equation with γ = 1, screen-space fluid rendering.
- [CS184 Fire Simulation](https://cs184-firesim.github.io/final-report/) — temperature buoyancy, vorticity confinement.
- [SPH explosion model (MIT 864.14)](https://fab.cba.mit.edu/classes/864.14/students/Skuhersky_Michael/explosion/index.html).
