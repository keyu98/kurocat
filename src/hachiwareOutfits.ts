export const HACHIWARE_OUTFITS = [
  { id: 'classic', name: '原版' },
  { id: 'christmas', name: '圣诞装扮', holidayDates: [[12, 24], [12, 25]] },
] as const;

export type HachiwareOutfitId = (typeof HACHIWARE_OUTFITS)[number]['id'];

const OFFICIAL_OUTFIT_ASSETS = 'https://kyle-z.com/chiikawa-hachiware/outfits';

export interface OfficialOutfit {
  id: string;
  name: string;
  version: number;
  rigVersion: number;
  thumbnail?: boolean;
  sha256: string;
  bytes: number;
  holidayDates?: readonly (readonly [number, number])[];
}

interface OutfitOption {
  id: string;
  name: string;
  holidayDates?: readonly (readonly [number, number])[];
}

let installedOutfits: OfficialOutfit[] = [];

export function setInstalledOutfits(outfits: OfficialOutfit[]): void {
  installedOutfits = outfits;
}

export function installedOutfit(id?: string | null): OfficialOutfit | undefined {
  return installedOutfits.find((outfit) => outfit.id === id);
}

export function builtinOutfitId(id?: string | null): HachiwareOutfitId {
  return HACHIWARE_OUTFITS.find((outfit) => outfit.id === id)?.id ?? 'classic';
}

export function resolveHachiwareOutfit(value?: string | null): string {
  return installedOutfit(value)?.id ?? builtinOutfitId(value);
}

function outfitOptions(): readonly OutfitOption[] {
  return [...HACHIWARE_OUTFITS, ...installedOutfits];
}

function holidayOutfitAt(date: Date): string | undefined {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return outfitOptions().find((outfit) =>
    outfit.holidayDates?.some(([m, d]) => month === m && day === d),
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

export function bindHachiwareOutfitMenu(
  menu: HTMLElement,
  onChange: (patch: HachiwareOutfitSettings) => void,
  official: { catalog(): Promise<OfficialOutfit[]>; install(id: string): Promise<unknown> },
) {
  const entry = menu.querySelector<HTMLElement>('#hachiware-outfit-entry')!;
  const open = menu.querySelector<HTMLButtonElement>('#hachiware-outfit-open')!;
  const current = menu.querySelector<HTMLElement>('#hachiware-outfit-current')!;
  const panel = menu.querySelector<HTMLElement>('#hachiware-outfit-panel')!;
  const back = menu.querySelector<HTMLButtonElement>('#hachiware-outfit-back')!;
  const list = menu.querySelector<HTMLElement>('#hachiware-outfit-list')!;
  const automaticToggle = menu.querySelector<HTMLButtonElement>('#hachiware-holiday-outfits')!;
  const automaticCheck = automaticToggle.querySelector<HTMLElement>('.menu-check')!;
  const automaticStatus = menu.querySelector<HTMLElement>('#hachiware-holiday-status')!;
  const refreshButton = menu.querySelector<HTMLButtonElement>('#official-outfits-refresh')!;
  const officialList = menu.querySelector<HTMLElement>('#official-outfits-list')!;
  const officialStatus = menu.querySelector<HTMLElement>('#official-outfits-status')!;
  let settings: HachiwareOutfitSettings = {};
  let catalog: OfficialOutfit[] = [];
  let busy = false;
  let options: ReturnType<typeof createOption>[] = [];

  function createOption({ id, name }: OutfitOption) {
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
  }

  function refreshOfficialList(): void {
    officialList.replaceChildren();
    for (const outfit of catalog) {
      const local = installedOutfit(outfit.id);
      const older = (local?.version ?? 0) > outfit.version;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'menu-item';
      button.disabled = busy || older;
      const label = document.createElement('span');
      label.className = 'official-outfit-label';
      if (outfit.thumbnail) {
        const thumbnail = document.createElement('img');
        thumbnail.alt = '';
        thumbnail.loading = 'lazy';
        thumbnail.referrerPolicy = 'no-referrer';
        thumbnail.src = `${OFFICIAL_OUTFIT_ASSETS}/${outfit.id}-${outfit.version}.png`;
        thumbnail.addEventListener('error', () => thumbnail.remove(), { once: true });
        label.append(thumbnail);
      }
      label.append(outfit.name);
      const status = document.createElement('span');
      status.className = 'menu-hint';
      status.textContent = older ? '已下载' : local?.sha256 === outfit.sha256 ? '重新下载' : local ? '更新' : '下载';
      button.append(label, status);
      button.setAttribute('aria-label', `${status.textContent} ${outfit.name}`);
      button.addEventListener('click', () => {
        void runOfficialAction(`正在下载「${outfit.name}」…`, async () => {
          await official.install(outfit.id);
          return `「${outfit.name}」已下载，可在装扮列表穿戴`;
        }, true);
      });
      officialList.append(button);
    }
  }

  async function runOfficialAction(message: string, action: () => Promise<string>, returnFocus: boolean): Promise<void> {
    busy = true;
    refreshButton.disabled = true;
    officialStatus.textContent = message;
    refreshOfficialList();
    try {
      officialStatus.textContent = await action();
    } catch (error) {
      officialStatus.textContent = String(error);
    } finally {
      busy = false;
      refreshButton.disabled = false;
      refreshOfficialList();
      if (returnFocus && (panel.contains(document.activeElement) || document.activeElement === document.body)) {
        if (!panel.hidden) refreshButton.focus();
      }
    }
  }

  function refreshCatalog(returnFocus: boolean): void {
    if (busy) return;
    void runOfficialAction('正在读取官方目录…', async () => {
      catalog = await official.catalog();
      return catalog.length ? '' : '官方目录暂无装扮';
    }, returnFocus);
  }
  refreshButton.addEventListener('click', () => refreshCatalog(true));

  function close(returnFocus = false): boolean {
    if (panel.hidden) return false;
    panel.hidden = true;
    menu.classList.remove('outfit-menu-open');
    if (returnFocus) open.focus();
    return true;
  }

  function refresh(): void {
    const available = outfitOptions();
    if (options.length !== available.length || options.some(({ id, name }, index) =>
      id !== available[index].id || name !== available[index].name,
    )) {
      list.replaceChildren();
      options = available.map(createOption);
    }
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
    refreshCatalog(false);
  });
  back.addEventListener('click', () => close(true));
  automaticToggle.addEventListener('click', () => onChange({
    hachiwareHolidayOutfits: settings.hachiwareHolidayOutfits === false,
  }));

  return {
    close,
    refresh,
    refreshInstalled(): void {
      refresh();
      refreshOfficialList();
    },
    sync(next: HachiwareOutfitSettings, available: boolean): void {
      settings = next;
      entry.hidden = !available;
      if (!available) close();
      refresh();
    },
  };
}
