import * as THREE from 'three';
import { HACHIWARE } from './catSkins';
import { makeSoftShadowTexture, mergeStaticGeometries } from './keyboard3d';

const ink = HACHIWARE.outlineColor ?? '#412521';
const blue = '#83c1df';
const ribbonBlue = '#5bbfdc';
const ivory = '#fff7eb';

type Point = readonly [number, number, number?];
const vector = ([x, y, z = 0]: Point) => new THREE.Vector3(x, y, z);

// Each prop has one colored mesh and an expanded ink silhouette, like the cat.
class PropMesh {
  private readonly fill: { geo: THREE.BufferGeometry; color: string }[] = [];
  private readonly outline: { geo: THREE.BufferGeometry }[] = [];

  add(geo: THREE.BufferGeometry, color: string, stroke = .005): void {
    this.fill.push({ geo, color });
    const shell = geo.clone();
    const { position, normal } = shell.attributes;
    for (let i = 0; i < position.count; i++) {
      position.setXYZ(i, position.getX(i) + stroke * normal.getX(i),
        position.getY(i) + stroke * normal.getY(i), position.getZ(i) + stroke * normal.getZ(i));
    }
    this.outline.push({ geo: shell });
  }

  tube(points: readonly Point[], radius: number, color: string, stroke = .004): void {
    const curve = new THREE.CatmullRomCurve3(points.map(vector));
    this.add(new THREE.TubeGeometry(curve, Math.max(4, points.length * 5), radius, 10), color, stroke);
  }

  oval(center: Point, size: Point, color: string, stroke = .004, roll = 0): void {
    const position = vector(center);
    const geometry = new THREE.SphereGeometry(1, 16, 12);
    geometry.scale(...vector(size).toArray()).rotateZ(roll).translate(...position.toArray());
    this.add(geometry, color, stroke);
  }

  finish(): THREE.Group {
    const group = new THREE.Group();
    group.add(
      new THREE.Mesh(mergeStaticGeometries(this.fill), new THREE.MeshBasicMaterial({ vertexColors: true })),
      new THREE.Mesh(mergeStaticGeometries(this.outline), new THREE.MeshBasicMaterial({ color: ink, side: THREE.BackSide })),
    );
    for (const { geo } of [...this.fill, ...this.outline]) geo.dispose();
    return group;
  }
}

function makeSasumata(): THREE.Group {
  const parts = new PropMesh();
  parts.tube([[.008, .012], [.066, .149]], .010, ivory, .003);
  parts.oval([.008, .012], [.010, .010, .010], ivory, .003);
  parts.tube([[.066, .149], [.525, 1.012]], .010, blue, .003);
  parts.oval([.523, 1.012], [.023, .026, .018], blue);
  const fork: Point[] = [
    [.461, 1.235], [.449, 1.224], [.433, 1.192], [.418, 1.132],
    [.425, 1.071], [.463, 1.028], [.529, 1.010], [.595, 1.023],
    [.650, 1.068], [.680, 1.136], [.692, 1.193], [.714, 1.212],
  ];
  parts.tube(fork, .016, blue, .005);
  parts.oval(fork[0], [.009, .016, .014], blue, .004, -.45);
  parts.oval(fork[fork.length - 1], [.014, .009, .013], blue, .004, .52);
  for (const [x, y] of [[.414, 1.185], [.399, 1.153], [.399, 1.119], [.415, 1.084],
    [.668, 1.066], [.687, 1.102], [.698, 1.141], [.704, 1.175]]) {
    parts.oval([x, y, .006], [.012, .011, .012], blue, .004);
  }
  const staff = parts.finish();
  staff.name = 'Hachiware sasumata';
  return staff;
}

