import * as THREE from 'three';
import type { CatSkinConfig } from './catSkins';
import { makeDizzyStars, positionDizzyStars } from './dizzyStars3d';
import { HeadPatSwat } from './headPatSwat';
import { approach, clamp, mix, smoothstep, type KeyboardAndMouse3D } from './keyboard3d';
import { SculptedCatActor3D, type SculptedActorParts } from './pawHandoff3d';
import { hangingFrontPaw, orientPickupFoot, placePickedUpCat, poseCarriedHindPaws, type PickupPose } from './petPickup3d';

type Side = -1 | 1;

const STRIKE_SECONDS = 0.085;
const KEY_TAP_SECONDS = 0.135;
const RETURN_SECONDS = 0.19;
const TRANSITION_SECONDS = 1.48;
const MODIFIERS = new Set(['lshift', 'rshift', 'lctrl', 'rctrl', 'lalt', 'ralt', 'lwin', 'rwin']);

interface KeyStroke {
  id: string;
  side: Side;
  x: number;
  modifier: boolean;
  tail: boolean;
  at: number;
  upAt: number | null;
}

export interface DuoVisuals {
  star: THREE.Texture;
  sleep: THREE.Texture;
  anger: THREE.Texture;
  contact: THREE.Texture;
  headset: THREE.Group;
  plainCollar: { mesh: THREE.Mesh; update(): void } | null;
  bellCollar: THREE.Group;
}

interface DuoFrame {
  now: number;
  dt: number;
  camera: THREE.Camera;
  eyesClosed: boolean;
  reducedMotion: boolean;
  dizzy: number;
  dizzyAge: number;
  mouseActive: boolean;
  cursors: readonly (THREE.Vector2 | null)[] | null;
  collarsOn: boolean;
  pickup: PickupPose;
}

type SwatPose = ReturnType<HeadPatSwat['pose']>;

interface ActorStage {
  x: number;
  scale: number;
  stride: number;
  touch: number;
}

function makeSprite(parent: THREE.Group, map: THREE.Texture, order: number): THREE.Sprite {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: false }));
  sprite.visible = false;
  sprite.renderOrder = order;
  parent.add(sprite);
  return sprite;
}

class TypingPaw {
  stroke: KeyStroke | null = null;
  readonly position = new THREE.Vector3();
  readonly from = new THREE.Vector3();
  startedAt = 0;

  constructor(readonly side: Side) {
    this.position.set(side * 0.19, 0.15, 0.69);
  }

  reach(stroke: KeyStroke, now: number): void {
    this.stroke = stroke;
    this.startedAt = now;
    this.from.copy(this.position);
  }
}

class TypingCat3D extends SculptedCatActor3D {
  readonly paws = [new TypingPaw(-1), new TypingPaw(1)];
  private readonly pads: THREE.Mesh[];
  private readonly home = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly arm = new THREE.QuadraticBezierCurve3();
  private readonly gaze = new THREE.Vector2();
  private lastActive = 0;
  private petUntil = -Infinity;
  private petX = 0;
  private sleepAmt = 0;
  private sleepAt = -Infinity;
  private readonly stars: THREE.Sprite[];
  private readonly zzz: THREE.Sprite;
  private readonly anger: THREE.Sprite;
  private readonly headset: THREE.Group;
  private readonly collar: THREE.Object3D | null;
  private readonly tailCurve: THREE.CatmullRomCurve3;
  private readonly tailParts: SculptedActorParts;
  private tailStroke: KeyStroke | null = null;

