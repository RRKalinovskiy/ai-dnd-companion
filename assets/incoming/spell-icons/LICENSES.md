# Лицензии — spell icons research

Дата проверки: 2026-11-21. Это исследовательская папка, не UI и не production
manifest. Файлы в `assets/incoming/` не должны попадать в публичную раздачу как
самостоятельный asset pack.

## 1. Выбранная база: Colorless Lab — Fantasy RPG Item Icons 400

| Поле | Значение |
|---|---|
| Набор | Fantasy RPG Item Icons — 400 icons, v1.0 |
| Категории | `C23` Attack Skills, `C24` Support Skills, `C25` Status Effects (48 иконок) |
| Автор / издатель | Colorless Lab |
| Сайт | <https://colorlesslab.com/> |
| itch.io | <https://colorlesslab.itch.io/> |
| Лицензия | Colorless Lab — Free Asset License, v1.0 (2026-10-26) |
| Файл лицензии | `LICENSE_EN_v1.0.txt` внутри исходного архива |
| Локальный источник | `C:\Users\1\Downloads\ColorlessLab_FantasyRPG_ItemIcons400_v1.0.zip` |
| Сэмпл в этой папке | `colorlesslab/c23-c25-128/` — 48 PNG 128×128, RGBA |
| Оригинальные размеры | 512 / 256 / 128 / 64 / 32 px в архиве |
| Attribution | Не обязательна. Приветствуется: `Assets: Colorless Lab` |
| Commercial use | Да |
| Изменения | Да (recolor, crop, resize, composite) |
| Перепродажа самих файлов | **Нет** |

### Что разрешено

- Использовать в играх, приложениях, видео, стримах, настольных сессиях,
  печатных материалах, промо и клиентских работах.
- Редактировать, обрезать, перекрашивать, менять размер, составлять композиции.
- Продавать и распространять **готовый продукт**, включающий иконки.
- Кредит не требуется.

### Что запрещено

- Распространять, перепродавать или делиться **самими файлами** — как есть или
  изменёнными, в виде asset pack, шаблонов, free/stock assets.
- Распространять материал, основная цель которого — дать другим извлечь ассеты.
- Заявлять исключительные права или регистрировать иконки как товарный знак.

### Практическое следствие для проекта

- В приложении иконки можно использовать как часть продукта (как уже сделано с
  61 item PNG в `src/renderer/assets/`).
- Нельзя выкладывать `colorlesslab/c23-c25-128/*.png` отдельным архивом, в
  public GitHub как «spell icons pack», в маркетплейс ассетов или в freebie.
- Если репозиторий станет публичным, папку `colorlesslab/**/*.png` нужно
  исключить из VCS (добавлен локальный `.gitignore`) или заменить на ссылку на
  исходный архив. В продукт попадают только те PNG, которые реально
  используются, с записью в `docs/asset-sources.md`.
- `contact-sheet.html` и `contact-sheet-preview.png` — исследовательские
  композиции с теми же Colorless Lab PNG. Их нельзя публиковать как отдельный
  preview/pack; для внешней документации используйте только те иконки, которые
  уже входят в продукт, либо перерисуйте превью.
- В архиве указано, что изображения созданы GPT Image и вручную отобраны,
  вырезаны и подготовлены Colorless Lab. Это не меняет условий лицензии.

## 2. Gap-fill reference: game-icons.net

| Поле | Значение |
|---|---|
| Набор | game-icons.net SVG archive (локально: `assets/incoming/game-icons/game-icons-svg.zip`) |
| Авторы использованных иконок | Lorc (51), Delapouite (22), Skoll (3), Sbed (2) |
| Лицензия | CC BY 3.0; CC0 только там, где явно указано (наши авторы не помечены CC0) |
| Сайт | <https://game-icons.net/> |
| About / license | <https://game-icons.net/about.html> |
| CC BY 3.0 | <https://creativecommons.org/licenses/by/3.0/> |
| Attribution | **Обязательна** |
| Commercial use | Да |
| Изменения | Да, с указанием изменений |
| Сэмпл в этой папке | `game-icons-sample/` — 78 SVG, 4 автора |
| Attribution-файлы | `game-icons-sample/ATTRIBUTION.md`, `ATTRIBUTION.csv`, `LICENSE-game-icons.txt` |

### Обязательная строка атрибуции

> Icons made by Lorc, Delapouite, Skoll, Sbed. Available on https://game-icons.net

Для конкретных файлов авторы и ссылки перечислены в
`game-icons-sample/ATTRIBUTION.csv`.

### Изменения в сэмпле

