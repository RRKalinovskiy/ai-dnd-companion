# Phase 4 — статус MVP

## Что добавлено

- SRD equipment:
  - 18 armor (13 носимых);
  - 37 weapons;
  - стабильные item ids, каталог, default kits для 12 классов.
- AC:
  - light/medium/heavy/shield;
  - Unarmored Defense (Barbarian/Monk);
  - Draconic Resilience;
  - Fighting Style: Defense;
  - inventory с equipped-предметами.
- Known/prepared spells:
  - `CharacterSheet.preparedSpellIds`;
  - `CharacterBuildInput.preparedSpellIds`/`equipmentIds`;
  - лимиты cantrips/prepared для 12 классов;
  - `spell.cast` отклоняет неподготовленное;
  - SpellPanel помечает/блокирует неподготовленные;
  - builder выбирает экипировку и заклинания.
- Network:
  - `FEATURE_FLAGS.network = false`;
  - в настройках есть disabled-toggle «Сетевой режим (в разработке)»;
  - реальных сетевых вызовов нет.
- AI:
  - health-карточка Test connection: статус, модель, latency, ошибка;
  - MVP smoke с mock provider (narration + usage + character snapshot).
- MVP:
  - 12 классов, экипировка, AC, prepared spells, AI settings/test, класс-браузер, бой, журнал, кубики.

## Проверки

```bash
npm run typecheck    # зелёный
npm test             # 526 тестов, 29 файлов
npm run build        # зелёный
npm run verify:native # Electron 33.4.11, SQLite ok
```

Electron launch: PID 28824.

## Ограничения

- Known/prepared лимиты — MVP-приближение, особенно bard/sorcerer/warlock/ranger.
- Item/spell names/descriptions — английский SRD.
- Часть spell effect legacy из Phase 1 (Vicious Mockery/Healing Word) требует канонического scaling/модификатора кастера.
- Только один SRD-подкласс на класс; полные подклассы — later.
- Нет импорта монстров/магических предметов.
- Нет 2024 ruleset.
- Сеть только за флагом, transport/Cloudflare не реализованы.
- Real AI key/test connection нужно проверить вручную.

## Следующий этап

Пользователь предложит идеи для улучшения прогресса игры. Технически остаются:
1. Полные подклассы паками.
2. Импорт монстров/магических предметов.
3. 2024 ruleset.
4. Сетевой транспорт за флагом.
5. Канонические spell effects/scaling.