  constructor(parts: SculptedActorParts, readonly side: Side, headHeight: number, shadow: THREE.Mesh,
    hindPaws: readonly THREE.Mesh[], private readonly visuals: DuoVisuals, effects: THREE.Group) {
    super(parts, headHeight, shadow, hindPaws, side);
    this.tailParts = parts;
    this.root.scale.setScalar(0.77);
    this.root.rotation.y = -side * 0.17;
    this.stars = makeDizzyStars(effects, visuals.star);
    this.zzz = makeSprite(effects, visuals.sleep, 44);
    this.anger = makeSprite(effects, visuals.anger, 45);
    this.headset = visuals.headset.clone();
    this.head.add(this.headset);
    this.collar = this.model.shorthair ? visuals.plainCollar?.mesh ?? null : visuals.bellCollar;
    if (this.collar) this.move(this.collar, this.root);
    this.tailCurve = new THREE.CatmullRomCurve3(parts.tailRest.map((point) => point.clone()));
    this.pads = hindPaws.map((template) => {
      const pad = template.clone();
      pad.material = this.model.limbMaterial;
      pad.scale.set(0.149, 0.083, 0.152);
      pad.visible = false;
      this.root.add(pad);
      return pad;
    });
  }

  reach(stroke: KeyStroke, now: number, replace: boolean): void {
    if (stroke.tail) {
      if (replace || !this.tailStroke) this.tailStroke = stroke;
      return;
    }
    if (this.paws.some((paw) => paw.stroke === stroke)) return;
    const inner = this.side < 0 ? 1 : 0;
    const preferInner = this.side * stroke.x < 0.52;
    const preferred = this.paws[preferInner ? inner : 1 - inner];
    const other = this.paws[preferInner ? 1 - inner : inner];
    const available = [preferred, other].find((paw) => !paw.stroke || (replace && paw.stroke.upAt !== null));
    // Each cat can reach two keys. Retain a held modifier when faster taps contend for the other paw.
    const replaceable = replace ? [preferred, other]
      .filter((paw) => paw.stroke && !paw.stroke.modifier)
      .sort((a, b) => a.startedAt - b.startedAt)[0] : undefined;
    (available ?? replaceable)?.reach(stroke, now);
  }

  clear(): void {
    this.gaze.set(0, 0);
    this.tailStroke = null;
    for (const paw of this.paws) paw.stroke = null;
  }

  wake(now: number): void {
    this.lastActive = now;
  }

  get isAsleep(): boolean {
    return this.sleepAmt > 0.45;
  }

  pet(now: number, x: number): void {
    this.petUntil = now + 0.38;
    this.aim(x);
    this.wake(now);
  }

  aim(x: number): void {
    this.petX = clamp(x * 2.5, -1, 1);
  }

  stopPetting(): void {
    this.petUntil = -Infinity;
  }

  isPetting(now: number): boolean {
    return now < this.petUntil;
  }

  hit(ray: THREE.Raycaster): THREE.Intersection | undefined {
    this.root.updateWorldMatrix(true, true);
    return ray.intersectObjects(this.model.hitMeshes, false)[0] ?? ray.intersectObject(this.model.body, false)[0];
  }

  headHit(hit: THREE.Intersection): boolean {
    return hit.object !== this.model.body && this.root.worldToLocal(this.target.copy(hit.point)).y >= 1.12;
  }

  projectHead(camera: THREE.Camera) {
    return this.model.projectHead(camera);
  }

  contactPoint(out: THREE.Vector3): THREE.Vector3 {
    return this.model.swatPaw.contactPoint(out);
  }

  setSkin(skin: CatSkinConfig): void {
    this.model.setSkin(skin);
  }

