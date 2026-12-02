// Builds the office mod's copy of Pixel Office (defaults/mods/office/plugin/office.js):
// tools/office/office.ts (the plugin's editor/main.ts with its panels' output turned
// into state for the mod, lib/panels.js) bundled with the plugin's own sources, which
// stay unchanged. Also copies the plugin's office/ (map, skins, animals, agent badges).
//
//   bun tools/office/build.ts <plugin dir>          # writes the mod's files
//   bun tools/office/build.ts <plugin dir> --check  # fails when they differ
//
// <plugin dir>: the plugin's `plugin/` folder of orca-pixel-office at PLUGIN_COMMIT.
import { $ } from 'bun'
import { readdir, mkdir } from 'node:fs/promises'
import { join, dirname, resolve } from 'node:path'
import { placeless } from './placeless.js'

/** The plugin version the mod carries (0.7.8). */
export const PLUGIN_COMMIT = '3d41b9b'

const here = dirname(new URL(import.meta.url).pathname)
const root = join(here, '..', '..')
const mod = join(root, 'defaults', 'mods', 'office')
const args = process.argv.slice(2)
const check = args.includes('--check')
const given = args.find((a) => !a.startsWith('--'))
if (!given) {
  console.error('usage: bun tools/office/build.ts <orca-pixel-office/plugin> [--check]')
  process.exit(2)
}
// Bun wants the plugin's files by absolute path.
const pluginDir = resolve(given)

const head = (await $`git -C ${pluginDir} rev-parse --short=7 HEAD`.text()).trim()
if (head !== PLUGIN_COMMIT) {
  console.error(`office: the plugin is at ${head}, the mod carries ${PLUGIN_COMMIT}; check out ${PLUGIN_COMMIT} or change PLUGIN_COMMIT with the mod`)
  process.exit(1)
}

const result = await Bun.build({
  entrypoints: [join(here, 'office.ts')],
  target: 'browser',
  format: 'esm',
  minify: false,
  plugins: [
    {
      name: 'plugin-sources',
      setup(build) {
        build.onResolve({ filter: /^@plugin\// }, (a) => ({ path: join(pluginDir, `${a.path.slice('@plugin/'.length)}.ts`) }))
      }
    }
  ]
})
if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}
const bundle =
  `// Pixel Office ${PLUGIN_COMMIT} (orca-pixel-office, MIT: LICENSE beside this file), bundled by\n` +
  `// tools/office/build.ts from tools/office/office.ts and the plugin's sources. Do not edit.\n` +
  placeless(await result.outputs[0].text(), pluginDir, root)

/** Every file the mod should have: its path under the mod, and its text. */
const files = new Map<string, string>([['plugin/office.js', bundle], ['plugin/LICENSE', await Bun.file(join(pluginDir, 'LICENSE')).text()]])
async function walk(dir: string, rel: string) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.isDirectory()) await walk(join(dir, e.name), `${rel}/${e.name}`)
    else files.set(`${rel}/${e.name}`, await Bun.file(join(dir, e.name)).text())
  }
}
await walk(join(pluginDir, 'office'), 'office')

let stale = 0
for (const [rel, text] of files) {
  const path = join(mod, rel)
  const file = Bun.file(path)
  const now = (await file.exists()) ? await file.text() : null
  if (now === text) continue
  stale += 1
  if (check) console.error(`office: ${rel} differs from the plugin's build`)
  else {
    await mkdir(dirname(path), { recursive: true })
    await Bun.write(path, text)
    console.log(`office: wrote ${rel} (${text.length} bytes)`)
  }
}
if (check && stale) process.exit(1)
if (!stale) console.log(`office: ${files.size} files match Pixel Office ${PLUGIN_COMMIT}`)
