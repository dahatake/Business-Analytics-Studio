import { afterEach, describe, expect, it } from 'vitest';
import { loadPack } from '../src/data/pack.ts';
import { samplePack } from '../src/data/sample.ts';
import { IMPROVEMENT_STEPS, useProjects } from '../src/state/projects.ts';
import { demoUseCases } from '../src/modules/usecases/seed.ts';
import { demoAnalyses } from '../src/modules/project/analysis.ts';
import { emptyDeliverables, evaluateStep, setField, STEP_DEFS, threadOf, type AppCheckContext, type CheckContext } from '../src/modules/project/deliverables.ts';
import { demoKpis } from '../src/modules/project/kpiOkr.ts';
import { emptyStrategy } from '../src/modules/project/strategy.ts';
import {
  applyContributionSuggestions, contributionCandidates, generalGrounding, generalResolutionRequest, isRuleRationale, MAX_GENERAL_REPAIRS, parseGeneralResolution,
  provisionalTaskPlan, resolveGeneral,
} from '../src/modules/project/generalTaskResolution.ts';
import { translate } from '../src/i18n/core.ts';
import {
  allResults, applyTaskOps, approvalOrder, approvalText, doneIds, draftAllTasks, draftLines, draftTask, editDraft, normalizeTaskDrafts, taskDraftKey, taskStatuses, type TaskAi, type TaskDraft,
} from '../src/modules/project/taskDrafts.ts';
import { repairOptions, type ResolutionInput, type ResolutionTransport } from '../src/modules/project/taskResolution.ts';
import { useTaskDrafts } from '../src/modules/project/taskDrafts.ts';
import { useObjectiveDrafts } from '../src/modules/project/stores.ts';
import { MS_PRODUCTS } from '../src/modules/project/msProducts.ts';

/** A project with no discussion, analyses, KPIs, use cases or deliverables: the state right after a pack is created (like the 18-issue project). */
function bare(): AppCheckContext {
  const raw = structuredClone(samplePack) as { entities: Record<string, unknown>[] } & Record<string, unknown>;
  raw.entities = raw.entities.filter((e) => e.kind !== 'kpi').map((e) => (e.kind === 'issue' || e.kind === 'solution' ? { ...e, kpiIds: [] } : e));
  const pack = loadPack(raw);
  return {
    pack, discussion: { themes: [], records: [] }, kpi: { kpis: [], okrs: [] }, analysis: { analyses: [], activeId: null }, useCases: [],
    deliverables: emptyDeliverables(), strategy: emptyStrategy(), objectives: [{ id: 'objective-test', text: 'Improve operational reliability' }], projectObjectiveIds: [], today: '2026-11-09',
  };
}
function demo(): AppCheckContext {
  const pack = loadPack(samplePack);
  return { ...bare(), pack, discussion: { themes: [], records: [] }, kpi: demoKpis(pack.pack), analysis: demoAnalyses(pack.pack), useCases: demoUseCases() };
}

const byId = (drafts: TaskDraft[]) => Object.fromEntries(drafts.map((d) => [taskDraftKey('internal', d.todoId), d]));
const replay = (ctx: CheckContext, drafts: TaskDraft[]) => drafts.reduce<CheckContext>((c, d) => applyTaskOps(c, d.ops).ctx, ctx);

afterEach(() => useTaskDrafts.getState().reset());

