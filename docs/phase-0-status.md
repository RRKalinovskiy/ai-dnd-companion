# Phase 0 — статус сборки

## Что уже работает

- Electron-оболочка с безопасным preload-мостом `window.dnd`.
- SQLite-хранилище с миграциями, журналом, NPC, событиями и снапшотами.
- Чистое ядро D&D 5e 2014:
  - d20, преимущество/помеха, seeded RNG;
  - лист Bard 6 (College of Swords) / Fighter 3 (Battle Master), Wood Elf;
  - Life Cleric и Thief Rogue как AI-компаньоны;
  - бой: инициатива, атаки по AC, криты, temp HP, смерть/без сознания;
  - ходы врагов и компаньонов разыгрываются перед передачей хода;
  - HP синхронизируется обратно в листы;
  - длинный отдых восстанавливает половину hit dice.
- AI-провайдер OpenCode Go через OpenAI-compatible API.
- Светлый UI: лист персонажа, бой, кубики, журнал, чат с AI-мастером, настройки.
- Клиентские AI-настройки: base URL, модель, температура, max tokens, custom headers.
- Ключ API хранится только в Electron `safeStorage`; ключ привязан к origin провайдера.
- CSP, запрет навигации/попапов/разрешений, single-instance lock.
- 182 теста, typecheck, production build.

## Проверки

```bash
npm run typecheck
npm test
npm run build
npm run verify:native
```

`npm test` пересобирает `better-sqlite3` под Node ABI. `npm run dev` и
`npm run verify:native` пересобирают его под Electron ABI. Это две разные
сборки нативного модуля; так работает Electron и Node в одном репозитории.

## Известные ограничения Phase 0

- Action economy (action/bonus/reaction) не enforced: Extra Attack и Action Surge
  ведутся вручную.
- Нет полноценного каст-интента заклинаний: заклинания в режиме guided/reference.
- AI-компаньоны в бою действуют простой атакой; лечение/тактика Cleric — later.
- Нет Cloudflare Tunnel: только архитектурная подготовка.
- Нет 2024 ruleset: только 2014.
- Нет полного контента 12 классов/подклассов: только вертикальный срез.
- Нет budget guard в USD; usage токенов показывается в чате, стоимость зависит от
  провайдера.
- Снапшот — канонический источник состояния; события содержат результат для аудита,
  но replay пока не является отдельным режимом.
- Кампания и UI-тексты — Phase 0, не финальный контент.

## Следующий этап

1. Action economy + каст заклинаний + rest/short-rest интенты.
2. AI-компаньоны: лечение, тактика, характеры, приказы игрока.
3. Cloudflare Tunnel + Access, когда появится домен.
4. Data pack loader для всех классов/подклассов.
5. 2024 ruleset как второй пак.
