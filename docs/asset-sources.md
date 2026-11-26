# Источники ассетов

Короткий журнал происхождения графики. Здесь только выбранные файлы, а не
содержимое архивов: в репозиторий не попадают полные наборы, превью-листы и
RPG Maker-атласы.

## Colorless Lab — Fantasy RPG Item Icons 400

| Поле | Значение |
|---|---|
| Набор | Fantasy RPG Item Icons — 400 icons |
| Версия | 1.0 (архив `ColorlessLab_FantasyRPG_ItemIcons400_v1.0.zip`) |
| Автор / издатель | Colorless Lab |
| Сайт | <https://colorlesslab.com/> |
| itch.io | <https://colorlesslab.itch.io/> |
| Лицензия | Colorless Lab — Free Asset License, v1.0 (2026-10-26) |
| Файл лицензии в архиве | `LICENSE_EN_v1.0.txt` |
| Дата получения | 2026-11-21 |
| Использовано в проекте | 6 товаров + 55 предметов снаряжения (18 доспехов, 37 оружий) + 47 иконок заклинаний |

### Лицензия в двух словах

Разрешено:

- коммерческое и некоммерческое использование в играх, приложениях, видео,
  стримах, настольных сессиях, печатных материалах и промо;
- редактирование, обрезка, перекраска, изменение размера, композиция;
- продажа и распространение **готового продукта**, включающего ассеты;
- использование в платных заказах;
- без обязательного указания авторства (кредит «Assets: Colorless Lab»
  приветствуется, но не требуется).

Запрещено:

- распространять, перепродавать или делиться **самими файлами ассетов** — как
  есть или изменёнными, в том числе в виде asset pack, шаблонов, free/stock
  assets;
- распространять материал, основная цель которого — дать другим извлечь ассеты
  (например, коллекция, содержащая только ассеты);
- заявлять исключительные права на ассеты или требовать их регистрации как
  товарного знака;
- использовать для незаконных целей или нарушения прав других людей.

Полный текст: `LICENSE_EN_v1.0.txt` в архиве; краткая версия —
<https://colorlesslab.com/>. В репозиторий архив и лицензионные файлы не
копируются.

### Что именно взято

Из архива берутся только PNG 256×256 с прозрачным фоном. Версии 512/128/64/32,
`02_IconSet_for_RPG_Maker`, `icon_list_400.png`, `map_viewer` и остальные 348
иконок в проект не добавлялись.

Все файлы лежат в:

- `src/renderer/assets/items/` — шесть товаров лавки;
- `src/renderer/assets/items/equipment/` — доспехи и оружие, имя файла равно
  стабильному id каталога.

### Товары (6)

| id | Файл в проекте | Исходный файл Colorless Lab | Статус |
|---|---|---|---|
| `potion-of-healing` | `potion-of-healing.png` | `C11_02_healing_potion.png` | точное |
| `scroll-of-protection` | `scroll-of-protection.png` | `C12_06_sealing_scroll.png` | fallback: свиток с печатью |
| `antitoxin` | `antitoxin.png` | `C11_07_antidote.png` | точное |
| `torch` | `torch.png` | `C20_01_torch.png` | точное |
| `hempen-rope` | `hempen-rope.png` | `C20_03_coil_of_rope.png` | точное |
| `explorers-pack` | `explorers-pack.png` | `C10_10_belt_with_pouches.png` | fallback: пояс с сумками |

Эти шесть файлов уже были подключены до расширения набора; имена и id не
менялись.

### Доспехи (18)

