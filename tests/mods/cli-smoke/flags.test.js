// scripts/cli-smoke/flags.mjs: the flags the mods pass to claude, codex and
// agy, read from the helpers and the bots' command, checked against --help.
import "../bots/stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const f = await import("../../../scripts/cli-smoke/flags.mjs");
const { buildCommand, PERMISSIONS } = await import("../../../defaults/mods/bots/lib/botfiles.js");
const defaults = new URL("../../../defaults/", import.meta.url);

// Help texts in the three CLIs' formats: commander (claude), clap (codex), Go's flag (agy).
const CLAUDE = `Usage: claude [options] [command] [prompt]

Options:
  --effort <level>                      Effort level for the current session
                                        (low, medium, high, xhigh, max)
  --model <model>                       Model for the current session.
  --permission-mode <mode>              Permission mode to use for the session
                                        (choices: "acceptEdits", "auto",
                                        "bypassPermissions", "manual")
  -p, --print                           Print response and exit
  --safe-mode                           Start with all customizations off
  -h, --help                            Display help for command

Commands:
  auth                                  Manage authentication
`;
const CODEX = `Usage: codex [OPTIONS] [PROMPT]

Commands:
  exec        Run Codex non-interactively
  app-server  [experimental] Run the app server

Options:
  -c, --config <key=value>
          Override a configuration value (e.g. model="o3")

  -s, --sandbox <SANDBOX_MODE>
          Select the sandbox policy

          [possible values: read-only, workspace-write, danger-full-access]

  -a, --ask-for-approval <APPROVAL_POLICY>
          Configure when the model requires human approval

          Possible values:
          - on-request: The model decides when to ask the user for approval
          - never:      Never ask for user approval

      --disable <FEATURE>
          Disable a feature (repeatable)

      --no-daemon
          Run without the daemon
`;
const AGY = `Usage of agy:
  --mode                          Set the agent execution mode for this session (accept-edits, auto, plan)
  --model                         Model for the current CLI session
  -p                              Short alias for --print
  --log-file                      Override CLI log file path

Available subcommands:
  models          List available models
`;
const FEATURES = "image_generation                         stable             true\nview_image  stable  true\n";
const helps = {
  "claude --help": CLAUDE,
  "codex --help": CODEX,
  "codex features list": FEATURES,
  "agy --help": AGY,
};

test("shell words stop at redirects and keep quoted and $( ) words whole", () => {
  assert.deepEqual(f.shellWords(`-p --safe-mode <"$dir/in" >"$out" 2>/dev/null &`), ["-p", "--safe-mode"]);
  assert.deepEqual(f.shellWords(`-c 'model_reasoning_effort="low"' -C "$tmp/run" -`), ["-c", `'model_reasoning_effort="low"'`, "-C", `"$tmp/run"`, "-"]);
  assert.deepEqual(f.shellWords(`-p "$(cat "$tmp/prompt.txt")" --output-format stream-json)`), ["-p", `"$(cat "$tmp/prompt.txt")"`, "--output-format", "stream-json"]);
  assert.deepEqual(f.shellWords(`-c a=b app-server >"$out" 2>/dev/null &`), ["-c", "a=b", "app-server"]);
});

test("every helper call the check reads is still in the helpers", () => {
  for (const call of f.HELPER_CALLS) {
    const calls = f.helperCalls(readFileSync(new URL(call.file, defaults), "utf8"), call);
    assert.ok(calls.length > 0, `${call.file}: no ${call.cli} call (update HELPER_CALLS)`);
    for (const c of calls) assert.ok(c.args.length > 0, `${call.file}:${c.line}: an empty argv`);
  }
});

