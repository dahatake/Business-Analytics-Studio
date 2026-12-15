import { hrefFor } from '../../state/router.ts';

export const WHY_ZOOMS = ['map', 'link', 'detail'] as const;
export type WhyZoom = (typeof WHY_ZOOMS)[number];

/** FR-407: the link that opens the "why?" trail at an item (an entity, KPI, OKR or objective id, or a node key). */
export function whyHref(focus: string, zoom?: WhyZoom): string {
  return hrefFor('/why', { focus, zoom: zoom && zoom !== 'link' ? zoom : undefined });
}
