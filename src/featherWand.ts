export type WandCatId = 'tudou' | 'orange-white-longhair' | 'hachiware';

interface Point {
  x: number;
  y: number;
}

type Action = 'watch' | 'run' | 'windup' | 'strike' | 'recover';

export interface WandCat extends Point {
  id: WandCatId;
  facing: -1 | 1;
  turn: number;
  lift: number;
  tilt: number;
  vx: number;
  vy: number;
  stride: number;
  gait: number;
  crouch: number;
  reach: number;
  pawX: number;
  pawY: number;
  action: Action;
  age: number;
  cooldown: number;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const lerp = (start: number, end: number, amount: number) => start + (end - start) * amount;
const ease = (x: number) => x * x * (3 - 2 * x);

export class FeatherWand {
  readonly cats: WandCat[] = [];
  readonly feather = { x: 0, y: 0, vx: 0, vy: 0, angle: 0, trail: 0 };
  readonly pointer = { x: 0, y: 0, inside: false };
  readonly tip = { x: 0, y: 0 };
  width = 960;
  height = 540;
  size = 1;
  time = 0;
  private handleSide = -1;
  private handleAngle = -1;
  private handleVertical = 1;
  private lastMotion: Point = { x: 0, y: 0 };
  private motionAt = -Infinity;
  private contactAt = -Infinity;
  private started = false;
  private spawn: Point = { x: 0.71, y: 0.76 };

  resize(width: number, height: number): void {
    const horizontal = width / this.width;
    const vertical = height / this.height;
    this.width = width;
    this.height = height;
    for (const point of [...this.cats, this.feather, this.pointer, this.tip, this.lastMotion]) {
      point.x *= horizontal;
      point.y *= vertical;
    }
    for (const cat of this.cats) {
      cat.pawX *= horizontal;
      cat.pawY *= vertical;
    }
  }

  setAppearance(appearance: string, scale: number, spawn = this.spawn): void {
    this.spawn = spawn;
    this.size = clamp(scale, .12, Math.min(2.8, this.height / 173));
    const ids: WandCatId[] = appearance === 'tudou-facai' ? ['tudou', 'orange-white-longhair']
      : [appearance === 'orange-white-longhair' || appearance === 'hachiware' ? appearance : 'tudou'];
    const previous = this.cats.slice();
    this.cats.length = 0;
    for (const id of ids) {
      const existing = previous.find((cat) => cat.id === id);
      if (existing) {
        this.cats.push(existing);
        continue;
      }
      const offset = ids.length === 2 ? (id === 'tudou' ? 1 : -1) : 0;
      const origin = previous[0] ?? { x: this.width * spawn.x, y: this.height * spawn.y };
      const x = clamp(origin.x + offset * 42 * this.size, 92 * this.size, this.width - 92 * this.size);
      const y = clamp(origin.y + offset * 22 * this.size, 145 * this.size, this.height - 18 * this.size);
      this.cats.push({
        id, x, y, facing: 1, turn: 1, lift: 0, tilt: 0, pawX: x, pawY: y,
        vx: 0, vy: 0, stride: 0, gait: 0, crouch: 0, reach: 0,
        action: 'watch', age: 0, cooldown: 0,
      });
    }
  }

  movePointer(relativeX: number, relativeY: number, inside: boolean): void {
    this.pointer.inside = inside;
    if (!inside) return;
    const x = relativeX * this.width;
    const y = relativeY * this.height;
    if (!this.started || Math.hypot(x - this.lastMotion.x, y - this.lastMotion.y) > 2) {
      this.motionAt = this.time;
      this.lastMotion = { x, y };
    }
    this.pointer.x = x;
    this.pointer.y = y;
    this.handleSide = x < 110 ? 1 : x > this.width - 110 ? -1 : this.handleSide;
    if (!this.started) {
      this.started = true;
      this.handleAngle = this.handleSide;
      this.handleVertical = y > this.height - 128 ? -1 : 1;
      this.feather.x = clamp(x + this.handleSide * 70, 27, this.width - 27);
      this.feather.y = clamp(y + 87 * this.handleVertical, 30, this.height - 36);
    }
  }

  get hasToy(): boolean {
    return this.started;
  }

