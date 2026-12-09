import { invoke } from '@tauri-apps/api/core';
import './screenshotPicker.css';

type Point = { x: number; y: number };
type Area = Point & { width: number; height: number };
type Drag = { pointer: number; start: Point; original: Area | null };

const frame = document.querySelector<HTMLImageElement>('#frozen-frame')!;
const picker = document.querySelector<HTMLElement>('#picker')!;
const selection = document.querySelector<HTMLElement>('#selection')!;
const hint = document.querySelector<HTMLElement>('#picker-hint')!;
const confirm = document.querySelector<HTMLButtonElement>('#confirm-selection')!;
const cancel = document.querySelector<HTMLButtonElement>('#cancel-selection')!;
const shades = [...document.querySelectorAll<HTMLElement>('.shade')];
let area: Area | null = null;
let drag: Drag | null = null;
let redraw = 0;
let busy = false;
let viewport = { width: picker.clientWidth, height: picker.clientHeight };

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

function point(event: PointerEvent): Point {
  return { x: clamp(event.clientX, 0, viewport.width), y: clamp(event.clientY, 0, viewport.height) };
}

function paint(): void {
  redraw = 0;
  const { width, height } = viewport;
  const box = area ?? { x: 0, y: 0, width: 0, height: 0 };
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const masks = [
    [0, 0, width, box.y],
    [0, box.y, box.x, box.height],
    [right, box.y, width - right, box.height],
    [0, bottom, width, height - bottom],
  ];
  for (const [index, [x, y, w, h]] of masks.entries()) {
    shades[index].style.transform = `translate(${x}px, ${y}px) scale(${w}, ${h})`;
  }
  selection.hidden = !area;
  selection.style.transform = `translate(${box.x}px, ${box.y}px)`;
  selection.style.width = `${box.width}px`;
  selection.style.height = `${box.height}px`;
}

function schedulePaint(): void {
  if (!redraw) redraw = requestAnimationFrame(paint);
}

function updateArea(current: Point): void {
  if (!drag) return;
  const { start, original } = drag;
  if (original) {
    area = {
      ...original,
      x: clamp(original.x + current.x - start.x, 0, viewport.width - original.width),
      y: clamp(original.y + current.y - start.y, 0, viewport.height - original.height),
    };
  } else {
    area = {
      x: Math.min(start.x, current.x),
      y: Math.min(start.y, current.y),
      width: Math.abs(current.x - start.x),
      height: Math.abs(current.y - start.y),
    };
  }
  schedulePaint();
}

function sourcePixels(box: Area): Area {
  const scaleX = frame.naturalWidth / viewport.width;
  const scaleY = frame.naturalHeight / viewport.height;
  const x = Math.floor(box.x * scaleX);
  const y = Math.floor(box.y * scaleY);
  return {
    x, y,
    width: Math.min(frame.naturalWidth, Math.ceil((box.x + box.width) * scaleX)) - x,
    height: Math.min(frame.naturalHeight, Math.ceil((box.y + box.height) * scaleY)) - y,
  };
}

function finishSelection(): void {
  const pixels = area && sourcePixels(area);
  confirm.hidden = !pixels || pixels.width < 2 || pixels.height < 2;
  if (confirm.hidden) area = null;
  hint.textContent = area ? '拖动选区可调整位置，确认后截图' : '拍照中 · 拖动选择区域';
  schedulePaint();
}

function submit(shouldSave: boolean): void {
  if (busy || (shouldSave && (drag || !area || confirm.hidden))) return;
  busy = true;
  void invoke('finish_screenshot_selection', { area: shouldSave && area ? sourcePixels(area) : null })
    .catch(() => {
      busy = false;
      hint.textContent = '无法提交截图，请重试或按 Esc 取消';
    });
}

picker.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !event.isPrimary || busy || drag) return;
  const start = point(event);
  drag = { pointer: event.pointerId, start, original: event.target === selection ? area : null };
  picker.setPointerCapture(event.pointerId);
  confirm.hidden = true;
  updateArea(start);
});
picker.addEventListener('pointermove', (event) => {
  if (drag?.pointer === event.pointerId) updateArea(point(event));
});
picker.addEventListener('pointerup', (event) => {
  if (drag?.pointer !== event.pointerId) return;
  updateArea(point(event));
  drag = null;
  finishSelection();
});
picker.addEventListener('lostpointercapture', (event) => {
  if (drag?.pointer !== event.pointerId) return;
  area = drag.original;
  drag = null;
  finishSelection();
});
window.addEventListener('blur', () => {
  // On macOS a selection on a new display replaces the previous display's selection.
  if (busy) return;
  drag = null;
  area = null;
  finishSelection();
});
window.addEventListener('resize', () => {
  viewport = { width: picker.clientWidth, height: picker.clientHeight };
  drag = null;
  area = null;
  finishSelection();
});
window.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  submit(false);
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' || event.key === 'Enter') {
    event.preventDefault();
    if (!event.repeat) submit(event.key === 'Enter');
  }
});
cancel.addEventListener('click', () => submit(false));
confirm.addEventListener('click', () => submit(true));

async function loadFrame(): Promise<void> {
  try {
    const data = await invoke<ArrayBuffer | number[]>('screenshot_frame');
    const pixels = data instanceof ArrayBuffer ? data : new Uint8Array(data);
    frame.src = URL.createObjectURL(new Blob([pixels]));
    await frame.decode();
    paint();
    await invoke('screenshot_picker_ready', { loaded: true });
  } catch {
    await invoke('screenshot_picker_ready', { loaded: false });
  }
}
window.addEventListener('pagehide', () => URL.revokeObjectURL(frame.src));
void loadFrame();
