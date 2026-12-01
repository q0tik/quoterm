// The office's art against Pixel Office itself: the mod's own modules (art/looks.js, things.js,
// animals.js, palette.js), drawn from the shipped atlas files, give the plugin's pictures pixel
// for pixel; the build gives the same bytes every time; the mod stays within its budget.
//
//   bun test tools/office-art
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as A from './src/editor/art'
import { defaultAppearance, pantsFor } from './src/editor/appearance'
import { BASE_PALETTE, setPalette } from './src/editor/palette'
import { withPalette } from './src/editor/skins'
import { nightWindow } from './src/editor/art'
import { windowOps } from './src/editor/windows'
import { legendColor, parseSpecies } from './src/engine/animals'
import { paint, paintBox, type Paint, type Sprite } from './grid'
import { BUDGET, build, MOD, modBytes } from './build'
import { KEYS, loadAccessories, loadCharacters } from './figures'
import * as Looks from '../../defaults/mods/office/art/looks.js'
import * as Things from '../../defaults/mods/office/art/things.js'
import * as Animals from '../../defaults/mods/office/art/animals.js'
import * as Pal from '../../defaults/mods/office/art/palette.js'
import { ATLAS } from '../../defaults/mods/office/art/sprites.js'
import { FLAGS } from '../../defaults/mods/office/art/data/things.js'

type Layer = { a: string; x: number; y: number; w: number; h: number; sx: number; sy: number; c: string }

// The atlases as the app reads them: the SVG files' rectangles.
const atlases = new Map<string, { W: number; bits: Uint8Array }>()
function atlasBits(a: string) {
  let at = atlases.get(a)
  if (at) return at
  const [W, H] = (ATLAS as Record<string, [number, number]>)[a]
  const bits = new Uint8Array(W * H)
  const d = /<path d="([^"]+)"/.exec(readFileSync(join(MOD, 'sprites', a), 'utf8'))![1]
  let x = 0, y = 0
  for (const m of d.matchAll(/m(-?\d+) (-?\d+)h(\d+)v(\d+)h-?\d+z/g)) {
    x += Number(m[1]); y += Number(m[2])
    const w = Number(m[3]), h = Number(m[4])
    for (let yy = y; yy < y + h; yy += 1) for (let xx = x; xx < x + w; xx += 1) bits[yy * W + xx] = 1
  }
  at = { W, bits }
  atlases.set(a, at)
  return at
}

/** Draws layers into a grid w × h whose (0, 0) sits at (ox, oy) of the picture's frame. */
function draw(layers: Layer[], w: number, h: number, ox = 0, oy = 0): (string | null)[] {
  const px: (string | null)[] = new Array(w * h).fill(null)
  for (const l of layers) {
    const { W, bits } = atlasBits(l.a)
    for (let y = 0; y < l.h; y += 1) for (let x = 0; x < l.w; x += 1) {
      if (!bits[(l.sy + y) * W + l.sx + x]) continue
      const gx = l.x + x - ox, gy = l.y + y - oy
      if (gx >= 0 && gy >= 0 && gx < w && gy < h) px[gy * w + gx] = l.c
    }
  }
  return px
}

const same = (a: (string | null)[], b: (string | null)[]) => a.length === b.length && a.every((v, i) => (v ?? null) === (b[i] ?? null))

