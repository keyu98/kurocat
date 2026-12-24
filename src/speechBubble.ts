import type { SpeechAnchor } from './speechLines';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 台词气泡渲染层：跟随角色头顶的漫画气泡（圆角白底、角色同款描边、
 * 自动换行、淡入淡出）。以 DOM 覆盖层实现，2D/3D 视觉模式与角色
 * 朝向共用同一条渲染路径——调用方每帧提供窗口像素坐标系的头顶锚点，
 * 靠近窗口右边缘时气泡自动翻转到左侧。
 */
export class SpeechBubbleLayer {
  private readonly el: HTMLDivElement;

  constructor(parent: HTMLElement = document.body) {
    this.el = document.createElement('div');
    this.el.className = 'speech-bubble speech-bubble--hidden';
    parent.appendChild(this.el);
  }

  get visible(): boolean {
    return !this.el.classList.contains('speech-bubble--hidden');
  }

  show(text: string): void {
    if (this.el.textContent !== text) this.el.textContent = text;
    this.el.classList.remove('speech-bubble--hidden');
  }

  hide(): void {
    this.el.classList.add('speech-bubble--hidden');
  }

  /** 跟随锚点移动并钳制在窗口可视区域内；anchor 为 null 时保持当前位置。 */
  update(anchor: SpeechAnchor | null): void {
    if (!anchor) return;
    const vw = window.innerWidth || document.documentElement.clientWidth || 420;
    const vh = window.innerHeight || document.documentElement.clientHeight || 440;
    const uiScale = Math.min(1.08, Math.max(0.72, Math.min(vw / 420, vh / 440)));
    this.el.style.setProperty('--speech-scale', uiScale.toFixed(3));

    const width = this.el.offsetWidth;
    const height = this.el.offsetHeight;
    const margin = 6;
    const left = clamp(anchor.x - width / 2, margin, Math.max(margin, vw - width - margin));
    const top = clamp(anchor.y - height - 8 * uiScale, margin, Math.max(margin, vh - height - margin));
    const tailInset = 16 * uiScale;
    const tailX = clamp(anchor.x - left, tailInset, Math.max(tailInset, width - tailInset));

    this.el.style.setProperty('--speech-left', `${left.toFixed(1)}px`);
    this.el.style.setProperty('--speech-top', `${top.toFixed(1)}px`);
    this.el.style.setProperty('--speech-tail-x', `${tailX.toFixed(1)}px`);
    this.el.classList.toggle('speech-bubble--flip', anchor.flip);
  }

  dispose(): void {
    this.el.remove();
  }
}
