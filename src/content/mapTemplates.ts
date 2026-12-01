import { MapTemplateSchema, type MapTemplate } from '@shared/map'

/**
 * All bundled template JSON files, discovered at build time. Keeping this in a
 * single glob means a new pack only needs a template + background asset; the
 * bootstrap service does not need a hand-maintained import list.
 */
const modules = import.meta.glob('./maps/*.template.json', {
  eager: true,
  import: 'default'
}) as Record<string, unknown>

export const bundledMapTemplates: readonly MapTemplate[] = Object.values(modules).map(
  (value) => MapTemplateSchema.parse(value)
)

export function findBundledTemplate(
  id: string,
  version?: number
): MapTemplate | undefined {
  return bundledMapTemplates.find(
    (template) =>
      template.id === id && (version === undefined || template.version === version)
  )
}