  update(desk: KeyboardAndMouse3D, frame: DuoFrame, stage: ActorStage, glance: number, swat: SwatPose,
    cursor: THREE.Vector2 | null): void {
    const { now, dt, eyesClosed, camera, reducedMotion, dizzy, dizzyAge, pickup } = frame;
    const { model } = this;
    const offset = desk.getLayoutId() === '108' ? 0.79 : 0.69;
    this.root.position.set(stage.x, stage.stride * 0.045, mix(0.12, -0.02, smoothstep(0.77, 0.90, stage.scale)));
    this.root.scale.setScalar(stage.scale);
    const turn = -this.side * (0.17 + stage.touch * 0.09) * (1 - smoothstep(0.78, 0.90, stage.scale));
    const carry = this.side < 0 ? 0.91 : 1.04;
    this.root.rotation.set(pickup.pitch * carry, turn, pickup.roll * carry, 'YXZ');
    placePickedUpCat(this.root, this.shadow, pickup, carry);
    poseCarriedHindPaws(this.hindPaws, model.shorthair, pickup.relax);
    const active = this.paws.find((paw) => paw.stroke && !paw.stroke.modifier) ?? this.paws.find((paw) => paw.stroke);
    const petting = !swat && !eyesClosed && dizzy <= 0 && this.isPetting(now);
    const mouse = this.side < 0 && frame.mouseActive && !eyesClosed && !swat && dizzy <= 0 && pickup.amount < 0.03;
    const wantsSleep = !eyesClosed && !active && this.tailStroke === null && !mouse && !swat && !petting && dizzy <= 0 &&
      now - this.lastActive > (model.shorthair ? 20 : 28);
    if (!wantsSleep) this.sleepAt = -Infinity;
    else if (this.sleepAt === -Infinity) this.sleepAt = now;
    this.sleepAmt = mix(this.sleepAmt, wantsSleep ? 1 : 0, approach(wantsSleep ? 1.7 : 7.8, dt));
    const sleep = this.sleepAmt;
    let lookX = active?.stroke ? clamp((active.stroke.x - this.side * offset) * 2.0, -0.68, 0.68) : -this.side * 0.08;
    const restGazeY = active ? -0.52 : -0.09;
    let lookYOffset = 0;
    const tracking = cursor && (swat || (!active && !this.tailStroke && !petting));
    if (tracking) {
      const head = this.root.localToWorld(this.target.set(0, this.headHeight, 0)).project(camera);
      lookX = Math.tanh((cursor.x - head.x) * 1.45);
      lookYOffset = Math.tanh((cursor.y - head.y) * 1.35) - restGazeY;
    }
    const follow = approach(11, dt);
    this.gaze.x = mix(this.gaze.x, lookX, follow);
    this.gaze.y = mix(this.gaze.y, lookYOffset, follow);
    const partner = swat ? 0 : Math.max(glance, stage.touch);
    const petGaze = petting || (swat && !tracking) ? this.petX * 0.6 : 0;
    const gazeX = (mix(this.gaze.x, -this.side * 0.86, partner) + petGaze) * (1 - dizzy);
    const gazeYOffset = this.gaze.y * (1 - partner) * (1 - dizzy);
    const breath = Math.sin(now * mix(2.1, 1.25, sleep) + this.side) * (0.011 + sleep * 0.012);
    const sway = dizzy > 0 && !reducedMotion ? Math.sin(dizzyAge * (model.shorthair ? 11 : 15) + this.side) * dizzy : 0;
    const nuzzle = petting ? (reducedMotion ? this.petX * 0.12 : Math.sin(now * 7.0) * 0.14 + this.petX * 0.10) : 0;
    const crouch = swat?.crouch ?? 0;
    const wakePitch = (active ? 0.095 : -0.04) - gazeYOffset * 0.14 +
      sleep * (model.shorthair ? 0.38 : 0.23) + dizzy * 0.10 - (petting ? 0.08 : 0);
    const pitch = eyesClosed ? 0.08 : mix(wakePitch, 0.11, pickup.relax * 0.75);
    this.head.position.set(nuzzle * 0.55 + sway * 0.11, this.headHeight + breath - sleep * (model.shorthair ? 0.28 : 0.20) - crouch * 0.11,
      sleep * (model.shorthair ? 0.26 : 0.16) + (petting ? 0.05 : 0));
    this.head.rotation.set(pitch, gazeX * 0.37,
      -this.side * (glance + stage.touch) * 0.084 + nuzzle + sway * 0.23 + this.side * sleep * 0.12, 'YXZ');
    model.deform(this.head, { x: sway * 0.10, z: sleep * 0.11 + crouch * 0.1, squash: sleep * 0.18 + crouch * 0.07 - breath, bellySwell: breath }, sleep, pickup.relax);
    const blink = (now + (this.side < 0 ? 0.4 : 2.15)) % 4.8;
    const eyeOpen = petting ? 0.12 : swat || blink >= 0.14 ? 1 : 1 - Math.sin(blink / 0.14 * Math.PI);
    model.pose(eyesClosed ? 0 : mix(eyeOpen * (1 - clamp(sleep * 1.9, 0, 1)), 0.92, dizzy), gazeX, restGazeY + gazeYOffset,
      swat?.anger ?? 0, dizzy > 0 ? { weight: dizzy, phase: reducedMotion ? 0 : dizzyAge * 4 + this.side * 0.6 } : undefined);
    this.headset.visible = this.visuals.headset.visible;
    this.headset.position.copy(this.visuals.headset.position);
    this.headset.scale.copy(this.visuals.headset.scale);
    if (this.collar) {
      this.collar.visible = frame.collarsOn;
      if (frame.collarsOn) {
        if (model.shorthair) this.visuals.plainCollar?.update();
        else {
          this.collar.position.set(0, 1.16 - sleep * 0.19 - crouch * 0.06, 0.065 + sleep * 0.12);
          this.collar.scale.set(0.86, 1, 0.86);
          this.collar.rotation.set(pitch * 0.22, 0, 0);
        }
      }
    }

    this.root.updateWorldMatrix(true, false);
    for (const [index, paw] of this.paws.entries()) {
      this.home.set(paw.side * (0.19 - sleep * 0.05), (model.shorthair ? 0.13 : 0.20) - sleep * 0.035, 0.69 + sleep * 0.15);
      const stroke = paw.stroke;
      paw.position.copy(this.home);
      if (stroke) {
        desk.keyTopWorld(stroke.id, this.target);
        if (stroke.id === 'space') this.target.x += this.side * 0.19;
        this.root.worldToLocal(this.target);
        this.target.y += 0.075;
        const age = now - paw.startedAt;
        const returnAt = Math.max(paw.startedAt + KEY_TAP_SECONDS, stroke.upAt ?? Infinity);
        if (age < STRIKE_SECONDS) {
          const reach = clamp(age / STRIKE_SECONDS, 0, 1);
          paw.position.lerpVectors(paw.from, this.target, smoothstep(0, 1, reach));
          paw.position.y += Math.sin(reach * Math.PI) * 0.20;
        } else {
          paw.position.lerpVectors(this.target, this.home, smoothstep(0, RETURN_SECONDS, now - returnAt));
        }
        if (now >= returnAt + RETURN_SECONDS) paw.stroke = null;
      } else if (paw.side === -this.side && stage.touch > 0) {
        this.root.worldToLocal(this.target.set(0.19 + this.side * 0.052, 0.88, 0.77));
        paw.position.lerp(this.target, stage.touch);
      } else if (mouse && paw.side < 0) {
        this.root.worldToLocal(desk.mouseTopWorld(this.target));
        paw.position.copy(this.target);
      }
      if (pickup.relax > 0.001) {
        paw.position.lerp(hangingFrontPaw(this.target, paw.side, pickup), pickup.relax);
      }

      const swatPaw = swat?.side === paw.side ? swat : null;
      if (swatPaw) {
        this.target.set(swatPaw.x * 0.65 + this.petX * 0.18 * swatPaw.reach,
          0.14 + swatPaw.lift * 1.55, 0.70 + swatPaw.reach * 0.58);
        paw.position.lerp(this.target, clamp(swatPaw.weight, 0, 1));
        const strike = model.swatPaw;
        strike.root.position.copy(paw.position);
        strike.root.quaternion.copy(this.root.quaternion).invert().multiply(camera.quaternion);
        strike.root.rotateZ(paw.side * -0.17);
        strike.root.rotateY(paw.side * -0.28);
        strike.root.rotateX(-0.18 * swatPaw.grip);
        strike.root.scale.set(paw.side * swatPaw.weight, swatPaw.weight, swatPaw.weight);
        strike.pose(swatPaw.grip, swatPaw.claws);
      }

      const pad = this.pads[index];
      pad.visible = !swatPaw && (pickup.amount > 0.13 || paw.stroke !== null ||
        (paw.side === -this.side && stage.touch > 0.12) || (mouse && paw.side < 0));
      this.arm.v0.set(paw.side * 0.30, (model.shorthair ? 0.90 : 0.77) - sleep * 0.13 - crouch * 0.09, 0.34);
      this.arm.v2.copy(paw.position);
      this.arm.v1.copy(this.arm.v0).lerp(this.arm.v2, 0.48);
      this.arm.v1.z += 0.14 * (1 - pickup.relax);
      this.arm.v1.x += paw.side * 0.045 * (1 - pickup.relax);
      const lowerLeg = this.target.subVectors(this.arm.v2, this.arm.v1).normalize();
      pad.position.copy(paw.position).addScaledVector(lowerLeg, 0.018 * pickup.relax);
      pad.scale.set(mix(0.149, 0.111, pickup.relax), mix(0.083, 0.078, pickup.relax), mix(0.152, 0.16, pickup.relax));
      orientPickupFoot(pad, lowerLeg, pickup.relax, paw.side * 0.12);
      const leg = model.forelegs[index];
      leg.update((t, out) => this.arm.getPoint(t, out), (t) => {
        const pad = model.shorthair ? 0.132 : 0.110;
        const roundedTip = (t - 0.78) / 0.22;
        const cap = Math.sqrt(Math.max(0.002, 1 - Math.max(0, roundedTip) ** 2));
        return (pad + (0.16 - pad) * (1 - t)) * cap;
      });
      if (model.shorthair) leg.mesh.geometry.computeVertexNormals();
    }
    model.swatPaw.root.visible = Boolean(swat && swat.lift > 0.12 && swat.weight > 0.015);
    this.updateTail(desk, now, reducedMotion, sleep, swat?.anger ?? 0, pickup);
    this.updateEffects(frame, swat?.anger ?? 0);
  }