describe('individual task resolution drafts', () => {
  it('immediately supplies a concrete plan for every open automatic task, including empty projects and external display', () => {
    const empty = bare();
    const raw = structuredClone(samplePack);
    raw.entities = raw.entities.filter((entity) => !['issue', 'cause', 'kpi', 'solution', 'initiative', 'source'].includes(entity.kind));
    empty.pack = loadPack(raw);
    for (const ctx of [demo(), bare(), empty]) {
      for (const audience of ['internal', 'external'] as const) {
        for (const step of IMPROVEMENT_STEPS) {
          for (const result of evaluateStep(step, ctx).filter((item) => item.todo.kind === 'auto' && !item.done)) {
            const input: ResolutionInput = { ctx, step, todoId: result.todo.id, lang: 'ja', audience };
            const plan = provisionalTaskPlan(input);
            expect(plan).toContain('仮');
            expect(plan).toContain('確認');
            expect(plan.length).toBeGreaterThan(60);
          }
        }
      }
    }
  });

  it('gives task-specific hypotheses instead of only asking the user to prepare a draft', () => {
    const ctx = bare();
    const unsourced = { ...ctx, pack: loadPack({
      ...ctx.pack.pack, entities: ctx.pack.pack.entities.map((entity) => entity.kind === 'issue' ? { ...entity, sourceIds: [] } : entity),
    }) };
    expect(provisionalTaskPlan({ ctx: unsourced, step: 'asis', todoId: 'define-sources', lang: 'ja', audience: 'internal' })).toContain('作業記録');
    expect(provisionalTaskPlan({ ctx, step: 'asis', todoId: 'asis-framework', lang: 'ja', audience: 'internal' })).toContain('仮の SWOT');
    expect(provisionalTaskPlan({ ctx, step: 'kpi', todoId: 'kpi-okr', lang: 'ja', audience: 'internal' })).toContain('Key Result');
    expect(provisionalTaskPlan({ ctx, step: 'deliverable', todoId: 'dlv-trace', lang: 'ja', audience: 'internal' })).toContain('処理時間のばらつき');
    expect(provisionalTaskPlan({ ctx, step: 'asis', todoId: 'asis-framework', lang: 'en', audience: 'internal' })).toContain('Hypothetical SWOT');
  });

  it('drafts a contribution for each missing solution and rechecks the task without changing the inputs', async () => {
    const ctx = demo();
    const input = { ctx, step: 'solution', todoId: 'sol-contribution', lang: 'ja', audience: 'internal', editor: '' } as const;
    const solutions = ctx.pack.pack.entities.filter((entity) => entity.kind === 'solution');
    const draft = await draftTask(input, null);
    expect(draft).not.toBeNull();
    const contributions = draft!.ops.filter((op) => op.op === 'contribution');
    expect(contributions.map((op) => op.value.solutionId).sort()).toEqual(solutions.map((solution) => solution.id).sort());
    expect(contributions.every((op) => op.value.basis === 'assumption' && op.value.evidence.includes('仮置き'))).toBe(true);
    const text = draftLines(draft!, ctx, 'ja').map((line) => line.text).join('\n');
    expect(text).toContain('単位あたり');
    expect(text).toContain('効果の出始め');
    expect(evaluateStep('solution', applyTaskOps(ctx, draft!.ops).ctx).find((item) => item.todo.id === 'sol-contribution')?.done).toBe(true);
    expect(taskStatuses(ctx, byId([draft!]), 'internal').get('sol-contribution')?.state).toBe('ready');
    expect(ctx.strategy?.contributions).toEqual([]);
  });

  it('creates explicitly provisional KPI and contribution drafts when neither pack nor project has KPIs', async () => {
    const ctx = bare();
    const draft = await draftTask({ ctx, step: 'solution', todoId: 'sol-contribution', lang: 'ja', audience: 'internal', editor: '' }, null);
    expect(draft).not.toBeNull();
    const kpis = draft!.ops.filter((op) => op.op === 'kpi');
    const contributions = draft!.ops.filter((op) => op.op === 'contribution');
    expect(kpis.length).toBeGreaterThan(0);
    expect(kpis.every((op) => op.value.origin === 'proposed' && op.value.sourceIds?.length === 0)).toBe(true);
    expect(kpis.every((op) => draft!.states[draft!.ops.indexOf(op)] === 'provisional')).toBe(true);
    expect(contributions).toHaveLength(ctx.pack.pack.entities.filter((entity) => entity.kind === 'solution').length);
    expect(evaluateStep('solution', applyTaskOps(ctx, draft!.ops).ctx).find((item) => item.todo.id === 'sol-contribution')?.done).toBe(true);
    expect(taskStatuses(ctx, byId([draft!]), 'internal').get('sol-contribution')?.state).toBe('ready');
    expect(ctx.kpi.kpis).toEqual([]);
  });

  it('uses project-only KPIs without inventing pack links and leaves existing contributions intact', async () => {
    const ctx = bare();
    ctx.kpi.kpis = [{ id: 'kpi-project-only', name: { ja: '処理時間', en: 'Processing time' }, unit: { ja: '日', en: 'days' }, baseline: 5, current: 5, target: 5, deadline: '2027-01-01', origin: 'proposed' }];
    const first = ctx.pack.pack.entities.find((entity) => entity.kind === 'solution')!;
    ctx.strategy!.contributions = [{
      id: 'existing', solutionId: first.id, kpiId: 'kpi-project-only', lever: 'existing', leverUnit: 'item',
      amount: { low: 1, mode: 1, high: 1 }, effectPerUnit: { low: 0, mode: 0, high: 0 },
      rampStart: ctx.today, fullEffect: '2027-01-01', basis: 'assumption', evidence: 'existing',
    }];
    const draft = await draftTask({ ctx, step: 'solution', todoId: 'sol-contribution', lang: 'ja', audience: 'internal', editor: '' }, null);
    expect(draft!.ops.some((op) => op.op === 'link' && op.relatedId === 'kpi-project-only')).toBe(false);
    expect(draft!.ops.some((op) => op.op === 'contribution' && op.value.solutionId === first.id)).toBe(false);
    const next = applyTaskOps(ctx, draft!.ops).ctx;
    expect(next.strategy!.contributions.find((item) => item.id === 'existing')).toEqual(ctx.strategy!.contributions[0]);
    expect(evaluateStep('solution', next).find((item) => item.todo.id === 'sol-contribution')?.done).toBe(true);
  });

  it('closes every break of the objective→OKR→KPI→solution→use case chain with one rule draft', async () => {
    const orphanKpi = bare();
    orphanKpi.useCases = demoUseCases();
    orphanKpi.kpi.kpis = [
      { id: 'kpi-orphan-a', name: { ja: '処理時間', en: 'Processing time' }, unit: '日', baseline: 5, current: 5, target: 3, deadline: '2027-01-01', origin: 'proposed' },
      { id: 'kpi-orphan-b', name: { ja: '差戻し率', en: 'Rework rate' }, unit: '%', baseline: 20, current: 20, target: 10, deadline: '2027-01-01', origin: 'proposed' },
    ];
    orphanKpi.kpi.okrs = [{ id: 'okr-existing', objective: 'Existing', keyResults: [], origin: 'proposed', companyObjectiveIds: ['objective-test'] }];
    const brokenDemo = demo();
    brokenDemo.useCases = [];
    brokenDemo.kpi = { ...brokenDemo.kpi, okrs: [] };
    const allGaps = { ...orphanKpi, useCases: [] };
    const gaps = threadOf(allGaps).gaps;
    for (const ids of [gaps.solutionsWithoutKpi, gaps.kpisWithoutOkr, gaps.kpisWithoutSolution, gaps.digitalWithoutUseCase]) {
      expect(ids.length).toBeGreaterThan(0);
    }
    for (const ctx of [bare(), brokenDemo, orphanKpi, allGaps]) {
      const trace = () => evaluateStep('deliverable', ctx).find((item) => item.todo.id === 'dlv-trace');
      expect(trace()?.done).toBe(false);
      const draft = await draftTask({ ctx, step: 'deliverable', todoId: 'dlv-trace', lang: 'ja', audience: 'internal', editor: '' }, null);
      expect(draft).not.toBeNull();
      const result = applyTaskOps(ctx, draft!.ops);
      expect(evaluateStep('deliverable', result.ctx).find((item) => item.todo.id === 'dlv-trace')?.done).toBe(true);
      expect(draft!.ops.filter((op) => op.op === 'okr')).toHaveLength(1);
      expect(Object.values(draft!.states).every((state) => state === 'provisional')).toBe(true);
      expect(taskStatuses(ctx, byId([draft!]), 'internal').get('dlv-trace')?.state).toBe('ready');
    }
  });

  it('only makes a contribution depend on a KPI draft when that draft creates the KPI', async () => {
    const makeKpiDraft = (value: CheckContext['kpi']['kpis'][number]): TaskDraft => ({
      todoId: 'kpi-valid', step: 'kpi', lang: 'ja', at: '2026-11-09T00:00:00Z',
      ops: [{ op: 'kpi', value }], states: { '0': 'human' }, rationale: 'KPI draft',
    });
    const makeContribution = (ctx: CheckContext) =>
      draftTask({ ctx, step: 'solution', todoId: 'sol-contribution', lang: 'ja', audience: 'internal', editor: '' }, null);
    const existing = bare();
    const kpi = { id: 'kpi-project-only', name: 'Processing time', unit: 'days', baseline: 5, current: 5, target: 5, deadline: '2027-01-01' };
    existing.kpi.kpis = [kpi];
    const update = makeKpiDraft(kpi);
    const contribution = (await makeContribution(existing))!;
    const existingStatuses = taskStatuses(existing, byId([update, contribution]), 'internal');
    expect(existingStatuses.get('kpi-valid')?.state).toBe('open');
    expect(existingStatuses.get('sol-contribution')?.requires).not.toContain('kpi-valid');
    expect(approvalOrder(['sol-contribution'], existingStatuses)).not.toContain('kpi-valid');

    const empty = bare();
    const create = makeKpiDraft({ ...kpi, target: 10 });
    const createdContribution = (await makeContribution(applyTaskOps(empty, create.ops).ctx))!;
    const createdStatuses = taskStatuses(empty, byId([create, createdContribution]), 'internal');
    expect(createdStatuses.get('sol-contribution')?.requires).toContain('kpi-valid');
    expect(approvalOrder(['sol-contribution'], createdStatuses)).toEqual(['kpi-valid', 'sol-contribution']);
  });

  it('accepts reviewable Copilot contribution estimates without overwriting human edits or changing the KPI', async () => {
    const ctx = demo();
    const input = { ctx, step: 'solution', todoId: 'sol-contribution', lang: 'ja', audience: 'internal', editor: '' } as const;
    const draft = (await draftTask(input, null))!;
    const grounding = generalGrounding(input);
    const candidates = contributionCandidates(input, grounding, draft);
    expect(candidates).toHaveLength(ctx.pack.pack.entities.filter((entity) => entity.kind === 'solution').length);
    expect(generalResolutionRequest(input, grounding, candidates).prompt).toContain('"current"');
    const answer = {
      proposal: '解決策の効果を試行で確認する。', verification: '実績と候補資料を照合する。', sourceIds: [],
      contributionDrafts: [{
        id: candidates[0]!.id, lever: '試行した案件数', leverUnit: '件',
        amount: { low: 2, mode: 5, high: 8 }, effectPerUnit: { low: 0, mode: 1, high: 2 },
        evidence: '仮の改善幅を試行で確かめる。',
      }],
    };
    const parsed = parseGeneralResolution(JSON.stringify(answer), grounding, candidates);
    const updated = applyContributionSuggestions(draft, candidates, parsed.contributionDrafts, input);
    const index = draft.ops.findIndex((op) => op.op === 'contribution' && op.value.id === candidates[0]!.id);
    const original = draft.ops[index]!;
    const improved = updated.ops[index]!;
    if (original.op !== 'contribution' || improved.op !== 'contribution') throw new Error('Expected contribution');
    expect(improved.value).toMatchObject({
      solutionId: original.value.solutionId, kpiId: original.value.kpiId, basis: 'assumption', lever: '試行した案件数',
      amount: { low: 2, mode: 5, high: 8 }, evidence: expect.stringContaining('実測ではありません'),
    });
    expect(updated.states[index]).toBe('estimate');
    expect(ctx.strategy?.contributions).toEqual([]);
    const human = editDraft(draft, index, { ...original, value: { ...original.value, lever: '人が入力した値' } }, [String(index)]);
    expect(contributionCandidates(input, grounding, human).some((item) => item.id === candidates[0]!.id)).toBe(false);
    expect(applyContributionSuggestions(human, candidates, parsed.contributionDrafts, input).ops[index]).toEqual(human.ops[index]);
    expect(contributionCandidates({ ...input, audience: 'external' }, grounding, draft)).toEqual([]);
    const drop = (drafts: unknown[]) => parseGeneralResolution(JSON.stringify({ ...answer, contributionDrafts: drafts }), grounding, candidates);
    const invented = drop([{ ...answer.contributionDrafts[0], id: 'invented' }]);
    expect(invented.proposal).toBe(answer.proposal);
    expect(invented.issues.contributions).toEqual([{ id: 'invented', reason: 'unknown' }]);
    expect(drop([...answer.contributionDrafts, ...answer.contributionDrafts]).issues.contributions).toEqual([{ id: candidates[0]!.id, reason: 'duplicate' }]);
    expect(drop([{ ...answer.contributionDrafts[0], amount: { low: 4, mode: 2, high: 8 } }]).issues.contributions[0]?.reason).toBe('schema');
    expect(drop([{ ...answer.contributionDrafts[0], evidence: '実測値は987654です。' }]).issues.contributions[0]?.reason).toBe('numbers');
    // One bad item no longer discards the valid ones; extra keys are tolerated.
    const mixed = drop([{ ...answer.contributionDrafts[0], note: 'extra' }, { id: 'invented' }]);
    expect(mixed.contributionDrafts.map((item) => item.id)).toEqual([candidates[0]!.id]);
    expect(mixed.issues.missingContributions).toEqual(candidates.slice(1).map((item) => item.id));
  });

  it('does not overwrite an existing contribution whose id collides with a new draft', async () => {
    const ctx = demo();
    const input = { ctx, step: 'solution', todoId: 'sol-contribution', lang: 'ja', audience: 'internal', editor: '' } as const;
    const initial = (await draftTask(input, null))!.ops.filter((op) => op.op === 'contribution');
    const existing = { ...initial[0]!.value, solutionId: initial[1]!.value.solutionId, lever: '人が保存した既存の貢献' };
    ctx.strategy!.contributions = [existing];
    const draft = (await draftTask(input, null))!;
    const replacement = draft.ops.find((op) => op.op === 'contribution' && op.value.solutionId === initial[0]!.value.solutionId);
    expect(replacement?.op === 'contribution' && replacement.value.id).not.toBe(existing.id);
    const next = applyTaskOps(ctx, draft.ops).ctx.strategy!.contributions;
    expect(next.find((item) => item.id === existing.id)).toEqual(existing);
  });

  it('refuses contribution edits with missing references, invalid ranges, or invalid dates', async () => {
    const ctx = demo();
    const draft = (await draftTask({ ctx, step: 'solution', todoId: 'sol-contribution', lang: 'ja', audience: 'internal', editor: '' }, null))!;
    const op = draft.ops.find((item) => item.op === 'contribution');
    if (!op || op.op !== 'contribution') throw new Error('Expected contribution');
    expect(() => applyTaskOps(ctx, [{ ...op, value: { ...op.value, solutionId: 'missing-solution' } }])).toThrow('missing');
    expect(() => applyTaskOps(ctx, [{ ...op, value: { ...op.value, kpiId: 'missing-kpi' } }])).toThrow('missing');
    expect(() => applyTaskOps(ctx, [{ ...op, value: { ...op.value, amount: { low: 4, mode: 2, high: 8 } } }])).toThrow('contribution range');
    expect(() => applyTaskOps(ctx, [{ ...op, value: { ...op.value, rampStart: '2026-02-31' } }])).toThrow('contribution dates');
    expect(() => applyTaskOps(ctx, [{ ...op, value: { ...op.value, rampStart: '2028-01-01', fullEffect: '2027-01-01' } }])).toThrow('contribution dates');
  });

  it('only drafts visible solution and KPI data for an external audience', async () => {
    const ctx = demo();
    ctx.kpi.kpis.push({
      id: 'internal-project-kpi', name: 'internal-project-kpi-secret', unit: '件', baseline: 1, current: 1, target: 2,
      deadline: '2027-01-01', origin: 'proposed',
    });
    const draft = await draftTask({ ctx, step: 'solution', todoId: 'sol-contribution', lang: 'ja', audience: 'external', editor: '' }, null);
    expect(draft).not.toBeNull();
    const serialized = JSON.stringify(draft);
    expect(serialized).not.toContain('sol-knowledge-copilot');
    expect(serialized).not.toContain('internal-project-kpi-secret');
    for (const op of draft!.ops) {
      if (op.op !== 'contribution') continue;
      const solution = ctx.pack.byId.get(op.value.solutionId);
      expect(solution?.classification).toBe('shareable');
    }
  });

  it('includes the actual unresolved project-only item for internal advice but never sends it externally', () => {
    const ctx = bare();
    ctx.kpi.kpis = [{
      id: 'private-project-kpi', name: '社内専用指標987', unit: '件', baseline: 5, current: 5, target: 5, deadline: '2027-01-01',
    }];
    const input: ResolutionInput = { ctx, step: 'kpi', todoId: 'kpi-valid', lang: 'ja', audience: 'internal' };
    const internal = generalGrounding(input);
    expect(generalResolutionRequest(input, internal).prompt).toContain('社内専用指標987');
    expect(parseGeneralResolution(JSON.stringify({
      proposal: '社内専用指標987の目標を確認する。', verification: '担当者と測定条件を確認する。', sourceIds: [],
    }), internal).proposal).toContain('987');
    const externalInput = { ...input, audience: 'external' } as const;
    expect(generalResolutionRequest(externalInput, generalGrounding(externalInput)).prompt).not.toContain('社内専用指標987');
  });

  it('restricts grounding and citations to visible sources and removes unsupported parts of a response', () => {
    const ctx = demo();
    const input: ResolutionInput = { ctx, step: 'solution', todoId: 'sol-contribution', lang: 'en', audience: 'external' };
    const grounding = generalGrounding(input);
    const prompt = generalResolutionRequest(input, grounding).prompt;
    expect(prompt).not.toContain('issue-skills');
    expect(prompt).not.toContain('sol-knowledge-copilot');
    expect(prompt).not.toContain('person-');
    expect(grounding.entities.every((entity) => entity.classification === 'shareable')).toBe(true);
    const source = grounding.sources[0];
    expect(source).toBeDefined();
    const answer = { proposal: 'Test this hypothesis in a pilot.', verification: 'Compare the pilot with the source.', sourceIds: [source!.id] };
    expect(parseGeneralResolution(JSON.stringify(answer), grounding).sourceIds).toEqual([source!.id]);
    const invented = parseGeneralResolution(JSON.stringify({ ...answer, sourceIds: [source!.id, 'src-invented'] }), grounding);
    expect(invented.sourceIds).toEqual([source!.id]);
    expect(invented.issues.citations).toEqual(['src-invented']);
    const partly = parseGeneralResolution(JSON.stringify({ ...answer, proposal: 'Run a pilot. Improvement is 987654 percent.\nMeasure the waiting time.' }), grounding);
    expect(partly.proposal).toBe('Run a pilot.\nMeasure the waiting time.');
    expect(partly.issues.sentences).toEqual([{ numbers: ['987654'], text: 'Improvement is 987654 percent.' }]);
    expect(() => parseGeneralResolution(JSON.stringify({ ...answer, proposal: 'Improvement is 987654 percent.' }), grounding)).toThrow('numbers');
    expect(() => parseGeneralResolution('not JSON', grounding)).toThrow('json');
    expect(() => parseGeneralResolution(JSON.stringify({ verification: 'only' }), grounding)).toThrow('schema');
  });

  it('reads the real answer when Copilot adds prose and echoes the format example', () => {
    const input: ResolutionInput = { ctx: demo(), step: 'kpi', todoId: 'kpi-valid', lang: 'ja', audience: 'internal' };
    const grounding = generalGrounding(input);
    const text = [
      '(1) 専門家なら…\n```json\n{"proposal":"specific proposal","verification":"how to verify","sourceIds":[]}\n```',
      '回答:\n```json\n{"proposal":"担当者と測定条件を確認する。","sourceIds":[]}\n```',
    ].join('\n');
    const parsed = parseGeneralResolution(text, grounding);
    expect(parsed.proposal).toBe('担当者と測定条件を確認する。');
    expect(parsed.verification).toBe('');
    const unfenced = '説明です。"引用" {"proposal":"specific proposal"}\n{"proposal":"波括弧 } を含む案。","sourceIds":[]} 以上';
    expect(parseGeneralResolution(unfenced, grounding).proposal).toBe('波括弧 } を含む案。');
  });

  it('asks Copilot to repair what validation removed and keeps the most complete answer', async () => {
    const input: ResolutionInput = { ctx: demo(), step: 'kpi', todoId: 'kpi-valid', lang: 'en', audience: 'internal' };
    const grounding = generalGrounding(input);
    const base = generalResolutionRequest(input, grounding);
    const prompts: string[] = [];
    const replies = [
      'no json here',
      JSON.stringify({ proposal: 'Run a pilot. It saves 987654 hours.', verification: 'Measure.' }),
      JSON.stringify({ proposal: 'Run a pilot and measure the saved hours.', verification: 'Measure.' }),
    ];
    const run = await resolveGeneral(base, grounding, [], async (request) => { prompts.push(request.prompt); return replies[prompts.length - 1]!; });
    expect(run).toMatchObject({ repairs: 2, answer: { proposal: 'Run a pilot and measure the saved hours.' } });
    expect(prompts[1]).toContain('contained no JSON object');
    expect(prompts[2]).toContain('It saves 987654 hours.');
    expect(prompts).toHaveLength(MAX_GENERAL_REPAIRS + 1);

    // A failed repair round keeps the earlier usable answer; a transient failure is retried once.
    let calls = 0;
    const flaky = await resolveGeneral(base, grounding, [], async () => {
      calls++;
      if (calls === 1) throw Object.assign(new Error('fetch failed'), { code: 'networkError' });
      if (calls === 2) return replies[1]!;
      throw Object.assign(new Error('boom'), { code: 'other' });
    }, { errorCode: (err) => (err as { code?: string }).code ?? null });
    expect(flaky.answer.proposal).toBe('Run a pilot.');
    expect(calls).toBe(3);
    await expect(resolveGeneral(base, grounding, [], async () => { throw Object.assign(new Error('x'), { code: 'synthetic' }); },
      { errorCode: (err) => (err as { code?: string }).code ?? null })).rejects.toThrow('x');
  });

  it('replaces a rule draft explanation with a concrete plan but keeps plans people or Copilot wrote', () => {
    expect(isRuleRationale(translate('ja', 'dlv.td.gapWhy'))).toBe(true);
    expect(isRuleRationale(translate('en', 'dlv.td.kpiRuleWhy'))).toBe(true);
    expect(isRuleRationale('既存の保存済みドラフト')).toBe(false);
  });

  it('keeps candidate-source provenance in saved and approved drafts without exposing private sources externally', async () => {
    const ctx = demo();
    const draft = (await draftTask({ ctx, step: 'solution', todoId: 'sol-contribution', lang: 'ja', audience: 'internal', editor: '' }, null))!;
    const saved: TaskDraft = { ...draft, rationaleSourceIds: ['src-annual-report', 'src-interview'], rationaleState: 'estimate' };
    const restored = normalizeTaskDrafts({ [taskDraftKey('internal', draft.todoId)]: saved })[taskDraftKey('internal', draft.todoId)]!;
    expect(restored.rationaleSourceIds).toEqual(saved.rationaleSourceIds);
    expect(restored.rationaleState).toBe('estimate');
    expect(approvalText(restored, ctx, 'ja', 'internal')).toContain('src-interview');
    const external = approvalText(restored, ctx, 'ja', 'external');
    expect(external).toContain('src-annual-report');
    expect(external).not.toContain('src-interview');
  });

  it('never proposes overwriting a vague field written by a person', () => {
    const ctx = demo();
    ctx.deliverables = setField(ctx.deliverables, 'asis', 'problem', { text: '内容を検討する', author: 'human', updatedAt: '2026-01-01' });
    const input: ResolutionInput = { ctx, step: 'asis', todoId: 'asis-doc', lang: 'ja', audience: 'internal' };
    const result = evaluateStep('asis', ctx).find((item) => item.todo.id === 'asis-doc')!;
    expect(result.outcome?.refs).toContainEqual({ type: 'field', step: 'asis', id: 'problem' });
    expect(repairOptions(input).some((option) => option.kind === 'field' && option.field === 'problem')).toBe(false);
  });
});

