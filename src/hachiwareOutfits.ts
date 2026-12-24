import { OUTFIT_PAGE_SIZE, localOutfits, marketAttribution, marketOutfits, outfitPage, refreshMarketTags } from './hachiwareMarket';
import { clampPercent, formatByteProgress, formatByteSize, setProgressBar } from './downloadProgress';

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
  source?: 'official' | 'community';
  author?: string;
  tags?: readonly string[];
  publishedAt?: string;
  holidayDates?: readonly (readonly [number, number])[];
}

export type OfficialOutfitAction = 'download' | 'update' | 'current' | 'ahead';

export function officialOutfitAction(remote: OfficialOutfit, local?: OfficialOutfit): OfficialOutfitAction {
  if (!local) return 'download';
  if (local.version > remote.version) return 'ahead';
  if (local.version === remote.version && local.sha256 === remote.sha256) return 'current';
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

export interface OutfitSpeechAsset {
  version: number;
  sha256: string;
  bytes: number;
}

export type OutfitSpeechAction = 'none' | 'download' | 'update' | 'current';

export function outfitSpeechAction(remote?: OutfitSpeechAsset, local?: OutfitSpeechAsset): OutfitSpeechAction {
  if (!remote) return 'none';
  if (!local) return 'download';
  if (remote.version === local.version && remote.sha256 === local.sha256 && remote.bytes === local.bytes) return 'current';
  return 'update';
}

export interface MarketCatalog {
  outfits: OfficialOutfit[];
  cached: boolean;
  fetchedAt: number;
  speech?: Record<string, OutfitSpeechAsset>;
  localSpeech?: Record<string, OutfitSpeechAsset>;
}

export interface OutfitTransferProgress {
  stage: 'downloading' | 'installing' | 'finished';
  total: number;
  completed: number;
  currentId?: string | null;
  currentName?: string | null;
  downloadedBytes: number;
  totalBytes: number;
  currentDownloadedBytes: number;
  currentTotalBytes: number;
}

export interface OutfitMenuActions {
  classicThumbnail: string;
  catalog(refresh: boolean): Promise<MarketCatalog>;
  transfer(targets: OfficialOutfit[]): Promise<{
    failed: { id: string; error: string }[];
    localSpeech?: Record<string, OutfitSpeechAsset>;
  }>;
  transferSpeech?(targets: OfficialOutfit[]): Promise<{
    failed: { id: string; error: string }[];
    localSpeech?: Record<string, OutfitSpeechAsset>;
  }>;
  onTransferProgress(listener: (progress: OutfitTransferProgress) => void): void;
  openGallery(outfitId?: string, submit?: boolean): Promise<unknown>;
  thumbnail(outfit: OfficialOutfit, local: boolean): Promise<string>;
}

interface OutfitOption {
  id: string;
  name: string;
  thumbnail?: boolean;
  sha256?: string;
}

let installedOutfits: OfficialOutfit[] = [];
const holidayIds = new Map<number, Set<string>>();
const calendarKey = (month: number, day: number) => month * 100 + day;

export function setInstalledOutfits(outfits: OfficialOutfit[]): void {
  installedOutfits = outfits;
  holidayIds.clear();
  for (const { id, holidayDates } of outfits) {
    for (const [month, day] of holidayDates ?? []) {
      const key = calendarKey(month, day);
      if (!holidayIds.has(key)) holidayIds.set(key, new Set());
      holidayIds.get(key)!.add(id);
    }
  }
}

export function installedOutfit(id?: string | null): OfficialOutfit | undefined {
  return installedOutfits.find((outfit) => outfit.id === id);
}

const RECENT_KEY = 'hachiware-outfit-recents';
function readRecentOutfits(): string[] {
  try {
    const recent = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(recent) ? recent.filter((id) => typeof id === 'string').slice(0, 12) : [];
  } catch {
    return [];
  }
}

function holidayOutfitAt(date: Date): string | undefined {
  const ids = holidayIds.get(calendarKey(date.getMonth() + 1, date.getDate()));
  if (!ids) return;
  const candidates = [...ids].sort();
  if (candidates.length === 1) return candidates[0];

  // Count consecutive local dates shared by today’s candidates. An outfit
  // matching only yesterday must not change today’s selection.
  // Dec 31 and Jan 1 share the starting year, even across a restart.
  let start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  let offset = 0;
  while (offset < holidayIds.size) {
    const previous = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1, 12);
    const prior = holidayIds.get(calendarKey(previous.getMonth() + 1, previous.getDate()));
    if (!prior || !candidates.every((id) => prior.has(id))) break;
    start = previous;
    offset++;
  }
  return candidates[(start.getFullYear() + offset) % candidates.length];
}