function makeRibbon(): THREE.Group {
  const parts = new PropMesh();
  parts.oval([0, 0, .012], [.017, .022, .014], '#70cee3');
  // Bow loops flare out at the ends. The two tails sit behind the knot.
  const loop = new THREE.Shape();
  loop.moveTo(.009, -.011);
  loop.quadraticCurveTo(.036, -.020, .067, -.030);
  loop.quadraticCurveTo(.080, -.032, .076, -.009);
  loop.quadraticCurveTo(.080, .027, .069, .033);
  loop.quadraticCurveTo(.041, .036, .009, .013);
  loop.closePath();
  const tail = new THREE.Shape();
  tail.moveTo(.005, -.009);
  tail.quadraticCurveTo(.014, -.036, .032, -.079);
  tail.lineTo(.038, -.065);
  tail.lineTo(.054, -.073);
  tail.quadraticCurveTo(.039, -.035, .023, -.012);
  tail.closePath();
  for (const side of [-1, 1]) {
    for (const [shape, z] of [[loop, 0], [tail, -.007]] as const) {
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: .010, bevelEnabled: true, bevelSegments: 2, bevelThickness: .003, bevelSize: .003, curveSegments: 8,
      });
      if (side < 0) geo.rotateY(Math.PI);
      parts.add(geo.translate(0, 0, side < 0 ? z + .010 : z), ribbonBlue, .004);
    }
  }
  const ribbon = parts.finish();
  ribbon.name = 'Hachiware blue ribbon';
  return ribbon;
}

function addFlower(parts: PropMesh, x: number, y: number, z: number, radius: number, color: string): void {
  parts.tube([[0, .417, 0], [x * .55, y - .12, z - .016], [x, y, z]], .005, '#74845b', .002);
  for (let i = 0; i < 5; i++) {
    const angle = i * Math.PI * 2 / 5 + .30;
    parts.oval([x + Math.sin(angle) * radius * .57, y + Math.cos(angle) * radius * .57, z],
      [radius * .43, radius * .53, .012], color, .003, -angle);
  }
  parts.oval([x, y, z + .013], [radius * .32, radius * .32, .010], '#f4b756', .003);
}

