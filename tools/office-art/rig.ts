// How Pixel Office puts a character together, for characters and accessories that are not built
// in: a pack read while the mod runs (plugin format, office/skins/*.json). For every picture key the
// plugin's drawCharacter is run once with a probe character (every part full, each pixel labelled
// with where it came from) and its paint calls are traced in order. They fall into segments:
// the body (its own labels: masks, like any picture), a part of the character (a head view, a tail,
// the chest, the trainee's head) or the accessory (a view of it). The mod then paints the segments
// in that order, a part's pixels from the pack's rows where the trace says they land.
import * as A from './src/editor/art'
import type { AccessorySkin } from './src/editor/accessories'
import type { CharacterSkin, Dressed } from './src/editor/characters'
import type { Sprite } from './grid'
import { layersOf, type AtlasSet, type Layer } from './atlas'
import { withLabels } from './labels'
import { KEYS } from './figures'

/** A segment: the body's layers, or a part / an accessory view laid with fx = mirror ? cx − X : X + cx, fy = Y + dy (X, Y: the part's own place). */
export type Segment = { body: Layer[] } | { part: string; mirror: 0 | 1; cx: number; dy: number } | { wear: string; mirror: 0 | 1; cx: number; dy: number }

const ANCHORS = ['head', 'face', 'neck', 'back', 'hand'] as const
const PARTS = ['front', 'back', 'side', 'sleep', 'mini', 'chest', 'tail-front', 'tail-back', 'tail-side'] as const

/** Full rows of probe symbols: each pixel of a part is its own legend entry. */
function probeRows(name: string, w: number, h: number, legend: Record<string, string>, colors: Record<string, string>, place: (x: number, y: number) => [number, number]) {
  const rows: string[] = []
  for (let y = 0; y < h; y += 1) {
    let row = ''
    for (let x = 0; x < w; x += 1) {
      const ch = String.fromCodePoint(0x4e00 + Object.keys(legend).length)
      const [X, Y] = place(x, y)
      legend[ch] = `$${ch}`
      colors[ch] = `P|${name}|${X}|${Y}`
      row += ch
    }
    rows.push(row)
  }
  return rows
}

function probeCharacter(): Dressed {
  const legend: Record<string, string> = {}
  const colors: Record<string, string> = {}
  const head = (name: string) => ({ x: 2, y: 0, w: 12, h: 12, rows: probeRows(name, 12, 12, legend, colors, (x, y) => [2 + x, y]) })
  const free = (name: string) => ({ x: 0, y: 0, w: 16, h: 26, rows: probeRows(name, 16, 26, legend, colors, (x, y) => [x, y]) })
  const skin: CharacterSkin = {
    id: 'probe:probe', name: 'probe', group: '', pack: 'probe',
    coats: [{ id: 'c', name: '', colors }], legend, body: {},
    head: { front: head('front'), back: head('back'), side: head('side'), sleep: head('sleep') },
    mini: { x: 0, y: 0, w: 10, h: 7, rows: probeRows('mini', 10, 7, legend, colors, (x, y) => [x, y]) },
    tail: { front: free('tail-front'), back: free('tail-back'), side: free('tail-side') },
    chest: free('chest'),
  }
  return { skin, coat: skin.coats[0] }
}

function probeWear(anchor: string): AccessorySkin {
  const legend: Record<string, string> = {}
  const parts: AccessorySkin['parts'] = {}
  for (const view of ['front', 'back', 'side', 'mini'] as const) {
    const w = view === 'mini' ? 10 : 16, h = view === 'mini' ? 16 : 26
    const colors: Record<string, string> = {}
    const rows = probeRows(`W:${view}`, w, h, legend, colors, (x, y) => [x, y])
    for (const [ch, v] of Object.entries(colors)) legend[ch] = v
    parts[view] = { x: 0, y: 0, rows }
  }
  return { id: `probe-${anchor}`, name: '', pack: 'probe', anchor: anchor as AccessorySkin['anchor'], legend, parts }
}

const OWNER = { skin: '%oskin', hair: '%ohair', shirt: '%oshirt', shade: '%oshade', pants: '%opants' }

