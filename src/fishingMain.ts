import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { HACHIWARE } from './catSkins';
import { connectDesktopOutfits } from './officialHachiwareOutfits';
import { effectiveHachiwareOutfit, watchHachiwareHoliday, type HachiwareOutfitSettings } from './hachiwareOutfits';
import { FISH_SPECIES, FishingLoop, type CaughtFish, type FishKind, type FishingJournal, type Insets } from './fishing';
import { FishingScene3D, type BoatPosition, type CatReference, type FishingAppearance, type Hitbox } from './fishingScene3d';
import { SpeechDirector, hachiwareSpeechScenes } from './speechLines';
import { SpeechBubbleLayer } from './speechBubble';
import { OutfitSpeechController } from './outfitSpeech';

interface DesktopAppearance extends FishingAppearance, HachiwareOutfitSettings { clickThroughLocked?: boolean; mirrorPet?: boolean; showSpeechBubbles?: boolean }
interface Session { settings: DesktopAppearance; journal: FishingJournal; insets: Insets; catReference?: CatReference | null }
interface Pulse { keystrokes: number; nearBasket: boolean }

const canvas = document.querySelector<HTMLCanvasElement>('#fishing-canvas')!;
const boatGrip = document.querySelector<HTMLElement>('#boat-grip')!;
const basket = document.querySelector<HTMLButtonElement>('#basket')!;
const basketHint = document.querySelector<HTMLElement>('#basket-hint')!;
const note = document.querySelector<HTMLElement>('#catch-note')!;
const loop = new FishingLoop();
// 小八台词气泡：钓到鱼/稀有鱼时的漫画台词，复用主窗同款调度器与渲染层。
const speechLayer = new SpeechBubbleLayer(document.body);
const speechDirector = new SpeechDirector();
for (const sceneDef of hachiwareSpeechScenes()) speechDirector.registerScene(sceneDef);
const speechAnchor = { x: 0, y: 0, flip: false };
const outfitSpeech = new OutfitSpeechController(speechDirector);

function speechBubblesEnabled(): boolean {
  return Boolean(session && session.settings.catBreed === HACHIWARE.id && session.settings.showSpeechBubbles !== false);
}

function syncOutfitSpeech(force = false): void {
  const outfit = session?.settings.catBreed === HACHIWARE.id ? effectiveHachiwareOutfit(session.settings).id : 'classic';
  void outfitSpeech.sync(outfit, force);
}

function announceCatchSpeech(kind: FishKind): void {
  if (!speechBubblesEnabled()) return;
  const species = FISH_SPECIES[kind];
  const scene = species.rarity === '稀有' ? 'fishCatchRare' : 'fishCatch';
  const utterance = speechDirector.request(scene, { fish: species.name, rarity: species.rarity }, loop.time);
  if (utterance) speechLayer.show(utterance.text);
}

function updateSpeechBubble(rendering: FishingScene3D): void {
  const active = speechDirector.tick(loop.time);
  if (!speechBubblesEnabled()) {
    if (speechLayer.visible) speechLayer.hide();
    return;
  }
  if (active) {
    const anchor = rendering.anglerSpeechAnchor(loop);
    if (anchor) {
      speechAnchor.x = mirrored() ? innerWidth - anchor.x : anchor.x;
      speechAnchor.y = anchor.y;
      speechAnchor.flip = speechAnchor.x > innerWidth * 0.72;
      speechLayer.update(speechAnchor);
    }
  } else if (speechLayer.visible) {
    speechLayer.hide();
  }
}

const anchorKey = 'fishing-boat-anchor';
let scene: FishingScene3D | undefined;
let session: Session | undefined;
let catReference: CatReference | undefined;
let closing = false;
let pulseTimer = 0;
let frame = 0;
let noteUntil = 0;
let revealed = false;
let drag: { pointer: number; start: BoatPosition; boat: BoatPosition; moved: boolean } | undefined;

function mirrored(): boolean {
  return session?.settings.catBreed === HACHIWARE.id && Boolean(session.settings.mirrorPet);
}

// The canvas flips with CSS, so scene hitboxes swap left/right to stay under the cursor.
function toScreen(box: Hitbox): Hitbox {
  return mirrored() ? [innerWidth - box[2], box[1], innerWidth - box[0], box[3]] : box;
}

function applyMirror(): void {
  canvas.classList.toggle('pet-mirrored', mirrored());
  if (scene) updateControls(scene);
}

