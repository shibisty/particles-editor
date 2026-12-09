# Documentation

A particle system editor: the behaviour of every emitter is a [blueprintsjs](https://www.npmjs.com/package/blueprintsjs)
graph compiled to JavaScript and run for every particle. The simulation runs on the CPU (SPH included), rendering is
WebGL2. The editor UI is in Russian; the docs give the Russian labels where you need to find something on screen.

![Editor](images/ui-editor.jpg)

## Contents

| | |
|---|---|
| [Getting started](getting-started.md) | Install, run, your first emitter in five minutes. |
| [Interface](interface.md) | Panels, camera, graph, palette, JavaScript tab, saving. |
| [How it works](concepts.md) | Emitters, events, the frame step, particle attributes, what a graph compiles to. |
| [Block reference](nodes.md) | Every block with its inputs, settings and defaults (generated from the code). |
| [Rendering](rendering.md) | Render modes, blending, sprite sheets, trails, bloom, fluid, smooth surfaces, water, light. |
| [SPH](sph.md) | Fluid and hot gas: equations, parameters, tuning, performance. |
| [Presets](presets.md) | 15 ready-made scenes: what each shows and how it is built. |
| [Recipes](recipes.md) | Common effects: sub-emitters, splashes, ripples, flicker, moving along a path… |
| [Sound](sound.md) | Particle impacts sent to a sound module from the sound editor. |
| [Project format](project-format.md) | Project and emitter JSON. |
| [Extending](extending.md) | Your own blocks, textures and presets; regenerating the reference. |
