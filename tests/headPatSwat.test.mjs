import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(
  new URL("../src/headPatSwat.ts", import.meta.url),
  "utf8",
);
const js = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
  },
}).outputText;
const { HeadPatSwat, normalizeSwatChance, SWAT_DURATION_MS, SWAT_IMPACT_MS, SWAT_WINDUP_MS, SWAT_WINDUP_LIFT_MS } = await import(
  `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`
);

function rub(swat, start, random = () => 0, eligible = true) {
  return [0, 20, 40, 20, 0, 20, 40].some((x, i) =>
    swat.move(x, 0, start + i * 20, eligible, random),
  );
}

test("deliberate back-and-forth strokes trigger; hover, jitter and one pass do not", () => {
  const s = new HeadPatSwat();
  s.chance = 1;
  for (let i = 0; i < 100; i++)
    assert.equal(s.move(i % 2, 0, i * 10, true), false);
  s.resetGesture();
  for (const x of [0, 20, 40, 60])
    assert.equal(s.move(x, 0, 2000, true), false);
  s.resetGesture();
  assert.equal(rub(s, 3000), true);
  assert.equal(
    rub(new HeadPatSwat(), 3000, () => 0, false),
    false,
  );
});

test("probability boundaries and disabled setting", () => {
  const off = new HeadPatSwat();
  off.chance = 0;
  assert.equal(
    rub(off, 0, () => 0),
    false,
  );
  const quarter = new HeadPatSwat();
  quarter.chance = 0.25;
  assert.equal(
    rub(quarter, 0, () => 0.249),
    true,
  );
  assert.equal(
    rub(quarter, 3200, () => 0.25),
    false,
  );
  const on = new HeadPatSwat();
  on.chance = 1;
  assert.equal(
    rub(on, 0, () => 0.999),
    true,
  );
});

test("a normal outcome consumes the cooldown; continued motion cannot reroll every frame", () => {
  const s = new HeadPatSwat();
  s.chance = 0.25;
  let rolls = 0;
  assert.equal(
    rub(s, 0, () => {
      rolls++;
      return 0.9;
    }),
    false,
  );
  s.resetGesture();
  assert.equal(
    rub(s, 1000, () => {
      rolls++;
      return 0;
    }),
    false,
  );
  assert.equal(rolls, 1);
  s.resetGesture();
  assert.equal(
    rub(s, 3200, () => {
      rolls++;
      return 0;
    }),
    true,
  );
  assert.equal(rolls, 3); // One failed chance draw, then chance + paw selection.
});

test("anger covers the swat and the animation completes without restarting", () => {
  const s = new HeadPatSwat();
  s.chance = 1;
  assert.equal(rub(s, 0), true);
  const start = 100; // second reversal in rub()
  let angrySamples = 0;
  for (let i = 0; i < SWAT_DURATION_MS; i += 10) {
    const pose = s.pose(start + i);
    assert.ok(
      pose && Number.isFinite(pose.x) && pose.weight >= 0 && pose.weight <= 1,
    );
    assert.ok(pose.anger >= 0 && pose.anger <= 1);
    if (pose.anger === 1) angrySamples++;
  }
  assert.equal(s.pose(start).anger, 0);
  assert.ok(
    angrySamples > 40,
    "anger must stay visible through windup and impact",
  );
  assert.equal(rub(s, 200), false);
  assert.equal(s.pose(start + SWAT_DURATION_MS), null);
});

test("leaving the head or a long pause resets an incomplete gesture; cancel stops animation", () => {
  const s = new HeadPatSwat();
  s.chance = 1;
  for (const x of [0, 20, 40, 20]) s.move(x, 0, 0, true);
  s.move(0, 0, 10, false);
  assert.equal(s.move(20, 0, 20, true), false);
  assert.equal(s.move(0, 0, 2000, true), false);
  s.resetGesture();
  assert.equal(rub(s, 3000), true);
  s.cancel();
  assert.equal(s.pose(3150), null);
});

