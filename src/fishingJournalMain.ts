import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import * as THREE from 'three';
import thumbnailAtlas from './assets/fishing-thumbnails.json';
import { FISH_KINDS, FISH_SPECIES, type CaughtFish, type FishingJournal, type FishKind } from './fishing';
import { disposeFishingMeshes, FishModel3D } from './fishingFish3d';
import { fishingLights, fishingRenderer } from './fishingRender3d';

type View = 'today' | 'history' | 'guide';
interface FishCounts { caught: number; available: number }

const canvas = document.querySelector<HTMLCanvasElement>('#specimen')!;
const specimen = document.querySelector<HTMLElement>('.specimen')!;
const guideOverview = document.querySelector<HTMLElement>('#guide-overview')!;
const guideDetail = document.querySelector<HTMLElement>('#guide-detail')!;
const guideBack = document.querySelector<HTMLButtonElement>('#guide-back')!;
const guide = document.querySelector<HTMLElement>('#guide-species')!;
const progress = document.querySelector<HTMLElement>('#guide-progress')!;
const catchLedger = document.querySelector<HTMLElement>('#catch-ledger')!;
const list = document.querySelector<HTMLElement>('#fish-list')!;
const totals = document.querySelector<HTMLElement>('#totals')!;
const name = document.querySelector<HTMLElement>('#fish-name')!;
const rarity = document.querySelector<HTMLElement>('#fish-rarity')!;
const note = document.querySelector<HTMLElement>('#fish-note')!;
const caughtCount = document.querySelector<HTMLElement>('#fish-caught')!;
const availableCount = document.querySelector<HTMLElement>('#fish-available')!;
const release = document.querySelector<HTMLButtonElement>('#guide-release')!;
const recall = document.querySelector<HTMLButtonElement>('#recall')!;
const status = document.querySelector<HTMLElement>('#journal-status')!;
const pages = document.querySelector<HTMLElement>('#pages')!;
const prev = document.querySelector<HTMLButtonElement>('#prev')!;
const next = document.querySelector<HTMLButtonElement>('#next')!;
const pageCount = document.querySelector<HTMLElement>('#page-count')!;
const formatDate = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const perPage = 24;
let journal: FishingJournal = { fish: [], history: [] };
let view: View = 'guide';
let guideSpecies: FishKind | undefined;
let guideScroll = 0;
let page = 0;
let saving = false;
let ready = false;
let revision = 0;
let lastDate = '';
let preview: Specimen3D | undefined;

class Specimen3D {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-2, 2, 1, -1, .1, 30);
  private readonly renderer = fishingRenderer(canvas);
  private readonly models = new Map<FishKind, {
    model: FishModel3D; center: THREE.Vector3; width: number; height: number;
  }>();
  private readonly water = new THREE.Group();
  private readonly ripples: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly rocks = [new THREE.Group(), new THREE.Group()];
  private frame = 0;
  private last = 0;

  constructor() {
    this.camera.position.z = 10;
    fishingLights(this.scene);
    this.water.position.set(0, -.41, -.6);
    this.water.rotation.x = -1.13;
    for (let i = 0; i < 3; i += 1) {
      const material = new THREE.MeshBasicMaterial({ color: '#cdeed4', transparent: true, opacity: .2, depthWrite: false });
      const ripple = new THREE.Mesh(new THREE.RingGeometry(.977, 1, 64), material);
      this.water.add(ripple);
      this.ripples.push(ripple);
    }
    const basin = new THREE.Mesh(new THREE.RingGeometry(1.47, 1.49, 64), new THREE.MeshBasicMaterial({ color: '#c9eacb', transparent: true, opacity: .35, depthWrite: false }));
    this.water.add(basin);
    const stone = new THREE.DodecahedronGeometry(1, 0);
    const colors = ['#a4a599', '#d4c7a5'];
    for (const [i, bank] of this.rocks.entries()) {
      for (const [j, color] of colors.entries()) {
        const rock = new THREE.Mesh(stone, new THREE.MeshStandardMaterial({ color, roughness: .95, flatShading: true }));
        const size = (j === 0 ? .35 : .18) * (i === 0 ? 1 : .77);
        rock.scale.set(size * 1.27, size * .65, size);
        rock.position.set(j * (i === 0 ? -.37 : .34), j * -.18 - .10, j * .24 - .15);
        rock.rotation.set(.26, (i + j) * 1.1, (i === 0 ? 1 : -1) * .24);
        bank.add(rock);
      }
      this.scene.add(bank);
    }
    this.scene.add(this.water);
    this.resize();
    this.frame = requestAnimationFrame(this.animate);
  }

  resize = (): void => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    this.camera.left = -width / height;
    this.camera.right = width / height;
    const bank = Math.max(1.45, this.camera.right * .64);
    this.rocks[0].position.set(-bank, -.12, -.5);
    this.rocks[1].position.set(bank, -.29, -.5);
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
    this.renderer.setSize(width, height, false);
  };

  private animate = (now: number): void => {
    if (!guideDetail.hidden && now - this.last > 1000 / 28) {
      this.last = now;
      let current = guideSpecies ? this.models.get(guideSpecies) : undefined;
      if (guideSpecies && !current) {
        const model = new FishModel3D(guideSpecies);
        const bounds = new THREE.Box3().setFromObject(model.root, true);
        const size = bounds.getSize(new THREE.Vector3());
        current = {
          model,
          center: bounds.getCenter(new THREE.Vector3()),
          width: Math.hypot(size.x, size.z) + size.y * .15,
          height: size.y + size.x * .15 + size.z * .11,
        };
        this.models.set(guideSpecies, current);
        this.scene.add(model.root);
      }
      for (const item of this.models.values()) item.model.root.visible = current === item;
      for (const [i, ripple] of this.ripples.entries()) {
        const phase = (now / 3300 + i / 3) % 1;
        ripple.scale.setScalar(.48 + phase * .97);
        ripple.material.opacity = .36 * Math.sin(phase * Math.PI);
      }
      if (current) {
        const { model, center, width, height } = current;
        const scale = Math.min(1.13, this.camera.right * 1.80 / width, 1.48 / height);
        model.root.rotation.set(.11, -.21 + Math.sin(now / 1370) * .55, .08 + Math.sin(now / 1650) * .07);
        model.root.scale.setScalar(scale);
        model.root.position.copy(center).applyEuler(model.root.rotation).multiplyScalar(-scale);
        model.root.position.y += .14 + Math.sin(now / 980) * .063;
        model.pose(now / 137);
      }
      this.renderer.render(this.scene, this.camera);
    }
    this.frame = requestAnimationFrame(this.animate);
  };

  dispose(): void {
    cancelAnimationFrame(this.frame);
    disposeFishingMeshes(this.scene);
    this.renderer.dispose();
  }
}

