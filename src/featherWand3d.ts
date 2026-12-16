import * as THREE from 'three';
import { HACHIWARE, ORANGE_WHITE_LONGHAIR, TUDOU } from './catSkins';
import { hachiwarePawRest, HachiwareModel3D } from './hachiware3d';
import type { FeatherWand, WandCat, WandCatId } from './featherWand';
import { WandToy3D } from './featherWandToy3d';
import { TaperTube3D, clamp, mix, smoothstep } from './keyboard3d';
import { LonghairModel3D } from './longhair3d';
import {
  createCatBodyProfile, createCatEarGeometry, createCleanLimb, makePlushPawGeo,
  HEAD_CY, LONGHAIR_TAIL_REST, sampleCatBodyRadius, SHORTHAIR_TAIL_REST, Z_SCALE,
} from './sculptedCatRig3d';

const catUnits = 62;

interface WandActor {
  addTo(scene: THREE.Scene): void;
  visible: boolean;
  headHeight(camera: THREE.Camera, viewportHeight: number): number;
  pose(cat: WandCat, game: FeatherWand, layer: number, trackToy?: boolean): void;
}

class WandActor3D implements WandActor {
  readonly root = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly model: LonghairModel3D;
  private readonly paws: THREE.Mesh[] = [];
  private readonly hindLegs: TaperTube3D[] = [];
  private readonly tail;
  private readonly tailCurve: THREE.CatmullRomCurve3;
  private readonly tailRest: readonly THREE.Vector3[];
  private readonly shadow: THREE.Sprite;
  private readonly legCurve = new THREE.QuadraticBezierCurve3();
  private readonly foot = new THREE.Vector3();
  private readonly world = new THREE.Vector3();
  private readonly shoulder = new THREE.Vector3();

