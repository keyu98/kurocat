import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const output = 'artifacts/tudou/chin-match';
mkdirSync(output, { recursive: true });
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
assert.equal(digest('src/assets/tudou/reference.png'), digest('docs/skins/tudou/art-guide-v2.png'));
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '1456'],
  { stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await new Promise((resolve, reject) => {
    server.stdout.on('data', data => { if (data.toString().includes('Local:')) resolve(); });
    server.on('error', reject);
    server.on('exit', code => reject(Error('Vite ' + code)));
    setTimeout(() => reject(Error('Vite startup timeout')), 15000).unref();
  });
  browser = await chromium.launch({ headless: true,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 420, height: 440 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.route('**/chin', route => route.fulfill({ contentType: 'text/html',
    body: '<body style="margin:0;background:transparent"><canvas style="width:420px;height:440px"></canvas></body>' }));
  await page.goto('http://127.0.0.1:1456/chin');
  await page.evaluate(async () => {
    const { KuroCatEngine3D } = await import('/src/catEngine3d.ts');
    const { TUDOU } = await import('/src/catSkins.ts');
    window.g = new KuroCatEngine3D(document.querySelector('canvas'), { embedded: false });
    g.setCatSkin(TUDOU); g.resize(); g.nextBlink = Infinity; g.nextIdleAct = Infinity;
  });
  await page.waitForFunction(() => g.longhairModel.coat.uniforms.uReferenceReady.value === 1);
  const views = [];
  for (const [name, azimuth, refEyes, refBox, centerX, asleep = false] of [
    ['front', 0, [[343, 301], [502, 301]], [120, 55, 770, 785], 310],
    ['quarter', 30, [[1035, 286], [1156, 301]], [940, 55, 820, 785], 190],
    ['profile', 90],
    ['sleep-profile', 90, null, null, null, true],
  ]) {
    const capture = await page.evaluate(({ azimuth, asleep }) => {
      g.orbitAzimuthTarget = azimuth; g.asleep = asleep; g.idleAct = null;
      for (let i = 0; i < 100; i++) { g.elapsed = 4.95; g.tailPhase = 0; g.update(0.05); }
      g.renderer.render(g.scene, g.camera);
      const eyes = g.longhairModel.head.children.filter(node => node.material?.uniforms?.uOpen).map(eye => {
        const pos = eye.geometry.attributes.position, i = Math.floor(pos.count / 2);
        const p = eye.localToWorld(eye.position.clone().set(pos.getX(i), pos.getY(i), pos.getZ(i))).project(g.camera);
        return [(p.x * 0.5 + 0.5) * g.renderer.domElement.width, (-p.y * 0.5 + 0.5) * g.renderer.domElement.height];
      });
      return { url: g.renderer.domElement.toDataURL(), eyes };
    }, { azimuth, asleep });
    writeFileSync(`${output}/${name}.png`, Buffer.from(capture.url.split(',')[1], 'base64'));
    views.push({ name, refEyes, refBox, centerX, ...capture });
  }
  assert.deepEqual(errors, []);
  await page.close();
  const comparison = await browser.newPage({ viewport: { width: 2540, height: 812 } });
  await comparison.goto('http://127.0.0.1:1456/chin');
  const metrics = await comparison.evaluate(async views => {
    const load = async src => { const image = new Image(); image.src = src; await image.decode(); return image; };
    const reference = await load('/docs/skins/tudou/art-guide-v2.png');
    document.body.innerHTML = '';
    document.body.style = 'margin:0;padding:12px;background:#e7e2db;color:#302d30;font:18px system-ui;display:grid;grid-template-columns:repeat(4,620px);gap:12px';
    const results = {};
    for (const view of views) {
      if (!view.refEyes) continue;
      const before = await load('/docs/skins/tudou/chin-before-' + view.name + '.png');
      const after = await load(view.url);
      const distance = eyes => Math.hypot(eyes[1][0] - eyes[0][0], eyes[1][1] - eyes[0][1]);
      const transform = eyes => {
        const s = 145 / distance(eyes);
        return { s, x: view.centerX - (eyes[0][0] + eyes[1][0]) * 0.5 * s,
          y: 65 - (eyes[0][1] + eyes[1][1]) * 0.5 * s };
      };
      const rt = transform(view.refEyes), mt = transform(view.eyes);
      // Page screenshots use DPR 2; the WebGL canvas can cap its own DPR.
      const bt = { ...mt, s: mt.s * after.width / before.width };
      const draw = (image, t, clip) => {
        const canvas = document.createElement('canvas'); canvas.width = 620; canvas.height = 360;
        const ctx = canvas.getContext('2d');
        if (clip) {
          const [x, y, w, h] = clip;
          ctx.beginPath(); ctx.rect(x * t.s + t.x, y * t.s + t.y, w * t.s, h * t.s); ctx.clip();
        }
        ctx.drawImage(image, t.x, t.y, image.width * t.s, image.height * t.s);
        return canvas;
      };
      // Head pose, camera and eye geometry are identical in the saved baseline.
      // Only one uniform scale and translation is used; no local warping.
      const canvases = [draw(reference, rt, view.refBox), draw(before, bt), draw(after, mt)];
      const data = canvases.map(c => c.getContext('2d').getImageData(0, 0, 620, 360).data);
      const bounds = (pixels, y) => {
        let left = 620, right = -1;
        for (let x = 0; x < 620; x++) if (pixels[(y * 620 + x) * 4 + 3] > 230) {
          left = Math.min(left, x); right = Math.max(right, x);
        }
        return [left, right];
      };
      const error = pixels => {
        let total = 0, rows = 0;
        // Nose to lower cheek/shoulder: same region in the aligned views.
        for (let y = 130; y <= 230; y++) {
          const a = bounds(data[0], y), b = bounds(pixels, y);
          if (a[1] < a[0] || b[1] < b[0]) continue;
          total += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]); rows++;
        }
        return total / (2 * rows);
      };
      results[view.name] = { beforeContourMeanErrorPx: error(data[1]), afterContourMeanErrorPx: error(data[2]),
        interEyeDistancePx: 145, regionRows: [130, 230],
        note: 'Local silhouette edge error after eye-center alignment; not a perceptual similarity percentage.' };
      const overlay = document.createElement('canvas'); overlay.width = 620; overlay.height = 360;
      const ctx = overlay.getContext('2d'); ctx.drawImage(canvases[0], 0, 0); ctx.globalAlpha = 0.5; ctx.drawImage(canvases[2], 0, 0);
      [...canvases, overlay].forEach((canvas, i) => {
        const section = document.createElement('section'), label = document.createElement('div');
        label.textContent = `${view.name} · ${['reference', 'before c580ffe', 'after', 'overlay'][i]}`;
        label.style = 'height:30px'; canvas.style.background = '#f7f3ec';
        section.append(label, canvas); document.body.append(section);
      });
    }
    return results;
  }, views);
  await comparison.screenshot({ path: `${output}/comparison.png`, fullPage: true });
  await comparison.close();
  writeFileSync(`${output}/metrics.json`, JSON.stringify(metrics, null, 2) + '\n');
  // Preserve the frontal silhouette while removing the deep three-quarter notch.
  assert.ok(metrics.front.afterContourMeanErrorPx <= metrics.front.beforeContourMeanErrorPx + 1);
  assert.ok(metrics.quarter.afterContourMeanErrorPx < metrics.quarter.beforeContourMeanErrorPx * 0.5);
  const profiles = await browser.newPage({ viewport: { width: 1680, height: 480 } });
  await profiles.goto('http://127.0.0.1:1456/chin');
  await profiles.evaluate(async views => {
    document.body.innerHTML = '';
    document.body.style = 'margin:0;background:#e7e2db;font:18px system-ui;display:flex';
    for (const name of ['profile', 'sleep-profile']) for (const before of [true, false]) {
      const section = document.createElement('section'), label = document.createElement('div');
      label.textContent = `${name} · ${before ? 'before c580ffe' : 'after'}`;
      label.style = 'height:40px;padding:0 8px';
      const img = new Image();
      img.src = before ? `/docs/skins/tudou/chin-before-${name}.png` : views.find(v => v.name === name).url;
      await img.decode(); img.style = 'width:420px;height:440px;background:#f7f3ec';
      section.append(label, img); document.body.append(section);
    }
  }, views);
  await profiles.screenshot({ path: `${output}/profile-comparison.png` });
  console.log(JSON.stringify(metrics, null, 2));
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit'); server.kill(); await stopped;
  }
}
