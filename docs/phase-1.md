# Phase 1 — Action economy + spellcasting

## Цель

Сделать бой управляемым по правилам 5e 2014: действия, бонусные действия,
реакции, атаки за действие, каст заклинаний со слотами, концентрацией, целями,
спасбросками и лечением.

## Scope

- `CombatEconomy` у каждого бойца: action, bonus action, reaction, attacks, movement.
- Extra Attack: Bard 6 / College of Swords — 2 атаки за действие Атака.
- Сброс экономики в начале хода.
- `spell.cast` intent: actorId, spellId, targetIds, slotLevel, mode.
- Заклинания: attack, save, heal, condition, utility.
- Слоты, концентрация, замена концентрации, guided/reference fallback.
- 7–8 заклинаний с эффектами; остальные — guided.
- UI: пипсы экономики, панель заклинаний, выбор цели, каст.
- AI-компаньон Cleric: Healing Word союзнику ниже 50% HP, иначе атака.
- Rogue: атака.

## Вне scope

- 2024 ruleset.
- Полный список заклинаний и подклассов.
- Counterspell/Shield и полноценные реакции.
- Спасбросок концентрации при уроне (можно отметить как later).
- Полная action economy для бонусной атаки второй рукой.
- Cloudflare.

## Контракты

Уже добавлены в `src/shared/contracts.ts`:

- `CombatEconomySchema`, `EMPTY_COMBAT_ECONOMY`.
- `Combatant.economy`, `Combatant.concentrationSpellId`.
- `SpellEffectSchema`, `Spell.effect`.
- `GameIntent.spell.cast`.

## Границы владения

| Группа | Каталоги |
|---|---|
| Group 1: Action Economy | `src/core/economy.ts`, `src/core/combat.ts`, `src/core/engine.ts`, `tests/core/economy.test.ts`, правки `tests/core/combat.test.ts`, `tests/core/engine.test.ts` |
| Group 2: Spellcasting | `src/core/spellcasting.ts`, `src/core/spellEffects.ts`, `src/core/companionAi.ts`, `src/content/spells.ts`, `tests/core/spellcasting.test.ts`, `tests/core/spellEffects.test.ts`, `tests/content/spell-effects.test.ts` |
| Group 3: UI & Store | `src/renderer/components/CombatPanel.tsx`, `SpellPanel.tsx`, `CharacterSheet.tsx`, `src/renderer/App.tsx`, `src/renderer/store/gameStore.ts`, `src/renderer/hooks/useGame.ts`, `src/renderer/mock/mockApi.ts` (только spell.cast), CSS этих компонентов |

`src/main/services/gameService.ts` уже знает про `spell.cast` в event payload; менять его не нужно.

## Ожидаемые интерфейсы

### economy.ts

```ts
export function emptyEconomy(): CombatEconomy
export function resetEconomy(): CombatEconomy
export function maxAttacksPerAction(sheet?: CharacterSheet): number
export function spendAttack(economy: CombatEconomy, maxAttacks: number): CombatEconomy
export function spendAction(economy: CombatEconomy): CombatEconomy
export function spendBonusAction(economy: CombatEconomy): CombatEconomy
export function spendReaction(economy: CombatEconomy): CombatEconomy
```

### spellcasting.ts

```ts
export function applySpellCast(
  snapshot: GameSnapshot,
  intent: Extract<GameIntent, { type: 'spell.cast' }>,
  rng?: Rng
): GameSnapshot
```

### spellEffects.ts

```ts
export interface SpellEffectResolution {
  combat: CombatState
  logs: string[]
}

export function resolveSpellEffect(input: {
  combat: CombatState
  caster: Combatant
  casterSheet: CharacterSheet | undefined
  spell: Spell
  effect: SpellEffect
  targetIds: string[]
  slotLevel: number
  rng: Rng
}): SpellEffectResolution
```

### companionAi.ts

```ts
export interface CompanionSpellChoice {
  spellId: string
  targetIds: string[]
  slotLevel?: number
}

export function chooseCompanionSpell(
  snapshot: GameSnapshot,
  actorId: string
): CompanionSpellChoice | null
```

### engine.ts

- `combat.attack` расходует атаку через `spendAttack`.
- `combat.next-turn` разыгрывает ход врага/компаньона:
  - компаньон: `chooseCompanionSpell` → `applySpellCast`, иначе атака;
  - враг: атака.
- `spell.cast` → `applySpellCast`.
- Экономика следующего хода сбрасывается в `nextTurn`.

## Definition of Done

- `npm run typecheck` зелёный.
- `npm test` зелёный (новые тесты).
- `npm run build` зелёный.
- Игрок видит пипсы Action/Bonus/Reaction/Attacks, кастует заклинание из панели.
- Слот тратится, концентрация отмечается, HP/условия обновляются.
- Cleric сам лечит союзника ниже 50% HP.
- Нет секретов/Node в renderer.
