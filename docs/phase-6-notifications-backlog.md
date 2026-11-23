# Phase 6 — Notifications и игровые таймеры: implementation backlog

> **Канонический контракт:** `docs/phase-6-contract-freeze.md` (v1). При конфликте побеждает freeze; этот документ обязан быть приведён к нему.

Статус: рабочий backlog для техлида. Код не начат, этот документ ничего не меняет в приложении.

Область: in-app пуши, игровые часы, отложенные уведомления, квестовые таймеры, AI-директивы `notification.push` / `quest.timer`, поведение в бою, OS-уведомления (P1).

Вне области: сам бой, торговля, полноценная квестовая система, облачный push, фоновый демон, мультиплеер.

Сеть для уведомлений не используется: scheduler, SQLite и доставка полностью локальные. Существующий AI-провайдер — отдельный канал; уже созданное уведомление доставляется без него.

## 0. Итог

- 8 эпиков: N0–N7.
- **29 задач P0** (обязательны для релиза Phase 6) и **8 задач P1**.
- Оценка P0: **≈15 ideal dev-days**; с буфером 20 % — ≈18 дней. Один разработчик — 3–4 недели, два параллельных пода + ревью — около 2 недель.
- Оценка P1: ≈2,75 ideal dev-day.
- MVP для первого показа — подмножество P0, ≈12,75 ideal dev-days; что именно входит и что режется — в разделе 7.
- Исходная оценка плана «P3 — пуши, 1–2 недели» покрывает только ядро (часы + scheduler + toast/inbox + catch-up/dedupe). AI-директивы и квестовые таймеры добавляют ещё ≈4–5 дней. Это нужно явно учесть в plan/estimate.

Главная формула:

`AI просит → AiDirective (Zod) → Validator (снапшот + контент + allowlist) → SchedulerService → SQLite → событие в renderer → toast/inbox → ack`

AI не двигает игровое время, не выбирает абсолютный момент доставки, не пишет в состояние и не управляет доставкой.

## 1. Продуктовый срез

Пользовательские сценарии, которые обязаны работать в P0:

1. AI сразу просит пуш: «Стражник узнал тебя. Уходи, пока не подняли тревогу».
2. AI просит пуш с задержкой в игровом времени: «Через два часа караван уйдёт».
3. Квестовый таймер: «До восхода солнца осталось 2 часа, поторопись, герой».
4. Игрок отдыхает или переходит, игровое время двигается, и все наступившие уведомления доставляются один раз.
5. Идёт бой: обычные пуши не спамят, копятся и приходят одной сводкой после боя; critical показывается компактно.
6. Приложение перезапустилось: ничего не потеряно и ничего не доставлено дважды без причины.
7. Приложение закрыто: in-world пуши не приходят, игровое время стоит. После запуска — корректный catch-up.

## 2. Инварианты

1. **Игровые минуты — единственная авторитетная шкала для in-world событий.** Wall clock не двигает игровое время. Игровое время не тикает в фоне.
2. **Сначала запись в БД, потом доставка.** Immediate — это `delay = 0`, а не обход очереди и не прямая отправка в renderer.
3. **Один clock на уведомление.** `clock = game` использует `dueGameMinute`, `clock = real` использует `dueAtUtc`. Смешивать нельзя; expiry использует тот же clock.
4. **Время монотонно.** `time.advance` только вперёд, только через валидированный intent, только в транзакции. Событие в scheduler отправляется после commit, не до.
5. **Доставка at-least-once, рендер идемпотентен по `notification.id`.** Exactly-once не обещаем. Claim + lease + ack; повторный ack и повторное событие не создают второй toast.
6. **Дедупликация по `(sessionId, dedupeKey)` среди незавершённых уведомлений.** Плюс cooldown для уже доставленных. Просроченное не показывается.
7. **Inbox — источник правды, toast — эфемерное представление.** Закрытие toast не теряет уведомление. Badge считается по непрочитанным delivered.
8. **В бою non-critical не доставляются.** Они копятся, не попадают в badge, после боя приходят одной сводкой. Critical обходит deferral, но показывается компактным баннером, без modal.
9. **AI только просит.** Engine назначает `id`, `source`, `directiveId`, абсолютный due, expiry, importance-cap и проверяет лимиты. AI не может создать `critical`, `real`-уведомление или абсолютное время.
10. **Приложение закрыто — push нет.** Это продуктовое ограничение, а не баг. Real-clock catch-up работает только при следующем запуске; game-clock уведомления ждут, пока время сдвинется.
11. **Никакого HTML и секретов в тексте.** Только plain text, ограниченные длины, React-экранирование, allowlist для `relatedEntity`.
12. **OS-уведомление — только при живом приложении и только по opt-in.** При фокусе окна — in-app; при отсутствии фокуса — OS; не оба одновременно.

## 3. Временная модель

### 3.1. Две шкалы

| | Game clock | Real clock |
|---|---|---|
| Назначение | Внутримировые события, квесты, AI-пуши | Мета-напоминания приложению |
| Единица | целые игровые минуты от начала кампании | UTC ISO-8601 / epoch ms |
| Где живёт | `gameClock` в `GameSnapshot` | `dueAtUtc` в строке уведомления |
| Кто двигает | только `time.advance` / `time.rest` intent | системное время, не игра |
| Тикает ли в фоне | нет | да, интервал 30 с (P1) |
| AI может создавать | да, только с относительной задержкой | нет |
| Часовой пояс | отсутствует | хранение UTC, показ локально |
| Закрытое приложение | стоит | время проходит, доставка — после запуска |

Третьей шкалы нет. «Скоро», «после боя», «к следующей сцене» — это либо game minutes, либо явная задержка, вычисленная движком.

`ScheduledNotification` не входит в `GameSnapshot`: это отдельная таблица. Иначе каждый ack/read перезаписывал бы снапшот, а история уведомлений росла бы вместе с состоянием игры.

### 3.2. Game clock

- Формат: `minute` — целое ≥ 0, абсолютные минуты от начала кампании. День и время суток вычисляются: `day = floor(minute / 1440) + 1`, `minuteOfDay = minute % 1440`.
- Старт новой кампании: День 1, 08:00 → `minute = 480`. Старые снапшоты без `gameClock` получают default 480 при загрузке; это нужно зафиксировать тестом совместимости.
- Двигается только явными intent'ами:
  - `time.advance` — `minutes` 1…10080 (7 дней), reason: `rest.short`, `rest.long`, `travel`, `story`, `downtime`, `manual`;
  - `time.rest` — короткий отдых = 60 минут, длинный = 480 минут, плюс существующее восстановление ресурсов из `@core/character`.
- Один intent не может сдвинуть время больше чем на 7 дней. Более длинные переходы — несколько intent'ов или отдельное сюжетное событие.
- В активном бою `time.advance` и rest отклоняются: бой идёт в раундах, игровое время не должно «прыгать» посреди инициативы.
- Время нельзя откатить. Исправление ошибок — только миграцией/дев-инструментом, не runtime-интентом.
- Игровое время не зависит от часового пояса, DST и системных часов. `Date` для game clock не используется.
- При закрытом приложении game clock стоит. Это осознанно: кампания не живёт без игрока.

### 3.3. Immediate

Immediate — это уведомление, у которого `dueGameMinute = текущая игровая минута` и `delay = 0`.

Порядок:

1. Валидация и дедупликация.
2. `INSERT` строки со статусом `pending` (или `deferred`, если бой уже активен).
3. Commit.
4. Только после commit — попытка claim и событие в renderer.
5. Renderer показывает toast/inbox и присылает ack.
6. ack переводит строку в `delivered`.

Если renderer ещё не готов, приложение закрывается или падает между 2 и 4 — строка остаётся `pending`, и её заберёт catch-up. «Immediate» не означает «синхронно показать до сохранения».

### 3.4. Delayed в игровом времени

- `dueGameMinute = текущая игровая минута + delayMinutes`.
- `delayMinutes` для AI: 0…43200 (30 игровых дней).
- Абсолютное игровое время AI не передаёт. Только относительную задержку. Абсолютный due вычисляет main.
- Если игровое время сдвинулось сразу на 8 часов (долгий отдых), все due-уведомления в этом интервале обрабатываются одним tick:
  - не истёкшие — доставляются;
  - если их больше 3 — одно сводное уведомление + записи в inbox, без «пачки» toast'ов;
  - истёкшие — `expired`, не показываются (critical — отдельное правило).
- Уведомление, доставленное с опозданием, не пересчитывает свой текст, если текст статический. Для квестовых таймеров текст рендерится в момент доставки из текущего clock, поэтому «осталось 2 часа» не становится ложью.

### 3.5. Real clock

- Только мета-напоминания: «вернуться к игре», «сессия начинается», «сделать перерыв». Не внутримировые события.
- `source` только `system` или `user`; AI-директивы с `clock = real` отклоняются.
- P0: контракт и хранение поддерживают real, но активного канала и встроенных напоминаний нет.
- P1: интервал 30 с, тик при `powerMonitor.resume`, относительная задержка от «сейчас». Абсолютные локальные времена и recurrence (каждый день в 09:00) отложены: они приносят DST/таймзоны и не нужны для игрового сценария.
- При закрытом приложении real-время проходит. После запуска уведомление доставляется, если не истекло; иначе помечается `expired`.

### 3.6. Catch-up: матрица состояний

| Ситуация | Что делает система | Что видит игрок |
|---|---|---|
| Приложение закрыто, game due наступил «по календарю» | Ничего: game clock не двигался | Ничего; уведомление ждёт продвижения времени |
| Приложение закрыто, real due наступил | Доставка при следующем запуске, если не истёк | Один toast/сводка + inbox |
| Упали после INSERT, до события | Catch-up после `notifications:ready` | Один toast/inbox |
| Упали после события, до ack | Claim протухает, строка возвращается в `pending`, повторная доставка | Один и тот же id не дублируется в renderer |
| Renderer перезагрузился | `notifications:ready` возвращает unread/delivered; заново показываются только unacked critical | Inbox без дублей |
| Долгий отдых +8 ч | Один tick после commit; due в интервале | До 3 toast'ов или одна сводка + badge |
| Время сдвинули на 3 дня | Один tick; истёкшее — `expired` | Только актуальное; остальное «пропущено» в inbox |
| Системные часы ушли вперёд | Real due срабатывает, catch-up с ограничением 7 дней | Сводка, без флуда |
| Системные часы ушли назад | Real ждёт нового due; уже delivered не повторяется | Ничего лишнего |
| Второе окно | Не поддерживаем в P0; claim/ack защищает от дубля | Одно окно |

### 3.7. Дедупликация и expiry

