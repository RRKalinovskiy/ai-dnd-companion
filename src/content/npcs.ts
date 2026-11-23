import type { NpcCard } from '../shared/contracts'

/**
 * Public Phase 5 NPC seed. These cards are copied into the initial
 * `GameSnapshot` and therefore must stay player-visible.
 *
 * GM-only secrets are deliberately not authored here: the shared `NpcCard`
 * contract has no `secrets` field, and secret story material must live in a
 * main-process store (Phase 6 `npc_secrets`), never in the renderer bundle.
 */

/** Ally: the village priestess who gives the party shelter and a lead. */
export const allyNpc: NpcCard = {
  id: 'npc-mira-tallen',
  name: 'Мира Таллен',
  role: 'Жрица Рассвета',
  faction: 'Орден Утренней Зари',
  location: 'Ольховый Брод, храм Утренней Зари',
  attitude: 3,
  goals: [
    'Защитить Ольховый Брод от набегов и не дать страху расколоть общину.',
    'Вернуть украденный Солнечный диск — реликвию, освящающую храм.',
    'Достучаться до Селвина Кроу, пока он не перешёл черту окончательно.'
  ],
  fears: [
    'Снова потерять храм, как в детстве потеряла родной дом.',
    'Узнать, что реликвия уже продана и освящение деревни необратимо.',
    'Что её сомнения в вере заметят прихожане.'
  ],
  lastSeen: 'Храм Утренней Зари, у алтаря',
  notes:
    'Союзник партии. Даёт ночлег, лечение и сведения о речных контрабандистах. Просит вернуть реликвию без кровопролития.'
}

/** Potential antagonist: a charming smuggler who profits from the village's fear. */
export const rivalNpc: NpcCard = {
  id: 'npc-selvin-crow',
  name: 'Селвин Кроу',
  role: 'Глава речных контрабандистов',
  faction: 'Серая Печать',
  location: 'Ольховый Брод, склад у реки',
  attitude: -2,
  goals: [
    'Продать Солнечный диск заказчику из столицы и уйти на покой.',
    'Скомпрометировать Миру и поставить на её место своего человека.',
    'Сохранить монополию на речной путь, не доводя до открытой войны.'
  ],
  fears: [
    'Разоблачение перед Орденом Утренней Зари.',
    'Что дочь, которую он прячет в столице, узнает, чем он живёт.',
    'Потерять всё из-за одной ошибки — как его отец.'
  ],
  lastSeen: 'Таверна «Мокрый Фонарь», отдельный кабинет',
  notes:
    'Потенциальный противник. Пока не нападает открыто: торгуется, проверяет партию и ищет рычаг давления. Может стать союзником, если предложить выход для его дочери.'
}

export const npcs: NpcCard[] = [allyNpc, rivalNpc]