  private updateTail(desk: KeyboardAndMouse3D, now: number, reducedMotion: boolean, sleep: number, anger: number, pickup: PickupPose): void {
    const { tail, tailRest } = this.tailParts;
    const stroke = this.tailStroke;
    let reach = 0;
    if (stroke) {
      const release = Math.max(stroke.at + 0.12, stroke.upAt ?? Infinity);
      reach = smoothstep(0, 0.12, now - stroke.at) * (1 - smoothstep(0, 0.22, now - release));
      reach *= 1 - pickup.amount;
      if (now >= release + 0.22) this.tailStroke = null;
      this.root.worldToLocal(desk.keyTopWorld(stroke.id, this.target));
      this.target.y += 0.05;
    }
    for (const [index, point] of this.tailCurve.points.entries()) {
      const from = tailRest[index];
      const u = index / (tailRest.length - 1);
      const wiggle = reducedMotion ? 0 : Math.sin(now * (this.model.shorthair ? 2.8 : 4.6) - u * 3) * (0.05 + anger * 0.13) * u * (1 - sleep);
      point.set(this.side * from.x * (1 - sleep * u * 0.20), from.y * (1 - sleep * u * 0.48), from.z + wiggle);
      point.x = mix(point.x, this.side * (tailRest[0].x + 0.21 * u) + pickup.roll * u * 0.72, pickup.amount * u);
      point.y = mix(point.y, tailRest[0].y - 0.46 * u, pickup.amount * u);
      if (stroke && index > 0) point.lerp(this.target, reach * u ** 1.45);
    }
    tail.update((u, out) => this.tailCurve.getPoint(u, out), (u) => {
      const width = this.model.shorthair ? 0.125 + 0.065 * Math.sin(Math.PI * u) ** 2 : 0.106 + 0.086 * Math.sin(Math.PI * u) ** 1.45;
      return width * (1 - reach * u * 0.46);
    });
  }

