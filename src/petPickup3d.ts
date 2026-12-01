import * as THREE from 'three';
import { approach, clamp, mix, Spring1D } from './keyboard3d';

export interface PickupPose {
  amount: number;
  relax: number;
  height: number;
  pitch: number;
  roll: number;
}

export class PetPickup3D {
  private held = false;
  private lifted = false;
  private dx = 0;
  private dy = 0;
  private rollDrive = 0;
  private pitchDrive = 0;
  private relax = 0;
  private readonly lift = new Spring1D(0, 3.8, 0.80);
  private readonly pitch = new Spring1D(0, 3.5, 0.68);
  private readonly roll = new Spring1D(0, 3.2, 0.59);
  private readonly pose: PickupPose = { amount: 0, relax: 0, height: 0, pitch: 0, roll: 0 };

  begin(): void {
    this.held = true;
    this.lifted = false;
    this.dx = this.dy = 0;
  }

  move(dx: number, dy: number): boolean {
    if (!this.held) return false;
    this.dx += dx;
    this.dy += dy;
    const firstLift = !this.lifted && Math.hypot(this.dx, this.dy) >= 5;
    this.lifted ||= firstLift;
    this.rollDrive = clamp(-dx * 0.018, -0.40, 0.40);
    this.pitchDrive = clamp(dy * 0.015, -0.24, 0.24);
    return firstLift;
  }

  end(): void {
    this.held = this.lifted = false;
    this.rollDrive = this.pitchDrive = 0;
  }

  get moving(): boolean {
    return this.lifted || Math.abs(this.lift.x) > 0.002 || Math.abs(this.lift.v) > 0.02;
  }

  step(dt: number, reducedMotion: boolean): PickupPose {
    const weight = this.lift.step(this.lifted ? 1 : 0, dt);
    const roll = this.roll.step(reducedMotion || !this.lifted ? 0 : this.rollDrive, dt);
    const pitch = this.pitch.step(reducedMotion || !this.lifted ? 0 : 0.055 + this.pitchDrive, dt);
    this.rollDrive *= Math.exp(-8 * dt);
    this.pitchDrive *= Math.exp(-8 * dt);
    this.relax += ((this.lifted ? 1 : 0) - this.relax) * approach(this.lifted ? 7.5 : 18, dt);
    this.pose.amount = clamp(weight, 0, 1);
    this.pose.relax = Math.min(this.pose.amount, this.relax) * (reducedMotion ? 0.58 : 1);
    this.pose.height = Math.max(0, weight) * (reducedMotion ? 0.38 : 0.56) + this.pose.relax * 0.07;
    this.pose.pitch = pitch;
    this.pose.roll = roll;
    return this.pose;
  }
}

const groundRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const tilt = new THREE.Vector3();
const groundPosition = new THREE.Vector3();
const groundScale = new THREE.Vector3();
const inverseRoot = new THREE.Matrix4();
const modelScale = new THREE.Vector3();
const headAxis = new THREE.Vector3();
const chestHeight = 1.22;
const bodyWidth = (relax: number) => 1 - relax * 0.085;
const bodyLength = (relax: number) => 1 + relax * 0.24;
const footForward = new THREE.Vector3(0, 0, 1);
const footDown = new THREE.Vector3(0, -1, 0.14);
const footDirection = new THREE.Vector3();
const footRotation = new THREE.Quaternion();

/** Let the body lengthen below the chest as it swings. Keep the shadow flat on the desk. */
export function placePickedUpCat(root: THREE.Group, shadow: THREE.Mesh, pickup: PickupPose, factor = 1): void {
  const scale = root.scale.x;
  groundPosition.copy(root.position).add(tilt.set(0, 0.003 * scale, 0.02 * scale));
  const width = scale * bodyWidth(pickup.relax);
  root.scale.set(width, scale * bodyLength(pickup.relax), width);
  tilt.set(0, chestHeight * root.scale.y, 0).applyQuaternion(root.quaternion);
  root.position.sub(tilt);
  root.position.y += chestHeight * scale + pickup.height * factor;
  root.updateWorldMatrix(true, false);

  const shadowSize = scale * (1 - pickup.amount * 0.18);
  shadow.matrixAutoUpdate = false;
  shadow.matrix.compose(groundPosition, groundRotation, groundScale.setScalar(shadowSize));
  shadow.matrix.premultiply(inverseRoot.copy(root.matrixWorld).invert());
  shadow.matrixWorldNeedsUpdate = true;
}

export function preserveCarriedHeadSize(head: THREE.Group, relax: number): void {
  if (relax < 0.0001) return;
  const width = bodyWidth(relax);
  modelScale.set(width, bodyLength(relax), width);
  head.scale.set(
    head.scale.x / headAxis.set(1, 0, 0).applyQuaternion(head.quaternion).multiply(modelScale).length(),
    head.scale.y / headAxis.set(0, 1, 0).applyQuaternion(head.quaternion).multiply(modelScale).length(),
    head.scale.z / headAxis.set(0, 0, 1).applyQuaternion(head.quaternion).multiply(modelScale).length(),
  );
}

export function hangingFrontPaw(out: THREE.Vector3, side: -1 | 1, pickup: PickupPose): THREE.Vector3 {
  return out.set(side * 0.31 + pickup.roll * 0.20,
    -0.15 + side * 0.036 + pickup.pitch * 0.12,
    0.535 + side * 0.032 - pickup.pitch * 0.21);
}

export function orientPickupFoot(foot: THREE.Object3D, legDirection: THREE.Vector3, relax: number, yaw = 0): void {
  foot.rotation.set(0, yaw, 0);
  if (relax > 0.001 && legDirection.lengthSq() > 0.0001) {
    footDirection.copy(legDirection).normalize();
    foot.quaternion.slerp(footRotation.setFromUnitVectors(footForward, footDirection), relax);
  }
}

export function poseCarriedHindPaws(paws: readonly THREE.Mesh[], shorthair: boolean, relax: number): void {
  for (const paw of paws) {
    const side = Math.sign(paw.position.x);
    paw.position.set(side * mix(shorthair ? 0.54 : 0.56, 0.43, relax),
      mix(shorthair ? 0.10 : 0.065, 0.005, relax), mix(shorthair ? 0.37 : 0.34, 0.25, relax));
    paw.scale.set(mix(shorthair ? 0.19 : 0.185, 0.133, relax), mix(shorthair ? 0.13 : 0.11, 0.125, relax),
      mix(shorthair ? 0.19 : 0.165, 0.195, relax));
    orientPickupFoot(paw, footDown, relax, side * 0.24);
  }
}
