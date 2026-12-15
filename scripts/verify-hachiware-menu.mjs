// Verifies the Hachiware manga menu theme in the standalone side window and duo mode.
// Usage: node scripts/verify-hachiware-menu.mjs [captureDir]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const outDir = process.argv[2] || null;
if (outDir) mkdirSync(outDir, { recursive: true });

async function startServer(mode, port) {
  const server = spawn(process.execPath, [
    'node_modules/vite/bin/vite.js', '--mode', mode, '--host', '127.0.0.1', '--port', String(port), '--strictPort',
  ], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (data) => { if (String(data).includes('Local:')) resolve(); });
    server.on('error', reject);
    server.on('exit', (code) => reject(new Error(`Vite exited (${code})`)));
    setTimeout(() => reject(new Error('Vite startup timed out')), 15000).unref();
  });
  return server;
}

const servers = [];
let browser;
try {
  servers.push(await startServer('hachiware', 1463));
  servers.push(await startServer('duo', 1464));
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const errors = [];

  async function openMenu(mode, port, breed) {
    const page = await browser.newPage({ viewport: { width: 266, height: 648 }, deviceScaleFactor: 2 });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.addInitScript(({ initialBreed }) => {
      let next = 0;
      const callbacks = new Map();
      const listeners = new Map();
      let settings = {
        catBreed: initialBreed, scale: 1, facingAngle: 0, clickThroughLocked: false, alwaysOnTop: true,
        showKeyBubbles: true, soundEnabled: true, autostart: false, privacyPasswordGuard: true,
        renderMode: '3d', keyboardLayout: '65', keyboardOrientation: 'viewer', tailKeyMode: 'smart',
        tailKeyIds: ['Z', 'X', 'C', 'V'], mouseRestSeconds: 4, hachiwareHolidayOutfits: true,
      };
      window.sendNative = (event, payload) => {
        for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ payload });
      };
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'menu' }, currentWebview: { label: 'menu' } },
        transformCallback(fn) { callbacks.set(++next, fn); return next; },
        unregisterCallback(id) { callbacks.delete(id); },
        async invoke(cmd, args) {
          if (cmd === 'get_settings') return settings;
          if (cmd === 'get_cats') return [];
          if (cmd === 'get_app_version') return '5.4.2';
          if (cmd === 'get_cached_update_info') return null;
          if (cmd === 'is_win7_ulw_mode') return false;
          if (cmd === 'is_fishing_active') return false;
          if (cmd === 'get_outfit_market') return { outfits: [], cached: false, fetchedAt: 1 };
          if (cmd === 'get_installed_outfits') return [];
          if (cmd === 'update_settings') {
            settings = { ...settings, ...args.patch };
            window.sendNative('kuro-settings', settings);
            return settings;
          }
          if (cmd === 'plugin:event|listen') {
            listeners.set(args.event, [...(listeners.get(args.event) ?? []), args.handler]);
            return args.handler;
          }
          return null;
        },
      };
    }, { initialBreed: breed });
    await page.goto(`http://127.0.0.1:${port}/menu.html`);
    await page.locator('#menu-tab-body').waitFor();
    await page.waitForTimeout(200);
    return page;
  }

  const standalone = await openMenu('hachiware', 1463, 'hachiware');
  assert.equal(await standalone.evaluate(() => document.documentElement.classList.contains('hachiware-menu-theme')), true);
  assert.equal((await standalone.locator('#menu-header').textContent())?.trim(), '小八');
  if (outDir) await standalone.screenshot({ path: join(outDir, 'menu-hachiware-appearance.png'), omitBackground: true });
  await standalone.locator('[data-tab="system"]').click();
  if (outDir) await standalone.screenshot({ path: join(outDir, 'menu-hachiware-system.png'), omitBackground: true });
  await standalone.locator('[data-tab="appearance"]').click();
  await standalone.locator('#hachiware-outfit-open').click();
  await standalone.locator('#hachiware-outfit-panel').waitFor();
  if (outDir) await standalone.screenshot({ path: join(outDir, 'menu-hachiware-outfits.png'), omitBackground: true });
  await standalone.locator('#official-outfits-tab').click();
  if (outDir) await standalone.screenshot({ path: join(outDir, 'menu-hachiware-market.png'), omitBackground: true });
  await standalone.close();

  const duo = await openMenu('duo', 1464, 'hachiware');
  assert.equal(await duo.evaluate(() => document.documentElement.classList.contains('hachiware-menu-theme')), true);
  await duo.locator('[data-breed="tudou"]').click();
  await duo.waitForFunction(() => !document.documentElement.classList.contains('hachiware-menu-theme'));
  if (outDir) await duo.screenshot({ path: join(outDir, 'menu-duo-tudou.png'), omitBackground: true });
  await duo.close();

  assert.deepEqual(errors, []);
  console.log('Hachiware menu theme checks passed.');
} finally {
  await browser?.close();
  for (const server of servers) server.kill();
}
