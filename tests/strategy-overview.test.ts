import { beforeEach, describe, expect, it, vi } from 'vitest';
import { aiLive } from '../src/ai/client.ts';
import { translate } from '../src/i18n/core.ts';
import { activatePack, entitiesOf, loaded, loadPack } from '../src/data/pack.ts';
import { samplePack } from '../src/data/sample.ts';
import { commitPackChanges, setBasePackRaw, usePackEdits } from '../src/state/packEdits.ts';
import { currentScope } from '../src/state/projects.ts';
import { emptyDeliverables, type AppCheckContext } from '../src/modules/project/deliverables.ts';
import { demoKpis } from '../src/modules/project/kpiOkr.ts';
import { emptyStrategy } from '../src/modules/project/strategy.ts';
import {
  availableAxes, checkOverviewDraft, humanizeProposal, omitPromptSections, overviewBaseline, overviewContext, overviewPrompt, overviewProposalForDisplay,
  parseOverviewResponse, proposalEntities, recommendedAxis, relationshipIds, requestLiveOverview, storableRelationships, strategyMap, validateOverviewProposal,
  type OverviewDraft, type OverviewProposal,
} from '../src/modules/project/overviewModel.ts';

vi.mock('../src/ai/client.ts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../src/ai/client.ts')>()), aiLive: vi.fn() }));
import {
  appendObjective, emptyDestination, laneHref, nodeDestination, nodeDetails, packObjectiveDrafts, readinessDraftHref, type ObjectiveInput,
} from '../src/modules/project/strategyPortal.ts';
import { CompanyAnchorVersionSchema } from '../src/data/companyAnchor.ts';
import { laneBundles, laneSummaries, layoutStrategy, lineage } from '../src/modules/project/strategyLayout.ts';

const context = (): AppCheckContext => ({
  pack: loadPack(samplePack), kpi: demoKpis(samplePack), discussion: { themes: [], records: [] },
  analysis: { analyses: [], activeId: null }, useCases: [], deliverables: emptyDeliverables(),
  today: '2026-11-16', strategy: emptyStrategy(), objectives: [{ id: 'obj-growth', text: 'Profitable growth' }], projectObjectiveIds: ['obj-growth'],
});
const state = { objectiveIssues: [] };
const proposal = (ctx: AppCheckContext): OverviewProposal => {
  const issue = entitiesOf('issue', ctx.pack)[0]!;
  return {
    answer: 'Prioritize the bottleneck and validate the causal hypothesis.',
    findings: [{ text: 'A registered issue has a measured outcome.', refs: [issue.id] }],
    actions: [{ text: 'Confirm the intervention with the sponsor.', refs: [issue.id] }],
    caveats: ['Relationships alone do not prove causality.'],
    axis: 'impact', axisReason: 'Compare registered business impact.',
    objectiveIssues: [{ objectiveId: 'obj-growth', issueId: issue.id, reason: 'Validate this contribution to growth.', refs: [issue.id] }],
    patches: [{ id: issue.id, description: { ja: 'ボトルネックの仮説を検証する。', en: 'Validate the bottleneck hypothesis.' }, impact: 5, reason: 'This is an ordinal priority judgment.', refs: [issue.id] }],
  };
};

