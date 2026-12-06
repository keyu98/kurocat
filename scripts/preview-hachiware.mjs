// Renders the Hachiware (小八) appearance in the duo build and saves PNG captures
// from the desktop engine. Usage: node scripts/preview-hachiware.mjs [outDir] [appearance...]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const outDir = process.argv[2] || 'hachiware-preview';
const typing = process.argv.includes('--typing');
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
  const requested = process.argv.slice(3).filter((arg) => arg !== '--typing');
  const appearances = requested.length ? requested : typing ? ['hachiware'] : ['hachiware', 'tudou'];
  for (const appearance of appearances) {
    await page.goto(`http://127.0.0.1:${port}/?appearance=${appearance}`);
    await canvas.waitFor({ state: 'visible' });
    if (appearance === 'hachiware') {
      await page.evaluate(async (typing) => {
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
      }, typing);
      const angles = typing ? [
        ['front', 0, 0], ['three-quarter', 18, 8], ['side', 44, 4],
      ] : [
        ['idle', 0, 0], ['three-quarter', 40, 4], ['profile', 50, 0], ['rear', 75, 0],
      ];
      for (const [view, azimuthDelta, elevationDelta] of angles) {
        await page.evaluate(([azimuth, elevation]) => window.renderOrbit(azimuth, elevation), [azimuthDelta, elevationDelta]);
        await page.screenshot({ path: join(outDir, `hachiware-${typing ? 'prone-' : ''}${view}.png`), omitBackground: true });
      }
    } else {
      await page.waitForTimeout(2500);
      await page.screenshot({ path: join(outDir, `${appearance}-idle.png`), omitBackground: true });
    }
  }
  if (!typing) {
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