function dayStart(): number {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return +start;
}

function catchRow(fish: CaughtFish): HTMLElement {
  const row = document.createElement('div');
  const title = document.createElement('span');
  const detail = document.createElement('small');
  row.className = 'fish-row';
  title.textContent = FISH_SPECIES[fish.kind].name;
  detail.textContent = `${formatDate.format(fish.caughtAt)} · ${fish.released ? '已放归' : '在篓里'}`;
  row.append(title, detail);
  return row;
}

const { columns, rows, indices } = thumbnailAtlas;
guide.style.setProperty('--atlas-size', `${columns * 100}% ${rows * 100}%`);
const tiles = new Map(FISH_KINDS.map((kind) => {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'guide-tile';
  button.dataset.kind = kind;
  button.addEventListener('click', () => {
    guideSpecies = kind;
    render();
    guideBack.focus();
  });
  const fish = document.createElement('span');
  fish.className = 'guide-fish';
  fish.setAttribute('aria-hidden', 'true');
  const index = indices[kind];
  const x = (index % columns) / Math.max(1, columns - 1) * 100;
  const y = Math.floor(index / columns) / Math.max(1, rows - 1) * 100;
  fish.style.setProperty('--atlas-position', `${x}% ${y}%`);
  const marker = document.createElement('span');
  marker.className = 'guide-marker';
  button.append(fish, marker);
  item.append(button);
  guide.append(item);
  return [kind, { button, marker }] as const;
}));

function backToGuide(): void {
  const previous = guideSpecies;
  guideSpecies = undefined;
  render();
  if (previous) tiles.get(previous)?.button.focus({ preventScroll: true });
}

function countSpecies(): Map<FishKind, FishCounts> {
  const countsByKind = new Map<FishKind, FishCounts>();
  for (const fish of journal.fish) {
    const counts = countsByKind.get(fish.kind) ?? { caught: 0, available: 0 };
    counts.caught += 1;
    counts.available += Number(!fish.released);
    countsByKind.set(fish.kind, counts);
  }
  return countsByKind;
}

function renderGuide(counts: Map<FishKind, FishCounts>): void {
  const discovery = `已发现 ${counts.size}/${FISH_KINDS.length}`;
  if (progress.textContent !== discovery) progress.textContent = discovery;
  for (const [kind, { button, marker }] of tiles) {
    const species = FISH_SPECIES[kind];
    const found = counts.has(kind);
    button.disabled = !found;
    button.dataset.rarity = found ? species.rarity : '';
    button.title = found ? species.name : '尚未发现';
    button.setAttribute('aria-label', found ? `${species.name}，${species.rarity}` : '尚未发现');
    marker.textContent = found ? species.rarity : '?';
  }
}

function renderDetail(kind: FishKind, counts: FishCounts, opening: boolean): void {
  const species = FISH_SPECIES[kind];
  specimen.dataset.rarity = species.rarity;
  name.textContent = species.name;
  rarity.textContent = species.rarity;
  note.textContent = species.note;
  caughtCount.textContent = String(counts.caught);
  availableCount.textContent = String(counts.available);
  release.disabled = saving || counts.available === 0;
  release.setAttribute('aria-label', `放归一条${species.name}`);
  if (opening) {
    try {
      if (preview) preview.resize();
      else preview = new Specimen3D();
    } catch (error) {
      console.error(error);
      status.textContent = '3D 鱼模型暂时无法显示。';
    }
  }
}

