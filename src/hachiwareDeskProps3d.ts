import * as THREE from 'three';
import { HACHIWARE } from './catSkins';
import { makeSoftShadowTexture, mergeStaticGeometries, mix, smoothstep } from './keyboard3d';

const ink = HACHIWARE.outlineColor ?? '#412521';
const ribbonBlue = '#5ac4e0';
const ivory = '#fffaf0';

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
  // Use the upright prop in Nagano's 2020-05-15 panel for proportions.
  // The profile coordinates are drawing units (406 is the grip's foot).
  const unit = 1.30 / 236;
  const contour = '#151619';
  const blue = '#80b7e9';
  const gripWhite = '#fffcf7';
  const staff = new THREE.Group();
  staff.name = 'Hachiware sasumata';
  staff.rotation.z = -23 * Math.PI / 180;

  const parts: { geo: THREE.BufferGeometry; color: string }[] = [];
  function addProfile(shape: THREE.Shape, color: string, stroke: number, depth: number): void {
    const rim = new THREE.ExtrudeGeometry(shape, {
      depth, bevelEnabled: true, bevelSize: stroke, bevelThickness: stroke / 2, bevelSegments: 2, curveSegments: 12,
    });
    parts.push({ geo: rim.translate(-623, 406, -depth / 2).scale(unit, unit, unit), color: contour });
    // The dark bevel forms the drawn edge as the camera turns. Color both
    // large faces so the same outline works in normal and mirrored views.
    const faceDepth = depth / 2 + stroke / 2 + .025;
    for (const face of [-faceDepth, faceDepth]) {
      const fill = new THREE.ShapeGeometry(shape, 12).translate(-623, 406, face).scale(unit, unit, unit);
      parts.push({ geo: fill, color });
    }
  }

  // Three pale rounded triangles on each side of each tine in the full
  // panel and close-up. Build them underneath the colored U.
  for (const [x, y, direction] of [
    [590, 196, -1], [588, 210, -1], [587, 225, -1],
    [597, 197, 1], [594, 210, 1], [592, 225, 1],
    [647, 200, -1], [648, 214, -1], [648, 230, -1],
    [652, 199, 1], [653, 215, 1], [652, 233, 1],
  ]) {
    const tooth = new THREE.Shape();
    tooth.moveTo(x, -y - 3.5);
    tooth.quadraticCurveTo(x + 3 * direction, -y - 3, x + 5.3 * direction, -y - .5);
    tooth.quadraticCurveTo(x + 6 * direction, -y + 1, x, -y + 3.5);
    tooth.closePath();
    addProfile(tooth, gripWhite, 1.2, 1.3);
  }

  // An uninterrupted blue silhouette from the curved tips to the tapered
  // shaft, with a deep rounded throat and softly flared heel.
  const body = new THREE.Shape();
  body.moveTo(622, -354);
  body.bezierCurveTo(621, -310, 620, -277, 619, -259);
  body.bezierCurveTo(618, -251, 616, -252, 607, -248);
  body.bezierCurveTo(591, -243, 582, -229, 586, -213);
  body.bezierCurveTo(589, -201, 595, -180, 578, -173);
  body.bezierCurveTo(608, -171, 595, -199, 592, -217);
  body.bezierCurveTo(587, -240, 610, -244, 621, -244);
  body.bezierCurveTo(638, -244, 651, -231, 649, -216);
  body.bezierCurveTo(647, -200, 642, -180, 662, -176);
  body.bezierCurveTo(647, -186, 654, -207, 654, -219);
  body.bezierCurveTo(655, -239, 644, -250, 633, -252);
  body.bezierCurveTo(625, -252, 626, -252, 626, -265);
  body.bezierCurveTo(626, -300, 626, -324, 625, -354);
  body.closePath();
  addProfile(body, blue, 2.1, 3.0);

  const grip = new THREE.Shape();
  grip.moveTo(622, -356);
  grip.quadraticCurveTo(620.5, -382, 622, -400);
  grip.quadraticCurveTo(622, -405, 625, -403.5);
  grip.quadraticCurveTo(626.5, -402.5, 626, -398.5);
  grip.quadraticCurveTo(624.8, -379, 625, -356);
  grip.closePath();
  addProfile(grip, gripWhite, 1.8, 3.0);

  staff.add(new THREE.Mesh(mergeStaticGeometries(parts), new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide,
  })));
  for (const { geo } of parts) geo.dispose();
  return staff;
}

