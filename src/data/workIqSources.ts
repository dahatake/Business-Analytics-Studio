import { SourceCitation, type Entity, type EntityOf } from './schema.ts';
import type { LoadedPack } from './pack.ts';

export function isWorkIqSource(entity: Entity | undefined): entity is EntityOf<'source'> {
  return entity?.kind === 'source' && entity.origin === 'm365' && entity.id.startsWith('source-workiq-');
}

export interface CitationResult {
  citations: SourceCitation[];
  invalid: number;
}

export interface WorkIqCitationResult extends CitationResult {
  unverified: number;
}

/** Accept only named HTTPS links without credentials; keep their original order and distinct URLs. */
export function readWorkIqCitations(value: unknown): CitationResult {
  if (value === undefined || value === null) return { citations: [], invalid: 0 };
  if (!Array.isArray(value)) return { citations: [], invalid: 1 };
  const citations: SourceCitation[] = [];
  const seen = new Set<string>();
  let invalid = 0;
  for (const candidate of value) {
    const parsed = SourceCitation.safeParse(candidate);
    if (!parsed.success || !parsed.data.title.trim()) {
      invalid++;
      continue;
    }
    let url: URL;
    try {
      url = new URL(parsed.data.url);
    } catch {
      invalid++;
      continue;
    }
    if (url.protocol !== 'https:' || url.username || url.password) {
      invalid++;
      continue;
    }
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    citations.push({ title: parsed.data.title.trim(), url: url.href });
  }
  return { citations, invalid };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const citationKey = (items: SourceCitation[]) => items.map((item) => JSON.stringify([item.url, item.title])).sort().join('\n');

/** Read citations from the source itself, or from the generation report of an older pack. */
export function workIqCitations(ids: readonly string[], data: LoadedPack): WorkIqCitationResult {
  const generation = data.pack.extensions?.generation;
  const retrieved = isRecord(generation) && Array.isArray(generation.retrieved) ? generation.retrieved : [];
  const citations: SourceCitation[] = [];
  const seen = new Set<string>();
  let invalid = 0;
  let unverified = 0;
  for (const id of new Set(ids)) {
    const source = data.byId.get(id);
    if (!isWorkIqSource(source)) continue;
    const reports = retrieved.filter((item) => isRecord(item) && item.kind === 'workiq' && item.sourceId === id);
    const stored = source.citations === undefined ? undefined : readWorkIqCitations(source.citations);
    if (data.provenance.sharedSourceIds.has(id)) {
      if (!stored) {
        unverified++;
        continue;
      }
      if (reports.some((item) => {
        const report = readWorkIqCitations(isRecord(item) ? item.citations : undefined);
        return !isRecord(item) || !Array.isArray(item.citations) || report.invalid > 0
          || citationKey(report.citations) !== citationKey(stored.citations);
      })) {
        unverified++;
        continue;
      }
    }
    invalid += source.invalidCitations ?? 0;
    const records = source.citations !== undefined
      ? [source.citations]
      : reports.map((item) => isRecord(item) ? item.citations : undefined);
    for (const record of records) {
      const read = readWorkIqCitations(record);
      invalid += read.invalid;
      for (const citation of read.citations) {
        if (seen.has(citation.url)) continue;
        seen.add(citation.url);
        citations.push(citation);
      }
    }
  }
  return { citations, invalid, unverified };
}

export interface SourceGroup {
  id: string;
  ids: string[];
}

/** A Work IQ answer may have several section ids, but is one source for this item. */
export function groupSourceIds(ids: readonly string[], data: LoadedPack): SourceGroup[] {
  const groups = new Map<string, SourceGroup>();
  for (const id of ids) {
    const source = data.byId.get(id);
    if (!source || source.kind !== 'source') continue;
    const key = isWorkIqSource(source) ? `workiq:${source.classification}` : `source:${id}`;
    const group = groups.get(key);
    if (!group) groups.set(key, { id, ids: [id] });
    else if (!group.ids.includes(id)) group.ids.push(id);
  }
  return [...groups.values()];
}
