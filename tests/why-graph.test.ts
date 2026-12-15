import { describe, expect, it } from 'vitest';
import { samplePack } from '../src/data/sample.ts';
import { loadPack } from '../src/data/pack.ts';
import { priorityScore } from '../src/domain/priority.ts';
import { DEFAULT_WEIGHTS } from '../src/domain/summary.ts';
import { demoAnalyses } from '../src/modules/project/analysis.ts';
import { emptyDeliverables, rankedIssues, type AppCheckContext } from '../src/modules/project/deliverables.ts';
import { demoDiscussion } from '../src/modules/project/discussion.ts';
import { demoKpis } from '../src/modules/project/kpiOkr.ts';
import { demoStrategy } from '../src/modules/project/demoStrategy.ts';
import { briefAnswerAbout, buildStepBrief } from '../src/modules/project/stepBrief.ts';
import { stepDashboard } from '../src/modules/project/stepDashboard.ts';
import { demoUseCases } from '../src/modules/usecases/seed.ts';
import { addWhy, normalizeChains, removeWhy, setWhyStatus, updateWhy, WHY_MAX_DEPTH, type WhyChains } from '../src/modules/why/chains.ts';
import { buildWhyGraph, consequencesOf, ladderOf, nodeKey, reasonsOf, resolveFocus, whyPath } from '../src/modules/why/graph.ts';
import { splitTermNotes } from '../src/ui/termNotes.ts';

const pack = loadPack(samplePack);
const ctx = (): AppCheckContext => ({
  pack,
  discussion: demoDiscussion(),
  kpi: demoKpis(pack.pack),
  analysis: demoAnalyses(pack.pack),
  useCases: demoUseCases(),
  deliverables: emptyDeliverables(),
  today: '2026-11-09',
  strategy: demoStrategy(pack.pack),
  objectives: [{ id: 'obj-growth', text: '納期で選ばれる会社になる' }],
  projectObjectiveIds: ['obj-growth'],
});
const AT = '2026-11-09T09:00:00Z';
const graph = (chains: WhyChains = {}, audience: 'internal' | 'external' = 'internal', lang: 'ja' | 'en' = 'ja') =>
  buildWhyGraph({ ctx: ctx(), chains, lang, audience });
const sentences = (s: string) => s.split('。').filter((x) => x.trim() !== '').length;

