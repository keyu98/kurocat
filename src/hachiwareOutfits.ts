export const HACHIWARE_OUTFITS = [
  { id: 'classic', name: '原版' },
  { id: 'christmas', name: '圣诞装扮' },
] as const;

export type HachiwareOutfitId = (typeof HACHIWARE_OUTFITS)[number]['id'];

export function resolveHachiwareOutfit(value?: string | null): HachiwareOutfitId {
  return HACHIWARE_OUTFITS.find(({ id }) => id === value)?.id ?? 'classic';
}

export function bindHachiwareOutfitMenu(menu: HTMLElement, onChange: (id: HachiwareOutfitId) => void) {
  const entry = menu.querySelector<HTMLElement>('#hachiware-outfit-entry')!;
  const open = menu.querySelector<HTMLButtonElement>('#hachiware-outfit-open')!;
  const current = menu.querySelector<HTMLElement>('#hachiware-outfit-current')!;
  const panel = menu.querySelector<HTMLElement>('#hachiware-outfit-panel')!;
  const back = menu.querySelector<HTMLButtonElement>('#hachiware-outfit-back')!;
  const list = menu.querySelector<HTMLElement>('#hachiware-outfit-list')!;

  const options = HACHIWARE_OUTFITS.map(({ id, name }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'menu-item';
    button.dataset.hachiwareOutfit = id;
    const label = document.createElement('span');
    label.textContent = name;
    const check = document.createElement('span');
    check.className = 'menu-check';
    check.setAttribute('aria-hidden', 'true');
    button.append(label, check);
    button.addEventListener('click', () => onChange(id));
    list.append(button);
    return { id, name, button, check };
  });

  function close(returnFocus = false): boolean {
    if (panel.hidden) return false;
    panel.hidden = true;
    menu.classList.remove('outfit-menu-open');
    if (returnFocus) open.focus();
    return true;
  }

  open.addEventListener('click', () => {
    panel.hidden = false;
    menu.classList.add('outfit-menu-open');
    menu.scrollTop = panel.scrollTop = 0;
    (list.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? back).focus();
  });
  back.addEventListener('click', () => close(true));

  return {
    close,
    sync(value: string | null | undefined, available: boolean): void {
      entry.hidden = !available;
      if (!available) close();
      const selected = resolveHachiwareOutfit(value);
      for (const { id, name, button, check } of options) {
        const active = id === selected;
        if (active) current.textContent = name;
        button.setAttribute('aria-pressed', String(active));
        check.textContent = active ? '✓' : '';
      }
    },
  };
}
