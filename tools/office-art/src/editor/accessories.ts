// Accessories are data, a layer over any body: a skin pack may list `accessories` (the shipped ones are
// office/skins/accessories.json, drawn by tools/make_accessories.py). Each has an anchor — what it
// follows when a pose moves the figure: the head, the face, the neck, the back, or a hand (a hand-held
// thing shows only while that hand is free) — and a picture per view: `front`, `back`, `side` (facing
// right) in the 16 × 26 figure, `mini` in the 10 × 16 trainee. A view left out is not drawn in it.
import { LOOK_COLORS, type LookColor } from './characters'
import { BASE_PALETTE, P, type PaletteKey } from './palette'

export const ANCHORS = ['head', 'face', 'neck', 'back', 'hand'] as const
export type Anchor = (typeof ANCHORS)[number]
export const WEAR_VIEWS = ['front', 'back', 'side', 'mini'] as const
export type WearView = (typeof WEAR_VIEWS)[number]
export type WearPart = { x: number; y: number; rows: string[] }
export type AccessorySkin = { id: string; name: string; pack: string; anchor: Anchor; legend: Record<string, string>; parts: Partial<Record<WearView, WearPart>> }

/** «No accessory»: stored as this id. */
export const NO_ACCESSORY = 'none'
const BOX: Record<WearView, { w: number; h: number; top: number }> = {
  front: { w: 16, h: 26, top: 1 },
  back: { w: 16, h: 26, top: 1 },
  side: { w: 16, h: 26, top: 1 },
  // The trainee does not walk: its row 0 stays.
  mini: { w: 10, h: 16, top: 0 }
}
const COLOR = /^#[0-9a-f]{6}$/i
export const ACCESSORY_ID = /^[a-z0-9][a-z0-9-]*$/
type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

function legendError(value: unknown): string | null {
  if (typeof value !== 'string') return 'ожидается строка'
  if (COLOR.test(value)) return null
  if (value.startsWith('@')) return value.slice(1) in BASE_PALETTE && value !== '@books' ? null : `${value}: нет такого цвета в палитре`
  if (value.startsWith('%')) return (LOOK_COLORS as readonly string[]).includes(value.slice(1)) ? null : `${value}: есть только ${LOOK_COLORS.map((c) => '%' + c).join(', ')}`
  return `${JSON.stringify(value)} — ожидается "#rrggbb", "@цветПалитры" или "%цветВнешности"`
}

function parsePart(raw: unknown, view: WearView, legend: Record<string, string>, at: (f: string, m: string) => void, field: string): WearPart | undefined {
  if (!isObj(raw)) return at(field, 'ожидается объект { "x", "y", "rows" }'), undefined
  const { x, y, rows } = raw
  if (!Array.isArray(rows) || !rows.length || rows.some((r) => typeof r !== 'string')) return at(`${field}.rows`, 'ожидается массив строк'), undefined
  const w = [...(rows[0] as string)].length
  if ((rows as string[]).some((r) => [...r].length !== w)) return at(`${field}.rows`, `все строки одной длины (${w})`), undefined
  const box = BOX[view]
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x + w > box.w || y + rows.length > box.h) {
    return at(field, `x, y — целые; часть должна помещаться в ${view === 'mini' ? 'стажёра' : 'фигуру'} ${box.w} × ${box.h}`), undefined
  }
  if (y < box.top) return at(`${field}.y`, 'не выше строки 1: строка 0 срезается, когда фигура идёт (подпрыгивает на пиксель)'), undefined
  for (const r of rows as string[]) for (const ch of r) if (ch !== '.' && ch !== ' ' && !(ch in legend)) return at(`${field}.rows`, `символ «${ch}» не описан в legend`), undefined
  return { x, y, rows: rows as string[] }
}

