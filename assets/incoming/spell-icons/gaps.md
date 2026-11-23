# Пробелы: 319 SRD-заклинаний

Ручная таблица mapping находится в `build-mapping.mjs`; цифры пересчитываются
`node build-mapping.mjs`. V0-пакет — 13 заклинаний из этих же 319, отдельных
строк нет; все 13 попадают в exact/strong.

- Всего: **319**
- exact: **105**
- strong: **154**
- weak: **3**
- gap: **57**
- semantic coverage (exact + strong): **81.2%**
- задействовано иконок: **47 / 48**

## Сводка по семействам

| Группа | Кол-во | Что нужно |
|---|---:|---|
| Utility / space | 17 | хижина/особняк/тайник/ключ/свиток/сигнализация/складное пространство |
| Summon | 17 | существо/призыв: зверь, фейри, небожитель, элементаль, нежить, конструкт, фамильяр, скакун, слуга, рой |
| Illusion | 11 | зеркало/маска/двойник/морок/мираж/сон |
| Communication / senses | 7 | уста/язык/телепатия/послание/ночное зрение/поиск |
| Terrain / nature | 3 | растительность/почва/скользкая поверхность |
| Special | 3 | взгляд/одержимость/остановка времени |
| Damage types | 2 | кислота и силовое поле отдельно от огня/яда |

## Полный список

