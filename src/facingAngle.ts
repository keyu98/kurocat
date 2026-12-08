export function normalizeFacingAngle(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.sign(value) * Math.round(Math.min(45, Math.abs(value)));
}