function makeRibbon(): THREE.Group {
  const parts = new PropMesh();
  parts.oval([0, 0, .014], [.015, .017, .012], '#7ed9ed', .008);
  // Flat, flared loops sit in front of the neck. The two short tails
  // separate below the knot so their forked ends stay readable at 70%.
  const loop = new THREE.Shape();
  loop.moveTo(.010, -.013);
  loop.quadraticCurveTo(.037, -.016, .064, -.025);
  loop.quadraticCurveTo(.074, -.029, .073, -.014);
  loop.lineTo(.073, .021);
  loop.quadraticCurveTo(.071, .031, .061, .028);
  loop.quadraticCurveTo(.034, .023, .010, .011);
  loop.closePath();
  const tail = new THREE.Shape();
  tail.moveTo(.004, -.007);
  tail.quadraticCurveTo(.014, -.033, .030, -.076);
  tail.lineTo(.038, -.065);
  tail.lineTo(.053, -.068);
  tail.quadraticCurveTo(.036, -.037, .022, -.010);
  tail.closePath();
  for (const side of [-1, 1]) {
    for (const [shape, z] of [[loop, 0], [tail, -.008]] as const) {
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: .010, bevelEnabled: true, bevelSegments: 2, bevelThickness: .002, bevelSize: .002, curveSegments: 8,
      });
      if (side < 0) geo.rotateY(Math.PI);
      parts.add(geo.translate(0, 0, side < 0 ? z + .010 : z), ribbonBlue, .009);
    }
    parts.tube([[.019 * side, -.004, .013], [.031 * side, -.005, .013], [.043 * side, -.008, .013]],
      .002, '#377b9d', 0);
  }
  const ribbon = parts.finish();
  ribbon.name = 'Hachiware blue ribbon';
  return ribbon;
}

function makeFlower(x: number, y: number, z: number, radius: number, color: string): THREE.Group {
  const parts = new PropMesh();
  parts.tube([[0, .382, 0], [x * .64, y - .104, z - .012], [x, y, z]], .004, '#82724c', .003);
  for (let i = 0; i < 5; i++) {
    const angle = i * Math.PI * 2 / 5;
    parts.oval([x + Math.sin(angle) * radius * .54, y + Math.cos(angle) * radius * .54, z],
      [radius * .39, radius * .45, .013], color, .007, -angle);
  }
  parts.oval([x, y, z + .015], [radius * .24, radius * .24, .010], '#f4c465', .004);
  return parts.finish();
}

function makeVase(): { vase: THREE.Group; ribbon: THREE.Group } {
  const parts = new PropMesh();
  // A rounded, broad belly with a nearly flat base, a tucked shoulder and
  // a flared rim. The internal lip is visible independently of the stems.
  const profile = [
    [0, .008], [.068, .008], [.085, .012], [.101, .029], [.115, .059], [.122, .093], [.123, .127],
    [.120, .162], [.111, .200], [.096, .235], [.076, .267], [.060, .293], [.050, .317], [.047, .343],
    [.048, .373], [.053, .403], [.056, .418], [.055, .432], [.048, .437], [.040, .429], [.037, .419],
    [.035, .370], [.037, .326], [.051, .293], [.073, .253], [.089, .204], [0, .204],
  ].map(([r, y]) => new THREE.Vector2(r, y * .925));
  parts.add(new THREE.LatheGeometry(profile, 48), ivory, .010);
  parts.add(new THREE.LatheGeometry([new THREE.Vector2(.038, .391), new THREE.Vector2(.033, .342),
    new THREE.Vector2(.039, .303), new THREE.Vector2(0, .298)], 32), '#927761', 0);

  const vase = new THREE.Group();
  vase.name = 'Hachiware flower vase';
  const body = parts.finish();
  body.name = 'Vase body';
  const yellow = makeFlower(-.109, .537, .026, .051, '#ffdc75');
  yellow.name = 'Vase yellow flower';
  const pink = makeFlower(.053, .691, .019, .078, '#f5a8bd');
  pink.name = 'Vase pink flower';
  const ribbon = makeRibbon();
  ribbon.position.set(.029, .396, .090);
  ribbon.rotation.y = .14;
  vase.add(body, yellow, pink, ribbon);
  return { vase, ribbon };
}

