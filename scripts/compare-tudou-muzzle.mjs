import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const output = 'artifacts/tudou/muzzle-match';
mkdirSync(output, { recursive: true });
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
  await page.route('**/muzzle', route => route.fulfill({ contentType: 'text/html',
    body: '<body style="margin:0;background:transparent"><canvas style="width:420px;height:440px"></canvas></body>' }));
  await page.goto('http://127.0.0.1:1456/muzzle');
  await page.evaluate(async () => {
    const { KuroCatEngine3D } = await import('/src/catEngine3d.ts');
    const { TUDOU } = await import('/src/catSkins.ts');
    window.g = new KuroCatEngine3D(document.querySelector('canvas'), { embedded: false });
    g.setCatSkin(TUDOU); g.resize(); g.nextBlink = Infinity; g.nextIdleAct = Infinity;
  });
  await page.waitForFunction(() => g.longhairModel.coat.uniforms.uReferenceReady.value === 1);
  const views = [];
  for (const [name, azimuth, refEyes, box] of [
    ['front', 0, [[343, 301], [502, 301]], [365, 340, 120, 75]],
    ['quarter', 30, [[1035, 286], [1156, 301]], [1035, 330, 100, 70]],
  ]) {
    const actual = await page.evaluate(azimuth => {
      g.orbitAzimuthTarget = azimuth; g.idleAct = null;
      for (let i = 0; i < 100; i++) { g.elapsed = 4.95; g.tailPhase = 0; g.update(0.05); }
      g.renderer.render(g.scene, g.camera);
      const eyes = g.longhairModel.head.children.filter(node => node.material?.uniforms?.uOpen).map(eye => {
        const pos = eye.geometry.attributes.position, i = Math.floor(pos.count / 2);
        const point = eye.localToWorld(eye.position.clone().set(pos.getX(i), pos.getY(i), pos.getZ(i))).project(g.camera);
        return [(point.x * 0.5 + 0.5) * g.renderer.domElement.width,
          (-point.y * 0.5 + 0.5) * g.renderer.domElement.height];
      });
      return { url: g.renderer.domElement.toDataURL(), eyes, width: g.renderer.domElement.width };
    }, azimuth);
    views.push({ name, refEyes, box, ...actual });
  }
  assert.deepEqual(errors, []);
  await page.close();
  const comparison = await browser.newPage({ viewport: { width: 1840, height: 752 }, deviceScaleFactor: 1 });
  await comparison.goto('http://127.0.0.1:1456/muzzle');
  const metrics = await comparison.evaluate(async views => {
    const load = async src => { const image = new Image(); image.src = src; await image.decode(); return image; };
    const reference = await load('/docs/skins/tudou/art-guide-v2.png');
    document.body.innerHTML = '';
    document.body.style = 'margin:0;padding:12px;background:#e7e2db;color:#302d30;font:18px system-ui;display:grid;grid-template-columns:repeat(4,448px);gap:8px';
    const results = {};
    for (const view of views) {
      const before = await load('/docs/skins/tudou/muzzle-before-' + view.name + '.png');
      const after = await load(view.url);
      const distance = eyes => Math.hypot(eyes[1][0] - eyes[0][0], eyes[1][1] - eyes[0][1]);
      const mid = eyes => [(eyes[0][0] + eyes[1][0]) / 2, (eyes[0][1] + eyes[1][1]) / 2];
      const refScale = 448 / (distance(view.refEyes) * 1.6);
      const transform = (image, eyes, width) => {
        const ratio = image.width / width;
        const s = refScale * distance(view.refEyes) / (distance(eyes) * ratio);
        const m = mid(eyes).map(value => value * ratio);
        return { s, x: 224 - m[0] * s, y: 46 - m[1] * s };
      };
      const rt = transform(reference, view.refEyes, reference.width);
      const bt = transform(before, view.eyes, view.width);
      const at = transform(after, view.eyes, view.width);
      const draw = (image, t) => {
        const canvas = document.createElement('canvas'); canvas.width = 448; canvas.height = 320;
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#f7f3ec'; ctx.fillRect(0, 0, 448, 320);
        ctx.drawImage(image, t.x, t.y, image.width * t.s, image.height * t.s);
        return canvas;
      };
      const canvases = [draw(reference, rt), draw(before, bt), draw(after, at)];
      const pixels = canvases.map(canvas => canvas.getContext('2d').getImageData(0, 0, 448, 320).data);
      const [x, y, w, h] = view.box;
      const compare = model => {
        let error = 0, count = 0, intersection = 0, union = 0;
        for (let py = Math.ceil(y * rt.s + rt.y); py < (y + h) * rt.s + rt.y; py++)
          for (let px = Math.ceil(x * rt.s + rt.x); px < (x + w) * rt.s + rt.x; px++) {
            if (px < 0 || px >= 448 || py < 0 || py >= 320) continue;
            const i = (py * 448 + px) * 4;
            for (let c = 0; c < 3; c++) error += Math.abs(pixels[0][i + c] - model[i + c]);
            const ink = data => Math.max(data[i], data[i + 1], data[i + 2]) < 128;
            const a = ink(pixels[0]), b = ink(model);
            if (a && b) intersection++;
            if (a || b) union++;
            count++;
          }
        return { meanAbsoluteRgbError: error / (3 * count), inkIntersectionOverUnion: intersection / Math.max(1, union), pixels: count };
      };
      results[view.name] = { before: compare(pixels[1]), after: compare(pixels[2]),
        alignment: 'Eye centers; uniform scale and translation only. Region RGB/ink measurements are not a perceptual similarity percentage.' };
      const overlay = document.createElement('canvas'); overlay.width = 448; overlay.height = 320;
      const ctx = overlay.getContext('2d'); ctx.drawImage(canvases[0], 0, 0); ctx.globalAlpha = 0.5; ctx.drawImage(canvases[2], 0, 0);
      [...canvases, overlay].forEach((canvas, i) => {
        const section = document.createElement('section'), label = document.createElement('div');
        label.textContent = view.name + ' · ' + ['reference', 'before', 'after', 'overlay'][i];
        label.style = 'height:30px'; section.append(label, canvas); document.body.append(section);
      });
    }
    return results;
  }, views);
  await comparison.screenshot({ path: output + '/comparison.png', fullPage: true });
  writeFileSync(output + '/metrics.json', JSON.stringify(metrics, null, 2) + '\n');
  console.log(JSON.stringify(metrics, null, 2));
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit'); server.kill(); await stopped;
  }
}