function recentFish(): CaughtFish[] {
  const byId = new Map(journal.fish.map((fish) => [fish.id, fish]));
  const records: CaughtFish[] = [];
  for (const id of journal.history) {
    const fish = byId.get(id);
    if (fish) records.push(fish);
  }
  return records;
}

function render(resetScroll = false): void {
  const oldScroll = list.scrollTop;
  const midnight = dayStart();
  const records = recentFish();
  const today = records.filter((fish) => fish.caughtAt >= midnight);
  const swimming = journal.fish.filter((fish) => fish.released).length;
  recall.disabled = saving || swimming === 0;
  totals.textContent = `今日 ${today.length} 条 · 近 7 天 ${records.length} 条 · 桌面 ${swimming} 条`;
  const wasOverview = !guideOverview.hidden;
  const wasDetail = !guideDetail.hidden;
  const counts = view === 'guide' ? countSpecies() : undefined;
  const selectedCounts = guideSpecies && counts?.get(guideSpecies);
  if (!selectedCounts) guideSpecies = undefined;
  if (wasOverview) guideScroll = guide.scrollTop;
  guideOverview.hidden = !counts || !!selectedCounts;
  guideDetail.hidden = !selectedCounts;
  catchLedger.hidden = !!counts;
  if (counts) {
    if (guideSpecies && selectedCounts) renderDetail(guideSpecies, selectedCounts, !wasDetail);
    else {
      renderGuide(counts);
      if (!wasOverview) guide.scrollTop = guideScroll;
    }
    return;
  }
  const entries = view === 'today' ? today : records;
  const count = Math.max(1, Math.ceil(entries.length / perPage));
  page = Math.min(page, count - 1);
  list.textContent = '';
  const end = entries.length - page * perPage;
  const batch = entries.slice(Math.max(0, end - perPage), end).reverse();
  for (const fish of batch) list.append(catchRow(fish));
  if (entries.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = view === 'today' ? '今天还没钓到鱼。猫正在等浮漂动静。' : '钓到的鱼会出现在这里。';
    list.append(empty);
  }
  list.scrollTop = resetScroll ? 0 : oldScroll;
  pages.hidden = count <= 1;
  pageCount.textContent = `${page + 1} / ${count}`;
  prev.disabled = page <= 0;
  next.disabled = page + 1 >= count;
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-view]')) {
  button.addEventListener('click', () => {
    if (!ready) return;
    if (button.dataset.view === 'guide' && guideSpecies) {
      backToGuide();
      return;
    }
    view = button.dataset.view as View;
    page = 0;
    for (const tab of document.querySelectorAll('[data-view]')) tab.setAttribute('aria-pressed', String(button === tab));
    render(true);
  });
}
prev.addEventListener('click', () => { page -= 1; render(true); });
next.addEventListener('click', () => { page += 1; render(true); });
guideBack.addEventListener('click', backToGuide);
release.addEventListener('click', () => { if (guideSpecies) void releaseFish(guideSpecies); });
async function releaseFish(kind: FishKind): Promise<void> {
  if (saving || view !== 'guide') return;
  saving = true;
  status.textContent = '';
  render();
  try {
    const fish = await invoke<CaughtFish>('release_fishing_fish', { kind });
    const local = journal.fish.find((item) => item.id === fish.id);
    if (local) local.released = true;
    status.textContent = `${FISH_SPECIES[fish.kind].name}游到桌面上了。`;
  } catch (error) {
    status.textContent = String(error);
  } finally {
    saving = false;
    render();
  }
}
recall.addEventListener('click', async () => {
  if (saving || recall.disabled) return;
  saving = true;
  status.textContent = '';
  render();
  try {
    const count = await invoke<number>('recall_fishing_fish');
    for (const fish of journal.fish) fish.released = false;
    status.textContent = `已收回 ${count} 条鱼。`;
  } catch (error) {
    status.textContent = String(error);
  } finally {
    saving = false;
    render();
  }
});
document.querySelector('#stop')!.addEventListener('click', () => { void invoke('stop_fishing').catch(console.error); });
const close = () => { void invoke('close_fishing_journal').catch(console.error); };
document.querySelector('#close')!.addEventListener('click', close);
window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (guideSpecies) backToGuide();
  else close();
});
window.addEventListener('resize', () => preview?.resize());

async function start(): Promise<void> {
  await listen<FishingJournal>('kuro-fishing-journal', ({ payload }) => {
    revision += 1;
    journal = payload;
    if (ready) render();
  });
  const requestedAt = revision;
  const snapshot = await invoke<FishingJournal>('get_fishing_journal');
  if (requestedAt === revision) journal = snapshot;
  lastDate = String(dayStart());
  ready = true;
  render();
}

const dayTimer = window.setInterval(() => {
  const now = String(dayStart());
  if (!ready || now === lastDate) return;
  lastDate = now;
  if (view === 'today') page = 0;
  render();
}, 15_000);
window.addEventListener('pagehide', () => { clearInterval(dayTimer); preview?.dispose(); });
void start().catch((error) => { status.textContent = String(error); });
