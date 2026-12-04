type FishRarity = '常见' | '少见' | '稀有';
interface FishSpecies { name: string; rarity: FishRarity; note: string; weight: number; focusBonus?: number }

export const FISH_SPECIES = {
  crucian: { name: '小鲫鱼', rarity: '常见', note: '圆身银鳞，游起来慢悠悠。', weight: 36 },
  topmouth: { name: '麦穗鱼', rarity: '少见', note: '细长的身子，侧线泛着金光。', weight: 18 },
  blueLoach: { name: '蓝纹鳅', rarity: '稀有', note: '蓝色横纹和小须。持续打字时更容易遇到。', weight: 1.2, focusBonus: 10.5 },
  goldenWhiteCloud: { name: '金丝鱼', rarity: '常见', note: '细金线从鳃盖延伸到尾柄，红尾前有一枚黑点。', weight: 10 },
  rosyBitterling: { name: '胭脂鳑鲏', rarity: '常见', note: '菱形的银紫鱼身带着胭脂红，尾侧有一道蓝痕。', weight: 8 },
  silverHalfbeak: { name: '银针鱵', rarity: '常见', note: '贴着水面游，下颌像一根细长的银针。', weight: 7 },
  tigerBarb: { name: '虎皮鱼', rarity: '常见', note: '橘金鱼身横披四道黑纹，鳍尖像沾了朱砂。', weight: 7 },
  calicoKoi: { name: '三色锦鲤', rarity: '少见', note: '象牙白底，披着朱红和墨黑的色块，嘴边有短须。', weight: 4 },
  jadeGoby: { name: '翡翠虾虎', rarity: '少见', note: '扁头和圆胸鳍贴近水底，背上竖着两片小旗。', weight: 3 },
  pearlGourami: { name: '珍珠丝足鲈', rarity: '少见', note: '珍珠斑点间穿过一条深线，两根丝足轻扫水底。', weight: 3 },
  cloudedCatfish: { name: '白须鲶', rarity: '少见', note: '青灰宽头下垂着白须，尾部托着一片长臀鳍。', weight: 3 },
  telescopeGoldfish: { name: '墨蝶金鱼', rarity: '稀有', note: '乌黑圆腹映着铜光，一对凸眼和蝶翼般的双尾。', weight: 1.15, focusBonus: 1.6 },
  emeraldBetta: { name: '翠羽斗鱼', rarity: '稀有', note: '尾鳍像翡翠折扇，腹下拖着一幅长鳍。', weight: 1.05, focusBonus: 1.6 },
  checkerPuffer: { name: '棋格河豚', rarity: '稀有', note: '圆肚皮上方布着深绿棋斑，短桨似的尾鳍小幅摆动。', weight: 1, focusBonus: 1.6 },
  flowerEel: { name: '花鳗', rarity: '稀有', note: '琥珀斑散在细长的鱼身上，背鳍沿着尾部连成波带。', weight: .8, focusBonus: 1.6 },
  speckledSeaBass: { name: '斑点海鲈', rarity: '常见', note: '青银色的长身上散布墨斑，两片背鳍之间留着一道浅凹。', weight: 5.4 },
  redSeaBream: { name: '真鲷', rarity: '少见', note: '高背拱起一列红棘，珊瑚红的鳞片上闪着蓝点。', weight: 3.4 },
  clownfish: { name: '橙带小丑鱼', rarity: '常见', note: '三道黑边白带围住橙红鱼身，圆尾拨水时像一把小扇。', weight: 4.8 },
  reefTriggerfish: { name: '斜纹扳机鱼', rarity: '常见', note: '前背竖着一根长棘，深色斜带一路掠过奶白鱼腹。', weight: 4.2 },
  lionfish: { name: '赤纹狮子鱼', rarity: '少见', note: '细长背棘逐根竖起，两侧的花纹胸鳍向外张开。', weight: 2.8 },
  oceanSunfish: { name: '翻车鱼', rarity: '少见', note: '短圆鱼身托着上下两片长鳍，尾缘像一排圆钝的褶边。', weight: 2.4 },
  blueMarlin: { name: '蓝枪鱼', rarity: '稀有', note: '细长的吻像一柄枪，深蓝鱼背下掠过几道亮蓝竖纹。', weight: .78, focusBonus: 1.7 },
  lanternAnglerfish: { name: '灯笼鮟鱇', rarity: '稀有', note: '宽嘴上方悬着一盏小灯，暗紫鱼身上散落几点微光。', weight: .57, focusBonus: 1.55 },
  reefOctopus: { name: '珊瑚章鱼', rarity: '少见', note: '橘红的圆头下面垂着八条腕，浅色吸盘一圈圈伸向腕尖。', weight: 2.6 },
  redKingCrab: { name: '红帝王蟹', rarity: '稀有', note: '砖红棘壳下伸出长足，前方一大一小两只螯随步子轻摆。', weight: .69, focusBonus: 1.45 },
} satisfies Record<string, FishSpecies>;

export type FishKind = keyof typeof FISH_SPECIES;
export const FISH_KINDS = Object.keys(FISH_SPECIES) as FishKind[];

const rarityOrder: Record<FishRarity, number> = { 稀有: 0, 少见: 1, 常见: 2 };
const catchWeights = FISH_KINDS.map((kind) => {
  const species: FishSpecies = FISH_SPECIES[kind];
  return { kind, weight: species.weight, bonus: species.focusBonus ?? 0, order: rarityOrder[species.rarity] };
}).sort((a, b) => a.order - b.order);
const totalWeight = catchWeights.reduce((sum, fish) => sum + fish.weight, 0);
const totalBonus = catchWeights.reduce((sum, fish) => sum + fish.bonus, 0);

export interface CaughtFish { id: number; kind: FishKind; caughtAt: number; released: boolean; releasedAt?: number }
export interface FishingJournal { fish: CaughtFish[]; history: number[] }
export type Insets = [left: number, top: number, right: number, bottom: number];
export type FishingPhase = 'cast' | 'wait' | 'bite' | 'reel' | 'rest';
export interface SwimPose { x: number; y: number; heading: number; burst: number; jump: number }

export const unit = (n: number): number => Math.min(1, Math.max(0, n));
export const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;
export const ease = (t: number): number => unit(t) ** 2 * (3 - 2 * unit(t));

function rollFish(chance: number, focus: number): FishKind {
  const bonus = ease((focus - .36) / .64);
  let ticket = chance * (totalWeight + bonus * totalBonus);
  for (const fish of catchWeights) {
    ticket -= fish.weight + bonus * fish.bonus;
    if (ticket < 0) return fish.kind;
  }
  return catchWeights[catchWeights.length - 1].kind;
}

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
          this.target = rollFish(chance, this.focus);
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
