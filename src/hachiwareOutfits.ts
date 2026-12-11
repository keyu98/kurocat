export const HACHIWARE_OUTFITS = [
  { id: 'classic', name: '原版' },
  { id: 'christmas', name: '圣诞装扮' },
] as const;

export type HachiwareOutfitId = (typeof HACHIWARE_OUTFITS)[number]['id'];

export function resolveHachiwareOutfit(value?: string | null): HachiwareOutfitId {
  return HACHIWARE_OUTFITS.find(({ id }) => id === value)?.id ?? 'classic';
}

export function bindHachiwareOutfitMenu(onChange: (id: HachiwareOutfitId) => void) {
  const row = document.getElementById('hachiware-outfit-pills');
  const buttons = HACHIWARE_OUTFITS.map(({ id, name }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'kb-pill';
    button.dataset.hachiwareOutfit = id;
    button.textContent = name;
    button.addEventListener('click', () => onChange(id));
    return button;
  });
  row?.replaceChildren(...buttons);

  return (value?: string | null): void => {
    const selected = resolveHachiwareOutfit(value);
    for (const button of buttons) {
      const active = button.dataset.hachiwareOutfit === selected;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  };
}
