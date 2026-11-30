// The card's Soul and memory tab (plan §4.2): SOUL.md (who the bot is) and
// MEMORY.md (what it remembers, one line per fact) side by side, edited and
// saved here. The bot edits its memory too: a save refuses a file changed
// meanwhile, and the tab shows the new text when nothing here is edited.
import { div } from "gpui-kit";
import { h_flex, v_flex, TextareaState, Textarea } from "gpui-base";
import { writeFile } from "../lib/botfiles.js";
import { control, saveBar } from "../card/kit.js";

const FILES = [["soul", "SOUL.md", "Who the bot is: character, how it works, what it won't do."], ["memory", "MEMORY.md", "What it remembers, one line per fact; details in memory/."]];

function area(value, state) {
  const st = TextareaState.new({ value, rows: 18 });
  st.on("change", (_e, cx) => { state.saved = false; cx.notify(); });
  return st;
}

/** Fills the tab from the bot's files (once, after a save, and when they change under it). */
export function fill(bot, state) {
  for (const [k] of FILES) state[k]?.release?.();
  state.soul = area(bot.soul ?? "", state);
  state.memory = area(bot.memory ?? "", state);
  state.base = { soul: bot.soul, memory: bot.memory };
  state.saved = true;
  state.error = null;
}

/** Writes what was edited, each only if it still holds what was read. */
export async function save(bot, state) {
  const next = { soul: state.soul.value(), memory: state.memory.value() };
  for (const [k, name] of FILES) {
    if (next[k] !== (state.base[k] ?? "")) await writeFile(bot.dir, name, next[k], state.base[k] ?? null);
  }
  state.base = next;
  state.saved = true;
}

export default {
  id: "soul",
  title: "Soul and memory",
  order: 12,
  init(bot, ctx) { fill(bot, ctx.state); },
  render(bot, ctx) {
    const { t, state } = ctx;
    const onSave = (_e, cx) => cx.spawn(async (next) => {
      try {
        await save(bot, state);
        state.error = null;
        ctx.reload();
      } catch (e) {
        state.error = String(e?.message ?? e);
      }
      next.notify();
    });
    const onRevert = (_e, cx) => { fill(bot, state); cx.notify(); };
    return v_flex().id("bot-soul").w_full().gap(8)
      .child(saveBar(t, "bot-soul", state, onSave, onRevert))
      .child(h_flex().w_full().gap(12).items_start().children(FILES.map(([k, name, hint]) => v_flex().flex_1().min_w(0).gap(4)
        .child(div().text_size(12.5).font_medium().child(name))
        .child(div().text_size(11).text_color(t.dim).child(hint))
        .child(control(div().id(`bot-soul-${k}`).w_full().h(380).rounded(6).border_1().border_color(t.border).bg(t.background).p(6)
          .child(Textarea.new(state[k]).w_full().h_full().text_size(12).text_color(t.foreground)))))));
  },
  tick(bot, ctx, cx) {
    const { state } = ctx;
    if (state.saved && (bot.soul !== state.base.soul || bot.memory !== state.base.memory)) {
      fill(bot, state);
      cx.notify();
    }
  },
  close(_bot, ctx) {
    for (const [k] of FILES) ctx.state[k]?.release?.();
  },
};
