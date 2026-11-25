# AI D&D Companion — agent instructions

## Agent Mail (связь субагентов)

Субагенты общаются через общий локальный ящик **agent-mail**. Одна SQLite-база
`agent-mail/.data/mail.db`, MCP и CLI видят одно и то же.

- MCP (Code Mode): `tools["agent-mail"].auth / getMsg / sendMsg / replyMsg / listAgents`.
- CLI: `py -3 agent-mail/agent_mail.py <command>`.
- Skill: `agent-mail` (`.opencode/skills/agent-mail/SKILL.md`).

Протокол:

1. В начале работы: `auth("<unique-name>")`, сохранить `key`. Имена короткие:
   `coordinator`, `w7-routing`, `ui-05`, `reviewer-2`.
2. Проверить входящие: `getMsg(key, count=20)`; для ожидания — `waitSeconds`
   не больше 60. Не опрашивать в цикле.
3. Перед завершением или при блокере: отправить статус `sendMsg(key, text, toWho)`
   или ответить `replyMsg(key, messageId, text)`.
4. Координатор (основной агент) регистрируется как `coordinator`.
5. Через ящик не передавать секреты, API-ключи и пароли. Это локальный
   кооперативный инструмент, не защищённый мессенджер.

`opencode.json` подключает MCP-сервер; `agent-mail/.data/` и `__pycache__`
исключены из Git.
