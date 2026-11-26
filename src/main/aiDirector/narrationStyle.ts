/**
 * Narrative style guard for the AI director.
 *
 * The world prompt teaches the model *what* to narrate; this module keeps the
 * prose itself from reading like generated text. It has three parts:
 * - `NARRATION_STYLE_RULES` — compact system-prompt block with prohibitions and
 *   positive techniques;
 * - `analyzeNarrationStyle` — deterministic detector for the usual tells;
 * - `NARRATION_STYLE_REWRITE_INSTRUCTION` — one-pass editor instruction used by
 *   `AiDirectorService` when the detector asks for a rewrite.
 *
 * Detection is intentionally conservative: a clean scene scores 0, one soft
 * tell never forces a second provider call, and a hard tell always does.
 */

export type NarrationTellCode =
  | 'significance'
  | 'notJustBut'
  | 'triad'
  | 'vagueAuthority'
  | 'didactic'
  | 'summaryTone'
  | 'promo'
  | 'dashOveruse'
  | 'metaphorOveruse'
  | 'cliffhanger'
  | 'latinMarkdown'
  | 'nameSubstitution'
  | 'longMonotone'

export interface NarrationStyleTell {
  code: NarrationTellCode
  /** Short excerpt around the match; never the whole scene. */
  sample: string
}

export interface NarrationStyleAnalysis {
  score: number
  tells: NarrationStyleTell[]
}

export type NarrationStyleRewriteOutcome =
  | 'applied'
  | 'kept'
  | 'provider-error'
  | 'invalid-output'

export interface NarrationStyleRewriteDiagnostic {
  turnId: string
  outcome: NarrationStyleRewriteOutcome
  scoreBefore: number
  scoreAfter?: number
  tells: NarrationTellCode[]
}

export interface NarrationStyleRewriteCounters {
  attempts: number
  applied: number
  kept: number
  failed: number
}

/** System-prompt block. Keep it short: the response contract follows it. */
export const NARRATION_STYLE_RULES = [
  '[СТИЛЬ СЦЕНЫ]',
  'Пиши сцену как живой рассказ за столом, а не как статью о сцене.',
  'Не объясняй, что что-то «символизирует», «играет важную роль» или «воплощает»; не подводи итог («в итоге», «эта сцена показывает»).',
  'Не строй фразы «не просто X, а Y» и не перечисляй по три однородных пункта ради ритма.',
  'Не ссылайся на «многих», «по словам очевидцев», не вставляй «стоит отметить», «важно понимать», мораль и прогнозы.',
  'Без рекламных эпитетов, markdown, жирного, списков и заголовков; не больше одного длинного тире на абзац.',
  'Не больше одной метафоры на сцену; не начинай каждое сравнение со «словно», «будто», «казалось».',
  'Не заканчивай каждый ответ вопросом или клиффхэнгером и не пересказывай только что сказанное игроком.',
  'Называй героя его именем, а не «главный герой» или «ключевой игрок».',
  'Описывай окружение только при входе в новую локацию или когда оно заметно изменилось; в остальных ответах — действия, речь и последствия, без повторного описания комнаты, погоды или обстановки.',
  'Давай одну точную физическую деталь на абзац: предмет, звук, запах, действие.',
  'Чередуй короткие и длинные фразы; речь NPC — с перебиваниями, паузами и недомолвками.',
  'NPC ведут себя неидеально: сомневаются, торгуются, раздражаются, ошибаются.',
  'Держи бытовые детали: грязная кружка, скрип телеги, холодный ветер, цена хлеба.',
  'Иногда заканчивай конкретным действием или образом, а не вопросом.',
  'Сохраняй факты, имена, расположение героев и непрерывность прошлых сцен.'
].join('\n')