  constructor(id: WandCatId, shadowTexture: THREE.Texture, ear: THREE.BufferGeometry, foot: THREE.BufferGeometry) {
    const short = id === TUDOU.id;
    const profile = createCatBodyProfile().getSpacedPoints(360);
    this.model = new LonghairModel3D((y) => sampleCatBodyRadius(profile, y), Z_SCALE, HEAD_CY, ear, short, true);
    this.model.setSkin(short ? TUDOU : ORANGE_WHITE_LONGHAIR);
    this.root.add(this.model.body, this.head);
    this.head.add(this.model.head);
    for (const [i, earModel] of this.model.ears.entries()) {
      const side = i === 0 ? -1 : 1;
      const pivot = new THREE.Group();
      pivot.position.set(side * .365, short ? .47 : .38, -.065);
      pivot.rotation.set(-.06, 0, -side * .06);
      pivot.add(earModel);
      this.head.add(pivot);
    }
    for (const leg of this.model.forelegs) this.root.add(leg.mesh);
    for (let i = 0; i < 4; i += 1) {
      const pad = new THREE.Mesh(foot, this.model.limbMaterial);
      this.paws.push(pad);
      this.root.add(pad);
    }
    for (const _ of [0, 1]) {
      const leg = new TaperTube3D(18, 12, this.model.limbMaterial);
      this.hindLegs.push(leg);
      this.root.add(leg.mesh);
    }
    this.tailRest = short ? SHORTHAIR_TAIL_REST : LONGHAIR_TAIL_REST;
    this.tailCurve = new THREE.CatmullRomCurve3(this.tailRest.map((point) => point.clone()));
    this.tail = createCleanLimb(this.root, {
      segments: 32, radial: 14, fill: this.model.tailMaterial, capStart: false, surfaceNormals: short,
    });
    this.shadow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: shadowTexture, transparent: true, depthWrite: false,
    }));
    this.shadow.renderOrder = -1;
  }

  addTo(scene: THREE.Scene): void {
    scene.add(this.shadow, this.root);
  }

  set visible(value: boolean) {
    this.root.visible = value;
    this.shadow.visible = value;
  }

  headHeight(camera: THREE.Camera, viewportHeight: number): number {
    const [, top, , bottom] = this.model.projectHead(camera);
    return (bottom - top) * viewportHeight;
  }

  pose(cat: WandCat, game: FeatherWand, layer: number, trackToy = game.hasToy): void {
    const scale = game.size * catUnits;
    const { gait, crouch, reach, lift } = cat;
    const short = this.model.shorthair;
    const flight = !short && cat.action === 'strike' ? clamp(lift / (25 * game.size), 0, 1) : 0;
    const phase = cat.stride * Math.PI;
    const stance = Math.max(gait * .86, crouch * .96, flight);
    const stridePulse = Math.cos(phase * 2);
    const arch = .047 * (1 + stridePulse) * gait - .105 * crouch + .055 * flight;
    const breath = Math.sin(game.time * 3.1 + (short ? 1.1 : 2.8)) * .009;
    const glanceX = trackToy ? clamp((game.feather.x - cat.x) / (130 * game.size), -1, 1) : .18;
    const glanceY = trackToy ? clamp((cat.y - game.feather.y - 95 * game.size) / (78 * game.size), -.75, .85) : 0;
    this.root.position.set(cat.x, game.height - cat.y + lift + scale * .07, layer);
    this.root.scale.setScalar(scale);
    // The reference runs in three-quarter view, with both eyes forward.
    this.root.rotation.set(.15 + .045 * crouch - .10 * flight,
      cat.turn * (.43 + .25 * gait + .22 * crouch + .22 * flight),
      cat.tilt * (1 - .55 * gait) - cat.turn * (.047 + .020 * stridePulse) * gait, 'YXZ');
    this.head.position.set(.014 * Math.sin(phase) * gait,
      HEAD_CY - .32 * stance - .18 * crouch + .10 * flight + .022 * stridePulse * gait + breath,
      .54 * stance + .031 * stridePulse * gait + .045 * reach);
    this.head.rotation.set(-glanceY * .20 - .055 * gait + .13 * crouch - .14 * flight + stridePulse * .026 * gait,
      glanceX * mix(.21, .06, gait), (short ? -.085 * glanceX : -.04 * glanceX) * (1 - gait), 'YXZ');
    this.model.deform(this.head, { x: 0, z: .08 * crouch, squash: .09 * crouch, bellySwell: breath }, 0);
    this.model.setWandSpine(stance, arch, .17 * flight + .035 * stridePulse * gait);
    const blinkAge = (game.time + (short ? 1.0 : 2.7)) % 4.1;
    const blink = blinkAge < .15 ? Math.sin(blinkAge / .15 * Math.PI) : 0;
    this.model.pose(1 - blink * (1 - crouch), glanceX * .65, glanceY, short ? 0 : .13 * crouch);

    this.root.updateMatrixWorld(true);
    for (let i = 0; i < 2; i += 1) {
      const side = i === 0 ? -1 : 1;
      const near = side === -cat.facing;
      this.leg(i, side, false, cat, game, near ? reach : 0, stance, flight);
      this.leg(i, side, true, cat, game, 0, stance, flight);
    }
    for (const [index, point] of this.tailCurve.points.entries()) {
      const rest = this.tailRest[index];
      const along = index / (this.tailRest.length - 1);
      const sway = Math.sin(game.time * (3.0 + gait * 2.5) - along * 1.8) * (.045 + gait * .12);
      point.set(mix(-rest.x * .84, -.34 - .31 * along, stance) + sway * along,
        mix(rest.y, .52 + .65 * smoothstep(.10, .86, along), stance) + .10 * flight * along,
        mix(rest.z, -.50 - .65 * Math.sin(Math.PI * .71 * along), stance));
    }
    this.tail.update((t, out) => this.tailCurve.getPoint(t, out), (t) => short
      ? .125 + .065 * Math.sin(Math.PI * t) ** 2 : .107 + .086 * Math.sin(Math.PI * t) ** 1.45);
    this.shadow.position.set(cat.x, game.height - cat.y, layer - 155);
    this.shadow.scale.set(((short ? 109 : 123) + 27 * stance) * game.size + .40 * lift,
      23 * game.size + .20 * lift, 1);
    this.shadow.material.opacity = .65 - .25 * flight;
  }

  private leg(index: number, side: number, hind: boolean, cat: WandCat, game: FeatherWand,
    reach: number, stance: number, flight: number): void {
    const { gait } = cat;
    // Diagonal paws share a beat. Each paw travels backwards on the ground,
    // then lifts and swings forwards for its next step.
    const cycle = (cat.stride * .5 + index * .5 + (hind ? .5 : 0)) % 1;
    const contact = .51;
    const swing = smoothstep(contact, 1, cycle);
    const range = hind ? .29 : .26;
    const step = (cycle < contact ? mix(range, -range, cycle / contact) : mix(-range, range, swing)) * gait;
    const rise = Math.sin(Math.PI * swing) * gait;
    const short = this.model.shorthair;
    this.shoulder.set(side * mix(hind ? .50 : .30, hind ? .43 : .31, stance),
      mix(hind ? .43 : short ? .96 : .82, (hind ? .43 : .53) - .065 * cat.crouch, stance),
      mix(hind ? -.21 : .34, hind ? -.48 : .47, stance));
    const sitX = hind ? .56 : .30;
    this.foot.set(side * mix(sitX, hind ? .42 : .29, stance),
      .105 + .24 * rise + flight * (hind ? .29 : .24),
      mix(hind ? .37 : .70, hind ? -.49 : .69, stance) + step + (hind ? .17 : .22) * flight);
    if (reach > .001) {
      // The collision and the animated paw share the same screen-space target.
      this.root.localToWorld(this.world.copy(this.foot));
      this.world.x = cat.pawX;
      this.world.y = game.height - cat.pawY;
      this.world.z += 23 * game.size;
      this.root.worldToLocal(this.world);
      this.foot.lerp(this.world, reach);
    }

    const leg = hind ? this.hindLegs[index] : this.model.forelegs[index];
    this.legCurve.v0.copy(this.shoulder);
    this.legCurve.v2.copy(this.foot);
    this.legCurve.v1.copy(this.shoulder).lerp(this.foot, .47);
    this.legCurve.v1.z += hind ? (.17 + .08 * rise) * stance - .13 * (1 - stance)
      : -(.13 + .075 * rise) * stance + .11 * (1 - stance) - .06 * reach;
    this.legCurve.v1.y -= .09 * reach;
    leg.update((u, out) => this.legCurve.getPoint(u, out), (u) => mix(
      mix(hind ? .176 : .160, hind ? .222 : .190, stance),
      mix(short ? .119 : .107, hind ? .128 : .137, stance), u));
    if (short) leg.mesh.geometry.computeVertexNormals();
    const pad = this.paws[index + (hind ? 2 : 0)];
    pad.position.copy(this.foot);
    pad.rotation.set(-.52 * rise + .30 * reach + .28 * flight, side * .12, side * .20 * reach);
    pad.scale.set(hind ? .172 : .145 + .027 * stance, hind ? .112 : .108 + .019 * stance,
      hind ? .171 : .155 + .021 * stance);
  }
}

