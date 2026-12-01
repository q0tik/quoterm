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
}

/**
 * Lays out every figure. The accessory layer of a picture is the union, over every shape, of the
 * pixels the accessory changes; then every (shape, accessory, picture) is checked pixel by pixel
 * against the plugin drawing it whole, and those that differ keep a whole picture in `exact`.
 */
export function figures(characters: CharacterSkin[], wears: AccessorySkin[], atlas: AtlasSet): FigureData {
  const all = shapes(characters)
  const data: FigureData = { shapes: {}, wear: {}, exact: {} }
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
  }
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
      for (const { s, pic } of dressed) {
        const drawn = over(plain.get(`${s.id}|${k.key}`)!, union)
        if (drawn.px.some((l, i) => l !== pic.px[i])) data.exact[`${s.id}|${wear.id}|${k.key}`] = layersOf(pic, atlas)
      }
    }
    data.wear[wear.id] = byKey
  }
  return data
}
