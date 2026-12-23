import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const hachiwareOnly = process.argv.includes('--hachiware');
const mode = hachiwareOnly ? 'hachiware' : 'duo';
const port = hachiwareOnly ? 1458 : 1457;
const capture = process.argv.includes('--capture') || process.argv.includes('--capture-hachiware');
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--mode', mode, '--host', '127.0.0.1', '--port', String(port)], {
  stdio: ['ignore', 'pipe', 'inherit'],
});
let browser;
try {
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (data) => { if (String(data).includes('Local:')) resolve(); });
    server.on('error', reject);
    server.on('exit', (code) => reject(new Error(`Vite exited (${code})`)));
    setTimeout(() => reject(new Error('Vite startup timed out')), 15000).unref();
  });
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({
    viewport: { width: 420, height: 440 }, deviceScaleFactor: 1, timezoneId: 'Asia/Shanghai',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (line) => { if (line.type() === 'error') errors.push(line.text()); });
  await page.addInitScript((hachiwareOnly) => {
    let next = 0;
    const callbacks = new Map();
    const listeners = new Map();
    let settings = {
      catBreed: new URLSearchParams(location.search).get('appearance') || (hachiwareOnly ? 'hachiware' : 'tudou'),
      scale: 1, clickThroughLocked: false, alwaysOnTop: true, showKeyBubbles: true,
      soundEnabled: false, renderMode: '3d', keyboardLayout: '65', keyboardOrientation: 'viewer', tailKeyIds: [],
      facingAngle: Number(sessionStorage.getItem('testFacingAngle') ?? 0),
      hachiwareOutfit: sessionStorage.getItem('testHachiwareOutfit'),
      hachiwareHolidayOutfits: sessionStorage.getItem('testHachiwareHolidayOutfits') !== 'false' ? undefined : false,
      hideHachiwareHeldProps: sessionStorage.getItem('testHideHeld') === 'true',
      hideHachiwareDeskProps: sessionStorage.getItem('testHideHachiwareDeskProps') === 'true',
    };
    window.sendNative = (event, payload) => {
      for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ payload });
    };
    window.hasNativeListener = (event) => listeners.has(event);
    window.updateTestSettings = (patch) => {
      settings = { ...settings, ...patch };
      window.sendNative('kuro-settings', settings);
    };
    window.testUpdate = {
      currentVersion: '5.1.0', latestVersion: '5.1.2', hasUpdate: true,
      releaseUrl: hachiwareOnly ? 'https://github.com/keyu98/kurocat/releases/tag/v5.1.2-hachiware'
        : 'https://github.com/keyu98/kurocat/releases/tag/v5.1.2-duo',
      downloadUrl: hachiwareOnly ? 'https://github.com/keyu98/kurocat/releases/download/v5.1.2-hachiware/KuroCatHachiware-Windows-x64-v5.1.2.exe'
        : 'https://github.com/keyu98/kurocat/releases/download/v5.1.2-duo/TudouFacai-Windows-x64-v5.1.2.exe',
    };
    window.installCalls = [];
    window.wandCalls = [];
    window.fishingCalls = [];
    window.screenshotSelections = [];
    window.screenshotReady = false;
    window.screenshotFrameReads = 0;
    window.headReferences = [];
    if (location.pathname === '/fishing.html') localStorage.setItem('fishing-boat-anchor', '[0.58,0.53]');
    if (location.pathname === '/obs.html') {
      window.EventSource = class extends EventTarget {
        constructor() {
          super();
          window.emitObs = (event, data) => this.dispatchEvent(new MessageEvent(event, { data: JSON.stringify(data) }));
        }
      };
    }
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener(event, id) {
        const remaining = (listeners.get(event) ?? []).filter((listener) => listener !== id);
        if (remaining.length) listeners.set(event, remaining);
        else listeners.delete(event);
        callbacks.delete(id);
      },
    };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback(fn) { callbacks.set(++next, fn); return next; },
      unregisterCallback(id) { callbacks.delete(id); },
      async invoke(cmd, args) {
        if (cmd === 'get_settings') return settings;
        if (cmd === 'get_cats') return [];
        if (cmd === 'get_installed_outfits') return [];
        if (cmd === 'get_outfit_market') return { outfits: [], cached: false, fetchedAt: Math.floor(Date.now() / 1000) };
        if (cmd === 'get_screenshot_shortcut') {
          return settings.catBreed === 'hachiware'
            ? { shortcut: sessionStorage.getItem('testScreenshotShortcut') ?? 'CommandOrControl+Shift+9', warning: null }
            : null;
        }
        if (cmd === 'set_screenshot_shortcut') {
          if (args.shortcut.endsWith('KeyP')) throw new Error('快捷键已被占用');
          sessionStorage.setItem('testScreenshotShortcut', args.shortcut);
          return { shortcut: args.shortcut, warning: null };
        }
        if (cmd === 'screenshot_frame') {
          window.screenshotFrameReads++;
          const canvas = document.createElement('canvas');
          canvas.width = 840;
          canvas.height = 880;
          const context = canvas.getContext('2d');
          context.fillStyle = 'rgb(76, 145, 185)';
          context.fillRect(0, 0, canvas.width, canvas.height);
          const png = await new Promise((done) => canvas.toBlob(done, 'image/png'));
          return png.arrayBuffer();
        }
        if (cmd === 'screenshot_picker_ready') {
          window.screenshotReady = args.loaded;
          return null;
        }
        if (cmd === 'finish_screenshot_selection') {
          window.screenshotSelections.push(args.area);
          return null;
        }
        if (cmd === 'get_app_version') return '5.1.0';
        if (cmd === 'toggle_feather_wand' || cmd === 'stop_feather_wand') {
          window.wandCalls.push(cmd);
          return null;
        }
        if (cmd === 'attach_feather_wand') return { ...settings, spawnX: .20, spawnY: .78, headHeight: 86 };
        if (cmd === 'feather_wand_cursor') {
          return { x: .64, y: .42, inside: !new URLSearchParams(location.search).has('size-check') };
        }
        if (cmd === 'set_feather_wand_reference' || cmd === 'set_fishing_cat_reference') {
          window.headReferences.push(args.reference ?? args);
          return null;
        }
        if (cmd === 'attach_fishing') {
          return { settings, journal: { fish: [], history: [] }, insets: [0, 0, 0, 0] };
        }
        if (cmd === 'get_fishing_journal') return { fish: [], history: [] };
        if (cmd === 'fishing_pulse') {
          const keystrokes = window.fishingKeystrokes ?? 0;
          window.fishingKeystrokes = 0;
          return { keystrokes, nearBasket: false };
        }
        if (cmd === 'show_fishing' || cmd === 'toggle_fishing' || cmd === 'add_fishing_catch' || cmd === 'open_fishing_journal') {
          window.fishingCalls.push(cmd);
          return null;
        }
        if (cmd === 'check_for_update') return window.testUpdate;
        if (cmd === 'install_update') {
          window.installCalls.push(args);
          window.sendNative('kuro-update-status', {
            stage: 'downloading', message: '正在下载', info: window.testUpdate,
            downloadedBytes: 1048576, totalBytes: 4194304,
          });
          return null;
        }
        if (cmd === 'open_context_menu') throw new Error('Use the inline menu in Chromium');
        if (cmd === 'preview_facing_angle') { window.previewedFacingAngle = args.angle; return null; }
        if (cmd === 'set_edge_peek_bounds') window.peekBounds = args.bounds;
        if (cmd === 'clear_edge_peek') {
          window.edgePeekCleared = true;
          return null;
        }
        if (cmd === 'start_pet_drag') {
          window.lastDragArgs = args;
          if (args.onDrag && window.holdDrag) {
            let index = 0;
            window.reportDrag = (message) => callbacks.get(args.onDrag.id)?.({ index: index++, message });
            return new Promise((resolve) => {
              window.finishDrag = () => {
                callbacks.get(args.onDrag.id)?.({ index, end: true });
                window.reportDrag = undefined;
                resolve(true);
              };
            });
          }
          return true;
        }
        if (cmd === 'update_settings') {
          sessionStorage.setItem('testHideHeld', String(Boolean(args.patch.hideHachiwareHeldProps)));
          sessionStorage.setItem('testHideHachiwareDeskProps', String(Boolean(args.patch.hideHachiwareDeskProps)));
          sessionStorage.setItem('testHachiwareOutfit', args.patch.hachiwareOutfit ?? 'classic');
          sessionStorage.setItem('testHachiwareHolidayOutfits', String(args.patch.hachiwareHolidayOutfits !== false));
          sessionStorage.setItem('testFacingAngle', String(args.patch.facingAngle));
          updateTestSettings(args.patch);
          return settings;
        }
        if (cmd === 'plugin:event|listen') {
          listeners.set(args.event, [...(listeners.get(args.event) ?? []), args.handler]);
          return args.handler;
        }
        return null;
      },
    };
  }, hachiwareOnly);
  const canvas = page.locator('#pet-canvas-3d');
  if (!hachiwareOnly) {
    await page.goto(`http://127.0.0.1:${port}/?appearance=tudou-facai`);
    await canvas.waitFor({ state: 'visible' });
    await page.waitForFunction(() => hasNativeListener('kuro-edge-peek'));
    for (const [edge, axis, boundary] of [
      ['left', 0, 0], ['top', 1, 0], ['right', 2, 1], ['bottom', 3, 1],
    ]) {
      await page.evaluate((edge) => { window.peekBounds = []; sendNative('kuro-edge-peek', edge); }, edge);
      await page.locator(`#pet-canvas-3d[data-edge-peek="${edge}"]`).waitFor();
      await page.waitForFunction(() => peekBounds.length === 2);
      const side = edge === 'left' || edge === 'right';
      const frame = await page.evaluate(({ side, boundary }) => {
        const canvas = document.querySelector('#edge-peek-canvas');
        const { width, height } = canvas;
        const ctx = canvas.getContext('2d');
        const pixels = ctx.getImageData(0, 0, width, height).data;
        const pawElements = document.querySelectorAll('#edge-peek-paws > div:not([hidden]) > span');
        return {
          bounds: peekBounds,
          silhouettes: peekBounds.map(([left, top, right, bottom]) => {
            let opaque = 0;
            let atEdge = 0;
            for (let y = Math.floor(top * height); y < Math.ceil(bottom * height); y++) {
              for (let x = Math.floor(left * width); x < Math.ceil(right * width); x++) {
                if (pixels[(y * width + x) * 4 + 3] < 220) continue;
                opaque++;
                const depth = side ? (boundary ? width - x : x) : (boundary ? height - y : y);
                if (depth <= 3) atEdge++;
              }
            }
            return { opaque, atEdge };
          }),
          paws: [...pawElements].map((paw) => {
            const { left, top, right, bottom } = paw.getBoundingClientRect();
            return [left, top, right - innerWidth, bottom - innerHeight];
          }),
        };
      }, { side, boundary });
      assert.ok(frame.bounds.every((bounds) => Math.abs(bounds[axis] - boundary) < 0.01), JSON.stringify(frame));
      const along = side ? 1 : 0;
      assert.ok(frame.bounds[0][along + 2] < frame.bounds[1][along], JSON.stringify(frame));
      assert.ok(frame.silhouettes.every(({ opaque, atEdge }) => opaque > 1200 && atEdge > 80), JSON.stringify(frame));
      assert.equal(frame.paws.length, 4);
      assert.ok(frame.paws.every((paw) => Math.abs(paw[axis]) < 5), JSON.stringify(frame.paws));
      if (process.argv.includes('--capture')) await page.screenshot({ path: join(tmpdir(), `kurocat-duo-edge-${edge}.png`) });
    }
    await page.evaluate(() => sendNative('kuro-edge-peek', null));
    await page.locator('#pet-canvas-3d:not([data-edge-peek])').waitFor();
    await page.locator('#edge-peek-paws').waitFor({ state: 'hidden' });
    await page.evaluate(() => sendNative('kuro-edge-peek', 'bottom'));
    await page.locator('#pet-canvas-3d[data-edge-peek="bottom"]').waitFor();
    for (const x of [126, 294]) {
      await canvas.click({ position: { x, y: 412 } });
      await page.waitForFunction((x) => {
        const point = lastDragArgs?.normalGrab;
        return point && point[1] < 230 && (x < 210 ? point[0] < 195 : point[0] > 245);
      }, x);
    }
    await page.evaluate(() => sendNative('kuro-edge-peek', null));
    await page.locator('#pet-canvas-3d:not([data-edge-peek])').waitFor();
    const coldStart = await page.evaluate(async () => {
      const { KuroCatEngine3D } = await import('/src/catEngine3d.ts');
      let cat;
      const resize = KuroCatEngine3D.prototype.resize;
      KuroCatEngine3D.prototype.resize = function () { cat = this; resize.call(this); };
      try { window.dispatchEvent(new Event('resize')); }
      finally { KuroCatEngine3D.prototype.resize = resize; }
      const visible = (mesh) => {
        for (let part = mesh; part; part = part.parent) if (!part.visible) return false;
        return true;
      };
      const genericParts = [...cat.tailLimb.objects, ...cat.arms.flatMap((arm) => [...arm.limb.objects, arm.paw])];
      return { duo: cat.isDuoCooperationActive, genericPartsVisible: genericParts.filter(visible).length };
    });
    if (process.argv.includes('--capture')) await page.screenshot({ path: join(tmpdir(), 'kurocat-duo-cold-start.png') });
    assert.deepEqual(coldStart, { duo: true, genericPartsVisible: 0 }, 'Restoring the pair appearance must hide the default model');
  }
  await page.goto(`http://127.0.0.1:${port}`);
  await canvas.waitFor({ state: 'visible' });
  await page.waitForFunction(() => hasNativeListener('kuro-edge-peek'));
  await page.evaluate(() => sendNative('kuro-edge-peek', 'right'));
  await page.waitForFunction(() => window.peekBounds?.length === 1);
  assert.equal(await page.locator('#edge-peek-paws > div:not([hidden]) > span').count(), 2);
  await page.evaluate(() => sendNative('kuro-edge-peek', null));
  await page.locator('#edge-peek-canvas').waitFor({ state: 'hidden' });
  await page.evaluate(async () => {
    const { KuroCatEngine3D } = await import('/src/catEngine3d.ts');
    const resize = KuroCatEngine3D.prototype.resize;
    KuroCatEngine3D.prototype.resize = function () { window.g = this; resize.call(this); };
    window.dispatchEvent(new Event('resize'));
    cancelAnimationFrame(g.rafId);
    clearTimeout(g.idleTimer);
    g.rafId = g.idleTimer = null;
    window.advance = (seconds) => {
      for (let i = 0; i < Math.round(seconds * 60); i++) g.update(1 / 60);
      g.renderer.render(g.scene, g.camera);
      g.edgePeek?.render(g.desktopHeads(), g.mirrored);
    };
    window.press = (vk, repeat = false) => sendNative('kuro-input', { kind: 'keyDown', vk, repeat });
    window.release = (vk) => sendNative('kuro-input', { kind: 'keyUp', vk });
    window.moveCursor = (relX, relY) => {
      sendNative('kuro-cursor', { relX, relY, insideWindow: true, overCat: false });
      advance(0.4);
    };
    window.keyState = (id) => {
      const key = g.desk.getKeyById(id);
      const match = g.cooperation.cats.find((cat) => cat.paws.some((paw) => paw.stroke?.id === id));
      const paw = match?.paws.find((entry) => entry.stroke?.id === id);
      const error = paw ? match.root.localToWorld(paw.position.clone()).sub(g.desk.keyTopWorld(id)) : null;
      return { side: match?.side ?? 0, down: key.down, distance: error?.length() ?? null };
    };
    window.aimAtCat = (side) => {
      const cat = g.cooperation.cats[side < 0 ? 0 : 1];
      for (let y = 0.34; y < 0.55; y += 0.015) {
        for (let x = side < 0 ? 0.24 : 0.57; x < (side < 0 ? 0.47 : 0.80); x += 0.015) {
          g.cursorNdc.set(x * 2 - 1, 1 - y * 2);
          g.raycaster.setFromCamera(g.cursorNdc, g.camera);
          const hit = cat.hit(g.raycaster);
          if (hit && cat.headHit(hit)) {
            sendNative('kuro-cursor', { relX: x, relY: y, insideWindow: true, overCat: true });
            return;
          }
        }
      }
      throw new Error(`Unable to find head for ${side}`);
    };
  });
  // DEV-214 台词气泡：小八专属，总开关默认开；非小八外观不触发。
  await page.evaluate(() => updateTestSettings({ showSpeechBubbles: true }));
  assert.equal(await page.evaluate(() => {
    g.triggerSpeechScene('fishCatch', { fish: '小鲫鱼', rarity: '常见' });
    advance(0.1);
    return document.querySelectorAll('.speech-bubble:not(.speech-bubble--hidden)').length;
  }), hachiwareOnly ? 1 : 0, 'speech bubbles only appear for Hachiware');
  if (!hachiwareOnly) {
    assert.equal(await page.evaluate(() => g.isDuoCooperationActive), false);
    await canvas.click({ button: 'right' });
    const pair = page.locator('[data-breed="tudou-facai"]');
    assert.match(await pair.textContent(), /土豆&发财/);
    assert.equal(await page.locator('[data-action="preview-paw-handoff"]').count(), 0);
    await pair.click();
    assert.match(await pair.getAttribute('class'), /\bactive\b/);
    assert.equal(await page.evaluate(() => g.isDuoCooperationActive && !g.catRoot.visible), true);
    assert.equal(await page.evaluate(() => { advance(0.85); return g.cooperation.isTransitioning && g.cooperation.flash.visible; }), true);
    await page.evaluate(() => advance(0.8));
    assert.equal(await page.evaluate(() => g.cooperation.isTransitioning), false);

    const cursorPoses = await page.evaluate(() => {
      const readPoses = () => g.cooperation.cats.map((cat) => {
        const { x, y } = cat.model.eyes[0].uniforms.uGaze.value;
        return { x, y, yaw: cat.head.rotation.y, pitch: cat.head.rotation.x };
      });
      const move = (relX, relY) => {
        sendNative('kuro-cursor', { relX, relY, insideWindow: false, overCat: false });
        advance(0.35);
        return readPoses();
      };
      const upperLeft = move(-0.2, -0.15);
      const lowerRight = move(1.2, 1.15);
      const between = move(0.5, -0.1);
      advance(2.8);
      return { upperLeft, lowerRight, between, resting: readPoses() };
    });
    for (const [index, left] of cursorPoses.upperLeft.entries()) {
      const right = cursorPoses.lowerRight[index];
      assert.ok(left.x < -0.07 && right.x > 0.07 && left.y > 0.04 && right.y < -0.04,
        'Both cats track the pointer with their pupils, including outside the pet window');
      assert.ok(left.yaw < -0.18 && right.yaw > 0.18 && right.pitch - left.pitch > 0.12,
        'Both heads turn and tilt toward the pointer');
    }
    assert.ok(cursorPoses.between[0].x > 0.02 && cursorPoses.between[1].x < -0.02,
      'Each cat tracks the same pointer relative to its own position');
    assert.ok(cursorPoses.resting.every(({ x, y }) => Math.abs(x) < 0.02 && Math.abs(y) < 0.025),
      'Both cats relax their gaze when the pointer stops moving');

    for (const [edge, angle] of [['left', 56], ['right', -56], ['top', 180], ['bottom', 0]]) {
      const gaze = await page.evaluate(({ edge, angle }) => {
        const rotation = angle * Math.PI / 180;
        const read = () => g.cooperation.cats.map((cat) => {
          const { x, y } = cat.model.eyes[0].uniforms.uGaze.value;
          const u = x * innerWidth / 0.14;
          const v = -y * innerHeight / 0.12;
          return [u * Math.cos(rotation) - v * Math.sin(rotation), u * Math.sin(rotation) + v * Math.cos(rotation)];
        });
        sendNative('kuro-edge-peek', edge);
        advance(0.3);
        moveCursor(0.28, 0.28);
        const before = read();
        moveCursor(0.72, 0.28);
        const right = read();
        moveCursor(0.28, 0.72);
        const down = read();
        sendNative('kuro-edge-peek', null);
        return before.map(([x, y], index) => [right[index][0] - x, down[index][1] - y]);
      }, { edge, angle });
      assert.ok(gaze.every(([right, down]) => right > 12 && down > 12),
        `Both cats track right and down on the ${edge} edge: ${JSON.stringify(gaze)}`);
    }

    for (const [layout, keyboardOrientation, modifierSide, vk, partnerKey] of [
      ['65', 'viewer', -1, 0x50, 'p'],
      ['108', 'cat', 1, 0x69, 'np_9'],
    ]) {
      await page.setViewportSize({ width: layout === '108' ? 540 : 420, height: 440 });
      await page.evaluate(({ layout, keyboardOrientation, vk }) => {
        updateTestSettings({ keyboardLayout: layout, keyboardOrientation });
        advance(0.2);
        press(0xa0);
        advance(0.17);
        press(vk);
        press(vk, true);
        advance(0.35);
      }, { layout, keyboardOrientation, vk });
      const [modifier, partner, held] = await page.evaluate((id) => [keyState('lshift'), keyState(id), g.cooperation.held.size], partnerKey);
      assert.equal(held, 2, 'Repeated events do not claim more paws');
      assert.equal(modifier.side, modifierSide);
      assert.equal(partner.side, -modifierSide);
      assert.ok(modifier.down && modifier.distance < 0.08 && partner.down && partner.distance < 0.08, 'Both paws reach the shared keyboard');
      if (process.argv.includes('--capture')) await page.screenshot({ path: join(tmpdir(), `kurocat-duo-cooperation-${layout}.png`) });
      await page.evaluate((vk) => { release(vk); advance(0.4); press(0x20); advance(0.13); }, vk);
      assert.deepEqual(await page.evaluate((id) => [keyState('lshift').down, keyState(id).down, keyState('space').side], partnerKey), [true, false, -modifierSide]);
      await page.evaluate(() => { release(0x20); release(0xa0); advance(0.4); });
      assert.equal(await page.evaluate(() => g.cooperation.held.size === 0 && !keyState('lshift').down && !keyState('space').down), true);
    }

    await page.evaluate(() => {
      press(0xa0);
      sendNative('kuro-privacy', true);
      press(0x50);
      advance(0.3);
    });
    assert.equal(await page.evaluate(() => g.cooperation.held.size === 0 && !keyState('lshift').down && !keyState('p').down &&
      g.cooperation.cats.every((cat) => cat.model.eyes.every((eye) => eye.uniforms.uOpen.value === 0)) && g.popups.length === 0), true);
    await page.evaluate(() => {
      sendNative('kuro-privacy', false);
      press(0x50);
      release(0x50);
      advance(0.10);
    });
    assert.equal(await page.evaluate(() => keyState('p').down && keyState('p').distance < 0.08), true, 'A quick tap still reaches a key');
    await page.evaluate(() => { advance(0.35); });
    assert.equal(await page.evaluate(() => keyState('p').side === 0 && !keyState('p').down), true);
    await page.evaluate(() => { press(0xa0); press(0x10); release(0xa0); advance(0.3); });
    assert.equal(await page.evaluate(() => keyState('lshift').down && g.cooperation.held.size === 1), true);
    await page.evaluate(() => { release(0x10); advance(0.35); });
    assert.equal(await page.evaluate(() => keyState('lshift').side === 0 && !keyState('lshift').down), true);
    await page.setViewportSize({ width: 420, height: 440 });
    await page.evaluate(() => {
      updateTestSettings({ keyboardLayout: '65', keyboardOrientation: 'viewer', collarColor: 'red', headphoneMode: 'on' });
      advance(0.15);
      aimAtCat(-1);
      advance(0.18);
    });
    assert.equal(await page.evaluate(() => g.cooperation.cats[0].isPetting(g.elapsed) &&
      g.cooperation.cats[0].model.eyes[0].uniforms.uOpen.value < 0.22 && !g.cooperation.swat.isActive(g.elapsed * 1000)), true);
    await page.evaluate(() => { aimAtCat(1); advance(0.25); });
    assert.equal(await page.evaluate(() => g.cooperation.cats[1].model.swatPaw.root.visible && g.cooperation.swat.isWindingUp(g.elapsed * 1000)), true);
    await page.evaluate(() => advance(0.93));
    assert.equal(await page.evaluate(() => g.clawScratches.sprite.visible), true);
    assert.equal(await page.evaluate(() => g.cooperation.cats.every((cat) => cat.headset.visible && cat.collar.visible)), true);
    await page.evaluate(() => { updateTestSettings({ collarColor: 'none', headphoneMode: 'off' }); window.holdDrag = true; });
    await canvas.hover({ position: { x: 218, y: 215 } });
    await page.mouse.down();
    await page.waitForFunction(() => typeof window.reportDrag === 'function');
    assert.equal(await page.evaluate(() => { advance(0.12); return g.cooperation.cats.every((cat) => cat.root.position.y === 0); }), true);
    await page.evaluate(() => { reportDrag({ kind: 'move', dx: 35, dy: -6 }); advance(0.15); });
    assert.equal(await page.evaluate(() => g.cooperation.cats.every((cat) => cat.root.position.y > 0.23 && cat.root.rotation.z < -0.055)), true);
    await page.evaluate(() => { reportDrag({ kind: 'move', dx: -40, dy: 7 }); advance(0.15); });
    assert.equal(await page.evaluate(() => g.cooperation.cats.every((cat) => cat.root.rotation.z > 0.04)), true);
    await page.evaluate(() => { reportDrag({ kind: 'shake' }); advance(0.34); });
    assert.equal(await page.evaluate(() => g.cooperation.cats.every((cat) => cat.stars.every((star) => star.visible) &&
      cat.model.eyes.every((eye) => eye.uniforms.uDizzy.value > 0.95))), true);
    assert.equal(await page.evaluate(() => g.cooperation.cats.every((cat) => cat.root.scale.y / cat.root.scale.x > 1.26 &&
      cat.paws.every((paw) => paw.position.y < -0.035) &&
      cat.arm.v1.distanceTo(cat.arm.v0.clone().lerp(cat.arm.v2, 0.48)) < 0.025 &&
      [...cat.pads, ...cat.hindPaws].every((paw) => paw.position.clone().set(0, 0, 1).applyQuaternion(paw.quaternion).y < -0.85))),
    true, 'Both lifted cats straighten their legs and point their toes down');
    if (process.argv.includes('--capture')) await page.screenshot({ path: join(tmpdir(), 'kurocat-duo-appearance-dizzy.png') });
    await page.mouse.up();
    await page.evaluate(() => finishDrag());
    await page.locator('.pet-dragging').waitFor({ state: 'detached' });
    await page.evaluate(() => advance(0.65));
    assert.equal(await page.evaluate(() => g.cooperation.cats.every((cat) => Math.abs(cat.root.position.y) < 0.008 &&
      Math.abs(cat.root.rotation.z) < 0.008 && Math.abs(cat.root.scale.y - cat.root.scale.x) < 0.003 &&
      [...cat.pads, ...cat.hindPaws].every((paw) => Math.abs(paw.rotation.x) < 0.008))), true);
    await page.evaluate(() => { advance(2.4); g.elapsed += 20; advance(1.1); });
    assert.deepEqual(await page.evaluate(() => g.cooperation.cats.map((cat) => cat.isAsleep && cat.zzz.visible)), [true, false]);
    await page.evaluate(() => { g.elapsed += 8; advance(1.1); });
    assert.equal(await page.evaluate(() => g.cooperation.isAsleep && g.cooperation.cats.every((cat) => cat.zzz.visible &&
      cat.stars.every((star) => !star.visible) && cat.model.eyes.every((eye) => eye.uniforms.uOpen.value === 0))), true);
    if (process.argv.includes('--capture')) await page.screenshot({ path: join(tmpdir(), 'kurocat-duo-appearance-sleep.png') });
    await page.evaluate(() => { press(0x41); advance(0.28); });
    assert.deepEqual(await page.evaluate(() => g.cooperation.cats.map((cat) => cat.isAsleep)), [false, true]);
    await page.evaluate(() => {
      sendNative('kuro-cursor', { relX: 1.15, relY: 0.35, insideWindow: false, overCat: false });
      advance(0.32);
    });
    assert.equal(await page.evaluate(() => g.cooperation.cats.every((cat) => !cat.isAsleep)), true,
      'Pointer movement also wakes the cat that was not typing');
    await page.evaluate(() => {
      release(0x41);
      updateTestSettings({ tailKeyMode: 'custom', tailKeyIds: ['enter'] });
      press(0x0d);
      advance(0.14);
    });
    assert.equal(await page.evaluate(() => g.cooperation.cats.some((cat) => cat.tailStroke?.id === 'enter') && g.desk.getKeyById('enter').down), true);
    await page.evaluate(() => { release(0x0d); advance(0.35); });
    await canvas.click({ button: 'right' });
    await page.locator('[data-breed="orange-white-longhair"]').click();
    assert.equal(await page.evaluate(() => { advance(0.58); return g.cooperation.isTransitioning && g.cooperation.flash.visible; }), true);
    await page.evaluate(() => advance(0.95));
    assert.equal(await page.evaluate(() => !g.isDuoCooperationActive && g.currentSkin.id === 'orange-white-longhair' && g.catRoot.visible), true);
    for (const id of ['orange-white-longhair', 'tudou']) {
      await page.evaluate((id) => { if (g.currentSkin.id !== id) updateTestSettings({ catBreed: id }); advance(1.7); }, id);
      const gazeDelta = await page.evaluate(() => {
        sendNative('kuro-edge-peek', 'top');
        advance(0.3);
        moveCursor(0.28, 0.2);
        const start = g.longhairModel.eyes[0].uniforms.uGaze.value.x;
        moveCursor(0.72, 0.2);
        const end = g.longhairModel.eyes[0].uniforms.uGaze.value.x;
        sendNative('kuro-edge-peek', null);
        advance(0.4);
        return start - end;
      });
      assert.ok(gazeDelta > 0.05, `The ${id} top-edge pose tracks the screen pointer: ${gazeDelta}`);
      const restingHeadScale = await page.evaluate(() => g.headMount.getWorldScale(g.tmpV1.clone()).y);
      await canvas.hover({ position: { x: 215, y: 205 } });
      await page.mouse.down();
      await page.waitForFunction(() => typeof window.reportDrag === 'function');
      await page.evaluate(() => { reportDrag({ kind: 'move', dx: 42, dy: 4 }); advance(0.18); });
      assert.equal(await page.evaluate(() => g.catRoot.position.y > 0.23 && g.catRoot.rotation.z < -0.04 &&
        g.catShadow.getWorldPosition(g.tmpV1.clone()).y < 0.02 && g.paws.L.pos.y > 0.16), true);
      await page.evaluate(() => { reportDrag({ kind: 'shake' }); advance(0.26); });
      assert.equal(await page.evaluate(() => g.dizzyStars.every((star) => star.visible)), true);
      if (process.argv.includes('--capture')) await page.screenshot({ path: join(tmpdir(), `kurocat-pickup-${id}.png`) });
      const shape = await page.evaluate(() => ({
        torsoRatio: g.catRoot.scale.y / g.catRoot.scale.x,
        headScale: g.headMount.getWorldScale(g.tmpV1.clone()).y,
        paws: [g.paws.L, g.paws.R].map((paw) => g.catRoot.worldToLocal(paw.pos.clone()).y),
        armBend: g.arms.map(({ shoulder, hand, c1, c2 }) => Math.max(
          c1.distanceTo(shoulder.clone().lerp(hand, 0.36)), c2.distanceTo(shoulder.clone().lerp(hand, 0.72)),
        )),
        toeDirection: [...g.hindPaws, ...(g.longhairModel.shorthair ? g.longhairModel.toeCaps : g.carriedFrontFeet)].map((foot) =>
          foot.position.clone().set(0, 0, 1).applyQuaternion(foot.quaternion).y),
      }));
      assert.ok(shape.torsoRatio > 1.26 && Math.abs(shape.headScale - restingHeadScale) < 0.015 &&
        shape.paws.every((height) => height < -0.025) && shape.armBend.every((bend) => bend < 0.025) &&
        shape.toeDirection.every((y) => y < -0.85),
      `The ${id} torso lengthens and legs straighten while the head keeps its proportions: ${JSON.stringify(shape)}`);
      assert.equal(await page.evaluate(() => {
        g.renderer.render(g.scene, g.camera);
        const gl = g.renderer.getContext();
        const row = new Uint8Array(gl.drawingBufferWidth * 4);
        for (const y of [0, gl.drawingBufferHeight - 1]) {
          gl.readPixels(0, y, gl.drawingBufferWidth, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
          if (row.some((channel, i) => i % 4 === 3 && channel > 10)) return false;
        }
        return true;
      }), true, 'The carried cat, dizzy stars and keyboard fit inside the window');
      await page.mouse.up();
      await page.evaluate(() => finishDrag());
      await page.locator('.pet-dragging').waitFor({ state: 'detached' });
      await page.evaluate(() => advance(0.65));
      assert.equal(await page.evaluate(() => Math.abs(g.catRoot.position.y) < 0.008 && Math.abs(g.catRoot.rotation.z) < 0.008 &&
        Math.abs(g.catRoot.scale.y - g.catRoot.scale.x) < 0.003 && g.carriedFrontFeet.every((foot) => !foot.visible) &&
        [...g.hindPaws, ...g.longhairModel.toeCaps].every((foot) => Math.abs(foot.rotation.x) < 0.008)), true);
    }
  }
  await canvas.click({ button: 'right' });
  const hachiware = page.locator('[data-breed="hachiware"]');
  const outfitEntry = page.getByRole('button', { name: '装扮', exact: true });
  const outfitPanel = page.getByRole('region', { name: '装扮', exact: true });
  const currentOutfit = page.locator('#hachiware-outfit-current');
  await page.evaluate(() => updateTestSettings({ collarColor: 'red', headPatSwatChance: 1 }));
  await page.evaluate(() => {
    window.peekBounds = [];
    sendNative('kuro-edge-peek', 'left');
    advance(0.2);
  });
  await page.locator('#pet-canvas-3d[data-edge-peek="left"]').waitFor();
  if (hachiwareOnly) {
    assert.equal(await page.title(), 'KuroCat 小八版');
    assert.equal(await page.locator('#cat-picker-row').count(), 0);
  } else {
    await outfitEntry.waitFor({ state: 'hidden' });
    await hachiware.click();
    await page.locator('#context-menu').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => g.hachiware?.root.visible === true);
    await canvas.click({ button: 'right' });
  }
  await outfitPanel.waitFor({ state: 'hidden' });
  await outfitEntry.click();
  await outfitPanel.waitFor();
  const classicOutfit = page.getByRole('button', { name: '原版', exact: true });
  const hideHeld = page.getByRole('switch', { name: '隐藏手持物', exact: true });
  const holidayOutfits = page.getByRole('switch', { name: '节日自动换装', exact: true });
  const localOutfitsTab = outfitPanel.getByRole('tab', { name: /本地装扮/ });
  const marketOutfitsTab = outfitPanel.getByRole('tab', { name: '装扮市场', exact: true });
  await localOutfitsTab.waitFor();
  assert.equal(await localOutfitsTab.getAttribute('aria-selected'), 'true', 'Local outfits tab is selected by default');
  await marketOutfitsTab.click();
  assert.equal(await page.getByRole('button', { name: '批量下载或更新', exact: true }).isDisabled(), true);
  await localOutfitsTab.click();
  assert.equal(await holidayOutfits.getAttribute('aria-checked'), 'true', 'Older settings default to automatic holiday outfits');
  assert.equal(await hideHeld.getAttribute('aria-checked'), 'false');
  await hideHeld.click();
  assert.equal(await page.evaluate(() => g.hachiware.heldPropsHidden), true);
  await hideHeld.click();
  assert.equal(await page.evaluate(() => g.hachiware.heldPropsHidden), false);
  assert.equal(await classicOutfit.getAttribute('aria-pressed'), 'true', 'Uninstalled outfits are not selectable');
  await page.waitForFunction(() => {
    const preview = document.querySelector('#hachiware-outfit-entry-thumb img');
    return preview?.naturalWidth > 0;
  });
  await page.keyboard.press('Escape');
  await outfitEntry.waitFor();
  await outfitPanel.waitFor({ state: 'hidden' });
  assert.equal(await outfitEntry.evaluate((button) => button === document.activeElement), true);
  assert.equal(await currentOutfit.textContent(), '原版');
  if (!hachiwareOnly) assert.match(await hachiware.getAttribute('class'), /\bactive\b/);
  await page.keyboard.press('Escape');
  await page.locator('#context-menu').waitFor({ state: 'hidden' });
  assert.match(await page.locator('#collar-row').getAttribute('class'), /\bhidden\b/);
  assert.match(await page.locator('#swat-chance-row').getAttribute('class'), /\bhidden\b/);
  const standingHeadWidth = await page.evaluate(() => {
    advance(.2);
    return g.desktopHeads()[0][2] - g.desktopHeads()[0][0];
  });
  for (const edge of ['left', 'right', 'top', 'bottom']) {
    const peekHeadWidth = await page.evaluate((edge) => {
      if (edge !== 'left') {
        window.peekBounds = [];
        sendNative('kuro-edge-peek', edge);
      }
      advance(.42);
      return g.desktopHeads()[0][2] - g.desktopHeads()[0][0];
    }, edge);
    await page.locator(`#pet-canvas-3d[data-edge-peek="${edge}"]`).waitFor();
    await page.waitForFunction(() => peekBounds?.length === 1);
    assert.ok(Math.abs(peekHeadWidth / standingHeadWidth - 1) < .05,
      `Hachiware's head keeps its standing size on the ${edge} edge (${peekHeadWidth} vs ${standingHeadWidth})`);
    assert.equal(await page.locator('#edge-peek-paws .hachiware-peek:not([hidden]) > span').count(), 2);
    assert.deepEqual(await page.evaluate(() => g.hachiware.arms.map(({ mesh }) => mesh.visible)), [false, false],
      `The 3D front paws stay hidden while the two grips are shown on the ${edge} edge`);
    assert.ok(await page.evaluate(() => g.desktopHeads()[0][2] - g.desktopHeads()[0][0] > .45 && !window.edgePeekCleared));
    if (capture && edge === 'right') await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-peek.png'), omitBackground: true });
  }
  await page.evaluate(() => { sendNative('kuro-edge-peek', null); advance(.36); });
  await page.locator('#edge-peek-canvas').waitFor({ state: 'hidden' });
  await page.locator('#edge-peek-paws').waitFor({ state: 'hidden' });
  assert.deepEqual(await page.evaluate(() => g.hachiware.arms.map(({ mesh }) => mesh.visible)), [true, true]);
  // DEV-214：台词气泡框架 + 场景接线（idle 闲聊、总开关、入睡），此处置于
  // 屏幕边缘探头之外——探头期间气泡按设计静默。
  await page.waitForFunction(() => {
    const el = document.querySelector('.speech-bubble');
    return !el || el.classList.contains('speech-bubble--hidden');
  });
  const idleSpeech = await page.evaluate(async () => {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      g.triggerSpeechScene('idle');
      advance(0.1);
      const text = document.querySelector('.speech-bubble')?.textContent ?? '';
      if (/呼…|今天也要加油|真是不容易呢|加油加油/.test(text)) return text;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return document.querySelector('.speech-bubble')?.textContent ?? '';
  });
  assert.match(idleSpeech, /呼…|今天也要加油|真是不容易呢|加油加油/, 'idle speech line shows above Hachiware');
  // 总开关关闭时不显示任何台词气泡。
  assert.equal(await page.evaluate(async () => {
    updateTestSettings({ showSpeechBubbles: false });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    g.triggerSpeechScene('sleep');
    advance(0.1);
    return document.querySelectorAll('.speech-bubble:not(.speech-bubble--hidden)').length;
  }), 0, 'speech bubble toggle off hides bubbles');
  // 入睡场景接线（复用 asleep 状态切换事件）。
  const sleepSpeech = await page.evaluate(() => {
    updateTestSettings({ showSpeechBubbles: true });
    g.lastInput = -100;
    advance(29);
    return document.querySelector('.speech-bubble')?.textContent ?? '';
  });
  assert.match(sleepSpeech, /好困|晚安|明天再继续/, 'falling asleep speech line shows');
  await page.evaluate(() => { press(65); advance(6); });
  const screenshotStatus = page.locator('#screenshot-status');
  await page.evaluate(() => {
    sendNative('kuro-screenshot', { phase: 'selecting' });
    advance(.56);
  });
  await screenshotStatus.waitFor({ state: 'hidden' });
  assert.ok(await page.evaluate(() => {
    const prop = g.hachiware.screenshotCamera;
    return prop.root.visible && g.screenshotLift > .98 &&
      g.arms.every(({ s, hand }) =>
        g.hachiware.root.localToWorld(prop.grip(s, g.tmpV1.clone())).distanceTo(hand) < .015);
  }), 'Both paws hold the modeled camera during selection');
  const clearsCoat = await page.evaluate(() => {
    const model = g.hachiware;
    const prop = model.screenshotCamera;
    const strap = prop.root.getObjectByName('Hachiware camera strap');
    const vertices = strap.geometry.getAttribute('position');
    const ray = new g.raycaster.constructor();
    const local = g.tmpV1.clone();
    const point = local.clone();
    const outside = local.clone();
    const direction = local.clone();
    for (const [lift, press] of [[.18, 0], [1, 0], [1, 1]]) {
      prop.pose(lift, press, 0);
      strap.updateWorldMatrix(true, false);
      for (let index = 0; index < vertices.count; index += 13) {
        local.fromBufferAttribute(vertices, index);
        point.copy(local).applyMatrix4(strap.matrixWorld);
        outside.set(local.x, 0, local.z).normalize().multiplyScalar(2).add(local).applyMatrix4(strap.matrixWorld);
        ray.set(outside, direction.copy(point).sub(outside).normalize());
        const coat = ray.intersectObject(model.coat, false)[0];
        if (coat && coat.distance < outside.distanceTo(point)) return false;
      }
    }
    advance(.06);
    return true;
  });
  assert.ok(clearsCoat, 'The raised strap stays outside the coat through lift and shutter motion');
  if (capture) await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-camera.png'), omitBackground: true });
  await page.evaluate(() => {
    sendNative('kuro-screenshot', { phase: 'cancelled' });
    advance(.65);
  });
  await screenshotStatus.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => g.hachiware.screenshotCamera.root.visible), false);
  await page.evaluate(() => {
    sendNative('kuro-screenshot', { phase: 'selecting' });
    advance(.56);
    sendNative('kuro-screenshot', { phase: 'saved', path: 'Pictures/KuroCat/example.png', copied: true });
    advance(.06);
  });
  assert.equal(await screenshotStatus.textContent(), '咔嚓！已复制到剪贴板');
  assert.ok(await page.evaluate(() => g.hachiware.screenshotCamera.flash.visible));
  if (capture) await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-shutter.png'), omitBackground: true });
  await page.evaluate(() =>
    sendNative('kuro-screenshot', { phase: 'saved', path: 'Pictures/KuroCat/example.png', copied: false }));
  assert.equal(await screenshotStatus.textContent(), '截图已保存，复制到剪贴板失败');
  await page.evaluate(() => {
    advance(1.10);
    sendNative('kuro-screenshot', { phase: 'error', message: '截图失败' });
  });
  assert.equal(await page.evaluate(() => g.hachiware.screenshotCamera.root.visible), false);
  assert.equal(await screenshotStatus.textContent(), '截图失败');
  const outfitFaces = await page.evaluate(async () => {
    const { setInstalledOutfits } = await import('/src/hachiwareOutfits.ts');
    const { HACHIWARE_EXPRESSIONS } = await import('/src/hachiwareFace.ts');
    const model = g.hachiware;
    const pose = (name, tongue = 0) => {
      model.poseFace(name, .3, .1, -.2, 0, 0, tongue);
      return Object.keys(HACHIWARE_EXPRESSIONS).find((key) => HACHIWARE_EXPRESSIONS[key] === model.palette.uExpression.value);
    };
    const wear = async (preset) => {
      const id = 'community-example';
      setInstalledOutfits([{ id, sha256: preset }]);
      await model.loadOutfit(id, async () => new TextEncoder().encode(JSON.stringify({
        asset: { version: '2.0' }, scenes: [{ nodes: [0, 1] }],
        nodes: [{ name: 'head', extras: { hachiwareExpression: preset } },
          { name: 'body', children: [2, 3] }, { name: 'heldProp' }, { name: 'wings' }],
      })).buffer);
    };
    g.setHachiwareHeldPropsHidden(true);
    await wear('halloween');
    const held = model.activeOutfit.heldProp;
    const states = [held.visible, model.activeOutfit.body.getObjectByName('wings').visible];
    g.setHachiwareHeldPropsHidden(false);
    states.push(held.visible);
    model.setSeatedPose(1);
    states.push(held.visible);
    model.setSeatedPose(0);
    states.push(held.visible);
    model.setPawsBusy(true);
    states.push(held.visible);
    model.setPawsBusy(false);
    states.push(held.visible);
    const face = pose('neutral');
    const blink = model.palette.uFace.value.x;
    const actions = ['focused', 'privacy', 'sleepy', 'smile', 'angry', 'surprise', 'tearful', 'idleSmile']
      .map((name) => [pose(name, 2), model.palette.uFace.value.x, model.palette.uFocusTongue.value]);
    // A swatch, independent of any particular market outfit or expression name.
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    setInstalledOutfits([{ id: 'community-example', sha256: 'atlas' }]);
    await model.loadOutfit('community-example', async () => new TextEncoder().encode(JSON.stringify({
      asset: { version: '2.0' }, scenes: [{ nodes: [0] }],
      nodes: [{ name: 'head', extras: { hachiwareExpression: 'custom' }, children: [1] },
        { name: 'faceAtlas', mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
      accessors: [{ componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [0, 0, 0] }],
      extensionsUsed: ['KHR_materials_unlit'],
      materials: [{ extensions: { KHR_materials_unlit: {} }, pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
      textures: [{ source: 0 }], images: [{ uri: canvas.toDataURL() }],
    })).buffer);
    const map = model.palette.uOutfitFace.value;
    const custom = [pose('focused', 1), model.palette.uFocusTongue.value, map?.image.width,
      Boolean(model.activeOutfit.head.getObjectByName('faceAtlas')), pose('privacy'), model.palette.uFace.value.x];
    let disposed = false;
    map?.addEventListener('dispose', () => { disposed = true; });
    await wear('custom');
    custom.push(disposed, model.palette.uOutfitFace.value === null);
    const missingAtlas = pose('neutral');
    await wear('unknown');
    const fallback = pose('neutral');
    const original = [pose('focused', 1), model.palette.uFocusTongue.value];
    await wear('tearful');
    const changed = [pose('focused', 1), model.palette.uFocusTongue.value];
    model.setOutfit(null);
    setInstalledOutfits([]);
    return { states, face, blink, actions, custom, missingAtlas, fallback, original, changed, classic: pose('smile') };
  });
  assert.deepEqual(outfitFaces, {
    states: [false, true, true, false, true, false, true],
    face: 'halloween', blink: .3,
    custom: ['custom', 0, 64, false, 'custom', 0, true, true],
    missingAtlas: 'neutral',
    actions: [.3, 0, 0, .3, .3, .3, .3, .3].map((open) => ['halloween', open, 0]),
    fallback: 'neutral', original: ['focused', 1], changed: ['tearful', 0], classic: 'smile',
  });
  const dressArms = await page.evaluate(async () => {
    const { HACHIWARE } = await import('/src/catSkins.ts');
    const model = new g.hachiware.constructor(HACHIWARE);
    const Vector3 = model.root.position.constructor;
    model.coat.geometry.computeBoundingBox();
    const Box3 = model.coat.geometry.boundingBox.constructor;
    const target = new Vector3(-.732, .727, .32);
    const measure = () => {
      model.reachArm(0, target, 0);
      const { position, along } = model.arms[0].mesh.geometry.attributes;
      const ring = (u) => Array.from({ length: position.count }, (_, i) => i)
        .filter((i) => along.getX(i) === u).map((i) => new Vector3().fromBufferAttribute(position, i));
      const center = (points) => points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(points.length);
      const middle = ring(.5);
      return { tip: center(ring(1)), radius: center(middle).distanceTo(middle[0]), vertices: position.array.slice() };
    };
    const heldProp = { visible: true };
    const sleeveMaterial = model.limbMaterial;
    const outfit = { sleeveMaterial, heldProp,
      heldPropBounds: new Box3(new Vector3(-1.23, .57, .17), new Vector3(-.59, 1.63, .62)) };
    model.activeOutfit = outfit;
    model.poseHead({ x: 0, z: 0, squash: 0 }, { pitch: 0, yaw: 0, roll: 0 }, 0);
    const wand = measure();
    model.setSeatedPose(1);
    const seatedWand = measure();
    model.setSeatedPose(0);
    model.setHeldPropsHidden(true);
    const rest = measure();
    model.setHeldPropsHidden(false);
    outfit.grips = [new Vector3(-.24, .89, 1), new Vector3(.49, .74, 1.12)];
    const syringe = measure();
    model.setPawsBusy(true);
    const busy = measure();
    model.setPawsBusy(false);
    model.setSeatedPose(.275);
    const transition = measure();
    model.setSeatedPose(1);
    const seated = measure();
    model.setSeatedPose(0);
    const standingAgain = measure();
    // Both pose meshes replace the full pair. Peeking and actions use their own paws.
    outfit.standingPaws = { visible: false };
    outfit.emptyPaws = { visible: false };
    const visibility = () => [!!model.activeOutfit?.standingPaws?.visible, !!model.activeOutfit?.emptyPaws?.visible,
      ...model.arms.map((arm) => arm.mesh.visible)];
    model.setSeatedPose(0);
    const poses = [visibility()];
    model.setHeldPropsHidden(true);
    poses.push(visibility());
    model.setFrontPawsVisible(false);
    poses.push(visibility());
    model.setFrontPawsVisible(true);
    model.setPawsBusy(true);
    poses.push(visibility());
    model.setPawsBusy(false);
    model.setHeldPropsHidden(false);
    model.setSeatedPose(1);
    poses.push(visibility());
    model.setSeatedPose(0);
    poses.push(visibility());
    model.mountOutfit();
    poses.push(visibility());
    model.activeOutfit = { sleeveMaterial };
    const coat = measure();
    model.activeOutfit = undefined;
    const classic = measure();
    return {
      poses, slender: [wand, rest, syringe].every(({ radius }) => Math.abs(radius - classic.radius) < .01),
      freePawLower: rest.tip.y < classic.tip.y - .15,
      raisedWand: wand.tip.y > classic.tip.y && wand.tip.x < classic.tip.x,
      holdsSyringe: syringe.tip.distanceTo(outfit.grips[0]) < .001,
      ordinarySleeve: coat.radius > .11,
      restoresSleeve: [seated, seatedWand, busy].every(({ vertices }) =>
        vertices.every((value, i) => value === coat.vertices[i])),
      smoothTransition: syringe.radius < transition.radius && transition.radius < seated.radius,
      restoresGrip: standingAgain.vertices.every((value, i) => value === syringe.vertices[i]),
      followsTarget: [busy, seated, coat, classic].every(({ tip }) => tip.distanceTo(target) < .001),
    };
  });
  assert.deepEqual(dressArms, {
    poses: [
      [true, false, false, false], [false, true, false, false], [false, false, false, false],
      [false, false, true, true], [false, false, true, true], [true, false, false, false],
      [false, false, true, true],
    ],
    slender: true, freePawLower: true, raisedWand: true, holdsSyringe: true, ordinarySleeve: true, followsTarget: true,
    restoresSleeve: true, smoothTransition: true, restoresGrip: true,
  });
  const heldPropPeek = await page.evaluate(() => {
    const model = g.hachiware;
    const previousOutfit = model.activeOutfit;
    const previousKey = model.mountedOutfitKey;
    const Vector3 = model.root.position.constructor;
    model.coat.geometry.computeBoundingBox();
    const Box3 = model.coat.geometry.boundingBox.constructor;
    const propMesh = new model.feet[0].constructor(model.feet[0].geometry, model.feet[0].material);
    propMesh.position.set(-1.2, 1.1, .3);
    const heldProp = new model.root.constructor();
    heldProp.add(propMesh);
    const outfit = {
      headBounds: new Box3(new Vector3(-.65, -.15, -.55), new Vector3(.65, .85, .55)),
      heldProp,
      heldPropBounds: new Box3(new Vector3(-1.45, .35, .05), new Vector3(-.85, 1.95, .55)),
    };
    model.mountedOutfitKey = 'peek-test';
    model.mountOutfit(outfit);
    const sample = () => ({
      visible: heldProp.visible,
      bounds: model.projectOutfitBounds(g.camera).map((v) => Number(v.toFixed(4))),
    });
    g.camera.updateProjectionMatrix();
    const standing = sample();
    const states = [];
    for (const edge of ['left', 'right', 'top', 'bottom']) {
      sendNative('kuro-edge-peek', edge);
      advance(.42);
      states.push(sample());
    }
    sendNative('kuro-edge-peek', null);
    advance(.42);
    const restored = sample();
    model.mountOutfit(previousOutfit);
    model.mountedOutfitKey = previousKey;
    return { standing, states, restored };
  });
  assert.equal(heldPropPeek.standing.visible, true);
  assert.equal(heldPropPeek.standing.bounds[0] < .1, true, 'Wide held prop extends past the bare head while standing');
  assert.deepEqual(heldPropPeek.states.map(({ visible }) => visible), [false, false, false, false],
    'Edge peeking hides the held prop on all four edges');
  for (const [index, state] of heldPropPeek.states.entries()) {
    assert.ok(state.bounds[0] > .15,
      `Hidden held prop does not widen the ${['left', 'right', 'top', 'bottom'][index]} peek camera fit: ${state.bounds}`);
  }
  assert.equal(heldPropPeek.restored.visible, true, 'Leaving edge peek restores the held prop');
  for (const [index, value] of heldPropPeek.restored.bounds.entries()) {
    assert.ok(Math.abs(value - heldPropPeek.standing.bounds[index]) < .05,
      `Leaving edge peek restores the held prop framing (${heldPropPeek.restored.bounds} vs ${heldPropPeek.standing.bounds})`);
  }
  const hachiwareDetails = await page.evaluate(async () => {
    const { HACHIWARE_EXPRESSIONS } = await import('/src/hachiwareFace.ts');
    window.hachiwareFace = (model = g.hachiware) =>
      Object.keys(HACHIWARE_EXPRESSIONS).find((name) => HACHIWARE_EXPRESSIONS[name] === model.palette.uExpression.value);
    g.idleAct = null;
    g.nextIdleAct = g.nextBlink = Infinity;
    sendNative('kuro-cursor', { relX: 0.50, relY: 0.12, insideWindow: false, overCat: false });
    advance(0.7);
    const gl = g.renderer.getContext();
    const hasColor = (point, matches) => {
      const { x, y } = point.project(g.camera);
      const pixels = new Uint8Array(5 * 5 * 4);
      gl.readPixels(Math.round((x + 1) * gl.drawingBufferWidth / 2) - 2,
        Math.round((y + 1) * gl.drawingBufferHeight / 2) - 2, 5, 5, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels.some((r, i) => i % 4 === 0 && pixels[i + 3] > 240 && matches(r, pixels[i + 1], pixels[i + 2]));
    };
    const model = g.hachiware;
    const positions = model.coat.geometry.getAttribute('position');
    const halfWidth = (min, max) => {
      let width = 0;
      for (let i = 0; i < positions.count; i++) {
        if (positions.getY(i) >= min && positions.getY(i) <= max) width = Math.max(width, Math.abs(positions.getX(i)));
      }
      return width;
    };
    const tailTip = g.tailCurve.getPoint(0.89);
    const cheeks = [-1, 1].map((side) => {
      const point = model.head.localToWorld(g.tmpV1.clone().set(side * 0.515, 0.01, 0.57));
      return hasColor(point, (r, green, b) => r - green > 32 && r - b > 22);
    });
    const flatWhite = [-.13, .13].every((x) => {
      const point = model.head.localToWorld(g.tmpV1.clone().set(x, .17, .65));
      return hasColor(point, (r, green, b) =>
        Math.abs(r - 250) <= 1 && Math.abs(green - 248) <= 1 && Math.abs(b - 247) <= 1);
    });
    return {
      independentCoat: model.root.visible && model.coat.isSkinnedMesh && !g.bodyMesh.visible &&
        !g.defaultLimbs.visible && g.hindPaws.every((paw) => !paw.visible),
      integratedEars: model.ears.every((ear) => model.coat.skeleton.bones.includes(ear)),
      contactShadow: model.shadow.visible && !g.catShadow.visible &&
        model.shadow.getWorldPosition(g.tmpV1.clone()).y < .015,
      wideHead: halfWidth(1.0, 1.5) > 1.4 * halfWidth(0.15, 0.52),
      tailTip: hasColor(tailTip, (r, _green, b) => b - r > 30),
      cheeks,
      flatWhite,
    };
  });
  assert.deepEqual(hachiwareDetails, {
    independentCoat: true, integratedEars: true, contactShadow: true,
    wideHead: true, tailTip: true, cheeks: [true, true], flatWhite: true,
  });
  const idleSmileCheck = await page.evaluate(() => {
    const rollIdleFidget = (roll) => {
      g.idleAct = null;
      g.nextIdleAct = g.elapsed;
      const random = Math.random;
      try {
        Math.random = () => roll;
        advance(1 / 60);
      } finally {
        Math.random = random;
        g.nextIdleAct = Infinity;
      }
      return hachiwareFace();
    };
    g.wake();
    advance(3);
    const missed = rollIdleFidget(.8);
    const smile = rollIdleFidget(.1);
    advance(1.6);
    const held = hachiwareFace();
    sendNative('kuro-cursor', { relX: 0.88, relY: 0.28, insideWindow: false, overCat: false });
    advance(.3);
    const rightGaze = { face: hachiwareFace(), gazeX: g.hachiware.palette.uFace.value.y, yaw: g.headRot.yaw };
    sendNative('kuro-cursor', { relX: 0.12, relY: 0.28, insideWindow: false, overCat: false });
    advance(.3);
    const leftGaze = { face: hachiwareFace(), gazeX: g.hachiware.palette.uFace.value.y, yaw: g.headRot.yaw };
    press(0x46);
    advance(.25);
    release(0x46);
    const afterKey = hachiwareFace();
    advance(.6);
    const finished = hachiwareFace();
    sendNative('kuro-input', { kind: 'mouseDown', button: 'left' });
    advance(3);
    const seated = rollIdleFidget(.1);
    sendNative('kuro-input', { kind: 'mouseUp', button: 'left' });
    advance(g.mouseRestSeconds + .6);
    return {
      missed, smile, held,
      rightFace: rightGaze.face,
      leftFace: leftGaze.face,
      afterKey, finished, seated,
      gazeFollowsCursor: rightGaze.gazeX > .25 && leftGaze.gazeX < -.25 &&
        rightGaze.yaw > .05 && leftGaze.yaw < -.05,
    };
  });
  assert.deepEqual(idleSmileCheck, {
    missed: 'neutral', smile: 'idleSmile', held: 'idleSmile',
    rightFace: 'idleSmile', leftFace: 'idleSmile', afterKey: 'idleSmile',
    finished: 'focused', seated: 'focused', gazeFollowsCursor: true,
  });
  if (process.argv.includes('--capture')) {
    await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-front.png'), omitBackground: true });
  }
  await page.evaluate(() => moveCursor(1.08, 0.24));
  if (process.argv.includes('--capture')) {
    await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-turn.png'), omitBackground: true });
  }
  for (const [layout, width] of [['65', 420], ['108', 540]]) {
    await page.setViewportSize({ width, height: 440 });
    const mouse = await page.evaluate((layout) => {
      updateTestSettings({ keyboardLayout: layout });
      const dispatchMouse = (kind, args) => sendNative('kuro-input', { kind, ...args });
      advance(1.5);
      const carton = g.hachiwareCarton;
      const cartonStartsHidden = !carton.root.visible;
      const cartonAnchor = carton.root.position.clone();
      const seat = carton.seatedBounds;
      const point = g.tmpV1.clone();
      const seatContact = () => g.hachiware.root.localToWorld(point.set(0, .015, -.058));
      const seatSupports = ({ x, y, z }) => x > seat.min.x && x < seat.max.x &&
        z > seat.min.z && z < seat.max.z && Math.abs(y - seat.max.y) < .018;
      const typingKey = [0x41, 0x53, 0x44, 0x46, 0x47, 0x48, 0x4a, 0x4b, 0x4c].find((vk) =>
        Math.abs(g.desk.keyTopWorld(g.desk.resolveKey(vk).spec.id).x - g.homePos.x) < .25);
      sendNative('kuro-input', { kind: 'keyDown', vk: typingKey });
      advance(.55);
      const typingContact = seatContact().clone();
      const typingSupported = carton.root.visible && seatSupports(typingContact);
      sendNative('kuro-input', { kind: 'keyUp', vk: typingKey });
      advance(g.mouseRestSeconds + .6);
      const orientation = g.desk.getOrientation();
      const compactWidth = g.desk.getBoardWidth();
      g.desk.setComicKeyboard(false);
      const standardMouseX = g.desk.mouseHome.x;
      const widthRatio = compactWidth / g.desk.getBoardWidth();
      g.desk.setComicKeyboard(true);
      const comicMouseX = g.desk.mouseHome.x;
      const rect = g.canvas.getBoundingClientRect();
      const alignedKeyHits = () => ['a', 'g', 'l', 'space'].every((id) => {
        const key = g.desk.keyTopWorld(id).project(g.camera);
        const hit = g.hitTestKeyAtClientPoint(rect.left + (1 + key.x) * rect.width / 2,
          rect.top + (1 - key.y) * rect.height / 2);
        return hit?.id === id;
      });
      const firstHits = alignedKeyHits();
      g.desk.rebuildBoard(layout, orientation === 'cat' ? 'viewer' : 'cat');
      const turnedHits = alignedKeyHits();
      g.desk.rebuildBoard(layout, orientation);
      const keyboardWidth = () => {
        const a = g.desk.keyTopWorld('a').project(g.camera);
        const l = g.desk.keyTopWorld('l').project(g.camera);
        return Math.abs(l.x - a.x) * g.canvas.clientWidth / 2;
      };
      const idleKeyboardWidth = keyboardWidth();
      const idleCamera = g.camera.position.clone();
      const canvasSize = () => [g.canvas.clientWidth, g.canvas.clientHeight, g.canvas.width, g.canvas.height].join('/');
      const idleCanvas = canvasSize();
      const gl = g.renderer.getContext();
      const leftEdge = new Uint8Array(4 * gl.drawingBufferHeight);
      let canvasStable = true;
      let cameraTravel = 0;
      let keyboardDrift = 0;
      let margin = 1;
      let seated = 1;
      let touch = 0;
      let cheekGap = 0;
      let mouseKeyboardGap = Infinity;
      let clipped = false;
      let cartonOpens = false;
      let mouseSupported = true;
      let feetClearCarton = true;
      const checkFeet = () => {
        for (const foot of g.hachiware.feet) {
          foot.updateWorldMatrix(true, false);
          const positions = foot.geometry.attributes.position;
          for (let i = 0; i < positions.count; i++) {
            point.fromBufferAttribute(positions, i).applyMatrix4(foot.matrixWorld);
            feetClearCarton &&= !seat.containsPoint(point);
          }
        }
      };
      for (const [nx, ny] of [[0, 0], [1, 0], [0, 1], [1, 1], [.06, .78]]) {
        sendNative('kuro-cursor', { relX: nx, relY: ny, insideWindow: true, overCat: false });
        dispatchMouse('mouseMove', { x: 0, y: 0, nx, ny });
        for (let frame = 0; frame < 24; frame++) {
          g.update(1 / 60);
          cartonOpens ||= carton.root.visible && carton.box.scale.y > .05 && carton.box.scale.y < .9 &&
            carton.glints.some((glint) => glint.visible);
          const [left, top, right, bottom] = g.desktopHeads()[0];
          margin = Math.min(margin, left, top, 1 - right, 1 - bottom);
          canvasStable &&= canvasSize() === idleCanvas;
          cameraTravel = Math.max(cameraTravel, g.camera.position.distanceTo(idleCamera));
          keyboardDrift = Math.max(keyboardDrift, Math.abs(keyboardWidth() - idleKeyboardWidth));
          const keyboardLeft = g.desk.boardGroup.position.x - g.desk.getBoardWidth() / 2;
          mouseKeyboardGap = Math.min(mouseKeyboardGap, keyboardLeft - (g.desk.mouseGroup.position.x + .165));
        }
        seated = Math.min(seated, g.hachiware.palette.uSeated.value);
        mouseSupported &&= seatSupports(seatContact());
        checkFeet();
        touch = Math.max(touch, g.paws.L.pos.distanceTo(g.desk.mouseTopWorld()));
        cheekGap = Math.max(cheekGap, g.paws.R.pos.distanceTo(g.hachiware.cheekSupportWorld(g.tmpV1.clone())));
        g.renderer.render(g.scene, g.camera);
        gl.readPixels(0, 0, 1, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, leftEdge);
        clipped ||= leftEdge.some((value, index) => index % 4 === 3 && value > 240);
      }
      updateTestSettings({ keyboardOrientation: orientation === 'cat' ? 'viewer' : 'cat' });
      dispatchMouse('mouseMove', { x: 0, y: 0, nx: .06, ny: 0 });
      advance(.4);
      mouseSupported &&= seatSupports(seatContact());
      checkFeet();
      updateTestSettings({ keyboardOrientation: orientation });
      dispatchMouse('mouseMove', { x: 0, y: 0, nx: .06, ny: .78 });
      advance(.4);
      const feetForward = g.hachiware.feet.every((foot) => foot.visible && foot.position.z > .25);
      const mouseContact = seatContact();
      const cartonFixed = carton.root.position.equals(cartonAnchor);
      const cartonCentersSeat = typingContact.x > cartonAnchor.x && mouseContact.x < cartonAnchor.x &&
        Math.abs((typingContact.x + mouseContact.x) / 2 - cartonAnchor.x) < .05;
      const cartonSupportsSeat = carton.root.visible && carton.box.scale.y > .98 &&
        typingSupported && mouseSupported && carton.glints.every((glint) => !glint.visible);
      return { margin, clipped, touch, cheekGap, mouseKeyboardGap, seated, feetForward, tailVisible: g.hachiware.tail.mesh.visible,
        rearward: g.catRoot.position.z < g.homePos.z, canvasStable, cameraTravel, keyboardDrift,
        widthRatio, standardMouseX, comicMouseX, firstHits, turnedHits, cartonStartsHidden, cartonOpens, cartonSupportsSeat, typingSupported, mouseSupported, cartonFixed, cartonCentersSeat, feetClearCarton };
    }, layout);
    assert.ok(mouse.widthRatio > .75 && mouse.widthRatio < .81 && mouse.firstHits && mouse.turnedHits,
      `The compact keyboard keeps hit targets aligned in both orientations: ${JSON.stringify({ layout, ...mouse })}`);
    assert.ok(Math.abs(mouse.comicMouseX - mouse.standardMouseX - .10) < 1e-6 &&
      mouse.mouseKeyboardGap > -.015 && mouse.mouseKeyboardGap < (layout === '65' ? .04 : .12),
    `The comic mouse stays close to the keyboard without overlapping: ${JSON.stringify({ layout, ...mouse })}`);
    assert.ok(mouse.canvasStable && mouse.cameraTravel < .001 && mouse.keyboardDrift < .25,
      `Mouse activity keeps the desktop view stable: ${JSON.stringify({ layout, ...mouse })}`);
    assert.ok(mouse.margin > .025 && !mouse.clipped && mouse.touch < .04 && mouse.cheekGap < .07 &&
      mouse.seated > .86 && mouse.feetForward && mouse.tailVisible && mouse.rearward, JSON.stringify({ layout, ...mouse }));
    assert.ok(mouse.cartonStartsHidden && mouse.cartonOpens && mouse.cartonSupportsSeat &&
      mouse.cartonFixed && mouse.cartonCentersSeat && mouse.feetClearCarton,
      JSON.stringify({ layout, ...mouse }));
    if (capture && layout === '65') {
      await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-mouse.png'), omitBackground: true });
    }
    const rise = await page.evaluate(() => {
      const carton = g.hachiwareCarton;
      advance(g.mouseRestSeconds + .14 - (g.elapsed - g.lastMouse));
      const cartonFolds = carton.root.visible && carton.box.scale.y > .05 && carton.box.scale.y < .9;
      advance(.65);
      const stands = Math.abs(g.catRoot.position.y - g.homePos.y) < .02 &&
        Math.abs(g.catRoot.position.z - g.homePos.z) < .03 &&
        g.hachiware.tail.mesh.visible && g.hachiware.feet.every((foot) => foot.visible && foot.scale.x > .98);
      return { cartonFolds, cartonHidden: !carton.root.visible, propsHidden: !carton.props.root.visible, stands };
    });
    assert.deepEqual(rise, { cartonFolds: true, cartonHidden: true, propsHidden: true, stands: true });
    if (capture && layout === '65') {
      await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-standing.png'), omitBackground: true });
    }
    const idleRest = await page.evaluate(() => {
      updateTestSettings({ mouseRestSeconds: -1 });
      const dispatchMouse = (kind, args) => sendNative('kuro-input', { kind, ...args });
      dispatchMouse('mouseMove', { x: 0, y: 0, nx: .5, ny: .5 });
      advance(.6);
      const holdingMouse = g.paws.L.pos.distanceTo(g.desk.mouseTopWorld());
      const atMouseX = Math.abs(g.catRoot.position.x - g.homePos.x);
      // Idle past the chin-rest threshold but before the idle-sleep cutoff.
      advance(21);
      const cheek = g.hachiware.cheekSupportWorld(g.tmpV1.clone());
      const chin = {
        seated: g.hachiware.palette.uSeated.value,
        idleRestAmt: g.hachiwareIdleRest,
        asleep: g.asleep,
        centered: Math.abs(g.catRoot.position.x - g.homePos.x),
        pawOffMouse: g.paws.L.pos.distanceTo(g.desk.mouseTopWorld()),
        cheekGap: g.paws.R.pos.distanceTo(cheek),
        chinDown: g.hachiware.head.rotation.x,
      };
      // Idle past the sleep cutoff: Hachiware dozes off in place, still seated.
      advance(8);
      const slept = {
        seated: g.hachiware.palette.uSeated.value,
        asleep: g.asleep,
        deskSleep: g.hachiwareDeskSleep,
        standing: Math.abs(g.catRoot.position.y - g.homePos.y) < .02,
        headDown: g.hachiware.head.rotation.x,
      };
      updateTestSettings({ mouseRestSeconds: 4 });
      // Restore a clean standing/idle pose so the head-tracking assertions
      // that follow start from the same state as before this block.
      g.idleAct = null;
      g.nextIdleAct = g.elapsed + 60;
      g.lastInput = g.elapsed;
      g.asleep = false;
      g.hachiwareDeskSleep = false;
      g.sleepAmt = 0;
      g.hachiwareIdleRest = 0;
      g.hachiwareCheekSupport = 0;
      g.sHachiwareSeat.x = 0;
      g.sHachiwareSeat.v = 0;
      g.sHachiwareStepX.x = 0;
      g.sHachiwareStepX.v = 0;
      g.sHachiwareStepZ.x = 0;
      g.sHachiwareStepZ.v = 0;
      g.sYaw.x = 0;
      g.sYaw.v = 0;
      g.sPitch.x = -0.03;
      g.sPitch.v = 0;
      g.headRot.pitch = -0.03;
      g.headRot.yaw = 0;
      g.headRot.roll = 0;
      return { holdingMouse, atMouseX, chin, slept };
    });
    assert.ok(idleRest.chin.seated > .86 && idleRest.holdingMouse < .05 && idleRest.atMouseX > .2 &&
      idleRest.chin.idleRestAmt === 1 && !idleRest.chin.asleep && idleRest.chin.centered < .1 &&
      idleRest.chin.pawOffMouse > .12 && idleRest.chin.cheekGap < .09 && idleRest.chin.chinDown > .04,
      JSON.stringify(idleRest));
    assert.ok(idleRest.slept.asleep && idleRest.slept.deskSleep && idleRest.slept.seated > .86 &&
      !idleRest.slept.standing && idleRest.slept.headDown > .04, JSON.stringify(idleRest));
    if (capture && layout === '65') {
      await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-idle-rest.png'), omitBackground: true });
    }
  }
  await page.setViewportSize({ width: 420, height: 440 });
  await page.evaluate(() => {
    updateTestSettings({ keyboardLayout: '65', hideKeyboard: true });
    window.readHachiwareHead = () => {
      const { head, palette } = g.hachiware;
      return {
        x: head.getWorldPosition(g.tmpV1.clone()).x - g.homePos.x,
        yaw: head.rotation.y,
        pitch: head.rotation.x,
        roll: head.rotation.z,
        gazeX: palette.uFace.value.y,
        gazeY: palette.uFace.value.z,
        deskVisible: g.desk.deskGroup.visible,
        cartonVisible: g.hachiwareCarton.root.visible,
      };
    };
  });
  const hiddenHead = [];
  for (const [side, nx, ny] of [['left', .08, .45], ['center', .50, .18], ['right', .92, .45]]) {
    hiddenHead.push(await page.evaluate(([nx, ny]) => {
      // Desktop mouse movement delivers both the gaze and global mouse events.
      sendNative('kuro-cursor', { relX: nx, relY: ny, insideWindow: true, overCat: false });
      sendNative('kuro-input', { kind: 'mouseMove', x: 0, y: 0, nx, ny });
      advance(.65);
      return readHachiwareHead();
    }, [nx, ny]));
    if (capture) {
      await page.screenshot({ path: join(tmpdir(), `kurocat-hachiware-hidden-head-${side}.png`), omitBackground: true });
    }
  }
  const hiddenIdle = await page.evaluate(() => {
    advance(2.7); // Let the last cursor position expire.
    const poses = ['tilt', 'look'].map((kind) => {
      g.idleAct = { kind, side: -1, t0: g.elapsed, dur: 2 };
      advance(.75);
      return readHachiwareHead();
    });
    g.idleAct = null;
    return poses;
  });
  const visibleHead = await page.evaluate(() => {
    updateTestSettings({ hideKeyboard: false });
    return [.08, .92].map((x) => {
      // Gaze-only movement isolates standard head tracking from the desk lean.
      moveCursor(x, .45);
      return readHachiwareHead();
    });
  });
  const [left, center, right] = hiddenHead;
  const headReport = JSON.stringify({ hiddenHead, hiddenIdle, visibleHead });
  assert.ok(hiddenHead.every(({ x, roll, deskVisible, cartonVisible }) =>
    Math.abs(x) < .005 && Math.abs(roll) < .01 && !deskVisible && !cartonVisible), headReport);
  assert.ok(left.yaw < -.06 && right.yaw > .06 && Math.abs(left.yaw + right.yaw) < .02 &&
    Math.abs(center.yaw) < .02 && center.pitch < left.pitch - .025 && center.pitch < right.pitch - .025, headReport);
  assert.ok(left.gazeX < -.7 && Math.abs(center.gazeX) < .05 && right.gazeX > .7 &&
    center.gazeY > .5 && center.gazeY > left.gazeY && center.gazeY > right.gazeY, headReport);
  assert.ok(hiddenIdle.every(({ x, yaw, roll, gazeX }) => Math.abs(x) < .005 && Math.abs(yaw) < .02 &&
    Math.abs(roll) < .01 && Math.abs(gazeX) < .05), headReport);
  assert.ok(visibleHead.every(({ deskVisible }) => deskVisible) && visibleHead[0].yaw < -.14 && visibleHead[1].yaw > .14 &&
    visibleHead[0].roll < -.025 && visibleHead[1].roll > .025 &&
    visibleHead[0].gazeX < -.7 && visibleHead[1].gazeX > .7, headReport);

  await page.evaluate(() => {
    sendNative('kuro-input', { kind: 'mouseMove', x: 0, y: 0, nx: .45, ny: .60 });
    advance(.42);
    window.holdDrag = true;
  });
  await canvas.hover({ position: { x: 218, y: 215 } });
  await page.mouse.down();
  await page.waitForFunction(() => typeof window.reportDrag === 'function');
  assert.ok(await page.evaluate(() => {
    reportDrag({ kind: 'move', dx: 42, dy: 4 });
    sendNative('kuro-input', { kind: 'mouseMove', x: 0, y: 0, nx: .51, ny: .66 });
    advance(.30);
    return g.catRoot.position.y > .20 && g.hachiware.feet.every((foot) => foot.visible) &&
      g.hachiware.palette.uSeated.value < .08 &&
      g.desktopHeads()[0].every((coordinate) => coordinate > 0 && coordinate < 1);
  }), 'Dragging lifts Hachiware out of the desk pose even while the pointer moves');
  await page.mouse.up();
  await page.evaluate(() => finishDrag());
  await page.locator('.pet-dragging').waitFor({ state: 'detached' });
  const releaseFrames = await page.evaluate(() => {
    // Step the release frame by frame: the desk-fit projection must ease back
    // in with the pickup spring instead of snapping the scene size (DEV-182).
    const scale = [];
    for (let frame = 0; frame < 90; frame++) {
      g.update(1 / 60);
      scale.push(g.camera.projectionMatrix.elements[0]);
    }
    let maxStep = 0;
    for (let i = 1; i < scale.length; i++) {
      maxStep = Math.max(maxStep, Math.abs(scale[i] - scale[i - 1]) / scale[i - 1]);
    }
    return { maxStep, first: scale[0], last: scale[scale.length - 1] };
  });
  assert.ok(releaseFrames.maxStep < .055,
    `Dropping Hachiware back on the desk eases the frame in without a size snap: ${JSON.stringify(releaseFrames)}`);
  await page.evaluate(() => {
    advance(g.mouseRestSeconds + .35);
  });
  const typing = await page.evaluate(() => {
    sendNative('kuro-feather-wand-reference', null);
    sendNative('kuro-measure-fishing-cats', null);
    const vk = [0x44, 0x46, 0x47, 0x48, 0x4a].find((vk) =>
      Math.abs(g.desk.keyTopWorld(g.desk.resolveKey(vk).spec.id).x - g.homePos.x) < .16);
    const id = g.desk.resolveKey(vk).spec.id;
    press(vk);
    release(vk); // The cap must still be touched when the input is shorter than the lift.
    const quick = [g.paws.L, g.paws.R].find((paw) => paw.keyId === id);
    advance(.075);
    const beforeContact = g.desk.getKeyById(id).down;
    const startingSeat = g.hachiware.palette.uSeated.value;
    const startingDepth = g.catRoot.position.z - g.homePos.z;
    advance(quick.dur + .015 - .075);
    const touched = quick.pos.distanceTo(g.desk.keyTopWorld(id));
    const pressedAtContact = g.desk.getKeyById(id).down;
    advance(.34);
    const released = !g.desk.getKeyById(id).down;
    press(vk);
    advance(.23);
    const lead = [g.paws.L, g.paws.R].find((paw) => paw.keyId === id && paw.down);
    const arm = g.arms[lead.side === -1 ? 0 : 1];
    const model = g.hachiware;
    const rest = g.desk.typingPawRestWorld(quick.side * .37 - .16 + g.sHachiwareStepX.x * .76, g.tmpV1.clone());
    const faceBounds = g.desktopHeads()[0];
    const mouthY = model.head.localToWorld(g.tmpV1.clone().set(0, 0, .665)).project(g.camera).y;
    const keyY = g.desk.keyTopWorld(id).project(g.camera).y;
    const mouthGap = (mouthY - keyY) / (2 * (faceBounds[2] - faceBounds[0]) * g.camera.aspect);
    return { key: vk, touched, beforeContact, startingSeat, startingDepth, pressedAtContact, released, alternate: lead !== quick,
      reach: arm.shoulder.distanceTo(arm.hand), contact: lead.pos.distanceTo(g.desk.keyTopWorld(id)), depth: g.catRoot.position.z - g.homePos.z,
      faceInFrame: faceBounds.every((v) => v > .025 && v < .975), mouthGap,
      seated: g.catRoot.position.y < -.28 && model.palette.uSeated.value > .86,
      feetForward: model.feet.every((foot) => foot.visible && foot.position.z > .25),
      tailVisible: model.tail.mesh.visible,
      expression: hachiwareFace(model),
      restError: quick.pos.distanceTo(rest),
      references: headReferences.map((ref) => ref.fraction ?? ref.headFractions[0]) };
  });
  assert.ok(typing.touched < .04 && typing.contact < .04 && typing.alternate && !typing.beforeContact &&
    typing.startingSeat > .1 && typing.startingSeat < .65 && typing.startingDepth < -.06 &&
    typing.pressedAtContact && typing.released && typing.faceInFrame && typing.seated &&
    typing.feetForward && typing.tailVisible && typing.restError < .12 && typing.reach < .86 &&
    typing.depth < -.08, JSON.stringify(typing));
  assert.ok(typing.mouthGap > .18 && typing.mouthGap < .33,
    `Hachiware's seated face stays close to the keys with visible clearance: ${typing.mouthGap}`);
  assert.ok(typing.references.length === 2 && typing.references.every((fraction) => fraction > .28));
  assert.equal(typing.expression, 'focused');
  assert.deepEqual(await page.evaluate(() => {
    const atlas = g.desk.topInstanced.material.uniforms.uAtlas.value.image;
    const popup = g.popups.at(-1).sprite.material.map.image;
    const pixel = (canvas, x, y) => Array.from(canvas.getContext('2d').getImageData(x, y, 1, 1).data);
    // Sample the first tile away from its legend, and the inset of the visible bubble.
    return {
      keyInk: pixel(atlas, 12, 64),
      keyFill: pixel(atlas, 30, 32),
      flatFill: pixel(atlas, 30, 94),
      bubbleInk: pixel(popup, 4, 55),
      bubbleFill: pixel(popup, 14, 55),
    };
  }), {
    keyInk: [65, 37, 33, 255],
    keyFill: [250, 248, 247, 255],
    flatFill: [250, 248, 247, 255],
    bubbleInk: [65, 37, 33, 255],
    bubbleFill: [228, 244, 251, 255],
  });
  if (capture) {
    await page.evaluate(() => { g.addOrbitDelta(18, 8); advance(.48); });
    await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-typing.png'), omitBackground: true });
  }
  await page.evaluate((vk) => {
    release(vk);
    g.resetOrbit();
  }, typing.key);
  assert.ok(await page.evaluate(() => {
    advance(.6);
    return g.hachiware.palette.uSeated.value > .95;
  }), 'Hachiware stays seated between inputs');
  const mouseAndKeys = await page.evaluate(() => {
    const touchesMouse = () => g.paws.L.pos.distanceTo(g.desk.mouseTopWorld()) < .04;
    const supportsCheek = () => g.paws.R.pos.distanceTo(g.hachiware.cheekSupportWorld(g.tmpV1.clone())) < .04;
    sendNative('kuro-input', { kind: 'mouseDown', button: 'left' });
    advance(.46);
    const restsWhileMousing = touchesMouse() && supportsCheek();
    press(0x4a);
    advance(.26);
    const typesWhileMousing = touchesMouse() && g.paws.R.keyId === 'j' &&
      g.paws.R.pos.distanceTo(g.desk.keyTopWorld('j')) < .04 && !supportsCheek();
    release(0x4a);
    advance(.60);
    const resumesCheekSupport = touchesMouse() && supportsCheek();
    sendNative('kuro-input', { kind: 'mouseUp', button: 'left' });
    press(0x4a);
    advance(.26);
    const usesKey = g.hachiware.palette.uSeated.value > .95 &&
      [g.paws.L, g.paws.R].some((paw) => paw.keyId === 'j' && paw.pos.distanceTo(g.desk.keyTopWorld('j')) < .04);
    release(0x4a);
    advance(1.85);
    const restsAfterKey = g.hachiware.palette.uSeated.value > .95;
    advance(g.mouseRestSeconds + .5 - 1.85);
    const stands = Math.abs(g.catRoot.position.z - g.homePos.z) < .03 && g.hachiware.palette.uSeated.value < .02;
    return { restsWhileMousing, typesWhileMousing, resumesCheekSupport, usesKey, restsAfterKey, stands };
  });
  assert.deepEqual(mouseAndKeys, {
    restsWhileMousing: true, typesWhileMousing: true, resumesCheekSupport: true, usesKey: true, restsAfterKey: true, stands: true,
  });
  const focusTongue = await page.evaluate(async () => {
    const { HACHIWARE_FOCUS_EXPRESSIONS: { none, tongueOut, lickRight } } = await import('/src/hachiwareFocusFace.ts');
    const selectedFace = () => g.hachiware.palette.uFocusTongue.value;
    const hasPinkAt = (x, y) => {
      const point = g.hachiware.head.localToWorld(g.tmpV1.clone().set(x, y, .66)).project(g.camera);
      const gl = g.renderer.getContext();
      const pixels = new Uint8Array(5 * 5 * 4);
      gl.readPixels(Math.round((point.x + 1) * gl.drawingBufferWidth / 2) - 2,
        Math.round((point.y + 1) * gl.drawingBufferHeight / 2) - 2, 5, 5, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels.some((r, i) => i % 4 === 0 && pixels[i + 3] > 240 &&
        r > 213 && r - pixels[i + 1] > 25 && r - pixels[i + 2] > 15);
    };
    const random = Math.random;
    try {
      Math.random = () => .1;
      press(0x46);
      advance(.35);
      const typing = hachiwareFace() === 'focused' && selectedFace() === tongueOut;
      const renderedTongue = hasPinkAt(.01, -.13);
      release(0x46);
      Math.random = () => .9;
      sendNative('kuro-input', { kind: 'mouseMove', nx: g.lastMouseNX < .5 ? .6 : .4, ny: .5 });
      advance(.35);
      const continuesOnMouse = hachiwareFace() === 'focused' && selectedFace() === tongueOut;
      advance(g.mouseRestSeconds);
      const stopsAtIdle = selectedFace() === none;
      Math.random = () => .5;
      sendNative('kuro-input', { kind: 'mouseMove', nx: .5, ny: .5 });
      advance(.35);
      const nextFocusCanMiss = hachiwareFace() === 'focused' && selectedFace() === none;
      Math.random = () => .1;
      advance(.35);
      const missedFocusStaysMissed = selectedFace() === none;
      advance(g.mouseRestSeconds + .3);
      Math.random = () => .499;
      sendNative('kuro-input', { kind: 'mouseMove', nx: .55, ny: .5 });
      advance(.35);
      return { typing, continuesOnMouse, stopsAtIdle, nextFocusCanMiss, missedFocusStaysMissed, renderedTongue,
        licksRight: hachiwareFace() === 'focused' && selectedFace() === lickRight, renderedLick: hasPinkAt(.115, -.03) };
    } finally {
      Math.random = random;
    }
  });
  assert.deepEqual(focusTongue, { typing: true, continuesOnMouse: true, stopsAtIdle: true,
    nextFocusCanMiss: true, missedFocusStaysMissed: true, renderedTongue: true, licksRight: true, renderedLick: true });
  if (capture) await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-focus-tongue.png'), omitBackground: true });
  assert.ok(await page.evaluate(() => {
    sendNative('kuro-privacy', true);
    advance(.15);
    const privacy = hachiwareFace() === 'privacy' && g.hachiware.palette.uFocusTongue.value === 0;
    sendNative('kuro-privacy', false);
    advance(g.mouseRestSeconds + .35);
    return privacy;
  }), 'Privacy takes precedence over the focused tongue expression');
  const keyboardNeverStand = await page.evaluate(() => {
    updateTestSettings({ mouseRestSeconds: -1 });
    g.lastMouse = -100;
    g.lastKey = -100;
    for (let i = 0; i < 8; i++) {
      press(0x41);
      release(0x41);
      advance(.04);
    }
    const angry = g.isCross;
    advance(6);
    const seatedAfterAnger = g.hachiware.palette.uSeated.value > .95 && Math.abs(g.catRoot.position.y - g.homePos.y) > .5;
    advance(16);
    const chinRestAfterIdle = g.hachiwareIdleRest > .9 && g.hachiware.palette.uSeated.value > .95;
    g.annoy = 0;
    g.isCross = false;
    g.lastKey = -100;
    updateTestSettings({ mouseRestSeconds: 4 });
    advance(1.2);
    const standsAfterTimed = Math.abs(g.catRoot.position.y - g.homePos.y) < .02;
    return { angry, seatedAfterAnger, chinRestAfterIdle, standsAfterTimed };
  });
  assert.deepEqual(keyboardNeverStand, {
    angry: true, seatedAfterAnger: true, chinRestAfterIdle: true, standsAfterTimed: true,
  }, JSON.stringify(keyboardNeverStand));
  await page.evaluate(() => {
    updateTestSettings({ tailKeyMode: 'custom', tailKeyIds: ['enter'] });
    press(0x41);
    press(0x0d);
    advance(0.25);
  });
  assert.equal(await page.evaluate(() => g.hachiware.root.visible &&
    [g.paws.L, g.paws.R].some((paw) => paw.keyId === 'a' && paw.down) &&
    g.tailTap.keyId === 'enter' && g.tailTap.reach > 0.85), true);
  await page.evaluate(() => { release(0x41); release(0x0d); sendNative('kuro-privacy', true); advance(0.5); });
  assert.ok(await page.evaluate(() => hachiwareFace() === 'privacy' && g.hachiware.palette.uFace.value.x === 0 && g.popups.length === 0 &&
    g.hachiware.palette.uSeated.value === 0 && !g.hachiwareCarton.root.visible),
    'Privacy mode closes Hachiware’s eyes and clears key bubbles');
  if (capture) await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-privacy.png'), omitBackground: true });
  await page.evaluate(() => { sendNative('kuro-privacy', false); advance(0.25); });
  assert.deepEqual(await page.evaluate(async () => {
    const { catAudio } = await import('/src/audio.ts');
    const purr = catAudio.setPurrIntensity;
    const purrCalls = [];
    catAudio.setPurrIntensity = (intensity) => purrCalls.push(intensity);
    try {
      const head = g.hachiware.head.localToWorld(g.tmpV1.clone().set(0, .28, 0)).project(g.camera);
      const center = (1 + head.x) / 2;
      for (const offset of [-.03, .03, -.03, .03]) {
        sendNative('kuro-cursor', { relX: center + offset, relY: (1 - head.y) / 2, insideWindow: true, overCat: true });
        advance(.05);
      }
      advance(.12);
      return { expression: hachiwareFace(), swat: g.headPatSwat.isActive(g.elapsed * 1000),
        purr: Math.max(...purrCalls), collar: g.collarGroup.visible || g.tudouCollar?.mesh.visible === true };
    } finally {
      catAudio.setPurrIntensity = purr;
    }
  }), { expression: 'smile', swat: false, purr: 0, collar: false });
  if (capture) await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-pet.png'), omitBackground: true });
  assert.deepEqual(await page.evaluate(() => {
    g.playDragDizzy();
    advance(.30);
    const shake = hachiwareFace();
    g.clearDragDizzy();
    g.triggerCuriousDemo();
    advance(.26);
    const curious = hachiwareFace();
    g.triggerCrossDemo();
    advance(.27);
    const repeatedInput = hachiwareFace();
    g.triggerSleepDemo();
    advance(.38);
    const sleep = hachiwareFace();
    g.wake();
    advance(.65);
    return [shake, curious, repeatedInput, sleep, hachiwareFace()];
  }), ['tearful', 'surprise', 'angry', 'sleepy', 'neutral']);

  await canvas.click({ button: 'right' });
  const mirrorButton = page.getByRole('button', { name: '镜像' });
  const hideKeyboardButton = page.getByRole('button', { name: '隐藏键盘' });
  const hidePropsButton = page.getByRole('button', { name: '隐藏摆设' });
  assert.equal(await hidePropsButton.getAttribute('aria-pressed'), 'false');
  await page.evaluate(() => {
    sendNative('kuro-input', { kind: 'mouseMove', nx: .4, ny: .6 });
    advance(.45);
  });
  assert.ok(await page.evaluate(() => g.hachiwareCarton.props.root.visible));
  await hidePropsButton.click();
  assert.equal(await hidePropsButton.getAttribute('aria-pressed'), 'true');
  assert.ok(await page.evaluate(() => !g.hachiwareCarton.props.root.visible &&
    g.hachiwareCarton.root.visible && g.desk.deskGroup.visible));
  await hidePropsButton.click();
  assert.ok(await page.evaluate(() => g.hachiwareCarton.props.root.visible));
  assert.equal(await mirrorButton.getAttribute('aria-pressed'), 'false');
  const mirrorBounds = await mirrorButton.boundingBox();
  const hideKeyboardBounds = await hideKeyboardButton.boundingBox();
  assert.equal(mirrorBounds.x, hideKeyboardBounds.x);
  assert.equal(mirrorBounds.width, hideKeyboardBounds.width);
  assert.ok(mirrorBounds.y >= hideKeyboardBounds.y + hideKeyboardBounds.height);
  const originalKeyboard = await page.evaluate(() => g.getKeyboardClientBounds().toJSON());
  await mirrorButton.click();
  for (const hidden of [false, true]) {
    assert.equal(await mirrorButton.getAttribute('aria-pressed'), 'true');
    assert.equal(await hideKeyboardButton.getAttribute('aria-pressed'), String(hidden));
    const { point, key, deskVisible, transform, keyboardRight, overHead } = await page.evaluate(() => {
      advance(.18);
      const head = g.hachiware.head.localToWorld(g.tmpV1.clone().set(0, .28, 0)).project(g.camera);
      const { width, height } = g.canvas.getBoundingClientRect();
      const x = (1 - head.x) / 2;
      const y = (1 - head.y) / 2;
      sendNative('kuro-cursor', { relX: x, relY: y, insideWindow: true, overCat: true });
      const key = g.desk.keyTopWorld('a').project(g.camera);
      return {
        point: { x: x * width, y: y * height },
        key: g.hitTestKeyAtClientPoint((1 - key.x) * width / 2, (1 - key.y) * height / 2)?.id ?? null,
        deskVisible: g.desk.deskGroup.visible,
        transform: getComputedStyle(g.canvas).transform,
        keyboardRight: g.getKeyboardClientBounds().right,
        overHead: g.isCursorOverHead(),
      };
    });
    assert.equal(transform, 'matrix(-1, 0, 0, 1, 0, 0)');
    assert.equal(deskVisible, !hidden);
    assert.equal(key, hidden ? null : 'a');
    assert.ok(Math.abs(keyboardRight - (420 - originalKeyboard.left)) < 1, JSON.stringify({hidden, keyboardRight, originalKeyboard}));
    assert.ok(overHead);
    await page.keyboard.press('Escape');
    await canvas.hover({ position: point });
    await page.mouse.down();
    await page.waitForFunction(() => typeof window.reportDrag === 'function');
    await page.evaluate(() => reportDrag({ kind: 'move', dx: 24, dy: 0 }));
    assert.ok(await page.evaluate(() => g.pickup.moving && g.pickup.rollDrive > 0));
    await page.mouse.up();
    await page.evaluate(() => finishDrag());
    await canvas.click({ button: 'right', position: point });
    await mirrorButton.waitFor();
    if (!hidden) await hideKeyboardButton.click();
  }
  await mirrorButton.click();
  assert.equal(await mirrorButton.getAttribute('aria-pressed'), 'false');
  assert.equal(await hideKeyboardButton.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => getComputedStyle(g.canvas).transform), 'none');
  await hideKeyboardButton.click();
  await page.keyboard.press('Escape');

  if (!hachiwareOnly) {
    await page.evaluate(() => { updateTestSettings({ catBreed: 'tudou' }); advance(0.15); });
    assert.equal(await page.evaluate(() =>
      g.longhairActive && !g.hachiware.root.visible && !g.hachiwareCarton.root.visible && !g.desk.comicKeyboard &&
      g.tudouCollar.mesh.visible && g.hindPaws.every((paw) => paw.visible)), true);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => { updateTestSettings({ catBreed: 'tudou-facai' }); advance(0.15); });
    assert.equal(await page.evaluate(() => g.isDuoCooperationActive && !g.cooperation.isTransitioning), true);
    await canvas.hover({ position: { x: 218, y: 215 } });
    await page.mouse.down();
    await page.waitForFunction(() => typeof window.reportDrag === 'function');
    await page.evaluate(() => { reportDrag({ kind: 'move', dx: 42, dy: 4 }); reportDrag({ kind: 'shake' }); advance(0.28); });
    assert.equal(await page.evaluate(() => g.cooperation.cats.every((cat) => cat.root.position.y > 0.20 &&
      Math.abs(cat.root.rotation.z) < 0.001 && cat.model.eyes[0].uniforms.uDizzyPhase.value === 0)), true);
    await page.mouse.up();
    await page.evaluate(() => finishDrag());
  }
  await page.evaluate(() => sendNative('kuro-update-status', { stage: 'available', info: testUpdate }));
  await page.locator('#btn-toast-install').click();
  assert.deepEqual(await page.evaluate(() => installCalls), [{ version: '5.1.2' }]);
  assert.equal(await page.locator('#update-toast-progress').isVisible(), true);
  assert.equal(await page.locator('#update-toast-progress').getAttribute('aria-valuenow'), '25');
  assert.equal(await page.locator('#update-toast-progress .download-progress-fill').evaluate((el) => el.style.width), '25%');
  await page.evaluate(() => sendNative('kuro-update-status', { stage: 'install_error', message: 'SHA-256 校验失败', info: testUpdate }));
  assert.equal(await page.locator('#update-toast-progress').isHidden(), true);
  assert.match(await page.locator('#update-toast-text').textContent(), /SHA-256 校验失败/);
  await page.locator('#btn-toast-install').click();
  assert.equal(await page.evaluate(() => installCalls.length), 2);

  await canvas.click({ button: 'right' });
  const facingSlider = page.getByRole('slider', { name: '朝向角度' });
  await facingSlider.press('End');
  const orbit = await page.evaluate(() => {
    advance(0.6);
    return { target: g.getStateSummary().orbitAz, offset: g.camera.position.x - g.camAnchor.x };
  });
  assert.equal(orbit.target, -45);
  assert.ok(orbit.offset < -1, 'The inline slider turns the camera to view the pet facing right');
  const resetAngle = page.getByRole('button', { name: '将朝向角度复位到正面' });
  await resetAngle.click();
  assert.equal(await page.evaluate(() => g.getStateSummary().orbitAz), 0);

  await page.setViewportSize({ width: 266, height: 440 });
  await page.goto(`http://127.0.0.1:${port}/menu.html`);
  if (!hachiwareOnly) {
    await mirrorButton.waitFor({ state: 'hidden' });
    await page.locator('[data-breed="hachiware"]').click();
  }
  await mirrorButton.click();
  assert.equal(await mirrorButton.getAttribute('aria-pressed'), 'true');
  assert.equal(await hideKeyboardButton.getAttribute('aria-pressed'), 'false');
  await mirrorButton.click();
  assert.equal(await mirrorButton.getAttribute('aria-pressed'), 'false');
  assert.equal(await page.getByRole('button', { name: '区域截图' }).count(), 0);
  await hidePropsButton.click();
  assert.equal(await hidePropsButton.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getByRole('slider', { name: '专注吐舌概率' }).count(), 0);
  await page.goto(`http://127.0.0.1:${port}/menu.html?appearance=hachiware`);
  assert.equal(await hidePropsButton.getAttribute('aria-pressed'), 'true');
  await hidePropsButton.click();
  await outfitEntry.click();
  await outfitPanel.waitFor();
  await mirrorButton.waitFor({ state: 'hidden' });
  await page.evaluate(() => updateTestSettings({ hachiwareOutfit: 'unavailable-outfit' }));
  assert.equal(await classicOutfit.getAttribute('aria-pressed'), 'true');
  await hideHeld.click();
  await holidayOutfits.click();
  await page.reload();
  await outfitEntry.click();
  assert.equal(await hideHeld.getAttribute('aria-checked'), 'true', 'Hidden props persist across reloads');
  await hideHeld.click();
  assert.equal(await holidayOutfits.getAttribute('aria-checked'), 'false', 'Disabling the holiday setting survives reload');
  await holidayOutfits.click();
  await outfitPanel.getByRole('button', { name: '返回', exact: true }).click();
  await outfitEntry.waitFor();
  await outfitPanel.waitFor({ state: 'hidden' });
  const shortcutButton = page.getByRole('button', { name: /更改截图快捷键/ });
  const shortcutHint = page.locator('#screenshot-hint');
  await shortcutButton.waitFor();
  const shortcutLabel = page.locator('#hachiware-controls').getByText('截图快捷键', { exact: true });
  const shortcutLabelBounds = await shortcutLabel.boundingBox();
  const shortcutButtonBounds = await shortcutButton.boundingBox();
  const menuMirrorBounds = await mirrorButton.boundingBox();
  assert.ok(shortcutLabelBounds.y >= menuMirrorBounds.y + menuMirrorBounds.height);
  assert.ok(shortcutButtonBounds.x >= shortcutLabelBounds.x + shortcutLabelBounds.width);
  const centerY = ({ y, height }) => y + height / 2;
  assert.ok(Math.abs(centerY(shortcutButtonBounds) - centerY(shortcutLabelBounds)) < 1);
  await shortcutButton.click();
  await page.keyboard.press('Control+Shift+K');
  await shortcutHint.waitFor({ state: 'visible' });
  assert.equal(await shortcutHint.textContent(), '快捷键已保存');
  assert.equal(await shortcutButton.textContent(), 'Ctrl+Shift+K');
  await shortcutButton.click();
  await page.keyboard.press('Control+Shift+P');
  await shortcutHint.waitFor({ state: 'visible' });
  assert.match(await shortcutHint.textContent(), /已被占用/);
  assert.equal(await shortcutButton.textContent(), 'Ctrl+Shift+K');
  await shortcutButton.click();
  await page.keyboard.press('Escape');
  assert.equal(await shortcutButton.getAttribute('aria-pressed'), 'false');
  await page.goto(`http://127.0.0.1:${port}/menu.html?appearance=hachiware`);
  await shortcutButton.waitFor({ state: 'visible' });
  assert.equal(await shortcutButton.textContent(), 'Ctrl+Shift+K');
  if (!hachiwareOnly) {
    await page.locator('[data-breed="tudou"]').click();
    await shortcutButton.waitFor({ state: 'hidden' });
    await outfitEntry.waitFor({ state: 'hidden' });
  }
  await page.locator('#btn-check-update').click();
  assert.match(await page.locator('#update-hint').textContent(), /更新 v5\.1\.2/);
  await page.locator('#btn-check-update').click();
  assert.deepEqual(await page.evaluate(() => installCalls), [{ version: '5.1.2' }]);
  if (hachiwareOnly) {
    assert.equal(await page.locator('#cat-picker-row').count(), 0);
    await outfitEntry.waitFor();
  } else {
    await page.locator('[data-breed="hachiware"]').click();
    assert.match(await page.locator('#collar-row').getAttribute('class'), /\bhidden\b/);
    assert.match(await page.locator('#swat-chance-row').getAttribute('class'), /\bhidden\b/);
    await page.locator('[data-breed="tudou-facai"]').click();
    assert.match(await page.locator('[data-breed="tudou-facai"]').getAttribute('class'), /\bactive\b/);
    await outfitEntry.waitFor({ state: 'hidden' });
  }
  if (hachiwareOnly) {
    assert.match(await page.locator('#collar-row').getAttribute('class'), /\bhidden\b/);
    assert.match(await page.locator('#swat-chance-row').getAttribute('class'), /\bhidden\b/);
  }
  assert.equal(await page.locator('[data-action="preview-paw-handoff"]').count(), 0);
  await page.locator('[data-tab="system"]').click();
  const scaleBounds = await page.getByRole('slider', { name: '尺寸缩放' }).boundingBox();
  const facingBounds = await facingSlider.boundingBox();
  assert.equal(facingBounds.y, scaleBounds.y);
  assert.ok(facingBounds.x > scaleBounds.x + scaleBounds.width);
  await facingSlider.evaluate((slider) => {
    slider.value = '-30';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.equal(await resetAngle.textContent(), '-30°');
  assert.deepEqual(await page.evaluate(() => [previewedFacingAngle, sessionStorage.getItem('testFacingAngle')]), [-30, '0']);
  await facingSlider.dispatchEvent('change');
  await page.reload();
  await page.locator('[data-tab="system"]').click();
  assert.equal(await facingSlider.inputValue(), '-30');
  await resetAngle.click();
  assert.equal(await facingSlider.inputValue(), '0');
  const wandButton = page.getByRole('button', { name: '逗猫棒模式' });
  assert.ok((await wandButton.boundingBox()).y < (await page.locator('.menu-tabs').boundingBox()).y);
  if (hachiwareOnly) {
    await page.locator('[data-action="fishing"]').click();
    assert.deepEqual(await page.evaluate(() => fishingCalls), ['toggle_fishing']);
  }
  await wandButton.click();
  assert.deepEqual(await page.evaluate(() => wandCalls), ['toggle_feather_wand']);
  await page.setViewportSize({ width: 420, height: 440 });
  await page.goto(`http://127.0.0.1:${port}/screenshot.html`);
  await page.waitForFunction(() => screenshotReady);
  const frozenPixel = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d');
    context.drawImage(document.querySelector('#frozen-frame'), 0, 0, 1, 1);
    return Array.from(context.getImageData(0, 0, 1, 1).data);
  });
  assert.deepEqual(frozenPixel, [76, 145, 185, 255], 'The frozen bitmap displays as opaque');
  const confirmSelection = page.getByRole('button', { name: /确认截图/ });
  assert.ok(await confirmSelection.isHidden());
  await page.keyboard.press('Enter');
  await page.mouse.move(240, 270);
  await page.mouse.down();
  await page.mouse.move(100, 120, { steps: 12 });
  await page.mouse.up();
  await confirmSelection.waitFor();
  assert.deepEqual(await page.evaluate(() => screenshotSelections), [], 'Releasing the drag does not save');
  const toolbar = await page.locator('#picker-actions').boundingBox();
  assert.ok(toolbar.y >= 270 && toolbar.y <= 282, 'The toolbar is placed just below the selection');
  assert.ok(Math.abs(toolbar.x + toolbar.width - 240) < 2, 'The toolbar is aligned with the edge of the selection');
  await page.waitForFunction(() => {
    const context = document.querySelector('#picker').getContext('2d');
    return context.getImageData(120, 145, 1, 1).data[3] === 0;
  });
  await page.mouse.move(150, 170);
  await page.mouse.down();
  await page.mouse.move(180, 200, { steps: 8 });
  await page.mouse.up();
  const movedToolbar = await page.locator('#picker-actions').boundingBox();
  assert.ok(Math.abs(movedToolbar.x - toolbar.x - 30) < 2);
  assert.ok(Math.abs(movedToolbar.y - toolbar.y - 30) < 2);
  await page.waitForFunction(() => {
    const context = document.querySelector('#picker').getContext('2d');
    return context.getImageData(120, 145, 1, 1).data[3] > 0 &&
      context.getImageData(250, 280, 1, 1).data[3] === 0;
  });
  await confirmSelection.click();
  assert.deepEqual(await page.evaluate(() => screenshotSelections), [{ x: 260, y: 300, width: 280, height: 300 }]);
  assert.equal(await page.evaluate(() => screenshotFrameReads), 1, 'Dragging reuses the initial snapshot');

  await page.reload();
  await page.waitForFunction(() => screenshotReady);
  await page.mouse.move(90, 85);
  await page.mouse.down();
  await page.mouse.move(160, 140);
  await page.mouse.up();
  await page.keyboard.press('Escape');
  assert.deepEqual(await page.evaluate(() => screenshotSelections), [null]);

  await page.reload();
  await page.waitForFunction(() => screenshotReady);
  await page.mouse.move(35, 355);
  await page.mouse.down();
  await page.mouse.move(85, 431);
  await page.mouse.up();
  const bottomToolbar = await page.locator('#picker-actions').boundingBox();
  assert.ok(bottomToolbar.y + bottomToolbar.height <= 355, 'The toolbar flips above a selection at the bottom edge');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => screenshotSelections), [{ x: 70, y: 710, width: 100, height: 152 }]);

  await page.setViewportSize({ width: 960, height: 540 });
  const wandAppearances = hachiwareOnly ? [['hachiware', '小八']] : [
    ['tudou', '土豆'], ['orange-white-longhair', '发财'], ['tudou-facai', '土豆和发财'], ['hachiware', '小八'],
  ];
  for (const [appearance, names] of wandAppearances) {
    await page.goto(`http://127.0.0.1:${port}/wand.html?appearance=${appearance}`);
    await page.locator('#wand-status').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#wand-names').textContent(), `${names} · Esc 退出`);
    const rendered = await page.evaluate(async () => {
      const { FeatherWandScene3D } = await import('/src/featherWand3d.ts');
      const draw = FeatherWandScene3D.prototype.draw;
      return new Promise((resolve) => {
        let sampled = false;
        FeatherWandScene3D.prototype.draw = function (game) {
          window.wandState = { scene: this, game };
          draw.call(this, window.wandReplay ?? game);
          if (sampled) return;
          sampled = true;
          // Read the same render before the browser can clear the WebGL drawing buffer.
          const gl = this.renderer.getContext();
          const { drawingBufferWidth: w, drawingBufferHeight: h } = gl;
          const pixels = new Uint8Array(w * h * 4);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          let opaque = 0;
          let clear = 0;
          for (let i = 3; i < pixels.length; i += 4) {
            if (pixels[i] > 220) opaque += 1;
            if (pixels[i] === 0) clear += 1;
          }
          resolve({ opaque, clear });
        };
      });
    });
    assert.ok(rendered.opaque > 2500 && rendered.clear > rendered.opaque * 8,
      `${appearance} renders 3D cats into a transparent canvas: ${JSON.stringify(rendered)}`);
    if (appearance === 'hachiware') {
      await page.waitForFunction(() => window.wandState?.scene.actors.get('hachiware')?.model.coat.isSkinnedMesh);
      assert.deepEqual(await page.evaluate(() => wandState.game.cats.map(({ id }) => id)), ['hachiware']);
      if (capture) {
        const posed = await page.evaluate(async () => {
          const { FeatherWand } = await import('/src/featherWand.ts');
          const live = wandState.game;
          const game = new FeatherWand();
          game.resize(live.width, live.height);
          game.setAppearance('hachiware', live.size, { x: .18, y: .77 });
          for (let i = 0; i < 960; i++) {
            const t = i / 120;
            const x = t < .7 ? .38 : t < 2.3 ? .38 + .42 * (t - .7) / 1.6
              : t < 5.7 ? .80 : .80 - .50 * Math.min(1, (t - 5.7) / 1.2);
            if (i % 3 === 0) game.movePointer(x, .40 + .022 * Math.sin(t * 7), true);
            const trail = game.feather.trail;
            game.step(1 / 120);
            if (game.feather.trail > trail) {
              window.wandReplay = game;
              return true;
            }
          }
          return false;
        });
        assert.ok(posed, 'Hachiware reaches the feather in a short hop');
        await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-wand.png'), omitBackground: true });
      }
    }
    await page.evaluate(() => sendNative('kuro-input', { kind: 'keyDown', vk: 27, repeat: false }));
    await page.waitForFunction(() => wandCalls.includes('stop_feather_wand'));
  }
  if (!hachiwareOnly) {
    const heights = [];
    for (const [width, height] of [[960, 540], [1440, 810]]) {
      await page.setViewportSize({ width, height });
      await page.goto(`http://127.0.0.1:${port}/wand.html?appearance=tudou&size-check`);
      await page.locator('#wand-status').waitFor({ state: 'visible' });
      heights.push(await page.evaluate(async () => {
        const { FeatherWandScene3D } = await import('/src/featherWand3d.ts');
        const gl = document.querySelector('#wand-canvas').getContext('webgl2');
        const draw = FeatherWandScene3D.prototype.draw;
        return new Promise((resolve, reject) => {
          const deadline = setTimeout(() => {
            FeatherWandScene3D.prototype.draw = draw;
            reject(new Error('The wand scene did not render'));
          }, 5000);
          // Read the buffer immediately after the scene draws, before the browser clears it.
          FeatherWandScene3D.prototype.draw = function (...args) {
            draw.apply(this, args);
            clearTimeout(deadline);
            FeatherWandScene3D.prototype.draw = draw;
            const { drawingBufferWidth: w, drawingBufferHeight: h } = gl;
            const pixels = new Uint8Array(w * h * 4);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
            let bottom = h;
            let top = -1;
            for (let i = 3; i < pixels.length; i += 4) {
              if (pixels[i] < 220) continue;
              const y = Math.floor(i / (w * 4));
              bottom = Math.min(bottom, y);
              top = y;
            }
            resolve(top - bottom + 1);
          };
        });
      }));
    }
    assert.ok(heights[0] > 100 && Math.abs(heights[0] - heights[1]) <= 2, JSON.stringify(heights));
  }

  await page.setViewportSize({ width: 960, height: 540 });
  await page.goto(`http://127.0.0.1:${port}/fishing.html?appearance=hachiware`);
  await page.evaluate(async (capture) => {
    const { FishingLoop } = await import('/src/fishing.ts');
    const { FishingScene3D } = await import('/src/fishingScene3d.ts');
    const { HACHIWARE_EXPRESSIONS } = await import('/src/hachiwareFace.ts');
    const step = FishingLoop.prototype.step;
    const draw = FishingScene3D.prototype.draw;
    window.fishingSnapshot = capture ? 'cast' : null;
    window.fishingFaces = {};
    // Keep the loop in the captured pose until the screenshot completes.
    FishingLoop.prototype.step = function (dt) {
      if (!window.fishingStill) return step.call(this, dt);
    };
    FishingScene3D.prototype.draw = function (loop, dt) {
      window.fishingState = { scene: this, loop };
      if (!window.fishingStill && loop.phase === window.fishingSnapshot && loop.age > .56) {
        window.fishingStill = { ...loop };
      }
      const rendered = window.fishingStill ?? loop;
      draw.call(this, rendered, window.fishingStill ? 0 : dt);
      const model = this.actors.get('hachiware')?.model;
      if (model && !(rendered.phase in window.fishingFaces)) window.fishingFaces[rendered.phase] =
        Object.keys(HACHIWARE_EXPRESSIONS).find((name) => HACHIWARE_EXPRESSIONS[name] === model.palette.uExpression.value);
    };
  }, capture);
  await page.locator('#basket').waitFor({ state: 'visible' });
  await page.waitForFunction(() => window.fishingState?.scene.pets[0]?.model.coat.isSkinnedMesh);
  if (capture) {
    await page.waitForFunction(() => window.fishingStill?.phase === 'cast');
    await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-fishing-cast.png'), omitBackground: true });
  }
  await page.evaluate((capture) => {
    window.fishingStill = null;
    window.fishingSnapshot = capture ? 'reel' : null;
    window.fishingKeystrokes = 200;
  }, capture);
  await page.waitForFunction(() => fishingState.loop.phase === 'reel' && fishingState.loop.age > .42);
  assert.ok(await page.evaluate(() => {
    const { scene } = fishingState;
    return scene.actors.has('hachiware') && scene.boat.rodCurve.v0.distanceTo(scene.castPaw) < .001;
  }), 'The rod grip follows Hachiware’s paw');
  if (capture) {
    await page.waitForFunction(() => window.fishingStill?.phase === 'reel');
    await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-fishing-reel.png'), omitBackground: true });
    await page.evaluate(() => { window.fishingSnapshot = window.fishingStill = null; });
  }
  await page.waitForFunction(() => fishingCalls.includes('add_fishing_catch') && Boolean(fishingFaces.rest));
  assert.deepEqual(await page.evaluate(() => ['cast', 'bite', 'reel', 'rest'].map((phase) => fishingFaces[phase])),
    ['focused', 'surprise', 'focused', 'smile']);
  await page.locator('#basket').click();
  await page.waitForFunction(() => fishingCalls.includes('open_fishing_journal'));
  const fishingMirror = () => page.evaluate(() => {
    const rect = (selector) => {
      const box = document.querySelector(selector).getBoundingClientRect();
      return [box.left, box.right];
    };
    return {
      transform: getComputedStyle(document.querySelector('#fishing-canvas')).transform,
      width: innerWidth,
      grip: rect('#boat-grip'),
      basket: rect('#basket'),
      boatHitbox: fishingState.scene.boatHitbox,
      hitbox: fishingState.scene.hitbox,
    };
  });
  const unmirroredFishing = await fishingMirror();
  assert.equal(unmirroredFishing.transform, 'none');
  assert.ok(Math.abs(unmirroredFishing.grip[0] - unmirroredFishing.boatHitbox[0]) < 1 &&
    Math.abs(unmirroredFishing.grip[1] - unmirroredFishing.boatHitbox[2]) < 1, JSON.stringify(unmirroredFishing));
  await page.evaluate(() => updateTestSettings({ mirrorPet: true }));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#fishing-canvas')).transform === 'matrix(-1, 0, 0, 1, 0, 0)');
  const mirroredFishing = await fishingMirror();
  assert.ok(Math.abs(mirroredFishing.grip[0] - (mirroredFishing.width - mirroredFishing.boatHitbox[2])) < 1 &&
    Math.abs(mirroredFishing.grip[1] - (mirroredFishing.width - mirroredFishing.boatHitbox[0])) < 1, JSON.stringify(mirroredFishing));
  assert.ok(Math.abs(mirroredFishing.basket[0] - (mirroredFishing.width - mirroredFishing.hitbox[2])) < 1 &&
    Math.abs(mirroredFishing.basket[1] - (mirroredFishing.width - mirroredFishing.hitbox[0])) < 1, JSON.stringify(mirroredFishing));
  await page.evaluate(() => updateTestSettings({ mirrorPet: false }));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#fishing-canvas')).transform === 'none');
  assert.ok(Math.abs((await fishingMirror()).grip[0] - unmirroredFishing.boatHitbox[0]) < 1, 'Unmirroring restores the boat grip');
  if (!hachiwareOnly) {
    await page.evaluate(() => updateTestSettings({ catBreed: 'tudou-facai' }));
    await page.waitForFunction(() => fishingState.scene.pets.length === 2);
    await page.evaluate(() => updateTestSettings({ catBreed: 'hachiware' }));
    await page.waitForFunction(() => fishingState.scene.pets.length === 1 && fishingState.scene.pets[0].model.coat.isSkinnedMesh);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  } else {
    // Stop the fishing renderer before reusing this page for the journal window.
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await page.goto(`http://127.0.0.1:${port}/fishing-journal.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('#guide-progress')?.textContent.startsWith('已发现 0/'));
  }

  await page.setViewportSize({ width: 420, height: 440 });
  await page.goto(`http://127.0.0.1:${port}/obs.html?collar=red${hachiwareOnly ? '' : '&breed=hachiware'}`,
    { waitUntil: 'domcontentloaded' });
  await page.locator('#obs-canvas-3d').waitFor({ state: 'visible' });
  await page.evaluate(async () => {
    const { KuroCatEngine3D } = await import('/src/catEngine3d.ts');
    const { HACHIWARE_EXPRESSIONS } = await import('/src/hachiwareFace.ts');
    window.obsExpressions = HACHIWARE_EXPRESSIONS;
    const resize = KuroCatEngine3D.prototype.resize;
    KuroCatEngine3D.prototype.resize = function () { window.obsEngine = this; resize.call(this); };
    try { window.dispatchEvent(new Event('resize')); }
    finally { KuroCatEngine3D.prototype.resize = resize; }
    emitObs('state', {});
    const random = Math.random;
    Math.random = () => .1;
    try {
      emitObs('input', { kind: 'keyDown', vk: 0x47, repeat: false });
      for (let i = 0; i < 36; i++) obsEngine.update(1 / 60);
    } finally {
      Math.random = random;
    }
  });
  await page.waitForFunction(() => obsEngine.hachiware.root.visible && obsEngine.hachiware.tail.mesh.visible &&
    obsEngine.hachiware.palette.uSeated.value > .86 && obsEngine.hachiware.feet.every((foot) => foot.visible) &&
    obsEngine.hachiwareCarton.root.visible &&
    obsEngine.hachiware.palette.uExpression.value === obsExpressions.focused &&
    obsEngine.hachiware.palette.uFocusTongue.value > 0 &&
    [obsEngine.paws.L, obsEngine.paws.R].some((paw) => paw.keyId === 'g' && paw.down &&
      paw.pos.distanceTo(obsEngine.desk.keyTopWorld('g')) < .04));
  assert.equal(await page.evaluate(() => obsEngine.desk.comicKeyboard && !obsEngine.collarGroup.visible), true);
  if (capture) await page.screenshot({ path: join(tmpdir(), 'kurocat-hachiware-obs.png'), omitBackground: true });
  await page.evaluate(() => emitObs('privacy', true));
  await page.waitForFunction(() => obsEngine.privacyClose > .96 && obsEngine.hachiware.palette.uFace.value.x === 0 &&
    obsEngine.hachiware.palette.uExpression.value === obsExpressions.privacy &&
    obsEngine.hachiware.palette.uFocusTongue.value === 0 &&
    obsEngine.hachiware.palette.uSeated.value === 0 && !obsEngine.hachiwareCarton.root.visible &&
    !obsEngine.desk.getKeyById('g').down && obsEngine.popups.length === 0);
  assert.deepEqual(errors, []);
  console.log(hachiwareOnly
    ? 'Hachiware-only catalog, mirroring, typing, screen-edge peeking, privacy, updates, feather wand, fishing and OBS passed'
    : 'Hachiware and pair appearances, mirroring, typing, co-op, pickup, screen-edge peeking, privacy, updates, feather wand, fishing and OBS passed');
} finally {
  await browser?.close();
  server.kill();
}
