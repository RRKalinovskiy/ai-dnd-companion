# Mapping: school / element / effect → icon id

## 1. Вход и выход

| Что | Где |
|---|---|
| 319 SRD-заклинаний | `src/content/srd/spells.normalized.json` (id, name, level, school, description) |
| V0-пакет (13) | `src/content/spells.ts`; все id уже входят в 319 |
| Painted-база (48) | `colorlesslab/c23-c25-128/` (Colorless Lab C23–C25) |
| Line-референс (78) | `game-icons-sample/` (game-icons.net, CC BY 3.0) |
| Полная таблица | `spell-icon-map.csv` / `spell-icon-map.json` |
| Пересчёт | `node build-mapping.mjs` |

Главное правило: **одна иконка может обозначать несколько заклинаний**, если у
них совпадает визуальный эффект. Мы не создаём «фальшивые варианты» одной
картинки и не пытаемся получить 319 уникальных изображений из 48.

## 2. Четыре уровня решения

Mapping идёт сверху вниз; первый сработавший уровень выигрывает.

1. **Уникальный эффект заклинания.** Если у заклинания есть узнаваемый
   центральный объект/действие (Fireball, Sleep, Invisibility, Revivify), берём
   конкретную иконку.
2. **Стихия / тип урона.** Fire, cold, lightning, thunder, wind, earth, water,
   radiant, necrotic, force, psychic, poison, acid.
3. **Механика / роль.** Heal, mass heal, revive, cleanse, defense buff, attack
   buff, haste, magic/transform, barrier, counter/dispel, stealth, detect,
   teleport, fly, bless, control status.
4. **Школа как fallback.** Abjuration → barrier; Divination → appraise;
   Enchantment → charm; Necromancy → dark orb / curse; Transmutation → magic up /
   stone spike; Illusion → colorless (и это почти всегда gap); Conjuration →
   teleport (портал) или focus.

Школа **не является** первым выбором: Fireball — Evocation, но иконка должна
быть fire, а не «магия вообще».

## 3. Школа → базовый якорь

| Школа | Всего | Якорь | Комментарий |
|---|---:|---|---|
| Abjuration | 39 | `C24_09_barrier`, `C24_10_reflect` | стены/щиты/изгнание — strong, кроме counterspell/dispel |
| Conjuration | 52 | `C24_13_teleport`, `C25_16_focus` | 20 gap: призыв существ и складные пространства |
| Divination | 29 | `C24_12_appraise` | 27/29 semantic; сенсоры и поиск читаются как «лупа» |
| Enchantment | 29 | `C25_08_charm` | 28/29 semantic; dominate/suggestion/zone of truth |
| Evocation | 60 | стихия, не школа | 56/60 semantic; fire/cold/lightning/radiant |
| Illusion | 27 | `C25_14_colorless` | только 14/27 semantic; 13 gap — главная проблема |
| Necromancy | 24 | `C23_13_dark_orb`, `C25_07_curse` | 20/24 semantic; animate dead — gap |
| Transmutation | 59 | `C24_08_magic_up`, `C23_09_stone_spike` | 45/59 semantic; 11 gap + 3 weak |

## 4. Стихия / тип урона → иконка

