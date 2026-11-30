// The New bot window: name, id, purpose, agent and model, account. Create makes
// the folder of §11.1 with createBot (bot.md with the built command, SOUL.md,
// MEMORY.md, AGENTS.md and the links) and opens the new bot's card.
import { div } from "gpui-kit";
import { h_flex, v_flex, InputState } from "gpui-base";
import { closeOverlay, home, shared, theme } from "herdr";
import { AGENTS, botsRoot, buildCommand, createBot, defaultBody, fieldsFor } from "../lib/botfiles.js";
import { idFrom } from "../lib/extras.js";
import { accountsOf, parseRegistry, KEY_ACCOUNTS } from "../lib/registry.js";
import { openWindow } from "../lib/windows.js";
import { button, field, iconButton, mono, row, segmented } from "./kit.js";
import { openCard } from "./card.js";

export const NEW = { kind: "window", key: "bots-new", width: 640, height: 0.7 };
const NAMES = { claude: "Claude", codex: "Codex", agy: "Antigravity", pi: "Pi" };

/** Opens the New bot window (not from render). */
export const openNewBot = (sleep = null) => openWindow({ mod: "bots", ...NEW, props: { new: true } }, sleep);

/** The new bot's settings from the form. */
export function formOf(state) {
  return {
    name: state.inputs.name.value().trim(),
    id: state.idEdited ? state.inputs.id.value().trim() : idFrom(state.inputs.name.value()),
    description: state.inputs.description.value().trim(),
    model: state.inputs.model.value().trim(),
    agent: state.agent,
    account: state.account,
    effort: "",
    permissions: "ask",
    cwd: "",
  };
}

/** Makes the bot; resolves its id. Throws a message for people. */
export async function create(state, registry, homeDir, root) {
  const f = formOf(state);
  if (!f.name) throw new Error("Give the bot a name");
  if (!f.id) throw new Error("Give it an id: a-z, 0-9 and -, the folder's name");
  await createBot(root, f.id, fieldsFor(f, registry, homeDir), defaultBody(f.name));
  return f.id;
}

export class NewBotScreen {
  init(p) {
    this.overlay = p.overlay ?? null;
    const st = { agent: "claude", account: "", idEdited: false, error: null, busy: false };
    const input = (placeholder) => InputState.new({ placeholder });
    st.inputs = { name: input("[CTO] Kolyamba"), id: input("cto"), description: input("What the bot is for"), model: input("default") };
    st.inputs.name.on("change", (_e, cx) => {
      if (!st.idEdited) st.inputs.id.set_value?.(idFrom(st.inputs.name.value()));
      cx.notify();
    });
    st.inputs.id.on("change", (_e, cx) => { st.idEdited = st.inputs.id.value() !== idFrom(st.inputs.name.value()); cx.notify(); });
    st.inputs.model.on("change", (_e, cx) => cx.notify());
    this.state = st;
  }

  close() {
    for (const s of Object.values(this.state.inputs)) s.release?.();
  }

  render() {
    const t = theme();
    const st = this.state;
    const registry = shared(KEY_ACCOUNTS) ?? null;
    const f = formOf(st);
    const accounts = f.agent === "claude" || f.agent === "codex" ? accountsOf(parseRegistry(registry), f.agent) : [];
    const pick = (key) => (v, cx) => { st[key] = v; if (key === "agent") st.account = ""; cx.notify(); };
    const onCreate = (_e, cx) => cx.spawn(async (next) => {
      st.busy = true;
      st.error = null;
      next.notify();
      try {
        const id = await create(st, registry, home(), await botsRoot());
        if (this.overlay) closeOverlay(this.overlay);
        await openCard(id, "settings", (ms) => next.sleep(ms));
      } catch (e) {
        st.error = String(e?.message ?? e);
      }
      st.busy = false;
      next.notify();
    });
    return v_flex().id("bots-new").size_full().bg(t.popover ?? t.background).text_color(t.foreground).text_size(13)
      .child(h_flex().flex_none().px(18).pt(16).pb(6).items_center()
        .child(div().flex_1().text_size(16).font_semibold().child("New bot"))
        .child(iconButton(t, "bots-new-close", "mods/workspace-chrome/x.svg", "Close", () => this.overlay && closeOverlay(this.overlay))))
      .child(div().id("bots-new-body").flex_1().min_h(0).overflow_y_scrollbar().child(v_flex().px(18).py(6)
        .child(row(t, "Name", "Any characters, as in the list.", field(t, "bots-new-name", st.inputs.name)))
        .child(row(t, "Id", "Made from the name; correct it if you like. a-z 0-9 -, the folder's name; it never changes.", field(t, "bots-new-id", st.inputs.id)))
        .child(row(t, "Purpose", "One line: what the bot is for.", field(t, "bots-new-description", st.inputs.description)))
        .child(row(t, "Agent", null, segmented(t, "bots-new-agent", AGENTS.filter((a) => a !== "other").map((a) => [a, NAMES[a]]), f.agent, pick("agent"))))
        .child(row(t, "Model", "Empty: the agent's default.", field(t, "bots-new-model", st.inputs.model)))
        .when(accounts.length > 0, (el) => el.child(row(t, "Account", "From Settings → Accounts.",
          segmented(t, "bots-new-account", accounts.map((a) => [a.primary ? "" : a.id, a.name]), f.account, pick("account")))))
        .child(row(t, "Final command", "Permissions, effort and the rest are in the card's Settings.", mono(t, "bots-new-command", buildCommand(f, registry, home()))))))
      .child(h_flex().flex_none().px(18).py(12).gap(8).items_center().border_t(1).border_color(t.border)
        .child(div().id("bots-new-error").flex_1().min_w(0).text_size(12).text_color(t.blocked).child(st.error ?? ""))
        .child(button(t, "bots-new-create", st.busy ? "Creating…" : "Create", onCreate, { primary: true, disabled: st.busy || !f.name })));
  }
}
