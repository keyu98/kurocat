/**
 * 台词气泡调度框架：场景注册表 + 单气泡仲裁调度器。
 *
 * 场景注册表是唯一的扩展点——新场景只需调用 registerScene() 注册
 * 文案与冷却，不需要改动框架代码。调度器保证同时只显示一个气泡，
 * 按优先级仲裁（提醒类 > 互动反馈 > idle 闲聊），每个场景独立冷却。
 */

/** 渲染层使用的角色头顶锚点（窗口 CSS 像素坐标）。 */
export interface SpeechAnchor {
  x: number;
  y: number;
  /** 气泡是否翻转到锚点左侧（靠近右边缘或角色朝左时使用）。 */
  flip: boolean;
}

/** 请求台词时可携带的变量，用于 condition 判断与 {占位符} 替换。 */
export type SpeechRequestVars = Record<string, string | number | boolean | undefined>;

export type SpeechCondition = (vars: SpeechRequestVars) => boolean;

export type SpeechSceneHandler = (scene: string, vars?: SpeechRequestVars) => void;

export interface SpeechLineDef {
  text: string;
  /** 权重随机权重，默认 1。 */
  weight?: number;
}

export interface SpeechSceneDef {
  /** 场景 id，如 'headPat'、'fishCatch'。 */
  scene: string;
  /** 优先级：数值越大越优先，可打断低优先级气泡。 */
  priority: number;
  /** 每次展示后的冷却秒数，冷却期内同场景请求被拒绝。 */
  cooldownSec: number;
  lines: SpeechLineDef[];
  /** 可选条件：根据请求变量决定是否放行（如稀有鱼专属台词）。 */
  condition?: SpeechCondition;
  /** 单次展示时长，默认 SPEECH_DEFAULT_DURATION_SEC 秒。 */
  durationSec?: number;
}

export interface SpeechUtterance {
  scene: string;
  text: string;
  priority: number;
  durationSec: number;
}

export const SPEECH_DEFAULT_DURATION_SEC = 2.8;

const PLACEHOLDER_PATTERN = /\{([^{}]+)\}/g;

function substitutePlaceholders(text: string, vars: SpeechRequestVars): string {
  return text.replace(PLACEHOLDER_PATTERN, (token, key: string) =>
    key in vars ? String(vars[key]) : token);
}

export interface SpeechDirectorOptions {
  /** 可注入的随机源（测试用），默认 Math.random。 */
  random?: () => number;
}

/**
 * 单气泡调度器：同时只展示一个气泡；高优先级请求可打断当前气泡，
 * 同优先级或更低优先级请求在展示期间被丢弃；每场景独立冷却。
 */
export class SpeechDirector {
  private readonly scenes = new Map<string, SpeechSceneDef>();
  private readonly lastAcceptedAt = new Map<string, number>();
  private current: (SpeechUtterance & { since: number }) | null = null;
  private readonly random: () => number;

  constructor(options: SpeechDirectorOptions = {}) {
    this.random = options.random ?? Math.random;
  }

  registerScene(def: SpeechSceneDef): void {
    if (!def.scene || !Number.isFinite(def.priority) || !def.lines.length) return;
    this.scenes.set(def.scene, { ...def, lines: def.lines.map((line) => ({ ...line })) });
  }

  unregisterScene(scene: string): void {
    this.scenes.delete(scene);
    this.lastAcceptedAt.delete(scene);
    if (this.current?.scene === scene) this.current = null;
  }

  hasScene(scene: string): boolean {
    return this.scenes.has(scene);
  }

  clear(): void {
    this.scenes.clear();
    this.lastAcceptedAt.clear();
    this.current = null;
  }

  /**
   * 请求某个场景的台词。返回被接受（正在或即将展示）的台词；
   * 场景未注册、冷却中、条件不满足或优先级不足时返回 null。
   */
  request(scene: string, vars: SpeechRequestVars = {}, now = 0): SpeechUtterance | null {
    const def = this.scenes.get(scene);
    if (!def) return null;
    this.expireCurrent(now);
    const last = this.lastAcceptedAt.get(scene);
    if (last !== undefined && now - last < def.cooldownSec) return null;
    if (def.condition && !def.condition(vars)) return null;
    if (this.current && def.priority <= this.current.priority) return null;
    const line = this.pickLine(def.lines);
    if (!line) return null;
    this.lastAcceptedAt.set(scene, now);
    this.current = {
      scene,
      text: substitutePlaceholders(line.text, vars),
      priority: def.priority,
      durationSec: def.durationSec ?? SPEECH_DEFAULT_DURATION_SEC,
      since: now,
    };
    return this.utterance();
  }

