---
name: Agent Mail
description: Связь между субагентами через общий ящик agent-mail — регистрация, чтение, отправка, ответы и ожидание reply.
---

# Agent Mail

Общий почтовый ящик для субагентов. Все процессы видят одну SQLite-базу
`agent-mail/.data/mail.db`, демон и сеть не нужны.

## Когда использовать

- Передать задачу, вопрос или статус другому субагенту.
- Разослать сообщение всем агентам (broadcast).
- Дождаться ответа на конкретное сообщение.
- Посмотреть, кто уже зарегистрирован.

## Регистрация

В начале работы каждый агент выбирает уникальное имя и вызывает `auth`.
Ключ детерминированный: повторный `auth` с тем же именем вернёт тот же ключ.

Через Code Mode, если сервер подключён:

```js
const mail = tools["agent-mail"];
const me = await mail.auth({ name: "worker-1" });
```

CLI-вариант (работает всегда):

```powershell
py -3 agent-mail/agent_mail.py auth worker-1
```

Сохрани `key` и передавай его в остальные вызовы.

## Чтение

```js
const inbox = await mail.getMsg({ key: me.key, count: 20 });
```

```powershell
py -3 agent-mail/agent_mail.py get <key> --count 20
```

`getMsg` отдаёт только непрочитанное и сразу помечает прочитанным.
`waitSeconds` (0–60) блокируется до нового сообщения; не опрашивай в tight loop.

## Отправка и ответ

```js
await mail.sendMsg({ key: me.key, msgTxt: "Проверь задачу X", toWho: "worker-2" });
await mail.sendMsg({ key: me.key, msgTxt: "Всем: статус?" }); // broadcast

const inbox = await mail.getMsg({ key: me.key, count: 20 });
await mail.replyMsg({ key: me.key, messageId: inbox.messages[0].id, msgTxt: "Принял" });
```

```powershell
py -3 agent-mail/agent_mail.py send <key> "Проверь задачу X" --to worker-2
py -3 agent-mail/agent_mail.py reply <key> <messageId> "Принял"
py -3 agent-mail/agent_mail.py agents <key>
```

## Правила

- Имя агента — короткое, уникальное, без пробелов (`coordinator`, `w3-1`, `reviewer-2`).
- `messageId` бери только из `getMsg`/`sendMsg`, не выдумывай.
- Личное сообщение можно отправить ещё не зарегистрированному имени — оно будет ждать `auth`.
- Broadcast получают все, кроме отправителя; новый агент увидит и старые broadcast.
- Ключ — не пароль. Не отправляй через ящик секреты, токены и пароли.
- Это локальный инструмент; не выставляй сервер в сеть.

## Уточняющие вопросы координатору

Если задача или контекст неясны, перед рискованным допущением спроси
координатора:

1. `auth("<name>")` и сохрани `key`.
2. `sendMsg(key, "Вопрос: …", toWho="coordinator")`.
3. `getMsg(key, count=5, waitSeconds=30)` — дождись ответа; не более двух
   ожиданий (≤60 секунд суммарно).
4. Нет ответа — зафиксируй допущение в отчёте и продолжай только если решение
   безопасно откатить.

## Проверка

```powershell
py -3 agent-mail/agent_mail.py auth probe
py -3 agent-mail/agent_mail.py agents <key>
py -3 -m unittest discover -s agent-mail/tests -v
```

Если MCP-инструменты не видны, проверь `opencode.json` → `mcp.servers.agent-mail`
и статус через `/mcps`. CLI работает независимо от MCP.
