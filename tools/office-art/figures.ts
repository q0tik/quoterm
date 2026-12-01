// Every figure Pixel Office draws, as layers: 5 hair styles of a person and every character of
// the skin packs (the shapes), in every pose, facing and frame the plugin has, with the
// accessory as its own layer over any of them. Colours stay labels (labels.ts): the skin, hair,
// outfit and pants of a look, the coat of a character, the palette.
import * as A from './src/editor/art'
import { accessoryList, parseAccessories, setAccessories, type AccessorySkin } from './src/editor/accessories'
import { HAIR_STYLES } from './src/editor/appearance'
import { parseCharacters, type CharacterSkin, type Dressed, type OwnerColors } from './src/editor/characters'
import { paintBox, type Sprite } from './grid'
import { layersOf, type AtlasSet, type Layer } from './atlas'
import { withLabels } from './labels'
import accessoriesPack from './src/skins/accessories.json'

export const PACKS = ['robots', 'furries', 'costumes', 'creatures', 'fantasy', 'professions'] as const

export async function loadCharacters(): Promise<CharacterSkin[]> {
  const out: CharacterSkin[] = []
  for (const pack of PACKS) {
    const raw = (await import(`./src/skins/${pack}.json`)).default
    const { characters, errors } = parseCharacters(raw.characters, pack, `${pack}.json`)
    if (errors.length) throw new Error(errors.join('\n'))
    out.push(...characters)
  }
  return out
}

export function loadAccessories(): AccessorySkin[] {
  const { accessories, errors } = parseAccessories(accessoriesPack.accessories, 'accessories', 'accessories.json')
  if (errors.length) throw new Error(errors.join('\n'))
  setAccessories(accessories)
  return accessoryList()
}

/** Every picture of a figure: `<pose>[.<facing>][.<frame>]`, as the mod asks for it (art/looks.js). */
export const KEYS: { key: string; pose: A.CharPose | 'mini'; facing: A.Facing; frame: number }[] = []
{
  const add = (pose: A.CharPose | 'mini', facing: A.Facing | null, frames: number) => {
    for (let f = 0; f < frames; f += 1) {
      const key = [pose, ...(facing ? [facing] : []), ...(frames > 1 ? [String(f)] : [])].join('.')
      KEYS.push({ key, pose, facing: facing ?? 'down', frame: f })
    }
  }
  for (const facing of ['down', 'up', 'left', 'right'] as const) add('walk', facing, 4)
  for (const facing of ['down', 'up', 'left', 'right'] as const) add('stand', facing, 1)
  for (const facing of ['down', 'up', 'left', 'right'] as const) add('wait', facing, 1)
  for (const facing of ['down', 'up'] as const) add('type', facing, 2)
  add('sofa', null, 1)
  for (const pose of ['read', 'phone', 'rock', 'feet', 'ball'] as const) add(pose, null, 4)
  for (const facing of ['left', 'right'] as const) add('water', facing, 4)
  add('mini', null, 1)
}

/** The look colours a figure's labels name ("%skin"…, and "%state": a trainee's laptop light). */
const OWNER: OwnerColors = { skin: '%skin', hair: '%hair', shirt: '%shirt', shade: '%shade', pants: '%pants' }

/** A shape: a person with a hair style, or a character (in label colours). */
export type Shape = { id: string; look: (wear?: AccessorySkin) => A.Look }

