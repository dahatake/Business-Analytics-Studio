import { describe, expect, it } from 'vitest';
import { entitiesOf, getEntity, loadPack } from '../src/data/pack.ts';
import { samplePack } from '../src/data/sample.ts';
import { allowedEdges, analyzeEntity, equivalentEntities, isNewsDerived, newsExclusion, relationRows } from '../src/data/relationAnalysis.ts';
import { composePack, splitPack } from '../src/data/packLayers.ts';
import { groupSourceIds, workIqCitations } from '../src/data/workIqSources.ts';
import type { Entity } from '../src/data/schema.ts';

const l = (s: string) => ({ ja: s, en: s });
const common = { world: 'digital', type: 'data', classification: 'shareable', author: 'ai', description: l('About') } as const;
const news = (n: number): Entity => ({
  ...common, kind: 'source', id: `source-news-${n}`, name: l(`Headline ${n}`), sourceIds: [], publisher: l('Paper'),
  url: `https://news.example.com/${n}`, publishedDate: '2026-11-01', accessedDate: '2026-11-10', origin: 'web',
});
const web: Entity = { ...common, kind: 'source', id: 'source-web-1', name: l('Official site'), sourceIds: [], publisher: l('example.com'), url: 'https://example.com/', origin: 'web' };
const m365: Entity = { ...common, classification: 'internal', kind: 'source', id: 'source-workiq-1', name: l('Teams'), sourceIds: [], publisher: l('M365'), origin: 'm365' };

const pack = loadPack({
  ...samplePack,
  entities: [
    ...samplePack.entities.map((e) => (e.id === 'issue-quality' ? { ...e, sourceIds: [...e.sourceIds, 'source-news-1'] } : e)),
    news(1), news(2), news(3), web, m365,
    { ...common, world: 'real', type: 'event', kind: 'issue', id: 'issue-outage', name: l('Outage'), impact: 3, feasibility: 3, causeIds: [], kpiIds: [], sourceIds: ['source-news-2', 'source-news-3'] },
    { ...common, world: 'real', type: 'event', kind: 'cause', id: 'cause-orphan', name: l('Orphan cause'), sourceIds: ['source-web-1', 'source-workiq-1'] },
  ],
});
const allow = (e: Entity) => !isNewsDerived(e, pack.byId);

