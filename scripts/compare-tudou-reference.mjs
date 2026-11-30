import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync, mkdirSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const output = 'artifacts/tudou/reference-match';
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
assert.equal(digest('src/assets/tudou/reference.png'), digest('docs/skins/tudou/art-guide-v2.png'), 'The approved reference must remain byte-for-byte unchanged');
mkdirSync(output, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '1456'], { stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
    await new Promise((resolve, reject) => {
        server.stdout.on('data', b => { if (b.toString().includes('Local:'))
            resolve(); });
        server.on('error', reject);
        server.on('exit', c => reject(Error('Vite ' + c)));
        setTimeout(() => reject(Error('Vite startup timeout')), 15000).unref();
    });
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const page = await browser.newPage({ viewport: { width: 420, height: 440 }, deviceScaleFactor: 2 });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error')
        errors.push(m.text()); });
    await page.route('**/compare', r => r.fulfill({ contentType: 'text/html', body: '<body style="margin:0;background:transparent"><canvas style="width:420px;height:440px"></canvas></body>' }));
    await page.goto('http://127.0.0.1:1456/compare');
    await page.evaluate(async (elevation) => {
        const { KuroCatEngine3D } = await import('/src/catEngine3d.ts');
        const { TUDOU } = await import('/src/catSkins.ts');
        window.g = new KuroCatEngine3D(document.querySelector('canvas'), { embedded: false });
        g.setCatSkin(TUDOU);
        g.resize();
        g.nextBlink = Infinity;
        g.nextIdleAct = Infinity;
        if (elevation)
            g.orbitElevTarget = elevation;
        g.desk.deskGroup.visible = false;
        g.catRoot.children[0].visible = false;
    }, Number(process.argv.find(x => x.startsWith('--elevation='))?.split('=')[1]));
    await page.waitForFunction(() => g.longhairModel.coat.uniforms.uReferenceReady?.value === 1);
    const views = [];
    for (const [name, azimuth, refBox, refNose, refEyes] of [
        ['front', 0, [120, 55, 770, 785], [424, 358], [[343, 301], [502, 301]]],
        ['quarter', 30, [940, 55, 820, 785], [1080, 346], [[1035, 286], [1156, 301]]],
    ]) {
        const capture = await page.evaluate(({ azimuth }) => {
            g.orbitAzimuthTarget = azimuth;
            g.idleAct = null;
            for (let i = 0; i < 100; i++) {
                g.elapsed = 4.95;
                g.tailPhase = 0;
                g.update(.05);
            }
            g.renderer.render(g.scene, g.camera);
            const nose = g.longhairModel.head.children.find(n => n.geometry?.type === 'ExtrudeGeometry');
            const point = nose.getWorldPosition(nose.position.clone()).project(g.camera);
            const eyes = g.longhairModel.head.children.filter(n => n.geometry?.type === 'PlaneGeometry' && n.material.uniforms?.uOpen).map(eye => {
                const pos = eye.geometry.attributes.position, i = Math.floor(pos.count / 2);
                const p = eye.localToWorld(nose.position.clone().set(pos.getX(i), pos.getY(i), pos.getZ(i))).project(g.camera);
                return [(p.x * .5 + .5) * g.renderer.domElement.width, (-p.y * .5 + .5) * g.renderer.domElement.height];
            });
            return { url: g.renderer.domElement.toDataURL(), nose: [(point.x * .5 + .5) * g.renderer.domElement.width, (-point.y * .5 + .5) * g.renderer.domElement.height],
                projection: g.camera.projectionMatrix.clone().multiply(g.camera.matrixWorldInverse).multiply(g.longhairModel.body.matrixWorld).toArray(),
                size: [g.renderer.domElement.width, g.renderer.domElement.height], eyes };
        }, { azimuth });
        await page.screenshot({ path: output + '/' + name + '.png', omitBackground: true });
        views.push({ name, refBox, refNose, refEyes, ...capture });
    }
    await page.close();
    const compare = await browser.newPage({ viewport: { width: 2520, height: 1330 }, deviceScaleFactor: 1 });
    await compare.goto('http://127.0.0.1:1456/compare');
    const metrics = await compare.evaluate(async (views) => {
        const load = src => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = src; });
        const reference = await load('/docs/skins/tudou/art-guide-v2.png');
        const pixels = img => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0); return ctx.getImageData(0, 0, c.width, c.height); };
        const component = (data, box) => {
            const { width: w, height: h } = data;
            const seen = new Uint8Array(w * h);
            let best = [];
            const [x0, y0, bw, bh] = box;
            const x1 = Math.min(w, x0 + bw), y1 = Math.min(h, y0 + bh);
            for (let y = y0; y < y1; y++)
                for (let x = x0; x < x1; x++) {
                    const start = y * w + x;
                    if (seen[start] || data.data[start * 4 + 3] < 192)
                        continue;
                    const queue = [start];
                    seen[start] = 1;
                    for (let i = 0; i < queue.length; i++) {
                        const p = queue[i], px = p % w, py = Math.floor(p / w);
                        for (const q of [px > x0 ? p - 1 : -1, px + 1 < x1 ? p + 1 : -1, py > y0 ? p - w : -1, py + 1 < y1 ? p + w : -1]) {
                            if (q >= 0 && !seen[q] && data.data[q * 4 + 3] >= 192) {
                                seen[q] = 1;
                                queue.push(q);
                            }
                        }
                    }
                    if (queue.length > best.length)
                        best = queue;
                }
            let minY = h, maxY = 0;
            const mask = new Uint8Array(w * h);
            for (const p of best) {
                mask[p] = 1;
                minY = Math.min(minY, Math.floor(p / w));
                maxY = Math.max(maxY, Math.floor(p / w));
            }
            return { mask, minY, maxY, w, h };
        };
        document.body.innerHTML = '';
        document.body.style = 'margin:0;padding:20px;background:#e6e1d9;font:18px system-ui;color:#332e30;display:grid;grid-template-columns:repeat(3,820px);gap:10px';
        const results = {};
        for (const view of views) {
            const actual = await load(view.url);
            const ref = component(pixels(reference), view.refBox), model = component(pixels(actual), [0, 0, actual.width, actual.height]);
            const height = 540, top = 25, center = 260;
            const rs = height / (ref.maxY - ref.minY), ms = height / (model.maxY - model.minY);
            const rt = { s: rs, x: center - view.refNose[0] * rs, y: top - ref.minY * rs };
            const mt = { s: ms, x: center - view.nose[0] * ms, y: top - model.minY * ms };
            let intersection = 0, union = 0, refArea = 0, modelArea = 0;
            for (let y = 0; y < 590; y++)
                for (let x = 0; x < 820; x++) {
                    const sample = (m, t) => { const sx = Math.floor((x - t.x) / t.s), sy = Math.floor((y - t.y) / t.s); return sx >= 0 && sx < m.w && sy >= 0 && sy < m.h && m.mask[sy * m.w + sx] === 1; };
                    const a = sample(ref, rt), b = sample(model, mt);
                    if (a && b)
                        intersection++;
                    if (a || b)
                        union++;
                    if (a)
                        refArea++;
                    if (b)
                        modelArea++;
                }
            const noseYRef = view.refNose[1] * rs + rt.y, noseYModel = view.nose[1] * ms + mt.y;
            results[view.name] = { silhouetteIoU: intersection / union, noseHeightError: Math.abs(noseYRef - noseYModel) / height, noseHeightDelta: (noseYModel - noseYRef) / height, refArea, modelArea, referenceTransform: rt, modelTransform: mt };
            results[view.name].eyes = view.eyes.map((p, i) => ({ dx: (p[0] * ms + mt.x - view.refEyes[i][0] * rs - rt.x) / height, dy: (p[1] * ms + mt.y - view.refEyes[i][1] * rs - rt.y) / height }));
            results[view.name].widths = [.25, .40, .55, .70, .85].map(f => {
                const y = top + height * f, cx = view.name === 'front' ? 260 : 330;
                const bounds = (m, t) => {
                    const sample = x => { const sx = Math.floor((x - t.x) / t.s), sy = Math.floor((y - t.y) / t.s); return sx >= 0 && sx < m.w && sy >= 0 && sy < m.h && m.mask[sy * m.w + sx] === 1; };
                    let a = cx, b = cx;
                    while (a > 0 && sample(a - 1))
                        a--;
                    while (b < 820 && sample(b + 1))
                        b++;
                    return [a, b];
                };
                return { height: f, reference: bounds(ref, rt), model: bounds(model, mt) };
            });
            const refPixels = pixels(reference), modelPixels = pixels(actual);
            const rgb = (data, t, x, y) => {
                const sx = Math.round((x - t.x) / t.s), sy = Math.round((y - t.y) / t.s), i = (sy * data.width + sx) * 4;
                return Array.from(data.data.slice(i, i + 3));
            };
            const samplePositions = view.name === 'front' ? [['cap', 480, 220], ['jaw', 424, 460], ['chest', 424, 610]] : [['cap', 1200, 200], ['jaw', 1180, 460], ['chest', 1200, 610]];
            results[view.name].samples = Object.fromEntries(samplePositions.map(([key, x, y]) => [key, { reference: rgb(refPixels, rt, x * rs + rt.x, y * rs + rt.y), model: rgb(modelPixels, mt, x * rs + rt.x, y * rs + rt.y) }]));
            for (const mode of ['reference', 'model', 'overlay']) {
                const card = document.createElement('section');
                const title = document.createElement('div');
                title.textContent = view.name + ' · ' + mode;
                title.style = 'height:30px';
                const frame = document.createElement('div');
                frame.style = 'position:relative;overflow:hidden;background:#f7f3ec;width:820px;height:590px';
                for (const [img, t, visible] of [[reference, rt, mode !== 'model'], [actual, mt, mode !== 'reference']]) {
                    if (!visible)
                        continue;
                    const el = img.cloneNode();
                    el.style = 'position:absolute;transform-origin:top left;width:' + img.width + 'px;height:' + img.height + 'px;transform:translate(' + t.x + 'px,' + t.y + 'px) scale(' + t.s + ');' + (mode === 'overlay' ? 'opacity:.5;mix-blend-mode:multiply' : '');
                    if (img === reference) {
                        const [x, y, w, h] = view.refBox;
                        el.style.clipPath = 'inset(' + y + 'px ' + (img.width - x - w) + 'px ' + (img.height - y - h) + 'px ' + x + 'px)';
                    }
                    frame.append(el);
                }
                card.append(title, frame);
                document.body.append(card);
            }
        }
        return results;
    }, views);
    await compare.screenshot({ path: output + '/comparison.png', fullPage: true });
    assert.deepEqual(errors, []);
    writeFileSync(output + '/metrics.json', JSON.stringify(metrics, null, 2) + '\n');
    const projection = {};
    for (const view of views) {
        const { referenceTransform: r, modelTransform: m } = metrics[view.name];
        const [w, h] = view.size;
        projection[view.name] = { matrix: view.projection, uv: [w * m.s / (2 * r.s * 1774), h * m.s / (2 * r.s * 887),
                (w * m.s / 2 + m.x - r.x) / (r.s * 1774), 1 - (h * m.s / 2 + m.y - r.y) / (r.s * 887)] };
    }
    writeFileSync(output + '/projection.json', JSON.stringify(projection, null, 2) + '\n');
    console.log(JSON.stringify(metrics, null, 2));
}
finally {
    await browser?.close();
    if (server.exitCode === null && server.signalCode === null) {
        const done = once(server, 'exit');
        server.kill();
        await done;
    }
}
