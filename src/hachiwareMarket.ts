import type { OfficialOutfit } from './hachiwareOutfits';

export const MARKET_BATCH_SIZE = 24;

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
    && (!query || [outfit.name, outfit.author].some((value) => value?.toLowerCase().includes(query))),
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
