import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const MOD = join(HERE, "..", "..", "..", "defaults", "mods", "limits");
export const NOW = 1793779000;

export function read(name) {
  return JSON.stringify(JSON.parse(readFileSync(join(HERE, "fixtures", name), "utf8")));
}

export function claudeReply(rateLimits, extra = {}) {
  return JSON.stringify({
    type: "control_response",
    response: { subtype: "success", request_id: "t", response: { subscription_type: "max", rate_limits: rateLimits, ...extra } },
  });
}

// QUOTERM: macOS checks a new executable the first time it runs, which can
// take longer than the 2 s the helpers give lsof and pgrep. A fake tool is
// run once as it is written, so a test measures the helper, not that check.
export function writeTool(path, text) {
  writeFileSync(path, text, { mode: 0o755 });
  spawnSync(path, [], { stdio: "ignore", timeout: 15000 });
}
