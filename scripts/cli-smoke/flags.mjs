// The flags Quoterm passes to claude, codex and agy, and whether the installed
// CLIs still know them (their own --help). Pure: no processes, no files; the
// caller hands in the sources and the help texts.
//
// Two sources of flags:
// - argv the app builds (the bots mod's buildCommand), given as arrays;
// - the shell helpers the mods run (limits, avatars), read from their source
//   at the calls listed in HELPER_CALLS, so a changed helper is checked as it
//   is now, not as this file remembers it.

/** Where the mods' shell helpers start a CLI. `start` marks the binary; what follows on that line (and its `\` continuations) is its argv. */
export const HELPER_CALLS = [
  { file: "mods/limits/helpers/claude-usage.sh", cli: "claude", start: /"\$CLAUDE"/ },
  { file: "mods/limits/helpers/codex-limits.sh", cli: "codex", start: /"\$CODEX"/ },
  { file: "mods/limits/helpers/codex-account.sh", cli: "codex", start: /"\$CODEX"/ },
  { file: "mods/limits/helpers/agy-limits.sh", cli: "agy", start: /(?:^|[\s!])ask(?= )/ },
  { file: "mods/bots/avatar/helpers/generate.sh", cli: "codex", start: /"\$BIN"(?= exec )/ },
  { file: "mods/bots/avatar/helpers/generate.sh", cli: "agy", start: /"\$BIN"(?= -p )/ },
];

/** Subcommands we pass, per CLI, and the help that lists the flags after them. */
export const SUBCOMMANDS = {
  claude: {},
  codex: { exec: ["exec", "--help"], "app-server": ["app-server", "--help"] },
  agy: { models: ["models", "--help"] },
};

// Every CLI answers these, listed in its help or not.
const VERSION_FLAGS = new Set(["--version", "-V", "--help", "-h"]);

/** Help texts the check reads: `<cli> <args>` → text. */
export const helpKey = (cli, args) => [cli, ...args].join(" ");

// ------------------------------------------------------------ shell argv

/**
 * Words of a shell line from `from` on, quotes kept, until an unquoted
 * redirect, pipe, `&`, `;` or a `)` that closes nothing. Good enough for the
 * helpers' one-command lines, not a shell.
 */
export function shellWords(line) {
  const words = [];
  let word = "";
  const open = []; // '"' inside double quotes, "(" inside $( )
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    const top = open[open.length - 1];
    if (c === "'" && top !== '"') {
      const end = line.indexOf("'", i + 1);
      const stop = end < 0 ? line.length : end;
      word += line.slice(i, stop + 1);
      i = stop;
      continue;
    }
    if (c === "$" && line[i + 1] === "(") { open.push("("); word += "$("; i += 1; continue; }
    if (c === '"') {
      if (top === '"') open.pop();
      else open.push('"');
      word += c;
      continue;
    }
    if (top === "(" && c === "(") { open.push("("); word += c; continue; }
    if (top === "(" && c === ")") { open.pop(); word += c; continue; }
    if (top) { word += c; continue; }
    if (/\s/.test(c)) { if (word) words.push(word); word = ""; continue; }
    if ("<>|&;)".includes(c)) {
      if (/^\d+$/.test(word) && (c === "<" || c === ">")) word = ""; // 2>/dev/null
      break;
    }
    word += c;
  }
  if (word) words.push(word);
  return words;
}

/** The argv after the binary at each HELPER_CALLS place in `source` (one file's text). */
export function helperCalls(source, call) {
  const lines = String(source).split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = call.start.exec(lines[i].trimStart());
    if (!m) continue;
    const first = i + 1;
    let text = lines[i].trimStart().slice(m.index + m[0].length);
    while (text.trimEnd().endsWith("\\") && i + 1 < lines.length) {
      text = `${text.trimEnd().slice(0, -1)} ${lines[i + 1].trim()}`;
      i += 1;
    }
    out.push({ line: first, args: shellWords(text) });
  }
  return out;
}

const isFlag = (w) => /^-{1,2}[A-Za-z0-9?]/.test(w);
const isShellExpr = (w) => /[$'"`]/.test(w);

/**
 * The flags (and subcommands) an argv uses: `[{ help, flag, value } | { help, sub }]`,
 * `help` being the args of the help that must know it. `args` is what comes
 * after the binary. A word after a flag is its value unless it is a known
 * subcommand; a value that is a shell expression is not checked.
 */
export function usesOf(cli, args, from) {
  const subs = SUBCOMMANDS[cli] ?? {};
  let help = ["--help"];
  const uses = [];
  for (let i = 0; i < args.length; i += 1) {
    const w = args[i];
    if (w === "-" || w === "--") continue;
    if (isFlag(w)) {
      const [flag, inline] = w.startsWith("--") && w.includes("=") ? [w.slice(0, w.indexOf("=")), w.slice(w.indexOf("=") + 1)] : [w, null];
      let value = inline;
      const next = args[i + 1];
      if (value == null && next != null && !isFlag(next) && next !== "-" && !(next in subs)) { value = next; i += 1; }
      uses.push({ cli, help, flag, value: value == null || isShellExpr(value) ? null : value, from });
      continue;
    }
    if (w in subs) {
      uses.push({ cli, help, sub: w, from });
      help = subs[w];
    }
  }
  return uses;
}

/** An argv the app builds (`env VAR=x` prefixes skipped): its CLI and uses. */
export function argvUses(argv, from) {
  let i = 0;
  if (argv[0] === "env") {
    i = 1;
    while (i < argv.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i]) || argv[i] === "-u" || argv[i - 1] === "-u")) i += 1;
  }
  const cli = argv[i];
  return usesOf(cli, argv.slice(i + 1), from);
}

