import { invoke } from '@tauri-apps/api/core';
import './screenshotPicker.css';

type Point = { x: number; y: number };
type Area = Point & { width: number; height: number };
type Drag = { pointer: number; start: Point; original: Area | null };

const frame = document.querySelector<HTMLImageElement>('#frozen-frame')!;
const picker = document.querySelector<HTMLCanvasElement>('#picker')!;
const context = picker.getContext('2d')!;
const actions = document.querySelector<HTMLElement>('#picker-actions')!;
const hint = document.querySelector<HTMLElement>('#picker-hint')!;
const confirm = document.querySelector<HTMLButtonElement>('#confirm-selection')!;
const cancel = document.querySelector<HTMLButtonElement>('#cancel-selection')!;
const shade = 'rgba(13, 19, 31, .45)';
const outline = '#9bdeff';
const initialHint = '拍照中 · 拖动选择区域 · Esc 取消';
let area: Area | null = null;
let drag: Drag | null = null;
let redraw = 0;
let busy = false;
let viewport = { width: picker.clientWidth, height: picker.clientHeight };
let painted: Area | null = null;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

function point(event: PointerEvent): Point {
  return { x: clamp(Math.round(event.clientX), 0, viewport.width), y: clamp(Math.round(event.clientY), 0, viewport.height) };
}

function intersection(a: Area, b: Area): Area {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x, y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  };
}

function bands(area: Area, kept: Area): Area[] {
  const inner = intersection(area, kept);
  if (!inner.width || !inner.height) return [area];
  const right = inner.x + inner.width;
  const bottom = inner.y + inner.height;
  return [
    { ...area, height: inner.y - area.y },
    { ...area, y: bottom, height: area.y + area.height - bottom },
    { ...inner, x: area.x, width: inner.x - area.x },
    { ...inner, x: right, width: area.x + area.width - right },
  ].filter((part) => part.width > 0 && part.height > 0);
}

function outlineBands(area: Area): Area[] {
  return bands(area, { x: area.x + 1, y: area.y + 1, width: area.width - 2, height: area.height - 2 });
}

function clearRect(box: Area): void {
  context.clearRect(box.x, box.y, box.width, box.height);
}

function fillRect(box: Area): void {
  context.fillRect(box.x, box.y, box.width, box.height);
}

function resetCanvas(): void {
  viewport = { width: picker.clientWidth, height: picker.clientHeight };
  const scale = window.devicePixelRatio || 1;
  picker.width = Math.max(1, Math.round(viewport.width * scale));
  picker.height = Math.max(1, Math.round(viewport.height * scale));
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.fillStyle = shade;
  context.fillRect(0, 0, viewport.width, viewport.height);
  painted = null;
}

function paint(): void {
  redraw = 0;
  const old = painted;
  const next = area?.width && area.height ? area : null;
  if (old === next) return;

  // Restore the strips leaving the rectangle. Preserve the interior shared by both positions.
  if (old) {
    context.fillStyle = shade;
    for (const box of next ? bands(old, next) : [old]) {
      clearRect(box);
      fillRect(box);
    }
  }
  if (next) {
    (old ? bands(next, old) : [next]).forEach(clearRect);
    if (old) {
      for (const edge of outlineBands(old)) clearRect(intersection(edge, next));
    }
    context.fillStyle = outline;
    outlineBands(next).forEach(fillRect);
  }
  painted = next;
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
  actions.hidden = !pixels || pixels.width < 2 || pixels.height < 2;
  if (actions.hidden) area = null;
  hint.textContent = area ? '可拖动选区调整位置' : initialHint;
  if (area) {
    const gap = 8;
    const width = actions.offsetWidth;
    const height = actions.offsetHeight;
    const below = area.y + area.height + gap;
    actions.style.left = `${clamp(area.x + area.width - width, 0, viewport.width - width)}px`;
    actions.style.top = `${clamp(below + height <= viewport.height ? below : area.y - gap - height, 0, viewport.height - height)}px`;
  }
  schedulePaint();
}

function submit(shouldSave: boolean): void {
  if (busy || (shouldSave && (drag || !area || actions.hidden))) return;
  busy = true;
  void invoke('finish_screenshot_selection', { area: shouldSave && area ? sourcePixels(area) : null })
    .catch(() => {
      busy = false;
      hint.textContent = '无法提交截图，请重试或按 Esc 取消';
    });
}

function isInsideArea({ x, y }: Point): boolean {
  return !!area && x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height;
}

picker.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !event.isPrimary || busy || drag) return;
  const start = point(event);
  drag = { pointer: event.pointerId, start, original: isInsideArea(start) ? area : null };
  picker.setPointerCapture(event.pointerId);
  actions.hidden = true;
  updateArea(start);
});
picker.addEventListener('pointermove', (event) => {
  const current = point(event);
  if (drag?.pointer === event.pointerId) updateArea(current);
  else if (!drag) {
    const cursor = isInsideArea(current) ? 'move' : 'crosshair';
    if (picker.style.cursor !== cursor) picker.style.cursor = cursor;
  }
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
  resetCanvas();
  drag = null;
  area = null;
  finishSelection();
});
window.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  submit(false);
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' || (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement))) {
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
    resetCanvas();
    paint();
    await invoke('screenshot_picker_ready', { loaded: true });
  } catch {
    await invoke('screenshot_picker_ready', { loaded: false });
  }
}
window.addEventListener('pagehide', () => URL.revokeObjectURL(frame.src));
void loadFrame();
