import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { FeatherWand } from './featherWand';
import { FeatherWandScene3D } from './featherWand3d';
import { HACHIWARE, ORANGE_WHITE_LONGHAIR, TUDOU } from './catSkins';
import { connectDesktopOutfits } from './officialHachiwareOutfits';
import { effectiveHachiwareOutfit, watchHachiwareHoliday, type HachiwareOutfitSettings } from './hachiwareOutfits';

interface Appearance extends HachiwareOutfitSettings {
  catBreed: string;
  scale: number;
  keyboardLayout?: string;
}
interface Session extends Appearance { spawnX: number; spawnY: number; headHeight?: number | null }
interface Cursor { x: number; y: number; inside: boolean }

const game = new FeatherWand();
const canvas = document.querySelector<HTMLCanvasElement>('#wand-canvas')!;
const status = document.getElementById('wand-status')!;
const names = document.getElementById('wand-names')!;
let scene: FeatherWandScene3D | undefined;
let timer = 0;
let frame = 0;
let closing = false;
let initial: Session | undefined;
let applied: Appearance | undefined;

function resize(): void {
  const { innerWidth: width, innerHeight: height } = window;
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(4_000_000 / (width * height)));
  // World coordinates are desktop CSS pixels; screen size no longer zooms the cats.
  game.resize(width, height);
  scene?.resize(width, height, ratio, game);
}

function setAppearance(settings: Appearance, spawn?: { x: number; y: number }): void {
  scene?.setHachiwareOutfit(effectiveHachiwareOutfit(settings).id, settings.hideHachiwareHeldProps);
  const previous = applied;
  applied = settings;
  if (previous?.catBreed === settings.catBreed && previous.scale === settings.scale &&
    previous.keyboardLayout === settings.keyboardLayout) return;
  game.setAppearance(settings.catBreed, settings.scale, spawn);
  const height = scene?.referenceHeadHeight(game) ?? 0;
  const measured = initial && initial.headHeight && initial.catBreed === settings.catBreed &&
    initial.keyboardLayout === settings.keyboardLayout ? initial.headHeight * settings.scale / initial.scale : null;
  const isFullKeyboard = settings.keyboardLayout === '108';
  const windowHeight = isFullKeyboard ? 456 : 440;
  const headFraction = settings.catBreed === HACHIWARE.id ? .38 :
    settings.catBreed === TUDOU.id ? .32 : settings.catBreed === ORANGE_WHITE_LONGHAIR.id ? .24 : .25;
  const targetHeight = measured ?? Math.max(100, windowHeight * settings.scale) * headFraction * (isFullKeyboard ? .84 : 1);
  if (height > 0) game.setAppearance(settings.catBreed, game.size * targetHeight / height);
  const name = game.cats.length === 2 ? '土豆和发财'
    : [TUDOU, ORANGE_WHITE_LONGHAIR, HACHIWARE].find((cat) => cat.id === game.cats[0].id)?.name ?? TUDOU.name;
  names.textContent = `${name} · Esc 退出`;
}

async function stop(): Promise<void> {
  if (closing) return;
  closing = true;
  try {
    await invoke('stop_feather_wand');
  } catch (error) {
    closing = false;
    console.error(error);
  }
}

async function pollPointer(): Promise<void> {
  try {
    const cursor = await invoke<Cursor | null>('feather_wand_cursor');
    if (cursor) game.movePointer(cursor.x, cursor.y, cursor.inside);
    else game.movePointer(0, 0, false);
  } catch (error) {
    if (!closing) console.error(error);
    return;
  }
  if (!closing) timer = window.setTimeout(pollPointer, 1000 / 40);
}

async function start(): Promise<void> {
  // Listen before attaching, so the first Escape works even as the window opens.
  await listen<{ kind: string; vk: number; repeat?: boolean }>('kuro-input', ({ payload }) => {
    if (payload.kind === 'keyDown' && payload.vk === 0x1B && !payload.repeat) void stop();
  });
  await listen<boolean>('kuro-privacy', ({ payload }) => { if (payload) void stop(); });
  await listen<Appearance>('kuro-settings', ({ payload }) => {
    if (initial) setAppearance(payload);
  });
  const rendering = new FeatherWandScene3D(canvas);
  scene = rendering;
  canvas.addEventListener('webglcontextlost', () => { void stop(); });
  let session: Session | null = null;
  for (let attempt = 0; !session && !closing && attempt < 100; attempt += 1) {
    session = await invoke<Session | null>('attach_feather_wand');
    if (!session) await new Promise((resolve) => window.setTimeout(resolve, 20));
  }
  if (closing) return;
  if (!session) throw new Error('逗猫棒窗口未就绪');
  initial = session;
  resize();
  setAppearance(session, { x: session.spawnX, y: session.spawnY });
  const syncOutfit = () => {
    if (applied) rendering.setHachiwareOutfit(effectiveHachiwareOutfit(applied).id, applied.hideHachiwareHeldProps);
  };
  void connectDesktopOutfits(syncOutfit);
  watchHachiwareHoliday(syncOutfit);
  status.hidden = false;
  rendering.draw(game);
  window.addEventListener('resize', resize);
  void pollPointer();
  let last = performance.now();
  const animate = (now: number) => {
    let elapsed = Math.min((now - last) / 1000, .064);
    last = now;
    while (elapsed > 0) {
      const dt = Math.min(elapsed, 1 / 120);
      game.step(dt);
      elapsed -= dt;
    }
    rendering.draw(game);
    frame = requestAnimationFrame(animate);
  };
  frame = requestAnimationFrame(animate);
}

window.addEventListener('pagehide', () => {
  closing = true;
  cancelAnimationFrame(frame);
  clearTimeout(timer);
  scene?.dispose();
});
window.addEventListener('keydown', (event) => { if (event.key === 'Escape') void stop(); });
void start().catch((error) => { console.error(error); void stop(); });