/** One-pass editor instruction. The original narration is appended by the caller. */
export const NARRATION_STYLE_REWRITE_INSTRUCTION = [
  '[РЕДАКТУРА NARRATION]',
  'Отредактируй только поле narration в полученном JSON. Это один проход, без вариантов и пояснений.',
  'Сохрани факты, имена, предметы, расположение героев, итог сцены и длину 80–1800 символов.',
  'Убери символизм и объяснение важности, конструкции «не просто X, а Y», триады, ссылки на «многих»,',
  'дидактические оговорки, итоговые выводы, рекламные эпитеты, markdown, лишние длинные тире и клиффхэнгер.',
  'Оставь не больше одной метафоры и не начинай сравнения со «словно», «будто», «казалось».',
  'Добавь конкретные предметы, звуки, запахи и действия; чередуй короткие и длинные фразы;',
  'дай NPC живую речь с перебиваниями и недомолвками; называй героя по имени.',
  'Не меняй v, turnId, seq, addressed, suggestions и directives.',
  'Верни тот же JSON-объект и ничего кроме него.'
].join('\n')

const TELL_WEIGHTS: Record<NarrationTellCode, number> = {
  significance: 2,
  notJustBut: 2,
  triad: 1,
  vagueAuthority: 1,
  didactic: 1,
  summaryTone: 2,
  promo: 1,
  dashOveruse: 1,
  metaphorOveruse: 1,
  cliffhanger: 1,
  latinMarkdown: 3,
  nameSubstitution: 2,
  longMonotone: 1
}

/** A hard tell forces one rewrite even when the total score is low. */
const HARD_TELLS = new Set<NarrationTellCode>([
  'significance',
  'notJustBut',
  'latinMarkdown'
])

const SIGNIFICANCE =
  /символизир[\p{L}]*|игра(?:ет|ют|ла|ли)\s+(?:ключевую|важную|центральную)\s+роль|воплоща(?:ет|ют)|явля(?:ется|ются)\s+символом|олицетворя(?:ет|ют)|знамену(?:ет|ют)|не\s+случайн[\p{L}]*|ключев[\p{L}]*\s+момент|глубок[\p{L}]*\s+смысл/iu

const NOT_JUST_BUT =
  /не\s+просто\s+[^.!?;]{1,80}?,\s*а\s+[^.!?;]{1,80}|не\s+только\s+[^.!?;]{1,80}?,\s*но\s+и\s+[^.!?;]{1,80}/iu

const TRIAD =
  /(?:^|[.;:!?]\s+|\s)[\p{L}-]{2,24},\s+[\p{L}-]{2,24}\s+и\s+[\p{L}-]{2,24}(?=[.;:!?]|$)|(?:^|[.;:!?]\s+|\s)[\p{L}-]{2,24},\s+[\p{L}-]{2,24},\s+и\s+[\p{L}-]{2,24}(?=[.;:!?]|$)/iu

const VAGUE_AUTHORITY =
  /по\s+словам|многи(?:е|х)\s+(?:считают|полагают)|как\s+говорят|по\s+мнению\s+(?:многих|очевидцев)|очевидц[\p{L}]*|исследовател[\p{L}]*|эксперт[\p{L}]*|принято\s+считать|широко\s+известно|некоторые\s+(?:считают|полагают)/iu

const DIDACTIC =
  /стоит\s+(?:отметить|помнить|учесть)|важно\s+(?:понимать|отметить|помнить|учитывать)|следует\s+(?:помнить|учитывать|отметить)|нельзя\s+не\s+отметить|необходимо\s+учитывать/iu

const SUMMARY_TONE =
  /в\s+итоге|в\s+конечном\s+счёте|таким\s+образом|подводя\s+итог|в\s+заключение|эта\s+сцена\s+(?:показывает|демонстрирует)|этот\s+момент\s+(?:показывает|демонстрирует)|сцена\s+показывает|всё\s+это\s+(?:показывает|говорит)/iu

