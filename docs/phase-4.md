# Phase 4 — MVP completion (without network)

## Цель

Добить MVP-блокеры: known/prepared заклинания, экипировка/AC, скрытый фича-флаг сети, AI health-check. Сеть не реализуется — только заготовка за флагом.

## Scope

- SRD armor (18) и weapons (37) из Open5e raw.
- `equipment.ts`: стабильные Item-ids, armor/weapon properties.
- `computeArmorClass`: light/medium/heavy/shield + Unarmored Defense.
- Builder: equipment selection/default kit, inventory, AC.
- Prepared/known spells:
  - `CharacterSheet.preparedSpellIds`.
  - `CharacterBuildInput.preparedSpellIds`/`equipmentIds`.
  - `spell.cast` rejects unprepared (unless legacy sheet without the field).
  - Builder defaults + UI selection.
- SpellPanel: unprepared disabled/marked.
- CharacterSheet: inventory/equipment/AC.
- Network feature flag `FEATURE_FLAGS.network = false`; settings toggle hidden behind flag.
- AI health: test connection + MVP smoke with mock provider.
- Launch Electron after build.

## Вне scope

- Real network transport/Cloudflare.
- Full 120+ subclasses.
- 2024 ruleset.
- Monsters/items import beyond equipment.
- Full spell automation.

## Ownership

| Group | Files |
|---|---|
| Group 1: Equipment/AC | `src/content/equipment.ts`, `src/core/equipment.ts`, tests |
| Group 2: Prepared/Builder | `src/core/characterProgression.ts`, `src/core/characterBuilder.ts`, `src/core/spellcasting.ts` (prepared check), tests |
| Group 3: UI/Settings/AI | `CharacterBuilder.tsx`, `SpellPanel.tsx`, `CharacterSheet.tsx`, `SettingsPanel.tsx`, CSS, AI smoke test |

## Interfaces

### equipment.ts

```ts
import type { CharacterSheet, Item } from '@shared/contracts'
export const equipmentCatalog: Item[]
export function findEquipment(id: string): Item | undefined
export function computeArmorClass(sheet: CharacterSheet, items?: Item[]): number
```

Armor properties: `armorType: light|medium|heavy|shield`, `baseAc`, `maxDex?`, `strength?`, `stealthDisadvantage?`.
Weapon properties: `damage`, `damageType`, `attackAbility`, `finesse`, `light`, `twoHanded`, `ranged`, `range`.

### spell limits

```ts
export function spellLimitsFor(
  classId: string,
  level: number,
  abilityModifier: number
): { cantrips: number; prepared: number }
```

Known/prepared defaults are allowed to be approximate for MVP; UI shows them as limits and allows selection.

## Definition of Done

- `npm run typecheck`, `npm test`, `npm run build` green.
- New character has inventory and AC from equipment.
- Unprepared spell cast rejected.
- Network toggle exists in code but hidden when `FEATURE_FLAGS.network === false`.
- AI test connection/smoke works with mock.
- Electron app launched.