class HachiwareWandActor implements WandActor {
  private readonly model = new HachiwareModel3D(HACHIWARE);
  private readonly wrist = new THREE.Vector3();
  private readonly target = new THREE.Vector3();

  setOutfit(outfit?: string | null, hideHeld = false): void {
    this.model.setHeldPropsHidden(hideHeld);
    this.model.setOutfit(outfit);
  }

  addTo(scene: THREE.Scene): void {
    this.model.shadow.rotation.x = 0;
    scene.add(this.model.shadow, this.model.root);
  }

  set visible(value: boolean) {
    this.model.root.visible = this.model.shadow.visible = value;
  }

  headHeight(camera: THREE.Camera, viewportHeight: number): number {
    const [, top, , bottom] = this.model.projectHead(camera);
    return (bottom - top) * viewportHeight;
  }

  pose(cat: WandCat, game: FeatherWand, layer: number, trackToy = game.hasToy): void {
    const { root, shadow } = this.model;
    const { gait, crouch, lift, reach, facing } = cat;
    const phase = cat.stride * Math.PI * 2;
    const hop = cat.action === 'strike' ? lift / (18 * game.size) : 0;
    const scale = game.size * catUnits;
    const gaze = trackToy ? clamp((game.feather.x - cat.x) / (100 * game.size), -1, 1) : 0;
    const gazeY = trackToy ? clamp((cat.y - game.feather.y - 66 * game.size) / (85 * game.size), -.85, .85) : 0;
    root.position.set(cat.x, game.height - cat.y + lift + scale * .04, layer);
    root.scale.set(scale * (1 + .07 * crouch), scale * (1 - .11 * crouch + .04 * hop), scale);
    root.rotation.set(.06 * crouch - .10 * hop, .57 * cat.turn, cat.tilt - .10 * gaze * gait, 'YXZ');
    this.model.poseHead(
      { x: .07 * gaze * gait, z: .12 * crouch + .10 * hop, squash: .28 * crouch },
      { pitch: -.18 * gazeY - .17 * hop, yaw: .24 * gaze, roll: -.11 * gaze + .045 * gait * Math.sin(phase) }, 0);
    const blink = game.time % 3.6;
    const open = blink < .14 ? 1 - Math.sin(blink / .14 * Math.PI) : 1;
    const expression = reach > .62 ? 'smile' : hop > .12 ? 'surprise' : trackToy ? 'focused' : 'neutral';
    this.model.poseFace(expression, open, gaze * .45, gazeY, 0, .65 * crouch + .45 * hop);
    this.model.setPawsBusy(reach > .001);
    this.model.poseFeet(phase, gait, hop);
    for (const i of [0, 1]) {
      const side = i === 0 ? -1 : 1;
      hachiwarePawRest(side, this.wrist);
      this.wrist.x -= side * .15 * crouch;
      this.wrist.y += .09 * crouch;
      this.wrist.z += .16 * crouch + .15 * gait * Math.sin(phase + i * Math.PI);
      if (side === facing && reach > .001) {
        // In the hop the leading paw follows the same projected point that hits the toy.
        root.localToWorld(this.target.copy(this.wrist));
        this.target.set(cat.pawX, game.height - cat.pawY, this.target.z + 20 * game.size);
        root.worldToLocal(this.target);
        this.wrist.lerp(this.target, reach);
      }
      this.model.reachArm(i, this.wrist, .05 + .09 * hop);
    }
    this.model.wagTail(game.time, .24 + gait * .65 + hop * .45, crouch);
    shadow.position.set(cat.x, game.height - cat.y + 2, layer - 35);
    shadow.scale.set(scale, scale * .22, 1);
    shadow.material.opacity = .45 - .20 * hop;
  }
}