- Удалён чёрный фон `rect` из SVG.
- Белая заливка заменена на `#3D3227` для предпросмотра на кремовом фоне.
- Это derivative work; при публикации нужно указать авторов и то, что иконки
  изменены (background removed, recolor).

### Ограничение использования

Этот набор — **line style**, он не совпадает с painted-стилем Colorless Lab.
В финальном UI его нельзя смешивать с painted-иконками без перерисовки или
стилизации. В этой папке он используется как:
- доказательство, что нужный concept существует;
- временный placeholder для gap-заклинаний;
- референс для заказа 24–32 painted-иконок.

## 3. Рассмотрен, но не выбран: RPG Awesome

| Поле | Значение |
|---|---|
| Что | Fantasy icon font + CSS toolkit, 495 глифов |
| Авторы | Daniela Howe, Ivan Montiel |
| Репозиторий | <https://github.com/nagoshiashumari/Rpg-Awesome> |
| Лицензия шрифта (заявлена) | SIL OFL 1.1 |
| Лицензия CSS/SASS (заявлена) | MIT |
| Документация | CC BY 3.0 |
| Репозиторный LICENSE.md | BSD-2-Clause (код/репозиторий; см. README для разбивки) |
| Происхождение | Глифы собраны из game-icons.net |

Не выбран потому что:

- это шрифт, а не отдельные SVG; для контактного листа и точечного mapping
  неудобен;
- семантика почти полностью дублирует game-icons.net, который уже есть локально
  и даёт individual SVG;
- upstream — game-icons.net (CC BY 3.0), поэтому при использовании всё равно
  нужна атрибуция авторов game-icons, а не только OFL-строка.

Если понадобится icon font для web-версии, использовать можно, но перед этим
проверить `LICENSE` конкретного релиза и добавить upstream-атрибуцию.

## 4. Рассмотрен, но не выбран: AnnoMotion — 48 Free Fantasy RPG Item Icons

| Поле | Значение |
|---|---|
| Набор | 48 Free Fantasy RPG Item Icons |
| Автор | AnnoMotion / Arcadeon Studios |
| Страница | <https://annomotion.studio/packs/fantasy-rpg-item-icons> |
| Лицензия | CC0 1.0 (public domain), credit not required |
| Локально | `assets/incoming/annomotion/` (PSD + preview JPG + LICENCE.txt) |
| Почему не выбран | это item-only набор (зелья, свитки, еда, инструменты), нет spell/effect семантики; отдельные PNG не подготовлены |

CC0-файлы можно использовать без ограничений, но для 319 заклинаний набор не
даёт нужных образов. Может пригодиться для товаров/лута, не для spell icons.

## 5. Что не использовалось

- Официальный D&D art, Forgotten Realms illustrations, D&D Beyond assets.
- Pinterest, random «free D&D icons» сайты, repost-архивы без лицензии.
- Платные наборы без явной commercial-use лицензии.
- AI-generated «D&D spell icons» без автора и лицензии.

### Ограничения поиска

- Web search, itch.io и OpenGameArt на момент проверки отдавали 403/429;
  поэтому не скачивались непроверенные паки с этих площадок.
- RPG Awesome проверен через GitHub API и README, но не скачивался: это font,
  а не individual SVG, и он дублирует game-icons.net.
- Colorless Lab и game-icons.net уже были локально; из них собраны сэмплы
  в этой папке. Никаких «гигантских» архивов дополнительно не качалось.

## 6. Готовый блок для About / Credits

```text
Spell and effect icons: Colorless Lab — Fantasy RPG Item Icons 400 (C23–C25).
https://colorlesslab.com/ — used under the Colorless Lab Free Asset License v1.0.
Credit optional; shown here as a courtesy.

Line reference icons: Icons made by Lorc, Delapouite, Skoll, Sbed.
Available on https://game-icons.net — CC BY 3.0.
```

Если в продукт попадут только Colorless Lab (без line-иконок), вторую строку
можно убрать. Если попадут только line-иконки, первую убрать нельзя, если
использованы painted-ассеты; но line-набор тогда требует второй строки.

## 7. Итоговая рекомендация по лицензиям

1. **База:** Colorless Lab C23–C25, 48 painted PNG. Коммерческое использование
   разрешено, credit не обязателен, но добавить `Assets: Colorless Lab` в
   About/Credits — хорошая практика.
2. **Gap-fill / референс:** game-icons.net, CC BY 3.0, с обязательной строкой
   `Icons made by ...` и ссылкой на источники.
3. **Не публиковать** Colorless Lab PNG как отдельный набор. В продукт — только
   нужные иконки, в составе приложения.
4. **Не смешивать** line и painted в одном визуальном слое без перерисовки.
