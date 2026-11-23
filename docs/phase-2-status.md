# Phase 2 — статус

## Что добавлено

- Bonus-action spell rule:
  - после бонусного заклинания в тот же ход нельзя cast leveled spell;
  - разрешён только кантрип с временем 1 action;
  - leveled spell + bonus-action spell в одном ходу отклоняется.
- Concentration save при уроне:
  - CON save DC `max(10, damage/2)`;
  - провал снимает концентрацию и условия её источника;
  - успех сохраняет концентрацию.
- Условия:
  - `conditionTimers` — таймер в раундах;
  - `conditionSources` — источник-заклинание;
  - тик на границе раунда, истечение, очистка при замене/обрыве концентрации.
- UI:
  - условия с русскими названиями и таймерами;
  - концентрация в CombatPanel, SpellPanel, CharacterSheet;
  - предупреждение о замене концентрации;
  - причины disabled для spell timing.
- AI Cleric:
  - 0 HP союзник в приоритете;
  - dead не лечит;
  - incapacitated не действует.
- Mock API синхронизирован с core по экономике, условиям, концентрации и тикам.

## Проверки

```bash
npm run typecheck   # зелёный
npm test            # 355 тестов, 20 файлов
npm run build       # зелёный
npm run verify:native # Electron 33.4.11, SQLite ok
```

Electron smoke: приложение запускается, stderr пустой.

## Ограничения Phase 2

- Реакции Shield/Counterspell и opportunity attacks не реализованы: нужен interrupt-window UI.
- Нет полного content loader всех классов/подклассов.
- 2024 ruleset не добавлен.
- Cloudflare Tunnel не включён.
- Концентрация при 0 HP обрывается автоматически, без спасброска.
- `conditionSources` хранит один источник на условие: два кастера одного и того же заклинания пока не различаются.
- Истечение таймера условия не очищает `concentrationSpellId`, если это был единственный эффект концентрации; нужен отдельный таймер концентрации.
- `conditionDuration: until-save` не делает повторных спасбросков.
- AoE-урон всё ещё бросается на каждую цель отдельно.
- Enemy saves +0.
- Bonus-action spell rule реализован строго: leveled spell + bonus spell в одном ходу запрещены.
- Hypnotic Pattern будит цель при получении урона; остальные condition riders могут требовать ручного разрешения.

## Следующий этап

1. Reactions: Shield, Counterspell, opportunity attacks.
2. Полный data pack loader: 12 классов, подклассы, заклинания, предметы.
3. 2024 ruleset как второй пак.
4. Cloudflare Tunnel + Access.
5. Content browser / level-up wizard для всех классов.
