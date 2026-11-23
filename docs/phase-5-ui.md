# Phase 5 — UI unload + localization

## Цель

Убрать перегруз: правая панель — только герой; заметки/квиесты/мир/НПС — книга; экипировка — отдельная вкладка; кубики — по требованию; UI и контент — на русском через библиотеку локализации.

## Scope

1. **Traveler's notes**: кнопка справа, модальная «книга» с вкладками Квесты / Мир / Заметки / НПС.
2. **Right rail compact**: только основная карточка героя; заклинания и экипировка не на виду.
3. **Equipment tab**: слоты (armor, main hand, off-hand, backpack), equip/unequip, свойства предметов; `inventory.toggle-equip`.
4. **Dice**: конструктор `NdX + MdY + modifier`, d2–d100, несколько типов, кнопка «Кубики» у чата; бросок только по требованию.
5. **Localization**: библиотека i18n, русский UI, русские названия классов/подклассов/заклинаний/состояний; fallback для длинных SRD-описаний.
6. **Art placeholders**: портреты героя/спутников/босса и иконки товаров, реестр ассетов и fallback; финальная графика позже.
7. Network flag остаётся выключенным.

## Вне scope

- Combat map editor / boss / trade / pushes — отдельный Phase 6, сначала план.
- Полный литературный перевод 319 SRD-описаний (библиотека + названия + UI; описания — следующий проход).

## Ownership

| Group | Files |
|---|---|
| A: UI shell/notes/equipment | `TravelerNotes.tsx`, `EquipmentPanel.tsx`, `App.tsx`, `Layout.tsx`, `CharacterSheet.tsx`, CSS |
| B: Dice | `src/core/diceExpression.ts` (если нужно), `DiceTray.tsx`, `ChatPanel.tsx`, CSS |
| C: Localization | `src/i18n/**`, UI components для строк, классы/подклассы/заклинания/состояния |

## UI target

- Правая панель: HP/AC/уровень/класс/6 характеристик/состояния/концентрация.
- Кнопки: «Заметки» (книга), «Заклинания», «Экипировка».
- Чат: кнопка «Кубики» открывает док/модал; бросок отправляется в чат.
- Экипировка: слоты + рюкзак; AC пересчитывается после equip/unequip.
- Заметки: без перегруза, вкладки, поиск, связь с журналом/НПС.

## Definition of Done

- typecheck/test/build green.
- Right rail compact, notes book opens, equipment tab works.
- Dice supports mixed expressions and no permanent dice panel.
- UI strings Russian via i18n; content names Russian; fallback marked.
- Портреты в заметках/инициативе, иконка предмета в экипировке, реестр ассетов и README.
- Electron launched after build.
