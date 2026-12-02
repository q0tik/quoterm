// QUOTERM: the mod's calls out: its helpers and where the core keeps its
// config. Only `generate` runs an image agent.
import { appHome } from "herdr";
import { runSh } from "./sh.js";
import { HELPERS } from "./mod.js";

// The helper stops the agent at 4 minutes, as Orca does; this is the backstop.
export const GENERATE_TIMEOUT_MS = 5 * 60 * 1000;

const helper = (name) => `${appHome()}/${HELPERS}/${name}`;

function jsonLines(stdout) {
  return String(stdout ?? "").split("\n").flatMap((line) => {
    try {
      const value = JSON.parse(line);
      return value && typeof value === "object" ? [value] : [];
    } catch {
      return [];
    }
  });
}

/** One picture: the prompt goes to the helper on stdin (exec has no stdin of its own). */
export async function generate({ provider, prompt, variants, previews, account, description }) {
  const pipe = 'printf "%s" "$1" | sh "$2" "$3" "$4" "$5" "$6" "$7"';
  try {
    const args = [helper("generate.sh"), provider, variants, previews, account ?? "", description ?? ""];
    const r = await runSh(["-c", pipe, "sh", prompt, ...args], { timeout: GENERATE_TIMEOUT_MS });
    return jsonLines(r.stdout).pop() ?? { ok: false, error: "failed", detail: r.stderr.trim().slice(0, 300) };
  } catch (error) {
    return { ok: false, error: "failed", detail: String(error?.message ?? error).slice(0, 300) };
  }
}

/** avatar.sh: list, keep, use, restore, drop, unset, adopt. */
export async function files(args) {
  try {
    const r = await runSh([helper("avatar.sh"), ...args.map(String)]);
    return { ok: r.code === 0, lines: jsonLines(r.stdout) };
  } catch {
    return { ok: false, lines: [] };
  }
}
