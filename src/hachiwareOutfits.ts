const CLASSIC_OUTFIT = { id: 'classic', name: '原版' };
const FALLBACK_THUMBNAIL = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><rect width="36" height="36" rx="8" fill="#ffffff12"/><path d="M13 10h10l5 5-3 3v8H11v-8l-3-3z" fill="none" stroke="#9ca3af" stroke-width="1.8" stroke-linejoin="round"/></svg>',
)}`;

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

export type OfficialOutfitAction = 'download' | 'update' | 'current' | 'ahead';

export function officialOutfitAction(remote: OfficialOutfit, local?: OfficialOutfit): OfficialOutfitAction {
  if (!local) return 'download';
  if (local.version > remote.version) return 'ahead';
  if (local.sha256 === remote.sha256) return 'current';
  return 'update';
}

export function updatableOfficialOutfits(
  catalog: readonly OfficialOutfit[],
  installed: readonly OfficialOutfit[],
): OfficialOutfit[] {
  return catalog.filter((remote) =>
    officialOutfitAction(remote, installed.find((item) => item.id === remote.id)) === 'update');
}

export function missingOfficialOutfits(
  catalog: readonly OfficialOutfit[],
  installed: readonly OfficialOutfit[],
): OfficialOutfit[] {
  return catalog.filter((remote) => !installed.some((item) => item.id === remote.id));
}

export interface OutfitMenuActions {
  classicThumbnail: string;
  catalog(): Promise<OfficialOutfit[]>;
  install(id: string): Promise<unknown>;
  updateAll(ids?: string[]): Promise<unknown>;
  downloadAll(): Promise<unknown>;
  openGallery(outfitId?: string): Promise<unknown>;
  thumbnail(outfit: OfficialOutfit, local: boolean): Promise<string>;
}

interface OutfitOption {
  id: string;
  name: string;
  thumbnail?: boolean;
}

let installedOutfits: OfficialOutfit[] = [];

export function setInstalledOutfits(outfits: OfficialOutfit[]): void {
  installedOutfits = outfits;
}

export function installedOutfit(id?: string | null): OfficialOutfit | undefined {
  return installedOutfits.find((outfit) => outfit.id === id);
}

function outfitOptions(): readonly OutfitOption[] {
  return [CLASSIC_OUTFIT, ...installedOutfits];
}

function holidayOutfitAt(date: Date): string | undefined {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return installedOutfits.find((outfit) =>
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
    id: holiday ?? installedOutfit(settings.hachiwareOutfit)?.id ?? CLASSIC_OUTFIT.id,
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
  official: OutfitMenuActions,
) {
  const entry = menu.querySelector<HTMLElement>('#hachiware-outfit-entry')!;
  const open = menu.querySelector<HTMLButtonElement>('#hachiware-outfit-open')!;
  const current = menu.querySelector<HTMLElement>('#hachiware-outfit-current')!;
  const entryThumb = menu.querySelector<HTMLElement>('#hachiware-outfit-entry-thumb')!;
  const panel = menu.querySelector<HTMLElement>('#hachiware-outfit-panel')!;
  const back = menu.querySelector<HTMLButtonElement>('#hachiware-outfit-back')!;
  const list = menu.querySelector<HTMLElement>('#hachiware-outfit-list')!;
  const localCount = menu.querySelector<HTMLElement>('#local-outfits-count')!;
  const automaticToggle = menu.querySelector<HTMLButtonElement>('#hachiware-holiday-outfits')!;
  const automaticCheck = automaticToggle.querySelector<HTMLElement>('.menu-check')!;
  const automaticStatus = menu.querySelector<HTMLElement>('#hachiware-holiday-status')!;
  const tabList = menu.querySelector<HTMLElement>('.outfit-tabs')!;
  const localTab = menu.querySelector<HTMLButtonElement>('#local-outfits-tab')!;
  const marketTab = menu.querySelector<HTMLButtonElement>('#official-outfits-tab')!;
  const localPanel = menu.querySelector<HTMLElement>('#local-outfits-panel')!;
  const marketPanel = menu.querySelector<HTMLElement>('#official-outfits-panel')!;
  const downloadAllButton = menu.querySelector<HTMLButtonElement>('#local-outfits-download-all')!;
  const refreshButton = menu.querySelector<HTMLButtonElement>('#official-outfits-refresh')!;
  const updateAllButton = menu.querySelector<HTMLButtonElement>('#official-outfits-update-all')!;
  const officialList = menu.querySelector<HTMLElement>('#official-outfits-list')!;
  const panelStatus = menu.querySelector<HTMLElement>('#outfit-panel-status')!;
  const galleryButtons = menu.querySelectorAll<HTMLButtonElement>('#local-outfits-gallery, #market-outfits-gallery');
  let settings: HachiwareOutfitSettings = {};
  let catalog: OfficialOutfit[] = [];
  let activeTab: 'local' | 'market' = 'local';
  let busy = false;
  let batchPending: 'download' | 'update' | undefined;
  let entryThumbKey = '';
  let options: ReturnType<typeof createOption>[] = [];

  function switchTab(next: 'local' | 'market', focusTab = false): void {
    activeTab = next;
    const isLocal = next === 'local';
    for (const [tab, selected] of [[localTab, isLocal], [marketTab, !isLocal]] as const) {
      tab.classList.toggle('active', selected);
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && focusTab) tab.focus();
    }
    localPanel.hidden = !isLocal;
    marketPanel.hidden = isLocal;
  }

  tabList.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    switchTab(activeTab === 'local' ? 'market' : 'local', true);
  });
  localTab.addEventListener('click', () => switchTab('local'));
  marketTab.addEventListener('click', () => switchTab('market'));

  function mountThumbnail(container: HTMLElement, outfit: OutfitOption, local: boolean, lazy = true): void {
    const image = document.createElement('img');
    image.alt = '';
    if (lazy) image.loading = 'lazy';
    image.addEventListener('error', () => { image.src = FALLBACK_THUMBNAIL; }, { once: true });
    container.append(image);
    if (outfit.id === CLASSIC_OUTFIT.id) {
      image.src = official.classicThumbnail;
    } else if (outfit.thumbnail) {
      void official.thumbnail(outfit as OfficialOutfit, local).then((url) => {
        if (container.contains(image)) image.src = url;
      }).catch(() => { image.src = FALLBACK_THUMBNAIL; });
    } else {
      image.src = FALLBACK_THUMBNAIL;
    }
  }

  function refreshEntryThumb(outfit: OutfitOption): void {
    const key = outfit.id === CLASSIC_OUTFIT.id ? CLASSIC_OUTFIT.id : `${outfit.id}:${(outfit as OfficialOutfit).sha256}`;
    if (key === entryThumbKey) return;
    entryThumbKey = key;
    entryThumb.replaceChildren();
    mountThumbnail(entryThumb, outfit, true, false);
  }

  function createOption(option: OutfitOption) {
    const { id, name } = option;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'menu-item outfit-option';
    button.dataset.hachiwareOutfit = id;
    button.setAttribute('aria-label', name);
    const label = document.createElement('span');
    label.className = 'outfit-option-label';
    const thumb = document.createElement('span');
    thumb.className = 'outfit-thumb';
    mountThumbnail(thumb, option, true);
    const text = document.createElement('span');
    text.className = 'outfit-option-name';
    text.textContent = name;
    label.append(thumb, text);
    const trailing = document.createElement('span');
    trailing.className = 'outfit-option-status';
    const updateBadge = document.createElement('span');
    updateBadge.className = 'menu-hint update-ready';
    updateBadge.textContent = '可更新';
    updateBadge.setAttribute('aria-hidden', 'true');
    updateBadge.hidden = true;
    const check = document.createElement('span');
    check.className = 'menu-check';
    check.setAttribute('aria-hidden', 'true');
    trailing.append(updateBadge, check);
    button.append(label, trailing);
    button.addEventListener('click', () => onChange({ hachiwareOutfit: id }));
    list.append(button);
    return { id, name, button, updateBadge, check };
  }

  function refreshLocalAction(): void {
    const missing = missingOfficialOutfits(catalog, installedOutfits);
    const updatable = updatableOfficialOutfits(catalog, installedOutfits);
    downloadAllButton.disabled = busy || catalog.length === 0 || (missing.length === 0 && updatable.length === 0);
    downloadAllButton.textContent = batchPending === 'download'
      ? '正在下载全部…'
      : batchPending === 'update'
        ? '正在全部更新…'
        : missing.length > 0
          ? `一键下载全部 (${missing.length})`
          : updatable.length > 0
            ? `一键全部更新 (${updatable.length})`
            : catalog.length > 0 ? '已全部下载' : '一键下载全部';
  }

  function refreshOfficialList(): void {
    const focused = officialList.contains(document.activeElement)
      ? document.activeElement as HTMLElement
      : undefined;
    const focusedId = focused?.closest<HTMLElement>('[data-official-outfit]')?.dataset.officialOutfit;
    const focusedAction = focused?.dataset.marketAction;
    const updatable = updatableOfficialOutfits(catalog, installedOutfits);
    updateAllButton.disabled = busy || updatable.length === 0;
    updateAllButton.textContent = batchPending === 'update' ? '更新中…' : updatable.length ? `全部更新 (${updatable.length})` : '全部更新';
    updateAllButton.title = updatable.length
      ? `一键更新全部 ${updatable.length} 个可更新的官方装扮`
      : '已下载的官方装扮均为最新版本';

    officialList.replaceChildren();
    for (const outfit of catalog) {
      const local = installedOutfit(outfit.id);
      const action = officialOutfitAction(outfit, local);
      const card = document.createElement('div');
      card.className = 'outfit-market-card';
      card.dataset.officialOutfit = outfit.id;
      const thumb = document.createElement('span');
      thumb.className = 'outfit-thumb outfit-market-thumb';
      mountThumbnail(thumb, outfit, false);
      const info = document.createElement('div');
      info.className = 'outfit-market-info';
      const titleRow = document.createElement('div');
      titleRow.className = 'outfit-market-title-row';
      const title = document.createElement('span');
      title.className = 'outfit-market-name';
      title.textContent = outfit.name;
      const state = document.createElement('span');
      state.className = action === 'update' ? 'menu-hint update-ready' : 'outfit-market-state';
      state.textContent = action === 'ahead'
        ? `本地 v${local!.version}`
        : action === 'current' ? '已是最新' : action === 'update' ? '可更新' : '未下载';
      titleRow.append(title, state);
      const actions = document.createElement('div');
      actions.className = 'outfit-market-card-actions';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = action === 'download' || action === 'update' ? 'outfit-action-btn primary' : 'outfit-action-btn';
      button.dataset.marketAction = 'install';
      button.disabled = busy || action === 'ahead';
      const label = action === 'ahead'
        ? `已下载 v${local!.version}`
        : action === 'current' ? '重新下载' : action === 'update' ? '更新' : '下载';
      button.textContent = label;
      if (action === 'current') button.title = '已是最新版本，点击可重新下载';
      button.setAttribute('aria-label', `${label} ${outfit.name}`);
      button.addEventListener('click', () => {
        void runOfficialAction(`正在${local ? '更新' : '下载'}「${outfit.name}」…`, async () => {
          await official.install(outfit.id);
          return `「${outfit.name}」已${local ? '更新' : '下载'}，可在本地装扮中穿戴`;
        }, true);
      });
      const demoButton = document.createElement('button');
      demoButton.type = 'button';
      demoButton.className = 'outfit-action-btn';
      demoButton.dataset.marketAction = 'demo';
      demoButton.textContent = '实机演示';
      demoButton.setAttribute('aria-label', `实机演示 ${outfit.name}`);
      demoButton.addEventListener('click', () => {
        void official.openGallery(outfit.id).catch((error) => { panelStatus.textContent = String(error); });
      });
      actions.append(button, demoButton);
      info.append(titleRow, actions);
      card.append(thumb, info);
      officialList.append(card);
    }
    if (focusedId) {
      const card = officialList.querySelector<HTMLElement>(`[data-official-outfit="${focusedId}"]`);
      const target = card?.querySelector<HTMLButtonElement>(`[data-market-action="${focusedAction}"]:not(:disabled)`);
      (target ?? refreshButton).focus();
    }
  }

  async function runOfficialAction(message: string, action: () => Promise<string>, returnFocus: boolean): Promise<void> {
    busy = true;
    refreshButton.disabled = true;
    panelStatus.textContent = message;
    refreshLocalAction();
    refreshOfficialList();
    try {
      panelStatus.textContent = await action();
    } catch (error) {
      panelStatus.textContent = String(error);
    } finally {
      busy = false;
      refreshButton.disabled = false;
      refresh();
      refreshOfficialList();
      if (returnFocus && (panel.contains(document.activeElement) || document.activeElement === document.body)) {
        if (!panel.hidden) (activeTab === 'local' ? downloadAllButton : refreshButton).focus();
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
  updateAllButton.addEventListener('click', () => {
    const targets = updatableOfficialOutfits(catalog, installedOutfits);
    if (busy || !targets.length) return;
    batchPending = 'update';
    void (async () => {
      try {
        await runOfficialAction(`正在更新 ${targets.length} 个官方装扮…`, async () => {
          await official.updateAll(targets.map((item) => item.id));
          return `已更新 ${targets.length} 个官方装扮`;
        }, true);
      } finally {
        batchPending = undefined;
        refreshLocalAction();
        refreshOfficialList();
      }
    })();
  });
  downloadAllButton.addEventListener('click', () => {
    if (busy) return;
    const missing = missingOfficialOutfits(catalog, installedOutfits);
    if (missing.length > 0) {
      batchPending = 'download';
      void (async () => {
        try {
          await runOfficialAction(`正在下载全部 ${missing.length} 个官方装扮…`, async () => {
            await official.downloadAll();
            return `已下载全部官方装扮，点击上方即可穿戴`;
          }, true);
        } finally {
          batchPending = undefined;
          refreshLocalAction();
        }
      })();
      return;
    }
    const targets = updatableOfficialOutfits(catalog, installedOutfits);
    if (!targets.length) return;
    batchPending = 'update';
    void (async () => {
      try {
        await runOfficialAction(`正在更新 ${targets.length} 个官方装扮…`, async () => {
          await official.updateAll(targets.map((item) => item.id));
          return `已更新 ${targets.length} 个官方装扮`;
        }, true);
      } finally {
        batchPending = undefined;
        refreshLocalAction();
      }
    })();
  });
  for (const button of galleryButtons) {
    button.addEventListener('click', () => {
      void official.openGallery().catch((error) => { panelStatus.textContent = String(error); });
    });
  }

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
    refreshEntryThumb(available.find((option) => option.id === selected.id) ?? CLASSIC_OUTFIT);
    const updatable = new Set(updatableOfficialOutfits(catalog, installedOutfits).map((item) => item.id));
    localCount.textContent = String(installedOutfits.length + 1);
    refreshLocalAction();
    const enabled = settings.hachiwareHolidayOutfits !== false;
    automaticToggle.setAttribute('aria-checked', String(enabled));
    automaticCheck.textContent = enabled ? '✓' : '';
    automaticStatus.hidden = !selected.automatic;
    if (selected.automatic && list.contains(document.activeElement)) automaticToggle.focus();
    for (const { id, name, button, updateBadge, check } of options) {
      const active = id === selected.id;
      if (active) current.textContent = name;
      button.disabled = selected.automatic;
      button.setAttribute('aria-pressed', String(active));
      updateBadge.hidden = !updatable.has(id);
      check.textContent = active ? '✓' : '';
    }
  }

  open.addEventListener('click', () => {
    panel.hidden = false;
    menu.classList.add('outfit-menu-open');
    switchTab('local');
    menu.scrollTop = panel.scrollTop = 0;
    const selected = list.querySelector<HTMLButtonElement>('[aria-pressed="true"]:enabled');
    (selected ?? downloadAllButton).focus();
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