export function shapes(characters: CharacterSkin[]): Shape[] {
  const out: Shape[] = HAIR_STYLES.map((_n, hairStyle) => ({
    id: `person-${hairStyle}`,
    look: (wear) => ({ ...OWNER, hairStyle, accessory: wear?.id ?? 'none', wear })
  }))
  for (const skin of characters) {
    // Every colour name any coat of it has, as a label.
    const names = [...new Set(skin.coats.flatMap((c) => Object.keys(c.colors)))].sort()
    const dressed: Dressed = { skin, coat: { id: 'labels', name: '', colors: Object.fromEntries(names.map((n) => [n, `$${n}`])) } }
    // As lookOf (src/editor/art.ts) dresses a person in a character, colours as labels.
    // In labels "$fur", "%skin", "@shoe" and "#rrggbb" are already what lookOf would give.
    const body = (part: keyof CharacterSkin['body'], fallback: string) => skin.body[part] || fallback
    out.push({
      id: skin.id,
      look: (wear) => ({
        ...OWNER,
        skin: body('hands', OWNER.skin),
        shirt: body('shirt', OWNER.shirt),
        shade: body('shade', OWNER.shade),
        pants: body('pants', OWNER.pants),
        ...(skin.body.shoes ? { shoe: body('shoes', '@shoe') } : {}),
        hairStyle: 0,
        accessory: wear?.id ?? 'none',
        wear,
        dressed,
        owner: OWNER
      })
    })
  }
  return out
}

/** One picture of a look, in labels: 16 × 26 (a trainee 10 × 16). */
export function render(look: A.Look, k: (typeof KEYS)[number]): Sprite {
  return withLabels(() =>
    k.pose === 'mini'
      ? paintBox((p) => A.drawIntern(p, look, '%state'), A.INTERN_W, A.INTERN_H)
      : paintBox((p) => A.drawCharacter(p, look, k.pose as A.CharPose, k.facing, k.frame), A.CHAR_W, A.CHAR_H)
  )
}

/** Puts `top` over `base`: what the mod does drawing a look's layers, then its accessory's. */
export function over(base: Sprite, top: Map<number, string>): Sprite {
  const px = base.px.slice()
  for (const [i, l] of top) px[i] = l
  return { ...base, px }
}

export type FigureData = {
  /** Per shape: key → index into `frames` (pictures that come out the same are kept once). */
  shapes: Record<string, { keys: Record<string, number>; frames: Layer[][] }>
  /** Per accessory: key → its layers over any shape. */
  wear: Record<string, Record<string, Layer[]>>
  /** The few (shape, accessory, key) where the accessory's layers alone are not exact: whole pictures. */
  exact: Record<string, Layer[]>
  /**
   * Typing without redrawing the picture: per shape and facing, the picture with what moves between
   * frames 0 and 1 taken out (`base`), and the moving pixels of each colour per frame (`parts`:
   * label, then [x, y, w, h] runs of frame 0 and of frame 1). null when a pixel changes between two
   * colours that both stay (nothing to take out).
   */
  hands: Record<string, Record<'down' | 'up', { base: Layer[]; parts: { label: string; steps: [number[][], number[][]] }[]; changed: number[]; clash: string[] } | null>>
}

/** Pixels in runs along a row: [x, y, w, 1]. */
function runs(cells: number[], w: number): number[][] {
  const out: number[][] = []
  for (const i of [...cells].sort((a, b) => a - b)) {
    const x = i % w, y = Math.floor(i / w)
    const last = out[out.length - 1]
    if (last && last[1] === y && last[0] + last[2] === x) last[2] += 1
    else out.push([x, y, 1, 1])
  }
  return out
}

/** What moves between two pictures, as `hands` says. */
function handsOf(f0: Sprite, f1: Sprite, atlas: AtlasSet): FigureData['hands'][string]['down'] {
  const changed = f0.px.map((l, i) => (l !== f1.px[i] ? i : -1)).filter((i) => i >= 0)
  if (!changed.length) return { base: layersOf(f0, atlas), parts: [], changed, clash: [] }
  // The moving colours: those there in both frames at changed pixels (the hands, an arm). One alone
  // when it explains every change (the hands over the shirt), else all of them.
  const in0 = new Set(changed.map((i) => f0.px[i]).filter(Boolean))
  const both = [...new Set(changed.map((i) => f1.px[i]).filter((l) => l && in0.has(l)))].sort() as string[]
  const baseFor = (moving: string[]) => {
    const px = f0.px.slice()
    for (const i of changed) {
      // What isn't moving here must be the same in both frames (clear counts): the base shows it.
      const stays = [f0.px[i], f1.px[i]].filter((l) => !l || !moving.includes(l))
      if (stays.length === 2 && stays[0] !== stays[1]) return null
      px[i] = stays[0] ?? null
    }
    return px
  }
  let moving = both
  for (const one of both) if (baseFor([one])) { moving = [one]; break }
  const px = baseFor(moving)
  if (!px) return null
  const base = { ...f0, px }
  return {
    base: layersOf(base, atlas),
    parts: moving.map((label) => ({ label, steps: [runs(changed.filter((i) => f0.px[i] === label), f0.w), runs(changed.filter((i) => f1.px[i] === label), f0.w)] as [number[][], number[][]] })),
    changed,
    clash: [],
  }
}

