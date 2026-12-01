// QUOTERM: the core's command in the limits mod: `qc`, and `hc` for a core
// from before the rename (or an app that runs the core only as `hc`).
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const { CLI, OLD_CLI, core } = await import("../../../defaults/mods/limits/io/helpers.js");

test("the core is asked as qc first", async () => {
  const runs = [];
  const r = await core(["get", "t1"], async (bin, args) => { runs.push([bin, ...args]); return { code: 0, stdout: "{}" }; });
  assert.deepEqual([CLI, OLD_CLI], ["qc", "hc"]);
  assert.deepEqual(runs, [["qc", "get", "t1"]]);
  assert.equal(r.code, 0);
});

test("a core that can't start as qc is asked as hc", async () => {
  const runs = [];
  const r = await core(["get", "t1"], async (bin, args) => {
    runs.push([bin, ...args]);
    if (bin === "qc") throw new Error("cannot run qc: No such file or directory");
    return { code: 0, stdout: '{"cwd":"/x"}' };
  });
  assert.deepEqual(runs, [["qc", "get", "t1"], ["hc", "get", "t1"]]);
  assert.equal(r.stdout, '{"cwd":"/x"}');
});
