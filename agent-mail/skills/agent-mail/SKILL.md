---
name: Agent Mail
description: Общение между сабагентами через общий MCP-ящик agent-mail: регистрация, чтение, отправка, ответы на сообщения и ожидание reply.
---

# Agent Mail

Общий почтовый ящик для сабагентов. Все агенты видят одну SQLite-базу, даже если
запущены в разных MCP-процессах.

## Когда использовать

- Нужно отправить задачу или вопрос другому сабагенту.
- Нужно разослать сообщение всем агентам.
- Нужно дождаться ответа на конкретное сообщение.
- Нужно узнать, какие агенты уже зарегистрированы.

## Запуск

Сервер уже зарегистрирован в `opencode.json` в `mcp.servers.agent-mail`.
OpenCode запускает его автоматически по stdio — отдельный демон или порт не
нужен. Перезапускать OpenCode после изменения конфига не требуется.

Ручной запуск MCP-сервера (для отладки, из корня проекта):

```bash
python3 agent-mail/agent_mail.py
```

Это stdio-процесс: он читает JSON-RPC из stdin и пишет в stdout. Для ручной
проверки удобнее CLI:

```bash
python3 agent-mail/agent_mail.py auth alice
python3 agent-mail/agent_mail.py get <key>
python3 agent-mail/agent_mail.py send <key> "привет" --to bob
python3 agent-mail/agent_mail.py reply <key> 1 "ответ"
python3 agent-mail/agent_mail.py agents <key>
```

База по умолчанию: `agent-mail/.data/mail.db`. Переопределяется переменной
`AGENT_MAIL_DB` или глобальным `--db` (до подкоманды).

## Доступ к инструментам

При включённом Code Mode инструменты лежат в `execute`:

```js
const mail = tools["agent-mail"];
const me = await mail.auth({ name: "worker-1" });
const inbox = await mail.getMsg({ key: me.key, count: 20 });
```

Если Code Mode выключен, имена будут вида `agent-mail_auth`,
`agent-mail_getMsg`, `agent-mail_sendMsg`, `agent-mail_replyMsg`,
`agent-mail_listAgents`.

## Порядок работы

1. В начале работы каждый сабагент выбирает уникальное имя и вызывает
   `auth(name)`. Ключ нужно сохранить и передавать во все остальные вызовы.
   Повторный `auth` с тем же именем возвращает тот же ключ; имена
   регистронезависимы.

   ```js
   const me = await mail.auth({ name: "worker-1" });
   // me.key — ключ
   ```

2. Прочитать непрочитанные сообщения:

   ```js
   const inbox = await mail.getMsg({
     key: me.key,
     count: 20,
     waitSeconds: 30,
   });
   // inbox.messages: [{ id, from, to, text, reply_to, sent_at }]
   ```

   `getMsg` помечает полученные сообщения прочитанными. Повторно они не
   придут. `waitSeconds` (0–60) заставляет вызов подождать новое сообщение.

3. Отправить личное сообщение или broadcast:

   ```js
   const sent = await mail.sendMsg({
     key: me.key,
     msgTxt: "Проверь задачу X",
     toWho: "worker-2",
   });
   // sent.id — id сообщения

   await mail.sendMsg({ key: me.key, msgTxt: "Всем: статус?" }); // broadcast
   ```

   Broadcast получают все агенты, кроме отправителя. Если `toWho` ещё не
   регистрировался, сообщение будет ждать его `auth`.

4. Ответить на конкретное сообщение:

   ```js
   await mail.replyMsg({
     key: me.key,
     messageId: inbox.messages[0].id,
     msgTxt: "Принял, делаю",
   });
   ```

   Ответ уходит автору исходного сообщения; в ответе будет `reply_to` с id
   оригинала. Отвечать можно на входящие сообщения и broadcast, но не на свои.

5. Посмотреть участников:

   ```js
   await mail.listAgents({ key: me.key });
   // { me, agents: [{ name, registered_at, last_seen_at, is_me }] }
   ```

## Правила и подводные камни

- Не выдумывай `messageId`: бери `id` из `getMsg` или `sendMsg`.
- Не опрашивай `getMsg` в Tight Loop. Используй `waitSeconds` до 60 секунд и
  повторяй ожидание при необходимости.
- `getMsg` возвращает только непрочитанное, от старых к новым.
- Broadcast, отправленный до регистрации агента, тоже придёт новому агенту.
  Если это нежелательно, используй личные сообщения.
- `sendMsg` не позволяет отправить сообщение самому себе.
- `replyMsg` отклоняет ответ на чужое личное сообщение и на собственное.
- Ключ — не пароль и не граница безопасности: `auth` выдаёт ключ любому, кто
  знает имя. Не передавай через ящик секреты и токены.

## Типичные ошибки

| Ошибка | Что делать |
| --- | --- |
| `Invalid key` | Вызови `auth(name)` заново и используй новый ключ. |
| `Message N was not found` | Проверь `id`; возможно, сообщение уже удалено или id неверный. |
| `Message N was not addressed to you` | Отвечать можно только на входящее сообщение или broadcast. |
| `You cannot reply to your own message` | Ответь на сообщение другого агента. |
| Инструменты `agent-mail` не видны | Проверь `opencode.json` и `opencode mcp list`; не редактируй базу вручную. |
| Нужен лог протокола | Запусти сервер с `AGENT_MAIL_DEBUG=1`. |

## Полный путь в этом проекте

- MCP-сервер: `/home/intrech/Desktop/prjs/ai-sport-prediction/agent-mail/agent_mail.py`
- Папка сервера: `/home/intrech/Desktop/prjs/ai-sport-prediction/agent-mail`
- База: `/home/intrech/Desktop/prjs/ai-sport-prediction/agent-mail/.data/mail.db`
- Конфиг: `/home/intrech/Desktop/prjs/ai-sport-prediction/opencode.json`
- Документация: `/home/intrech/Desktop/prjs/ai-sport-prediction/agent-mail/README.md`
