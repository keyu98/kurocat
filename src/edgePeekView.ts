import { placeCatAtEdge, type HeadBounds, type ScreenEdge } from './screenEdgePeek';
import './edgePeekView.css';

export interface PeekSkin {
  hachiware: boolean;
  pawColor?: string;
  pawOutlineColor?: string | null;
}

export interface EdgePeekDriver {
  render(heads: HeadBounds[], mirrored: boolean, headwear?: HeadBounds, pawColor?: string): void;
  cursorAt(index: number, relX: number, relY: number): [number, number] | undefined;
}

// Desktop and web previews composite the same WebGL frame and the same two grip overlays.
export function createEdgePeekView(
  source: HTMLCanvasElement,
  overlay: HTMLCanvasElement,
  pawLayer: HTMLElement,
  getSkin: (index: number, count: number) => PeekSkin | undefined,
  onBounds?: (bounds: HeadBounds[]) => void,
) {
  const groups = [...pawLayer.querySelectorAll('div')].map((group) => ({
    group, paws: [...group.querySelectorAll('span')],
  }));
  let frames: ReturnType<typeof placeCatAtEdge>[] = [];

  function setEdge(edge: ScreenEdge | null): EdgePeekDriver | null {
    frames = [];
    if (!edge) {
      overlay.hidden = true;
      pawLayer.hidden = true;
      delete source.dataset.edgePeek;
      return null;
    }
    const ctx = overlay.getContext('2d');
    if (!ctx) return null;
    let lastBounds = '';
    let lastSent = -Infinity;
    const render = (heads: HeadBounds[], mirrored: boolean, headwear?: HeadBounds, pawColor?: string) => {
      const { clientWidth: width, clientHeight: height } = source;
      if (!width || !height) return;
      if (overlay.width !== source.width) overlay.width = source.width;
      if (overlay.height !== source.height) overlay.height = source.height;
      ctx.setTransform(overlay.width / width, 0, 0, overlay.height / height, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const orient = ([left, top, right, bottom]: HeadBounds): HeadBounds =>
        mirrored ? [1 - right, top, 1 - left, bottom] : [left, top, right, bottom];
      const outfitCrop = headwear && orient(headwear);
      const current = heads.map((_, index) => getSkin(index, heads.length));
      const next = heads.map((head, index) =>
        placeCatAtEdge(edge, orient(head), width, height, heads.length === 1 ? 0.5 : index === 0 ? 0.30 : 0.70,
          { headwear: outfitCrop, hachiware: current[index]?.hachiware }));
      frames = next;
      for (const [index, { group, paws }] of groups.entries()) {
        const frame = next[index];
        group.hidden = !frame;
        if (!frame) continue;
        ctx.save();
        ctx.transform(...frame.transform);
        ctx.beginPath();
        ctx.moveTo(...frame.crop[0]);
        for (const point of frame.crop.slice(1)) ctx.lineTo(...point);
        ctx.closePath();
        ctx.clip();
        // drawImage reads the canvas buffer before the CSS transform.
        if (mirrored) {
          ctx.translate(width, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(source, 0, 0, width, height);
        ctx.restore();

        const skin = current[index];
        const hachiware = Boolean(skin?.hachiware);
        group.classList.toggle('hachiware-peek', hachiware);
        group.style.setProperty('--peek-paw-width', `${frame.pawWidth * (hachiware ? .82 : 1)}px`);
        group.style.setProperty('--peek-paw-fill', pawColor ?? skin?.pawColor ?? '#f3f0e9');
        group.style.setProperty('--peek-paw-shadow', skin?.pawOutlineColor ?? '#b6a3a3');
        for (const [side, paw] of frame.paws.entries()) {
          const el = paws[side];
          if (!el) continue;
          el.style.left = `${paw.x}px`;
          el.style.top = `${paw.y}px`;
          el.style.transform = `translate(-50%, -100%) rotate(${paw.angle}deg)`;
        }
      }
      source.dataset.edgePeek = edge;
      overlay.hidden = false;
      pawLayer.hidden = false;
      if (!onBounds) return;
      const bounds = next.flatMap((frame) => frame ? [frame.hitBounds] : []);
      const now = performance.now();
      const key = bounds.flat().map((value) => value.toFixed(2)).join(',');
      if (key !== lastBounds && now - lastSent >= 60) {
        lastBounds = key;
        lastSent = now;
        onBounds(bounds);
      }
    };
    return {
      render,
      cursorAt: (index: number, x: number, y: number) => frames[index]?.sourceNdc(x, y),
    };
  }

  function grabPoint(x: number, y: number): [number, number] | undefined {
    const rx = x / overlay.clientWidth;
    const ry = y / overlay.clientHeight;
    const frame = frames.find((frame) => {
      if (!frame) return false;
      const [left, top, right, bottom] = frame.hitBounds;
      return left <= rx && rx <= right && top <= ry && ry <= bottom;
    });
    return frame?.sourcePoint(x, y);
  }

  return { setEdge, grabPoint };
}
