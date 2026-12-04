// Run from the repository root after changing the fish catalog or models.
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

function renderAtlas() {
  const width = 128;
  const height = 96;
  const columns = 5;
  const rows = Math.ceil(FISH_KINDS.length / columns);
  const atlas = document.createElement('canvas');
  atlas.width = width * columns;
  atlas.height = height * rows;
  const output = atlas.getContext('2d');
  const canvas = document.createElement('canvas');
  const renderer = fishingRenderer(canvas);
  renderer.setSize(width, height, false);
  const scene = new THREE.Scene();
  fishingLights(scene);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 30);
  camera.position.z = 10;
  const bounds = new THREE.Box3();
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  const indices = {};
  for (const [index, kind] of FISH_KINDS.entries()) {
    const model = new FishModel3D(kind);
    model.root.rotation.set(.11, -.28, .12);
    model.pose(.30);
    scene.add(model.root);
    bounds.setFromObject(model.root, true).getSize(size);
    bounds.getCenter(center);
    const aspect = width / height;
    const halfHeight = Math.max(size.y, size.x / aspect) / 1.76;
    camera.left = center.x - halfHeight * aspect;
    camera.right = center.x + halfHeight * aspect;
    camera.top = center.y + halfHeight;
    camera.bottom = center.y - halfHeight;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    output.drawImage(canvas, (index % columns) * width, Math.floor(index / columns) * height);
    model.root.removeFromParent();
    disposeFishingMeshes(model.root);
    indices[kind] = index;
  }
  renderer.dispose();
  return { png: atlas.toDataURL().split(',')[1], metadata: { columns, rows, indices } };
}

const entry = '/render-fishing-atlas.mjs';
const moduleId = '\0' + entry;
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{
    name: 'render-fishing-thumbnails',
    resolveId(source) {
      if (source === entry) return moduleId;
    },
    load(id) {
      if (id !== moduleId) return;
      return `
        import * as THREE from 'three';
        import { FISH_KINDS } from '/src/fishing.ts';
        import { disposeFishingMeshes, FishModel3D } from '/src/fishingFish3d.ts';
        import { fishingLights, fishingRenderer } from '/src/fishingRender3d.ts';
        export ${renderAtlas.toString()}
      `;
    },
  }],
});

let browser;
try {
  await server.listen();
  const { port } = server.httpServer.address();
  const origin = `http://127.0.0.1:${port}`;
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage();
  await page.route(origin + '/atlas.html', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>Fish thumbnails</title>',
  }));
  await page.goto(origin + '/atlas.html');
  const { png, metadata } = await page.evaluate(async (path) => (await import(path)).renderAtlas(), entry);
  const target = new URL('../src/assets/fishing-thumbnails', import.meta.url);
  await writeFile(new URL(target.href + '.png'), Buffer.from(png, 'base64'));
  await writeFile(new URL(target.href + '.json'), JSON.stringify(metadata, null, 2) + '\n');
} finally {
  await browser?.close();
  await server.close();
}