| Стихия / тип | Основная | Альтернатива | Комментарий |
|---|---|---|---|
| Fire | `C23_01_fireball` | `C23_02_pillar_of_fire`, `C25_10_burn` | fireball — урон/снаряд; pillar — стена/столб; burn — горение |
| Cold | `C23_03_ice_lance` | `C23_04_blizzard`, `C25_09_freeze` | lance — одноцелевой; blizzard — область/шторм; freeze — статус |
| Lightning | `C23_05_lightning_bolt` | `C23_06_thundercloud` | bolt — линия/цель; thundercloud — гроза/шторм |
| Thunder | `C23_06_thundercloud` | — | thunderwave/shatter — strong |
| Wind | `C23_07_wind_blade` | `C23_08_tornado` | blade — поток/стена; tornado — шторм/погода |
| Earth | `C23_09_stone_spike` | `C23_10_earth_crack` | spike — цель/камень; crack — область/почва |
| Water | `C23_11_water_vortex` | — | control water, water walk/breathing |
| Radiant | `C23_12_arrow_of_light` | `C24_15_blessing` | arrow — урон; blessing — бафф/свет |
| Necrotic | `C23_13_dark_orb` | `C25_07_curse` | orb — урон/тьма; curse — проклятие |
| Force / arcane | `C23_15_prism_beam` | `C24_09_barrier` | beam — снаряд/луч; barrier — стена/клетка |
| Psychic | `C25_04_confusion` | `C25_13_fear` | confusion — разум; fear — ужас |
| Poison | `C25_01_poison` | `C23_16_ash_mist` | poison — яд/облако; ash mist — туман/газ |
| Acid | **нет** | `C25_01_poison` (fallback) | acid splash/arrow — gap; нужна отдельная кислота |
| Prismatic | `C23_15_prism_beam` | `C24_16_prism_blessing` | spray/wall/blessing |
| Physical impact | `C23_14_meteor` | `C23_10_earth_crack` | meteor swarm, earthquake |

## 5. Эффект → иконка

| Эффект | Иконка | Заклинания (примеры) |
|---|---|---|
| Heal one | `C24_01_heal` | Cure Wounds, Healing Word, Heal, Goodberry |
| Heal many | `C24_02_group_heal` | Mass Cure Wounds, Mass Heal, Prayer of Healing |
| Revive | `C24_03_revive` | Revivify, Raise Dead, Resurrection, True Resurrection |
| Cleanse / restore | `C24_04_cure_poison` | Lesser/Greater Restoration, Protection from Poison |
| Defense buff | `C24_05_defense_up` | Shield of Faith, Mage Armor, Stoneskin, Death Ward |
| Attack buff | `C24_06_attack_up` | Magic Weapon, Divine Favor, Hunter's Mark, Shillelagh |
| Speed / mobility | `C24_07_haste` | Haste, Longstrider, Expeditious Retreat |
| Transform / power | `C24_08_magic_up` | Enhance Ability, Polymorph, Shapechange, Enlarge/Reduce |
| Ward / wall / dome | `C24_09_barrier` | Shield, Sanctuary, Wall of Force, Forcecage, Tiny Hut |
| Counter / dispel | `C24_10_reflect` | Counterspell, Dispel Magic, Dispel Evil and Good |
| Stealth / invisible | `C24_11_stealth` | Invisibility, Greater Invisibility, Pass without Trace |
| Detect / identify / locate | `C24_12_appraise` | Detect Magic, Identify, Scrying, True Seeing |
| Teleport / portal | `C24_13_teleport` | Misty Step, Dimension Door, Teleport, Gate |
| Fly / levitate | `C24_14_levitate` | Fly, Levitate, Feather Fall, Wind Walk |
| Bless / holy aura | `C24_15_blessing` | Bless, Aid, Beacon of Hope, Holy Aura |
| Prismatic / color | `C24_16_prism_blessing` | Faerie Fire, Color Spray, Prismatic Spray |
| Generic spell / focus | `C25_16_focus` | Wish, utility, summon fallback |

## 6. Статусы и контроль

| Статус | Иконка | Примеры |
|---|---|---|
| Poison / disease | `C25_01_poison` | Poison Spray, Cloudkill, Contagion |
| Paralysis / restrain | `C25_02_paralysis` | Hold Person/Monster, Web, Black Tentacles |
| Sleep / unconscious | `C25_03_sleep` | Sleep, Dream |
| Confusion / mind | `C25_04_confusion` | Confusion, Vicious Mockery, Feeblemind, Hypnotic Pattern |
| Silence / sound | `C25_05_silence` | Silence |
| Blind / deaf | `C25_06_blind` | Blindness/Deafness |
| Curse | `C25_07_curse` | Bestow Curse, Remove Curse, Bane |
| Charm / dominate | `C25_08_charm` | Charm Person, Suggestion, Dominate Monster |
| Freeze / slow | `C25_09_freeze` | (alternate; slow currently `C25_12`) |
| Burn / heat | `C25_10_burn` | Heat Metal, Continual Flame, Produce Flame |
| Petrify | `C25_11_petrify` | Flesh to Stone |
| Weaken / debuff | `C25_12_weaken` | Ray of Enfeeblement, Bane, Slow |
| Fear | `C25_13_fear` | Fear, Weird, Phantasmal Killer |
| Invisible / colorless | `C25_14_colorless` | Blur, Mirror Image, Seeming, Simulacrum |
| Regeneration | `C25_15_regeneration` | Regenerate |
| Focus | `C25_16_focus` | generic / summon / utility fallback |

