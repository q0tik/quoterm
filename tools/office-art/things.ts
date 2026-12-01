// Every piece of furniture Pixel Office draws, in labels (labels.ts): each type of its catalog in
// every size its offices use, every facing, built-in variant and state the plugin paints (a screen
// on, a lamp lit, an appliance at work, the frames of what moves, a window by night), and the
// pictures of the variants that skin packs draw themselves. Colours are labels, so a theme, a
// pack's palette or the night are parameters (art/palette.js).
import * as A from './src/editor/art'
import { FURNITURE, type FurnitureType } from './src/engine/catalog'
import { builtinVariants, drawSprite, parsePack, type SkinVariant } from './src/editor/skins'
import { paint, type Sprite } from './grid'
import type { Pics } from './extras'
import { withLabels } from './labels'

/** Which state flags a type looks at, in key order (see `stateKey`). */
export type Flag = 's' | 'k' | 'l' | 'a' | 'o' | 'g' | 'n' | 'i'

export const LIT = new Set(['floor-lamp', 'wall-lamp', 'desk-lamp', 'candles', 'garland', 'neon-sign', 'night-light', 'ceo-desk', 'server-rack', 'aquarium', 'device-stand'])
const APPLIANCE = new Set(['microwave', 'coffee-machine', 'fridge'])

export function flagsOf(type: string): Flag[] {
  if (type === 'desk') return ['s', 'k']
  if (type === 'chair') return ['o']
  if (type === 'window') return ['n', 'i', 'g']
  if (APPLIANCE.has(type)) return ['a', 'g']
  if (LIT.has(type)) return ['l', 'g']
  return []
}

/** The states a type is drawn in: flags on (a letter each; `n` carries the window's seed). */
export const SEEDS = 4
function statesOf(type: string): string[] {
  switch (type) {
    case 'desk':
      return ['', 's', 'k', 'sk']
    case 'chair':
      return ['', 'o']
    case 'window':
      return ['', 'i', ...Array.from({ length: SEEDS }, (_v, s) => [`n${s}`, `n${s}g`]).flat()]
    default:
      if (APPLIANCE.has(type)) return ['', 'a', 'ag']
      if (LIT.has(type)) return ['', 'l', 'lg']
      return ['']
  }
}

function stateOf(key: string): A.FurnitureState {
  const night = /n(\d+)/.exec(key)
  return {
    screenOn: key.includes('s'),
    papers: key.includes('k') ? 1 : 0,
    lit: key.includes('l'),
    active: key.includes('a'),
    occupied: key.includes('o'),
    glowOnly: key.includes('g'),
    night: !!night,
    seed: night ? Number(night[1]) : 0,
    inside: key.includes('i'),
    // A window into the next room shows that room's floor: the mod gives "%beyond" its colour.
    beyond: '%beyond'
  }
}

/** Sizes a type comes in: its own, and every size the plugin's offices give it. */
export function sizesOf(type: FurnitureType, maps: unknown[]): [number, number][] {
  const spec = FURNITURE[type]
  const seen = new Map<string, [number, number]>([[`${spec.w}x${spec.h}`, [spec.w, spec.h]]])
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk)
    if (!v || typeof v !== 'object') return
    const o = v as Record<string, unknown>
    if (o.type === type) {
      const w = typeof o.w === 'number' ? o.w : spec.w
      const h = typeof o.h === 'number' ? o.h : spec.h
      seen.set(`${w}x${h}`, [w, h])
    }
    Object.values(o).forEach(walk)
  }
  maps.forEach(walk)
  return [...seen.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1])
}

/** The ambient frames a picture loops through: its period (at most `cap`), found by drawing them; with none (LEDs by a hash), `fallback`. */
function period(draw: (frame: number) => string, cap: number, fallback: number, look = 360): number {
  const pics = Array.from({ length: look }, (_v, f) => draw(f))
  for (let p = 1; p <= cap; p += 1) if (pics.every((s, f) => f + p >= look || s === pics[f + p])) return p
  return fallback
}

/**
 * Pictures land in `pics` as `thing/<type>|<w>x<h>|<facing>|<variant>|<state>/<frame>` (a pack's own
 * sprite as variant `pack:<id>`), and a desk's paper stack past its first sheet as
 * `papers/<w>|<facing>|<variant>|<screen 0/1>|<sheets>` (over the desk in state `k`).
 */
export type ThingData = {
  types: Record<string, { w: number; h: number; mount: string; flags: Flag[]; facings: string[]; sizes: [number, number][]; variants: { id: string; name: string }[]; frames: Record<string, number> }>
  /** Pack variants (office-plus, lights): their own picture (`base` variant or sprite) and palette. */
  packs: Record<string, PackVariant>
}

export type PackVariant = { pack: string; target: string; name: string; base: string; palette: Record<string, string>; sprite: SkinVariant['sprite'] | null; light: unknown }
const packOf = (v: SkinVariant): PackVariant => ({ pack: v.pack, target: v.target, name: v.name, base: v.base ?? '', palette: { ...(v.palette ?? {}) }, sprite: v.sprite ?? null, light: (v as { light?: unknown }).light ?? null })

