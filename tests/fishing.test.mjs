import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../src/fishing.ts', import.meta.url), 'utf8');
const { FishingLoop, DesktopFish, EdgeRoute, FISH_KINDS, FISH_SPECIES } = await import(`data:text/javascript;base64,${Buffer.from(
  ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText,
).toString('base64')}`);

function simulate(seconds, interval, roll) {
  const game = new FishingLoop(() => roll);
  const phases = new Set();
  const catches = [];
  for (let tick = 0; tick < seconds * 20; tick += 1) {
    if (interval && tick % interval === 0) game.type(1);
    phases.add(game.phase);
    const caught = game.step(.05);
    if (caught) catches.push({ caught, at: game.time });
  }
  return { phases: [...phases], catches };
}

test('the first idle catch keeps its pace and the same five-phase loop', () => {
  const idle = simulate(42, 0, .6);
  assert.deepEqual(idle.phases, ['cast', 'wait', 'bite', 'reel', 'rest']);
  assert.equal(idle.catches[0].caught, 'crucian');
  assert.ok(idle.catches[0].at < 33);
  assert.equal(simulate(40, 0, .19).catches[0].caught, 'topmouth');
});

test('200 keystrokes trigger a bite and sustained typing stays faster than idle fishing', () => {
  const game = new FishingLoop(() => .6);
  while (game.phase === 'cast') game.step(.05);
  game.type(199);
  game.step(.05);
  assert.equal(game.phase, 'wait');
  game.type(1);
  game.step(.05);
  assert.equal(game.phase, 'bite');

  const working = simulate(1000, 1, .6);
  const idle = simulate(1000, 0, .6);
  assert.ok(working.catches[0].at < 15);
  assert.ok(working.catches[1].at < idle.catches[1].at);
  assert.ok(working.catches.length > idle.catches.length);
});

test('later idle catches take ten to twenty minutes including the full animation loop', () => {
  for (const roll of [0, .6, .999999]) {
    const { catches } = simulate(2500, 0, roll);
    assert.ok(catches.length >= 3);
    assert.ok(catches[0].at < 33);
    for (let index = 1; index < catches.length; index += 1) {
      const interval = catches[index].at - catches[index - 1].at;
      assert.ok(interval >= 10 * 60, `idle interval ${interval} is shorter than ten minutes`);
      assert.ok(interval <= 20 * 60, `idle interval ${interval} is longer than twenty minutes`);
    }
  }
});

test('sustained typing improves the blue loach odds and a pause calms the school', () => {
  assert.ok(simulate(130, 4, .065).catches.some(({ caught }) => caught === 'blueLoach'));
  assert.ok(simulate(160, 0, .065).catches.every(({ caught }) => caught !== 'blueLoach'));
  const game = new FishingLoop();
  game.step(.05);
  game.type(1);
  assert.equal(game.scare, 1);
  for (let i = 0; i < 220; i += 1) game.step(.05);
  assert.ok(game.scare < .06);
});

test('swimmers stay along the full perimeter, spread on typing, and regroup', () => {
  const route = new EdgeRoute({ left: 49, right: 1151, top: 49, bottom: 701 });
  const fish = [1, 2, 3].map((id) => new DesktopFish({ id, kind: 'crucian', caughtAt: 0, released: true }, id - 1));
  const positions = (time, scare) => fish.map((item) => {
    item.swim(route, time, .05, scare);
    return { ...item.pose };
  });
  const calm = positions(4, 0);
  const startled = positions(4, 1);
  assert.notDeepEqual(startled, calm);
  assert.deepEqual(positions(4, 0), calm);
  for (let time = 0; time < 210; time += .25) {
    for (const { x, y } of positions(time, time % 1)) {
      assert.ok(x > 8 && x < 1192 && y > 8 && y < 742);
      assert.ok(x < 137 || x > 1063 || y < 137 || y > 613);
    }
  }
});

test('every species can bite at idle and focus raises every rare species share', () => {
  function distribution(focus) {
    const counts = new Map();
    for (let i = 0; i < 4096; i += 1) {
      const game = new FishingLoop(() => (i + .5) / 4096);
      while (game.phase === 'cast') game.step(.05);
      for (let tick = 0; game.phase === 'wait' && tick < 600; tick += 1) {
        game.focus = focus;
        game.step(.05);
      }
      assert.equal(game.phase, 'bite');
      counts.set(game.target, (counts.get(game.target) ?? 0) + 1);
    }
    assert.deepEqual(new Set(counts.keys()), new Set(FISH_KINDS));
    return counts;
  }

  const idle = distribution(0);
  const focused = distribution(1);
  for (const kind of FISH_KINDS) {
    if (FISH_SPECIES[kind].rarity === '稀有') assert.ok(focused.get(kind) > idle.get(kind), kind);
  }
});

test('the 25 guide entries have matching slots in the generated atlas', async () => {
  const metadata = new URL('../src/assets/fishing-thumbnails.json', import.meta.url);
  const { columns, rows, indices } = JSON.parse(await readFile(metadata, 'utf8'));
  assert.equal(FISH_KINDS.length, 25);
  assert.equal(columns, 5);
  assert.equal(rows, Math.ceil(FISH_KINDS.length / columns));
  assert.deepEqual(Object.entries(indices), FISH_KINDS.map((kind, index) => [kind, index]));
});
