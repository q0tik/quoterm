// Bun names each bundled source in a comment by its path from the folder it
// ran in (`// ../../orca-pixel-office/pixel-office-v4/plugin/engine/world.ts`).
// build.ts names them from the plugin (`// @plugin/engine/world.ts`) or from
// this repository instead, so the bundle, and `--check`, are the same wherever
// the two checkouts are and wherever it runs.
import { relative, resolve } from "node:path";

/**
 * `text` with Bun's source comments named from `plugin` (the plugin's
 * `plugin/` folder) or `repo` (this repository); `cwd` is where Bun ran.
 * @param {string} text @param {string} plugin @param {string} repo @param {string} [cwd]
 */
export function placeless(text, plugin, repo, cwd = process.cwd()) {
  return text.replace(/^\/\/ (\S+\.ts)$/gm, (line, path) => {
    const full = resolve(cwd, path);
    const under = (base) => {
      const rel = relative(resolve(cwd, base), full);
      return rel && !rel.startsWith("..") && !rel.startsWith("/") ? rel : null;
    };
    const fromPlugin = under(plugin);
    if (fromPlugin) return `// @plugin/${fromPlugin}`;
    const fromRepo = under(repo);
    return fromRepo ? `// ${fromRepo}` : line;
  });
}
