import * as THREE from 'three';
import { mix, smoothstep } from './keyboard3d';
import type { LonghairModel3D } from './longhair3d';

export interface HandoffTail3D {
  readonly objects: readonly THREE.Object3D[];
  update(point: (t: number, out: THREE.Vector3) => void, radius: (t: number) => number): void;
}

export interface SculptedActorParts {
  model: LonghairModel3D;
  tail: HandoffTail3D;
  tailRest: readonly THREE.Vector3[];
}

export const PAW_HANDOFF_SECONDS = 1.62;
export const MAX_PAW_HANDOFF_FRAME_SECONDS = 0.10;

const MEETING_HEIGHT = 1.06;
const pulse = (t: number, start: number, peak: number, end: number): number =>
  smoothstep(start, peak, t) * (1 - smoothstep(peak, end, t));

export class SculptedCatActor3D {
  readonly root = new THREE.Group();
  protected readonly head = new THREE.Group();
  protected readonly model: LonghairModel3D;
  protected readonly shadow: THREE.Mesh;
  protected readonly hindPaws: THREE.Mesh[] = [];
  private readonly originals: Array<{ node: THREE.Object3D; parent: THREE.Object3D; visible: boolean }> = [];

  constructor(
    parts: SculptedActorParts,
    protected readonly headHeight: number,
    shadow: THREE.Mesh,
    hindPaws: readonly THREE.Mesh[],
    tailSide = 1,
  ) {
    const { model, tail, tailRest } = parts;
    this.model = model;
    this.shadow = shadow.clone();
    this.shadow.matrixAutoUpdate = true;
    this.shadow.position.set(0, 0.003, 0.02);
    this.shadow.rotation.set(-Math.PI / 2, 0, 0);
    this.shadow.scale.setScalar(1);
    this.root.add(this.head, this.shadow);
    this.move(model.body, this.root);
    this.move(model.head, this.head);
    model.ears.forEach((ear, i) => {
      const pivot = new THREE.Group();
      const earSide = i === 0 ? -1 : 1;
      pivot.position.set(earSide * 0.365, model.shorthair ? 0.47 : 0.38, -0.065);
      pivot.rotation.set(-0.06, 0, -earSide * 0.06);
      this.head.add(pivot);
      this.move(ear, pivot);
    });
    for (const leg of model.forelegs) this.move(leg.mesh, this.root);
    this.move(model.swatPaw.root, this.root);
    model.swatPaw.root.visible = false;
    for (const toe of model.toeCaps) {
      this.move(toe, this.root);
      toe.visible = false;
    }
    for (const node of tail.objects) this.move(node, this.root);
    const tailCurve = new THREE.CatmullRomCurve3(tailRest.map((point) => new THREE.Vector3(tailSide * point.x, point.y, point.z)));
    tail.update((u, out) => tailCurve.getPoint(u, out), (u) => model.shorthair
      ? 0.125 + 0.065 * Math.sin(Math.PI * u) ** 2
      : 0.106 + 0.086 * Math.sin(Math.PI * u) ** 1.45);

    for (const template of hindPaws) {
      const paw = template.clone();
      const sign = Math.sign(paw.position.x);
      paw.material = model.limbMaterial;
      paw.position.set(sign * (model.shorthair ? 0.54 : 0.56), model.shorthair ? 0.10 : 0.065,
        model.shorthair ? 0.37 : 0.34);
      this.root.add(paw);
      this.hindPaws.push(paw);
    }
  }

  protected move(node: THREE.Object3D, destination: THREE.Object3D): void {
    if (node.parent) this.originals.push({ node, parent: node.parent, visible: node.visible });
    destination.add(node);
    node.visible = true;
  }

  restore(): void {
    for (const { node, parent, visible } of this.originals) {
      parent.add(node);
      node.visible = visible;
    }
  }
}

class HandoffActor3D extends SculptedCatActor3D {
  private readonly shoulder = new THREE.Vector3();
  private readonly wrist = new THREE.Vector3();
  private readonly contact = new THREE.Vector3();
  private readonly foreleg = new THREE.QuadraticBezierCurve3();

  constructor(parts: SculptedActorParts, private readonly side: -1 | 1, headHeight: number,
    shadow: THREE.Mesh, hindPaws: readonly THREE.Mesh[]) {
    super(parts, headHeight, shadow, hindPaws);
  }

