// The card's Skills and MCP tab (plan §4.2). Skills: `.agents/skills/<name>/`
// (on) and `.agents/skills-off/<name>/` (off), each turned on or off here; the
// owner's shared skills (`~/.agents/skills`) and any folder with a SKILL.md are
// added by a link, so they stay one copy. MCP: `.agents/mcp.json`, servers
// added by a command line or a URL and removed; each save also writes the
// files every agent reads (.mcp.json is a link, .codex/config.toml and
// .agents/mcp_config.json are written from it). Every change is saved at once.
import { div } from "gpui-kit";
import { h_flex, v_flex, InputState } from "gpui-base";
import { home, pickFolder } from "herdr";
import { addSkill, listSkills, readMcp, saveMcp, serverFrom, setSkill, sharedSkills, unlinkSkill } from "../lib/extras.js";
import { button, field, section, tag, toggle } from "../card/kit.js";

/** Reads the skills, the owner's shared ones and the MCP servers into the tab's state. */
export async function load(bot, state) {
  state.skills = await listSkills(bot.dir);
  state.shared = await sharedSkills(home(), new Set(state.skills.map((s) => s.name)));
  try {
    state.mcp = await readMcp(bot.dir);
    state.mcpBroken = null;
  } catch (e) {
    state.mcp = { text: null, servers: [] };
    state.mcpBroken = `.agents/mcp.json isn't valid JSON (${e.message}); fix it by hand first.`;
  }
  state.loaded = true;
}

// Runs a change, then reads everything again; a refusal shows under the section.
function act(bot, state, key, work) {
  return (_e, cx) => {
    cx.stop_propagation?.();
    cx.spawn(async (next) => {
      try {
        await work();
        state[key] = null;
      } catch (e) {
        state[key] = String(e?.message ?? e);
      }
      await load(bot, state);
      next.notify();
    });
  };
}

function skillRow(t, bot, state, s) {
  return h_flex().id(`bot-skills-${s.name}`).w_full().py(6).gap(10).items_center().border_b(1).border_color(t.border)
    .child(toggle(t, `bot-skills-${s.name}-on`, s.on, act(bot, state, "skillError", () => setSkill(bot.dir, s.name, !s.on))))
    .child(v_flex().flex_1().min_w(0).gap(1)
      .child(h_flex().gap(6).items_center()
        .child(div().text_size(12.5).font_medium().text_color(s.on ? t.foreground : t.dim).child(s.name))
        .child(tag(t, s.link ? "linked" : "own")))
      .child(div().truncate().text_size(11.5).text_color(t.dim).child(s.link ? `${s.description} · ${s.link}` : s.description)))
    .when(Boolean(s.link), (el) => el.child(button(t, `bot-skills-${s.name}-remove`, "Remove", act(bot, state, "skillError", () => unlinkSkill(bot.dir, s.name, s.on)))));
}

function serverRow(t, bot, state, s) {
  const what = s.url ?? [s.command, ...(s.args ?? [])].join(" ");
  return h_flex().id(`bot-mcp-${s.name}`).w_full().py(6).gap(10).items_center().border_b(1).border_color(t.border)
    .child(div().w(140).flex_none().truncate().text_size(12.5).font_medium().child(s.name))
    .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_family("monospace").text_color(t.muted).child(what))
    .child(button(t, `bot-mcp-${s.name}-remove`, "Remove", act(bot, state, "mcpError", () =>
      saveMcp(bot.dir, state.mcp.servers.filter((x) => x.name !== s.name), state.mcp.text))));
}

export default {
  id: "skills",
  title: "Skills and MCP",
  order: 40,
  init(_bot, ctx) {
    const st = ctx.state;
    st.loaded = false;
    st.skills = [];
    st.shared = [];
    st.mcp = { text: null, servers: [] };
    st.name = InputState.new({ placeholder: "name, e.g. github" });
    st.line = InputState.new({ placeholder: "npx -y @modelcontextprotocol/server-github, or https://…" });
  },
  // The first tick reads the folder; a change made by hand shows on the card's next reread.
  tick(bot, ctx, cx) {
    const st = ctx.state;
    if (st.loading || (st.loaded && st.seen === bot.text)) return;
    st.loading = true;
    st.seen = bot.text;
    cx.spawn(async (next) => {
      await load(bot, st);
      st.loading = false;
      next.notify();
    });
  },
  render(bot, ctx) {
    const { t, state: st } = ctx;
    if (!st.loaded) return div().text_color(t.dim).child("Loading…");
    const addFolder = act(bot, st, "skillError", async () => {
      const f = await pickFolder({ prompt: "Add skill" });
      if (f) await addSkill(bot.dir, f);
    });
    const addServer = act(bot, st, "mcpError", async () => {
      if (st.mcpBroken) throw new Error(st.mcpBroken);
      const s = serverFrom(st.name.value(), st.line.value());
      if (st.mcp.servers.some((x) => x.name === s.name)) throw new Error(`There is already a server ${s.name}`);
      await saveMcp(bot.dir, [...st.mcp.servers, s], st.mcp.text);
      st.name.set_value?.("");
      st.line.set_value?.("");
    });
    return v_flex().id("bot-skills").w_full()
      .child(section(t, "Skills",
        div().text_size(11.5).line_height("16px").text_color(t.dim).child("A skill is a folder with a SKILL.md in the bot's .agents/skills. Off ones move to .agents/skills-off, where no agent looks."),
        ...(st.skills.length ? st.skills.map((s) => skillRow(t, bot, st, s)) : [div().py(6).text_size(12).text_color(t.dim).child("No skills yet.")]),
        h_flex().pt(8).gap(6).items_center().flex_wrap()
          .child(button(t, "bot-skills-add-folder", "Add a folder…", addFolder))
          .children(st.shared.map((s) => button(t, `bot-skills-add-${s.name}`, `+ ${s.name}`, act(bot, st, "skillError", () => addSkill(bot.dir, s.path))))),
        st.skillError ? div().id("bot-skills-error").pt(4).text_size(12).text_color(t.blocked).child(st.skillError) : null))
      .child(section(t, "Tools (MCP)",
        div().text_size(11.5).line_height("16px").text_color(t.dim).child("Servers in .agents/mcp.json. Claude reads it through .mcp.json; Quoterm writes .codex/config.toml and .agents/mcp_config.json from it. Sign-ins happen at the server, never here."),
        ...(st.mcp.servers.length ? st.mcp.servers.map((s) => serverRow(t, bot, st, s)) : [div().py(6).text_size(12).text_color(t.dim).child("No servers yet.")]),
        h_flex().pt(8).gap(6).items_center()
          .child(div().w(160).flex_none().child(field(t, "bot-mcp-name", st.name)))
          .child(div().flex_1().min_w(0).child(field(t, "bot-mcp-line", st.line)))
          .child(button(t, "bot-mcp-add", "Add", addServer)),
        st.mcpError || st.mcpBroken ? div().id("bot-mcp-error").pt(4).text_size(12).text_color(t.blocked).child(st.mcpError ?? st.mcpBroken) : null));
  },
  close(_bot, ctx) {
    ctx.state.name?.release?.();
    ctx.state.line?.release?.();
  },
};
