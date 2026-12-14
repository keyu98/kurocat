import type { OfficialOutfit } from './hachiwareOutfits';

export const OUTFIT_PAGE_SIZE = 24;
export const LOCAL_OUTFIT_PAGE_SIZE = 8;
const ORIGINAL_AUTHOR = '桌宠原作者';

export function marketAttribution(outfit: OfficialOutfit): string[] {
  return outfit.source === 'community'
    ? ['社区', ...(outfit.author ? [outfit.author] : [])]
    : [ORIGINAL_AUTHOR];
}

export function outfitPage<T>(outfits: readonly T[], requested: number, pageSize = OUTFIT_PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(outfits.length / pageSize));
  const page = Math.min(pages, Math.max(1, requested));
  const offset = (page - 1) * pageSize;
  return {
    page,
    pages,
    outfits: outfits.slice(offset, offset + pageSize),
    label: outfits.length ? `${page} / ${pages} 页 · ${outfits.length} 套` : '没有匹配的装扮',
  };
}

export function localOutfits<T extends { id: string; name: string; author?: string; source?: 'official' | 'community' }>(
  outfits: readonly T[],
  search: string,
): T[] {
  const query = search.trim().toLowerCase();
  if (!query) return [...outfits];
  return outfits.filter((outfit) =>
    [outfit.name, outfit.id, outfit.source === 'community' ? outfit.author : undefined]
      .some((value) => value?.toLowerCase().includes(query)));
}

export function marketOutfits(
  outfits: readonly OfficialOutfit[],
  search: string,
  source: string,
  tag: string,
  sort: string,
): OfficialOutfit[] {
  const query = search.trim().toLowerCase();
  return outfits.filter((outfit) =>
    (!source || (outfit.source ?? 'official') === source)
    && (!tag || outfit.tags?.includes(tag))
    && (!query || [outfit.name, outfit.source === 'community' ? outfit.author : ORIGINAL_AUTHOR]
      .some((value) => value?.toLowerCase().includes(query))),
  ).sort((a, b) =>
    (sort === 'name' ? 0 : (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''))
    || a.name.localeCompare(b.name, 'zh-CN') || a.id.localeCompare(b.id),
  );
}

export function refreshMarketTags(select: HTMLSelectElement, outfits: readonly OfficialOutfit[]): void {
  const previous = select.value;
  const tags = [...new Set(outfits.flatMap((outfit) => outfit.tags ?? []))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  select.replaceChildren(new Option('全部主题', ''), ...tags.map((tag) => new Option(tag, tag)));
  if (tags.includes(previous)) select.value = previous;
}
