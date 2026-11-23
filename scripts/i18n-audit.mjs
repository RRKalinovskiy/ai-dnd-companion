/**
 * Localization audit for the renderer.
 *
 * Counts hardcoded Cyrillic strings and visible Latin UI strings per file. It is
 * intentionally heuristic: it finds untranslated risks, not a perfect AST
 * census. Usage:
 *
 *   node scripts/i18n-audit.mjs
 *   node scripts/i18n-audit.mjs --json
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import ts from 'typescript'

const CYRILLIC = /[\u0400-\u04FF]/
const LATIN = /[A-Za-z]/
const UI_ATTRS = new Set(['aria-label', 'aria-description', 'title', 'placeholder', 'alt'])
const ROOT = resolve(process.cwd(), 'src/renderer')
const PROPER_NAMES = new Set(
  JSON.parse(
    readFileSync(resolve(process.cwd(), 'src/i18n/content/proper-names.json'), 'utf8')
  ).map((name) => String(name).trim().toLocaleLowerCase('en'))
)

function isProperName(text) {
  return PROPER_NAMES.has(text.trim().toLocaleLowerCase('en'))
}

function walk(directory) {
  const files = []
  for (const entry of readdirSync(directory)) {
    const full = join(directory, entry)
    if (statSync(full).isDirectory()) {
      files.push(...walk(full))
    } else if (/\.(ts|tsx)$/.test(entry)) {
      files.push(full)
    }
  }
  return files
}

function isImportOrExport(node) {
  return (
    ts.isImportDeclaration(node.parent) ||
    ts.isExportDeclaration(node.parent) ||
    ts.isImportEqualsDeclaration(node.parent)
  )
}

function category(file) {
  const path = relative(ROOT, file).replaceAll('\\', '/')
  if (path.startsWith('mock/') || path.startsWith('assets/')) return 'data'
  if (/Model\.ts$/.test(path) || path.endsWith('gameStore.ts')) return 'model'
  return 'ui'
}

function scanFile(file) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  )
  const result = {
    file: relative(ROOT, file).replaceAll('\\', '/'),
    category: category(file),
    cyrillicStrings: 0,
    cyrillicJsx: 0,
    latinJsx: 0,
    latinAttr: 0,
    samples: []
  }

  function sample(text, kind) {
    const clean = text.replace(/\s+/g, ' ').trim()
    if (clean.length === 0) return
    if (result.samples.length < 4) result.samples.push(`${kind}: ${clean.slice(0, 90)}`)
  }

  function visit(node) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (!isImportOrExport(node) && CYRILLIC.test(node.text)) {
        result.cyrillicStrings += 1
        sample(node.text, 'ru')
      }
    }

    if (ts.isJsxText(node)) {
      const text = node.text.trim()
      if (CYRILLIC.test(text)) {
        result.cyrillicJsx += 1
        sample(text, 'ru-jsx')
      } else if (LATIN.test(text) && /[A-Za-z]{2,}/.test(text) && !isProperName(text)) {
        result.latinJsx += 1
        sample(text, 'en-jsx')
      }
    }

    if (ts.isJsxAttribute(node) && UI_ATTRS.has(node.name.getText())) {
      const initializer = node.initializer
      if (initializer !== undefined && ts.isStringLiteral(initializer)) {
        if (LATIN.test(initializer.text) && !CYRILLIC.test(initializer.text)) {
          if (!isProperName(initializer.text)) {
            result.latinAttr += 1
            sample(initializer.text, 'en-attr')
          }
        }
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(source)
  return result
}

const results = walk(ROOT)
  .map(scanFile)
  .sort((left, right) => {
    const leftTotal = left.cyrillicStrings + left.cyrillicJsx
    const rightTotal = right.cyrillicStrings + right.cyrillicJsx
    return rightTotal - leftTotal || left.file.localeCompare(right.file)
  })

const gateViolations = results
  .filter((row) => row.category === 'ui' || row.category === 'model')
  .reduce((sum, row) => sum + row.cyrillicStrings + row.cyrillicJsx, 0)

if (process.argv.includes('--check')) {
  console.error(`[i18n-audit] ui/model Cyrillic strings: ${gateViolations}`)
  if (gateViolations > 0) process.exitCode = 1
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(results, null, 2))
} else {
  const header = '| File | Area | Cyrillic strings | Cyrillic JSX | Latin JSX | Latin a11y attrs |'
  console.log(header)
  console.log('|---|---|---:|---:|---:|---:|')
  for (const row of results) {
    if (row.cyrillicStrings + row.cyrillicJsx + row.latinJsx + row.latinAttr === 0) continue
    console.log(
      `| ${row.file} | ${row.category} | ${row.cyrillicStrings} | ${row.cyrillicJsx} | ${row.latinJsx} | ${row.latinAttr} |`
    )
  }
  const totals = results.reduce(
    (sum, row) => {
      const total = row.cyrillicStrings + row.cyrillicJsx + row.latinJsx + row.latinAttr
      if (total === 0) return sum
      sum.byCategory[row.category] ??= {
        files: 0,
        cyrillicStrings: 0,
        cyrillicJsx: 0,
        latinJsx: 0,
        latinAttr: 0
      }
      const bucket = sum.byCategory[row.category]
      bucket.files += 1
      bucket.cyrillicStrings += row.cyrillicStrings
      bucket.cyrillicJsx += row.cyrillicJsx
      bucket.latinJsx += row.latinJsx
      bucket.latinAttr += row.latinAttr
      sum.files += 1
      sum.cyrillicStrings += row.cyrillicStrings
      sum.cyrillicJsx += row.cyrillicJsx
      sum.latinJsx += row.latinJsx
      sum.latinAttr += row.latinAttr
      return sum
    },
    {
      files: 0,
      cyrillicStrings: 0,
      cyrillicJsx: 0,
      latinJsx: 0,
      latinAttr: 0,
      byCategory: {}
    }
  )
  console.log('')
  console.log(JSON.stringify({ scannedFiles: results.length, ...totals }))
}
