import * as THREE from 'three';
import { DUO_CAT_ID, HACHIWARE, ORANGE_WHITE_LONGHAIR, TUDOU } from './catSkins';
import { DesktopFish, EdgeRoute, ease, lerp, unit, type CaughtFish, type FishKind, type FishingLoop, type Insets } from './fishing';
import { FishingBoat3D } from './fishingBoat3d';
import { FishingCat3D, FishingHachiware3D, type FishingActor } from './fishingCat3d';
import { disposeFishingMeshes, FishModel3D, FishSchool3D } from './fishingFish3d';
import { fishingLights, fishingRenderer } from './fishingRender3d';

export interface FishingAppearance {
  catBreed: string;
  scale: number;
  keyboardLayout?: string;
  hachiwareOutfit?: string | null;
  hideHachiwareHeldProps?: boolean;
}
export interface CatReference { catBreed: string; keyboardLayout: string; headFractions: readonly number[] }
export type Hitbox = [left: number, top: number, right: number, bottom: number];
export type BoatPosition = [x: number, y: number];

export class FishingScene3D {
  hitbox: Hitbox = [0, 0, 0, 0];
  boatHitbox: Hitbox = [0, 0, 0, 0];
  anchor: BoatPosition = [1, 1];
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(0, 1, 1, 0, .1, 2500);
  private readonly boat = new FishingBoat3D();
  private readonly actors = new Map<string, FishingActor>();
  private readonly catchModels = new Map<FishKind, FishModel3D>();
  private readonly school = new FishSchool3D();
  private readonly swimmers: DesktopFish[] = [];
  private readonly released = new Set<number>();
  private readonly counts = new Map<FishKind, number>();
  private width = 1;
  private height = 1;
  private boatLimits: Hitbox = [0, 0, 1, 1];
  private route = new EdgeRoute({ left: 0, right: 100, top: 0, bottom: 100 });
  private pets: FishingActor[] = [];
  private seatedHeadHeights: number[] = [];
  private readonly projected = new THREE.Vector3();
  private readonly basketWorld = new THREE.Vector3();
  private readonly castPaw = new THREE.Vector3();
  private swatAt = -10;
  private nextSwat = 0;
  private swatter = 0;
  private watched: DesktopFish | undefined;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = fishingRenderer(canvas);
    this.camera.position.z = 1400;
    this.camera.updateMatrixWorld();
    this.boat.root.rotation.x = .64;
    this.scene.add(this.boat.root, this.school.root);
    fishingLights(this.scene);
  }

  setHachiwareOutfit(outfit?: string | null, hideHeld = false): void {
    const actor = this.actors.get(HACHIWARE.id);
    if (actor instanceof FishingHachiware3D) actor.setOutfit(outfit, hideHeld);
  }

  setAppearance(appearance: FishingAppearance): void {
    const skins = appearance.catBreed === DUO_CAT_ID ? [TUDOU, ORANGE_WHITE_LONGHAIR]
      : [[TUDOU, ORANGE_WHITE_LONGHAIR, HACHIWARE].find((skin) => skin.id === appearance.catBreed) ?? TUDOU];
    for (const actor of this.actors.values()) actor.root.visible = false;
    this.pets = skins.map((skin, i) => {
      let actor = this.actors.get(skin.id);
      if (!actor) {
        actor = skin.id === HACHIWARE.id ? new FishingHachiware3D() : new FishingCat3D(skin);
        this.actors.set(skin.id, actor);
        this.boat.deck.add(actor.root);
      }
      actor.root.visible = true;
      const duo = skins.length === 2;
      actor.root.scale.setScalar(duo ? 35 : 44);
      actor.root.position.set(duo ? i === 0 ? -35 : 33 : -5, 16.2, duo && i === 1 ? -7 : 3);
      return actor;
    });
    this.setHachiwareOutfit(appearance.hachiwareOutfit, appearance.hideHachiwareHeldProps);
    // Measure the visible heads in the seated pose, with the boat at unit scale.
    const previousScale = this.boat.root.scale.x;
    const previousRotation = this.boat.deck.rotation.clone();
    this.boat.root.scale.setScalar(1);
    this.boat.deck.rotation.set(0, -.084, 0);
    this.seatedHeadHeights = this.pets.map((actor, i) => {
      actor.pose({ phase: 'wait', age: 0, time: 0 }, false, -.52, .42, 0, i);
      return actor.headFraction(this.camera) * this.height;
    });
    this.boat.deck.rotation.copy(previousRotation);
    this.boat.root.scale.setScalar(previousScale);
  }

  resize(width: number, height: number, insets: Insets, appearance: FishingAppearance, reference?: CatReference): void {
    const resized = width !== this.width || height !== this.height;
    this.width = width;
    this.height = height;
    if (resized) {
      this.camera.right = width;
      this.camera.top = height;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.25, Math.sqrt(2_600_000 / (width * height))));
      this.renderer.setSize(width, height, false);
    }
    const [left, top, right, bottom] = insets;
    const workWidth = width - left - right;
    const workHeight = height - top - bottom;
    const edgeInset = Math.max(5, Math.min(49, workWidth * .14, workHeight * .14));
    this.route = new EdgeRoute({ left: left + edgeInset, right: width - right - edgeInset,
      top: top + edgeInset, bottom: height - bottom - edgeInset });
    const fitted = this.fitCats(appearance, reference);
    this.boat.root.scale.setScalar(fitted);
    // On a narrow display the water can extend past the edge without shrinking the cats.
    const wide = 402 * fitted < workWidth * .86;
    const tall = 231 * fitted < workHeight * .80;
    const leftSpace = Math.min((wide ? 201 : 98) * fitted, workWidth * .48);
    const rightSpace = Math.min((wide ? 201 : 135) * fitted, workWidth * .48);
    const topSpace = Math.min((tall ? 150 : 108) * fitted, workHeight * .66);
    const bottomSpace = Math.min((tall ? 81 : 67) * fitted, workHeight * .28);
    this.boatLimits = [left + leftSpace, top + topSpace, width - right - rightSpace, height - bottom - bottomSpace];
    const [minX, minY, maxX, maxY] = this.boatLimits;
    this.moveBoat(lerp(minX, maxX, this.anchor[0]), lerp(minY, maxY, this.anchor[1]));
  }

  private fitCats(appearance: FishingAppearance, reference?: CatReference): number {
    const duo = this.pets.length === 2;
    const layout108 = appearance.keyboardLayout === '108';
    const desktopHeight = Math.max(100, Math.round((layout108 ? 456 : 440) * appearance.scale));
    const measured = reference?.catBreed === appearance.catBreed && reference.keyboardLayout === appearance.keyboardLayout
      && reference.headFractions.length === this.pets.length ? reference.headFractions : undefined;
    // The desktop's nominal framing provides a baseline when the live reference
    // is unavailable, for example just after switching skins during fishing.
    const estimated = duo ? (layout108 ? [.25, .189] : [.227, .173])
      : appearance.catBreed === HACHIWARE.id ? [layout108 ? .318 : .38]
        : appearance.catBreed === TUDOU.id ? [layout108 ? .285 : .327] : [layout108 ? .222 : .257];
    const factors = this.seatedHeadHeights.map((height, i) => {
      const fraction = measured?.[i] ?? estimated[i];
      return desktopHeight * fraction / Math.max(1, height);
    });
    const boatScale = factors.reduce((sum, factor) => sum + factor, 0) / factors.length;
    for (const [i, cat] of this.pets.entries()) {
      cat.root.scale.setScalar((duo ? 35 : 44) * factors[i] / boatScale);
    }
    return boatScale;
  }

  get boatPosition(): BoatPosition {
    return [this.boat.root.position.x, this.height - this.boat.root.position.y];
  }

  /** 当前执竿猫咪（仅小八会说话）的头顶锚点，窗口像素坐标；不适合展示时返回 null。 */
  anglerSpeechAnchor(loop: FishingLoop): { x: number; y: number } | null {
    const actor = this.pets[loop.castNumber % this.pets.length];
    if (!(actor instanceof FishingHachiware3D) || !actor.root.visible) return null;
    const [left, top, right] = actor.headBounds(this.camera);
    if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
    return { x: (left + right) / 2 * this.width, y: top * this.height };
  }

  moveBoat(x: number, y: number): void {
    const [minX, minY, maxX, maxY] = this.boatLimits;
    x = THREE.MathUtils.clamp(x, minX, maxX);
    y = THREE.MathUtils.clamp(y, minY, maxY);
    this.anchor = [(x - minX) / (maxX - minX), (y - minY) / (maxY - minY)];
    this.boat.root.position.set(x, this.height - y, 22);
    this.boat.root.updateMatrixWorld(true);
    this.updateBasketHitbox();
    const s = this.boat.root.scale.x;
    this.boatHitbox = [x - 92 * s, y - 102 * s, x + 92 * s, y + 26 * s];
  }

  syncReleased(records: readonly CaughtFish[], time?: number): void {
    const next = new Set(records.map((record) => record.id));
    for (let i = this.swimmers.length - 1; i >= 0; i -= 1) {
      const swimmer = this.swimmers[i];
      if (next.has(swimmer.record.id)) continue;
      const { kind } = swimmer.record;
      this.counts.set(kind, this.counts.get(kind)! - 1);
      this.released.delete(swimmer.record.id);
      this.swimmers.splice(i, 1);
      if (this.watched === swimmer) this.watched = undefined;
    }
    for (const record of records) {
      if (this.released.has(record.id)) continue;
      this.released.add(record.id);
      this.swimmers.push(new DesktopFish(record, this.swimmers.length, time));
      this.counts.set(record.kind, (this.counts.get(record.kind) ?? 0) + 1);
    }
  }

  draw(loop: FishingLoop, dt: number): void {
    this.boat.prepare(loop);
    this.boat.root.updateMatrixWorld(true);
    const basket = this.boat.root.localToWorld(this.basketWorld.copy(this.boat.landing));
    const active = loop.castNumber % this.pets.length;
    const boatX = this.boat.root.position.x;
    const boatY = this.height - this.boat.root.position.y;
    const atRest = loop.phase === 'rest' || loop.phase === 'wait';
    let nearestDistance = Infinity;
    let closest: DesktopFish | undefined;
    this.school.prepare(this.counts);
    for (const swimmer of this.swimmers) {
      swimmer.swim(this.route, loop.time, dt, loop.scare);
      const { x, y, heading, burst, jump } = swimmer.pose;
      const entry = ease(jump);
      const renderedX = lerp(basket.x, x, entry);
      const renderedY = lerp(basket.y + 2, this.height - y, entry) + 44 * Math.sin(jump * Math.PI);
      const faceLeft = Math.cos(heading) < 0;
      const pitch = Math.sin(loop.time * 2 + swimmer.record.id) * .1;
      const yaw = (faceLeft ? Math.PI : 0) + (faceLeft ? 1 : -1) * (.21 + .12 * Math.sin(loop.time * 3 + swimmer.record.id));
      const roll = -Math.sin(heading) * (faceLeft ? -.98 : .98) + Math.sin(jump * Math.PI) * (faceLeft ? 1 : -1);
      const size = (swimmer.record.kind === 'topmouth' ? 11 : 13) * lerp(.73, 1, entry);
      this.school.write(swimmer.record.kind, renderedX, renderedY, lerp(130, -72, entry), pitch, yaw, roll,
        size, loop.time * (8 + burst * 8) + swimmer.record.id, burst);
      const distance = Math.hypot(x - boatX, (y - boatY - 27) * 1.65);
      if (jump === 1 && atRest && distance < 220 && distance < nearestDistance) {
        closest = swimmer;
        nearestDistance = distance;
      }
    }
    this.school.finish();
    if (closest && nearestDistance < 104 && loop.time > this.nextSwat && loop.scare < .36) {
      this.swatAt = loop.time;
      this.nextSwat = loop.time + 4.8;
      this.swatter = this.pets.length === 2 && loop.phase === 'wait' ? 1 - active : active;
      this.watched = closest;
    }
    const swipeAge = loop.time - this.swatAt;
    if (swipeAge > .29 && this.watched) {
      this.watched.dart();
      this.watched = undefined;
    }
    const swipe = swipeAge < .6 ? Math.sin(Math.PI * ease(swipeAge / .6)) : 0;
    for (const [i, actor] of this.pets.entries()) {
      const actorX = boatX + actor.root.position.x * this.boat.root.scale.x;
      const gaze = closest ? THREE.MathUtils.clamp((closest.pose.x - actorX) / 120, -.9, 1) : -.52;
      const fishing = i === active && loop.phase !== 'rest';
      actor.pose(loop, fishing, fishing && loop.phase !== 'wait' ? -.50 : gaze, closest ? .88 : .42,
        i === this.swatter ? swipe : 0, i);
    }
    const angler = this.pets[active];
    if (loop.phase === 'rest') this.castPaw.set(-43, 29, 27);
    else this.castPaw.copy(angler.paw).applyMatrix4(this.boat.deck.matrix);
    this.boat.tackle(loop, this.castPaw, angler instanceof FishingHachiware3D && loop.phase !== 'rest');
    this.animateCatch(loop);
    this.renderer.render(this.scene, this.camera);
  }

  private animateCatch(loop: FishingLoop): void {
    for (const model of this.catchModels.values()) model.root.visible = false;
    if (loop.phase !== 'reel' || !loop.target || loop.age < .15) return;
    let model = this.catchModels.get(loop.target);
    if (!model) {
      model = new FishModel3D(loop.target);
      this.catchModels.set(loop.target, model);
      this.boat.root.add(model.root);
    }
    const flight = unit((loop.age - .15) / 1.83);
    const bob = this.boat.floatAt;
    const land = this.boat.landing;
    model.root.visible = true;
    model.root.position.set(lerp(bob.x, land.x, flight),
      lerp(4, land.y - 11, flight) + Math.sin(Math.PI * flight) * 150, lerp(bob.z, land.z + 12, flight));
    model.root.rotation.set(-.56 + flight * .65, -.22 + Math.sin(flight * 7.5) * .58,
      1.02 - flight * 2.6, 'ZYX');
    model.root.scale.setScalar(lerp(11, 20, Math.sin(Math.PI * flight)));
    model.pose(flight * 27, .88);
  }

  private updateBasketHitbox(): void {
    const basket = this.boat.basket;
    const min = new THREE.Vector2(Infinity, Infinity);
    const max = new THREE.Vector2(-Infinity, -Infinity);
    for (const dx of [-22, 22]) for (const dy of [-3, 42]) for (const dz of [-21, 21]) {
      const point = basket.localToWorld(this.projected.set(dx, dy, dz)).project(this.camera);
      const x = (point.x + 1) * this.width / 2;
      const y = (1 - point.y) * this.height / 2;
      min.x = Math.min(min.x, x); min.y = Math.min(min.y, y);
      max.x = Math.max(max.x, x); max.y = Math.max(max.y, y);
    }
    const padX = Math.max(0, (24 - (max.x - min.x)) / 2);
    const padY = Math.max(0, (24 - (max.y - min.y)) / 2);
    this.hitbox = [min.x - padX, min.y - padY, max.x + padX, max.y + padY];
  }

  dispose(): void {
    this.school.dispose();
    this.boat.root.removeFromParent();
    disposeFishingMeshes(this.boat.root);
    this.renderer.dispose();
  }
}