- `dedupeKey` нормализуется: trim, lowercase, collapse whitespace, максимум 120 символов, scope — session.
- Пока есть `pending`, `claimed` или `deferred` с тем же ключом, новая строка не создаётся. Возвращается существующий id и receipt `deduplicated`.
- Если существующая строка `pending` и новая просит более высокий importance — importance повышается, текст не перезаписывается.
- Для уже `delivered` действует cooldown: 1440 игровых минут для game, 1440 real-минут для real. Внутри cooldown — suppress, без новой строки. После — можно снова.
- AI-повтор одного и того же ответа/турна даёт тот же `directiveId` и тот же dedupeKey; повторный ответ не создаёт второе уведомление.
- `expiresAt` обязателен по смыслу, но может быть вычислен движком. Он использует тот же clock, что и due. `due > expiry` отклоняется.
- Дефолты expiry:
  - immediate `ai.push` — due + 1 игровой день;
  - delayed `ai.push` — due + 6 игровых часов;
  - `quest.timer` — deadline (явно из authored-таймера), иначе due + 2 игровых часа;
  - `system` — due + 1 игровой день / 24 real-часа;
  - `meta.reminder` — due + 24 real-часа;
  - `combat.digest` / `digest` — 6 игровых часов;
  - `critical` — без автоматического expiry, но с ограничением на повторный показ.
- Max lateness (защита от флуда): game — 1 игровой день, real — 7 реальных дней. Явный expiry может быть короче; для non-critical он не может быть длиннее max lateness.
- Просроченное не показывается как toast и не попадает в badge. В inbox оно может быть в свёрнутой группе «Пропущено». Для critical «пропущено» показывается явно, чтобы не потерять важное молча.

### 3.8. Бой

- Источник истины — `snapshot.combat.status === 'active'`.
- На tick в бою:
  - `critical` — доставляется сразу, но компактным баннером (bottom-center, над нижней панелью боя), без modal и без auto-dismiss;
  - `low`, `normal`, `high` — переводятся в `deferred`, получают `deferredByCombatId`, не попадают в badge и не показываются в списке содержимого. Inbox может показать только счётчик «N отложено до конца боя».
- На `combat.end` (после commit):
  - все `deferred`, которые ещё не истекли, собираются в одну сводку;
  - 1 уведомление — доставляется сам оригинал обычным toast;
  - 2–20 — один `combat.digest` и digest-toast «После боя: N событий»; оригиналы получают `deliveredChannel = digest`;
  - >20 — digest только в inbox, без toast;
  - digest хранит `payload.notificationIds`;
  - повторный `combat.end` не создаёт второй digest (dedupeKey `combat:<combatId>`);
  - истёкшие в бою не попадают в digest, помечаются `expired`.
- Critical, не подтверждённый в бою, после боя один раз показывается modal'ом. Если игрок закрыл приложение — при следующем запуске один раз, не каждый tick.

### 3.9. Что происходит при закрытом приложении

- Процесса нет → нет scheduler, нет OS notification, нет toast.
- Game clock стоит. Это значит: «до восхода осталось 2 часа» не может само наступить, пока игрок не сдвинет время после запуска.
- Real reminders продолжают «стареть». При запуске:
  - unexpired и в пределах max lateness — доставляются один раз (сводка, если их много);
  - expired — `expired`, без toast; в inbox как «пропущено».
- Никакого tray-демона, background service, автозапуска и push при закрытом приложении в P0/P1 нет. Если продукт этого потребует — это отдельный эпик и другой риск-профиль.

### 3.10. Разобранный пример «до восхода»

Сценарий:

- Игровое время: День 2, 04:00 (`minute = 1680`).
- Рассвет: День 2, 06:00 (`deadlineGameMinute = 1800`).
- Authored timer `dawn-patrol`: reminder за 120 игровых минут до deadline, due = 1680, expiry = 1800.
- Шаблон: «До рассвета осталось {remaining}, поторопись, герой.»

Что происходит:

1. В 04:00 scheduler забирает timer и рендерит `remaining = 1800 − 1680 = 120` → «2 часа».
2. Игрок уходит в бой на 30 игровых минут, но бой не двигает game clock. Уведомление уже delivered; повторно не приходит.
3. Если бы бой был смоделирован как story-advance на 30 минут (в P0 бой время не двигает), при `combat.end` доставка была бы в 04:30 с `remaining = 90` → «1 час 30 минут».
4. Если игрок делает долгий отдых с 04:00 до 12:00, due и expiry уже прошли → `expired`. Игрок видит «Пропущено: до рассвета» в inbox, а не ложное «осталось 2 часа».
5. Если игрок сдвигает время на 04:30, уведомление доставляется с корректным остатком. Текст не был «зашит» в момент планирования.

Именно поэтому квестовые таймеры рендерят текст в момент доставки, а не хранят готовую строку.

## 4. Контракт `ScheduledNotification`

### 4.1. Поля

| Поле | Тип / ограничение | Назначение |
|---|---|---|
| `id` | UUID, назначает main | Идемпотентность доставки и ack |
| `sessionId` | строка 1…100 | Scope кампании |
| `kind` | `ai.push`, `quest.timer`, `system`, `combat.digest`, `digest`, `meta.reminder` | Поведение и шаблон |
| `title` | 1…120, plain text | Заголовок toast/inbox |
| `body` | 1…1000, plain text | Текст; для шаблонов рендерится при доставке |
| `clock` | `game` или `real` | Какая шкала авторитетна |
| `dueGameMinute` | int ≥ 0, null для real | Абсолютный due в игровых минутах |
| `dueAtUtc` | ISO UTC, null для game | Абсолютный due в реальном времени |
| `status` | `pending`, `deferred`, `claimed`, `delivered`, `expired`, `cancelled`, `failed` | Состояние доставки |
| `importance` | `low`, `normal`, `high`, `critical` | Канал и приоритет |
| `dedupeKey` | null или 1…120, нормализованный | Защита от дублей |
| `expiresAt` | null или размеченный объект: game-минута / real-UTC; clock совпадает с `clock` | Момент, после которого не показывать |
| `relatedEntity` | null или `{type, id, label?}`; type: `quest`, `npc`, `location`, `item`, `journal`, `combat` | Навигация из inbox |
| `payload` | JSON ≤ 4 КБ, схема по kind | `timerId`, `deadlineGameMinute`, `directiveId`, `notificationIds` и т.п. |
| `source` | `ai`, `engine`, `quest`, `user` | Кто инициировал |
| `directiveId` | null или строка | Идемпотентность AI-турна |
| `createdAtUtc` | ISO UTC | Сортировка и аудит |
| `updatedAtUtc` | ISO UTC | Диагностика |
| `claimedAtUtc` | ISO UTC / null | Lease |
| `claimToken` | UUID / null | Защита от чужого ack |
| `deliveredAtUtc` | ISO UTC / null | Факт доставки |
| `deliveredChannel` | `toast`, `inbox`, `critical`, `digest`, `os` / null | Куда доставлено |
| `readAtUtc` | ISO UTC / null | Badge |
| `acknowledgedAtUtc` | ISO UTC / null | Critical «Понятно» |
| `attempts` | int 0…3 | Retry |
| `lastErrorCode` | null или короткий код | Диагностика failed |
| `deferredByCombatId` | null или id боя | Deferral |
| `digestId` | null или id digest | Группировка |

В SQLite `dueGameMinute`/`dueAtUtc` и `expiresAt` раскладываются в отдельные колонки, но публичный контракт остаётся одним размеченным объектом. Это упрощает валидацию и не размазывает clock по двум полям.

### 4.2. Статусы и переходы

| Из | В | Кто | Условие |
|---|---|---|---|
| `pending` | `claimed` | scheduler | due наступил, бой не активен или critical |
| `pending` | `deferred` | scheduler | due наступил, бой активен, non-critical |
| `deferred` | `claimed` | scheduler | бой закончился, не истекло |
| `claimed` | `delivered` | renderer ack / OS adapter | token совпал |
| `claimed` | `pending` | recovery | lease истёк, attempts < 3 |
| `claimed` | `failed` | recovery | attempts = 3 |
| `pending` / `deferred` | `expired` | scheduler | expiry/max lateness наступил |
| `pending` / `deferred` | `cancelled` | user/quest | явная отмена |
| `delivered` | — | — | Дальше только `readAtUtc` / `acknowledgedAtUtc` |

`delivered` — терминальный статус доставки. Непрочитанное — это `delivered` с `readAtUtc = null`. Critical-модалка — `delivered` с `acknowledgedAtUtc = null`.

### 4.3. Валидация

- Ровно один due: game → `dueGameMinute` задан, `dueAtUtc` null; real → наоборот.
- `expiresAt` того же clock, что due; `expiresAt >= due`.
- `kind = quest.timer` требует `payload.timerId` и `payload.deadlineGameMinute`.
- `kind = combat.digest` или `digest` требует непустой `payload.notificationIds`, все id существуют.
- `source = ai` запрещает `critical` и `clock = real`; требует `directiveId`.
- `dedupeKey` обязателен для `quest.timer`, `system`, `meta.reminder`; для `ai.push` может быть выведен движком.
- Текст: plain text, без HTML; control chars кроме `\n` и `\t` вырезаются/отклоняются; длины по таблице.
- `payload` не содержит секретов, API-ключей, заголовков, URL с credentials; сериализуется в ≤ 4 КБ.
- `relatedEntity.id` для AI проверяется по allowlist текущей сцены.

### 4.4. `GameClock`

- `minute`: int ≥ 0.
- `version`: 1 (для будущих изменений).
- `lastAdvancedAtUtc`: ISO UTC, аудит, не участвует в расчётах.
- `lastReason`: один из reason'ов advance.
- День/время — производные, не хранятся.
- Календарные месяцы/годы — P1, не входят в P0.

### 4.5. `QuestTimerDefinition`

Authored-контент, не AI-текст:

| Поле | Назначение |
|---|---|
| `id` | стабильный id таймера |
| `questId` | к какому квесту привязан |
| `title` | заголовок уведомления |
| `template` | текст с `{quest}`, `{deadline}`, `{remaining}`, `{location}` |
| `durationGameMinutes` | длительность от старта до deadline |
| `remindBeforeGameMinutes` | за сколько до deadline напомнить (P0 — один offset) |
| `startWhen` | `quest.accepted`, `scene.enter`, `manual`, `ai` |
| `importance` | важность; `critical` разрешён только здесь и в engine |
| `expiresAfterGameMinutes` | переопределение expiry; по умолчанию deadline |
| `aiCanStart` | можно ли активировать директивой `quest.timer` |
| `relatedEntity` | ссылка на квест/локацию |

