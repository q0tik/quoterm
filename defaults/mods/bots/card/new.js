// The New bot window: name, id, purpose, agent and model, account, and an
// optional avatar (the card's block, drawn into a draft folder until the bot
// exists). Create makes the folder of §11.1 with createBot (bot.md with the
// built command, SOUL.md, MEMORY.md, AGENTS.md and the links), moves the avatar
// drawn here into it and opens the new bot's card.
//
// Props: `{ new: true, name?, description? }` fill the form. Commands to an open
// window: `bots.new.create`, `bots.new.avatar-<command>` (avatar/view.js).
import { div } from "gpui-kit";
import { h_flex, v_flex, InputState } from "gpui-base";
import { checking, closeOverlay, home, nextCommand, notify, shared, theme } from "herdr";
import { AGENTS, botsRoot, buildCommand, createBot, defaultBody, fieldsFor } from "../lib/botfiles.js";
import { idFrom } from "../lib/extras.js";
import { accountsOf, parseRegistry, KEY_ACCOUNTS } from "../lib/registry.js";
import { openWindow } from "../lib/windows.js";
import { button, field, iconButton, mono, row, segmented } from "./kit.js";
import { openCard } from "./card.js";
import * as avatar from "../avatar/view.js";

export const NEW = { kind: "window", key: "bots-new", width: 720, height: 0.9 };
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

/** Makes the bot; resolves its id. Throws a message for people. The avatar drawn
 *  in the form (if any) moves into the new folder; a failed move only says so. */
export async function create(state, registry, homeDir, root) {
  const f = formOf(state);
  if (!f.name) throw new Error("Give the bot a name");
  if (!f.id) throw new Error("Give it an id: a-z, 0-9 and -, the folder's name");
  await createBot(root, f.id, fieldsFor(f, registry, homeDir), defaultBody(f.name));
  const moved = await avatar.adopt(state.avatar?.state.avatar, `${root}/${f.id}`);
  if (!moved.ok) notify({ title: "Bots", body: `Made ${f.name}, but its avatar stayed in the New bot window: draw it again in the card.`, level: "error" });
  return f.id;
}