function positionElement(element: HTMLElement, [left, top, right, bottom]: Hitbox): void {
  Object.assign(element.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
}

function updateControls(rendering: FishingScene3D): void {
  positionElement(boatGrip, toScreen(rendering.boatHitbox));
  positionElement(basket, toScreen(rendering.hitbox));
  const [left, top, right] = toScreen(rendering.hitbox);
  Object.assign(basketHint.style, { left: `${Math.max(54, Math.min(innerWidth - 54, (left + right) / 2))}px`,
    top: `${Math.max(27, top - 7)}px` });
  Object.assign(note.style, { left: `${Math.max(66, Math.min(innerWidth - 66, (left + right) / 2 + (mirrored() ? -8 : 8)))}px`,
    top: `${Math.max(42, top - 38)}px` });
}

function savePlacement(rendering: FishingScene3D): void {
  try {
    localStorage.setItem(anchorKey, JSON.stringify(rendering.anchor));
  } catch (error) {
    console.warn('未能保存小船摆放设置', error);
  }
}

function resize(scale = session?.settings.scale): void {
  if (!scene || !session || !innerWidth || !innerHeight) return;
  scene.resize(innerWidth, innerHeight, session.insets, { ...session.settings, scale: scale ?? session.settings.scale }, catReference);
  updateControls(scene);
}

function announce(message: string, seconds: number, kind?: FishKind): void {
  const species = kind ? FISH_SPECIES[kind] : undefined;
  note.dataset.rarity = species?.rarity ?? '';
  if (species) {
    const title = document.createElement('strong');
    const rarity = document.createElement('small');
    title.textContent = message;
    rarity.textContent = species.rarity;
    note.textContent = '';
    note.append(title, rarity);
  } else {
    note.textContent = message;
  }
  note.hidden = false;
  noteUntil = loop.time + seconds;
}

async function stop(): Promise<void> {
  if (closing) return;
  closing = true;
  await invoke('stop_fishing').catch(console.error);
}

async function pulse(): Promise<void> {
  if (!scene || closing) return;
  try {
    const { keystrokes, nearBasket } = await invoke<Pulse>('fishing_pulse', { hitboxes: [toScreen(scene.boatHitbox), toScreen(scene.hitbox)], captured: !!drag });
    loop.type(keystrokes);
    basketHint.hidden = !nearBasket || !!drag;
  } catch (error) {
    if (closing) return;
    console.error(error);
  }
  if (!closing) pulseTimer = window.setTimeout(pulse, 44);
}

async function saveCatch(kind: FishKind): Promise<void> {
  try {
    await invoke('add_fishing_catch', { kind });
  } catch (error) {
    console.error(error);
    announce('这一条鱼未能存进鱼篓', 5);
  }
}

async function start(): Promise<void> {
  const rendering = new FishingScene3D(canvas);
  scene = rendering;
  canvas.addEventListener('webglcontextlost', () => { void stop(); });
  let earlyReleaseState: CaughtFish[] | undefined;
  await listen<CaughtFish[]>('kuro-fishing-release-state', ({ payload }) => {
    if (!session) earlyReleaseState = payload;
    else rendering.syncReleased(payload, loop.time);
  });
  await listen<DesktopAppearance>('kuro-settings', ({ payload }) => {
    if (!session) return;
    const catChanged = payload.catBreed !== session.settings.catBreed;
    const outfit = effectiveHachiwareOutfit(payload).id;
    if (catChanged) rendering.setAppearance({ ...payload, hachiwareOutfit: outfit });
    else rendering.setHachiwareOutfit(outfit, payload.hideHachiwareHeldProps);
    const layoutChanged = payload.keyboardLayout !== session.settings.keyboardLayout;
    const scaleChanged = payload.scale !== session.settings.scale;
    session.settings = payload;
    syncOutfitSpeech();
    applyMirror();
    if (catChanged || layoutChanged || scaleChanged) resize();
  });
  await listen<CatReference>('kuro-fishing-cat-reference', ({ payload }) => {
    catReference = payload;
    if (session) resize();
  });
  await listen<number>('kuro-scale-preview', ({ payload }) => {
    if (Number.isFinite(payload)) resize(payload);
  });

  for (let attempt = 0; !session && !closing && attempt < 100; attempt += 1) {
    session = await invoke<Session | null>('attach_fishing') ?? undefined;
    if (!session) await new Promise((resolve) => window.setTimeout(resolve, 20));
  }
  if (closing) return;
  if (!session) throw new Error('钓鱼窗口未就绪');
  catReference = catReference ?? session.catReference ?? undefined;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(anchorKey) ?? 'null');
    if (Array.isArray(saved) && saved.length === 2 && saved.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)) {
      rendering.anchor = [saved[0], saved[1]];
    }
  } catch (error) {
    console.warn('未能读取小船位置', error);
  }
  rendering.setAppearance({ ...session.settings, hachiwareOutfit: effectiveHachiwareOutfit(session.settings).id });
  syncOutfitSpeech();
  const syncOutfit = (forceSpeech = false) => {
    if (session) rendering.setHachiwareOutfit(effectiveHachiwareOutfit(session.settings).id, session.settings.hideHachiwareHeldProps);
    syncOutfitSpeech(forceSpeech);
  };
  void connectDesktopOutfits(() => syncOutfit(true));
  watchHachiwareHoliday(() => syncOutfit());
  applyMirror();
  rendering.syncReleased(session.journal.fish.filter((fish) => fish.released));
  if (earlyReleaseState) rendering.syncReleased(earlyReleaseState, loop.time);
  resize();
  rendering.draw(loop, 0);
  await invoke('show_fishing');
  boatGrip.hidden = basket.hidden = false;
  window.addEventListener('resize', () => resize());
  void pulse();

  let last = performance.now();
  const animate = (now: number) => {
    if (closing) return;
    const elapsed = now - last;
    if (elapsed >= 1000 / 31) {
      const dt = Math.min(elapsed / 1000, .15);
      last = now;
      const caught = loop.step(dt);
      if (loop.phase === 'cast') revealed = false;
      if (loop.phase === 'reel' && loop.age >= .32 && loop.target && !revealed) {
        revealed = true;
        announce(FISH_SPECIES[loop.target].name, 3.6, loop.target);
      }
      if (caught) {
        void saveCatch(caught);
        announceCatchSpeech(caught);
      }
      if (loop.time > noteUntil) note.hidden = true;
      rendering.draw(loop, dt);
      updateSpeechBubble(rendering);
    }
    frame = requestAnimationFrame(animate);
  };
  frame = requestAnimationFrame(animate);
}

