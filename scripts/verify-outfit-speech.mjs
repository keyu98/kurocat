// E2E check for DEV-216 outfit speech packs using real published Pages artifacts and GLB.
// Usage: node scripts/verify-outfit-speech.mjs <chiikawa-hachiware-repo> [outDir]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const chiikawaRoot = process.argv[2] && resolve(process.argv[2]);
if (!chiikawaRoot) throw new Error('用法：node scripts/verify-outfit-speech.mjs <chiikawa-hachiware仓库路径> [截图输出目录]');
const outDir = process.argv[3] || 'speech-shots/outfit-speech';
await mkdir(outDir, { recursive: true });

const tmp = await mkdtemp(join(tmpdir(), 'kurocat-outfit-speech-'));
execFileSync(process.execPath, ['scripts/publish-market.mjs', join(tmp, 'outfits'), join(tmp, 'targets.json')], {
  cwd: chiikawaRoot, stdio: 'pipe',
});

const market = JSON.parse(await readFile(join(tmp, 'outfits', 'index.json'), 'utf8'));
const guangdong = market.outfits.find((item) => item.id === 'guangdong');
assert.ok(guangdong, 'guangdong outfit exists in market catalog');
assert.equal(guangdong.speech, undefined, 'speech metadata is not embedded in main outfit catalog');

const speechDir = join(tmp, 'outfits', 'speech');
const speechIndexBytes = await readFile(join(speechDir, 'index.json'));
const speechIndex = JSON.parse(speechIndexBytes.toString('utf8'));
const guangdongSpec = speechIndex.packs.guangdong;
assert.ok(guangdongSpec, 'independent speech manifest lists guangdong');
const speechFile = `guangdong-${guangdongSpec.version}.json`;
const speechBytes = await readFile(join(speechDir, speechFile));
const modelBytes = await readFile(join(chiikawaRoot, 'public/outfits', `guangdong-${guangdong.version}.glb`));
const thumbnailFiles = new Map();
for (const item of market.outfits) {
  if (!item.thumbnail) continue;
  try {
    thumbnailFiles.set(`${item.id}-${item.version}.png`, await readFile(join(chiikawaRoot, 'public/outfits', `${item.id}-${item.version}.png`)));
  } catch { /* thumbnail optional */ }
}

const snailOutfit = market.outfits.find((item) => item.id === 'official-snail-raincoat');
const pajamasOutfit = market.outfits.find((item) => item.id === 'pajamas');
assert.ok(snailOutfit && pajamasOutfit, 'fallback test uses real official outfits');
const installedFixtures = [guangdong, snailOutfit, pajamasOutfit];

const port = 1466;
const server = spawn(process.execPath, [
  'node_modules/vite/bin/vite.js', '--mode', 'duo', '--host', '127.0.0.1', '--port', String(port), '--strictPort',
], { stdio: ['ignore', 'pipe', 'inherit'] });

