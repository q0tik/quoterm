// The office reads Pixel Office's files as the plugin does (owner's rule,
// 01.12: a map or a pack made for Orca works in Quoterm unchanged, and back).
//
// - Every map the plugin ships (its office and the examples: garage, station,
//   corp, castle) goes through the mod's loader (lib/scene/world.js) and
//   comes out exactly as the plugin's own parseMap makes it, with no errors.
// - Every built-in pack is the plugin's file byte for byte, and parses with
//   the plugin's parser.
// - A file the office saves (config.js writeUserJson) is read back by the
//   plugin's parsers as the same pack, theme and species.
import { describe, expect, mock, test } from 'bun:test'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseMap } from './src/engine/world'
import { parsePack } from './src/editor/skins'
import { parseSpecies } from './src/engine/animals'
import { P } from './src/editor/palette'

const ROOT = join(import.meta.dir, '..', '..')
const PACKS = join(ROOT, 'defaults', 'mods', 'office', 'packs')
// The plugin's files as copied from its repository at 3d41b9b (README.md).
const SRC = join(import.meta.dir, 'src')

// What the mod asks of the app, for this test: files in memory.
const files = new Map<string, string>()
mock.module('herdr', () => ({
  appHome: () => '/app',
  readTextFile: async (p: string) => files.get(p) ?? null,
  writeTextFile: async (p: string, t: string) => { files.set(p, t); return null },
  watchFolder: () => new Promise(() => {}),
  exec: async () => ({ code: 0, stdout: '', stderr: '' }),
}))
const world = await import('../../defaults/mods/office/lib/scene/world.js')
const config = await import('../../defaults/mods/office/lib/scene/config.js')

const maps: [string, string][] = [
  ['the built-in office', join(PACKS, 'map.json')],
  ...readdirSync(join(SRC, 'maps')).filter((f) => f !== 'office.json').map((f) => [`example ${f.replace('.json', '')}`, join(SRC, 'maps', f)] as [string, string]),
]

describe('maps', () => {
  expect(maps.length).toBeGreaterThanOrEqual(5)
  for (const [name, file] of maps) {
    test(`${name}: the office reads it as the plugin does`, async () => {
      const text = readFileSync(file, 'utf8')
      const plugin = parseMap(JSON.parse(text))
      expect(plugin.errors).toEqual([])
      // From the person's folder, as the office finds it while it runs.
      files.clear()
      files.set('/app/office/map.json', text)
      const r = await world.load()
      expect(r.errors).toEqual([])
      const { strip, hash, mounts, source, ...mine } = world.WORLD as Record<string, unknown>
      expect(mine).toEqual(plugin.world as unknown as Record<string, unknown>)
      expect(source).toBe('/app/office/map.json')
      expect((strip as string[]).length).toBe(plugin.world!.rooms.length)
    })
  }

  test('a broken map says why, in the plugin\'s words, and keeps the building', async () => {
    files.clear()
    files.set('/app/office/map.json', readFileSync(join(PACKS, 'map.json'), 'utf8'))
    await world.load()
    const before = world.WORLD
    files.set('/app/office/map.json', JSON.stringify({ version: 1, stamps: {}, plan: { rooms: [{ id: 'x', stamp: 'nope', x: 0, y: 0 }] } }))
    const r = await world.load()
    expect(r.errors).toEqual(parseMap({ version: 1, stamps: {}, plan: { rooms: [{ id: 'x', stamp: 'nope', x: 0, y: 0 }] } }).errors)
    expect(r.errors.length).toBeGreaterThan(0)
    expect(world.WORLD).toBe(before)
    files.set('/app/office/map.json', '{ not json')
    expect((await world.load()).errors[0]).toContain('/app/office/map.json')
  })

  test('without a map of the person\'s, the plugin\'s own', async () => {
    files.clear()
    files.set('/app/mods/office/packs/map.json', readFileSync(join(PACKS, 'map.json'), 'utf8'))
    await world.load()
    expect(world.WORLD!.source).toBe('/app/mods/office/packs/map.json')
  })
})

describe('packs', () => {
  const skins = JSON.parse(readFileSync(join(PACKS, 'skins', 'index.json'), 'utf8'))
  const list: string[] = (skins.packs ?? skins.files ?? skins).map((x: unknown) => (typeof x === 'string' ? x : (x as { file: string }).file))
  test('the built-in packs are the plugin\'s files, byte for byte', () => {
    for (const dir of ['skins', 'animals']) {
      expect(readdirSync(join(PACKS, dir)).sort()).toEqual(readdirSync(join(SRC, dir)).sort())
      for (const f of readdirSync(join(SRC, dir))) expect(readFileSync(join(PACKS, dir, f), 'utf8')).toBe(readFileSync(join(SRC, dir, f), 'utf8'))
    }
    expect(readFileSync(join(PACKS, 'map.json'), 'utf8')).toBe(readFileSync(join(SRC, 'maps', 'office.json'), 'utf8'))
  })
  for (const f of list) {
    test(`skins/${f}: the plugin parses it, and the office saves it so the plugin reads the same`, async () => {
      const raw = JSON.parse(readFileSync(join(PACKS, 'skins', f), 'utf8'))
      const before = parsePack(raw, f)
      expect(before.errors).toEqual([])
      files.clear()
      const path = await config.writeUserJson(`skins/${f}`, raw)
      const after = parsePack(JSON.parse(files.get(path)!), f)
      expect(after.errors).toEqual([])
      expect(after.pack).toEqual(before.pack)
      expect((await config.readJson(`skins/${f}`)).from).toBe('user')
    })
  }
  const animals = JSON.parse(readFileSync(join(PACKS, 'animals', 'index.json'), 'utf8'))
  const species: string[] = (animals.species ?? animals.files ?? animals).map((x: unknown) => (typeof x === 'string' ? x : (x as { file: string }).file))
  for (const f of species) {
    test(`animals/${f}: the plugin parses it, saved and read back the same`, async () => {
      const raw = JSON.parse(readFileSync(join(PACKS, 'animals', f), 'utf8'))
      const keys = new Set(Object.keys(P))
      const before = parseSpecies(raw, f, keys)
      expect(before.errors).toEqual([])
      const path = await config.writeUserJson(`animals/${f}`, raw)
      expect(parseSpecies(JSON.parse(files.get(path)!), f, keys).species).toEqual(before.species)
    })
  }
})
