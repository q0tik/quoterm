// The card's Settings tab (plan §4.2): Profile (avatar, name, purpose), Agent
// (agent, model, effort, account from Settings → Accounts, permissions, working
// folder, and the final command the core will run), Soul and memory (SOUL.md
// and MEMORY.md). Saving writes bot.md (§11.1) and the files beside it; the
// core reads them fresh, so a change applies to the next conversation.
import { div } from "gpui-kit";
import { h_flex, v_flex, InputState, TextareaState, Textarea } from "gpui-base";
import { home, shared } from "herdr";
import { AGENTS, EFFORTS, buildCommand, fieldsFor, saveBotMd, updateBotMd, writeFile } from "../lib/botfiles.js";
import { accountsOf, parseRegistry, KEY_ACCOUNTS } from "../lib/registry.js";
import { button, control, field, mono, row, section, segmented } from "../card/kit.js";
import * as avatar from "../avatar/view.js";

const AGENT_NAMES = { claude: "Claude", codex: "Codex", agy: "Antigravity", pi: "Pi", other: "Other" };
const PERMS = [["ask", "Ask"], ["auto", "Auto"], ["full", "Full access"]];
const TEXTS = ["name", "description", "model", "cwd", "custom"];

/** The settings being edited, from the inputs and choices. */
export function draft(state) {
  const s = { ...state.choice };
  for (const k of TEXTS) s[k] = state.inputs[k].value();
  return s;
}

function input(value, placeholder, onChange) {
  const st = InputState.new({ placeholder, value });
  st.set_value?.(value);
  st.on("change", (_e, cx) => { onChange(); cx.notify(); });
  return st;
}

function area(value, onChange) {
  const st = TextareaState.new({ value, rows: 10 });
  st.set_value?.(value);
  st.on("change", (_e, cx) => { onChange(); cx.notify(); });
  return st;
}

/** Fills the tab's state from the bot (once per bot, and after each save). */
export function fill(bot, state) {
  const s = bot.settings;
  const dirty = () => { state.saved = false; };
  state.inputs = {
    name: input(s.name, "[CTO] Kolyamba", dirty),
    description: input(s.description, "What this bot is for", dirty),
    model: input(s.model, "default", dirty),
    cwd: input(s.cwd, bot.dir, dirty),
    custom: input(s.custom, "my-agent --flag", dirty),
  };
  state.soul = area(bot.soul ?? "", dirty);
  state.memory = area(bot.memory ?? "", dirty);
  state.choice = { agent: s.agent, effort: s.effort, permissions: s.permissions, account: s.account };
  state.base = { text: bot.text, soul: bot.soul, memory: bot.memory };
  state.saved = true;
  state.error = null;
}

/** Frees the text states. */
function release(state) {
  for (const st of [...Object.values(state.inputs ?? {}), state.soul, state.memory]) st?.release?.();
}

/** Saves the draft: bot.md (only if nobody changed it meanwhile), then SOUL.md and MEMORY.md if edited. */
export async function save(bot, state, registry, homeDir) {
  const s = draft(state);
  if (!s.name.trim()) throw new Error("A bot needs a name");
  const changes = fieldsFor(s, registry, homeDir);
  if (!changes.command) throw new Error("Type the command the agent runs");
  const text = updateBotMd(state.base.text ?? "", changes);
  if (text !== state.base.text) await saveBotMd(bot.dir, text, state.base.text ?? null);
  const soul = state.soul.value();
  const memory = state.memory.value();
  if (soul !== (state.base.soul ?? "")) await writeFile(bot.dir, "SOUL.md", soul, state.base.soul ?? null);
  if (memory !== (state.base.memory ?? "")) await writeFile(bot.dir, "MEMORY.md", memory, state.base.memory ?? null);
  state.base = { text, soul, memory };
  state.saved = true;
  return text;
}

function pick(state, key) {
  return (v, cx) => { state.choice[key] = v; state.saved = false; cx.notify(); };
}

