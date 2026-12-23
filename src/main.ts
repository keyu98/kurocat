import './style.css';
import { connectDesktopOutfits, officialOutfitActions } from './officialHachiwareOutfits';
import { bindHachiwareOutfitMenu, effectiveHachiwareOutfit, watchHachiwareHoliday, type HachiwareOutfitSettings } from './hachiwareOutfits';
import { normalizeSwatChance } from './headPatSwat';
import { bindMouseRestSlider } from './mouseRestSlider';
import { Channel, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  DEFAULT_TAIL_KEY_IDS,
  KuroCatEngine,
  type KeyboardOrientation,
  type TailKeyMode,
} from './catEngine';
import { catAudio } from './audio';
import { APP_UPDATES, DEFAULT_BUILTIN_CATS, DEFAULT_CAT_ID, DUO_CAT_ID, INTERACTION_MODES, HACHIWARE, HACHIWARE_EDITION, PET_EDITION_NAME, SINGLE_CAT_SKIN, duoCooperationSkins, requires3D, resolveCatRenderMode, supportsHeadPatSwat, usesLonghairRig, type CatSkinConfig } from './catSkins';
import {
  getKeyboardLayout,
  resolveKeyByVk,
  type KeyboardLayoutDef,
  type KeyboardLayoutId,
  type KeySpec,
} from './keyboardLayout';
import { isCollarColor, resolveCollarColor, syncCollarMenu, type CollarColorId } from './catCollar';
import type { KuroCatEngine3D } from './catEngine3d';
import type { ScreenEdge } from './screenEdgePeek';
import { createEdgePeekView } from './edgePeekView';
import { toggleFeatherWand } from './wandMenu';
import { bindFacingAngleSlider } from './facingAngleSlider';
import { clampPercent, formatByteProgress, setProgressBar, type ByteProgress } from './downloadProgress';
import { SpeechDirector, hachiwareHolidayAt, hachiwareSpeechScenes, type SpeechAnchor, type SpeechRequestVars } from './speechLines';
import { SpeechBubbleLayer } from './speechBubble';
import { OutfitSpeechController } from './outfitSpeech';

type DesktopRenderMode = '2d' | '3d';
type HeadphoneMode = 'auto' | 'on' | 'off';

interface AppSettings extends HachiwareOutfitSettings {
  x: number | null;
  y: number | null;
  scale: number;
  facingAngle?: number;
  alwaysOnTop: boolean;
  clickThroughLocked: boolean;
  showKeyBubbles: boolean;
  showSpeechBubbles: boolean;
  soundEnabled: boolean;
  autostart: boolean;
  catBreed: string;
  mcpEnabled: boolean;
  mcpPort: number;
  keyboardLayout: KeyboardLayoutId;
  keyboardOrientation: KeyboardOrientation;
  privacyPasswordGuard: boolean;
  tailKeyMode: TailKeyMode;
  tailKeyIds: string[];
  obsEnabled?: boolean;
  obsPort?: number;
  obsHidePet?: boolean;
  renderMode?: DesktopRenderMode;
  collarColor?: CollarColorId;
  headPatSwatChance?: number;
  mouseRestSeconds?: number;
  headphoneMode?: HeadphoneMode;
  hideKeyboard?: boolean;
  hideHachiwareDeskProps?: boolean;
  mirrorPet?: boolean;
}

type InputEvent =
  | { kind: 'keyDown'; vk: number; scan: number; repeat: boolean }
  | { kind: 'keyUp'; vk: number; scan: number }
  | { kind: 'mouseDown'; button: string }
  | { kind: 'mouseUp'; button: string }
  | { kind: 'mouseWheel'; delta: number }
  | { kind: 'mouseMove'; x: number; y: number; nx: number; ny: number }
  | { kind: 'privacyTyping' };

type PetDragFeedback = { kind: 'move'; dx: number; dy: number } | { kind: 'shake' };

interface WindowCursorInfo {
  relX: number;
  relY: number;
  insideWindow: boolean;
  overCat: boolean;
  altOverride?: boolean;
}

interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  assetName: string | null;
  downloadUrl: string | null;
  assetSha256: string | null;
  assetSize: number | null;
  installKind: string;
  notesSummary: string;
}

interface UpdateProgressEvent extends ByteProgress {
  stage: string;
  message: string;
  info: UpdateInfo | null;
}

const DISMISSED_UPDATE_STORAGE_KEY = 'kurocat_dismissed_update_version';

function isMacPlatform(): boolean {
  return /Mac/i.test(navigator.platform) || /Macintosh/i.test(navigator.userAgent);
}

function loadDismissedVersion(): string | null {
  try {
    const saved = window.localStorage.getItem(DISMISSED_UPDATE_STORAGE_KEY);
    return saved && saved.trim() ? saved.trim() : null;
  } catch {
    return null;
  }
}

function saveDismissedVersion(version: string): void {
  try {
    window.localStorage.setItem(DISMISSED_UPDATE_STORAGE_KEY, version);
  } catch {
    // Ignore storage quota/sandbox errors
  }
}

let appVersion = '5.1.0';
let latestUpdateInfo: UpdateInfo | null = null;
let updateBusy = false;
let updateDownload: (ByteProgress & { stage?: string }) | null = null;
let dismissedVersion: string | null = loadDismissedVersion();
let currentToastKind: 'update' | 'transient' | null = null;
let toastAutoHideTimer: number | null = null;
let sliderDragging = false;
let altOverride = false;
let lastKnownLockState: boolean | null = null;
let syncWin7OverlayFn: ((focusMenu?: boolean) => void) | null = null;
let tailPickerOpen = false;
let tailPickerLoading = false;
let tailPickerSaving = false;
let tailPickerSelection = new Set<string>();
let tailPickerStatusOverride: string | null = null;
const ARROW_KEY_IDS = new Set(['up', 'down', 'left', 'right']);

const TAIL_MODE_LABELS: Record<TailKeyMode, string> = {
  smart: '智能第三只手',
  custom: '自定义按键',
  edge: '近尾边缘区',
  off: '仅摆动',
};

let settings: AppSettings = {
  x: null,
  y: null,
  scale: 1,
  facingAngle: 0,
  alwaysOnTop: true,
  clickThroughLocked: false,
  showKeyBubbles: true,
  showSpeechBubbles: true,
  soundEnabled: true,
  autostart: false,
  catBreed: DEFAULT_CAT_ID,
  mcpEnabled: !PET_EDITION_NAME,
  mcpPort: 27420,
  keyboardLayout: '65',
  keyboardOrientation: 'cat',
  privacyPasswordGuard: true,
  tailKeyMode: 'smart',
  tailKeyIds: [...DEFAULT_TAIL_KEY_IDS],
  renderMode: '3d',
  collarColor: 'none',
  headphoneMode: 'off',
  hideKeyboard: false,
  hideHachiwareDeskProps: false,
  mirrorPet: false,
};

let catList: CatSkinConfig[] = [...DEFAULT_BUILTIN_CATS];

const canvas = document.getElementById('pet-canvas') as HTMLCanvasElement;
const canvas3d = document.getElementById('pet-canvas-3d') as HTMLCanvasElement;
const peekView = createEdgePeekView(
  canvas3d,
  document.getElementById('edge-peek-canvas') as HTMLCanvasElement,
  document.getElementById('edge-peek-paws')!,
  (index, count) => {
    const skins = count === 2 ? duoCooperationSkins(catList)
      : [catList.find((cat) => cat.id === settings.catBreed)];
    const skin = skins?.[index];
    return { hachiware: skin?.id === HACHIWARE.id, pawColor: skin?.pawColor, pawOutlineColor: skin?.pawOutlineColor };
  },
  (bounds) => { void invoke('set_edge_peek_bounds', { bounds }).catch(() => {}); },
);
let peekEdge: ScreenEdge | null = null;

