# Sound

Particle impacts can make sound. The sound itself is synthesised by a separate **sound editor** (`../sound-editor`):
its graph is exported with the «JS-модуль» (JS module) button into a `*.sound.js` file. A physical surface model (material, wetness,
puddles, ice, snow) receives every impact and decides how it sounds.

## Connecting

1. In the sound editor, build a graph with a **Particle impacts** node («Удары частиц»; the example «Удары частиц о
   поверхность» — particle impacts on a surface — fits) and export the **JS module**.
2. In the particle editor press **🔊 Звук…** (Sound) and pick the `*.sound.js` file. The button shows the module name.
3. In the emitter that should sound, put an **Impact sound** block into the **On particle collision** event (it needs a
   "Collision" or "Bounds box" block).

The "Rain" and "Rain on water" presets already send impacts — just load a sound.

## The "Impact sound" block

| | |
|---|---|
| Channel | Must match the "Particle impacts" node in the sound graph (default `particles`). |
| Mass, kg | Particle mass for the sound (a raindrop is ~3·10⁻⁵ kg). |
| Size, m | 0 — a sphere of water (if "Liquid") or stone of that mass. |
| Liquid | A drop or a solid. |
| Restitution | 0 — the drop spreads, 1 — it bounces. |
| Chance | So that not every impact sounds. |

The sound gets the impact position **relative to the camera** (the listener is the camera, "ahead" is where it looks)
and the speed into the surface. The speed comes from the `vimp` attribute: the collision writes it **before** the
bounce, because with `bounce = 0` the velocity is already zero after it.

## Under the hood

The module exports `createSound(audioContext) → { node, impacts(channel, data, span) }`. The particle editor collects
the impacts of a frame and hands them over in one batch: for each impact — `x, y, z` relative to the listener (y up, −z
ahead), speed, mass, size, liquid (1/0), restitution. The `AudioContext` is created on the button click (browsers allow
audio only after a user action).
