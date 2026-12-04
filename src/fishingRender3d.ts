import * as THREE from 'three';

export function fishingRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setClearColor(0, 0);
  return renderer;
}

export function fishingLights(scene: THREE.Scene): void {
  const key = new THREE.DirectionalLight('#fff0d8', 2.15);
  key.position.set(-3, 6, 7);
  const rim = new THREE.DirectionalLight('#befff8', .85);
  rim.position.set(6, 2, -5);
  scene.add(new THREE.HemisphereLight('#eef7f5', '#a58973', 1.65), key, rim);
}