function openBasket(): void {
  basketHint.hidden = true;
  void invoke('open_fishing_journal').catch((error) => {
    console.error(error);
    announce('鱼篓暂时打不开', 3);
  });
}

for (const control of [boatGrip, basket]) {
  control.addEventListener('pointerdown', (event: PointerEvent) => {
    if (!scene || drag || event.button !== 0 || !event.isPrimary) return;
    if (session?.settings.clickThroughLocked && !event.altKey) return;
    void invoke('close_context_menu');
    drag = { pointer: event.pointerId, start: [event.clientX, event.clientY], boat: scene.boatPosition, moved: false };
    control.setPointerCapture(event.pointerId);
  });
  control.addEventListener('pointermove', (event: PointerEvent) => {
    if (!scene || drag?.pointer !== event.pointerId) return;
    const dx = event.clientX - drag.start[0];
    const dy = event.clientY - drag.start[1];
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    document.body.classList.add('dragging');
    scene.moveBoat(drag.boat[0] + (mirrored() ? -dx : dx), drag.boat[1] + dy);
    updateControls(scene);
  });
  const finish = (event: PointerEvent) => {
    if (drag?.pointer !== event.pointerId) return;
    const { moved } = drag;
    drag = undefined;
    document.body.classList.remove('dragging');
    if (moved && scene) {
      savePlacement(scene);
    } else if (event.type === 'pointerup' && control === basket) {
      openBasket();
    }
  };
  control.addEventListener('pointerup', finish);
  control.addEventListener('pointercancel', finish);
  control.addEventListener('lostpointercapture', finish);
  control.addEventListener('contextmenu', (event: MouseEvent) => {
    event.preventDefault();
    if (!scene || drag?.moved || (session?.settings.clickThroughLocked && !event.altKey)) return;
    basketHint.hidden = true;
    const [left, top, right, bottom] = toScreen(scene.boatHitbox);
    const basketBox = toScreen(scene.hitbox);
    const bounds = [left, top, Math.max(right, basketBox[2]), Math.max(bottom, basketBox[3])];
    void invoke('open_fishing_menu', { bounds }).catch((error) => {
      console.error(error);
      announce('暂时无法打开钓鱼菜单', 3);
    });
  });
}
basket.addEventListener('click', (event) => { if (event.detail === 0) openBasket(); });
window.addEventListener('pagehide', () => {
  closing = true;
  clearTimeout(pulseTimer);
  cancelAnimationFrame(frame);
  speechLayer.dispose();
  scene?.dispose();
});
void start().catch((error) => { console.error(error); void stop(); });
