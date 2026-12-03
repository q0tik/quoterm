// Import from Orca (§2.3): a fake ~/.orca/bots with secrets and links next to
// the bot's own files. Only the soul, memory, skills and avatar come across.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, existsSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { byId, draw, fakeCx, finish, host, nodeOf, resetHost, texts } from "./stubs/host.mjs";

const bf = await import("../../../defaults/mods/bots/lib/botfiles.js");
const orca = await import("../../../defaults/mods/bots/import/orca.js");
const { default: Bots } = await import("../../../defaults/mods/bots/main.js");
const SCRIPT = new URL("../../../defaults/mods/bots/import/copy.sh", import.meta.url).pathname;

let home, root, orcaBots;
function files(dir) {
  const out = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : out.push(relative(dir, p)); } };
  walk(dir);
  return out.sort();
}

beforeEach(async () => {
  resetHost();
  home = mkdtempSync(join(tmpdir(), "bots-import-"));
  Object.assign(host, { home, appHome: join(home, ".config/quoterm"), env: { XDG_CONFIG_HOME: "" } });
  mkdirSync(host.appHome, { recursive: true });
  bf.resetRoot();
  root = await bf.botsRoot();
  orcaBots = join(home, ".orca/bots");
  // An Orca bot as Orca keeps it, plus everything that must not come across.
  const qa = join(orcaBots, "qa");
  mkdirSync(join(qa, "memory/journal"), { recursive: true });
  mkdirSync(join(qa, "skills/e2e-tests"), { recursive: true });
  mkdirSync(join(qa, ".agents/skills"), { recursive: true });
  mkdirSync(join(qa, "reports"), { recursive: true });
  writeFileSync(join(qa, "bot.json"), JSON.stringify({ id: "e583", name: "[QA] Август", agent: "codex", avatar: "upload:1" }));
  writeFileSync(join(qa, "SOUL.md"), "Я Август, тестировщик.\n");
  writeFileSync(join(qa, "MEMORY.md"), "- факт\n");
  writeFileSync(join(qa, "avatar.png"), "PNG");
  writeFileSync(join(qa, "AGENTS.md"), "orca's own\n");
  writeFileSync(join(qa, "CLAUDE.md"), "@AGENTS.md\n");
  writeFileSync(join(qa, "memory/journal/2026-11-27.md"), "день\n");
  writeFileSync(join(qa, "memory/.env"), "API_KEY=secret\n");
  writeFileSync(join(qa, "memory/github-token.txt"), "ghp_secret\n");
  writeFileSync(join(qa, "skills/e2e-tests/SKILL.md"), "# e2e\n");
  writeFileSync(join(qa, "skills/e2e-tests/auth.json"), "{\"token\":\"x\"}\n");
  writeFileSync(join(qa, "skills/e2e-tests/id_ed25519"), "KEY\n");
  writeFileSync(join(qa, "reports/r.md"), "report\n");
  mkdirSync(join(home, "secret-place"), { recursive: true });
  writeFileSync(join(home, "secret-place/creds"), "nope\n");
  symlinkSync(join(home, "secret-place"), join(qa, "memory/linked"));
  symlinkSync(join(home, "secret-place/creds"), join(qa, "memory/notes.md"));
  // A second, plain bot, and a folder that isn't a bot.
  const bot = join(orcaBots, "bot-2");
  mkdirSync(bot, { recursive: true });
  writeFileSync(join(bot, "bot.json"), JSON.stringify({ name: "[assistant] Крисс", agent: "claude" }));
  writeFileSync(join(bot, "SOUL.md"), "Крисс.\n");
  symlinkSync(join(home, "secret-place/creds"), join(bot, "MEMORY.md"));
  mkdirSync(join(orcaBots, "group-it"), { recursive: true });
});

test("Orca's bots are listed with what each brings, read only", async () => {
  const before = files(orcaBots);
  const list = await orca.listOrca(root);
  assert.deepEqual(list.map((b) => [b.id, b.name, b.agent]), [["bot-2", "[assistant] Крисс", "claude"], ["qa", "[QA] Август", "codex"]]);
  assert.deepEqual(list[1].has, { soul: true, memory: true, avatar: true, memoryFiles: 1, skills: 1 }, "Markdown memory only");
  assert.equal(list[1].taken, false);
  assert.deepEqual(files(orcaBots), before, "Orca's folder isn't touched");
});