function agentRows(t, bot, state, registry) {
  const s = draft(state);
  const accounts = s.agent === "claude" || s.agent === "codex" ? accountsOf(parseRegistry(registry), s.agent) : [];
  const rows = [
    row(t, "Agent", "Which program the bot is.", segmented(t, "bot-settings-agent", AGENTS.map((a) => [a, AGENT_NAMES[a]]), s.agent, pick(state, "agent"))),
  ];
  if (s.agent === "other") {
    rows.push(row(t, "Command", "Run through sh, as it is.", field(t, "bot-settings-custom", state.inputs.custom)));
  } else {
    rows.push(row(t, "Model", "Empty: the agent's default.", field(t, "bot-settings-model", state.inputs.model)));
    if (s.agent !== "pi") {
      rows.push(row(t, "Effort", null, segmented(t, "bot-settings-effort", [["", "Default"], ...EFFORTS.map((e) => [e, e])], s.effort, pick(state, "effort"))));
    }
    if (accounts.length) {
      rows.push(row(t, "Account", "From Settings → Accounts.", segmented(t, "bot-settings-account",
        accounts.map((a) => [a.primary ? "" : a.id, a.name]), accounts.some((a) => a.id === s.account) ? s.account : "", pick(state, "account"))));
    }
    if (s.agent !== "pi") {
      rows.push(row(t, "Permissions", "Ask before acting, decide by itself, or full access (no sandbox).", segmented(t, "bot-settings-permissions", PERMS, s.permissions, pick(state, "permissions"))));
    }
  }
  rows.push(row(t, "Working folder", "Empty: the bot's own folder.", field(t, "bot-settings-cwd", state.inputs.cwd)));
  const command = buildCommand(s, registry, home());
  rows.push(row(t, "Final command", s.agent === "codex"
    ? "What the core runs. Codex bots can't draw pictures themselves: --disable image_generation."
    : "What the core runs for a new conversation.", mono(t, "bot-settings-command", command || "—")));
  return rows;
}

function editor(t, id, state) {
  return control(div().id(id).w_full().h(180).rounded(6).border_1().border_color(t.border).bg(t.background).p(6)
    .child(Textarea.new(state).w_full().h_full().text_size(12).text_color(t.foreground)));
}

export default {
  id: "settings",
  title: "Settings",
  order: 10,
  init(bot, ctx) {
    ctx.state.avatar = {};
    avatar.init(bot, { ...ctx, state: ctx.state.avatar });
    fill(bot, ctx.state);
  },
  render(bot, ctx) {
    const { t, state } = ctx;
    const registry = shared(KEY_ACCOUNTS) ?? null;
    const onSave = (_e, cx) => cx.spawn(async (next) => {
      try {
        await save(bot, state, registry, home());
        state.error = null;
        ctx.setNote("Saved. A new conversation uses it; a running one keeps what it started with.");
        ctx.reload();
      } catch (e) {
        state.error = String(e?.message ?? e);
      }
      next.notify();
    });
    const onRevert = (_e, cx) => { fill(bot, state); cx.notify(); };
    return v_flex().id("bot-settings").w_full().gap(2)
      .child(section(t, "Profile",
        h_flex().gap(16).items_start()
          .child(avatar.render(bot, { ...ctx, state: state.avatar }))
          .child(v_flex().flex_1().min_w(0)
            .child(row(t, "Name", "Shown in the list; any characters.", field(t, "bot-settings-name", state.inputs.name)))
            .child(row(t, "Purpose", "One line: what the bot is for.", field(t, "bot-settings-description", state.inputs.description)))
            .child(row(t, "Id", "The folder's name; never changes.", div().text_size(12.5).text_color(t.muted).child(bot.id))))))
      .child(section(t, "Agent", ...agentRows(t, bot, state, registry)))
      .child(section(t, "Soul and memory",
        div().text_size(11).text_color(t.dim).child("SOUL.md: who the bot is. MEMORY.md: what it remembers, one line per fact (the bot edits it too)."),
        div().pt(4).text_size(12).font_medium().child("SOUL.md"),
        editor(t, "bot-settings-soul", state.soul),
        div().pt(8).text_size(12).font_medium().child("MEMORY.md"),
        editor(t, "bot-settings-memory", state.memory)))
      .child(h_flex().pt(14).pb(6).gap(8).items_center()
        .child(button(t, "bot-settings-save", state.saved ? "Saved" : "Save", onSave, { primary: !state.saved, disabled: state.saved }))
        .when(!state.saved, (el) => el.child(button(t, "bot-settings-revert", "Revert", onRevert)))
        .when(Boolean(state.error), (el) => el.child(div().id("bot-settings-error").text_size(12).text_color(t.blocked).child(state.error))));
  },
  // Someone else changed the files (the bot, a hand edit) while nothing here was edited: show theirs.
  tick(bot, ctx, cx) {
    const { state } = ctx;
    if (state.saved && (bot.text !== state.base.text || bot.soul !== state.base.soul || bot.memory !== state.base.memory)) {
      release(state);
      fill(bot, state);
      cx.notify();
    }
  },
  close(bot, ctx) {
    release(ctx.state);
    avatar.close(bot, { ...ctx, state: ctx.state.avatar ?? {} });
  },
};