describe('strategic overview mapping and ranking', () => {
  it('keeps objectives and disconnected nodes, and bypasses optional metrics only with an explicit link', () => {
    const ctx = context();
    ctx.kpi = { kpis: [], okrs: [] };
    const p = proposal(ctx);
    const map = strategyMap(ctx, state, 'impact', 'en');
    expect(map.nodes.some((n) => n.lane === 'objective')).toBe(true);
    expect(map.links.some((l) => l.source.startsWith('objective:'))).toBe(false);
    const explicit = strategyMap(ctx, { objectiveIssues: p.objectiveIssues }, 'impact', 'en');
    expect(explicit.links).toContainEqual({ source: 'objective:obj-growth', target: `issue:${p.patches[0]!.id}`, direct: true });
    expect(explicit.nodes.filter((n) => n.lane === 'issue')).toHaveLength(entitiesOf('issue', ctx.pack).length);
  });

  it('connects explicit OKR/KPI/issue/solution references without inventing intermediate links', () => {
    const ctx = context();
    const map = strategyMap(ctx, state, 'impact', 'en');
    const issue = entitiesOf('issue', ctx.pack).find((i) => i.kpiIds.length)!;
    expect(map.links).toContainEqual({ source: `kpi:${issue.kpiIds[0]}`, target: `issue:${issue.id}`, direct: false });
    expect(map.links.some((l) => l.source === 'objective:obj-growth' && l.target.startsWith('okr:'))).toBe(true);
    const sol = entitiesOf('solution', ctx.pack)[0]!;
    expect(map.links).toContainEqual({ source: `issue:${sol.issueIds[0]}`, target: `solution:${sol.id}`, direct: false });
  });

  it('uses actual values for sorting, stable ties, missing evidence and unknown money values', () => {
    const ctx = context();
    const issues = entitiesOf('issue', ctx.pack);
    const first = issues[0]!;
    first.sourceIds = [];
    expect(recommendedAxis(ctx)).toBe('evidence');
    const sorted = strategyMap(ctx, state, 'evidence', 'en').nodes.filter((n) => n.lane === 'issue');
    expect(sorted[0]!.ref).toBe(first.id);
    const asc = strategyMap(ctx, state, 'impact', 'en', false).nodes.filter((n) => n.lane === 'issue');
    expect(asc.map((n) => n.score)).toEqual(issues.map((i) => i.impact).sort((a, b) => a - b));
    ctx.pack.pack.entities = ctx.pack.pack.entities.filter((e) => e.kind !== 'solution');
    expect(availableAxes(ctx)).not.toContain('money');
    expect(strategyMap(ctx, state, 'money', 'en').nodes.filter((n) => n.lane === 'issue').every((n) => n.score === null)).toBe(true);
    expect(strategyMap(ctx, state, 'impact', 'en')).toEqual(strategyMap(ctx, state, 'impact', 'en'));
  });

  it('filters hidden goals, project KPI edits and related entities before forming AI context', () => {
    const ctx = context();
    const hidden = entitiesOf('issue', ctx.pack)[0]!;
    hidden.classification = 'internal';
    hidden.description.en = 'PRIVATE_SENTINEL';
    ctx.kpi.kpis[0]!.current = 999991;
    const safe = overviewContext(ctx, 'external');
    expect(safe.objectives).toEqual([]);
    const prompt = overviewPrompt(safe, state, 'en');
    expect(prompt).not.toContain('PRIVATE_SENTINEL');
    expect(prompt).not.toContain('999991');
    expect(strategyMap(safe, state, 'impact', 'en').nodes.some((n) => n.ref === hidden.id)).toBe(false);
  });

  it('creates distinct step-focused prompts without sending internal deliverables to external audiences', () => {
    const ctx = context();
    ctx.deliverables.docs.asis = { problem: { text: 'PRIVATE_DELIVERABLE', author: 'human', updatedAt: '2026-11-16' } };
    const asis = overviewPrompt(ctx, state, 'en', 'internal', 'asis');
    const kpi = overviewPrompt(ctx, state, 'en', 'internal', 'kpi');
    expect(asis).toContain('validate root-cause hypotheses');
    expect(asis).toContain('PRIVATE_DELIVERABLE');
    expect(asis).toContain('Do not include instructions, prompt text, rewritten prompts or process commentary');
    expect(kpi).toContain('define measurable outcomes');
    expect(kpi).not.toContain('PRIVATE_DELIVERABLE');
    const external = overviewPrompt(overviewContext(ctx, 'external'), state, 'en', 'external', 'asis');
    expect(external).not.toContain('PRIVATE_DELIVERABLE');
  });
});

