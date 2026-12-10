# Getting started

## Install

You need Node.js 18+ and a browser with WebGL2 (any current Chrome, Edge, Firefox or Safari).

```sh
npm install      # @blueprintsjs/core, dom, editor from npm; @blueprintsjs/particles from the monorepo
npm run dev      # http://localhost:5180
```

| Command | |
|---|---|
| `npm run dev` | Dev server with hot reload. |
| `npm run build` | Type check and a static build in `dist/` (can be served by any web server). |
| `npm run preview` | Serve the built `dist/`. |
| `npm run typecheck` | Type check only. |
| `npm run docs:nodes` | Regenerate the [block reference](nodes.md) from the code. |

> **@blueprintsjs/particles** (the particle blocks) is linked as `"file:../../../npm/blueprintsjs/packages/particles"`
> in `package.json`. `vite.config.ts` and `tsconfig.json` read its TypeScript source from the same folder. The path is
> relative: if you move the project folder or the monorepo, fix it in those three files and run `npm install` again,
> otherwise the build fails with `Cannot find module '@blueprintsjs/particles'`.

## First run

The editor opens the last project (it is kept in the browser); on the very first run it opens the "Campfire" preset.
Pick another preset in the **Пресет** (Preset) list at the top, or open one by link, e.g.
`http://localhost:5180/#preset=sph-explosion` (ids are listed in [Presets](presets.md)).

The UI is in Russian. Labels you will meet most often:

| Russian | English |
|---|---|
| Пресет · Новая · Открыть… · Сохранить | Preset · New · Open… · Save |
| Скорость · Звук… | Speed · Sound… |
| Эмиттеры · + Эмиттер · Копия · Удалить | Emitters · + Emitter · Duplicate · Delete |
| Сцена: Фон, Земля, Гизмо, Экспозиция, Темп. среды | Scene: background, ground, gizmos, exposure, ambient temperature |
| Граф · JavaScript · Поиск блоков | Graph · JavaScript · Search blocks |

## Your first emitter in five minutes

1. Press **Новая** (New): a scene with one emitter shooting blue sparks upward.
2. Its graph is open at the bottom. It has three chains, each starting with a red event block:
   - **On emitter start** («Старт эмиттера») → Main → Shape → Rate over time → Renderer — emitter setup, runs once;
   - **On particle spawn** («При рождении частицы») → Set lifetime → Set size → Set colour — start values of every particle;
   - **Particle update** («Обновление частицы») → Gravity → Size over lifetime → Fade in / out — every frame.
3. Change the number on the «Эмиссия: частиц в секунду» (Rate over time) block, e.g. to `200`: the simulation restarts
   by itself.
4. Press **Tab** (or double-click empty space in the graph), type «шум» or "noise", pick **Curl noise**
   («Шум (curl)») and put it into the update chain: drag the white wire from the output of Gravity to the input of the
   new block, and from its output to the next block. The particles start to swirl.
5. On the **Renderer** («Рендер») block, pick the texture «Пламя, круглое (10×5)» (round flame sheet) in the right panel —
   you get fire from a sprite sheet.
6. **Сохранить** (Save) downloads the project as JSON; **Открыть…** (Open) loads it back.

Next: [Interface](interface.md) and [How it works](concepts.md).
