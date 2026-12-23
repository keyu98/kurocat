import type { Mesh } from 'three';

export const outfitExpressions = ['idleSmile', 'surprise', 'tearful', 'angry', 'halloween'] as const;
export type OutfitFace = typeof outfitExpressions[number] | 'custom';
type Step = { seconds: number; face: OutfitFace | 'auto'; pose?: string };
type Binding = { weights: number[]; index: number; pose: string };

function offset(value: unknown): [number, number] {
  return Array.isArray(value) && value.length === 2 && value.every((n) => Number.isFinite(n) && Math.abs(n) <= 64)
    ? [value[0], value[1]] : [0, 0];
}

// GLBs only select known faces and named morphs. No script, external clock
// or animation mixer is needed, and a replacement outfit starts at rest.
export class OutfitPerformance {
  readonly offset: [number, number];
  readonly eyeOffset: [number, number];
  private readonly steps: Step[] = [];
  private readonly bindings: Binding[] = [];
  private index = 0;
  private elapsed = 0;
  private requestRemaining = 0;
  face?: OutfitFace;

  constructor(data: unknown, hasAtlas: boolean, paws?: Mesh, prop?: Mesh) {
    const config = data as { offset?: unknown; eyeOffset?: unknown; cycle?: unknown };
    this.offset = offset(config?.offset);
    this.eyeOffset = offset(config?.eyeOffset);
    const steps = config?.cycle;
    if (!Array.isArray(steps) || steps.length < 2 || steps.length > 24) return;
    const poses = new Set<string>();
    for (const step of steps) {
      if (!Number.isFinite(step?.seconds) || step.seconds < .05 || step.seconds > 60 ||
          !(step.face === 'auto' || outfitExpressions.includes(step.face) || (hasAtlas && step.face === 'custom'))) return;
      if (step.pose === undefined) continue;
      if (typeof step.pose !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,31}$/.test(step.pose) || step.pose === 'seated') return;
      poses.add(step.pose);
    }
    if (poses.size && (!paws || !prop || steps[0].pose || steps.at(-1).pose)) return;
    const bindings: Binding[] = [];
    for (const pose of poses) {
      const before = bindings.length;
      for (const mesh of [paws, prop]) {
        const index = mesh?.morphTargetDictionary?.[pose];
        const weights = mesh?.morphTargetInfluences;
        if (weights && index !== undefined && Number.isInteger(index) && index >= 0 && index < weights.length) {
          bindings.push({ weights, index, pose });
        }
      }
      if (bindings.length === before) return;
    }
    this.bindings = bindings;
    this.steps = steps;
  }

  get hasAction(): boolean { return this.bindings.length > 0; }
  get active(): boolean { return this.hasAction && this.index > 0; }

  replay(): void {
    if (this.hasAction) this.requestRemaining = 1;
  }

  reset(): void {
    this.index = this.elapsed = 0;
    this.requestRemaining = 0;
    this.face = undefined;
    for (const binding of this.bindings) binding.weights[binding.index] = 0;
  }

  advance(dt: number, ready: boolean): void {
    if (!this.cycles) return;
    if (!ready) {
      // A manual replay can arrive while standing up or waking from sleep.
      const remaining = Math.max(0, this.requestRemaining - dt);
      this.reset();
      this.requestRemaining = remaining;
      return;
    }
    if (this.requestRemaining > 0) {
      this.reset();
      this.index = 1; // Skip the opening rest when previewing.
    }
    this.elapsed += dt;
    while (this.elapsed >= this.steps[this.index].seconds) {
      this.elapsed -= this.steps[this.index].seconds;
      this.index = (this.index + 1) % this.steps.length;
    }
    const step = this.steps[this.index];
    this.face = step.face === 'auto' ? undefined : step.face;
    const previous = this.steps[this.index - 1]?.pose;
    const u = this.elapsed / step.seconds;
    const mix = u * u * (3 - 2 * u);
    for (const { weights, index, pose } of this.bindings) {
      weights[index] = (pose === previous ? 1 - mix : 0) + (pose === step.pose ? mix : 0);
    }
  }

  get cycles(): boolean { return this.steps.length > 0; }
}