test("persisted/custom chances normalize safely", () => {
  assert.equal(normalizeSwatChance(undefined), 1);
  assert.equal(normalizeSwatChance(NaN), 1);
  assert.equal(normalizeSwatChance(Infinity), 1);
  assert.equal(normalizeSwatChance(-1), 0);
  assert.equal(normalizeSwatChance(2), 1);
  assert.equal(normalizeSwatChance(0.3), 0.3);
});

test("contact fires once, including when a frame steps across the impact time", () => {
  const s = new HeadPatSwat();
  assert.equal(rub(s, 0), true);
  const contact = 100 + SWAT_IMPACT_MS;
  assert.equal(s.takeImpact(contact - 16), false);
  assert.equal(s.takeImpact(contact + 17), true);
  assert.equal(s.takeImpact(contact + 33), false);
  assert.equal(s.takeImpact(1000), false);
  assert.equal(rub(s, 3200), true);
  s.cancel();
  assert.equal(s.takeImpact(3700), false);
  assert.equal(rub(s, 6400), true);
  assert.equal(s.takeImpact(8000), false, "do not stamp a stale completed action");
  assert.equal(s.takeImpact(6900), false, "expired contact stays consumed");
});

test("the half-grip tightens as the raised paw punches forward and releases on recovery", () => {
  const s = new HeadPatSwat();
  rub(s, 0);
  const raised = s.pose(100 + SWAT_DURATION_MS * 0.22);
  const hit = s.pose(100 + SWAT_IMPACT_MS);
  const recovery = s.pose(100 + SWAT_DURATION_MS * 0.9);
  assert.ok(raised.grip > 0 && raised.grip < hit.grip);
  assert.equal(raised.claws, 0);
  assert.equal(hit.grip, 1);
  assert.equal(hit.claws, 1);
  assert.ok(hit.reach > raised.reach + 0.9);
  assert.ok(recovery.grip < hit.grip);
  assert.equal(recovery.claws, 0);
});

test("a successful action chooses either paw at the 50% boundary and holds it throughout", () => {
  for (const choice of [0, 0.499, 0.5, 0.999]) {
    const s = new HeadPatSwat();
    s.chance = 1;
    const draws = [0.9, choice];
    assert.equal(rub(s, 0, () => draws.shift()), true);
    assert.equal(draws.length, 0);
    const side = choice < 0.5 ? -1 : 1;
    for (let age = 0; age < SWAT_DURATION_MS; age += 16) {
      const pose = s.pose(100 + age);
      assert.equal(pose.side, side);
      assert.equal(Math.sign(pose.x), side);
    }
    assert.equal(s.move(20, 0, 250, true, () => assert.fail("must not choose again mid-action")), false);
  }
});

test("paw selection is independent of the configured trigger chance and is skipped on a miss", () => {
  const s = new HeadPatSwat();
  s.chance = 0.25;
  const draws = [0.249, 0.75];
  assert.equal(rub(s, 0, () => draws.shift()), true);
  assert.equal(s.pose(300).side, 1, "a low chance must still allow the right paw");
  const missed = new HeadPatSwat();
  missed.chance = 0.25;
  let rolls = 0;
  assert.equal(rub(missed, 0, () => { rolls++; return 0.25; }), false);
  assert.equal(rolls, 1, "a normal reaction must not draw a paw");
});