describe('FR-407: why graph', () => {
  it('starts at the highest-priority issue, the one the step summary names first', () => {
    const g = graph();
    const top = rankedIssues(pack)[0]!;
    expect(g.start).toBe(nodeKey('issue', top.id));
    const brief = buildStepBrief(stepDashboard('asis', ctx()), ctx(), 'ja', 'internal');
    expect(brief.answer).toContain(top.name.ja);
    expect(sentences(brief.answer)).toBeLessThanOrEqual(2);
    expect(brief.facts.find((f) => f.id === 'topScore')?.about).toBe(top.id);
    expect(briefAnswerAbout(brief)).toBe(top.id);
    expect(brief.facts.find((f) => f.id === 'vitalShare')?.about).toBeUndefined();
    expect(briefAnswerAbout({ ...brief, step: 'tobe' })).toBeUndefined();
  });

  it('shows the calculation behind every priority score with the same numbers the ranking uses', () => {
    const g = graph();
    for (const issue of rankedIssues(pack)) {
      const n = g.nodes.get(nodeKey('issue', issue.id))!;
      const score = priorityScore(issue, DEFAULT_WEIGHTS);
      expect(n.figure).toContain(`${score} 点`);
      const line = n.lines.find((l) => l.label === '優先度')!;
      expect(line.how).toContain(`${DEFAULT_WEIGHTS.impact}×(${issue.impact}−1)`);
      expect(line.how).toContain(`${DEFAULT_WEIGHTS.feasibility}×(${issue.feasibility}−1)`);
    }
  });

  it('cause shares add up to the whole and each names the issues it is summed from', () => {
    const g = graph();
    const causes = [...g.nodes.values()].filter((n) => n.kind === 'cause');
    expect(causes.length).toBeGreaterThan(0);
    const shares = causes.map((n) => Number(n.lines[1]!.value.replace('%', '')));
    expect(shares.reduce((a, x) => a + x, 0)).toBeGreaterThanOrEqual(98);
    expect(shares.reduce((a, x) => a + x, 0)).toBeLessThanOrEqual(102);
    const cause = g.nodes.get(nodeKey('cause', 'cause-manual-scheduling'))!;
    expect(cause.lines[0]!.how).toContain('受注から出荷');
  });

  it('walks As-Is by "why?": KPI → issue → cause, and To-Be: KPI → solution → issue', () => {
    const g = graph();
    const kpi = nodeKey('kpi', 'kpi-lead-time');
    const reasons = reasonsOf(g, kpi);
    expect(reasons.some((e) => e.rel === 'cause' && e.to === nodeKey('issue', 'issue-lead-time'))).toBe(true);
    expect(reasons.some((e) => e.rel === 'effect' && g.nodes.get(e.to)?.kind === 'solution')).toBe(true);
    expect(reasonsOf(g, nodeKey('issue', 'issue-lead-time')).map((e) => e.to)).toContain(nodeKey('cause', 'cause-manual-scheduling'));
    expect(consequencesOf(g, nodeKey('issue', 'issue-lead-time')).map((e) => e.from)).toContain(kpi);
    const path = whyPath(g, kpi, nodeKey('cause', 'cause-manual-scheduling'));
    expect(path).toEqual([kpi, nodeKey('issue', 'issue-lead-time'), nodeKey('cause', 'cause-manual-scheduling')]);
  });

  it('says "結局、何？" in at most two sentences for every item', () => {
    const chains = addWhy({}, nodeKey('cause', 'cause-manual-scheduling'), '計画担当が 1 人で、表計算に頼っている', AT);
    const g = graph(chains);
    for (const n of g.nodes.values()) expect(sentences(n.bottomLine), `${n.key}: ${n.bottomLine}`).toBeLessThanOrEqual(2);
  });

  it('adds the people\'s own why ladder below the cause and keeps it out of the external view', () => {
    const anchor = nodeKey('cause', 'cause-manual-scheduling');
    let chains = addWhy({}, anchor, '計画担当が 1 人で、表計算に頼っている', AT);
    chains = addWhy(chains, anchor, '計画の仕組みに投資してこなかった', AT);
    const g = graph(chains);
    const ladder = ladderOf(g, anchor);
    expect(ladder.map((n) => n.depth)).toEqual([1, 2]);
    expect(reasonsOf(g, anchor).some((e) => e.to === ladder[0]!.key)).toBe(true);
    expect(reasonsOf(g, ladder[0]!.key).map((e) => e.to)).toContain(ladder[1]!.key);
    expect(g.nodes.get(anchor)!.status).toContain('2/5');
    expect(ladderOf(graph(chains, 'external'), anchor)).toEqual([]);
  });

  it('never shows internal items to an external audience', () => {
    const g = graph({}, 'external');
    expect(g.nodes.has(nodeKey('issue', 'issue-skills'))).toBe(false);
    expect(g.nodes.has(nodeKey('source', 'src-interview'))).toBe(false);
    expect(graph().nodes.has(nodeKey('issue', 'issue-skills'))).toBe(true);
  });

  it('resolves a bare id or a node key', () => {
    const g = graph();
    expect(resolveFocus(g, 'kpi-lead-time')).toBe(nodeKey('kpi', 'kpi-lead-time'));
    expect(resolveFocus(g, nodeKey('cause', 'cause-manual-scheduling'))).toBe(nodeKey('cause', 'cause-manual-scheduling'));
    expect(resolveFocus(g, 'nope')).toBeUndefined();
  });

  it('resolves a pack KPI to the equivalent project KPI even when their ids differ', () => {
    const c = ctx();
    c.kpi = { ...c.kpi, kpis: c.kpi.kpis.map((k) => k.id === 'kpi-lead-time' ? { ...k, id: 'project-lead-time' } : k) };
    const g = buildWhyGraph({ ctx: c, chains: {}, lang: 'ja', audience: 'internal' });
    expect(resolveFocus(g, 'kpi-lead-time')).toBe('kpi:project-lead-time');
    expect(resolveFocus(g, 'kpi:kpi-lead-time')).toBe('kpi:project-lead-time');
  });
});