/** The `accessories` of one pack; every mistake is a line naming the file and the field. */
export function parseAccessories(raw: unknown, pack: string, file: string): { accessories: AccessorySkin[]; errors: string[] } {
  const errors: string[] = []
  const accessories: AccessorySkin[] = []
  if (raw === undefined) return { accessories, errors }
  const at = (field: string, message: string) => errors.push(`${file}: ${field}: ${message}`)
  if (!Array.isArray(raw)) return at('accessories', 'ожидается массив'), { accessories, errors }
  const seen = new Set<string>()
  raw.forEach((entry, i) => {
    const field = `accessories[${i}]`
    const before = errors.length
    if (!isObj(entry)) return at(field, 'ожидается объект')
    const id = typeof entry.id === 'string' && ACCESSORY_ID.test(entry.id) && entry.id !== NO_ACCESSORY ? entry.id : (at(`${field}.id`, 'латиница в нижнем регистре, цифры и «-» (не «none»)'), '')
    if (id && seen.has(id)) at(`${field}.id`, `«${id}» уже есть в этом пакете`)
    const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : (at(`${field}.name`, 'нужно название'), '')
    const anchor = (ANCHORS as readonly unknown[]).includes(entry.anchor) ? (entry.anchor as Anchor) : (at(`${field}.anchor`, `${JSON.stringify(entry.anchor)} — ожидается ${ANCHORS.join(', ')}`), 'head')
    const legend: Record<string, string> = {}
    if (!isObj(entry.legend)) at(`${field}.legend`, 'ожидается объект { "символ": "цвет" }')
    else
      for (const [ch, value] of Object.entries(entry.legend)) {
        const problem = [...ch].length !== 1 || ch === '.' || ch === ' ' ? 'ключ — один символ, кроме «.» и пробела' : legendError(value)
        if (problem) at(`${field}.legend.${ch}`, problem)
        else legend[ch] = value as string
      }
    const parts: AccessorySkin['parts'] = {}
    for (const view of WEAR_VIEWS) {
      if (entry[view] === undefined) continue
      const part = parsePart(entry[view], view, legend, at, `${field}.${view}`)
      if (part) parts[view] = part
    }
    if (!Object.keys(parts).length && errors.length === before) at(field, `нужна хотя бы одна картинка: ${WEAR_VIEWS.join(', ')}`)
    if (errors.length > before) return
    seen.add(id)
    accessories.push({ id, name, pack, anchor, legend, parts })
  })
  return { accessories, errors }
}

let known = new Map<string, AccessorySkin>()

/** The accessories every pack brought (the first one of an id wins); returns the clashes. */
export function setAccessories(list: readonly AccessorySkin[]): string[] {
  const next = new Map<string, AccessorySkin>()
  const errors: string[] = []
  for (const a of list) {
    const before = next.get(a.id)
    if (before) errors.push(`skins: аксессуар «${a.id}» из пакета «${a.pack}» уже есть в «${before.pack}»`)
    else next.set(a.id, a)
  }
  known = next
  return errors
}

/** Every accessory now, in pack order. */
export function accessoryList(): AccessorySkin[] {
  return [...known.values()]
}

/** An accessory by id; «none», an unknown id or nothing: none. */
export function accessoryOf(id: string | null | undefined): AccessorySkin | undefined {
  return id && id !== NO_ACCESSORY ? known.get(id) : undefined
}

/** Paints one view of an accessory; `owner` gives the colours of `%skin`, `%hair`… */
export function paintWear(p: (x: number, y: number, w: number, h: number, c: string) => void, wear: AccessorySkin, view: WearView, owner: Record<LookColor, string>): boolean {
  const part = wear.parts[view]
  if (!part) return false
  part.rows.forEach((row, ry) => {
    let rx = 0
    for (const ch of row) {
      const value = wear.legend[ch]
      const color = !value ? null : value.startsWith('@') ? ((P[value.slice(1) as PaletteKey] as string | undefined) ?? null) : value.startsWith('%') ? owner[value.slice(1) as LookColor] ?? null : value
      if (color) p(part.x + rx, part.y + ry, 1, 1, color)
      rx += 1
    }
  })
  return true
}