  pose(t: number, touch: number, firmness: number): void {
    const { model } = this;
    const side = this.side;
    const outgoing = side < 0;
    const enter = smoothstep(0.05, 0.34, t);
    const leave = smoothstep(0.68, 0.99, t);
    const turn = smoothstep(0.07, 0.29, t) * (1 - smoothstep(0.72, 0.98, t));
    const recoil = pulse(t, touch, touch + 0.065, touch + 0.22) * firmness;
    const x = outgoing
      ? -0.75 * smoothstep(0, 0.30, t) - 2.26 * leave
      : mix(2.95, 0.75, enter) * (1 - smoothstep(0.72, 1, t));
    const stride = outgoing
      ? pulse(t, 0, 0.15, 0.30) + pulse(t, 0.68, 0.81, 0.96)
      : pulse(t, 0.08, 0.22, 0.35) + pulse(t, 0.72, 0.83, 0.98);
    this.root.visible = outgoing ? leave < 0.999 : enter > 0.001;
    if (!this.root.visible) return;
    this.root.position.set(0.02 + x + side * recoil * 0.036, 0.058 * stride, -0.02 - 0.11 * turn);
    this.root.rotation.y = -side * 0.19 * turn;
    this.root.scale.setScalar(0.90 - 0.045 * turn);

    const sniff = model.shorthair && !outgoing ? pulse(t, 0.25, 0.42, touch) : 0;
    this.head.position.set(-side * 0.06 * sniff, this.headHeight, 0.075 * sniff);
    this.head.rotation.set(-0.03 + 0.18 * sniff, -side * 0.25 * turn, side * (0.10 * sniff - 0.16 * recoil), 'YXZ');
    model.deform(this.head, { x: 0, z: 0, squash: 0.028 * recoil, bellySwell: 0 }, 0);
    const blink = model.shorthair
      ? Math.max(recoil, pulse(t, 0.79, 0.87, 0.97))
      : 0.65 * pulse(t, 0.62, 0.69, 0.77);
    model.pose(1 - blink, -side * 0.53 * turn, -0.25 * turn);

    // Tudou arrives softly. Facai either taps quickly or holds the paw out first.
    const extend = smoothstep(outgoing ? 0.25 : model.shorthair ? 0.41 : 0.43,
      outgoing ? touch - 0.085 : touch, t);
    const reach = extend * (1 - smoothstep(touch + 0.035, touch + 0.29, t));
    for (let i = 0; i < 2; i++) this.poseLeg(i, i === (outgoing ? 1 : 0) ? reach : 0, recoil);
  }

  private poseLeg(index: number, reach: number, recoil: number): void {
    const { model } = this;
    const legSide = index === 0 ? -1 : 1;
    const activeLeg = legSide === -this.side;
    this.shoulder.set(legSide * 0.34, model.shorthair ? 0.99 : 0.80, 0.35);
    this.wrist.set(legSide * 0.18, model.shorthair ? 0.20 : 0.24, 0.72);
    if (activeLeg) {
      this.contact.set(0.02 + this.side * (0.096 + recoil * 0.15), MEETING_HEIGHT, 0.73);
      this.root.worldToLocal(this.contact);
      this.wrist.lerp(this.contact, reach);
      const paw = model.swatPaw;
      paw.root.visible = reach > 0.04;
      paw.root.position.copy(this.wrist);
      paw.root.rotation.set(0.02, -legSide * 0.31, -legSide * 0.96);
      paw.root.scale.setScalar(mix(0.40, 1, smoothstep(0, 0.33, reach)));
      paw.pose(0.07, 0);
    }

    this.foreleg.v0.copy(this.shoulder);
    this.foreleg.v1.copy(this.shoulder).lerp(this.wrist, 0.55);
    this.foreleg.v1.z += 0.13;
    this.foreleg.v1.y -= 0.14 * reach;
    this.foreleg.v2.copy(this.wrist);
    this.foreleg.v2.y -= 0.055 * reach;
    const leg = model.forelegs[index];
    leg.update((u, out) => this.foreleg.getPoint(u, out), (u) => {
      const width = mix(0.16, model.shorthair ? 0.145 : 0.116, u);
      return width * mix(1 - smoothstep(0.72, 1.01, u), 1 - 0.27 * u, reach);
    });
    if (model.shorthair) leg.mesh.geometry.computeVertexNormals();
  }
}

export class PawHandoff3D {
  readonly root = new THREE.Group();
  progress = 0;
  private readonly outgoing: HandoffActor3D;
  private readonly incoming: HandoffActor3D;
  private readonly impact: THREE.Sprite;
  private readonly touch: number;
  private readonly firmness: number;

  constructor(from: SculptedActorParts, to: SculptedActorParts, headHeight: number, shadow: THREE.Mesh,
    hindPaws: readonly THREE.Mesh[], impactTexture: THREE.Texture) {
    this.outgoing = new HandoffActor3D(from, -1, headHeight, shadow, hindPaws);
    this.incoming = new HandoffActor3D(to, 1, headHeight, shadow, hindPaws);
    this.touch = from.model.shorthair ? 0.53 : 0.58;
    this.firmness = from.model.shorthair ? 1 : 0.45;
    this.impact = new THREE.Sprite(new THREE.SpriteMaterial({ map: impactTexture, color: '#ffc36f',
      transparent: true, depthWrite: false }));
    this.impact.position.set(0.02, MEETING_HEIGHT + 0.12, 0.79);
    this.root.add(this.outgoing.root, this.incoming.root, this.impact);
    this.advance(0);
  }

  advance(dt: number): boolean {
    this.progress = Math.min(1, this.progress + dt / PAW_HANDOFF_SECONDS);
    if (this.progress >= 1) return false;
    this.outgoing.pose(this.progress, this.touch, this.firmness);
    this.incoming.pose(this.progress, this.touch, this.firmness * 0.36);
    const flash = pulse(this.progress, this.touch - 0.014, this.touch + 0.012, this.touch + 0.105);
    this.impact.visible = flash > 0;
    this.impact.material.opacity = flash * this.firmness * 0.92;
    this.impact.scale.setScalar((0.18 + flash * 0.15) * mix(0.72, 1, this.firmness));
    return true;
  }

  finish(): void {
    this.outgoing.restore();
    this.incoming.restore();
    this.impact.material.dispose();
    this.root.removeFromParent();
  }
}
