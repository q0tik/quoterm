// Masks (one label's pixels of a picture) packed into atlases: an SVG of one path, drawn by the mod
// with `svg(atlas).text_color(colour)` and cut to the mask's cell. A mask is kept once however many
// pictures use it; the atlas is rasterized once per size and serves every colour.
import type { Label } from './labels'
import type { Sprite } from './grid'

export type Mask = { w: number; h: number; bits: Uint8Array }

/** A layer of a picture: a mask at (x, y) of the picture in one label's colour. */
export type Layer = { mask: number; x: number; y: number; label: Label }

/** Where a mask landed: atlas index, cell corner. */
export type Placed = { atlas: number; sx: number; sy: number; w: number; h: number }

const keyOf = (m: Mask) => `${m.w}x${m.h}:${Buffer.from(m.bits).toString('base64')}`

/**
 * Splits a labelled picture into layers, one per label, each cropped to its pixels. Layers come in
 * the order their labels first appear, top to bottom; they never overlap, so any order draws the same.
 */
export function layersOf(s: Sprite, atlas: AtlasSet, dx = 0, dy = 0): Layer[] {
  const boxes = new Map<Label, { x0: number; y0: number; x1: number; y1: number }>()
  for (let y = 0; y < s.h; y += 1) for (let x = 0; x < s.w; x += 1) {
    const l = s.px[y * s.w + x]
    if (!l) continue
    const b = boxes.get(l)
    if (!b) boxes.set(l, { x0: x, y0: y, x1: x, y1: y })
    else {
      b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y)
    }
  }
  const out: Layer[] = []
  for (const [label, b] of boxes) {
    const w = b.x1 - b.x0 + 1
    const h = b.y1 - b.y0 + 1
    const bits = new Uint8Array(w * h)
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (s.px[(b.y0 + y) * s.w + b.x0 + x] === label) bits[y * w + x] = 1
    out.push({ mask: atlas.add({ w, h, bits }), x: b.x0 + s.ox + dx, y: b.y0 + s.oy + dy, label })
  }
  return out
}

/** A group of atlases (one per family: figures, a species, furniture), each at most `size` wide and tall. */
export class AtlasSet {
  masks: Mask[] = []
  private index = new Map<string, number>()
  placed: Placed[] = []
  sizes: [number, number][] = []
  constructor(readonly name: string, readonly size = 256) {}

  add(m: Mask): number {
    const k = keyOf(m)
    const have = this.index.get(k)
    if (have !== undefined) return have
    this.masks.push(m)
    this.index.set(k, this.masks.length - 1)
    return this.masks.length - 1
  }

  /** Shelf packing, tallest first (ties by width, then by first use), a pixel apart so cells never bleed. */
  pack(): void {
    const order = this.masks.map((m, i) => ({ m, i })).sort((a, b) => b.m.h - a.m.h || b.m.w - a.m.w || a.i - b.i)
    this.placed = new Array(this.masks.length)
    this.sizes = []
    let atlas = -1
    let x = 0, y = 0, shelf = 0, wide = 0
    const close = () => { if (atlas >= 0) this.sizes[atlas] = [wide, y + shelf] }
    const open = () => { close(); atlas += 1; x = 0; y = 0; shelf = 0; wide = 0 }
    open()
    // A mask bigger than an atlas (a large rug) gets an atlas of its own, after the others.
    const big = order.filter(({ m }) => m.w > this.size || m.h > this.size)
    for (const { m, i } of order) {
      if (m.w > this.size || m.h > this.size) continue
      if (x + m.w > this.size) { y += shelf + 1; x = 0; shelf = 0 }
      if (y + m.h > this.size) open()
      this.placed[i] = { atlas, sx: x, sy: y, w: m.w, h: m.h }
      x += m.w + 1
      shelf = Math.max(shelf, m.h)
      wide = Math.max(wide, x - 1)
    }
    for (const { m, i } of big) {
      open()
      this.placed[i] = { atlas, sx: 0, sy: 0, w: m.w, h: m.h }
    }
    close()
    // Each atlas as tall and wide as what landed in it.
    this.sizes = this.sizes.map(() => [0, 0])
    this.placed.forEach((p) => {
      const s = this.sizes[p.atlas]
      s[0] = Math.max(s[0], p.sx + p.w)
      s[1] = Math.max(s[1], p.sy + p.h)
    })
  }

  file(i: number): string {
    return this.sizes.length === 1 ? `${this.name}.svg` : `${this.name}-${i}.svg`
  }

  /** Each atlas as an SVG: one path of rectangles (runs of a row, merged down while they repeat). */
  svgs(): Map<string, string> {
    const out = new Map<string, string>()
    this.sizes.forEach(([W, H], a) => {
      const grid = new Uint8Array(W * H)
      this.masks.forEach((m, i) => {
        const p = this.placed[i]
        if (p.atlas !== a) return
        for (let y = 0; y < m.h; y += 1) for (let x = 0; x < m.w; x += 1) if (m.bits[y * m.w + x]) grid[(p.sy + y) * W + p.sx + x] = 1
      })
      out.set(this.file(a), maskSvg(grid, W, H))
    })
    return out
  }
}

/** Rectangles covering a bitmap: a row's run grows down while the rows below have the same run. */
export function rects(grid: Uint8Array, W: number, H: number): [number, number, number, number][] {
  const used = new Uint8Array(W * H)
  const out: [number, number, number, number][] = []
  for (let y = 0; y < H; y += 1) {
    let x = 0
    while (x < W) {
      if (!grid[y * W + x] || used[y * W + x]) { x += 1; continue }
      let e = x
      while (e < W && grid[y * W + e] && !used[y * W + e]) e += 1
      let h = 1
      const runAt = (yy: number) => {
        for (let k = x; k < e; k += 1) if (!grid[yy * W + k] || used[yy * W + k]) return false
        // The run must end where this one ends, or the next row's run would be cut.
        if (x > 0 && grid[yy * W + x - 1] && !used[yy * W + x - 1]) return false
        if (e < W && grid[yy * W + e] && !used[yy * W + e]) return false
        return true
      }
      while (y + h < H && runAt(y + h)) h += 1
      for (let yy = y; yy < y + h; yy += 1) for (let k = x; k < e; k += 1) used[yy * W + k] = 1
      out.push([x, y, e - x, h])
      x = e
    }
  }
  return out
}

/** One path, relative moves between rectangles: the shortest plain SVG GPUI's resvg reads. */
export function maskSvg(grid: Uint8Array, W: number, H: number): string {
  let d = ''
  let cx = 0, cy = 0
  for (const [x, y, w, h] of rects(grid, W, H)) {
    d += `m${x - cx} ${y - cy}h${w}v${h}h${-w}z`
    cx = x; cy = y
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges"><path d="M0 0${d}"/></svg>\n`
}
