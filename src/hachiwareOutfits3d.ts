import * as THREE from 'three';
import type { OfficialOutfit } from './hachiwareOutfits';
import { OutfitPerformance, outfitExpressions, type OutfitFace } from './hachiwarePerformance';

export type LoadedHachiwareOutfit = {
  expression?: OutfitFace;
  performance?: OutfitPerformance;
  faceAtlas?: THREE.Texture;
  head?: THREE.Group;
  body?: THREE.Group;
  sleeveMaterial?: THREE.MeshBasicMaterial;
  bootMaterial?: THREE.Material;
  headBounds?: THREE.Box3;
  bodyBounds?: THREE.Box3;
  heldProp?: THREE.Object3D;
  standingPaws?: THREE.Mesh;
  emptyPaws?: THREE.Mesh;
  heldPropBounds?: THREE.Box3;
  grips?: THREE.Vector3[];
  seatMorphs?: { mesh: THREE.Mesh; index: number }[];
  dispose?: () => void;
};

export type OutfitModelReader = (outfit: OfficialOutfit) => Promise<ArrayBuffer>;

// Continuous clothing uses the same rest-height blend as the coat.
export function hachiwareHeadWeight(y: number): number {
  return THREE.MathUtils.smoothstep(y, .62, .94);
}

// Measure the unmorphed mesh in model space, including nested GLB transforms.
function garmentBounds(mesh: THREE.Mesh): THREE.Box3 {
  const positions = mesh.geometry.getAttribute('position');
  const point = new THREE.Vector3();
  const bounds = new THREE.Box3();
  for (let i = 0; i < positions.count; i++) {
    bounds.expandByPoint(point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld));
  }
  return bounds;
}

function bindGarment(source: THREE.Mesh, skeleton: THREE.Skeleton, neck: number, rigid: boolean): THREE.Mesh {
  const positions = source.geometry.getAttribute('position');
  const point = new THREE.Vector3();
  const indices = new THREE.BufferAttribute(new Uint8Array(positions.count * 4), 4);
  const weights = new THREE.BufferAttribute(new Float32Array(positions.count * 4), 4);
  for (let i = 0; i < positions.count; i++) {
    if (!rigid) point.fromBufferAttribute(positions, i).applyMatrix4(source.matrixWorld);
    const head = rigid ? 1 : hachiwareHeadWeight(point.y);
    indices.setY(i, neck);
    weights.setXY(i, 1 - head, head);
  }
  // Instances can share a geometry at different heights.
  const geometry = source.geometry.hasAttribute('skinWeight') ? source.geometry.clone() : source.geometry;
  geometry.setAttribute('skinIndex', indices);
  geometry.setAttribute('skinWeight', weights);
  const mesh = new THREE.SkinnedMesh(geometry, source.material);
  mesh.name = source.name;
  mesh.applyMatrix4(source.matrix);
  mesh.morphTargetInfluences = source.morphTargetInfluences;
  mesh.morphTargetDictionary = source.morphTargetDictionary;
  mesh.frustumCulled = false;
  mesh.bind(skeleton, source.matrixWorld);
  for (const child of [...source.children]) mesh.add(child);
  source.parent!.add(mesh);
  source.removeFromParent();
  return mesh;
}

