# Расширение

## Структура кода

```
src/
├── main.ts                 интерфейс: панели, список эмиттеров, редактор графа, цикл кадра, звук
├── presets.ts              пресеты и построитель графов (graph(), emitter(), prop(), halo())
├── nodes/particleNodes.ts  все блоки частиц + русские названия и подписи
├── sim/
│   ├── ParticleSet.ts      атрибуты частиц (structure of arrays)
│   ├── Emitter.ts          эмиссия, формы, интегрирование, столкновения, шлейфы
│   ├── SPH.ts              решатели SPH
│   ├── World.ts            сцена: компиляция графов, суб-эмиттеры, вода, свет, звук
│   ├── lib.ts              градиенты, кривые, чёрное тело, цвета (ctx.P)
│   └── noise.ts            simplex и curl-шум
├── render/
│   ├── Renderer.ts         WebGL2: частицы, шлейфы, жидкость, поверхности, вода, bloom
│   ├── textures.ts         загрузка и процедурные текстуры
│   ├── textureList.ts      список текстур
│   └── camera.ts           орбитальная камера
└── ui/styles.css
scripts/gen-nodes.mjs       генератор docs/nodes.md
```

## Свой блок

Блок — это описание для blueprintsjs (`defineNode`) и функция `compile`, которая возвращает JS-код. В
`particleNodes.ts` есть помощники `action` (блок с exec-входом и выходом) и `pure` (чистый блок):

```ts
const bounceUp = action({
  type: 'ps.bounceUp',               // стабильный id: хранится в сохранённых проектах
  category: 'ps.update',             // раздел палитры
  title: 'Bounce up', ru: 'Подбросить', color: C.update,
  ruDesc: 'Подбрасывает частицу, если она ниже уровня.',
  inputs: [n('level', 'Level', 0), n('speed', 'Speed', 2)],
  code: (c) => `if (__S.py[__i] < ${c.in('level')}) __S.vy[__i] = ${c.in('speed')};`,
});
```

Затем:

1. добавьте блок в массив `PARTICLE_NODES` (в конце файла);
2. переведите новые подписи пинов в `LABELS_RU` (`Level: 'Уровень'`);
3. `npm run docs:nodes` — блок появится в справочнике.

Правила для кода, который возвращает `compile`:

- внутри событий частиц доступны `__S` (массивы атрибутов), `__i` (индекс), `__dt` (шаг); эмиттер — `ctx.E`, сцена —
  `ctx.W`, помощники — `ctx.P`;
- значения входов — только через `c.in('pin')`, строки и настройки — через `c.lit(...)`;
- код должен быть ES5 (без `let`, стрелок и шаблонных строк **в результате**; сам TypeScript — любой);
- дорогое (разбор градиента, таблица) — один раз через `c.state('имя', 'выражение')`, а не на каждую частицу;
- силы добавляйте к `__S.ax/ay/az` — они применятся на шаге интегрирования; цвет пишите в `r g b a`, размер в `size`.

Новый метод эмиттера или сцены добавляется в `Emitter.ts` / `World.ts`, а блок просто вызывает его:
`` code: (c) => `ctx.E.myMethod(${c.in('x')});` ``.

## Своя текстура

1. Положите PNG в `public/textures/` (альфа — форма спрайта; для RGB-текстур без альфы удобно взять альфу из яркости).
2. Добавьте строку в `src/render/textureList.ts`:

   ```ts
   { id: 'embers', label: 'Угольки (4×4)', file: 'embers.png', cols: 4, rows: 4 },
   ```

Текстура появится в списке блока «Рендер»; число тайлов подставится автоматически.

## Свой пресет

В `presets.ts` эмиттер описывается цепочками блоков — функция `graph()` сама расставит блоки и соединит их:

```ts
const sparks = emitter('Искры', {
  chains: [
    { on: 'ps.onStart', steps: [
      ['ps.main', { max: 500 }],
      ['ps.shape', { shape: 'cone', angle: 30, speedMin: 2, speedMax: 4 }],
      ['ps.rate', { rate: 60 }],
      ['ps.renderer', { mode: 'stretched', blend: 'additive', texture: 'glow', intensity: 3 }],
    ] },
    { on: 'ps.onSpawn', steps: [['ps.setLifetime', { min: 0.5, max: 1 }], ['ps.setColor', { color: '#ffc060', intensity: 3 }]] },
    { on: 'ps.onUpdate', steps: [['ps.gravity', {}], ['ps.colorOverLife', { gradient: '0:#ffffff, 1:#ff200000' }]] },
  ],
  // чистые блоки и провода данных: extra: [[type, props, id]], links: [[from, pin, to, pin]]
  // ручная расстановка: place: { id: [anchorId, dx, dy] }
});
```

Значения в `props` — это и настройки, и значения входов (по id пина). Соберите проект функцией `project(name,
emitters, scene)` и добавьте в массив `PRESETS` (`id` — для ссылки `#preset=…`).

## Справочник блоков

`docs/nodes.md` генерируется из определений блоков:

```sh
npm run docs:nodes
```

Скрипт `scripts/gen-nodes.mjs` собирает `particleNodes.ts` через esbuild (он идёт вместе с Vite) и записывает
названия, описания, входы с умолчаниями, настройки и выходы.
