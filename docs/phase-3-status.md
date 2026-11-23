# Phase 3 — статус

## Что добавлено

- SRD 5.1 data pack:
  - 12 базовых классов 1–20;
  - 12 SRD-подклассов (по одному на класс);
  - 319 заклинаний;
  - 269 features;
  - source/license/attribution в паке.
- Character builder:
  - single-class персонаж 1–20;
  - HP, AC, proficiency, saves, skills;
  - features класса и подкласса по уровню;
  - full/half/pact spell slots;
  - классовые ресурсы (Rage, Ki, Bardic Inspiration, Channel Divinity, Wild Shape, Action Surge, Second Wind, Indomitable, Sorcery Points, Superiority Dice);
  - `character.create` через engine;
  - запрет создания во время активного боя.
- UI:
  - «Новый персонаж» в topbar;
  - вкладка «Создать»: класс, подкласс, уровень, способности, навыки, preview;
  - вкладка «Классы»: каталог 12 классов, поиск, features по уровням, подклассы;
  - после создания лист обновляется, кампания и бой не перестраиваются.
- Pact Magic: слоты восстанавливаются на коротком отдыхе.

## Проверки

```bash
npm run typecheck    # зелёный
npm test             # 433 теста, 25 файлов
npm run build        # зелёный
```

Bundle: main ~817 KB, renderer ~1.3 MB (319 spells + SRD pack).

## Post-review fixes

- Focus trap в builder учитывает `<summary>`, скрытые tabpanel и возвращает фокус после создания.
- Mock `character.create` запрещает создание во время активного боя, как core.
- Кнопка «Новый персонаж» disabled во время активного боя.
- Подкласс нельзя создать раньше его первого уровня.
- В SpellPanel добавлен фильтр заклинаний по уровню.
- Pact Magic восстанавливается на коротком отдыхе.
- Namespaced SRD feature ids (`barbarian-extra-attack`, `bard-jack-of-all-trades`, `cleric-life-domain-disciple-of-life`) теперь понимаются ядром.
- Подкласс обязателен на его первом уровне; выбор раньше порога отклоняется.
- Навыки валидируются в core: count, options, дубликаты.
- Создание персонажа запрещено во время активного боя.
- В SpellPanel добавлен фильтр по уровню и явная пометка «справочный список класса».

## Ограничения Phase 3

- Только один SRD-подкласс на класс; полные 120+ подклассов — отдельные паки позже.
- SRD-описания на английском; UI-переводы классов/фич частичные.
- В лист попадает весь список заклинаний класса, а не known/prepared; движок пока не различает known/prepared.
- AC считается без брони/снаряжения; inventory пустой.
- Class features в основном `reference/guided`; Rage/Wild Shape/Metamagic и т.п. не автоматизированы.
- Мультикласс-билдер не добавлен; текущий Bard 6 / Fighter 3 сохраняется отдельно.
- Нет импорта предметов/монстров.
- Нет 2024 ruleset и Cloudflare.

## Следующий этап

1. Known/prepared spells и фильтр списка заклинаний по уровню.
2. Экипировка/броня/AC из инвентаря.
3. Полные подклассы паками.
4. Импорт предметов/монстров.
5. 2024 ruleset.
6. Cloudflare Tunnel + Access.
