import * as THREE from 'three';
import referenceUrl from './assets/tudou/reference.png';
import projection from './assets/tudou/reference-projection.json';

// Keep the approved image intact. The calibrated projectors paint its front
// and three-quarter views onto the rest mesh, so markings follow deformation.
let reference: { texture: THREE.Texture; ready: Promise<void> } | undefined;

export function attachTudouReference(material: THREE.ShaderMaterial): void {
  if (import.meta.env.MODE === 'facai' || import.meta.env.MODE === 'hachiware') return;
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
  material.uniforms.uReferenceMuzzleFrontOffset = { value: new THREE.Vector2() };
  material.uniforms.uReferenceMuzzleQuarterOffset = { value: new THREE.Vector2() };
  void reference.ready.then(() => { material.uniforms.uReferenceReady.value = 1; })
    .catch((error: unknown) => console.error('Unable to load Tudou surface reference', error));
}

// Align the original muzzle paint to the actual nose on the shortened face.
// The outer coat and the already accepted eyes keep their existing projection.
export function alignTudouMuzzle(material: THREE.ShaderMaterial, restNose: THREE.Vector3): void {
  if (import.meta.env.MODE === 'facai' || import.meta.env.MODE === 'hachiware') return;
  for (const [view, target] of [['front', [425, 358]], ['quarter', [1080, 346]]] as const) {
    const calibration = projection[view];
    const clip = new THREE.Vector4(restNose.x, restNose.y, restNose.z, 1)
      .applyMatrix4(new THREE.Matrix4().fromArray(calibration.matrix));
    const [sx, sy, tx, ty] = calibration.uv;
    const name = view === 'front' ? 'uReferenceMuzzleFrontOffset' : 'uReferenceMuzzleQuarterOffset';
    material.uniforms[name].value.set(target[0] / 1774 - (clip.x / clip.w * sx + tx),
      1 - target[1] / 887 - (clip.y / clip.w * sy + ty));
  }
}