export interface HachiwareOutfitSettings {
  hachiwareOutfit?: string | null;
  hachiwareHolidayOutfits?: boolean;
  hideHachiwareHeldProps?: boolean;
  showSpeechBubbles?: boolean;
}

export function effectiveHachiwareOutfit(settings: HachiwareOutfitSettings, date = new Date()) {
  const holiday = settings.hachiwareHolidayOutfits === false ? undefined : holidayOutfitAt(date);
  return {
    id: holiday ?? installedOutfit(settings.hachiwareOutfit)?.id ?? CLASSIC_OUTFIT.id,
    automatic: holiday !== undefined,
  };
}

export function watchHachiwareHoliday(onChange: () => void): void {
  // Install events refresh the outfit separately. Comparing dates avoids a stale
  // selection when the last install or removal happened just before midnight.
  let current = new Date().toDateString();
  let timer = 0;
  const check = () => {
    window.clearTimeout(timer);
    const now = new Date();
    const today = now.toDateString();
    if (today !== current) {
      current = today;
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
  const heldToggle = menu.querySelector<HTMLButtonElement>('#hachiware-hide-held-props')!;
  const speechToggle = menu.querySelector<HTMLButtonElement>('#hachiware-speech-toggle')!;
  const heldCheck = heldToggle.querySelector<HTMLElement>('.menu-check')!;
  const automaticCheck = automaticToggle.querySelector<HTMLElement>('.menu-check')!;
  const automaticStatus = menu.querySelector<HTMLElement>('#hachiware-holiday-status')!;
  const tabList = menu.querySelector<HTMLElement>('.outfit-tabs')!;
  const localTab = menu.querySelector<HTMLButtonElement>('#local-outfits-tab')!;
  const marketTab = menu.querySelector<HTMLButtonElement>('#official-outfits-tab')!;
  const localPanel = menu.querySelector<HTMLElement>('#local-outfits-panel')!;
  const marketPanel = menu.querySelector<HTMLElement>('#official-outfits-panel')!;
  const localMarket = menu.querySelector<HTMLButtonElement>('#local-outfits-market')!;
  const localSearch = menu.querySelector<HTMLInputElement>('#local-outfits-search')!;
  const localPagination = menu.querySelector<HTMLElement>('#local-outfits-pagination')!;
  const localPageStatus = menu.querySelector<HTMLElement>('#local-outfits-page')!;
  const localPrev = menu.querySelector<HTMLButtonElement>('#local-outfits-prev')!;
  const localNext = menu.querySelector<HTMLButtonElement>('#local-outfits-next')!;
  const refreshButton = menu.querySelector<HTMLButtonElement>('#official-outfits-refresh')!;
  const search = marketPanel.querySelector<HTMLInputElement>('input[type=search]')!;
  const source = marketPanel.querySelector<HTMLSelectElement>('[data-filter=source]')!;
  const tag = marketPanel.querySelector<HTMLSelectElement>('[data-filter=tag]')!;
  const sort = marketPanel.querySelector<HTMLSelectElement>('[data-filter=sort]')!;
  const catalogStatus = marketPanel.querySelector<HTMLElement>('#market-catalog-status')!;
  const pagination = marketPanel.querySelector<HTMLElement>('.outfit-market-pagination')!;
  const pageStatus = marketPanel.querySelector<HTMLElement>('#market-page')!;
  const prevPage = marketPanel.querySelector<HTMLButtonElement>('#market-prev')!;
  const nextPage = marketPanel.querySelector<HTMLButtonElement>('#market-next')!;
  const selectAll = marketPanel.querySelector<HTMLButtonElement>('#market-select-all')!;
  const clear = marketPanel.querySelector<HTMLButtonElement>('#market-clear')!;
  const batch = marketPanel.querySelector<HTMLButtonElement>('#market-batch')!;
  const confirmation = marketPanel.querySelector<HTMLElement>('#market-confirmation')!;
  const confirm = marketPanel.querySelector<HTMLButtonElement>('#market-confirm')!;
  const cancel = marketPanel.querySelector<HTMLButtonElement>('#market-cancel')!;
  const retry = marketPanel.querySelector<HTMLButtonElement>('#market-retry')!;
  const officialList = menu.querySelector<HTMLElement>('#official-outfits-list')!;
  const panelStatus = menu.querySelector<HTMLElement>('#outfit-panel-status')!;
  const transferProgressBox = menu.querySelector<HTMLElement>('#outfit-transfer-progress')!;
  const transferProgressLabel = menu.querySelector<HTMLElement>('#outfit-transfer-progress-label')!;
  const transferProgressBar = menu.querySelector<HTMLElement>('#outfit-transfer-progress-bar')!;
  const galleryButtons = menu.querySelectorAll<HTMLButtonElement>('#local-outfits-gallery, #market-outfits-gallery');
  let settings: HachiwareOutfitSettings = {};
  let catalog: OfficialOutfit[] = [];
  let remoteSpeech: Record<string, OutfitSpeechAsset> = {};
  let localSpeech: Record<string, OutfitSpeechAsset> = {};
  let speechTargetId: string | null = null;
  let activeTab: 'local' | 'market' = 'local';
  let busy = false;
  let loading = false;
  let transferProgress: OutfitTransferProgress | null = null;
  let firstCatalogLoad = true;
  let currentPage = 1;
  let localPage = 1;
  let marketInfo = '';
  let entryThumbKey = '';
  let options: ReturnType<typeof createOption>[] = [];
  let recents = readRecentOutfits();
  const checked = new Set<string>();
  let pending: OfficialOutfit[] = [];
  let failures: string[] = [];
  let marketRows: OfficialOutfit[] = [];
  const thumbnailLoaders = new WeakMap<Element, () => void>();
  const thumbnailObserver = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      thumbnailLoaders.get(entry.target)?.();
    }
  });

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
  localMarket.addEventListener('click', () => switchTab('market', true));

  function wear(id: string): void {
    recents = [id, ...recents.filter((recent) => recent !== id)].slice(0, 12);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(recents)); } catch { /* unavailable storage */ }
    onChange({ hachiwareOutfit: id });
  }

  function mountThumbnail(container: HTMLElement, outfit: OutfitOption, local: boolean, lazy = true): void {
    const image = document.createElement('img');
    image.alt = '';
    image.addEventListener('error', () => { image.src = FALLBACK_THUMBNAIL; }, { once: true });
    container.append(image);
    if (outfit.id === CLASSIC_OUTFIT.id) {
      image.src = official.classicThumbnail;
    } else if (outfit.thumbnail) {
      const load = () => {
        if (!image.isConnected) return;
        void official.thumbnail(outfit as OfficialOutfit, local).then((url) => {
          if (image.isConnected) image.src = url;
        }).catch(() => { image.src = FALLBACK_THUMBNAIL; });
      };
      if (lazy) {
        thumbnailLoaders.set(image, load);
        thumbnailObserver.observe(image);
      } else {
        queueMicrotask(load);
      }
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
    button.addEventListener('click', () => wear(id));
    list.append(button);
    return { id, name, sha256: option.sha256, button, updateBadge, check };
  }

  const canTransfer = (outfit: OfficialOutfit) =>
    ['download', 'update'].includes(officialOutfitAction(outfit, installedOutfit(outfit.id)));
  const selection = (ids: Iterable<string>) => {
    const wanted = new Set(ids);
    return catalog.filter((outfit) => wanted.has(outfit.id) && canTransfer(outfit));
  };
  const selectedSummary = (targets: OfficialOutfit[]) => {
    const bytes = targets.reduce((sum, outfit) => sum + outfit.bytes, 0);
    return `${targets.length} 套 · ${formatByteSize(bytes)}`;
  };

  function renderTransferProgress(): void {
    transferProgressBox.hidden = !transferProgress;
    if (!speechTargetId) {
      for (const button of officialList.querySelectorAll<HTMLButtonElement>('[data-market-action="primary"]')) {
        if (button.dataset.idleLabel) button.textContent = button.dataset.idleLabel;
      }
    }
    if (!transferProgress) return;
    const { stage, total, completed, currentName, downloadedBytes, totalBytes, currentDownloadedBytes, currentTotalBytes } = transferProgress;
    const percent = stage === 'installing' ? 100 : clampPercent(currentDownloadedBytes, currentTotalBytes);
    const batchPercent = clampPercent(downloadedBytes, totalBytes);
    if (stage === 'installing') {
      transferProgressLabel.textContent = `正在安装 ${currentName ?? '装扮'}（${Math.min(completed + 1, total)}/${total}）…`;
    } else {
      const index = Math.min(completed + 1, total);
      const detail = currentName ? `${currentName}（${index}/${total}）· ` : '';
      transferProgressLabel.textContent = `正在下载 ${detail}${formatByteProgress(currentDownloadedBytes, currentTotalBytes)}`
        + (total > 1 && batchPercent !== null ? ` · 总计 ${batchPercent}%` : '');
    }
    setProgressBar(transferProgressBar, percent);
    if (transferProgress.currentId && !speechTargetId) {
      const activeButton = officialList.querySelector<HTMLButtonElement>(
        `[data-official-outfit="${CSS.escape(transferProgress.currentId)}"] [data-market-action="primary"]`,
      );
      if (activeButton) {
        activeButton.dataset.idleLabel ??= activeButton.textContent ?? '';
        activeButton.textContent = percent === null ? '下载中…' : `下载中 ${percent}%`;
      }
    }
  }

  official.onTransferProgress((progress) => {
    transferProgress = progress.stage === 'finished' ? null : progress;
    renderTransferProgress();
  });

  function syncBatch(): void {
    const selected = selection(checked);
    batch.disabled = busy || !selected.length;
    batch.textContent = selected.length ? `下载或更新 ${selectedSummary(selected)}` : '批量下载或更新';
    clear.disabled = busy || !checked.size;
    selectAll.disabled = busy || !marketRows.some(canTransfer);
    const failed = selection(failures);
    retry.hidden = !failed.length;
    retry.disabled = busy;
    if (failed.length) retry.textContent = `重试失败项（${failed.length}）`;
  }

  function renderMarketCard(outfit: OfficialOutfit): HTMLElement {
    const local = installedOutfit(outfit.id);
    const action = officialOutfitAction(outfit, local);
    const selected = effectiveHachiwareOutfit(settings);
    const card = document.createElement('div');
    card.className = 'outfit-market-card';
    card.dataset.officialOutfit = outfit.id;
    const thumb = document.createElement('span');
    thumb.className = 'outfit-thumb outfit-market-thumb';
    mountThumbnail(thumb, outfit, false);
    const info = document.createElement('div');
    info.className = 'outfit-market-info';
    const title = document.createElement('strong');
    title.className = 'outfit-market-name';
    title.textContent = outfit.name;
    const details = document.createElement('span');
    details.className = 'outfit-market-state';
    details.textContent = [...marketAttribution(outfit),
      ...(outfit.tags ?? []), outfit.publishedAt].filter(Boolean).join(' · ');
    const actions = document.createElement('div');
    actions.className = 'outfit-market-card-actions';
    const button = document.createElement('button');
    button.type = 'button';
    const transfer = action === 'download' || action === 'update';
    button.className = transfer ? 'outfit-action-btn primary' : 'outfit-action-btn';
    button.dataset.marketAction = 'primary';
    button.textContent = action === 'download' ? '下载' : action === 'update' ? '更新'
      : selected.id === outfit.id ? '穿戴中' : '穿戴';
    button.setAttribute('aria-label', `${button.textContent} ${outfit.name}`);
    button.disabled = transfer ? busy : selected.automatic || selected.id === outfit.id;
    button.addEventListener('click', () => {
      if (transfer) void transferOutfits([outfit], button);
      else wear(outfit.id);
    });
    const demoButton = document.createElement('button');
    demoButton.type = 'button';
    demoButton.className = 'outfit-action-btn';
    demoButton.dataset.marketAction = 'demo';
    demoButton.textContent = '试穿';
    demoButton.setAttribute('aria-label', `试穿 ${outfit.name}`);
    demoButton.addEventListener('click', () => {
      void official.openGallery(outfit.id).catch((error) => { panelStatus.textContent = String(error); });
    });
    actions.append(button, demoButton);
    if (transfer) {
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = checked.has(outfit.id);
      checkbox.disabled = busy;
      checkbox.dataset.marketAction = 'check';
      checkbox.setAttribute('aria-label', `勾选 ${outfit.name}`);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) checked.add(outfit.id);
        else checked.delete(outfit.id);
        syncBatch();
      });
      actions.append(checkbox);
    }
    info.append(title, details);
    const speechSpec = remoteSpeech[outfit.id];
    const speechActionState = outfitSpeechAction(speechSpec, localSpeech[outfit.id]);
    if (speechSpec && official.transferSpeech) {
      const speechRow = document.createElement('div');
      speechRow.className = 'outfit-market-state outfit-speech-row';
      const speechMeta = document.createElement('span');
      speechMeta.className = 'outfit-speech-meta';
      speechMeta.textContent = `专属台词 ${formatByteSize(speechSpec.bytes)}`;
      speechRow.append(speechMeta);
      if (speechActionState === 'current') {
        const ready = document.createElement('span');
        ready.className = 'outfit-speech-ready';
        ready.dataset.speechState = 'current';
        ready.textContent = '✓ 已下载';
        ready.title = '专属台词已下载';
        ready.setAttribute('aria-label', '专属台词已下载');
        speechRow.append(ready);
      } else {
        const speechButton = document.createElement('button');
        speechButton.type = 'button';
        speechButton.className = 'outfit-speech-chip';
        speechButton.dataset.marketAction = 'speech';
        const speechDownloading = speechTargetId === outfit.id;
        speechButton.textContent = speechDownloading ? '下载中…'
          : speechActionState === 'update' ? '更新台词' : '下载台词';
        speechButton.title = `${speechButton.textContent}（专属台词 ${formatByteSize(speechSpec.bytes)}）`;
        speechButton.setAttribute('aria-label', `${speechButton.textContent} ${outfit.name}`);
        speechButton.disabled = busy;
        speechButton.addEventListener('click', () => { void transferOutfitSpeech([outfit], speechButton); });
        speechRow.append(speechButton);
      }
      info.append(speechRow);
    }
    info.append(actions);
    card.append(thumb, info);
    return card;
  }

  function marketStatus(): void {
    catalogStatus.textContent = marketInfo;
  }

  function refreshOfficialList(): void {
    const focused = officialList.contains(document.activeElement) ? document.activeElement as HTMLElement : undefined;
    const id = focused?.closest<HTMLElement>('[data-official-outfit]')?.dataset.officialOutfit;
    const action = focused?.dataset.marketAction;
    marketRows = marketOutfits(catalog, search.value, source.value, tag.value, sort.value);
    const page = outfitPage(marketRows, currentPage);
    currentPage = page.page;
    for (const image of officialList.querySelectorAll('img')) thumbnailObserver.unobserve(image);
    officialList.replaceChildren(...page.outfits.map(renderMarketCard));
    pagination.hidden = !catalog.length;
    pageStatus.textContent = page.label;
    prevPage.disabled = page.page <= 1;
    nextPage.disabled = page.page >= page.pages;
    marketStatus();
    syncBatch();
    if (id && action) focusMarketCard(id, action);
  }

  function focusMarketCard(id: string, action: string): void {
    const card = officialList.querySelector(`[data-official-outfit="${CSS.escape(id)}"]`);
    (card?.querySelector<HTMLElement>(`[data-market-action="${action}"]:not(:disabled)`)
      ?? card?.querySelector<HTMLElement>('[data-market-action="demo"]') ?? search).focus();
  }

  for (const [button, change, fallback] of [[prevPage, -1, nextPage], [nextPage, 1, prevPage]] as const) {
    button.addEventListener('click', () => {
      currentPage += change;
      refreshOfficialList();
      if (button.disabled) (fallback.disabled ? search : fallback).focus();
    });
  }
  for (const [button, change, fallback] of [[localPrev, -1, localNext], [localNext, 1, localPrev]] as const) {
    button.addEventListener('click', () => {
      localPage += change;
      refresh();
      if (button.disabled) (fallback.disabled ? localSearch : fallback).focus();
    });
  }
  localSearch.addEventListener('input', () => {
    localPage = 1;
    refresh();
  });
  for (const control of [search, source, tag, sort]) {
    control.addEventListener(control === search ? 'input' : 'change', () => {
      currentPage = 1;
      refreshOfficialList();
    });
  }
  selectAll.addEventListener('click', () => {
    for (const outfit of marketRows.filter(canTransfer)) checked.add(outfit.id);
    refreshOfficialList();
    if (!batch.disabled) batch.focus();
  });
  clear.addEventListener('click', () => {
    checked.clear();
    refreshOfficialList();
    (selectAll.disabled ? search : selectAll).focus();
  });

  async function refreshCatalog(force: boolean): Promise<boolean> {
    if (loading || busy) return false;
    loading = true;
    refreshButton.setAttribute('aria-busy', 'true');
    marketInfo = '正在读取目录…';
    marketStatus();
    try {
      const result = await official.catalog(force);
      catalog = result.outfits;
      remoteSpeech = result.speech ?? {};
      localSpeech = result.localSpeech ?? {};
      const date = result.fetchedAt ? new Date(result.fetchedAt * 1000).toLocaleString() : '';
      marketInfo = result.cached ? `${force ? '刷新失败，显示缓存' : '已缓存'} ${date}`
        : date ? `更新于 ${date}` : '';
      refreshMarketTags(tag, catalog);
      refresh();
      return result.cached;
    } catch (error) {
      marketInfo = `${catalog.length ? '刷新失败，显示已有目录' : '目录加载失败'}：${String(error)}`;
      marketStatus();
      return false;
    } finally {
      refreshButton.removeAttribute('aria-busy');
      loading = false;
    }
  }
  refreshButton.addEventListener('click', () => { void refreshCatalog(true); });

  function requestBatch(targets: OfficialOutfit[]): void {
    if (busy || !targets.length) return;
    pending = targets;
    confirmation.hidden = false;
    confirm.textContent = `确认下载 ${selectedSummary(targets)}`;
    confirm.focus();
  }
  batch.addEventListener('click', () => requestBatch(selection(checked)));
  retry.addEventListener('click', () => requestBatch(selection(failures)));
  cancel.addEventListener('click', () => {
    confirmation.hidden = true;
    pending = [];
    (batch.disabled ? retry : batch).focus();
  });
  confirm.addEventListener('click', () => {
    const targets = pending;
    pending = [];
    confirmation.hidden = true;
    void transferOutfits(targets, batch);
  });

  async function transferOutfits(targets: OfficialOutfit[], trigger: HTMLElement): Promise<void> {
    if (busy || !targets.length) return;
    const targetId = trigger.closest<HTMLElement>('[data-official-outfit]')?.dataset.officialOutfit;
    busy = true;
    panelStatus.textContent = `正在处理 ${selectedSummary(targets)}…`;
    refreshOfficialList();
    try {
      const result = await official.transfer(targets);
      localSpeech = result.localSpeech ?? localSpeech;
      const failed = new Set(result.failed.map(({ id }) => id));
      for (const { id } of targets) if (!failed.has(id)) checked.delete(id);
      failures = [...new Set([...failures.filter((id) => !targets.some((target) => target.id === id)), ...failed])];
      const summary = `已完成 ${targets.length - failed.size} / ${targets.length} 套`;
      const details = result.failed.map(({ id, error }) => `${catalog.find((item) => item.id === id)?.name ?? id}：${error}`);
      panelStatus.textContent = [summary, ...details].join('；');
    } catch (error) {
      failures = [...new Set([...failures, ...targets.map(({ id }) => id)])];
      panelStatus.textContent = String(error);
    } finally {
      busy = false;
      refresh();
      if (!marketPanel.hidden && !panel.hidden
        && (document.activeElement === document.body || document.activeElement === search
          || document.activeElement?.closest('[data-official-outfit]')?.getAttribute('data-official-outfit') === targetId)) {
        if (targetId) focusMarketCard(targetId, 'primary');
        else (retry.hidden ? search : retry).focus();
      }
    }
  }

  async function transferOutfitSpeech(targets: OfficialOutfit[], trigger: HTMLElement): Promise<void> {
    if (busy || !targets.length || !official.transferSpeech) return;
    const targetId = trigger.closest<HTMLElement>('[data-official-outfit]')?.dataset.officialOutfit;
    busy = true;
    speechTargetId = targetId ?? targets[0].id;
    panelStatus.textContent = `正在下载专属台词：${targets.map((item) => item.name).join('、')}…`;
    refreshOfficialList();
    try {
      const result = await official.transferSpeech(targets);
      localSpeech = result.localSpeech ?? localSpeech;
      const failed = new Set(result.failed.map(({ id }) => id));
      const summary = `专属台词已下载 ${targets.length - failed.size} / ${targets.length}`;
      const details = result.failed.map(({ id, error }) => `${catalog.find((item) => item.id === id)?.name ?? id}：${error}`);
      panelStatus.textContent = [summary, ...details].join('；');
    } catch (error) {
      panelStatus.textContent = `专属台词下载失败：${String(error)}`;
    } finally {
      busy = false;
      speechTargetId = null;
      refresh();
      if (!marketPanel.hidden && !panel.hidden
        && (document.activeElement === document.body || document.activeElement === search
          || document.activeElement?.closest('[data-official-outfit]')?.getAttribute('data-official-outfit') === targetId)) {
        if (targetId) focusMarketCard(targetId, 'primary');
      }
    }
  }

  for (const button of galleryButtons) {
    button.addEventListener('click', () => {
      void official.openGallery(undefined, button.id === 'market-outfits-gallery')
        .catch((error) => { panelStatus.textContent = String(error); });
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
    const selected = effectiveHachiwareOutfit(settings);
    const updatable = new Set(updatableOfficialOutfits(catalog, installedOutfits).map((item) => item.id));
    const rank = (id: string) => id === selected.id ? -2 : recents.includes(id) ? recents.indexOf(id)
      : updatable.has(id) ? 20 : 30;
    const available: OutfitOption[] = [CLASSIC_OUTFIT, ...installedOutfits]
      .sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name, 'zh-CN'));
    const page = outfitPage(localOutfits(available, localSearch.value), localPage);
    localPage = page.page;
    if (options.length !== page.outfits.length || options.some(({ id, name, sha256 }, index) =>
      id !== page.outfits[index].id || name !== page.outfits[index].name || sha256 !== page.outfits[index].sha256,
    )) {
      const focused = list.contains(document.activeElement)
        ? (document.activeElement as HTMLElement).closest<HTMLElement>('[data-hachiware-outfit]')?.dataset.hachiwareOutfit
        : undefined;
      for (const image of list.querySelectorAll('img')) thumbnailObserver.unobserve(image);
      list.replaceChildren();
      options = page.outfits.map(createOption);
      if (focused) (options.find(({ id }) => id === focused)?.button ?? localSearch).focus();
    }
    localPagination.hidden = available.length <= OUTFIT_PAGE_SIZE && !localSearch.value.trim();
    localPageStatus.textContent = page.label;
    localPrev.disabled = page.page <= 1;
    localNext.disabled = page.page >= page.pages;
    const activeOption = available.find((option) => option.id === selected.id) ?? CLASSIC_OUTFIT;
    current.textContent = activeOption.name;
    refreshEntryThumb(activeOption);
    localCount.textContent = String(installedOutfits.length + 1);
    const enabled = settings.hachiwareHolidayOutfits !== false;
    automaticToggle.setAttribute('aria-checked', String(enabled));
    automaticCheck.textContent = enabled ? '✓' : '';
    automaticStatus.hidden = !selected.automatic;
    const hideHeld = Boolean(settings.hideHachiwareHeldProps);
    heldToggle.setAttribute('aria-checked', String(hideHeld));
    heldCheck.textContent = hideHeld ? '✓' : '';
    const speechOn = settings.showSpeechBubbles !== false;
    speechToggle.setAttribute('aria-checked', String(speechOn));
    speechToggle.querySelector<HTMLElement>('.menu-check')!.textContent = speechOn ? '✓' : '';
    for (const { id, button, updateBadge, check } of options) {
      const active = id === selected.id;
      button.disabled = selected.automatic;
      button.setAttribute('aria-pressed', String(active));
      updateBadge.hidden = !updatable.has(id);
      check.textContent = active ? '✓' : '';
    }
    if (selected.automatic && list.contains(document.activeElement)) automaticToggle.focus();
    refreshOfficialList();
  }

  open.addEventListener('click', () => {
    panel.hidden = false;
    menu.classList.add('outfit-menu-open');
    switchTab('local');
    menu.scrollTop = panel.scrollTop = 0;
    const selected = list.querySelector<HTMLButtonElement>('[aria-pressed="true"]:enabled');
    (selected ?? (localSearch.value.trim() ? localSearch : localMarket)).focus();
    if (firstCatalogLoad) {
      firstCatalogLoad = false;
      void refreshCatalog(false).then((cached) => { if (cached) void refreshCatalog(true); });
    }
  });
  back.addEventListener('click', () => close(true));
  heldToggle.addEventListener('click', () => onChange({
    hideHachiwareHeldProps: !settings.hideHachiwareHeldProps,
  }));
  speechToggle.addEventListener('click', () => onChange({
    showSpeechBubbles: settings.showSpeechBubbles === false,
  }));
  automaticToggle.addEventListener('click', () => onChange({
    hachiwareHolidayOutfits: settings.hachiwareHolidayOutfits === false,
  }));

  return {
    close,
    refresh,
    refreshInstalled: refresh,
    sync(next: HachiwareOutfitSettings, available: boolean): void {
      settings = next;
      entry.hidden = !available;
      if (!available) close();
      refresh();
    },
  };
}
