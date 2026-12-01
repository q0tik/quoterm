// The office building from Pixel Office's map (src/office/map.json, MIT, see
// README.md): its rooms, doors, furniture, desks and spots as data the mod
// reads (defaults/mods/office/art/world.js), and the building's own pictures
// baked once (defaults/mods/office/rooms/):
//
// - shell-<cx>-<cy>.svg: walls and doors, CHUNK × CHUNK tiles each, in the
//   map's own wall styles; clear where there is floor.
// - floor-<kind>.svg: PATCH × PATCH tiles of one floor; the mod repeats it
//   under each room, clipped to the room (a decor change is another kind).
// - wall-<style>.svg: a row of 16 wall faces in one style, for a room whose
//   walls decor repaints (laid over the shell, clipped to its face tiles).
//
//   bun tools/office-art/world.ts            # writes the files
//   bun tools/office-art/world.ts --check    # exits 1 when they differ
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as A from './src/editor/art'
import { FLOORS, FURNITURE, WALLS, type FloorKind, type WallStyle } from './src/engine/catalog'
import { parseMap, type World } from './src/engine/world'
import { paintBox, type Paint, type Sprite } from './grid'
import map from './src/office/map.json'

const here = dirname(fileURLToPath(import.meta.url))
const MOD = join(here, '..', '..', 'defaults', 'mods', 'office')
const OUT = join(MOD, 'rooms')
const DATA = join(MOD, 'art', 'world.js')
const T = A.T
/** Tiles per side of one baked piece of the shell. */
export const CHUNK = 16
/** Tiles per side of one floor patch. */
export const PATCH = 8

const parsed = parseMap(map)
if (!parsed.world) {
  console.error(`map.json: ${parsed.errors.join('\n')}`)
  process.exit(1)
}
const world: World = parsed.world

const at = (x: number, y: number) => (x < 0 || y < 0 || x >= world.width || y >= world.height ? 'void' : world.tiles[y * world.width + x])
const offset = (p: Paint, ox: number, oy: number): Paint => (x, y, w, h, c) => p(x + ox, y + oy, w, h, c)
const wallStyle = new Map(world.rooms.map((r) => [r.id, r.wall]))

function shell(cx: number, cy: number) {
  const x0 = cx * CHUNK
  const y0 = cy * CHUNK
  const w = Math.min(CHUNK, world.width - x0)
  const h = Math.min(CHUNK, world.height - y0)
  return paintBox((p) => {
    for (let ty = y0; ty < y0 + h; ty += 1) for (let tx = x0; tx < x0 + w; tx += 1) {
      const q = offset(p, (tx - x0) * T, (ty - y0) * T)
      const tile = at(tx, ty)
      if (tile === 'wall') {
        const below = at(tx, ty + 1) === 'floor' ? world.roomAt[(ty + 1) * world.width + tx] : null
        A.drawWall(q, at(tx, ty + 1) === 'floor', { n: at(tx, ty - 1) === 'floor', e: at(tx + 1, ty) === 'floor', w: at(tx - 1, ty) === 'floor' }, tx, (below && wallStyle.get(below)) || 'plain')
      } else if (tile === 'door') {
        const door = world.doors.find((d) => d.x === tx && d.y === ty)
        const fi = door?.orientation === 'v' ? ty * world.width + tx - 1 : (ty + 1) * world.width + tx
        A.drawFloor(q, (world.floors[fi] ?? 'concrete') as FloorKind, tx, ty)
        A.drawDoor(q, door?.orientation ?? 'h', !!door?.owner)
      }
    }
  }, w * T, h * T)
}

const floorPatch = (kind: FloorKind) => paintBox((p) => {
  for (let ty = 0; ty < PATCH; ty += 1) for (let tx = 0; tx < PATCH; tx += 1) A.drawFloor(offset(p, tx * T, ty * T), kind, tx, ty)
}, PATCH * T, PATCH * T)

const wallRow = (style: WallStyle) => paintBox((p) => {
  for (let t = 0; t < 16; t += 1) A.drawWall(offset(p, t * T, 0), true, { n: false, e: false, w: false }, t, style)
}, 16 * T, T)

/** The sprite as an SVG of horizontal strokes, one path per colour with relative moves:
 *  about a third of grid.ts's rectangles for these big, busy pictures. */