export async function loadOfficialOutfit(
  outfit: OfficialOutfit,
  skeleton: THREE.Skeleton,
  outfitNeck: THREE.Bone,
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
  const preset = head?.children[0].userData.hachiwareExpression;
  // Consume the material swatch without drawing a plane in front of the face.
  // Its map is already owned by the outfit's texture disposal set.
  const atlas = preset === 'custom' ? head?.children[0].children.find((child) => child.name === 'faceAtlas') : undefined;
  const map = atlas instanceof THREE.Mesh && atlas.material instanceof THREE.MeshBasicMaterial
    ? atlas.material.map : undefined;
  atlas?.removeFromParent();
  const image = map?.image as { width: number; height: number } | undefined;
  const faceAtlas = map && image?.width && image.width === image.height && image.width <= 2048
    ? map : undefined;
  const expression = faceAtlas ? 'custom' : outfitExpressions.find((value) => value === preset);
  const body = takeGroup('body');
  if (!head && !body) {
    dispose();
    throw new Error('装扮缺少可穿戴的头部或身体节点');
  }
  // Material swatches ride on the animated limbs, separately from the garment.
  function takeSwatch(name: string) {
    const swatch = body?.getObjectByName(name);
    if (!(swatch instanceof THREE.Mesh && swatch.material instanceof THREE.MeshBasicMaterial)) return;
    swatch.removeFromParent();
    return swatch.material;
  }
  // Older clients discard the swatch and its children together. Lift the
  // optional model-space poses out before removing the swatch and skin them
  // alongside the prop. Only accept leaf meshes with the seated morph.
  const sleeves = body?.getObjectByName('sleeves');
  const poses = new Map<string, THREE.Mesh>();
  if (sleeves instanceof THREE.Mesh && sleeves.material instanceof THREE.MeshBasicMaterial) {
    for (const name of ['standingPaws', 'emptyPaws']) {
      const pose = sleeves.children.find((child) => child.name === name);
      if (pose instanceof THREE.Mesh && !pose.children.length && pose.morphTargetDictionary?.seated !== undefined) {
        sleeves.parent!.add(pose);
        poses.set(name, pose);
      }
    }
  }
  const sleeveMaterial = takeSwatch('sleeves');
  const bootMaterial = takeSwatch('boots');
  const seatMorphs: NonNullable<LoadedHachiwareOutfit['seatMorphs']> = [];
  body?.updateMatrixWorld(true);
  const garments = new Map<THREE.Mesh, THREE.Box3>();
  // Separate the hand prop so hiding it also removes its footprint from edge peeks.
  // Record membership before bindGarment replaces mesh nodes with skinned meshes.
  const propMeshes = new Set<THREE.Object3D>();
  const prop = body?.getObjectByName('heldProp');
  prop?.traverse((object) => propMeshes.add(object));
  const grips = prop?.userData.grips;
  const validGrips = Array.isArray(grips) && grips.length === 2 && grips.every((v) =>
    Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n) && Math.abs(n) <= 2));
  const propBounds = new THREE.Box3();
  const extent = new THREE.Box3();
  body?.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const bounds = garmentBounds(object);
    garments.set(object, bounds);
    (propMeshes.has(object) ? propBounds : extent).union(bounds);
  });
  // Scarves without a torso panel move as one piece, including the knot and short ends.
  // In a full suit, only separate collar pieces above the cheek transition move rigidly.
  const scarfOnly = extent.min.y >= .40 && extent.max.y >= .94;
  const seatedNeck = skeleton.bones.indexOf(outfitNeck);
  for (const [garment, bounds] of garments) {
    const index = garment.morphTargetDictionary?.seated;
    const pose = poses.get(garment.name) === garment;
    // A two-paw prop follows the grips even when its base extends below the waist.
    const rigid = pose || (validGrips && propMeshes.has(garment)) || scarfOnly ||
      (bounds.min.y >= .54 && bounds.max.y >= .78);
    const mesh = rigid || hachiwareHeadWeight(bounds.max.y) > 0
      ? bindGarment(garment, skeleton, index === undefined ? 1 : seatedNeck, rigid)
      : garment;
    geometries.add(mesh.geometry);
    if (pose) poses.set(garment.name, mesh);
    if (index !== undefined && mesh.morphTargetInfluences) seatMorphs.push({ mesh, index });
  }
  const heldProp = body?.getObjectByName('heldProp');
  const settings = head?.children[0].userData.hachiwarePerformance;
  const performance = settings ? new OutfitPerformance(settings, !!faceAtlas, poses.get('standingPaws'),
    heldProp instanceof THREE.Mesh ? heldProp : undefined) : undefined;
  return {
    head, body, expression, faceAtlas, performance,
    headBounds: head && new THREE.Box3().setFromObject(head),
    bodyBounds: body && !extent.isEmpty() ? extent : undefined,
    heldProp,
    standingPaws: poses.get('standingPaws'),
    emptyPaws: poses.get('emptyPaws'),
    grips: validGrips ? grips.map((v: number[]) => new THREE.Vector3().fromArray(v)) : undefined,
    heldPropBounds: propBounds.isEmpty() ? undefined : propBounds,
    seatMorphs, sleeveMaterial, bootMaterial, dispose,
  };
}