// ------------------------------------------------------------ help texts

// An option's line: two or more spaces, then -x or --name (clap, commander, Go's flag).
const OPTION_LINE = /^\s{1,10}-{1,2}[A-Za-z0-9?]/;

/** The option a help line declares: its spellings (`-s`, `--sandbox`). */
function spellings(line) {
  const head = line.trim().split(/\s{2,}/)[0];
  return head.split(/[\s,]+/).filter((t) => isFlag(t)).map((t) => t.replace(/[=<[].*$/, ""));
}

/** Each option of a help text: `{ names, block }`, block = its line and description. */
export function options(help) {
  const lines = String(help ?? "").split("\n");
  const out = [];
  let cur = null;
  for (const line of lines) {
    if (OPTION_LINE.test(line)) {
      cur = { names: spellings(line), block: line };
      out.push(cur);
    } else if (cur && (/^\s/.test(line) || line === "")) {
      cur.block += `\n${line}`;
    } else {
      cur = null;
    }
  }
  return out;
}

/** The values an option's description lists as the only ones (choices), or null when it lists none. */
export function choicesIn(block) {
  const lists = [];
  const choices = /\(choices:([^)]*)\)/.exec(block);
  if (choices) lists.push(...choices[1].split(",").map((s) => s.trim().replace(/^"|"$/g, "")));
  const possible = /\[possible values:([^\]]*)\]/.exec(block);
  if (possible) lists.push(...possible[1].split(",").map((s) => s.trim()));
  if (/Possible values:/.test(block)) {
    for (const m of block.matchAll(/^\s*- ([A-Za-z0-9_-]+)(?::|\s|$)/gm)) lists.push(m[1]);
  }
  for (const m of block.matchAll(/\(([A-Za-z][\w-]*(?:\s*[,|]\s*[A-Za-z][\w-]*)+)\)/g)) {
    lists.push(...m[1].split(/\s*[,|]\s*/));
  }
  return lists.length ? lists : null;
}

/** Whether a help text lists `name` as a subcommand: an indented line starting with it. */
export const listsSubcommand = (help, name) => new RegExp(`^\\s+${name.replace(/[-]/g, "\\-")}(\\s|,|$)`, "m").test(String(help ?? ""));

/** Codex's feature names (`codex features list`: one per line, the name first). */
export const featuresOf = (text) => new Set(String(text ?? "").split("\n").map((l) => l.trim().split(/\s+/)[0]).filter(Boolean));

/**
 * Checks each use against the help texts (`helps`: helpKey → text, or null
 * when that help couldn't be read). Returns the problems, one line each,
 * saying which flag, where we pass it and what the CLI said instead.
 */
export function check(uses, helps) {
  const problems = [];
  const seen = new Set();
  for (const u of uses) {
    const key = helpKey(u.cli, u.help);
    const id = `${key}|${u.flag ?? ""}|${u.sub ?? ""}|${u.value ?? ""}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const help = helps[key];
    if (help == null) {
      problems.push(`${u.cli}: \`${key}\` gave no help (${u.from})`);
      continue;
    }
    if (VERSION_FLAGS.has(u.flag)) continue; // the run asks every CLI for its --version first
    if (u.sub) {
      if (!listsSubcommand(help, u.sub)) problems.push(`${u.cli}: no subcommand \`${u.sub}\` in \`${key}\` (${u.from})`);
      continue;
    }
    const opt = options(help).find((o) => o.names.includes(u.flag));
    if (!opt) {
      problems.push(`${u.cli}: unknown flag ${u.flag} (\`${key}\` doesn't list it; ${u.from})`);
      continue;
    }
    if (u.value == null) continue;
    if (u.cli === "codex" && (u.flag === "--disable" || u.flag === "--enable")) {
      const features = helps[helpKey("codex", ["features", "list"])];
      if (features != null && !featuresOf(features).has(u.value)) problems.push(`codex: no feature \`${u.value}\` for ${u.flag} (\`codex features list\`; ${u.from})`);
      continue;
    }
    const choices = choicesIn(opt.block);
    if (choices && !choices.includes(u.value)) problems.push(`${u.cli}: ${u.flag} doesn't take \`${u.value}\` (choices: ${choices.join(", ")}; ${u.from})`);
  }
  return problems;
}

/** The help texts `uses` need: `[cli, args]` pairs, each once (plus codex features when --disable is used). */
export function helpsNeeded(uses) {
  const out = new Map();
  for (const u of uses) {
    out.set(helpKey(u.cli, u.help), [u.cli, u.help]);
    if (u.cli === "codex" && (u.flag === "--disable" || u.flag === "--enable")) out.set(helpKey("codex", ["features", "list"]), ["codex", ["features", "list"]]);
  }
  return [...out.values()];
}
