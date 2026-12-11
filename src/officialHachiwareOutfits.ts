import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import classicOutfitIcon from './assets/hachiware/classic.png';
import { setInstalledOutfits, type OfficialOutfit } from './hachiwareOutfits';

const OFFICIAL_OUTFIT_ASSETS = 'https://kyle-z.com/chiikawa-hachiware/outfits';
const thumbnailUrls = new Map<string, Promise<string>>();

export const officialOutfitActions = {
  classicThumbnail: classicOutfitIcon,
  catalog: () => invoke<OfficialOutfit[]>('get_official_outfits'),
  install: async (id: string) => {
    const outfits = await invoke<OfficialOutfit[]>('install_official_outfit', { id });
    if (Array.isArray(outfits)) setInstalledOutfits(outfits);
    return outfits;
  },
  updateAll: async (ids?: string[]) => {
    const outfits = await invoke<OfficialOutfit[]>('update_official_outfits', { ids: ids ?? null });
    if (Array.isArray(outfits)) setInstalledOutfits(outfits);
    return outfits;
  },
  downloadAll: async () => {
    const outfits = await invoke<OfficialOutfit[]>('download_all_official_outfits');
    if (Array.isArray(outfits)) setInstalledOutfits(outfits);
    return outfits;
  },
  openGallery: (outfitId?: string) => invoke('open_official_outfit_gallery', { outfitId: outfitId ?? null }),
  thumbnail(outfit: OfficialOutfit, local: boolean): Promise<string> {
    if (!isTauri() || !local) {
      return Promise.resolve(`${OFFICIAL_OUTFIT_ASSETS}/${outfit.id}-${outfit.version}.png`);
    }
    const key = `${outfit.id}:${outfit.sha256}`;
    let pending = thumbnailUrls.get(key);
    if (!pending) {
      pending = invoke<ArrayBuffer>('get_outfit_thumbnail', { id: outfit.id }).then((bytes) =>
        URL.createObjectURL(new Blob([bytes], { type: 'image/png' })));
      pending.catch(() => thumbnailUrls.delete(key));
      thumbnailUrls.set(key, pending);
    }
    return pending;
  },
};

window.addEventListener('pagehide', () => {
  for (const pending of thumbnailUrls.values()) {
    void pending.then((url) => URL.revokeObjectURL(url)).catch(() => {});
  }
  thumbnailUrls.clear();
}, { once: true });

export async function connectDesktopOutfits(onChange: () => void): Promise<void> {
  let request = 0;
  const sync = async () => {
    const sequence = ++request;
    const outfits = await invoke<OfficialOutfit[]>('get_installed_outfits');
    if (sequence === request && Array.isArray(outfits)) {
      setInstalledOutfits(outfits);
      onChange();
    }
  };
  try {
    const unlisten = await listen('kuro-outfits', () => {
      void sync().catch(console.warn);
    });
    window.addEventListener('pagehide', () => { unlisten(); }, { once: true });
    await sync();
  } catch (error) {
    console.warn('无法读取已安装的官方装扮', error);
  }
}

const webModelCache = new Map<string, Promise<ArrayBuffer>>();

export async function readOutfitModel(outfit: OfficialOutfit): Promise<ArrayBuffer> {
  if (isTauri()) {
    return invoke<ArrayBuffer>('get_outfit_model', { id: outfit.id, digest: outfit.sha256 });
  }
  const key = `${outfit.id}:${outfit.sha256}`;
  let pending = webModelCache.get(key);
  if (!pending) {
    pending = (async () => {
      const obsPath = `/obs/outfits/${encodeURIComponent(outfit.id)}/${outfit.sha256}.glb`;
      let response = location.pathname.startsWith('/obs') ? await fetch(obsPath).catch(() => null) : null;
      if (!response?.ok) {
        response = await fetch(new URL(`outfits/${encodeURIComponent(outfit.id)}-${outfit.version}.glb`, document.baseURI));
      }
      if (!response.ok) throw new Error('官方装扮资源当前不可用');
      return response.arrayBuffer();
    })();
    pending.catch(() => webModelCache.delete(key));
    if (webModelCache.size >= 16) webModelCache.delete(webModelCache.keys().next().value!);
    webModelCache.set(key, pending);
  }
  return pending;
}

window.addEventListener('pagehide', () => { webModelCache.clear(); }, { once: true });
