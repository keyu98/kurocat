import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
const tudou = process.argv.includes("--tudou");
const catId = tudou ? "tudou" : "orange-white-longhair";
const outputDir = tudou ? "artifacts/tudou" : "artifacts/head-pat-swat";
mkdirSync(outputDir, { recursive: true });
const capture = process.argv.includes("--capture");
const server = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "1456"],
  { stdio: ["ignore", "pipe", "pipe"] },
);
let browser;
try {
  await new Promise((resolve, reject) => {
    server.stdout.on("data", (d) => {
      if (d.toString().includes("Local:")) resolve();
    });
    server.on("error", reject);
    server.on("exit", (code) => reject(Error("Vite exited " + code)));
    setTimeout(() => reject(Error("Vite startup timeout")), 15000).unref();
  });
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    headless: true,
    args: [
      "--no-sandbox",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
    ],
  });
  const page = await browser.newPage({
    viewport: { width: 420, height: 440 },
    deviceScaleFactor: 2,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.route("**/swat-test", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<body style="margin:0;background:transparent"><canvas id="cat" style="width:420px;height:440px"></canvas></body>',
    }),
  );
  await page.goto("http://127.0.0.1:1456/swat-test");
  const checks = {};
  await page.evaluate(async (catId) => {
    const { DEFAULT_BUILTIN_CATS, resolveCatRenderMode } =
      await import("/src/catSkins.ts");
    window.skin = DEFAULT_BUILTIN_CATS.find((skin) => skin.id === catId);
    window.resolveCatRenderMode = resolveCatRenderMode;
    const { KuroCatEngine3D } = await import("/src/catEngine3d.ts");
    const { SWAT_WINDUP_MS } = await import("/src/headPatSwat.ts");
    window.swatWindupMs = SWAT_WINDUP_MS;
    window.g = new KuroCatEngine3D(document.getElementById("cat"), {
      embedded: false,
    });
    g.setCatSkin(skin);
    g.setHeadPatSwatChance(1);
    g.resize();
    g.update(0.016);
    g.renderer.render(g.scene, g.camera);
    window.headLine = () => {
      const rows = [];
      for (let y = 0.18; y < 0.6; y += 0.025) {
        const xs = [];
        for (let x = 0.25; x < 0.7; x += 0.025) {
          g.cursorNdc.set(x * 2 - 1, 1 - y * 2);
          if (g.isCursorOverHead()) xs.push(x);
        }
        if (xs.length >= 4) rows.push({ y, xs });
      }
      if (!rows.length) throw Error("No head raycast row");
      return rows[Math.floor(rows.length / 2)];
    };
    window.rub3 = (side = 1, settleWindup = true, withDeskMouse = false) => {
      if (withDeskMouse) g.onGlobalMouseMove(0.54, 0.48);
      const { y, xs } = headLine();
      const a = xs[0],
        b = xs[xs.length - 1],
        m = (a + b) / 2;
      const random = Math.random;
      // Exercise the real detector and side draw, deterministically for media.
      Math.random = () => side < 0 ? 0 : 0.75;
      try {
        for (const x of [a, m, b, m, a, m, b]) {
          g.elapsed += 0.02;
          g.onWindowCursor(x, y, true);
        }
        if (settleWindup && g.headPatSwat.isWindingUp(g.elapsed * 1000)) {
          const untilReady = (g.headPatSwat.windupStartedAt + swatWindupMs) / 1000 - g.elapsed;
          g.update(Math.max(0.001, untilReady + 0.02));
        }
        return g.headPatSwat.isActive(g.elapsed * 1000);
      } finally {
        Math.random = random;
      }
    };
    window.scratchRowCenter = (canvas, row) => {
      const pixels = canvas.getContext("2d").getImageData(0, row, 256, 1).data;
      let sum = 0, count = 0;
      for (let x = 0; x < 256; x++) if (pixels[x * 4 + 3] > 100) { sum += x; count++; }
      return sum / count;
    };
  }, catId);
  assert.deepEqual(errors, [], 'Initial shader compilation');
  if (!tudou) {
    checks.approach = await page.evaluate(() => {
      const out = {}, paw = g.longhairModel.swatPaw;
      out.startsWithWindup = rub3(1, false, true) && g.headPatSwat.isWindingUp(g.elapsed * 1000);
      if (!out.startsWithWindup) throw Error("Approach did not start a windup");
      const windupAt = g.headPatSwat.windupStartedAt / 1000;
      const advanceTo = (age) => {
        for (let guard = 0; guard < 100 && g.elapsed < windupAt + age - 1e-6; guard++) {
          g.update(Math.min(0.04, windupAt + age - g.elapsed));
        }
      };
      advanceTo(0.24);
      out.raisesPawAndCrouches = paw.root.visible && g.paws.R.pos.y > 0.9 && g.paws.R.pos.y < 1.5 &&
        g.bend.z > 0.015 && g.bend.squash > 0.01;
      out.noNuzzleOrPurr = !g.petting && g.squintAmt < 0.05;
      out.noContactDuringWindup = !g.clawScratches.sprite.visible;
      advanceTo(0.40);
      const readyY = g.paws.R.pos.y;
      const { y, xs } = headLine();
      g.onWindowCursor(xs[0], y, true);
      const mouseBefore = g.desk.mouseTopWorld(g.paws.L.pos.clone());
      g.onGlobalMouseMove(0.68, 0.56);
      advanceTo(0.72);
      const mouseNow = g.desk.mouseTopWorld(g.paws.L.pos.clone());
      const tailTip = g.tailCurve.points[g.tailCurve.points.length - 1];
      out.halfRaisedPoseVisiblyHolds = g.headPatSwat.isWindingUp(g.elapsed * 1000) &&
        readyY > 0.95 && readyY < 1.5 && Math.abs(g.paws.R.pos.y - readyY) < 0.03;
      out.deskMouseMovesByItself = mouseNow.distanceTo(mouseBefore) > 0.002;
      out.tailDoesNotChaseDeskMouse = tailTip.distanceTo(mouseNow) > 0.8;
      out.frontPawLeavesDeskMouse = g.paws.L.pos.distanceTo(mouseNow) > 0.25;
      out.headAndEyesTrackLeft = g.headRot.yaw < 0 && g.sGazeX.x < -0.05;
      advanceTo(0.901);
      const joinedPose = g.headPatSwat.pose(g.elapsed * 1000);
      out.joinsStrikeFromReadyPose = !g.headPatSwat.isWindingUp(g.elapsed * 1000) &&
        joinedPose.lift > 0.64 && joinedPose.lift < 0.66 && !g.clawScratches.sprite.visible;
      if (!out.joinsStrikeFromReadyPose) throw Error(JSON.stringify({
        elapsed: g.elapsed, windupAt, joinedPose,
        winding: g.headPatSwat.isWindingUp(g.elapsed * 1000),
        windupStartedAt: g.headPatSwat.windupStartedAt,
        startedAt: g.headPatSwat.startedAt,
      }));
      g.onWindowCursor(xs[xs.length - 1], y, true);
      advanceTo(1.16);
      out.eyesTrackRightDuringStrike = g.sGazeX.x > 0.05;
      out.contactFollowsWindup = g.clawScratches.sprite.visible;
      for (let i = 0; i < 20; i++) g.update(0.05);
      g.cancelHeadPatSwat();
      g.headPatSwat.rolledAt = -Infinity;
      g.headPatSwat.resetGesture();
      g.update(0.05);
      return out;
    });
    assert.deepEqual(Object.entries(checks.approach).filter(([, value]) => !value), [], "Approach windup checks");
    checks.threeD = await page.evaluate(() => {
      const out = {};
      const paw = g.longhairModel.swatPaw;
      out.legacy2dBecomes3d = resolveCatRenderMode(skin.id, "2d") === "3d";
      out.otherCatsKeep2d = resolveCatRenderMode("black", "2d") === "2d";
      out.headSwats = rub3();
      out.purrSuppressed = !g.petting;
      g.headPatSwat.startedAt = g.elapsed * 1000 - 172;
      g.update(0.016);
      const raised = g.paws.R.pos.clone();
      g.headPatSwat.startedAt = g.elapsed * 1000 - 260;
      g.update(0.016);
      out.pawMoves = g.paws.R.pos.distanceTo(raised) > 0.3;
      out.rightSwatUsesRightPaw = g.headPatSwat.pose(g.elapsed * 1000).side === 1 &&
        paw.root.position.distanceTo(g.paws.R.pos) < 1e-6 && paw.root.scale.x > 0;
      out.angryEyes = g.longhairModel.eyes.every(
        (eye) => eye.uniforms.uAnger.value > 0.9,
      );
      out.airplaneEars = g.ears.every(
        (ear) => Math.abs(ear.group.rotation.z) > ear.tilt,
      );
      out.angerMark = g.angerSprite.visible;
      out.palmPadsVisible =
        paw.root.visible && paw.toes.length === 4 &&
        paw.toes.every((toe) => toe.children[1].material === paw.padMaterial);
      out.pawSharesOriginalForelegMaterial = paw.furMaterial === g.longhairModel.limbMaterial &&
        paw.toes.every((toe) => toe.children[0].material === g.longhairModel.limbMaterial);
      const expectedPad = paw.padMaterial.uniforms.uCream.value.clone().set(g.longhairModel.shorthair ? '#bc9497' : skin.noseColor)
        .lerp(paw.padMaterial.uniforms.uCream.value.clone().set(skin.pawOutlineColor), 0.22);
      out.padsFollowCharacterPalette = paw.padMaterial.uniforms.uCream.value.getHexString() === expectedPad.getHexString();
      out.padsHaveLowRelief = paw.toes.every((toe) => toe.children[1].scale.z < 0.01);
      out.clawsHiddenDuringWindup = paw.claws.every((claw) => !claw.visible);
      const windupCurl = paw.toes[0].rotation.x;
      const normal = new g.camera.position.constructor(0, 0, 1).applyQuaternion(
        paw.root.quaternion,
      );
      const towardViewer = g.camera.position
        .clone()
        .sub(paw.root.position)
        .normalize();
      out.palmFacesViewer = normal.dot(towardViewer) > 0.9;
      out.noScratchesBeforeContact = !g.clawScratches.sprite.visible;
      g.headPatSwat.startedAt = g.elapsed * 1000 - 410;
      g.update(0.016);
      out.fistClosesOnContact = paw.toes.every((toe) => toe.rotation.x > windupCurl + 0.5);
      out.clawTipsExtendOnContact = paw.claws.every((claw) => claw.visible && claw.scale.x > 0.95);
      out.contactLeavesScratches = g.clawScratches.sprite.visible && g.clawScratches.startedAt === g.elapsed;
      out.fistVisibleBeforeCuts = g.clawScratches.sprite.material.opacity === 0;
      const strikeAt = g.clawScratches.startedAt;
      g.scene.updateMatrixWorld(true);
      const scratchPosition = () => g.clawScratches.sprite.getWorldPosition(g.paws.R.pos.clone()).project(g.camera);
      const anchored = scratchPosition();
      g.orbitAzimuthTarget = 25;
      g.update(0.05);
      out.cutsAppearAfterContact = g.clawScratches.sprite.material.opacity > 0.5;
      g.scene.updateMatrixWorld(true);
      out.scratchesFixedOnScreen = scratchPosition().distanceTo(anchored) < 1e-6;
      out.onlyOneScratchSetPerPunch = g.clawScratches.startedAt === strikeAt;
      g.orbitAzimuthTarget = 0;
      for (let i = 0; i < 12; i++) g.update(0.05);
      const canvas = g.clawScratches.sprite.material.map.image;
      const pixels = canvas.getContext("2d").getImageData(0, 0, 256, 256).data;
      let tracks = 0, opaque = 0, inside = false;
      for (let x = 0; x < 256; x++) {
        const cut = pixels[(128 * 256 + x) * 4 + 3] > 100;
        if (cut && !inside) tracks++;
        inside = cut;
      }
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 100) opaque++;
      out.threeThinScratchTracks = tracks === 3 && opaque < 256 * 256 * 0.12;
      out.rightScratchesSlantLeft = scratchRowCenter(canvas, 60) > scratchRowCenter(canvas, 200);
      window.scratchTexture = canvas.toDataURL("image/png");
      out.scratchesOutlastFist = !paw.root.visible && g.clawScratches.sprite.visible;
      for (let i = 0; i < 6; i++) g.update(0.05);
      out.scratchesFade = g.clawScratches.sprite.material.opacity > 0 && g.clawScratches.sprite.material.opacity < 0.8;
      for (let i = 0; i < 20; i++) g.update(0.05);
      out.scratchesExpire = !g.clawScratches.sprite.visible;
      out.swatDoesNotLatchAnnoyance = !g.isCross;
      out.alphaRenderer = g.renderer.getContext().getContextAttributes().alpha;
      g.headPatSwat.rolledAt = -Infinity;
      g.headPatSwat.resetGesture();
      out.resumedForPrivacy = rub3();
      g.headPatSwat.startedAt = g.elapsed * 1000 - 410;
      g.update(0.016);
      out.privacyInterruptsLivePunch = g.headPatSwat.isActive(g.elapsed * 1000) && g.clawScratches.sprite.visible;
      g.setPrivacyMode(true);
      out.privacyCancels = !g.headPatSwat.isActive(g.elapsed * 1000);
      out.privacyClearsScratches = !g.clawScratches.sprite.visible;
      g.update(0.05);
      out.privacyClearsAnger = g.longhairModel.eyes.every(
        (eye) => eye.uniforms.uAnger.value === 0,
      );
      g.headPatSwat.rolledAt = -Infinity;
      out.privacyNoSwat = !rub3();
      g.setPrivacyMode(false);
      g.headPatSwat.resetGesture();
      g.setHeadPatSwatChance(0);
      out.disabled = !rub3();
      g.headPatSwat.rolledAt = -Infinity;
      g.setHeadPatSwatChance(1);
      out.reenabled = rub3();
      g.headPatSwat.startedAt = g.elapsed * 1000 - 410;
      g.update(0.016);
      out.newPunchLeavesNewScratches = g.clawScratches.sprite.visible && g.clawScratches.startedAt > strikeAt;
      g.setTailPickerActive(true);
      out.pickerClearsScratches = !g.clawScratches.sprite.visible;
      g.setTailPickerActive(false);
      g.headPatSwat.rolledAt = -Infinity;
      g.headPatSwat.resetGesture();
      out.resumesAfterPicker = rub3();
      g.headPatSwat.startedAt = g.elapsed * 1000 - 1000;
      g.update(0.016);
      out.completes = g.headPatSwat.pose(g.elapsed * 1000) === null;
      out.neutralEyesRestored = g.longhairModel.eyes.every(
        (eye) => eye.uniforms.uAnger.value === 0,
      );
      out.angerMarkRestored = !g.angerSprite.visible;
      out.palmTucksAway = !paw.root.visible;
      g.headPatSwat.cancel();
      g.headPatSwat.rolledAt = -Infinity;
      const { y, xs } = headLine(),
        a = xs[0],
        b = xs[xs.length - 1],
        m = (a + b) / 2;
      for (const x of [a, m, b, m, a, m, b]) {
        g.elapsed += 0.02;
        g.onPointerMove(x * 420, y * 440, true, true);
      }
      out.browserPointerSwats = g.headPatSwat.isActive(g.elapsed * 1000);
      g.headPatSwat.cancel();
      g.headPatSwat.rolledAt = -Infinity;
      for (const x of [0.4, 0.45, 0.5, 0.45, 0.4, 0.45, 0.5]) {
        g.elapsed += 0.02;
        g.onWindowCursor(x, 0.64, true);
      }
      out.bodyApproachAlsoWindsUp = g.headPatSwat.isActive(g.elapsed * 1000) &&
        g.headPatSwat.isWindingUp(g.elapsed * 1000);
      g.headPatSwat.resetGesture();
      g.headPatSwat.rolledAt = -Infinity;
      g.setTailPickerActive(true);
      out.pickerDoesNotSwat = !rub3();
      g.setTailPickerActive(false);
      for (const layout of ["65", "108"]) {
        g.setKeyboardConfig(layout, "cat");
        g.update(0.016);
        g.renderer.render(g.scene, g.camera);
        const p = g.desk.keyTopWorld("enter").clone().project(g.camera);
        const hit = g.hitTestKeyAtClientPoint((p.x + 1) * 210, (1 - p.y) * 220);
        out["pickerRaycast" + layout] = hit?.id === "enter";
        const bounds = g.getKeyboardClientBounds();
        out["pickerBounds" + layout] = bounds.width > 100 && bounds.height > 10;
      }
      g.setKeyboardConfig("65", "cat");
      g.update(0.016);
      g.renderer.render(g.scene, g.camera);
      return out;
    });
    writeFileSync(`${outputDir}/scratch-texture.png`, Buffer.from(
      (await page.evaluate(() => window.scratchTexture)).split(",")[1], "base64",
    ));
    assert.deepEqual(Object.entries(checks.threeD).filter(([, value]) => !value), [], "3D render checks");
    checks.leftPaw = await page.evaluate(() => {
      const out = {}, paw = g.longhairModel.swatPaw;
      g.cancelHeadPatSwat();
      g.headPatSwat.rolledAt = -Infinity;
      out.leftGestureSelected = rub3(-1) && g.headPatSwat.pose(g.elapsed * 1000).side === -1;
      g.lastMouse = g.elapsed;
      g.headPatSwat.startedAt = g.elapsed * 1000 - 180;
      g.update(0.033);
      out.leftPawRaised = paw.root.position.distanceTo(g.paws.L.pos) < 1e-6 && g.paws.L.pos.x < 0;
      out.rightPawNotHijacked = g.paws.R.pos.y < g.paws.L.pos.y - 0.4;
      out.leftGripMirrored = paw.root.visible && paw.root.scale.x < 0;
      out.leftSwatOverridesMouse = g.isMousing() && g.paws.L.pos.y > 1;
      g.headPatSwat.startedAt = g.elapsed * 1000 - 410;
      g.update(0.033);
      out.leftClawTipsAndCuts = paw.claws.every((claw) => claw.visible) && g.clawScratches.sprite.visible;
      for (let i = 0; i < 4; i++) g.update(0.033);
      const canvas = g.clawScratches.sprite.material.map.image;
      out.leftScratchesSlantRight = scratchRowCenter(canvas, 60) < scratchRowCenter(canvas, 200);
      g.scene.updateMatrixWorld(true);
      out.leftScratchesOnLeft = g.clawScratches.sprite.getWorldPosition(g.paws.L.pos.clone()).project(g.camera).x < 0;
      for (let i = 0; i < 18; i++) { g.lastMouse = g.elapsed; g.update(0.05); }
      out.leftReturnsToMouse = !paw.root.visible &&
        g.paws.L.pos.distanceTo(g.desk.mouseTopWorld(g.paws.L.pos.clone())) < 0.25;
      const hadScratches = g.clawScratches.sprite.visible;
      g.setPrivacyMode(true);
      out.privacyClearsLeftScratches = hadScratches && !g.clawScratches.sprite.visible;
      g.setPrivacyMode(false);
      return out;
    });
    assert.deepEqual(Object.entries(checks.leftPaw).filter(([, value]) => !value), [], "Left paw checks");
  } else {
    checks.gentlePetting = await page.evaluate(async () => {
      const out = {};
      const { ORANGE_WHITE_LONGHAIR, TUDOU } = await import('/src/catSkins.ts');
      const calm = () => !g.headPatSwat.isActive(g.elapsed * 1000)
        && !g.longhairModel.swatPaw.root.visible && !g.clawScratches.sprite.visible
        && !g.angerSprite.visible && !g.isCross
        && g.longhairModel.eyes.every(eye => eye.uniforms.uAnger.value === 0);
      out.legacy2dBecomes3d = resolveCatRenderMode(skin.id, '2d') === '3d';
      out.otherCatsKeep2d = resolveCatRenderMode('black', '2d') === '2d';
      out.alphaRenderer = g.renderer.getContext().getContextAttributes().alpha;
      const startRub = g.rub;
      let alwaysCalm = true;
      const rolls = [];
      for (const chance of [0, 0.25, 1]) {
        g.setHeadPatSwatChance(chance);
        for (let i = 0; i < 30; i++) {
          rolls.push(rub3(i % 2 ? -1 : 1));
          g.update(0.05);
          alwaysCalm &&= calm();
        }
      }
      out.neverSwatsAtAnyChance = rolls.every(active => !active);
      out.noAngerClawsOrScratchesThroughoutPetting = alwaysCalm;
      out.nativeCursorNuzzles = g.petting && g.rub - startRub > 10;
      out.happySquint = g.squintAmt > 0.9 && g.longhairModel.eyes.every(eye => eye.uniforms.uOpen.value < 0.2);
      out.headLeansIntoHand = Math.abs(g.headRot.yaw) > 0.01 && g.headRot.pitch < -0.05;
      // Petting also soothes a prior typing/demo mood instead of inheriting it.
      g.triggerCrossDemo();
      for (let i = 0; i < 10; i++) g.update(0.05);
      out.startedFromAnnoyedMood = g.isCross && g.angerSprite.visible;
      rub3();
      g.update(0.05);
      out.pettingSoothesPriorMood = calm() && g.petting && g.annoy === 0;
      const beforePointer = g.rub;
      const { y, xs } = headLine(), a = xs[0], b = xs[xs.length - 1], m = (a + b) / 2;
      for (const x of [a, m, b, m, a, m, b]) {
        g.onPointerMove(x * 420, y * 440, true, true);
        g.update(0.05);
      }
      out.browserPointerNuzzles = calm() && g.petting && g.rub > beforePointer;
      g.setPrivacyMode(true);
      const privateRub = g.rub;
      rub3();
      g.update(0.05);
      out.privacyPausesNuzzle = calm() && g.rub === privateRub;
      g.setPrivacyMode(false);
      rub3();
      g.update(0.05);
      out.nuzzlesAfterPrivacy = calm() && g.rub > privateRub;
      for (let i = 0; i < 30; i++) g.update(0.05);
      out.nuzzleSettlesAfterLeaving = !g.petting && g.squintAmt < 0.01 && calm();
      g.setTailPickerActive(true);
      out.pickerNeverSwats = !rub3();
      g.setTailPickerActive(false);
      for (const layout of ['65', '108']) {
        g.setKeyboardConfig(layout, 'cat');
        g.update(0.016);
        g.renderer.render(g.scene, g.camera);
        const p = g.desk.keyTopWorld('enter').clone().project(g.camera);
        out['pickerRaycast' + layout] = g.hitTestKeyAtClientPoint((p.x + 1) * 210, (1 - p.y) * 220)?.id === 'enter';
        const bounds = g.getKeyboardClientBounds();
        out['pickerBounds' + layout] = bounds.width > 100 && bounds.height > 10;
      }
      g.setKeyboardConfig('65', 'cat');
      // A live Facai punch must not carry its paw, cuts or mood into Tudou.
      g.setCatSkin(ORANGE_WHITE_LONGHAIR);
      g.update(0.05);
      g.renderer.render(g.scene, g.camera);
      out.facaiStillSwatsWithSavedChance = rub3();
      g.headPatSwat.startedAt = g.elapsed * 1000 - 410;
      g.update(0.016);
      const facai = g.longhairModel;
      out.facaiStillHasClawsAndCuts = facai.swatPaw.root.visible && g.clawScratches.sprite.visible;
      g.triggerCrossDemo();
      g.setCatSkin(TUDOU);
      g.update(0.05);
      g.renderer.render(g.scene, g.camera);
      out.switchClearsOldPunch = calm() && !facai.swatPaw.root.visible && !facai.body.visible;
      rub3();
      g.update(0.05);
      out.tudouNuzzlesAfterSwitch = calm() && g.petting;
      out.globalChancePreserved = g.headPatSwat.chance === 1;
      return out;
    });
    assert.deepEqual(Object.entries(checks.gentlePetting).filter(([, value]) => !value), [], 'Gentle Tudou petting');
  }
  if (tudou) {
    await page.waitForFunction(() => g.longhairModel.coat.uniforms.uReferenceReady.value === 1
      && g.longhairModel.limbMaterial.uniforms.uReferenceReady.value === 1);
    checks.pawHandoff = await page.evaluate(async () => {
      const { TUDOU, ORANGE_WHITE_LONGHAIR } = await import('/src/catSkins.ts');
      const { MAX_PAW_HANDOFF_FRAME_SECONDS, PAW_HANDOFF_SECONDS } = await import('/src/pawHandoff3d.ts');
      const out = {};
      const advance = (span) => {
        for (let left = span; left > 0; left -= 0.04) g.update(Math.min(left, 0.04));
      };
      g.setCatSkin(TUDOU);
      for (const [from, to, at] of [[TUDOU, ORANGE_WHITE_LONGHAIR, 0.53], [ORANGE_WHITE_LONGHAIR, TUDOU, 0.58]]) {
        g.setCatSkin(to, true);
        const transition = g.pawHandoff;
        const refreshed = structuredClone(to);
        g.setCatSkin(refreshed, true);
        advance(PAW_HANDOFF_SECONDS * at);
        const departing = g.sculptedModels.get(from.id).model;
        const arriving = g.sculptedModels.get(to.id).model;
        const point = departing.swatPaw.root.getWorldPosition(departing.swatPaw.root.position.clone());
        const otherPoint = arriving.swatPaw.root.getWorldPosition(arriving.swatPaw.root.position.clone());
        out[`contact_${to.id}`] = Boolean(transition) && g.pawHandoff === transition &&
          departing.body.visible && arriving.body.visible && departing.swatPaw.root.visible &&
          arriving.swatPaw.root.visible && point.distanceTo(otherPoint) < 0.30 &&
          ![...departing.swatPaw.claws, ...arriving.swatPaw.claws].some((claw) => claw.visible);
        advance(PAW_HANDOFF_SECONDS * (1.01 - at));
        out[`settles_${to.id}`] = !g.pawHandoff && g.catRoot.visible && arriving.body.visible &&
          arriving.body.parent === g.catRoot && !departing.body.visible && g.currentSkin === refreshed;
      }
      g.playPawHandoff(ORANGE_WHITE_LONGHAIR, TUDOU);
      out.replaysCurrentSkin = Boolean(g.pawHandoff) && g.currentSkin.id === TUDOU.id;
      g.update(0.05, 2);
      out.longFrameKeepsContactAhead = g.pawHandoff?.progress === MAX_PAW_HANDOFF_FRAME_SECONDS / PAW_HANDOFF_SECONDS;
      g.setPrivacyMode(true);
      out.privacyInterruptsReplay = !g.pawHandoff && g.catRoot.visible;
      g.setCatSkin(ORANGE_WHITE_LONGHAIR, true);
      out.privacySkipsNewAnimation = !g.pawHandoff;
      g.setPrivacyMode(false);
      g.setCatSkin(TUDOU, true);
      const first = g.pawHandoff;
      g.setCatSkin(ORANGE_WHITE_LONGHAIR, true);
      out.rapidSwitchReplacesAnimation = Boolean(g.pawHandoff) && g.pawHandoff !== first;
      g.setTailPickerActive(true);
      out.pickerInterrupts = !g.pawHandoff && g.catRoot.visible;
      g.setTailPickerActive(false);
      g.setCatSkin(TUDOU);
      return out;
    });
    assert.deepEqual(Object.entries(checks.pawHandoff).filter(([, value]) => !value), [], 'Paw handoff');

    checks.skinSwitching = await page.evaluate(async () => {
      const { ORANGE_WHITE_LONGHAIR, TUDOU, DEFAULT_BUILTIN_CATS } = await import('/src/catSkins.ts');
      const model = g.longhairModel;
      const out = { shortCoat: model.shorthair };
      for (const skin of [ORANGE_WHITE_LONGHAIR, TUDOU, DEFAULT_BUILTIN_CATS[0], TUDOU, ORANGE_WHITE_LONGHAIR, TUDOU]) {
        g.setCatSkin(skin);
        g.update(0.016);
        g.renderer.render(g.scene, g.camera);
        const visible = [...g.sculptedModels.values()].filter(({ model }) => model.body.visible);
        if (visible.length !== (skin.id === 'black' ? 0 : 1)) throw Error('Overlapping sculpted models');
        for (const [id, { model }] of g.sculptedModels) {
          if (id !== skin.id && model.toeCaps.some(cap => cap.visible)) throw Error('Inactive cat left visible toes');
        }
        if (g.clawScratches.sprite.visible) throw Error('Stale scratches after skin switch');
      }
      out.reusesGeometry = model === g.longhairModel && g.sculptedModels.size === 2;
      out.facaiRetainsLongCoat = !g.sculptedModels.get(ORANGE_WHITE_LONGHAIR.id).model.shorthair;
      out.approvedReferenceLoaded = model.coat.uniforms.uReferenceTexture.value.image.width === 1774
        && model.coat.uniforms.uReferenceTexture.value.image.height === 887;
      const projector = model.coat.uniforms.uReferenceFront.value.clone();
      const muzzleOffset = model.coat.uniforms.uReferenceMuzzleFrontOffset.value.clone();
      const cameraX = g.camera.position.x;
      g.orbitAzimuthTarget = 30;
      for (let i = 0; i < 60; i++) g.update(0.016);
      out.referenceStableDuringOrbit = Math.abs(g.camera.position.x - cameraX) > 0.1
        && projector.equals(model.coat.uniforms.uReferenceFront.value);
      out.muzzlePaintStableDuringOrbit = muzzleOffset.equals(model.coat.uniforms.uReferenceMuzzleFrontOffset.value);
      // Two eyes and one nose; no stacked muzzle spheres or extra mouth mesh.
      const facialMeshes = model.head.children.filter(child => child.visible && child.isMesh);
      out.singleMuzzleSurface = facialMeshes.length === 3
        && !facialMeshes.some(child => child.geometry.type === 'SphereGeometry');
      g.orbitAzimuthTarget = 0;
      for (let i = 0; i < 60; i++) g.update(0.016);
      out.finiteGeometry = [...g.sculptedModels.values()].every(({ model }) =>
        [...model.body.geometry.attributes.position.array].every(Number.isFinite));
      // Measure the visible coat, rather than the separate pointer hit sphere.
      // A round throat advances smoothly from the chest toward the lower face.
      const coat = model.body.geometry.attributes.position;
      const throat = [];
      for (let i = 0; i < coat.count; i++) {
        if (Math.abs(coat.getX(i)) < 1e-5 && coat.getZ(i) > 0 && coat.getY(i) > 1.0 && coat.getY(i) < 1.34) {
          throat.push({ y: coat.getY(i), z: coat.getZ(i) });
        }
      }
      throat.sort((a, b) => a.y - b.y);
      out.roundThroatWithoutInwardNotch = throat.length >= 8
        && throat.slice(1).every((p, i) => p.z >= throat[i].z - 0.002);
      const tangents = throat.slice(1).map((p, i) => Math.atan2(p.z - throat[i].z, p.y - throat[i].y));
      out.smoothJawChestTangents = tangents.slice(1).every((angle, i) => Math.abs(angle - tangents[i]) < 0.18);
      // Bound the actual nose against the upper facial envelope. This catches
      // the projecting snout seen at 75/90 degrees even when front views pass.
      const nose = model.head.children.find(child => child.geometry?.type === 'ExtrudeGeometry');
      nose.geometry.computeBoundingBox();
      const noseDepth = nose.position.z + nose.geometry.boundingBox.max.z;
      const face = model.hitMeshes[0].geometry.attributes.position;
      let browDepth = -Infinity;
      let chinDepth = -Infinity;
      for (let i = 0; i < face.count; i++) {
        if (Math.abs(face.getX(i)) > 0.13) continue;
        if (face.getY(i) > 0.18 && face.getY(i) < 0.30) browDepth = Math.max(browDepth, face.getZ(i));
        if (face.getY(i) > -0.25 && face.getY(i) < -0.10) chinDepth = Math.max(chinDepth, face.getZ(i));
      }
      out.shortProfileNose = Number.isFinite(browDepth) && noseDepth - browDepth < 0.065;
      out.chinFollowsFace = Number.isFinite(chinDepth) && chinDepth - browDepth < 0.065;
      // Sample the rendered coat just below both lower lids. The old white
      // backing produced a bright crescent here even though the iris was right.
      model.pose(1, 0, 0);
      g.renderer.render(g.scene, g.camera);
      const capture = document.createElement('canvas');
      capture.width = g.renderer.domElement.width;
      capture.height = g.renderer.domElement.height;
      const ctx = capture.getContext('2d');
      ctx.drawImage(g.renderer.domElement, 0, 0);
      const eyes = facialMeshes.filter(mesh => mesh.material.uniforms?.uOpen);
      out.noWhiteUnderEyeArc = eyes.length === 2 && eyes.every(eye => {
        const uv = eye.geometry.attributes.uv, positions = eye.geometry.attributes.position;
        let bottom = -1;
        for (let i = 0; i < uv.count; i++) if (uv.getX(i) === 0.5 && uv.getY(i) === 0) bottom = i;
        if (bottom < 0) return false;
        const point = eye.position.clone().set(positions.getX(bottom), positions.getY(bottom) - 0.012, positions.getZ(bottom));
        eye.localToWorld(point).project(g.camera);
        const x = Math.round((point.x * 0.5 + 0.5) * capture.width);
        const y = Math.round((-point.y * 0.5 + 0.5) * capture.height);
        const rgba = ctx.getImageData(x - 1, y - 1, 3, 3).data;
        const mean = channel => Array.from({ length: 9 }, (_, i) => rgba[i * 4 + channel]).reduce((a, b) => a + b, 0) / 9;
        return mean(3) > 250 && Math.max(mean(0), mean(1), mean(2)) < 200;
      });
      return out;
    });
    assert.deepEqual(Object.entries(checks.skinSwitching).filter(([, value]) => !value), []);
    checks.collar = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = g.renderer.domElement.width;
      canvas.height = g.renderer.domElement.height;
      const ctx = canvas.getContext("2d");
      const colorPixels = (hex) => {
        g.renderer.render(g.scene, g.camera);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(g.renderer.domElement, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const red = hex >> 16, green = (hex >> 8) & 255, blue = hex & 255;
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] > 245 && Math.abs(pixels[i] - red) < 5 &&
            Math.abs(pixels[i + 1] - green) < 5 && Math.abs(pixels[i + 2] - blue) < 5) count++;
        }
        return count;
      };
      const pose = (azimuth, asleep) => {
        g.orbitAzimuthTarget = azimuth;
        g.asleep = asleep;
        g.lastInput = 5;
        for (let i = 0; i < 60; i++) { g.elapsed = 4.95; g.update(0.05); }
      };
      const brown = 0x684d37;
      const buckle = 0xa08765;
      const gold = 0xedb938;
      const measure = () => ({
        band: colorPixels(brown),
        buckle: colorPixels(buckle),
        gold: colorPixels(gold),
      });
      const setCollar = (color) => {
        g.setCollar(color);
        g.update(0.016);
        return measure();
      };
      pose(0, false);
      const baseline = setCollar("none");
      const front = setCollar("brown");
      const legacy = setCollar("blue");
      const hidden = setCollar("none");
      const visibleBand = (azimuth, asleep) => {
        pose(azimuth, asleep);
        const off = setCollar("none");
        const on = setCollar("brown");
        return on.band - off.band > 100;
      };
      const visibleFromSide = visibleBand(85, false);
      const visibleFromBack = visibleBand(165, false);
      const visibleWhileSleeping = visibleBand(45, true) && g.sleepAmt > 0.9;
      setCollar("none");
      pose(0, false);
      return {
        visibleBrownBand: front.band - baseline.band > 300,
        visibleBuckle: front.buckle - baseline.buckle > 100,
        noBell: front.gold - baseline.gold < 10,
        legacyColorsUseBrown: legacy.band - baseline.band > 300 && legacy.gold - baseline.gold < 10,
        canRemove: hidden.band - baseline.band < 15 && hidden.buckle - baseline.buckle < 15,
        visibleFromSide,
        visibleFromBack,
        visibleWhileSleeping,
      };
    });
    assert.deepEqual(Object.entries(checks.collar).filter(([, value]) => !value), []);
    if (capture || process.argv.includes('--portraits')) {
      for (const [name, azimuth, asleep] of [['front', 0, false], ['quarter', 30, false], ['side', 75, false], ['profile', 90, false], ['back', 165, false], ['sleep', 75, true], ['sleep-profile', 90, true]]) {
        await page.evaluate(({ azimuth, asleep }) => {
          g.orbitAzimuthTarget = azimuth;
          g.asleep = asleep;
          g.nextBlink = Infinity;
          g.idleAct = null;
          g.nextIdleAct = Infinity;
          g.petting = false; g.petUntil = -100; g.squintAmt = 0;
          g.cursorActiveAt = g.lastMouse = g.lastKey = -100;
          g.lastInput = 5;
          for (let i = 0; i < 100; i++) { g.elapsed = 4.95; g.tailPhase = 0; g.update(0.05); }
          g.renderer.render(g.scene, g.camera);
        }, { azimuth, asleep });
        await page.screenshot({ path: `${outputDir}/${name}.png`, omitBackground: true });
      }
      await page.evaluate(() => {
        g.asleep = false;
        g.orbitAzimuthTarget = 0;
        for (let i = 0; i < 100; i++) g.update(0.05);
        g.onKeyDown(65);
        g.update(0.055);
        g.renderer.render(g.scene, g.camera);
      });
      await page.screenshot({ path: `${outputDir}/typing.png`, omitBackground: true });
      await page.evaluate(() => g.onKeyUp(65));
      for (const [name, phase] of [['nuzzle-left', Math.PI / 2], ['nuzzle-right', Math.PI * 1.5]]) {
        await page.evaluate((phase) => {
          for (let i = 0; i < 30; i++) g.update(0.05);
          g.rub = phase;
          for (let i = 0; i < 12; i++) { rub3(); g.update(0.05); }
          if (!g.petting || g.headPatSwat.isActive(g.elapsed * 1000)) throw Error('Expected gentle nuzzle');
          g.renderer.render(g.scene, g.camera);
        }, phase);
        await page.screenshot({ path: `${outputDir}/${name}.png`, omitBackground: true });
      }
    }
  }
  if (capture) for (const [label, side] of (tudou ? [["nuzzle", 1]] : [["right", 1], ["left", -1]])) {
    await page.evaluate(async (side) => {
      g.renderer.dispose();
      const previous = document.getElementById("cat");
      const canvas = document.createElement("canvas");
      canvas.id = "cat";
      canvas.style.cssText = previous.style.cssText;
      previous.replaceWith(canvas);
      const { KuroCatEngine3D } = await import("/src/catEngine3d.ts");
      window.g = new KuroCatEngine3D(canvas, { embedded: false });
      g.setCatSkin(skin);
      g.setHeadPatSwatChance(1);
      g.resize();
      g.update(0.016);
      g.renderer.render(g.scene, g.camera);
      rub3(side, false, true);
    }, side);
    for (let i = 0; i < 80; i++) {
      await page.evaluate(() => {
        if (skin.id === 'tudou') rub3();
        g.update(0.032);
        g.renderer.render(g.scene, g.camera);
      });
      await page.screenshot({
        path: `${outputDir}/3d-${label}-${String(i).padStart(2, "0")}.png`,
        omitBackground: true,
      });
    }
  }
  const ui = await browser.newPage({ viewport: { width: 420, height: 440 } });
  const uiErrors = [];
  ui.on("pageerror", (error) => uiErrors.push(error.message));
  await ui.addInitScript((catId) => {
    let id = 1;
    const callbacks = new Map();
    window.testEvents = {};
    window.testSettings = {
      x: null,
      y: null,
      scale: 1,
      alwaysOnTop: true,
      clickThroughLocked: false,
      showKeyBubbles: true,
      soundEnabled: false,
      autostart: false,
      catBreed: catId,
      mcpEnabled: false,
      mcpPort: 27420,
      keyboardLayout: "65",
      keyboardOrientation: "cat",
      tailKeyMode: "smart",
      tailKeyIds: ["enter"],
      privacyPasswordGuard: true,
      obsEnabled: false,
      obsPort: 27421,
      obsHidePet: false,
      renderMode: "2d",
      collarColor: catId === "tudou" ? "blue" : "none",
      headphoneMode: "off",
      headPatSwatChance: 1,
    };
    window.__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main" },
      },
      transformCallback: (f) => {
        const n = id++;
        callbacks.set(n, f);
        return n;
      },
      unregisterCallback: (n) => callbacks.delete(n),
      invoke: async (cmd, args) => {
        if (cmd === "get_settings") return structuredClone(window.testSettings);
        if (cmd === "get_cats") {
          const m = await import("/src/catSkins.ts");
          return m.DEFAULT_BUILTIN_CATS;
        }
        if (cmd === "get_app_version") return "5.1.0";
        if (cmd === "plugin:event|listen") {
          window.testEvents[args.event] = callbacks.get(args.handler);
          return id++;
        }
        if (cmd === "plugin:event|emit_to") {
          window.testEmittedEvent = args;
          return null;
        }
        if (cmd === "is_win7_ulw_mode" || cmd === "get_game_active")
          return false;
        if (cmd === "update_settings") {
          window.testSettings = { ...args.patch };
          return structuredClone(window.testSettings);
        }
        return null;
      },
    };
  }, catId);
  await ui.goto("http://127.0.0.1:1456/menu.html");
  await ui.waitForFunction((catId) =>
    document.querySelector(`[data-breed="${catId}"]`), catId);
  assert.match(await ui.locator(`[data-breed="${catId}"]`).innerText(), tudou ? /土豆/ : /发财/);
  assert.equal(await ui.locator("#render-mode-row").isVisible(), false);
  assert.equal(await ui.locator('#swat-chance-row').isVisible(), !tudou);
  if (!tudou) {
    assert.equal(await ui.locator('[data-swatchance="1"]').getAttribute('aria-pressed'), 'true');
  }
  if (tudou) {
    await ui.locator('[data-breed="orange-white-longhair"]').click();
    await ui.waitForFunction(() => !document.querySelector('#swat-chance-row').classList.contains('hidden'));
    assert.equal(await ui.locator('[data-swatchance="1"]').getAttribute('aria-pressed'), 'true');
    await ui.locator('[data-breed="tudou"]').click();
    await ui.waitForFunction(() => document.querySelector('#swat-chance-row').classList.contains('hidden'));
    assert.equal(await ui.evaluate(() => window.testSettings.headPatSwatChance), 1);
  }
  if (tudou) {
    const buttons = ui.locator('#collar-row [data-collar]:visible');
    assert.deepEqual(await buttons.allTextContents(), ["无", "褐色"]);
    assert.equal(await ui.locator('[data-collar="brown"].active').count(), 1);
    await ui.locator('[data-collar="none"]').click();
    await ui.waitForFunction(() => window.testSettings.collarColor === "none");
    await ui.locator('[data-collar="brown"]').click();
    await ui.waitForFunction(() => window.testSettings.collarColor === "brown");
    assert.equal(await ui.locator('[data-collar="brown"].active').count(), 1);
    await ui.getByRole('button', { name: /播放碰爪交班/ }).click();
    await ui.waitForFunction(() => window.testEmittedEvent?.event === 'kuro-preview-paw-handoff');
    assert.equal(await ui.evaluate(() => window.testSettings.catBreed), 'tudou');
  }
  await ui.evaluate(() =>
    document.querySelector('[data-rendermode="2d"]').click(),
  );
  await ui.waitForFunction(() => window.testSettings.renderMode === "3d");
  await ui.goto("http://127.0.0.1:1456/index.html");
  await ui.waitForFunction(
    () =>
      !document.querySelector("#pet-canvas-3d").classList.contains("hidden"),
  );
  assert.equal(await ui.locator("#pet-canvas").isVisible(), false);
  assert.equal(await ui.locator("#render-error").isVisible(), false);
  if (tudou) {
    await ui.waitForFunction(() => typeof window.testEvents['kuro-preview-paw-handoff'] === 'function');
    const handoffs = await ui.evaluate(async () => {
      const { KuroCatEngine3D } = await import('/src/catEngine3d.ts');
      const handoffs = [];
      const original = KuroCatEngine3D.prototype.playPawHandoff;
      KuroCatEngine3D.prototype.playPawHandoff = function (from, to) {
        original.call(this, from, to);
        handoffs.push([from.id, to.id, Boolean(this.pawHandoff)]);
      };
      try {
        window.testEvents['kuro-preview-paw-handoff']({ payload: null });
        window.testEvents['kuro-settings']({ payload: { ...window.testSettings, catBreed: 'orange-white-longhair' } });
        return handoffs;
      } finally {
        KuroCatEngine3D.prototype.playPawHandoff = original;
      }
    });
    assert.deepEqual(handoffs, [['orange-white-longhair', 'tudou', true], ['tudou', 'orange-white-longhair', true]]);
  }
  await ui.waitForFunction(
    () => typeof window.testEvents["kuro-open-tail-picker"] === "function",
  );
  await ui.evaluate(() =>
    window.testEvents["kuro-open-tail-picker"]({ payload: null }),
  );
  await ui.waitForFunction(
    () =>
      !document.querySelector("#tail-picker-bar").classList.contains("hidden"),
  );
  assert.equal(await ui.locator("#pet-canvas").isVisible(), false);
  assert.equal(await ui.locator("#pet-canvas-3d").isVisible(), true);

  await ui.goto(`http://127.0.0.1:1456/obs.html?breed=${catId}&mode=2d`);
  await ui.waitForFunction(()=>!document.querySelector('#obs-canvas-3d').classList.contains('hidden'));
  assert.equal(await ui.locator('#obs-canvas').isVisible(), false);
  await ui.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (["webgl", "webgl2", "experimental-webgl"].includes(type)) return null;
      return getContext.call(this, type, ...args);
    };
  });
  await ui.goto('http://127.0.0.1:1456/index.html');
  await ui.waitForFunction(
    () => !document.querySelector("#render-error").classList.contains("hidden"),
  );
  assert.equal(await ui.locator("#render-error").isVisible(), true);
  assert.equal(await ui.locator("#pet-canvas").isVisible(), false);
  assert.deepEqual(uiErrors, []);
  checks.ui = {
    swatMenuMatchesTemperament: true,
    sculptedCatMenuHides2d: true,
    forced2dClickStill3d: true,
    mainUses3d: true,
    pickerStays3d: true,
    obsOverrideStays3d: true,
    missingGpuShowsErrorWithout2d: true,
  };
  await ui.close();

  checks.errors = errors;
  assert.deepEqual(errors, []);
  writeFileSync(
    `${outputDir}/browser-results.json`,
    JSON.stringify(checks, null, 2),
  );
  console.log(JSON.stringify(checks, null, 2));
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
  }
}
