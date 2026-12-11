import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { setInstalledOutfits, type OfficialOutfit } from './hachiwareOutfits';

export const officialOutfitActions = {
  catalog: () => invoke<OfficialOutfit[]>('get_official_outfits'),
  install: (id: string) => invoke('install_official_outfit', { id }),
};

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

export async function readOutfitModel(outfit: OfficialOutfit): Promise<ArrayBuffer> {
  if (isTauri()) {
    return invoke<ArrayBuffer>('get_outfit_model', { id: outfit.id, digest: outfit.sha256 });
  }
  const response = await fetch(`/obs/outfits/${encodeURIComponent(outfit.id)}/${outfit.sha256}.glb`);
  if (!response.ok) throw new Error('官方装扮资源当前不可用');
  return response.arrayBuffer();
}
