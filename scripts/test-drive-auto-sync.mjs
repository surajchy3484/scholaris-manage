import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = fs.readFileSync("src/lib/drive-auto-sync.ts", "utf8");
const output = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exports = {};
vm.runInNewContext(output, { exports });

let visible = true;
let intervalCallback;
let intervalDelay = 0;
let clearedTimer;
const listeners = new Set();
let calls = 0;
const runtime = {
  isVisible: () => visible,
  onVisibilityChange: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  setInterval: (callback, delay) => {
    intervalCallback = callback;
    intervalDelay = delay;
    return "timer-1";
  },
  clearInterval: (timer) => {
    clearedTimer = timer;
  },
};

const stop = exports.startDriveAutoSync(() => calls++, runtime);
assert.equal(calls, 1, "starts immediately while visible");
assert.equal(intervalDelay, 120_000, "keeps the two-minute interval");
intervalCallback();
assert.equal(calls, 2, "runs again on the interval while visible");
visible = false;
intervalCallback();
assert.equal(calls, 2, "does not sync while hidden");
for (const listener of listeners) listener();
assert.equal(calls, 2, "does not sync on a hidden-tab visibility event");
visible = true;
for (const listener of listeners) listener();
assert.equal(calls, 3, "resumes immediately when the page becomes visible");
stop();
assert.equal(clearedTimer, "timer-1", "clears the interval on cleanup");
assert.equal(listeners.size, 0, "removes the visibility listener on cleanup");

console.log(
  "PASS: automatic sync runs immediately, repeats every 2 minutes, resumes on visibility, and cleans up.",
);