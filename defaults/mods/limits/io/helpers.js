import { appHome, exec, shared } from "herdr";
import { runSh } from "./sh.js";
import { KEY_BINDINGS, codexBinding, sessionReadResult } from "../lib/session-binding.js";
import { MOD } from "../lib/mod.js";

const SPEND_HELPER_DEADLINE_MS = 15 * 1000;
const SESSION_HELPER_DEADLINE_MS = 15 * 1000;
const SESSION_MODE_BY_APP = { "claude-code": "claude", codex: "codex" };
const CLAUDE_MODE = SESSION_MODE_BY_APP["claude-code"];
const NO_SESSION = { session: null, choices: null, manual: false };

/** The core's command, in one place for this mod: Quoterm's core is `qc`; a core
 *  from before its rename answers only to `hc`. The app runs the core it found
 *  for either name; a program that can't start as `qc` is tried as `hc`. */
export const CLI = "qc";
export const OLD_CLI = "hc";
export const core = (args, run = exec) => run(CLI, args).catch(() => run(OLD_CLI, args));

const helperPath = (helper) => `${appHome()}/mods/${MOD}/${helper}`;
const folderName = (cwd) => (cwd ?? "").split("/").pop();

export function runProviderHelper(p) {
  const args = [helperPath(p.helper), ...(p.args ?? [])];
  return p.kind === "spend" ? runSh(args, { timeout: SPEND_HELPER_DEADLINE_MS }) : runSh(args);
}

function bindingFor(app, terminal, pid) {
  if (app !== "codex") return null;
  return codexBinding(shared(KEY_BINDINGS), terminal, pid, shared("patchbay.chat.bindings"), shared("patchbay.sessions")?.boot);
}

// QUOTERM: `accountDirs` per mode ("claude", "codex"): the folders of a CLI's
// accounts, when it has several; the helper names the one the agent is on.
export async function readTerminalSession(terminal, { accountDirs = {}, numbers = true } = {}) {
  try {
    const info = JSON.parse((await core(["get", terminal])).stdout);
    const app = SESSION_MODE_BY_APP[info.status?.app];
    const pid = info.foreground?.pid;
    const dirs = accountDirs[app] ?? [];
    if (!app || !pid || (!numbers && app !== CLAUDE_MODE && dirs.length === 0)) return NO_SESSION;
    const binding = bindingFor(app, terminal, pid);
    const args = [helperPath("helpers/session.sh"), app, String(pid)];
    if (app === CLAUDE_MODE) args.push(...(binding ? [binding.id, binding.identity] : []), ...dirs);
    else if (dirs.length > 0) args.push(binding?.id ?? "", binding?.identity ?? "", ...dirs);
    else if (binding) args.push(binding.id, binding.identity);
    const result = await runSh(args, { timeout: SESSION_HELPER_DEADLINE_MS });
    return { ...sessionReadResult(result, app, binding, pid, folderName(info.cwd)), app };
  } catch {
    return NO_SESSION;
  }
}
