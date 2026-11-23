# Phase 3 — SRD content pack + character builder

## Цель

Начать контентную экспансию: все 12 базовых классов SRD 5.1 до 20 уровня,
один SRD-подкласс на класс, 319 SRD-заклинаний как reference/guided, браузер
классов и создание персонажа.

Это **фундамент**, а не полная автоматизация всех подклассов. Полные подклассы
(120+) будут отдельными паками позже.

## Данные

В репозитории уже лежат сырые SRD-данные Open5e:

- `src/content/srd/classes.raw.json` — 12 классов, вложенные archetypes.
- `src/content/srd/spells.raw.json` — 319 заклинаний.

Нужно нормализовать их в `src/content/srd/pack-2014.json` и типизированный
`src/content/srd/index.ts` (`srd2014Pack: ContentPack`).

Лицензия: SRD 5.1, CC-BY-4.0. В паке обязательны `source`, `license`,
`attribution`.

## Scope

- Все 12 классов SRD 1–20.
- По одному SRD-подклассу на класс.
- Все 319 SRD-заклинаний в паке (reference, без полной автоматизации).
- Создание single-class персонажа 1–20.
- Браузер классов и features по уровням.
- `character.create` intent + сохранение в snapshot.
- UI: выбор класса/подкласса/уровня, способностей, навыков; создание персонажа.
- Существующий Bard 6 / Fighter 3 остаётся как «текущая кампания».

## Вне scope

- Мультикласс-билдер (текущий Bard/Fighter сохраняется, новый билдер — single-class).
- Полная автоматизация всех class features (Rage, Wild Shape, Metamagic и т.д. — guided).
- Все 120+ подклассов.
- Импорт предметов/монстров.
- 2024 ruleset.
- Cloudflare.

## Контракты

Добавлены в `src/shared/contracts.ts`:

- `ClassFeatureSchema`, `SubclassDefinitionSchema`, `ClassDefinitionSchema`.
- `SpellcastingProgressionSchema`, `ClassSpellcastingSchema`.
- `ContentPackSchema`.
- `CharacterBuildInputSchema`, `CharacterClassBuildSchema`.
- `GameIntent.character.create`.
- `Spell.classes` — классы, в чьих списках есть заклинание.

## Границы владения

| Группа | Файлы |
|---|---|
| Group 1: SRD pack | `scripts/build-srd-pack.mjs`, `src/content/srd/pack-2014.json`, `src/content/srd/index.ts`, `src/content/packs.ts`, `tests/content/srd-pack.test.ts` |
| Group 2: Character builder | `src/core/characterBuilder.ts`, `src/core/engine.ts` (только `character.create`), `tests/core/characterBuilder.test.ts`, правки `tests/core/engine.test.ts` |
| Group 3: UI builder | `src/renderer/components/ClassBrowser.tsx`, `CharacterBuilder.tsx`, CSS, `src/renderer/App.tsx`, `src/renderer/store/gameStore.ts`, `src/renderer/hooks/useGame.ts` |

## Ожидаемые интерфейсы

### srd/index.ts

```ts
import type { ContentPack } from '@shared/contracts'
export const srd2014Pack: ContentPack
```

### characterBuilder.ts

```ts
import type {
  CharacterBuildInput,
  CharacterSheet,
  ClassDefinition,
  ContentPack
} from '@shared/contracts'

export function buildCharacter(
  input: CharacterBuildInput,
  pack?: ContentPack
): CharacterSheet

export function classFeatureList(
  classDef: ClassDefinition,
  level: number,
  subclassId?: string
): ClassDefinition['features']
```

### store

```ts
createCharacter(build: CharacterBuildInput): Promise<boolean>
```

## Правила builder

- Single class only; `classes.length > 1` → понятная ошибка.
- HP: hit die + CON на 1 уровне; average (`floor(die/2)+1`) + CON за каждый следующий, минимум 1 на уровень.
- AC: 10 + DEX (без брони; экипировка — later).
- Proficiency bonus: стандартная формула.
- Saving throws: из класса.
- Skills: выбранные из class skill choices.
- Features: class features до уровня + subclass features до уровня.
- Spell slots: стандартные таблицы full/half/pact; cantrips не тратят слоты.
- Spells: все заклинания класса из пака (reference), отфильтрованные по `Spell.classes`.
- Inventory: пустой; equipment из класса можно положить в notes.
- ID: стабильный `pc-<uuid>`.
- Automation: features/spells `reference` или `guided`; не обещать full.

## Definition of Done

- `npm run typecheck` зелёный.
- `npm test` зелёный.
- `npm run build` зелёный.
- Пак валидируется `ContentPackSchema`; 12 классов, 319 заклинаний.
- Для каждого класса можно собрать персонажа 1/5/20 уровня.
- UI показывает 12 классов и создаёт персонажа.
- Существующая кампания не ломается.