export class NewBotScreen {
  init(p, cx) {
    this.overlay = p.overlay ?? null;
    const st = { agent: "claude", account: "", idEdited: false, error: null, busy: false };
    const input = (placeholder, value = "") => InputState.new({ placeholder, value: typeof value === "string" ? value : "" });
    st.inputs = { name: input("[CTO] Kolyamba", p.name), id: input("cto", idFrom(typeof p.name === "string" ? p.name : "")), description: input("What the bot is for", p.description), model: input("default") };
    st.inputs.name.on("change", (_e, cx) => {
      if (!st.idEdited) st.inputs.id.set_value?.(idFrom(st.inputs.name.value()));
      cx.notify();
    });
    st.inputs.id.on("change", (_e, cx) => { st.idEdited = st.inputs.id.value() !== idFrom(st.inputs.name.value()); cx.notify(); });
    st.inputs.description.on("change", (_e, cx) => { st.avatar.state.avatar.follow(st.inputs.description.value()); cx.notify(); });
    st.inputs.model.on("change", (_e, cx) => cx.notify());
    // The avatar block, on the draft folder; it reads the pictures there and never draws on its own.
    st.avatar = { t: theme(), state: {}, reload: () => {} };
    avatar.init(this.avatarBot(st), st.avatar);
    this.state = st;
    if (checking() || !cx) return;
    cx.spawn(async (next) => {
      await avatar.openDraft(st.avatar.state.avatar);
      next.notify();
    });
    cx.spawn(async (next) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "new.create") await this.create(next);
        else if (c.startsWith("new.avatar-")) await avatar.command(this.avatarBot(st), st.avatar, c.slice("new.avatar-".length), next);
        next.notify();
      }
    });
  }

  /** The bot as the avatar block sees it: the draft folder, the name and purpose typed so far. */
  avatarBot(st) {
    return avatar.draftBot({ name: st.inputs.name.value().trim(), description: st.inputs.description.value().trim() });
  }

  async create(next) {
    const st = this.state;
    if (st.busy || st.avatar.state.avatar?.busy) return;
    st.busy = true;
    // No picture starts while the bot is made: it would cost a generation and land in a draft about to move.
    st.avatar.locked = true;
    st.error = null;
    next.notify();
    try {
      const id = await create(st, shared(KEY_ACCOUNTS) ?? null, home(), await botsRoot());
      // The card opens first, and this window goes a moment later: closing a copy of
      // the mod in the tick another opens strands the new one's work ("Loading…").
      await openCard(id, "settings", (ms) => next.sleep(ms));
      await next.sleep(150);
      if (this.overlay) closeOverlay(this.overlay);
    } catch (e) {
      st.error = String(e?.message ?? e);
    }
    st.busy = false;
    st.avatar.locked = false;
  }

  close() {
    for (const s of Object.values(this.state.inputs)) s.release?.();
    this.state.avatar.state.avatar?.text?.release?.();
  }

  render() {
    const t = theme();
    const st = this.state;
    const registry = shared(KEY_ACCOUNTS) ?? null;
    const f = formOf(st);
    const accounts = f.agent === "claude" || f.agent === "codex" ? accountsOf(parseRegistry(registry), f.agent) : [];
    const pick = (key) => (v, cx) => { st[key] = v; if (key === "agent") st.account = ""; cx.notify(); };
    const onCreate = (_e, cx) => cx.spawn(async (next) => {
      await this.create(next);
      next.notify();
    });
    const drawing = Boolean(st.avatar.state.avatar?.busy);
    st.avatar.t = t;
    return v_flex().id("bots-new").size_full().bg(t.popover ?? t.background).text_color(t.foreground).text_size(13)
      .child(h_flex().flex_none().px(18).pt(16).pb(6).items_center()
        .child(div().flex_1().text_size(16).font_semibold().child("New bot"))
        .child(iconButton(t, "bots-new-close", "mods/workspace-chrome/x.svg", "Close", () => this.overlay && closeOverlay(this.overlay))))
      .child(div().id("bots-new-body").flex_1().min_h(0).overflow_y_scrollbar().child(v_flex().px(18).py(6)
        .child(row(t, "Name", "Any characters, as in the list.", field(t, "bots-new-name", st.inputs.name)))
        .child(row(t, "Id", "Made from the name; correct it if you like. a-z 0-9 -, the folder's name; it never changes.", field(t, "bots-new-id", st.inputs.id)))
        .child(row(t, "Purpose", "One line: what the bot is for.", field(t, "bots-new-description", st.inputs.description)))
        // Optional, and drawn only on a press: a bot can be made without one and get it in its card.
        .child(row(t, "Avatar", "Optional; also later in the card. Drawn only when you press Generate.",
          div().id("bots-new-avatar").child(avatar.render(this.avatarBot(st), st.avatar))))
        .child(row(t, "Agent", null, segmented(t, "bots-new-agent", AGENTS.filter((a) => a !== "other").map((a) => [a, NAMES[a]]), f.agent, pick("agent"))))
        .child(row(t, "Model", "Empty: the agent's default.", field(t, "bots-new-model", st.inputs.model)))
        .when(accounts.length > 0, (el) => el.child(row(t, "Account", "From Settings → Accounts.",
          segmented(t, "bots-new-account", accounts.map((a) => [a.primary ? "" : a.id, a.name]), f.account, pick("account")))))
        .child(row(t, "Final command", "Permissions, effort and the rest are in the card's Settings.", mono(t, "bots-new-command", buildCommand(f, registry, home()))))))
      .child(h_flex().flex_none().px(18).py(12).gap(8).items_center().border_t(1).border_color(t.border)
        .child(div().id("bots-new-error").flex_1().min_w(0).text_size(12).text_color(t.blocked).child(st.error ?? ""))
        .when(drawing && !st.error, (el) => el.child(div().flex_none().text_size(12).text_color(t.dim).child("Create when the picture is ready")))
        .child(button(t, "bots-new-create", st.busy ? "Creating…" : "Create", onCreate, { primary: true, disabled: st.busy || drawing || !f.name })));
  }
}