// A5 reference silhouettes at 420×440, before fitting. The revised box
// supplies its own outer edge and ground line in the same projection.
const reference = {
  '65': { W: 218.17992, left: 8, distance: 8.1 },
  '108': { W: 173.67504, left: 19.33, distance: 9.7 },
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
  private readonly coreLeft = new THREE.Vector3();
  private readonly clearancePoint = new THREE.Vector3();
  private readonly projection = new THREE.Matrix4();
  private readonly modelProjection = new THREE.Matrix4();
  private readonly bowBounds = new THREE.Box2();
  private readonly keyboardBounds = new THREE.Box2();
  private readonly sceneBounds = new THREE.Box2();
  private readonly coreBounds = new THREE.Box2();
  private readonly cartonProjection = new THREE.Box2();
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

  private setup(layout: '65' | '108', camera: THREE.PerspectiveCamera, anchor: THREE.Vector3,
    carton: THREE.Box3): void {
    if (this.layout === layout) return;
    this.layout = layout;
    const { W, left, distance } = reference[layout];
    const elevation = 10 * Math.PI / 180;
    const d = Math.max(distance, (layout === '108' ? 1.98 : 1.56) / (Math.tan(camera.fov * Math.PI / 360) * this.front.aspect));
    this.front.position.set(anchor.x, anchor.y + Math.sin(elevation) * d, anchor.z + Math.cos(elevation) * d);
    this.front.lookAt(anchor);
    this.front.updateMatrixWorld();
    this.projection.multiplyMatrices(this.front.projectionMatrix, this.front.matrixWorldInverse);
    const projectedCarton = this.cartonProjection.makeEmpty();
    this.projectBox(carton, this.projection, projectedCarton);
    const E = (projectedCarton.max.x + 1) * 210;
    const B = (1 - projectedCarton.min.y) * 220;

    // Give the sampled front envelope spare room for a rapid direction
    // change while the body spring is still following the previous input.
    this.coreLeft.copy(this.unproject(left - 6, B - .7 * W, .43));
    // The wider fork retains the source proportions. Tuck the pale grip
    // behind the carton and inward so the desk does not leave a wide gap.
    this.staffBase.copy(this.unproject(E - .26 * W, B - .02 * W, -.94));
    // Align the prop's profile with the reference image plane. Its depth and
    // camera-normal radius still render normally from an oblique view.
    const z = -this.point.copy(this.staffBase).applyMatrix4(this.front.matrixWorldInverse).z;
    const unitsPerWidth = 2 * z / this.front.projectionMatrix.elements[5] * W / 440;
    this.staffSize.setScalar(unitsPerWidth);
    this.staffMount.quaternion.copy(this.front.quaternion);
    const vaseGroundY = this.unproject(E + .48 * W, B + .04 * W, .53).y;
    // The front of the round foot projects lower than its pivot.
    this.vaseBase.copy(this.unproject(E + .48 * W, B + .02 * W, .53));
    const rim = this.unproject(E + .61 * W, B - .40 * W, .53);
    const depthScale = (rim.x - this.vaseBase.x) / .13;
    this.vaseSize.set(depthScale * 1.085, (rim.y - vaseGroundY) / .44, depthScale);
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

  private projectGeometry(geometry: THREE.BufferGeometry, modelMatrix: THREE.Matrix4, target: THREE.Box2): void {
    const matrix = this.modelProjection.multiplyMatrices(this.projection, modelMatrix);
    const positions = geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const p = this.point.fromBufferAttribute(positions, i).applyMatrix4(matrix);
      target.min.x = Math.min(target.min.x, p.x);
      target.min.y = Math.min(target.min.y, p.y);
      target.max.x = Math.max(target.max.x, p.x);
      target.max.y = Math.max(target.max.y, p.y);
    }
  }

  private projected(object: THREE.Object3D, target: THREE.Box2): void {
    target.makeEmpty();
    object.traverse((entry) => {
      if (entry instanceof THREE.Mesh) this.projectGeometry(entry.geometry, entry.matrixWorld, target);
    });
  }

  // Fit the whole desk with a single camera transform. Use the expanded props
  // and fixed swept bounds so typing, left-leaning and folding never move the frame.
  // `blend` eases the fit in and out (0 = plain projection, 1 = fully fitted).
  frame(camera: THREE.PerspectiveCamera, board: THREE.Group, anchor: THREE.Vector3,
    carton: THREE.Box3, is108: boolean, width: number, height: number, blend = 1): void {
    if (width < 2 || height < 2) return;
    const layout = is108 ? '108' : '65';
    this.setup(layout, camera, anchor, carton);
    camera.updateMatrixWorld();
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.staffMount.position.copy(this.staffBase);
    // From the mouse side, the rear prop projects inward. Give its fork
    // additional room beside the ear at that view angle.
    const sideView = this.point.subVectors(camera.position, anchor).normalize().x;
    this.staffMount.position.x += Math.max(0, -sideView) * 1.14;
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
    keyboard.makeEmpty();
    this.projectGeometry(chassis.geometry, board.matrix, keyboard);

    // A5's .035W gap, with a floor for the smallest supported acceptance size.
    const widthNdc = this.referenceWidth(camera, reference[layout].W);
    const gap = Math.max(.035 * widthNdc, 12.5 / width);
    const needed = keyboard.max.x + gap;
    for (let pass = 0; pass < 2 && ribbon.min.x < needed; pass++) {
      // Translate the entire prop in world X at the bow's depth. Recheck
      // the projected inner edge to account for perspective on a side view.
      const bow = this.ribbon.getWorldPosition(this.clearancePoint);
      const bowDepth = bow.z;
      const projectedBow = bow.project(camera);
      const ray = this.point.set(projectedBow.x + needed - ribbon.min.x, projectedBow.y, projectedBow.z).unproject(camera);
      const forward = camera.position;
      const x = forward.x + (ray.x - forward.x) * ((bowDepth - forward.z) / (ray.z - forward.z));
      this.vaseMount.position.x += x - this.ribbon.matrixWorld.elements[12];
      this.vaseMount.updateMatrixWorld(true);
      this.projected(this.ribbon, ribbon);
    }

    this.projected(this.root, union);
    this.pose(unfold);
    union.union(keyboard);
    this.projectBox(carton, this.projection, union);
    // Sweeps of the unchanged model, mouse and the floating key feedback. Use
    // individual volumes to account for the extra depth at oblique angles.
    const swept = this.coreBounds.makeEmpty();
    for (const box of is108 ? swept108 : swept65) this.projectBox(box, this.projection, swept);
    // The carton/character/key-feedback volumes overestimate the front
    // width. Use the sampled A5 left edge head-on, retaining the swept
    // volume as the view turns and reveals more of the desk's depth.
    const sampledLeft = this.point.copy(this.coreLeft).project(camera).x;
    swept.min.x = mix(sampledLeft, Math.min(sampledLeft, swept.min.x), smoothstep(0, .33, Math.abs(sideView)));
    union.union(swept);

    const margin = Math.min(13, Math.min(width, height) * .15);
    const padX = 2 * margin / width;
    const padY = 2 * margin / height;
    const zoom = mix(1, Math.min(1, (2 - 2 * padX) / (union.max.x - union.min.x),
      (2 - 2 * padY) / (union.max.y - union.min.y)), blend);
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
  volume([-1.57, -.63, -.86], [1.54, 2.04, .52]), // cat, across seated and standing poses
  volume([-1.47, -.04, .44], [-.57, .30, 1.46]), // mouse sweep
  volume([-1.20, .17, .76], [1.34, 1.44, 1.36]), // key feedback
];
const swept108 = [
  volume([-1.76, -.63, -.86], [1.54, 2.04, .52]),
  volume([-1.70, -.04, .44], [-.75, .30, 1.46]),
  volume([-1.50, .17, .76], [1.65, 1.44, 1.36]),
];
