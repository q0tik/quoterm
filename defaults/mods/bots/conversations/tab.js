// The card's Conversations tab: stream A2 (direct "Terminal"/"Mail", tasks,
// routines, asks, owed marks). A placeholder until it lands; see card/tabs.js.
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";

export default {
  id: "conversations",
  title: "Conversations",
  order: 20,
  render(bot, ctx) {
    const t = ctx.t;
    return v_flex().id("bot-conversations").gap(6).p(4).text_size(12.5).line_height("18px").text_color(t.dim)
      .child(div().child("Conversations with this bot come with herdr-core's bots."))
      .child(div().child(bot.live ? "Its direct conversation is running: Open shows it." : "Open starts its direct conversation."));
  },
};