function svg(s: Sprite): string {
  const runs = new Map<string, { d: string[]; x: number; y: number }>()
  for (let y = 0; y < s.h; y += 1) {
    let x = 0
    while (x < s.w) {
      const c = s.px[y * s.w + x]
      let e = x + 1
      while (e < s.w && s.px[y * s.w + e] === c) e += 1
      if (c) {
        let r = runs.get(c)
        if (!r) runs.set(c, (r = { d: [`M${x} ${y}.5h${e - x}`], x: e, y }))
        else {
          r.d.push(`m${x - r.x}${y - r.y ? ` ${y - r.y}` : ' 0'}h${e - x}`)
          r.x = e
          r.y = y
        }
      }
      x = e
    }
  }
  const paths = [...runs].map(([c, r]) => `<path stroke="${c}" d="${r.d.join('').replace(/ -/g, '-')}"/>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s.w}" height="${s.h}" viewBox="0 0 ${s.w} ${s.h}" shape-rendering="crispEdges" fill="none" stroke-width="1">${paths.join('')}</svg>\n`
}

const want = new Map<string, string>()
const chunks: [string, number, number, number, number][] = []
for (let cy = 0; cy * CHUNK < world.height; cy += 1) for (let cx = 0; cx * CHUNK < world.width; cx += 1) {
  const name = `shell-${cx}-${cy}`
  const s = shell(cx, cy)
  want.set(`${name}.svg`, svg(s))
  chunks.push([name, cx * CHUNK * T, cy * CHUNK * T, s.w, s.h])
}
for (const kind of FLOORS) want.set(`floor-${kind}.svg`, svg(floorPatch(kind)))
for (const style of WALLS) want.set(`wall-${style}.svg`, svg(wallRow(style)))

/** Rows of one character per tile, so the mod finds its way without a parser. */
function rows(pick: (i: number) => string): string[] {
  const out: string[] = []
  for (let y = 0; y < world.height; y += 1) {
    let r = ''
    for (let x = 0; x < world.width; x += 1) r += pick(y * world.width + x)
    out.push(r)
  }
  return out
}
const TILE_CH = { void: ' ', wall: '#', floor: '.', door: '+' } as const
const BLOCK_CH = { none: '.', seat: 's', block: 'x' } as const
const roomIndex = new Map(world.rooms.map((r, i) => [r.id, i]))
const ROOM_CH = '0123456789abcdefghijklmnopqrstuvwxyz'

function data(): string {
  const strip = Array.isArray((map as { strip?: unknown }).strip) ? (map as { strip: string[] }).strip : world.rooms.map((r) => r.id)
  const out = {
    name: world.name,
    tile: T,
    width: world.width,
    height: world.height,
    chunk: CHUNK,
    patch: PATCH,
    headroom: A.FURNITURE_HEADROOM,
    rooms: world.rooms,
    doors: world.doors,
    furniture: world.furniture,
    desks: world.desks,
    spots: world.spots,
    strip,
    shell: chunks,
    floors: FLOORS,
    walls: WALLS,
    mounts: Object.fromEntries(Object.entries(FURNITURE).map(([k, v]) => [k, v.mount])),
    tiles: rows((i) => TILE_CH[world.tiles[i]]),
    blocking: rows((i) => BLOCK_CH[world.blocking[i]]),
    roomAt: rows((i) => {
      const r = world.roomAt[i]
      return r == null ? '-' : ROOM_CH[roomIndex.get(r)!]
    }),
  }
  return [
    '// Generated by tools/office-art/world.ts from Pixel Office\'s map.json: do not edit.',
    '// Tiles are `tile` art px. `tiles`, `blocking` and `roomAt` are rows, a character a tile:',
    '// tiles " " void, "#" wall, "." floor, "+" door; blocking "." none, "s" seat, "x" block;',
    '// roomAt the room\'s index in `rooms` in base 36, "-" none. `shell`: [name, x, y, w, h] in art px.',
    `export const WORLD = ${JSON.stringify(out)};`,
    '',
  ].join('\n')
}

const args = process.argv.slice(2)
if (args[0] === '--check') {
  const have = existsSync(OUT) ? readdirSync(OUT).filter((f) => f.endsWith('.svg')) : []
  const stale = [...want].filter(([f, text]) => !existsSync(join(OUT, f)) || readFileSync(join(OUT, f), 'utf8') !== text).map(([f]) => f)
  const extra = have.filter((f) => !want.has(f))
  const dataStale = !existsSync(DATA) || readFileSync(DATA, 'utf8') !== data()
  if (stale.length || extra.length || dataStale) {
    console.error(`office building is out of date: ${[...stale, ...extra, ...(dataStale ? ['art/world.js'] : [])].join(', ')}; run bun tools/office-art/world.ts`)
    process.exit(1)
  }
  console.log(`office building: ${want.size} pictures up to date`)
} else {
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT, { recursive: true })
  for (const [f, text] of want) writeFileSync(join(OUT, f), text)
  writeFileSync(DATA, data())
  console.log(`office building: wrote ${want.size} pictures and art/world.js`)
}
