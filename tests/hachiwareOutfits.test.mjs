import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/hachiwareOutfits.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const { effectiveHachiwareOutfit, setInstalledOutfits } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
);

const winter = { id: 'winter-outfit', name: 'Winter outfit', holidayDates: [[12, 24], [12, 25]] };

test('older settings automatically use data from an installed outfit on its local holiday dates', () => {
  const holiday = new Date(2026, 11, 24);
  assert.deepEqual(effectiveHachiwareOutfit({}, holiday), { id: 'classic', automatic: false });
  setInstalledOutfits([winter]);
  const settings = { hachiwareOutfit: 'classic' };
  for (const year of [2026, 2027]) {
    assert.deepEqual(effectiveHachiwareOutfit(settings, new Date(year, 11, 23, 23, 59)), { id: 'classic', automatic: false });
    assert.deepEqual(effectiveHachiwareOutfit(settings, new Date(year, 11, 24)), { id: 'winter-outfit', automatic: true });
    assert.deepEqual(effectiveHachiwareOutfit(settings, new Date(year, 11, 25, 23, 59)), { id: 'winter-outfit', automatic: true });
    assert.deepEqual(effectiveHachiwareOutfit(settings, new Date(year, 11, 26)), { id: 'classic', automatic: false });
  }
  assert.equal(settings.hachiwareOutfit, 'classic');
  setInstalledOutfits([]);
});

test('disabling holiday outfits and ordinary dates preserve manual outfit selection', () => {
  setInstalledOutfits([winter]);
  const december25 = new Date(2026, 11, 25);
  const january1 = new Date(2027, 0, 1);
  assert.deepEqual(effectiveHachiwareOutfit({ hachiwareHolidayOutfits: false }, december25), { id: 'classic', automatic: false });
  const manual = { hachiwareOutfit: 'winter-outfit', hachiwareHolidayOutfits: false };
  assert.deepEqual(effectiveHachiwareOutfit(manual, december25), { id: 'winter-outfit', automatic: false });
  assert.deepEqual(effectiveHachiwareOutfit({ ...manual, hachiwareHolidayOutfits: true }, january1), { id: 'winter-outfit', automatic: false });
  assert.deepEqual(effectiveHachiwareOutfit({ hachiwareOutfit: 'missing' }, january1), { id: 'classic', automatic: false });
});