function makeShadow(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(32, 32, 3, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(12, 18, 30, .55)');
  gradient.addColorStop(.48, 'rgba(12, 18, 30, .27)');
  gradient.addColorStop(1, 'rgba(12, 18, 30, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class FeatherWandScene3D {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(0, 960, 540, 0, .1, 1800);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly actors = new Map<WandCatId, WandActor>();
  private hachiwareOutfit?: string | null;
  private hideHeld = false;
  private readonly ear = createCatEarGeometry();
  private readonly foot = makePlushPawGeo();
  private readonly shadow = makeShadow();
  private readonly toy = new WandToy3D();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power',
    });
    this.renderer.setClearColor(0, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera.position.z = 1000;
    const light = new THREE.DirectionalLight('#fff2de', 2.1);
    light.position.set(-180, 370, 850);
    this.scene.add(new THREE.HemisphereLight('#e5efff', '#b5907b', 2.0), light, this.toy.root);
  }

  resize(width: number, height: number, ratio: number, game: FeatherWand): void {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.camera.right = game.width;
    this.camera.top = game.height;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  setHachiwareOutfit(outfit?: string | null, hideHeld = false): void {
    this.hideHeld = hideHeld;
    this.hachiwareOutfit = outfit;
    const actor = this.actors.get('hachiware');
    if (actor instanceof HachiwareWandActor) actor.setOutfit(outfit, hideHeld);
  }

  referenceHeadHeight(game: FeatherWand): number {
    return game.cats.reduce((sum, cat) => {
      const actor = this.actorFor(cat.id);
      actor.pose({
        ...cat, action: 'watch', turn: 1, gait: 0, crouch: 0, reach: 0, lift: 0, tilt: 0,
      }, game, 0, false);
      return sum + actor.headHeight(this.camera, game.height);
    }, 0) / Math.max(1, game.cats.length);
  }

  draw(game: FeatherWand): void {
    const inFront = (cat: WandCat) => cat.y + (cat.action === 'windup' || cat.action === 'strike' ? 128 : 0);
    const cats = game.cats.slice().sort((a, b) => inFront(a) - inFront(b));
    for (const actor of this.actors.values()) actor.visible = false;
    for (const [index, cat] of cats.entries()) {
      const actor = this.actorFor(cat.id);
      actor.visible = true;
      actor.pose(cat, game, 210 * index);
    }
    this.toy.pose(game);
    this.renderer.render(this.scene, this.camera);
  }

  private actorFor(id: WandCatId): WandActor {
    let actor = this.actors.get(id);
    if (!actor) {
      actor = id === HACHIWARE.id ? new HachiwareWandActor()
        : new WandActor3D(id, this.shadow, this.ear, this.foot);
      if (actor instanceof HachiwareWandActor) actor.setOutfit(this.hachiwareOutfit, this.hideHeld);
      actor.addTo(this.scene);
      this.actors.set(id, actor);
    }
    return actor;
  }

  dispose(): void {
    this.renderer.dispose();
  }
}
