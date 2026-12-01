// The office's skin packs and decor choices against Pixel Office's own code (src/editor/skins.ts,
// copied unchanged): a pack made for Orca loads in Quoterm the same, field by field, and a choice
// saved by Quoterm is one the plugin reads back as it is (and the other way round).
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as Plugin from './src/editor/skins'
import { BASE_PALETTE } from './src/editor/palette'
// @ts-expect-error: the mod's code is plain JavaScript.
import * as Mod from '../../defaults/mods/office/lib/skins.js'

const here = import.meta.dir
const SHIPPED = join(here, '..', '..', 'defaults', 'mods', 'office', 'packs', 'skins')
const read = (dir: string, f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'))
const keys = new Set(Object.keys(BASE_PALETTE))
const packs = [
  ...(read(SHIPPED, 'index.json') as string[]).map((f) => [f, read(SHIPPED, f)] as const),
  ...readdirSync(join(here, 'src', 'examples')).map((f) => [`examples/${f}`, read(join(here, 'src', 'examples'), f)] as const),
]

test('the shipped packs are the plugin\'s own, byte for byte', () => {
  for (const f of read(SHIPPED, 'index.json') as string[]) expect(readFileSync(join(SHIPPED, f), 'utf8')).toBe(readFileSync(join(here, 'src', 'skins', f), 'utf8'))
})

test('every pack of the plugin and its examples: the same looks and themes, no mistakes', () => {
  for (const [file, raw] of packs) {
    const theirs = Plugin.parsePack(raw, file)
    const ours = Mod.parsePack(raw, file, { keys })
    expect(theirs.errors).toEqual([])
    expect(ours.errors).toEqual([])
    const view = (v: { id: string; name: string; target: string; base?: string; palette?: object; sprite?: object; light?: object }) => ({ id: v.id, name: v.name, target: v.target, base: v.base, palette: v.palette, sprite: v.sprite, light: v.light })
    expect(ours.pack.variants.map(view)).toEqual(theirs.pack!.variants.map(view))
    const theme = theirs.pack!.theme
    expect(ours.pack.theme).toEqual(theme ? { id: theme.id, name: theme.name, palette: theme.palette, floors: theme.floors, furniture: theme.furniture } : null)
  }
  // The built-in looks, the same ids and names.
  expect(Mod.builtinVariants()).toEqual(Plugin.builtinVariants())
})

test('a broken pack: the plugin and Quoterm keep the same looks and name the same fields', () => {
  const raw = {
    format: 1, id: 'bad', name: 'Плохой',
    theme: { palette: { wood: 'brown', nope: '#000000' }, floors: { wood: 'lava' }, furniture: { rug: 'green' } },
    variants: [
      { id: 'ok', name: 'Да', target: 'sofa', palette: { sofa: '#ff4fd8' } },
      { id: 'Bad', name: 'x', target: 'sofa', palette: { sofa: '#ffffff' } },
      { id: 'no', name: 'x', target: 'rocket', palette: { sofa: '#ffffff' } },
      { id: 'pal', name: 'x', target: 'sofa', palette: { sofa: 'pink', nope: '#ffffff' } },
      { id: 'flr', name: 'x', target: 'floor', palette: { wood: '#ffffff' } },
      { id: 'big', name: 'x', target: 'plant', sprite: { w: 99, h: 2, legend: { a: '#ffffff' }, rows: ['a', 'a'] } },
      { id: 'lit', name: 'x', target: 'sofa', light: { color: '#ffffff' } },
      { id: 'rad', name: 'x', target: 'floor-lamp', light: { radius: 500 } },
      { id: 'ok', name: 'again', target: 'sofa', palette: { sofa: '#000000' } },
      { id: 'none', name: 'x', target: 'sofa' },
    ],
  }
  const theirs = Plugin.parsePack(raw, 'bad.json')
  const ours = Mod.parsePack(raw, 'bad.json', { keys })
  expect(ours.pack.variants.map((v: { id: string }) => v.id)).toEqual(theirs.pack!.variants.map((v) => v.id))
  const fields = (errors: string[]) => errors.map((e) => e.split(': ')[1]).sort()
  expect(fields(ours.errors)).toEqual(fields(theirs.errors))
})

test('decor choices: what Quoterm saves, the plugin reads as it is; what the plugin saves, Quoterm reads', () => {
  const all = Mod.allVariants(packs.map(([f, raw]) => Mod.parsePack(raw, f, { keys }).pack).filter(Boolean))
  const known = new Set<string>(all.map((v: { id: string }) => v.id))
  let ours = Mod.emptyDecor()
  ours = Mod.chooseRoom(ours, 'ceo', 'floor', 'office-plus:carpet-purple')
  ours = Mod.chooseRoom(ours, 'lounge', 'wall', 'builtin:wall:navy')
  ours = Mod.chooseItems(ours, ['lounge:sofa:40,22', 'lounge:sofa:44,22'], 'office-plus:green-sofa')
  ours = Mod.switchLight(ours, 'ceo:floor-lamp:2,5', false)
  const saved = JSON.parse(JSON.stringify(Mod.serializeDecor(ours)))
  expect(Plugin.serializeDecor(Plugin.parseDecor(saved, known))).toEqual(saved)
  let theirs = Plugin.emptyDecor()
  theirs = Plugin.chooseRoom(theirs, 'mini', 'floor', 'builtin:floor:marble')
  theirs = Plugin.chooseItems(theirs, ['mini:desk:15,3'], 'builtin:desk:multi')
  theirs = Plugin.switchLight(theirs, 'mini:desk-lamp:16,3', false)
  const back = JSON.parse(JSON.stringify(Plugin.serializeDecor(theirs)))
  expect(Mod.serializeDecor(Mod.parseDecor(back, known))).toEqual(back)
  // A key the plugin makes for a piece of furniture is Quoterm's too.
  const item = { room: 'lounge', type: 'sofa', x: 40, y: 22 }
  expect(Mod.itemKey(item)).toBe(Plugin.itemKey(item as never))
})