Таймер — это набор строк `ScheduledNotification`, а не отдельная state-machine. P0: один reminder на таймер. P1: несколько offsets (за день, за час, в deadline).

### 4.6. `NotificationSettings`

- `enabled`: bool, default true.
- `toastImportance`: low false, normal true, high true, critical true.
- `inboxImportance`: все true; critical нельзя полностью отключить.
- `combatMode`: `defer-non-critical` default; `digest` true; `criticalBanner` true.
- `toastDurationMs`: 6000 default, 4000…15000.
- `maxToasts`: 3 default, 1…5.
- `dedupeWindowGameMinutes`: 1440 default.
- `dedupeWindowRealMinutes`: 1440 default.
- `realClockEnabled`: false default (P1).
- `osNotifications`: false default (P1).
- `sound`: false default (P1).
- `retentionDays`: 90 default.
- Хранение: таблица `settings`, ключ `notifications.v1`; невалидное значение → defaults + диагностический лог, приложение не падает.

## 5. UI/UX

### 5.1. Часы и отдых

- В topbar — компактная кнопка «День 2 · 04:10». Она открывает popover с:
  - «Короткий отдых · +1 час»;
  - «Долгий отдых · +8 часов»;
  - пояснением «Игровое время идёт только через отдых, переходы и сюжет».
- В бою кнопка disabled с tooltip «Во время боя время не идёт».
- Долгий отдых — с подтверждением. После dispatch часы обновляются сразу; ошибка показывается в popover, не в глобальном alert.
- Popover закрывается по Escape и клику вне; фокус возвращается на кнопку.
- Никакого «ручного сдвига на любое число минут» в UI P0. `manual`/`story` — только через движок/дев-инструмент.

### 5.2. Toast

- Позиция: top-right, `top: 64px`, `right: 16px`, ширина 360 px (на 1280 — 340 px).
- Максимум 3 одновременно; остальные ждут в очереди.
- Время жизни 6 с; пауза на hover, на focus внутри toast и когда `document.hidden`; после возврата — остаток времени.
- Закрытие крестиком; клик по телу открывает inbox/item и помечает read.
- Critical не попадает в toast-стек: modal или боевой баннер.
- `role="status"`, `aria-live="polite"`; ошибка доставки — `role="alert"`.
- Не крадёт фокус. При reduced motion анимация отключается, таймер остаётся.
- Если due-уведомлений больше 3, лишние не создают toast'ы: badge + inbox; при catch-up — одна сводка.

### 5.3. Inbox

- Кнопка в нижней части левого rail, рядом с настройками; badge с числом непрочитанных, `99+`.
- `aria-label`: «Уведомления, 3 непрочитанных».
- Drawer справа: ширина 380 px (1280 — 360 px), высота от topbar до низа, внутренний скролл, без скролла страницы.
- Табы: «Непрочитанные» / «Все». Сортировка по `createdAtUtc` desc.
- Элемент: иконка kind, title, body в 2 строки, время, importance-метка, точка unread.
- Для game-уведомлений время показывается как «День 2 · 04:00»; для real — локальное «20 ноя, 14:32». Сортировка при этом остаётся по реальному созданию.
- Digest — обёртка: badge считает оригиналы, не digest; digest считается прочитанным, когда прочитаны все оригиналы.
- Действия: «Прочитать», «Прочитать все», «Открыть» (переход к relatedEntity).
- В бою вместо содержимого deferred — строка «N отложено до конца боя», без раскрытия текста.
- Пустое состояние: «Пока тихо. Мастер предупредит, если что-то случится».
- Ошибка загрузки — inline alert + «Повторить».
- Escape, focus trap, возврат фокуса на bell.

### 5.4. Critical

- Вне боя: modal 480 px, `role="alertdialog"`, `aria-modal="true"`, заголовок, тело, related link, кнопка «Понятно».
- Один modal за раз; остальные critical ждут в очереди.
- Нет auto-dismiss. Escape не закрывает critical; подтверждение — только кнопкой «Понятно».
- После ack — фокус возвращается туда, где был до открытия.
- В бою: компактный баннер bottom-center над нижней панелью, одна строка + «Понятно», без modal и без перекрытия инициативы.
- Unacked critical после перезапуска показывается один раз за сессию, не на каждом tick.
- Critical от AI невозможен; только engine/quest.

### 5.5. Настройки важности

- Секция в существующем SettingsPanel или отдельная панель из inbox (шестерёнка).
- Матрица importance × channel: toast / inbox / (P1 OS).
- Боевой режим: «копить non-critical» (default) / «не показывать ничего, кроме critical».
- Duration, max toast, dedupe windows, retention.
- P1-переключатели (real clock, OS, sound) показываются disabled с пометкой «позже», чтобы не обещать функциональность.
- Сохранение live, с валидацией и «Сбросить к defaults». Critical нельзя убрать из inbox.
- На 1366×768 панель скроллится внутри, страница — нет.

### 5.6. 1366×768 и доступность

- Topbar 48 px; toast top 64; inbox 380 × `calc(100vh − 48px)`; modal 480 px; всё в пределах viewport.
- 1280×720: те же правила, drawer 360, toast 340. Ниже 900 — ToM, как в общем UI.
- Страница не скроллится; скролл только внутри inbox/settings.
- Keyboard-only: bell → drawer → tab → item → open → Escape → bell. Toast можно закрыть, но фокус туда не уходит.
- `prefers-reduced-motion` отключает slide/fade; таймер не меняется.
- Importance не только цветом: иконка + текстовая метка.
- Screen reader: badge count, unread count, «критическое уведомление», «отложено до конца боя».
- Контраст текста ≥ 4.5:1; focus-visible не убирается.
- 200 % zoom: функциональность сохраняется за счёт внутреннего скролла; полный reflow ниже 900 не обещаем.

## 6. Эпики и задачи

### 6.1. Сводка

| Эпик | P0 | P1 | P0 days | P1 days |
|---|---:|---:|---:|---:|
| N0. Контракты | 2 | 0 | 0,75 | 0 |
| N1. Игровые часы | 3 | 0 | 2,00 | 0 |
| N2. Scheduler | 4 | 1 | 2,00 | 0,25 |
| N3. Persistence/catch-up | 5 | 2 | 2,50 | 0,75 |
| N4. IPC/UI | 7 | 1 | 3,75 | 0,25 |
| N5. Combat deferral | 3 | 0 | 1,25 | 0 |
| N6. AI/quest timers | 5 | 1 | 2,75 | 0,25 |
| N7. OS notifications | 0 | 3 | 0 | 1,25 |
| **Итого** | **29** | **8** | **15,00** | **2,75** |

Оценки — ideal dev-days без встреч, ревью и переключений. Для планирования добавить 20 % буфера.

---

### N0 — Контракты

**Цель.** Зафиксировать один валидируемый язык уведомлений и настроек до появления SQL и UI.

**Границы.** Только схемы, типы, инварианты, defaults. Без scheduler, БД и компонентов.

**Выход.** Контракты проходят round-trip, отклоняют неоднозначные due/expiry, не ломают старые снапшоты.

#### N0-01 — Контракт `ScheduledNotification`

**P0 · 0,5 dev-day · deps: —**

**Цель.** Одна Zod-схема для всех kind'ов, статусов, clock, dedupe, expiry, relatedEntity и payload.

**Файлы.** `src/shared/contracts.ts`, `tests/shared/notifications.test.ts` (новый).

**Acceptance.**
- Схема отклоняет: оба due-поля, ни одного due-поля, due/expiry с разными clock, `due > expiry`, неизвестный kind/status/importance, пустой title/body, body > 1000, payload > 4 КБ.
- `source = ai` + `importance = critical` отклоняется; `source = ai` + `clock = real` отклоняется.
- `quest.timer` без `timerId`/`deadlineGameMinute` отклоняется; `combat.digest`/`digest` с пустым `notificationIds` отклоняется.
- Валидный объект проходит parse → JSON → parse без потерь.
- Экспортированы типы `ScheduledNotification`, `ScheduledNotificationKind`, `NotificationStatus`, `NotificationImportance`, `NotificationSource`, `NotificationReceipt`.

**Тесты.** Таблица valid/invalid fixtures; границы длин; round-trip; clock mismatch; payload limit.

#### N0-02 — `NotificationSettings` и сервис настроек

**P0 · 0,25 dev-day · deps: N0-01**

**Цель.** Настройки каналов/важности/боя/дедупа с безопасными defaults и merge частично сохранённого значения.

**Файлы.** `src/shared/contracts.ts`, `src/main/services/notifications/settingsService.ts` (новый), `tests/notifications/settings.test.ts`.

**Acceptance.**
- Defaults из раздела 4.6; `maxToasts` 1…5, `toastDurationMs` 4000…15000, dedupe/retention ≥ 0.
- Частичный объект из `settings.get('notifications.v1')` мержится с defaults; неизвестные ключи игнорируются.
- Битое значение → defaults + один warning, без исключения.
- Critical всегда остаётся хотя бы в inbox.
- Сервис умеет `get`, `save`, `reset`; сохранение валидирует и возвращает нормализованный объект.

**Тесты.** Defaults, partial merge, corrupt JSON, invalid ranges, critical invariant, save/reload.

---

### N1 — Игровые часы

**Цель.** Авторитетное игровое время, которое двигается только через движок и переживает перезапуск.

**Границы.** Часы, rest/advance intents, минимальный UI часов. Календарные месяцы, погода и сезоны — нет.

**Выход.** Игрок может сделать короткий/долгий отдых; время монотонно; старый снапшот загружается.

#### N1-01 — `gameClock` в `GameSnapshot`

**P0 · 0,5 dev-day · deps: N0-01**

**Цель.** Добавить абсолютные игровые минуты в снапшот с обратной совместимостью.

**Файлы.** `src/shared/contracts.ts`, `src/shared/gameTime.ts` (новый, чистые форматтеры), `src/content/seed.ts`, `src/renderer/mock/mockApi.ts` (fixture), `tests/core/gameClock.test.ts`, `tests/storage/snapshots.test.ts`.

**Acceptance.**
- `GameClock` содержит `minute`, `version`, `lastAdvancedAtUtc`, `lastReason`.
- Новый seed: День 1, 08:00, `minute = 480`.
- Старый снапшот без `gameClock` парсится с default 480; сохранение и повторная загрузка не меняют значение.
- Форматирование: 0 → «День 1 · 00:00», 479 → «День 1 · 07:59», 480 → «День 1 · 08:00», 1440 → «День 2 · 00:00».
- Отрицательные и дробные минуты отклоняются.
- В `gameTime` нет `Date`, `Intl` и зависимости от таймзоны; только целочисленная арифметика.

