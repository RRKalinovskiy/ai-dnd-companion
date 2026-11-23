# Phase 2 — Combat rules depth

## Цель

Закрыть три правила, которые чаще всего ломают доверие к бою:

1. **Bonus-action spell rule:** после бонусного заклинания в тот же ход нельзя кастовать leveled spell; только кантрип с временем 1 action.
2. **Concentration save:** при уроне по концентрирующемуся бойцу — CON save DC `max(10, damage/2)`; провал снимает концентрацию и её условия.
3. **Condition lifecycle:** условия имеют источник и таймер в раундах; истекают и снимаются вместе с концентрацией.

## Scope

- `CombatEconomy.bonusActionSpellCast` и `leveledSpellCast`.
- `Combatant.conditionTimers` и `conditionSources`.
- `src/core/concentration.ts` — проверка концентрации.
- `src/core/conditions.ts` — apply/remove/tick/cleanup.
- Интеграция в `spellcasting.ts`, `combat.ts`, `engine.ts`, `spellEffects.ts`.
- UI: состояние концентрации, условия с таймерами, причины disabled для spell timing.
- Тесты на все новые правила.

## Вне scope

- Полные реакции Shield/Counterspell (нужен interrupt-window и UI-подтверждение).
- Opportunity attacks (нужна модель перемещения).
- Полный content loader всех классов/подклассов.
- 2024 ruleset.
- Cloudflare.

## Контракты

Уже добавлены в `src/shared/contracts.ts`:

- `CombatEconomy.bonusActionSpellCast`, `leveledSpellCast`.
- `Combatant.conditionTimers?: Record<string, number>`.
- `Combatant.conditionSources?: Record<string, string>`.

`conditions` остаётся `string[]`; таймеры/источники — параллельные словари.

## Границы владения

| Группа | Файлы |
|---|---|
| Group 1: Spell timing + concentration | `src/core/economy.ts`, `src/core/concentration.ts`, `src/core/spellcasting.ts`, `src/core/combat.ts`, `src/core/engine.ts`, `tests/core/concentration.test.ts`, правки `tests/core/spellcasting.test.ts`, `tests/core/combat.test.ts`, `tests/core/engine.test.ts` |
| Group 2: Conditions | `src/core/conditions.ts`, `src/core/spellEffects.ts`, `tests/core/conditions.test.ts`, правки `tests/core/spellEffects.test.ts` |
| Group 3: UI | `src/renderer/components/CombatPanel.tsx`, `SpellPanel.tsx`, `CharacterSheet.tsx`, CSS, `src/renderer/mock/mockApi.ts` (только condition/economy parity) |

## Ожидаемые интерфейсы

### concentration.ts

```ts
export interface ConcentrationCheckInput {
  combatant: Combatant
  damage: number
  saveBonus: number
  rng?: Rng
}

export interface ConcentrationCheckResult {
  combatant: Combatant
  broken: boolean
  dc: number
  total: number
  previousSpellId?: string
}

export function checkConcentration(input: ConcentrationCheckInput): ConcentrationCheckResult
```

### conditions.ts

```ts
export interface ConditionOptions {
  rounds?: number
  sourceSpellId?: string
}

export function applyCondition(
  combatant: Combatant,
  condition: string,
  options?: ConditionOptions
): Combatant

export function removeCondition(combatant: Combatant, condition: string): Combatant
export function removeConditionsBySource(combat: CombatState, sourceSpellId: string): CombatState
export function tickRoundConditions(combat: CombatState): CombatState
export function conditionRounds(combatant: Combatant, condition: string): number | undefined
```

### spellEffects.ts

- При наложении условия: `applyCondition(target, condition, { rounds, sourceSpellId: spell.id })`.
- `conditionDuration`: `turn`/`round` = 1, `minute` = 10, `until-save` = без таймера.
- После урона: `checkConcentration` + `removeConditionsBySource`, если концентрация сломана.

### engine.ts / combat.ts

- `combat.attack` и `autoResolveAttackTurn` передают `targetConcentrationSaveBonus` в `resolveAttack`.
- `resolveAttack` после урона делает concentration check.
- `nextTurn` при смене раунда вызывает `tickRoundConditions`.
- `spellcasting` при замене концентрации вызывает `removeConditionsBySource`, а не хардкод.

### spellcasting.ts

- `spendCastingCost`:
  - bonus-action spell: нельзя, если `bonusActionUsed`; нельзя, если `leveledSpellCast`;
  - action spell: нельзя, если `actionUsed`; если `bonusActionSpellCast` и spell.level > 0 — ошибка «после бонусного заклинания только кантрип»;
  - выставляет `bonusActionSpellCast` и `leveledSpellCast`.

## Definition of Done

- `npm run typecheck` зелёный.
- `npm test` зелёный (новые тесты).
- `npm run build` зелёный.
- Healing Word + Fireball в один ход отклоняется.
- Урон по концентрирующемуся вызывает CON save и снимает концентрацию при провале.
- Условия имеют таймеры и снимаются при истечении/замене концентрации.
- UI показывает концентрацию, таймеры условий и причину disabled.