function applyEdgePeek(edge: ScreenEdge | null): void {
  peekEdge = edge;
  engine3d?.setEdgePeek(peekView.setEdge(edge));
}
const menuEl = document.getElementById('context-menu') as HTMLDivElement;
if (HACHIWARE_EDITION) document.getElementById('cat-picker-row')?.remove();
const breedPillsEl = document.getElementById('breed-pills');
const scaleSliderEl = document.getElementById('scale-slider') as HTMLInputElement;
const scaleValueEl = document.getElementById('scale-value') as HTMLButtonElement;
const facingAngleRow = document.getElementById('facing-angle-row');
const syncFacingAngleSlider = bindFacingAngleSlider(
  (angle) => engine3d?.setFacingAngle(angle),
  (angle) => { void applySettingsPatch({ facingAngle: angle }); },
);
const hachiwareOutfitMenu = bindHachiwareOutfitMenu(menuEl,
  (patch) => { void applySettingsPatch(patch); },
  officialOutfitActions,
);
const syncMouseRestSlider = bindMouseRestSlider(
  (seconds) => { void applySettingsPatch({ mouseRestSeconds: seconds }); },
);
const updateToastEl = document.getElementById('update-toast') as HTMLDivElement;
const updateToastTextEl = document.getElementById('update-toast-text') as HTMLSpanElement;
const updateToastProgressEl = document.getElementById('update-toast-progress') as HTMLElement;
const btnToastInstallEl = document.getElementById('btn-toast-install') as HTMLButtonElement;
const btnToastUnlockEl = document.getElementById('btn-toast-unlock') as HTMLButtonElement;
const btnToastOpenEl = document.getElementById('btn-toast-open') as HTMLButtonElement;
const btnToastCloseEl = document.getElementById('btn-toast-close') as HTMLButtonElement;
const tailPickerBarEl = document.getElementById('tail-picker-bar') as HTMLDivElement;
const tailPickerTitleEl = document.getElementById('tail-picker-title') as HTMLSpanElement;
const tailPresetButtons = tailPickerBarEl.querySelectorAll<HTMLButtonElement>('.tail-picker-presets [data-tailpreset]');
const btnTailDoneEl = document.getElementById('btn-tail-done') as HTMLButtonElement;
const btnTailCancelEl = document.getElementById('btn-tail-cancel') as HTMLButtonElement;
const tailModeBadgeEl = document.getElementById('tail-mode-badge') as HTMLSpanElement;
const tailKeysCountEl = document.getElementById('tail-keys-count') as HTMLSpanElement;
const engine = new KuroCatEngine(canvas);

// Lazy-loaded Three.js 3D engine (NEVER imported when user stays in 2D mode -> +0 MB overhead!)
let engine3d: KuroCatEngine3D | null = null;
let loading3dPromise: Promise<void> | null = null;
let webgl3dUnavailable = false;
let isWin7Ulw = false;
let active3d = false;
let privacyActive = false;
let gameActive = false;

// 小八台词气泡（DEV-214）：场景注册表 + 单气泡仲裁调度器 + 跟随角色头顶的 DOM 气泡层。
// 小八是原作里唯一会说话的角色，台词仅在小八外观激活时触发；新场景只需
// 向 speechDirector 注册文案即可接入，不需要改动框架代码。
const speechLayer = new SpeechBubbleLayer(document.body);
const speechDirector = new SpeechDirector();
for (const sceneDef of hachiwareSpeechScenes()) speechDirector.registerScene(sceneDef);
const outfitSpeech = new OutfitSpeechController(speechDirector);
const syncOutfitSpeech = (force = false): void => {
  const activeCat = catList.find((c) => c.id === settings.catBreed) ?? catList[0];
  const outfit = activeCat?.id === HACHIWARE.id ? effectiveHachiwareOutfit(settings).id : 'classic';
  void outfitSpeech.sync(outfit, force);
};
let speechLastInputAt = performance.now();
let speechIdleFiredAt = -1e9;
let speechHolidayCheckedAt = -1e9;
let speechHolidayAnnounced = '';
const speechAnchorNow: SpeechAnchor = { x: 0, y: 0, flip: false };

function speechBubblesEnabled(): boolean {
  if (settings.showSpeechBubbles === false) return false;
  if (privacyActive || tailPickerOpen || peekEdge) return false;
  const activeCat = catList.find((c) => c.id === settings.catBreed) ?? catList[0];
  return activeCat?.id === HACHIWARE.id;
}

function handleSpeechScene(scene: string, vars?: SpeechRequestVars): void {
  if (!speechBubblesEnabled()) return;
  const utterance = speechDirector.request(scene, vars, performance.now() / 1000);
  if (utterance) speechLayer.show(utterance.text);
}

function speechBubbleFrame(): void {
  const now = performance.now() / 1000;
  const active = speechDirector.tick(now);
  if (!speechBubblesEnabled()) {
    if (speechLayer.visible) speechLayer.hide();
  } else {
    if (active) {
      const petEngine = active3d && engine3d ? engine3d : engine;
      speechLayer.update(petEngine.getSpeechAnchor(speechAnchorNow) ? speechAnchorNow : null);
    } else if (speechLayer.visible) {
      speechLayer.hide();
    }
    // idle 闲聊：长时间无键盘/点击输入时穿插最低优先级台词。
    if (!speechDirector.active && performance.now() - speechLastInputAt > 60_000 && now - speechIdleFiredAt > 150) {
      speechIdleFiredAt = now;
      handleSpeechScene('idle');
    }
    // 节日祝福：每 30 秒检查一次当天节日，节日开始/跨天时触发一次。
    if (now - speechHolidayCheckedAt > 30) {
      speechHolidayCheckedAt = now;
      const today = new Date();
      const holiday = hachiwareHolidayAt(today);
      const key = holiday ? `${holiday.id}:${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}` : '';
      if (holiday && key !== speechHolidayAnnounced) {
        speechHolidayAnnounced = key;
        handleSpeechScene('holiday', { holiday: holiday.name });
      }
    }
  }
  requestAnimationFrame(speechBubbleFrame);
}
requestAnimationFrame(speechBubbleFrame);
engine.onSpeechScene = handleSpeechScene;

function shouldWearHeadphonesNow(): boolean {
  if (settings.catBreed === 'dafeiyu') return false;
  const hm: HeadphoneMode =
    settings.headphoneMode === 'auto' || settings.headphoneMode === 'on'
      ? settings.headphoneMode
      : 'off';
  if (hm === 'on') return true;
  if (hm === 'off') return false;
  return gameActive;
}

function wants3DNow(): boolean {
  return (
    resolveCatRenderMode(settings.catBreed, settings.renderMode) === '3d' &&
    settings.catBreed !== 'dafeiyu' &&
    (!tailPickerOpen || requires3D(settings.catBreed)) &&
    !isWin7Ulw &&
    !webgl3dUnavailable
  );
}

function syncEngine3DState(): void {
  if (!engine3d) return;
  const activeCat = catList.find((c) => c.id === settings.catBreed) ?? catList[0];
  const kbLayout: KeyboardLayoutId = settings.keyboardLayout === '108' ? '108' : '65';
  const kbOrient: KeyboardOrientation = settings.keyboardOrientation === 'viewer' ? 'viewer' : 'cat';
  const tailMode: TailKeyMode =
    settings.tailKeyMode === 'custom' ||
    settings.tailKeyMode === 'edge' ||
    settings.tailKeyMode === 'off'
      ? settings.tailKeyMode
      : 'smart';
  const tailIds = Array.isArray(settings.tailKeyIds) ? settings.tailKeyIds : [...DEFAULT_TAIL_KEY_IDS];
  const collar = resolveCollarColor(activeCat?.id, settings.collarColor);
  const duoSkins = settings.catBreed === DUO_CAT_ID && !isWin7Ulw ? duoCooperationSkins(catList) : null;
  const animateAppearance = active3d && !privacyActive && !tailPickerOpen && !peekEdge;
  if (peekEdge && activeCat && !duoSkins && activeCat.id !== HACHIWARE.id && !usesLonghairRig(activeCat.id)) {
    applyEdgePeek(null);
    void invoke('clear_edge_peek').catch(console.error);
  }

  engine3d.setHeadPatSwatChance(settings.headPatSwatChance);
  engine3d.setMouseRestSeconds(settings.mouseRestSeconds);
  engine3d.setFacingAngle(settings.facingAngle);
  engine3d.showKeyBubbles = settings.showKeyBubbles;
  engine3d.setKeyboardHidden(activeCat?.id === HACHIWARE.id && Boolean(settings.hideKeyboard));
  engine3d.setHachiwareOutfit(effectiveHachiwareOutfit(settings).id);
  engine3d.setHachiwareHeldPropsHidden(Boolean(settings.hideHachiwareHeldProps));
  engine3d.setHachiwareDeskPropsHidden(Boolean(settings.hideHachiwareDeskProps));
  engine3d.setRenderStyle('3d');
  if (!duoSkins && activeCat) engine3d.setCatSkin(activeCat, animateAppearance);
  engine3d.setCollar(collar);
  engine3d.setHeadphones(shouldWearHeadphonesNow());
  engine3d.setGameActive(gameActive);
  engine3d.setKeyboardConfig(kbLayout, kbOrient);
  engine3d.setTailKeyConfig(tailMode, tailIds);
  engine3d.setPrivacyMode(privacyActive);
  engine3d.setTailPickerActive(tailPickerOpen);
  if (duoSkins) engine3d.setDuoCooperation(duoSkins, animateAppearance);
  engine3d.setMirrored(activeCat?.id === HACHIWARE.id && Boolean(settings.mirrorPet));
  engine3d.resize();
}

function show3DUnavailable(): void {
  facingAngleRow?.classList.add('hidden');
  engine.stop();
  engine3d?.stop();
  canvas.classList.add('hidden');
  canvas3d.classList.add('hidden');
  active3d = false;
  document.getElementById('render-error')?.classList.remove('hidden');
}