/** The trace of one picture: paint calls in order, cut into segments. */
function trace(look: A.Look, k: (typeof KEYS)[number], atlas: AtlasSet): Segment[] {
  const calls: [number, number, number, number, string][] = []
  const rec: A.Paint = (x, y, w, h, c) => { if (c) calls.push([x, y, w, h, c]) }
  withLabels(() => (k.pose === 'mini' ? A.drawIntern(rec, look, '%state') : A.drawCharacter(rec, look, k.pose as A.CharPose, k.facing, k.frame)))
  const W = k.pose === 'mini' ? A.INTERN_W : A.CHAR_W
  const H = k.pose === 'mini' ? A.INTERN_H : A.CHAR_H
  const out: Segment[] = []
  let body: (string | null)[] | null = null
  let part: { name: string; pts: [number, number, number, number][] } | null = null
  const flushBody = () => {
    if (!body) return
    const s: Sprite = { w: W, h: H, ox: 0, oy: 0, px: body }
    out.push({ body: layersOf(s, atlas) })
    body = null
  }
  const flushPart = () => {
    if (!part) return
    // fx = X + cx, or mirrored fx = cx − X; one of them fits every call.
    const [X0, Y0, fx0, fy0] = part.pts[0]
    const plain = part.pts.every(([X, , fx]) => fx - X === fx0 - X0)
    const mirror = part.pts.every(([X, , fx]) => fx + X === fx0 + X0)
    const dyOk = part.pts.every(([, Y, , fy]) => fy - Y === fy0 - Y0)
    if (!dyOk || (!plain && !mirror)) throw new Error(`${k.key}: ${part.name} is not laid by a shift`)
    const geo = { mirror: (plain ? 0 : 1) as 0 | 1, cx: plain ? fx0 - X0 : fx0 + X0, dy: fy0 - Y0 }
    out.push(part.name.startsWith('W:') ? { wear: part.name.slice(2), ...geo } : { part: part.name, ...geo })
    part = null
  }
  for (const [x, y, w, h, c] of calls) {
    if (c.startsWith('P|')) {
      const [, name, X, Y] = c.split('|')
      if (w !== 1 || h !== 1) throw new Error('a part pixel painted wider than one')
      if (part && part.name !== name) flushPart()
      flushBody()
      if (!part) part = { name, pts: [] }
      part.pts.push([Number(X), Number(Y), x, y])
    } else {
      flushPart()
      if (!body) body = new Array(W * H).fill(null)
      for (let yy = y; yy < y + h; yy += 1) for (let xx = x; xx < x + w; xx += 1) if (xx >= 0 && yy >= 0 && xx < W && yy < H) body[yy * W + xx] = c
    }
  }
  flushPart()
  flushBody()
  return out
}

/** Rigs: "char" (any character) and "person-<hairStyle>", each with no accessory and with one per anchor: per key, segments. */
export function rigs(atlas: AtlasSet): Record<string, Record<string, Segment[][]>> {
  const out: Record<string, Record<string, Segment[][]>> = {}
  const dressed = probeCharacter()
  const looks: [string, (wear?: AccessorySkin) => A.Look][] = [
    ['char', (wear) => ({ skin: '%skin', hair: '%hair', hairStyle: 0, shirt: '%shirt', shade: '%shade', pants: '%pants', shoe: '%shoe', accessory: wear?.id ?? 'none', wear, dressed, owner: OWNER })],
    ...[0, 1, 2, 3, 4].map((h) => [`person-${h}`, (wear?: AccessorySkin) => ({ skin: '%skin', hair: '%hair', hairStyle: h, shirt: '%shirt', shade: '%shade', pants: '%pants', shoe: '%shoe', accessory: wear?.id ?? 'none', wear })] as [string, (wear?: AccessorySkin) => A.Look]),
  ]
  for (const [id, look] of looks) {
    out[id] = {}
    for (const anchor of ['none', ...ANCHORS]) {
      const wear = anchor === 'none' ? undefined : probeWear(anchor)
      out[id][anchor] = KEYS.map((k) => trace(look(wear), k, atlas))
    }
  }
  return out
}

export const PART_NAMES = PARTS
