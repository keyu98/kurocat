import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const dataUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
const transpile = (code) => ts.transpileModule(code, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;

const speechLinesUrl = dataUrl(transpile(await readFile(new URL('../src/speechLines.ts', import.meta.url), 'utf8')));
const outfitSpeechSource = transpile(await readFile(new URL('../src/outfitSpeech.ts', import.meta.url), 'utf8'))
  .replace("'./speechLines'", JSON.stringify(speechLinesUrl));
const {
  OutfitSpeechController, applyOutfitSpeechScenes, parseOutfitSpeechPack,
} = await import(dataUrl(outfitSpeechSource));
const { SpeechDirector, hachiwareSpeechScenes } = await import(speechLinesUrl);

function makePack() {
  return {
    schemaVersion: 1,
    scenes: [
      {
        scene: 'fishCatch',
        priority: 20,
        cooldownSec: 5,
        durationSec: 4,
        lines: [{ text: '专属：{fish}！', weight: 2 }, { text: '专属备用', weight: 1 }],
      },
      {
        scene: 'fishCatchRare',
        priority: 26,
        cooldownSec: 10,
        condition: { rarity: '稀有', count: 1, active: true },
        lines: [{ text: '稀有专属：{fish}' }],
      },
    ],
  };
}

function makeDirector(random = () => 0) {
  const director = new SpeechDirector({ random });
  for (const def of hachiwareSpeechScenes()) director.registerScene(def);
  return director;
}

test('parseOutfitSpeechPack converts weights, duration and JSON equality conditions', () => {
  const pack = parseOutfitSpeechPack(JSON.stringify(makePack()));
  assert.equal(pack.scenes.length, 2);
  assert.equal(pack.scenes[0].durationSec, 4);
  const condition = pack.scenes[1].condition;
  assert.equal(condition({ rarity: '稀有', count: 1, active: true }), true);
  assert.equal(condition({ rarity: '常见', count: 1, active: true }), false);
  assert.equal(condition({ rarity: '稀有', count: '1', active: true }), false);
  assert.equal(condition({ rarity: '稀有', count: 1 }), false);

  const director = makeDirector();
  applyOutfitSpeechScenes(director, pack);
  assert.equal(director.request('fishCatch', { fish: '鲫鱼' }, 0).text, '专属：鲫鱼！');
  assert.equal(director.request('fishCatchRare', { rarity: '常见', count: 1, active: true, fish: 'x' }, 10), null);
  assert.equal(director.request('fishCatchRare', { rarity: '稀有', count: 1, active: true, fish: '鲟' }, 20).text, '稀有专属：鲟');
  // Scenes omitted from the pack keep the built-in lines.
  assert.match(director.request('idle', {}, 100).text, /呼…/);
});

test('applyOutfitSpeechScenes restores built-ins when pack removed and clears old bubble', () => {
  const director = makeDirector();
  applyOutfitSpeechScenes(director, parseOutfitSpeechPack(makePack()));
  assert.notEqual(director.request('fishCatch', { fish: 'x' }, 0), null);
  assert.equal(director.active.scene, 'fishCatch');
  applyOutfitSpeechScenes(director, null);
  assert.equal(director.active, null);
  assert.match(director.request('fishCatch', { fish: 'x' }, 0.1).text, /钓到|好耶|哇/);
});

test('interaction-only scenes stay absent on built-ins and register only with a pack', () => {
  const director = makeDirector();
  for (const scene of ['pat', 'wake', 'photo', 'outfitAction', 'cross']) {
    assert.equal(director.hasScene(scene), false);
    assert.equal(director.request(scene, {}, 0), null);
  }
  applyOutfitSpeechScenes(director, parseOutfitSpeechPack({
    schemaVersion: 1,
    scenes: [{ scene: 'pat', priority: 16, cooldownSec: 30, lines: [{ text: '专属摸头' }] }],
  }));
  assert.equal(director.hasScene('pat'), true);
  assert.equal(director.request('pat', {}, 0).text, '专属摸头');
  assert.equal(director.hasScene('wake'), false);
  applyOutfitSpeechScenes(director, null);
  assert.equal(director.hasScene('pat'), false);
});

test('parseOutfitSpeechPack rejects unsupported schema and malformed scenes safely', () => {
  const bad = [
    '{broken json',
    { ...makePack(), schemaVersion: 2 },
    { ...makePack(), unknown: 1 },
    { ...makePack(), scenes: [] },
    { ...makePack(), scenes: [makePack().scenes[0], makePack().scenes[0]] },
    { ...makePack(), scenes: [{ ...makePack().scenes[0], scene: '../x' }] },
    { ...makePack(), scenes: [{ ...makePack().scenes[0], priority: 20.5 }] },
    { ...makePack(), scenes: [{ ...makePack().scenes[0], cooldownSec: -1 }] },
    { ...makePack(), scenes: [{ ...makePack().scenes[0], durationSec: 0.1 }] },
    { ...makePack(), scenes: [{ ...makePack().scenes[0], lines: [] }] },
    { ...makePack(), scenes: [{ ...makePack().scenes[0], lines: [{ text: 'x', weight: 0 }] }] },
    { ...makePack(), scenes: [{ ...makePack().scenes[0], lines: [{ text: 'x'.repeat(121) }] }] },
    { ...makePack(), scenes: [{ ...makePack().scenes[0], lines: [{ text: 'bad\ntext' }] }] },
    { ...makePack(), scenes: [{ ...makePack().scenes[0], condition: { rarity: ['稀有'] } }] },
    { ...makePack(), scenes: [{ ...makePack().scenes[0], condition: { 'bad-key': 'x' } }] },
  ];
  for (const input of bad) assert.throws(() => parseOutfitSpeechPack(input));
});

test('controller applies partial overrides, dedupes unchanged refreshes and restores on switch', async () => {
  const director = makeDirector();
  const raw = JSON.stringify(makePack());
  let calls = 0;
  const controller = new OutfitSpeechController(director, async () => { calls += 1; return raw; });

  await controller.sync('guangdong');
  assert.equal(director.request('fishCatch', { fish: '小鲫鱼' }, 0).text, '专属：小鲫鱼！');
  // Repeated sync (and unchanged forced refresh) must not clear active bubble or cooldown.
  await controller.sync('guangdong');
  assert.equal(calls, 1, 'deduped sync avoids redundant IPC');
  await controller.sync('guangdong', true);
  assert.equal(calls, 2, 'forced refresh re-reads from cache/source');
  assert.equal(director.active?.text, '专属：小鲫鱼！', 'unchanged refresh keeps active bubble');
  assert.equal(director.request('fishCatch', { fish: '草鱼' }, 4.5), null, 'cooldown survives sync');

  await controller.sync('classic');
  assert.match(director.request('idle', {}, 2).text, /呼…/);
  await controller.sync('classic');
  assert.match(director.request('idle', {}, 3) === null ? 'cooldown' : '', /cooldown/);
});

test('controller handles no-speech outfits, parse failures and out-of-order async loads', async () => {
  const director = makeDirector();
  let resolveSlow;
  const controller = new OutfitSpeechController(director, (id) => {
    if (id === 'slow') return new Promise((resolve) => { resolveSlow = resolve; });
    if (id === 'broken') return Promise.resolve('{"schemaVersion":1,"scenes":[]}');
    if (id === 'missing') return Promise.reject(new Error('no speech pack'));
    return Promise.resolve(JSON.stringify(makePack()));
  });

  await controller.sync('missing');
  assert.match(director.request('idle', {}, 0).text, /呼…/);
  await controller.sync('broken');
  assert.match(director.request('idle', {}, 5).text, /呼…/);

  const slow = controller.sync('slow');
  await controller.sync('guangdong');
  resolveSlow(JSON.stringify({ schemaVersion: 1, scenes: [{ scene: 'idle', priority: 5, cooldownSec: 0, lines: [{ text: '过期台词' }] }] }));
  await slow;
  // 'guangdong' loaded while slow was pending; stale slow result must not overwrite it.
  assert.match(director.request('fishCatch', { fish: '鲈鱼' }, 10).text, /专属：鲈鱼/);
});
