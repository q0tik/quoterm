// The card's Skills and MCP tab (stream A1, delivery 2). A placeholder: it
// says where the files are; see card/tabs.js.
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";

export default {
  id: "skills",
  title: "Skills and MCP",
  order: 40,
  render(bot, ctx) {
    return v_flex().id("bot-skills").gap(6).p(4).text_size(12.5).line_height("18px").text_color(ctx.t.dim)
      .child(div().child(`Skills: ${bot.dir}/.agents/skills/<name>/SKILL.md`))
      .child(div().child(`Tools (MCP): ${bot.dir}/.agents/mcp.json`));
  },
};