  /** 推进时钟：到期的气泡自动消失，返回当前应展示的气泡（可能为 null）。 */
  tick(now = 0): SpeechUtterance | null {
    this.expireCurrent(now);
    return this.utterance();
  }

  get active(): SpeechUtterance | null {
    return this.utterance();
  }

  private expireCurrent(now: number): void {
    if (this.current && now - this.current.since >= this.current.durationSec) this.current = null;
  }

  private utterance(): SpeechUtterance | null {
    if (!this.current) return null;
    const { scene, text, priority, durationSec } = this.current;
    return { scene, text, priority, durationSec };
  }

  private pickLine(lines: SpeechLineDef[]): SpeechLineDef | null {
    let total = 0;
    for (const line of lines) total += Math.max(0, line.weight ?? 1);
    if (total <= 0) return null;
    let roll = this.random() * total;
    for (const line of lines) {
      roll -= Math.max(0, line.weight ?? 1);
      if (roll < 0) return line;
    }
    return lines[lines.length - 1] ?? null;
  }
}

/**
 * 小八内置台词库（全中文，日常口吻）。小八是原作里唯一会说话的角色，
 * 摸头/钓鱼等互动用生活化语气，节日走 holiday 场景的占位符文案。
 * 后续场景只需在此基础上注册新文案，或向对应场景追加 lines。
 */

/** 节日预设：固定阳历日期；农历节日（春节/端午/中秋等）需要农历换算，可后续扩展。 */
export interface SpeechHoliday {
  id: string;
  name: string;
  /** [月, 日] 阳历日期。 */
  dates: readonly (readonly [number, number])[];
}

export const HACHIWARE_SPEECH_HOLIDAYS: SpeechHoliday[] = [
  { id: 'new-year', name: '元旦', dates: [[1, 1]] },
  { id: 'valentine', name: '情人节', dates: [[2, 14]] },
  { id: 'labour-day', name: '劳动节', dates: [[5, 1]] },
  { id: 'children-day', name: '儿童节', dates: [[6, 1]] },
  { id: 'national-day', name: '国庆节', dates: [[10, 1]] },
  { id: 'halloween', name: '万圣节', dates: [[10, 31]] },
  { id: 'christmas', name: '圣诞节', dates: [[12, 25]] },
];

/** 命中当天节日则返回节日定义，否则 null。 */
export function hachiwareHolidayAt(date: Date): SpeechHoliday | null {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return HACHIWARE_SPEECH_HOLIDAYS.find((holiday) =>
    holiday.dates.some(([m, d]) => m === month && d === day)) ?? null;
}
export function hachiwareSpeechScenes(): SpeechSceneDef[] {
  return [
    {
      // 进入睡眠（状态切换瞬间提醒，最高优先级）
      scene: 'sleep',
      priority: 30,
      cooldownSec: 240,
      durationSec: 3.2,
      lines: [
        { text: '好困啊…' },
        { text: '晚安…' },
        { text: '明天再继续吧…' },
      ],
    },
    {
      // 钓到稀有鱼（提醒类，优先于普通收获反馈）
      scene: 'fishCatchRare',
      priority: 26,
      cooldownSec: 10,
      condition: (vars) => vars.rarity === '稀有',
      lines: [
        { text: '是稀有{fish}！' },
        { text: '大事件！{fish}！' },
        { text: '一定不能放弃！！' },
      ],
    },
    {
      // 钓到鱼（互动反馈）
      scene: 'fishCatch',
      priority: 20,
      cooldownSec: 10,
      lines: [
        { text: '呀哈！钓到{fish}了！' },
        { text: '{fish}！钓到啦！' },
        { text: '好耶！是{fish}！' },
        { text: '哇！{fish}！' },
      ],
    },
    {
      // 摸头反馈（互动反馈，日常语气）
      scene: 'headPat',
      priority: 10,
      cooldownSec: 25,
      lines: [
        { text: '嘿嘿，好舒服' },
        { text: '好舒服呀' },
        { text: '再摸一会儿嘛' },
        { text: '嗯，再来一下' },
        { text: '摸头好舒服' },
      ],
    },
    {
      // 节日祝福（提醒类，{holiday} 由当天节日名替换，仅节日当天触发）
      scene: 'holiday',
      priority: 28,
      cooldownSec: 3600,
      durationSec: 3.4,
      lines: [
        { text: '{holiday}快乐！' },
        { text: '今天是{holiday}！' },
        { text: '节日快乐～' },
        { text: '今天也要开开心心的' },
      ],
    },
    {
      // idle 闲聊（最低优先级，只在没有其他气泡时穿插）
      scene: 'idle',
      priority: 5,
      cooldownSec: 120,
      lines: [
        { text: '呼…' },
        { text: '今天也要加油' },
        { text: '真是不容易呢' },
        { text: '加油加油～' },
      ],
    },
  ];
}
