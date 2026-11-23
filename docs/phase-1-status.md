# Phase 1 — статус

## Что добавлено

- `CombatEconomy` у каждого бойца: action, bonus action, reaction, attacks, movement.
- Extra Attack для Bard 6 (College of Swords) и Fighter 5+.
- Сброс экономики в начале хода.
- `spell.cast` со слотами, концентрацией, целями и синхронизацией листов.
- Эффекты заклинаний: attack, save, heal, condition, utility.
- Upcast: Healing Word +1d4, Cure Wounds +1d8, Guiding Bolt +1d6, Shatter +1d8 за уровень ячейки выше базового.
- Disciple of Life для Life Cleric: +2 + уровень ячейки к лечению.
- Healing Word поднимает союзника с 0 HP (снимает `unconscious`, `dead` не поднимает).
- Faerie Fire даёт преимущество атакам по цели.
- Hypnotic Pattern накладывает `incapacitated`; такой боец пропускает ход.
- При замене концентрации условия Faerie Fire/Hypnotic Pattern снимаются.
- AI Cleric лечит союзника ниже 50% HP (включая 0 HP), иначе атакует.
- UI: пипсы Action/Bonus/Reaction/Attacks/Movement, панель заклинаний с целями и слотами.
- SpellPanel вынесен в правую панель, чтобы не перегружать центр 1366×768.
- Mock API: экономика, атаки и каст для браузерного dev-режима.

## Проверки

```bash
npm run typecheck   # зелёный
npm test            # 284 теста, 18 файлов
npm run build       # зелёный
```

## Ограничения Phase 1

- Правило «bonus-action spell → только cantrip с временем 1 action» пока не enforced.
- Спасбросок концентрации при уроне не реализован (вне scope Phase 1).
- `conditionDuration` не является таймером: условия снимаются при замене концентрации и конце боя, но не истекают по раундам.
- Реакции учитываются в economy, но reaction-заклинаний/триггеров пока нет.
- Бонусная атака второй рукой не автоматизирована.
- Спасброски врагов считаются +0 (упрощение).
- AoE-урон бросается на каждую цель отдельно, а не одним броском.
- Нет 2024 ruleset и полного контента 12 классов/подклассов.
- Cloudflare Tunnel не включён (нет домена).
- USD budget guard не реализован; показываются токены.

## Следующий этап

1. Bonus-action spell rule + reaction-триггеры (Shield/Counterspell).
2. Concentration save при уроне; таймеры условий.
3. Полный data pack loader для классов/подклассов.
4. 2024 ruleset как второй пак.
5. Cloudflare Tunnel + Access.
