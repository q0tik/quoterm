// The card's Routines tab: stream A2 (list, schedule, history). A placeholder
// until it lands; see card/tabs.js. The files are routines/<name>.md (§11.1).
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";

export default {
  id: "routines",
  title: "Routines",
  order: 30,
  render(_bot, ctx) {
    return v_flex().id("bot-routines").p(4).text_size(12.5).line_height("18px").text_color(ctx.t.dim)
      .child(div().child("Routines run on a schedule once herdr-core runs them. Their files go in the bot's routines/ folder."));
  },
};