**Тесты.** Границы 0/1439/1440/10080; старый снапшот; round-trip; locale-format ru.

#### N1-02 — `time.advance` и `time.rest`

**P0 · 1,0 dev-day · deps: N1-01**

**Цель.** Единственный способ двигать игровое время — валидированный intent в транзакции.

**Файлы.** `src/shared/contracts.ts`, `src/core/engine.ts`, `src/core/character.ts` (reuse `restoreResources`), `src/main/services/gameService.ts` (event payload), `src/renderer/mock/mockApi.ts` (browser-dev intent), `tests/core/timeAdvance.test.ts`, `tests/core/engine.test.ts`.

**Acceptance.**
- `time.advance`: `minutes` 1…10080; reason из списка; note ≤ 300; clock только растёт.
- `time.rest`: short = +60 и восстановление short-ресурсов; long = +480, полное HP, spell slots, short/long-ресурсы. Правила восстановления берутся из core, не дублируются.
- В активном бою оба intent'а отклоняются с понятной ошибкой; состояние и часы не меняются.
- Событие `events` содержит `from`, `to`, `reason`, `minutes`; seq и снапшот сохраняются атомарно.
- После перезапуска часы и ресурсы совпадают с последним снапшотом.
- Нет `time.set`, нет отрицательных значений, нет тика по таймеру.

**Тесты.** Границы 1/10080/10081; reason'ы; combat rejection; short/long restore; event payload; restart; два advance подряд.

#### N1-03 — Часы и отдых в UI

**P0 · 0,5 dev-day · deps: N1-02**

**Цель.** Игрок видит время и может запустить отдых без ручного ввода минут.

**Файлы.** `src/renderer/components/WorldClock.tsx` (новый), `src/renderer/components/Layout.tsx`, `src/renderer/App.tsx`, `src/renderer/components/WorldClock.css`, `src/renderer/hooks/useGame.ts`.

**Acceptance.**
- В topbar кнопка «День N · HH:MM»; обновляется после каждого dispatch.
- Popover: short rest +1 ч, long rest +8 ч с подтверждением; ошибки inline.
- В бою кнопки disabled с объяснением.
- Escape/клик вне закрывают; фокус возвращается на кнопку.
- На 1366×768 popover не выходит за viewport и не двигает layout.
- Никакого ручного ввода произвольных минут в P0.

**Тесты.** Unit форматтера; store dispatch mock; ручной keyboard-only чек-лист; скриншот 1366×768.

---

### N2 — SchedulerService

**Цель.** Один main-сервис, который знает, когда уведомление due, и выдаёт его ровно один раз в пределах процесса.

**Границы.** Без UI и без AI-валидатора. Scheduler не читает renderer и не зависит от React.

**Выход.** Immediate/delayed работают; tick сериализован; claim/ack не дают дублей; есть точка подключения к game commit.

#### N2-01 — Lifecycle, tick, single-flight

**P0 · 0,5 dev-day · deps: N0-01, N3-01**

**Цель.** Каркас сервиса с инъекцией часов и предсказуемым порядком due-выборки.

**Файлы.** `src/main/services/notifications/schedulerService.ts` (новый), `src/main/services/notifications/types.ts` (новый), `tests/notifications/scheduler.test.ts`.

**Acceptance.**
- `start()` идемпотентен; `stop()` снимает таймеры и не оставляет висящих promise.
- Tick single-flight: повторный вызов во время работы ставит флаг «ещё раз», а не запускает второй проход.
- Выборка: `status = pending`, due ≤ now по своему clock; сортировка importance desc, due asc, created asc; batch ≤ 5.
- Пустой tick не пишет в БД и не эмитит событие.
- Часы (`now`, `gameMinute`) инжектируются; в сервисе нет прямых `Date.now()`/`new Date()` вне адаптера.
- 500 pending: p95 tick < 20 мс на локальной машине.

**Тесты.** Fake clock; concurrent tick; порядок; batch; start/stop; пустой tick; perf smoke.

#### N2-02 — `schedule`: immediate и delayed, receipt

**P0 · 0,5 dev-day · deps: N2-01, N3-01**

**Цель.** Единая точка постановки уведомления для AI, квестов и системы.

**Файлы.** `src/main/services/notifications/schedulerService.ts`, `src/shared/contracts.ts`, `tests/notifications/schedule.test.ts`.

**Acceptance.**
- `schedule(input)` валидирует, вычисляет due, дедуплицирует, вставляет строку и возвращает receipt: `{ id, status, deduplicated, suppressed, dueGameMinute/dueAtUtc }`.
- Immediate: `due = current game minute`, `delay = 0`; строка вставлена до любого события.
- Delayed: `due = current + delay`; delay 0…43200 для game/AI.
- Дубликат возвращает существующий id, новую строку не создаёт (базовая проверка; конкурентный/cooldown-случай закрывает N3-02).
- Невалидный вход → типизированная ошибка, строки нет.
- Если renderer не готов, событие не эмитится; строка остаётся pending.
- Ошибка вставки не оставляет частичного состояния.

**Тесты.** Immediate insert-before-emit spy; delay границы; duplicate; invalid; not-ready; storage error.

#### N2-03 — Post-commit hook и combat source

**P0 · 0,5 dev-day · deps: N2-01, N1-02**

**Цель.** Scheduler видит только committed state и реагирует на продвижение времени/бой без polling.

**Файлы.** `src/main/services/gameService.ts`, `src/main/services/index.ts`, `src/main/index.ts`, `tests/notifications/gameHook.test.ts`.

**Acceptance.**
- `GameService` получает опциональный listener commit'а; вызывается после успешной транзакции, с `{ snapshot, intent, seq }`.
- Rollback/ошибка reducer'а → listener не вызывается.
- Listener не может сломать dispatch: его исключение логируется и не откатывает игру.
- Scheduler tick запускается на `time.advance`/`time.rest`, `combat.end` и смену сессии; на обычный `dice.roll` — не обязан.
- `createServices` собирает scheduler, settings, repository и game; `main/index.ts` стартует и останавливает его.
- Есть `dispose`/unsubscribe, повторный `start` не дублирует listeners.

**Тесты.** Spy order commit→tick; rollback; listener throw; combat end; unsubscribe.

#### N2-04 — Claim, lease, ack, retry

**P0 · 0,5 dev-day · deps: N2-01, N3-01**

**Цель.** At-least-once доставка без дублей в одном процессе и с восстановлением после падения.

**Файлы.** `src/main/services/notifications/schedulerService.ts`, `src/storage/repositories.ts`, `src/shared/contracts.ts`, `tests/notifications/delivery.test.ts`.

**Acceptance.**
- Claim — одна транзакция `pending/deferred → claimed` с уникальным `claimToken`.
- Событие в renderer содержит batch и token; повторный claim того же id невозможен.
- ack с верным token → `delivered` + `deliveredAtUtc` + channel; повторный ack идемпотентен.
- ack с чужим/просроченным token отклоняется без изменения строки.
- Lease 20 с; истёкший claim → `pending`, `attempts + 1`; после 3 — `failed`.
- Падение процесса не оставляет «вечный claimed»: recovery при старте.
- Exactly-once не обещается; renderer дедуплицирует по id.

**Тесты.** Concurrent claim; ack; wrong token; lease expiry; attempts→failed; restart recovery; duplicate ack.

#### N2-05 — Real-clock канал (P1)

**P1 · 0,25 dev-day · deps: N2-01, N2-04**

**Цель.** Мета-напоминания по реальному времени без влияния на игровой мир.

**Файлы.** `src/main/services/notifications/schedulerService.ts`, `src/main/index.ts` (`powerMonitor`), `tests/notifications/realClock.test.ts`.

**Acceptance.**
- Интервал 30 с; точность ±30 с; нет накопления дрейфа.
- `powerMonitor.resume` вызывает tick.
- `source = ai` с `clock = real` отклоняется.
- При закрытом приложении доставки нет; после запуска — catch-up unexpired.
- P0-настройка `realClockEnabled = false`; канал выключен, пока пользователь не включит.

**Тесты.** Fake timers; resume; delay; closed gap; AI rejection.

---

### N3 — Persistence, catch-up, expiry, dedupe

**Цель.** Уведомление переживает падение, перезапуск и длинный отдых; дубликаты и просрочка решаются в БД, а не в UI.

**Границы.** SQL, статусы, индексы, recovery. Без scheduler-алгоритма и UI.

**Выход.** Миграция v2 применяется к существующей БД; constraint'ы держат инварианты; catch-up не теряет и не дублирует.

#### N3-01 — Миграция v2 и `NotificationRepository`

**P0 · 0,75 dev-day · deps: N0-01**

**Цель.** Таблица уведомлений с constraint'ами, индексами и типизированным репозиторием.

**Файлы.** `src/storage/migrations.ts`, `src/storage/types.ts`, `src/storage/repositories.ts`, `src/storage/index.ts`, `tests/storage/notifications.test.ts`.

**Acceptance.**
- Forward-only migration v2; существующая v1 БД открывается, данные не теряются.
- Таблица `scheduled_notifications` со всеми полями раздела 4.1; JSON-поля валидируются Zod при чтении.
- CHECK: ровно один due по clock; expiry того же clock; `due <= expiry`; допустимые status/importance/kind.
- Partial unique index на `(session_id, dedupe_key)` где status in (`pending`,`claimed`,`deferred`).
- Индексы: `(status, due_game_minute)`, `(status, due_at_utc)`, `(session_id, created_at_utc desc)`.
- Репозиторий: insert, get, listInbox (cursor), listDue, claim, ack, read, cancel, expire, recoverStale, countPendingBySource.
- Битые строки → `StorageCorruptionError`, не «тихий» пропуск.
- `createStorage` отдаёт `notifications` в фасаде.

**Тесты.** Migration v1→v2; constraints; partial unique; round-trip; cursor; corruption; claim SQL; index presence.

#### N3-02 — Дедупликация

**P0 · 0,5 dev-day · deps: N3-01, N2-02**

**Цель.** Один смысл — одно активное уведомление; повтор после доставки — только по cooldown.

**Файлы.** `src/main/services/notifications/schedulerService.ts`, `src/storage/repositories.ts`, `tests/notifications/dedupe.test.ts`.

**Acceptance.**
- Нормализация ключа: trim, lowercase, collapse whitespace, max 120.
- Два параллельных schedule с одним ключом → одна строка; второй receipt `deduplicated`.
- Pending + новый high → importance повышается; текст/ due не перезаписываются.
- Delivered в пределах cooldown → suppress, без строки; после cooldown — новая строка.
- Разные session не конфликтуют.
- SQLite constraint race ловится и превращается в `deduplicated`, не в 500.
- AI replay того же `directiveId` не создаёт дубль.

