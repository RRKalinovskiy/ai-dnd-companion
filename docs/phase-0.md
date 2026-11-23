# Phase 0 — вертикальный срез

**Цель:** доказать, что связка «движок + AI-мастер + AI-компаньоны + кубики + журнал» уже приносит удовольствие, а не только выглядит хорошо на схеме.

**Срок:** 4–6 недель.

## Задачи

| ID | Задача | DoD |
|---|---|---|
| P0.1 | Scope freeze и data pack schema | Документ с ruleset, классами, форматом паков |
| P0.2 | Каркас Electron + React + TS + SQLite + Zod | Приложение запускается, БД создаётся |
| P0.3 | OpenAI-compatible adapter для OpenCode Go | Тестовый запрос к модели проходит, ключ в safeStorage |
| P0.4 | Ядро правил: d20, advantage, урон, инициатива, action economy, multiclass, spell slots | 30+ unit-тестов, seeded RNG, replay |
| P0.5 | Лист Bard 6 / Fighter 3 | Extra Attack, Action Surge, Blade Flourish, Battle Master maneuvers, ASI |
| P0.6 | Два AI-компаньона: Life Cleric, Thief Rogue | Сами ходят в бою, слушаются приказов, не ломают state |
| P0.7 | Вертикальный срез: 1 бой + 1 социалка + НПС + журнал + кубики | Сессия 30–45 минут без ручной правки state |
| P0.8 | Замер токенов, стоимости, задержки; 3–5 плейтестов | Отчёт и go/no-go |

## Билд персонажа

- Wood Elf, Bard 6 / Fighter 3, 9 уровень.
- College of Swords, Battle Master.
- DEX > CHA > CON.
- Два скимитара.
- Bard: Two-Weapon Fighting.
- Fighter: Defense.
- Maneuvers: Riposte, Precision Attack, Trip Attack.
- ASI: одно (Bard 4).

## Компаньоны

- Life Cleric: лечит, поддерживает, религиозная сюжетная линия.
- Thief Rogue: скиллы, ловушки, скрытность, контраст характера.

## AI-провайдер

- Base URL: OpenAI-compatible endpoint OpenCode Go.
- API key: пользовательский.
- Модель: быстрая для рутины, сильная для ключевых сцен.
- Custom headers: поддержка.
- Budget guard: обязателен.

## DoD Phase 0

- 30–45 минут игры без ручной правки состояния.
- Все броски и ходы валидируются движком.
- AI-мастер не считает механику.
- Компаньоны действуют самостоятельно.
- Стоимость сессии измерена.
- Есть отчёт go/no-go.
