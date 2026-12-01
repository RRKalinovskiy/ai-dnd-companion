/**
 * Western Marches region overrides (second authored map).
 * Source geometry comes from the same Azgaar Valcaia export; this is a
 * different region with its own settlements, POIs, merchants and roads.
 */
export const regionOverrides = {
  id: 'valcaia-west',
  version: 1,
  nameRu: 'Западные пределы',
  nameEn: 'Western Marches',
  source: 'src/renderer/assets/azgaar-valcaia.json',
  svgAsset: 'src/content/maps/valcaia-west.svg',
  width: 1000,
  height: 800,
  crop: { x: 1700, y: 850, width: 3500, height: 2400 },
  biome: 'cold-forest-coast',
  lore:
    'Западные пределы — холодный край шахт, лесов и старых имперских мостов. ' +
    'Махата держит залив, Шейл живёт углём, а караваны идут через Курунси к ' +
    'портам Джаса. За Стормерией начинаются земли, где карты до сих пор ' +
    'рисуют только со слов охотников.',
  settlements: [
    { burgId: 'burg-69', x: 550, y: 680, nameRu: 'Джас', nameEn: 'Jas', description: 'Портовый город на южном берегу.' },
    { burgId: 'burg-59', x: 380, y: 150, nameRu: 'Шейл', nameEn: 'Shale', description: 'Шахтёрский город у старой штольни.', cityTemplateId: 'valcaia-village', cityEntranceId: 'entrance' },
    { burgId: 'burg-298', x: 520, y: 200, nameRu: 'Мистглен', nameEn: 'Mistglen', description: 'Город лекарей и туманных садов.' },
    { burgId: 'burg-63', x: 600, y: 300, nameRu: 'Оксбрич', nameEn: 'Oxbreach', description: 'Порт у каменного брода.' },
    { burgId: 'burg-62', x: 600, y: 220, nameRu: 'Брит', nameEn: 'Brit', description: 'Столица старого библиотечного дома.' },
    { burgId: 'burg-89', x: 620, y: 400, nameRu: 'Стормерия', nameEn: 'Stormeria', description: 'Порт под маяком, открытый штормам.' },
    { burgId: 'burg-88', x: 480, y: 320, nameRu: 'Курунси', nameEn: 'Curunsi', description: 'Город у каменного моста.' },
    { burgId: 'burg-165', x: 400, y: 620, nameRu: 'Преан', nameEn: 'Prean', description: 'Лесопилка на краю торгового тракта.' },
    { burgId: 'burg-380', x: 540, y: 640, nameRu: 'Клилм', nameEn: 'Klilm', description: 'Гарнизонный город на перекрёстке.' },
    { burgId: 'burg-93', x: 260, y: 430, nameRu: 'Махата', nameEn: 'Mahatha', description: 'Порт залива и соляные склады.' }
  ],
  pois: [
    { id: 'poi-west-jas-tavern', burgId: 'burg-69', dx: 14, dy: -12, kind: 'poi', nameRu: 'Портовая таверна', nameEn: 'Harbor tavern', rarity: 'common' },
    { id: 'poi-west-jas-fish', burgId: 'burg-69', dx: -14, dy: 10, kind: 'poi', nameRu: 'Рыбный рынок', nameEn: 'Fish market', rarity: 'common' },
    { id: 'poi-west-shale-yard', burgId: 'burg-59', dx: 12, dy: -10, kind: 'poi', nameRu: 'Шахтёрский двор', nameEn: 'Miners yard', rarity: 'common' },
    { id: 'poi-west-shale-mine', burgId: 'burg-59', dx: -16, dy: 12, kind: 'resource', nameRu: 'Старая штольня', nameEn: 'Old adit', rarity: 'uncommon' },
    { id: 'poi-west-mist-hall', burgId: 'burg-298', dx: 14, dy: -12, kind: 'poi', nameRu: 'Ратуша', nameEn: 'Town hall', rarity: 'common' },
    { id: 'poi-west-mist-garden', burgId: 'burg-298', dx: -12, dy: 12, kind: 'poi', nameRu: 'Сад лекаря', nameEn: 'Healer garden', rarity: 'uncommon' },
    { id: 'poi-west-ox-smith', burgId: 'burg-63', dx: 12, dy: -12, kind: 'poi', nameRu: 'Кузница', nameEn: 'Smithy', rarity: 'common' },
    { id: 'poi-west-ox-watch', burgId: 'burg-63', dx: -14, dy: 10, kind: 'poi', nameRu: 'Смотровая башня', nameEn: 'Watchtower', rarity: 'common' },
    { id: 'poi-west-brit-temple', burgId: 'burg-62', dx: 14, dy: -10, kind: 'poi', nameRu: 'Храм', nameEn: 'Temple', rarity: 'common' },
    { id: 'poi-west-brit-library', burgId: 'burg-62', dx: -14, dy: 12, kind: 'poi', nameRu: 'Библиотека', nameEn: 'Library', rarity: 'uncommon' },
    { id: 'poi-west-storm-light', burgId: 'burg-89', dx: 12, dy: -14, kind: 'poi', nameRu: 'Маяк', nameEn: 'Lighthouse', rarity: 'uncommon' },
    { id: 'poi-west-storm-warehouse', burgId: 'burg-89', dx: -14, dy: 10, kind: 'poi', nameRu: 'Морской склад', nameEn: 'Sea warehouse', rarity: 'common' },
    { id: 'poi-west-cur-bridge', burgId: 'burg-88', dx: 12, dy: -10, kind: 'poi', nameRu: 'Каменный мост', nameEn: 'Stone bridge', rarity: 'common' },
    { id: 'poi-west-cur-market', burgId: 'burg-88', dx: -12, dy: 12, kind: 'poi', nameRu: 'Рынок', nameEn: 'Market', rarity: 'common' },
    { id: 'poi-west-prean-saw', burgId: 'burg-165', dx: 14, dy: -10, kind: 'resource', nameRu: 'Лесопилка', nameEn: 'Sawmill', rarity: 'common' },
    { id: 'poi-west-prean-camp', burgId: 'burg-165', dx: -14, dy: 10, kind: 'encounter', nameRu: 'Охотничий лагерь', nameEn: 'Hunters camp', rarity: 'uncommon' },
    { id: 'poi-west-klilm-barracks', burgId: 'burg-380', dx: 12, dy: -12, kind: 'poi', nameRu: 'Казармы', nameEn: 'Barracks', rarity: 'common' },
    { id: 'poi-west-klilm-well', burgId: 'burg-380', dx: -12, dy: 12, kind: 'poi', nameRu: 'Колодец', nameEn: 'Well', rarity: 'common' },
    { id: 'poi-west-mah-port', burgId: 'burg-93', dx: 14, dy: -10, kind: 'poi', nameRu: 'Порт', nameEn: 'Harbor', rarity: 'common' },
    { id: 'poi-west-mah-salt', burgId: 'burg-93', dx: -14, dy: 10, kind: 'resource', nameRu: 'Соляной склад', nameEn: 'Salt warehouse', rarity: 'common' }
  ],
  edges: [
    { id: 'e-west-mah-jas', from: 'burg-93', to: 'burg-69', distanceKm: 90, travelHours: 20, mode: 'road' },
    { id: 'e-west-mah-cur', from: 'burg-93', to: 'burg-88', distanceKm: 80, travelHours: 18, mode: 'road' },
    { id: 'e-west-cur-shale', from: 'burg-88', to: 'burg-59', distanceKm: 50, travelHours: 12, mode: 'trail' },
    { id: 'e-west-cur-mist', from: 'burg-88', to: 'burg-298', distanceKm: 45, travelHours: 10, mode: 'road' },
    { id: 'e-west-mist-ox', from: 'burg-298', to: 'burg-63', distanceKm: 30, travelHours: 7, mode: 'road' },
    { id: 'e-west-ox-brit', from: 'burg-63', to: 'burg-62', distanceKm: 40, travelHours: 9, mode: 'road' },
    { id: 'e-west-brit-storm', from: 'burg-62', to: 'burg-89', distanceKm: 35, travelHours: 8, mode: 'trail' },
    { id: 'e-west-storm-jas', from: 'burg-89', to: 'burg-69', distanceKm: 60, travelHours: 14, mode: 'road' },
    { id: 'e-west-jas-klilm', from: 'burg-69', to: 'burg-380', distanceKm: 50, travelHours: 12, mode: 'road' },
    { id: 'e-west-klilm-prean', from: 'burg-380', to: 'burg-165', distanceKm: 45, travelHours: 10, mode: 'trail' },
    { id: 'e-west-prean-storm', from: 'burg-165', to: 'burg-89', distanceKm: 70, travelHours: 16, mode: 'road' }
  ],
  merchants: [
    { slotId: 'slot-west-smith', burgId: 'burg-59', nameRu: 'Шейлский кузнец', nameEn: 'Shale smith', tier: 'common', rarity: 'common' },
    { slotId: 'slot-west-trader', burgId: 'burg-69', nameRu: 'Портовый торговец', nameEn: 'Harbor trader', tier: 'uncommon', rarity: 'uncommon' },
    { slotId: 'slot-west-alchemist', burgId: 'burg-298', nameRu: 'Алхимик Мистглена', nameEn: 'Mistglen alchemist', tier: 'rare', rarity: 'rare' },
    { slotId: 'slot-west-guild', burgId: 'burg-62', nameRu: 'Гильдейский писарь', nameEn: 'Guild clerk', tier: 'common', rarity: 'common' },
    { slotId: 'slot-west-lighthouse', burgId: 'burg-89', nameRu: 'Смотритель маяка', nameEn: 'Lighthouse keeper', tier: 'uncommon', rarity: 'uncommon' }
  ]
}
