export const HACHIWARE_OUTFITS = [
  { id: 'classic', name: '原版' },
  { id: 'christmas', name: '圣诞装扮', holidayDates: [[12, 24], [12, 25]] },
] as const;

export type HachiwareOutfitId = (typeof HACHIWARE_OUTFITS)[number]['id'];

export function resolveHachiwareOutfit(value?: string | null): HachiwareOutfitId {
  return HACHIWARE_OUTFITS.find(({ id }) => id === value)?.id ?? 'classic';
}

function holidayOutfitAt(date: Date): HachiwareOutfitId | undefined {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return HACHIWARE_OUTFITS.find((outfit) =>
    'holidayDates' in outfit && outfit.holidayDates.some(([m, d]) => month === m && day === d),
  )?.id;
}

export interface HachiwareOutfitSettings {
  hachiwareOutfit?: string | null;
  hachiwareHolidayOutfits?: boolean;
}

export function effectiveHachiwareOutfit(settings: HachiwareOutfitSettings, date = new Date()) {
  const holiday = settings.hachiwareHolidayOutfits === false ? undefined : holidayOutfitAt(date);
  return {
    id: holiday ?? resolveHachiwareOutfit(settings.hachiwareOutfit),
    automatic: holiday !== undefined,
  };
}

export function watchHachiwareHoliday(onChange: () => void): void {
  let current = holidayOutfitAt(new Date());
  let timer = 0;
  const check = () => {
    window.clearTimeout(timer);
    const now = new Date();
    const holiday = holidayOutfitAt(now);
    if (holiday !== current) {
      current = holiday;
      onChange();
    }
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    // Also recheck periodically if the system clock or time zone changes while the app is open.
    timer = window.setTimeout(check, Math.min(60_000, midnight.getTime() - now.getTime()));
  };
  check();
  window.addEventListener('focus', check);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('pagehide', () => {
    window.clearTimeout(timer);
    window.removeEventListener('focus', check);
    document.removeEventListener('visibilitychange', check);
  }, { once: true });
}

export function bindHachiwareOutfitMenu(menu: HTMLElement, onChange: (patch: HachiwareOutfitSettings) => void) {
  const entry = menu.querySelector<HTMLElement>('#hachiware-outfit-entry')!;
  const open = menu.querySelector<HTMLButtonElement>('#hachiware-outfit-open')!;
  const current = menu.querySelector<HTMLElement>('#hachiware-outfit-current')!;
  const panel = menu.querySelector<HTMLElement>('#hachiware-outfit-panel')!;
  const back = menu.querySelector<HTMLButtonElement>('#hachiware-outfit-back')!;
  const list = menu.querySelector<HTMLElement>('#hachiware-outfit-list')!;
  const automaticToggle = menu.querySelector<HTMLButtonElement>('#hachiware-holiday-outfits')!;
  const automaticCheck = automaticToggle.querySelector<HTMLElement>('.menu-check')!;
  const automaticStatus = menu.querySelector<HTMLElement>('#hachiware-holiday-status')!;
  let settings: HachiwareOutfitSettings = {};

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
    button.addEventListener('click', () => onChange({ hachiwareOutfit: id }));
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

  function refresh(): void {
    const selected = effectiveHachiwareOutfit(settings);
    const enabled = settings.hachiwareHolidayOutfits !== false;
    automaticToggle.setAttribute('aria-checked', String(enabled));
    automaticCheck.textContent = enabled ? '✓' : '';
    automaticStatus.hidden = !selected.automatic;
    if (selected.automatic && list.contains(document.activeElement)) automaticToggle.focus();
    for (const { id, name, button, check } of options) {
      const active = id === selected.id;
      if (active) current.textContent = name;
      button.disabled = selected.automatic;
      button.setAttribute('aria-pressed', String(active));
      check.textContent = active ? '✓' : '';
    }
  }

  open.addEventListener('click', () => {
    panel.hidden = false;
    menu.classList.add('outfit-menu-open');
    menu.scrollTop = panel.scrollTop = 0;
    const selected = list.querySelector<HTMLButtonElement>('[aria-pressed="true"]:enabled');
    (selected ?? automaticToggle).focus();
  });
  back.addEventListener('click', () => close(true));
  automaticToggle.addEventListener('click', () => onChange({
    hachiwareHolidayOutfits: settings.hachiwareHolidayOutfits === false,
  }));

  return {
    close,
    refresh,
    sync(next: HachiwareOutfitSettings, available: boolean): void {
      settings = next;
      entry.hidden = !available;
      if (!available) close();
      refresh();
    },
  };
}