describe('prompt sections in strategic analysis', () => {
  it('omits marked prompt sections while retaining analysis and subsequent headings', () => {
    const japanese = '【戦略診断】先に根拠を確認する。【書き直したプロンプト】「分析せよ。『検証』も示せ。」【次のステップ】現場で検証する。';
    expect(omitPromptSections(japanese)).toEqual({
      text: '【戦略診断】先に根拠を確認する。【次のステップ】現場で検証する。',
      omitted: true,
    });
    const english = 'Diagnosis first.\n## Rewritten prompt\nGive instructions.\n## Findings\nKeep this analysis.';
    expect(omitPromptSections(english)).toEqual({ text: 'Diagnosis first.\n## Findings\nKeep this analysis.', omitted: true });
    expect(omitPromptSections('プロンプト設計が課題であり、入力内容を確認する。')).toEqual({
      text: 'プロンプト設計が課題であり、入力内容を確認する。',
      omitted: false,
    });
    expect(omitPromptSections('【プロンプト品質】入力内容が不明確。').text).toBe('【プロンプト品質】入力内容が不明確。');
  });

  it('omits the prompt-workflow sections seen in older analyses without removing a standalone business method', () => {
    const text = '【戦略診断】原因を検証する。【トップ専門家が加えること】準備1。【出発点となる生の素材】準備2。【具体的な手法とツール】準備3。【第三者が確認できる証拠】準備4。【書き直したプロンプト】「分析せよ。」【次のステップ】担当者に確認する。';
    expect(omitPromptSections(text)).toEqual({ text: '【戦略診断】原因を検証する。【次のステップ】担当者に確認する。', omitted: true });
    expect(omitPromptSections('【具体的な手法とツール】業務改善には比較表を使う。')).toEqual({
      text: '【具体的な手法とツール】業務改善には比較表を使う。', omitted: false,
    });
    const english = 'Diagnosis.\n## What a top expert would add\nPreparation.\n## Raw materials\nPreparation.\n## Methods and tools\nPreparation.\n## Independent verification\nPreparation.\n## Findings\nKeep the analysis.';
    expect(omitPromptSections(english)).toEqual({ text: 'Diagnosis.\n## Findings\nKeep the analysis.', omitted: true });
    expect(omitPromptSections('## Raw materials\nSteel.\n## Methods and tools\nA flow chart.').omitted).toBe(false);
  });

  it('leaves stored proposals untouched and excludes prompt-only entries from the display view', () => {
    const ctx = context(), p = proposal(ctx);
    p.answer = '【書き直したプロンプト】「この課題を分析せよ。」';
    p.findings = [
      { ...p.findings[0]!, text: 'Retained finding. 【Rewritten prompt】Ask for details.' },
      { ...p.findings[0]!, text: '【書き直したプロンプト】不要な指示' },
    ];
    p.caveats = ['A normal prompt design is a business consideration.', '【書き直したプロンプト】説明せよ'];
    const before = structuredClone(p);
    const display = overviewProposalForDisplay(p);
    expect(display.omitted).toBe(true);
    expect(display.proposal.answer).toBe('');
    expect(display.proposal.findings).toEqual([{ ...p.findings[0]!, text: 'Retained finding.' }]);
    expect(display.proposal.caveats).toEqual(['A normal prompt design is a business consideration.']);
    expect(p).toEqual(before);
  });

  it('rejects prompt sections in new answers, including the lenient repair round, without rejecting business mentions', () => {
    const ctx = context(), p = proposal(ctx);
    const instruction = '【書き直したプロンプト】「分析せよ」';
    const bad = { ...p, patches: [{ ...p.patches[0]!, description: { ja: instruction, en: 'Valid description.' } }] };
    for (const lenient of [false, true]) {
      expect(() => parseOverviewResponse(JSON.stringify(bad), ctx, 'en', 'asis', 'internal', lenient))
        .toThrow('The generated result contains prompt instructions');
    }
    const workflow = { ...p, answer: '【トップ専門家が加えること】1【出発点となる生の素材】2【具体的な手法とツール】3【第三者が確認できる証拠】4' };
    expect(() => parseOverviewResponse(JSON.stringify(workflow), ctx, 'en')).toThrow('The generated result contains prompt instructions');
    const normal = { ...p, answer: 'Prompt design is part of the business problem.' };
    expect(parseOverviewResponse(JSON.stringify(normal), ctx, 'en').answer).toBe(normal.answer);
  });

  it('asks for a correction rather than storing a generated prompt section', async () => {
    vi.mocked(aiLive).mockReset();
    const ctx = context(), p = proposal(ctx);
    vi.mocked(aiLive)
      .mockResolvedValueOnce({ text: JSON.stringify({ ...p, answer: 'Diagnosis. 【書き直したプロンプト】「分析せよ」' }), inputTokens: 1, outputTokens: 1 })
      .mockResolvedValueOnce({ text: JSON.stringify(p), inputTokens: 1, outputTokens: 1 });
    const request = { use: 'strategyOverview' as const, lang: 'en' as const, prompt: overviewPrompt(ctx, state, 'en') };
    const result = await requestLiveOverview(request, ctx, 'en');
    expect(aiLive).toHaveBeenCalledTimes(2);
    expect(vi.mocked(aiLive).mock.calls[1]![0].prompt).toContain('The generated result contains prompt instructions');
    expect(result.proposal.answer).toBe(p.answer);
  });
});