| id | Исходный файл | Статус | Комментарий |
|---|---|---|---|
| `breastplate` | `C08_05_iron_breastplate.png` | точное |  |
| `chain-mail` | `C08_04_chainmail.png` | точное |  |
| `chain-shirt` | `C08_04_chainmail.png` | fallback | нет отдельной рубахи; та же кольчуга, что у chain-mail |
| `draconic-resilience` | `C17_05_dragon_scale.png` | fallback | классовая черта, не носимая броня; чешуя дракона |
| `half-plate` | `C08_05_iron_breastplate.png` | fallback | ближайший неполный доспех — нагрудник |
| `hide` | `C08_11_fur_coat.png` | fallback | шкура/мех; отдельной «шкурной брони» нет |
| `leather` | `C08_03_leather_armor.png` | точное |  |
| `mage-armor` | `C08_07_wizard_robe.png` | fallback | заклинание, не носимая броня; мантия мага |
| `padded` | `C08_01_cloth_tunic.png` | fallback | стёганая одежда; отдельной иконки нет |
| `plate` | `C08_06_knight_plate_armor.png` | точное |  |
| `ring-mail` | `C08_04_chainmail.png` | fallback | нет отдельной кольчатой брони; та же кольчуга |
| `scale-mail` | `C08_13_dragon_scale_armor.png` | fallback | чешуйчатый доспех; иконка драконьей брони |
| `shield` | `C06_03_round_shield.png` | точное |  |
| `splint` | `C08_16_ash_armor.png` | fallback | сегментный/наборный доспех; иконка ash armor |
| `studded-leather` | `C08_09_thief_garb.png` | fallback | кожа с заклёпками; иконка воровской кожанки |
| `unarmored` | `C08_02_traveler_s_clothes.png` | fallback | гражданская одежда |
| `unarmored-defense-barbarian` | `C17_03_beast_pelt.png` | fallback | классовая черта; звериная шкура |
| `unarmored-defense-monk` | `C08_08_healer_s_robe.png` | fallback | классовая черта; простая мантия |

### Оружие (37)

| id | Исходный файл | Статус | Комментарий |
|---|---|---|---|
| `battleaxe` | `C02_02_battle_axe.png` | точное |  |
| `blowgun` | `C05_15_blowgun.png` | точное |  |
| `club` | `C02_06_smith_s_hammer.png` | fallback | одноручное дробящее; молот кузнеца |
| `crossbow-hand` | `C03_12_crossbow.png` | fallback | в наборе один арбалет на все виды |
| `crossbow-heavy` | `C03_12_crossbow.png` | fallback | в наборе один арбалет на все виды |
| `crossbow-light` | `C03_12_crossbow.png` | fallback | в наборе один арбалет на все виды |
| `dagger` | `C05_02_dagger.png` | точное |  |
| `dart` | `C05_06_throwing_knives.png` | fallback | метательные ножи/шипы |
| `flail` | `C02_09_flail.png` | точное |  |
| `glaive` | `C03_05_glaive.png` | точное |  |
| `greataxe` | `C02_05_great_axe.png` | точное |  |
| `greatclub` | `C04_01_wooden_staff.png` | fallback | большая деревянная дубина; посох |
| `greatsword` | `C01_06_greatsword.png` | точное |  |
| `halberd` | `C03_06_halberd.png` | точное |  |
| `handaxe` | `C02_01_hand_axe.png` | точное |  |
| `javelin` | `C03_07_javelin.png` | точное |  |
| `lance` | `C03_03_jousting_lance.png` | точное |  |
| `light-hammer` | `C02_06_smith_s_hammer.png` | fallback | малый молот; молот кузнеца |
| `longbow` | `C03_10_longbow.png` | точное |  |
| `longsword` | `C01_03_steel_longsword.png` | точное |  |
| `mace` | `C02_08_flanged_mace.png` | точное |  |
| `maul` | `C02_10_stone_maul.png` | точное |  |
| `morningstar` | `C02_08_flanged_mace.png` | fallback | шипастая булава |
| `net` | `C05_16_throwing_net.png` | точное |  |
| `pike` | `C03_01_wooden_spear.png` | fallback | длинное древковое; деревянное копьё |
| `quarterstaff` | `C04_01_wooden_staff.png` | точное |  |
| `rapier` | `C01_07_rapier.png` | точное |  |
| `scimitar` | `C01_05_scimitar.png` | точное |  |
| `shortbow` | `C03_09_short_bow.png` | точное |  |
| `shortsword` | `C01_02_iron_sword.png` | fallback | короткий одноручный клинок; железный меч |
| `sickle` | `C01_08_curved_single_edged_blade.png` | fallback | изогнутый клинок; curved single-edged blade |
| `sling` | `C05_12_sling.png` | точное |  |
| `spear` | `C03_02_iron_spear.png` | точное |  |
| `trident` | `C03_04_trident.png` | точное |  |
| `war-pick` | `C20_04_pickaxe.png` | fallback | боевой клевец; кирка |
| `warhammer` | `C02_07_war_hammer.png` | точное |  |
| `whip` | `C20_03_coil_of_rope.png` | fallback | кнут; моток кожи/верёвки |

