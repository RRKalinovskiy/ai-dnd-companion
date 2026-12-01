/**
 * Renderer-side background lookup. Files are discovered at build time so new
 * packs only need to drop an asset into `src/content/maps`; a missing local
 * asset (for example the non-committed Faerûn atlas) degrades to a fallback
 * instead of breaking the bundle.
 */
const assetModules = import.meta.glob('../../content/maps/*.{svg,png,jpg,jpeg,webp}', {
  eager: true,
  query: '?url',
  import: 'default'
}) as Record<string, string>

const byBaseName = new Map<string, string>()
for (const [path, url] of Object.entries(assetModules)) {
  const name = path.split('/').pop()?.replace(/\.[^.]+$/, '')
  if (name !== undefined && name.length > 0) byBaseName.set(name, url)
}

const EXPLICIT_BACKGROUNDS: Readonly<Record<string, string>> = {
  'valcaia-region': 'valcaia-east-terrain',
  'valcaia-west': 'valcaia-west-terrain',
  'valcaia-port': 'valcaia-port',
  'valcaia-village': 'valcaia-village'
}

export function mapBackgroundFor(templateId: string): string | undefined {
  const explicit = EXPLICIT_BACKGROUNDS[templateId]
  if (explicit !== undefined) return byBaseName.get(explicit)
  return (
    byBaseName.get(templateId) ??
    byBaseName.get(`${templateId}-terrain`) ??
    byBaseName.get(`${templateId}-map`)
  )
}

export function hasMapBackground(templateId: string): boolean {
  return mapBackgroundFor(templateId) !== undefined
}
