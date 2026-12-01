// Pixel Office paints with colours from its palette `P`, the look and the coat. Here every one of
// those colours is a label instead ("@deskTop", "%skin", "$fur"; a fixed colour stays "#rrggbb"),
// so one painting says which colour each pixel takes from what. The mod then gives each label its
// colour while it runs: the theme, a decor variant, a coat or a person's look are parameters, not
// copies of the pictures. `resolve` is the same rule the mod's art/palette.js follows.
import { BASE_PALETTE, P } from './src/editor/palette'

export type Label = string

const BASE = BASE_PALETTE as unknown as Record<string, string | readonly string[]>
const LIVE = P as unknown as Record<string, string | readonly string[]>

/** The palette as labels: "@key", and "@key.i" for a list (the book spines). */
export const PALETTE_LABELS: Record<string, string | string[]> = Object.fromEntries(
  Object.entries(BASE).map(([k, v]) => [k, typeof v === 'string' ? `@${k}` : v.map((_c, i) => `@${k}.${i}`)])
)

/** Runs `draw` with `P` holding labels (or, with `values`, those colours), then puts `P` back. */
export function withLabels<T>(draw: () => T, values: Record<string, string | readonly string[]> = PALETTE_LABELS): T {
  const saved = { ...LIVE }
  Object.assign(LIVE, values)
  try {
    return draw()
  } finally {
    for (const k of Object.keys(LIVE)) delete LIVE[k]
    Object.assign(LIVE, saved)
  }
}

/** What a label needs at run time: the palette, the look's colours, the coat. */
export type Colors = { palette: Record<string, string | readonly string[]>; look?: Record<string, string>; coat?: Record<string, string> }

/** The colour of a label, or null (the pixel stays clear, as the plugin skips a missing colour). */
export function resolve(label: Label, c: Colors): string | null {
  const head = label[0]
  if (head === '#') return label
  const name = label.slice(1)
  if (head === '@') {
    const dot = name.indexOf('.')
    if (dot < 0) {
      const v = c.palette[name]
      return typeof v === 'string' ? v : null
    }
    const list = c.palette[name.slice(0, dot)]
    return Array.isArray(list) ? (list[Number(name.slice(dot + 1))] ?? null) : null
  }
  if (head === '%') return c.look?.[name] ?? null
  if (head === '$') return c.coat?.[name] ?? null
  throw new Error(`unknown label ${label}`)
}