describe('figures', async () => {
  const characters = await loadCharacters()
  const chars = new Map(characters.map((c) => [c.id, c]))
  loadAccessories()
  const wears = ['none', 'glasses', 'headphones', 'mug', 'badge', 'cap', 'beanie', 'tophat', 'crown', 'diadem', 'scarf', 'backpack', 'mask', 'cape']

  const plugin = (key: string, look: ReturnType<typeof Looks.defaultLook>, k: (typeof KEYS)[number]) => {
    setPalette()
    const a = { ...defaultAppearance(key), hairStyle: look.hairStyle, accessory: look.accessory, character: look.character, coat: look.coat }
    const L = A.lookOf(a, key, chars)
    return k.pose === 'mini'
      ? paintBox((p) => A.drawIntern(p, L, '#58b85c'), A.INTERN_W, A.INTERN_H).px
      : paintBox((p) => A.drawCharacter(p, L, k.pose as A.CharPose, k.facing, k.frame), A.CHAR_W, A.CHAR_H).px
  }

  test('every character in every coat, every pose, as the plugin draws it', () => {
    let n = 0
    for (const c of characters) c.coats.forEach((coat, ci) => {
      const key = `bot-${c.id}-${ci}`
      const look = { ...Looks.defaultLook(key), character: c.id, coat: coat.id, accessory: wears[(n + ci) % wears.length] }
      for (const k of KEYS) {
        const want = plugin(key, look, k)
        const got = draw(Looks.figure(look, k.pose, k.facing, k.frame) as Layer[], k.pose === 'mini' ? 10 : 16, k.pose === 'mini' ? 16 : 26)
        if (!same(got, want)) throw new Error(`${c.id}/${coat.id}/${look.accessory} ${k.key} differs`)
        n += 1
      }
    })
    expect(n).toBeGreaterThan(137 * 50)
  })

  test('people: every hair style with every accessory, many keys', () => {
    for (let i = 0; i < 400; i += 1) {
      const key = `agent-${i}`
      const look = { ...Looks.defaultLook(key), hairStyle: i % 5, accessory: wears[i % wears.length] }
      for (const k of KEYS) {
        const want = plugin(key, look, k)
        const got = draw(Looks.figure(look, k.pose, k.facing, k.frame) as Layer[], k.pose === 'mini' ? 10 : 16, k.pose === 'mini' ? 16 : 26)
        if (!same(got, want)) throw new Error(`${key} hair ${look.hairStyle} ${look.accessory} ${k.key} differs`)
      }
    }
  })

  test('typing without a redraw: base and moving hands give frames 0 and 1 exactly', () => {
    let still = 0, nulls = 0
    for (const c of [null, ...characters]) for (const facing of ['down', 'up'] as const) for (const acc of wears) {
      const look = { ...Looks.defaultLook(`t-${c?.id}`), character: c?.id ?? '', accessory: acc }
      const h = Looks.typeHands(look, facing)
      if (!h) { nulls += 1; continue }
      for (const f of [0, 1]) {
        const want = draw(Looks.figure(look, 'type', facing, f) as Layer[], 16, 26)
        const got = draw(h.base as Layer[], 16, 26)
        for (const part of h.parts) for (const [x, y, w, hh] of part.steps[f]) for (let yy = y; yy < y + hh; yy += 1) for (let xx = x; xx < x + w; xx += 1) got[yy * 16 + xx] = part.color
        if (!same(got, want)) throw new Error(`${c?.id ?? 'person'} ${facing} ${acc} frame ${f} differs`)
      }
      still += 1
    }
    expect(still).toBeGreaterThan(nulls)
  })

  test('from a pack\'s JSON while the mod runs: every character and accessory, as the plugin draws them', async () => {
    const accPack = (await import('./src/skins/accessories.json')).default
    const accRaw = new Map(accPack.accessories.map((a: { id: string }) => [a.id, a]))
    let n = 0
    for (const pack of ['robots', 'furries', 'costumes', 'creatures', 'fantasy', 'professions']) {
      const raw = (await import(`./src/skins/${pack}.json`)).default
      for (const c of raw.characters) c.coats.forEach((coat: { id: string }, ci: number) => {
        const id = `${pack}:${c.id}`
        const key = `rig-${id}-${ci}`
        const acc = wears[(n + ci) % wears.length]
        // Objects: drawn the pack way (rows), not from the atlases.
        const look = { ...Looks.defaultLook(key), character: { ...c, id }, coat: coat.id, accessory: acc === 'none' ? 'none' : accRaw.get(acc) }
        for (const k of KEYS) {
          const want = plugin(key, { ...look, character: id, accessory: acc } as never, k)
          const got = draw(Looks.figure(look as never, k.pose, k.facing, k.frame) as Layer[], k.pose === 'mini' ? 10 : 16, k.pose === 'mini' ? 16 : 26)
          if (!same(got, want)) throw new Error(`pack way: ${id}/${coat.id}/${acc} ${k.key} differs`)
        }
        n += 1
      })
    }
    // People with a pack's accessory.
    for (let i = 0; i < 70; i += 1) {
      const key = `rp-${i}`
      const acc = wears[1 + (i % (wears.length - 1))]
      const look = { ...Looks.defaultLook(key), hairStyle: i % 5, accessory: accRaw.get(acc) }
      for (const k of KEYS) {
        const want = plugin(key, { ...look, accessory: acc } as never, k)
        const got = draw(Looks.figure(look as never, k.pose, k.facing, k.frame) as Layer[], k.pose === 'mini' ? 10 : 16, k.pose === 'mini' ? 16 : 26)
        if (!same(got, want)) throw new Error(`pack way: person ${look.hairStyle} ${acc} ${k.key} differs`)
      }
    }
    expect(n).toBe(137)
  })

  test('addPack: a pack that leaves a built-in character as it is keeps the atlases; one that changes it is drawn from the pack', async () => {
    const raw = (await import('./src/skins/furries.json')).default
    Looks.addPack('furries', raw)
    const fox = { ...Looks.defaultLook('x'), character: 'furries:fox', coat: 'red' }
    const atlasLayers = Looks.figure(fox, 'stand').length
    const changed = { ...raw, characters: raw.characters.map((c: { id: string; head: { front: string[] } }) => (c.id === 'fox' ? { ...c, head: { ...c.head, front: c.head.front.map(() => '............') } } : c)) }
    Looks.addPack('furries', changed)
    expect(Looks.figure(fox, 'stand').length).not.toBe(atlasLayers)
    Looks.addPack('furries', raw)
    expect(Looks.figure(fox, 'stand').length).toBe(atlasLayers)
  })

  test('a bot\'s default look is the plugin\'s', () => {
    for (let i = 0; i < 200; i += 1) {
      const key = `k${i}`
      const a = defaultAppearance(key)
      const l = Looks.defaultLook(key)
      expect([l.outfit, l.skin, l.hair, l.hairStyle]).toEqual([a.outfit, a.skin, a.hair, a.hairStyle])
      expect(Looks.lookColors(l).pants).toBe(pantsFor(key))
    }
  })
})

