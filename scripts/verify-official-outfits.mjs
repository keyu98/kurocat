import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [assets, captures] = process.argv.slice(2);
assert.ok(assets, 'Pass the built Pages outfits directory as the first argument');
const catalog = JSON.parse(await readFile(join(assets, 'index.json'), 'utf8'));
const packs = await Promise.all(['official-snail-raincoat', 'christmas'].map(async (id) => {
  const outfit = catalog.outfits.find((item) => item.id === id);
  assert.ok(outfit, `${id} is available in Pages`);
  const stem = `${outfit.id}-${outfit.version}`;
  const bytes = await readFile(join(assets, `${stem}.glb`));
  const png = await readFile(join(assets, `${stem}.png`)).catch((error) => {
    if (!captures || error.code !== 'ENOENT') throw error;
  });
  assert.equal(outfit.rigVersion, 1);
  assert.equal(outfit.thumbnail, true);
  assert.equal(bytes.length, outfit.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), outfit.sha256);
  return { outfit, stem, bytes, png };
}));
const [{ outfit }, { outfit: christmas }] = packs;
assert.deepEqual(christmas.holidayDates, [[12, 24], [12, 25]]);
const ordinaryDate = new Date('2026-12-23T23:59:00+08:00');
const holidayDate = new Date('2026-12-24T00:00:00+08:00');
const afterHoliday = new Date('2026-12-26T00:00:00+08:00');
if (captures) await mkdir(captures, { recursive: true });
async function snapshot(page, name) {
  const base64 = await page.evaluate(() => {
    const { renderer, scene, camera } = window.testEngine;
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png').split(',')[1];
  });
  await writeFile(join(captures, name), Buffer.from(base64, 'base64'));
}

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
  const context = await browser.newContext({ viewport: { width: 420, height: 440 }, timezoneId: 'Asia/Shanghai' });
  for (const { outfit, stem, bytes, png } of packs) {
    if (png) await context.route(`https://kyle-z.com/chiikawa-hachiware/outfits/${stem}.png`, (route) =>
      route.fulfill({ body: png, contentType: 'image/png' }));
    await context.route(`**/obs/outfits/${outfit.id}/${outfit.sha256}.glb`, (route) =>
      route.fulfill({ body: bytes, contentType: 'model/gltf-binary' }));
  }
  const errors = [];
  context.on('page', (page) => {
    page.setDefaultTimeout(25000);
    page.on('pageerror', (error) => { errors.push(error.message); console.warn(error.message); });
    page.on('console', (event) => { if (event.type() === 'warning') console.warn(event.text()); });
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  });
  // Simulate only the native bridge. Render the exact Pages download in each actual application entry.
  await context.addInitScript(({ outfits, models, thumbnails }) => {
    const calls = new Map();
    const events = new Map();
    let next = 0;
    const settings = () => ({
      catBreed: 'hachiware', scale: 1, keyboardLayout: '65', keyboardOrientation: 'viewer',
      renderMode: '3d', tailKeyIds: [], hachiwareHolidayOutfits: localStorage.getItem('test-holidays') !== 'false',
      hachiwareOutfit: localStorage.getItem('test-outfit'),
    });
    const remoteCatalog = () => localStorage.getItem('catalog-update')
      ? outfits.map((item) => ({ ...item, version: item.version + 1, sha256: 'f'.repeat(64) }))
      : outfits;
    const installed = () => outfits
      .filter(({ id }) => localStorage.getItem(`outfit-installed:${id}`))
      .map((item) => JSON.parse(localStorage.getItem(`outfit-entry:${item.id}`) ?? 'null') ?? item);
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
          return remoteCatalog();
        }
        if (command === 'get_installed_outfits') return installed();
        if (command === 'install_official_outfit' && remoteCatalog().some(({ id }) => id === args.id)) {
          localStorage.setItem(`outfit-installed:${args.id}`, '1');
          localStorage.setItem(`outfit-entry:${args.id}`, JSON.stringify(remoteCatalog().find(({ id }) => id === args.id)));
          window.sendNative('kuro-outfits', installed());
          return installed();
        }
        if (command === 'update_official_outfits') {
          localStorage.setItem('update-all-ids', JSON.stringify(args.ids));
          for (const id of args.ids) {
            localStorage.setItem(`outfit-entry:${id}`, JSON.stringify(remoteCatalog().find((item) => item.id === id)));
          }
          window.sendNative('kuro-outfits', installed());
          return installed();
        }
        if (command === 'download_all_official_outfits') {
          localStorage.setItem('download-all-called', '1');
          for (const item of remoteCatalog()) {
            localStorage.setItem(`outfit-installed:${item.id}`, '1');
            localStorage.setItem(`outfit-entry:${item.id}`, JSON.stringify(item));
          }
          window.sendNative('kuro-outfits', installed());
          return installed();
        }
        if (command === 'open_official_outfit_gallery') {
          localStorage.setItem('open-gallery-outfit', JSON.stringify(args.outfitId));
          return null;
        }
        if (command === 'get_outfit_thumbnail' && thumbnails[args.id]) {
          return Uint8Array.from(atob(thumbnails[args.id]), (c) => c.charCodeAt(0)).buffer;
        }
        if (command === 'get_outfit_model' && installed().some(({ id, sha256 }) => id === args.id && sha256 === args.digest)) {
          return Uint8Array.from(atob(models[args.id]), (c) => c.charCodeAt(0)).buffer;
        }
        if (command === 'update_settings') {
          if ('hachiwareOutfit' in args.patch) localStorage.setItem('test-outfit', args.patch.hachiwareOutfit);
          if ('hachiwareHolidayOutfits' in args.patch) {
            localStorage.setItem('test-holidays', String(args.patch.hachiwareHolidayOutfits));
          }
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
  }, {
    outfits: packs.map(({ outfit, png }) => ({ ...outfit, thumbnail: Boolean(png) })),
    models: Object.fromEntries(packs.map(({ outfit, bytes }) => [outfit.id, bytes.toString('base64')])),
    thumbnails: Object.fromEntries(packs.map(({ outfit, png }) => [outfit.id, png?.toString('base64')])),
  });
  async function setDate(page, date) {
    await page.clock.setFixedTime(date);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  }
  const menu = await context.newPage();
  await menu.clock.setFixedTime(ordinaryDate);
  await menu.goto(`${base}/menu.html`);
  await menu.getByRole('button', { name: '装扮', exact: true }).click();
  const localTab = menu.getByRole('tab', { name: /本地装扮/ });
  const marketTab = menu.getByRole('tab', { name: '装扮市场', exact: true });
  const downloadAll = menu.locator('#local-outfits-download-all');
  await localTab.waitFor();
  assert.equal(await localTab.getAttribute('aria-selected'), 'true', 'Wardrobe opens on the local tab by default');
  assert.equal(await menu.locator('#local-outfits-count').textContent(), '1');
  await menu.waitForFunction(() => document.querySelector('#hachiware-outfit-list img')?.naturalWidth > 0);
  await menu.locator('#local-outfits-gallery').click();
  assert.equal(await menu.evaluate(() => localStorage.getItem('open-gallery-outfit')), 'null');

  await marketTab.click();
  assert.equal(await marketTab.getAttribute('aria-selected'), 'true');
  assert.equal(await menu.getByRole('button', { name: '全部更新', exact: true }).isDisabled(), true);
  assert.equal(await menu.getByRole('button', { name: '圣诞装扮', exact: true }).count(), 0);
  if (packs.every(({ png }) => png)) {
    await menu.waitForFunction(() => {
      const previews = Array.from(document.querySelectorAll('#official-outfits-list img'));
      return previews.length === 2 && previews.every((img) =>
        img.naturalWidth > 0 && img.src.startsWith('https://kyle-z.com/chiikawa-hachiware/outfits/'));
    });
  }
  await menu.getByRole('button', { name: '实机演示 蜗牛雨衣' }).click();
  assert.equal(await menu.evaluate(() => JSON.parse(localStorage.getItem('open-gallery-outfit'))), outfit.id);
  await menu.getByRole('button', { name: '刷新装扮市场' }).click();
  await menu.getByRole('button', { name: '下载 蜗牛雨衣' }).click();

  await localTab.click();
  await menu.getByRole('button', { name: '蜗牛雨衣', exact: true }).click();
  await menu.locator('#local-outfits-download-all', { hasText: '一键下载全部 (1)' }).waitFor();
  assert.equal(await menu.locator('#local-outfits-count').textContent(), '2');
  await downloadAll.click();
  await menu.getByText('已下载全部官方装扮，点击上方即可穿戴', { exact: true }).waitFor();
  assert.equal(await menu.evaluate(() => localStorage.getItem('download-all-called')), '1');
  await menu.waitForFunction(() => document.querySelector('#local-outfits-count')?.textContent === '3');
  assert.equal(await downloadAll.textContent(), '已全部下载');
  assert.equal(await downloadAll.isDisabled(), true);
  if (packs.every(({ png }) => png)) {
    await menu.waitForFunction(() => {
      const previews = Array.from(document.querySelectorAll('#hachiware-outfit-list img'));
      return previews.length === 3 && previews.every((img) => img.naturalWidth > 0) &&
        previews.slice(1).every((img) => img.src.startsWith('blob:'));
    });
  }

  await menu.evaluate(() => localStorage.setItem('catalog-update', '1'));
  await marketTab.click();
  await menu.getByRole('button', { name: '刷新装扮市场' }).click();
  await menu.getByRole('button', { name: '更新 蜗牛雨衣' }).waitFor();
  await menu.getByRole('button', { name: '更新 圣诞装扮' }).waitFor();
  await menu.locator('#official-outfits-update-all', { hasText: '全部更新 (2)' }).waitFor();
  await localTab.click();
  await menu.locator('#local-outfits-download-all', { hasText: '一键全部更新 (2)' }).waitFor();
  assert.equal(await menu.locator('#hachiware-outfit-list .update-ready:visible').count(), 2);
  await downloadAll.click();
  await menu.getByText('已更新 2 个官方装扮', { exact: true }).waitFor();
  await menu.waitForFunction(() => document.querySelectorAll('#hachiware-outfit-list .update-ready:not([hidden])').length === 0);
  await menu.evaluate(() => {
    localStorage.removeItem('catalog-update');
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('outfit-entry:')) localStorage.removeItem(key);
    }
  });
  await marketTab.click();
  await menu.getByRole('button', { name: '刷新装扮市场' }).click();
  await localTab.click();

  const holidayToggle = menu.getByRole('switch', { name: '节日自动换装' });
  assert.equal(await holidayToggle.getAttribute('aria-checked'), 'true');
  await setDate(menu, holidayDate);
  await menu.getByRole('button', { name: '圣诞装扮', exact: true, pressed: true }).waitFor();
  await holidayToggle.click();
  await menu.getByRole('button', { name: '蜗牛雨衣', exact: true, pressed: true }).waitFor();
  await holidayToggle.click();
  await menu.getByRole('button', { name: '圣诞装扮', exact: true, pressed: true }).waitFor();
  await setDate(menu, afterHoliday);
  await menu.getByRole('button', { name: '蜗牛雨衣', exact: true, pressed: true }).waitFor();
  await menu.waitForFunction((id) => localStorage.getItem('test-outfit') === id, outfit.id);
  if (packs.every(({ png }) => png)) {
    await menu.waitForFunction(() => {
      const preview = document.querySelector('#hachiware-outfit-entry-thumb img');
      return preview?.naturalWidth > 0 && preview.src.startsWith('blob:');
    });
  }
  await menu.evaluate(() => localStorage.setItem('catalog-offline', '1'));
  await menu.reload();
  await menu.getByRole('button', { name: '装扮', exact: true }).click();
  await menu.getByRole('button', { name: '蜗牛雨衣', exact: true, pressed: true }).waitFor();
  await marketTab.click();
  await menu.getByText('目录暂不可用', { exact: false }).waitFor();
  await localTab.click();
  await menu.getByRole('button', { name: '蜗牛雨衣', exact: true, pressed: true }).waitFor();
  await menu.close();

  const assertWorn = async (page) => {
    try {
      await page.waitForFunction(() => {
        const model = window.testModel?.();
        const current = model?.activeOutfit;
        return current?.head?.parent === model?.head && current?.body?.parent === model?.root &&
          current?.seatMorphs.length > 0 && current.sleeveMaterial &&
          model.arms.every(({ mesh }) => mesh.material === current.sleeveMaterial);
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
  const assertChristmas = async (page) => {
    await setDate(page, holidayDate);
    await page.waitForFunction((digest) => {
      const model = window.testModel?.();
      return model?.outfitKey.endsWith(digest) && model.activeOutfit?.head?.parent === model.head &&
        !model.activeOutfit?.body && model.arms.every(({ mesh }) => mesh.material === model.armMaterial);
    }, christmas.sha256);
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
  await desktop.clock.setFixedTime(ordinaryDate);
  await desktop.goto(base);
  await exposeDesktop(desktop, '#pet-canvas-3d');
  await assertWorn(desktop);
  const centerline = await desktop.evaluate(() => {
    const { renderer, scene, camera } = window.testEngine;
    const model = window.testModel();
    const material = model.coat.material;
    const probe = material.clone();
    // Sample the exact center at eye height, even when no pixel is centered on the seam.
    probe.fragmentShader = probe.fragmentShader.replace('paintHachiwareFace(color, facePoint, deskExpression)',
      'paintHachiwareFace(color, vec2(0.0, 1.443), deskExpression)');
    probe.uniforms.uExpression.value = 0;
    probe.uniforms.uFocusTongue.value = 0;
    probe.uniforms.uFace.value.set(1, 0, 0);
    model.coat.material = probe;
    try {
      renderer.render(scene, camera);
      const gl = renderer.getContext();
      const pixel = new Uint8Array(4);
      gl.readPixels(Math.floor(gl.drawingBufferWidth / 2), gl.drawingBufferHeight - 161, 1, 1,
        gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      const white = probe.uniforms.uWhite.value.getHex();
      return { pixel: Array.from(pixel), fur: [white >> 16, (white >> 8) & 255, white & 255, 255] };
    } finally {
      model.coat.material = material;
      probe.dispose();
    }
  });
  assert.deepEqual(centerline.pixel, centerline.fur, 'The face center at eye height should be unmarked fur');
  if (captures) {
    await snapshot(desktop, 'raincoat-standing.png');
    await desktop.evaluate(() => window.testEngine.addOrbitDelta(140, 0));
    await desktop.waitForFunction(() => {
      const { camera, camAnchor } = window.testEngine;
      return Math.atan2(camera.position.x - camAnchor.x, camera.position.z - camAnchor.z) > 2.3;
    });
    await snapshot(desktop, 'raincoat-rear-quarter.png');
    await desktop.evaluate(() => window.testEngine.resetOrbit());
    await desktop.waitForFunction(() => Math.abs(window.testEngine.camera.position.x) < .1);
  }
  await assertChristmas(desktop);
  if (captures) await snapshot(desktop, 'christmas-standing.png');
  await setDate(desktop, afterHoliday);
  await assertWorn(desktop);
  const standingPaws = await desktop.evaluate(() => window.testModel().arms.map(({ mesh }) =>
    Array.from(mesh.geometry.attributes.position.array.slice(-60))));
  await desktop.evaluate(() => {
    for (const vk of [0x41, 0x4b, 0x4c]) window.sendNative('kuro-input', { kind: 'keyDown', vk });
  });
  await desktop.waitForFunction(() => window.testModel().activeOutfit.seatMorphs.every(
    ({ mesh, index }) => mesh.morphTargetInfluences[index] > .8,
  ));
  assert.notDeepEqual(await desktop.evaluate(() => window.testModel().arms.map(({ mesh }) =>
    Array.from(mesh.geometry.attributes.position.array.slice(-60)))), standingPaws);
  if (captures) await snapshot(desktop, 'raincoat-typing.png');
  await desktop.evaluate(() => window.testEngine.setScreenshotPose('selecting'));
  await desktop.waitForFunction(() => window.testModel().screenshotCamera?.root.visible);
  await assertWorn(desktop);
  await desktop.evaluate(() => {
    window.testEngine.setScreenshotPose('cancelled');
    window.sendNative('kuro-edge-peek', 'right');
  });
  await desktop.locator('#edge-peek-canvas').waitFor({ state: 'visible' });
  await assertWorn(desktop);
  for (const [edge, rx, ry] of [['left', .1, .5], ['right', .9, .5], ['top', .5, .1], ['bottom', .5, .9]]) {
    await desktop.evaluate((edge) => window.sendNative('kuro-edge-peek', edge), edge);
    await desktop.locator(`#pet-canvas-3d[data-edge-peek="${edge}"]`).waitFor();
    const peekFrame = await desktop.evaluate(async ({ edge, rx, ry }) => {
      const { placeCatAtEdge } = await import('/src/screenEdgePeek.ts');
      const engine = window.testEngine;
      const { clientWidth: width, clientHeight: height } = document.querySelector('#pet-canvas-3d');
      const [bounds] = engine.desktopHeads();
      const normal = placeCatAtEdge(edge, bounds, width, height, .5);
      const dressed = placeCatAtEdge(edge, bounds, width, height, .5, engine.hachiware.projectHeadwear(engine.camera));
      const expected = normal.sourceNdc(rx, ry);
      const actual = engine.edgePeek.cursorAt(0, rx, ry);
      return {
        anchorDelta: Math.hypot(expected[0] - actual[0], expected[1] - actual[1]),
        pawDelta: Math.max(...normal.paws.flatMap((paw, i) => [Math.abs(paw.x - dressed.paws[i].x), Math.abs(paw.y - dressed.paws[i].y)])),
      };
    }, { edge, rx, ry });
    assert.ok(peekFrame.anchorDelta < .025, `The raincoat uses the bare-head bezel anchor on the ${edge} edge`);
    assert.ok(peekFrame.pawDelta < .001, `The raincoat keeps the bare-head paw placement on the ${edge} edge`);
  }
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
    await assertChristmas(page);
    await setDate(page, afterHoliday);
    await assertWorn(page);
    await page.close();
  }

  const obs = await context.newPage();
  await obs.goto(`${base}/obs.html`);
  await exposeDesktop(obs, '#obs-canvas-3d');
  await obs.waitForFunction(() => typeof window.emitObs === 'function');
  await obs.evaluate((outfits) => window.emitObs('state', { settings: window.testOutfitSettings(), outfits }),
    packs.map(({ outfit }) => outfit));
  await assertWorn(obs);
  await assertChristmas(obs);
  await setDate(obs, afterHoliday);
  await assertWorn(obs);
  await obs.close();
  assert.deepEqual(errors, []);
  console.log('Pages outfits, offline reload, calendar switching, sleeves, seated morph, camera, peek, wand, fishing and OBS passed');
} finally {
  await browser?.close();
  server.kill();
}