### Заклинания и эффекты (47)

Боевая панель заклинаний использует painted-иконки из категорий C23–C25
(128×128, RGBA). В проект скопированы только реально используемые файлы:

- папка: `src/renderer/assets/spells/`;
- реестр: `src/renderer/components/spellIcons.ts`;
- карта соответствия: `assets/incoming/spell-icons/spell-icon-map.json`
  (319 заклинаний SRD 5.1, 47 уникальных PNG, fit: exact/strong/weak/gap);
- `C25_09_freeze.png` не копировался: ни одно из 319 заклинаний его не использует;
- `src/renderer/assets/spells/README.md` фиксирует лицензию и источник.

Несколько заклинаний могут делить одну картинку (например, `C24_01_heal`),
если в наборе нет отдельной иконки на каждое. Это осознанное падение до
тематической иконки, а не дублирование файлов. Неизвестные homebrew-заклинания
получают нейтральный рунический fallback, а не чужую иконку.

### Общие исходники

В наборе есть только одна иконка на некоторые семейства, поэтому несколько
catalog-id осознанно ссылаются на один исходный PNG. Файлы в проекте всё равно
имеют разные имена (по id) и не являются случайными дублями:

| Исходный файл | Catalog id |
|---|---|
| `C08_05_iron_breastplate.png` | `breastplate`, `half-plate` |
| `C08_04_chainmail.png` | `chain-mail`, `chain-shirt`, `ring-mail` |
| `C02_06_smith_s_hammer.png` | `club`, `light-hammer` |
| `C03_12_crossbow.png` | `crossbow-hand`, `crossbow-heavy`, `crossbow-light` |
| `C04_01_wooden_staff.png` | `greatclub`, `quarterstaff` |
| `C02_08_flanged_mace.png` | `mace`, `morningstar` |

## Проверка

- Покрытие: 18/18 доспехов и 37/37 оружий; missing — 0.
- Для 55 единиц снаряжения: 29 точных совпадений, 26 fallback (включая 3
  служебные записи «без брони»). У шести товаров: 4 точных и 2 fallback
  (`scroll-of-protection`, `explorers-pack`).
- Все 55 файлов снаряжения и 6 товаров: PNG 256×256, RGBA, прозрачные углы.
- Заклинания: 319/319 id из `pack-2014` имеют иконку, 47 уникальных PNG
  128×128; missing — 0, unused — 0 (`C25_09_freeze` не копировался).
- Имена файлов уникальны; каждый catalog-id встречается один раз.
- `getItemIcon` находит каждый предмет по id и по английскому имени; русские
  алиасы добавлены в `registry.ts`.
- Fallback-флаг хранится в `ItemIconAsset` и не влияет на рендер `ItemIcon`.

## Если набор будет обновляться

1. Сверить новые файлы с `icon_names.csv` и этой таблицей.
2. Не заменять выбранные иконки «на глаз» без обновления превью.
3. Проверить, что новые файлы не нарушают лицензию (никакой перепродажи
   набора; только использование в составе продукта).
4. Обновить дату, версию и таблицы в этом файле.
