// A pixel grid the plugin's `Paint` functions draw into, cropped to what they
// painted, and written as an SVG of rectangles (one per run of a colour in a
// row) or as a PNG contact sheet for looking at the art.
import { deflateSync } from 'node:zlib'

export type Paint = (x: number, y: number, w: number, h: number, color: string) => void

/** A picture: its pixels (`null` is clear) and where its (0, 0) was in what was painted. */
export type Sprite = { w: number; h: number; ox: number; oy: number; px: (string | null)[] }

const PAD = 48

/** Runs `draw` on a grid big enough for the plugin's headroom (negative y) and crops it. */
export function paint(draw: (p: Paint) => void, size = 160): Sprite {
  const W = size + PAD * 2
  const grid: (string | null)[] = new Array(W * W).fill(null)
  const p: Paint = (x, y, w, h, color) => {
    if (!color) return
    for (let yy = Math.round(y); yy < Math.round(y + h); yy += 1) {
      for (let xx = Math.round(x); xx < Math.round(x + w); xx += 1) {
        const gx = xx + PAD
        const gy = yy + PAD
        if (gx < 0 || gy < 0 || gx >= W || gy >= W) continue
        grid[gy * W + gx] = color
      }
    }
  }
  draw(p)
  let x0 = W, y0 = W, x1 = -1, y1 = -1
  for (let y = 0; y < W; y += 1) for (let x = 0; x < W; x += 1) {
    if (grid[y * W + x] == null) continue
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y)
  }
  if (x1 < 0) return { w: 1, h: 1, ox: 0, oy: 0, px: [null] }
  const w = x1 - x0 + 1
  const h = y1 - y0 + 1
  const px: (string | null)[] = []
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) px.push(grid[y * W + x])
  return { w, h, ox: x0 - PAD, oy: y0 - PAD, px }
}

/** A fixed box (a figure is always 16 × 26, feet on the bottom row), not cropped. */
export function paintBox(draw: (p: Paint) => void, w: number, h: number): Sprite {
  const px: (string | null)[] = new Array(w * h).fill(null)
  draw((x, y, ww, hh, color) => {
    if (!color) return
    for (let yy = Math.round(y); yy < Math.round(y + hh); yy += 1) for (let xx = Math.round(x); xx < Math.round(x + ww); xx += 1) {
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) px[yy * w + xx] = color
    }
  })
  return { w, h, ox: 0, oy: 0, px }
}

/** The sprite as an SVG: one path per colour, a rectangle per run of it in a row, crisp edges. */
export function svg(s: Sprite): string {
  const runs = new Map<string, string[]>()
  for (let y = 0; y < s.h; y += 1) {
    let x = 0
    while (x < s.w) {
      const c = s.px[y * s.w + x]
      let e = x + 1
      while (e < s.w && s.px[y * s.w + e] === c) e += 1
      if (c) {
        if (!runs.has(c)) runs.set(c, [])
        runs.get(c)!.push(`M${x} ${y}h${e - x}v1h${x - e}z`)
      }
      x = e
    }
  }
  const paths = [...runs].map(([c, d]) => `<path fill="${c}" d="${d.join('')}"/>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s.w}" height="${s.h}" viewBox="0 0 ${s.w} ${s.h}" shape-rendering="crispEdges">${paths.join('')}</svg>\n`
}

const CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc(buf: Uint8Array): number {
  let c = 0xffffffff
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const v = new DataView(out.buffer)
  v.setUint32(0, data.length)
  out.set(new TextEncoder().encode(type), 4)
  out.set(data, 8)
  v.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)))
  return out
}

/** Sprites side by side on a background, scaled up: a picture for people to look at. */
export function sheet(items: Sprite[], scale = 4, bg = '#2b2f3a', perRow = 12): Uint8Array {
  const cell = Math.max(...items.map((s) => Math.max(s.w, s.h))) + 4
  const cols = Math.min(perRow, items.length)
  const rows = Math.ceil(items.length / perRow)
  const W = cols * cell * scale
  const H = rows * cell * scale
  const rgb = new Uint8Array(W * H * 3)
  const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
  const b = hex(bg)
  for (let i = 0; i < W * H; i += 1) rgb.set(b, i * 3)
  items.forEach((s, i) => {
    const cx = (i % perRow) * cell + 2
    const cy = Math.floor(i / perRow) * cell + 2 + (cell - 4 - s.h)
    for (let y = 0; y < s.h; y += 1) for (let x = 0; x < s.w; x += 1) {
      const c = s.px[y * s.w + x]
      if (!c || c.length < 7) continue
      const v = hex(c)
      for (let dy = 0; dy < scale; dy += 1) for (let dx = 0; dx < scale; dx += 1) rgb.set(v, (((cy + y) * scale + dy) * W + (cx + x) * scale + dx) * 3)
    }
  })
  const raw = new Uint8Array(H * (W * 3 + 1))
  for (let y = 0; y < H; y += 1) raw.set(rgb.subarray(y * W * 3, (y + 1) * W * 3), y * (W * 3 + 1) + 1)
  const ihdr = new Uint8Array(13)
  const v = new DataView(ihdr.buffer)
  v.setUint32(0, W); v.setUint32(4, H); ihdr[8] = 8; ihdr[9] = 2
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

/** Sprites in rows as wide as `width` (art px), each at its own size, bottoms aligned per row: furniture of any size on one sheet. */
export function flowSheet(items: Sprite[], scale = 3, bg = '#2b2f3a', width = 640): Uint8Array {
  const gap = 3
  const spots: { s: Sprite; x: number; y: number }[] = []
  let x = gap, y = gap, row: { s: Sprite; x: number }[] = [], rowH = 0, W = 0
  const flush = () => {
    for (const r of row) spots.push({ s: r.s, x: r.x, y: y + rowH - r.s.h })
    y += rowH + gap
    row = []
    rowH = 0
    x = gap
  }
  for (const s of items) {
    if (x + s.w > width && row.length) flush()
    row.push({ s, x })
    rowH = Math.max(rowH, s.h)
    x += s.w + gap
    W = Math.max(W, x)
  }
  flush()
  const PW = W * scale
  const PH = y * scale
  const rgb = new Uint8Array(PW * PH * 3)
  const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
  const b = hex(bg)
  for (let i = 0; i < PW * PH; i += 1) rgb.set(b, i * 3)
  for (const { s, x: sx, y: sy } of spots) for (let yy = 0; yy < s.h; yy += 1) for (let xx = 0; xx < s.w; xx += 1) {
    const c = s.px[yy * s.w + xx]
    if (!c || c.length < 7) continue
    const v = hex(c)
    for (let dy = 0; dy < scale; dy += 1) for (let dx = 0; dx < scale; dx += 1) rgb.set(v, (((sy + yy) * scale + dy) * PW + (sx + xx) * scale + dx) * 3)
  }
  return png(rgb, PW, PH)
}

/** An RGB picture as a PNG file. */
export function png(rgb: Uint8Array, W: number, H: number): Uint8Array {
  const raw = new Uint8Array(H * (W * 3 + 1))
  for (let y = 0; y < H; y += 1) raw.set(rgb.subarray(y * W * 3, (y + 1) * W * 3), y * (W * 3 + 1) + 1)
  const ihdr = new Uint8Array(13)
  const v = new DataView(ihdr.buffer)
  v.setUint32(0, W); v.setUint32(4, H); ihdr[8] = 8; ihdr[9] = 2
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
