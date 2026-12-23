import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import classicOutfitIcon from './assets/hachiware/classic.png';
import { setInstalledOutfits, type OfficialOutfit, type OutfitMenuActions, type MarketCatalog, type OutfitTransferProgress, type OutfitSpeechAsset } from './hachiwareOutfits';

const OFFICIAL_OUTFIT_ASSETS = 'https://kyle-z.com/chiikawa-hachiware/outfits';
const thumbnailUrls = new Map<string, Promise<string>>();

export const officialOutfitActions: OutfitMenuActions = {
  classicThumbnail: classicOutfitIcon,
  catalog: (refresh) => invoke<MarketCatalog>('get_outfit_market', { refresh }),
  transfer: (targets) => invoke<{ failed: { id: string; error: string }[]; localSpeech: Record<string, OutfitSpeechAsset> }>(
    'transfer_market_outfits', {
      targets: targets.map(({ id, version, sha256 }) => ({ id, version, sha256 })),
    }),
  transferSpeech: (targets) => invoke<{ failed: { id: string; error: string }[]; localSpeech: Record<string, OutfitSpeechAsset> }>(
    'transfer_outfit_speech', { ids: targets.map(({ id }) => id) }),
  onTransferProgress(listener) {
    if (!isTauri()) return;
    void listen<OutfitTransferProgress>('kuro-outfit-transfer-progress', (event) => listener(event.payload))
      .then((unlisten) => {
        window.addEventListener('pagehide', () => unlisten(), { once: true });
      })
      .catch((error) => console.warn('无法订阅装扮下载进度', error));
  },
  openGallery: (outfitId, submit) => invoke('open_official_outfit_gallery', { outfitId: outfitId ?? null, submit: submit ?? false }),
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
  webSpeechCache.clear();
  webSpeechCatalog = null;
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
    const unlistenSpeech = await listen('kuro-outfit-speech', () => {
      void sync().catch(console.warn);
    });
    window.addEventListener('pagehide', () => { unlisten(); unlistenSpeech(); }, { once: true });
    await sync();
  } catch (error) {
    console.warn('无法读取已安装的装扮', error);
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
      if (!response.ok) throw new Error('装扮资源当前不可用');
      return response.arrayBuffer();
    })();
    pending.catch(() => webModelCache.delete(key));
    if (webModelCache.size >= 16) webModelCache.delete(webModelCache.keys().next().value!);
    webModelCache.set(key, pending);
  }
  return pending;
}

window.addEventListener('pagehide', () => { webModelCache.clear(); }, { once: true });

const webSpeechCache = new Map<string, Promise<string>>();
let webSpeechCatalog: { at: number; promise: Promise<Record<string, { version: number; sha256: string; bytes: number }>> } | null = null;

function readWebSpeechCatalog(): Promise<Record<string, { version: number; sha256: string; bytes: number }>> {
  if (!webSpeechCatalog || Date.now() - webSpeechCatalog.at > 60_000) {
    const promise = fetch(`${OFFICIAL_OUTFIT_ASSETS}/speech/index.json`).then(async (response) => {
      if (!response.ok) throw new Error('装扮台词目录不可用');
      const data = await response.json() as { schemaVersion?: number; packs?: Record<string, { version: number; sha256: string; bytes: number }> };
      if (data?.schemaVersion !== 1 || !data.packs || typeof data.packs !== 'object') throw new Error('装扮台词目录格式无效');
      return data.packs;
    });
    webSpeechCatalog = { at: Date.now(), promise };
    promise.catch(() => { if (webSpeechCatalog?.promise === promise) webSpeechCatalog = null; });
  }
  return webSpeechCatalog.promise;
}

/** 读取当前装扮的专属台词 JSON 文本；无台词包或校验失败时 reject，由调用方回退内置台词。 */
export async function readOutfitSpeech(outfitId: string): Promise<string> {
  if (isTauri()) {
    const bytes = await invoke<ArrayBuffer>('get_outfit_speech', { id: outfitId });
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }
  let pending = webSpeechCache.get(outfitId);
  if (!pending) {
    pending = (async () => {
      const catalog = await readWebSpeechCatalog();
      const spec = catalog[outfitId];
      if (!spec) throw new Error('该装扮没有专属台词包');
      const response = await fetch(`${OFFICIAL_OUTFIT_ASSETS}/speech/${encodeURIComponent(outfitId)}-${spec.version}.json`);
      if (!response.ok) throw new Error('装扮台词包不可用');
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength !== spec.bytes || bytes.byteLength > 64 * 1024) throw new Error('台词包大小校验失败');
      const hash = await crypto.subtle.digest('SHA-256', bytes);
      const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
      if (hex !== spec.sha256) throw new Error('台词包 SHA-256 校验失败');
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    })();
    pending.catch(() => webSpeechCache.delete(outfitId));
    if (webSpeechCache.size >= 16) webSpeechCache.delete(webSpeechCache.keys().next().value!);
    webSpeechCache.set(outfitId, pending);
  }
  return pending;
}