  private updateEffects(frame: DuoFrame, anger: number): void {
    this.head.localToWorld(this.target.set(0, 0.60, 0.13));
    positionDizzyStars(this.stars, this.target, frame.camera,
      frame.reducedMotion || !frame.dizzy ? 0 : frame.dizzyAge * 6.5 + this.side, frame.dizzy, 0.75);
    this.zzz.visible = !frame.eyesClosed && this.sleepAmt > 0.64 && Number.isFinite(this.sleepAt);
    if (this.zzz.visible) {
      const u = frame.reducedMotion ? 0.28 : ((frame.now - this.sleepAt + (this.side + 1) * 0.24) % 2.25) / 2.25;
      this.head.localToWorld(this.zzz.position.set(this.side * (0.34 + u * 0.12), 0.42 + u * 0.36, 0.16));
      this.zzz.material.opacity = smoothstep(0, 0.18, u) * (1 - smoothstep(0.65, 1, u));
      this.zzz.scale.setScalar(0.13 + u * 0.07);
    }
    this.anger.visible = anger > 0.25;
    if (this.anger.visible) {
      this.head.localToWorld(this.anger.position.set(0.38, 0.44, 0.15));
      this.anger.scale.setScalar(0.22 * smoothstep(0.25, 0.70, anger));
    }
  }

