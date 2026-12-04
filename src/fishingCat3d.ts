import * as THREE from 'three';
import { TUDOU, type CatSkinConfig } from './catSkins';
import { ease, type FishingLoop } from './fishing';
import { LonghairModel3D } from './longhair3d';
import { createCatBodyProfile, createCatEarGeometry, createCleanLimb, HEAD_CY,
  LONGHAIR_TAIL_REST, makePlushPawGeo, sampleCatBodyRadius, SHORTHAIR_TAIL_REST, Z_SCALE } from './sculptedCatRig3d';

const body = createCatBodyProfile().getSpacedPoints(360);
const ear = createCatEarGeometry();
const pawGeometry = makePlushPawGeo();

export class FishingCat3D {
  readonly root = new THREE.Group();
  readonly paw = new THREE.Vector3();
  private readonly head = new THREE.Group();
  private readonly model: LonghairModel3D;
  private readonly feet: THREE.Mesh[] = [];
  private readonly curve = new THREE.QuadraticBezierCurve3();
  private readonly tail;
  private readonly tailCurve: THREE.CatmullRomCurve3;
  private readonly tailRest: readonly THREE.Vector3[];
  private readonly collar?: ReturnType<LonghairModel3D['createTudouCollar']>;
  private readonly baseYaw = -.35;

  constructor(skin: CatSkinConfig) {
    const short = skin.id === TUDOU.id;
    this.model = new LonghairModel3D((height) => sampleCatBodyRadius(body, height), Z_SCALE, HEAD_CY, ear, short);
    this.model.setSkin(skin);
    this.root.add(this.model.body, this.head);
    this.head.add(this.model.head);
    for (const [i, model] of this.model.ears.entries()) {
      const side = i === 0 ? -1 : 1;
      const pivot = new THREE.Group();
      pivot.position.set(side * .365, short ? .47 : .38, -.065);
      pivot.rotation.set(-.06, 0, -side * .06);
      pivot.add(model);
      this.head.add(pivot);
    }
    if (short) {
      this.collar = this.model.createTudouCollar();
      this.root.add(this.collar.mesh);
    }
    for (const leg of this.model.forelegs) this.root.add(leg.mesh);
    for (let i = 0; i < 4; i += 1) {
      const foot = new THREE.Mesh(pawGeometry, this.model.limbMaterial);
      this.root.add(foot);
      this.feet.push(foot);
    }
    this.tailRest = short ? SHORTHAIR_TAIL_REST : LONGHAIR_TAIL_REST;
    this.tailCurve = new THREE.CatmullRomCurve3(this.tailRest.map((p) => p.clone()));
    this.tail = createCleanLimb(this.root, { segments: 24, radial: 10, fill: this.model.tailMaterial, capStart: false, surfaceNormals: short });
  }

  headFraction(camera: THREE.Camera): number {
    const [, top, , bottom] = this.model.projectHead(camera);
    return bottom - top;
  }

  pose(loop: Pick<FishingLoop, 'phase' | 'age' | 'time'>, fishing: boolean, gaze: number, down: number, swipe: number, order: number): void {
    const { phase, age, time } = loop;
    const short = this.model.shorthair;
    const breathing = Math.sin(time * 2.05 + order * 1.5) * .011;
    const raise = phase === 'reel' && fishing ? Math.sin(Math.PI * ease(age / 1.98)) : 0;
    const flick = phase === 'cast' && fishing ? Math.sin(Math.PI * ease(age / 1.35)) : 0;
    const tug = raise + flick * .52;
    this.root.rotation.set(-.13 + swipe * .09, this.baseYaw + gaze * .16, .02 - tug * .075, 'YXZ');
    this.head.position.set(.018 * gaze, HEAD_CY + breathing + tug * .037 - swipe * .06, .04 * swipe);
    this.head.rotation.set(.17 * down - tug * .19 + swipe * .12, gaze * .35, -.04 * gaze, 'YXZ');
    this.model.deform(this.head, { x: gaze * .055, z: .06 * swipe - .08 * tug, squash: .04 * swipe, bellySwell: breathing }, 0);
    this.collar?.update();
    const blinkTime = (time + order * 1.36) % 4.8;
    const blink = blinkTime < .15 ? Math.sin(blinkTime / .15 * Math.PI) : 0;
    this.model.pose(1 - blink, gaze * .78, -down * .66, swipe * .13);

    for (let i = 0; i < 2; i += 1) {
      const side = i * 2 - 1;
      const foot = this.feet[i];
      const gesture = i === 0 ? swipe : 0;
      const usingRod = fishing && i === 0;
      foot.position.set(side * .32 - .13 * gesture, .12 + (usingRod ? .51 + tug * .34 : 0) + gesture * .035,
        .68 + (usingRod ? .055 : 0) + gesture * .73);
      foot.scale.set(.146, .112, .164);
      foot.rotation.set(-tug * .55 + gesture * .26, side * .12, 0);
      if (usingRod) this.paw.copy(foot.position).add(new THREE.Vector3(-.065, .055, .085));
      const back = this.feet[i + 2];
      back.position.set(side * .55, .11, .28);
      back.scale.set(.182, .113, .195);
      this.curve.v0.set(side * .29, short ? .87 : .83, .35);
      this.curve.v2.copy(foot.position);
      this.curve.v1.copy(this.curve.v0).lerp(this.curve.v2, .54);
      this.curve.v1.z += usingRod ? .14 : .055;
      const arm = this.model.forelegs[i];
      arm.update((t, out) => this.curve.getPoint(t, out), (t) => .157 - t * .037);
      if (short) arm.mesh.geometry.computeVertexNormals();
    }
    for (const [i, point] of this.tailCurve.points.entries()) {
      const along = i / (this.tailRest.length - 1);
      point.copy(this.tailRest[i]);
      point.x = -point.x * .79 + .10 * along * Math.sin(time * 2.1 - along * 2);
      point.y *= .59;
      point.y += swipe * along * .09;
    }
    this.tail.update((t, out) => this.tailCurve.getPoint(t, out), (t) => short
      ? .119 + .044 * Math.sin(Math.PI * t) : .115 + .086 * Math.sin(Math.PI * t) ** 1.4);
    this.root.updateMatrix();
    this.paw.applyMatrix4(this.root.matrix);
  }
}
