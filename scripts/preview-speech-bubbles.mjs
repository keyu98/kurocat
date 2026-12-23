// Renders real Hachiware speech-bubble screenshots (DEV-214) from the duo build.
// Usage: node scripts/preview-speech-bubbles.mjs [outDir]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const outDir = process.argv[2] || 'speech-bubble-preview';
mkdirSync(outDir, { recursive: true });
const port = 1463;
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
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    let next = 0;
    const callbacks = new Map();
    const listeners = new Map();
    let settings = {
      catBreed: 'hachiware',
      scale: 1, clickThroughLocked: false, alwaysOnTop: true, showKeyBubbles: true, showSpeechBubbles: true,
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
        if (cmd === 'get_app_version') return '5.4.4';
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
  await page.goto(`http://127.0.0.1:${port}/?appearance=hachiware`);
  await page.locator('#pet-canvas-3d').waitFor({ state: 'visible' });
  await page.evaluate(async () => {
    const { KuroCatEngine3D } = await import('/src/catEngine3d.ts');
    const resize = KuroCatEngine3D.prototype.resize;
    KuroCatEngine3D.prototype.resize = function () { window.g = this; resize.call(this); };
    window.dispatchEvent(new Event('resize'));
    cancelAnimationFrame(g.rafId);
    clearTimeout(g.idleTimer);
    g.rafId = g.idleTimer = null;
    window.advance = (seconds) => {
      for (let i = 0; i < Math.round(seconds * 60); i += 1) g.update(1 / 60);
      g.renderer.render(g.scene, g.camera);
    };
  });
  await page.waitForFunction(() => g.hachiware?.root.visible === true);

  const settle = () => page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  }));
  const waitBubbleHidden = () => page.waitForFunction(() => {
    const el = document.querySelector('.speech-bubble');
    return !el || el.classList.contains('speech-bubble--hidden');
  }, null, { timeout: 15000 });
  const capture = async (name, script) => {
    await page.evaluate(script);
    await settle();
    await page.screenshot({ path: join(outDir, name), omitBackground: true });
    console.log(`captured ${join(outDir, name)}`);
  };

  await capture('speech-fish.png', () => {
    g.triggerSpeechScene('fishCatch', { fish: '小鲫鱼', rarity: '常见' });
    advance(0.25);
  });
  await waitBubbleHidden();
  await capture('speech-rare-fish.png', () => {
    g.triggerSpeechScene('fishCatchRare', { fish: '蓝纹鳅', rarity: '稀有' });
    advance(0.25);
  });
  await waitBubbleHidden();
  await capture('speech-head-pat.png', () => {
    g.triggerSpeechScene('headPat');
    advance(0.4);
  });
  await page.evaluate(() => { g.wakeScene = null; });
  await waitBubbleHidden();
  await capture('speech-sleep.png', () => {
    g.lastInput = -100;
    advance(29);
  });
  if (errors.length) throw new Error(`Page errors:\n${errors.join('\n')}`);
} finally {
  await browser?.close();
  server.kill();
}