describe('validated draft and approval updates', () => {
  beforeEach(() => {
    localStorage.clear();
    usePackEdits.getState().reset();
    setBasePackRaw(samplePack);
    activatePack(samplePack, { kind: 'sample' });
  });

  it('rejects invented numerical facts, illegal fields, invalid references and duplicate targets', () => {
    const ctx = context(), p = proposal(ctx);
    expect(validateOverviewProposal(p, ctx)).toEqual(p);
    expect(() => validateOverviewProposal({ ...p, answer: 'Guaranteed benefit 987654321 yen.' }, ctx)).toThrow('Unverified figures');
    expect(() => validateOverviewProposal({ ...p, patches: [{ ...p.patches[0], annualBenefitJpy: 987 }] }, ctx)).toThrow();
    expect(() => validateOverviewProposal({ ...p, patches: [p.patches[0], p.patches[0]] }, ctx)).toThrow('duplicate');
    expect(() => validateOverviewProposal({ ...p, patches: [{ ...p.patches[0], kpiIds: ['kpi-unknown'] }] }, ctx)).toThrow('relationship');
    expect(() => validateOverviewProposal({ ...p, findings: [{ text: 'x', refs: ['private-unknown'] }] }, ctx)).toThrow('hidden evidence');
  });

  it('accepts key result references, one-metric gaps and figures written in the business text, but not other derived figures', () => {
    const ctx = context(), p = proposal(ctx);
    const kpi = entitiesOf('kpi', ctx.pack).find((k) => k.current !== k.target)!;
    const gap = Math.abs(kpi.current - kpi.target);
    ctx.pack.pack.entities.push({ ...kpi, id: 'kpi-text-figure', description: { ja: '出荷後 77 日以内', en: 'within 77 days' } });
    expect(() => validateOverviewProposal({ ...p, answer: `Gap ${gap}, measured within 77 days.`, findings: [{ text: 'Key result.', refs: [ctx.kpi.okrs[0]!.keyResults[0]!.id] }] }, ctx)).not.toThrow();
    expect(() => validateOverviewProposal({ ...p, answer: `Sum ${kpi.current + kpi.target + kpi.baseline + 0.37}.` }, ctx)).toThrow('Unverified figures');
  });

  it('only accepts step deliverable figures when that deliverable was included in the request', () => {
    const ctx = context(), p = proposal(ctx);
    ctx.deliverables.docs.asis = { problem: { text: 'Customer wait is 98765 days', author: 'human', updatedAt: '2026-11-16' } };
    const withFigure = { ...p, answer: 'Customer wait is 98765 days.' };
    expect(() => validateOverviewProposal(withFigure, ctx, 'asis', 'internal')).not.toThrow();
    expect(() => validateOverviewProposal(withFigure, ctx, 'tobe', 'internal')).toThrow('Unverified figures');
    expect(() => validateOverviewProposal(withFigure, ctx, 'asis', 'external')).toThrow('Unverified figures');
    expect(() => validateOverviewProposal(withFigure, ctx)).toThrow('Unverified figures');
  });

  it('replaces internal IDs written in prose with item names, keeping refs and stored text per language', () => {
    const ctx = context(), p = proposal(ctx), issue = entitiesOf('issue', ctx.pack)[0]!;
    const h = humanizeProposal({ ...p, answer: `Start with ${issue.id}.`, patches: [{ ...p.patches[0]!, description: { ja: `${issue.id}を検証`, en: `Validate ${issue.id}-x and ${issue.id}` } }] }, ctx, 'en');
    expect(h.answer).toBe(`Start with "${issue.name.en}".`);
    expect(h.patches[0]!.description).toEqual({ ja: `「${issue.name.ja}」を検証`, en: `Validate ${issue.id}-x and "${issue.name.en}"` });
    expect(h.patches[0]!.refs).toEqual([issue.id]);
    const ja = humanizeProposal({ ...p, answer: `${issue.name.ja}（${issue.id}）はimpact5、costJpyを確認` }, ctx, 'ja');
    expect(ja.answer).toBe(`${issue.name.ja}は影響度5、投資額を確認`);
    expect(humanizeProposal({ ...p, answer: 'High impact; check costJpy.' }, ctx, 'en').answer).toBe('High impact; check investment.');
  });

  it('draft construction never mutates data; a batch applies once and preserves protected numeric data', async () => {
    const ctx = context(), baseline = overviewBaseline(ctx, state);
    const p = validateOverviewProposal(proposal(ctx), ctx), updates = proposalEntities(p, ctx);
    expect(overviewBaseline(ctx, state)).toBe(baseline);
    const numeric = entitiesOf('solution', loaded).map((s) => [s.costJpy, s.annualBenefitJpy]);
    await commitPackChanges(updates.map((entity) => ({ op: 'upsert', entity })), currentScope(), loaded);
    expect(loaded.byId.get(p.patches[0]!.id)?.description.en).toBe('Validate the bottleneck hypothesis.');
    expect(entitiesOf('solution', loaded).map((s) => [s.costJpy, s.annualBenefitJpy])).toEqual(numeric);
    expect(usePackEdits.getState().value.upserts).toHaveLength(1);
  });

  it('refuses stale work targets and invalid batches without partially saving data', async () => {
    const ctx = context(), changes = proposalEntities(proposal(ctx), ctx).map((entity) => ({ op: 'upsert' as const, entity }));
    await expect(commitPackChanges(changes, 'different-project', loaded)).rejects.toThrow('conflicts');
    const oldPack = loaded;
    activatePack(samplePack);
    await expect(commitPackChanges(changes, currentScope(), oldPack)).rejects.toThrow('conflicts');
    const solution = entitiesOf('solution', loaded)[0]!;
    const before = loaded;
    await expect(commitPackChanges([
      ...changes,
      { op: 'upsert', entity: { ...solution, issueIds: ['unknown-issue'] } },
    ], currentScope(), loaded)).rejects.toThrow('invalid data');
    expect(loaded).toBe(before);
    expect(usePackEdits.getState().value.upserts).toEqual([]);
  });
});

