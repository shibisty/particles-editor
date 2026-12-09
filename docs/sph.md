# SPH

Smoothed Particle Hydrodynamics: particles "feel" their neighbours within the smoothing radius **h**; density, pressure
and forces are sums over the neighbours. A solver is switched on by a block in "On emitter start" and acts on all
particles of that emitter (emitters do not interact with each other through SPH).

| Block | For |
|---|---|
| **SPH fluid** | Water, liquid in a container, fountain. |
| **SPH fire / explosion** | Hot gas: flame, smoke, fireball. |

<table><tr>
<td><img src="images/preset-sph-dam.jpg" alt="Dam break"></td>
<td><img src="images/preset-sph-explosion.jpg" alt="Explosion"></td>
</tr></table>

## Common core

- **Neighbours**: a uniform hash grid with cell size h and a counting sort, rebuilt every substep (the same scheme as
  the neighbour search in Galaxy Engine). The neighbour list is capped at 48 per particle.
- **Kernels** by Müller (2003): poly6 for density, spiky gradient for pressure, viscosity Laplacian for viscosity and
  heat conduction. Particle mass = 1.
- **Rest density ρ0** is computed automatically: the density of a particle inside a cubic lattice with the "Spacing".
  So "Spacing" must match how you create particles ("Fill box" with the same spacing).
- **Pressure** — the Tait equation with γ = 1, as in Splash: `p = k·(ρ − ρ0)`, where `k` is "Stiffness" (speed of sound
  squared, m²/s²). Negative pressure is clamped (otherwise particles clump).
- **Acceleration** `a = −Σ (pᵢ/ρᵢ² + pⱼ/ρⱼ²)∇W + ν Σ (vⱼ − vᵢ)/ρⱼ ∇²W + graph forces`.
- **Substeps**: the frame step is split into N substeps; each one does neighbours, density, forces, integration,
  collisions.

## SPH fluid

| Parameter | Default | |
|---|---|---|
| Smoothing radius h | 0.12 | Usually ≈ 2 × spacing. |
| Spacing | 0.06 | Distance between particles at rest. |
| Stiffness k | 60 | Higher — less compression, but needs substeps. |
| Viscosity | 0.02 | Thickness. |
| Gravity | 9.81 | |
| Cohesion | 0 | Attraction between neighbours (Galaxy Engine's cohesion kernel) — drops, jets. |
| XSPH | 0.05 | Velocity smoothing over neighbours: the flow becomes more coherent. |
| Substeps | 3 | 2–3 for water. |
| Rest density scale | 1 | > 1 packs particles tighter. |

Typical set-up: **SPH fluid** + **Bounds box** (container) + **Fill box** with the same spacing, render mode `fluid` or
`sphere`; optionally a **Sphere collider**. The bounds walls reflect particles with damping and friction.

## SPH fire / explosion

The same core for hot gas. Every particle has a temperature `temp` (K) and `fuel` — set them at spawn with "Set
temperature" and "Set fuel".

| Phenomenon | How it is computed | Parameters |
|---|---|---|
| Thermal expansion | Rest density drops with temperature: `ρ0 · (1 − e + e·T0/T)` — hot gas pushes the cloud apart | Expansion `e` |
| Buoyancy | From the CS184 fire report: `f = (P·m·g/R)(1/T0 − 1/T)` → `B·(1 − T0/T)` upward | Buoyancy `B`, Ambient temp `T0` |
| Heat conduction | Heat exchange with neighbours through the Laplacian (like heat transfer in Galaxy Engine) | Heat diffusion |
| Combustion | Above the ignition point fuel burns at rate r and releases heat | Ignition temp, Burn rate, Heat release |
| Cooling | Newton `c·(T − T0)` + radiation `∝ ((T − T0)/(Tmax − T0))⁴` + entrainment of air at the cloud edge (fewer neighbours → cools faster) | Cooling, Radiative cooling, Max temp, Entrainment |
| Vorticity | Vorticity confinement `f = ε(N × ω)`, `N = ∇|ω| / |∇|ω||` — keeps the swirls that grow the mushroom | Vorticity ε |
| Air drag | `a −= d·v` | Air drag |

Colour it with **Colour by temperature** (`blackbody`): hot particles glow with black-body colour, cooling ones turn
into smoke colour. An explosion is a burst of hot, fuel-rich particles: rest density drops, pressure pushes the cloud
out, buoyancy and vorticity roll it into a mushroom, the edges cool into smoke.

## Tuning

- **Neighbours.** The stats at the top show the average neighbour count of the selected emitter. Good values: 20–40
  for fluid, 8–20 for gas. Below 3 — particles do not interact (increase h or the emission density); around 48 — they
  hit the cap (decrease h).
- **Explodes or jitters** — lower the stiffness or add substeps; make sure particles are not born at one point (a dense
  ring of a thousand particles is torn apart by pressure — in the "Drop" preset the crown has pressure off, stiffness 0,
  and only XSPH and viscosity work).
- **Fire too tall or too wide** — reduce buoyancy and expansion, increase air drag.
- **Fluid compresses at the bottom** — the walls add no density, so the bottom layer packs tighter; higher stiffness
  and a rest density scale of ~1.1 help.

## Performance

SPH runs on the CPU on the main thread. Desktop ballpark: dam break ~3000 particles × 2 substeps — about 12 ms per
frame; fire ~1000 particles — 2–4 ms; explosion ~1300 — 4–6 ms. Simulation time is shown in the stats. Tens of
thousands of particles would need compute shaders (as in Galaxy Engine and Splash).
