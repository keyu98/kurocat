import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

function transpile(path) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  return ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
}

const moduleUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
const market = moduleUrl(transpile('../src/hachiwareMarket.ts'));
const outfits = transpile('../src/hachiwareOutfits.ts').replace("'./hachiwareMarket'", JSON.stringify(market));
const { effectiveHachiwareOutfit, missingOfficialOutfits, officialOutfitAction, setInstalledOutfits, updatableOfficialOutfits }
  = await import(moduleUrl(outfits));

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

test('market actions and update-all only target outdated installed outfits', () => {
  const remote = { id: 'raincoat', name: 'Raincoat', version: 2, sha256: 'new' };
  const installed = { ...remote, version: 1, sha256: 'old' };
  assert.equal(officialOutfitAction(remote, undefined), 'download');
  assert.equal(officialOutfitAction(remote, installed), 'update');
  assert.equal(officialOutfitAction(remote, { ...remote }), 'current');
  assert.equal(officialOutfitAction(remote, { ...remote, version: 1 }), 'update');
  assert.equal(officialOutfitAction(remote, { ...installed, version: 3 }), 'ahead');

  const catalog = [remote, { id: 'christmas', name: 'Christmas', version: 1, sha256: 'xmas' }];
  const owned = [installed, { id: 'christmas', name: 'Christmas', version: 1, sha256: 'xmas' }];
  assert.deepEqual(updatableOfficialOutfits(catalog, owned).map(({ id }) => id), ['raincoat']);
  assert.deepEqual(updatableOfficialOutfits(catalog, []), []);
  assert.deepEqual(missingOfficialOutfits(catalog, owned), []);
  assert.deepEqual(missingOfficialOutfits(catalog, [owned[1]]).map(({ id }) => id), ['raincoat']);
});
