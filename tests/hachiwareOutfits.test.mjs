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
const downloadProgress = moduleUrl(transpile('../src/downloadProgress.ts'));
const outfits = transpile('../src/hachiwareOutfits.ts')
  .replace("'./hachiwareMarket'", JSON.stringify(market))
  .replace("'./downloadProgress'", JSON.stringify(downloadProgress));
const { OUTFIT_PAGE_SIZE, localOutfits, outfitPage } = await import(market);
const {
  effectiveHachiwareOutfit, missingOfficialOutfits, officialOutfitAction, outfitSpeechAction, setInstalledOutfits,
  updatableOfficialOutfits, watchHachiwareHoliday,
} = await import(moduleUrl(outfits));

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

test('multiple installed holidays rotate by local date and year, independent of order and duplicates', () => {
  const ids = ['christmas', 'christmas-snowman', 'christmas-white-santa'];
  const outfits = ids.map((id) => ({ ...winter, id }));
  const manual = { id: 'raincoat' };
  const settings = Object.freeze({ hachiwareOutfit: manual.id });
  for (const installed of [outfits, [...outfits].reverse(), [outfits[1], ...outfits, outfits[0]]]) {
    setInstalledOutfits([...installed, manual, { id: 'one-day', holidayDates: [[1, 1]] }]);
    for (const year of [2026, 2027, 2028]) {
      for (const day of [24, 25]) {
        for (const hour of [0, 12, 23]) {
          assert.deepEqual(effectiveHachiwareOutfit(settings, new Date(year, 11, day, hour)), {
            id: ids[(year + day - 24) % 3], automatic: true,
          });
        }
      }
    }
  }
  const holiday = new Date(2026, 11, 24);
  const disabled = { ...settings, hachiwareHolidayOutfits: false };
  assert.deepEqual(effectiveHachiwareOutfit(disabled, holiday), { id: manual.id, automatic: false });
  assert.deepEqual(effectiveHachiwareOutfit(settings, new Date(2026, 11, 26)), { id: manual.id, automatic: false });
  setInstalledOutfits([outfits[2]]);
  assert.deepEqual(effectiveHachiwareOutfit(settings, holiday), { id: ids[2], automatic: true });
  assert.deepEqual(effectiveHachiwareOutfit(disabled, holiday), { id: 'classic', automatic: false });
  setInstalledOutfits([]);
  assert.deepEqual(effectiveHachiwareOutfit(settings, holiday), { id: 'classic', automatic: false });
});

test('a holiday spanning New Year keeps its start year and steps once per day', () => {
  const dates = [[12, 31], [1, 1], [1, 2], [1, 2]];
  setInstalledOutfits(['z', 'a'].map((id) => ({ id, holidayDates: dates })));
  const pick = (year, month, day) => effectiveHachiwareOutfit({}, new Date(year, month - 1, day)).id;
  assert.equal(pick(2026, 12, 31), 'a');
  assert.equal(pick(2027, 1, 1), 'z');
  assert.equal(pick(2027, 1, 2), 'a');
  assert.equal(pick(2027, 12, 31), 'z');
  assert.equal(pick(2028, 1, 1), 'a');
  assert.equal(pick(2028, 1, 3), 'classic');
});

test('only matching IDs participate, including leap day and a changed candidate set', () => {
  const dates = [[2, 28], [2, 29], [3, 1]];
  setInstalledOutfits([
    { id: 'z', holidayDates: dates }, { id: 'a', holidayDates: dates },
    { id: 'special', holidayDates: [[3, 1]] },
    { id: 'yesterday-only', holidayDates: [[2, 28]] },
  ]);
  const pick = (month, day) => effectiveHachiwareOutfit({}, new Date(2028, month - 1, day)).id;
  assert.equal(pick(2, 28), 'a');
  assert.equal(pick(2, 29), 'z');
  assert.equal(pick(3, 1), 'a');
});