**Тесты.** Concurrent; cooldown game/real; normalization; importance merge; different session; replay.

#### N3-03 — Expiry и «пропущено»

**P0 · 0,5 dev-day · deps: N3-01, N1-01**

**Цель.** Просроченное не всплывает; critical не теряется молча.

**Файлы.** `src/main/services/notifications/schedulerService.ts`, `src/storage/repositories.ts`, `tests/notifications/expiry.test.ts`.

**Acceptance.**
- Expiry проверяется до claim, идемпотентно.
- `due == expiry` — доставляется; `now > expiry` — expired.
- Дефолты expiry из 3.7; явный expiry может быть короче; длиннее max lateness для non-critical обрезается.
- Game expiry считается по game clock, real — по UTC; смешивание невозможно.
- Expired не эмитится, не попадает в badge; в inbox — свёрнутая группа «Пропущено».
- Critical expired/просроченный max lateness остаётся видимым как «Пропущено», без modal.
- Долгий отдых, перескочивший deadline, не показывает stale-текст.

**Тесты.** Boundary; long rest; real; critical; idempotent expiry; max lateness.

#### N3-04 — Catch-up при старте и `notifications:ready`

**P0 · 0,5 dev-day · deps: N2-04, N3-03, N4-01**

**Цель.** Ничего не потерять между запуском main и подпиской renderer; не доставить до готовности UI.

**Файлы.** `src/main/services/notifications/schedulerService.ts`, `src/main/index.ts`, `src/main/ipc.ts`, `tests/notifications/catchUp.test.ts`.

**Acceptance.**
- Scheduler стартует, но не эмитит до `notifications:ready`.
- `ready` идемпотентен: повторный вызов не дублирует доставку; возвращает unread list, settings, clock.
- После `ready` — один catch-up tick.
- Game due доставляется только если clock реально сдвинулся; закрытое приложение само время не двигает.
- >3 due — доставляется `digest` (не `combat.digest`) + inbox, не пачка toast'ов.
- Expired пропускается; critical unacked показывается один раз за сессию.
- После ack и перезапуска повторно не показывается; после падения до ack — повторно один раз.
- Тест «100 перезапусков» без потерь и без роста дублей.

**Тесты.** Integration с in-memory SQLite; restart; crash before/after ack; double ready; large catch-up; expired mix.

#### N3-05 — Recovery и terminal failure

**P0 · 0,25 dev-day · deps: N2-04**

**Цель.** Не зависать в `claimed` и не retry'ить вечно.

**Файлы.** `src/main/services/notifications/schedulerService.ts`, `src/storage/repositories.ts`, `tests/notifications/recovery.test.ts`.

**Acceptance.**
- При старте все `claimed` старше lease возвращаются в `pending`, attempts + 1.
- attempts = 3 → `failed`, `lastErrorCode`; failed не эмитится, виден в inbox с пометкой.
- Recovery не трогает `delivered`/`expired`/`cancelled`.
- Нет бесконечного цикла claim→timeout→claim.
- Ручной retry failed — P1, не P0.

**Тесты.** Stale claim; attempts; restart; terminal state; no loop.

#### N3-06 — Retention и compaction (P1)

**P1 · 0,25 dev-day · deps: N3-01**

**Цель.** БД не растёт бесконечно.

**Файлы.** `src/storage/repositories.ts`, `src/main/services/notifications/schedulerService.ts`, `tests/storage/retention.test.ts`.

**Acceptance.**
- Раз в сутки удаляются delivered/expired старше `retentionDays` (90) или сверх 500 строк.
- Unread и critical не удаляются по возрасту в P1.
- Удаление батчами, в транзакции; ошибка не ломает tick.
- Размер БД на 1000 уведомлений < 5 МБ.

**Тесты.** Retention cutoff; unread protection; batch; idempotent.

#### N3-07 — Delivery audit (P1)

**P1 · 0,5 dev-day · deps: N3-01, N4-01**

**Цель.** Уметь доказать, что доставка была один раз, и найти источник дубля.

**Файлы.** `src/storage/migrations.ts` (v3), `src/storage/repositories.ts`, `tests/storage/deliveryAudit.test.ts`.

**Acceptance.**
- Таблица `notification_deliveries`: notification_id, attempt, channel, emitted_at, acked_at, error_code.
- Одна строка на emission; ack обновляет строку.
- Запрос «одно уведомление → все доставки» для диагностики.
- Нет текста уведомления и секретов в audit.
- Retention audit — 30 дней.

**Тесты.** Emission/ack; duplicate detection; retention; FK/cascade.

---

### N4 — IPC и renderer

**Цель.** Доставить событие в UI без потерь, показать toast/inbox/critical и вернуть ack.

**Границы.** In-app. OS — N7. Без AI-валидатора.

**Выход.** Renderer подписан один раз, рукопожатие ready, duplicate event не дублирует UI, badge и ack работают.

#### N4-01 — IPC-каналы и preload event bridge

**P0 · 0,5 dev-day · deps: N0-01, N3-01**

**Цель.** Типизированный invoke + единственный main→renderer канал с валидацией.

**Файлы.** `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/ipc.ts`, `src/main/index.ts`, `tests/notifications/ipc.test.ts`.

**Acceptance.**
- Каналы: `notifications:ready`, `list`, `ack`, `read`, `cancel`, `get-settings`, `save-settings`; события: `notifications:due`, `notifications:changed`, `notifications:settings-changed`.
- `ready` возвращает `{ items, settings, clock }`.
- Все входящие аргументы и исходящие payload'ы валидируются Zod; ошибка — короткое сообщение, без stack/секретов.
- `preload` даёт `subscribe(listener)` с unsubscribe; не отдаёт `ipcRenderer` и не позволяет произвольные каналы.
- Событие принимается только от main window; чужой sender отклоняется.
- До `ready` события не теряются: они остаются в БД и приходят в ответе ready/catch-up.
- Ошибка ack не роняет renderer.

**Тесты.** Fake registrar; valid/invalid payload; unknown sender; unsubscribe; ready shape; error sanitization.

#### N4-02 — Renderer store и `NotificationHost`

**P0 · 0,5 dev-day · deps: N4-01**

**Цель.** Одно подписанное состояние на всё приложение; dedupe по id; ack/read; badge.

**Файлы.** `src/renderer/store/notificationStore.ts` (новый), `src/renderer/hooks/useNotifications.ts` (новый), `src/renderer/components/NotificationHost.tsx` (новый), `src/renderer/App.tsx`, `tests/renderer/notificationStore.test.ts`.

**Acceptance.**
- Одна подписка за жизнь приложения; `ready` вызывается один раз; повторный mount не дублирует.
- Событие с уже известным id игнорируется.
- ack отправляется один раз на id+channel; повторный ack не ломает.
- read обновляет badge оптимистично; ошибка откатывает.
- Critical unacked хранится отдельно от toast-очереди.
- Нет setState после unmount; ошибка подписки показывается один раз, не в цикле.
- Store не импортирует Node/Electron.

**Тесты.** Fake API; duplicate event; ack once; read rollback; badge; unmount; settings reload.

#### N4-03 — Toast stack

**P0 · 0,75 dev-day · deps: N4-02, N0-02**

**Цель.** Аккуратные 3 toast'а с паузой и доступностью, без флуда.

**Файлы.** `src/renderer/components/NotificationToaster.tsx` (новый), `src/renderer/components/Notifications.css` (новый), `src/renderer/components/NotificationHost.tsx`.

**Acceptance.**
- Максимум 3 видимых; 4-й ждёт; очередь по importance, затем FIFO.
- 6 с (настройка); пауза на hover/focus/`document.hidden`; resume с остатком.
- Крестик, клик по телу, клавиатурный доступ; фокус не крадётся.
- `role="status"`, `aria-live="polite"`; ошибка — `role="alert"`.
- Reduced motion отключает анимацию, не таймер.
- Critical не попадает сюда.
- На 1366×768 и 1280×720 toast не выходит за viewport, не перекрывает composer.
- Таймеры очищаются при unmount.

**Тесты.** Fake timers: 4-й ждёт; pause/resume; dismiss; height; reduced motion (manual).

#### N4-04 — Inbox drawer и badge

**P0 · 0,75 dev-day · deps: N4-02**

**Цель.** Durable история, unread badge, фильтры, переход к сущности.

**Файлы.** `src/renderer/components/NotificationInbox.tsx` (новый), `src/renderer/components/Layout.tsx`, `src/renderer/components/Notifications.css`, `src/renderer/App.tsx`.

**Acceptance.**
- Bell в rail footer с badge; `aria-label` с числом; 99+; digest не добавляет +1, badge считает оригиналы.
- Drawer 380 px, full height, tabs «Непрочитанные/Все», cursor-подгрузка по 50.
- Элемент: kind-иконка, title, body 2 строки, время, importance, unread-точка.
- Game-время показывается игровым, real — локальным; сортировка по createdAtUtc.
- «Прочитать», «Прочитать все», «Открыть»; relatedEntity ведёт в journal/NPC/quest/combat, drawer закрывается.
- В бою — только «N отложено до конца боя», без текста.
- Empty/loading/error состояния; Escape и focus trap; возврат фокуса на bell.
- Нет скролла страницы на 1366×768.

**Тесты.** Store filters; badge; read all; deep link (mock); manual keyboard; combat placeholder.

#### N4-05 — Critical modal/баннер

**P0 · 0,5 dev-day · deps: N4-02, N4-03**

**Цель.** Critical требует подтверждения, но не превращается в спам.

**Файлы.** `src/renderer/components/CriticalNotificationDialog.tsx` (новый), `src/renderer/components/Notifications.css`, `src/renderer/components/NotificationHost.tsx`.

**Acceptance.**
- Вне боя modal 480 px, `role="alertdialog"`, focus trap, «Понятно», возврат фокуса.
- Один modal за раз; очередь critical.
- Нет auto-dismiss; Escape не закрывает, только «Понятно».
- В бою — компактный баннер bottom-center, без modal, с ack.
- Unacked после перезапуска — один показ за сессию.
- Повторное событие того же id не открывает второй modal.
- Critical от AI не приходит (валидатор), UI это не предполагает.

**Тесты.** Queue; ack; Escape; combat branch; re-present once; duplicate id.

#### N4-06 — Настройки уведомлений

**P0 · 0,5 dev-day · deps: N0-02, N4-02**

**Цель.** Пользователь управляет важностью, каналом и поведением в бою.

**Файлы.** `src/renderer/components/NotificationSettings.tsx` (новый), `src/renderer/components/SettingsPanel.tsx`, `src/renderer/store/notificationStore.ts`, `src/renderer/components/Notifications.css`.

