# Interface

![Editor](images/ui-editor.jpg)

The window has four parts: the top bar, the emitter list and scene settings on the left, the 3D view at the top and the
graph of the selected emitter at the bottom. The border between the view and the graph can be dragged.

## Top bar

| Control | |
|---|---|
| **Пресет** (Preset) | Load a ready-made scene (it replaces the current one — save it first if you need it). |
| **Новая** (New) | An empty scene with one emitter. |
| **Открыть… / Сохранить** (Open / Save) | Project as JSON ([format](project-format.md)). The project is also kept in `localStorage` automatically. |
| **❚❚ / ▶** (Space) | Pause and resume. |
| **↺** (R) | Restart: the graphs are recompiled, time = 0. |
| **⏭** | One frame (1/60 s) while paused. |
| **Скорость** (Speed) | 0.1× … 2×. Below 1 it is slow motion with a smaller step. A preset can set its own (the drop uses 0.35×). |
| **🔊 Звук…** (Sound) | Connect a sound module, see [Sound](sound.md). |
| Stats | Particle count, simulation time per frame, FPS, scene time; for SPH — average neighbour count of the selected emitter. |

## Left panel

**Эмиттеры** (Emitters) — the emitters of the scene:

- click — select (its graph opens below and its gizmo in the 3D view gets brighter);
- checkbox — enable or disable;
- double-click the name — rename (sub-emitters find their target **by name**: after renaming, update the
  "Emit into emitter" blocks);
- coloured dot: green — fine, yellow — warnings, red — compile or runtime error;
- the number on the right — live particles;
- **+ Эмиттер**, **Копия**, **Удалить** (add, duplicate, delete).

**Сцена** (Scene) — background, ground grid, gizmos (emitter axes, bounds, sphere colliders), bloom strength,
exposure and ambient temperature (K), from which the fire blocks measure heat.

**Проблемы** (Problems) — errors of the selected emitter; a runtime error also pops up at the bottom of the 3D view.

## 3D view

| | |
|---|---|
| Left mouse button | Orbit around the target. |
| Right / middle button, or Shift + left button | Pan the target. |
| Wheel | Zoom in and out. |

The camera is saved with the project.

## Graph

![Graph of the splash crown](images/ui-graph.jpg)

The graph is the blueprintsjs editor. Red blocks are events: chains start from them. White (exec) wires set the order
of actions, coloured wires carry values. Blocks without white pins (attributes, functions, comparisons) are evaluated
where their value is used. The picture shows the crown graph of the "Drop" preset: every frame a particle checks
"hardly rising, near the top of a lobe, with 4 % chance", and if true it turns into a separate droplet
(sub-emitter «Брызги», splashes) and disappears.

| Action | |
|---|---|
| Add a block | Drag from the palette on the left; Tab, double-click or right-click on empty space — search. |
| Connect | Drag from pin to pin. Drop a wire on empty space — search for blocks that fit, connected automatically. |
| Disconnect | Drag a wire off an input; Alt + click a pin or a wire. |
| Select | Click, Shift / Ctrl + click, drag a frame on empty space. |
| Copy / paste / duplicate | Ctrl + C / V / D (works between emitters too). |
| Undo / redo | Ctrl + Z / Ctrl + Y. |
| Comment around the selection | C. |
| Fit all | F. |

### Palette and search

![Block search](images/ui-palette.jpg)

Blocks are grouped: events, emitter, SPH, initialize, update, render, attributes, functions, then the built-in
blueprintsjs blocks. Search matches Russian and English titles and keywords.

### Block settings

![Settings of the SPH block](images/ui-node-settings.jpg)

Input values can be typed on the block or in the right panel; the panel also shows the block description and the
settings without a pin (modes, texture, gradients, curves). With nothing selected it shows the graph variables and
hints.

### JavaScript tab

![Compiled code](images/ui-code.jpg)

The code the graph compiles to. Each event became a call to `ctx.E.on(...)`, each block a few lines that read and write
the particle attributes `__S.<attribute>[__i]`. A comment like `// n12 · Splash velocity` points to its block: clicking
it selects the block in the graph. More in [How it works](concepts.md#what-a-graph-compiles-to).