test("importing copies SOUL, MEMORY, memory/, skills and the avatar; never secrets, links or Orca's own files", async () => {
  const qa = (await orca.listOrca(root)).find((b) => b.id === "qa");
  const r = await orca.importOne(qa, root, SCRIPT);
  const dir = join(root, "qa");
  assert.equal(r.dir, dir);
  assert.deepEqual(r.copied.sort(), [".agents/skills/e2e-tests/SKILL.md", "MEMORY.md", "SOUL.md", "avatar.png", "memory/journal/2026-11-27.md"]);
  assert.equal(readFileSync(join(dir, "SOUL.md"), "utf8"), "Я Август, тестировщик.\n");
  assert.equal(readFileSync(join(dir, "avatar.png"), "utf8"), "PNG");
  const all = files(dir).join("\n");
  for (const bad of [".env", "github-token", "auth.json", "id_ed25519", "creds", "notes.md", "linked", "reports", "bot.json"]) assert.ok(!all.includes(bad), `${bad} came across:\n${all}`);
  assert.doesNotMatch(readFileSync(join(dir, "AGENTS.md"), "utf8"), /orca's own/, "Orca's AGENTS.md stays in Orca");
  const b = bf.parseBotMd(readFileSync(join(dir, "bot.md"), "utf8"));
  assert.equal(b.error, null);
  assert.deepEqual(b.fields, { name: "[QA] Август", command: "codex --dangerously-bypass-approvals-and-sandbox --no-daemon --disable image_generation", agent: "codex", permissions: "inherit" });
  assert.equal((await orca.listOrca(root)).find((b) => b.id === "qa").taken, true, "now it's in Quoterm");
  await assert.rejects(orca.importOne(qa, root, SCRIPT), /already a bot/);
});

test("the import window: the warning, the list, a choice, Import; the bots then show in the panel, not running", async () => {
  host.props = { import: true, overlay: "o9" };
  const view = new Bots();
  const cx = fakeCx();
  view.init(host.props, cx);
  await finish(cx);
  let t = nodeOf(draw(view, cx));
  assert.ok(texts(byId(t, "bots-import-apart")).join("").includes("keeps its memory apart from Orca"));
  assert.ok(texts(t).includes("SOUL · MEMORY · memory/ (1) · 1 skill · avatar"), texts(t).join("|"));
  assert.equal(byId(t, "bots-import-go").handlers.on_click, undefined, "nothing chosen: Import is off");
  for (const id of ["qa", "bot-2"]) byId(nodeOf(draw(view, cx)), `bots-import-${id}`).handlers.on_click({}, cx);
  t = nodeOf(draw(view, cx));
  assert.ok(texts(t).includes("Import 2"));
  const go = fakeCx();
  view.screen.run = ((orig) => (c) => orig.call(view.screen, c, SCRIPT))(view.screen.run);
  byId(t, "bots-import-go").handlers.on_click({}, go);
  await finish(go);
  t = nodeOf(draw(view, cx));
  assert.deepEqual(texts(byId(t, "bots-import-result")), [
    "Imported [assistant] Крисс: 1 file, skipped: 1 file",
    "Imported [QA] Август: 5 files, skipped: 6 files",
    "[assistant] Крисс, left in Orca: MEMORY.md",
    "[QA] Август, left in Orca: memory/.env, memory/github-token.txt, memory/linked, memory/notes.md, skills/e2e-tests/auth.json, skills/e2e-tests/id_ed25519",
  ], "what's left in Orca, by name");
  assert.ok(existsSync(join(root, "bot-2/bot.md")));
  assert.equal(readFileSync(join(root, "bot-2/MEMORY.md"), "utf8"), "# Memory\n", "a MEMORY.md that is a link isn't followed");
  // The panel lists them from their folders, though nothing of them runs.
  host.props = { place: "left" };
  host.layout = { id: "root", children: [{ id: "sidebar", size: { px: 268 }, children: [{ id: "sidebar-lists", children: [{ id: "bots" }, { id: "spaces" }] }] }] };
  const panel = new Bots();
  const pcx = fakeCx();
  panel.init(host.props, pcx);
  await panel.readFolders(root);
  const p = nodeOf(draw(panel, pcx));
  assert.ok(byId(p, "bot-qa") && byId(p, "bot-bot-2"), "both in the panel");
  assert.ok(texts(p).includes("[QA] Август") && texts(p).includes("[assistant] Крисс"));
  const clickCx = fakeCx();
  byId(p, "bot-qa").handlers.on_click({}, clickCx);
  await finish(clickCx);
  assert.deepEqual(host.overlays.at(-1), { mod: "bots", kind: "window", key: "bot-card", width: 900, height: 0.9, props: { bot: "qa", tab: "settings" } }, "a bot not running opens its card");
});

test("bots.import-<folder> (for agents: herdr-app do) imports that Orca bot and opens its card; bots.card-<id> opens a card", async () => {
  host.props = { place: "left" };
  host.layout = { id: "root", children: [{ id: "sidebar", size: { px: 268 }, children: [{ id: "sidebar-lists", children: [{ id: "bots" }, { id: "spaces" }] }] }] };
  host.appHome = join(home, "app");
  mkdirSync(join(host.appHome, "mods/bots/import"), { recursive: true });
  writeFileSync(join(host.appHome, "mods/bots/import/copy.sh"), readFileSync(SCRIPT));
  const panel = new Bots();
  const cx = fakeCx();
  panel.init(host.props, cx);
  await panel.command("import-qa", cx);
  assert.ok(existsSync(join(root, "qa/SOUL.md")));
  assert.deepEqual(host.overlays.at(-1).props, { bot: "qa", tab: "settings" });
  await panel.command("import-nobody", cx);
  assert.match(host.notes.at(-1).body, /no Orca bot nobody/);
  await panel.command("card-qa", cx);
  await panel.command("import", cx);
  assert.deepEqual(host.overlays.slice(-2).map((o) => o.key), ["bot-card", "bots-import"]);
  host.shared["quoterm.bots"] = { enabled: true, place: "right" };
  const before = host.overlays.length;
  await panel.command("import", cx);
  assert.equal(host.overlays.length, before, "only the copy where the bots show answers");
});

test("with no bots copy on screen, the copy the app starts for bots.card-<id> (mod.json commands) opens the card wherever the panel is, then closes", async () => {
  const manifest = JSON.parse(readFileSync(new URL("../../../defaults/mods/bots/mod.json", import.meta.url), "utf8"));
  assert.deepEqual(manifest.commands, ["card-*", "open-*", "new", "import", "import-*"]);
  for (const choice of [{ enabled: false }, { enabled: true, place: "right" }, { enabled: true, place: "left" }]) {
    host.shared["quoterm.bots"] = choice;
    host.props = { command: "card-qa.soul", overlay: "o7" };
    const before = host.overlays.length;
    const runner = new Bots();
    const cx = fakeCx();
    runner.init(host.props, cx);
    await finish(cx);
    assert.equal(host.overlays.length, before + 1, JSON.stringify(choice));
    assert.deepEqual(host.overlays.at(-1), { mod: "bots", kind: "window", key: "bot-card", width: 900, height: 0.9, props: { bot: "qa", tab: "soul" } });
    assert.equal(host.closed.at(-1), "o7", "it closes itself");
    assert.deepEqual(texts(nodeOf(draw(runner))), [], "it draws nothing");
  }
});

test("the panel waits between looks when the bots' folder can't be watched (no busy loop)", async () => {
  host.props = { place: "left" };
  host.watch = () => Promise.reject(new Error("no such folder"));
  const panel = new Bots();
  const cx = fakeCx();
  const waits = [];
  let reads = 0;
  panel.readFolders = async () => { reads += 1; };
  cx.sleep = (ms) => { waits.push(ms); return reads > 3 ? new Promise(() => {}) : Promise.resolve(); };
  panel.watchFolders(cx);
  await finish({ pending: cx.pending.splice(0).map((p) => Promise.race([p, new Promise((r) => setTimeout(r, 100))])) });
  assert.ok(reads >= 3, `read ${reads} times`);
  assert.ok(waits.filter((ms) => ms === 0).length === 0, `no 0 ms waits: ${waits}`);
  assert.ok(waits.filter((ms) => ms === 15000).length >= 2 * (reads - 1), `a poll's wait after each failed watch: ${waits}`);
});

test("import copies only what it knows: secrets by file name stay in Orca and are named; memory pictures and harmless skill names come across", async () => {
  const qa = join(orcaBots, "qa");
  // The review's secret names, in memory/ and in a skill.
  writeFileSync(join(qa, "memory/.credentials.json"), '{"claudeAiOauth":"x"}');
  writeFileSync(join(qa, "memory/api_key.md"), "sk-secret\n");
  for (const f of ["oauth.json", "session.json", "api_key.txt", ".credentials.json", "github-token.json", ".env.local"]) writeFileSync(join(qa, "skills/e2e-tests", f), "secret\n");
  // PR #20 round 1: these came across. Names that speak of a secret, and anything hidden (.aws/, .git-credentials).
  for (const f of ["credentials.json", ".git-credentials", "token.txt", "password.txt", "secrets.env"]) writeFileSync(join(qa, "skills/e2e-tests", f), "secret\n");
  mkdirSync(join(qa, "skills/e2e-tests/.aws"), { recursive: true });
  writeFileSync(join(qa, "skills/e2e-tests/.aws/credentials"), "[default]\naws_secret_access_key=x\n");
  // Hidden with a harmless name: still left (a dotfile or a dot folder is where logins live).
  writeFileSync(join(qa, "skills/e2e-tests/.npmrc"), "//registry/:_authToken=x\n");
  mkdirSync(join(qa, "skills/e2e-tests/.cache"), { recursive: true });
  writeFileSync(join(qa, "skills/e2e-tests/.cache/notes.md"), "x\n");
  // Pictures in memory come across; other kinds don't.
  mkdirSync(join(qa, "memory/files/posthog"), { recursive: true });
  writeFileSync(join(qa, "memory/files/posthog/replay.jpg"), "JPG");
  writeFileSync(join(qa, "memory/files/chart.PNG"), "PNG");
  writeFileSync(join(qa, "memory/raw.json"), "{}");
  // Skills whose folder names merely sound like secrets are skills.
  for (const name of ["authoring", "session-notes", "tokenizer"]) {
    mkdirSync(join(qa, "skills", name), { recursive: true });
    writeFileSync(join(qa, "skills", name, "SKILL.md"), `# ${name}\n`);
  }
  writeFileSync(join(qa, "skills/session-notes/session.md"), "notes\n");
  const b = (await orca.listOrca(root)).find((x) => x.id === "qa");
  assert.equal(b.has.memoryFiles, 4, "Markdown and pictures in memory/ (names are checked when copying)");
  const r = await orca.importOne(b, root, SCRIPT);
  assert.deepEqual(r.copied.sort(), [
    ".agents/skills/authoring/SKILL.md", ".agents/skills/e2e-tests/SKILL.md", ".agents/skills/session-notes/SKILL.md",
    ".agents/skills/session-notes/session.md", ".agents/skills/tokenizer/SKILL.md",
    "MEMORY.md", "SOUL.md", "avatar.png",
    "memory/files/chart.PNG", "memory/files/posthog/replay.jpg", "memory/journal/2026-11-27.md",
  ]);
  assert.deepEqual(r.skipped.sort(), [
    "memory/.credentials.json", "memory/.env", "memory/api_key.md", "memory/github-token.txt", "memory/linked", "memory/notes.md", "memory/raw.json",
    "skills/e2e-tests/.aws/credentials", "skills/e2e-tests/.cache/notes.md", "skills/e2e-tests/.credentials.json", "skills/e2e-tests/.env.local", "skills/e2e-tests/.git-credentials", "skills/e2e-tests/.npmrc",
    "skills/e2e-tests/api_key.txt", "skills/e2e-tests/auth.json", "skills/e2e-tests/credentials.json",
    "skills/e2e-tests/github-token.json", "skills/e2e-tests/id_ed25519", "skills/e2e-tests/oauth.json", "skills/e2e-tests/password.txt",
    "skills/e2e-tests/secrets.env", "skills/e2e-tests/session.json", "skills/e2e-tests/token.txt",
  ]);
  const all = files(join(root, "qa")).join("\n");
  for (const bad of [".credentials", "credentials", "api_key", "oauth.json", "session.json", "auth.json", "id_ed25519", ".env", "token.txt", "token.json", "password", "secrets", ".aws", "raw.json", "creds"]) assert.ok(!all.includes(bad), `${bad} came across:\n${all}`);
});

test("already in Quoterm: the import's own id (My_Bot is my-bot), not the folder's name", async () => {
  const d = join(orcaBots, "My_Bot");
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "bot.json"), JSON.stringify({ name: "Mine", agent: "claude" }));
  mkdirSync(join(root, "my-bot"), { recursive: true });
  writeFileSync(join(root, "my-bot/bot.md"), "---\nname: Mine\ncommand: claude\n---\n");
  const b = (await orca.listOrca(root)).find((x) => x.folder === "My_Bot");
  assert.equal(b.id, "my-bot");
  assert.equal(b.taken, true);
});

test("\"token\" in a name: code and Markdown come across (tokenizer.py), data files and bare names stay in Orca", async () => {
  const qa = join(orcaBots, "qa");
  const code = ["tokenizer.py", "tokens.js", "token_count.ts", "tokenize.rs", "token.go", "refresh-token.sh", "token-budget.md"];
  const secrets = ["github_token.json", "token.txt", "token", "my_token", "token.yaml", "access-token", ".git-credentials"];
  for (const f of [...code, ...secrets]) writeFileSync(join(qa, "skills/e2e-tests", f), "x\n");
  const b = (await orca.listOrca(root)).find((x) => x.id === "qa");
  const r = await orca.importOne(b, root, SCRIPT);
  for (const f of code) assert.ok(r.copied.includes(`.agents/skills/e2e-tests/${f}`), `${f} is code: copied\n${r.copied.join("\n")}`);
  for (const f of secrets) assert.ok(r.skipped.includes(`skills/e2e-tests/${f}`), `${f} stays in Orca\n${r.skipped.join("\n")}`);
  const all = files(join(root, "qa")).join("\n");
  for (const bad of secrets) assert.ok(!all.split("\n").some((p) => p.endsWith(`/${bad}`)), `${bad} came across:\n${all}`);
});