**Acceptance.**
- Матрица importance × toast/inbox; critical нельзя убрать из inbox.
- Боевой режим, duration, max toast, dedupe windows, retention.
- P1-переключатели disabled с пометкой.
- Save live с валидацией; ошибка inline; «Сбросить к defaults».
- Настройки применяются к следующему tick/toast без перезапуска.
- Панель скроллится внутри на 1366×768; страница — нет.

**Тесты.** Save/reload; invalid range; critical invariant; reset; next-tick application.

#### N4-07 — Responsive/a11y проверка

**P0 · 0,25 dev-day · deps: N4-03, N4-04, N4-05, N4-06**

**Цель.** Не выпустить красивый, но недоступный или ломающий layout UI.

**Файлы.** `src/renderer/components/Notifications.css`, `src/renderer/components/NotificationToaster.tsx`, `NotificationInbox.tsx`, `CriticalNotificationDialog.tsx`, `docs/phase-6-notifications-backlog.md` (чек-лист).

**Acceptance.**
- 1366×768 и 1280×720: нет page scroll, toast/inbox/modal в viewport.
- Keyboard-only сценарий: bell → inbox → item → open → Escape → bell.
- Screen reader: badge, unread, critical, deferred объявляются.
- Focus-visible, контраст, reduced motion, отсутствие color-only.
- 200 % zoom: функции доступны, внутренний скролл.
- Нет layout shift при появлении toast.

**Тесты.** Ручной чек-лист + скриншоты; axe/DevTools вручную; без нового DOM-тест-раннера.

#### N4-08 — Mock API parity (P1)

**P1 · 0,25 dev-day · deps: N4-01, N4-02**

**Цель.** Browser-dev показывает уведомления и часы без Electron.

**Файлы.** `src/renderer/mock/mockApi.ts`, `src/renderer/mock/notificationFixtures.ts` (новый), `tests/renderer/mockNotifications.test.ts`.

**Acceptance.**
- Mock реализует ready/list/ack/read/settings и subscription.
- Демо-уведомления не используют реальные таймеры в тестах.
- Типы совпадают с `DndApi`; нет Electron-импортов.
- Mock не маскирует ошибки контракта: invalid payload тоже отклоняется.

**Тесты.** Parity types; simulate due; ack; settings; no real timers.

---

### N5 — Combat deferral

**Цель.** Бой не засыпает уведомлениями; после боя игрок получает одну понятную сводку.

**Границы.** Только уведомления. Логика боя, инициатива и ходы не меняются.

**Выход.** Non-critical в бою не видны; critical — баннер; после боя один digest; ничего не потеряно.

#### N5-01 — Политика deferral

**P0 · 0,5 dev-day · deps: N2-03, N3-01**

**Цель.** При активном бое откладывать всё, кроме critical.

**Файлы.** `src/main/services/notifications/schedulerService.ts`, `src/storage/repositories.ts`, `tests/notifications/combatDeferral.test.ts`.

**Acceptance.**
- Источник истины — `snapshot.combat.status === 'active'`; scheduler получает его через game snapshot/commit, не угадывает.
- На tick `low/normal/high` → `deferred`, `deferredByCombatId`; событие не эмитится; badge не растёт.
- `critical` → доставка с channel `critical`; UI показывает баннер.
- Повторные tick'и не меняют статус и не дублируют.
- Deferred не виден в inbox как текст; только счётчик.
- После боя deferred остаются в БД до digest.

**Тесты.** Матрица importance × combat; no emit; critical; idempotent ticks; badge.

#### N5-02 — Post-combat digest

**P0 · 0,5 dev-day · deps: N5-01, N4-03**

**Цель.** Одна сводка вместо N toast'ов; оригиналы не теряются.

**Файлы.** `src/main/services/notifications/schedulerService.ts`, `src/shared/contracts.ts` (`combat.digest`), `src/renderer/components/NotificationInbox.tsx`, `tests/notifications/combatDigest.test.ts`.

**Acceptance.**
- На `combat.end` после commit: валидные deferred собираются в сводку. 1 deferred → доставляется сам оригинал обычным toast, digest не создаётся. 2–20 → создаётся один `combat.digest` с digest-toast. >20 → digest только в inbox, без toast.
- Для digest-случая оригиналы → `delivered`, `deliveredChannel = digest`; digest payload содержит ids.
- Digest: «После боя: N событий», до 5 bullets + «ещё N».
- Inbox группирует оригиналы под digest; badge считает оригиналы, digest не добавляет +1; digest read, когда прочитаны все оригиналы.
- Истёкшие не входят; пустой digest не создаётся.
- Повторный `combat.end` не создаёт второй digest (dedupeKey `combat:<id>`).
- Critical unacked после боя → один modal.

**Тесты.** 0/1/2/5/20/25; expired mix; repeated end; no duplicates; critical.

#### N5-03 — Deferred expiry и cap

**P0 · 0,25 dev-day · deps: N5-01, N3-03**

**Цель.** Длинный бой не выдаёт устаревшую пачку после победы.

**Файлы.** `src/main/services/notifications/schedulerService.ts`, `src/storage/repositories.ts`, `tests/notifications/combatExpiry.test.ts`.

**Acceptance.**
- Deferred проверяется на expiry и на `combat.end`; истёкшее → expired, не в digest.
- Digest cap 20; больше — только inbox summary.
- 100 deferred не создают 100 toast'ов и не растят badge скачком.
- Critical, просроченный в бою, остаётся «Пропущено», без modal.
- Deferred не блокирует обычные non-combat уведомления после боя.

**Тесты.** Long combat; 100 deferred; expiry at end; critical; badge.

---

### N6 — AI-директивы и квестовые таймеры

**Цель.** AI может попросить пуш/таймер, но не может соврать о времени, обойти лимиты или сломать состояние.

**Границы.** Только `notification.push` и `quest.timer`; `encounter.start`/`trade.*` — другие эпики Phase 6.

**Выход.** Валидная директива создаёт уведомление; невалидная — receipt и нарратив без падения; квестовый таймер рендерит корректный остаток.

#### N6-01 — AI response envelope и directive schema

**P0 · 0,25 dev-day · deps: N0-01**

**Цель.** Добавить необязательные директивы в ответ AI, не ломая старый контракт.

**Файлы.** `src/shared/contracts.ts`, `src/shared/ai.ts`, `src/ai/provider.ts`, `src/ai/prompts.ts`, `src/ai/mockProvider.ts`, `tests/ai/directives.test.ts`.

**Acceptance.**
- `AiNarrationResponse` получает `directives` (default `[]`, max 3).
- Старый ответ без `directives` парсится.
- `AiDirective` — union `notification.push` / `quest.timer`; неизвестный type отклоняется/игнорируется с receipt, не роняет нарратив.
- `notification.push`: `text` 1…500 → body, optional `title` (если нет — engine выводит ≤120 из первой строки), `delayMinutes` 0…43200, `importance` low/normal/high, optional `relatedEntity`, optional `dedupeKey`.
- `quest.timer`: только `timerId`; никакого свободного текста.
- `critical`, `clock`, абсолютный `due` в AI-схеме отсутствуют.
- Request получает optional `gameClock` и `allowedEntities`; без них директивы не применяются.

**Тесты.** Old/new response; max 3; unknown type; invalid fields; no critical/clock fields; round-trip.

#### N6-02 — Validator, лимиты, идемпотентность

**P0 · 0,75 dev-day · deps: N6-01, N3-02, N1-01**

**Цель.** Превратить просьбу AI в безопасный `schedule`-вызов или в понятный отказ.

**Файлы.** `src/main/services/notifications/directiveValidator.ts` (новый), `src/main/services/aiDirectorService.ts` (новый), `src/shared/contracts.ts`, `tests/ai/directiveValidator.test.ts`.

**Acceptance.**
- Лимиты: ≤1 notification на турн; <5 активных (pending/deferred/claimed) от AI в сессии; ≤10 за игровой день; ≤1 non-critical push в 20 реальных секунд (anti-spam throttle, не игровое время); delay 0…43200.
- `importance` AI ≤ high; critical → reject.
- `clock` всегда game; `due` вычисляется main; absolute due от AI невозможно.
- `relatedEntity` проверяется по allowlist снапшота/контента; неизвестный id → reject.
- Свободный текст с числами + time units («2 часа», «3 дня») отклоняется: countdown только через authored `quest.timer`.
- `dedupeKey` нормализуется; replay того же `turnId + index` даёт `deduplicated`.
- Receipt: `{ directiveId, status: applied|rejected|deduplicated, code, notificationId? }`; коды стабильны и не содержат текста пользователя.
- Валидатор не пишет в состояние игры и не двигает clock.

**Тесты.** Матрица лимитов; 20s throttle; critical; real; unknown entity; countdown rejection; replay; quota; race.

#### N6-03 — Исполнение `notification.push`

**P0 · 0,5 dev-day · deps: N6-02, N2-02**

**Цель.** Связать AI-ответ с scheduler, сохранив нарратив даже при отказе директивы.

**Файлы.** `src/main/services/aiDirectorService.ts`, `src/main/services/index.ts`, `src/main/ipc.ts`, `src/renderer/store/gameStore.ts`, `tests/ai/notificationPush.test.ts`.

**Acceptance.**
- `ai:narrate` вызывает `aiDirectorService.narrate`, который сначала получает нарратив, затем валидирует/применяет директивы.
- Applied → строка `source = ai`, `directiveId`, receipt с id; duplicate → без новой строки.
- Rejected → нарратив всё равно возвращается; в чате нет технической ошибки; receipt уходит в лог/следующий контекст.
- Immediate в бою → deferred, не ошибка.
- AI не может создать `critical`, изменить clock или state.
- Ошибка scheduler не превращает успешный нарратив в ошибку AI.
- Receipts ограничены (max 3) и не раздувают следующий prompt.

**Тесты.** Applied; rejected; duplicate; combat; scheduler failure; narration preserved; receipts bound.

#### N6-04 — Authored quest timers и `quest.timer`

**P0 · 1,0 dev-day · deps: N1-02, N2-02, N6-01**

**Цель.** Настоящий квестовый таймер с корректным остатком, а не свободный текст AI.

**Файлы.** `src/shared/contracts.ts` (`QuestTimerDefinition`), `src/content/questTimers.ts` (новый), `src/main/services/notifications/questTimerService.ts` (новый), `src/main/services/notifications/directiveValidator.ts`, `src/renderer/mock/mockApi.ts` (fixture), `tests/notifications/questTimer.test.ts`.