function activateRenderEngine(): void {
  const only3D = requires3D(settings.catBreed);
  document.getElementById('render-error')?.classList.add('hidden');
  if (only3D) {
    engine.stop();
    canvas.classList.add('hidden');
  }
  const want3d = wants3DNow();
  if (!want3d) {
    if (only3D) { show3DUnavailable(); return; }
    if (active3d) {
      engine3d?.stop();
      canvas3d.classList.add('hidden');
      canvas.classList.remove('hidden');
      engine.resize();
      engine.start();
      active3d = false;
    }
    return;
  }

  if (engine3d) {
    syncEngine3DState();
    if (!active3d) {
      engine.stop();
      canvas.classList.add('hidden');
      canvas3d.classList.remove('hidden');
      engine3d.resize();
      engine3d.start();
      active3d = true;
    }
    return;
  }

  if (!loading3dPromise) {
    loading3dPromise = import('./catEngine3d')
      .then(({ KuroCatEngine3D }) => {
        engine3d = new KuroCatEngine3D(canvas3d, { embedded: false });
        engine3d.onSpeechScene = handleSpeechScene;
        window.addEventListener('resize', () => engine3d?.resize());
        activateRenderEngine();
      })
      .catch((err) => {
        console.warn('3D renderer unavailable:', err);
        webgl3dUnavailable = true;
        facingAngleRow?.classList.add('hidden');
        if (requires3D(settings.catBreed)) { show3DUnavailable(); return; }
        active3d = false;
        canvas3d.classList.add('hidden');
        canvas.classList.remove('hidden');
        engine.start();
      })
      .finally(() => {
        loading3dPromise = null;
      });
  }
}

function renderBreedPills(): void {
  if (!breedPillsEl) return;
  breedPillsEl.innerHTML = '';
  for (const cat of catList) {
    const btn = document.createElement('button');
    btn.className = 'breed-pill';
    btn.dataset.breed = cat.id;
    const emoji = cat.emoji ? `${cat.emoji} ` : '🐱 ';
    btn.textContent = `${emoji}${cat.name}`;
    const accent = cat.accentColor || (cat.id === 'ragdoll' ? '#7ac7ff' : '#c8f538');
    btn.style.setProperty('--pill-accent', accent);
    btn.classList.toggle('active', cat.id === settings.catBreed);
    breedPillsEl.appendChild(btn);
  }
}

function updateScaleSliderVisual(scaleVal: number): void {
  const pctNum = Math.round(Math.max(20, Math.min(150, scaleVal * 100)));
  if (scaleSliderEl) {
    scaleSliderEl.value = String(pctNum);
    const fillPct = ((pctNum - 20) / (150 - 20)) * 100;
    scaleSliderEl.style.setProperty('--pct', `${fillPct.toFixed(1)}%`);
  }
  if (scaleValueEl) {
    scaleValueEl.textContent = `${pctNum}%`;
  }
}

function syncMenuUI(): void {
  const setCheck = (id: string, on: boolean) => {
    const el = document.getElementById(id);
    if (el) el.textContent = on ? '✓' : '';
  };
  setCheck('chk-privacy', settings.privacyPasswordGuard !== false);
  setCheck('chk-bubbles', settings.showKeyBubbles);
  const speechOn = settings.showSpeechBubbles !== false;
  const speechToggleBtn = document.getElementById('btn-toggle-speech');
  speechToggleBtn?.setAttribute('aria-checked', String(speechOn));
  if (speechToggleBtn) speechToggleBtn.dataset.on = String(speechOn);
  const speechPill = speechToggleBtn?.querySelector('.speech-pill');
  if (speechPill) speechPill.textContent = speechOn ? '开启' : '关闭';
  setCheck('chk-lock', settings.clickThroughLocked);
  setCheck('chk-sound', settings.soundEnabled);
  setCheck('chk-top', settings.alwaysOnTop);
  setCheck('chk-autostart', settings.autostart);
  setCheck('chk-mcp', settings.mcpEnabled);

  if (!sliderDragging) {
    updateScaleSliderVisual(settings.scale);
  }
  syncFacingAngleSlider(settings.facingAngle);
  facingAngleRow?.classList.toggle('hidden', !wants3DNow());

  const kbLayout: KeyboardLayoutId = settings.keyboardLayout === '108' ? '108' : '65';
  const kbOrient: KeyboardOrientation = settings.keyboardOrientation === 'viewer' ? 'viewer' : 'cat';
  const tailMode: TailKeyMode =
    settings.tailKeyMode === 'custom' ||
    settings.tailKeyMode === 'edge' ||
    settings.tailKeyMode === 'off'
      ? settings.tailKeyMode
      : 'smart';
  const tailIds = Array.isArray(settings.tailKeyIds) ? settings.tailKeyIds : [...DEFAULT_TAIL_KEY_IDS];

  document.querySelectorAll<HTMLButtonElement>('[data-kblayout]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.kblayout === kbLayout);
  });
  document.querySelectorAll<HTMLButtonElement>('[data-kborient]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.kborient === kbOrient);
  });
  document.querySelectorAll<HTMLButtonElement>('[data-tailmode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tailmode === tailMode);
  });
  if (tailModeBadgeEl) {
    tailModeBadgeEl.textContent = TAIL_MODE_LABELS[tailMode];
  }
  if (tailKeysCountEl) {
    tailKeysCountEl.textContent = `${tailIds.length} 键`;
  }
  const activeCat = catList.find((c) => c.id === settings.catBreed) ?? catList[0];
  renderBreedPills();

  const renderMode = resolveCatRenderMode(settings.catBreed, settings.renderMode);
  settings.renderMode = renderMode;
  document.getElementById('render-mode-row')?.classList.toggle('hidden', requires3D(settings.catBreed));
  document.querySelectorAll<HTMLButtonElement>('[data-rendermode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.rendermode === renderMode);
  });
  const collarRowEl = document.getElementById('collar-row');
  if (collarRowEl) {
    syncCollarMenu(collarRowEl, activeCat?.id ?? settings.catBreed, settings.collarColor, renderMode !== '2d');
  }

  document.querySelectorAll<HTMLButtonElement>('[data-swatchance]').forEach((btn) => {
    const active = Number(btn.dataset.swatchance) === normalizeSwatChance(settings.headPatSwatChance);
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  const swatRow = document.getElementById('swat-chance-row');
  swatRow?.classList.toggle('hidden', !supportsHeadPatSwat(settings.catBreed) || renderMode === '2d');

  syncMouseRestSlider(settings.mouseRestSeconds);

  const headphoneMode: HeadphoneMode =
    settings.headphoneMode === 'auto' || settings.headphoneMode === 'on'
      ? settings.headphoneMode
      : 'off';
  document.querySelectorAll<HTMLButtonElement>('[data-headphonemode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.headphonemode === headphoneMode);
  });
  const headphoneRowEl = document.getElementById('headphone-row');
  if (headphoneRowEl) {
    headphoneRowEl.classList.toggle('hidden', settings.catBreed === 'dafeiyu');
  }

  setCheck('chk-hide-keyboard', Boolean(settings.hideKeyboard));
  setCheck('chk-hide-hachiware-desk-props', Boolean(settings.hideHachiwareDeskProps));
  setCheck('chk-mirror-pet', Boolean(settings.mirrorPet));
  const soundBtnEl = document.getElementById('btn-toggle-sound');
  if (soundBtnEl) {
    // 小八是会说话的猫，没有摸头呼噜声
    soundBtnEl.classList.toggle('hidden', activeCat?.id === HACHIWARE.id);
  }
  document.getElementById('hachiware-controls')?.toggleAttribute('hidden', activeCat?.id !== HACHIWARE.id);
  hachiwareOutfitMenu.sync(settings, activeCat?.id === HACHIWARE.id);
  syncOutfitSpeech();
  document.getElementById('btn-toggle-hide-keyboard')?.setAttribute('aria-pressed', String(Boolean(settings.hideKeyboard)));
  document.getElementById('btn-toggle-hide-hachiware-desk-props')?.setAttribute('aria-pressed', String(Boolean(settings.hideHachiwareDeskProps)));
  document.getElementById('btn-toggle-mirror-pet')?.setAttribute('aria-pressed', String(Boolean(settings.mirrorPet)));

  document.documentElement.classList.toggle('hachiware-menu-theme', activeCat?.id === HACHIWARE.id);
  const headerEl = document.getElementById('menu-header');
  if (headerEl && activeCat) {
    const isHachiware = activeCat.id === HACHIWARE.id;
    headerEl.textContent = isHachiware ? activeCat.name : `${activeCat.emoji || '🐱'} KuroCat ${activeCat.name}`;
    headerEl.style.color = isHachiware ? 'var(--hw-ink)' : activeCat.accentColor || '#c8f538';
  }

  engine.showKeyBubbles = settings.showKeyBubbles;
  engine.setCatAppearance(activeCat?.id || 'black', activeCat);
  engine.setHeadphones(shouldWearHeadphonesNow());
  engine.setKeyboardConfig(kbLayout, kbOrient);
  engine.setTailKeyConfig(tailMode, tailIds);
  if (!sliderDragging) {
    engine.setRenderScale(settings.scale);
  }
  catAudio.setEnabled(settings.soundEnabled);
  activateRenderEngine();
  if (tailPickerOpen) syncTailPickerSelection();
}