describe('D-67: confirming a draft after the data changed', () => {
  const draftOf = (ctx: AppCheckContext, p = proposal(ctx)): OverviewDraft => ({
    proposal: p, baseline: overviewBaseline(ctx, state), lang: 'en', audience: 'internal', at: '2026-11-26T10:00:00Z', provider: 'foundry',
  });
  const clone = (ctx: AppCheckContext): AppCheckContext => ({ ...ctx, pack: loadPack(structuredClone(ctx.pack.pack)), kpi: structuredClone(ctx.kpi), deliverables: structuredClone(ctx.deliverables) });

  it('allows a review-gated approval when only data the draft does not overwrite changed', () => {
    const ctx = context(), draft = draftOf(ctx);
    expect(checkOverviewDraft(draft, ctx, state, 'en')).toEqual({ status: 'current' });
    const later = clone(ctx);
    later.kpi.kpis[0]!.current += 1;
    later.deliverables.docs.asis = { problem: { text: 'Reviewed', author: 'human', updatedAt: '2026-11-27' } };
    const other = entitiesOf('issue', later.pack).find((i) => i.id !== draft.proposal.patches[0]!.id)!;
    other.impact = other.impact === 5 ? 4 : 5;
    const patched = later.pack.byId.get(draft.proposal.patches[0]!.id)! as { name: { ja: string; en: string } };
    patched.name = { ja: '名前だけ変更', en: 'Renamed only' };
    expect(checkOverviewDraft(draft, later, state, 'en')).toEqual({ status: 'changed', areas: ['pack', 'kpi', 'deliverables'] });
  });

  it('blocks approval when a patched field, the objective links, a reference or the language changed', () => {
    const ctx = context(), draft = draftOf(ctx), id = draft.proposal.patches[0]!.id;
    const edited = clone(ctx);
    const issue = edited.pack.byId.get(id)! as { impact: number };
    issue.impact = issue.impact === 1 ? 2 : 1;
    expect(checkOverviewDraft(draft, edited, state, 'en')).toMatchObject({ status: 'conflict', conflicts: [{ kind: 'target', id, fields: ['impact'] }] });
    const linked = { objectiveIssues: [{ objectiveId: 'obj-growth', issueId: id, reason: 'Set by a person.', refs: [id] }] };
    expect(checkOverviewDraft(draft, ctx, linked, 'en')).toMatchObject({ status: 'conflict', conflicts: [{ kind: 'links' }] });
    const removed = clone(ctx);
    removed.objectives = [];
    expect(checkOverviewDraft(draft, removed, state, 'en')).toMatchObject({ status: 'conflict', conflicts: [{ kind: 'invalid' }] });
    expect(checkOverviewDraft(draft, ctx, state, 'ja')).toEqual({ status: 'conflict', conflicts: [{ kind: 'lang' }], areas: [] });
    expect(checkOverviewDraft({ ...draft, baseline: 'not json', lang: 'en' }, ctx, state, 'en')).toMatchObject({ status: 'conflict', conflicts: [{ kind: 'unreadable' }] });
  });
});

describe('Copilot optimization with project-only KPIs (Invalid relationship target)', () => {
  beforeEach(() => { vi.mocked(aiLive).mockReset(); });
  // A project KPI that is not a pack KPI entity: visible to the model in kpiOkr and the map, but not linkable.
  const withProjectKpi = () => {
    const ctx = context();
    ctx.kpi.kpis.push({ ...ctx.kpi.kpis[0]!, id: 'kpi-project-only' });
    return ctx;
  };
  const answer = (p: OverviewProposal) => ({ text: JSON.stringify(p), inputTokens: 1, outputTokens: 1 });
  const request = (ctx: AppCheckContext) => ({ use: 'strategyOverview' as const, lang: 'en' as const, prompt: overviewPrompt(ctx, state, 'en') });

  it('tells the model which IDs it may link, excluding project KPIs, OKRs and key results', () => {
    const ctx = withProjectKpi(), rel = relationshipIds(ctx), prompt = overviewPrompt(ctx, state, 'en');
    const line = prompt.split('\n').find((l) => l.startsWith('Relationship IDs'))!;
    expect(rel.kpis).toEqual(entitiesOf('kpi', ctx.pack).map((k) => k.id));
    expect(line).toContain(`only these pack KPI IDs: ${rel.kpis.join(', ')}.`);
    expect(line).not.toContain('kpi-project-only');
    expect(line).not.toContain(ctx.kpi.okrs[0]!.id);
    expect(prompt).toContain('kpi-project-only');
  });

  it('names the rejected patch and IDs so the repair round can correct them', () => {
    const ctx = withProjectKpi(), p = proposal(ctx), id = p.patches[0]!.id;
    expect(() => validateOverviewProposal({ ...p, patches: [{ ...p.patches[0]!, kpiIds: ['kpi-project-only'] }] }, ctx))
      .toThrow(`Invalid relationship target in patch ${id}: kpiIds kpi-project-only are not pack KPI IDs`);
  });

  it('completes when the repaired answer still links a project KPI: only unstorable links are dropped and disclosed', async () => {
    const ctx = withProjectKpi(), p = proposal(ctx);
    const [k1, k2] = entitiesOf('kpi', ctx.pack);
    const okr = ctx.kpi.okrs[0]!;
    const bad: OverviewProposal = {
      ...p,
      objectiveIssues: [...p.objectiveIssues, { ...p.objectiveIssues[0]!, objectiveId: okr.id }],
      patches: [{ ...p.patches[0]!, kpiIds: [k1!.id, 'kpi-project-only', `kpi:${k2!.id}`] }],
    };
    vi.mocked(aiLive).mockResolvedValue(answer(bad));
    const r = await requestLiveOverview(request(ctx), ctx, 'en');
    expect(aiLive).toHaveBeenCalledTimes(2);
    expect(vi.mocked(aiLive).mock.calls[1]![0].prompt).toContain('REPAIR: your previous answer was rejected (Invalid relationship target in patch');
    expect(vi.mocked(aiLive).mock.calls[1]![0].prompt).toContain('kpi-project-only');
    expect(r.proposal.patches[0]!.kpiIds).toEqual([k1!.id, k2!.id]);
    expect(r.proposal.patches[0]!.impact).toBe(5);
    expect(r.proposal.objectiveIssues).toEqual([p.objectiveIssues[0]]);
    expect(r.proposal.caveats.at(-1)).toBe(translate('en', 'stg.unlinkableDropped'));
    // The stored draft passes the strict check again at approval and can be saved to the pack.
    expect(() => validateOverviewProposal(r.proposal, ctx)).not.toThrow();
    expect(proposalEntities(r.proposal, ctx)[0]).toMatchObject({ kpiIds: [k1!.id, k2!.id] });
  });

  it('keeps the strict first answer and adds no caveat when the repair round fixes the links itself', async () => {
    const ctx = withProjectKpi(), p = proposal(ctx);
    vi.mocked(aiLive)
      .mockResolvedValueOnce(answer({ ...p, patches: [{ ...p.patches[0]!, kpiIds: ['kpi-project-only'] }] }))
      .mockResolvedValueOnce(answer(p));
    const r = await requestLiveOverview(request(ctx), ctx, 'en');
    expect(r.proposal.caveats).toEqual(p.caveats);
    expect(r.proposal.patches).toEqual(p.patches);
  });

  it('drops a patch whose only change was an unstorable link instead of erasing the existing links', () => {
    const ctx = withProjectKpi(), p = proposal(ctx);
    const { description: _d, impact: _i, ...rest } = p.patches[0]!;
    const fixed = storableRelationships({ ...p, patches: [{ ...rest, kpiIds: ['kpi-project-only'] }] }, ctx);
    expect(fixed).toMatchObject({ dropped: true, proposal: { patches: [] } });
    expect(storableRelationships(p, ctx)).toEqual({ dropped: false, proposal: p });
  });
});