/**
 * Lays out every figure. The accessory layer of a picture is the union, over every shape, of the
 * pixels the accessory changes; then every (shape, accessory, picture) is checked pixel by pixel
 * against the plugin drawing it whole, and those that differ keep a whole picture in `exact`.
 */
export function figures(characters: CharacterSkin[], wears: AccessorySkin[], atlas: AtlasSet): FigureData {
  const all = shapes(characters)
  const data: FigureData = { shapes: {}, wear: {}, exact: {}, hands: {} }
  const plain = new Map<string, Sprite>()
  for (const s of all) {
    const frames: Layer[][] = []
    const seen = new Map<string, number>()
    const keys: Record<string, number> = {}
    for (const k of KEYS) {
      const pic = render(s.look(), k)
      plain.set(`${s.id}|${k.key}`, pic)
      const sig = pic.px.join(',')
      let i = seen.get(sig)
      if (i === undefined) {
        i = frames.length
        frames.push(layersOf(pic, atlas))
        seen.set(sig, i)
      }
      keys[k.key] = i
    }
    data.shapes[s.id] = { keys, frames }
    const at = (k: string) => plain.get(`${s.id}|${k}`)!
    data.hands[s.id] = { down: handsOf(at('type.down.0'), at('type.down.1'), atlas), up: handsOf(at('type.up.0'), at('type.up.1'), atlas) }
  }
  const unions = new Map<string, Map<number, string>>()
  for (const wear of wears) {
    const byKey: Record<string, Layer[]> = {}
    for (const k of KEYS) {
      const union = new Map<number, string>()
      const dressed: { s: Shape; pic: Sprite }[] = []
      for (const s of all) {
        const pic = render(s.look(wear), k)
        const base = plain.get(`${s.id}|${k.key}`)!
        pic.px.forEach((l, i) => {
          if (l !== base.px[i] && l && !union.has(i)) union.set(i, l)
        })
        dressed.push({ s, pic })
      }
      const w = k.pose === 'mini' ? A.INTERN_W : A.CHAR_W
      const h = k.pose === 'mini' ? A.INTERN_H : A.CHAR_H
      const layerPic: Sprite = { w, h, ox: 0, oy: 0, px: new Array(w * h).fill(null) }
      for (const [i, l] of union) layerPic.px[i] = l
      byKey[k.key] = layersOf(layerPic, atlas)
      unions.set(`${wear.id}|${k.key}`, union)
      for (const { s, pic } of dressed) {
        const drawn = over(plain.get(`${s.id}|${k.key}`)!, union)
        if (drawn.px.some((l, i) => l !== pic.px[i])) data.exact[`${s.id}|${wear.id}|${k.key}`] = layersOf(pic, atlas)
      }
    }
    data.wear[wear.id] = byKey
  }
  // An accessory that moves while typing, or covers what moves, can't keep its typing still.
  for (const [id, byFacing] of Object.entries(data.hands)) for (const facing of ['down', 'up'] as const) {
    const h = byFacing[facing]
    if (!h) continue
    for (const wear of wears) {
      const u0 = unions.get(`${wear.id}|type.${facing}.0`)!
      const u1 = unions.get(`${wear.id}|type.${facing}.1`)!
      const differs = u0.size !== u1.size || [...u0].some(([i, l]) => u1.get(i) !== l)
      if (differs || h.changed.some((i) => u0.has(i)) || data.exact[`${id}|${wear.id}|type.${facing}.0`] || data.exact[`${id}|${wear.id}|type.${facing}.1`]) h.clash.push(wear.id)
    }
  }
  return data
}