test("Facai approaches wind up by default, honor lowered chances, and never reroll during one visit", () => {
  const attacking = new HeadPatSwat();
  let draws = 0;
  const random = () => { draws++; return draws === 1 ? 0.999 : 0.75; };
  assert.equal(attacking.approach(0, true, random), true);
  assert.equal(attacking.isWindingUp(0), true);
  assert.equal(attacking.approach(20, true, random), false);
  assert.equal(draws, 2, "one approach consumes only chance and paw draws");

  const nuzzling = new HeadPatSwat();
  nuzzling.chance = 0.8;
  draws = 0;
  assert.equal(nuzzling.approach(0, true, () => { draws++; return 0.8; }), false);
  assert.equal(nuzzling.isActive(0), false);
  assert.equal(nuzzling.approach(20, true, () => { draws++; return 0; }), false);
  assert.equal(draws, 1, "a nuzzle outcome is stable until the cursor leaves");

  const disabled = new HeadPatSwat();
  disabled.chance = 0;
  assert.equal(disabled.approach(0, true, () => assert.fail("disabled swats must not draw")), false);
});

test("approach windup joins the raised strike pose without a transform or expression jump", () => {
  const s = new HeadPatSwat();
  assert.equal(s.approach(1000, true, () => 0), true);
  const start = s.pose(1000);
  assert.equal(start.lift, 0);
  assert.equal(start.anger, 0);
  assert.equal(start.claws, 0);
  const lifted = s.pose(1000 + SWAT_WINDUP_LIFT_MS);
  const held = s.pose(1000 + SWAT_WINDUP_MS - 180);
  const ready = s.pose(1000 + SWAT_WINDUP_MS - 0.001);
  assert.ok(ready.lift > 0.64 && ready.lift < 0.66, "the ready paw stays half-raised");
  assert.ok(ready.crouch > 0.99 && ready.anger > 0.99);
  for (const key of ["x", "lift", "reach", "grip", "anger", "crouch"]) {
    assert.equal(lifted[key], ready[key], `${key} must settle early`);
    assert.equal(held[key], ready[key], `${key} must visibly hold before the strike`);
  }
  assert.equal(s.takeImpact(1000 + SWAT_WINDUP_MS), false);

  const strike = s.pose(1000 + SWAT_WINDUP_MS);
  assert.equal(s.isWindingUp(1000 + SWAT_WINDUP_MS), false);
  for (const key of ["x", "lift", "reach", "grip", "weight", "anger", "crouch"]) {
    assert.ok(Math.abs(ready[key] - strike[key]) < 0.0001, `${key} must be continuous`);
  }
  assert.ok(strike.reach < 0.11, "the strike starts from its half-raised pose");
  const fullyRaised = s.pose(1000 + SWAT_WINDUP_MS + (0.38 - 0.22) * SWAT_DURATION_MS);
  assert.ok(fullyRaised.lift > ready.lift + 0.25, "the strike visibly rises above the held pose");

  const contact = 1000 + SWAT_WINDUP_MS + (0.52 - 0.22) * SWAT_DURATION_MS;
  assert.equal(s.takeImpact(contact - 1), false);
  assert.equal(s.takeImpact(contact + 1), true);
  assert.equal(s.takeImpact(contact + 2), false);
  assert.equal(s.pose(1000 + SWAT_WINDUP_MS + SWAT_DURATION_MS), null);
});

test("leaving cancels a pending windup and a completed approach cannot loop in place", () => {
  const s = new HeadPatSwat();
  assert.equal(s.approach(0, true, () => 0), true);
  s.pose(200);
  assert.equal(s.approach(220, false), false);
  assert.equal(s.isActive(220), false);
  assert.equal(s.approach(230, true, () => 0), false, "cooldown survives a cancelled windup");
  assert.equal(s.approach(3000, false), false);

  assert.equal(s.approach(3100, true, () => 0), true);
  for (let age = 0; age <= SWAT_WINDUP_MS + SWAT_DURATION_MS; age += 20) s.pose(3100 + age);
  assert.equal(s.isActive(3100 + SWAT_WINDUP_MS + SWAT_DURATION_MS), false);
  assert.equal(s.approach(5000, true, () => assert.fail("must not reroll without an exit")), false);
  assert.equal(s.approach(5010, false), false);
  assert.equal(s.approach(6200, true, () => 0), true, "a later fresh approach can attack again");
});
