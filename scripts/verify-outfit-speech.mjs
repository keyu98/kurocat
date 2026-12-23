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
let thumbnailBytes = null;
try {
  thumbnailBytes = await readFile(join(chiikawaRoot, 'public/outfits', `guangdong-${guangdong.version}.png`));
} catch { /* optional thumbnail */ }

const installedFixtures = [
  guangdong,
  { ...guangdong, id: 'no-speech-test', name: '无台词测试装', thumbnail: false },
  { ...guangdong, id: 'broken-speech-test', name: '损坏台词测试装', thumbnail: false },
];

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
    if (thumbnailBytes && path === `guangdong-${guangdong.version}.png`) {
      return route.fulfill({ body: thumbnailBytes, contentType: 'image/png', headers: corsHeaders });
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

  await page.addInitScript(({ outfits, glbUrl, speechJson, brokenJson }) => {
    let next = 0;
    const callbacks = new Map();
    const listeners = new Map();
    let settings = {
      catBreed: 'hachiware', scale: 1, clickThroughLocked: false, alwaysOnTop: true,
      showKeyBubbles: true, showSpeechBubbles: true, soundEnabled: false,
      renderMode: '3d', keyboardLayout: '65', keyboardOrientation: 'viewer', tailKeyIds: [],
      hachiwareOutfit: 'guangdong', hachiwareHolidayOutfits: false,
    };
    window.isTauri = true;
    window.speechInvokeCalls = [];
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
        if (cmd === 'get_installed_outfits') return outfits;
        if (cmd === 'get_outfit_market') return { outfits, cached: false, fetchedAt: Math.floor(Date.now() / 1000) };
        if (cmd === 'get_outfit_model') {
          if (!outfits.some((item) => item.id === args.id && item.sha256 === args.digest)) throw new Error('未安装');
          return fetch(glbUrl).then((response) => response.arrayBuffer());
        }
        if (cmd === 'get_outfit_speech') {
          window.speechInvokeCalls.push(args.id);
          if (args.id === 'guangdong') {
            const bytes = new TextEncoder().encode(speechJson);
            return bytes.buffer;
          }
          if (args.id === 'broken-speech-test') {
            const bytes = new TextEncoder().encode(brokenJson);
            return bytes.buffer;
          }
          throw new Error('该装扮没有专属台词包');
        }
        if (cmd === 'get_outfit_thumbnail') return fetch(glbUrl.replace('.glb', '.png')).then((r) => r.arrayBuffer());
        if (cmd === 'update_settings') { window.updateTestSettings(args.patch); return settings; }
        if (cmd === 'get_app_version') return '5.4.4';
        if (cmd === 'check_for_update' || cmd === 'get_cached_update_info') return { hasUpdate: false };
        if (cmd === 'get_screenshot_shortcut') return null;
        if (cmd === 'attach_fishing') return { settings, journal: { fish: [], history: [] }, insets: [0, 0, 0, 0] };
        if (cmd === 'fishing_pulse') return { keystrokes: 0, nearBubble: false, nearBasket: false };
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
  }, {
    outfits: installedFixtures,
    glbUrl: `https://kyle-z.com/chiikawa-hachiware/outfits/guangdong-${guangdong.version}.glb`,
    speechJson: speechBytes.toString('utf8'),
    brokenJson: '{"schemaVersion":99,"scenes":[]}',
  });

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
  await page.evaluate(() => updateTestSettings({ hachiwareOutfit: 'no-speech-test' }));
  await page.waitForFunction(() => window.speechInvokeCalls.includes('no-speech-test'));
  await page.waitForTimeout(150);
  await page.evaluate(() => { g.triggerSpeechScene('idle'); advance(0.1); });
  await settle();
  assert.match((await bubbleText()) ?? '', /呼…|今天也要加油|真是不容易呢|加油加油/);
  await waitBubbleHidden();

  // Corrupted / unsupported-schema pack -> safe fallback, no uncaught errors.
  await page.evaluate(() => updateTestSettings({ hachiwareOutfit: 'broken-speech-test' }));
  await page.waitForFunction(() => window.speechInvokeCalls.includes('broken-speech-test'));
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
  assert.match((await bubbleText()) ?? '', /木人桩旁歇一口气|桩步站稳|好好练功/);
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

  assert.deepEqual(errors, [], `page errors: ${errors.join(' | ')}`);
  console.log(`Outfit speech E2E passed; screenshots saved in ${outDir} (bubble: ${customFish})`);
} finally {
  await browser?.close();
  server.kill();
  await rm(tmp, { recursive: true, force: true });
}