## 7. Метки качества

| Fit | Значение | В 319 |
|---|---|---:|
| `exact` | иконка прямо показывает эффект | 105 |
| `strong` | близкий аналог, читается без подписи | 154 |
| `weak` | общий placeholder школы/роли | 3 |
| `gap` | нет подходящего образа; fallback только для сетки | 57 |

- **Semantic coverage** = `exact + strong` = **259/319 = 81.2%**.
- **Assignable** = 319/319 (100%) за счёт fallback.
- **V0 pack** = 13/13 semantic (8 exact + 5 strong), 0 gap.
- Задействовано **47 из 48** иконок; не используется `C25_09_freeze`
  (холод закрыт ice lance/blizzard, slow — weaken). Это нормальный alternate.

## 8. Пробелы и что добавлять

| Группа | Кол-во | Нужные новые образы |
|---|---:|---|
| Summon | 17 | зверь, фейри, небожитель, элементаль, нежить, конструкт, фамильяр, скакун, слуга/рука, рой |
| Utility / space | 17 | хижина, особняк, тайник, ключ, дверь, свиток, сигнализация, складное пространство, создание предмета |
| Illusion | 11 | зеркало, маска, двойник, морок, мираж, сон, аура |
| Communication / senses | 7 | уста/язык, телепатия, послание, ночное зрение, поиск |
| Terrain / nature | 3 | растительность, почва, скользкая поверхность |
| Special | 3 | взгляд, одержимость, остановка времени |
| Damage types | 2 | кислота (отдельно от яда), force (сейчас prism beam) |

Рекомендуемый добор — **24–32 painted-иконки**, а не 60:
- 10 summon: beast, fey, celestial, elemental, undead, construct, familiar,
  steed, servant/hand, swarm;
- 6 illusion: mirror, mask, double, mirage, dream, aura;
- 8 utility: hut, mansion, chest, key/door, scroll, alarm, folded space, creation;
- 4 communication/senses: mouth/tongue, telepathy, message, night-vision;
- 2 damage: acid, force;
- 2 terrain: plants, grease;
- 2 special: gaze, time.

Конкретные образы, имена файлов и заклинания — в
[`gap-icon-brief.md`](gap-icon-brief.md). 32 позиции можно сжать до 28–30,
объединив «mask/double», «hut/mansion», «key/door», «message/telepathy».

## 9. Как добавить новое заклинание

1. Добавить строку в `M` в `build-mapping.mjs`:
   `'spell-id': [I.ICON, 'exact' | 'strong' | 'weak' | 'gap', 'gap family']`.
2. Если это `gap` — добавить id в backlog и выбрать fallback, чтобы список не
   ломался.
3. Если появилась новая иконка — добавить её в `ICONS` (id, group, ru, en, file,
   image) и в `colorlesslab/` или другой набор.
4. Пересчитать: `node build-mapping.mjs`.
5. Проверить `coverage.json`: semantic coverage не должна падать; `gapsByGroup`
   должна уменьшаться.
6. Обновить `gaps.md` (генерируется) и `LICENSES.md`, если добавлен новый
   источник.

## 10. Ограничения

- Mapping сделан по названию, школе, уровню и описанию; он не учитывает
  визуальный стиль конкретного кадра/экрана.
- 48 иконок не дают уникальной иконки на каждое заклинание. Для списка заклинаний
  это приемлемо; для «геройского» экрана одного заклинания лучше добавить
  уникальную иконку.
- Painted и line наборы нельзя смешивать в одном слое без стилизации.
- Colorless Lab нельзя публиковать как отдельный pack (см. `LICENSES.md`).
