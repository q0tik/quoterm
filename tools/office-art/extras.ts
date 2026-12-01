// The rest of Pixel Office's pictures, in labels: floor tiles, wall tiles and doors (for decor;
// the scene bakes its rooms itself, tools/office-art/world.ts), what desks' screens show, the
// signs over people, thought clouds, the flag, envelopes, the 3 × 5 font, a clock's hands, and
// the animals. Colours a caller picks (a sign's, an envelope band's) are "%color".
import * as A from './src/editor/art'
import { drawScreen, screenRects, SCREEN_FRAMES } from './src/editor/lamps'
import { FLOORS, WALLS } from './src/engine/catalog'
import { parseSpecies, framesOf, legendColor, type Species } from './src/engine/animals'
import { BASE_PALETTE } from './src/editor/palette'
import { paint, paintBox, type Sprite } from './grid'
import { layersOf, type AtlasSet, type Layer } from './atlas'
import { PALETTE_LABELS, withLabels } from './labels'

export type Pic = { ox: number; oy: number; w: number; h: number; layers: Layer[]; sprite: Sprite }

/** Pictures by name, each kept once (two names may share one picture). */
export class Pics {
  pics: Pic[] = []
  names: Record<string, number> = {}
  private seen = new Map<string, number>()
  constructor(private atlas: AtlasSet) {}
  add(name: string, s: Sprite): number {
    const sig = `${s.w},${s.h},${s.ox},${s.oy}|${s.px.join(',')}`
    let i = this.seen.get(sig)
    if (i === undefined) {
      i = this.pics.length
      this.pics.push({ ox: s.ox, oy: s.oy, w: s.w, h: s.h, layers: layersOf(s, this.atlas), sprite: s })
      this.seen.set(sig, i)
    }
    this.names[name] = i
    return i
  }
}

const labelled = (draw: (p: A.Paint) => void, size = 96) => withLabels(() => paint(draw, size))
const boxed = (draw: (p: A.Paint) => void, w: number, h: number) => withLabels(() => paintBox(draw, w, h))

/** Floors repeat every few tiles (their seams and specks): the smallest block that tiles, at most 4 × 4. */
function floorPeriod(kind: (typeof FLOORS)[number]): [number, number] {
  const tile = (tx: number, ty: number) => boxed((p) => A.drawFloor(p, kind, tx, ty), 16, 16).px.join(',')
  const fits = (pw: number, ph: number) => {
    for (let ty = 0; ty < 8; ty += 1) for (let tx = 0; tx < 8; tx += 1) if (tile(tx, ty) !== tile(tx % pw, ty % ph)) return false
    return true
  }
  for (const [pw, ph] of [[1, 1], [2, 1], [1, 2], [2, 2], [4, 1], [1, 4], [4, 2], [2, 4], [4, 4]] as const) if (fits(pw, ph)) return [pw, ph]
  return [4, 4]
}

export type TileData = { floors: Record<string, [number, number]>; walls: Record<string, number> }

/** Floor tiles `floor/<kind>/<tx>.<ty>` (16 × 16), wall tiles `wall/<style>/<tx>` (face, 16 × 16) and `wall/cap/<n><e><w>`, doors `door/<h|v>/<owner 0|1>`. */
export function tiles(pics: Pics): TileData {
  const data: TileData = { floors: {}, walls: {} }
  for (const kind of FLOORS) {
    const [pw, ph] = floorPeriod(kind)
    data.floors[kind] = [pw, ph]
    for (let ty = 0; ty < ph; ty += 1) for (let tx = 0; tx < pw; tx += 1) pics.add(`floor/${kind}/${tx}.${ty}`, boxed((p) => A.drawFloor(p, kind, tx, ty), 16, 16))
  }
  for (const style of WALLS) {
    // The face repeats every other tile (its seams); "bare" has patches by a hash: four kept.
    const n = style === 'bare' ? 4 : 2
    data.walls[style] = n
    for (let tx = 0; tx < n; tx += 1) pics.add(`wall/${style}/${tx}`, boxed((p) => A.drawWall(p, true, { n: false, e: false, w: false }, tx, style), 16, 16))
  }
  for (const n of [0, 1]) for (const e of [0, 1]) for (const w of [0, 1]) {
    pics.add(`wall/cap/${n}${e}${w}`, boxed((p) => A.drawWall(p, false, { n: !!n, e: !!e, w: !!w }, 0), 16, 16))
  }
  for (const o of ['h', 'v'] as const) for (const owner of [0, 1]) pics.add(`door/${o}/${owner}`, boxed((p) => A.drawDoor(p, o, !!owner), 16, 16))
  return data
}

export const SCREEN_KINDS = ['code', 'logs', 'chart', 'chat', 'saver-logo', 'saver-stars', 'off'] as const