describe('relations screen leaves the news feed out', () => {
  it('drops headlines and items supported only by headlines, keeps mixed and other sources', () => {
    const ids = pack.pack.entities.filter(allow).map((e) => e.id);
    expect(pack.issues).toEqual([]);
    for (const id of ['source-news-1', 'source-news-2', 'source-news-3', 'issue-outage']) expect(ids).not.toContain(id);
    for (const id of ['issue-quality', 'source-web-1', 'source-workiq-1', 'cause-orphan']) expect(ids).toContain(id);
    expect(newsExclusion(() => true, pack)).toEqual({ headlines: 3, derived: 1 });
    expect(entitiesOf('source', pack).some((e) => e.id.startsWith('source-news-'))).toBe(false);
    expect(getEntity('source-news-1', pack)).toBeUndefined();
    expect(entitiesOf('issue', pack).some((e) => e.id === 'issue-outage')).toBe(false);
    expect(getEntity('issue-quality', pack)?.sourceIds).toContain('source-news-1');
    expect(getEntity('issue-quality', pack)?.id).toBe('issue-quality');
    for (const edge of allowedEdges(allow, pack)) {
      expect(edge.source.startsWith('source-news-') || edge.target.startsWith('source-news-')).toBe(false);
      expect([edge.source, edge.target]).not.toContain('issue-outage');
    }
    expect(analyzeEntity('issue-outage', allow, pack)).toBeNull();
  });

  describe('relationship rows and Work IQ sources', () => {
    const first: Entity = {
      ...m365, id: 'source-workiq-a2-topic-6', name: l('Work IQ answer: a2-topic-6'),
    };
    const second: Entity = {
      ...m365, id: 'source-workiq-locations', name: l('Work IQ answer: locations'),
      citations: [{ title: 'Office plan', url: 'https://contoso.sharepoint.com/office' }],
    };
    const publicWorkIq: Entity = { ...m365, id: 'source-workiq-public', classification: 'shareable' };
    const hub: Entity = {
      ...common, world: 'real', type: 'site', kind: 'site', role: 'office', id: 'site-hub-one',
      name: l('Innovation Hub Tokyo'), sourceIds: [first.id, first.id, web.id, publicWorkIq.id],
    };
    const copy: Entity = { ...hub, id: 'site-hub-two', sourceIds: [second.id] };
    const different: Entity = { ...hub, id: 'site-hub-hq', role: 'hq', sourceIds: [first.id] };
    const data = loadPack({
      ...samplePack,
      entities: [...samplePack.entities, first, second, publicWorkIq, web, hub, copy, different],
      extensions: {
        ...samplePack.extensions,
        generation: {
          retrieved: [
            { kind: 'workiq', sourceId: first.id, citations: [
              { title: 'Planning mail', url: 'https://outlook.office.com/mail/one' },
              { title: 'Office plan', url: 'https://contoso.sharepoint.com/office' },
              { title: 'Unsafe', url: 'javascript:alert(1)' },
              { title: 'Credentials', url: 'https://user:password@example.com/' },
              { title: 'Not HTTPS', url: 'http://example.com/' },
              { title: '  ', url: 'https://example.com/' },
            ] },
            { kind: 'workiq', sourceId: second.id, citations: [{ title: 'Stale report', url: 'https://example.com/stale' }] },
            { kind: 'web', sourceId: first.id, citations: [{ title: 'Not Work IQ', url: 'https://example.com/other' }] },
          ],
        },
      },
    });

    it('merges identical records and repeated Work IQ relations without merging namesakes with different data', () => {
      const rows = relationRows(() => true, data);
      const hubRows = rows.filter((row) => row.source === hub.id);
      expect(hubRows).toHaveLength(3);
      expect(hubRows.find((row) => row.target === first.id)).toMatchObject({ type: 'citedFrom', targetIds: [first.id, second.id] });
      expect(hubRows.find((row) => row.target === web.id)?.targetIds).toEqual([web.id]);
      expect(hubRows.find((row) => row.target === publicWorkIq.id)?.targetIds).toEqual([publicWorkIq.id]);
      expect(rows.filter((row) => row.source === different.id && row.type === 'citedFrom')).toHaveLength(1);
      expect(equivalentEntities(hub, data).map((entity) => entity.id)).toEqual([hub.id, copy.id]);
      expect(data.byId.get(copy.id)?.sourceIds).toEqual([second.id]);
    });

    it('combines differently described sites at the same named coordinates but not ambiguous sites', () => {
      const location: Entity = { ...hub, id: 'site-location-a', lat: 35.68, lon: 139.76, sourceIds: [first.id] };
      const same: Entity = { ...location, id: 'site-location-b', description: l('Another description'), sourceIds: [second.id] };
      const elsewhere: Entity = { ...same, id: 'site-elsewhere', lat: 36.0, sourceIds: [first.id] };
      const otherRole: Entity = { ...same, id: 'site-other-role', role: 'hq', sourceIds: [first.id] };
      const unknownA: Entity = { ...location, id: 'site-unknown-a', lat: undefined, lon: undefined, sourceIds: [first.id] };
      const unknownB: Entity = { ...same, id: 'site-unknown-b', lat: undefined, lon: undefined, sourceIds: [second.id] };
      const locations = loadPack({
        ...samplePack, entities: [...samplePack.entities, first, second, location, same, elsewhere, otherRole, unknownA, unknownB],
      });
      const rows = relationRows(() => true, locations).filter((row) =>
        [location.id, same.id, elsewhere.id, otherRole.id, unknownA.id, unknownB.id].includes(row.source));
      expect(rows).toHaveLength(5);
      expect(rows.find((row) => row.source === location.id)).toMatchObject({ targetIds: [first.id, second.id] });
      expect(equivalentEntities(location, locations).map((entity) => entity.id)).toEqual([location.id, same.id]);
      expect(equivalentEntities(unknownA, locations).map((entity) => entity.id)).toEqual([unknownA.id]);
    });

    it('keeps internal sources out of external relations and groups only sources of the same classification', () => {
      const rows = relationRows((entity) => entity.classification !== 'internal', data);
      expect(rows.some((row) => row.targetIds.includes(first.id) || row.targetIds.includes(second.id))).toBe(false);
      expect(rows.some((row) => row.targetIds.includes(publicWorkIq.id))).toBe(true);
      expect(groupSourceIds([first.id, second.id, first.id, publicWorkIq.id, web.id], data)).toEqual([
        { id: first.id, ids: [first.id, second.id] },
        { id: publicWorkIq.id, ids: [publicWorkIq.id] },
        { id: web.id, ids: [web.id] },
      ]);
    });

    it('recovers legacy citations, deduplicates URLs, rejects unsafe links and prefers citations on the source', () => {
      expect(workIqCitations([first.id, second.id, web.id, 'missing'], data)).toEqual({
        citations: [
          { title: 'Planning mail', url: 'https://outlook.office.com/mail/one' },
          { title: 'Office plan', url: 'https://contoso.sharepoint.com/office' },
        ],
        invalid: 4,
        unverified: 0,
      });
      expect(workIqCitations([second.id], data).citations).not.toContainEqual({ title: 'Stale report', url: 'https://example.com/stale' });
      expect(workIqCitations([publicWorkIq.id], data)).toEqual({ citations: [], invalid: 0, unverified: 0 });
    });

    it('does not add an unrelated Work IQ answer when source metadata is otherwise identical', () => {
      const answerA: Entity = { ...m365, id: 'source-workiq-identical-a' };
      const answerB: Entity = { ...m365, id: 'source-workiq-identical-b' };
      const siteA: Entity = { ...hub, id: 'site-evidence-a', name: l('Site A'), sourceIds: [answerA.id] };
      const siteB: Entity = { ...hub, id: 'site-evidence-b', name: l('Site B'), sourceIds: [answerB.id] };
      const distinct = loadPack({
        ...samplePack,
        entities: [...samplePack.entities, answerA, answerB, siteA, siteB],
        extensions: { generation: { retrieved: [
          { kind: 'workiq', sourceId: answerA.id, citations: [{ title: 'A', url: 'https://example.com/a' }] },
          { kind: 'workiq', sourceId: answerB.id, citations: [{ title: 'B', url: 'https://example.com/b' }] },
        ] } },
      });
      const row = relationRows(() => true, distinct).find((item) => item.source === siteB.id && item.type === 'citedFrom')!;
      expect(row.target).toBe(answerB.id);
      expect(workIqCitations([row.target, ...row.targetIds], distinct).citations).toEqual([
        { title: 'B', url: 'https://example.com/b' },
      ]);
    });

    it('keeps a new source’s citations in the shared company layer without its generation report', () => {
      const raw = { ...samplePack, entities: [second, copy], flows: [], extensions: {} };
      const { company, project } = splitPack(raw);
      const recomposed = loadPack(composePack(company, project));
      expect(workIqCitations([second.id], recomposed).citations).toEqual([
        { title: 'Office plan', url: 'https://contoso.sharepoint.com/office' },
      ]);
    });
  });

  it('analyses relations, evidence and gaps from non-news data only', () => {
    const quality = analyzeEntity('issue-quality', allow, pack)!;
    expect(quality.evidence.map((e) => e.id)).toEqual(['src-annual-report']);
    expect(quality.groups.find((g) => g.type === 'causedBy')?.ids).toEqual(['cause-manual-inspection']);
    expect(quality.groups.find((g) => g.type === 'resolves' && g.direction === 'in')?.ids.length).toBeGreaterThan(0);
    expect(quality.gaps).toEqual([]);

    const orphan = analyzeEntity('cause-orphan', allow, pack)!;
    expect(orphan.evidence.map((e) => e.kind).sort()).toEqual(['m365', 'public']);
    expect(orphan.gaps).toEqual(['orphanCause']);
    expect(orphan.rank).toBeGreaterThan(1);
  });
});
