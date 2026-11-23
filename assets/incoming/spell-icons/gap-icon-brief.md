# Brief: 32 painted-иконки для закрытия пробелов

Цель: закрыть 60 weak/gap-строк из `gaps.md`, не рисуя по иконке на каждое
заклинание. Стиль — как у Colorless Lab C23–C25: painted, тёплый, читаемый
силуэт, прозрачный фон, без текста и рамок. Формат — PNG 256×256 RGBA (исходник
лучше 512×512), объект по центру, поля 8–12%, читаемость на 32 px.

## Общие правила

- Один главный объект + 1–2 характерные детали; не коллаж.
- Палитра: тёплый металл, кожа, дерево, приглушённые магия-цвета; без неона и
  тяжёлого 3D. Акцент — один на иконку.
- Магические эффекты — мягкое свечение, а не фотореалистичный огонь.
- Не добавлять: текст, цифры, водяные знаки, логотипы, внешние ссылки.
- Для summon-иконок существо должно быть видно целиком/по грудь, а не только
  глаз или силуэт.
- Для utility-иконок важнее узнаваемый предмет, чем «магическая аура».

## Summon (10)

| # | id | Образ | Заклинания |
|---:|---|---|---|
| 1 | `summon-beast` | Морда/голова зверя (волк или медведь) в круглом магическом ореоле | Conjure Animals, Animal Messenger |
| 2 | `summon-fey` | Крылатая фея/мотылёк в светящемся круге, тонкие рога | Conjure Fey, Conjure Woodland Beings |
| 3 | `summon-celestial` | Ангельское крыло/нимб в золотом свете, без лица | Conjure Celestial |
| 4 | `summon-elemental` | Вихрь из четырёх стихий (огонь/вода/земля/воздух) в сфере | Conjure Elemental, Conjure Minor Elementals |
| 5 | `summon-undead` | Костяная рука, поднимающаяся из фиолетовой земли | Animate Dead, Create Undead |
| 6 | `summon-construct` | Голем/каменный кулак с рунами, оживающий | Animate Objects, Faithful Hound (construct) |
| 7 | `familiar` | Маленький зверёк (кот/ворон) на плече/в ладони, магическая искра | Find Familiar |
| 8 | `steed` | Голова коня в упряжи, призрачная дымка | Find Steed, Phantom Steed |
| 9 | `servant-hand` | Бестелесная перчатка/рука, держащая предмет | Unseen Servant, Mage Hand, Arcane Hand |
| 10 | `swarm` | Облако насекомых/птиц, собирающееся в круг | Insect Plague |

## Illusion (6)

| # | id | Образ | Заклинания |
|---:|---|---|---|
| 11 | `mirror-double` | Зеркало с отражением, которое отличается от оригинала | Mirror Image, Simulacrum, Clone |
| 12 | `mask-disguise` | Маска с двумя лицами (одно своё, одно чужое) | Disguise Self, Seeming, Arcanist's Magic Aura |
| 13 | `mirage` | Пустынный мираж/дрожащий воздух над крепостью | Hallucinatory Terrain, Mirage Arcane |
| 14 | `dream` | Луна/облако сна с глазом внутри | Dream, Sleep |
| 15 | `illusion-aura` | Радужная дымка вокруг предмета, искажающая контур | Minor/Silent/Major Image, Programmed Illusion |
| 16 | `phantom` | Полупрозрачный силуэт, выходящий из стены | Project Image, Mislead, Phantasmal Killer |

## Utility / space (8)

| # | id | Образ | Заклинания |
|---:|---|---|---|
| 17 | `hut` | Круглая хижина/купол из плетёных веток с тёплым окном | Tiny Hut, Rope Trick |
| 18 | `mansion` | Миниатюрный особняк/дверь в никуда с золотым светом | Magnificent Mansion, Private Sanctum |
| 19 | `secret-chest` | Сундук с двойным дном/ключом, лёгкая дымка | Secret Chest, Instant Summons |
| 20 | `key-door` | Ключ, вставленный в дверь с рунами | Knock, Arcane Lock, Alarm |
| 21 | `scroll-rune` | Свиток с руной и пером, край которого светится | Contingency, Glyph of Warding, Symbol |
| 22 | `alarm-ward` | Колокольчик/руна на растяжке, тонкое свечение | Alarm, Warding Bond |
| 23 | `folded-space` | Сложенный лист пространства/портал-складка | Demiplane, Rope Trick, Secret Chest |
| 24 | `creation` | Рука, собирающая предмет из искр/глины | Fabricate, Creation, Mending |

## Communication / senses (4)

| # | id | Образ | Заклинания |
|---:|---|---|---|
| 25 | `mouth-message` | Губы/язык с летящей светящейся руной | Message, Sending, Magic Mouth |
| 26 | `telepathy` | Две головы, соединённые дугой/волной | Telepathic Bond, Speak with Animals/Plants |
| 27 | `night-vision` | Глаз с кошачьим зрачком в тёмном ореоле | Darkvision, See Invisibility |
| 28 | `tongues` | Два языка/свиток с разными письменами | Comprehend Languages, Tongues |

## Damage / terrain / special (6)

| # | id | Образ | Заклинания |
|---:|---|---|---|
| 29 | `acid` | Зелёная кислота: капля, разъедающая камень | Acid Splash, Acid Arrow |
| 30 | `force` | Силовой кулак/молот из полупрозрачного света | Magic Missile, Eldritch Blast, Wall of Force |
| 31 | `thorns` | Клубок шипов/лоз, пробивающий землю | Plant Growth, Wall of Thorns, Entangle |
| 32 | `grease` | Лужа масла с радужным блеском | Grease |

## Что НЕ надо рисовать

- 319 уникальных иконок.
- Отдельные иконки для каждого варианта школы (Evocation, Abjuration...).
- Иконки для заклинаний, которые уже попадают в `exact`/`strong` (см.
  `spell-icon-map.csv`).
- Кислоту как «зелёный яд»: она должна отличаться от `C25_01_poison`.
- Силу как «ещё один fireball»: нужен именно силовой объект (кулак, молот,
  сфера, стена).

## Приёмка

- 256×256 (или 512×512), RGBA, прозрачные углы.
- Читается на 32 px: силуэт + основной цвет + 1–2 детали.
- Рядом с 48 существующими иконками не выбивается по палитре и толщине
  «мазка».
- Имя файла = стабильный id (`summon-beast.png`), без пробелов.
- Для каждой иконки записать: id, исходный объект, 3–6 заклинаний, fit
  (`exact`/`strong`), дату и автора.
