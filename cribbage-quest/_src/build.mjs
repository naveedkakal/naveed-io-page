// Bundles the page's playable hand from the game's own source: the real rules engine, coach, cards
// and paper-cut cast. Jekyll skips this folder (leading underscore), so only ../play.js is published.
//   node cribbage-quest/_src/build.mjs            (GAME=/path/to/cribbage-quest to override)
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const game = process.env.GAME || join(homedir(), 'dev/codewrights-apps/cribbage-quest')
const { build } = createRequire(join(game, 'package.json'))('esbuild')

const out = await build({
  entryPoints: [join(here, 'play.tsx')],
  outfile: join(here, '../play.js'),
  bundle: true, minify: true, format: 'iife', target: 'es2020',
  jsx: 'automatic', jsxImportSource: 'preact',
  alias: { '@game': join(game, 'src') },
  nodePaths: [join(game, 'node_modules')],
  metafile: true,
  plugins: [{
    name: 'small-crib-table',
    setup(b) {
      // Most of cribTable.ts is endgame race odds. This page never plays to a target score, so the
      // coach never asks for them; keep only the average crib values.
      b.onLoad({ filter: /cribTable\.ts$/ }, async ({ path }) => {
        const src = await readFile(path, 'utf8')
        const head = src.slice(0, src.indexOf('const ids = ['))
        const value = src.match(/export function cribValue[\s\S]*?\n}/)?.[0]
        if (!head.includes('cribTable') || !value) throw new Error('cribTable.ts changed shape; update build.mjs')
        return { loader: 'ts', contents: `${head}\nexport const poneBelow: number[][] = [];\nexport const cribChance = () => 0;\n${value}` }
      })
    },
  }],
})
console.log(Object.entries(out.metafile.outputs).map(([f, o]) => `${f} ${(o.bytes / 1024).toFixed(1)} KB`).join('\n'))
