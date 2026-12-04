export const FISH_KINDS = ['crucian', 'topmouth', 'blueLoach'] as const;
export type FishKind = typeof FISH_KINDS[number];

export const FISH_SPECIES = {
  crucian: { name: '小鲫鱼', rarity: '常见', note: '圆身银鳞，游起来慢悠悠。' },
  topmouth: { name: '麦穗鱼', rarity: '少见', note: '细长的身子，侧线泛着金光。' },
  blueLoach: { name: '蓝纹鳅', rarity: '稀有', note: '蓝色横纹和小须。持续打字时更容易遇到。' },
} satisfies Record<FishKind, { name: string; rarity: string; note: string }>;

export interface CaughtFish { id: number; kind: FishKind; caughtAt: number; released: boolean; releasedAt?: number }
export interface FishingJournal { fish: CaughtFish[]; history: number[] }
export type Insets = [left: number, top: number, right: number, bottom: number];
export type FishingPhase = 'cast' | 'wait' | 'bite' | 'reel' | 'rest';
export interface SwimPose { x: number; y: number; heading: number; burst: number; jump: number }

export const unit = (n: number): number => Math.min(1, Math.max(0, n));
export const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;
export const ease = (t: number): number => unit(t) ** 2 * (3 - 2 * unit(t));

export class FishingLoop {
  time = 0;
  phase: FishingPhase = 'cast';
  age = 0;
  pressure = 0;
  focus = 0;
  scare = 0;
  target: FishKind | null = null;
  castNumber = 0;
  private work = 0;
  private keystrokes = 0;
  private biteAt = 27;
  private lastTyping = -10;
  private restLength = 7;

  constructor(private readonly random = Math.random) {}

  type(count: number): void {
    if (count <= 0) return;
    if (this.time - this.lastTyping > 1.4) this.scare = 1;
    this.lastTyping = this.time;
    this.keystrokes += count;
    this.pressure = Math.min(1, this.pressure + .105 * Math.min(12, count));
  }

  step(dt: number): FishKind | null {
    this.time += dt;
    this.age += dt;
    const active = this.time - this.lastTyping;
    this.pressure *= Math.exp(-dt / 2.6);
    this.focus = unit(this.focus + dt * (active < 2.8 && this.pressure > .22 ? 1 / 28 : -1 / 15));
    this.scare = active < 1.35 ? Math.max(.76, this.scare - dt * .18) : this.scare * Math.exp(-dt / 2.6);

    switch (this.phase) {
      case 'cast':
        if (this.age >= 1.35) this.enter('wait');
        break;
      case 'wait':
        this.work += dt;
        if (this.work >= this.biteAt || this.keystrokes >= 200) {
          this.keystrokes = this.keystrokes >= 200 ? this.keystrokes - 200 : 0;
          const chance = this.random();
          const blueChance = .012 + .105 * ease((this.focus - .36) / .64);
          this.target = chance < blueChance ? 'blueLoach' : chance < blueChance + .23 ? 'topmouth' : 'crucian';
          this.enter('bite');
        }
        break;
      case 'bite':
        if (this.age >= .75) this.enter('reel');
        break;
      case 'reel':
        if (this.age >= 1.98) {
          this.restLength = 9 + this.random() * 6;
          this.enter('rest');
          return this.target;
        }
        break;
      case 'rest':
        if (this.age >= this.restLength) {
          this.target = null;
          this.castNumber += 1;
          this.biteAt = 590 + this.random() * 590;
          this.work = 0;
          this.enter('cast');
        }
        break;
    }
    return null;
  }

  private enter(phase: FishingPhase): void {
    this.phase = phase;
    this.age = 0;
  }
}

export interface SwimArea { left: number; right: number; top: number; bottom: number }

/** Distance-based, rounded route so fish stay in the edge band even during turns. */
export class EdgeRoute {
  readonly length: number;
  readonly straight: number;
  private readonly side: number;
  private readonly radius: number;
  private readonly arc: number;

  constructor(private readonly area: SwimArea) {
    const w = area.right - area.left;
    const h = area.bottom - area.top;
    this.radius = Math.min(56, w / 4, h / 4);
    this.straight = w - 2 * this.radius;
    this.side = h - 2 * this.radius;
    this.arc = Math.PI * this.radius / 2;
    this.length = 2 * (this.straight + this.side) + 4 * this.arc;
  }

  sample(distance: number, spread: number, out: SwimPose): void {
    const { left, right, top, bottom } = this.area;
    const { radius: r, arc, straight, side, length } = this;
    let d = ((distance % length) + length) % length;
    if (d < straight) {
      out.x = right - r - d; out.y = bottom + spread; out.heading = Math.PI; return;
    }
    d -= straight;
    if (d < arc) return this.corner(d, left + r, bottom - r, Math.PI / 2, spread, out);
    d -= arc;
    if (d < side) {
      out.x = left - spread; out.y = bottom - r - d; out.heading = -Math.PI / 2; return;
    }
    d -= side;
    if (d < arc) return this.corner(d, left + r, top + r, Math.PI, spread, out);
    d -= arc;
    if (d < straight) {
      out.x = left + r + d; out.y = top - spread; out.heading = 0; return;
    }
    d -= straight;
    if (d < arc) return this.corner(d, right - r, top + r, 3 * Math.PI / 2, spread, out);
    d -= arc;
    if (d < side) {
      out.x = right + spread; out.y = top + r + d; out.heading = Math.PI / 2; return;
    }
    this.corner(d - side, right - r, bottom - r, 0, spread, out);
  }

  private corner(d: number, x: number, y: number, start: number, spread: number, out: SwimPose): void {
    const angle = start + d / this.radius;
    const r = this.radius + spread;
    out.x = x + r * Math.cos(angle);
    out.y = y + r * Math.sin(angle);
    out.heading = angle + Math.PI / 2;
  }
}

export class DesktopFish {
  readonly pose: SwimPose = { x: 0, y: 0, heading: 0, burst: 0, jump: 0 };
  private recoil = 0;
  private joinOffset: number | undefined;

  constructor(readonly record: CaughtFish, private readonly order: number, readonly bornAt = -1000) {}

  dart(): void { this.recoil = 1; }

  swim(route: EdgeRoute, time: number, dt: number, scare: number): void {
    this.recoil *= Math.exp(-dt * 2.6);
    const school = Math.floor(this.order / 9);
    const member = this.order % 9;
    const seed = ((this.record.id * 97) % 137) / 137;
    const speed = 37 + 2 * (school % 3);
    const journey = 38 + time * speed + school * 246 + member * 16;
    const age = time - this.bornAt;
    if (this.joinOffset === undefined && age < 4) {
      const nearBoat = Math.min(155, route.straight * .4);
      this.joinOffset = ((nearBoat - journey) % route.length + route.length) % route.length;
      if (this.joinOffset > route.length / 2) this.joinOffset -= route.length;
    }
    const join = (this.joinOffset ?? 0) * (1 - ease((age - 2) / 34));
    const burst = Math.max(scare, this.recoil);
    route.sample(journey + join + burst * ((seed - .43) * 155 + this.recoil * 60),
      (member % 3 - 1) * 8 + Math.sin(time * 1.6 + seed * 20) * 4 + (seed - .5) * burst * 49, this.pose);
    this.pose.burst = burst;
    this.pose.jump = unit(age / 1.15);
  }
}