function syncWindowInteractiveState(): void {
  const open = !menuEl.classList.contains('hidden');
  void invoke('set_menu_open', { open });
}

function syncTailPickerBounds(): void {
  if (!tailPickerOpen) {
    void invoke('set_tail_picker_bounds', { bounds: null });
    return;
  }

  const normalized = (rect: DOMRect) => [
    rect.left / window.innerWidth,
    rect.top / window.innerHeight,
    rect.right / window.innerWidth,
    rect.bottom / window.innerHeight,
  ];
  void invoke('set_tail_picker_bounds', {
    bounds: {
      toolbar: normalized(tailPickerBarEl.getBoundingClientRect()),
      keyboard: normalized((active3d && engine3d ? engine3d : engine).getKeyboardClientBounds()),
      closeButton: normalized(btnTailCancelEl.getBoundingClientRect()),
    },
  });
}

function syncTailPickerSelection(): void {
  const layout = getKeyboardLayout(settings.keyboardLayout);
  const visibleCount = layout.keys.filter(({ id }) => tailPickerSelection.has(id)).length;
  tailPickerTitleEl.textContent =
    tailPickerStatusOverride ?? `🐾 点键帽或敲键盘（已选 ${visibleCount} 键）`;
  for (const button of tailPresetButtons) {
    const presetKeys = getTailPresetKeys(button.dataset.tailpreset ?? '', layout);
    button.setAttribute('aria-pressed', String(isTailPresetSelected(presetKeys)));
  }
  engine.setTailPickerActive(true, tailPickerSelection);
  engine3d?.setTailPickerActive(true);
  syncTailPickerBounds();
}

function closeContextMenu(): void {
  hachiwareOutfitMenu.close();
  if (!menuEl.classList.contains('hidden')) {
    menuEl.classList.add('hidden');
    syncWindowInteractiveState();
    syncWin7OverlayFn?.(false);
  }
  void invoke('close_context_menu');
}

function openContextMenu(clientX: number, clientY: number): void {
  hachiwareOutfitMenu.close();
  // Always pop the dedicated non-overlapping side menu window beside the cat so it NEVER blocks the pet!
  if (!menuEl.classList.contains('hidden')) {
    menuEl.classList.add('hidden');
    syncWindowInteractiveState();
    syncWin7OverlayFn?.(false);
  }
  void invoke('open_context_menu').catch(() => {
    // Defensive fallback to inline menu if side-window creation ever fails on an unsupported WM
    menuEl.classList.remove('hidden');
    const mw = menuEl.offsetWidth || 236;
    const mh = menuEl.offsetHeight || 360;
    const left = Math.max(8, Math.min(window.innerWidth - mw - 8, clientX));
    const top = Math.max(8, Math.min(window.innerHeight - mh - 8, clientY));
    menuEl.style.left = `${left}px`;
    menuEl.style.top = `${top}px`;
    syncWindowInteractiveState();
    syncWin7OverlayFn?.(true);
  });
}

async function openTailPicker(): Promise<void> {
  if (tailPickerOpen || tailPickerLoading) return;
  tailPickerLoading = true;
  try {
    if (peekEdge) await invoke('clear_edge_peek');
    settings = await invoke<AppSettings>('get_settings');
    tailPickerSelection = new Set(settings.tailKeyIds ?? DEFAULT_TAIL_KEY_IDS);
    tailPickerStatusOverride = null;
    tailPickerOpen = true;
    closeContextMenu();
    tailPickerBarEl.classList.remove('hidden');
    syncMenuUI();
    requestAnimationFrame(() => syncWin7OverlayFn?.(true));
  } catch (error) {
    console.error('加载自定义尾巴按键失败', error);
  } finally {
    tailPickerLoading = false;
  }
}

function closeTailPicker(): void {
  if (!tailPickerOpen || tailPickerSaving) return;
  tailPickerOpen = false;
  tailPickerStatusOverride = null;
  tailPickerSelection.clear();
  tailPickerBarEl.classList.add('hidden');
  canvas.classList.remove('tail-key-hover');
  engine.setTailPickerActive(false);
  engine3d?.setTailPickerActive(false);
  canvas3d.classList.remove('tail-key-hover');
  syncTailPickerBounds();
  activateRenderEngine();
  syncWin7OverlayFn?.(false);
}

function toggleTailKeyId(specId: string): void {
  if (tailPickerSaving) return;
  if (!tailPickerSelection.delete(specId)) tailPickerSelection.add(specId);
  tailPickerStatusOverride = null;
  syncTailPickerSelection();
}

function getTailPresetKeys(presetKey: string, { keys, totalUnits, totalRows }: KeyboardLayoutDef): KeySpec[] {
  return keys.filter((key) => {
    switch (presetKey) {
      case 'office':
        return key.id === 'enter' || key.id === 'space';
      case 'rightFn':
        return ARROW_KEY_IDS.has(key.id) || key.id === 'numlk' || key.id.startsWith('np_');
      case 'edgeMods': {
        const top = key.rowY ?? key.row;
        const bottom = top + (key.rowSpan ?? 1);
        return key.uStart === 0 || key.uStart + key.uWidth >= totalUnits - 0.001 ||
          top === 0 || bottom >= totalRows - 0.001;
      }
      default:
        return false;
    }
  });
}

function isTailPresetSelected(keys: KeySpec[]): boolean {
  return keys.length > 0 && keys.every(({ id }) => tailPickerSelection.has(id));
}

function applyTailPreset(presetKey: string): void {
  if (tailPickerSaving) return;
  if (presetKey === 'clear') {
    tailPickerSelection.clear();
  } else {
    const presetKeys = getTailPresetKeys(presetKey, getKeyboardLayout(settings.keyboardLayout));
    if (isTailPresetSelected(presetKeys)) {
      for (const { id } of presetKeys) tailPickerSelection.delete(id);
    } else {
      for (const { id } of presetKeys) tailPickerSelection.add(id);
    }
  }
  tailPickerStatusOverride = null;
  syncTailPickerSelection();
}

async function confirmTailPicker(): Promise<void> {
  if (!tailPickerOpen || tailPickerSaving) return;
  tailPickerSaving = true;
  btnTailDoneEl.disabled = true;
  btnTailCancelEl.disabled = true;
  try {
    settings = await invoke<AppSettings>('save_tail_picker_selection', {
      keyIds: [...tailPickerSelection],
    });
  } catch (error) {
    console.error('保存自定义尾巴按键失败', error);
    tailPickerStatusOverride = '保存失败，请重试';
    syncTailPickerSelection();
    return;
  } finally {
    tailPickerSaving = false;
    btnTailDoneEl.disabled = false;
    btnTailCancelEl.disabled = false;
  }
  closeTailPicker();
  syncMenuUI();
}

async function applySettingsPatch(patch: Partial<AppSettings>): Promise<void> {
  settings = { ...settings, ...patch };
  syncMenuUI();
  settings = await invoke<AppSettings>('update_settings', { patch: settings });
  syncMenuUI();
}

async function copyMcpConfig(): Promise<void> {
  const hint = document.getElementById('mcp-copy-hint');
  try {
    const jsonText = await invoke<string>('get_mcp_config');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(jsonText);
    } else {
      const ta = document.createElement('textarea');
      ta.value = jsonText;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    if (hint) {
      hint.textContent = '✓ 已复制';
      hint.classList.add('copied');
      setTimeout(() => {
        hint.textContent = 'AI 捏猫';
        hint.classList.remove('copied');
      }, 1800);
    }
  } catch (err) {
    console.error('Failed to copy MCP config:', err);
  }
}

async function createDesktopShortcut(): Promise<void> {
  const hint = document.getElementById('shortcut-hint');
  try {
    await invoke<string>('create_desktop_shortcut');
    if (hint) {
      hint.textContent = '✓ 已创建';
      hint.classList.add('copied');
      setTimeout(() => {
        hint.textContent = 'KuroCat';
        hint.classList.remove('copied');
      }, 1800);
    }
  } catch (err) {
    console.error('Failed to create desktop shortcut:', err);
  }
}

function setUpdateHint(text: string, mode: 'default' | 'ready' | 'error' = 'default'): void {
  const label = document.getElementById('update-action-label');
  if (label) {
    label.textContent = latestUpdateInfo?.hasUpdate
      ? (latestUpdateInfo.downloadUrl ? '更新' : '查看发布')
      : '检查更新';
  }
  const hint = document.getElementById('update-hint');
  if (!hint) return;
  hint.textContent = text;
  hint.classList.remove('update-ready', 'update-error');
  if (mode === 'ready') hint.classList.add('update-ready');
  else if (mode === 'error') hint.classList.add('update-error');
}

function formatAvailableUpdateText(ver: string): string {
  return window.innerWidth < 250 ? `⬆ v${ver}` : `✨ 新版本 v${ver}`;
}

