# Project format

A project is JSON. "Save" downloads it, "Open…" loads it; the current project is also kept in the browser's
`localStorage` under the `particles-system:project` key.

```json
{
  "format": "particles-system",
  "version": 1,
  "name": "Свеча (пламя, ореол, тёплый свет)",
  "scene": {
    "background": "#0a0806",
    "ground": false,
    "gizmos": false,
    "bloom": 0.8,
    "exposure": 1,
    "ambientTemp": 300,
    "timeScale": 1,
    "camera": { "yaw": 0.15, "pitch": 0.12, "dist": 1.05, "target": [0, 0.33, 0] }
  },
  "emitters": [
    {
      "id": "em_…",
      "name": "Пламя свечи",
      "enabled": true,
      "blueprint": { "type": "particles", "…": "a blueprintsjs graph" }
    }
  ]
}
```

## Scene

| Field | | |
|---|---|---|
| `background` | colour | Background (also the environment for fluid and water reflections). |
| `ground` | bool | Ground grid. |
| `gizmos` | bool | Axes, bounds, colliders. |
| `bloom` | 0…2 | Glow strength. |
| `exposure` | 0.2…3 | Exposure before tone mapping. |
| `ambientTemp` | K | Ambient temperature: start temperature of particles, reference for buoyancy. |
| `timeScale` | 0.1…2 | Time speed when opened. |
| `camera` | object | Camera (yaw, pitch — radians; dist — m; target — the point the camera orbits). |

## Emitter

| Field | |
|---|---|
| `id` | Unique id. |
| `name` | Name in the list; sub-emitters find emitters by it. |
| `enabled` | Disabled emitters are not compiled. |
| `blueprint` | The graph in the blueprintsjs format (`nodes`, `links`, `variables`, `comments`, …): see the blueprintsjs docs, "Blueprint format". Its `type` is `particles`; graphs saved without a type are read as particle graphs. The block type is `type` (`ps.…` or a built-in one); input and setting values are in `props`. |

The graph is always compiled as a `component` (a `(root, ctx)` function), whatever `kind` the blueprint says.
