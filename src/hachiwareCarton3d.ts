import * as THREE from 'three';
import { HACHIWARE } from './catSkins';
import { HachiwareDeskProps3D } from './hachiwareDeskProps3d';
import { approach, makeRoundedSlabGeo, mergeStaticGeometries, mix, smoothstep } from './keyboard3d';

export const HACHIWARE_CARTON_HEIGHT = .28;

const ink = HACHIWARE.outlineColor || '#412521';
const kraft = '#cea071';
const sideKraft = '#b98459';
const topKraft = '#e5bc89';
const tape = '#f3d69f';
const width = 1.22;
const depth = .68;
const seatedWidth = 1.56;
const seatedDepth = .62;
const front = depth / 2 + .002;
const top = HACHIWARE_CARTON_HEIGHT + .002;
const side = width / 2 + .002;

type Point = readonly [number, number];

function polygon(points: readonly Point[]): THREE.ShapeGeometry {
  return new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))));
}

function makeCartonGeometry(): THREE.BufferGeometry {
  const parts: Array<{ geo: THREE.BufferGeometry; color: string }> = [
    { geo: makeRoundedSlabGeo(width, depth, HACHIWARE_CARTON_HEIGHT, .045, 0), color: ink },
  ];
  const wall = [
    [-.566, .026], [.553, .023], [.574, .044], [.570, .237],
    [.544, .256], [-.18, .249], [-.225, .237], [-.277, .253], [-.569, .251],
  ] as const;
  const end = [
    [-.301, .025], [.290, .020], [.315, .041], [.307, .239],
    [.284, .254], [.030, .249], [-.045, .239], [-.102, .254], [-.309, .247],
  ] as const;
  function panel(points: readonly Point[], color: string, x: number, y: number, z: number, yaw = 0, flat = false) {
    const geo = polygon(points);
    if (flat) geo.rotateX(-Math.PI / 2);
    if (yaw) geo.rotateY(yaw);
    parts.push({ geo: geo.translate(x, y, z), color });
  }

  panel(wall, kraft, 0, 0, front);
  panel(wall, kraft, 0, 0, -front, Math.PI);
  panel(end, sideKraft, side, 0, 0, Math.PI / 2);
  panel(end, sideKraft, -side, 0, 0, -Math.PI / 2);
  // The two overlapping flaps leave a slightly crooked seam across the lid.
  panel([[-.573,-.292],[-.548,-.313],[.550,-.310],[.576,-.285],[.570,-.005],[.18,-.011],[-.16,-.022],[-.572,-.008]],
    topKraft, 0, top, 0, 0, true);
  panel([[-.574,.011],[-.16,-.002],[.180,.009],[.571,.016],[.574,.283],[.551,.309],[-.545,.314],[-.575,.286]],
    '#ddb17e', 0, top, 0, 0, true);
  // A torn patch of tape runs over the low front rim.
  panel([[-.012,-.316],[.149,-.316],[.142,-.043],[.113,-.030],[.080,-.041],[.040,-.026],[-.009,-.038]],
    tape, 0, top + .002, 0, 0, true);
  panel([[-.012,.274],[.149,.274],[.139,.123],[.109,.133],[.084,.113],[.055,.128],[.021,.115],[-.006,.133]],
    '#e6c189', 0, 0, front + .002);
  panel([[-.566,.100],[-.490,.111],[-.451,.088],[-.383,.099],[-.420,.064],[-.477,.068],[-.561,.047]],
    '#8a593e', 0, 0, front + .002);
  panel([[-.564,.100],[-.490,.110],[-.449,.089],[-.468,.092],[-.508,.102],[-.564,.089]],
    '#efd0a2', 0, 0, front + .004);
  for (const offset of [0, .037, .074]) {
    const scratch = [[offset,.080],[offset+.029,.117],[offset+.021,.119],[offset-.009,.083]] as const;
    panel(scratch, '#96613f', .35, 0, front + .002);
    panel(scratch, '#865436', side + .002, .012, -.15, Math.PI / 2);
    panel(scratch, '#865436', -side - .002, .012, .11, -Math.PI / 2);
  }

  const geometry = mergeStaticGeometries(parts);
  for (const { geo } of parts) geo.dispose();
  return geometry;
}

export class HachiwareCarton3D {
  readonly root = new THREE.Group();
  readonly seatedBounds = new THREE.Box3();
  readonly props = new HachiwareDeskProps3D();
  private readonly box = new THREE.Mesh(makeCartonGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true }));
  private readonly glintMaterial = new THREE.MeshBasicMaterial({
    color: '#f4c478', side: THREE.DoubleSide, transparent: true, depthWrite: false,
  });
  private readonly glints: THREE.Mesh[];
  private unfold = 0;

  constructor() {
    const glint = polygon([[0, 1], [.20, .20], [.68, 0], [.20, -.20], [0, -1], [-.20, -.20], [-.68, 0], [-.20, .20]]);
    this.glints = [-1, 1].map(() => new THREE.Mesh(glint, this.glintMaterial));
    this.root.add(this.box, ...this.glints);
    this.root.visible = false;
  }

  setAnchor(x: number, y: number, frontZ: number): void {
    const z = frontZ - seatedDepth / 2;
    this.root.position.set(x, y, z);
    this.seatedBounds.min.set(x - seatedWidth / 2, y, z - seatedDepth / 2);
    this.seatedBounds.max.set(x + seatedWidth / 2, y + top + .002, frontZ);
  }

  hide(): void {
    this.unfold = 0;
    this.props.pose(0);
    this.root.visible = false;
  }

  setSeatedPose(seated: number, dt: number, reducedMotion: boolean): void {
    this.unfold = mix(this.unfold, smoothstep(.08, .76, seated), approach(38, dt));
    const unfold = this.unfold;
    this.props.pose(unfold);
    this.root.visible = unfold > .003;
    if (!this.root.visible) return;

    // Grow from the base, with the lid spreading before it comes up to meet the cat.
    // The full lid spans the keyboard reach and the further-left mouse
    // position, with a shallow front edge that clears the dangling feet.
    const spread = Math.sqrt(unfold);
    this.box.scale.set(spread * seatedWidth / width, unfold, spread * seatedDepth / depth);
    const glint = reducedMotion ? 0 : 4 * unfold * (1 - unfold);
    this.glintMaterial.opacity = .82 * glint;
    this.glints.forEach((spark, i) => {
      spark.visible = glint > .025;
      spark.scale.setScalar(glint * (i === 0 ? .075 : .091));
      spark.position.set((i === 0 ? -1 : 1) * mix(.56, .9, unfold),
        mix(.08, .21, unfold) + i * .045, .42);
    });
  }
}
