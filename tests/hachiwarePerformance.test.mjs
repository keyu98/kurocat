import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync(new URL('../src/hachiwarePerformance.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const { OutfitPerformance } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const rest = { seconds: 2, face: 'auto' };
const draw = { seconds: .5, pose: 'draw', face: 'auto' };
const hit = { seconds: .25, pose: 'hit', face: 'custom' };
const release = { seconds: .25, face: 'auto' };

test('fixed outfits, position controls and opt-in expression rotation are independent', () => {
  const fixed = new OutfitPerformance({ offset: [-4, 13], eyeOffset: [0, 10] }, true);
  assert.deepEqual(fixed.offset, [-4, 13]);
  assert.deepEqual(fixed.eyeOffset, [0, 10]);
  assert.equal(fixed.cycles, false);
  const faces = new OutfitPerformance({ cycle: [rest, { seconds: .5, face: 'surprise' }, release] }, false);
  assert.equal(faces.hasAction, false);
  faces.advance(2, true);
  assert.equal(faces.face, 'surprise');
  faces.advance(.75, true);
  assert.equal(faces.face, undefined);
  faces.advance(2, true);
  assert.equal(faces.face, 'surprise');
  faces.advance(.1, false);
  assert.equal(faces.face, undefined);
});

test('a prop and paw share impact timing, reset on interruption and leave seated weights alone', () => {
  const paws = { morphTargetDictionary: { draw: 0, hit: 1, seated: 2 }, morphTargetInfluences: [0, 0, .3] };
  const prop = { morphTargetDictionary: { hit: 0 }, morphTargetInfluences: [0] };
  const action = new OutfitPerformance({ cycle: [rest, draw, hit, release] }, true, paws, prop);
  assert.ok(action.hasAction);
  action.advance(2.25, true);
  assert.deepEqual(paws.morphTargetInfluences, [.5, 0, .3]);
  assert.equal(action.face, undefined);
  action.advance(.375, true);
  assert.deepEqual(paws.morphTargetInfluences, [.5, .5, .3]);
  assert.equal(prop.morphTargetInfluences[0], .5);
  assert.equal(action.face, 'custom');
  action.advance(0, false);
  assert.equal(action.face, undefined);
  assert.deepEqual(paws.morphTargetInfluences, [0, 0, .3]);
  assert.equal(prop.morphTargetInfluences[0], 0);
  action.replay();
  action.advance(.625, true);
  assert.equal(action.face, 'custom');
  action.advance(.375, true);
  assert.equal(action.active, false);
  assert.equal(prop.morphTargetInfluences[0], 0);
});

test('bad offsets, missing textures, unknown and reserved morphs cannot drive the model', () => {
  const part = { morphTargetDictionary: { seated: 0 }, morphTargetInfluences: [.5] };
  for (const step of [null, { ...rest, seconds: 0 }, { ...rest, seconds: Infinity },
    { ...rest, face: 'unknown' }, { ...rest, face: 'custom' }, { ...draw, pose: 'seated' }, draw]) {
    const action = new OutfitPerformance({ offset: [90, 0], eyeOffset: [0, NaN], cycle: [rest, step, release] },
      false, part, part);
    assert.deepEqual(action.offset, [0, 0]);
    assert.deepEqual(action.eyeOffset, [0, 0]);
    assert.equal(action.cycles, false);
  }
});

test('a preview waits briefly for wake-up, but cannot fire later after a long interruption', () => {
  const paws = { morphTargetDictionary: { draw: 0 }, morphTargetInfluences: [0] };
  const cycle = new OutfitPerformance({ cycle: [rest, draw, release] }, false, paws, {});
  cycle.replay();
  cycle.advance(.25, false);
  cycle.advance(.25, true);
  assert.equal(paws.morphTargetInfluences[0], .5);
  cycle.replay();
  cycle.advance(1.2, false);
  cycle.advance(.25, true);
  assert.equal(paws.morphTargetInfluences[0], 0);
});