const PROMO =
  /захватывающ[\p{L}]*|незабываем[\p{L}]*|увлекательн[\p{L}]*|великолепн[\p{L}]*|потрясающ[\p{L}]*|изумительн[\p{L}]*|роскошн[\p{L}]*|безупречн[\p{L}]*|легендарн[\p{L}]*|эпическ[\p{L}]*|невероятн[\p{L}]*|идеальн[\p{L}]*/iu

const CLICHE_CLIFFHANGER =
  /что\s+же\s+будет|что\s+произойдёт|что\s+будет\s+дальше|сможет\s+ли|удастся\s+ли|но\s+это\s+уже\s+другая\s+история|продолжение\s+следует/iu

const NAME_SUBSTITUTION =
  /главн(?:ый|ая|ые|ого|ой)\s+геро(?:й|я|и)|ключев(?:ой|ая|ые)\s+игрок|центральн(?:ый|ая|ые)\s+персонаж|протагонист[\p{L}]*|наш(?:а)?\s+геро(?:й|иня)/iu

const METAPHOR_MARKERS = /словно|будто|как\s+будто|казалось|наподобие|похоже\s+на/giu

const MARKDOWN_PATTERNS: readonly RegExp[] = [
  /\*\*[^*\n]+\*\*/u,
  /__[^_\n]+__/u,
  /`[^`\n]+`/u,
  /^#{1,6}\s+\S/mu,
  /^\s*[-*•]\s+\S/mu,
  /\[[^\]\n]+\]\([^)\n]+\)/u,
  /https?:\/\//iu,
  /<\/?[a-z][^>]*>/iu
]

const LATIN_WORD = /[A-Za-z]{4,}/u

const SENTENCE_SPLIT = /[.!?…]+/u

function excerpt(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 24)
  const end = Math.min(text.length, index + length + 24)
  return text.slice(start, end).replace(/\s+/gu, ' ').trim()
}

function firstMatch(pattern: RegExp, text: string): string | null {
  const match = pattern.exec(text)
  if (match === null) {
    return null
  }
  return excerpt(text, match.index, match[0].length)
}

function firstMarkdown(text: string): string | null {
  for (const pattern of MARKDOWN_PATTERNS) {
    const match = pattern.exec(text)
    if (match !== null) {
      return excerpt(text, match.index, match[0].length)
    }
  }
  return null
}

function detectDashOveruse(text: string): string | null {
  const paragraphs = text.split(/\n\s*\n/u)
  for (const paragraph of paragraphs) {
    const dashes = Array.from(paragraph.matchAll(/[—–]/gu))
    const second = dashes[1]
    if (second !== undefined) {
      return excerpt(paragraph, second.index ?? 0, 1)
    }
  }
  return null
}

function detectMetaphorOveruse(text: string): string | null {
  const matches = Array.from(text.matchAll(METAPHOR_MARKERS))
  const second = matches[1]
  if (second === undefined) {
    return null
  }
  return excerpt(text, second.index ?? 0, second[0].length)
}

function detectCliffhanger(text: string): string | null {
  const trimmed = text.trim()
  if (trimmed.length === 0) {
    return null
  }

  if (/\?\s*[»"']?\s*$/u.test(trimmed)) {
    const tail = trimmed.slice(-200)
    const sentences = tail.split(SENTENCE_SPLIT).filter((part) => part.trim().length > 0)
    const last = sentences[sentences.length - 1]?.trim() ?? tail
    return excerpt(last, 0, last.length)
  }

  const match = CLICHE_CLIFFHANGER.exec(trimmed)
  if (match === null) {
    return null
  }
  return excerpt(trimmed, match.index, match[0].length)
}

function detectNameSubstitution(text: string): string | null {
  return firstMatch(NAME_SUBSTITUTION, text)
}

function detectLongMonotone(text: string): string | null {
  const sentences = text
    .split(SENTENCE_SPLIT)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 2)

  if (sentences.length < 5) {
    return null
  }

  const lengths = sentences.map((sentence) => sentence.length)
  const mean = lengths.reduce((total, length) => total + length, 0) / lengths.length
  const spread = Math.max(...lengths) - Math.min(...lengths)

  if (mean < 18 || mean > 90 || spread > 12) {
    return null
  }

  const first = sentences[0] ?? ''
  return excerpt(first, 0, first.length)
}

function tell(code: NarrationTellCode, sample: string | null): NarrationStyleTell | null {
  return sample === null ? null : { code, sample }
}

/** Scores the scene against the style tells. A clean scene returns score 0. */
export function analyzeNarrationStyle(text: string): NarrationStyleAnalysis {
  const candidates: readonly (NarrationStyleTell | null)[] = [
    tell('significance', firstMatch(SIGNIFICANCE, text)),
    tell('notJustBut', firstMatch(NOT_JUST_BUT, text)),
    tell('triad', firstMatch(TRIAD, text)),
    tell('vagueAuthority', firstMatch(VAGUE_AUTHORITY, text)),
    tell('didactic', firstMatch(DIDACTIC, text)),
    tell('summaryTone', firstMatch(SUMMARY_TONE, text)),
    tell('promo', firstMatch(PROMO, text)),
    tell('dashOveruse', detectDashOveruse(text)),
    tell('metaphorOveruse', detectMetaphorOveruse(text)),
    tell('cliffhanger', detectCliffhanger(text)),
    tell('latinMarkdown', firstMarkdown(text) ?? firstMatch(LATIN_WORD, text)),
    tell('nameSubstitution', detectNameSubstitution(text)),
    tell('longMonotone', detectLongMonotone(text))
  ]

  const tells = candidates.filter(
    (candidate): candidate is NarrationStyleTell => candidate !== null
  )
  const score = tells.reduce((total, entry) => total + TELL_WEIGHTS[entry.code], 0)

  return { score, tells }
}

/** One rewrite when any hard marker is present or the soft score reaches 3. */
export function shouldRewriteStyle(analysis: NarrationStyleAnalysis): boolean {
  return (
    analysis.score >= 3 ||
    analysis.tells.some((entry) => HARD_TELLS.has(entry.code))
  )
}

/**
 * Acceptance gate for a rewritten scene: exact contract length, no markdown,
 * no HTML and no links. Latin words are reported by the detector but are not
 * rejected here, so an invented proper name does not discard a good rewrite.
 */
export function isNarrationStyleValid(text: string): boolean {
  return text.length >= 80 && text.length <= 1800 && firstMarkdown(text) === null
}

/** Appends the editor instruction and the original scene to the same turn context. */
export function buildNarrationRewritePrompt(
  userPrompt: string,
  narration: string
): string {
  return `${userPrompt}\n\n${NARRATION_STYLE_REWRITE_INSTRUCTION}\n\n[NARRATION ДЛЯ РЕДАКТУРЫ]\n${narration}`
}

const rewriteCounters: NarrationStyleRewriteCounters = {
  attempts: 0,
  applied: 0,
  kept: 0,
  failed: 0
}

/**
 * `narration.style.rewrite` diagnostic. Only counts, scores, codes and turn id
 * are logged; narration text never reaches the log.
 */
export function reportNarrationStyleRewrite(
  diagnostic: NarrationStyleRewriteDiagnostic
): void {
  rewriteCounters.attempts += 1
  if (diagnostic.outcome === 'applied') {
    rewriteCounters.applied += 1
  } else if (diagnostic.outcome === 'kept') {
    rewriteCounters.kept += 1
  } else {
    rewriteCounters.failed += 1
  }

  console.info('narration.style.rewrite', {
    ...diagnostic,
    counters: { ...rewriteCounters }
  })
}

export function getNarrationStyleRewriteCounters(): NarrationStyleRewriteCounters {
  return { ...rewriteCounters }
}
