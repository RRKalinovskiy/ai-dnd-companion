import type { ContentPack } from '@shared/contracts'
import { ContentPackSchema } from '@shared/contracts'

/**
 * Loads an untrusted content pack (JSON on disk, an IPC payload, a future
 * user-imported pack) and returns the schema defaults applied by Zod.
 */
export function loadContentPack(raw: unknown): ContentPack {
  const result = ContentPackSchema.safeParse(raw)
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => {
        const path = issue.path.length > 0 ? issue.path.join('.') : '<root>'
        return `${path}: ${issue.message}`
      })
      .join('; ')
    throw new Error(`Invalid content pack: ${details}`)
  }
  return result.data
}

/**
 * Cross-entry integrity checks that a structural schema cannot express.
 * Returns an empty array for a pack that is safe to use at runtime.
 */
export function validateContentPack(pack: ContentPack): string[] {
  const issues: string[] = []

  if (pack.id.trim().length === 0) {
    issues.push('Pack id is empty.')
  }
  if (pack.source.trim().length === 0) {
    issues.push('Pack source is empty.')
  }
  if (pack.license.trim().length === 0) {
    issues.push('Pack license is empty.')
  }
  if (pack.attribution.trim().length === 0) {
    issues.push('Pack attribution is empty.')
  }

  const classIds = new Set<string>()
  const subclassIds = new Set<string>()
  const featureIds = new Set<string>()

  for (const classDef of pack.classes) {
    if (classIds.has(classDef.id)) {
      issues.push(`Duplicate class id "${classDef.id}".`)
    }
    classIds.add(classDef.id)

    if (classDef.license.trim().length === 0) {
      issues.push(`Class "${classDef.id}" has no license.`)
    }

    const subclassIdsForClass = new Set<string>()
    for (const subclass of classDef.subclasses) {
      if (subclassIds.has(subclass.id)) {
        issues.push(`Duplicate subclass id "${subclass.id}".`)
      }
      subclassIds.add(subclass.id)
      subclassIdsForClass.add(subclass.id)

      if (subclass.classId !== classDef.id) {
        issues.push(
          `Subclass "${subclass.id}" references class "${subclass.classId}" but is listed under "${classDef.id}".`
        )
      }

      for (const feature of subclass.features) {
        if (feature.classId !== classDef.id) {
          issues.push(
            `Feature "${feature.id}" references class "${feature.classId}" instead of "${classDef.id}".`
          )
        }
        if (feature.subclassId !== subclass.id) {
          issues.push(
            `Feature "${feature.id}" references subclass "${feature.subclassId ?? '<none>'}" instead of "${subclass.id}".`
          )
        }
        if (featureIds.has(feature.id)) {
          issues.push(`Duplicate feature id "${feature.id}".`)
        }
        featureIds.add(feature.id)
      }
    }

    for (const feature of classDef.features) {
      if (feature.classId !== classDef.id) {
        issues.push(
          `Feature "${feature.id}" references class "${feature.classId}" instead of "${classDef.id}".`
        )
      }
      if (feature.subclassId !== undefined && !subclassIdsForClass.has(feature.subclassId)) {
        issues.push(
          `Feature "${feature.id}" references unknown subclass "${feature.subclassId}".`
        )
      }
      if (featureIds.has(feature.id)) {
        issues.push(`Duplicate feature id "${feature.id}".`)
      }
      featureIds.add(feature.id)
    }
  }

  const spellIds = new Set<string>()
  for (const spell of pack.spells) {
    if (spellIds.has(spell.id)) {
      issues.push(`Duplicate spell id "${spell.id}".`)
    }
    spellIds.add(spell.id)

    for (const classId of spell.classes) {
      if (!classIds.has(classId)) {
        issues.push(`Spell "${spell.id}" references unknown class "${classId}".`)
      }
    }
  }

  return issues
}
