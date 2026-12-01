// Draws the office mod's pictures from Pixel Office's art (src/, MIT, see
// README.md) into defaults/mods/office/sprites/*.svg, and their sizes into
// defaults/mods/office/art/sprites.js. The mod only places these files; it
// never draws pixels itself (mods have no canvas).
//
//   bun tools/office-art/build.ts            # writes the files
//   bun tools/office-art/build.ts --check    # exits 1 when they differ from what it would write
//   bun tools/office-art/build.ts --sheet x.png   # also a contact sheet to look at
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as A from './src/editor/art'
import { parseAccessories, setAccessories } from './src/editor/accessories'
import { parseCharacters, type CharacterSkin } from './src/editor/characters'
import { P } from './src/editor/palette'
import { paint, paintBox, sheet, svg, type Sprite } from './grid'
import robots from './src/skins/robots.json'
import furries from './src/skins/furries.json'
import costumes from './src/skins/costumes.json'
import accessories from './src/skins/accessories.json'

const here = dirname(fileURLToPath(import.meta.url))
const MOD = join(here, '..', '..', 'defaults', 'mods', 'office')
const OUT = join(MOD, 'sprites')
const MANIFEST = join(MOD, 'art', 'sprites.js')

setAccessories(parseAccessories(accessories.accessories, 'accessories', 'accessories.json').accessories)
const chars = new Map<string, CharacterSkin>()
for (const [pack, raw] of [['robots', robots], ['furries', furries], ['costumes', costumes]] as const) {
  for (const c of parseCharacters(raw.characters, pack, `${pack}.json`).characters) chars.set(c.id, c)
}

// The looks people get, by a steady hash of who they are (art/look.js in the mod):
// eight people, then eight characters from the skin packs.
type Pick = { outfit: number; skin: number; hair: number; hairStyle: number; accessory?: string; character?: string; coat?: string }
const LOOKS: Pick[] = [
  { outfit: 0, skin: 0, hair: 0, hairStyle: 0 },
  { outfit: 1, skin: 3, hair: 2, hairStyle: 1, accessory: 'glasses' },
  { outfit: 2, skin: 2, hair: 3, hairStyle: 2 },
  { outfit: 3, skin: 1, hair: 4, hairStyle: 1, accessory: 'headphones' },
  { outfit: 4, skin: 4, hair: 1, hairStyle: 0 },
  { outfit: 5, skin: 0, hair: 6, hairStyle: 1, accessory: 'cap' },
  { outfit: 6, skin: 5, hair: 3, hairStyle: 2, accessory: 'scarf' },
  { outfit: 7, skin: 3, hair: 5, hairStyle: 0, accessory: 'beanie' },
  { outfit: 2, skin: 0, hair: 0, hairStyle: 0, character: 'robots:retro-robot', coat: 'tin' },
  { outfit: 6, skin: 0, hair: 0, hairStyle: 0, character: 'furries:fox', coat: 'red' },
  { outfit: 1, skin: 0, hair: 0, hairStyle: 0, character: 'furries:cat', coat: 'grey' },
  { outfit: 3, skin: 0, hair: 0, hairStyle: 0, character: 'costumes:astronaut', coat: 'white' },
  { outfit: 4, skin: 0, hair: 0, hairStyle: 0, character: 'furries:panda', coat: 'classic' },
  { outfit: 0, skin: 0, hair: 0, hairStyle: 0, character: 'robots:android', coat: 'white' },
  { outfit: 5, skin: 0, hair: 0, hairStyle: 0, character: 'costumes:knight', coat: 'steel' },
  { outfit: 7, skin: 0, hair: 0, hairStyle: 0, character: 'furries:rabbit', coat: 'white' },
]

const lookOf = (l: Pick, i: number) =>
  A.lookOf({ outfit: l.outfit, skin: l.skin, hair: l.hair, hairStyle: l.hairStyle, accessory: l.accessory ?? 'none', plate: '', character: l.character ?? '', coat: l.coat ?? '' }, `look-${i}`, chars)

const sprites = new Map<string, Sprite>()
const hands: string[] = []
const figure = (draw: (p: A.Paint) => void) => paintBox(draw, A.CHAR_W, A.CHAR_H)

LOOKS.forEach((pick, i) => {
  if (pick.character && !chars.has(pick.character)) throw new Error(`no character ${pick.character}`)
  const look = lookOf(pick, i)
  const add = (pose: string, s: Sprite) => sprites.set(`p${i}-${pose}`, s)
  add('stand', figure((p) => A.drawCharacter(p, look, 'stand', 'down', 0)))
  add('wait', figure((p) => A.drawCharacter(p, look, 'wait', 'down', 0)))
  // Typing: `type0` still; while typing the mod draws `typebase` (no hands) and
  // the hands itself, two pixels each, in turn (`.frames`: a redraw per step,
  // not per screen frame). HANDS says their colour.
  const t0 = figure((p) => A.drawCharacter(p, look, 'type', 'down', 0))
  const t1 = figure((p) => A.drawCharacter(p, look, 'type', 'down', 1))
  add('type0', t0)
  add('typebase', { ...t0, px: t0.px.map((c, k) => (c !== t1.px[k] && c === look.skin ? t1.px[k] : c)) })
  hands.push(look.skin)
  add('sofa', figure((p) => A.drawCharacter(p, look, 'sofa', 'down', 0)))
  add('read', figure((p) => A.drawCharacter(p, look, 'read', 'down', 0)))
  for (const facing of ['left', 'right'] as const) {
    add(`walk-${facing}0`, figure((p) => A.drawCharacter(p, look, 'walk', facing, 1)))
  }
  add('mini', paintBox((p) => A.drawIntern(p, look, P.metalLo), A.INTERN_W, A.INTERN_H))
})

