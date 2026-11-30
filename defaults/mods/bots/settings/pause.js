// The card's Pause tab (plan §4.2): `paused: yes` in bot.md, saved at once.
// herdr-core then wakes none of its conversations and runs none of its
// routines; mail to it waits with why "paused". Until the core runs bots, Open
// refuses a paused bot. The bot's own notifications come when the core has them.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { saveBotMd, updateBotMd } from "../lib/botfiles.js";
import { pausedOf } from "../lib/extras.js";
import { row, section, toggle } from "../card/kit.js";

/** bot.md paused or running again. */
export const withPaused = (text, paused) => updateBotMd(text, { paused: paused ? "yes" : "" });

export default {
  id: "pause",
  title: "Pause",
  order: 45,
  render(bot, ctx) {
    const { t, state } = ctx;
    const paused = pausedOf(bot.fields);
    // Writes bot.md if nobody changed it since the card read it, then rereads.
    const flip = (_e, cx) => cx.spawn(async (c) => {
      try {
        await saveBotMd(bot.dir, withPaused(bot.text, !paused), bot.text);
        state.error = null;
        ctx.reload();
      } catch (e) {
        state.error = String(e?.message ?? e);
      }
      c.notify();
    });
    return v_flex().id("bot-pause").w_full()
      .child(section(t, "Pause",
        row(t, "Paused", "Nothing of the bot starts: no conversation wakes, no routine runs, mail to it waits. Nothing is lost; turn it off to go on.",
          h_flex().gap(10).items_center()
            .child(toggle(t, "bot-pause-paused", paused, flip))
            .child(div().text_size(12).text_color(paused ? t.blocked : t.dim).child(paused ? "Paused" : "Running as usual")))))
      .when(Boolean(state.error), (el) => el.child(div().id("bot-pause-error").pt(8).text_size(12).text_color(t.blocked).child(state.error)));
  },
};
