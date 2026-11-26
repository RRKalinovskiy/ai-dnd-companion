/**
 * Russian display names for the SRD 5.1 content pack.
 *
 * Only names live here. Long descriptions are handled by the locale-aware
 * content tables in `src/i18n/content`, so every lookup keeps a caller-provided
 * source-language fallback. Keys are the stable ids from
 * `src/content/srd/pack-2014.json`; values are the short Russian names used
 * across the UI.
 */

import { getActiveLocale } from './locale'
import type { Locale } from './types'
import { isProperName } from './content/properNames'
import ruItemNamesData from './content/ru-item-names.json'
import enItemNamesData from './content/en-item-names.json'
import enNpcNamesData from './content/en-npc-names.json'
import enWorldNamesData from './content/en-world-names.json'
import type {
  ContentNameKindInput,
  ContentNameTableKey,
  ContentNameTables,
  PartialContentNameTables
} from './content/types'

export type {
  ContentNameKind,
  ContentNameKindInput,
  ContentNameTableKey,
  ContentNameTables,
  PartialContentNameTables
} from './content/types'

export const contentRu: ContentNameTables = {
  classes: {
    barbarian: 'Варвар',
    bard: 'Бард',
    cleric: 'Жрец',
    druid: 'Друид',
    fighter: 'Воин',
    monk: 'Монах',
    paladin: 'Паладин',
    ranger: 'Следопыт',
    rogue: 'Плут',
    sorcerer: 'Чародей',
    warlock: 'Колдун',
    wizard: 'Волшебник',
  },
  subclasses: {
    // barbarian (Варвар)
    'path-of-the-berserker': 'Путь берсерка',

    // bard (Бард)
    'college-of-lore': 'Коллегия знаний',
    'college-of-swords': 'Коллегия Мечей',

    // cleric (Жрец)
    'life-domain': 'Домен жизни',

    // druid (Друид)
    'circle-of-the-land': 'Круг земли',

    // fighter (Воин)
    champion: 'Чемпион',
    'battle-master': 'Мастер боя',

    // monk (Монах)
    'way-of-the-open-hand': 'Путь открытой ладони',

    // paladin (Паладин)
    'oath-of-devotion': 'Клятва преданности',

    // ranger (Следопыт)
    hunter: 'Охотник',

    // rogue (Плут)
    thief: 'Вор',

    // sorcerer (Чародей)
    'draconic-bloodline': 'Драконье происхождение',

    // warlock (Колдун)
    'the-fiend': 'Исчадие',

    // wizard (Волшебник)
    'school-of-evocation': 'Школа воплощения',
  },
  spells: {
    // Заговоры
    'acid-splash': 'Брызги кислоты',
    'chill-touch': 'Леденящее прикосновение',
    'dancing-lights': 'Пляшущие огоньки',
    druidcraft: 'Друидическая магия',
    'eldritch-blast': 'Мистический заряд',
    'fire-bolt': 'Огненный снаряд',
    guidance: 'Наставление',
    light: 'Свет',
    'mage-hand': 'Волшебная рука',
    mending: 'Починка',
    message: 'Сообщение',
    'minor-illusion': 'Малая иллюзия',
    'poison-spray': 'Ядовитые брызги',
    prestidigitation: 'Фокусы',
    'produce-flame': 'Сотворение пламени',
    'ray-of-frost': 'Луч холода',
    resistance: 'Сопротивление',
    'sacred-flame': 'Священное пламя',
    shillelagh: 'Шиллейла',
    'shocking-grasp': 'Электрошок',
    'spare-the-dying': 'Не дать умереть',
    thaumaturgy: 'Тауматургия',
    'true-strike': 'Верный удар',
    'vicious-mockery': 'Злая насмешка',

    // 1 уровень
    alarm: 'Сигнализация',
    'animal-friendship': 'Дружба с животными',
    bane: 'Порча',
    bless: 'Благословение',
    'burning-hands': 'Огненные ладони',
    'charm-person': 'Очарование личности',
    'color-spray': 'Цветной веер',
    command: 'Приказ',
    'comprehend-languages': 'Понимание языков',
    'create-or-destroy-water': 'Сотворение или уничтожение воды',
    'cure-wounds': 'Лечение ран',
    'detect-evil-and-good': 'Обнаружение зла и добра',
    'detect-magic': 'Обнаружение магии',
    'detect-poison-and-disease': 'Обнаружение яда и болезней',
    'disguise-self': 'Маскировка',
    'divine-favor': 'Божественное благоволение',
    entangle: 'Опутывание',
    'expeditious-retreat': 'Ускоренное отступление',
    'faerie-fire': 'Огонь фей',
    'false-life': 'Ложная жизнь',
    'feather-fall': 'Падение пёрышком',
    'find-familiar': 'Поиск фамильяра',
    'floating-disk': 'Плавающий диск',
    'fog-cloud': 'Облако тумана',
    goodberry: 'Добрые ягоды',
    grease: 'Жир',
    'guiding-bolt': 'Направляющий снаряд',
    'healing-word': 'Лечащее слово',
    'hellish-rebuke': 'Адское возмездие',
    heroism: 'Героизм',
    'hideous-laughter': 'Жуткий смех',
    'hunters-mark': 'Метка охотника',
    identify: 'Опознание',
    'illusory-script': 'Иллюзорные письмена',
    'inflict-wounds': 'Нанесение ран',
    jump: 'Прыжок',
    longstrider: 'Скороход',
    'mage-armor': 'Доспех мага',
    'magic-missile': 'Волшебная стрела',
    'protection-from-evil-and-good': 'Защита от зла и добра',
    'purify-food-and-drink': 'Очищение пищи и воды',
    sanctuary: 'Святилище',
    shield: 'Щит',
    'shield-of-faith': 'Щит веры',
    'silent-image': 'Немая иллюзия',
    sleep: 'Сон',
    'speak-with-animals': 'Разговор с животными',
    thunderwave: 'Громовая волна',
    'unseen-servant': 'Невидимый слуга',

    // 2 уровень
    'acid-arrow': 'Кислотная стрела',
    aid: 'Помощь',
    'alter-self': 'Изменение себя',
    'animal-messenger': 'Животное-посланник',
    'arcane-lock': 'Волшебный замок',
    'arcanists-magic-aura': 'Магическая аура чародея',
    augury: 'Предзнаменование',
    barkskin: 'Дубовая кора',
    blindnessdeafness: 'Слепота/глухота',
    blur: 'Размытие',
    'branding-smite': 'Клеймящая кара',
    'calm-emotions': 'Успокоение эмоций',
    'continual-flame': 'Вечное пламя',
    darkness: 'Тьма',
    darkvision: 'Тёмное зрение',
    'detect-thoughts': 'Обнаружение мыслей',
    'enhance-ability': 'Усиление характеристики',
    enlargereduce: 'Увеличение/уменьшение',
    enthrall: 'Заворожение',
    'find-steed': 'Поиск скакуна',
    'find-traps': 'Поиск ловушек',
    'flame-blade': 'Пламенный клинок',
    'flaming-sphere': 'Пылающая сфера',
    'gentle-repose': 'Тихое упокоение',
    'gust-of-wind': 'Порыв ветра',
    'heat-metal': 'Раскаление металла',
    'hold-person': 'Удержание личности',
    invisibility: 'Невидимость',
    knock: 'Стук',
    'lesser-restoration': 'Малое восстановление',
    levitate: 'Левитация',
    'locate-animals-or-plants': 'Поиск животных или растений',
    'locate-object': 'Поиск предмета',
    'magic-mouth': 'Волшебные уста',
    'magic-weapon': 'Волшебное оружие',
    'mirror-image': 'Зеркальное отражение',
    'misty-step': 'Туманный шаг',
    moonbeam: 'Лунный луч',
    'pass-without-trace': 'Пройти без следа',
    'prayer-of-healing': 'Молитва исцеления',
    'protection-from-poison': 'Защита от яда',
    'ray-of-enfeeblement': 'Луч слабости',
    'rope-trick': 'Верёвочный трюк',
    'scorching-ray': 'Жгучий луч',
    'see-invisibility': 'Видеть невидимое',
    shatter: 'Дребезг',
    silence: 'Тишина',
    'spider-climb': 'Паучье лазание',
    'spike-growth': 'Шипы',
    'spiritual-weapon': 'Духовное оружие',
    suggestion: 'Внушение',
    'warding-bond': 'Оберегающая связь',
    web: 'Паутина',
    'zone-of-truth': 'Зона правды',

    // 3 уровень
    'animate-dead': 'Оживление мёртвых',
    'beacon-of-hope': 'Маяк надежды',
    'bestow-curse': 'Проклятие',
    blink: 'Мерцание',
    'call-lightning': 'Призыв молнии',
    clairvoyance: 'Ясновидение',
    'conjure-animals': 'Призыв животных',
    counterspell: 'Контрзаклинание',
    'create-food-and-water': 'Создание еды и воды',
    daylight: 'Дневной свет',
    'dispel-magic': 'Рассеивание магии',
    fear: 'Страх',
    fireball: 'Огненный шар',
    fly: 'Полёт',
    'gaseous-form': 'Газообразная форма',
    'glyph-of-warding': 'Охраняющий знак',
    haste: 'Ускорение',
    'hypnotic-pattern': 'Гипнотический узор',
    'lightning-bolt': 'Молния',
    'magic-circle': 'Магический круг',
    'major-image': 'Большая иллюзия',
    'mass-healing-word': 'Массовое лечащее слово',
    'meld-into-stone': 'Слияние с камнем',
    nondetection: 'Необнаружимость',
    'phantom-steed': 'Призрачный скакун',
    'plant-growth': 'Рост растений',
    'protection-from-energy': 'Защита от энергии',
    'remove-curse': 'Снятие проклятия',
    revivify: 'Оживление',
    sending: 'Послание',
    'sleet-storm': 'Ледяная буря',
    slow: 'Замедление',
    'speak-with-dead': 'Разговор с мёртвыми',
    'speak-with-plants': 'Разговор с растениями',
    'spirit-guardians': 'Духи-хранители',
    'stinking-cloud': 'Зловонное облако',
    'tiny-hut': 'Маленькая хижина',
    tongues: 'Языки',
    'vampiric-touch': 'Вампирское прикосновение',
    'water-breathing': 'Дыхание под водой',
    'water-walk': 'Хождение по воде',
    'wind-wall': 'Стена ветра',

    // 4 уровень
    'arcane-eye': 'Магический глаз',
    banishment: 'Изгнание',
    'black-tentacles': 'Чёрные щупальца',
    blight: 'Увядание',
    compulsion: 'Принуждение',
    confusion: 'Замешательство',
    'conjure-minor-elementals': 'Призыв малых элементалей',
    'conjure-woodland-beings': 'Призыв лесных существ',
    'control-water': 'Управление водой',
    'death-ward': 'Защита от смерти',
    'dimension-door': 'Дверь измерений',
    divination: 'Прорицание',
    'dominate-beast': 'Подчинение зверя',
    fabricate: 'Изготовление',
    'faithful-hound': 'Верный пёс',
    'fire-shield': 'Огненный щит',
    'freedom-of-movement': 'Свобода перемещения',
    'giant-insect': 'Гигантское насекомое',
    'greater-invisibility': 'Улучшенная невидимость',
    'guardian-of-faith': 'Страж веры',
    'hallucinatory-terrain': 'Иллюзорная местность',
    'ice-storm': 'Ледяной шторм',
    'locate-creature': 'Поиск существа',
    'phantasmal-killer': 'Призрачный убийца',
    polymorph: 'Полиморф',
    'private-sanctum': 'Тайное святилище',
    'resilient-sphere': 'Упругий шар',
    'secret-chest': 'Тайный сундук',
    'stone-shape': 'Формовка камня',
    stoneskin: 'Каменная кожа',
    'wall-of-fire': 'Стена огня',

    // 5 уровень
    'animate-objects': 'Оживление предметов',
    'antilife-shell': 'Оболочка антижизни',
    'arcane-hand': 'Магическая рука',
    awaken: 'Пробуждение',
    cloudkill: 'Облако смерти',
    commune: 'Общение',
    'commune-with-nature': 'Общение с природой',
    'cone-of-cold': 'Конус холода',
    'conjure-elemental': 'Призыв элементаля',
    'contact-other-plane': 'Контакт с иным планом',
    contagion: 'Заражение',
    creation: 'Сотворение',
    'dispel-evil-and-good': 'Изгнание зла и добра',
    'dominate-person': 'Подчинение личности',
    dream: 'Сновидение',
    'flame-strike': 'Огненный удар',
    geas: 'Гейс',
    'greater-restoration': 'Великое восстановление',
    hallow: 'Освящение',
    'hold-monster': 'Удержание монстра',
    'insect-plague': 'Нашествие насекомых',
    'legend-lore': 'Знание легенд',
    'mass-cure-wounds': 'Массовое лечение ран',
    mislead: 'Обман',
    'modify-memory': 'Изменение памяти',
    passwall: 'Проход сквозь стены',
    'planar-binding': 'Планарное связывание',
    'raise-dead': 'Воскрешение',
    reincarnate: 'Реинкарнация',
    scrying: 'Наблюдение',
    seeming: 'Кажимость',
    telekinesis: 'Телекинез',
    'telepathic-bond': 'Телепатическая связь',
    'teleportation-circle': 'Круг телепортации',
    'tree-stride': 'Шаг по деревьям',
    'wall-of-force': 'Стена силы',
    'wall-of-stone': 'Каменная стена',

    // 6 уровень
    'blade-barrier': 'Барьер клинков',
    'chain-lightning': 'Цепная молния',
    'circle-of-death': 'Круг смерти',
    'conjure-fey': 'Призыв фей',
    contingency: 'Запасной план',
    'create-undead': 'Создание нежити',
    disintegrate: 'Дезинтеграция',
    eyebite: 'Дурной глаз',
    'find-the-path': 'Поиск пути',
    'flesh-to-stone': 'Окаменение',
    forbiddance: 'Запрет',
    'freezing-sphere': 'Ледяная сфера',
    'globe-of-invulnerability': 'Сфера неуязвимости',
    'guards-and-wards': 'Стражи и чары',
    harm: 'Вред',
    heal: 'Исцеление',
    'heroes-feast': 'Пир героев',
    'instant-summons': 'Мгновенный призыв',
    'irresistible-dance': 'Неотразимый танец',
    'magic-jar': 'Волшебный сосуд',
    'mass-suggestion': 'Массовое внушение',
    'move-earth': 'Движение земли',
    'planar-ally': 'Планарный союзник',
    'programmed-illusion': 'Запрограммированная иллюзия',
    sunbeam: 'Солнечный луч',
    'transport-via-plants': 'Перемещение через растения',
    'true-seeing': 'Истинное зрение',
    'wall-of-ice': 'Ледяная стена',
    'wall-of-thorns': 'Стена шипов',
    'wind-walk': 'Хождение по ветру',
    'word-of-recall': 'Слово возвращения',

    // 7 уровень
    'arcane-sword': 'Магический меч',
    'conjure-celestial': 'Призыв небожителя',
    'delayed-blast-fireball': 'Огненный шар с задержкой',
    'divine-word': 'Божественное слово',
    etherealness: 'Эфирность',
    'finger-of-death': 'Перст смерти',
    'fire-storm': 'Огненная буря',
    forcecage: 'Силовая клетка',
    'magnificent-mansion': 'Великолепный особняк',
    'mirage-arcane': 'Магический мираж',
    'plane-shift': 'Сдвиг плана',
    'prismatic-spray': 'Призматический веер',
    'project-image': 'Проекция изображения',
    regenerate: 'Регенерация',
    resurrection: 'Возрождение',
    'reverse-gravity': 'Обратная гравитация',
    sequester: 'Изоляция',
    simulacrum: 'Симулякр',
    symbol: 'Символ',
    teleport: 'Телепортация',

    // 8 уровень
    'animal-shapes': 'Животные формы',
    'antimagic-field': 'Поле антимагии',
    antipathysympathy: 'Антипатия/симпатия',
    clone: 'Клон',
    'control-weather': 'Управление погодой',
    demiplane: 'Демиплан',
    'dominate-monster': 'Подчинение монстра',
    earthquake: 'Землетрясение',
    feeblemind: 'Слабоумие',
    glibness: 'Красноречие',
    'holy-aura': 'Святая аура',
    'incendiary-cloud': 'Воспламеняющееся облако',
    maze: 'Лабиринт',
    'mind-blank': 'Пустой разум',
    'power-word-stun': 'Слово силы: оглушение',
    sunburst: 'Солнечная вспышка',

    // 9 уровень
    'astral-projection': 'Астральная проекция',
    foresight: 'Предвидение',
    gate: 'Врата',
    imprisonment: 'Заключение',
    'mass-heal': 'Массовое исцеление',
    'meteor-swarm': 'Метеоритный рой',
    'power-word-kill': 'Слово силы: смерть',
    'prismatic-wall': 'Призматическая стена',
    shapechange: 'Изменение формы',
    'storm-of-vengeance': 'Буря мести',
    'time-stop': 'Остановка времени',
    'true-polymorph': 'Истинный полиморф',
    'true-resurrection': 'Истинное воскрешение',
    weird: 'Кошмар',
    wish: 'Желание',
  },
  conditions: {
    incapacitated: 'Недееспособен',
    unconscious: 'Без сознания',
    dead: 'Повержен',
    prone: 'Сбит с ног',
    poisoned: 'Отравлен',
    frightened: 'Испуган',
    restrained: 'Опутан',
    stunned: 'Оглушён',
    blinded: 'Ослеплён',
    deafened: 'Оглох',
    charmed: 'Очарован',
    dominated: 'Подчинён',
    exhaustion: 'Истощение',
    'faerie-fired': 'Подсвечен',
    'vicious-mockery': 'Злая насмешка',
    grappled: 'Схвачен',
    invisible: 'Невидим',
    paralyzed: 'Парализован',
    petrified: 'Окаменел',
  },
  features: {
    // barbarian (Варвар)
    'barbarian-rage': 'Ярость',
    'barbarian-unarmored-defense': 'Защита без доспехов',
    'barbarian-reckless-attack': 'Безрассудная атака',
    'barbarian-danger-sense': 'Чувство опасности',
    'barbarian-primal-path': 'Первобытный путь',
    'barbarian-ability-score-improvement': 'Улучшение характеристик',
    'barbarian-extra-attack': 'Дополнительная атака',
    'barbarian-fast-movement': 'Быстрое перемещение',
    'barbarian-feral-instinct': 'Звериный инстинкт',
    'barbarian-ability-score-improvement-8': 'Улучшение характеристик',
    'barbarian-brutal-critical': 'Жестокий критический удар (1 кость)',
    'barbarian-relentless': 'Неутомимость',
    'barbarian-ability-score-improvement-12': 'Улучшение характеристик',
    'barbarian-brutal-critical-13': 'Жестокий критический удар (2 кости)',
    'barbarian-persistent-rage': 'Неугасающая ярость',
    'barbarian-ability-score-improvement-16': 'Улучшение характеристик',
    'barbarian-brutal-critical-17': 'Жестокий критический удар (3 кости)',
    'barbarian-indomitable-might': 'Несокрушимая мощь',
    'barbarian-ability-score-improvement-19': 'Улучшение характеристик',
    'barbarian-primal-champion': 'Первобытный чемпион',

    // path-of-the-berserker (Путь берсерка)
    'barbarian-path-of-the-berserker-frenzy': 'Неистовство',
    'barbarian-path-of-the-berserker-mindless-rage': 'Бездумная ярость',
    'barbarian-path-of-the-berserker-intimidating-presence': 'Устрашающее присутствие',
    'barbarian-path-of-the-berserker-retaliation': 'Ответный удар',

    // bard (Бард)
    'bard-spellcasting': 'Использование заклинаний',
    'bard-bardic-inspiration': 'Бардовское вдохновение (к6)',
    'bard-jack-of-all-trades': 'Мастер на все руки',
    'bard-song-of-rest': 'Песнь отдыха (к6)',
    'bard-college': 'Бардовский колледж',
    'bard-expertise': 'Компетентность',
    'bard-ability-score-improvement': 'Улучшение характеристик',
    'bard-bardic-inspiration-5': 'Бардовское вдохновение (к8)',
    'bard-font-of-inspiration': 'Источник вдохновения',
    'bard-countercharm': 'Противочары',
    'bard-ability-score-improvement-8': 'Улучшение характеристик',
    'bard-song-of-rest-9': 'Песнь отдыха (к8)',
    'bard-bardic-inspiration-10': 'Бардовское вдохновение (к10)',
    'bard-expertise-10': 'Компетентность',
    'bard-magical-secrets': 'Магические тайны',
    'bard-ability-score-improvement-12': 'Улучшение характеристик',
    'bard-song-of-rest-13': 'Песнь отдыха (к10)',
    'bard-magical-secrets-14': 'Магические тайны',
    'bard-bardic-inspiration-15': 'Бардовское вдохновение (к12)',
    'bard-ability-score-improvement-16': 'Улучшение характеристик',
    'bard-song-of-rest-17': 'Песнь отдыха (к12)',
    'bard-magical-secrets-18': 'Магические тайны',
    'bard-ability-score-improvement-19': 'Улучшение характеристик',
    'bard-superior-inspiration': 'Превосходное вдохновение',

    // college-of-lore (Коллегия знаний)
    'bard-college-of-lore-bonus-proficiencies': 'Дополнительные владения',
    'bard-college-of-lore-cutting-words': 'Колкие слова',
    'bard-college-of-lore-additional-magical-secrets': 'Дополнительные магические тайны',
    'bard-college-of-lore-peerless-skill': 'Непревзойдённый навык',

    // college-of-swords (Коллегия мечей, homebrew)
    'blade-flourish': 'Клинковый флориш',

    // cleric (Жрец)
    'cleric-spellcasting': 'Использование заклинаний',
    'cleric-divine-domain': 'Божественный домен',
    'cleric-channel-divinity': 'Проведение божественной силы (1/отдых)',
    'cleric-ability-score-improvement': 'Улучшение характеристик',
    'cleric-destroy-undead': 'Уничтожение нежити (ПО 1/2)',
    'cleric-channel-divinity-6': 'Проведение божественной силы (2/отдых)',
    'cleric-ability-score-improvement-8': 'Улучшение характеристик',
    'cleric-destroy-undead-8': 'Уничтожение нежити (ПО 1)',
    'cleric-divine-intervention': 'Божественное вмешательство',
    'cleric-destroy-undead-11': 'Уничтожение нежити (ПО 2)',
    'cleric-ability-score-improvement-12': 'Улучшение характеристик',
    'cleric-destroy-undead-14': 'Уничтожение нежити (ПО 3)',
    'cleric-ability-score-improvement-16': 'Улучшение характеристик',
    'cleric-destroy-undead-17': 'Уничтожение нежити (ПО 4)',
    'cleric-channel-divinity-18': 'Проведение божественной силы (3/отдых)',
    'cleric-ability-score-improvement-19': 'Улучшение характеристик',
    'cleric-divine-intervention-improvement': 'Улучшение божественного вмешательства',

    // life-domain (Домен жизни)
    'cleric-life-domain-bonus-proficiency': 'Дополнительное владение',
    'cleric-life-domain-disciple-of-life': 'Ученик жизни',
    'cleric-life-domain-channel-divinity-preserve-life': 'Проведение божественной силы: сохранение жизни',
    'cleric-life-domain-blessed-healer': 'Благословенный целитель',
    'cleric-life-domain-divine-strike': 'Божественный удар',
    'cleric-life-domain-supreme-healing': 'Высшее исцеление',

    // druid (Друид)
    'druid-druidic': 'Друидический язык',
    'druid-spellcasting': 'Использование заклинаний',
    'druid-wild-shape': 'Дикий облик',
    'druid-circle': 'Друидский круг',
    'druid-wild-shape-improvement': 'Улучшение дикого облика',
    'druid-ability-score-improvement': 'Улучшение характеристик',
    'druid-wild-shape-improvement-8': 'Улучшение дикого облика',
    'druid-ability-score-improvement-8': 'Улучшение характеристик',
    'druid-ability-score-improvement-12': 'Улучшение характеристик',
    'druid-ability-score-improvement-16': 'Улучшение характеристик',
    'druid-timeless-body': 'Нестареющее тело',
    'druid-beast-spells': 'Звериные заклинания',
    'druid-ability-score-improvement-19': 'Улучшение характеристик',
    'druid-archdruid': 'Архидруид',

    // circle-of-the-land (Круг земли)
    'druid-circle-of-the-land-bonus-cantrip': 'Дополнительный фокус',
    'druid-circle-of-the-land-natural-recovery': 'Природное восстановление',
    'druid-circle-of-the-land-circle-spells': 'Заклинания круга',
    'druid-circle-of-the-land-lands-stride': 'Шаг по земле',
    'druid-circle-of-the-land-natures-ward': 'Оберег природы',
    'druid-circle-of-the-land-natures-sanctuary': 'Святилище природы',

    // fighter (Воин)
    'fighter-fighting-style': 'Боевой стиль',
    'fighter-second-wind': 'Второе дыхание',
    'fighter-action-surge': 'Прилив действий (1 использование)',
    'fighter-martial-archetype': 'Военный архетип',
    'fighter-ability-score-improvement': 'Улучшение характеристик',
    'fighter-extra-attack': 'Дополнительная атака',
    'fighter-ability-score-improvement-6': 'Улучшение характеристик',
    'fighter-ability-score-improvement-8': 'Улучшение характеристик',
    'fighter-indomitable': 'Несокрушимость (1 использование)',
    'fighter-extra-attack-11': 'Дополнительная атака (2)',
    'fighter-ability-score-improvement-12': 'Улучшение характеристик',
    'fighter-indomitable-13': 'Несокрушимость (2 использования)',
    'fighter-ability-score-improvement-14': 'Улучшение характеристик',
    'fighter-ability-score-improvement-16': 'Улучшение характеристик',
    'fighter-action-surge-17': 'Прилив действий (2 использования)',
    'fighter-indomitable-17': 'Несокрушимость (3 использования)',
    'fighter-ability-score-improvement-19': 'Улучшение характеристик',
    'fighter-extra-attack-20': 'Дополнительная атака (3)',

    // homebrew Battle Master / seed fighter
    'two-weapon-fighting': 'Сражение двумя оружиями',
    'fighting-style-defense': 'Боевой стиль: Оборона',
    'combat-superiority': 'Боевое превосходство',
    'maneuver-riposte': 'Приём: Ответный удар',
    'maneuver-precision-attack': 'Приём: Точная атака',
    'maneuver-trip-attack': 'Приём: Подсечка',

    // champion (Чемпион)
    'fighter-champion-improved-critical': 'Улучшенный критический удар',
    'fighter-champion-remarkable-athlete': 'Выдающийся атлет',
    'fighter-champion-additional-fighting-style': 'Дополнительный боевой стиль',
    'fighter-champion-superior-critical': 'Превосходный критический удар',
    'fighter-champion-survivor': 'Выживший',

    // monk (Монах)
    'monk-unarmored-defense': 'Защита без доспехов',
    'monk-martial-arts': 'Боевые искусства',
    'monk-ki': 'Ки',
    'monk-unarmored-movement': 'Перемещение без доспехов',
    'monk-monastic-tradition': 'Монастырская традиция',
    'monk-deflect-missiles': 'Отражение снарядов',
    'monk-ability-score-improvement': 'Улучшение характеристик',
    'monk-slow-fall': 'Медленное падение',
    'monk-extra-attack': 'Дополнительная атака',
    'monk-stunning-strike': 'Ошеломляющий удар',
    'monk-ki-empowered-strikes': 'Удары, усиленные ки',
    'monk-evasion': 'Уклонение',
    'monk-stillness-of-mind': 'Спокойствие разума',
    'monk-ability-score-improvement-8': 'Улучшение характеристик',
    'monk-unarmored-movement-improvement': 'Улучшение перемещения без доспехов',
    'monk-purity-of-body': 'Чистота тела',
    'monk-ability-score-improvement-12': 'Улучшение характеристик',
    'monk-tongue-of-the-sun-and-moon': 'Язык солнца и луны',
    'monk-diamond-soul': 'Алмазная душа',
    'monk-timeless-body': 'Нестареющее тело',
    'monk-ability-score-improvement-16': 'Улучшение характеристик',
    'monk-empty-body': 'Пустое тело',
    'monk-ability-score-improvement-19': 'Улучшение характеристик',
    'monk-perfect-self': 'Совершенное «я»',

    // way-of-the-open-hand (Путь открытой ладони)
    'monk-way-of-the-open-hand-open-hand-technique': 'Техника открытой ладони',
    'monk-way-of-the-open-hand-wholeness-of-body': 'Целостность тела',
    'monk-way-of-the-open-hand-tranquility': 'Безмятежность',
    'monk-way-of-the-open-hand-quivering-palm': 'Дрожащая ладонь',

    // paladin (Паладин)
    'paladin-divine-sense': 'Божественное чувство',
    'paladin-lay-on-hands': 'Наложение рук',
    'paladin-fighting-style': 'Боевой стиль',
    'paladin-spellcasting': 'Использование заклинаний',
    'paladin-divine-smite': 'Божественная кара',
    'paladin-divine-health': 'Божественное здоровье',
    'paladin-sacred-oath': 'Священная клятва',
    'paladin-ability-score-improvement': 'Улучшение характеристик',
    'paladin-extra-attack': 'Дополнительная атака',
    'paladin-aura-of-protection': 'Аура защиты',
    'paladin-ability-score-improvement-8': 'Улучшение характеристик',
    'paladin-aura-of-courage': 'Аура мужества',
    'paladin-improved-divine-smite': 'Улучшенная божественная кара',
    'paladin-ability-score-improvement-12': 'Улучшение характеристик',
    'paladin-cleansing-touch': 'Очищающее прикосновение',
    'paladin-ability-score-improvement-16': 'Улучшение характеристик',
    'paladin-aura-improvements': 'Улучшение аур',
    'paladin-ability-score-improvement-19': 'Улучшение характеристик',

    // oath-of-devotion (Клятва преданности)
    'paladin-oath-of-devotion-tenets-of-devotion': 'Заповеди преданности',
    'paladin-oath-of-devotion-oath-spells': 'Заклинания клятвы',
    'paladin-oath-of-devotion-channel-divinity': 'Проведение божественной силы',
    'paladin-oath-of-devotion-aura-of-devotion': 'Аура преданности',
    'paladin-oath-of-devotion-purity-of-spirit': 'Чистота духа',
    'paladin-oath-of-devotion-holy-nimbus': 'Святое сияние',

    // ranger (Следопыт)
    'ranger-favored-enemy': 'Избранный враг',
    'ranger-natural-explorer': 'Исследователь природы',
    'ranger-fighting-style': 'Боевой стиль',
    'ranger-spellcasting': 'Использование заклинаний',
    'ranger-archetype': 'Архетип следопыта',
    'ranger-primeval-awareness': 'Первобытное чутьё',
    'ranger-ability-score-improvement': 'Улучшение характеристик',
    'ranger-extra-attack': 'Дополнительная атака',
    'ranger-favored-enemy-and-natural-explorer-improvements': 'Улучшения избранного врага и исследователя природы',
    'ranger-ability-score-improvement-8': 'Улучшение характеристик',
    'ranger-lands-stride': 'Шаг по земле',
    'ranger-natural-explorer-improvement': 'Улучшение исследователя природы',
    'ranger-hide-in-plain-sight': 'Скрыться на виду',
    'ranger-ability-score-improvement-12': 'Улучшение характеристик',
    'ranger-favored-enemy-improvement': 'Улучшение избранного врага',
    'ranger-vanish': 'Исчезновение',
    'ranger-ability-score-improvement-16': 'Улучшение характеристик',
    'ranger-feral-senses': 'Звериные чувства',
    'ranger-ability-score-improvement-19': 'Улучшение характеристик',
    'ranger-foe-slayer': 'Гроза врагов',

    // hunter (Охотник)
    'ranger-hunter-hunters-prey': 'Добыча охотника',
    'ranger-hunter-defensive-tactics': 'Оборонительная тактика',
    'ranger-hunter-multiattack': 'Мультиатака',
    'ranger-hunter-superior-hunters-defense': 'Превосходная защита охотника',

    // rogue (Плут)
    'rogue-expertise': 'Компетентность',
    'rogue-sneak-attack': 'Скрытая атака',
    'rogue-thieves-cant': 'Воровской жаргон',
    'rogue-cunning-action': 'Хитрое действие',
    'rogue-roguish-archetype': 'Плутовской архетип',
    'rogue-ability-score-improvement': 'Улучшение характеристик',
    'rogue-uncanny-dodge': 'Невероятное уклонение',
    'rogue-expertise-6': 'Компетентность',
    'rogue-evasion': 'Уклонение',
    'rogue-ability-score-improvement-8': 'Улучшение характеристик',
    'rogue-ability-score-improvement-10': 'Улучшение характеристик',
    'rogue-reliable-talent': 'Надёжный талант',
    'rogue-ability-score-improvement-12': 'Улучшение характеристик',
    'rogue-blindsense': 'Слепое чувство',
    'rogue-slippery-mind': 'Скользкий ум',
    'rogue-ability-score-improvement-16': 'Улучшение характеристик',
    'rogue-elusive': 'Неуловимость',
    'rogue-ability-score-improvement-19': 'Улучшение характеристик',
    'rogue-stroke-of-luck': 'Удар удачи',

    // thief (Вор)
    'rogue-thief-fast-hands': 'Быстрые руки',
    'rogue-thief-second-story-work': 'Верхолаз',
    'rogue-thief-supreme-sneak': 'Высшая скрытность',
    'rogue-thief-use-magic-device': 'Использование магических предметов',
    'rogue-thief-thiefs-reflexes': 'Рефлексы вора',

    // sorcerer (Чародей)
    'sorcerer-spellcasting': 'Использование заклинаний',
    'sorcerer-sorcerous-origin': 'Чародейское происхождение',
    'sorcerer-font-of-magic': 'Источник магии',
    'sorcerer-metamagic': 'Метамагия',
    'sorcerer-ability-score-improvement': 'Улучшение характеристик',
    'sorcerer-ability-score-improvement-8': 'Улучшение характеристик',
    'sorcerer-metamagic-10': 'Метамагия',
    'sorcerer-ability-score-improvement-12': 'Улучшение характеристик',
    'sorcerer-ability-score-improvement-16': 'Улучшение характеристик',
    'sorcerer-metamagic-17': 'Метамагия',
    'sorcerer-ability-score-improvement-19': 'Улучшение характеристик',
    'sorcerer-sorcerous-restoration': 'Чародейское восстановление',

    // draconic-bloodline (Драконье происхождение)
    'sorcerer-draconic-bloodline-dragon-ancestor': 'Драконий предок',
    'sorcerer-draconic-bloodline-draconic-resilience': 'Драконья стойкость',
    'sorcerer-draconic-bloodline-elemental-affinity': 'Стихийное родство',
    'sorcerer-draconic-bloodline-dragon-wings': 'Драконьи крылья',
    'sorcerer-draconic-bloodline-draconic-presence': 'Драконье присутствие',

    // warlock (Колдун)
    'warlock-otherworldly-patron': 'Потусторонний покровитель',
    'warlock-pact-magic': 'Магия пакта',
    'warlock-eldritch-invocations': 'Мистические воззвания',
    'warlock-pact-boon': 'Дар пакта',
    'warlock-ability-score-improvement': 'Улучшение характеристик',
    'warlock-ability-score-improvement-8': 'Улучшение характеристик',
    'warlock-mystic-arcanum': 'Мистический аркан (6-й уровень)',
    'warlock-ability-score-improvement-12': 'Улучшение характеристик',
    'warlock-mystic-arcanum-13': 'Мистический аркан (7-й уровень)',
    'warlock-mystic-arcanum-15': 'Мистический аркан (8-й уровень)',
    'warlock-ability-score-improvement-16': 'Улучшение характеристик',
    'warlock-mystic-arcanum-17': 'Мистический аркан (9-й уровень)',
    'warlock-ability-score-improvement-19': 'Улучшение характеристик',
    'warlock-eldritch-master': 'Мистический мастер',

    // the-fiend (Исчадие)
    'warlock-the-fiend-expanded-spell-list': 'Расширенный список заклинаний',
    'warlock-the-fiend-dark-ones-blessing': 'Благословение Тёмного',
    'warlock-the-fiend-dark-ones-own-luck': 'Удача Тёмного',
    'warlock-the-fiend-fiendish-resilience': 'Дьявольская стойкость',
    'warlock-the-fiend-hurl-through-hell': 'Низвержение в ад',

    // wizard (Волшебник)
    'wizard-spellcasting': 'Использование заклинаний',
    'wizard-arcane-recovery': 'Магическое восстановление',
    'wizard-arcane-tradition': 'Магическая традиция',
    'wizard-ability-score-improvement': 'Улучшение характеристик',
    'wizard-ability-score-improvement-8': 'Улучшение характеристик',
    'wizard-ability-score-improvement-12': 'Улучшение характеристик',
    'wizard-ability-score-improvement-16': 'Улучшение характеристик',
    'wizard-spell-mastery': 'Мастерство заклинаний',
    'wizard-ability-score-improvement-19': 'Улучшение характеристик',
    'wizard-signature-spell': 'Фирменное заклинание',

    // school-of-evocation (Школа воплощения)
    'wizard-school-of-evocation-evocation-savant': 'Знаток воплощения',
    'wizard-school-of-evocation-sculpt-spells': 'Формовка заклинаний',
    'wizard-school-of-evocation-potent-cantrip': 'Могущественный фокус',
    'wizard-school-of-evocation-empowered-evocation': 'Усиленное воплощение',
    'wizard-school-of-evocation-overchannel': 'Перегрузка',
  },
  items: ruItemNamesData,
  // NPC and world names are Russian in the source content. EN overrides live
  // in `contentEn`; keeping these tables empty avoids duplicating names.
  npcs: {},
  world: {}
}

