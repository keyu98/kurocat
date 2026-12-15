import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/downloadProgress.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const { clampPercent, formatByteProgress, formatByteSize, setProgressBar } = await import(
  `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
);

test('download percentage clamps to 0..100 and rejects unknown sizes', () => {
  assert.equal(clampPercent(0, 2000), 0);
  assert.equal(clampPercent(512, 2000), 25.6);
  assert.equal(clampPercent(3000, 2000), 100);
  assert.equal(clampPercent(512, 0), null);
  assert.equal(clampPercent(512, null), null);
  assert.equal(clampPercent(512, undefined), null);
  assert.equal(clampPercent(-1, 2000), null);
});

test('byte progress formats KiB/MiB with and without total size', () => {
  assert.equal(formatByteSize(512), '0.5 KiB');
  assert.equal(formatByteSize(1536 * 1024), '1.50 MiB');
  assert.equal(formatByteSize(-10), '0.0 KiB');
  assert.equal(formatByteProgress(512 * 1024, 2 * 1024 * 1024), '25% · 512.0 KiB / 2.00 MiB');
  assert.equal(formatByteProgress(512 * 1024, null), '512.0 KiB');
});

test('setProgressBar toggles determinate and indeterminate states', () => {
  const fill = { style: { width: '' } };
  const bar = {
    hidden: true,
    attrs: new Map(),
    classList: {
      values: new Set(),
      toggle(name, on) { if (on) this.values.add(name); else this.values.delete(name); },
    },
    querySelector: () => fill,
    setAttribute(name, value) { this.attrs.set(name, value); },
    removeAttribute(name) { this.attrs.delete(name); },
  };
  setProgressBar(bar, 42.5);
  assert.equal(bar.hidden, false);
  assert.equal(bar.attrs.get('aria-valuenow'), '42.5');
  assert.equal(fill.style.width, '42.5%');
  assert.equal(bar.classList.values.has('indeterminate'), false);

  setProgressBar(bar, null);
  assert.equal(bar.attrs.has('aria-valuenow'), false);
  assert.equal(bar.classList.values.has('indeterminate'), true);
});