function makeVase(): { vase: THREE.Group; ribbon: THREE.Group } {
  const parts = new PropMesh();
  // The lathed rim turns down into the dark interior so the stems sit in the mouth.
  const profile = [
    [0, .007], [.065, .007], [.085, .013], [.102, .037], [.117, .078], [.125, .130],
    [.124, .173], [.113, .222], [.091, .262], [.065, .296], [.051, .326], [.048, .358],
    [.052, .394], [.058, .415], [.057, .433], [.046, .435], [.042, .423], [.041, .401],
    [.037, .362], [.039, .329], [.053, .293], [.078, .252], [.090, .201], [0, .201],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  parts.add(new THREE.LatheGeometry(profile, 48), ivory);
  parts.add(new THREE.LatheGeometry([new THREE.Vector2(.041, .422), new THREE.Vector2(.037, .366),
    new THREE.Vector2(.041, .333), new THREE.Vector2(0, .327)], 32), '#a48069', 0);
  addFlower(parts, -.097, .578, .015, .048, '#ffda72');
  addFlower(parts, .063, .734, .010, .062, '#f6aebc');
  const vase = parts.finish();
  vase.name = 'Hachiware flower vase';
  const ribbon = makeRibbon();
  ribbon.position.set(.029, .384, .047);
  ribbon.rotation.y = .28;
  vase.add(ribbon);
  return { vase, ribbon };
}

// A5 reference silhouettes at 420×440, before fitting. E is the box edge,
// B the ground line and W the head width from the stable typing pose.
const reference = {
  '65': { W: 218.17992, E: 271, B: 416.67, distance: 8.1 },
  '108': { W: 173.67504, E: 259.5, B: 376.67, distance: 9.7 },
};

export class HachiwareDeskProps3D {
  readonly root = new THREE.Group();
  private readonly staff = makeSasumata();
  private readonly vase: THREE.Group;
  private readonly ribbon: THREE.Group;
  private readonly staffMount = new THREE.Group();
  private readonly vaseMount = new THREE.Group();
  private readonly front = new THREE.PerspectiveCamera(22, 420 / 440, .1, 100);
  private readonly point = new THREE.Vector3();
  private readonly staffBase = new THREE.Vector3();
  private readonly vaseBase = new THREE.Vector3();
  private readonly keyboardRight = new THREE.Vector3();
  private readonly projection = new THREE.Matrix4();
  private readonly modelProjection = new THREE.Matrix4();
  private readonly bowBounds = new THREE.Box2();
  private readonly keyboardBounds = new THREE.Box2();
  private readonly sceneBounds = new THREE.Box2();
  private readonly vaseShadow = new THREE.Mesh(new THREE.PlaneGeometry(.33, .204), new THREE.MeshBasicMaterial({
    map: makeSoftShadowTexture(), transparent: true, depthWrite: false, opacity: .55,
  }));
  private readonly staffSize = new THREE.Vector3();
  private readonly vaseSize = new THREE.Vector3();
  private layout: '65' | '108' | undefined;
  private enabled = true;
  private unfold = 0;

  constructor() {
    const { vase, ribbon } = makeVase();
    this.vase = vase;
    this.ribbon = ribbon;
    this.staffMount.add(this.staff);
    this.vaseShadow.rotation.x = -Math.PI / 2;
    this.vaseShadow.position.y = .001;
    this.vaseMount.add(this.vase, this.vaseShadow);
    this.root.name = 'Hachiware desk props';
    this.root.add(this.staffMount, this.vaseMount);
    this.root.visible = false;
  }

  setHidden(hidden: boolean): void {
    this.enabled = !hidden;
    this.root.visible = this.enabled && this.unfold > .003;
  }

  pose(unfold: number): void {
    this.unfold = unfold;
    this.root.visible = this.enabled && unfold > .003;
    // Keep the bases planted as the box opens and closes.
    this.staff.scale.y = this.vaseMount.scale.y = unfold;
    this.staff.scale.x = this.staff.scale.z = Math.sqrt(unfold);
    this.vaseShadow.material.opacity = .55 * unfold;
  }

  private unproject(x: number, y: number, z: number): THREE.Vector3 {
    const point = this.point.set(x / 210 - 1, 1 - y / 220, .5).unproject(this.front);
    return point.sub(this.front.position).multiplyScalar((z - this.front.position.z) / point.z)
      .add(this.front.position);
  }

  private setup(layout: '65' | '108', camera: THREE.PerspectiveCamera, anchor: THREE.Vector3): void {
    if (this.layout === layout) return;
    this.layout = layout;
    const { W, E, B, distance } = reference[layout];
    const elevation = 10 * Math.PI / 180;
    const d = Math.max(distance, (layout === '108' ? 1.98 : 1.56) / (Math.tan(camera.fov * Math.PI / 360) * this.front.aspect));
    this.front.position.set(anchor.x, anchor.y + Math.sin(elevation) * d, anchor.z + Math.cos(elevation) * d);
    this.front.lookAt(anchor);
    this.front.updateMatrixWorld();

    this.staffBase.copy(this.unproject(E - .12 * W, B, -.77));
    const fork = this.unproject(E + .42 * W, B - 1.10 * W, -.77);
    this.staffSize.set((fork.x - this.staffBase.x) / .54, (fork.y - this.staffBase.y) / 1.10,
      (fork.x - this.staffBase.x) / .54);
    this.vaseBase.copy(this.unproject(E + .48 * W, B + .04 * W, .53));
    const rim = this.unproject(E + .61 * W, B - .40 * W, .53);
    this.vaseSize.set((rim.x - this.vaseBase.x) / .13, (rim.y - this.vaseBase.y) / .44,
      (rim.x - this.vaseBase.x) / .13);
  }

  private projectBox(box: THREE.Box3, matrix: THREE.Matrix4, target: THREE.Box2): void {
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        const p = this.point.set(x, y, z).applyMatrix4(matrix);
        target.min.x = Math.min(target.min.x, p.x);
        target.min.y = Math.min(target.min.y, p.y);
        target.max.x = Math.max(target.max.x, p.x);
        target.max.y = Math.max(target.max.y, p.y);
      }
    }
  }

  private projected(object: THREE.Object3D, target: THREE.Box2): THREE.Box2 {
    target.makeEmpty();
    object.traverse((entry) => {
      if (!(entry instanceof THREE.Mesh)) return;
      if (!entry.geometry.boundingBox) entry.geometry.computeBoundingBox();
      this.projectBox(entry.geometry.boundingBox!, this.modelProjection.multiplyMatrices(this.projection, entry.matrixWorld), target);
    });
    return target;
  }

  // Fit the whole desk with a single camera transform. Use the expanded props
  // and fixed swept bounds so typing, left-leaning and folding never move the frame.
  frame(camera: THREE.PerspectiveCamera, board: THREE.Group, anchor: THREE.Vector3,
    is108: boolean, width: number, height: number): void {
    if (width < 2 || height < 2) return;
    const layout = is108 ? '108' : '65';
    this.setup(layout, camera, anchor);
    camera.updateMatrixWorld();
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.staffMount.position.copy(this.staffBase);
    // From the mouse side, the rear prop projects inward. Give its fork
    // additional room beside the ear at that view angle.
    const orbit = this.point.subVectors(camera.position, anchor).normalize();
    this.staffMount.position.x += Math.max(0, -orbit.x) * 1.05;
    this.staffMount.scale.copy(this.staffSize);
    this.vaseMount.position.copy(this.vaseBase);
    this.vase.scale.copy(this.vaseSize);
    this.vaseShadow.scale.set(this.vaseSize.x, this.vaseSize.z, 1);
    const unfold = this.unfold;
    this.pose(1);
    this.root.updateMatrixWorld(true);

    const ribbon = this.bowBounds, keyboard = this.keyboardBounds, union = this.sceneBounds;
    this.projected(this.ribbon, ribbon);
    // The chassis includes the ink edge. Its parent is sampled at the rest
    // position so a keypress can never push the vase sideways.
    const chassis = board.children[0] as THREE.Mesh;
    board.updateMatrix();
    if (!chassis.geometry.boundingBox) chassis.geometry.computeBoundingBox();
    keyboard.makeEmpty();
    this.projectBox(chassis.geometry.boundingBox!, this.modelProjection.multiplyMatrices(this.projection, board.matrix), keyboard);

    // A5's .035W gap, with a floor for the smallest supported acceptance size.
    const widthNdc = this.referenceWidth(camera, reference[layout].W);
    const gap = Math.max(.035 * widthNdc, 11 / width);
    const needed = keyboard.max.x + gap;
    if (ribbon.min.x < needed) {
      // Keep the vase at its ground depth. Solve the horizontal perspective
      // shift from the bow's projected inner edge, then project the full props.
      this.keyboardRight.set(this.vaseBase.x, this.vaseBase.y, this.vaseBase.z).project(camera);
      const delta = needed - ribbon.min.x;
      const ray = this.point.set(this.keyboardRight.x + delta, this.keyboardRight.y, this.keyboardRight.z).unproject(camera);
      const forward = camera.position;
      const x = forward.x + (ray.x - forward.x) * ((this.vaseBase.z - forward.z) / (ray.z - forward.z));
      this.vaseMount.position.x = x;
      this.vaseMount.updateMatrixWorld(true);
    }

    this.projected(this.root, union);
    this.pose(unfold);
    union.union(keyboard);
    // Sweeps of the unchanged model, mouse and the floating key feedback. Use
    // individual volumes to account for the extra depth at oblique angles.
    for (const box of is108 ? swept108 : swept65) this.projectBox(box, this.projection, union);

    const margin = Math.min(13, Math.min(width, height) * .15);
    const padX = 2 * margin / width;
    const padY = 2 * margin / height;
    const zoom = Math.min(1, (2 - 2 * padX) / (union.max.x - union.min.x),
      (2 - 2 * padY) / (union.max.y - union.min.y));
    const x = Math.max(-1 + padX - zoom * union.min.x, Math.min(0, 1 - padX - zoom * union.max.x));
    const y = Math.max(-1 + padY - zoom * union.min.y, Math.min(0, 1 - padY - zoom * union.max.y));
    const matrix = camera.projectionMatrix;
    matrix.elements[0] *= zoom;
    matrix.elements[5] *= zoom;
    matrix.elements[8] -= x;
    matrix.elements[9] -= y;
    camera.projectionMatrixInverse.copy(matrix).invert();
  }

  private referenceWidth(camera: THREE.PerspectiveCamera, width: number): number {
    // The pinhole scale at the pose's reference depth varies with the view.
    return width / 210 * (this.front.position.z / camera.position.length()) * this.front.aspect / camera.aspect;
  }
}

const volume = (min: Point, max: Point) => new THREE.Box3(vector(min), vector(max));
const swept65 = [
  volume([-1.57, -.63, -.86], [1.54, 2.04, .52]), // cat, including the seat and standing pose
  volume([-1.47, -.04, .44], [-.57, .30, 1.46]), // mouse sweep
  volume([-1.20, .17, .76], [1.34, 1.44, 1.36]), // key feedback
];
const swept108 = [
  volume([-1.76, -.63, -.86], [1.54, 2.04, .52]),
  volume([-1.70, -.04, .44], [-.75, .30, 1.46]),
  volume([-1.50, .17, .76], [1.65, 1.44, 1.36]),
];