  override restore(): void {
    super.restore();
    for (const sprite of [...this.stars, this.zzz, this.anger]) sprite.material.dispose();
  }
}

interface AppearanceTransition {
  kind: 'enter' | 'exit';
  single: Side;
  at: number;
  positions: number[];
  scales: number[];
}

export class DuoCooperation3D {
  readonly root = new THREE.Group();
  private readonly swat = new HeadPatSwat();
  private readonly flash: THREE.Sprite;
  private readonly cats: [TypingCat3D, TypingCat3D];
  private readonly held = new Map<number, KeyStroke>();
  private readonly keyRelease = new Map<string, number>();
  private lastSide: Side = -1;
  private glanceAt = -Infinity;
  private skins: readonly [CatSkinConfig, CatSkinConfig] | null = null;
  private transition: AppearanceTransition | null = null;
  private readonly impact = new THREE.Vector3();
  private impactSide: Side | null = null;

  projectHeads(camera: THREE.Camera) {
    return this.cats.map((cat) => cat.projectHead(camera));
  }

  constructor(private readonly desk: KeyboardAndMouse3D, tudou: SculptedActorParts, facai: SculptedActorParts,
    headHeight: number, shadow: THREE.Mesh, hindPaws: readonly THREE.Mesh[], visuals: DuoVisuals, now: number) {
    this.cats = [
      new TypingCat3D(tudou, -1, headHeight, shadow, hindPaws, visuals, this.root),
      new TypingCat3D(facai, 1, headHeight, shadow, hindPaws, visuals, this.root),
    ];
    this.root.add(...this.cats.map((cat) => cat.root));
    for (const cat of this.cats) {
      cat.root.position.x = this.seat(cat.side);
      cat.wake(now);
    }
    this.flash = makeSprite(this.root, visuals.contact, 45);
    this.flash.material.color.set('#ffc36f');
    this.flash.position.set(0.19, 0.97, 0.79);
  }

  private seat(side: Side): number {
    return 0.19 + side * (this.desk.getLayoutId() === '108' ? 0.79 : 0.69);
  }

  transitionTo(kind: AppearanceTransition['kind'], single: Side, now: number, fromSingle = false): void {
    if (this.transition?.kind === kind && this.transition.single === single) return;
    this.interrupt();
    this.transition = {
      kind, single, at: now,
      positions: this.cats.map((cat) => fromSingle ? (cat.side === single ? 0.02 : cat.side * 2.72) : cat.root.position.x),
      scales: this.cats.map((cat) => fromSingle ? (cat.side === single ? 0.90 : 0.77) : cat.root.scale.x),
    };
    for (const cat of this.cats) cat.wake(now);
  }