/** What a desk's screens show: `screen/<kind>/<w>x<h>[l]/<frame>`, SCREEN_FRAMES frames; and where they sit (lamps.ts screenRects). */
export function screens(pics: Pics): { frames: number; rects: Record<string, { x: number; y: number; w: number; h: number; lid?: boolean }[]> } {
  const rects: Record<string, { x: number; y: number; w: number; h: number; lid?: boolean }[]> = {}
  const sizes = new Map<string, { w: number; h: number; lid: boolean }>()
  for (const w of [2]) for (const facing of ['up', 'down'] as const) for (const variant of ['', 'multi']) {
    const list = screenRects({ w, facing, variant })
    rects[`${w}|${facing}|${variant}`] = list
    for (const r of list) sizes.set(`${r.w}x${r.h}${r.lid ? 'l' : ''}`, { w: r.w, h: r.h, lid: !!r.lid })
  }
  for (const kind of SCREEN_KINDS) for (const [size, r] of sizes) for (let f = 0; f < SCREEN_FRAMES; f += 1) {
    pics.add(`screen/${kind}/${size}/${f}`, boxed((g) => drawScreen(g, kind, r.w, r.h, f, r.lid), r.w, r.h))
  }
  return { frames: SCREEN_FRAMES, rects }
}

export const CLOUD_ICONS = ['coffee', 'talk', 'dots', 'laugh', 'chart', 'fish'] as const
export const FONT_CHARS = [...'0123456789+СДАЁТЯ']

/** Signs and small things: `bubble/!|?`, `placard/!|?`, `cloud/<icon>`, `flag`, `envelope`, `glyph/<ch>`, `clock/<h>.<m5>`. */
export function marks(pics: Pics): void {
  for (const g of ['!', '?'] as const) {
    pics.add(`bubble/${g}`, boxed((p) => A.drawBubble(p, g, '%color'), A.BUBBLE_W, A.BUBBLE_H))
    pics.add(`placard/${g}`, boxed((p) => A.drawPlacard(p, g, '%color'), A.PLACARD_W, A.PLACARD_H))
  }
  for (const icon of CLOUD_ICONS) pics.add(`cloud/${icon}`, boxed((p) => A.drawCloud(p, icon), A.CLOUD_W, A.CLOUD_H))
  pics.add('flag', boxed((p) => A.drawFlag(p), A.FLAG_W, A.FLAG_H))
  pics.add('envelope', boxed((p) => A.drawEnvelope(p, '%color'), A.ENVELOPE_W, A.ENVELOPE_H))
  for (const ch of FONT_CHARS) pics.add(`glyph/${ch}`, labelled((p) => A.drawText(p, ch, 0, 0, '%color')))
  // The clock's hands every five minutes (the face is the clock's own picture).
  for (let h = 0; h < 12; h += 1) for (let m = 0; m < 60; m += 5) pics.add(`clock/${h}.${m}`, labelled((p) => A.drawClockHands(p, h, m)))
  // The notice board's two signs, without the numbers (glyphs, art/things.js noticeNumbers).
  // Drawn with 0 and 0, then the two zeros (3 × 5 at x 11 and 25, y 7) taken out.
  pics.add('notice/signs', labelled((p) => A.drawNoticeNumbers((x, y, w, h, c) => {
    for (let yy = y; yy < y + h; yy += 1) for (let xx = x; xx < x + w; xx += 1) {
      const zero = yy >= 7 && yy < 12 && ((xx >= 11 && xx < 14) || (xx >= 25 && xx < 28))
      if (!zero) p(xx, yy, 1, 1, c)
    }
  }, 0, 0)))
}

export type AnimalData = Record<string, { name: string; moves: string; w: number; h: number; coats: { id: string; name: string; colors: Record<string, string> }[]; poses: Record<string, number>; routines: Species['routines']; speed: number; rooms: string[]; instances: Species['instances'] }>

/** The office animals (office/animals/*.json): `animal/<species>/<pose>/<frame>/<left|right>`; legend colours as labels. */
export async function animals(pics: Pics, files: string[]): Promise<AnimalData> {
  const data: AnimalData = {}
  const keys = new Set(Object.keys(BASE_PALETTE))
  for (const file of files) {
    const raw = (await import(`./src/animals/${file}`)).default
    const { species: sp, errors } = parseSpecies(raw, file, keys)
    if (!sp) throw new Error(errors.join('\n'))
    const poses: Record<string, number> = {}
    for (const pose of ['walk', 'sit', 'sleep', 'lie', 'perch', 'fly'] as const) {
      const own = pose === 'walk' || pose === 'fly' ? (sp.moves === pose ? sp.sprites.walk : undefined) : sp.sprites[pose]
      if (!own) continue
      const frames = framesOf(sp, pose)
      poses[pose] = frames.length
      frames.forEach((rows, f) => {
        for (const facing of ['left', 'right'] as const) {
          // As render.ts drawAnimal: the sprites face right and are mirrored to face left.
          pics.add(`animal/${sp.id}/${pose}/${f}/${facing}`, boxed((p) => rows.forEach((row, y) => [...row].forEach((ch, x) => {
            const value = sp.sprites.legend[ch]
            const label = value ? labelOf(value) : null
            if (label) p(facing === 'left' ? sp.w - 1 - x : x, y, 1, 1, label)
          })), sp.w, sp.h))
        }
      })
    }
    data[sp.id] = { name: sp.name, moves: sp.moves, w: sp.w, h: sp.h, coats: sp.coats, poses, routines: sp.routines, speed: sp.speed, rooms: sp.rooms, instances: sp.instances }
  }
  return data
}

/** legendColor with labels: `$slot` stays, `@name` is the palette's label, `#hex` as is. */
function labelOf(value: string): string | null {
  if (value.startsWith('$')) return value
  return legendColor(value, undefined, PALETTE_LABELS)
}
