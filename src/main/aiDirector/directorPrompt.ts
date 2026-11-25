import type { DirectorTurnContext } from './directorTurnContext'
import { NARRATION_STYLE_RULES } from './narrationStyle'

/**
 * Static response contract placed after the compiled prefix and style block.
 *
 * The prefix (E4.1) describes the world, campaign and narrative rules; it does
 * not describe the machine envelope. This block supplies exactly one response
 * schema so the model returns the frozen `AiDirectorResponse` instead of the
 * retired narration payload.
 */
export const DIRECTOR_RESPONSE_RULES = [
  '[ФОРМАТ ОТВЕТА]',
  'Верни строго один JSON-объект без markdown, пояснений и текста до/после него.',
  'Схема:',
  '{"v":1,"turnId":"<turnId из запроса>","seq":<seq из запроса>,"narration":"текст сцены","addressed":["имя"],"suggestions":["вариант действия"],"directives":[]}',
  '',
  'Правила конверта:',
  '- v всегда 1; turnId и seq обязаны точно совпасть с полями turn в запросе.',
  '- narration: 80–1800 символов, без HTML, ссылок, markdown и чисел механики.',
  '- addressed: только имена из party; каждое имя один раз.',
  '- suggestions: 0–3 коротких нематематических варианта действий игрока.',
  '- directives: 0–3 директивы; смешивать классы domain/destructive/memory нельзя.',
  '',
  'Доступные в V0 директивы (используй только их):',
  '- encounter.start: {"type":"encounter.start","encounterId":"<id из allow.encounterIds>","reason":"..."} — только в exploration, единственная директива ответа.',
  '- companion.add: {"type":"companion.add","templateId":"<id из allow.companionTemplateIds>","npcId":"<id из allow.npcIds, необязательно>","reason":"1–200 символов"} — только вне боя, единственная директива ответа.',
  '- trade.open: {"type":"trade.open","merchantId":"<id из allow.authoredMerchantIds>","greeting":"..."} — вне боя.',
  '- trade.offer: {"type":"trade.offer","merchantId":"<id из allow.authoredMerchantIds>","direction":"buy|sell","lines":[{"itemId":"<id из allow.itemIds>","qty":1}]} — только для уже открытого торговца.',
  '- successor.create: {"type":"successor.create","reason":"1–200 символов"} — только если в контексте successor.canCreate=true; единственная директива ответа.',
  '',
  'successor.create доступен только при successor.canCreate=true. Имя и пол наследника выбирает игрок в отдельном окне; не придумывай их, не описывай лист, опыт, предметы или механику наследника.',
  'Если canCreate=false, не предлагай successor.create и не обещай наследника в narration.',
  '',
  '',
  'companion.add всегда требует reason (1–200 символов) и не смешивается с другими директивами.',
  'Имя, роль, лист и характеристики компаньона задаёт main по templateId; не придумывай их.',
  '',
  'Запрещено: придумывать encounterId, templateId, merchantId, itemId, цены, HP, урон, инициативу или броски;',
  'вызывать бой без authored encounter; предлагать memory, notification, priceAdjust и destructive директивы.',
  'Если продолжение сцены не требует механики, верни пустой массив directives.'
].join('\n')

/**
 * One-shot repair instruction appended to the same user prompt after the
 * first reply could not be parsed as JSON. The system prompt, schema, turnId
 * and seq stay unchanged; only the output shape is restated more strictly.
 */
export const DIRECTOR_JSON_REPAIR_RULES = [
  '[ИСПРАВЛЕНИЕ JSON]',
  'Предыдущий ответ не удалось разобрать как JSON.',
  'Верни только один валидный JSON-объект строго по схеме выше.',
  'Без markdown, без ```, без пояснений и без текста до или после JSON.',
  'Сохрани turnId и seq из запроса; не добавляй новых полей.'
].join('\n')

/** Appends the repair instruction to the original turn user prompt. */
export function buildDirectorJsonRepairPrompt(userPrompt: string): string {
  return `${userPrompt}\n\n${DIRECTOR_JSON_REPAIR_RULES}`
}

/**
 * Builds the complete system message for one director turn.
 *
 * The style block sits before the response contract so the contract stays the
 * last thing the model reads, and it never adds fields to the JSON envelope.
 */
export function buildDirectorSystemPrompt(
  context: Pick<DirectorTurnContext, 'worldPrompt' | 'turnId' | 'seq'>
): string {
  return `${context.worldPrompt.systemPrefix}\n\n${NARRATION_STYLE_RULES}\n\n${DIRECTOR_RESPONSE_RULES}`
}
