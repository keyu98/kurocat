import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [assets, captures] = process.argv.slice(2);
assert.ok(assets, 'Pass the built Pages outfits directory as the first argument');
const catalog = JSON.parse(await readFile(join(assets, 'index.json'), 'utf8'));
const outfit = catalog.outfits.find(({ id }) => id === 'official-lemon-raincoat');
const bytes = await readFile(join(assets, `${outfit.id}-${outfit.version}.glb`));
const png = await readFile(join(assets, `${outfit.id}-${outfit.version}.png`));
assert.equal(outfit.rigVersion, 1);
assert.equal(outfit.thumbnail, true);
assert.equal(bytes.length, outfit.bytes);
assert.equal(createHash('sha256').update(bytes).digest('hex'), outfit.sha256);
if (captures) await mkdir(captures, { recursive: true });

const server = spawn(process.execPath, [
  'node_modules/vite/bin/vite.js', '--mode', 'hachiware', '--host', '127.0.0.1', '--port', '1472', '--strictPort',
], { stdio: ['ignore', 'pipe', 'inherit'] });
const base = 'http://127.0.0.1:1472';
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
  const context = await browser.newContext({ viewport: { width: 420, height: 440 } });
  await context.route(`https://kyle-z.com/chiikawa-hachiware/outfits/${outfit.id}-${outfit.version}.png`, (route) =>
    route.fulfill({ body: png, contentType: 'image/png' }));
  const errors = [];
  context.on('page', (page) => {
    page.setDefaultTimeout(25000);
    page.on('pageerror', (error) => { errors.push(error.message); console.warn(error.message); });
    page.on('console', (event) => { if (event.type() === 'warning') console.warn(event.text()); });
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  });
  // Simulate only the native bridge. Render the exact Pages download in each actual application entry.
  await context.addInitScript(({ outfit, base64 }) => {
    const calls = new Map();
    const events = new Map();
    let next = 0;
    const settings = () => ({
      catBreed: 'hachiware', scale: 1, keyboardLayout: '65', keyboardOrientation: 'viewer',
      renderMode: '3d', tailKeyIds: [], hachiwareHolidayOutfits: false,
      hachiwareOutfit: localStorage.getItem('test-outfit'),
    });
    window.sendNative = (event, payload) => {
      for (const id of events.get(event) ?? []) calls.get(id)?.({ payload });
    };
    window.testOutfitSettings = settings;
    if (location.pathname === '/obs.html') {
      window.EventSource = class extends EventTarget {
        constructor() {
          super();
          window.emitObs = (event, data) => this.dispatchEvent(new MessageEvent(event, { data: JSON.stringify(data) }));
        }
      };
      return;
    }
    window.isTauri = true;
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener(event, id) {
        events.set(event, (events.get(event) ?? []).filter((listener) => listener !== id));
        calls.delete(id);
      },
    };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback(fn) { calls.set(++next, fn); return next; },
      unregisterCallback(id) { calls.delete(id); },
      async invoke(command, args) {
        if (command === 'get_settings') return settings();
        if (command === 'get_cats') return [];
        if (command === 'get_app_version') return '5.3.0';
        if (command === 'get_official_outfits') {
          if (localStorage.getItem('catalog-offline')) throw new Error('目录暂不可用');
          return [outfit];
        }
        if (command === 'get_installed_outfits') return localStorage.getItem('outfit-installed') ? [outfit] : [];
        if (command === 'install_official_outfit' && args.id === outfit.id) {
          localStorage.setItem('outfit-installed', '1');
          window.sendNative('kuro-outfits', [outfit]);
          return [outfit];
        }
        if (command === 'get_outfit_model' && args.id === outfit.id && args.digest === outfit.sha256 &&
          localStorage.getItem('outfit-installed')) {
          return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer;
        }
        if (command === 'update_settings') {
          localStorage.setItem('test-outfit', args.patch.hachiwareOutfit ?? 'classic');
          window.sendNative('kuro-settings', settings());
          return settings();
        }
        if (command === 'plugin:event|listen') {
          events.set(args.event, [...(events.get(args.event) ?? []), args.handler]);
          return args.handler;
        }
        if (command === 'attach_feather_wand') return { ...settings(), spawnX: .31, spawnY: .76 };
        if (command === 'attach_fishing') return { settings: settings(), journal: { fish: [], history: [] }, insets: [0, 0, 0, 0] };
        if (command === 'fishing_pulse') return { keystrokes: 0, nearBasket: false };
        return null;
      },
    };
  }, { outfit, base64: bytes.toString('base64') });
  const menu = await context.newPage();
  await menu.goto(`${base}/menu.html`);
  await menu.getByRole('button', { name: '装扮', exact: true }).click();
  const download = menu.getByRole('button', { name: '下载 柠檬雨衣' });
  await download.locator('img').waitFor();
  await menu.waitForFunction(() => document.querySelector('#official-outfits-list img')?.naturalWidth > 0);
  await menu.getByRole('button', { name: '官方装扮', exact: true }).click();
  await download.click();
  await menu.getByRole('button', { name: '柠檬雨衣', exact: true }).click();
  await menu.waitForFunction((id) => localStorage.getItem('test-outfit') === id, outfit.id);
  await menu.evaluate(() => localStorage.setItem('catalog-offline', '1'));
  await menu.reload();
  await menu.getByRole('button', { name: '装扮', exact: true }).click();
  await menu.getByRole('button', { name: '柠檬雨衣', exact: true, pressed: true }).waitFor();
  await menu.getByText('目录暂不可用', { exact: false }).waitFor();
  await menu.getByRole('button', { name: '柠檬雨衣', exact: true, pressed: true }).waitFor();
  await menu.close();

  const assertWorn = async (page) => {
    try {
      await page.waitForFunction(() => {
        const model = window.testModel?.();
        const current = model?.activeOutfit;
        return current?.head?.parent === model?.head && current?.body?.parent === model?.root &&
          current?.seatMorphs.length > 0;
      });
    } catch (error) {
      console.error(await page.evaluate(() => ({
        engine: Boolean(window.testEngine), model: Boolean(window.testModel?.()),
        key: window.testModel?.()?.outfitKey, desired: window.testEngine?.hachiwareOutfit,
        local: localStorage.getItem('test-outfit'),
      })));
      throw error;
    }
  };
  async function exposeDesktop(page, selector) {
    await page.locator(selector).waitFor();
    await page.evaluate(async () => {
      const { KuroCatEngine3D } = await import('/src/catEngine3d.ts');
      const resize = KuroCatEngine3D.prototype.resize;
      KuroCatEngine3D.prototype.resize = function () { window.testEngine = this; resize.call(this); };
      try { window.dispatchEvent(new Event('resize')); }
      finally { KuroCatEngine3D.prototype.resize = resize; }
      window.testModel = () => window.testEngine?.hachiware;
    });
  }

  const desktop = await context.newPage();
  await desktop.goto(base);
  await exposeDesktop(desktop, '#pet-canvas-3d');
  await assertWorn(desktop);
  if (captures) {
    await desktop.screenshot({ path: join(captures, 'raincoat-standing.png'), omitBackground: true });
    await desktop.evaluate(() => window.testEngine.addOrbitDelta(140, 0));
    await desktop.waitForFunction(() => {
      const { camera, camAnchor } = window.testEngine;
      return Math.atan2(camera.position.x - camAnchor.x, camera.position.z - camAnchor.z) > 2.3;
    });
    await desktop.screenshot({ path: join(captures, 'raincoat-rear-quarter.png'), omitBackground: true });
    await desktop.evaluate(() => window.testEngine.resetOrbit());
    await desktop.waitForFunction(() => Math.abs(window.testEngine.camera.position.x) < .1);
  }
  await desktop.evaluate(() => {
    for (const vk of [0x41, 0x4b, 0x4c]) window.sendNative('kuro-input', { kind: 'keyDown', vk });
  });
  await desktop.waitForFunction(() => window.testModel().activeOutfit.seatMorphs.every(
    ({ mesh, index }) => mesh.morphTargetInfluences[index] > .8,
  ));
  if (captures) await desktop.screenshot({ path: join(captures, 'raincoat-typing.png'), omitBackground: true });
  await desktop.evaluate(() => window.testEngine.setScreenshotPose('selecting'));
  await desktop.waitForFunction(() => window.testModel().screenshotCamera?.root.visible);
  await assertWorn(desktop);
  await desktop.evaluate(() => {
    window.testEngine.setScreenshotPose('cancelled');
    window.sendNative('kuro-edge-peek', 'right');
  });
  await desktop.locator('#edge-peek-canvas').waitFor({ state: 'visible' });
  await assertWorn(desktop);
  await desktop.close();

  for (const mode of ['wand', 'fishing']) {
    const page = await context.newPage();
    await page.setViewportSize({ width: 960, height: 540 });
    await page.goto(`${base}/${mode}.html`);
    await page.evaluate(async (mode) => {
      const Scene = mode === 'wand'
        ? (await import('/src/featherWand3d.ts')).FeatherWandScene3D
        : (await import('/src/fishingScene3d.ts')).FishingScene3D;
      const draw = Scene.prototype.draw;
      Scene.prototype.draw = function (...args) {
        window.testModel = () => this.actors.get('hachiware')?.model;
        return draw.apply(this, args);
      };
    }, mode);
    await assertWorn(page);
    if (captures) await page.screenshot({ path: join(captures, `raincoat-${mode}.png`), omitBackground: true });
    await page.close();
  }

  const obs = await context.newPage();
  await obs.route(`**/obs/outfits/${outfit.id}/${outfit.sha256}.glb`, (route) => {
    return route.fulfill({ body: bytes, contentType: 'model/gltf-binary' });
  });
  await obs.goto(`${base}/obs.html`);
  await exposeDesktop(obs, '#obs-canvas-3d');
  await obs.waitForFunction(() => typeof window.emitObs === 'function');
  await obs.evaluate((outfit) => window.emitObs('state', { settings: window.testOutfitSettings(), outfits: [outfit] }), outfit);
  await assertWorn(obs);
  await obs.close();
  assert.deepEqual(errors, []);
  console.log('Official outfit selection, offline reload, hood, seated morph, camera, peek, wand, fishing and OBS passed');
} finally {
  await browser?.close();
  server.kill();
}
