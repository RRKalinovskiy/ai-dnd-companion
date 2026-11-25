/**
 * Tolerant extraction of the director JSON envelope from a model reply.
 *
 * The contract asks for a bare JSON object, but models routinely wrap it in a
 * Markdown fence, start with a BOM or add a sentence before/after. This module
 * removes only that wrapping: it never patches the JSON itself, so a truncated
 * or otherwise broken envelope still fails `JSON.parse` and reaches the single
 * repair retry in `AiDirectorService`.
 */

const JSON_FENCE = /```[ \t]*json[ \t]*\r?\n?([\s\S]*?)```/i
const ANY_FENCE = /```[^\n]*\r?\n([\s\S]*?)```/
const UNCLOSED_JSON_FENCE = /```[ \t]*json[ \t]*\r?\n?/i
const UNCLOSED_ANY_FENCE = /```[^\n]*\r?\n/

/** Result of parsing a director reply. A parse failure is always `invalid-json`. */
export type DirectorJsonParseResult =
  | { ok: true; value: unknown; source: 'direct' | 'extracted' }
  | { ok: false; code: 'invalid-json' }

/**
 * Parses a director reply: first the trimmed text as-is, then the first `{` ..
 * last `}` slice (string-aware, so braces inside JSON strings are ignored).
 */
export function parseDirectorJson(text: string): DirectorJsonParseResult {
  const trimmed = stripBom(text).trim()
  if (trimmed.length === 0) {
    return { ok: false, code: 'invalid-json' }
  }

  const direct = tryParseJson(trimmed)
  if (direct.ok) {
    return { ok: true, value: direct.value, source: 'direct' }
  }

  const extracted = extractJsonObject(text)
  if (extracted === null) {
    return { ok: false, code: 'invalid-json' }
  }

  const sliced = tryParseJson(extracted)
  if (!sliced.ok) {
    return { ok: false, code: 'invalid-json' }
  }

  return { ok: true, value: sliced.value, source: 'extracted' }
}

/**
 * Returns the first `{` .. last `}` substring of a reply, ignoring braces
 * inside JSON strings. A BOM and a Markdown code fence are removed first. The
 * slice is intentionally not repaired: callers still have to parse it.
 */
export function extractJsonObject(text: string): string | null {
  const cleaned = stripCodeFence(stripBom(text))

  let start = -1
  let end = -1
  let inString = false
  let escaped = false

  for (let index = 0; index < cleaned.length; index += 1) {
    const char = cleaned.charAt(index)

    if (inString) {
      if (escaped) {
        escaped = false
      } else if (char === '\\') {
        escaped = true
      } else if (char === '"') {
        inString = false
      }
      continue
    }

    if (char === '"') {
      inString = true
      continue
    }

    if (char === '{' && start < 0) {
      start = index
      continue
    }

    if (char === '}' && start >= 0) {
      end = index
    }
  }

  if (start < 0 || end <= start) {
    return null
  }

  return cleaned.slice(start, end + 1)
}

function tryParseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false }
  }
}

function stripBom(text: string): string {
  return text.replace(/^\uFEFF+/, '')
}

function stripCodeFence(text: string): string {
  const jsonFence = JSON_FENCE.exec(text)
  if (jsonFence?.[1] !== undefined) {
    return jsonFence[1]
  }

  const anyFence = ANY_FENCE.exec(text)
  if (anyFence?.[1] !== undefined) {
    return anyFence[1]
  }

  // A truncated reply may never close its fence.
  if (UNCLOSED_JSON_FENCE.test(text)) {
    return text.replace(UNCLOSED_JSON_FENCE, '')
  }
  return text.replace(UNCLOSED_ANY_FENCE, '')
}