**Acceptance.**
- Определение из 4.5; authored, версионируемое, с `template` и `deadlineGameMinute`.
- P0: один demo-таймер `dawn-patrol`: старт День 1 20:00, deadline День 2 06:00, reminder за 120 минут, importance high.
- Таймер создаёт `ScheduledNotification` с `kind = quest.timer`, `source = quest`, `payload.timerId`, `deadlineGameMinute`, `dueGameMinute`, expiry = deadline; при AI-старте заполняется `directiveId` для аудита.
- Body рендерится в момент доставки: 04:00 → «2 часа», 04:30 → «1 час 30 минут», 05:59 → «1 минута», 06:00 → «срок наступил»; 06:01 → expired.
- Если due/expiry прошли (долгий отдых) → expired, текст не рендерится.
- AI `quest.timer` может стартовать только authored timer с `aiCanStart` и без активного дубля; повторный `timerId` в той же сессии → deduplicated, даже если предыдущий delivered/cancelled; явный reset квеста — P1.
- AI не может отменить/изменить deadline/importance.
- Cancel при завершении квеста — P1, пока статус `cancelled` доступен вручную/движком.

**Тесты.** Render at 04:00/04:30/05:59; long rest past deadline; duplicate start; unknown timer; AI forbidden; expiry; persistence.

#### N6-05 — Prompt, receipts, отказоустойчивость

**P0 · 0,25 dev-day · deps: N6-03**

**Цель.** Модель знает контракт и лимиты; сбой AI не ломает игру.

**Файлы.** `src/ai/prompts.ts`, `src/ai/provider.ts`, `src/main/services/aiService.ts`, `src/renderer/store/gameStore.ts`, `tests/ai/prompt.test.ts`, `tests/ai/mvp-smoke.test.ts`.

**Acceptance.**
- System prompt содержит JSON-схему директив, текущий game clock, allowed entity ids, лимиты, запрет absolute time/critical/real, требование не дублировать существующие пуши.
- Prompt явно говорит: «текст с countdown — только через quest.timer; не обещай механику».
- Без `gameClock`/`allowedEntities` директивы не применяются.
- Битый JSON/unknown field/timeout/429 → нарратив error path как сейчас, без падения main.
- Receipts добавляются в следующие facts max 3 и не содержат секретов.
- Бюджет/токены не растут из-за бесконечного retry: максимум один retry на нарратив.

**Тесты.** Prompt snapshot; no clock; malformed JSON; timeout/429; receipt bound; budget.

#### N6-06 — Метрики и kill switch (P1)

**P1 · 0,25 dev-day · deps: N6-03**

**Цель.** Быстро выключить AI-пуши, если они врут или спамят.

**Файлы.** `src/main/services/aiDirectorService.ts`, `src/main/services/notifications/settingsService.ts`, `tests/ai/directiveMetrics.test.ts`.

**Acceptance.**
- Счётчики: applied, rejected по коду, deduplicated, invalid rate за сессию.
- Настройка `aiPushEnabled` (default true) выключает применение `notification.push`, нарратив остаётся.
- Invalid rate > 15 % за 50 директив → warning в лог; автоматическое выключение — опционально, не в P1.
- Логи не содержат полного текста уведомления и секретов.

**Тесты.** Counters; kill switch; log redaction.

---

### N7 — OS-уведомления (P1)

**Цель.** Показать OS-уведомление, только когда приложение живо, но окно не в фокусе.

**Границы.** Никакого фонового процесса, push при закрытом приложении, rich actions и recurrence.

**Выход.** Focus-aware доставка без двойного toast; клик ведёт в inbox.

#### N7-01 — Focus-aware OS adapter

**P1 · 0,5 dev-day · deps: N2-04, N4-01, N4-06**

**Цель.** Один канал на уведомление: либо in-app, либо OS.

**Файлы.** `src/main/services/notifications/osNotifier.ts` (новый), `src/main/services/notifications/schedulerService.ts`, `src/main/window.ts`, `tests/notifications/osNotifier.test.ts`.

**Acceptance.**
- Настройка `osNotifications` default false; без неё — только in-app.
- Окно в фокусе → OS не показывается, идёт toast.
- Окно не в фокусе/minimized → одно OS-уведомление, channel `os`; toast не дублируется при возврате фокуса.
- OS недоступен/запрещён → fallback в in-app, без ошибки пользователю.
- Приложение закрыто → OS не показывается.
- Текст plain, длины ограничены; никаких секретов.
- Rate limit: не более 1 OS за 10 с; остальное в inbox.

**Тесты.** Fake window focus states; opt-in; unsupported; rate; no duplicate; app closed.

#### N7-02 — Click, focus, deep link

**P1 · 0,5 dev-day · deps: N7-01, N4-02**

**Цель.** Клик по OS-уведомлению возвращает в приложение и открывает нужный элемент.

**Файлы.** `osNotifier.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/store/notificationStore.ts`, `tests/notifications/osClick.test.ts`.

**Acceptance.**
- Click → restore/focus окна, открыть inbox/item, пометить read.
- Повторный click не создаёт второй item/toast.
- Dismiss OS → уведомление остаётся unread; badge сохраняется.
- relatedEntity навигация валидируется; неизвестный id открывает inbox, не падает.
- Нет навигации по внешнему URL из OS payload.

**Тесты.** Click; dismiss; duplicate; unknown entity; focus.

#### N7-03 — Платформенная конфигурация

**P1 · 0,25 dev-day · deps: N7-01**

**Цель.** Убрать сюрпризы Windows/macOS/Linux.

**Файлы.** `src/main/index.ts`, `src/main/services/notifications/osNotifier.ts`, `docs/phase-6-notifications-backlog.md`.

**Acceptance.**
- Windows: `app.setAppUserModelId` согласован со shortcut; dev/prod поведение описано.
- macOS: permission request только по действию пользователя; отказ → in-app.
- Linux: отсутствие actions/daemon не ломает fallback.
- Renderer permission handler остаётся `false`; OS-уведомления идут из main, не из web Notification API.
- Ручная матрица проверки приложена к доке.

**Тесты.** Ручная матрица Windows/macOS/Linux; fallback.

## 7. Минимальная версия и что отложить

### 7.1. MVP (первый показ, ≈12,75 ideal dev-days)

Входит:

- N0-01, N0-02;
- N1-01, N1-02, N1-03;
- N2-01…N2-04;
- N3-01…N3-04;
- N4-01…N4-05;
- N5-01, N5-02;
- N6-01, N6-02, N6-03, N6-05.

Что умеет MVP:

- часы и отдых;
- immediate/delayed AI-пуш;
- SQLite, dedupe, expiry, catch-up, ack;
- toast + inbox;
- deferral в бою + сводка после боя;
- critical modal/баннер и ack;
- AI-директива с лимитами; critical только от engine/quest.

Чего в MVP нет:

- настроек важности (работают defaults);
- authored quest timer (только delayed `notification.push`);
- углублённый recovery failed/retry (N3-05); базовый lease recovery входит в N2-04;
- retention и delivery audit (P1);
- отдельного a11y-прохода и responsive-полировки;
- OS, real clock, mock parity.

### 7.2. Релизный P0 (добавляет ≈2,25 дня)

- N3-05 — recovery/terminal failure;
- N4-06 — настройки;
- N4-07 — responsive/a11y;
- N5-03 — deferred expiry/cap;
- N6-04 — authored quest timer.

### 7.3. P1 (после релиза, ≈2,75 дня)

- N2-05 — real-clock канал;
- N3-06 — retention;
- N3-07 — delivery audit;
- N4-08 — mock parity;
- N6-06 — AI metrics/kill switch;
- N7-01…N7-03 — OS-уведомления.

### 7.4. Явно не делать сейчас

- Push при закрытом приложении, tray-демон, автозапуск.
- Recurrence/cron, «каждый день в 09:00», абсолютные локальные напоминания.
- Календарные месяцы/годы, сезоны, погода.
- Snooze, rich actions (accept/decline), inline reply.
- Редактор запланированных уведомлений.
- Несколько reminder offsets на один таймер (P1).
- AI-инициируемый пропуск времени (`time.advance` от AI).
- Свободный текст AI как квестовый таймер.
- OS-уведомления с кнопками и произвольной навигацией.
- Мультиоконность и синхронизация между окнами.
- Полная квестовая система; здесь только authored timer.

### 7.5. Порядок резки, если не влезаем

1. N6-04 quest timer → delayed AI push.
2. N4-06 настройки → defaults.
3. N4-07 a11y-полировка → ручной чек-лист.
4. N5-03 deferred expiry/cap → проверка на combat.end.
5. N3-05 recovery → рестарт приложения.
6. N2-05/N7 — уже P1, не трогаем P0.

Если после резки P0 всё ещё > 20 ideal days — останавливать AI-часть и выпускать game-clock + inbox-only.

## 8. Тесты

### 8.1. Пирамида

| Уровень | Что проверяет | Где |
|---|---|---|
| Contract | Zod-инварианты, round-trip, backward compatibility | `tests/shared/notifications.test.ts`, `tests/ai/directives.test.ts` |
| Unit | Scheduler, dedupe, expiry, clock, validator | `tests/notifications/*`, `tests/core/gameClock.test.ts` |
| Storage | Миграции, constraint'ы, claim SQL, corruption | `tests/storage/notifications.test.ts` |
| Integration | Game commit → scheduler → fake renderer ack; catch-up; restart | `tests/notifications/integration.test.ts`, `catchUp.test.ts` |
| UI | Store и toast timers; layout/a11y вручную | `tests/renderer/notificationStore.test.ts`, ручной чек-лист |
| E2E | Полный сценарий в Electron | ручной чек-лист P0; Playwright — P1 |

В репозитории сейчас нет E2E-раннера (Playwright не установлен). Поэтому «E2E» в P0 — это integration-тест сервисов + ручной Electron-чек-лист. Автоматический Playwright — P1; не блокирует P0, но должен быть добавлен до регулярных релизов.

### 8.2. Scheduler unit с fake clock

- Immediate: строка вставлена до события; ack → delivered.
- Delayed game: due не наступил → ничего; ровно в due → одно событие; на минуту позже → всё ещё одно.
- Delayed real: 30-секундный tick, ±30 с.
- Single-flight: два одновременных tick → один batch.
- Порядок: critical/high раньше normal; внутри importance — due, затем created.
- Batch cap 5; 6-й ждёт следующего tick.
- 500 pending: p95 < 20 мс; 1000 — < 50 мс.
- Stop/start: нет двойного таймера и двойного события.

### 8.3. Catch-up

