import { describe, expect, it } from 'vitest';
import { dictionaries, translate, type MessageKey } from '../src/i18n/core.ts';
import { loadPack } from '../src/data/pack.ts';
import { samplePack } from '../src/data/sample.ts';
import { computeAnalysis, demoAnalyses, type AnalysisResult } from '../src/modules/project/analysis.ts';
import { draftPrompt } from '../src/modules/project/deliverableDraft.ts';
import { emptyDeliverables } from '../src/modules/project/deliverables.ts';
import { demoDiscussion } from '../src/modules/project/discussion.ts';
import { parseMarkdown, prepareExport, toMarkdown, type ExportOptions } from '../src/modules/project/exportFormat.ts';
import { demoKpis } from '../src/modules/project/kpiOkr.ts';
import { AnalysisSchema, type Analysis, type ProjectData } from '../src/modules/project/model.ts';
import { BLOG_SOURCES, reflectionCounts, reflectionQuestions, withAnswer } from '../src/modules/project/reflection.ts';

const ja = dictionaries.ja as Record<string, string>;
const en = dictionaries.en as Record<string, string>;
const result = (insight: AnalysisResult['insight']): AnalysisResult => ({ method: 'swot', categories: [], overall: null, insight });

/** Every branch of every method's reading. */
const RESULTS: AnalysisResult[] = [
  ...(['aggressive', 'diversify', 'turnaround', 'defensive'] as const).map((strategy) => result({ kind: 'swot', internal: 1, external: 1, strategy })),
  ...(['rivalry', 'newEntrants', 'substitutes', 'buyerPower', 'supplierPower'] as const).map((strongest) => result({ kind: 'fiveForces', intensity: 3, attractiveness: 3, strongest })),
  result({ kind: 'valueChain', strongest: 'technology', weakest: 'operations' }),
  result({ kind: 'threeC', advantage: 1, customer: 3 }),
  result({ kind: 'threeC', advantage: -1, customer: 3 }),
  ...(['financial', 'customerView', 'process', 'learning'] as const).map((weakest) => result({ kind: 'bsc', weakest, spread: 1 })),
];

describe('questions under an analysis result (FR-405)', () => {
  it('asks each audience its own questions: three for executives, two for improvement staff, two for development and IT', () => {
    for (const r of RESULTS) {
      const qs = reflectionQuestions(r);
      const by = (a: string) => qs.filter((q) => q.audience === a).length;
      expect([by('exec'), by('staff'), by('it')], JSON.stringify(r.insight)).toEqual([3, 2, 2]);
      expect(new Set(qs.map((q) => q.id)).size).toBe(qs.length);
    }
  });

  it('picks the executive question from the reading (strongest force, weakest perspective, SWOT position)', () => {
    expect(reflectionQuestions(RESULTS[3]!).map((q) => q.id)).toContain('swot.defensive');
    const supplier = reflectionQuestions(result({ kind: 'fiveForces', intensity: 4, attractiveness: 2, strongest: 'supplierPower' }));
    expect(supplier[0]).toMatchObject({ id: 'ff.supplierPower', cats: { force: 'supplierPower' } });
    expect(reflectionQuestions(result({ kind: 'bsc', weakest: 'learning', spread: 2 }))[0]!.id).toBe('bsc.learning');
  });

  it('every question is an open question in both languages with why, data to look at and a cited post', () => {
    const ids = new Set(RESULTS.flatMap((r) => reflectionQuestions(r)));
    for (const q of ids) {
      for (const part of ['q', 'why', 'look']) {
        const key = `proj.refl.${part}.${q.id}`;
        expect(ja[key], key).toBeTruthy();
        expect(en[key], key).toBeTruthy();
      }
      expect(ja[`proj.refl.q.${q.id}`]).toMatch(/？$/);
      expect(en[`proj.refl.q.${q.id}`]).toMatch(/\?$/);
      expect(q.sources.length).toBeGreaterThan(0);
      for (const s of q.sources) expect(BLOG_SOURCES[s], s).toBeDefined();
    }
  });

  it('readings state facts and possibilities, never a verdict', () => {
    const insights = Object.entries(ja).filter(([k]) => k.startsWith('proj.insight.') && k !== 'proj.insight.empty');
    expect(insights.length).toBe(9);
    for (const [k, v] of insights) expect(v, k).not.toMatch(/向きます|候補は|べきです/);
  });

  it('counts unanswered questions, including added ones; clearing an answer reopens it', () => {
    const r = RESULTS[0]!;
    const qs = reflectionQuestions(r);
    let refl = withAnswer(undefined, qs[0]!.id, '顧客 3 社に聞いた', '2026-11-09T00:00:00Z');
    refl = { ...refl, custom: [{ id: 'rq-1', audience: 'staff', question: '誰が記録を持っている？', answer: '', at: '2026-11-09T00:00:00Z' }] };
    expect(reflectionCounts({ reflection: refl }, qs)).toEqual({ total: qs.length + 1, open: qs.length });
    expect(reflectionCounts({ reflection: withAnswer(refl, qs[0]!.id, '', 'x') }, qs).open).toBe(qs.length + 1);
  });
});