describe('FR-376: drafts that resolve every open task', () => {
  it('repairs a schedule cycle and propagates dates along the preserved chain', async () => {
    const first = 'init-dp-pilot';
    const second = 'init-dp-rollout';
    const third = 'init-vi-pilot';
    const dates = { start: '2026-07-01', end: '2026-07-31' };
    const deps: Record<string, string> = { [first]: second, [second]: third, [third]: first };
    const ctx = { ...demo(), pack: loadPack({
      ...samplePack,
      entities: samplePack.entities.map((e) => e.kind === 'initiative' && deps[e.id] ? { ...e, ...dates, dependsOn: [deps[e.id]!] } : e),
    }) };
    const draft = await draftTask({ ctx, step: 'deliverable', todoId: 'plan-schedule', lang: 'ja', audience: 'internal', editor: '' }, null);
    expect(draft).not.toBeNull();
    const after = applyTaskOps(ctx, draft!.ops).ctx;
    expect(after.pack.byId.get(third)).toMatchObject({ ...dates, dependsOn: [] });
    expect(after.pack.byId.get(second)).toMatchObject({ start: '2026-08-01', end: '2026-08-31', dependsOn: [third] });
    expect(after.pack.byId.get(first)).toMatchObject({ start: '2026-09-01', dependsOn: [second] });
    expect(doneIds(allResults(after)).has('plan-schedule')).toBe(true);
  });

  it('without Copilot, BAS rules draft every draftable task and the checks confirm that approving completes it', async () => {
    const ctx = demo();
    const { drafts, failed } = await draftAllTasks({ ctx, lang: 'ja', audience: 'internal', editor: '' }, { recommendation: () => undefined, fieldDraft: () => undefined }, null);
    expect(failed).toEqual([]);
    const statuses = taskStatuses(ctx, byId(drafts), 'internal');
    const openBefore = [...allResults(ctx)].filter(([, r]) => !r.done).map(([id]) => id);
    expect(openBefore.length).toBeGreaterThan(0);
    const unresolved = openBefore.filter((id) => !['ready', 'viaOther'].includes(statuses.get(id)?.state ?? 'open'));
    expect(unresolved).toEqual([]);
    // Every manual criterion gets a sign-off record; nothing is applied yet.
    for (const step of IMPROVEMENT_STEPS) {
      for (const todo of STEP_DEFS[step].todos.filter((t) => t.kind === 'manual')) expect(statuses.get(todo.id)!.state).toBe('ready');
    }
    // Approving everything (the real replay) completes those tasks and undoes none.
    const after = doneIds(allResults(replay(ctx, drafts)));
    for (const id of doneIds(allResults(ctx))) expect(after.has(id)).toBe(true);
    for (const id of openBefore) expect(after.has(id)).toBe(true);
  });

  it('D-68: kept drafts are not drafted again and the new drafts build on them', async () => {
    const ctx = demo();
    const all = (await draftAllTasks({ ctx, lang: 'ja', audience: 'internal', editor: '' }, { recommendation: () => undefined, fieldDraft: () => undefined }, null)).drafts;
    const keep = all.slice(0, 2);
    const { drafts, failed } = await draftAllTasks({ ctx, lang: 'ja', audience: 'internal', editor: '' }, { recommendation: () => undefined, fieldDraft: () => undefined, keep }, null);
    expect(failed).toEqual([]);
    const kept = new Set(keep.map((d) => d.todoId));
    expect(drafts.some((d) => kept.has(d.todoId))).toBe(false);
    expect(drafts.map((d) => d.todoId).sort()).toEqual(all.filter((d) => !kept.has(d.todoId)).map((d) => d.todoId).sort());
    // Together they still complete every open task.
    const after = doneIds(allResults(replay(ctx, [...keep, ...drafts])));
    for (const [id, r] of allResults(ctx)) if (!r.done) expect(after.has(id)).toBe(true);
  });

  it('a later task is completed by an earlier draft and the dependent draft is approved with it', async () => {
    const ctx = bare();
    const { drafts } = await draftAllTasks({ ctx, lang: 'ja', audience: 'internal', editor: '' }, { recommendation: () => undefined, fieldDraft: () => undefined }, null);
    const statuses = taskStatuses(ctx, byId(drafts), 'internal');
    const kpi = statuses.get('define-kpi-link')!;
    expect(kpi.state).toBe('ready');
    // The KPI drafted for each issue brings its baseline, current value and period.
    const baseline = statuses.get('asis-baseline')!;
    expect(['viaOther', 'done', 'ready']).toContain(baseline.state);
    // Approving one draft that builds on new entities also approves the drafts that create them, earlier ones first.
    const dependent = [...statuses.values()].find((s) => s.requires.length > 0);
    if (dependent) {
      const order = approvalOrder([dependent.todoId], statuses);
      expect(order.at(-1)).toBe(dependent.todoId);
      for (const req of dependent.requires) expect(order.indexOf(req)).toBeLessThan(order.indexOf(dependent.todoId));
    }
  });

  it('creates a labelled company-objective hypothesis when a project has no stated objective', async () => {
    const previousProjects = useProjects.getState();
    const previousObjectiveDrafts = useObjectiveDrafts.getState().value;
    useProjects.setState({
      companies: [{ id: 'task-draft-company', name: 'Test company', createdAt: '2026-01-01' }],
      projects: [{ id: 'task-draft-project', companyId: 'task-draft-company', name: 'Reliability project', createdAt: '2026-01-01', step: 'asis', brief: { purpose: 'Improve operational reliability' } }],
      target: { kind: 'project', projectId: 'task-draft-project' },
    });
    useObjectiveDrafts.getState().set([]);
    try {
      const ctx = { ...bare(), objectives: [] };
      const { drafts, failed } = await draftAllTasks({ ctx, lang: 'ja', audience: 'internal', editor: '' }, { recommendation: () => undefined, fieldDraft: () => undefined }, null);
      expect(failed).toEqual([]);
      const objectiveDraft = drafts.find((draft) => draft.todoId === 'tobe-link')!;
      const companyObjective = objectiveDraft.ops.find((op) => op.op === 'companyObjective');
      expect(companyObjective).toMatchObject({ op: 'companyObjective', value: { text: 'Improve operational reliability', basis: 'customerStated' } });
      expect(objectiveDraft.states[0]).toBe('provisional');
      const after = replay(ctx, drafts);
      if (companyObjective?.op === 'companyObjective') expect(after.objectives?.some((objective) => objective.id === companyObjective.value.id)).toBe(true);
      const afterDone = doneIds(allResults(after));
      const unresolved = [...allResults(ctx)].filter(([, result]) => !result.done).map(([id]) => id).filter((id) => !afterDone.has(id));
      expect(unresolved).toEqual([]);
    } finally {
      useProjects.setState(previousProjects);
      useObjectiveDrafts.getState().set(previousObjectiveDrafts);
    }
  });

  it('uses Copilot answers and labels them as Copilot drafts; numbers absent from the facts fall back to the labelled rule', async () => {
    const ctx = demo();
    const sent: string[] = [];
    const transport: ResolutionTransport = {
      fits: () => true,
      tooLarge: () => new Error('too large'),
      async send(request) {
        sent.push(request.prompt.split('\n')[0]!);
        if (request.prompt.startsWith('[bas-proj:task:asis-qualify]')) {
          const ids = JSON.parse(/Issues: (\[.*\])/.exec(request.prompt)![1]!) as string[];
          return JSON.stringify({ items: ids.map((issueId, i) => ({
            issueId, verdict: 'pursue', reason: i === 0 ? '損失は 987654 円' : '出典に記載された影響に基づく', different: '体制が変わった',
          })) });
        }
        throw new Error('not answered');
      },
    };
    const ai: TaskAi = { transport, aborted: () => false };
    const { drafts } = await draftAllTasks({ ctx, lang: 'ja', audience: 'internal', editor: '' }, { recommendation: () => '聞き取りの記録', fieldDraft: () => undefined }, ai);
    expect(sent.some((p) => p === '[bas-proj:task:asis-qualify]')).toBe(true);
    const qualify = drafts.find((d) => d.todoId === 'asis-qualify');
    if (qualify) {
      const states = qualify.ops.map((_, i) => qualify.states[i]);
      expect(states[0]).toBe('provisional');
      expect(states.slice(1).every((s) => s === 'estimate')).toBe(true);
      expect(qualify.ops.some((op) => op.op === 'qualify' && op.reason.includes('987654'))).toBe(false);
    }
    const signOff = drafts.find((d) => d.todoId === 'asis-field')!;
    expect(signOff.ops).toEqual([{ op: 'signOff', todoId: 'asis-field', text: '聞き取りの記録' }]);
    expect(signOff.states[0]).toBe('estimate');
  });

  it('FR-394/FR-398: Copilot drafts several candidates per issue in the selection order; eliminate needs every test, buy carries catalogued products', async () => {
    const raw = structuredClone(samplePack) as { entities: Record<string, unknown>[] } & Record<string, unknown>;
    raw.entities = raw.entities.filter((e) => e.kind !== 'solution' && e.kind !== 'initiative');
    const pack = loadPack(raw);
    const ctx: AppCheckContext = { ...demo(), pack, kpi: demoKpis(pack.pack), analysis: demoAnalyses(pack.pack) };
    let catalog = '';
    let prompt = '';
    const bi = (ja: string, en: string) => ({ ja, en });
    const tests = { consumer: '月次会議の参加者 (仮説)', stop: '判断は日次の画面で足りる (仮説)', mandate: 'なし', failureDemand: '差し戻しの問い合わせ (仮説)', duplicate: '基幹システムに同じ数字がある (仮説)' };
    const eliminate = { rung: 'eliminate', name: bi('月次の手集計報告をやめる', 'Stop the monthly manual report'), description: bi('【仮説】計画分断の原因に作用する', '[Hypothesis] Acts on the split planning cause'), tests, remove: ['月次の手集計報告'], verify: '一か月、報告を止めて判断の遅れを見る', feasibility: 4, feasibilityReason: bi('決裁だけで止められる', 'Needs only a decision') };
    const buy = (products: unknown[]) => ({ rung: 'buy', name: bi('在庫と出荷の計画の一体化', 'Unified inventory and shipping plan'), description: bi('【仮説】計画分断の原因に作用する', '[Hypothesis] Acts on the split planning cause'), rungReason: bi('報告をやめても計画の分断は残る', 'Stopping the report leaves the split plan'), feasibility: 3, feasibilityReason: bi('導入の決裁が要る', 'Needs a purchase decision'), products });
    const transport: ResolutionTransport = {
      fits: () => true,
      tooLarge: () => new Error('too large'),
      async send(request) {
        if (!request.prompt.startsWith('[bas-proj:task:sol-issues]')) throw new Error('not answered');
        prompt = request.prompt;
        catalog = /Microsoft products: (\[.*\])/.exec(request.prompt)![1]!;
        const ids = JSON.parse(/Issues: (\[.*\])/.exec(request.prompt)![1]!) as string[];
        expect(ids.length).toBeGreaterThan(3);
        return JSON.stringify({ items: [
          // Buy is listed first: BAS orders the candidates by the ladder.
          { issueId: ids[0], candidates: [
            buy([{ name: 'Dynamics 365 Supply Chain Management', reason: bi('在庫・生産・物流の計画を一体で管理し、計画の分断という原因を除く', 'Plans inventory, production and logistics together, removing the split planning cause') }, { name: 'Contoso Planner', reason: bi('架空', 'Invented') }]),
            eliminate,
          ] },
          // An eliminate candidate without every test is dropped; an ungrounded product reason falls back to the rule pick.
          { issueId: ids[1], candidates: [{ ...eliminate, tests: { consumer: '不明' } }, buy([{ name: 'Power BI', reason: bi('不良を 987654 件減らす', 'Cuts defects by 987654') }])] },
          // A grounded reason why nothing can stop replaces the rule eliminate candidate.
          { issueId: ids[2], noEliminate: bi('契約で求められる報告で、止められない (仮説)', 'A contractual report that cannot stop (assumption)'), candidates: [{ ...buy([]), rung: 'simplify', name: bi('報告様式の統一', 'One report format') }] },
          // A feasibility outside 1-5 is not a candidate.
          { issueId: ids[3], candidates: [{ ...eliminate, feasibility: 9 }] },
        ] });
      },
    };
    const { drafts } = await draftAllTasks({ ctx, lang: 'ja', audience: 'internal', editor: '' }, { recommendation: () => undefined, fieldDraft: () => undefined }, { transport, aborted: () => false });
    expect(prompt).toContain('Eliminate first and hardest');
    expect(JSON.parse(catalog).some((x: { name: string }) => x.name === 'Foundry IQ (Azure AI Search)')).toBe(true);
    const draft = drafts.find((d) => d.todoId === 'sol-issues')!;
    const created = draft.ops.flatMap((op) => (op.op === 'create' && op.entity.kind === 'solution' ? [op.entity] : []));
    const issueIds = [...new Set(created.map((e) => e.issueIds[0]!))];
    const of = (i: number) => created.filter((e) => e.issueIds[0] === issueIds[i]);
    // Issue 0: eliminate first, with the five tests, the work that stops and the stop trial; then buy with the catalogued product only.
    expect(of(0).map((e) => e.rung)).toEqual(['eliminate', 'buy']);
    expect(of(0)[0]!.rungReason?.ja).toContain('月次の手集計報告');
    expect(of(0)[0]!.rungReason?.ja).toContain('一か月、報告を止めて判断の遅れを見る');
    expect(of(0)[0]!.feasibility).toBe(4);
    expect(of(0)[0]!.msProducts).toEqual([]);
    expect(of(0)[0]!.world).toBe('real');
    expect(of(0)[1]!.msProducts).toEqual(['Dynamics 365 Supply Chain Management']);
    expect(of(0)[1]!.msProductReason?.ja).toBe('・Dynamics 365 Supply Chain Management: 在庫・生産・物流の計画を一体で管理し、計画の分断という原因を除く');
    expect(draft.states['0']).toBe('estimate');
    expect(draft.states['1.products']).toBe('estimate');
    // Issue 1: the incomplete eliminate is replaced by BAS's labelled stop trial; the buy candidate keeps a rule product pick, labelled provisional.
    expect(of(1).map((e) => e.rung)).toEqual(['eliminate', 'buy']);
    expect(of(1)[0]!.feasibility).toBeUndefined();
    expect(draft.states['2']).toBe('provisional');
    expect(of(1)[1]!.msProducts.length).toBeGreaterThan(0);
    expect(of(1)[1]!.msProducts.every((name) => MS_PRODUCTS.some((m) => m.name === name))).toBe(true);
    expect(of(1)[1]!.msProductReason?.ja).toContain('仮の選定');
    expect(draft.states['3.products']).toBe('provisional');
    // Issue 2: no eliminate candidate, the reason why not leads the first candidate.
    expect(of(2).map((e) => e.rung)).toEqual(['simplify']);
    expect(of(2)[0]!.rungReason?.ja).toMatch(/^業務をなくせない理由: 契約で求められる報告/);
    expect(of(2)[0]!.msProducts).toEqual([]);
    // Issue 3 and the rest: nothing valid, so BAS's rule drafts a stop trial and a product candidate.
    for (let i = 3; i < issueIds.length; i += 1) expect(of(i).map((e) => e.rung)).toEqual(['eliminate', 'buy']);
    const lines = draftLines(draft, ctx, 'ja').map((l) => l.text);
    expect(lines).toContain('Microsoft 製品: Dynamics 365 Supply Chain Management');
    expect(lines.some((l) => l.startsWith('選ぶ順序の段（手段の種類）: ') && l.includes('月次の手集計報告'))).toBe(true);
  });

  it('FR-398: without Copilot, every issue still gets an eliminate candidate (a stop trial) before a product candidate', async () => {
    const raw = structuredClone(samplePack) as { entities: Record<string, unknown>[] } & Record<string, unknown>;
    raw.entities = raw.entities.filter((e) => e.kind !== 'solution' && e.kind !== 'initiative');
    const pack = loadPack(raw);
    const ctx: AppCheckContext = { ...demo(), pack, kpi: demoKpis(pack.pack), analysis: demoAnalyses(pack.pack) };
    const { drafts } = await draftAllTasks({ ctx, lang: 'ja', audience: 'internal', editor: '' }, { recommendation: () => undefined, fieldDraft: () => undefined }, null);
    const draft = drafts.find((d) => d.todoId === 'sol-issues')!;
    const created = draft.ops.flatMap((op) => (op.op === 'create' && op.entity.kind === 'solution' ? [op.entity] : []));
    expect(created.length).toBeGreaterThan(0);
    for (const issueId of new Set(created.map((e) => e.issueIds[0]))) {
      expect(created.filter((e) => e.issueIds[0] === issueId).map((e) => e.rung)).toEqual(['eliminate', 'buy']);
    }
    expect(Object.values(draft.states).every((s) => s === 'provisional')).toBe(true);
    // Approving it completes the ladder criterion too.
    expect(doneIds(allResults(replay(ctx, drafts))).has('sol-ladder')).toBe(true);
  });

  it('FR-398: sol-ladder places unjudged solutions on a rung and adds a stop trial where no candidate eliminates work', async () => {
    const raw = structuredClone(samplePack) as { entities: Record<string, unknown>[] } & Record<string, unknown>;
    raw.entities = raw.entities.map((e) => (e.kind === 'solution' ? { ...e, rung: undefined, rungReason: undefined, feasibility: undefined, feasibilityReason: undefined } : e));
    const pack = loadPack(raw);
    const ctx: AppCheckContext = { ...demo(), pack };
    expect(allResults(ctx).get('sol-ladder')?.done).toBe(false);
    const draft = await draftTask({ ctx, lang: 'ja', audience: 'internal', editor: '', step: 'solution', todoId: 'sol-ladder' }, null);
    expect(draft).not.toBeNull();
    const sets = draft!.ops.filter((op) => op.op === 'set');
    expect(sets.length).toBe(pack.pack.entities.filter((e) => e.kind === 'solution').length);
    expect(sets.every((op) => op.op === 'set' && op.values.rung !== 'eliminate')).toBe(true);
    const creates = draft!.ops.filter((op) => op.op === 'create' && op.entity.kind === 'solution' && op.entity.rung === 'eliminate');
    expect(creates.length).toBeGreaterThan(0);
    expect(doneIds(allResults(applyTaskOps(ctx, draft!.ops).ctx)).has('sol-ladder')).toBe(true);
  });

  it('FR-398: judged candidates that skip "eliminate" without a reason keep sol-ladder open; Copilot adds eliminate candidates or the reason', async () => {
    const raw = structuredClone(samplePack) as { entities: Record<string, unknown>[] } & Record<string, unknown>;
    const strip = (t: string) => t.replace(/^(業務をなくせない理由|Why the work cannot be eliminated): /, '');
    raw.entities = raw.entities.map((e) => (e.kind === 'solution' ? { ...e, rungReason: { ja: strip((e.rungReason as { ja: string }).ja), en: strip((e.rungReason as { en: string }).en) } } : e));
    const pack = loadPack(raw);
    const ctx: AppCheckContext = { ...demo(), pack };
    expect(allResults(ctx).get('sol-ladder')?.done).toBe(false);
    const bi = (ja: string, en: string) => ({ ja, en });
    let asked: { issueId: string; unjudged: string[]; needEliminate: boolean }[] = [];
    const transport: ResolutionTransport = {
      fits: () => true,
      tooLarge: () => new Error('too large'),
      async send(request) {
        asked = JSON.parse(/Issues: (\[.*\])/.exec(request.prompt)![1]!);
        return JSON.stringify({ items: [
          { issueId: asked[0]!.issueId, candidates: [{
            rung: 'eliminate', name: bi('二重の確認をやめる', 'Stop the double check'), description: bi('【仮説】原因に作用する', '[Hypothesis] Acts on the cause'),
            tests: { consumer: '使う人はいない (仮説)', stop: '影響なし (仮説)', mandate: 'なし', failureDemand: '差し戻し (仮説)', duplicate: '基幹システムにある (仮説)' },
            remove: ['二重の確認'], verify: '一か月止めて差し戻しを見る', feasibility: 4, feasibilityReason: bi('決裁だけで止められる', 'Needs only a decision'),
          }] },
          { issueId: asked[1]!.issueId, noEliminate: bi('契約で求められる業務のため止められない (仮説)', 'Required by contract, so it cannot stop (assumption)') },
        ] });
      },
    };
    const draft = await draftTask({ ctx, lang: 'ja', audience: 'internal', editor: '', step: 'solution', todoId: 'sol-ladder' }, { transport, aborted: () => false });
    expect(asked.length).toBeGreaterThan(2);
    expect(asked.every((a) => a.needEliminate && a.unjudged.length === 0)).toBe(true);
    const creates = draft!.ops.flatMap((op) => (op.op === 'create' && op.entity.kind === 'solution' ? [op.entity] : []));
    expect(creates.every((e) => e.rung === 'eliminate')).toBe(true);
    expect(creates.find((e) => e.issueIds[0] === asked[0]!.issueId)?.feasibility).toBe(4);
    // The reason goes on the issue's first judged candidate; no stop trial is added for it.
    const sets = draft!.ops.filter((op) => op.op === 'set');
    expect(sets).toHaveLength(1);
    expect(creates.some((e) => e.issueIds[0] === asked[1]!.issueId)).toBe(false);
    expect(asked.slice(2).every((a) => creates.some((e) => e.issueIds[0] === a.issueId))).toBe(true);
    const after = applyTaskOps(ctx, draft!.ops).ctx;
    expect(doneIds(allResults(after)).has('sol-ladder')).toBe(true);
    const reason = after.pack.pack.entities.find((e) => e.kind === 'solution' && e.issueIds.includes(asked[1]!.issueId))!;
    expect(reason.kind === 'solution' && reason.rungReason?.ja.startsWith('業務をなくせない理由: 契約で求められる')).toBe(true);
  });

  it('never replaces a field a person wrote, even when the check calls it vague', async () => {
    const ctx = demo();
    ctx.deliverables = { ...ctx.deliverables, docs: { asis: { problem: { text: '人が入力した成果物', author: 'human', updatedAt: '2026-11-09' } } } };
    const { drafts } = await draftAllTasks({ ctx, lang: 'ja', audience: 'internal', editor: '' }, { recommendation: () => undefined, fieldDraft: () => ({ problem: '提案' }) }, null);
    expect(drafts.flatMap((d) => d.ops).some((op) => op.op === 'field' && op.step === 'asis' && op.field === 'problem')).toBe(false);
    expect(replay(ctx, drafts).deliverables.docs.asis?.problem?.text).toBe('人が入力した成果物');
    expect(() => applyTaskOps(ctx, [{ op: 'field', step: 'asis', field: 'problem', text: '上書き' }])).toThrow(/written by a person/);
  });

  it('refuses a draft that would undo a completed task and one that no longer applies', () => {
    const ctx = demo();
    const issue = ctx.pack.pack.entities.find((e) => e.kind === 'issue')!;
    const done = doneIds(allResults(ctx));
    const draft: TaskDraft = {
      todoId: 'define-decision', step: 'asis', lang: 'ja', at: '2026-11-09T00:00:00Z', states: {}, rationale: '',
      ops: [{ op: 'link', entityId: issue.id, field: 'causeIds', relatedId: 'cause-missing' }],
    };
    const statuses = taskStatuses(ctx, byId([draft]), 'internal');
    expect(statuses.get('define-decision')!.state).toBe(done.has('define-decision') ? 'done' : 'invalid');
    expect(() => applyTaskOps(ctx, draft.ops)).toThrow(/missing/);
  });
});