  settleTransition(): void {
    this.transition = null;
    this.flash.visible = false;
  }

  get isTransitioning(): boolean {
    return this.transition !== null;
  }

  exitFinished(now: number): boolean {
    return this.transition?.kind === 'exit' && now - this.transition.at >= TRANSITION_SECONDS;
  }

  cameraAmount(now: number): number {
    const transition = this.transition;
    if (!transition) return 1;
    const progress = (now - transition.at) / TRANSITION_SECONDS;
    if (transition.kind === 'exit') return 1 - smoothstep(0.68, 1, progress);
    return mix(1 - smoothstep(0.77, 0.90, transition.scales[transition.single < 0 ? 0 : 1]), 1, smoothstep(0, 0.46, progress));
  }

  private stage(cat: TypingCat3D, index: number, now: number): ActorStage {
    const transition = this.transition;
    const seat = this.seat(cat.side);
    if (!transition) return { x: seat, scale: 0.77, stride: 0, touch: 0 };
    const progress = (now - transition.at) / TRANSITION_SECONDS;
    const entering = transition.kind === 'enter';
    const moves = entering ? smoothstep(0, 0.54, progress) : smoothstep(0.49, 1, progress);
    const x = entering ? seat : cat.side === transition.single ? 0.02 : cat.side * 2.72;
    const scale = entering || cat.side !== transition.single ? 0.77 : 0.90;
    const contact = entering ? 0.57 : 0.39;
    const touch = smoothstep(contact - 0.16, contact, progress) * (1 - smoothstep(contact + 0.03, contact + 0.19, progress));
    return { x: mix(transition.positions[index], x, moves), scale: mix(transition.scales[index], scale, moves),
      stride: Math.sin(moves * Math.PI * 3) ** 2 * Math.sin(moves * Math.PI), touch };
  }

  setSwatChance(chance: number): void {
    this.swat.chance = chance;
  }

  interrupt(): void {
    this.swat.cancel();
    this.impactSide = null;
    for (const cat of this.cats) cat.stopPetting();
  }

  shake(now: number): void {
    this.interrupt();
    for (const cat of this.cats) cat.wake(now);
  }

  moveCursor(ray: THREE.Raycaster, nx: number, ny: number, now: number, enabled: boolean, moved: boolean): boolean {
    let target: TypingCat3D | undefined;
    let hit: THREE.Intersection | undefined;
    if (enabled && !this.transition) {
      for (const cat of this.cats) {
        const candidate = cat.hit(ray);
        if (candidate && (!hit || candidate.distance < hit.distance)) {
          hit = candidate;
          target = cat;
        }
      }
    }
    const overFacai = target?.side === 1 && !this.cats[1].paws.some((paw) => paw.stroke?.upAt === null);
    const overHead = Boolean(target && hit && target.headHit(hit));
    const timeMs = now * 1000;
    const approach = this.swat.approach(timeMs, overFacai);
    const rubbed = this.swat.move(nx * 420, ny * 440, timeMs, overFacai && overHead);
    if (!target || !hit) return false;
    const x = hit.point.x - target.root.position.x;
    target.aim(x);
    if (approach || rubbed) {
      target.stopPetting();
      target.wake(now);
      return true;
    }
    if (moved) target.wake(now);
    if (overHead && moved && (target.side < 0 || !this.swat.isActive(timeMs))) target.pet(now, x);
    return moved;
  }

  get isAsleep(): boolean {
    return this.cats.every((cat) => cat.isAsleep);
  }

  takeImpact(out: THREE.Vector3): Side | null {
    const side = this.impactSide;
    if (side) out.copy(this.impact);
    this.impactSide = null;
    return side;
  }

  setSkins(tudou: CatSkinConfig, facai: CatSkinConfig): void {
    if (this.skins?.[0] !== tudou) this.cats[0].setSkin(tudou);
    if (this.skins?.[1] !== facai) this.cats[1].setSkin(facai);
    this.skins = [tudou, facai];
  }

