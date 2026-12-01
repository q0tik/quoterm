// Contact sheets of every picture the build makes, coloured as the mod would colour them: for
// looking at the art, and for the pull request.
import type { AccessorySkin } from './src/editor/accessories'
import type { CharacterSkin } from './src/editor/characters'
import { flowSheet, sheet, type Sprite } from './grid'
import type { FigureData } from './figures'
import { KEYS, render, shapes } from './figures'
import type { Pics } from './extras'

type Resolve = (label: string, coat?: Record<string, string>) => string | null

const colored = (s: Sprite, r: Resolve, coat?: Record<string, string>): Sprite => ({ ...s, px: s.px.map((l) => (l ? r(l, coat) : null)) })

export function sheets(o: { fig: FigureData; characters: CharacterSkin[]; wears: AccessorySkin[]; pics: Pics; labels: Resolve }): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>()
  const all = shapes(o.characters)
  const coatOf = (id: string) => o.characters.find((c) => c.id === id)?.coats[0]?.colors
  // Figures: a row per shape, every pose, facing and frame (KEYS) across.
  const figs: Sprite[] = []
  for (const s of all) for (const k of KEYS) figs.push(colored(render(s.look(), k), o.labels, coatOf(s.id)))
  out.set('figures.png', sheet(figs, 3, '#2b2f3a', KEYS.length))
  // Every coat of every character, standing.
  const coats: Sprite[] = []
  for (const c of o.characters) {
    const s = all.find((x) => x.id === c.id)!
    for (const coat of c.coats) coats.push(colored(render(s.look(), KEYS.find((k) => k.key === 'stand.down')!), o.labels, coat.colors))
  }
  out.set('coats.png', sheet(coats, 3, '#2b2f3a', 24))
  // Accessories: a person and a character in each, every key: the layer over the plain picture.
  const acc: Sprite[] = []
  for (const w of o.wears) for (const id of ['person-0', 'furries:fox']) {
    const s = all.find((x) => x.id === id)!
    for (const k of KEYS) acc.push(colored(render(s.look(w), k), o.labels, coatOf(id)))
  }
  out.set('accessories.png', sheet(acc, 3, '#2b2f3a', KEYS.length))
  // Everything else, by name: furniture in every state and frame, tiles, screens, signs, animals.
  const groups = new Map<string, Sprite[]>()
  for (const [name, i] of Object.entries(o.pics.names)) {
    const group = name.split('/')[0]
    if (!groups.has(group)) groups.set(group, [])
    const coat = name.startsWith('animal/') ? { fur: '#e0893a', furLo: '#a95b22', nose: '#e89aa8', ear: '#6b4a2e', collar: '#d03a3a', body: '#4caf50', wing: '#2e7d32', belly: '#c5e1a5' } : undefined
    groups.get(group)!.push(colored(o.pics.pics[i].sprite, o.labels, coat))
  }
  // Small things share a sheet; furniture (thing/papers) has its own, every state and frame in a row.
  const small = [...groups].filter(([g]) => g !== 'thing' && g !== 'papers').flatMap(([, l]) => l)
  out.set('small.png', flowSheet(small, 3, '#2b2f3a', 640))
  out.set('things.png', flowSheet([...(groups.get('thing') ?? []), ...(groups.get('papers') ?? [])], 2, '#2b2f3a', 1200))
  return out
}
