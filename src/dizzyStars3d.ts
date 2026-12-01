import * as THREE from 'three';

export const DRAG_DIZZY_SECONDS = 2.6;

export function makeDizzyStars(parent: THREE.Object3D, texture: THREE.Texture): THREE.Sprite[] {
  return Array.from({ length: 3 }, () => {
    const star = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture, depthTest: false, depthWrite: false, transparent: true,
    }));
    star.renderOrder = 46;
    star.visible = false;
    parent.add(star);
    return star;
  });
}

export function positionDizzyStars(stars: THREE.Sprite[], center: THREE.Vector3, camera: THREE.Camera,
  orbit: number, weight: number, scale = 1): void {
  for (const [index, star] of stars.entries()) {
    star.visible = weight > 0.005;
    if (!star.visible) continue;
    const angle = orbit + (index * Math.PI * 2) / stars.length;
    const front = Math.sin(angle);
    star.position.set(Math.cos(angle) * 0.52, front * 0.12, front * 0.22)
      .multiplyScalar(scale).applyQuaternion(camera.quaternion).add(center);
    star.scale.setScalar((0.19 + front * 0.035) * scale);
    star.material.opacity = weight * (0.85 + front * 0.15);
    star.material.rotation = Math.cos(angle) * 0.38;
  }
}
