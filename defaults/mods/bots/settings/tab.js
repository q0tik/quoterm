// The card's Settings tab (plan §4.2): Profile (avatar, name, purpose) and Agent
// (agent, model, effort, account from Settings → Accounts, permissions, working
// folder, and the final command the core will run). Saving writes bot.md
// (§11.1) and AGENTS.md; the core reads them fresh, so a change applies to the
// next conversation. SOUL.md and MEMORY.md have their own tab (soul.js).
import { div } from "gpui-kit";
import { h_flex, v_flex, InputState } from "gpui-base";
import { home, shared } from "herdr";
import { AGENTS, EFFORTS, buildCommand, fieldsFor, followsSettings, saveBotMd, updateBotMd } from "../lib/botfiles.js";
import { accountsOf, parseRegistry, KEY_ACCOUNTS } from "../lib/registry.js";
import { field, mono, row, saveBar, section, segmented } from "../card/kit.js";
import * as avatar from "../avatar/view.js";

const AGENT_NAMES = { claude: "Claude", codex: "Codex", agy: "Antigravity", pi: "Pi", other: "Other" };
// "Settings" follows Settings → Agents (its default: full access); Accept edits is Claude's only.
const PERMS = [["inherit", "Settings"], ["ask", "Ask"], ["accept-edits", "Accept edits"], ["auto", "Auto"], ["full", "Full access (YOLO)"]];
const permsOf = (agent) => PERMS.filter(([p]) => p !== "accept-edits" || agent === "claude");
const TEXTS = ["name", "description", "model", "cwd", "custom"];

/** The settings being edited, from the inputs and choices. */
export function draft(state) {
  const s = { ...state.choice };
  for (const k of TEXTS) s[k] = state.inputs[k].value();
  // A mode the agent picked now doesn't have (Accept edits is Claude's): Ask, as shown.
  if (!permsOf(s.agent).some(([p]) => p === s.permissions)) s.permissions = "ask";
  return s;
}

function input(value, placeholder, onChange) {
  const st = InputState.new({ placeholder, value });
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
  state.choice = { agent: s.agent, effort: s.effort, permissions: s.permissions, account: s.account };
  state.base = { text: bot.text };
  state.saved = true;
  state.error = null;
}

/** Frees the text states. */
function release(state) {
  for (const st of Object.values(state.inputs ?? {})) st?.release?.();
}

/** Saves the draft to bot.md, only if nobody changed it meanwhile. */
export async function save(bot, state, registry, homeDir) {
  const s = draft(state);
  if (!s.name.trim()) throw new Error("A bot needs a name");
  const changes = fieldsFor(s, registry, homeDir);
  if (!changes.command) throw new Error("Type the command the agent runs");
  const text = updateBotMd(state.base.text ?? "", changes);
  if (text !== state.base.text) await saveBotMd(bot.dir, text, state.base.text ?? null);
  state.base = { text };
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
      rows.push(row(t, "Permissions", "Settings: as Settings → Agents says for this agent, and changes with it. Or the bot's own: ask before acting, accept edits, decide by itself, or full access (no sandbox, no questions).",
        segmented(t, "bot-settings-permissions", permsOf(s.agent), s.permissions, pick(state, "permissions"))));
      // bot.md's command as it is now: one written by hand (more than plain words, or
      // another program) keeps its own flags until it's saved from here.
      const saved = bot.settings;
      if (saved.permissions === "inherit" && saved.agent === s.agent && !followsSettings({ agent: saved.agent, command: saved.custom })) {
        rows.push(row(t, "", null, div().id("bot-settings-own-command").text_size(12).text_color(t.dim)
          .child("Own command: Settings → Agents flags don't apply to it.")));
      }
    }
  }
  rows.push(row(t, "Working folder", "Empty: the bot's own folder.", field(t, "bot-settings-cwd", state.inputs.cwd)));
  const command = buildCommand(s, registry, home());
  // First, so it shows without scrolling: exactly what a new conversation runs.
  rows.unshift(row(t, "Final command", s.agent === "codex"
    ? "What the core runs. Codex bots can't draw pictures themselves: --disable image_generation."
    : "What the core runs for a new conversation.", mono(t, "bot-settings-command", command || "—")));
  return rows;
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
    const onRevert = (_e, cx) => { release(state); fill(bot, state); cx.notify(); };
    return v_flex().id("bot-settings").w_full().gap(2)
      .child(saveBar(t, "bot-settings", state, onSave, onRevert))
      .child(section(t, "Profile",
        h_flex().gap(16).items_start()
          .child(avatar.render(bot, { ...ctx, state: state.avatar }))
          .child(v_flex().flex_1().min_w(0)
            .child(row(t, "Name", "Shown in the list; any characters.", field(t, "bot-settings-name", state.inputs.name)))
            .child(row(t, "Purpose", "One line in the bot list; other bots read it to know whom to ask. The character goes in SOUL.", field(t, "bot-settings-description", state.inputs.description)))
            .child(row(t, "Id", "The folder's name; never changes.", div().text_size(12.5).text_color(t.muted).child(bot.id))))))
      .child(section(t, "Agent", ...agentRows(t, bot, state, registry)));
  },
  // Someone else changed the files (the bot, a hand edit) while nothing here was edited: show theirs.
  tick(bot, ctx, cx) {
    const { state } = ctx;
    avatar.tick?.(bot, { ...ctx, state: state.avatar }, cx);
    if (state.saved && bot.text !== state.base.text) {
      release(state);
      fill(bot, state);
      cx.notify();
    }
  },
  /** `avatar-<name>`: the avatar block's command (Generate, Undo, choose-<n>, …). */
  command(bot, ctx, name, cx) {
    if (!name.startsWith("avatar-")) return undefined;
    return avatar.command(bot, { ...ctx, state: ctx.state.avatar }, name.slice("avatar-".length), cx);
  },
  close(bot, ctx) {
    release(ctx.state);
    avatar.close(bot, { ...ctx, state: ctx.state.avatar ?? {} });
  },
};
