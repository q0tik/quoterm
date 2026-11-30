// The card's Notifications tab (plan §4.2): what the bot tells the owner
// about, and its pause. Both live in bot.md and are saved at once:
// `notify:` lists the kinds that are on (absent: all), `paused: yes` stops it
// (herdr-core doesn't wake its conversations or run its routines; mail waits
// with why "paused"; until the core runs bots, Open refuses a paused bot).
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { saveBotMd, updateBotMd } from "../lib/botfiles.js";
import { NOTIFY, notifyField, notifyOf, pausedOf } from "../lib/extras.js";
import { row, section, toggle } from "../card/kit.js";

/** bot.md with one notification kind turned on or off. */
export function withNotify(text, fields, kind, on) {
  const set = notifyOf(fields);
  if (on) set.add(kind);
  else set.delete(kind);
  return updateBotMd(text, { notify: notifyField(set) });
}

/** bot.md paused or running again. */
export const withPaused = (text, paused) => updateBotMd(text, { paused: paused ? "yes" : "" });

// Writes bot.md if nobody changed it since the card read it, then rereads.
function write(bot, ctx, next) {
  return (_e, cx) => cx.spawn(async (c) => {
    try {
      await saveBotMd(bot.dir, next(), bot.text);
      ctx.state.error = null;
      ctx.reload();
    } catch (e) {
      ctx.state.error = String(e?.message ?? e);
    }
    c.notify();
  });
}

export default {
  id: "notify",
  title: "Notifications",
  order: 45,
  render(bot, ctx) {
    const { t, state } = ctx;
    const on = notifyOf(bot.fields);
    const paused = pausedOf(bot.fields);
    return v_flex().id("bot-notify").w_full()
      .child(section(t, "Pause",
        row(t, "Paused", "Nothing of the bot starts: no conversation wakes, no routine runs, mail to it waits. Nothing is lost; turn it off to go on.",
          h_flex().gap(10).items_center()
            .child(toggle(t, "bot-notify-paused", paused, write(bot, ctx, () => withPaused(bot.text, !paused))))
            .child(div().text_size(12).text_color(paused ? t.blocked : t.dim).child(paused ? "Paused" : "Running as usual")))))
      .child(section(t, "Tell me when",
        ...NOTIFY.map(([kind, label, hint]) => row(t, label, hint,
          toggle(t, `bot-notify-${kind}`, on.has(kind), write(bot, ctx, () => withNotify(bot.text, bot.fields, kind, !on.has(kind)))))),
        div().pt(6).text_size(11.5).line_height("16px").text_color(t.dim)
          .child("Saved in bot.md (notify:). Needs-permission and done also come from Quoterm for every agent; the last two come with herdr-core's bots.")))
      .when(Boolean(state.error), (el) => el.child(div().id("bot-notify-error").pt(8).text_size(12).text_color(t.blocked).child(state.error)));
  },
};
