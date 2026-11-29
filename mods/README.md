# Quoterm mods

Mods Quoterm keeps in the repo but does not build into the app. Herdr's built-in mods live in `defaults/mods/`: they
ship inside the binary and Herdr rewrites them in `~/.config/herdr-app/mods/` on every start. The mods here are
optional extras, installed per machine.

Each folder is a whole project (its README, LICENSE, tests); the mod itself is the folder Herdr loads, linked into the
app home:

```sh
ln -s "$PWD/mods/<name>/mods/<name>" ~/.config/herdr-app/mods/<name>
```

Herdr follows the link. It writes `gpui-kit.d.ts` and `jsconfig.json` into the folder it loads (ignored by git). Edits
reach a running window on the next change in `~/.config/herdr-app/mods/` (Herdr may not see edits made inside the link), for
example `touch -h ~/.config/herdr-app/mods/<name>`.

| Mod | Upstream | What changed |
|---|---|---|
| `herdr-caffeinate` | [Lapis0875/herdr-caffeinate](https://github.com/Lapis0875/herdr-caffeinate) 0.1.0, MIT | The chip and the menu look like Herdr's status bar and context menu; tests: `cd mods/herdr-caffeinate && npm test` |