function formatLockedToastText(startup = false): string {
  if (window.innerWidth < 260) {
    return '🔒 已锁定穿透';
  }
  if (isMacPlatform()) {
    return startup
      ? '🔒 已保持穿透（Option / 菜单栏解锁）'
      : '🔒 已锁定穿透（Option / 菜单栏解锁）';
  }
  return startup
    ? '🔒 已保持穿透（Alt / 托盘解锁）'
    : '🔒 已锁定穿透（Alt / 托盘解锁）';
}

function showPendingUpdateToast(): boolean {
  if (
    updateBusy ||
    !latestUpdateInfo?.hasUpdate ||
    dismissedVersion === latestUpdateInfo.latestVersion
  ) {
    return false;
  }
  showUpdateToast(formatAvailableUpdateText(latestUpdateInfo.latestVersion), {
    showInstall: Boolean(latestUpdateInfo.downloadUrl),
    showOpen: !latestUpdateInfo.downloadUrl,
    kind: 'update',
  });
  return true;
}

function hideUpdateToast(restorePendingUpdate = false): void {
  if (toastAutoHideTimer !== null) {
    window.clearTimeout(toastAutoHideTimer);
    toastAutoHideTimer = null;
  }
  const prevKind = currentToastKind;
  currentToastKind = null;
  if (restorePendingUpdate && prevKind === 'transient' && showPendingUpdateToast()) {
    return;
  }
  updateToastProgressEl.hidden = true;
  if (!updateToastEl.classList.contains('hidden')) {
    updateToastEl.classList.add('hidden');
    void invoke('set_update_banner_open', { open: false });
    syncWin7OverlayFn?.(false);
  }
}

function showUpdateToast(
  text: string,
  options: {
    showInstall?: boolean;
    showUnlock?: boolean;
    showOpen?: boolean;
    autoHideMs?: number;
    busy?: boolean;
    kind?: 'update' | 'transient';
    progress?: ByteProgress | null;
  } = {},
): void {
  if (toastAutoHideTimer !== null) {
    window.clearTimeout(toastAutoHideTimer);
    toastAutoHideTimer = null;
  }
  currentToastKind = options.kind ?? 'transient';
  updateToastTextEl.textContent = text;
  if (options.progress) {
    setProgressBar(updateToastProgressEl, clampPercent(options.progress.downloadedBytes ?? 0, options.progress.totalBytes));
  } else {
    updateToastProgressEl.hidden = true;
  }
  btnToastInstallEl.classList.toggle('hidden', !options.showInstall);
  btnToastInstallEl.disabled = Boolean(options.busy);
  btnToastUnlockEl.classList.toggle('hidden', !options.showUnlock);
  btnToastOpenEl.classList.toggle('hidden', !options.showOpen);
  updateToastEl.classList.remove('hidden');
  void invoke('set_update_banner_open', { open: true });
  requestAnimationFrame(() => syncWin7OverlayFn?.(false));

  if (options.autoHideMs && options.autoHideMs > 0) {
    toastAutoHideTimer = window.setTimeout(() => {
      hideUpdateToast(true);
    }, options.autoHideMs);
  }
}

function handleUpdateProgressEvent(ev: UpdateProgressEvent, fromManual = false): void {
  if (ev.stage === 'available' && updateBusy && !fromManual) return;
  if (ev.info) {
    latestUpdateInfo = ev.info;
    appVersion = ev.info.currentVersion || appVersion;
  }

  switch (ev.stage) {
    case 'checking':
      updateBusy = true;
      updateDownload = null;
      setUpdateHint('检测中...');
      showUpdateToast('🔍 正在检查新版本...', { busy: true, kind: 'transient' });
      break;
    case 'available':
    case 'manual_available':
      updateBusy = false;
      updateDownload = null;
      if (latestUpdateInfo?.hasUpdate) {
        const ver = latestUpdateInfo.latestVersion;
        setUpdateHint(`⬆ v${ver}`, 'ready');
        if (fromManual || ev.stage === 'manual_available' || dismissedVersion !== ver) {
          showUpdateToast(formatAvailableUpdateText(ver), {
            showInstall: Boolean(latestUpdateInfo.downloadUrl),
            showOpen: !latestUpdateInfo.downloadUrl,
            kind: 'update',
          });
        }
      }
      break;
    case 'up_to_date':
      updateBusy = false;
      updateDownload = null;
      setUpdateHint(`✓ v${appVersion}`);
      showUpdateToast(`✓ 已是最新版本 v${appVersion}`, { autoHideMs: 2600, kind: 'transient' });
      break;
    case 'opened':
      updateBusy = false;
      updateDownload = null;
      setUpdateHint(`v${appVersion}`);
      showUpdateToast(ev.message, { autoHideMs: 2600, kind: 'transient' });
      break;
    case 'downloading':
    case 'verifying':
    case 'installing': {
      updateBusy = true;
      updateDownload = {
        stage: ev.stage,
        downloadedBytes: ev.downloadedBytes ?? updateDownload?.downloadedBytes ?? 0,
        totalBytes: ev.totalBytes ?? latestUpdateInfo?.assetSize ?? updateDownload?.totalBytes,
      };
      const version = latestUpdateInfo?.latestVersion ?? '';
      const hint = ev.stage === 'downloading'
        ? `下载中 ${formatByteProgress(updateDownload.downloadedBytes ?? 0, updateDownload.totalBytes)}`
        : ev.stage === 'verifying' ? '校验中...' : '安装中...';
      setUpdateHint(hint, 'ready');
      const text = ev.stage === 'downloading'
        ? `⏳ 正在下载 v${version} · ${formatByteProgress(updateDownload.downloadedBytes ?? 0, updateDownload.totalBytes)}`
        : `⏳ ${ev.message}`;
      showUpdateToast(text, { busy: true, kind: 'transient', progress: updateDownload });
      break;
    }
    case 'error':
    case 'install_error':
      updateBusy = false;
      updateDownload = null;
      setUpdateHint(ev.stage === 'install_error' ? '更新失败' : '检查失败', 'error');
      showUpdateToast(`⚠ ${ev.message}`, {
        showInstall: ev.stage === 'install_error' && Boolean(latestUpdateInfo?.downloadUrl),
        showOpen: true,
        autoHideMs: 5200,
        kind: 'transient',
      });
      break;
  }
}

async function triggerInstallUpdate(): Promise<void> {
  if (updateBusy || !latestUpdateInfo?.hasUpdate || !latestUpdateInfo.downloadUrl) return;
  updateBusy = true;
  updateDownload = { stage: 'downloading', downloadedBytes: 0, totalBytes: latestUpdateInfo.assetSize };
  closeContextMenu();
  showUpdateToast(`⏳ 正在下载 v${latestUpdateInfo.latestVersion} · ${formatByteProgress(0, latestUpdateInfo.assetSize)}`, {
    busy: true,
    progress: updateDownload,
  });
  setUpdateHint('下载中...', 'ready');
  try {
    await invoke('install_update', { version: latestUpdateInfo.latestVersion });
  } catch (err) {
    if (updateBusy) handleUpdateProgressEvent({ stage: 'install_error', message: String(err), info: null });
  }
}

async function triggerManualUpdateCheck(): Promise<void> {
  if (updateBusy) return;
  // If we already know an update is ready, clicking the menu item immediately starts installing it!
  if (latestUpdateInfo?.hasUpdate) {
    if (latestUpdateInfo.downloadUrl) await triggerInstallUpdate();
    else {
      closeContextMenu();
      await invoke('open_release_page');
    }
    return;
  }
  updateBusy = true;
  setUpdateHint('检测中...');
  closeContextMenu();
  showUpdateToast('🔍 正在检查新版本...', { busy: true });
  try {
    const info = await invoke<UpdateInfo>('check_for_update');
    handleUpdateProgressEvent(
      {
        stage: info.hasUpdate ? 'available' : 'up_to_date',
        message: info.hasUpdate
          ? `发现新版本 v${info.latestVersion}`
          : `已是最新版本 v${info.currentVersion}`,
        info,
      },
      true,
    );
  } catch (err) {
    const msg = typeof err === 'string' ? err : String(err);
    handleUpdateProgressEvent({ stage: 'error', message: msg, info: null }, true);
  }
}

