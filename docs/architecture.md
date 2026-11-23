# Архитектура

## Принципы

1. **Движок правил — единственный источник истины.** LLM не считает HP, урон, золото, инициативу и слоты.
2. **Чистое ядро.** `src/core` не импортирует Electron, React, SQLite, fetch или `window`.
3. **Границы через контракты.** Всё, что пересекает IPC, валидируется Zod-схемами из `src/shared/contracts.ts`.
4. **Event sourcing.** Состояние меняется событиями; у события есть `seq`, тип и payload. Снапшоты — производные.
5. **Host-authoritative.** Даже в single-player состояние меняет только main process. Renderer отправляет интенты.
6. **Секреты только в main.** API-ключ хранится в `safeStorage`, никогда не попадает в renderer, логи или IPC-ответы.
7. **Никакого `any`.** Строгий TypeScript; неизвестные данные сначала валидируются.
8. **Читаемость важнее трюков.** Маленькие модули, явные имена, один экспорт на файл, тесты рядом с логикой.

## Слои

```
src/
  shared/     контракты, IPC-типы, общие чистые типы
  core/       правила: кубики, характеристики, персонаж, бой, события
  content/    data packs, стартовый персонаж, компаньоны, враги
  storage/    SQLite, миграции, репозитории
  ai/         OpenAI-compatible провайдер, промпты, оркестратор
  main/       Electron main, IPC, сервисы
  preload/    contextBridge, только DndApi
  renderer/   React UI, без Node/Electron
```

Поток:

```
UI intent → preload → main → core reducer → storage event
                                   ↓
                             snapshot → preload → UI
```

AI-поток:

```
main → AiOrchestrator → OpenAI-compatible provider
     ← narration/usage
     → renderer
```

## Границы владения

| Группа | Каталоги | Не трогает |
|---|---|---|
| Orchestrator | `src/shared/**`, root configs, `docs/**` | Всё остальное |
| Group 1: Shell & Persistence | `src/main/**`, `src/preload/**`, `src/storage/**`, `tests/storage/**` | `src/core`, `src/content`, `src/ai`, `src/renderer` |
| Group 2: Rules & Content | `src/core/**`, `src/content/**`, `tests/core/**` | Electron, React, storage, UI |
| Group 3: AI & UI | `src/ai/**`, `src/renderer/**`, `tests/ai/**` | main, preload, storage, core implementations |

Ревьюеры читают код, запускают проверки и возвращают отчёт. Они не переписывают чужие каталоги.

## Контракты

- `src/shared/contracts.ts` — доменные схемы и типы.
- `src/shared/ipc.ts` — каналы и `DndApi`.
- `src/shared/global.d.ts` — `window.dnd`.

Правило: если нужно новое поле, сначала меняется контракт, затем реализация. Нельзя добавлять «необязательные» поля, которые никто не валидирует.

## Ошибки

- Ожидаемые ошибки — типизированный результат `{ ok: false, error }`, а не исключения через IPC.
- Исключения допустимы только для программистских ошибок.
- Renderer показывает человекочитаемое сообщение, а не stack trace.

## Тесты

- `tests/core` — чистые функции, seeded RNG, golden cases.
- `tests/storage` — миграции, репозитории, идемпотентность.
- `tests/ai` — парсинг ответов, токены, ошибки провайдера, mock fetch.
- UI-тесты — позже; в Phase 0 достаточно typecheck и ручного прогона.

## Производительность

- Логи и журнал — виртуализированные списки.
- Кубики — результат до анимации; анимация косметическая.
- Один WebGL-контекст, если появится 3D; в Phase 0 — CSS/Canvas.
- Никаких тяжёлых blur/backdrop-filter на слабых ноутбуках.

## Безопасность

- `contextIsolation: true`, `nodeIntegration: false`.
- Никаких `remote`, `eval`, динамического `require` из renderer.
- IPC-валидация на входе и выходе.
- Лимит размера сообщений.
- Ключи — только `safeStorage`; в логах редактируются.
- Позже: Cloudflare Access, invite-токены, rate-limit, origin allowlist.

## Definition of Done для Phase 0

- `npm run typecheck` проходит.
- `npm test` проходит.
- `npm run build` собирается.
- Приложение запускается, показывает лист персонажа, кубик, журнал, бой и настройки AI.
- Нет секретов в renderer.
- Нет циклических зависимостей между слоями.
