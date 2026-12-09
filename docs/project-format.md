# Формат проекта

Проект — JSON. «Сохранить» скачивает его, «Открыть…» загружает; текущий проект также лежит в `localStorage` браузера
под ключом `particles-system:project`.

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
      "blueprint": { "…": "blueprint blueprintsjs" }
    }
  ]
}
```

## Сцена

| Поле | | |
|---|---|---|
| `background` | цвет | Фон (и окружение для отражений жидкости и воды). |
| `ground` | bool | Сетка земли. |
| `gizmos` | bool | Оси, границы, коллайдеры. |
| `bloom` | 0…2 | Сила свечения. |
| `exposure` | 0.2…3 | Экспозиция перед тонмаппингом. |
| `ambientTemp` | K | Температура среды: начальная температура частиц, отсчёт плавучести. |
| `timeScale` | 0.1…2 | Скорость времени при открытии. |
| `camera` | объект | Положение камеры (yaw, pitch — радианы; dist — м; target — точка, вокруг которой вращается камера). |

## Эмиттер

| Поле | |
|---|---|
| `id` | Уникальный идентификатор. |
| `name` | Имя в списке; по нему ищут суб-эмиттеры. |
| `enabled` | Выключенные эмиттеры не компилируются. |
| `blueprint` | Граф в формате blueprintsjs (`nodes`, `links`, `variables`, `comments`, …): см. документацию blueprintsjs — «Blueprint format». Тип блока — `type` (`ps.…` или встроенный), значения входов и настроек — в `props`. |

Граф всегда компилируется как `component` (функция `(root, ctx)`), какое бы значение `kind` ни стояло в blueprint.