describe('answers travel with the project (FR-405)', () => {
  const pack = loadPack(samplePack);
  const answered = (): ProjectData => {
    const analysis = demoAnalyses(samplePack);
    const a = analysis.analyses[0]!;
    const q = reflectionQuestions(computeAnalysis(a))[0]!;
    const withRefl: Analysis = {
      ...a,
      reflection: { answers: { [q.id]: { text: '主要 3 社は <納期> を挙げた', at: '2026-11-09T00:00:00Z' } }, custom: [{ id: 'rq-1', audience: 'it', question: '受注の記録はどこ？', answer: '', at: '2026-11-09T00:00:00Z' }] },
    };
    return { discussion: demoDiscussion(), kpi: demoKpis(samplePack), analysis: { ...analysis, analyses: [withRefl, ...analysis.analyses.slice(1)] } };
  };
  const opts = (o: Partial<ExportOptions> = {}): ExportOptions => ({ lang: 'ja', audience: 'internal', themeId: null, include: { kpi: true, analysis: true, useCases: false }, ...o });
  const source = (data: ProjectData) => ({ company: 'C', project: 'P', data, useCases: [], byId: pack.byId, now: new Date('2026-11-09T00:00:00Z') });

  it('the schema keeps the answers', () => {
    const a = answered().analysis.analyses[0]!;
    expect(AnalysisSchema.parse(a).reflection).toEqual(a.reflection);
  });

  it('the internal export lists every question with its answer or 未回答 and restores the answers', () => {
    const data = answered();
    const md = toMarkdown(prepareExport(source(data), opts()).bundle);
    expect(md).toContain('#### 気づきと問い');
    expect(md).toContain('答え: 主要 3 社は &lt;納期&gt; を挙げた');
    expect(md).toContain('答え: 未回答');
    expect(md).toContain('受注の記録はどこ？ — 追加した問い');
    expect(md).toContain('](https://www.runs.co.jp/post/');
    const back = parseMarkdown(md);
    if (!back.ok) throw new Error(back.error);
    expect(back.result.analysis).toEqual(data.analysis);
  });

  it('an external export drops the answers and the section', () => {
    const { bundle } = prepareExport(source(answered()), opts({ audience: 'external' }));
    expect(bundle.analysis!.analyses.every((a) => a.reflection === undefined)).toBe(true);
    expect(toMarkdown(bundle)).not.toContain('気づきと問い');
  });

  it('the internal AI draft receives the answered questions as people\'s observations', () => {
    const data = answered();
    const c = { pack, discussion: data.discussion, kpi: data.kpi, analysis: data.analysis, useCases: [], deliverables: emptyDeliverables(), today: '2026-11-09' };
    const internal = draftPrompt({ step: 'asis', ctx: c as never, lang: 'ja', audience: 'internal' });
    expect(internal).toContain('"reflections"');
    expect(internal).toContain('主要 3 社は <納期> を挙げた');
    expect(internal).not.toContain('受注の記録はどこ？');
    const external = draftPrompt({ step: 'asis', ctx: c as never, lang: 'ja', audience: 'external' });
    expect(external).not.toContain('主要 3 社');
    expect(translate('ja', 'proj.refl.title' as MessageKey)).toBe('気づきと問い');
  });
});