let browser;
let base = `http://127.0.0.1:${port}`;
try {
  await new Promise((resolveReady, reject) => {
    server.stdout.on('data', (data) => {
      const text = String(data);
      const match = /Local:\s+(http:\/\/\S+)/.exec(text);
      if (match) {
        base = match[1].replace(/\/$/, '');
        resolveReady();
      } else if (text.includes('Local:')) resolveReady();
    });
    server.on('error', reject);
    server.on('exit', (code) => reject(new Error(`Vite exited (${code})`)));
    setTimeout(() => reject(new Error('Vite startup timed out')), 15000).unref();
  });

  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const context = await browser.newContext({ viewport: { width: 420, height: 440 }, deviceScaleFactor: 2, timezoneId: 'Asia/Shanghai' });
  const speechRequests = [];
  const corsHeaders = { 'access-control-allow-origin': '*' };
  await context.route('https://kyle-z.com/chiikawa-hachiware/outfits/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/chiikawa-hachiware/outfits/', '');
    if (path === 'speech/index.json') {
      return route.fulfill({ body: speechIndexBytes, contentType: 'application/json', headers: corsHeaders });
    }
    if (path === `speech/${speechFile}`) {
      speechRequests.push(path);
      return route.fulfill({ body: speechBytes, contentType: 'application/json', headers: corsHeaders });
    }
    if (path === `guangdong-${guangdong.version}.glb`) {
      return route.fulfill({ body: modelBytes, contentType: 'model/gltf-binary', headers: corsHeaders });
    }
    const localPng = thumbnailFiles.get(path);
    if (localPng) {
      return route.fulfill({ body: localPng, contentType: 'image/png', headers: corsHeaders });
    }
    return route.fulfill({ status: 404, body: 'not found', headers: corsHeaders });
  });

  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  const errors = [];
  const watchErrors = (target) => {
    target.on('pageerror', (error) => errors.push(error.message));
    target.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  };
  watchErrors(page);

  const tauriMockInit = ({ outfits, catalogOutfits, glbUrl, assetsBase, speechJson, brokenJson }) => {
    let next = 0;
    const callbacks = new Map();
    const listeners = new Map();
    let settings = {
      catBreed: 'hachiware', scale: 1, clickThroughLocked: false, alwaysOnTop: true,
      showKeyBubbles: true, showSpeechBubbles: true, soundEnabled: false,
      renderMode: '3d', keyboardLayout: '65', keyboardOrientation: 'viewer', tailKeyIds: [],
      hachiwareOutfit: 'guangdong', hachiwareHolidayOutfits: false,
    };
    let installed = outfits.map((item) => ({ ...item }));
    if (new URLSearchParams(location.search).has('marketOutdated')) {
      installed = installed.filter((item) => item.id === 'guangdong')
        .map((item) => ({ ...item, version: Math.max(1, item.version - 1) }));
    }
    const windowLabel = location.pathname === '/menu.html' ? 'menu' : 'main';
    window.isTauri = true;
    window.speechInvokeCalls = [];
    window.transferCalls = [];
    window.getTestSettings = () => settings;
    window.sendNative = (event, payload) => {
      for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ payload });
    };
    window.updateTestSettings = (patch) => {
      settings = { ...settings, ...patch };
      window.sendNative('kuro-settings', settings);
    };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: windowLabel }, currentWebview: { label: windowLabel } },
      transformCallback(fn) { callbacks.set(++next, fn); return next; },
      unregisterCallback(id) { callbacks.delete(id); },
      async invoke(cmd, args) {
        if (cmd === 'get_settings') return settings;
        if (cmd === 'get_cats') return [];
        if (cmd === 'get_installed_outfits') return installed;
        if (cmd === 'get_outfit_market') return { outfits: catalogOutfits, cached: false, fetchedAt: Math.floor(Date.now() / 1000) };
        if (cmd === 'get_outfit_model') {
          if (!installed.some((item) => item.id === args.id && item.sha256 === args.digest)) throw new Error('未安装');
          return fetch(glbUrl).then((response) => response.arrayBuffer());
        }
        if (cmd === 'get_outfit_speech') {
          window.speechInvokeCalls.push(args.id);
          if (args.id === 'guangdong') {
            const bytes = new TextEncoder().encode(speechJson);
            return bytes.buffer;
          }
          if (args.id === 'pajamas') {
            const bytes = new TextEncoder().encode(brokenJson);
            return bytes.buffer;
          }
          throw new Error('该装扮没有专属台词包');
        }
        if (cmd === 'get_outfit_thumbnail') {
          const found = [...catalogOutfits, ...installed].find((item) => item.id === args.id);
          return fetch(`${assetsBase}/${encodeURIComponent(args.id)}-${found?.version ?? 1}.png`).then((r) => r.arrayBuffer());
        }
        if (cmd === 'transfer_market_outfits') {
          window.transferCalls.push(args.targets);
          const targets = args.targets.map((target) => catalogOutfits.find((item) =>
            item.id === target.id && item.version === target.version && item.sha256 === target.sha256));
          const failed = [];
          const bytes = targets.reduce((sum, item) => sum + (item?.bytes ?? 0), 0);
          window.sendNative('kuro-outfit-transfer-progress', {
            stage: 'downloading', total: args.targets.length, completed: 0,
            currentId: targets[0]?.id ?? null, currentName: targets[0]?.name ?? null,
            downloadedBytes: Math.floor(bytes * 0.5), totalBytes: bytes,
            currentDownloadedBytes: targets[0] ? Math.floor(targets[0].bytes * 0.5) : 0,
            currentTotalBytes: targets[0]?.bytes ?? 0,
          });
          if (window.manualOutfitTransfer) {
            await new Promise((resolve) => { window.finishOutfitTransfer = resolve; });
          }
          for (const entry of targets) {
            if (!entry) { failed.push({ id: 'unknown', error: '目录版本不匹配' }); continue; }
            installed = [...installed.filter((item) => item.id !== entry.id), entry];
          }
          window.sendNative('kuro-outfits', installed);
          window.sendNative('kuro-outfit-transfer-progress', {
            stage: 'finished', total: args.targets.length, completed: args.targets.length,
            currentId: null, currentName: null,
            downloadedBytes: bytes, totalBytes: bytes,
            currentDownloadedBytes: targets[0]?.bytes ?? 0, currentTotalBytes: targets[0]?.bytes ?? 0,
          });
          return { failed };
        }
        if (cmd === 'update_settings') { window.updateTestSettings(args.patch); return settings; }
        if (cmd === 'get_app_version') return '5.4.4';
        if (cmd === 'check_for_update' || cmd === 'get_cached_update_info') return { hasUpdate: false };
        if (cmd === 'get_screenshot_shortcut') return null;
        if (cmd === 'is_win7_ulw_mode' || cmd === 'is_fishing_active') return false;
        if (cmd === 'attach_fishing') return { settings, journal: { fish: [], history: [] }, insets: [0, 0, 0, 0] };
        if (cmd === 'fishing_pulse') return { keystrokes: 0, nearBasket: false };
        if (cmd === 'open_context_menu') throw new Error('Use inline menu');
        if (cmd === 'plugin:event|listen') {
          listeners.set(args.event, [...(listeners.get(args.event) ?? []), args.handler]);
          return args.handler;
        }
        return null;
      },
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener(event, id) {
        listeners.set(event, (listeners.get(event) ?? []).filter((listener) => listener !== id));
        callbacks.delete(id);
      },
    };
  };
  const mockArgs = {
    outfits: installedFixtures,
    catalogOutfits: market.outfits,
    glbUrl: `https://kyle-z.com/chiikawa-hachiware/outfits/guangdong-${guangdong.version}.glb`,
    assetsBase: 'https://kyle-z.com/chiikawa-hachiware/outfits',
    speechJson: speechBytes.toString('utf8'),
    brokenJson: '{"schemaVersion":99,"scenes":[]}',
  };
  await page.addInitScript(tauriMockInit, mockArgs);

  await page.goto(`${base}/?appearance=hachiware`);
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
  await page.waitForFunction((sha) => window.g?.hachiware?.['mountedOutfitKey'] === `guangdong:${sha}`, guangdong.sha256);
  await page.waitForFunction(() => window.speechInvokeCalls.includes('guangdong'));
  await page.waitForTimeout(150);

  const settle = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const bubbleText = () => page.evaluate(() => {
    const el = document.querySelector('.speech-bubble');
    return el && !el.classList.contains('speech-bubble--hidden') ? el.textContent : null;
  });
  const waitBubbleHidden = () => page.waitForFunction(() => {
    const el = document.querySelector('.speech-bubble');
    return !el || el.classList.contains('speech-bubble--hidden');
  }, null, { timeout: 15000 });

  await page.evaluate(() => {
    g.triggerSpeechScene('fishCatch', { fish: '小鲫鱼', rarity: '常见' });
    advance(0.2);
  });
  await settle();
  const customFish = await bubbleText();
  assert.match(customFish ?? '', /^(小试身手！小鲫鱼到手！|拳影一出，小鲫鱼跑不掉！|好耶！钓到小鲫鱼，这招练成了！)$/);
  await page.screenshot({ path: join(outDir, 'guangdong-speech-fish.png'), omitBackground: true });
  await waitBubbleHidden();

  // Holiday pack lines override built-ins and substitute {holiday}.
  await page.evaluate(() => {
    g.triggerSpeechScene('holiday', { holiday: '冬至' });
    advance(0.1);
  });
  await settle();
  assert.match((await bubbleText()) ?? '', /^(冬至到啦！给你露两手助助兴！|冬至快乐！今天也得闲饮茶、好好庆祝！|大事件！冬至！木人桩也要过节！)$/);
  await waitBubbleHidden();

  // JSON condition { rarity: '稀有' } gates fishCatchRare.
  await page.evaluate(() => {
    g.triggerSpeechScene('fishCatchRare', { fish: '小鲫鱼', rarity: '常见' });
    advance(0.1);
  });
  await settle();
  assert.equal(await bubbleText(), null, 'rarity condition blocks non-rare fish on custom scene');
  await page.evaluate(() => {
    g.triggerSpeechScene('fishCatchRare', { fish: '蓝纹鳅', rarity: '稀有' });
    advance(0.1);
  });
  await settle();
  assert.match((await bubbleText()) ?? '', /^(大事件！稀有蓝纹鳅！一定不能放弃！！|连木人桩都拦不住的蓝纹鳅，被我拿下啦！)$/);
  await waitBubbleHidden();

  // pat: real cursor-over-head rub starts petting (petting false -> true).
  await page.evaluate(() => {
    sendNative('kuro-input', { kind: 'keyDown', vk: 65, scan: 30, repeat: true });
    advance(0.2);
    const head = g.hachiware.head.localToWorld(g.tmpV1.clone().set(0, .28, 0)).project(g.camera);
    const cx = (1 + head.x) / 2;
    const cy = (1 - head.y) / 2;
    sendNative('kuro-cursor', { relX: cx - .03, relY: cy, insideWindow: true, overCat: true });
    sendNative('kuro-cursor', { relX: cx + .03, relY: cy, insideWindow: true, overCat: true });
    advance(0.05);
  });
  await settle();
  assert.match((await bubbleText()) ?? '', /^(嘿嘿，摸头归摸头，桩步不能乱～|哇，好舒服…再拍两下也没关系！|手法不错嘛！换我教你两招？)$/);
  await waitBubbleHidden();
  await page.evaluate(() => advance(0.6));

  // sleep (natural idle timeout) then wake (input wakes asleep Hachiware).
  await page.evaluate(() => {
    sendNative('kuro-input', { kind: 'keyDown', vk: 65, scan: 30, repeat: true });
    g.lastInput = -100;
    advance(29);
  });
  await settle();
  assert.match((await bubbleText()) ?? '', /^(练完功了…收桩睡觉…|好困啊…明天再练…|木人桩替我守夜…晚安…)$/);
  await waitBubbleHidden();
  await page.evaluate(() => {
    sendNative('kuro-input', { kind: 'keyDown', vk: 65, scan: 30, repeat: true });
    advance(0.1);
  });
  await settle();
  assert.match((await bubbleText()) ?? '', /^(我醒啦！刚才梦见在打木人桩…|伸个懒腰——筋骨活动开，开练！|早呀！一觉醒来精神百倍！)$/);
  await waitBubbleHidden();
  await page.evaluate(() => advance(1.5));

  // photo: native screenshot event saved.
  await page.evaluate(() => {
    sendNative('kuro-input', { kind: 'keyDown', vk: 65, scan: 30, repeat: true });
    sendNative('kuro-screenshot', { phase: 'selecting' });
    advance(0.3);
    sendNative('kuro-screenshot', { phase: 'saved', path: 'Pictures/KuroCat/guangdong.png', copied: true });
    advance(0.1);
  });
  await settle();
  assert.match((await bubbleText()) ?? '', /^(咔嚓！把我最神气的姿势拍下来！|拍照要站稳，看镜头——耶！|这张留念好，回头拿给吉伊看！)$/);
  await waitBubbleHidden();
  await page.evaluate(() => {
    sendNative('kuro-screenshot', { phase: 'cancelled' });
    advance(0.6);
  });

  // outfitAction: real outfit cycle leaving rest step for action steps (not manual triggerSpeechScene).
  let actionLine = null;
  for (let i = 0; i < 40 && !actionLine; i += 1) {
    await page.evaluate(() => advance(0.5));
    await settle();
    const text = await bubbleText();
    if (text && /^(看招！灵春拳影——正中木人桩！|桩来！今日让你见识下我的真功夫！|看准了，这套连打很帅的！)$/.test(text)) {
      actionLine = text;
    }
  }
  assert.ok(actionLine, 'outfitAction bubble appears when Guangdong action sequence starts');
  await page.evaluate(() => advance(0.75));
  await settle();
  await page.screenshot({ path: join(outDir, 'guangdong-speech-action.png'), omitBackground: true });
  await waitBubbleHidden();

  // cross: real rapid typing bursts accumulate annoy >= 0.62 and flip isCross false -> true.
  await page.evaluate(() => {
    sendNative('kuro-input', { kind: 'keyDown', vk: 65, scan: 30, repeat: true });
    for (let burst = 0; burst < 2; burst += 1) {
      for (let k = 0; k < 5; k += 1) {
        const vk = 65 + ((burst * 5 + k) % 20);
        g.onKeyDown(vk, false);
        g.onKeyUp(vk);
      }
      advance(0.22);
    }
    advance(0.1);
  });
  await settle();
  assert.equal(await page.evaluate(() => g.isCross), true, 'rapid bursts put engine into cross state');
  assert.match((await bubbleText()) ?? '', /^(喂喂！手速太快，木人桩都要跟不上了！|莫急莫急！稳住节奏才好出拳！|键盘都要冒火啦！让我喘口气！)$/);
  await waitBubbleHidden();

  // Uninstalled speech fallback (outfit without a pack) -> built-in lines.
  await page.evaluate(() => updateTestSettings({ hachiwareOutfit: 'official-snail-raincoat' }));
  await page.waitForFunction(() => window.speechInvokeCalls.includes('official-snail-raincoat'));
  await page.waitForTimeout(150);
  await page.evaluate(() => { g.triggerSpeechScene('idle'); advance(0.1); });
  await settle();
  assert.match((await bubbleText()) ?? '', /呼…|今天也要加油|真是不容易呢|加油加油/);
  await waitBubbleHidden();

  // Corrupted / unsupported-schema pack -> safe fallback, no uncaught errors.
  await page.evaluate(() => updateTestSettings({ hachiwareOutfit: 'pajamas' }));
  await page.waitForFunction(() => window.speechInvokeCalls.includes('pajamas'));
  await page.waitForTimeout(150);
  await page.evaluate(() => { g.triggerSpeechScene('idle'); advance(0.1); });
  await settle();
  assert.match((await bubbleText()) ?? '', /呼…|今天也要加油|真是不容易呢|加油加油/);
  await waitBubbleHidden();

  // Switch back to guangdong restores custom lines; switching to classic restores built-ins and does not fetch.
  await page.evaluate(() => updateTestSettings({ hachiwareOutfit: 'guangdong' }));
  await page.waitForTimeout(200);
  await page.evaluate(() => { g.triggerSpeechScene('idle'); advance(0.1); });
  await settle();
  assert.match((await bubbleText()) ?? '', /木人桩旁歇一口气|桩步站稳|好好练功|得闲饮杯茶/);
  await waitBubbleHidden();

  const beforeClassic = await page.evaluate(() => window.speechInvokeCalls.length);
  await page.evaluate(() => updateTestSettings({ hachiwareOutfit: 'classic' }));
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.speechInvokeCalls.length), beforeClassic, 'classic never fetches a speech pack');
  await page.evaluate(() => { g.triggerSpeechScene('idle'); advance(0.1); });
  await settle();
  assert.match((await bubbleText()) ?? '', /呼…|今天也要加油|真是不容易呢|加油加油/);
  await waitBubbleHidden();

  await page.evaluate(() => { g.triggerSpeechScene('pat'); advance(0.1); });
  await settle();
  assert.equal(await bubbleText(), null, 'pack-only interaction scenes do not add lines to classic speech');

  // Non-hachiware cat never speaks even while guangdong remains the selected outfit.
  await page.evaluate(() => updateTestSettings({ hachiwareOutfit: 'guangdong', catBreed: 'tudou' }));
  await page.waitForTimeout(250);
  await page.evaluate(() => { g.triggerSpeechScene('fishCatch', { fish: '小鲫鱼', rarity: '常见' }); advance(0.1); });
  await settle();
  assert.equal(await bubbleText(), null, 'non-Hachiware appearance stays silent');

  // Non-Tauri web reader fetches the independent manifest + versioned JSON and verifies SHA-256.
  const blank = await context.newPage();
  watchErrors(blank);
  await blank.route(`${base}/__blank-speech`, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' }));
  await blank.goto(`${base}/__blank-speech`);
  const webSpeech = await blank.evaluate(async (baseUri) => {
    const { readOutfitSpeech } = await import(`${baseUri}/src/officialHachiwareOutfits.ts`);
    const text = await readOutfitSpeech('guangdong');
    let missingRejected = false;
    await readOutfitSpeech('missing-outfit').catch(() => { missingRejected = true; });
    return { text, missingRejected };
  }, base);
  assert.equal(webSpeech.text, speechBytes.toString('utf8'));
  assert.equal(webSpeech.missingRejected, true);
  assert.ok(speechRequests.length >= 1, 'web reader fetched versioned speech JSON from speech/ path');

  // Master speech toggle in the main settings menu silences and restores custom lines.
  await page.evaluate(() => updateTestSettings({ catBreed: 'hachiware', hachiwareOutfit: 'guangdong', showSpeechBubbles: true }));
  await page.waitForTimeout(250);
  await page.mouse.click(210, 220, { button: 'right' });
  await page.locator('#context-menu:not(.hidden)').waitFor();
  const mainSpeechSwitch = page.locator('#btn-toggle-speech');
  await mainSpeechSwitch.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.getElementById('btn-toggle-speech').getAttribute('aria-checked') === 'true');
  assert.equal(await mainSpeechSwitch.locator('.speech-pill').textContent(), '开启');
  await mainSpeechSwitch.click();
  await page.waitForFunction(() => document.getElementById('btn-toggle-speech').getAttribute('aria-checked') === 'false');
  assert.equal(await mainSpeechSwitch.locator('.speech-pill').textContent(), '关闭');
  assert.equal(await page.evaluate(() => window.getTestSettings().showSpeechBubbles), false);
  await page.evaluate(() => { g.triggerSpeechScene('fishCatch', { fish: '测试鱼', rarity: '常见' }); advance(0.1); });
  await settle();
  assert.equal(await bubbleText(), null, 'settings speech switch off silences outfit custom lines');
  await mainSpeechSwitch.click();
  await page.waitForFunction(() => document.getElementById('btn-toggle-speech').getAttribute('aria-checked') === 'true');
  await page.evaluate(() => { g.triggerSpeechScene('fishCatch', { fish: '测试鱼', rarity: '常见' }); advance(0.1); });
  await settle();
  assert.match((await bubbleText()) ?? '', /小试身手！测试鱼到手！|拳影一出，测试鱼跑不掉！|好耶！钓到测试鱼，这招练成了！/);
  await waitBubbleHidden();
  await page.evaluate(() => document.getElementById('context-menu').classList.add('hidden'));

  // Standalone settings window (menu.html): settings switch and outfit-panel switch stay in sync.
  const menuPage = await context.newPage();
  watchErrors(menuPage);
  await menuPage.setViewportSize({ width: 360, height: 1200 });
  await menuPage.addInitScript(tauriMockInit, mockArgs);
  await menuPage.goto(`${base}/menu.html`);
  await menuPage.locator('#context-menu').waitFor({ state: 'visible' });
  await menuPage.waitForFunction(() => document.documentElement.classList.contains('hachiware-menu-theme'));
  const menuSpeechSwitch = menuPage.locator('#btn-toggle-speech');
  assert.equal(await menuSpeechSwitch.getAttribute('role'), 'switch');
  assert.equal(await menuSpeechSwitch.getAttribute('aria-checked'), 'true');
  await menuPage.setViewportSize({ width: 340, height: 780 });
  await menuPage.locator('#context-menu').screenshot({ path: join(outDir, 'settings-speech-on.png') });
  await menuSpeechSwitch.click();
  await menuPage.waitForFunction(() => document.getElementById('btn-toggle-speech').getAttribute('aria-checked') === 'false');
  assert.equal(await menuSpeechSwitch.locator('.speech-pill').textContent(), '关闭');
  await menuPage.locator('#context-menu').screenshot({ path: join(outDir, 'settings-speech-off.png') });

  await menuPage.locator('#hachiware-outfit-open').click();
  await menuPage.locator('#hachiware-outfit-panel').waitFor({ state: 'visible' });
  const outfitSpeechSwitch = menuPage.locator('#hachiware-speech-toggle');
  assert.equal(await outfitSpeechSwitch.getAttribute('aria-checked'), 'false', 'outfit panel reflects settings speech switch off');
  await outfitSpeechSwitch.click();
  await menuPage.waitForFunction(() => document.getElementById('hachiware-speech-toggle').getAttribute('aria-checked') === 'true');
  assert.equal(await menuSpeechSwitch.getAttribute('aria-checked'), 'true', 'settings row updates after outfit-panel toggle');
  await menuPage.waitForFunction(() => document.querySelector('#hachiware-outfit-list img')?.naturalWidth > 0);
  await menuPage.setViewportSize({ width: 340, height: 560 });
  await menuPage.locator('#context-menu').screenshot({ path: join(outDir, 'outfit-panel-speech-toggle.png') });
  await menuPage.close();

  // Outfit market download page with real official catalog, thumbnails and update/download buttons.
  const marketPage = await context.newPage();
  watchErrors(marketPage);
  await marketPage.setViewportSize({ width: 380, height: 1250 });
  await marketPage.addInitScript(tauriMockInit, mockArgs);
  await marketPage.goto(`${base}/menu.html?marketOutdated=1`);
  await marketPage.locator('#context-menu').waitFor({ state: 'visible' });
  await marketPage.locator('#hachiware-outfit-open').click();
  await marketPage.locator('#official-outfits-tab').click();
  await marketPage.waitForFunction(() => document.querySelectorAll('#official-outfits-list .outfit-market-card').length === 8);
  const guangdongCard = marketPage.locator('[data-official-outfit="guangdong"]');
  await guangdongCard.locator('img').evaluate((img) => {
    if (!img.complete || !img.naturalWidth) return new Promise((resolve, reject) => {
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', reject, { once: true });
    });
    return Promise.resolve();
  });
  const guangdongAction = guangdongCard.locator('[data-market-action="primary"]');
  assert.equal((await guangdongAction.textContent()).trim(), '更新', 'older installed version shows Update on Guangdong market card');
  assert.ok((await marketPage.locator('[data-market-action="primary"]').allTextContents()).some((text) => text.trim() === '下载'));
  await marketPage.locator('#context-menu').screenshot({ path: join(outDir, 'outfit-market-download.png') });

  await marketPage.evaluate(() => { window.manualOutfitTransfer = true; });
  await guangdongAction.click();
  await marketPage.waitForFunction(() => window.transferCalls.length === 1);
  await marketPage.locator('#outfit-transfer-progress').waitFor({ state: 'visible' });
  await marketPage.waitForFunction(() => document.querySelector('#outfit-transfer-progress-label')?.textContent?.includes('50%'));
  assert.match(await guangdongAction.textContent(), /下载中 50%/);
  assert.deepEqual(await marketPage.evaluate(() => window.transferCalls[0]), [
    { id: guangdong.id, version: guangdong.version, sha256: guangdong.sha256 },
  ]);
  await marketPage.locator('#context-menu').screenshot({ path: join(outDir, 'outfit-market-downloading.png') });
  await marketPage.evaluate(() => window.finishOutfitTransfer());
  await marketPage.waitForFunction(() =>
    document.querySelector('[data-official-outfit="guangdong"] [data-market-action="primary"]')?.textContent?.trim() === '穿戴中');
  assert.match(await marketPage.locator('#outfit-panel-status').textContent(), /已完成 1 \/ 1 套/);
  await marketPage.close();

  assert.deepEqual(errors, [], `page errors: ${errors.join(' | ')}`);
  console.log(`Outfit speech E2E passed; screenshots saved in ${outDir} (bubble: ${customFish})`);
} finally {
  await browser?.close();
  server.kill();
  await rm(tmp, { recursive: true, force: true });
}
