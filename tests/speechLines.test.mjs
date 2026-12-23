import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../src/speechLines.ts', import.meta.url), 'utf8');
const { SpeechDirector, hachiwareSpeechScenes } = await import(`data:text/javascript;base64,${Buffer.from(
  ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText,
).toString('base64')}`);

function directorWithScenes(random) {
  const director = new SpeechDirector({ random });
  for (const def of hachiwareSpeechScenes()) director.registerScene(def);
  return director;
}

test('request returns a registered line and substitutes placeholders', () => {
  const director = directorWithScenes(() => 0);
  const utterance = director.request('fishCatch', { fish: '小鲫鱼' }, 0);
  assert.equal(utterance.scene, 'fishCatch');
  assert.match(utterance.text, /小鲫鱼/);
});

test('unknown scenes are rejected', () => {
  const director = directorWithScenes(() => 0);
  assert.equal(director.request('nope', {}, 0), null);
});

test('per-scene cooldown blocks repeat requests', () => {
  const director = directorWithScenes(() => 0);
  assert.notEqual(director.request('holiday', { holiday: '元旦' }, 0), null);
  assert.equal(director.request('holiday', { holiday: '元旦' }, 10), null);
  assert.notEqual(director.request('holiday', { holiday: '元旦' }, 3600), null);
});

test('expired bubbles free the slot without waiting for cooldown of other scenes', () => {
  const director = directorWithScenes(() => 0);
  const first = director.request('fishCatch', { fish: 'x' }, 0);
  assert.notEqual(first, null);
  assert.equal(director.tick(first.durationSec + 0.01), null);
  const sleep = director.request('sleep', {}, first.durationSec + 0.02);
  assert.notEqual(sleep, null);
});

test('higher priority preempts the active bubble, equal or lower does not', () => {
  const director = directorWithScenes(() => 0);
  assert.notEqual(director.request('idle', {}, 0), null);
  // idle (5) is showing: another idle request is dropped…
  assert.equal(director.request('idle', {}, 1), null);
  // …and a holiday (28) preempts it.
  const holiday = director.request('holiday', { holiday: '元旦' }, 1);
  assert.equal(holiday.scene, 'holiday');
  // While holiday shows, sleep (30) preempts; fishCatch/fishCatchRare cannot.
  assert.equal(director.request('idle', {}, 2), null);
  assert.equal(director.request('fishCatchRare', { rarity: '稀有', fish: 'x' }, 2), null);
  assert.equal(director.request('sleep', {}, 3).scene, 'sleep');
  // Lower-priority re-request while the active bubble shows is dropped.
  assert.equal(director.request('fishCatch', { fish: 'y' }, 4), null);
});

test('condition gates rare-fish lines on the rarity variable', () => {
  const director = directorWithScenes(() => 0);
  assert.equal(director.request('fishCatchRare', { rarity: '常见', fish: 'x' }, 0), null);
  const rare = director.request('fishCatchRare', { rarity: '稀有', fish: '蓝纹鳅' }, 1);
  assert.notEqual(rare, null);
  assert.match(rare.text, /蓝纹鳅|稀有/);
});

test('weighted random picks by weight with an injectable random source', () => {
  // Two lines: weight 1 and weight 3. Rolls in [0, .25) pick the first.
  const director = new SpeechDirector({ random: () => 0.1 });
  director.registerScene({ scene: 'weighted', priority: 1, cooldownSec: 0, lines: [
    { text: 'light', weight: 1 },
    { text: 'heavy', weight: 3 },
  ] });
  assert.equal(director.request('weighted', {}, 0).text, 'light');
  const director2 = new SpeechDirector({ random: () => 0.9 });
  director2.registerScene({ scene: 'weighted', priority: 1, cooldownSec: 0, lines: [
    { text: 'light', weight: 1 },
    { text: 'heavy', weight: 3 },
  ] });
  assert.equal(director2.request('weighted', {}, 0).text, 'heavy');
});

test('missing placeholders keep their token, extra vars are ignored', () => {
  const director = new SpeechDirector({ random: () => 0 });
  director.registerScene({ scene: 'vars', priority: 1, cooldownSec: 0, lines: [{ text: '{a}と{b}' }] });
  assert.equal(director.request('vars', { a: 'ヤハ' }, 0).text, 'ヤハと{b}');
});

test('third-party scenes register without touching framework code', () => {
  const director = new SpeechDirector({ random: () => 0 });
  director.registerScene({ scene: 'greet', priority: 8, cooldownSec: 5, lines: [{ text: 'こんにちは！' }] });
  const utterance = director.request('greet', {}, 0);
  assert.equal(utterance.text, 'こんにちは！');
  assert.equal(utterance.priority, 8);
  director.unregisterScene('greet');
  assert.equal(director.hasScene('greet'), false);
  assert.equal(director.request('greet', {}, 10), null);
});

test('holiday calendar hits solar dates and misses ordinary days', async () => {
  const { hachiwareHolidayAt, HACHIWARE_SPEECH_HOLIDAYS } = await import(`data:text/javascript;base64,${Buffer.from(
    ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText,
  ).toString('base64')}`);
  assert.equal(hachiwareHolidayAt(new Date(2026, 0, 1))?.name, '元旦');
  assert.equal(hachiwareHolidayAt(new Date(2026, 11, 25))?.name, '圣诞节');
  assert.equal(hachiwareHolidayAt(new Date(2026, 11, 24)), null);
  assert.ok(HACHIWARE_SPEECH_HOLIDAYS.length >= 5);
});

test('holiday scene substitutes the holiday name and sits above fishCatch priority', () => {
  const director = directorWithScenes(() => 0);
  const utterance = director.request('holiday', { holiday: '元旦' }, 0);
  assert.match(utterance.text, /元旦|节日|开开心心/);
  assert.equal(utterance.priority, 28);
  // 28 > 26：节日祝福可打断稀有鱼台词
  const director2 = directorWithScenes(() => 0);
  director2.request('fishCatchRare', { rarity: '稀有', fish: 'x' }, 0);
  assert.equal(director2.request('holiday', { holiday: '国庆节' }, 1).scene, 'holiday');
});
