# Recipes

Short schemes of common effects. An arrow `→` is a white wire (order); "from X" is a connected value. Block names are
the English titles; the [block reference](nodes.md) gives the Russian name to search for.

## Sprite-sheet fire

```
On emitter start  → Main (prewarm) → Shape (disc) → Rate over time (40–80) → Renderer (billboard, additive, round flame, life)
On particle spawn → Set lifetime (0.6–1) → Set size → Set rotation (±10°) → Set colour (#ffd8a8, intensity 2)
Particle update   → Add force (0, 2, 0) → Curl noise → Size over lifetime (custom 0:0.4, 0.25:1, 1:0.3) → Colour over lifetime
```

Smoke goes into a separate emitter with `alpha` + sorting and a **lower** "Draw order" than the flame.

## Sub-emitter (splashes on impact, smoke after a flame)

1. Make a receiving emitter (say, «Брызги»): "Rate over time" = 0, "Shape" — point or hemisphere (its shape and speed
   are added to the impact point).
2. In the source emitter: **Collision** (ground, "Kill on hit" if needed) and the **On particle collision** event →
   **Emit into emitter** ("Emitter name" = `Брызги`, count, inherit velocity, chance).
3. The same for death: **On particle death** → Emit into emitter.

The name must match the emitter name in the list.

## Ripples from drops

```
On emitter start      → … → Water surface (level 0, area 8 m) → Collision (ground y = 0, kill on hit)
On particle collision → Ripple on water (amplitude 0.004–0.006)
```

See the "Rain on water" preset.

## Splash crown

A receiving "crown" emitter: **circle** shape (impact radius), **Splash velocity** at spawn (Up speed, Lobes, Sheet
spread). Without SPH it is a sheet of splashes (like «Мини-корона»); with **SPH fluid** (stiffness 0, XSPH 0.03) and the
`fluid` render it is a continuous sheet of water.

## Moving the emitter along a path

```
Every frame ─time→ Expression "Math.cos(a) * 2" ─→ Set emitter position.X
            └────→ Expression "Math.sin(a) * 2" ─→ Set emitter position.Z
```

With **Rate over distance** the trail is dense on fast parts and sparse on slow ones.

## A condition per particle

Pure blocks + **Branch** (`flow.branch`) in "Particle update":

```
Particle velocity.V Y ─→ Compare (<, 0.3) ─┐
Particle position.Y   ─→ Compare (>, 1)   ─┴→ And ─→ Branch.Condition
Particle update → Branch ─True→ Emit into emitter → Kill particle
```

## Living light: glow and flicker

One particle: "Burst" of 1 at time 0, "Set lifetime" 1e9, `billboard` + additive + "Glow" texture, size 1–3 m, a warm
colour with alpha 0.15–0.25; in "Particle update" — **Flicker** (speed 3–7, amount 0.15–0.35). Add a **Point light**
with the same flicker if there are `surface` / `sphere` props nearby.

## A static prop from particles

**Fill cylinder** (or **Fill box**) in "On emitter start", "Rate over time" = 0, "Set lifetime" 1e9, no forces, render
`surface` (smooth) or `sphere`. "Shell" > 0 creates only the surface. To let other emitters **add** particles to the
prop (wax runs), give it a "point" shape with zero speed — then sub-emitted particles land exactly where they were sent.

## Dripping

An invisible head (render `none`) with a downward start velocity, **Drag** and a random lifetime; in "Particle update"
— **Emit into emitter** into the trail emitter with chance 0.3–0.6 per frame, in "On particle death" — a few particles
(a blob at the end). See «Стекающий воск» (dripping wax) in the "Candle" preset.

## Hot gas

```
On emitter start  → Shape (disc) → Rate over time → SPH fire / explosion → Renderer (alpha, procedural smoke, sorted)
On particle spawn → Set lifetime → Set size → Set temperature (1200–1600) → Set fuel (0.6–1)
Particle update   → Colour by temperature (blackbody) → Size over lifetime → Fade in / out
```

For an explosion: "Rate over time" 0 + a "Burst" of 1000–1500 particles in a sphere, temperature 2000–3000, "Random
velocity", "Entrainment" 2–3. Tuning — in [SPH](sph.md#tuning).

## Your own code

- **Expression** — one expression of the inputs `a` and `b` (e.g. `Math.sin(a * 3) * 0.5`).
- **JavaScript** — several lines; inside particle events `__S`, `__i`, `__dt` and the whole `ctx` are available (see
  [How it works](concepts.md#what-is-available-to-code)):

  ```js
  // lift particles that went below zero and recolour them
  if (__S.py[__i] < 0) { __S.py[__i] = 0; __S.r[__i] = 2; }
  ```