- App closed → game clock не двигался → ничего.
- App closed → real due → доставка при `ready`, если не expired.
- Crash после INSERT, до emit → доставка после `ready`.
- Crash после emit, до ack → lease → повторная доставка; renderer dedupe.
- 100 перезапусков: нет потерь; duplicates ≤ 1 на сценарий (at-least-once).
- Долгий отдых +8 ч: expired не показывается; валидное — сводкой.
- Двойной `ready` → одна доставка.
- Старый снапшот без clock → default 480, catch-up не падает.

### 8.4. Duplicate

- Одинаковый `dedupeKey` дважды до ack → одна строка.
- Delivered + повтор внутри cooldown → suppress; после — новая строка.
- Параллельные schedule → constraint → `deduplicated`.
- AI replay `turnId + index` → без новой строки.
- Повторный ack и повторное событие id → UI не дублирует.
- Разные session с одинаковым ключом → две строки.

### 8.5. Expiry

- `due == expiry` → доставка; `due + 1` → expired.
- Game expiry по game clock; real — по UTC.
- Долгий отдых, перескочивший deadline → expired, stale-текст не показан.
- Critical expired → «Пропущено» в inbox, без modal.
- Expiry идемпотентен: два tick'а не меняют статус дважды.

### 8.6. Combat deferral

- Матрица `low/normal/high/critical` × `combat active/inactive`.
- В бою non-critical: 0 событий, 0 badge, статус deferred.
- Critical: 1 баннер, без modal.
- 1/2/5/20/25 deferred на `combat.end`: 1 toast, digest, или inbox-only.
- Истёкшие в бою не входят в digest.
- Повторный `combat.end` → один digest.
- 100 deferred: нет флуда, нет O(n²), badge не скачет.

### 8.7. AI directive contract

- Валидный `notification.push` → строка, receipt applied.
- `critical`, `real`, absolute due → reject.
- Неизвестный `relatedEntity` → reject, нарратив сохранён.
- `delay` −1/43201 → reject.
- 6-й pending → reject quota.
- 2 push в одном турне → второй reject.
- Countdown digits в свободном тексте → reject; тот же смысл через `quest.timer` → applied.
- Replay того же ответа → deduplicated.
- Битый JSON, unknown type, timeout, 429, budget → нарратив error path, main жив.
- Prompt injection в playerIntent не создаёт директиву с absolute time/critical.

### 8.8. Quest timer

- 04:00 → «2 часа»; 04:30 → «1 час 30 минут»; 05:59 → «1 минута»; 06:00 → «срок наступил».
- 06:01 → expired, без текста.
- Долгий отдых 04:00→12:00 → expired.
- Повторный `quest.timer` с тем же `timerId` → deduplicated.
- Неизвестный `timerId`/`aiCanStart=false` → reject.
- Таймер переживает перезапуск; due не пересчитывается от нового «сейчас».

### 8.9. E2E / ручной чек-лист P0

1. Запустить приложение, открыть часы, сделать короткий отдых; время +1 ч, toast отсутствует, состояние сохранено.
2. AI просит immediate push; toast появляется, inbox badge +1, read снимает badge.
3. AI просит push через 120 игровых минут; до отдыха ничего; после долгого отдыха — ровно один toast.
4. Запустить бой; получить 2 non-critical; в бою тихо, badge не растёт; завершить бой — одна сводка, оба элемента в inbox.
5. Critical в бою — баннер, не modal; после боя — ack, badge корректен.
6. Перезапустить приложение между due и ack — уведомление не потеряно, не задвоено в UI.
7. Долгий отдых через deadline квестового таймера — «Пропущено», не «осталось 2 часа».
8. 1366×768 и 1280×720: нет page scroll, toast/inbox/modal в viewport, keyboard-only проход.
9. Закрыть приложение до real-due (P1) — после запуска один catch-up, без OS.
10. OS (P1): окно в фокусе — только toast; unfocused — одно OS; click фокусирует и открывает inbox.

### 8.10. CI-гейты

- `npm run typecheck` и `npm test` зелёные.
- Новые contract/storage/scheduler тесты входят в общий прогон.
- Отдельный integration-тест с in-memory SQLite и fake clock.
- Ручной E2E-чек-лист подписан перед релизом.
- Playwright — P1; до него E2E не считается автоматизированным.

## 9. Риски и kill criteria

| Риск | Проявление | Митигация | Kill / rollback |
|---|---|---|---|
| Часовые пояса/DST | Real-напоминание срабатывает не в 09:00 | Game clock без TZ; real только относительная задержка; абсолютные локальные времена отложены | 2 инцидента с DST → выключить real-канал |
| Двойная доставка | Два toast на один id, OS+toast | Claim/lease/ack; renderer dedupe по id; один channel на доставку | >0,5 % дублей в 1000 прогонах → inbox-only, без push-события |
| Спам | >3 toast/min, игрок закрывает не читая | Лимиты AI, dedupe, digest, 3 toast, настройки | >3 toast/min или >50 % dismiss без read → inbox-only по умолчанию |
| Потеря при закрытии | Игрок ждёт push, приложение закрыто | Явно документировать: game clock стоит, push нет; catch-up при запуске | Если продукт требует push при закрытом — это отдельный эпик; не делать демон |
| AI-галлюцинации | Невозможный deadline, ложное «2 часа» | Authored templates; engine считает remaining; allowlist; critical запрещён; countdown только timer | >15 % invalid directives или любой показанный невозможный deadline → AI push off |
| Порча clock/миграция | Старый save не грузится, время назад | Default 480; монотонность; max 7 дней; тест v1→v2 | Любой старый save падает → блок релиза |
| Combat digest overload | 20+ пунктов на экране | Cap 5 bullets + «ещё N»; >20 только inbox | Digest не влезает в экран → inbox-only |
| Рост БД | Тысячи строк, медленный tick | Retention, индексы, batch | >50 МБ или tick p95 >50 мс → archive/cleanup |
| OS-специфика | Windows не показывает, macOS permission | Focus-aware fallback; appUserModelId; ручная матрица | Windows dev нестабилен → ship in-app only |
| UI overflow | Page scroll на 1366×768 | Внутренний скролл, фиксированные размеры, проверка 1280×720 | Появился page scroll → блок релиза |
| Недетерминированные тесты | Flaky CI | Fake clock, fake timers, no real sleeps, in-memory DB | Flaky >2 % → тест не входит в gate |
| Инъекция текста | HTML/URL/секрет в toast | Plain text, React escape, длины, allowlist, redaction | Любая инъекция → блок релиза |
| Оценка | P0 > 20 дней | Резка по 7.5 | >25 дней → только game-clock + inbox, AI/quest в следующий этап |

Общие kill criteria для эпика:

- **Надёжность:** дубли > 0,5 %, потери > 0,1 %, tick p95 > 50 мс на 500 строках → упростить до pull-inbox без push-событий.
- **AI:** invalid rate > 15 % или любой невозможный deadline, показанный игроку → выключить AI-пуши, оставить authored timers.
- **UX:** спам или >50 % dismiss без read → inbox-only.
- **Срок:** P0 > 20 ideal days → резка по 7.5; >25 ideal days → только game-clock + inbox, AI/quest в следующий этап.
- **Закрытое приложение:** если требование «push при закрытом» становится обязательным — остановить эпик и вернуться с отдельным дизайном (tray/daemon/OS scheduling).

## 10. Последовательность, владение, блокеры

### 10.1. Критический путь

`N0 → N1 → N3-01 → N2 → N3-02…05 → N4 → N5 → N6 → N7`

- N0 и N1 можно делать параллельно после согласования контракта.
- N3-01 (SQL) — раньше N2, иначе scheduler некуда писать.
- N4-01/02 можно начать с fake service, не ждать N2 целиком.
- N6-01/02 можно начать после N0; N6-03 ждёт N2-02.
- N5 зависит от N2-03 (combat source) и N4-03 (toast).
- N7 — только после стабильного N2-04/N4.

### 10.2. Владение

| Под | Задачи |
|---|---|
| Pod 1: shell/storage/scheduler | N0, N1, N2, N3 |
| Pod 2: renderer | N4, N5-02 UI, N7-02 UI |
| Pod 3: AI/content | N6, quest timer content |
| Reviewer/architect | Контракты, миграции, security, a11y, merge gate |

### 10.3. Блокеры и решения, которые нужны до старта

1. **Квестовой системы нет.** В приложении «квесты» — это journal-записи с тегом. Для authored timer нужен минимальный `QuestTimerDefinition` и триггер старта. Без решения по триггеру (quest.accepted / AI / manual) N6-04 нельзя начинать. Рекомендация: P0 — authored timer + `quest.timer` от AI, без полной квестовой state-machine.
2. **AI-контракт сейчас — только нарратив.** `AiNarrationResponse` не содержит директив, prompt не просит JSON-директивы. Нужно согласовать расширение контракта и провайдерский prompt; иначе AI физически не может пушить.
3. **Нет main→renderer события.** IPC сейчас только `invoke`. Нужен preload event bridge + `notifications:ready` handshake. Без него catch-up либо теряет события, либо показывает их до готовности UI.
4. **В снапшоте нет game clock.** Нужно решение: clock в `GameSnapshot` (рекомендуется) или отдельная таблица. Рекомендация — в снапшот, с default 480 для старых save и тестом совместимости. Это архитектурное решение, а не деталь реализации.
5. **Нет post-commit hook.** `GameService` не сообщает наружу об успешном commit. Scheduler не должен поллить состояние; нужен listener после commit. Иначе возможна доставка по состоянию, которое откатилось.
6. **Нет E2E-раннера.** Playwright не установлен. P0 E2E — ручной чек-лист + integration; автоматизация — P1. Если релизный процесс требует автоматического E2E, это отдельная задача и зависимость.
7. **Продуктовое ограничение «закрытое приложение».** Нужно явно согласовать: push при закрытом приложении не будет. Если ожидание другое — меняется архитектура (tray/daemon/OS scheduler), и это не влезает в Phase 6.
8. **Оценка P3 в плане.** 1–2 недели покрывают только ядро. Полный P0 — ≈15 ideal days, с AI/quest timer. Нужно либо расширить оценку, либо резать по 7.5 до старта, а не в конце.

### 10.4. Definition of Done для Phase 6 Notifications

- `npm run typecheck`, `npm test`, `npm run build` зелёные.
- Миграция v1→v2 проверена на копии реальной БД.
- 100 перезапусков в integration-тесте: 0 потерь, duplicates в пределах at-least-once.
- 1366×768 и 1280×720: нет page scroll, keyboard-only проход.
- Immediate/delayed/game/real (P1)/combat/critical сценарии приняты.
- AI invalid rate и лимиты видны в логах; kill switch (P1) работает.
- Документировано: при закрытом приложении push нет; game clock стоит.
- Ручной E2E-чек-лист подписан.
