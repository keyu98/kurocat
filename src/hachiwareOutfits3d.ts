import * as THREE from 'three';
import type { HachiwareOutfitId, OfficialOutfit } from './hachiwareOutfits';

export interface HachiwareOutfit3D {
  head?: THREE.Group;
  body?: THREE.Group;
}

const ink = new THREE.MeshBasicMaterial({ color: '#412521', side: THREE.BackSide });

function outlined(geometry: THREE.BufferGeometry, color: string, line = .023): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color }));
  const hull = geometry.clone();
  const positions = hull.getAttribute('position');
  const normals = hull.getAttribute('normal');
  for (let i = 0; i < positions.count; i++) {
    positions.setXYZ(i, positions.getX(i) + normals.getX(i) * line,
      positions.getY(i) + normals.getY(i) * line, positions.getZ(i) + normals.getZ(i) * line);
  }
  mesh.add(new THREE.Mesh(hull, ink));
  return mesh;
}

function lathe(profile: [radius: number, height: number][]): THREE.LatheGeometry {
  const curve = new THREE.SplineCurve(profile.map(([radius, height]) => new THREE.Vector2(radius, height)));
  return new THREE.LatheGeometry(curve.getPoints(32), 48);
}

function christmasOutfit(): HachiwareOutfit3D {
  const head = new THREE.Group();
  head.name = '圣诞装扮';
  const hat = new THREE.Group();
  head.add(hat);
  // Sit slightly off center on the crown, with a low brim between the ears.
  hat.position.set(-.22, .65, .07);
  hat.rotation.set(.11, -.19, .13);

  const brim = outlined(lathe([
    [0, -.07], [.23, -.08], [.35, -.08], [.405, -.041],
    [.412, .02], [.389, .07], [.32, .092], [0, .079],
  ]).scale(1, 1, .94), '#fff2dd');
  hat.add(brim);

  const crown = lathe([
    [0, .017], [.333, .038], [.36, .105], [.324, .21], [.262, .33],
    [.193, .405], [.12, .445], [.064, .451], [0, .43],
  ]).scale(1, 1, .94);
  const vertices = crown.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    const bend = Math.pow(THREE.MathUtils.clamp(vertices.getY(i) / .45, 0, 1), 2);
    vertices.setXYZ(i, vertices.getX(i) - .34 * bend, vertices.getY(i), vertices.getZ(i) + .10 * bend);
  }
  crown.computeVertexNormals();
  hat.add(outlined(crown, '#d73a47'));

  const snowball = outlined(new THREE.SphereGeometry(.105, 24, 16).scale(1.08, .97, 1), '#fff2dd', .019);
  snowball.position.set(-.38, .409, .116);
  hat.add(snowball);

  const holly = new THREE.Group();
  holly.position.set(.155, .026, .345);
  holly.rotation.y = .43;
  hat.add(holly);
  const leaf = new THREE.Shape();
  leaf.moveTo(0, 0);
  leaf.quadraticCurveTo(-.047, .036, -.043, .086);
  leaf.quadraticCurveTo(-.005, .079, 0, .151);
  leaf.quadraticCurveTo(.017, .10, .052, .105);
  leaf.quadraticCurveTo(.067, .039, 0, 0);
  const leafGeometry = new THREE.ExtrudeGeometry(leaf, {
    steps: 1, depth: .012, bevelEnabled: true, bevelSegments: 2, bevelSize: .009, bevelThickness: .009,
  });
  for (const angle of [-.47, .87]) {
    const sprig = outlined(leafGeometry, '#388357', .012);
    sprig.rotation.z = angle;
    holly.add(sprig);
  }
  const berryGeometry = new THREE.SphereGeometry(.035, 16, 12);
  for (const [x, y, z] of [[-.031, .008, .020], [.035, .011, .021], [.003, .050, .038]]) {
    const berry = outlined(berryGeometry, '#ed4c54', .009);
    berry.position.set(x, y, z);
    holly.add(berry);
  }
  return { head };
}

export const hachiwareOutfitFactories = {
  christmas: christmasOutfit,
} satisfies Record<Exclude<HachiwareOutfitId, 'classic'>, () => HachiwareOutfit3D>;

export type LoadedHachiwareOutfit = HachiwareOutfit3D & {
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
  const seatMorphs: NonNullable<LoadedHachiwareOutfit['seatMorphs']> = [];
  body?.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const index = object.morphTargetDictionary?.seated;
    if (index !== undefined && object.morphTargetInfluences) seatMorphs.push({ mesh: object, index });
  });
  return { head, body, headBounds: head && new THREE.Box3().setFromObject(head), seatMorphs, dispose };
}
