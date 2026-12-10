export const DEFAULT_MOUSE_REST_SECONDS = 4;
export const MIN_MOUSE_REST_SECONDS = 0.5;
export const MAX_MOUSE_REST_SECONDS = 30;
// Sentinel setting value: once Hachiware has used the keyboard or mouse, it never returns to standing.
export const MOUSE_REST_NEVER_SECONDS = -1;
// With "never stand" active, the mouse paw is released and Hachiware chin-rests
// at the keyboard center after keyboard and mouse stay idle this long.
export const MOUSE_IDLE_REST_SECONDS = 20;

export function normalizeMouseRestSeconds(value: number | undefined): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value < 0) return MOUSE_REST_NEVER_SECONDS;
    return Math.min(MAX_MOUSE_REST_SECONDS, Math.max(MIN_MOUSE_REST_SECONDS, value));
  }
  return DEFAULT_MOUSE_REST_SECONDS;
}
