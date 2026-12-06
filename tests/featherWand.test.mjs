import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../src/featherWand.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } });
const { FeatherWand } = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputText).toString('base64')}`);

const step = 1 / 120;
const tudou = 'tudou';
const facai = 'orange-white-longhair';
const hachiware = 'hachiware';

for (const [appearance, ids] of [[tudou, [tudou]], [facai, [facai]], ['tudou-facai', [tudou, facai]], [hachiware, [hachiware]]]) {
  test(`${appearance} chases across the desktop, strikes, and turns back`, () => {
    const game = new FeatherWand();
    game.setAppearance(appearance, 1, { x: .18, y: .77 });
    assert.deepEqual(game.cats.map((cat) => cat.id), ids);
    const hit = new Set();
    const rightmost = new Map(ids.map((id) => [id, 0]));
    const actions = new Map(ids.map((id) => [id, new Set()]));
    const largestLift = new Map(ids.map((id) => [id, 0]));
    for (let frame = 0; frame < 8 / step; frame += 1) {
      const time = frame * step;
      if (frame % 3 === 0) {
        const x = time < .7 ? .38 : time < 2.3 ? .38 + .42 * (time - .7) / 1.6
          : time < 5.7 ? .80 : .80 - .50 * Math.min(1, (time - 5.7) / 1.2);
        game.movePointer(x, .40 + .022 * Math.sin(time * 7), true);
      }
      const trailBefore = game.feather.trail;
      game.step(step);
      const attacking = game.cats.filter((cat) => cat.action === 'strike' || cat.action === 'windup');
      assert.ok(attacking.length <= 1, 'partners take turns striking');
      if (game.feather.trail > trailBefore) {
        assert.equal(attacking.length, 1);
        assert.ok(game.feather.vx * attacking[0].facing > 300, 'the feather recoils in the paw direction');
        hit.add(attacking[0].id);
      }
      for (const cat of game.cats) {
        actions.get(cat.id).add(cat.action);
        rightmost.set(cat.id, Math.max(rightmost.get(cat.id), cat.x));
        largestLift.set(cat.id, Math.max(largestLift.get(cat.id), cat.lift));
      }
    }
    assert.deepEqual([...hit].sort(), ids.slice().sort());
    for (const cat of game.cats) {
      assert.ok(rightmost.get(cat.id) > 570, 'the cat follows across most of the screen');
      assert.ok(cat.x < 400);
      assert.equal(cat.facing, -1);
      for (const action of ['watch', 'run', 'windup', 'strike', 'recover']) {
        assert.ok(actions.get(cat.id).has(action));
      }
      assert.ok(cat.stride > 10);
      assert.ok(largestLift.get(cat.id) > 4);
      assert.equal(largestLift.get(cat.id) > 20, cat.id === facai);
      if (cat.id === hachiware) assert.ok(largestLift.get(cat.id) > 14, 'Hachiware makes a short hop to strike');
    }
  });
}

test('leaving the play monitor lets the toy settle and the cat stop', () => {
  const game = new FeatherWand();
  game.setAppearance(tudou, 1);
  game.movePointer(.3, .4, true);
  for (let i = 0; i < 60; i += 1) game.step(step);
  game.movePointer(1.1, .4, false);
  for (let i = 0; i < 240; i += 1) game.step(step);
  assert.equal(game.cats[0].action, 'watch');
  assert.ok(Math.hypot(game.cats[0].vx, game.cats[0].vy) < .01);
  assert.ok(Math.hypot(game.feather.vx, game.feather.vy) < 1);
  assert.equal(game.feather.trail, 0);
});