test("a helper's flags: a continued line is one call, values and subcommands told apart", () => {
  const src = 'x=1\n  "$BIN" exec --json -s read-only \\\n    -C "$tmp/run" -\n';
  const [call] = f.helperCalls(src, { cli: "codex", start: /"\$BIN"/ });
  assert.equal(call.line, 2);
  const uses = f.usesOf("codex", call.args, "gen.sh:2");
  assert.deepEqual(uses.map((u) => [u.help.join(" "), u.sub ?? u.flag, u.value]), [
    ["--help", "exec", undefined],
    ["exec --help", "--json", null],
    ["exec --help", "-s", "read-only"],
    ["exec --help", "-C", null],
  ]);
});

test("the bots' command: env prefixes skipped, the CLI's flags and values", () => {
  const uses = f.argvUses(["env", "-u", "XDG_CONFIG_HOME", "CODEX_HOME=/x", "codex", "--no-daemon", "-a", "on-request", "--disable", "image_generation"], "bots");
  assert.deepEqual(uses.map((u) => [u.cli, u.flag, u.value]), [["codex", "--no-daemon", null], ["codex", "-a", "on-request"], ["codex", "--disable", "image_generation"]]);
});

test("known flags and listed values pass", () => {
  const uses = [
    ...f.argvUses(["claude", "--model", "haiku", "--effort", "high", "--permission-mode", "manual", "-p", "--safe-mode", "--version"], "t"),
    ...f.argvUses(["codex", "-c", "a=b", "--no-daemon", "-s", "workspace-write", "-a", "on-request", "--disable", "image_generation", "app-server"], "t"),
    ...f.argvUses(["agy", "--mode", "auto", "-p", "/usage", "--log-file", "x", "models"], "t"),
  ];
  assert.deepEqual(f.check(uses, helps), []);
});

test("a flag the CLI dropped, a value it no longer takes, a missing subcommand or feature: each named with where we pass it", () => {
  const problems = f.check([
    ...f.argvUses(["claude", "--safe-mod3"], "claude-usage.sh:36"),
    ...f.argvUses(["claude", "--permission-mode", "untrusted"], "bot ask"),
    ...f.argvUses(["codex", "-a", "untrusted", "--disable", "image_gen", "server"], "bot ask"),
    { cli: "codex", help: ["--help"], sub: "app-servr", from: "limits" },
    ...f.argvUses(["agy", "--mode", "yolo"], "bot full"),
  ], helps);
  assert.deepEqual(problems, [
    "claude: unknown flag --safe-mod3 (`claude --help` doesn't list it; claude-usage.sh:36)",
    'claude: --permission-mode doesn\'t take `untrusted` (choices: acceptEdits, auto, bypassPermissions, manual; bot ask)',
    "codex: -a doesn't take `untrusted` (choices: on-request, never; bot ask)",
    "codex: no feature `image_gen` for --disable (`codex features list`; bot ask)",
    "codex: no subcommand `app-servr` in `codex --help` (limits)",
    "agy: --mode doesn't take `yolo` (choices: accept-edits, auto, plan; bot full)",
  ]);
});

test("a help that couldn't be read fails the flags that need it", () => {
  const problems = f.check(f.argvUses(["codex", "exec", "--json"], "gen"), { "codex --help": CODEX });
  assert.deepEqual(problems, ["codex: `codex exec --help` gave no help (gen)"]);
});

test("every command the bots mod builds parses into its CLI's flags", () => {
  for (const agent of ["claude", "codex", "agy"]) {
    for (const permissions of PERMISSIONS) {
      const command = buildCommand({ agent, permissions, model: "m", effort: "high" });
      const uses = f.argvUses(command.split(" "), agent);
      assert.ok(uses.length > 0 && uses.every((u) => u.cli === agent && u.flag?.startsWith("-")), `${command}`);
    }
  }
});

test("the helps a run needs: each once, codex features when a feature is turned off", () => {
  const uses = [...f.argvUses(["codex", "--disable", "x", "exec", "--json"], "t"), ...f.argvUses(["codex", "-m", "y"], "t")];
  assert.deepEqual(f.helpsNeeded(uses), [["codex", ["--help"]], ["codex", ["features", "list"]], ["codex", ["exec", "--help"]]]);
});
