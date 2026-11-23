# AI D&D Companion

Личное локальное приложение для D&D 5e: AI-мастер, детерминированный движок правил, AI-компаньоны, лист персонажа, бой, журнал, кубики и НПС-карточки.

## Статус

Phase 0 — проектирование и каркас.

## Ключевые решения

- **Пользователь:** один игрок + AI-компаньоны. Мультиплеер отложен.
- **Ruleset:** 5e 2014 для вертикального среза; 5e 2024 — отдельный ruleset-пак позже.
- **Персонаж:** Wood Elf, Bard 6 (College of Swords) / Fighter 3 (Battle Master), 9 уровень.
- **Компаньоны:** Life Cleric и Thief Rogue.
- **AI:** OpenCode Go через OpenAI-совместимый API; ключ хранится локально.
- **Сеть:** сейчас single-player; Cloudflare Tunnel + Access подготовлен архитектурно, но не включён.
- **Контент:** все 12 классов и все подклассы — через data packs; автоматизация трёхуровневая.
- **Стек:** Electron + React + TypeScript + Vite + SQLite + Zod.

## Документы

- [Решения](docs/decisions.md)
- [Phase 0](docs/phase-0.md)
- [Статус Phase 0](docs/phase-0-status.md)
- [Phase 1](docs/phase-1.md)
- [Статус Phase 1](docs/phase-1-status.md)
- [Phase 2](docs/phase-2.md)
- [Статус Phase 2](docs/phase-2-status.md)
- [Phase 3](docs/phase-3.md)
- [Статус Phase 3](docs/phase-3-status.md)
- [Phase 4](docs/phase-4.md)
- [Статус Phase 4](docs/phase-4-status.md)
- [Архитектура](docs/architecture.md)

## Быстрый старт

```bash
npm install
npm run verify:native   # better-sqlite3 под Electron ABI
npm run dev
```

`npm test` пересобирает нативный модуль под Node ABI. После тестов перед
запуском Electron снова выполните `npm run verify:native` (или `npm run dev`,
который делает это автоматически).

## Принципы

1. Движок правил — единственный источник истины. LLM не считает HP, урон и золото.
2. Всё состояние — через события; хост авторитетен.
3. Контент доступен полностью, но автоматизация постепенная: full / guided / reference.
4. Экономия токенов: стабильный кэш-префикс, scene card, факты, батчинг, шаблоны для рутины.
5. Личное некоммерческое использование; SRD — в поставке, остальное — личные data packs.