  step(dt: number): void {
    this.time += dt;
    if (!this.started) return;
    const { pointer, feather } = this;
    const active = pointer.inside && this.time - this.motionAt < 3.4 + Math.max(0, this.width - 960) * .0012;
    const motion = Math.exp(-(this.time - this.motionAt) * 3.2);
    this.handleAngle = lerp(this.handleAngle, this.handleSide, 1 - Math.exp(-dt * 14));
    this.handleVertical = lerp(this.handleVertical, pointer.y > this.height - 128 ? -1 : 1, 1 - Math.exp(-dt * 14));
    this.tip.x = pointer.x + 47 * this.handleAngle;
    this.tip.y = pointer.y + 37 * this.handleVertical;
    const targetX = clamp(this.tip.x + this.handleAngle * 19 + motion * Math.sin(this.time * 13) * 9, 30, this.width - 30);
    const targetY = clamp(this.tip.y + this.handleVertical * (47 + motion * Math.cos(this.time * 13) * 9), 28, this.height - 41);
    const tension = 1 - feather.trail;
    feather.vx += ((targetX - feather.x) * 69 * tension - feather.vx * 11 * tension) * dt;
    feather.vy += ((targetY - feather.y) * 74 * tension - feather.vy * 11 * tension) * dt;
    feather.x = clamp(feather.x + feather.vx * dt, 21, this.width - 21);
    feather.y = clamp(feather.y + feather.vy * dt, 18, this.height - 33);
    feather.angle = clamp(-feather.vx / 360, -1.18, 1.18) + Math.sin(this.time * 18.5) * (0.08 + motion * 0.22);
    feather.trail = Math.max(0, feather.trail - dt);
    for (const cat of this.cats) this.stepCat(cat, dt, active);
  }

