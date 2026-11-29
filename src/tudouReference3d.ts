import * as THREE from 'three';
import referenceUrl from './assets/tudou/reference.png';
import projection from './assets/tudou/reference-projection.json';

// Keep the approved image intact. The calibrated projectors paint its front
// and three-quarter views onto the rest mesh, so markings follow deformation.
let reference: { texture: THREE.Texture; ready: Promise<void> } | undefined;

export function attachTudouReference(material: THREE.ShaderMaterial): void {
  if (import.meta.env.MODE === 'facai') return;
  if (!reference) {
    let texture!: THREE.Texture;
    const ready = new Promise<void>((resolve, reject) => {
      texture = new THREE.TextureLoader().load(referenceUrl, () => resolve(), undefined, reject);
    });
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = true;
    reference = { texture, ready };
  }
  material.uniforms.uReferenceTexture = { value: reference.texture };
  material.uniforms.uReferenceFront = { value: new THREE.Matrix4().fromArray(projection.front.matrix) };
  material.uniforms.uReferenceQuarter = { value: new THREE.Matrix4().fromArray(projection.quarter.matrix) };
  material.uniforms.uReferenceFrontUv = { value: new THREE.Vector4().fromArray(projection.front.uv) };
  material.uniforms.uReferenceQuarterUv = { value: new THREE.Vector4().fromArray(projection.quarter.uv) };
  material.uniforms.uReferenceReady = { value: 0 };
  void reference.ready.then(() => { material.uniforms.uReferenceReady.value = 1; })
    .catch((error: unknown) => console.error('Unable to load Tudou surface reference', error));
}