  press(vk: number, id: string, x: number, now: number, tail = false): Side | null {
    if (this.held.has(vk)) return null;
    const existing = [...this.held.values()].find((stroke) => stroke.id === id);
    if (existing) {
      this.held.set(vk, existing);
      return null;
    }
    const side = id === 'space' ? this.lastSide : x < 0 ? -1 : 1;
    const modifier = MODIFIERS.has(id);
    if (now - this.glanceAt > 5 && [...this.held.values()].some((held) => held.side !== side && held.modifier !== modifier)) {
      this.glanceAt = now;
    }
    const stroke: KeyStroke = { id, side, x, modifier, tail: tail && !modifier, at: now, upAt: null };
    this.held.set(vk, stroke);
    this.keyRelease.delete(id);
    this.desk.setKeyDown(id, true);
    if (!modifier && id !== 'space') this.lastSide = side;
    const cat = this.cats[side < 0 ? 0 : 1];
    if (side === 1 && this.swat.isWindingUp(now * 1000)) this.swat.cancel();
    cat.stopPetting();
    cat.wake(now);
    cat.reach(stroke, now, true);
    return side;
  }

  release(vk: number, now: number): void {
    const stroke = this.held.get(vk);
    if (!stroke) return;
    this.held.delete(vk);
    if (![...this.held.values()].includes(stroke)) {
      stroke.upAt = now;
      this.keyRelease.set(stroke.id, Math.max(now, stroke.at + KEY_TAP_SECONDS));
    }
  }

  releaseAll(): void {
    this.held.clear();
    this.keyRelease.clear();
    this.glanceAt = -Infinity;
    this.interrupt();
    this.desk.releaseAllKeys();
    for (const cat of this.cats) cat.clear();
  }

  update(frame: DuoFrame): number {
    const { now, eyesClosed, reducedMotion } = frame;
    for (const [id, until] of this.keyRelease) {
      if (now >= until) {
        this.desk.setKeyDown(id, false);
        this.keyRelease.delete(id);
      }
    }
    for (const stroke of this.held.values()) this.cats[stroke.side < 0 ? 0 : 1].reach(stroke, now, false);
    const age = now - this.glanceAt;
    const glance = eyesClosed || reducedMotion ? 0 : smoothstep(0.10, 0.32, age) * (1 - smoothstep(0.46, 0.8, age));
    if (this.transition?.kind === 'enter' && now - this.transition.at >= TRANSITION_SECONDS) this.settleTransition();
    const progress = this.transition ? (now - this.transition.at) / TRANSITION_SECONDS : -Infinity;
    const contact = this.transition?.kind === 'enter' ? 0.57 : 0.39;
    const flash = smoothstep(contact - 0.016, contact + 0.012, progress) * (1 - smoothstep(contact + 0.015, contact + 0.115, progress));
    this.flash.visible = flash > 0 && !eyesClosed;
    this.flash.material.opacity = flash;
    this.flash.scale.setScalar(0.16 + flash * 0.095);
    if (frame.mouseActive) this.cats[0].wake(now);
    if (frame.cursors) frame.camera.updateWorldMatrix(true, false);
    const swat = !eyesClosed && !frame.dizzy && !this.transition ? this.swat.pose(now * 1000) : null;
    for (const [i, cat] of this.cats.entries()) {
      const cursor = frame.cursors?.[i] ?? null;
      if (cursor) cat.wake(now);
      cat.update(this.desk, frame, this.stage(cat, i, now), glance, cat.side > 0 ? swat : null, cursor);
    }
    if (swat && this.swat.takeImpact(now * 1000)) {
      this.cats[1].contactPoint(this.impact);
      this.impactSide = swat.side;
    }
    return !eyesClosed && !frame.dizzy && (this.cats[0].isPetting(now) || (!swat && this.cats[1].isPetting(now))) ? 0.85 : 0;
  }

  finish(): void {
    this.releaseAll();
    for (const cat of this.cats) cat.restore();
    this.flash.material.dispose();
    this.root.removeFromParent();
  }
}
