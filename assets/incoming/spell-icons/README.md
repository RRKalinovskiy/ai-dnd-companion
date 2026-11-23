# Spell icons — research

Дата: 2026-11-21. Статус: **research only**, в UI не интегрировано, код
приложения не менялся.

Задача: найти свободные иконки для 319 SRD-заклинаний (+ V0), проверить лицензии,
собрать mapping school/element/effect → icon id, оценить покрытие и пробелы,
сделать контактный лист.

Контактный лист: [`contact-sheet.html`](contact-sheet.html) (открыть в браузере;
`contact-sheet-preview.png` — только верхняя painted-часть).

## Что выбрано

| Роль | Набор | Лицензия | Объём |
|---|---|---|---|
| База, painted | Colorless Lab — Fantasy RPG Item Icons 400, C23–C25 | Free Asset License v1.0; commercial OK, credit optional, **нельзя перепродавать файлы** | 48 PNG, sample 128×128 |
| Gap-fill / reference, line | game-icons.net | CC BY 3.0; attribution required | 78 SVG, 4 авторов |
| Рассмотрен, не выбран | RPG Awesome | Font SIL OFL 1.1 / CSS MIT / upstream CC BY 3.0 | 495 глифов, шрифт |

Подробности: [`LICENSES.md`](LICENSES.md).

## Ключевые цифры

- **319/319** заклинаний получили icon id (assignable 100%).
- **259/319 = 81.2%** — `exact + strong` (иконка читается без подписи).
- `exact` — 105, `strong` — 154, `weak` — 3, `gap` — 57.
- **V0 pack: 13/13 = 100%** semantic (8 exact + 5 strong), 0 gap. V0 не добавляет
  новых id: все 13 уже входят в 319.
- Задействовано **47/48** painted-иконок; `C25_09_freeze` остаётся alternate.
- Пробелы: Summon 17, Utility/space 17, Illusion 11, Communication/senses 7,
  Terrain/nature 3, Special 3, Damage types 2.

## Файлы

| Файл | Что внутри |
|---|---|
| `contact-sheet.html` | Контактный лист: 48 painted-иконок, gap-группы с line-референсами, покрытие по школам |
| `contact-sheet-preview.png` | Растровый превью верхней части листа (painted-сетка) |
| `spell-icon-map.csv` | 319 строк: spell id, name, level, school, icon id, fit, gap family |
| `spell-icon-map.json` | То же + coverage, удобно для скриптов |
| `coverage.json` | Цифры покрытия (включая V0, bySchool, iconUsage, unusedIcons) |
| `gaps.md` | Полный список 60 weak/gap-заклинаний и что добавлять |
| `mapping-approach.md` | Правила mapping, таблицы school/element/effect/status, backlog |
| `gap-icon-brief.md` | Brief на 32 painted-иконки для закрытия пробелов |
| `LICENSES.md` | Лицензии, attribution, ограничения |
| `build-mapping.mjs` | Генератор mapping + CSV/JSON/HTML/gaps |
| `make-attribution.mjs` | Генератор `game-icons-sample/ATTRIBUTION.*` |
| `colorlesslab/c23-c25-128/` | 48 painted PNG 128×128 (локальный сэмпл; gitignore) |
| `game-icons-sample/` | 78 line SVG, attribution, license |

## Как пересчитать

```powershell
cd assets/incoming/spell-icons
node build-mapping.mjs
node make-attribution.mjs
```

`build-mapping.mjs` читает `../../../src/content/srd/spells.normalized.json`,
поэтому запускать нужно из этой папки. Если добавили spell id — добавьте строку
в объект `M`, иначе скрипт упадёт с `UNMAPPED SPELLS`.

## Рекомендация

1. **Брать Colorless Lab C23–C25 как базу.** Это единственный найденный
   painted-набор, который совпадает по стилю с уже используемыми item-иконками,
   покрывает боевую лексику (fire/cold/lightning/heal/buff/status) и лицензионно
   подходит для коммерческого продукта.
2. **Не пытаться выдать 48 иконок за 319 уникальных.** Для списка заклинаний
   переиспользование нормально. Для карточки заклинания/геройского экрана лучше
   добавить уникальную иконку.
3. **Добрать 24–32 painted-иконки** по группам Summon (10), Illusion (6),
   Utility/space (8), Communication/senses (4), Damage (2), Terrain (2),
   Special (2). Это поднимает semantic coverage с 81% до ~95% и убирает
   «focus-свалку».
4. **game-icons.net использовать только как gap-fill/placeholder** и не
   смешивать line с painted в финальном UI. Если нужен полностью бесплатный
   line-набор без новых рисований — game-icons даёт лучшую семантику, но стиль
   будет отличаться от item-иконок.
5. **Colorless Lab PNG не публиковать отдельным паком.** В репозитории папка
   `colorlesslab/**/*.png` закрыта локальным `.gitignore`; в продукт попадают
   только реально используемые иконки.

## Ограничения

- Mapping сделан по name/school/level/description, без покадрового UI-контекста.
- 57 gap-заклинаний всё ещё имеют fallback-иконку, чтобы сетка не ломалась; это
  не значит, что fallback семантически корректен.
- Line-сэмпл — derivative work: у SVG удалён фон и заменена заливка на
  `#3D3227`; при публикации нужна атрибуция авторов.
- Официальный D&D art, Pinterest и сайты без лицензии не использовались.