test('midnight after a late installation and resuming a hidden window refresh the selected outfit', (t) => {
  const RealDate = Date;
  let now = new RealDate(2026, 11, 25, 23, 59, 59);
  let pending;
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
  };
  globalThis.document = new EventTarget();
  globalThis.window = Object.assign(new EventTarget(), {
    setTimeout(fn, delay) { pending = { fn, delay }; return 1; },
    clearTimeout() { pending = undefined; },
  });
  t.after(() => {
    globalThis.Date = RealDate;
    delete globalThis.window;
    delete globalThis.document;
    setInstalledOutfits([]);
  });

  const changes = [];
  setInstalledOutfits([]);
  watchHachiwareHoliday(() => changes.push(effectiveHachiwareOutfit({}).id));
  assert.equal(pending.delay, 1000);
  setInstalledOutfits([winter]);
  assert.equal(effectiveHachiwareOutfit({}).id, winter.id);
  now = new RealDate(2026, 11, 26);
  pending.fn();
  assert.deepEqual(changes, ['classic']);
  now = new RealDate(2027, 11, 24);
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('focus'));
  assert.deepEqual(changes, ['classic', winter.id]);
  window.dispatchEvent(new Event('pagehide'));
  assert.equal(pending, undefined);
});

test('local outfit search matches names, IDs, and community authors case-insensitively', () => {
  const owned = [
    { id: 'classic', name: '原版' },
    { id: 'official-snail-raincoat', name: '蜗牛雨衣' },
    { id: 'christmas', name: '圣诞装扮', source: 'official' },
    { id: 'community-star', name: '星星斗篷', source: 'community', author: 'Chiikawa Fan' },
  ];
  assert.deepEqual(localOutfits(owned, '').map(({ id }) => id), owned.map(({ id }) => id));
  assert.deepEqual(localOutfits(owned, '  雨衣 ').map(({ id }) => id), ['official-snail-raincoat']);
  assert.deepEqual(localOutfits(owned, 'RAINCOAT').map(({ id }) => id), ['official-snail-raincoat']);
  assert.deepEqual(localOutfits(owned, 'fan').map(({ id }) => id), ['community-star']);
  assert.deepEqual(localOutfits(owned, '原版').map(({ id }) => id), ['classic']);
  assert.deepEqual(localOutfits(owned, '不存在'), []);
});

test('outfit pages clamp to valid bounds and split by page size', () => {
  const items = Array.from({ length: OUTFIT_PAGE_SIZE * 2 + 3 }, (_, index) => ({ id: `outfit-${index}` }));
  const first = outfitPage(items, 1);
  assert.deepEqual([first.page, first.pages, first.outfits.length, first.label],
    [1, 3, OUTFIT_PAGE_SIZE, `1 / 3 页 · ${items.length} 套`]);
  assert.equal(outfitPage(items, 0).page, 1);
  assert.equal(outfitPage(items, 99).page, 3);
  const last = outfitPage(items, 3);
  assert.equal(last.outfits.length, 3);
  assert.equal(OUTFIT_PAGE_SIZE, 8);
  assert.equal(last.outfits[0].id, `outfit-${OUTFIT_PAGE_SIZE * 2}`);
  assert.deepEqual(outfitPage([], 1), { page: 1, pages: 1, outfits: [], label: '没有匹配的装扮' });
});

test('speech-only availability is tracked separately so installed GLB stays current', () => {
  const spec = { version: 1, sha256: 'abc', bytes: 1200 };
  assert.equal(outfitSpeechAction(undefined, undefined), 'none');
  assert.equal(outfitSpeechAction(spec, undefined), 'download');
  assert.equal(outfitSpeechAction({ ...spec, version: 2, sha256: 'def' }, spec), 'update');
  assert.equal(outfitSpeechAction(spec, { ...spec }), 'current');
  const remote = { id: 'raincoat', name: 'Raincoat', version: 3, sha256: 'same-glb' };
  const installed = { ...remote };
  assert.equal(officialOutfitAction(remote, installed), 'current');
});
