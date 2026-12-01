// A picture of the office as the mod lays it out (lib/scene.js), from the
// shipped sprites, without the app: for tuning the layout and for the PR.
//
//   bun tools/office-art/preview.ts out.png [width-in-art-px] [--wrap] [--scale n]
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import { layout, figures } from '../../defaults/mods/office/lib/scene.js'
import { people } from '../../defaults/mods/office/lib/model.js'
import { plan } from '../../defaults/mods/office/lib/seating.js'

const here = dirname(fileURLToPath(import.meta.url))
const SPRITES = join(here, '..', '..', 'defaults', 'mods', 'office', 'sprites')

type Px = { w: number; h: number; px: (string | null)[] }
const cache = new Map<string, Px>()
function load(name: string): Px {
  if (cache.has(name)) return cache.get(name)!
  const text = readFileSync(join(SPRITES, `${name}.svg`), 'utf8')
  const [, w, h] = /width="(\d+)" height="(\d+)"/.exec(text)!.map(Number)
  const px: (string | null)[] = new Array(w * h).fill(null)
  for (const m of text.matchAll(/<path fill="(#[0-9a-fA-F]+)" d="([^"]+)"\/>/g)) {
    for (const r of m[2].matchAll(/M(\d+) (\d+)h(\d+)/g)) {
      const [x, y, n] = [Number(r[1]), Number(r[2]), Number(r[3])]
      for (let i = 0; i < n; i += 1) px[y * w + x + i] = m[1]
    }
  }
  const out = { w, h, px }
  cache.set(name, out)
  return out
}

// A made-up office: three bots, two agents, one waiting, one asking, helpers.
const now = Date.now()
const T = (address: string, extra: Record<string, unknown> = {}) => ({ address, state: 'live', status: 'idle', program: { agent: true, name: 'Claude Code' }, labels: {}, ...extra })
const terminals = [
  T('t1', { labels: { bot: 'cto', kind: 'direct' }, status: 'working' }),
  T('t2', { labels: { bot: 'qa' }, status: 'blocked' }),
  T('t3', { labels: { bot: 'writer' }, status: 'idle' }),
  T('t4', { status: 'working' }),
  T('t5', { status: 'idle' }),
  T('t6', { parent: 't1', status: 'working', name: 'helper' }),
  T('t7', { parent: 't1', status: 'working', name: 'helper2' }),
]
const agents = [
  { address: 't4', pane: 'p4', space: 's1', space_name: 'quoterm', tab_name: 'feature', status: 'working', since: now - 300000 },
  { address: 't5', pane: 'p5', space: 's1', space_name: 'quoterm', tab_name: 'review', status: 'idle', since: now - 60000 },
]
const bots = [{ id: 'cto', name: '[CTO] Kolyamba' }, { id: 'qa', name: '[QA] Vera' }, { id: 'writer', name: 'Writer' }, { id: 'sleepy', name: 'Sleepy' }]
const items = [{ id: 'i1', status: 'needs-you', agent: { address: 't5' } }]
const everyone = people({ terminals, agents, activeSpace: 's1', bots, items, prefs: {} })
const seats = plan(everyone, new Map(), {})

const args = process.argv.slice(2)
const out = args[0] ?? 'office.png'
const width = Number(args[1] ?? 560)
const wrap = args.includes('--wrap')
const scale = args.includes('--scale') ? Number(args[args.indexOf('--scale') + 1]) : 3
const scene = layout(everyone, seats, { width, wrap })
const all = [...scene.nodes, ...figures(scene, everyone, { reading: new Set(['bot:cto']) })].sort((a, b) => a.z - b.z)

const W = scene.w * scale
const H = scene.h * scale
const rgb = new Uint8Array(W * H * 3)
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
function put(x: number, y: number, c: number[]) {
  for (let dy = 0; dy < scale; dy += 1) for (let dx = 0; dx < scale; dx += 1) {
    const X = x * scale + dx
    const Y = y * scale + dy
    if (X >= 0 && Y >= 0 && X < W && Y < H) rgb.set(c, (Y * W + X) * 3)
  }
}
for (const n of all) {
  if (n.sprite) {
    const s = load(n.sprite)
    for (let y = 0; y < s.h; y += 1) for (let x = 0; x < s.w; x += 1) {
      const c = s.px[y * s.w + x]
      if (c) put(n.x + x, n.y + y, hex(c))
    }
  } else if (n.avatar) {
    for (let y = 0; y < n.h; y += 1) for (let x = 0; x < n.w; x += 1) put(n.x + x, n.y + y, [120, 90, 200])
  } else if (n.text) {
    for (let x = 0; x < Math.min(n.w, String(n.text).length * 3); x += 1) put(n.x + x, n.y + 3, [40, 40, 50])
  }
}
const raw = new Uint8Array(H * (W * 3 + 1))
for (let y = 0; y < H; y += 1) raw.set(rgb.subarray(y * W * 3, (y + 1) * W * 3), y * (W * 3 + 1) + 1)
const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const chunk = (t: string, d: Uint8Array) => { const o = new Uint8Array(12 + d.length); const v = new DataView(o.buffer); v.setUint32(0, d.length); o.set(new TextEncoder().encode(t), 4); o.set(d, 8); v.setUint32(8 + d.length, crc(o.subarray(4, 8 + d.length))); return o }
const ih = new Uint8Array(13); const dv = new DataView(ih.buffer); dv.setUint32(0, W); dv.setUint32(4, H); ih[8] = 8; ih[9] = 2
const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]
writeFileSync(out, Buffer.concat(parts))
console.log(`${out}: ${scene.w}×${scene.h} art px, ${scene.bands} floor(s), ${everyone.length} people`)
