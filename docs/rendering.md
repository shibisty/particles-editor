# Rendering

Rendering is WebGL2. The scene is drawn into an HDR buffer (`RGBA16F`), then bloom (bright parts above 1.0, a
down/up-sampling chain) and ACES tone mapping with exposure. So particle brightness above 1 is normal: such places
glow. Bloom and exposure are in the Scene panel.

Everything about how an emitter looks is set by the **Renderer** block (put it in "On emitter start").

## Modes

| Mode | Looks like | Example |
|---|---|---|
| `billboard` | A square always facing the camera; respects particle rotation. | Fire, smoke, sparks |
| `stretched` | Stretched along the velocity: length = size × (`Length scale` + `Speed scale` × speed), the head is at the particle position. | Rain, sparks, embers |
| `horizontal` | Lies in the XZ plane. | Water rings, shock wave |
| `vertical` | Stands upright, turned to the camera around the vertical axis only. | Flame tongues, grass |
| `sphere` | Lit balls (impostors with real depth). | SPH fountain |
| `fluid` | A fluid surface built from the particles in screen space. | Dam break, drop |
| `surface` | A smooth opaque surface built from the particles. | Candle wax, torch handle |
| `none` | Particles are not drawn (only trails, or helper particles). | Heads of wax runs |

## Blending and sorting

- `additive` — light adds up (fire, sparks, glow); order does not matter.
- `alpha` / `premultiplied` — ordinary transparency (smoke, dust, water). Turn on **Sort by depth** if particles overlap
  — they are drawn back to front.
- **Draw order** sets the order of emitters: e.g. smoke (−1 or 0) is drawn before the flame (1–2), otherwise dark smoke
  "covers" the fire.

## Textures and sprite sheets

| Texture | Tiles | |
|---|---|---|
| Soft dot, Glow, Circle, Ring, Star, Smoke (procedural), Square | 1×1 | Drawn by code at start-up. |
| Round flame | 10×5 | From the Unity Particle Pack (particles-training). |
| Flame | 6×6 | 〃 |
| Smoke puffs | 5×5 | 〃 |
| Dust, Debris, Tiny stones | 2×2 | 〃 |
| Round soft, Spark, Dust mote, Flash, Lightning | 1×1 | 〃 |

**Sheet animation**: `life` — frame by normalised age (× "Cycles"), `random` — a random frame per particle, `fixed` —
the "Frame" value, `attr` — the frame from the `frame` attribute (the "Sprite frame" block). "Tiles X / Y" = 0 — take
them from the texture. To add a texture see [Extending](extending.md#your-own-texture).

## Colour

- **Set colour** (at spawn): `#rrggbb` or `#rrggbbaa`, a second colour gives a random mix, "Intensity" > 1 is HDR.
- **Colour over lifetime**: a gradient of `position:colour` pairs separated by commas. Alpha via `#rrggbbaa`,
  brightness multiplier via `*k`:

  ```
  0:#ffffff00, 0.1:#ffffff, 0.6:#ffd080*3, 1:#ff200000
  ```

  By default the gradient is multiplied by the particle's start colour ("Multiply by start colour").
- **Colour by speed**, **Colour by temperature** (`blackbody` — black-body colour in kelvins × intensity, mixed with the
  smoke colour by heat; `gradient` — your gradient over the normalised temperature).
- **Fade in / out** — alpha by share of life; **Flicker** — a living oscillation of alpha and size driven by noise.

### Curves

"Size over lifetime" and "Curve" take a curve: `linear`, `inverse`, `easeIn`, `easeOut`, `easeInOut`, `smoothstep`,
`bell`, `fadeInOut`, `sqrt`, `grow`, `shrink`, or `custom` — `t:value` points separated by commas, smoothed, e.g.
`0:0.4, 0.25:1, 1:0.3`.

## Trails

The **Trails** block: a camera-facing ribbon behind every particle. Number of points (up to 64), minimum step between
them, width at the head and the share of width at the tail, tail alpha, intensity. The colour is the particle's current
colour, blending is the emitter's. "Hide particles" leaves only the ribbons (waterfall). Trails bend along the path —
that is why a bounced spark draws a V.

## Fluid (`fluid`)

Screen-space fluid rendering (as in Splash):

1. particles are drawn as spheres into a linear depth texture;
2. thickness is accumulated separately;
3. depth is smoothed with a bilateral filter — the filter step grows for near particles so the surface stays smooth at
   any distance;
4. normals are rebuilt from depth; colour = refracted scene × absorption by thickness (Beer's law) + scattering +
   Fresnel reflection of the background + highlight.

**Fluid colour** sets absorption: a light one (`#c4dcec`) is clear water, a saturated one (`#2f8de0`) deep blue water.
Make particles 1.5–2× larger than their spacing so the spheres overlap. Needs `EXT_color_buffer_float`; without it
spheres are shown.

## Smooth surface (`surface`)

The same pipeline but an opaque material of the "Fluid colour", lit by the point light, with translucency near the
light (wax glows from inside next to the flame). This builds props out of static particles: "Fill cylinder" with
"Shell" > 0 creates only the surface — fewer particles and a smoother result.

## Water surface

The **Water surface** block turns on a water plane at the given height: background reflection, Fresnel, back-lit
highlight, light chop, distance fog. Rings on it come from the **Ripple on water** block (usually in "On particle
collision"). Each ring is a small quad drawn into a 1024² height map inside the "Ripple area" square around the origin,
so thousands of rings can live at once (rain). Ring speed, wavelength and decay are shared by the whole water. Without
`EXT_color_buffer_float` only the last 24 rings are visible.

## Point light

The **Point light** block is one warm flickering light per scene: position, colour, intensity, range, flicker amount.
It lights only the `sphere` and `surface` modes. The feeling of "light around" comes from a translucent glow
(billboard + "Glow" + "Flicker") and bloom — see the "Torch" and "Candle" presets.

## Gizmos

Emitter axes, "Bounds" boxes and sphere-collider circles are drawn while "Gizmo" is on in the Scene panel. A preset can
turn them off (drop, candle).
