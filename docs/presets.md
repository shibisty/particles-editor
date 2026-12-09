# Presets

Presets are built from the same blocks as the palette: open a preset, select an emitter and look at its graph.
Open a preset by link: `http://localhost:5180/#preset=<id>`. Emitter names are in Russian (they are what you see in the
list); English names are given next to them.

The classic effects follow the breakdowns of the Unity course "Visual Effects with Particles" (the particles-training
project): embers, sprite-sheet fire, flamethrower, electrical sparks, waterfall, rain with sub-emitters, rate over
distance.

| | | |
|---|---|---|
| ![](images/preset-campfire.jpg) **Campfire** `campfire` | ![](images/preset-sparks.jpg) **Electrical sparks** `sparks` | ![](images/preset-flamethrower.jpg) **Flamethrower** `flamethrower` |
| ![](images/preset-waterfall.jpg) **Waterfall** `waterfall` | ![](images/preset-rain.jpg) **Rain** `rain` | ![](images/preset-rocket.jpg) **Rocket** `rocket` |
| ![](images/preset-sph-dam.jpg) **SPH: dam break** `sph-dam` | ![](images/preset-sph-fountain.jpg) **SPH: fountain** `sph-fountain` | ![](images/preset-drop-splash.jpg) **Drop: splash crown** `drop-splash` |
| ![](images/preset-torch.jpg) **Torch** `torch` | ![](images/preset-candle.jpg) **Candle** `candle` | ![](images/preset-rain-water.jpg) **Rain on water** `rain-water` |
| ![](images/preset-sph-fire.jpg) **SPH: fire** `sph-fire` | ![](images/preset-sph-explosion.jpg) **SPH: explosion** `sph-explosion` | ![](images/preset-galaxy.jpg) **Galaxy** `galaxy` |

## Campfire — `campfire`

Emitters: **Дым** (smoke) → **Пламя** (flame) → **Угли** (embers), in this draw order.

- **Flame** — the "Round flame" 10×5 texture animated by age, upward force, curl noise, size curve
  `0:0.4, 0.25:1, 1:0.35`, prewarm (the fire burns from the start).
- **Embers** — `stretched` + strong noise and drag: erratic paths; colour white → orange → red.
- **Smoke** — "Smoke puffs" 5×5, `alpha` with sorting, grows 3× and fades.

## Electrical sparks — `sparks`

A cone pointing sideways and down, gravity × 1.2, **Trails** (10 points, tapering), **Collision** with the ground
(bounce 0.4). The trails bend on the bounce and draw a V. "Burst" (3 cycles) adds flashes.

## Flamethrower — `flamethrower`

A narrow fast cone, size grows `easeOut` tenfold, drag slows the jet, an upward force bends it. The flame hits the
ground. **On particle death** → sub-emitter «Дым огнемёта» (flamethrower smoke; chance 0.5, inherits 40 % of the
velocity).

## Waterfall — `waterfall`

**Поток** (stream): a 2×0.05 m box, forward speed, gravity; only **Trails** are drawn (width 0.1, tail 30 %) —
"ribbons" of water. **Капли** (drops) — separate droplets from the same edge. Hitting the ground → sub-emitter
**Брызги** (splashes, hemisphere).

## Rain — `rain`

**Дождь** (rain): an 8×8 m box at 5 m, `stretched` (streak drops), a ground hit kills the drop. **On particle
collision**: "Impact sound", sub-emitters **Круги** (rings: `horizontal` + "Ring" texture, growing `grow`) and
**Брызги** (splashes).

## Rocket — `rocket`

Both emitters move along a path: **Every frame** → three "Expression" blocks (`Math.cos(a * 0.9) * 2.2` etc., where
`a` is time) → **Set emitter position**. **Дымный след** (smoke trail) has no rate over time — only **Rate over
distance** (25 particles per metre): stop the emitter and it stops smoking.

## SPH: dam break — `sph-dam`

**Fill box** creates a water column (~3000 particles) at the left wall of the **Bounds box**; **SPH fluid** (h = 0.12,
k = 60, 2 substeps). The column falls, hits a **Sphere collider** and the right wall. Render `fluid`, colour by speed.

## SPH: fountain — `sph-fountain`

A continuous jet into a pool, up to 3500 particles; cohesion 0.5 and XSPH 0.08 keep the jet together. Render `sphere`,
colour by speed (foam is lighter).

## Drop: splash crown — `drop-splash`

![Drop](images/preset-drop-splash.jpg)

The preset runs at 0.35× (a real crown lives ~0.3 s).

- **Капля** (drop) falls from 0.62 m; **Water surface** is the water. **On particle collision**: sub-emitters
  **Корона** (crown, 1100 particles), **Брызги** (splashes), **Круги** (rings) and **Ripple on water**.
- **Crown** — the **Splash velocity** block: radial velocity from the direction of the "circle" shape, vertical — a
  random share of "Up speed" (slower lower on the wall, so the burst lines up into a sheet), `cos(N·θ)` modulation gives
  16 lobes. SPH fluid without pressure (XSPH + viscosity hold the sheet together). The update chain holds the logic that
  breaks droplets off the lobes (see [Interface](interface.md#graph)).
- All water emitters render as `fluid` with a light colour (clear water).

## Torch — `torch`

Emitters: **Древко** (handle) and **Корзина** (basket) — static `surface` cylinders; **Отсвет** (glow — one big
flickering particle); **Дым** (smoke); **Пламя** (flame — sprite sheet, size curve); **Ядро пламени** (flame core —
bright centre); **Искры** (sparks — `stretched`, noise, crackle bursts). The **Point light** in the flame lights the
handle and the basket and flickers.

## Candle — `candle`

- **Воск** (wax) — "Fill cylinder" with a shell, render `surface` (translucent near the flame); **Фитиль** (wick).
- **Пламя свечи** (candle flame) — 200 soft particles per second; an upward force and strong drag give an elongated
  drop; gradient `blue → white → yellow → orange`. **Ореол** (halo) — a flickering warm glow around. **Point light** —
  lights the wax.
- **Стекающий воск** (dripping wax) spawns an invisible head at the rim (render `none`): it slides down the side,
  slows down (drag), freezes at a random length and leaves particles in the **Натёки** (wax runs) emitter on its way
  (static, living forever). The runs build up over time and land differently every run.

## Rain on water — `rain-water`

800 drops per second. Each one, on impact, starts a **Ripple on water** (thousands of rings at once) and half of them
also a **Мини-корона** (mini crown) of 6 splashes (the same "Splash velocity", no SPH). Sends impacts to sound.

## SPH: fire — `sph-fire`

**SPH fire / explosion**: particles are born from a disc at 1200–1600 K with fuel, burn, rise, cool down and turn into
smoke (**Colour by temperature**, `blackbody`). Plus **Искры** (sparks).

## SPH: explosion — `sph-explosion`

Repeats every 6 s. **Огненный шар** (fireball) — a burst of 1300 particles in a 0.6 m sphere, 2000–3000 K, fuel,
scattered at 2–5 m/s; entrainment cools the cloud edges — a hot core, a smoky shell, a mushroom. **Обломки** (debris —
trails, bounces), **Ударная волна** (shock wave — a `horizontal` ring growing 18× in 0.7 s), **Вспышка** (flash),
**Пыль** (dust — a ring from the epicentre).

## Galaxy — `galaxy`

12,000 stars in a disc: **Orbital velocity** (Keplerian, `v = √(GM/r)`) + an **Attractor** with the same GM (1/r²)
keep them on orbits, as in Galaxy Engine. Stars near the centre are swallowed (kill radius). **Ядро** (core) — the glow.
