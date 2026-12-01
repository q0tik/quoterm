// The office's theme (Settings → Office → Theme: shared "quoterm.office".theme),
// after Pixel Office's editor/theme.ts: a skin pack's `theme` says palette
// colours, which floor is drawn as which, and the rugs' and plants' variant.
// «Дневной офис» (day) is the map as it is; «Тёмный лофт» (loft) is brick,
// concrete, dark wood and cactuses. Furniture takes the theme's palette in
// art.js, the building's floors, walls and shell the scene's pictures made
// while the app runs (rooms.js, by node.theme): any pack's theme works
// without a build.
//
// A floor or a thing the person dressed in «Оформление» keeps its look:
// decor runs first and marks it `picked`.
import { packsNow } from "./decor.js";
import { repaint } from "./paint.js";
import * as S from "../../skins.js";

/** Themes art.js knows by id (a pack's own goes to it as the theme object). */
export const BAKED = new Set(["day", "loft"]);
/** The shipped loft, for before the packs are read (skins/loft.json says the same). */
const LOFT = { id: "loft", name: "Тёмный лофт", palette: {}, floors: { "carpet-green": "concrete", "carpet-red": "wood", tile: "concrete" }, furniture: { rug: "cream", plant: "cactus" } };

/** The chosen theme: the pack's, once read; day when unknown. Worked out once per frame. */
let last = { frame: null, theme: null };
export function themeNow(frame) {
  if (frame && last.frame === frame) return last.theme;
  const id = typeof frame?.office?.theme === "string" ? frame.office.theme : "day";
  const { themes, ready } = packsNow();
  const theme = ready ? S.pickTheme(themes, id) : id === "loft" ? LOFT : S.DAY;
  last = { frame, theme };
  return theme;
}

/** The theme as art.js takes it: the id of a baked one, else the pack's theme object. */
export const artTheme = (theme) => (BAKED.has(theme.id) ? theme.id : theme);
/** The theme art.js is asked with this frame. */
export const themeOf = (frame) => artTheme(themeNow(frame));

export const themes = {
  id: "themes",
  enabled: (frame) => themeNow(frame).id !== "day",

  restyle(node, frame) {
    const theme = themeNow(frame);
    const baked = BAKED.has(theme.id);
    const want = artTheme(theme);
    if (node.kind === "floor" || node.kind === "wall") {
      const next = { ...node, theme: want };
      if (node.kind === "floor" && !node.picked && theme.floors[node.floor]) next.floor = theme.floors[node.floor];
      return next;
    }
    if (node.kind === "shell") return { ...node, theme: want };
    if (node.kind === "thing" && node.item) {
      let item = node.item;
      if (!node.picked) {
        if (item.type === "rug" && theme.furniture.rug) item = { ...item, variant: theme.furniture.rug };
        if ((item.type === "plant" || item.type === "big-plant") && theme.furniture.plant) item = { ...item, variant: theme.furniture.plant === "cactus" ? "cactus" : undefined };
      }
      if (item === node.item && node.theme === want) return node;
      // The building painted it with "loft" already when the theme is loft; a pack's own theme needs its palette.
      if (item === node.item && baked && !node.theme && frame?.office?.theme === theme.id) return { ...node, theme: want };
      return repaint({ ...node, item, theme: want });
    }
    return node;
  },
};
