import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const MOD = join(HERE, "..", "..", "..", "..", "defaults", "mods", "bots", "avatar");
export const FAKE = join(HERE, "fake-cli");

function chunk(kind, body) {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([Buffer.from(kind), body])) >>> 0);
  return Buffer.concat([head, Buffer.from(kind), body, tail]);
}

/** An RGB PNG: a `width`×`height` field of one colour with a 2-pixel border of another. */
export function png(width, height, inside = [40, 200, 190], edge = [255, 0, 0]) {
  const rows = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x += 1) {
      const c = x < 2 || y < 2 || x >= width - 2 || y >= height - 2 ? edge : inside;
      row.set(c, 1 + x * 3);
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}

/** Width and height from a PNG's header; null for anything else. */
export function pngSize(bytes) {
  if (bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return null;
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

// Every scratch folder goes when the test file's process ends, pass or fail
// (rm doesn't follow the links to the mod inside them).
const made = [];
process.on("exit", () => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});
export function scratch(name) {
  const dir = mkdtempSync(join(tmpdir(), `qt-avatar-${name}-`));
  made.push(dir);
  return dir;
}

/** A scratch HOME, a log folder for the fake CLIs and the picture they "make". */
export function world(image = png(1024, 1024)) {
  const root = scratch("w");
  const home = join(root, "home");
  const log = join(root, "log");
  for (const d of [home, log]) mkdirSync(d, { recursive: true });
  const picture = join(root, "made.png");
  writeFileSync(picture, image);
  const bot = join(root, "bots", "cto");
  return { root, home, log, picture, bot, variants: join(bot, "avatars"), previews: join(root, "app", "data", "bot-avatar", "preview", "cto") };
}

export const calls = (w) => {
  try {
    return readFileSync(join(w.log, "calls"), "utf8").split("\n").filter(Boolean).length;
  } catch {
    return 0;
  }
};

export function generate(w, provider, prompt, { account, mode, env = {} } = {}) {
  const args = [join(MOD, "helpers", "generate.sh"), provider, w.variants, w.previews, ...(account ? [account] : [])];
  const r = spawnSync("sh", args, {
    input: prompt,
    encoding: "utf8",
    timeout: 60000,
    env: {
      PATH: `${FAKE}:${process.env.PATH}`, HOME: w.home, TMPDIR: w.root, FAKE_LOG: w.log, FAKE_IMAGE: w.picture,
      ...(mode ? { FAKE_MODE: mode } : {}), ...env,
    },
  });
  const line = r.stdout.trim().split("\n").pop();
  return { ...r, result: line ? JSON.parse(line) : null };
}

export function avatar(args, env = {}) {
  const r = spawnSync("sh", [join(MOD, "helpers", "avatar.sh"), ...args], { encoding: "utf8", env: { ...process.env, ...env } });
  return { ...r, lines: r.stdout.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) };
}
