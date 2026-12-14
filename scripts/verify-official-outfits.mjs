import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [assets, captures] = process.argv.slice(2);
assert.ok(assets, 'Pass the built Pages outfits directory as the first argument');
const catalog = JSON.parse(await readFile(join(assets, 'index.json'), 'utf8'));
assert.equal(catalog.schemaVersion, 2);
const ids = ['official-snail-raincoat', 'christmas', 'christmas-snowman', 'christmas-white-santa'];
const packs = await Promise.all(ids.map(async (id) => {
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
const [{ outfit }, { outfit: christmas }, { outfit: snowman }, { outfit: whiteSanta }] = packs;
for (const item of [christmas, snowman, whiteSanta]) assert.deepEqual(item.holidayDates, [[12, 24], [12, 25]]);
const secondDay = new Date('2026-12-25T00:00:00+08:00');
const nextYear = new Date('2027-12-25T00:00:00+08:00');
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
  const fixtureThumbnail = await readFile(join(assets, 'classic.png'));
  await context.route('https://kyle-z.com/chiikawa-hachiware/outfits/community-test-*.png', (route) =>
    route.fulfill({ body: fixtureThumbnail, contentType: 'image/png' }));
  const errors = [];
  context.on('page', (page) => {
    page.setDefaultTimeout(25000);
    page.on('pageerror', (error) => { errors.push(error.message); console.warn(error.message); });
    page.on('console', (event) => { if (event.type() === 'warning') console.warn(event.text()); });
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  });
  // Simulate only the native bridge. Render the exact Pages download in each actual application entry.
  await context.addInitScript(({ outfits, thumbnails }) => {
    const calls = new Map();
    const events = new Map();
    let next = 0;
    const settings = () => ({
      catBreed: 'hachiware', scale: 1, keyboardLayout: '65', keyboardOrientation: 'viewer',
      renderMode: '3d', tailKeyIds: [], hachiwareHolidayOutfits: localStorage.getItem('test-holidays') !== 'false',
      hachiwareOutfit: localStorage.getItem('test-outfit'),
    });
    const samples = Array.from({ length: 298 }, (_, index) => ({
      ...outfits[0], id: `community-test-${index}`, name: `样本 ${index}`, thumbnail: true,
      source: 'community', author: '社区作者', tags: [index === 297 ? '焦点' : '样本'], publishedAt: '2026-12-01',
    }));
    const remoteCatalog = () => {
      // Start with the original two releases for the 300-entry market tests.
      const visible = localStorage.getItem('winter-release') ? outfits : outfits.slice(0, 2);
      const released = localStorage.getItem('catalog-update')
        ? visible.map((item) => ({ ...item, version: item.version + 1, sha256: 'f'.repeat(64) }))
        : visible;
      return [...released, ...samples];
    };
    const installed = () => [
      ...outfits.filter(({ id }) => localStorage.getItem(`outfit-installed:${id}`)),
      ...samples.filter(({ id }) => localStorage.getItem(`outfit-installed:${id}`)),
    ].map((item) => JSON.parse(localStorage.getItem(`outfit-entry:${item.id}`) ?? 'null') ?? item);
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
        if (command === 'get_outfit_market') {
          return { outfits: remoteCatalog(), cached: Boolean(localStorage.getItem('catalog-offline')), fetchedAt: 1 };
        }
        if (command === 'get_installed_outfits') return installed();
        if (command === 'transfer_market_outfits') {
          const failed = [];
          localStorage.setItem('requested-targets', JSON.stringify(args.targets.map(({ id }) => id)));
          for (const target of args.targets) {
            const item = remoteCatalog().find(({ id, sha256, version }) =>
              id === target.id && sha256 === target.sha256 && version === target.version);
            if (!item || (item.id === 'christmas' && localStorage.getItem('fail-christmas'))) {
              failed.push({ id: target.id, error: 'fixture download failure' });
              continue;
            }
            localStorage.setItem(`outfit-installed:${item.id}`, '1');
            localStorage.setItem(`outfit-entry:${item.id}`, JSON.stringify(item));
          }
          window.sendNative('kuro-outfits', installed());
          return { failed };
        }
        if (command === 'open_official_outfit_gallery') {
          localStorage.setItem('open-gallery-outfit', JSON.stringify(args.outfitId));
          return null;
        }
        if (command === 'get_outfit_thumbnail' && thumbnails[args.id]) {
          return Uint8Array.from(atob(thumbnails[args.id]), (c) => c.charCodeAt(0)).buffer;
        }
        if (command === 'get_outfit_model' && installed().some(({ id, sha256 }) => id === args.id && sha256 === args.digest)) {
          const response = await fetch(`/obs/outfits/${args.id}/${args.digest}.glb`);
          return response.arrayBuffer();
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
  const cards = menu.locator('[data-official-outfit]');
  const search = menu.locator('#official-outfits-panel').getByRole('searchbox');
  const batch = menu.locator('#market-batch');
  await localTab.waitFor();
  assert.equal(await localTab.getAttribute('aria-selected'), 'true');
  assert.equal(await menu.locator('#local-outfits-count').textContent(), '1');
  await menu.locator('#local-outfits-gallery').click();
  assert.equal(await menu.evaluate(() => localStorage.getItem('open-gallery-outfit')), 'null');

  const ordinaryModelRequests = [];
  const thumbnailRequests = [];
  menu.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith('.glb')) ordinaryModelRequests.push(url.href);
    if (url.pathname.endsWith('.png') && url.pathname.includes('/outfits/')) thumbnailRequests.push(url.pathname.split('/').at(-1));
  });
  await localTab.focus();
  await menu.keyboard.press('ArrowRight');
  assert.equal(await marketTab.getAttribute('aria-selected'), 'true');
  assert.equal(await marketTab.evaluate((tab) => tab === document.activeElement), true);
  await menu.getByText('1 / 38 页 · 300 套', { exact: true }).waitFor();
  assert.equal(await cards.count(), 8);
  assert.equal(await menu.getByRole('button', { name: '上一页' }).isDisabled(), true);

  const mountedIds = () => cards.evaluateAll((items) => items.map((item) => item.dataset.officialOutfit));
  const firstIds = await mountedIds();
  await cards.first().scrollIntoViewIfNeeded();
  await menu.waitForFunction(() => document.querySelector('#official-outfits-list img')?.naturalWidth > 0);
  const firstThumbnails = new Set(thumbnailRequests);
  assert.ok(firstThumbnails.size > 0 && firstThumbnails.size < 8);
  assert.ok([...firstThumbnails].every((name) => firstIds.includes(name.replace(/-\d+\.png$/, ''))));
  if (captures) await menu.screenshot({ path: join(captures, 'desktop-market-page1.png') });

  const next = menu.getByRole('button', { name: '下一页' });
  await next.focus();
  await menu.keyboard.press('Enter');
  await menu.getByText('2 / 38 页 · 300 套', { exact: true }).waitFor();
  assert.equal(await cards.count(), 8);
  assert.equal(await next.evaluate((control) => control === document.activeElement), true);
  const secondIds = await mountedIds();
  assert.ok(secondIds.every((id) => !firstIds.includes(id)));
  await cards.first().scrollIntoViewIfNeeded();
  await menu.waitForFunction(() => document.querySelector('#official-outfits-list img')?.naturalWidth > 0);
  const secondThumbnails = [...new Set(thumbnailRequests)].filter((name) => !firstThumbnails.has(name));
  assert.ok(secondThumbnails.length > 0 && secondThumbnails.length < 8);
  assert.ok(secondThumbnails.every((name) => secondIds.includes(name.replace(/-\d+\.png$/, ''))));
  if (captures) await menu.screenshot({ path: join(captures, 'desktop-market-page2.png') });

  await menu.getByRole('button', { name: '上一页' }).click();
  assert.deepEqual(await mountedIds(), firstIds);
  console.log(`Desktop 300 outfits: page 1 requested ${firstThumbnails.size} thumbnails, page 2 requested ${secondThumbnails.length} new thumbnails`);
  await search.fill('社区作者');
  await menu.locator('[data-filter=source]').selectOption('community');
  await menu.locator('[data-filter=tag]').selectOption('焦点');
  assert.equal(await cards.count(), 1);
  assert.match(await cards.first().textContent(), /样本 297/);
  assert.deepEqual(ordinaryModelRequests, []);
  await search.fill('');
  await menu.locator('[data-filter=source]').selectOption({ label: '桌宠原作者' });
  await menu.locator('[data-filter=tag]').selectOption('');
  await search.fill('桌宠原作者');
  assert.equal(await cards.count(), 2);
  assert.match(await cards.first().textContent(), /桌宠原作者/);

  await menu.getByRole('button', { name: '试穿 蜗牛雨衣' }).click();
  assert.equal(await menu.evaluate(() => JSON.parse(localStorage.getItem('open-gallery-outfit'))), outfit.id);
  await menu.getByRole('button', { name: '刷新目录' }).click();
  await menu.getByRole('button', { name: '下载 蜗牛雨衣' }).click();
  await menu.getByRole('button', { name: '穿戴 蜗牛雨衣' }).click();
  await localTab.click();
  await menu.getByRole('button', { name: '蜗牛雨衣', exact: true, pressed: true }).waitFor();

  await menu.evaluate(() => localStorage.setItem('fail-christmas', '1'));
  await marketTab.click();
  await menu.getByRole('checkbox', { name: '勾选 圣诞装扮' }).check();
  await batch.click();
  await menu.getByRole('button', { name: /确认下载 1 套.*(KiB|MiB)/ }).click();
  await menu.getByText('fixture download failure', { exact: false }).waitFor();
  await menu.evaluate(() => localStorage.removeItem('fail-christmas'));
  await menu.getByRole('button', { name: /重试失败项/ }).click();
  await menu.getByRole('button', { name: /确认下载 1 套/ }).click();
  await menu.waitForFunction(() => document.querySelector('#local-outfits-count')?.textContent === '3');

  await menu.evaluate(() => {
    localStorage.setItem('catalog-update', '1');
    localStorage.setItem('fail-christmas', '1');
  });
  await menu.getByRole('button', { name: '刷新目录' }).click();
  await menu.getByRole('button', { name: '更新 蜗牛雨衣' }).waitFor();
  await menu.getByRole('button', { name: '勾选筛选结果' }).click();
  await batch.click();
  await menu.getByRole('button', { name: /确认下载 2 套/ }).click();
  await menu.getByText('已完成 1 / 2 套', { exact: false }).waitFor();
  assert.equal(await menu.evaluate((id) => JSON.parse(localStorage.getItem(`outfit-entry:${id}`)).version, christmas.id), christmas.version);
  await menu.evaluate(() => localStorage.removeItem('fail-christmas'));
  await menu.getByRole('button', { name: /重试失败项/ }).click();
  await menu.getByRole('button', { name: /确认下载 1 套/ }).click();
  await menu.getByText('已完成 1 / 1 套').waitFor();
  assert.deepEqual(await menu.evaluate(() => JSON.parse(localStorage.getItem('requested-targets'))), [christmas.id]);
  await menu.evaluate(() => {
    localStorage.removeItem('catalog-update');
    for (const key of Object.keys(localStorage)) if (key.startsWith('outfit-entry:')) localStorage.removeItem(key);
  });
  await menu.evaluate(async () => {
    const { outfits } = await window.__TAURI_INTERNALS__.invoke('get_outfit_market', { refresh: false });
    const targets = outfits.filter(({ id }) => id.startsWith('community-test-')).slice(0, 26)
      .map(({ id, version, sha256 }) => ({ id, version, sha256 }));
    await window.__TAURI_INTERNALS__.invoke('transfer_market_outfits', { targets });
  });
  await menu.waitForFunction(() => document.querySelector('#local-outfits-count')?.textContent === '29');
  await localTab.click();
  const localOptions = menu.locator('#hachiware-outfit-list .outfit-option');
  const localSearch = menu.getByRole('searchbox', { name: '搜索本地装扮' });
  const localPagination = menu.locator('#local-outfits-pagination');
  const localPrev = localPagination.getByRole('button', { name: '上一页' });
  const localNext = localPagination.getByRole('button', { name: '下一页' });
  assert.equal(await localPagination.isVisible(), true);
  await menu.getByText('1 / 4 页 · 29 套', { exact: true }).waitFor();
  assert.equal(await localOptions.count(), 8);
  assert.equal(await localPrev.isDisabled(), true);
  assert.equal(await localNext.isDisabled(), false);
  if (captures) await menu.screenshot({ path: join(captures, 'desktop-local-page1.png') });
  await localNext.click();
  await menu.getByText('2 / 4 页 · 29 套', { exact: true }).waitFor();
  assert.equal(await localOptions.count(), 8);
  assert.equal(await localNext.isDisabled(), false);
  await localNext.click();
  await localNext.click();
  await menu.getByText('4 / 4 页 · 29 套', { exact: true }).waitFor();
  assert.equal(await localOptions.count(), 5);
  assert.equal(await localNext.isDisabled(), true);
  assert.equal(await localPrev.evaluate((control) => control === document.activeElement), true);
  if (captures) await menu.screenshot({ path: join(captures, 'desktop-local-page4.png') });
  await localSearch.fill('样本 25');
  await menu.getByText('1 / 1 页 · 1 套', { exact: true }).waitFor();
  assert.equal(await localOptions.count(), 1);
  await menu.getByRole('button', { name: '样本 25', exact: true }).click();
  await menu.getByRole('button', { name: '样本 25', exact: true, pressed: true }).waitFor();
  await localSearch.fill('社区作者');
  await menu.getByText('1 / 4 页 · 26 套', { exact: true }).waitFor();
  assert.equal(await localOptions.count(), 8);
  await localSearch.fill('没有这套');
  await menu.getByText('没有匹配的装扮', { exact: true }).waitFor();
  assert.equal(await localOptions.count(), 0);
  await localSearch.fill('');
  await menu.getByText('1 / 4 页 · 29 套', { exact: true }).waitFor();
  assert.equal(await menu.locator('#hachiware-outfit-current').textContent(), '样本 25');
  await menu.evaluate((raincoatId) => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('outfit-installed:community-test-') || key.startsWith('outfit-entry:community-test-')) {
        localStorage.removeItem(key);
      }
    }
    localStorage.removeItem('hachiware-outfit-recents');
    localStorage.setItem('test-outfit', raincoatId);
    window.sendNative('kuro-outfits');
  }, outfit.id);
  await menu.waitForFunction(() => document.querySelector('#local-outfits-count')?.textContent === '3');
  assert.equal(await localPagination.isHidden(), true);
  const installSamples = (count) => menu.evaluate(async (total) => {
    const { outfits } = await window.__TAURI_INTERNALS__.invoke('get_outfit_market', { refresh: false });
    const targets = outfits.filter(({ id }) => id.startsWith('community-test-')).slice(0, total)
      .map(({ id, version, sha256 }) => ({ id, version, sha256 }));
    await window.__TAURI_INTERNALS__.invoke('transfer_market_outfits', { targets });
  }, count);
  await installSamples(5);
  await menu.waitForFunction(() => document.querySelector('#local-outfits-count')?.textContent === '8');
  assert.equal(await localPagination.isHidden(), true);
  await installSamples(6);
  await menu.waitForFunction(() => document.querySelector('#local-outfits-count')?.textContent === '9');
  await menu.getByText('1 / 2 页 · 9 套', { exact: true }).waitFor();
  await menu.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('outfit-installed:community-test-') || key.startsWith('outfit-entry:community-test-')) {
        localStorage.removeItem(key);
      }
    }
    window.sendNative('kuro-outfits');
  });
  await menu.waitForFunction(() => document.querySelector('#local-outfits-count')?.textContent === '3');
  await menu.reload();
  await menu.getByRole('button', { name: '装扮', exact: true }).click();

  const holidayToggle = menu.getByRole('switch', { name: '节日自动换装' });
  assert.equal(await holidayToggle.getAttribute('aria-checked'), 'true');
  await setDate(menu, holidayDate);
  await menu.getByRole('button', { name: '圣诞装扮', exact: true, pressed: true }).waitFor();
  await holidayToggle.click();
  await menu.getByRole('button', { name: '蜗牛雨衣', exact: true, pressed: true }).waitFor();
  await holidayToggle.click();
  await menu.getByRole('button', { name: '圣诞装扮', exact: true, pressed: true }).waitFor();
  await menu.evaluate(() => localStorage.setItem('winter-release', '1'));
  await marketTab.click();
  await menu.getByRole('button', { name: '刷新目录' }).click();
  for (const item of [snowman, whiteSanta]) {
    await menu.getByRole('button', { name: `下载 ${item.name}` }).click();
  }
  await localTab.click();
  const selected = (item) => menu.getByRole('button', { name: item.name, exact: true, pressed: true }).waitFor();
  await selected(snowman);
  await setDate(menu, secondDay);
  await selected(whiteSanta);
  await menu.evaluate((id) => {
    localStorage.removeItem(`outfit-installed:${id}`);
    window.sendNative('kuro-outfits');
  }, whiteSanta.id);
  await selected(snowman);
  await menu.evaluate((id) => {
    localStorage.setItem(`outfit-installed:${id}`, '1');
    window.sendNative('kuro-outfits');
  }, whiteSanta.id);
  await selected(whiteSanta);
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
  await menu.getByRole('button', { name: '刷新目录' }).click();
  await menu.getByText('刷新失败，显示缓存', { exact: false }).waitFor();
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
  async function assertPeek(id) {
    const standingHeadWidth = await desktop.evaluate(() => {
      const engine = window.testEngine;
      engine.camera.updateProjectionMatrix();
      const head = window.testModel().projectHead(engine.camera);
      return head[2] - head[0];
    });
    for (const [edge, rx, ry] of [['left', .1, .5], ['right', .9, .5], ['top', .5, .1], ['bottom', .5, .9]]) {
      await desktop.evaluate((edge) => window.sendNative('kuro-edge-peek', edge), edge);
      await desktop.locator(`#pet-canvas-3d[data-edge-peek="${edge}"]`).waitFor();
      const frame = await desktop.evaluate(async ({ edge, rx, ry }) => {
        const { placeCatAtEdge } = await import('/src/screenEdgePeek.ts');
        const { HACHIWARE } = await import('/src/catSkins.ts');
        const engine = window.testEngine;
        const model = engine.hachiware;
        const { clientWidth: width, clientHeight: height } = document.querySelector('#pet-canvas-3d');
        const normal = placeCatAtEdge(edge, engine.desktopHeads()[0], width, height, .5, { hachiware: true });
        const expected = normal.sourceNdc(rx, ry);
        const actual = engine.edgePeek.cursorAt(0, rx, ry);
        const paws = [...document.querySelectorAll('#edge-peek-paws .hachiware-peek:not([hidden]) > span')];
        const sleeve = model.activeOutfit?.sleeveMaterial;
        const color = sleeve ? `#${sleeve.color.getHexString()}` : HACHIWARE.pawColor;
        const offsets = paws.map(({ style }) => edge === 'left' || edge === 'right'
          ? parseFloat(style.top) - height / 2 : parseFloat(style.left) - width / 2);
        const peekMatrix = engine.camera.projectionMatrix.clone();
        engine.camera.updateProjectionMatrix();
        const rawHead = model.projectHead(engine.camera);
        engine.camera.projectionMatrix.copy(peekMatrix);
        return {
          id: model.mountedOutfitKey.split(':')[0],
          headWidth: rawHead[2] - rawHead[0],
          outfitFits: Boolean(model.projectOutfitBounds(engine.camera)),
          anchorDelta: Math.hypot(expected[0] - actual[0], expected[1] - actual[1]),
          grips: paws.length === 2 && offsets[0] < 0 && offsets[1] > 0 && paws.every((paw, i) =>
            getComputedStyle(paw).getPropertyValue('--peek-paw-fill').trim() === color &&
            Math.hypot(parseFloat(paw.style.left) - normal.paws[i].x, parseFloat(paw.style.top) - normal.paws[i].y) < 1),
          hidden: model.arms.every(({ mesh }) => !mesh.visible),
        };
      }, { edge, rx, ry });
      assert.equal(frame.id, id);
      assert.ok(Math.abs(frame.headWidth / standingHeadWidth - 1) < .05,
        `${id} keeps its standing head size on the ${edge} edge`);
      assert.equal(frame.outfitFits, id !== 'classic');
      assert.ok(frame.anchorDelta < .025, `${id} keeps the bare-head cursor anchor on the ${edge} edge`);
      assert.ok(frame.grips && frame.hidden, `${id} has two matching grips straddling the face on the ${edge} edge`);
      if (captures) await desktop.screenshot({ path: join(captures, `${id}-${edge}.png`), omitBackground: true });
    }
    await desktop.evaluate(() => window.sendNative('kuro-edge-peek', null));
    await desktop.locator('#edge-peek-paws').waitFor({ state: 'hidden' });
    await desktop.waitForFunction(() => window.testModel().arms.every(({ mesh }) => mesh.visible));
    console.log(`Verified ${id} on all four edges`);
  }

  async function assertNeckFit(item) {
    const poses = await desktop.evaluate((hasSuit) => {
      const engine = window.testEngine;
      const model = window.testModel();
      const point = model.head.position.clone();
      const probes = [];
      for (const { mesh } of model.activeOutfit.seatMorphs) {
        const position = mesh.geometry.getAttribute('position');
        // The snowman's striped loop spans both shoulders. Its suit and hanging
        // fringe extend down the torso. The other two outfits are all neckwear.
        let collar = !hasSuit;
        for (let i = 0; i < position.count && !collar; i++) collar = position.getX(i) > .8;
        for (let i = 0; i < position.count; i++) {
          if (collar || position.getY(i) < .25) probes.push({ mesh, i, collar });
        }
      }
      function move(nx, ny) {
        window.sendNative('kuro-cursor', { relX: nx, relY: ny, insideWindow: false, overCat: false });
        window.sendNative('kuro-input', { kind: 'mouseMove', x: 0, y: 0, nx, ny });
        for (let i = 0; i < 60; i++) engine.update(1 / 60);
        model.root.updateMatrixWorld(true);
        const head = model.head.matrixWorld.clone().invert();
        const torso = model.root.matrixWorld.clone().invert();
        const points = probes.map(({ mesh, i, collar }) => mesh.getVertexPosition(i, point)
          .applyMatrix4(mesh.matrixWorld).applyMatrix4(collar ? head : torso).clone());
        return { yaw: model.head.rotation.y, points };
      }
      return [true, false].map((hidden) => {
        engine.setKeyboardHidden(hidden);
        const left = move(.04, .05);
        const right = move(.96, .95);
        // Check the whole pattern, including both bow loops, tails and trim.
        let drift = 0;
        for (const [i, vertex] of left.points.entries()) {
          drift = Math.max(drift, vertex.distanceTo(right.points[i]));
        }
        return {
          hidden, turn: Math.abs(left.yaw - right.yaw), seated: model.palette.uSeated.value,
          drift, vertices: probes.length,
        };
      });
    }, item === snowman);
    for (const { hidden, turn, seated, drift, vertices } of poses) {
      const pose = hidden ? 'standing' : 'seated';
      assert.ok(turn > .1 && (hidden ? seated < .01 : seated > .99), `${item.id} turns while ${pose}`);
      assert.ok(vertices > 0 && drift < .001, `${item.id} ${pose} pattern or hem drifted by ${drift}`);
      console.log(`${item.id} ${pose} checked ${vertices} vertices, max drift ${drift}`);
    }
  }

  const assertChristmas = async (page) => {
    for (const [date, item] of [[holidayDate, snowman], [secondDay, whiteSanta], [nextYear, christmas]]) {
      await setDate(page, date);
      await page.waitForFunction(({ key, boots }) => {
        const model = window.testModel?.();
        const active = model?.activeOutfit;
        return model?.mountedOutfitKey === key && active?.head?.parent === model.head &&
          active.body?.parent === model.root && active.seatMorphs.length > 0 &&
          Boolean(active.bootMaterial) === boots && Boolean(active.sleeveMaterial) === boots &&
          model.arms.every(({ mesh }) => mesh.material === (active.sleeveMaterial ?? model.limbMaterial)) &&
          model.feet.every((foot) => foot.material === (active.bootMaterial ?? model.limbMaterial));
      }, { key: `${item.id}:${item.sha256}`, boots: item === snowman });
      if (page === desktop) {
        await assertNeckFit(item);
        await assertPeek(item.id);
      }
    }
    console.log(`Verified three Christmas outfits in ${new URL(page.url()).pathname}`);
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
  await desktop.evaluate(() => window.testEngine.setScreenshotPose('cancelled'));
  await assertPeek(outfit.id);
  await desktop.evaluate((ids) => {
    for (const id of ids) localStorage.removeItem(`outfit-installed:${id}`);
    window.sendNative('kuro-outfits');
  }, ids);
  await setDate(desktop, holidayDate);
  await desktop.waitForFunction(() => window.testModel().mountedOutfitKey === 'classic');
  await assertPeek('classic');
  await desktop.evaluate((ids) => {
    for (const id of ids) localStorage.setItem(`outfit-installed:${id}`, '1');
  }, ids);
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
  console.log('Three Christmas outfits, install/removal, 300 market entries, keyboard and filters, batch partial failure and retry, Pages outfits, offline reload, calendar switching, sleeves, seated morph, camera, peek, wand, fishing and OBS passed');
} finally {
  await browser?.close();
  server.kill();
}