describe('furniture', () => {
  const real = (theme: string, phase: string, extra?: Record<string, string>) => {
    setPalette()
    return Pal.palette(theme, phase, extra) as Record<string, string>
  }
  test('every type, size, facing, variant, state and frame, in both themes, as the plugin draws it', () => {
    let n = 0
    for (const t of Things.FURNITURE) for (const theme of ['day', 'loft']) for (const [w, h] of t.sizes) for (const facing of t.facings) {
      const variants = ['', ...t.variants.map((v: { id: string }) => v.id)]
      for (const variant of [...new Set(variants)]) for (const st of [{}, { screenOn: true }, { papers: 7 }, { screenOn: true, papers: 1 }, { lit: true }, { lit: true, glowOnly: true }, { active: true }, { active: true, glowOnly: true }, { occupied: true }, { night: true, seed: 2, phase: 'night' }, { night: true, seed: 5, phase: 'evening', glowOnly: true }, { inside: true, beyond: '#a26f46' }]) {
        for (const frame of [0, 1, 5, 11]) {
          const state = { ...st, frame } as Record<string, unknown>
          const item = { type: t.type, w, h, facing, variant }
          const got = Things.thing(item, state, theme)!
          // The glow pass draws only what may shine (render.ts MAY_GLOW, STILL_GLOW, windows); never the rest.
          if (state.glowOnly && !(FLAGS as Record<string, string[]>)[t.type]?.includes('g')) {
            expect(got.layers.length).toBe(0)
            continue
          }
          // No variant: the theme's own (the loft's plants are cacti), as the plugin does.
          item.variant = variant || ((Pal.themeOf(theme).furniture as Record<string, string>)[t.type] ?? '')
          const pal = real(theme, (state.phase as string) ?? 'day')
          setPalette(pal as never)
          const seedState = { ...state, seed: ((state.seed as number) ?? 0) % 4 }
          const want = paint((p: Paint) => {
            if (t.type === 'chair') return A.drawDeskChair(p, facing === 'up' ? 'up' : 'down', !!state.occupied)
            if (t.mount === 'wall') return A.drawWallItem(p, { ...item, variant: item.variant || undefined } as never, seedState as never)
            A.drawFurniture(p, { ...item, variant: item.variant || undefined } as never, seedState as never)
          }, Math.max(w, h) * 16 + 64)
          setPalette()
          const wantPx = want.px.some(Boolean) ? want : null
          const gotPx = draw(got.layers as Layer[], want.w, want.h, want.ox - got.ox, want.oy - got.oy)
          if (wantPx && !same(gotPx, want.px)) throw new Error(`${theme} ${t.type} ${w}x${h} ${facing} ${variant} ${JSON.stringify(state)} differs`)
          if (!wantPx && got.layers.length) throw new Error(`${theme} ${t.type} ${JSON.stringify(state)}: the plugin draws nothing`)
          n += 1
        }
      }
    }
    expect(n).toBeGreaterThan(10000)
  })

  test('decor variants of the packs: their palette and pictures', () => {
    for (const t of Things.FURNITURE) for (const v of Things.variantsFor(t.type).filter((x: { pack: string }) => x.pack !== 'builtin')) {
      const vv = Things.variantOf(t.type, v.id, 'day')
      const got = Things.thing({ type: t.type, w: t.w, h: t.h, facing: t.facings[0] }, { lit: true }, 'day', v.id)!
      setPalette()
      const want = paint((p: Paint) => withPalette(vv.palette ?? undefined, () => {
        const item = { type: t.type, w: t.w, h: t.h, facing: t.facings[0], variant: vv.base || undefined } as never
        if (vv.sprite) return (require('./src/editor/skins') as typeof import('./src/editor/skins')).drawSprite(p, vv.sprite, Math.floor((t.w * 16 - vv.sprite.w) / 2), t.h * 16)
        if (t.type === 'chair') return A.drawDeskChair(p, t.facings[0] === 'up' ? 'up' : 'down', false)
        if (t.mount === 'wall') return A.drawWallItem(p, item, { lit: true })
        A.drawFurniture(p, item, { lit: true })
      }), Math.max(t.w, t.h) * 16 + 64)
      if (!same(draw(got.layers as Layer[], want.w, want.h, want.ox - got.ox, want.oy - got.oy), want.px)) throw new Error(`${v.id} differs`)
    }
  })

  test('whole pictures are the layers in the theme\'s colours', () => {
    const name = Things.thingImage({ type: 'desk', facing: 'up', variant: 'multi' }, { screenOn: true }, 'loft')
    expect(name).toBeTruthy()
    const text = readFileSync(join(MOD, 'sprites', `${name}.svg`), 'utf8')
    expect(text).toContain(Pal.color('deskTop', 'loft')!)
  })

  test('floors, walls, doors', () => {
    for (const theme of ['day', 'loft']) for (const kind of Things.floorKinds()) for (let ty = 0; ty < 4; ty += 1) for (let tx = 0; tx < 4; tx += 1) {
      const got = Things.floor(kind, tx, ty, theme)!
      setPalette(Pal.palette(theme) as never)
      const k = (Pal.themeOf(theme).floors as Record<string, string>)[kind] ?? kind
      const want = paintBox((p) => A.drawFloor(p, k as never, tx, ty), 16, 16)
      setPalette()
      if (!same(draw(got.layers as Layer[], 16, 16), want.px)) throw new Error(`${theme} floor ${kind} ${tx},${ty} differs`)
    }
    for (const style of Things.wallStyles()) for (const tx of [0, 1]) {
      if (style === 'bare') continue
      const got = Things.wall(style, tx)!
      const want = paintBox((p) => A.drawWall(p, true, { n: false, e: false, w: false }, tx, style as never), 16, 16)
      if (!same(draw(got.layers as Layer[], 16, 16), want.px)) throw new Error(`wall ${style} ${tx} differs`)
    }
  })

  test('the city at night and its life are the plugin\'s', () => {
    for (const width of [16, 32, 48, 96]) for (let seed = 0; seed < 20; seed += 1) {
      expect(Pal.nightWindow(width, seed)).toEqual(nightWindow(width, seed))
      for (const frame of [0, 7, 130, 999]) expect(Pal.windowOps(width, seed, frame)).toEqual(windowOps(width, seed, frame))
    }
  })

  test('signs, clouds, the font, the clock', () => {
    const bubble = Things.mark('bubble/!', '#ff0000')!
    const want = paintBox((p) => A.drawBubble(p, '!', '#ff0000'), A.BUBBLE_W, A.BUBBLE_H)
    expect(same(draw(bubble.layers as Layer[], A.BUBBLE_W, A.BUBBLE_H, -bubble.ox, -bubble.oy), want.px)).toBe(true)
    for (const [w, k] of [[3, 12], [0, 0], [120, 7]]) {
      const want2 = paint((p) => A.drawNoticeNumbers(p, w, k), 64)
      expect(same(draw(Things.noticeNumbers(w, k) as Layer[], want2.w, want2.h, want2.ox, want2.oy), want2.px)).toBe(true)
    }
    for (const icon of ['coffee', 'talk', 'dots', 'laugh', 'chart', 'fish']) {
      const want3 = paintBox((p) => A.drawCloud(p, icon), A.CLOUD_W, A.CLOUD_H)
      const cloud = Things.mark(`cloud/${icon}`)!
      expect(same(draw(cloud.layers as Layer[], A.CLOUD_W, A.CLOUD_H, -cloud.ox, -cloud.oy), want3.px)).toBe(true)
    }
    const want4 = paint((p) => A.drawClockHands(p, 3, 40), 32)
    expect(same(draw(Things.clockHands(15, 42) as Layer[], want4.w, want4.h, want4.ox, want4.oy), want4.px)).toBe(true)
  })
})