export function drawThing(type: FurnitureType, w: number, h: number, facing: string, variant: string, state: A.FurnitureState, sprite?: SkinVariant['sprite']): Sprite {
  return withLabels(() =>
    paint((p) => {
      if (sprite) return drawSprite(p, sprite, Math.floor((w * A.T - sprite.w) / 2), h * A.T, !!state.glowOnly)
      if (type === 'chair') return A.drawDeskChair(p, facing === 'up' ? 'up' : 'down', !!state.occupied)
      const item = { type, w, h, facing, variant } as never
      if (FURNITURE[type].mount === 'wall') return A.drawWallItem(p, item, state)
      A.drawFurniture(p, item, state)
    }, Math.max(w, h) * A.T + 64)
  )
}

export function things(maps: unknown[], packFiles: unknown[], pics: Pics): ThingData {
  const data: ThingData = { types: {}, packs: {} }
  const builtin = builtinVariants()
  const packVariants: SkinVariant[] = []
  for (const raw of packFiles) {
    const { pack, errors } = parsePack(raw, 'pack')
    if (!pack) throw new Error(errors.join('\n'))
    packVariants.push(...pack.variants)
  }
  for (const type of Object.keys(FURNITURE) as FurnitureType[]) {
    const spec = FURNITURE[type]
    const facings = [...((spec as { facings?: readonly string[] }).facings ?? ['down'])]
    const sizes = sizesOf(type, maps)
    const own = builtin.filter((v) => v.target === type).map((v) => v.base ?? '')
    const variants = [...new Set(['', ...own])]
    const packs = packVariants.filter((v) => v.target === type)
    for (const v of packs) {
      data.packs[v.id] = packOf(v)
      if (v.base && !variants.includes(v.base)) variants.push(v.base)
    }
    const flags = flagsOf(type)
    const frames: Record<string, number> = {}
    data.types[type] = {
      w: spec.w,
      h: spec.h,
      mount: spec.mount,
      flags,
      facings,
      sizes,
      variants: builtin.filter((v) => v.target === type).map((v) => ({ id: v.base ?? '', name: v.name })),
      frames
    }
    const animated = A.ANIMATED.has(type)
    const draw = (w: number, h: number, facing: string, variant: string, st: string, f: number, sprite?: SkinVariant['sprite']) =>
      drawThing(type, w, h, facing, variant, { ...stateOf(st), frame: f }, sprite)
    for (const [w, h] of sizes) for (const facing of facings) {
      const pictures: [string, SkinVariant['sprite'] | undefined][] = [...variants.map((v) => [v, undefined] as [string, undefined]), ...packs.filter((v) => v.sprite).map((v) => [`pack:${v.id}`, v.sprite] as [string, SkinVariant['sprite']])]
      for (const [variant, sprite] of pictures) for (const st of statesOf(type)) {
        const n = animated ? period((f) => draw(w, h, facing, variant, st, f, sprite).px.join(','), 140, 24) : 1
        const key = `${type}|${w}x${h}|${facing}|${variant}|${st}`
        for (let f = 0; f < n; f += 1) pics.add(`thing/${key}/${f}`, draw(w, h, facing, variant, st, f, sprite))
        frames[`${w}x${h}|${variant}|${st}`] = n
      }
      // The stack grows sheet by sheet while the bot works long (12 at most): only the sheets over the desk.
      if (type === 'desk') for (const variant of variants) for (const on of [0, 1]) {
        const one = draw(w, h, facing, variant, on ? 'sk' : 'k', 0)
        for (let n = 2; n <= 12; n += 1) {
          const full = drawThing(type, w, h, facing, variant, { ...stateOf(on ? 'sk' : 'k'), papers: n })
          pics.add(`papers/${w}|${facing}|${variant}|${on}|${n}`, diff(one, full))
        }
      }
    }
  }
  // Floors and walls of the packs: a palette over a built-in tile, or a 16 × 16 sprite (art/things.js floor, wall).
  for (const v of packVariants) if (v.target === 'floor' || v.target === 'wall') data.packs[v.id] = packOf(v)
  return data
}

/** The pixels `full` adds over `base` (same box or wider), checked to give `full` back exactly. */
export function diff(base: Sprite, full: Sprite): Sprite {
  const px: (string | null)[] = new Array(full.w * full.h).fill(null)
  const at = (s: Sprite, x: number, y: number) => {
    const bx = x + full.ox - s.ox
    const by = y + full.oy - s.oy
    return bx < 0 || by < 0 || bx >= s.w || by >= s.h ? null : s.px[by * s.w + bx]
  }
  for (let y = 0; y < full.h; y += 1) for (let x = 0; x < full.w; x += 1) {
    const f = full.px[y * full.w + x]
    const b = at(base, x, y)
    if (b && !f) throw new Error('a sheet clears a pixel: an overlay cannot draw that')
    if (f !== b) px[y * full.w + x] = f
  }
  return { ...full, px }
}
