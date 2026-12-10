import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(
  new URL("../src/mouseRest.ts", import.meta.url),
  "utf8",
);
const js = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
  },
}).outputText;
const {
  DEFAULT_MOUSE_REST_SECONDS,
  MIN_MOUSE_REST_SECONDS,
  MAX_MOUSE_REST_SECONDS,
  MOUSE_REST_NEVER_SECONDS,
  MOUSE_IDLE_REST_SECONDS,
  normalizeMouseRestSeconds,
} = await import(
  `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`
);

test("defaults to 4 seconds and is longer than the old 1.35s desk activity window", () => {
  assert.equal(DEFAULT_MOUSE_REST_SECONDS, 4);
  assert.ok(DEFAULT_MOUSE_REST_SECONDS > 1.35);
});

test("undefined and non-finite values fall back to the default", () => {
  assert.equal(normalizeMouseRestSeconds(undefined), DEFAULT_MOUSE_REST_SECONDS);
  assert.equal(normalizeMouseRestSeconds(Number.NaN), DEFAULT_MOUSE_REST_SECONDS);
  assert.equal(normalizeMouseRestSeconds(Number.POSITIVE_INFINITY), DEFAULT_MOUSE_REST_SECONDS);
});

test("clamps into the supported range", () => {
  assert.equal(MIN_MOUSE_REST_SECONDS, 0.5);
  assert.equal(MAX_MOUSE_REST_SECONDS, 30);
  assert.equal(normalizeMouseRestSeconds(0), MIN_MOUSE_REST_SECONDS);
  assert.equal(normalizeMouseRestSeconds(-5), MOUSE_REST_NEVER_SECONDS);
  assert.equal(normalizeMouseRestSeconds(120), MAX_MOUSE_REST_SECONDS);
  assert.equal(normalizeMouseRestSeconds(8), 8);
});

test("the never-stand sentinel is preserved", () => {
  assert.equal(MOUSE_REST_NEVER_SECONDS, -1);
  assert.equal(normalizeMouseRestSeconds(-1), MOUSE_REST_NEVER_SECONDS);
  // The idle chin-rest threshold must stay below the 28s idle-sleep cutoff.
  assert.ok(MOUSE_IDLE_REST_SECONDS > 0 && MOUSE_IDLE_REST_SECONDS < 28);
});
