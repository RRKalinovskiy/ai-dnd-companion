# Зафиксированные решения

## Продукт

- Личное некоммерческое приложение для D&D.
- Один игрок + AI-компаньоны.
- Центрального облачного бэкенда нет: сервер и данные у пользователя.
- Мультиплеер с живыми игроками — later; архитектура host-authoritative закладывается сразу.

## Ruleset

- **Вертикальный срез:** D&D 5e 2014.
- **2024:** отдельный ruleset-пак позже, не смешивать с 2014 в одном состоянии.
- College of Swords берётся из 2014/Xanathar's как личный data pack.
- Эпические уровни 21–30 — homebrew-пак (HP, proficiency, ASI, epic boons).

## Персонаж игрока

- Wood Elf.
- Bard 6 / Fighter 3, всего 9 уровень.
- College of Swords.
- Fighter: Battle Master.
- Extra Attack — от Bard 6 (College of Swords).
- Action Surge — Fighter 2.
- Blade Flourish — Bard 3.
- Fighting Style: Two-Weapon Fighting (Bard) + Defense (Fighter).
- Оружие: два скимитара (dual wield).
- Одно ASI (Bard 4).

## AI-компаньоны

- Life Cleric.
- Thief Rogue.
- Полные листы, уровень, инвентарь, отношения, цели.
- Режимы: AI autonomous / player orders / manual.
- Рутинный бой — utility AI, не LLM.
- LLM озвучивает характер и социалку.

## AI-провайдер

- OpenCode Go.
- OpenAI-совместимый endpoint.
- API-ключ пользователя.
- Модель по умолчанию: быстрая/дешёвая; отдельная модель для ключевых сцен.
- Настройки на сессию: model, temperature, max_tokens, style, budget.
- Ключ хранится в Electron safeStorage (DPAPI), только на хосте.
- Поддержка custom headers для провайдера.

## Сеть

- Сейчас: single-player, сервер слушает localhost.
- Позже: Cloudflare Tunnel + Access, домен, email OTP.
- Никакого port forwarding.
- WebSocket URL относительный; настройки `trust proxy` и origin allowlist закладываются сразу.
- `TunnelProvider` с реализацией `none`; `cloudflare` — later.

## Контент

- 12 базовых классов и все подклассы — цель.
- Все заклинания и предметы — цель.
- Три уровня автоматизации:
  - **A:** движок считает всё.
  - **B:** движок считает базу, особый эффект — вручную.
  - **C:** справочная карточка + guided play.
- 100% контента играбельно, но не 100% автоматизировано.
- Data packs с полем `ruleset`, `source`, `license`.
- AI-assisted authoring: LLM предлагает effect DSL, тесты и schema validation, человек утверждает.
- Coverage dashboard обязателен.

## Стек

- Electron + React + TypeScript + Vite.
- Node.js host: Fastify/ws.
- SQLite WAL + better-sqlite3.
- Zod для валидации.
- Zustand для UI-состояния.
- TanStack Virtual для логов.
- CSS variables для темы.
- game-icons.net для иконок.
- 2D-кубики в MVP; 3D — позже, косметическая анимация.

## Не входит в Phase 0

- Мультиплеер с живыми игроками.
- Cloudflare Tunnel в рабочем режиме.
- Полная автоматизация всех подклассов.
- 2024 ruleset.
- 3D-физика кубиков.
- Эпические уровни 21–30.
- Кампания на 20 уровней.