describe('FR-407: why ladder', () => {
  const anchor = 'cause:x';
  it('stops at five whys and ignores blank text', () => {
    let c: WhyChains = {};
    for (let i = 0; i < 7; i += 1) c = addWhy(c, anchor, `why ${i}`, AT);
    expect(c[anchor]).toHaveLength(WHY_MAX_DEPTH);
    expect(addWhy({}, anchor, '  ', AT)).toEqual({});
  });

  it('confirms a step only when it says how, and returns it to a hypothesis when the evidence is removed', () => {
    let c = addWhy({}, anchor, 'a', AT);
    const id = c[anchor]![0]!.id;
    expect(setWhyStatus(c, anchor, id, 'confirmed', AT)[anchor]![0]!.status).toBe('hypothesis');
    c = updateWhy(c, anchor, id, { evidence: '現場で 3 日観察' }, AT);
    c = setWhyStatus(c, anchor, id, 'confirmed', AT);
    expect(c[anchor]![0]!.status).toBe('confirmed');
    expect(updateWhy(c, anchor, id, { evidence: '' }, AT)[anchor]![0]!.status).toBe('hypothesis');
  });

  it('removing a step removes the deeper ones that answer it', () => {
    let c = addWhy({}, anchor, 'a', AT);
    c = addWhy(c, anchor, 'b', AT);
    c = addWhy(c, anchor, 'c', AT);
    expect(removeWhy(c, anchor, c[anchor]![1]!.id)[anchor]!.map((s) => s.text)).toEqual(['a']);
    expect(removeWhy(c, anchor, c[anchor]![0]!.id)).toEqual({});
  });

  it('requires a new review after changing a confirmed reason or the reason it answers', () => {
    let c = addWhy(addWhy({}, anchor, 'parent', AT), anchor, 'child', AT);
    const first = c[anchor]![0]!.id;
    for (const { id } of c[anchor]!) {
      c = setWhyStatus(updateWhy(c, anchor, id, { evidence: 'Observed' }, AT), anchor, id, 'confirmed', AT);
    }
    expect(c[anchor]!.map((s) => s.status)).toEqual(['confirmed', 'confirmed']);
    expect(updateWhy(c, anchor, first, { text: 'different parent' }, AT)[anchor]!.map((s) => s.status)).toEqual(['hypothesis', 'hypothesis']);
    expect(updateWhy(c, anchor, first, { evidence: 'Different record' }, AT)[anchor]![0]!.status).toBe('hypothesis');
  });

  it('cleans imported data', () => {
    expect(normalizeChains({ a: [{ id: 'w1', text: 'x', status: 'confirmed', evidence: '', at: AT }, { bad: 1 }], b: 'x' }))
      .toEqual({ a: [{ id: 'w1', text: 'x', status: 'hypothesis', evidence: '', at: AT }] });
    expect(normalizeChains(null)).toEqual({});
  });
});

describe('FR-407: specialist terms as a smaller note', () => {
  it('splits a bracketed term after the plain words', () => {
    expect(splitTermNotes('上位の原因で影響の 8 割を占めます（パレート分析）。')).toEqual([
      { text: '上位の原因で影響の 8 割を占めます' }, { note: '（パレート分析）' }, { text: '。' },
    ]);
    expect(splitTermNotes('入金までの日数（DSO）')).toEqual([{ text: '入金までの日数' }, { note: '（DSO）' }]);
  });

  it('keeps explanations, numbers and plain-word brackets in the sentence', () => {
    for (const s of ['優先度 80（スコア 80）', '差（基準値→目標の差に対して）', '注意（まだ確かめていません、仮です）']) {
      expect(splitTermNotes(s)).toEqual([{ text: s }]);
    }
  });
});
