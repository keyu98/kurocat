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
        showKeyBubbles: true, showSpeechBubbles: true, soundEnabled: true, autostart: false, privacyPasswordGuard: true,
        renderMode: '3d', keyboardLayout: '65', keyboardOrientation: 'viewer', tailKeyMode: 'smart',
        tailKeyIds: ['Z', 'X', 'C', 'V'], mouseRestSeconds: 4, hachiwareHolidayOutfits: true,
      };
      const marketOutfits = [
        { id: 'snail-raincoat', name: '蜗牛雨衣', version: 1, rigVersion: 1, thumbnail: false, sha256: 'a'.repeat(64), bytes: 2 * 1024 * 1024, source: 'official', publishedAt: '2026-12-01' },
        { id: 'winter-scarf', name: '冬日围巾', version: 1, rigVersion: 1, thumbnail: false, sha256: 'b'.repeat(64), bytes: 1024 * 1024, source: 'official', publishedAt: '2026-12-02' },
      ];
      const installedOutfits = [];
      window.isTauri = true;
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
          if (cmd === 'get_outfit_market') return { outfits: marketOutfits, cached: false, fetchedAt: 1 };
          if (cmd === 'get_installed_outfits') return installedOutfits;
          if (cmd === 'transfer_market_outfits') {
            const targets = args.targets.map((target) => marketOutfits.find((item) => item.id === target.id));
            const totalBytes = targets.reduce((sum, target) => sum + target.bytes, 0);
            window.sendNative('kuro-outfit-transfer-progress', {
              stage: 'downloading', total: targets.length, completed: 0,
              currentId: targets[0].id, currentName: targets[0].name,
              downloadedBytes: 0, totalBytes, currentDownloadedBytes: 0, currentTotalBytes: targets[0].bytes,
            });
            await new Promise((resolve) => setTimeout(resolve, 80));
            window.sendNative('kuro-outfit-transfer-progress', {
              stage: 'downloading', total: targets.length, completed: 0,
              currentId: targets[0].id, currentName: targets[0].name,
              downloadedBytes: Math.floor(totalBytes / 2), totalBytes,
              currentDownloadedBytes: Math.floor(targets[0].bytes / 2), currentTotalBytes: targets[0].bytes,
            });
            if (window.manualOutfitTransfer) {
              await new Promise((resolve) => { window.finishOutfitTransfer = resolve; });
            } else {
              await new Promise((resolve) => setTimeout(resolve, 450));
            }
            for (const target of targets) {
              const outfit = marketOutfits.find((item) => item.id === target.id);
              installedOutfits.splice(0, installedOutfits.length, ...installedOutfits.filter((item) => item.id !== outfit.id), outfit);
            }
            window.sendNative('kuro-outfits', installedOutfits);
            window.sendNative('kuro-outfit-transfer-progress', {
              stage: 'finished', total: targets.length, completed: targets.length,
              currentId: null, currentName: null,
              downloadedBytes: totalBytes, totalBytes, currentDownloadedBytes: 0, currentTotalBytes: 0,
            });
            return { failed: [] };
          }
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
  const speechSwitch = standalone.locator('#btn-toggle-speech');
  assert.equal(await speechSwitch.getAttribute('role'), 'switch');
  assert.equal(await speechSwitch.getAttribute('aria-checked'), 'true');
  assert.equal((await speechSwitch.locator('.speech-pill').textContent())?.trim(), '开启');
  await speechSwitch.click();
  await standalone.waitForFunction(() => document.getElementById('btn-toggle-speech').getAttribute('aria-checked') === 'false');
  assert.equal((await speechSwitch.locator('.speech-pill').textContent())?.trim(), '关闭');
  await standalone.locator('#hachiware-outfit-open').click();
  const outfitSpeechSwitch = standalone.locator('#hachiware-speech-toggle');
  assert.equal(await outfitSpeechSwitch.getAttribute('aria-checked'), 'false');
  await outfitSpeechSwitch.click();
  await standalone.waitForFunction(() => document.getElementById('btn-toggle-speech').getAttribute('aria-checked') === 'true');
  assert.equal(await outfitSpeechSwitch.getAttribute('aria-checked'), 'true');
  await standalone.locator('#hachiware-outfit-back').click();
  await standalone.evaluate(() => {
    const info = {
      currentVersion: '5.4.2', latestVersion: '5.5.0', hasUpdate: true,
      releaseUrl: 'https://github.com/keyu98/kurocat/releases/tag/v5.5.0-hachiware',
      assetName: 'KuroCatHachiware-Windows-x64-v5.5.0.exe',
      downloadUrl: 'https://github.com/keyu98/kurocat/releases/download/v5.5.0-hachiware/KuroCatHachiware-Windows-x64-v5.5.0.exe',
      assetSha256: 'c'.repeat(64), assetSize: 4 * 1024 * 1024,
      installKind: 'windows-portable', notesSummary: '',
    };
    sendNative('kuro-update-status', {
      stage: 'downloading', message: '正在下载 v5.5.0 (25%)', info,
      downloadedBytes: 1024 * 1024, totalBytes: 4 * 1024 * 1024,
    });
  });
  assert.equal(await standalone.locator('#menu-update-progress').isVisible(), true);
  assert.equal(await standalone.locator('#menu-update-progress').getAttribute('aria-valuenow'), '25');
  assert.match(await standalone.locator('#update-hint').textContent(), /下载中 25% · 1\.00 MiB \/ 4\.00 MiB/);
  if (outDir) await standalone.screenshot({ path: join(outDir, 'menu-hachiware-update-progress.png'), omitBackground: true });
  await standalone.evaluate(() => {
    sendNative('kuro-update-status', {
      stage: 'available', message: '发现新版本',
      info: { currentVersion: '5.4.2', latestVersion: '5.5.0', hasUpdate: true, assetSize: null },
    });
    sendNative('kuro-update-status', { stage: 'downloading', message: '正在下载', downloadedBytes: 512, totalBytes: null });
  });
  assert.equal(await standalone.locator('#menu-update-progress').evaluate((el) => el.classList.contains('indeterminate')), true);
  await standalone.evaluate(() => sendNative('kuro-update-status', { stage: 'installing', message: '正在安装' }));
  assert.equal(await standalone.locator('#update-hint').textContent(), '正在安装并重启…');
  await standalone.evaluate(() => sendNative('kuro-update-status', { stage: 'install_error', message: '校验失败' }));
  assert.equal(await standalone.locator('#menu-update-progress').isHidden(), true);

  await standalone.locator('#hachiware-outfit-open').click();
  await standalone.locator('#hachiware-outfit-panel').waitFor();
  if (outDir) await standalone.screenshot({ path: join(outDir, 'menu-hachiware-outfits.png'), omitBackground: true });
  await standalone.locator('#official-outfits-tab').click();
  if (outDir) await standalone.screenshot({ path: join(outDir, 'menu-hachiware-market.png'), omitBackground: true });

  const raincoatCard = standalone.locator('[data-official-outfit="snail-raincoat"]');
  await standalone.evaluate(() => { window.manualOutfitTransfer = true; });
  await raincoatCard.locator('[data-market-action="primary"]').click();
  await standalone.locator('#outfit-transfer-progress').waitFor({ state: 'visible' });
  await standalone.waitForFunction(() => document.querySelector('#outfit-transfer-progress-label')?.textContent?.includes('50%'));
  assert.match(await standalone.locator('#outfit-transfer-progress-label').textContent(), /正在下载 蜗牛雨衣（1\/1）· 50% · 1\.00 MiB \/ 2\.00 MiB/);
  assert.equal(await raincoatCard.locator('[data-market-action="primary"]').textContent(), '下载中 50%');
  if (outDir) await standalone.screenshot({ path: join(outDir, 'menu-hachiware-outfit-download.png'), omitBackground: true });
  await standalone.evaluate(() => window.finishOutfitTransfer());
  await standalone.waitForFunction(() => document.querySelector('#outfit-transfer-progress')?.hidden === true);
  assert.match(await standalone.locator('#outfit-panel-status').textContent(), /已完成 1 \/ 1 套/);
  await standalone.close();

  const duo = await openMenu('duo', 1464, 'hachiware');
  assert.equal(await duo.evaluate(() => document.documentElement.classList.contains('hachiware-menu-theme')), true);
  await duo.locator('#hachiware-outfit-open').click();
  await duo.locator('#official-outfits-tab').click();
  await duo.locator('#market-select-all').click();
  await duo.locator('#market-batch').click();
  await duo.locator('#market-confirm').click();
  await duo.locator('#outfit-transfer-progress').waitFor({ state: 'visible' });
  await duo.waitForFunction(() => document.querySelector('#outfit-transfer-progress-label')?.textContent?.includes('总计 50%'));
  assert.match(await duo.locator('#outfit-transfer-progress-label').textContent(), /蜗牛雨衣（1\/2）· 50% · 1\.00 MiB \/ 2\.00 MiB · 总计 50%/);
  await duo.waitForFunction(() => document.querySelector('#outfit-transfer-progress')?.hidden === true);
  assert.match(await duo.locator('#outfit-panel-status').textContent(), /已完成 2 \/ 2 套/);
  await duo.locator('#hachiware-outfit-back').click();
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