const thing = (type: string, w = 1, state: A.FurnitureState = {}, facing = 'down') =>
  paint((p) => A.drawFurniture(p, { type, w, h: 1, facing } as never, state))
sprites.set('desk-on', thing('desk', 2, { screenOn: true }))
sprites.set('desk-off', thing('desk', 2, { screenOn: false }))
sprites.set('chair', paint((p) => A.drawDeskChair(p, 'down', false)))
sprites.set('ceo-desk', thing('ceo-desk', 3))
sprites.set('sofa', thing('sofa', 2))
sprites.set('plant', thing('plant'))
sprites.set('big-plant', thing('big-plant'))
sprites.set('cooler', thing('water-cooler'))
sprites.set('coffee', thing('coffee-machine'))
sprites.set('bookshelf', thing('bookshelf', 2))
sprites.set('printer', thing('printer'))
sprites.set('coffee-table', thing('coffee-table', 2))
// A strip of wall and of floor, 16 tiles wide: the mod repeats them.
sprites.set('wall', paint((p) => { for (let t = 0; t < 16; t += 1) A.drawWall((x, y, w, h, c) => p(x + t * 16, y, w, h, c), true, { n: false, e: true, w: true }, t) }, 280))
sprites.set('floor', paint((p) => { for (let r = 0; r < 3; r += 1) for (let t = 0; t < 16; t += 1) A.drawFloor((x, y, w, h, c) => p(x + t * 16, y + r * 16, w, h, c), 'wood', t, r) }, 280))
sprites.set('door', paint((p) => A.drawDoor(p, 'h', true)))
sprites.set('window', paint((p) => A.drawWallItem(p, { type: 'window', w: 2 } as never)))
sprites.set('whiteboard', paint((p) => A.drawWallItem(p, { type: 'whiteboard', w: 2 } as never)))
sprites.set('clock', paint((p) => A.drawWallItem(p, { type: 'clock', w: 1 } as never)))
sprites.set('bubble-blocked', paint((p) => A.drawBubble(p, '!', P.blocked)))
sprites.set('bubble-ask', paint((p) => A.drawBubble(p, '?', P.waiting)))
sprites.set('envelope', paint((p) => A.drawEnvelope(p, P.paper)))

function manifest(): string {
  const rows = [...sprites].map(([name, s]) => `  "${name}": [${s.w}, ${s.h}, ${s.ox}, ${s.oy}],`)
  return [
    '// Generated by tools/office-art/build.ts from Pixel Office\'s art: do not edit.',
    '// Each picture in sprites/<name>.svg: [width, height, x, y] in art pixels, where',
    '// x and y say where the picture\'s corner is from the thing\'s own (0, 0).',
    `export const LOOKS = ${LOOKS.length};`,
    '// Each look\'s hands at the desk: [x, y] of the two 2×1 hands in `type0`, then where they go in turn.',
    'export const HAND_STEPS = [[[4, 18], [10, 17]], [[4, 17], [10, 18]]];',
    `export const HANDS = ${JSON.stringify(hands)};`,
    'export const SPRITES = {',
    ...rows,
    '};',
    '',
  ].join('\n')
}

const want = new Map<string, string>([...sprites].map(([name, s]) => [`${name}.svg`, svg(s)]))
const args = process.argv.slice(2)
if (args[0] === '--check') {
  const have = existsSync(OUT) ? readdirSync(OUT).filter((f) => f.endsWith('.svg')) : []
  const stale = [...want].filter(([f, text]) => !existsSync(join(OUT, f)) || readFileSync(join(OUT, f), 'utf8') !== text).map(([f]) => f)
  const extra = have.filter((f) => !want.has(f))
  const manifestStale = !existsSync(MANIFEST) || readFileSync(MANIFEST, 'utf8') !== manifest()
  if (stale.length || extra.length || manifestStale) {
    console.error(`office sprites are out of date: ${[...stale, ...extra, ...(manifestStale ? ['art/sprites.js'] : [])].join(', ')}; run bun tools/office-art/build.ts`)
    process.exit(1)
  }
  console.log(`office sprites: ${want.size} up to date`)
} else {
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT, { recursive: true })
  mkdirSync(dirname(MANIFEST), { recursive: true })
  for (const [f, text] of want) writeFileSync(join(OUT, f), text)
  writeFileSync(MANIFEST, manifest())
  console.log(`office sprites: wrote ${want.size}`)
  const at = args.indexOf('--sheet')
  if (at >= 0) writeFileSync(args[at + 1], sheet([...sprites.values()], 4, '#2b2f3a', 16))
}
