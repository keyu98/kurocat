import { hachiwareSpeechScenes } from './speechLines';
import type { SpeechCondition, SpeechDirector, SpeechSceneDef } from './speechLines';

/**
 * 装扮专属台词包（独立于 GLB 的 JSON 资源）：
 * 顶层 { "schemaVersion": 1, "scenes": [...] }，scene 结构对齐 SpeechSceneDef。
 * JSON 不能传函数，condition 用相等匹配对象表示，如 { "rarity": "稀有" }。
 */

export const OUTFIT_SPEECH_SCHEMA_VERSION = 1;
export const OUTFIT_SPEECH_MAX_SCENES = 32;
export const OUTFIT_SPEECH_MAX_LINES = 64;
export const OUTFIT_SPEECH_MAX_TEXT_LENGTH = 120;

const SCENE_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const CONDITION_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export interface OutfitSpeechPack {
  scenes: SpeechSceneDef[];
}

export type OutfitSpeechReader = (outfitId: string) => Promise<string>;

type ConditionValue = string | number | boolean;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

export function parseOutfitSpeechPack(input: unknown): OutfitSpeechPack {
  const value = typeof input === 'string' ? JSON.parse(input) : input;
  if (!isRecord(value) || !onlyKeys(value, ['schemaVersion', 'scenes'])
    || value.schemaVersion !== OUTFIT_SPEECH_SCHEMA_VERSION) {
    throw new Error('不支持的装扮台词包格式');
  }
  const scenes = value.scenes;
  if (!Array.isArray(scenes) || scenes.length < 1 || scenes.length > OUTFIT_SPEECH_MAX_SCENES) {
    throw new Error('台词包场景数量无效');
  }
  const seen = new Set<string>();
  const parsed: SpeechSceneDef[] = [];
  for (const item of scenes) {
    if (!isRecord(item) || !onlyKeys(item, ['scene', 'priority', 'cooldownSec', 'lines', 'condition', 'durationSec'])) {
      throw new Error('台词场景字段无效');
    }
    const { scene, priority, cooldownSec, durationSec, lines, condition } = item;
    if (typeof scene !== 'string' || !SCENE_PATTERN.test(scene) || seen.has(scene)) {
      throw new Error(`场景 id 无效或重复：${String(scene)}`);
    }
    seen.add(scene);
    if (typeof priority !== 'number' || !Number.isInteger(priority) || priority < 0 || priority > 1000) {
      throw new Error(`场景 ${scene} priority 无效`);
    }
    if (typeof cooldownSec !== 'number' || !Number.isFinite(cooldownSec) || cooldownSec < 0 || cooldownSec > 86400) {
      throw new Error(`场景 ${scene} cooldownSec 无效`);
    }
    if (durationSec !== undefined && (typeof durationSec !== 'number' || !Number.isFinite(durationSec)
      || durationSec < 0.5 || durationSec > 30)) {
      throw new Error(`场景 ${scene} durationSec 无效`);
    }
    if (!Array.isArray(lines) || lines.length < 1 || lines.length > OUTFIT_SPEECH_MAX_LINES) {
      throw new Error(`场景 ${scene} lines 数量无效`);
    }
    const parsedLines: { text: string; weight?: number }[] = [];
    let totalWeight = 0;
    for (const line of lines) {
      if (!isRecord(line) || !onlyKeys(line, ['text', 'weight'])
        || typeof line.text !== 'string' || !line.text.trim()
        || [...line.text].length > OUTFIT_SPEECH_MAX_TEXT_LENGTH || CONTROL_CHARS.test(line.text)) {
        throw new Error(`场景 ${scene} 台词文本无效`);
      }
      if (line.weight !== undefined && (typeof line.weight !== 'number' || !Number.isFinite(line.weight)
        || line.weight < 0 || line.weight > 1000)) {
        throw new Error(`场景 ${scene} 台词权重无效`);
      }
      totalWeight += line.weight ?? 1;
      parsedLines.push(line.weight !== undefined ? { text: line.text, weight: line.weight } : { text: line.text });
    }
    if (totalWeight <= 0) throw new Error(`场景 ${scene} 台词总权重须大于 0`);

    let parsedCondition: SpeechCondition | undefined;
    if (condition !== undefined) {
      if (!isRecord(condition) || Object.keys(condition).length > 8) {
        throw new Error(`场景 ${scene} condition 无效`);
      }
      const entries: [string, ConditionValue][] = [];
      for (const [key, expected] of Object.entries(condition)) {
        const okType = (typeof expected === 'string' && expected.length <= 64)
          || (typeof expected === 'number' && Number.isFinite(expected))
          || typeof expected === 'boolean';
        if (!CONDITION_KEY_PATTERN.test(key) || !okType) {
          throw new Error(`场景 ${scene} condition 键值无效：${key}`);
        }
        entries.push([key, expected as ConditionValue]);
      }
      parsedCondition = (vars) => entries.every(([key, expected]) => vars[key] === expected);
    }

    parsed.push({
      scene,
      priority,
      cooldownSec,
      lines: parsedLines,
      ...(durationSec !== undefined ? { durationSec } : {}),
      ...(parsedCondition ? { condition: parsedCondition } : {}),
    });
  }
  return { scenes: parsed };
}

/** 恢复内置台词后叠加装扮覆盖的场景；清空旧气泡与冷却，卸载时完整还原。 */
export function applyOutfitSpeechScenes(director: SpeechDirector, pack: OutfitSpeechPack | null): void {
  director.clear();
  for (const def of hachiwareSpeechScenes()) director.registerScene(def);
  for (const def of pack?.scenes ?? []) director.registerScene(def);
}

async function defaultOutfitSpeechReader(outfitId: string): Promise<string> {
  const { readOutfitSpeech } = await import('./officialHachiwareOutfits');
  return readOutfitSpeech(outfitId);
}

/**
 * 把当前有效装扮的台词同步到某个窗口的 SpeechDirector。
 * - 同一装扮重复 sync 不重读、不重置冷却或正在显示的气泡；force 会重读但内容未变时也不重置。
 * - 切换装扮先立即恢复内置台词，避免加载期间漏出上一套台词；过期异步结果不会覆盖新选择。
 * - 无台词包、读取失败或解析失败均保持内置台词。
 */
export class OutfitSpeechController {
  private readonly director: SpeechDirector;
  private readonly reader: OutfitSpeechReader;
  private currentKey: string | undefined;
  private appliedRaw: string | null = null;
  private seq = 0;

  constructor(director: SpeechDirector, reader: OutfitSpeechReader = defaultOutfitSpeechReader) {
    this.director = director;
    this.reader = reader;
  }

  async sync(outfitId?: string | null, force = false): Promise<void> {
    const key = outfitId && outfitId !== 'classic' ? outfitId : '';
    if (!force && this.currentKey === key) return;
    const changed = this.currentKey !== key;
    this.currentKey = key;
    const request = ++this.seq;
    if (!key) {
      if (changed || this.appliedRaw !== null) applyOutfitSpeechScenes(this.director, null);
      this.appliedRaw = null;
      return;
    }
    if (changed) {
      applyOutfitSpeechScenes(this.director, null);
      this.appliedRaw = null;
    }
    try {
      const raw = await this.reader(key);
      if (request !== this.seq) return;
      const pack = parseOutfitSpeechPack(raw);
      if (this.appliedRaw !== raw) {
        applyOutfitSpeechScenes(this.director, pack);
        this.appliedRaw = raw;
      }
    } catch {
      // 内置台词已在上面恢复；读取或解析失败无需打扰用户。
    }
  }
}
