import { HACHIWARE, TUDOU } from './catSkins';

const collarColors = ['none', 'red', 'blue', 'pink', 'green', 'brown'] as const;
export type CollarColorId = typeof collarColors[number];

export function isCollarColor(value: string | null | undefined): value is CollarColorId {
  return collarColors.some((color) => color === value);
}

export function resolveCollarColor(catId: string | undefined, value: string | null | undefined): CollarColorId {
  if (catId === HACHIWARE.id || !isCollarColor(value) || value === 'none') return 'none';
  if (catId === TUDOU.id) return 'brown';
  return value === 'brown' ? 'red' : value;
}

export function syncCollarMenu(
  row: HTMLElement, catId: string, requested: CollarColorId | undefined, enabled: boolean,
): void {
  row.classList.toggle('hidden', !enabled || catId === HACHIWARE.id || catId === 'dafeiyu');
  const plain = catId === TUDOU.id;
  row.classList.toggle('plain-collar', plain);
  const label = row.querySelector('.menu-scale-label');
  if (label) label.textContent = plain ? '3D 项圈' : '3D 项圈铃铛';
  const selected = resolveCollarColor(catId, requested);
  row.querySelectorAll<HTMLButtonElement>('[data-collar]').forEach((button) => {
    const color = button.dataset.collar;
    button.hidden = color !== 'none' && (plain !== (color === 'brown'));
    button.classList.toggle('active', color === selected);
  });
}
