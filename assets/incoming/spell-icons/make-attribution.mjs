import fs from 'node:fs'
import path from 'node:path'

const root = 'game-icons-sample'
const authors = fs
  .readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort()
const rows = []
for (const author of authors) {
  for (const f of fs.readdirSync(path.join(root, author)).filter((f) => f.endsWith('.svg')).sort()) {
    rows.push({
      author,
      file: `${author}/${f}`,
      name: f.replace('.svg', ''),
      license: 'CC BY 3.0',
      source: `https://game-icons.net/1x1/${author}/${f.replace('.svg', '')}.html`
    })
  }
}
const by = Object.fromEntries(authors.map((a) => [a, rows.filter((r) => r.author === a).length]))
fs.writeFileSync(
  'game-icons-sample/ATTRIBUTION.csv',
  '\ufeffauthor,file,license,source\n' +
    rows.map((r) => `${r.author},${r.file},${r.license},${r.source}`).join('\n') +
    '\n'
)
const md = `# Attribution — game-icons.net sample

**Required credit line:**

> Icons made by Lorc, Delapouite, Skoll, Sbed. Available on https://game-icons.net

License: [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The archive's
\`LICENSE-game-icons.txt\` says CC BY 3.0, or CC0 where explicitly marked. None of
the authors used here are marked CC0, so all files are CC BY 3.0.

| Author | Files | Source |
|---|---:|---|
${authors
  .map(
    (a) =>
      `| ${a} | ${by[a]} | ${
        a === 'lorc' ? 'https://lorcblog.blogspot.com' : a === 'delapouite' ? 'https://delapouite.com' : 'https://game-icons.net'
      } |`
  )
  .join('\n')}
| **Total** | **${rows.length}** | |

Local files are **modified for preview**: the black background rect was removed
and the white fill was changed to the project ink color \`#3D3227\`. The original
SVGs are in \`assets/incoming/game-icons/game-icons-svg.zip\`; the site source is
linked per file in \`ATTRIBUTION.csv\`.

If the sample is shipped, keep this file and the credit line in the product's
credits/about screen. CC BY 3.0 does not require a specific placement, but the
credit must be reasonable to the medium.
`
fs.writeFileSync('game-icons-sample/ATTRIBUTION.md', md)
console.log('files', rows.length, by)