describe('strategy map portal and drafts (FR-349, FR-350)', () => {
  const okrDraft = { id: 'okr-d', objective: 'Draft OKR', kpiIds: ['kpi-d'], objectiveIds: ['obj-new'] };
  const drafts = (issueId: string) => ({
    objectives: [{ id: 'obj-growth', text: 'Already saved' }, { id: 'obj-new', text: 'Draft objective' }],
    okrs: [okrDraft], kpis: [{ id: 'kpi-d', name: 'Draft KPI' }],
    changed: [issueId], objectiveIssues: [{ objectiveId: 'obj-new', issueId }],
  });

  it('shows drafts as separate nodes and dashed links after the saved items, never replacing saved data', () => {
    const ctx = context();
    const issue = entitiesOf('issue', ctx.pack)[0]!;
    const plain = strategyMap(ctx, state, 'impact', 'en');
    const map = strategyMap(ctx, state, 'impact', 'en', true, drafts(issue.id));
    const node = (id: string) => map.nodes.find((n) => n.id === id);
    expect(node('objective:draft:obj-growth')).toBeUndefined();
    expect(node('objective:obj-growth')?.draft).toBeUndefined();
    expect(node('objective:draft:obj-new')).toMatchObject({ ref: 'obj-new', label: 'Draft objective', draft: 'new' });
    expect(node(`issue:${issue.id}`)?.draft).toBe('changed');
    expect(map.links).toContainEqual({ source: 'objective:draft:obj-new', target: 'okr:draft:okr-d', direct: false, draft: true });
    expect(map.links).toContainEqual({ source: 'okr:draft:okr-d', target: 'kpi:draft:kpi-d', direct: false, draft: true });
    expect(map.links).toContainEqual({ source: 'objective:draft:obj-new', target: `issue:${issue.id}`, direct: true, draft: true });
    const kpis = map.nodes.filter((n) => n.lane === 'kpi');
    expect(kpis.at(-1)?.id).toBe('kpi:draft:kpi-d');
    expect(map.nodes.filter((n) => !n.draft || n.draft === 'changed').map((n) => [n.id, n.score])).toEqual(plain.nodes.map((n) => [n.id, n.score]));
    expect(map.links.filter((l) => !l.draft)).toEqual(plain.links);
  });

  it('opens each item where it is entered or checked, and the popup only where no screen exists', () => {
    const issueNode = { lane: 'issue' as const, ref: 'I-1' };
    expect(nodeDestination(issueNode, 'c1', true)).toEqual({ kind: 'link', href: '#/relations?view=table&target=relation-table&edit=I-1&field=name' });
    expect(nodeDestination({ lane: 'kpi', ref: 'k1' }, 'c1', true)).toEqual({ kind: 'link', href: '#/analysis?tab=kpi&target=proj-kpi-row-k1' });
    expect(nodeDestination({ lane: 'kpi', ref: 'k1', draft: 'new' }, 'c1', true)).toEqual({ kind: 'link', href: '#/analysis?tab=kpi&target=proj-kpi-draft-k1' });
    expect(nodeDestination({ lane: 'okr', ref: 'o1', draft: 'new' }, 'c1', true)).toEqual({ kind: 'link', href: '#/analysis?tab=kpi&target=proj-okr-draft-o1' });
    expect(nodeDestination({ lane: 'objective', ref: 'obj', draft: 'new' }, 'c1', true)).toEqual({ kind: 'objective', draftId: 'obj' });
    expect(nodeDestination({ lane: 'objective', ref: 'obj', draft: 'new' }, 'c1', false)).toEqual({ kind: 'link', href: '#/projects?target=company-anchor-c1' });
    expect(nodeDestination({ lane: 'objective', ref: 'obj' }, 'c1', true)).toEqual({ kind: 'link', href: '#/projects?target=company-anchor-c1' });
    expect(emptyDestination('objective', 'c1', true)).toEqual({ kind: 'objective' });
    expect(emptyDestination('objective', '', true)).toEqual({ kind: 'link', href: '#/projects' });
    expect(emptyDestination('kpi', '', false)).toEqual({ kind: 'link', href: '#/analysis?tab=kpi&target=proj-kpi-name' });
    expect(emptyDestination('solution', '', false)).toEqual({ kind: 'link', href: '#/relations?view=table&target=relation-table&create=solution&field=name' });
    expect(laneHref('okr', '')).toBe('#/analysis?tab=kpi&target=proj-okr-panel');
    // Unmet readiness items open the form whose AI draft proposes the missing data.
    expect(readinessDraftHref('org')).toBe('#/relations?view=table&target=relation-table&create=person&field=name');
    expect(readinessDraftHref('customers')).toBe('#/relations?view=table&target=relation-table&create=customer&field=name');
    expect(readinessDraftHref('kpi')).toBe('#/analysis?tab=kpi&target=proj-kpi-panel');
    expect(readinessDraftHref('workflow')).toBeUndefined();
  });

  const input = (patch: Partial<ObjectiveInput> = {}): ObjectiveInput => ({
    text: 'Double recurring revenue', horizon: 'FY2027', basis: 'customerStated', scope: 'legalEntity', scopeName: '',
    source: { title: 'Kickoff notes', type: 'internal', url: '', locator: '2026-04-10', accessedDate: '2026-11-16', excerpt: '' }, ...patch,
  });

  it('adds an objective with its own source as a valid anchor, keeping a free draft id', () => {
    const first = appendObjective(null, input({ id: 'obj-new' }), 'Contoso', '2026-11-16');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.id).toBe('obj-new');
    expect(first.anchor.entityScope.legalEntity).toBe('Contoso');
    expect(first.anchor.statedObjectives[0]).toMatchObject({ id: 'obj-new', sourceIds: ['S-1'] });
    expect(first.anchor.sources[0]).toMatchObject({ id: 'S-1', type: 'internal', provenance: 'unknown' });
    const second = appendObjective(first.anchor, input({ id: 'obj-new' }), 'Contoso', '2026-11-16');
    expect(second.ok && [second.id, second.anchor.statedObjectives.length, second.anchor.sources.at(-1)?.id]).toEqual(['OBJ-2', 2, 'S-2']);
    expect(CompanyAnchorVersionSchema.safeParse({ version: 1, savedAt: '2026-11-16T00:00:00.000Z', anchor: first.anchor }).success).toBe(true);
    const roundTrip = packObjectiveDrafts({ companyAnchor: { version: 1, savedAt: '2026-11-16T00:00:00.000Z', anchor: first.anchor } }, []);
    expect(roundTrip).toEqual([{ ...input({ id: 'obj-new' }), source: { ...input().source } }]);
    expect(packObjectiveDrafts({ companyAnchor: { version: 1, savedAt: '2026-11-16T00:00:00.000Z', anchor: first.anchor } }, ['obj-new'])).toEqual([]);
    expect(packObjectiveDrafts({ companyAnchor: { broken: true } }, [])).toEqual([]);
  });

  it('reports the missing fields instead of saving an objective without a usable source', () => {
    const published = appendObjective(null, input({ basis: 'published', source: { ...input().source, type: 'public' } }), 'Contoso', '2026-11-16');
    expect(published).toEqual({ ok: false, errors: ['url'] });
    const empty = appendObjective(null, input({ text: ' ', horizon: '', source: { ...input().source, title: '', locator: '', accessedDate: '' } }), 'Contoso', '2026-11-16');
    expect(empty.ok ? [] : [...empty.errors].sort()).toEqual(['accessedDate', 'horizon', 'locator', 'text', 'title']);
  });
});

