import * as THREE from 'three';
import { HACHIWARE, TUDOU, type CatSkinConfig } from './catSkins';
import { ease, type FishingLoop } from './fishing';
import type { HeadBounds } from './screenEdgePeek';
import { hachiwarePawRest, HachiwareModel3D } from './hachiware3d';
import { LonghairModel3D } from './longhair3d';
import { createCatBodyProfile, createCatEarGeometry, createCleanLimb, HEAD_CY,
  LONGHAIR_TAIL_REST, makePlushPawGeo, sampleCatBodyRadius, SHORTHAIR_TAIL_REST, Z_SCALE } from './sculptedCatRig3d';

const body = createCatBodyProfile().getSpacedPoints(360);
const ear = createCatEarGeometry();
const pawGeometry = makePlushPawGeo();

type FishingPose = Pick<FishingLoop, 'phase' | 'age' | 'time'>;

export interface FishingActor {
  root: THREE.Group;
  paw: THREE.Vector3;
  headFraction(camera: THREE.Camera): number;
  /** 头部在视口中的包围盒（0..1 分数坐标），供台词气泡锚定头顶。 */
  headBounds(camera: THREE.Camera): HeadBounds;
  pose(loop: FishingPose, fishing: boolean, gaze: number, down: number, swipe: number, order: number): void;
}

export class FishingCat3D implements FishingActor {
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

  headBounds(camera: THREE.Camera): HeadBounds {
    return this.model.projectHead(camera);
  }

  pose(loop: FishingPose, fishing: boolean, gaze: number, down: number, swipe: number, order: number): void {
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

export class FishingHachiware3D implements FishingActor {
  private readonly model = new HachiwareModel3D(HACHIWARE);
  readonly root = this.model.root;
  readonly paw = new THREE.Vector3();
  private readonly wrist = new THREE.Vector3();

  setOutfit(outfit?: string | null, hideHeld = false): void {
    this.model.setHeldPropsHidden(hideHeld);
    this.model.setOutfit(outfit);
  }

  headFraction(camera: THREE.Camera): number {
    const [, top, , bottom] = this.model.projectHead(camera);
    return bottom - top;
  }

  headBounds(camera: THREE.Camera): HeadBounds {
    return this.model.projectHead(camera);
  }

  pose({ phase, age, time }: FishingPose, fishing: boolean, gaze: number, down: number, swipe: number): void {
    // Small backward windup, short forward cast, then two paws brace the pull.
    const windup = phase === 'cast' && fishing ? ease(age / .42) * (1 - ease((age - .44) / .24)) : 0;
    const cast = phase === 'cast' && fishing ? ease((age - .47) / .16) * (1 - ease((age - .70) / .47)) : 0;
    const bite = phase === 'bite' && fishing ? ease(age / .11) * (1 - ease((age - .42) / .33)) : 0;
    const pull = phase === 'reel' && fishing ? ease(age / .32) * (1 - ease((age - 1.25) / .65)) : 0;
    const reel = pull * Math.sin(age * 17);
    const breathing = Math.sin(time * 2.4) * .012;
    this.root.rotation.set(-.34 + .15 * cast - .14 * pull, -.37 + .09 * gaze, -.045 + .09 * windup + .12 * pull, 'YXZ');
    this.model.poseHead(
      { x: -.08 * cast + .09 * pull, z: .19 * cast - .14 * pull, squash: .26 * bite + breathing },
      { pitch: .14 * down - .16 * bite - .19 * pull, yaw: .31 * gaze, roll: -.07 * gaze + .14 * windup }, 0);
    const blink = (time + .65) % 4.2;
    const open = blink < .13 && bite < .1 ? 1 - Math.sin(blink / .13 * Math.PI) : 1;
    const expression = phase === 'bite' && fishing ? 'surprise' : phase === 'rest' && age < 2.1 ? 'smile'
      : fishing || swipe > .25 ? 'focused' : 'neutral';
    this.model.poseFace(expression, open, gaze * .55, -.58 * down + .70 * bite, 0, .8 * bite + .36 * pull);

    this.model.setPawsBusy(fishing || swipe > .001);
    const grip = fishing ? 1 : 0;
    hachiwarePawRest(-1, this.wrist);
    this.wrist.x += .22 * grip - .09 * cast;
    this.wrist.y += -.12 * grip + .19 * windup - .055 * cast + .19 * pull + .028 * reel;
    this.wrist.z += .18 * grip + .15 * cast + .32 * swipe;
    this.model.reachArm(0, this.wrist, .035 + .15 * windup);
    this.paw.copy(this.wrist);
    hachiwarePawRest(1, this.wrist);
    this.wrist.x -= .84 * pull + .40 * windup;
    this.wrist.y += .14 * windup + .15 * pull - .048 * reel;
    this.wrist.z += .48 * pull + .38 * windup;
    this.model.reachArm(1, this.wrist, .035 + .09 * pull);
    this.model.poseFeet(0, 0, .32 * pull);
    this.model.wagTail(time, .22 + .68 * bite + .4 * pull, .24 + .56 * pull);
    this.root.updateMatrix();
    this.paw.applyMatrix4(this.root.matrix);
  }
}
