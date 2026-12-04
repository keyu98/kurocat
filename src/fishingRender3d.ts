import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function mergeFishingGeometry(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}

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
