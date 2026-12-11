import * as THREE from 'three';
import type { OfficialOutfit } from './hachiwareOutfits';

export type PeekPawStyle = 'bare' | 'sleeved' | 'hidden';

export type LoadedHachiwareOutfit = {
  head?: THREE.Group;
  body?: THREE.Group;
  sleeveMaterial?: THREE.Material;
  pawMaterial?: THREE.Material;
  peekPaws?: PeekPawStyle;
  headBounds?: THREE.Box3;
  seatMorphs?: { mesh: THREE.Mesh; index: number }[];
  dispose?: () => void;
};

export async function loadOfficialOutfit(outfit: OfficialOutfit): Promise<LoadedHachiwareOutfit> {
  const [{ GLTFLoader }, { readOutfitModel }] = await Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('./officialHachiwareOutfits'),
  ]);
  const data = await readOutfitModel(outfit);
  const { scene } = await new GLTFLoader().parseAsync(data, '');
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    geometries.add(object.geometry);
    for (const material of [object.material].flat()) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
    }
  });
  const dispose = () => {
    for (const texture of textures) texture.dispose();
    for (const material of materials) material.dispose();
    for (const geometry of geometries) geometry.dispose();
  };
  // These scene-root groups are authored in their respective Hachiware anchor spaces.
  const takeGroup = (name: 'head' | 'body') => {
    const node = scene.children.find((child) => child.name === name);
    if (!node) return undefined;
    const group = new THREE.Group();
    group.add(node);
    return group;
  };
  const head = takeGroup('head');
  const body = takeGroup('body');
  if (!head && !body) {
    dispose();
    throw new Error('装扮缺少可穿戴的头部或身体节点');
  }
  const sleeve = body?.getObjectByName('sleeves');
  const sleeveMaterial = sleeve instanceof THREE.Mesh && sleeve.material instanceof THREE.MeshBasicMaterial
    ? sleeve.material : undefined;
  sleeve?.removeFromParent();
  const paw = scene.getObjectByName('paws');
  const pawMaterial = paw instanceof THREE.Mesh && paw.material instanceof THREE.MeshBasicMaterial
    ? paw.material : undefined;
  paw?.removeFromParent();
  const peekPaws = [
    scene.userData.peekPaws,
    scene.getObjectByName('head')?.userData.peekPaws,
    scene.getObjectByName('body')?.userData.peekPaws,
  ].find((value): value is PeekPawStyle => value === 'bare' || value === 'sleeved' || value === 'hidden');
  const seatMorphs: NonNullable<LoadedHachiwareOutfit['seatMorphs']> = [];
  body?.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const index = object.morphTargetDictionary?.seated;
    if (index !== undefined && object.morphTargetInfluences) seatMorphs.push({ mesh: object, index });
  });
  return {
    head, body, headBounds: head && new THREE.Box3().setFromObject(head),
    seatMorphs, sleeveMaterial, pawMaterial, peekPaws, dispose,
  };
}
