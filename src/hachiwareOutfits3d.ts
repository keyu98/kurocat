import * as THREE from 'three';
import type { OfficialOutfit } from './hachiwareOutfits';

export type LoadedHachiwareOutfit = {
  head?: THREE.Group;
  body?: THREE.Group;
  sleeveMaterial?: THREE.MeshBasicMaterial;
  bootMaterial?: THREE.Material;
  headBounds?: THREE.Box3;
  seatMorphs?: { mesh: THREE.Mesh; index: number }[];
  dispose?: () => void;
};

export type OutfitModelReader = (outfit: OfficialOutfit) => Promise<ArrayBuffer>;

export async function loadOfficialOutfit(
  outfit: OfficialOutfit,
  read?: OutfitModelReader,
): Promise<LoadedHachiwareOutfit> {
  const [{ GLTFLoader }, data] = await Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    read ? read(outfit) : import('./officialHachiwareOutfits').then(({ readOutfitModel }) => readOutfitModel(outfit)),
  ]);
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
  // Material swatches ride on the animated limbs, never on the static body.
  function takeSwatch(name: string) {
    const swatch = body?.getObjectByName(name);
    if (!(swatch instanceof THREE.Mesh && swatch.material instanceof THREE.MeshBasicMaterial)) return;
    swatch.removeFromParent();
    return swatch.material;
  }
  const sleeveMaterial = takeSwatch('sleeves');
  const bootMaterial = takeSwatch('boots');
  const seatMorphs: NonNullable<LoadedHachiwareOutfit['seatMorphs']> = [];
  body?.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const index = object.morphTargetDictionary?.seated;
    if (index !== undefined && object.morphTargetInfluences) seatMorphs.push({ mesh: object, index });
  });
  return { head, body, headBounds: head && new THREE.Box3().setFromObject(head), seatMorphs, sleeveMaterial, bootMaterial, dispose };
}
