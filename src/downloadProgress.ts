export interface ByteProgress {
  downloadedBytes?: number | null;
  totalBytes?: number | null;
}

export function clampPercent(downloaded: number, total?: number | null): number | null {
  if (!Number.isFinite(downloaded) || downloaded < 0) return null;
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0) return null;
  return Math.min(100, Math.round((downloaded / total) * 1000) / 10);
}

export function formatByteSize(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KiB`;
  return `${(safe / (1024 * 1024)).toFixed(2)} MiB`;
}

export function formatByteProgress(downloaded: number, total?: number | null): string {
  const percent = clampPercent(downloaded, total);
  if (percent !== null && typeof total === 'number') {
    return `${percent}% · ${formatByteSize(downloaded)} / ${formatByteSize(total)}`;
  }
  return formatByteSize(downloaded);
}

export function setProgressBar(bar: HTMLElement, percent: number | null): void {
  bar.hidden = false;
  bar.classList.toggle('indeterminate', percent === null);
  if (percent === null) {
    bar.removeAttribute('aria-valuenow');
  } else {
    bar.setAttribute('aria-valuenow', String(percent));
  }
  const fill = bar.querySelector<HTMLElement>('.download-progress-fill');
  if (fill) fill.style.width = percent === null ? '' : `${percent}%`;
}