/**
 * English name overrides for content whose source name is Russian.
 *
 * SRD names and item names already have English sources, so they are not
 * duplicated here. Proper names that must stay Latin are listed separately in
 * `content/proper-names.json`.
 */
export const contentEn: PartialContentNameTables = {
  items: enItemNamesData,
  npcs: enNpcNamesData,
  world: enWorldNamesData
}

const KIND_TO_TABLE: Record<ContentNameKindInput, ContentNameTableKey> = {
  class: 'classes',
  subclass: 'subclasses',
  spell: 'spells',
  condition: 'conditions',
  feature: 'features',
  item: 'items',
  npc: 'npcs',
  world: 'world',
  classes: 'classes',
  subclasses: 'subclasses',
  spells: 'spells',
  conditions: 'conditions',
  features: 'features',
  items: 'items',
  npcs: 'npcs'
}

/**
 * Localized name for a content id.
 *
 * `ru` uses curated tables: SRD names, item names, and optional NPC/world
 * overrides. `en` uses English override tables for Russian-origin names and
 * otherwise the source `fallback` (English SRD, English item source, or the
 * transliterated EN name). Brand terms from `proper-names.json` always keep
 * their source spelling. Unknown ids and empty translations return `fallback`
 * untouched; when the fallback is empty the id itself is returned.
 *
 * The optional `locale` is for pure callers and tests. UI call sites can omit
 * it: `LocalizationProvider` keeps the active locale in sync.
 */
export function localizedName(
  kind: ContentNameKindInput,
  id: string,
  fallback: string,
  locale: Locale = getActiveLocale()
): string {
  if (isProperName(fallback)) return fallback

  const tableKey = KIND_TO_TABLE[kind]
  const tables: PartialContentNameTables = locale === 'en' ? contentEn : contentRu
  const translated = tableKey === undefined ? undefined : tables[tableKey]?.[id]
  if (translated !== undefined && translated.trim() !== '') {
    return translated
  }
  return typeof fallback === 'string' && fallback.trim() !== '' ? fallback : id
}
