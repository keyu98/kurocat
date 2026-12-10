export const DEFAULT_MOUSE_REST_SECONDS = 4;
export const MIN_MOUSE_REST_SECONDS = 0.5;
export const MAX_MOUSE_REST_SECONDS = 30;

export function normalizeMouseRestSeconds(value: number | undefined): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.min(MAX_MOUSE_REST_SECONDS, Math.max(MIN_MOUSE_REST_SECONDS, value));
  }
  return DEFAULT_MOUSE_REST_SECONDS;
}
