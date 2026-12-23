// Renders the Hachiware (小八) appearance in the duo build and saves PNG captures
// from the desktop engine. Usage: node scripts/preview-hachiware.mjs [outDir] [appearance...]
// --typing  captures seated typing instead of the standing views
// --turntable  captures the shared model at matched scale from front, side and rear
// --expressions  captures the face presets and small-size proofs
// --compare <reference.png>  also captures a clean no-keyboard view and writes
//   hachiware-compare.png with the reference and the render side by side
// --headphones  puts the manga-styled headset on 小八 and captures front / three-quarter views
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const outDir = process.argv[2] || 'hachiware-preview';
const typing = process.argv.includes('--typing');
const turntable = process.argv.includes('--turntable');
const expressions = process.argv.includes('--expressions');
const headphones = process.argv.includes('--headphones');
const compareIndex = process.argv.indexOf('--compare');
const compareRef = compareIndex >= 0 ? process.argv[compareIndex + 1] : null;
mkdirSync(outDir, { recursive: true });
const port = 1461;
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--mode', 'duo', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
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
  const page = await browser.newPage({ viewport: { width: 420, height: 440 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.addInitScript(() => {
    let next = 0;
    const callbacks = new Map();
    const listeners = new Map();
    let settings = {
      catBreed: new URLSearchParams(location.search).get('appearance') || 'hachiware',
      scale: 1, clickThroughLocked: false, alwaysOnTop: true, showKeyBubbles: true,
      soundEnabled: false, renderMode: '3d', keyboardLayout: '65', keyboardOrientation: 'viewer', tailKeyIds: [],
    };
    window.sendNative = (event, payload) => {
      for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ payload });
    };
    window.updateTestSettings = (patch) => {
      settings = { ...settings, ...patch };
      window.sendNative('kuro-settings', settings);
    };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback(fn) { callbacks.set(++next, fn); return next; },
      unregisterCallback(id) { callbacks.delete(id); },
      async invoke(cmd, args) {
        if (cmd === 'get_settings') return settings;
        if (cmd === 'get_cats') return [];
        if (cmd === 'get_app_version') return '5.1.7';
        if (cmd === 'open_context_menu') throw new Error('Use the inline menu in Chromium');
        if (cmd === 'update_settings') { updateTestSettings(args.patch); return settings; }
        if (cmd === 'plugin:event|listen') {
          listeners.set(args.event, [...(listeners.get(args.event) ?? []), args.handler]);
          return args.handler;
        }
        return null;
      },
    };
  });
  const canvas = page.locator('#pet-canvas-3d');
  const requested = process.argv.slice(3).filter((arg, i, all) => !arg.startsWith('--') && all[i - 1] !== '--compare');
  const appearances = requested.length ? requested : typing || turntable || expressions ? ['hachiware'] : ['hachiware', 'tudou'];
  for (const appearance of appearances) {
    await page.goto(`http://127.0.0.1:${port}/?appearance=${appearance}`);
    await canvas.waitFor({ state: 'visible' });
    if (appearance === 'hachiware') {
      const facePresets = await page.evaluate(async ({ typing, study, headphones }) => {
        const { KuroCatEngine3D } = await import('/src/catEngine3d.ts');
        const resize = KuroCatEngine3D.prototype.resize;
        let engine;
        KuroCatEngine3D.prototype.resize = function () { engine = this; resize.call(this); };
        try { window.dispatchEvent(new Event('resize')); }
        finally { KuroCatEngine3D.prototype.resize = resize; }
        if (!engine?.hachiware?.root.visible) throw new Error('The desktop model is not visible');
        cancelAnimationFrame(engine.rafId);
        clearTimeout(engine.idleTimer);
        engine.rafId = engine.idleTimer = null;
        engine.nextIdleAct = engine.nextBlink = Infinity;
        if (typing) {
          window.sendNative('kuro-input', { kind: 'keyDown', vk: 0x46 });
          window.sendNative('kuro-input', { kind: 'keyDown', vk: 0x4b });
        }
        window.renderOrbit = (azimuthDelta, elevationDelta) => {
          engine.addOrbitDelta(azimuthDelta, elevationDelta);
          for (let i = 0; i < 60; i++) engine.update(1 / 60);
          engine.renderer.render(engine.scene, engine.camera);
        };
        window.__hachiwareEngine = engine;
        if (headphones) engine.setHeadphones(true);
        if (study) {
          const { hachiwarePawRest } = await import('/src/hachiware3d.ts');
          const { HACHIWARE_EXPRESSIONS } = await import('/src/hachiwareFace.ts');
          const model = engine.hachiware;
          engine.desk.deskGroup.visible = engine.catRoot.visible = false;
          engine.scene.add(model.root);
          model.shadow.matrixAutoUpdate = true;
          model.setSeatedPose(0);
          model.poseHead({ x: 0, z: 0, squash: 0 }, { pitch: 0, yaw: 0, roll: 0 }, 0);
          model.poseFace('neutral', 1, 0, 0, 0, 0);
          model.poseFeet(0, 0);
          model.wagTail(0, 0, 0);
          const wrist = model.root.position.clone();
          model.reachArm(0, hachiwarePawRest(-1, wrist), .038);
          model.reachArm(1, hachiwarePawRest(1, wrist), .038);
          const camera = engine.camera.clone();
          camera.fov = 18;
          camera.updateProjectionMatrix();
          window.renderStudyAngle = (azimuth) => {
            const angle = azimuth * Math.PI / 180;
            camera.position.set(8 * Math.sin(angle), 1.55, 8 * Math.cos(angle));
            camera.lookAt(0, 1.12, 0);
            engine.renderer.render(engine.scene, camera);
          };
          window.renderExpression = (expression, gazeX = 0, gazeY = 0) => {
            model.poseFace(expression, 1, gazeX, gazeY, expression === 'angry' ? .42 : 0, 0);
            window.renderStudyAngle(0);
          };
          return Object.keys(HACHIWARE_EXPRESSIONS).filter((face) => face !== 'custom');
        }
        return [];
      }, { typing, study: turntable || expressions, headphones });
      if (expressions) {
        for (const face of facePresets) {
          await page.evaluate((id) => window.renderExpression(id), face);
          await page.screenshot({ path: join(outDir, `hachiware-face-${face}.png`), omitBackground: true });
        }
        for (const [label, gazeX, gazeY] of [['left', -.9, .25], ['right', .9, -.25]]) {
          await page.evaluate(([gx, gy]) => window.renderExpression('idleSmile', gx, gy), [gazeX, gazeY]);
          await page.screenshot({ path: join(outDir, `hachiware-face-idleSmile-${label}.png`), omitBackground: true });
        }
        await page.setViewportSize({ width: 126, height: 132 });
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        for (const face of ['neutral', 'smile', 'idleSmile']) {
          await page.evaluate((id) => window.renderExpression(id), face);
          await page.screenshot({ path: join(outDir, `hachiware-small-${face}.png`), scale: 'css', omitBackground: true });
        }
        await page.setViewportSize({ width: 420, height: 440 });
        continue;
      }
      if (turntable) {
        for (const [view, azimuth] of [['front', 0], ['three-quarter', 42], ['side', 90], ['rear', 180]]) {
          await page.evaluate((angle) => window.renderStudyAngle(angle), azimuth);
          await page.screenshot({ path: join(outDir, `hachiware-model-${view}.png`), omitBackground: true });
        }
        continue;
      }
      const angles = typing ? [
        ['front', 0, 0], ['three-quarter', 18, 8], ['side', 44, 4],
      ] : headphones ? [
        ['front', 0, 0], ['three-quarter', 30, 4], ['profile', 55, 0],
      ] : [
        ['idle', 0, 0], ['three-quarter', 40, 4], ['profile', 50, 0], ['rear', 75, 0],
      ];
      for (const [view, azimuthDelta, elevationDelta] of angles) {
        await page.evaluate(([azimuth, elevation]) => window.renderOrbit(azimuth, elevation), [azimuthDelta, elevationDelta]);
        await page.screenshot({ path: join(outDir, `hachiware-${typing ? 'prone-' : ''}${headphones ? 'headphones-' : ''}${view}.png`), omitBackground: true });
      }
      if (compareRef && !typing) {
        await page.evaluate(() => {
          const engine = window.__hachiwareEngine;
          engine.resetOrbit();
          engine.desk.deskGroup.visible = false;
          window.renderOrbit(0, 0);
        });
        await page.screenshot({ path: join(outDir, 'hachiware-clean.png'), omitBackground: true });
        const reference64 = readFileSync(compareRef).toString('base64');
        const render64 = readFileSync(join(outDir, 'hachiware-clean.png')).toString('base64');
        const composed = await page.evaluate(async ([ref64, ren64]) => {
          const load = (data) => new Promise((resolve) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.src = `data:image/png;base64,${data}`;
          });
          const [ref, ren] = await Promise.all([load(ref64), load(ren64)]);
          const size = 536;
          const c = document.createElement('canvas');
          c.width = size * 2 + 24;
          c.height = size + 56;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#f4efe4';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(ref, 8, 48, size, size);
          const fit = Math.min(size / ren.width, size / ren.height);
          const w = ren.width * fit;
          const h = ren.height * fit;
          ctx.drawImage(ren, size + 16 + (size - w) / 2, 48 + (size - h) / 2, w, h);
          ctx.fillStyle = '#412521';
          ctx.font = 'bold 26px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('官方参考图', 8 + size / 2, 34);
          ctx.fillText('小八 3D 实渲染', size + 16 + size / 2, 34);
          return c.toDataURL('image/png').split(',')[1];
        }, [reference64, render64]);
        const { writeFileSync } = await import('node:fs');
        writeFileSync(join(outDir, 'hachiware-compare.png'), Buffer.from(composed, 'base64'));
      }
    } else {
      if (headphones) {
        await page.evaluate(async () => {
          const { KuroCatEngine3D } = await import('/src/catEngine3d.ts');
          const resize = KuroCatEngine3D.prototype.resize;
          KuroCatEngine3D.prototype.resize = function () { window.__engine3d = this; resize.call(this); };
          try { window.dispatchEvent(new Event('resize')); }
          finally { KuroCatEngine3D.prototype.resize = resize; }
          window.__engine3d.setHeadphones(true);
        });
      }
      await page.waitForTimeout(2500);
      await page.screenshot({ path: join(outDir, `${appearance}-idle.png`), omitBackground: true });
    }
  }
  if (!typing && !turntable && !expressions) {
    // Capture the inline skin selector with the new entry highlighted.
    await page.goto(`http://127.0.0.1:${port}/?appearance=hachiware`);
    await canvas.waitFor({ state: 'visible' });
    await page.waitForTimeout(1500);
    await canvas.click({ button: 'right' });
    await page.locator('[data-breed="hachiware"]').waitFor({ state: 'visible' });
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(outDir, 'hachiware-menu.png'), omitBackground: true });
  }
  assert.deepEqual(errors, []);
  console.log(`Saved captures to ${outDir}`);
} finally {
  await browser?.close();
  server.kill();
}