describe('animals', () => {
  test('every species, coat, pose, frame and facing, as render.ts drawAnimal', async () => {
    for (const species of Object.keys(Animals.ANIMALS)) {
      const raw = (await import(`./src/animals/${species}.json`)).default
      const sp = parseSpecies(raw, species, new Set(Object.keys(BASE_PALETTE))).species!
      for (const coat of sp.coats) for (const pose of ['walk', 'fly', 'sit', 'sleep', 'lie', 'perch'] as const) for (let f = 0; f < 4; f += 1) for (const facing of ['left', 'right'] as const) {
        const got = Animals.animal(species, coat.id, pose, f, facing)!
        const frames = pose === 'walk' || pose === 'fly' ? sp.sprites.walk : (sp.sprites[pose] ?? sp.sprites.sit)
        const rows = frames[f % frames.length]
        const want = paintBox((p) => rows.forEach((row, y) => [...row].forEach((ch, x) => {
          const v = sp.sprites.legend[ch]
          const c = v ? legendColor(v, coat, BASE_PALETTE as never) : null
          if (c) p(facing === 'left' ? sp.w - 1 - x : x, y, 1, 1, c)
        })), sp.w, sp.h)
        if (!same(draw(got.layers as Layer[], sp.w, sp.h), want.px)) throw new Error(`${species} ${coat.id} ${pose} ${f} ${facing} differs`)
        const fromJson = Animals.animal(sp, coat.id, pose, f, facing)!
        if (!same(draw(fromJson.layers as Layer[], sp.w, sp.h), want.px)) throw new Error(`species object ${species} ${coat.id} ${pose} ${f} ${facing} differs`)
      }
    }
  })
})

describe('the build', () => {
  test('gives the same bytes from the same sources, and what is in the repo', async () => {
    const a = await build()
    const b = await build()
    expect([...a.files.keys()]).toEqual([...b.files.keys()])
    for (const [f, text] of a.files) {
      expect(b.files.get(f)).toBe(text)
      expect(readFileSync(join(MOD, f), 'utf8')).toBe(text)
    }
  }, 60_000)

  test('the mod weighs at most 3 MB', async () => {
    const { files } = await build()
    expect(modBytes(files)).toBeLessThanOrEqual(BUDGET)
  }, 60_000)
})

void ({} as Sprite)