async function bootstrap(): Promise<void> {
  if (PET_EDITION_NAME) {
    document.documentElement.classList.add('pet-edition');
    document.documentElement.classList.toggle('single-cat', Boolean(SINGLE_CAT_SKIN));
    document.title = PET_EDITION_NAME;
    document.querySelectorAll('[data-standard-only]').forEach((element) => element.remove());
    const pickerLabel = document.querySelector('.cat-picker-label');
    if (pickerLabel) pickerLabel.textContent = '角色外观';
  }
  if (!APP_UPDATES) document.querySelectorAll('[data-update-menu]').forEach((element) => element.remove());
  if (!requires3D(settings.catBreed)) engine.start();
  else canvas.classList.add('hidden');

  // Hide Windows-only desktop shortcut button on macOS
  if (/Mac/i.test(navigator.platform) || /Macintosh/i.test(navigator.userAgent)) {
    const shortcutBtn = document.getElementById('btn-desktop-shortcut');
    if (shortcutBtn) shortcutBtn.style.display = 'none';
  }

  try {
    const [loadedSettings, loadedCats, loadedVer] = await Promise.all([
      invoke<AppSettings>('get_settings'),
      invoke<CatSkinConfig[]>('get_cats'),
      invoke<string>('get_app_version'),
    ]);
    settings = loadedSettings;
    lastKnownLockState = settings.clickThroughLocked;
    if (Array.isArray(loadedCats) && loadedCats.length > 0) {
      catList = loadedCats;
    }
    if (loadedVer) {
      appVersion = loadedVer;
      setUpdateHint(`v${appVersion}`);
    }
    syncMenuUI();
  } catch (err) {
    console.error('Failed to load settings or cats:', err);
  }

  let screenshotSelecting = false;
  if (INTERACTION_MODES) {
    const status = document.getElementById('screenshot-status')!;
    let statusTimer = 0;
    await listen<
      { phase: 'selecting' | 'cancelled' } |
      { phase: 'saved'; path: string; copied: boolean } |
      { phase: 'error'; message: string }
    >('kuro-screenshot', ({ payload }) => {
      screenshotSelecting = payload.phase === 'selecting';
      window.clearTimeout(statusTimer);
      status.removeAttribute('title');
      if (payload.phase === 'selecting') {
        closeTailPicker();
        applyEdgePeek(null);
        engine3d?.setScreenshotPose('selecting');
        // The picker shows its own instructions while the pet keeps its live pose.
        status.hidden = true;
      } else if (payload.phase === 'cancelled') {
        engine3d?.setScreenshotPose('cancelled');
        status.hidden = true;
      } else {
        engine3d?.setScreenshotPose(payload.phase === 'saved' ? 'saved' : 'cancelled');
        if (payload.phase === 'saved') {
          status.textContent = payload.copied ? '咔嚓！已复制到剪贴板' : '截图已保存，复制到剪贴板失败';
          status.title = payload.path;
          handleSpeechScene('photo');
        } else if (payload.phase === 'error') {
          status.textContent = payload.message;
        }
        status.hidden = false;
        statusTimer = window.setTimeout(() => { status.hidden = true; }, 5200);
      }
    }, { target: 'main' });
  }

  await listen<UpdateProgressEvent>('kuro-update-status', (ev) => {
    handleUpdateProgressEvent(ev.payload, false);
  });

  btnToastInstallEl.addEventListener('click', (e) => {
    e.stopPropagation();
    void triggerInstallUpdate();
  });

  btnToastUnlockEl.addEventListener('click', (e) => {
    e.stopPropagation();
    hideUpdateToast(false);
    void applySettingsPatch({ clickThroughLocked: false });
  });

  btnToastOpenEl.addEventListener('click', (e) => {
    e.stopPropagation();
    void invoke('open_release_page');
  });

  btnToastCloseEl.addEventListener('click', (e) => {
    e.stopPropagation();
    if (currentToastKind === 'update' && latestUpdateInfo?.hasUpdate) {
      dismissedVersion = latestUpdateInfo.latestVersion;
      saveDismissedVersion(latestUpdateInfo.latestVersion);
      hideUpdateToast(false);
    } else {
      hideUpdateToast(true);
    }
  });

  window.addEventListener('resize', () => {
    if (
      !updateToastEl.classList.contains('hidden') &&
      currentToastKind === 'update' &&
      latestUpdateInfo?.hasUpdate &&
      !updateBusy
    ) {
      updateToastTextEl.textContent = formatAvailableUpdateText(latestUpdateInfo.latestVersion);
    }
  });

  if (scaleSliderEl) {
    scaleSliderEl.addEventListener('pointerdown', () => {
      sliderDragging = true;
    });
    scaleSliderEl.addEventListener('input', () => {
      sliderDragging = true;
      const nextScale = Math.max(0.2, Math.min(1.5, Number(scaleSliderEl.value) / 100));
      updateScaleSliderVisual(nextScale);
      engine.setRenderScale(nextScale);
    });
    const commitSliderScale = () => {
      sliderDragging = false;
      const nextScale = Math.max(0.2, Math.min(1.5, Number(scaleSliderEl.value) / 100));
      void applySettingsPatch({ scale: nextScale });
    };
    scaleSliderEl.addEventListener('change', commitSliderScale);
    scaleSliderEl.addEventListener('pointerup', () => {
      sliderDragging = false;
    });
  }

  if (scaleValueEl) {
    scaleValueEl.addEventListener('click', (e) => {
      e.stopPropagation();
      sliderDragging = false;
      updateScaleSliderVisual(1.0);
      void applySettingsPatch({ scale: 1.0 });
    });
  }

  await listen<AppSettings>('kuro-settings', (ev) => {
    const prevLock = lastKnownLockState;
    settings = ev.payload;
    lastKnownLockState = settings.clickThroughLocked;
    syncMenuUI();
    if (prevLock !== null && prevLock !== settings.clickThroughLocked) {
      if (settings.clickThroughLocked) {
        showUpdateToast(formatLockedToastText(false), {
          showUnlock: true,
          autoHideMs: 4200,
          kind: 'transient',
        });
      } else {
        showUpdateToast(
          window.innerWidth < 260 ? '🔓 已解锁穿透' : '🔓 已解除穿透，可直接拖动或右键',
          { autoHideMs: 2200, kind: 'transient' },
        );
      }
    }
  });

  await listen<CatSkinConfig[]>('kuro-cats', (ev) => {
    if (Array.isArray(ev.payload) && ev.payload.length > 0) {
      catList = ev.payload;
      syncMenuUI();
    }
  });

  await listen('kuro-open-tail-picker', () => {
    void openTailPicker();
  });

  await listen<number>('kuro-scale-preview', (ev) => {
    if (typeof ev.payload === 'number' && Number.isFinite(ev.payload)) {
      engine.setRenderScale(Math.max(0.2, Math.min(1.5, ev.payload)));
    }
  });

  await listen<number>('kuro-facing-angle-preview', ({ payload }) => {
    if (active3d) engine3d?.setFacingAngle(payload);
  }, { target: 'main' });

  btnTailDoneEl.addEventListener('click', (e) => {
    e.stopPropagation();
    void confirmTailPicker();
  });

  btnTailCancelEl.addEventListener('click', (e) => {
    e.stopPropagation();
    closeTailPicker();
  });

  window.addEventListener('resize', () => {
    if (tailPickerOpen) syncTailPickerBounds();
  });
  tailPickerBarEl.addEventListener('animationend', () => {
    if (!tailPickerOpen) return;
    syncTailPickerBounds();
    syncWin7OverlayFn?.(false);
  });

  tailPickerBarEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-tailpreset]');
    if (!btn) return;
    e.stopPropagation();
    const preset = btn.dataset.tailpreset;
    if (preset) applyTailPreset(preset);
  });

  await listen<InputEvent>('kuro-input', (ev) => {
    const p = ev.payload;
    if (p.kind === 'keyDown' || p.kind === 'mouseDown' || p.kind === 'mouseWheel' || p.kind === 'privacyTyping') {
      speechLastInputAt = performance.now();
    }
    if (screenshotSelecting && (p.kind === 'mouseMove' || p.kind === 'mouseDown' || p.kind === 'keyDown')) return;
    switch (p.kind) {
      case 'keyDown':
        if (tailPickerOpen) {
          if (!p.repeat) {
            const spec = resolveKeyByVk(p.vk, settings.keyboardLayout);
            if (spec) {
              toggleTailKeyId(spec.id);
            }
          }
          break;
        }
        if (active3d && engine3d) engine3d.onKeyDown(p.vk, p.repeat);
        else engine.onKeyDown(p.vk, p.repeat);
        break;
      case 'keyUp':
        if (active3d || tailPickerOpen) engine3d?.onKeyUp(p.vk);
        if (!active3d) {
          engine.onKeyUp(p.vk);
        }
        break;
      case 'mouseMove':
        if (active3d && engine3d) engine3d.onGlobalMouseMove(p.nx, p.ny);
        else engine.onGlobalMouseMove(p.nx, p.ny);
        break;
      case 'mouseDown':
        if (active3d && engine3d) engine3d.onMouseDown(p.button);
        else engine.onMouseDown(p.button);
        break;
      case 'mouseUp':
        if (active3d && engine3d) engine3d.onMouseUp(p.button);
        else engine.onMouseUp(p.button);
        break;
      case 'mouseWheel':
        if (active3d && engine3d) engine3d.onMouseWheel();
        else engine.onMouseWheel();
        break;
      case 'privacyTyping':
        if (active3d && engine3d) engine3d.onPrivacyTyping();
        else engine.onPrivacyTyping();
        break;
    }
  });

  await listen<boolean>('kuro-privacy', (ev) => {
    privacyActive = Boolean(ev.payload);
    engine.setPrivacyMode(privacyActive);
    engine3d?.setPrivacyMode(privacyActive);
  });

  try {
    gameActive = await invoke<boolean>('get_game_active');
    const wearNow = shouldWearHeadphonesNow();
    engine.setGameActive(gameActive);
    engine3d?.setGameActive(gameActive);
    engine.setHeadphones(wearNow);
    engine3d?.setHeadphones(wearNow);
  } catch {
    // non-Tauri or older backend
  }

  await listen<{ active?: boolean; gameName?: string | null }>('kuro-game-active', (ev) => {
    gameActive = Boolean(ev.payload?.active);
    const wearNow = shouldWearHeadphonesNow();
    engine.setGameActive(gameActive);
    engine3d?.setGameActive(gameActive);
    engine.setHeadphones(wearNow);
    engine3d?.setHeadphones(wearNow);
  });

  let lastPetHover = false;
  let petDragInProgress = false;
  let dragChannel: Channel<PetDragFeedback> | undefined;
  if (INTERACTION_MODES) {
    await listen<ScreenEdge | null>('kuro-edge-peek', (event) => applyEdgePeek(event.payload));
    await listen('kuro-feather-wand-reference', () => {
      const fraction = active3d ? engine3d?.featherWandHeadFraction() : null;
      if (fraction) void invoke('set_feather_wand_reference', { catBreed: settings.catBreed, fraction });
    });
    await listen('kuro-measure-fishing-cats', () => {
      const headFractions = active3d ? engine3d?.desktopHeadFractions() : null;
      if (headFractions?.length) void invoke('set_fishing_cat_reference', {
        reference: { catBreed: settings.catBreed, keyboardLayout: settings.keyboardLayout, headFractions },
      }).catch(console.error);
    });
  }
  await listen<WindowCursorInfo>('kuro-cursor', (ev) => {
    const c = ev.payload;
    altOverride = Boolean(c.altOverride);
    if (active3d && engine3d) {
      const petting = c.overCat && !peekEdge && !(petDragInProgress && dragChannel);
      engine3d.onWindowCursor(c.relX, c.relY, petting);
    }
    else engine.onWindowCursor(c.relX, c.relY, c.overCat);
    const interactive = !settings.clickThroughLocked || altOverride;
    const petHover = c.overCat && interactive;
    if (petHover !== lastPetHover) {
      lastPetHover = petHover;
      canvas.classList.toggle('pet-hover', petHover);
      canvas3d.classList.toggle('pet-hover', petHover);
    }
  });

  for (const pickerCanvas of [canvas, canvas3d]) pickerCanvas.addEventListener('mousemove', (e) => {
    if (!tailPickerOpen) return;
    const hit = (active3d && engine3d ? engine3d : engine).hitTestKeyAtClientPoint(e.clientX, e.clientY);
    engine.setTailPickerHover(hit ? hit.id : null);
    pickerCanvas.classList.toggle('tail-key-hover', Boolean(hit));
  });

  for (const pickerCanvas of [canvas, canvas3d]) pickerCanvas.addEventListener('mouseleave', () => {
    if (!tailPickerOpen) return;
    engine.setTailPickerHover(null);
    pickerCanvas.classList.remove('tail-key-hover');
  });

  // Left-click keycap toggle in tail-picker mode, OR drag to reposition transparent window (both 2D & 3D canvases!)
  const handleCanvasMouseDown = async (e: MouseEvent) => {
    if (e.button === 0 && !petDragInProgress) {
      closeContextMenu();
      if (tailPickerOpen) {
        const hit = (active3d && engine3d ? engine3d : engine).hitTestKeyAtClientPoint(e.clientX, e.clientY);
        if (hit) {
          e.preventDefault();
          e.stopPropagation();
          toggleTailKeyId(hit.id);
          return;
        }
      }
      if (settings.clickThroughLocked && !altOverride && !e.altKey) return;
      const catId = settings.catBreed;
      const supportsPeek = catId === DUO_CAT_ID || catId === HACHIWARE.id || usesLonghairRig(catId);
      const dragEngine = active3d && supportsPeek && !tailPickerOpen && !privacyActive ? engine3d : null;
      const canPeek = INTERACTION_MODES && dragEngine !== null && !isWin7Ulw;
      const normalGrab = peekEdge ? peekView.grabPoint(e.clientX, e.clientY) : undefined;
      let onDrag: Channel<PetDragFeedback> | undefined;
      if (dragEngine) {
        dragEngine.beginPetDrag();
        onDrag = new Channel((message) => {
          if (dragChannel !== onDrag || !active3d || settings.catBreed !== catId) return;
          if (message.kind === 'move') dragEngine.movePetDrag(message.dx, message.dy);
          else if (message.kind === 'shake') dragEngine.playDragDizzy();
        });
      }
      dragChannel = onDrag;
      petDragInProgress = true;
      canvas.classList.add('pet-dragging');
      canvas3d.classList.add('pet-dragging');
      void invoke('set_dragging', { dragging: true });
      try {
        const nativeHandled = await invoke<boolean>('start_pet_drag', { onDrag, edgePeek: canPeek, normalGrab }).catch(() => false);
        if (!nativeHandled) {
          await getCurrentWindow().startDragging();
        }
      } finally {
        petDragInProgress = false;
        dragEngine?.endPetDrag();
        canvas.classList.remove('pet-dragging');
        canvas3d.classList.remove('pet-dragging');
        engine.onMouseUp('left');
        engine3d?.onMouseUp('left');
        void invoke('set_dragging', { dragging: false });
        void invoke('save_window_pos');
      }
    }
  };
  canvas.addEventListener('mousedown', handleCanvasMouseDown);
  canvas3d.addEventListener('mousedown', handleCanvasMouseDown);

  // Right-click opens sleek dark glass settings menu (both 2D & 3D canvases!)
  const handleCanvasContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    if (tailPickerSaving) return;
    if (tailPickerOpen) {
      closeTailPicker();
    }
    if (settings.clickThroughLocked && !altOverride && !e.altKey) return;
    openContextMenu(e.clientX, e.clientY);
  };
  canvas.addEventListener('contextmenu', handleCanvasContextMenu);
  canvas3d.addEventListener('contextmenu', handleCanvasContextMenu);

  // Side menu window auto-closes on its own focus loss; do NOT close on main blur (clicking the menu blurs main!)
  window.addEventListener('keydown', (e) => {
    if (tailPickerOpen) {
      // Enter and Space can be selected without activating the focused toolbar button.
      e.preventDefault();
    } else if (e.key === 'Escape' && !hachiwareOutfitMenu.close(true)) {
      closeContextMenu();
    }
  });

  menuEl.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-action], [data-scale], [data-breed], [data-rendermode], [data-collar], [data-headphonemode], [data-swatchance], [data-kblayout], [data-kborient], [data-tailmode]',
    );
    if (!target) return;

    if (target.dataset.swatchance !== undefined) {
      void applySettingsPatch({ headPatSwatChance: normalizeSwatChance(Number(target.dataset.swatchance)) });
      return;
    }

    const headphoneAttr = target.dataset.headphonemode;
    if (headphoneAttr === 'auto' || headphoneAttr === 'on' || headphoneAttr === 'off') {
      void applySettingsPatch({ headphoneMode: headphoneAttr });
      return;
    }

    const renderModeAttr = target.dataset.rendermode;
    if (renderModeAttr === '2d' || renderModeAttr === '3d') {
      void applySettingsPatch({ renderMode: resolveCatRenderMode(settings.catBreed, renderModeAttr) });
      return;
    }

    const collarAttr = target.dataset.collar;
    if (isCollarColor(collarAttr)) {
      void applySettingsPatch({ collarColor: collarAttr });
      return;
    }

    const kbLayoutAttr = target.dataset.kblayout;
    if (kbLayoutAttr === '65' || kbLayoutAttr === '108') {
      void applySettingsPatch({ keyboardLayout: kbLayoutAttr });
      closeContextMenu();
      return;
    }

    const kbOrientAttr = target.dataset.kborient;
    if (kbOrientAttr === 'cat' || kbOrientAttr === 'viewer') {
      void applySettingsPatch({ keyboardOrientation: kbOrientAttr });
      closeContextMenu();
      return;
    }

    const tailModeAttr = target.dataset.tailmode;
    if (
      tailModeAttr === 'smart' ||
      tailModeAttr === 'custom' ||
      tailModeAttr === 'edge' ||
      tailModeAttr === 'off'
    ) {
      void applySettingsPatch({ tailKeyMode: tailModeAttr });
      return;
    }

    const breedAttr = target.dataset.breed;
    if (breedAttr) {
      void applySettingsPatch({ catBreed: breedAttr });
      closeContextMenu();
      return;
    }

    const scaleAttr = target.dataset.scale;
    if (scaleAttr) {
      void applySettingsPatch({ scale: Number(scaleAttr) });
      closeContextMenu();
      return;
    }

    switch (target.dataset.action) {
      case 'feather-wand':
        if (target instanceof HTMLButtonElement && INTERACTION_MODES && !isWin7Ulw) void toggleFeatherWand(target);
        break;
      case 'fishing':
        if (INTERACTION_MODES && !isWin7Ulw) void invoke('toggle_fishing').catch(console.error);
        break;
      case 'toggle-privacy':
        void applySettingsPatch({ privacyPasswordGuard: !(settings.privacyPasswordGuard !== false) });
        break;
      case 'toggle-bubbles':
        void applySettingsPatch({ showKeyBubbles: !settings.showKeyBubbles });
        break;
      case 'toggle-speech':
        void applySettingsPatch({ showSpeechBubbles: settings.showSpeechBubbles === false });
        break;
      case 'toggle-lock':
        void applySettingsPatch({ clickThroughLocked: !settings.clickThroughLocked });
        closeContextMenu();
        break;
      case 'toggle-sound':
        void applySettingsPatch({ soundEnabled: !settings.soundEnabled });
        break;
      case 'toggle-top':
        void applySettingsPatch({ alwaysOnTop: !settings.alwaysOnTop });
        break;
      case 'toggle-autostart':
        void applySettingsPatch({ autostart: !settings.autostart });
        break;
      case 'toggle-hide-hachiware-desk-props':
        void applySettingsPatch({ hideHachiwareDeskProps: !settings.hideHachiwareDeskProps });
        break;
      case 'toggle-hide-keyboard':
        void applySettingsPatch({ hideKeyboard: !settings.hideKeyboard });
        break;
      case 'toggle-mirror-pet':
        void applySettingsPatch({ mirrorPet: !settings.mirrorPet });
        break;
      case 'toggle-mcp':
        void applySettingsPatch({ mcpEnabled: !settings.mcpEnabled });
        break;
      case 'copy-mcp':
        void copyMcpConfig();
        break;
      case 'desktop-shortcut':
        void createDesktopShortcut();
        break;
      case 'check-update':
        void triggerManualUpdateCheck();
        break;
      case 'open-hachiware-release':
        closeContextMenu();
        void invoke('open_hachiware_release_page');
        break;
      case 'open-tail-picker':
        void openTailPicker();
        break;
      case 'reset-pos':
        void invoke('reset_position');
        closeContextMenu();
        break;
      case 'quit':
        void invoke('quit_app');
        break;
    }
  });

  // On Windows 7/8 (where Microsoft WebView2 does not support DirectComposition alpha),
  // stream the live 2D Canvas RGBA pixels via zero-copy binary IPC to a native Win32
  // UpdateLayeredWindow(ULW_ALPHA) presenter window for true 256-level per-pixel anti-aliased
  // transparency (zero white box, zero jagged edges) on both Aero and Win7 Basic desktops.
  try {
    const useWin7Ulw = await invoke<boolean>('is_win7_ulw_mode');
    if (INTERACTION_MODES && !useWin7Ulw) {
      document.querySelector('[data-action="feather-wand"]')?.classList.remove('hidden');
      document.querySelector('[data-action="fishing"]')?.classList.remove('hidden');
    }
    if (useWin7Ulw) {
      isWin7Ulw = true;
      activateRenderEngine();
      document.documentElement.classList.add('win7-ulw-mode');
      const petCtx = canvas.getContext('2d');
      let win7Visible = true;
      let frameBusy = false;
      let lastPresentMs = 0;
      let lastFrameKey = '';
      let lastOverlayKey = '';

      const syncWin7Overlay = (focusMenu = false) => {
        const dpr = Math.max(window.devicePixelRatio || 1, 1);
        const physW = Math.max(1, Math.round(window.innerWidth * dpr));
        const physH = Math.max(1, Math.round(window.innerHeight * dpr));
        const rects: number[] = [];

        if (menuEl && !menuEl.classList.contains('hidden')) {
          const r = menuEl.getBoundingClientRect();
          if (r.width > 2 && r.height > 2) {
            rects.push(
              Math.max(0, Math.floor(r.left * dpr)),
              Math.max(0, Math.floor(r.top * dpr)),
              Math.min(physW, Math.ceil(r.right * dpr)),
              Math.min(physH, Math.ceil(r.bottom * dpr)),
              Math.round(12 * dpr),
            );
          }
        }
        if (tailPickerBarEl && !tailPickerBarEl.classList.contains('hidden')) {
          const toolbar = tailPickerBarEl.getBoundingClientRect();
          const closeButton = btnTailCancelEl.getBoundingClientRect();
          const pickerRegions = [
            { rect: toolbar, radius: 13 },
            { rect: closeButton, radius: closeButton.width / 2 },
          ];
          for (const { rect, radius } of pickerRegions) {
            if (rect.width <= 2 || rect.height <= 2) continue;
            rects.push(
              Math.max(0, Math.floor(rect.left * dpr)),
              Math.max(0, Math.floor(rect.top * dpr)),
              Math.min(physW, Math.ceil(rect.right * dpr)),
              Math.min(physH, Math.ceil(rect.bottom * dpr)),
              Math.round(radius * dpr),
            );
          }
        }
        if (updateToastEl && !updateToastEl.classList.contains('hidden')) {
          const r = updateToastEl.getBoundingClientRect();
          if (r.width > 2 && r.height > 2) {
            const top = Math.max(0, Math.floor(r.top * dpr));
            const bot = Math.min(physH, Math.ceil(r.bottom * dpr));
            rects.push(
              Math.max(0, Math.floor(r.left * dpr)),
              top,
              Math.min(physW, Math.ceil(r.right * dpr)),
              bot,
              Math.max(8, Math.round((bot - top) / 2)),
            );
          }
        }

        const key = rects.join(',');
        if (!focusMenu && key === lastOverlayKey) return;
        lastOverlayKey = key;
        void invoke('win7_sync_overlay', { rects, focusMenu });
      };
      syncWin7OverlayFn = syncWin7Overlay;

      await listen<{ x: number; y: number }>('kuro-win7-contextmenu', (ev) => {
        openContextMenu(ev.payload.x, ev.payload.y);
      });
      await listen('kuro-win7-close-menu', () => {
        closeContextMenu();
      });
      await listen<boolean>('kuro-win7-visibility', (ev) => {
        win7Visible = Boolean(ev.payload);
        if (win7Visible) {
          lastFrameKey = '';
        }
      });

      const presentWin7Frame = () => {
        if (!win7Visible || frameBusy || !petCtx) return;
        const now = performance.now();
        if (now - lastPresentMs < 28) return;
        const w = canvas.width;
        const h = canvas.height;
        if (w < 8 || h < 8) return;

        const imgData = petCtx.getImageData(0, 0, w, h);
        const u32 = new Uint32Array(
          imgData.data.buffer,
          imgData.data.byteOffset,
          imgData.data.byteLength >>> 2,
        );
        let hash = 2166136261 >>> 0;
        hash = Math.imul(hash ^ w, 16777619) >>> 0;
        hash = Math.imul(hash ^ h, 16777619) >>> 0;
        for (let i = 0; i < u32.length; i++) {
          hash = Math.imul(hash ^ u32[i], 16777619) >>> 0;
        }
        const key = `${w}x${h}:${hash}`;
        if (key === lastFrameKey) return;

        lastFrameKey = key;
        lastPresentMs = now;
        frameBusy = true;
        const payload = new Uint8Array(
          imgData.data.buffer,
          imgData.data.byteOffset,
          imgData.data.byteLength,
        );
        void invoke('win7_present_frame', payload, {
          headers: { 'x-w': String(w), 'x-h': String(h) },
        }).finally(() => {
          frameBusy = false;
        });
      };

      engine.onAfterRender = presentWin7Frame;
      // Kick initial presentation immediately & keep overlay bounds in sync if toast/menu resizes
      setTimeout(presentWin7Frame, 30);
      setInterval(() => syncWin7Overlay(false), 200);
    }
  } catch {
    // Non-Win7 or unsupported: keep native transparency untouched
  }

  // Issue #41 safety reminder: when click-through lock was persisted across restarts,
  // briefly show a one-click [解锁] toast so users can never feel trapped (even at 20%-36% scale).
  if (settings.clickThroughLocked && !(settings.obsEnabled && settings.obsHidePet)) {
    showUpdateToast(formatLockedToastText(true), {
      showUnlock: true,
      autoHideMs: 5200,
      kind: 'transient',
    });
  }

  // If the background updater already discovered a release before the webview finished loading, show it.
  try {
    const cachedUpd = await invoke<UpdateInfo | null>('get_cached_update_info');
    if (cachedUpd?.hasUpdate) {
      latestUpdateInfo = cachedUpd;
      setUpdateHint(`⬆ v${cachedUpd.latestVersion}`, 'ready');
      if (updateToastEl.classList.contains('hidden')) {
        showPendingUpdateToast();
      }
    }
  } catch {
    // Ignore if command unavailable
  }
}

void connectDesktopOutfits(() => {
  hachiwareOutfitMenu.refreshInstalled();
  engine3d?.setHachiwareOutfit(effectiveHachiwareOutfit(settings).id);
  syncOutfitSpeech(true);
});
watchHachiwareHoliday(() => {
  hachiwareOutfitMenu.refresh();
  engine3d?.setHachiwareOutfit(effectiveHachiwareOutfit(settings).id);
  syncOutfitSpeech();
});
void bootstrap();
