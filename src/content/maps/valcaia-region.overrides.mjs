/**
 * Authored overrides for the Valcaia region template (M3 content pack).
 *
 * Source geometry comes from the committed Azgaar export. This file adds the
 * game-facing layer: localized names, discovery points, merchants, roads and
 * lore. It is intentionally data-only so the build script and tests can
 * validate it without any UI or database code.
 */
export const regionOverrides = {
  id: 'valcaia-region',
  version: 1,
  nameRu: 'Валкайя',
  nameEn: 'Valcaia',
  source: 'src/renderer/assets/azgaar-valcaia.json',
  svgAsset: 'src/content/maps/valcaia-region.svg',
  width: 1000,
  height: 800,
  crop: { x: 5600, y: 900, width: 2700, height: 2400 },
  biome: 'temperate-coast',
  lore:
    'Восточное побережье Валкайи живёт торговлей, солью и слухами о старой башне. ' +
    'Сариз держит порт, Харгу — речную переправу, а гильдейские караваны связывают ' +
    'берег с медными рудниками Каласа. Защита побережья слабеет, и на дорогах ' +
    'всё чаще встречаются чужие флаги.',
  settlements: [
    { burgId: 'burg-1', x: 700, y: 430, nameRu: 'Сариз', nameEn: 'Sariz', description: 'Портовый город и столица Пихамии.', cityTemplateId: 'valcaia-port', cityEntranceId: 'entrance' },
    { burgId: 'burg-2', x: 560, y: 480, nameRu: 'Харгу', nameEn: 'Khargu', description: 'Речной город на старом тракте.' },
    { burgId: 'burg-3', x: 600, y: 360, nameRu: 'Кир', nameEn: 'Kir', description: 'Город у старой башни, живёт кузнечным делом.' },
    { burgId: 'burg-14', x: 620, y: 430, nameRu: 'Мапджес', nameEn: 'Mapjes', description: 'Гильдейский город складов и садов.' },
    { burgId: 'burg-94', x: 630, y: 460, nameRu: 'Ранджаш', nameEn: "Ran'jash", description: 'Богатый торговый квартал на южном берегу.' },
    { burgId: 'burg-53', x: 580, y: 380, nameRu: 'Адрех', nameEn: 'Adrekh', description: 'Гарнизонный город на перекрёстке дорог.' },
    { burgId: 'burg-10', x: 580, y: 700, nameRu: 'Асайтепе', nameEn: 'Asaytepe', description: 'Южный порт с маяком и соляными складами.' },
    { burgId: 'burg-70', x: 530, y: 680, nameRu: 'Йери', nameEn: 'Yeri', description: 'Храмовый город у каменоломни.' },
    { burgId: 'burg-21', x: 600, y: 630, nameRu: 'Турк', nameEn: 'Turk', description: 'Караванная остановка между берегом и югом.' },
    { burgId: 'burg-49', x: 300, y: 120, nameRu: 'Калас', nameEn: 'Kalas', description: 'Северный рудный город у лесного тракта.' }
  ],
  pois: [
    { id: 'poi-sariz-port', burgId: 'burg-1', dx: 14, dy: -12, kind: 'poi', nameRu: 'Портовая контора', nameEn: 'Port office', rarity: 'common' },
    { id: 'poi-sariz-lantern', burgId: 'burg-1', dx: -16, dy: 8, kind: 'poi', nameRu: 'Таверна «Мокрый фонарь»', nameEn: 'The Wet Lantern', rarity: 'common' },
    { id: 'poi-khargu-crossing', burgId: 'burg-2', dx: 10, dy: -18, kind: 'poi', nameRu: 'Речная переправа', nameEn: 'River crossing', rarity: 'common' },
    { id: 'poi-khargu-market', burgId: 'burg-2', dx: -12, dy: 14, kind: 'poi', nameRu: 'Рыбный рынок', nameEn: 'Fish market', rarity: 'common' },
    { id: 'poi-kir-tower', burgId: 'burg-3', dx: -20, dy: -12, kind: 'encounter', nameRu: 'Старая башня', nameEn: 'Old tower', rarity: 'uncommon' },
    { id: 'poi-kir-smithy', burgId: 'burg-3', dx: 12, dy: 10, kind: 'poi', nameRu: 'Кузница Кира', nameEn: 'Kir smithy', rarity: 'common' },
    { id: 'poi-mapjes-warehouse', burgId: 'burg-14', dx: 16, dy: -10, kind: 'poi', nameRu: 'Гильдейский склад', nameEn: 'Guild warehouse', rarity: 'common' },
    { id: 'poi-mapjes-garden', burgId: 'burg-14', dx: -14, dy: 12, kind: 'poi', nameRu: 'Сад трав', nameEn: 'Herb garden', rarity: 'uncommon' },
    { id: 'poi-ranjash-money', burgId: 'burg-94', dx: 10, dy: 12, kind: 'poi', nameRu: 'Дом ростовщика', nameEn: "Moneylender's house", rarity: 'uncommon' },
    { id: 'poi-ranjash-silk', burgId: 'burg-94', dx: -12, dy: -14, kind: 'poi', nameRu: 'Шёлковый ряд', nameEn: 'Silk row', rarity: 'common' },
    { id: 'poi-adrekh-barracks', burgId: 'burg-53', dx: 14, dy: -12, kind: 'poi', nameRu: 'Казармы', nameEn: 'Barracks', rarity: 'common' },
    { id: 'poi-adrekh-watch', burgId: 'burg-53', dx: -10, dy: -16, kind: 'poi', nameRu: 'Смотровая площадка', nameEn: 'Watchpoint', rarity: 'common' },
    { id: 'poi-asaytepe-light', burgId: 'burg-10', dx: 12, dy: 14, kind: 'poi', nameRu: 'Маяк', nameEn: 'Lighthouse', rarity: 'uncommon' },
    { id: 'poi-asaytepe-salt', burgId: 'burg-10', dx: -14, dy: -10, kind: 'resource', nameRu: 'Соляные склады', nameEn: 'Salt warehouses', rarity: 'common' },
    { id: 'poi-yeri-temple', burgId: 'burg-70', dx: -12, dy: 12, kind: 'poi', nameRu: 'Храм Утренней Зари', nameEn: 'Temple of the Morning Dawn', rarity: 'uncommon' },
    { id: 'poi-yeri-quarry', burgId: 'burg-70', dx: 16, dy: -10, kind: 'resource', nameRu: 'Каменоломня', nameEn: 'Quarry', rarity: 'common' },
    { id: 'poi-turk-caravanserai', burgId: 'burg-21', dx: 10, dy: -14, kind: 'poi', nameRu: 'Караван-сарай', nameEn: 'Caravanserai', rarity: 'common' },
    { id: 'poi-turk-stables', burgId: 'burg-21', dx: -14, dy: 10, kind: 'poi', nameRu: 'Конюшня', nameEn: 'Stables', rarity: 'common' },
    { id: 'poi-kalas-mine', burgId: 'burg-49', dx: 12, dy: 10, kind: 'resource', nameRu: 'Медный рудник', nameEn: 'Copper mine', rarity: 'uncommon' },
    { id: 'poi-kalas-lumber', burgId: 'burg-49', dx: -14, dy: -12, kind: 'resource', nameRu: 'Лесорубный лагерь', nameEn: 'Lumber camp', rarity: 'common' }
  ],
  edges: [
    { id: 'e-sariz-khargu', from: 'burg-1', to: 'burg-2', distanceKm: 42, travelHours: 10, mode: 'road' },
    { id: 'e-khargu-kir', from: 'burg-2', to: 'burg-3', distanceKm: 30, travelHours: 8, mode: 'trail' },
    { id: 'e-khargu-mapjes', from: 'burg-2', to: 'burg-14', distanceKm: 55, travelHours: 12, mode: 'road' },
    { id: 'e-mapjes-ranjash', from: 'burg-14', to: 'burg-94', distanceKm: 18, travelHours: 4, mode: 'road' },
    { id: 'e-sariz-ranjash', from: 'burg-1', to: 'burg-94', distanceKm: 25, travelHours: 6, mode: 'road' },
    { id: 'e-kir-adrekh', from: 'burg-3', to: 'burg-53', distanceKm: 20, travelHours: 5, mode: 'road' },
    { id: 'e-adrekh-mapjes', from: 'burg-53', to: 'burg-14', distanceKm: 35, travelHours: 8, mode: 'trail' },
    { id: 'e-khargu-kalas', from: 'burg-2', to: 'burg-49', distanceKm: 90, travelHours: 20, mode: 'road' },
    { id: 'e-khargu-yeri', from: 'burg-2', to: 'burg-70', distanceKm: 70, travelHours: 16, mode: 'road' },
    { id: 'e-yeri-turk', from: 'burg-70', to: 'burg-21', distanceKm: 45, travelHours: 10, mode: 'road' },
    { id: 'e-turk-asaytepe', from: 'burg-21', to: 'burg-10', distanceKm: 60, travelHours: 14, mode: 'trail' },
    { id: 'e-sariz-asaytepe', from: 'burg-1', to: 'burg-10', distanceKm: 95, travelHours: 22, mode: 'road' }
  ],
  merchants: [
    { slotId: 'slot-mirta', burgId: 'burg-1', nameRu: 'Мирта', nameEn: 'Mirta', tier: 'uncommon', rarity: 'uncommon', tradeMerchantId: 'merchant-mirta' },
    { slotId: 'slot-guild-factor', burgId: 'burg-2', nameRu: 'Гильдейский фактор', nameEn: 'Guild factor', tier: 'common', rarity: 'common' },
    { slotId: 'slot-kir-smith', burgId: 'burg-3', nameRu: 'Кузнец Кир', nameEn: 'Kir smith', tier: 'common', rarity: 'common' },
    { slotId: 'slot-mapjes-alchemist', burgId: 'burg-14', nameRu: 'Алхимик', nameEn: 'Alchemist', tier: 'rare', rarity: 'rare' },
    { slotId: 'slot-ranjash-silk', burgId: 'burg-94', nameRu: 'Шёлковый торговец', nameEn: 'Silk trader', tier: 'uncommon', rarity: 'uncommon' }
  ]
}