  private stepCat(cat: WandCat, dt: number, active: boolean): void {
    const { feather, size } = this;
    const facai = cat.id === 'orange-white-longhair';
    const hachiware = cat.id === 'hachiware';
    const pair = this.cats.length === 2;
    const pawOffsetX = (hachiware ? 53 : facai ? 63 : 70) * size;
    const pawOffsetY = (hachiware ? 63 : facai ? 72 : 73) * size;
    const windupReach = hachiware ? .24 : facai ? .08 : .50;
    const crouch = hachiware ? .57 : facai ? 1 : .18;
    const dx = feather.x - cat.x;
    const level = Math.abs(cat.y - feather.y);
    const featherX = feather.x - Math.sin(feather.angle) * 13;
    const featherY = feather.y + 16;
    cat.age += dt;
    cat.cooldown = Math.max(0, cat.cooldown - dt);
    cat.tilt = Math.sin(this.time * 4.6 + Number(facai)) * 0.012;
    cat.lift = lerp(cat.lift, 0, 1 - Math.exp(-dt * 24));
    cat.crouch = lerp(cat.crouch, 0, 1 - Math.exp(-dt * 10));
    cat.reach = lerp(cat.reach, 0, 1 - Math.exp(-dt * 15));
    const catSpeed = Math.hypot(cat.vx, cat.vy);
    const gait = cat.action === 'run' ? clamp((catSpeed - 22 * size) / (175 * size), 0, 1) : 0;
    cat.gait = lerp(cat.gait, gait, 1 - Math.exp(-dt * 12));

    if (cat.action !== 'strike' && cat.action !== 'windup' && Math.abs(dx) > 23 * size) {
      cat.facing = dx < 0 ? -1 : 1;
    }
    cat.turn = lerp(cat.turn, cat.facing, 1 - Math.exp(-dt * 18));

    if (cat.action === 'windup') {
      const duration = hachiware ? .25 : facai ? .36 : .31;
      const anticipation = ease(clamp(cat.age / duration, 0, 1));
      cat.crouch = crouch * anticipation;
      cat.reach = windupReach * anticipation;
      cat.pawX = cat.x + pawOffsetX * cat.facing;
      cat.pawY = cat.y - pawOffsetY;
      if (!active || Math.abs(dx) > (facai ? 200 : 145) * size) {
        this.recover(cat);
      } else if (cat.age >= duration) {
        cat.action = 'strike';
        cat.age = 0;
      }
      return;
    }
    if (cat.action === 'strike') {
      const duration = hachiware ? .27 : facai ? .30 : .19;
      const t = clamp(cat.age / duration, 0, 1);
      cat.crouch = crouch * (1 - ease(clamp(t / 0.28, 0, 1)));
      cat.reach = lerp(windupReach, 1, ease(clamp(t / 0.24, 0, 1))) *
        (1 - 0.52 * ease(clamp((t - 0.68) / 0.32, 0, 1)));
      cat.lift = hachiware ? 18 * size * Math.sin(Math.PI * t) :
        facai ? 31 * size * Math.sin(Math.PI * Math.sqrt(t)) : 2 * size;
      cat.tilt = hachiware ? (.06 - .19 * t) * cat.facing :
        facai ? size * (0.09 - 0.20 * t) * cat.facing : cat.tilt;
      const travel = hachiware ? 25 : facai ? (pair ? 81 : 67) : 8;
      const velocity = 6 * t * (1 - t) * travel * size / duration;
      cat.x = clamp(cat.x + velocity * cat.facing * dt, 80 * size, this.width - 80 * size);
      const pawX = cat.x + pawOffsetX * cat.facing;
      const pawY = cat.y - pawOffsetY - cat.lift;
      const aim = cat.cooldown === 0
        ? Math.min(1, 19 * size / Math.max(1, Math.hypot(pawX - featherX, pawY - featherY))) : 0;
      cat.pawX = lerp(pawX, featherX, aim);
      cat.pawY = lerp(pawY, featherY, aim);
      if (cat.cooldown === 0 && cat.reach >= 0.92 &&
        Math.hypot((cat.pawX - featherX) / 1.2, cat.pawY - featherY) < 16 * size + 5) {
        // Recoil is fed into the same spring used when the mouse swings the toy.
        feather.vx = feather.vx * 0.28 + (facai ? 870 : 425) * cat.facing;
        feather.vy = Math.min(feather.vy * 0.25, 0) - (facai ? 540 : 275);
        feather.trail = facai ? 0.30 : 0.21;
        this.contactAt = this.time;
        cat.cooldown = facai ? 1.70 : 1.55;
      }
      if (t === 1) this.recover(cat);
      return;
    }
    if (cat.action === 'recover' && cat.age < (hachiware ? .26 : facai ? .24 : .16)) {
      if (hachiware) cat.crouch = .43 * Math.sin(Math.PI * cat.age / .26);
      if (facai) cat.crouch = Math.max(cat.crouch, 0.45 * Math.sin(Math.PI * cat.age / 0.24));
      return;
    }

    const reach = (hachiware ? 66 : facai ? (pair ? 127 : 101) : 68) * size;
    const restY = (hachiware ? 98 : facai ? (pair ? 94 : 115) : (pair ? 116 : 91)) * size;
    const goalX = clamp(feather.x - cat.facing * reach, 86 * size, this.width - 86 * size);
    const goalY = clamp(feather.y + restY, 139 * size, this.height - 16 * size);
    const partnerPlaying = this.cats.some((other) =>
      other !== cat && (other.action === 'strike' || other.action === 'windup'));
    const canReach = Math.abs(dx - cat.facing * reach) < 33 * size && Math.abs(level - restY) < 36 * size;
    const featherSpeed = Math.hypot(feather.vx, feather.vy);
    if (active && this.time > 0.42 && canReach && catSpeed < 117 * size && featherSpeed < (facai ? 220 : 185) &&
      cat.cooldown === 0 && !partnerPlaying && this.time - this.contactAt > 0.40 &&
      (this.time - this.motionAt < 2.2 || this.time - this.contactAt > 3.7)) {
      cat.action = 'windup';
      cat.age = 0;
      cat.vx = 0;
      cat.vy = 0;
      return;
    }

    // Two lanes and different stopping distances keep both cats visible.
    const desktopPace = clamp(Math.sqrt(this.width / 960), .75, 1.75);
    const speed = (hachiware ? 316 : facai ? 336 : 290) * Math.sqrt(size) * desktopPace;
    const distance = Math.hypot(goalX - cat.x, goalY - cat.y);
    const pace = active ? Math.min(speed, Math.max(0, (distance - 10 * size) * 5.7)) : 0;
    const drag = 1 - Math.exp(-dt * (active ? 7.5 : 10));
    cat.vx = lerp(cat.vx, (goalX - cat.x) * pace / Math.max(1, distance), drag);
    cat.vy = lerp(cat.vy, (goalY - cat.y) * pace / Math.max(1, distance), drag);
    cat.x += cat.vx * dt;
    cat.y += cat.vy * dt;
    if (catSpeed > 32 * size) {
      cat.action = 'run';
      cat.stride += dt * ((hachiware ? 9.4 : 7.5) + catSpeed / 90);
      const rebound = 0.5 - 0.5 * Math.cos(cat.stride * 2 * Math.PI);
      cat.lift = size * cat.gait * (0.7 + (hachiware ? 6.5 : 4.2) * rebound);
      cat.tilt += 0.028 * cat.gait * Math.sin(cat.stride * Math.PI);
    } else {
      cat.action = 'watch';
    }
  }

  private recover(cat: WandCat): void {
    cat.action = 'recover';
    cat.age = 0;
    cat.cooldown = Math.max(cat.cooldown, 0.60);
  }
}