describe('strategy map zoom levels, sub-data and chains (FR-381)', () => {
  const fmt = { number: (n: number) => String(n), yen: (n: number | undefined) => `¥${n}` };

  it('lists each item\'s structured sub-data with links to the exact field that edits it', () => {
    const ctx = context();
    const map = strategyMap(ctx, state, 'impact', 'en');
    const issueNode = map.nodes.find((n) => n.lane === 'issue')!;
    const issue = ctx.pack.byId.get(issueNode.ref)!;
    const rows = nodeDetails(issueNode, ctx, 'en', fmt);
    expect(rows.find((r) => r.id === 'impact')).toMatchObject({ text: `${(issue as { impact: number }).impact} / 5`, href: `#/relations?view=table&target=relation-table&edit=${issue.id}&field=impact` });
    expect(rows.find((r) => r.id === 'sources')?.href).toContain('field=sourceIds');
    for (const causeId of (issue as { causeIds: string[] }).causeIds) {
      expect(rows.find((r) => r.id === `cause-${causeId}`)?.href).toBe(`#/relations?view=table&target=relation-table&edit=${causeId}&field=name`);
    }
    const sol = map.nodes.find((n) => n.lane === 'solution')!;
    expect(nodeDetails(sol, ctx, 'en', fmt).map((r) => r.href?.split('field=')[1])).toEqual(['costJpy', 'annualBenefitJpy', 'msProducts', 'kpiIds']);
    const kpi = map.nodes.find((n) => n.lane === 'kpi' && !n.draft)!;
    expect(nodeDetails(kpi, ctx, 'en', fmt)[0]).toMatchObject({ id: 'values', href: `#/analysis?tab=kpi&target=proj-kpi-row-${kpi.ref}` });
    const okr = map.nodes.find((n) => n.lane === 'okr')!;
    const krs = ctx.kpi.okrs.find((o) => o.id === okr.ref)!.keyResults;
    expect(nodeDetails(okr, ctx, 'en', fmt)).toHaveLength(krs.length);
    expect(nodeDetails(map.nodes.find((n) => n.lane === 'objective')!, ctx, 'en', fmt)).toEqual([]);
  });

  it('clips titles to two lines on the items level, shows them in full on detail, and grows cards for open sub-data without overlap', () => {
    const ctx = context();
    const map = strategyMap(ctx, state, 'impact', 'en');
    const details = new Map(map.nodes.map((n) => [n.id, nodeDetails(n, ctx, 'en', fmt)]));
    const items = layoutStrategy(map, { level: 'items', details, isOpen: () => false });
    const detail = layoutStrategy(map, { level: 'detail', details, isOpen: () => true });
    for (const n of map.nodes) {
      const a = items.boxes.get(n.id)!, b = detail.boxes.get(n.id)!;
      expect(a.lines.length).toBeLessThanOrEqual(2);
      expect(b.lines.join('').replace(/\s/g, '')).toBe(n.label.replace(/\s/g, ''));
      expect(b.rows).toHaveLength(details.get(n.id)!.length);
      if (b.rows.length) expect(b.h).toBeGreaterThan(b.headH);
    }
    for (const lane of new Set(map.nodes.map((n) => n.lane))) {
      const boxes = map.nodes.filter((n) => n.lane === lane).map((n) => detail.boxes.get(n.id)!);
      boxes.slice(1).forEach((b, i) => expect(b.y).toBeGreaterThanOrEqual(boxes[i]!.y + boxes[i]!.h));
    }
    expect(detail.height).toBeGreaterThan(items.height);
  });

  it('highlights only the chain through an item, and summarizes lanes and links for the bird\'s-eye view', () => {
    const links = [
      { source: 'objective:a', target: 'okr:o', direct: false }, { source: 'okr:o', target: 'kpi:k', direct: false },
      { source: 'kpi:k', target: 'issue:i', direct: false }, { source: 'kpi:k2', target: 'issue:j', direct: false },
      { source: 'issue:i', target: 'solution:s', direct: false }, { source: 'objective:a', target: 'issue:j', direct: true, draft: true },
    ];
    expect([...lineage(links, 'issue:i')].sort()).toEqual(['issue:i', 'kpi:k', 'objective:a', 'okr:o', 'solution:s']);
    expect(lineage(links, 'issue:i').has('issue:j')).toBe(false);
    const ctx = context();
    const map = strategyMap(ctx, state, 'impact', 'en');
    const sums = laneSummaries(map);
    expect(sums.map((s) => s.lane)).toEqual(['objective', 'okr', 'kpi', 'issue', 'solution']);
    expect(sums.reduce((a, s) => a + s.total, 0)).toBe(map.nodes.length);
    expect(sums.find((s) => s.lane === 'issue')!.top.map((n) => n.id)).toEqual(map.nodes.filter((n) => n.lane === 'issue').slice(0, 3).map((n) => n.id));
    expect(laneBundles(map).reduce((a, b) => a + b.count + b.drafts, 0)).toBe(map.links.length);
  });
});