| Заклинание | Ур. | Школа | Fit | Семейство | Fallback |
|---|---:|---|---|---|---|
| Acid Splash (`acid-splash`) | 0 | Conjuration | gap | acid | `C25_01_poison` |
| Acid Arrow (`acid-arrow`) | 2 | Evocation | gap | acid | `C25_01_poison` |
| Message (`message`) | 0 | Transmutation | gap | communication | `C25_16_focus` |
| Speak with Animals (`speak-with-animals`) | 1 | Divination | gap | communication | `C25_16_focus` |
| Animal Messenger (`animal-messenger`) | 2 | Enchantment | gap | communication | `C25_08_charm` |
| Sending (`sending`) | 3 | Evocation | gap | communication | `C25_16_focus` |
| Speak with Plants (`speak-with-plants`) | 3 | Transmutation | gap | communication | `C25_16_focus` |
| Telepathic Bond (`telepathic-bond`) | 5 | Divination | gap | communication | `C25_16_focus` |
| Fabricate (`fabricate`) | 4 | Transmutation | gap | creation | `C25_16_focus` |
| Creation (`creation`) | 5 | Illusion | gap | creation | `C25_16_focus` |
| Eyebite (`eyebite`) | 6 | Necromancy | gap | gaze | `C23_13_dark_orb` |
| Minor Illusion (`minor-illusion`) | 0 | Illusion | gap | illusion | `C25_14_colorless` |
| Illusory Script (`illusory-script`) | 1 | Illusion | gap | illusion | `C25_14_colorless` |
| Silent Image (`silent-image`) | 1 | Illusion | gap | illusion | `C25_14_colorless` |
| Major Image (`major-image`) | 3 | Illusion | gap | illusion | `C25_14_colorless` |
| Mislead (`mislead`) | 5 | Illusion | gap | illusion | `C25_14_colorless` |
| Programmed Illusion (`programmed-illusion`) | 6 | Illusion | gap | illusion | `C25_14_colorless` |
| Arcanist's Magic Aura (`arcanists-magic-aura`) | 2 | Illusion | gap | illusion aura | `C25_14_colorless` |
| Magic Mouth (`magic-mouth`) | 2 | Illusion | gap | illusion communication | `C25_16_focus` |
| Disguise Self (`disguise-self`) | 1 | Illusion | gap | illusion disguise | `C25_14_colorless` |
| Hallucinatory Terrain (`hallucinatory-terrain`) | 4 | Illusion | gap | illusion terrain | `C25_14_colorless` |
| Mirage Arcane (`mirage-arcane`) | 7 | Illusion | gap | illusion terrain | `C25_14_colorless` |
| Plant Growth (`plant-growth`) | 3 | Transmutation | gap | nature terrain | `C23_10_earth_crack` |
| Druidcraft (`druidcraft`) | 0 | Transmutation | weak | nature utility | `C25_16_focus` |
| Magic Jar (`magic-jar`) | 6 | Necromancy | gap | possession | `C23_13_dark_orb` |
| Darkvision (`darkvision`) | 2 | Transmutation | gap | senses | `C25_16_focus` |
| Find Familiar (`find-familiar`) | 1 | Conjuration | gap | summon | `C24_13_teleport` |
| Unseen Servant (`unseen-servant`) | 1 | Conjuration | gap | summon | `C25_16_focus` |
| Find Steed (`find-steed`) | 2 | Conjuration | gap | summon | `C24_13_teleport` |
| Conjure Animals (`conjure-animals`) | 3 | Conjuration | gap | summon | `C24_13_teleport` |
| Phantom Steed (`phantom-steed`) | 3 | Illusion | gap | summon | `C24_13_teleport` |
| Conjure Minor Elementals (`conjure-minor-elementals`) | 4 | Conjuration | gap | summon | `C24_13_teleport` |
| Conjure Woodland Beings (`conjure-woodland-beings`) | 4 | Conjuration | gap | summon | `C24_13_teleport` |
| Faithful Hound (`faithful-hound`) | 4 | Conjuration | gap | summon | `C24_13_teleport` |
| Conjure Elemental (`conjure-elemental`) | 5 | Conjuration | gap | summon | `C24_13_teleport` |
| Conjure Fey (`conjure-fey`) | 6 | Conjuration | gap | summon | `C24_13_teleport` |
| Planar Ally (`planar-ally`) | 6 | Conjuration | gap | summon | `C24_13_teleport` |
| Conjure Celestial (`conjure-celestial`) | 7 | Conjuration | gap | summon | `C24_16_prism_blessing` |
| Instant Summons (`instant-summons`) | 6 | Conjuration | gap | summon object | `C24_13_teleport` |
| Animate Objects (`animate-objects`) | 5 | Transmutation | gap | summon objects | `C24_08_magic_up` |
| Insect Plague (`insect-plague`) | 5 | Conjuration | gap | summon swarm | `C23_16_ash_mist` |
| Animate Dead (`animate-dead`) | 3 | Necromancy | gap | summon undead | `C23_13_dark_orb` |
| Create Undead (`create-undead`) | 6 | Necromancy | gap | summon undead | `C23_13_dark_orb` |
| Grease (`grease`) | 1 | Conjuration | gap | terrain | `C25_02_paralysis` |
| Time Stop (`time-stop`) | 9 | Transmutation | gap | time | `C24_07_haste` |
| Prestidigitation (`prestidigitation`) | 0 | Transmutation | weak | utility | `C25_16_focus` |
| Thaumaturgy (`thaumaturgy`) | 0 | Transmutation | weak | utility | `C25_16_focus` |
| Contingency (`contingency`) | 6 | Evocation | gap | utility | `C25_16_focus` |
| Sequester (`sequester`) | 7 | Transmutation | gap | utility | `C24_11_stealth` |
| Mage Hand (`mage-hand`) | 0 | Conjuration | gap | utility hand | `C25_16_focus` |
| Mending (`mending`) | 0 | Transmutation | gap | utility object | `C25_16_focus` |
| Floating Disk (`floating-disk`) | 1 | Conjuration | gap | utility object | `C25_16_focus` |
| Knock (`knock`) | 2 | Transmutation | gap | utility object | `C25_16_focus` |
| Secret Chest (`secret-chest`) | 4 | Conjuration | gap | utility object | `C25_16_focus` |
| Rope Trick (`rope-trick`) | 2 | Transmutation | gap | utility space | `C25_16_focus` |
| Tiny Hut (`tiny-hut`) | 3 | Evocation | gap | utility space | `C24_09_barrier` |
| Private Sanctum (`private-sanctum`) | 4 | Abjuration | gap | utility space | `C24_09_barrier` |
| Magnificent Mansion (`magnificent-mansion`) | 7 | Conjuration | gap | utility space | `C24_09_barrier` |
| Demiplane (`demiplane`) | 8 | Conjuration | gap | utility space | `C24_13_teleport` |
| Alarm (`alarm`) | 1 | Abjuration | gap | utility ward | `C24_09_barrier` |

## Что закрывать первым

1. **Summon (17)** — самая большая дыра. Нужны: зверь, фейри, небожитель, элементаль, нежить, конструкт, фамильяр, скакун, слуга/рука, рой.
2. **Utility / space (17)** — хижина, особняк, тайник, ключ, дверь, свиток, сигнализация, складное пространство.
3. **Illusion (11)** — зеркало, маска, двойник, морок, мираж, сон.
4. **Communication / senses (7)** — уста/язык, телепатия, речь, ночное зрение, поиск.
5. **Damage / terrain / special (8)** — кислота, растительность, взгляд, одержимость, время.

## Рекомендуемый добор

Не 60 отдельных иконок (57 gap + 3 weak), а **24–32 painted-иконки** по семействам.
Это закрывает почти все 319 заклинаний при сохранении единого стиля; остальные
5–10% остаются на осознанный generic fallback.
