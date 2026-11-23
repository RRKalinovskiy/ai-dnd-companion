import properNamesData from './proper-names.json'

/**
 * Brand and licensed names that stay in Latin script in both locales.
 *
 * The list is deliberately separate from content name tables: translators may
 * never localize these terms, and the audit can exclude them from hardcoded
 * Latin findings. Matching is case-insensitive and whole-string only.
 */
export const PROPER_NAMES: readonly string[] = properNamesData

const NORMALIZED_PROPER_NAMES = new Set(
  PROPER_NAMES.map((name) => name.trim().toLocaleLowerCase('en'))
)

export function isProperName(value: string): boolean {
  return NORMALIZED_PROPER_NAMES.has(value.trim().toLocaleLowerCase('en'))
}
