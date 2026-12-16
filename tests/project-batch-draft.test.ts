import { afterEach, describe, expect, it, vi } from 'vitest';
import { preflight, readLedger, setLiveTransport, setRuntimeSettingsProvider, writeLedger, type LiveCall } from '../src/ai/client.ts';
import { PER_USE_LIMITS, STEP_DRAFT_TIMEOUT_MS, type Provider } from '../src/ai/policy.ts';
import { selectOutbound, toPromptContext } from '../src/ai/redact.ts';
import { activatePack, loadPack } from '../src/data/pack.ts';
import { samplePack } from '../src/data/sample.ts';
import { IMPROVEMENT_STEPS, useProjects, type ImprovementStep } from '../src/state/projects.ts';
import { demoUseCases } from '../src/modules/usecases/seed.ts';
import { useCatalogImport } from '../src/modules/usecases/catalog.ts';
import { deriveDataModel } from '../src/modules/usecases/catalogModel.ts';
import { loc } from '../src/state/text.ts';
import { demoAnalyses } from '../src/modules/project/analysis.ts';
import { batchIntervalMs, batchJobId, batchSourceStamp, createBatchPlan, runBatchJob, runBatchQueue, saveBatchResult, waitForBatchInterval, type BatchJobProgress } from '../src/modules/project/batchDraft.ts';
import { demoDiscussion } from '../src/modules/project/discussion.ts';
import { useDecisionReviews } from '../src/modules/project/decisionReview.ts';
import { emptyDeliverables, setField, setSignOff, STEP_DEFS, type AppCheckContext } from '../src/modules/project/deliverables.ts';
import { demoKpis } from '../src/modules/project/kpiOkr.ts';
import { overviewBaseline, stepBriefContext, useOverview } from '../src/modules/project/overviewModel.ts';
import { buildStepBrief, useStepBriefs } from '../src/modules/project/stepBrief.ts';
import { stepDashboard } from '../src/modules/project/stepDashboard.ts';
import { useAnalyses, useDeliverables, useFieldDrafts, useKpiDrafts, useProjectDataDrafts, useSolutionDrafts, useStrategy } from '../src/modules/project/stores.ts';
import { emptyKpiFields } from '../src/modules/project/kpiAdopt.ts';
import { emptyStrategy } from '../src/modules/project/strategy.ts';
import { mockSolutionDraft } from '../src/modules/project/solutionDraft.ts';
import { useTaskDrafts } from '../src/modules/project/taskDrafts.ts';
import { workflowAnswer } from './fixtures/workflow.ts';
import { effectiveWorkflow, saveWorkflow, useProcessEdits } from '../src/modules/process/store.ts';
import { DIAGNOSIS_MARK, diagnosisContext, diagnosisMockAnswer, useDiagnosisDrafts } from '../src/modules/project/issueDiagnosis.ts';
import { approveProjectDataDraft, dataDraft, planProjectData, PROJECT_DATA_MARK, projectDataRequest, runProjectDataDraft, saveProjectDataDrafts } from '../src/modules/project/projectDataDrafts.ts';
import { projectDataTargets, workflowTarget } from '../src/modules/project/projectDataTargets.ts';
import { useSettings } from '../src/state/settings.ts';
function context(data = samplePack): AppCheckContext {
  const pack = loadPack(data);
  return {
    pack, discussion: demoDiscussion(), kpi: demoKpis(pack.pack), analysis: demoAnalyses(pack.pack), useCases: demoUseCases(),
    deliverables: useDeliverables.getState().value, strategy: emptyStrategy(), objectives: [], projectObjectiveIds: [], today: '2026-11-09',
  };
}

const taskText = [
  '事実・根拠: 事実', '不足情報: 要確認', '仮説: 仮説', '選択肢: 比較',
  '推奨: 検証', '理由: 根拠', '検証: 照合', '影響: 評価',
].join('\n');
const decisionAnswer = JSON.stringify({ question: 'どれを選ぶか?', difference: '待ち時間の差', outlook: '遅れが続く', reason: '手間を比べる', switchWhen: '改善しなければ見直す', reviewMeasure: '経過時間' });

function response(call: LiveCall, ctx: AppCheckContext): string {
  if (call.prompt.startsWith(PROJECT_DATA_MARK)) return '{"items":[]}';
  if (call.prompt.startsWith('[bas-proj:workflowDraft]')) return JSON.stringify(workflowAnswer(call.prompt));
  if (call.prompt.startsWith(DIAGNOSIS_MARK)) return diagnosisMockAnswer(call.prompt);
  if (call.prompt.startsWith('[bas-proj:decisionReview]')) return decisionAnswer;
  if (call.prompt.startsWith('[bas-proj:solution:')) {
    return JSON.stringify(mockSolutionDraft(JSON.parse(call.prompt.slice(call.prompt.indexOf('CONTEXT: ') + 9)), 'ja'));
  }
  if (call.use === 'deliverableDraft') {
    const step = /\[bas-proj:deliverable:([a-z]+)\]/.exec(call.prompt)?.[1] as ImprovementStep;
    return [
      ...STEP_DEFS[step].fields.map((field) => `### ${field.id}\n提案`),
      ...STEP_DEFS[step].todos.map((todo) => `### task-${todo.id}\n${taskText}`),
    ].join('\n');
  }
  if (call.use === 'stepBrief') {
    return ['answer', 'situation', 'complication', 'question', 'findings', 'actions', 'caveats']
      .map((section) => `### ${section}\n提案`).join('\n');
  }
  const issue = ctx.pack.pack.entities.find((entity) => entity.kind === 'issue')!;
  return JSON.stringify({
    answer: '確認する', findings: [{ text: '根拠を確認', refs: [issue.id] }],
    actions: [{ text: '検証する', refs: [issue.id] }], caveats: ['仮説'], axis: 'impact',
    axisReason: '影響を評価', objectiveIssues: [], patches: [],
  });
}

afterEach(() => {
  setLiveTransport(null);
  setRuntimeSettingsProvider(() => ({ liveEnabled: false, configured: false }));
  writeLedger([]);
  useDeliverables.getState().reset();
  useFieldDrafts.getState().reset();
  useSolutionDrafts.getState().reset();
  useStepBriefs.getState().reset();
  useOverview.getState().reset();
  useProcessEdits.getState().reset();
  useProjectDataDrafts.getState().reset();
  useAnalyses.getState().reset();
  useDiagnosisDrafts.getState().reset();
  useTaskDrafts.getState().reset();
  useCatalogImport.getState().reset();
  useDecisionReviews.getState().reset();
});

describe('FR-411: decision drafts in the all-step batch', () => {
  it('asks once more for an answer with figures, reports an issue that still fails, and keeps the others', async () => {
    const ctx = context();
    const job = createBatchPlan(ctx, 'ja', 'internal', 'demo', useOverview.getState().value).find((item) => item.kind === 'decision')!;
    if (job.kind !== 'decision') throw new Error('no decision job');
    expect(job.targets.length).toBeGreaterThan(1);
    const [bad, retried] = job.targets;
    setRuntimeSettingsProvider(() => ({ provider: 'foundry', liveEnabled: true, sendConsent: true, configured: true }));
    const stages: string[] = [];
    setLiveTransport(async (call) => {
      stages.push(call.stage ?? '');
      const withFigure = JSON.stringify({ ...JSON.parse(decisionAnswer), outlook: '損失は 90% になる' });
      if (call.stage === `decision:${bad!.issueId}`) return { text: withFigure, inputTokens: 10, outputTokens: 10 };
      if (call.stage === `decision:${retried!.issueId}` && stages.filter((s) => s === call.stage).length === 1) return { text: 'not JSON', inputTokens: 10, outputTokens: 10 };
      return { text: decisionAnswer, inputTokens: 10, outputTokens: 10 };
    });
    const result = await runBatchJob(job, new AbortController().signal);
    if (result.kind !== 'decision') throw new Error('wrong result');
    expect(stages.filter((s) => s === `decision:${bad!.issueId}`)).toHaveLength(2);
    expect(stages.filter((s) => s === `decision:${retried!.issueId}`)).toHaveLength(2);
    expect(result.failed).toEqual([{ name: bad!.name, message: expect.stringContaining('数') }]);
    expect(result.drafts.map((d) => d.issueId)).toEqual(job.targets.slice(1).map((t) => t.issueId));
    saveBatchResult(job, result, ctx, 'internal', 'foundry');
    const reviews = useDecisionReviews.getState().value.reviews;
    expect(reviews[bad!.issueId]).toBeUndefined();
    expect(reviews[retried!.issueId]?.fromDraft).toContain('switchWhen');
  });

  it('skips the job in a diff update when every shareable issue is already filled, and stops on a consent problem', async () => {
    const ctx = context();
    const all = createBatchPlan(ctx, 'ja', 'internal', 'demo', useOverview.getState().value).find((item) => item.kind === 'decision')!;
    if (all.kind !== 'decision') throw new Error('no decision job');
    const fields = JSON.parse(decisionAnswer) as Record<string, string>;
    useDecisionReviews.getState().set({ reviews: Object.fromEntries(all.targets.map((t) => [t.issueId, { fields }])) });
    expect(createBatchPlan(ctx, 'ja', 'internal', 'demo', useOverview.getState().value, 'diff').find((item) => item.kind === 'decision')?.skipped).toBe(true);
    setRuntimeSettingsProvider(() => ({ provider: 'foundry', liveEnabled: true, sendConsent: false, configured: true }));
    const calls: LiveCall[] = [];
    setLiveTransport(async (call) => { calls.push(call); return { text: decisionAnswer, inputTokens: 1, outputTokens: 1 }; });
    await expect(runBatchJob(all, new AbortController().signal)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});

describe('all-step drafts', () => {
  it('repairs an invalid workflow response during the workflow batch job', async () => {
    const ctx = context();
    const job = createBatchPlan(ctx, 'ja', 'internal', 'demo', useOverview.getState().value).find((item) => item.kind === 'workflow')!;
    setRuntimeSettingsProvider(() => ({ provider: 'copilotSdk', liveEnabled: true, sendConsent: true, configured: true }));
    const stages: string[] = [];
    setLiveTransport(async (call) => {
      stages.push(call.stage ?? '');
      if (call.stage === 'workflow') {
        const answer = workflowAnswer(call.prompt);
        const workflow = { ...answer.workflow, parties: [{ ...answer.workflow.parties![0], kind: 'employee' }, ...answer.workflow.parties!.slice(1)] };
        return { text: JSON.stringify({ workflow }), inputTokens: 10, outputTokens: 10 };
      }
      if (call.stage === 'workflow-repair-1') return { text: 'not JSON', inputTokens: 10, outputTokens: 10 };
      expect(call.prompt).toContain('previousCorrectionError');
      return { text: JSON.stringify({ fixes: [{ path: ['parties', 0, 'kind'], value: 'customer' }] }), inputTokens: 10, outputTokens: 10 };
    });
    const result = await runBatchJob(job, new AbortController().signal);
    expect(result.kind).toBe('workflow');
    expect(stages).toEqual(['workflow', 'workflow-repair-1', 'workflow-repair-2']);
  });

  it.each<Provider>(['foundry', 'copilotSdk'])('generates and saves all jobs via %s without applying them', async (provider) => {
    useStrategy.getState().set(emptyStrategy());
    const field = { text: '人が入力した成果物', author: 'human' as const, updatedAt: '2026-11-09T00:00:00Z' };
    const signOff = { at: '2026-11-09T00:00:00Z', by: '担当者' };
    const approved = { text: '承認済み', mock: false, at: signOff.at, by: signOff.by };
    const firstTodo = STEP_DEFS.asis.todos[0]!.id;
    const data = setSignOff(setField(emptyDeliverables(), 'asis', 'problem', field), 'asis-field', signOff);
    data.recommendations = { [`internal:${firstTodo}`]: { approved } };
    useDeliverables.getState().set(data);
    const ctx = context();
    const jobs = createBatchPlan(ctx, 'ja', 'internal', 'demo', useOverview.getState().value);
    const solutions = ctx.pack.pack.entities.filter((e) => e.kind === 'solution').map((e) => e.id);
    expect(jobs).toHaveLength(16 + solutions.length);
    expect(jobs.filter((job) => job.kind === 'fields').map((job) => job.step)).toEqual(IMPROVEMENT_STEPS);
    expect(jobs.filter((job) => job.kind === 'brief').map((job) => job.step)).toEqual(IMPROVEMENT_STEPS);
    expect(jobs.at(0)?.kind).toBe('workflow');
    expect(jobs.at(11)?.kind).toBe('strategy');
    expect(jobs.slice(12, -4).map((job) => (job.kind === 'solution' ? job.solutionId : job.kind))).toEqual(solutions);
    expect(jobs.slice(-4).map((job) => job.kind)).toEqual(['diagnosis', 'decision', 'tasks', 'projectData']);
    const decisionJob = jobs.find((job) => job.kind === 'decision')!;
    const decisionTargets = decisionJob.kind === 'decision' ? decisionJob.targets : [];
    expect(decisionTargets.length).toBeGreaterThan(0);

    setRuntimeSettingsProvider(() => ({ provider, liveEnabled: true, sendConsent: true, configured: true }));
    const calls: LiveCall[] = [];
    setLiveTransport(async (call) => {
      calls.push(call);
      return { text: response(call, ctx), inputTokens: 10, outputTokens: 10 };
    });
    const signal = new AbortController().signal;
    for (const job of jobs) {
      writeLedger([]);
      const result = await runBatchJob(job, signal);
      saveBatchResult(job, result, ctx, 'internal', provider);
    }

    // D-44: asis (22 sections) is drafted as separate fields and tasks calls, so there is one call more than jobs.
    // FR-376: the task phase's calls are tagged tasks:<todo> and counted separately.
    const before = calls.filter((call) => !call.stage?.startsWith('tasks:') && !call.stage?.startsWith('projectData:') && !call.stage?.startsWith('decision:'));
    expect(before.map((call) => call.provider)).toEqual(Array(14 + solutions.length).fill(provider));
    expect(calls.every((call) => call.provider === provider)).toBe(true);
    expect(before.filter((call) => call.use === 'deliverableDraft').map((call) => call.stage))
      .toEqual(['workflow', 'fields-asis:fields', 'fields-asis:tasks', 'fields-tobe', 'fields-kpi', 'fields-solution', 'fields-deliverable', 'diagnosis']);
    // FR-411: one call per shareable issue, each saved as an unconfirmed Copilot suggestion on the decision screen.
    expect(calls.filter((call) => call.stage?.startsWith('decision:')).map((call) => call.stage))
      .toEqual(decisionTargets.map((target) => `decision:${target.issueId}`));
    const decisions = useDecisionReviews.getState().value.reviews;
    for (const target of decisionTargets) {
      expect(decisions[target.issueId]?.fields).toMatchObject({ reason: '手間を比べる', reviewMeasure: '経過時間' });
      expect(decisions[target.issueId]?.fromDraft).toContain('reason');
    }
    // FR-385: the diagnosis is a draft covering every candidate issue, not confirmed data.
    const diagnosis = useDiagnosisDrafts.getState().value.internal;
    expect(diagnosis).toMatchObject({ mock: false, lang: 'ja', placeholders: [] });
    expect(Object.keys(diagnosis!.issues).sort()).toEqual(diagnosisContext(ctx, 'ja').issues.map((i) => i.id).sort());
    expect(useDeliverables.getState().value.framings).toBeUndefined();
    expect(useProcessEdits.getState().value).toBeNull();
    expect(useProjectDataDrafts.getState().value.find((d) => d.area === 'process')?.patch?.workflow).toBeDefined();
    expect(useProjectDataDrafts.getState().value.filter((d) => d.area === 'analysis').length).toBeGreaterThan(0);
    expect(calls.filter((call) => call.use === 'solutionDraft')).toHaveLength(solutions.length);
    const solutionDrafts = useSolutionDrafts.getState().value;
    for (const id of solutions) expect(solutionDrafts[`internal:${id}`]).toMatchObject({ mock: false, lang: 'ja' });
    expect(useStrategy.getState().value).toEqual(emptyStrategy()); // drafts only: the type and the documents wait for approval
    const taskDrafts = useTaskDrafts.getState().value;
    expect(Object.keys(taskDrafts).length).toBeGreaterThan(0);
    expect(taskDrafts['internal:asis-field']).toBeUndefined(); // already signed off
    expect(taskDrafts['internal:define-agree']?.ops[0]).toMatchObject({ op: 'signOff', todoId: 'define-agree' });
    const saved = useDeliverables.getState().value;
    expect(saved.docs.asis?.problem).toEqual(field);
    expect(saved.signOffs['asis-field']).toEqual(signOff);
    expect(saved.recommendations?.[`internal:${firstTodo}`]?.approved).toEqual(approved);
    expect(saved.recommendations?.[`internal:${firstTodo}`]?.draft?.text).toContain('推奨: 検証');
    for (const step of IMPROVEMENT_STEPS) {
      expect(Object.keys(useFieldDrafts.getState().value[`internal:${step}`]!.fields)).toHaveLength(STEP_DEFS[step].fields.length);
      expect(useStepBriefs.getState().value[`internal:${step}`]).toMatchObject({ mode: 'live', lang: 'ja' });
    }
    const overview = useOverview.getState().value;
    expect(overview.draft).toMatchObject({ provider, audience: 'internal' });
    expect(overview.draft?.baseline).toBe(overviewBaseline({ ...ctx, deliverables: saved }, overview));
  });

  it('filters confidential names and numbers from every external request and uses the same brief as the screen', () => {
    const pack = structuredClone(samplePack);
    const privateKpi = pack.entities.find((entity) => entity.id === 'kpi-engagement');
    if (!privateKpi || privateKpi.kind !== 'kpi') throw new Error('Missing fixture KPI');
    privateKpi.classification = 'internal';
    privateKpi.name = { ja: '秘密指標名', en: 'private metric name' };
    privateKpi.current = 987654321;
    const sourcePrivateKpi = pack.entities.find((entity) => entity.id === 'kpi-dso');
    if (!sourcePrivateKpi || sourcePrivateKpi.kind !== 'kpi') throw new Error('Missing fixture KPI');
    sourcePrivateKpi.name = { ja: '非公開資料由来の指標', en: 'private-source metric' };
    sourcePrivateKpi.current = 876543219;
    const publicIssue = pack.entities.find((entity) => entity.id === 'issue-quality');
    if (!publicIssue || publicIssue.kind !== 'issue') throw new Error('Missing fixture issue');
    publicIssue.causeIds.push('cause-tacit-knowledge');
    const ctx = context(pack);
    ctx.objectives = [{ id: 'private-objective', text: '秘密目標' }];
    ctx.deliverables = setField(ctx.deliverables, 'asis', 'problem', { text: '秘密の文章', author: 'human', updatedAt: '2026-11-09' });
    const jobs = createBatchPlan(ctx, 'ja', 'external', 'demo', { objectiveIssues: [] });
    expect(jobs.some((job) => job.kind === 'projectData' || job.kind === 'workflow')).toBe(false);
    expect(jobs.some((job) => job.kind === 'solution' && job.solutionId === 'sol-knowledge-copilot')).toBe(false);
    const sent = jobs.map((job) => `${job.request.prompt}\n${toPromptContext(selectOutbound(job.request.entities ?? [], ctx.pack.byId), 'ja')}`).join('\n');
    for (const secret of ['秘密指標名', 'private metric name', '987654321', '非公開資料由来の指標', 'private-source metric', '876543219', '秘密目標', '秘密の文章', 'src-interview', 'cause-tacit-knowledge', 'person-suzuki-fumiko']) {
      expect(sent).not.toContain(secret);
    }
    for (const job of jobs) {
      if (job.kind !== 'brief') continue;
      const safe = stepBriefContext(ctx, 'external');
      expect(job.brief.hash).toBe(buildStepBrief(stepDashboard(job.step, safe), safe, 'ja', 'external').hash);
    }
  });

  it('retries only uncovered ids, keeps malformed and source-only items pending, and never changes source stores', async () => {
    const ctx = { ...context(), analysis: { analyses: [], activeId: null } };
    const targets = projectDataTargets(ctx, 'ja');
    const [one, two, three] = targets.filter((target) => target.area === 'analysis');
    const requiredSource = targets.find((target) => target.id === 'bizanalysis:mining:source')!;
    const requests: string[] = [];
    setRuntimeSettingsProvider(() => ({ provider: 'copilotSdk', liveEnabled: true, sendConsent: true, configured: true }));
    setLiveTransport(async (call) => {
      requests.push(call.prompt);
      const items = requests.length === 1 ? [
        { id: one!.id, patch: { text: '検証可能な仮説', score: 3, weight: 1 }, note: '担当者に照会', sourceIds: ['invented-source'] },
        { id: two!.id, patch: { text: '尺度外', score: 9, weight: 1 }, note: '調査票を確認' },
        { id: 'unexpected-id', patch: { text: '対象外', score: 3, weight: 1 }, note: '無視' },
      ] : [{ id: two!.id, patch: { text: '修正した仮説', score: 4, weight: 1 }, note: '修正案' }];
      return { text: JSON.stringify({ items }), inputTokens: 10, outputTokens: 10 };
    });
    const before = useAnalyses.getState().value;
    const pending = [one!, two!, three!, requiredSource];
    const result = await runProjectDataDraft(projectDataRequest('ja', 'demo'), ctx, { pending, kept: [] }, new AbortController().signal);
    expect(requests).toHaveLength(2);
    expect(requests[1]).not.toContain(JSON.stringify(one!.id));
    expect(requests[1]).toContain(JSON.stringify(two!.id));
    expect(requests.every((prompt) => !prompt.includes(JSON.stringify(requiredSource.id)))).toBe(true);
    const people = ctx.pack.pack.entities.filter((e) => e.kind === 'person');
    expect(people.length).toBeGreaterThan(0);
    expect(requests.every((prompt) => people.every((person) => !prompt.includes(JSON.stringify(person.id))))).toBe(true);
    expect(result.drafts.map((d) => [d.id, d.patch?.score ?? null])).toEqual([[one!.id, 3], [two!.id, 4], [three!.id, null], [requiredSource.id, null]]);
    expect(result.drafts[0]?.sourceIds).toEqual([]);
    saveProjectDataDrafts(result.drafts, () => true);
    saveProjectDataDrafts([dataDraft(one!, 'en')], () => false);
    const next = planProjectData(ctx, 'ja', true, targets);
    expect(next.kept.map((d) => d.id)).toEqual([one!.id, two!.id, requiredSource.id]);
    expect(next.pending.some((target) => target.id === three!.id)).toBe(true);
    expect(useAnalyses.getState().value).toEqual(before);
  });

  it('checks for intervening edits and confirms an edited analysis value in the native store', async () => {
    const pack = activatePack(samplePack);
    useSettings.setState({ lang: 'ja', audience: 'internal' });
    useAnalyses.getState().set({ analyses: [], activeId: null });
    const ctx = { ...context(), pack, analysis: useAnalyses.getState().value };
    const target = projectDataTargets(ctx, 'ja', false).find((row) => row.area === 'analysis')!;
    const saved = dataDraft(target, 'ja');
    saveProjectDataDrafts([saved], () => true);
    const edit = { text: '担当者が確認した観察', score: 2, weight: 1 };
    await expect(approveProjectDataDraft(saved, { ...target, baseline: 'newer value' }, 'demo', pack, edit)).rejects.toThrow();
    await expect(approveProjectDataDraft(saved, target, 'demo', pack, { ...edit, score: -1 })).rejects.toThrow();
    expect(useAnalyses.getState().value.analyses).toHaveLength(0);
    await approveProjectDataDraft(saved, target, 'demo', pack, edit);
    expect(useAnalyses.getState().value.analyses[0]?.items).toEqual([expect.objectContaining({ ...edit, author: 'human' })]);
    expect(useProjectDataDrafts.getState().value).toEqual([]);
  });

  it('keeps the Copilot label on an analysis value approved without editing', async () => {
    const pack = activatePack(samplePack);
    useSettings.setState({ lang: 'ja', audience: 'internal' });
    useAnalyses.getState().set({ analyses: [], activeId: null });
    const ctx = { ...context(), pack, analysis: useAnalyses.getState().value };
    const target = projectDataTargets(ctx, 'ja', false).find((row) => row.area === 'analysis')!;
    const proposal = { text: 'Copilotの仮説', score: 3, weight: 1 };
    const saved = dataDraft(target, 'ja', { id: target.id, note: '担当者に照会', patch: proposal, sourceIds: [] });
    saveProjectDataDrafts([saved], () => true);
    await approveProjectDataDraft(saved, target, 'demo', pack);
    expect(useAnalyses.getState().value.analyses[0]?.items).toEqual([expect.objectContaining({ ...proposal, author: 'ai' })]);
  });

  it('keeps recorded workflow measurements when confirming a structural draft', async () => {
    const pack = activatePack(samplePack);
    useSettings.setState({ lang: 'ja', audience: 'internal' });
    const workflow = workflowAnswer('\n\n{"existing":null,"lang":"ja"}').workflow;
    const measurement = {
      worker: 'Fixture reviewer', periodStart: '2026-11-01', periodEnd: '2026-11-09', fetchedAt: '2026-11-09',
      timeZone: 'Asia/Tokyo', coverage: 'partial' as const, warnings: ['Incomplete period'], records: [], sources: [],
      categories: [{ name: 'Intake', description: 'Verified work log', stageId: 'stage-test', measuredMinutes: 18, estimatedMinutes: 0, calendarMinutes: 0, emailCount: 0, chatCount: 0, sharePct: 100 }],
    };
    saveWorkflow({ ...workflow, measurement });
    const target = workflowTarget({ ...context(), pack }, 'ja');
    const proposal = { ...workflow, title: '工程案', measurement: { ...measurement, categories: [] } };
    const draft = dataDraft(target, 'ja', { id: target.id, note: '確認済み', patch: { workflow: proposal }, sourceIds: [] });
    saveProjectDataDrafts([draft], () => true);
    await approveProjectDataDraft(draft, target, 'demo', pack);
    expect(effectiveWorkflow(useProcessEdits.getState().value).workflow).toMatchObject({ title: '工程案', measurement });
  });

  it('keeps a catalog conflict open until it is resolved without discarding unrelated metadata edits', async () => {
    const pack = activatePack(samplePack);
    useSettings.setState({ lang: 'ja', audience: 'internal' });
    const ctx = { ...context(), pack };
    const entity = deriveDataModel(ctx.useCases, pack).entities.find((e) => e.id === 'de-customer')!;
    const catalog = { fileName: 'verified-schema.json', importedAt: '2026-11-09T00:00:00Z', items: [{ id: entity.id, name: '旧顧客台帳', columns: ['legacy'] }] };
    useCatalogImport.getState().set(catalog);
    const getTarget = () => projectDataTargets(ctx, 'ja', false).find((row) => row.id === `catalog:difference:${entity.id}`);
    const draft = dataDraft(getTarget()!, 'ja');
    saveProjectDataDrafts([draft], () => true);
    useCatalogImport.getState().set({ ...catalog, items: [{ ...catalog.items[0]!, owner: 'データ管理部' }] });
    const name = loc(entity.name, 'ja');
    await expect(approveProjectDataDraft(draft, getTarget(), 'demo', pack, { name, columns: [] })).rejects.toThrow('不一致が残っています');
    await expect(approveProjectDataDraft(draft, getTarget(), 'demo', pack, { name, columns: ['still-wrong'] })).rejects.toThrow('不一致が残っています');
    expect(useProjectDataDrafts.getState().value).toHaveLength(1);
    await approveProjectDataDraft(draft, getTarget(), 'demo', pack, { name, columns: entity.columns.filter((c) => c.source === 'pack').map((c) => c.name) });
    expect(getTarget()).toBeUndefined();
    expect(useCatalogImport.getState().value?.items[0]).toMatchObject({ name, owner: 'データ管理部' });
  });

  it('D-68: a diff update sends only the missing sections and keeps every existing input, approval and draft', async () => {
    const [human, drafted, ...open] = STEP_DEFS.asis.fields.map((f) => f.id);
    const [approvedTodo, draftedTodo, ...openTodos] = STEP_DEFS.asis.todos.map((todo) => todo.id);
    const at = '2026-11-09T00:00:00Z';
    const data = setField(emptyDeliverables(), 'asis', human!, { text: '人が入力した成果物', author: 'human', updatedAt: at });
    data.recommendations = {
      [`internal:${approvedTodo}`]: { approved: { text: '承認済み', mock: false, at, by: '担当者' } },
      [`internal:${draftedTodo}`]: { draft: { text: '既存のタスク案', mock: false, at } },
      // A tobe step fully drafted in Japanese: nothing is missing, so its job is skipped.
      ...Object.fromEntries(STEP_DEFS.tobe.todos.map((todo) => [`internal:${todo.id}`, { draft: { text: '案', mock: false, at } }])),
    };
    useDeliverables.getState().set(data);
    useFieldDrafts.getState().set({
      'internal:asis': { fields: { [drafted!]: '既存のドラフト' }, lang: 'ja', at, fills: [] },
      'internal:tobe': { fields: Object.fromEntries(STEP_DEFS.tobe.fields.map((f) => [f.id, '既存'])), lang: 'ja', at },
      // A draft in another language is missing: the kpi step is written again in full.
      'internal:kpi': { fields: Object.fromEntries(STEP_DEFS.kpi.fields.map((f) => [f.id, 'old'])), lang: 'en', at },
    });
    const ctx = context();
    const full = createBatchPlan(ctx, 'ja', 'internal', 'demo', useOverview.getState().value, 'full');
    expect(full.some((job) => job.skipped)).toBe(false);
    const diff = createBatchPlan(ctx, 'ja', 'internal', 'demo', useOverview.getState().value, 'diff');
    expect(diff.map((job) => job.kind)).toEqual(full.map((job) => job.kind));
    const fieldsJob = (step: ImprovementStep) => diff.find((job) => job.kind === 'fields' && job.step === step)!;
    expect(fieldsJob('tobe').skipped).toBe(true);
    expect(fieldsJob('kpi').skipped).toBeUndefined();
    const kpi = fieldsJob('kpi');
    if (kpi.kind !== 'fields') throw new Error('kpi job');
    expect(kpi.input.diff?.units).toHaveLength(STEP_DEFS.kpi.fields.length + STEP_DEFS.kpi.todos.length);
    const asis = fieldsJob('asis');
    if (asis.kind !== 'fields') throw new Error('asis job');
    expect(asis.input.diff?.units).toEqual([...open, ...openTodos.map((id) => `task-${id}`)]);

    setRuntimeSettingsProvider(() => ({ provider: 'foundry', liveEnabled: true, sendConsent: true, configured: true }));
    const calls: LiveCall[] = [];
    setLiveTransport(async (call) => {
      calls.push(call);
      return { text: response(call, ctx), inputTokens: 10, outputTokens: 10 };
    });
    const result = await runBatchJob(asis, new AbortController().signal);
    saveBatchResult(asis, result, ctx, 'internal', 'foundry');
    // 22 sections minus 4 present: still over the split size, so fields and tasks are separate calls, each with the present text.
    expect(calls.map((call) => call.stage)).toEqual(['fields-asis:fields', 'fields-asis:tasks']);
    for (const call of calls) {
      expect(call.prompt).toContain('Existing sections');
      expect(call.prompt).toContain('既存のドラフト');
      expect(call.prompt).toContain('既存のタスク案');
      expect(call.prompt).not.toContain(`### ${human}\n`);
      expect(call.prompt).not.toContain(`### ${drafted}\n`);
    }
    const saved = useFieldDrafts.getState().value['internal:asis']!;
    expect(saved.fields[drafted!]).toBe('既存のドラフト');
    expect(saved.fields[human!]).toBeUndefined();
    expect(Object.keys(saved.fields).sort()).toEqual([drafted!, ...open].sort());
    const recs = useDeliverables.getState().value.recommendations!;
    expect(recs[`internal:${approvedTodo}`]).toEqual({ approved: { text: '承認済み', mock: false, at, by: '担当者' } });
    expect(recs[`internal:${draftedTodo}`]?.draft?.text).toBe('既存のタスク案');
    for (const id of openTodos) expect(recs[`internal:${id}`]?.draft?.text).toContain('推奨: 検証');
    expect(useDeliverables.getState().value.docs.asis?.[human!]?.text).toBe('人が入力した成果物');

    // Nothing is missing any more: a new diff plan skips the step; a full update writes all of it again.
    const after = { ...ctx, deliverables: useDeliverables.getState().value };
    expect(createBatchPlan(after, 'ja', 'internal', 'demo', useOverview.getState().value, 'diff').find((job) => job.kind === 'fields' && job.step === 'asis')?.skipped).toBe(true);
    const again = createBatchPlan(after, 'ja', 'internal', 'demo', useOverview.getState().value, 'full').find((job) => job.kind === 'fields' && job.step === 'asis')!;
    expect(again.kind === 'fields' && again.input.diff).toBeUndefined();
  });

  it('D-68: a diff update skips a brief drafted on the current data and keeps the other audience task drafts', async () => {
    const ctx = context();
    setRuntimeSettingsProvider(() => ({ provider: 'foundry', liveEnabled: true, sendConsent: true, configured: true }));
    setLiveTransport(async (call) => ({ text: response(call, ctx), inputTokens: 10, outputTokens: 10 }));
    const brief = createBatchPlan(ctx, 'ja', 'internal', 'demo', useOverview.getState().value).find((job) => job.kind === 'brief' && job.step === 'tobe')!;
    saveBatchResult(brief, await runBatchJob(brief, new AbortController().signal), ctx, 'internal', 'foundry');
    const briefs = (mode: 'diff' | 'full', lang: 'ja' | 'en' = 'ja') => createBatchPlan(ctx, lang, 'internal', 'demo', useOverview.getState().value, mode)
      .filter((job) => job.kind === 'brief' && job.skipped).map((job) => job.kind === 'brief' && job.step);
    expect(briefs('diff')).toEqual(['tobe']);
    expect(briefs('full')).toEqual([]);
    expect(briefs('diff', 'en')).toEqual([]); // a brief in another language is missing

    // The task phase: a full update replaces this audience's drafts, a diff update adds to them.
    const tasks = (mode: 'diff' | 'full') => createBatchPlan(ctx, 'ja', 'internal', 'demo', useOverview.getState().value, mode).find((job) => job.kind === 'tasks')!;
    const kept = { todoId: 'define-agree', step: 'asis' as const, lang: 'ja' as const, at: '2026-11-09T00:00:00Z', ops: [{ op: 'signOff' as const, todoId: 'define-agree', text: 'ok' }], states: {}, rationale: 'r' };
    const result = { kind: 'tasks' as const, drafts: [{ ...kept, todoId: 'asis-field' }], failed: [] };
    useTaskDrafts.getState().set({ 'internal:define-agree': kept });
    saveBatchResult(tasks('diff'), result as never, ctx, 'internal', 'foundry');
    expect(Object.keys(useTaskDrafts.getState().value).sort()).toEqual(['internal:asis-field', 'internal:define-agree']);
    useTaskDrafts.getState().set({ 'internal:define-agree': kept });
    saveBatchResult(tasks('full'), result as never, ctx, 'internal', 'foundry');
    expect(Object.keys(useTaskDrafts.getState().value)).toEqual(['internal:asis-field']);
  });

  it('omits strategy only when no relevant source data exists', () => {
    const ctx = context({ ...samplePack, entities: [] });
    ctx.kpi = { kpis: [], okrs: [] };
    ctx.objectives = [];
    expect(createBatchPlan(ctx, 'ja', 'internal', 'demo', { objectiveIssues: [] }).map((job) => job.kind))
      .toEqual(['workflow', ...Array(5).fill(['fields', 'brief']).flat(), 'tasks', 'projectData']);
  });

  it('surfaces failures and incomplete live results without saving a mock', async () => {
    const ctx = context();
    const jobs = createBatchPlan(ctx, 'ja', 'internal', 'demo', { objectiveIssues: [] });
    setRuntimeSettingsProvider(() => ({ provider: 'foundry', liveEnabled: true, sendConsent: true, configured: true }));
    setLiveTransport(vi.fn().mockRejectedValue(new Error('offline')));
    await expect(runBatchJob(jobs.find((j) => j.kind === 'fields')!, new AbortController().signal)).rejects.toThrow('offline');
    expect(useFieldDrafts.getState().value).toEqual({});
    writeLedger([]);
    setLiveTransport(async () => ({ text: '### answer\n不完全', inputTokens: 10, outputTokens: 10 }));
    await expect(runBatchJob(jobs.find((j) => j.kind === 'brief')!, new AbortController().signal)).rejects.toThrow('必要な項目がありません');
    expect(useStepBriefs.getState().value).toEqual({});
  });

  it('D-44: an answer cut off at the output cap is retried — a deliverable as separate fields and tasks calls', async () => {
    const ctx = context();
    const jobs = createBatchPlan(ctx, 'ja', 'internal', 'demo', { objectiveIssues: [] });
    setRuntimeSettingsProvider(() => ({ provider: 'foundry', liveEnabled: true, sendConsent: true, configured: true }));
    const cutOff = () => Object.assign(new Error('relay 502 outputLimit'), { status: 502, code: 'outputLimit', usage: { inputTokens: 900, outputTokens: 32_000, reasoningTokens: 32_000 } });
    const calls: LiveCall[] = [];
    let failNext = true;
    setLiveTransport(async (call) => {
      calls.push(call);
      if (failNext) { failNext = false; throw cutOff(); }
      return { text: response(call, ctx), inputTokens: 10, outputTokens: 10 };
    });
    const tobe = jobs.find((job) => job.kind === 'fields' && job.step === 'tobe')!;
    const result = await runBatchJob(tobe, new AbortController().signal);
    expect(result.kind === 'fields' && Object.keys(result.fields)).toHaveLength(STEP_DEFS.tobe.fields.length);
    expect(calls.map((call) => call.stage)).toEqual(['fields-tobe', 'fields-tobe:fields', 'fields-tobe:tasks']);
    expect(calls[1]!.prompt).toContain('This call covers only the fields');
    expect(calls[2]!.prompt).toContain('This call covers only the tasks');
    // The cut-off answer is billed, so the ledger keeps its reported tokens.
    expect(readLedger().find((entry) => entry.failed)).toMatchObject({ use: 'deliverableDraft', failed: 'outputLimit', inputTokens: 900, outputTokens: 32_000, stage: 'fields-tobe' });

    writeLedger([]);
    calls.length = 0;
    failNext = true;
    const brief = jobs.find((job) => job.kind === 'brief' && job.step === 'tobe')!;
    await expect(runBatchJob(brief, new AbortController().signal)).resolves.toMatchObject({ kind: 'brief' });
    expect(calls).toHaveLength(2);

    writeLedger([]);
    calls.length = 0;
    setLiveTransport(async (call) => { calls.push(call); throw cutOff(); });
    await expect(runBatchJob(brief, new AbortController().signal)).rejects.toThrow('outputLimit');
    expect(calls).toHaveLength(2);
    writeLedger([]);
    calls.length = 0;
    setLiveTransport(async (call) => { calls.push(call); throw Object.assign(new Error('relay 502 providerError'), { status: 502, code: 'providerError' }); });
    await expect(runBatchJob(brief, new AbortController().signal)).rejects.toThrow('providerError');
    expect(calls).toHaveLength(1);
  });

  it('reports the actual split calls and the output-limit retry in order', async () => {
    const ctx = context();
    const jobs = createBatchPlan(ctx, 'ja', 'internal', 'demo', { objectiveIssues: [] });
    const asis = jobs.find((job) => job.kind === 'fields' && job.step === 'asis')!;
    const tobe = jobs.find((job) => job.kind === 'fields' && job.step === 'tobe')!;
    setRuntimeSettingsProvider(() => ({ provider: 'foundry', liveEnabled: true, sendConsent: true, configured: true }));
    let failNext = false;
    setLiveTransport(async (call) => {
      if (failNext) {
        failNext = false;
        throw Object.assign(new Error('outputLimit'), { code: 'outputLimit' });
      }
      return { text: response(call, ctx), inputTokens: 10, outputTokens: 10 };
    });
    const signal = new AbortController().signal;
    const progress: BatchJobProgress[] = [];
    await runBatchJob(asis, signal, (phase) => progress.push(phase));
    expect(progress).toEqual([
      { activity: 'fields', part: { current: 1, total: 2 }, retry: false },
      { activity: 'tasks', part: { current: 2, total: 2 }, retry: false },
    ]);

    progress.length = 0;
    failNext = true;
    await runBatchJob(tobe, signal, (phase) => progress.push(phase));
    expect(progress).toEqual([
      { activity: 'generate', retry: false },
      { activity: 'fields', part: { current: 1, total: 2 }, retry: true },
      { activity: 'tasks', part: { current: 2, total: 2 }, retry: true },
    ]);
  });

  it('waits for the latest ledger or attempt and cancels waiting', async () => {
    const now = Date.now();
    const interval = PER_USE_LIMITS.explain?.minIntervalMs;
    if (interval === undefined) throw new Error('Missing fixture interval');
    writeLedger([{ at: new Date(now - 2000).toISOString(), use: 'explain', inputTokens: 1, outputTokens: 1 }]);
    expect(batchIntervalMs('explain', new Map(), now)).toBe(interval - 2000);
    expect(batchIntervalMs('explain', new Map([['explain', now - 1000]]), now)).toBe(interval - 1000);
    const abort = new AbortController();
    const waiting = waitForBatchInterval(interval, abort.signal);
    abort.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('overlaps independent drafts without starting dependent work until all prerequisite saves finish', async () => {
    const jobs = createBatchPlan(context(), 'ja', 'internal', 'demo', useOverview.getState().value)
      .filter((job) => job.kind === 'tasks' || (job.kind === 'fields' || job.kind === 'brief') && ['asis', 'tobe'].includes(job.step));
    const ids = new Set(jobs.map(batchJobId));
    expect(ids.size).toBe(5);
    vi.useFakeTimers();
    try {
      const start = Date.now();
      const started = new Map<string, number>();
      const finished = new Map<string, number>();
      const done = runBatchQueue(jobs, new AbortController().signal, async (job) => {
        started.set(batchJobId(job), Date.now() - start);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        finished.set(batchJobId(job), Date.now() - start);
      }, 2);
      await vi.advanceTimersByTimeAsync(3000);
      await done;
      expect(started.get('fields-asis')).toBe(0);
      expect(started.get('brief-asis')).toBe(0);
      expect(started.get('tasks')).toBeGreaterThanOrEqual(Math.max(finished.get('fields-asis')!, finished.get('fields-tobe')!));
      expect(Date.now() - start).toBe(3000); // Five sequential 1-second jobs take 5000 ms.
    } finally { vi.useRealTimers(); }
  });

  it('D-41: runs at any time — no daily count, interval or input-size limit on any batch job', async () => {
    const ctx = context();
    const jobs = createBatchPlan(ctx, 'ja', 'internal', 'demo', useOverview.getState().value);
    const uses = [...new Set(jobs.map((job) => job.request.use))];
    expect(uses.sort()).toEqual(['deliverableDraft', 'solutionDraft', 'stepBrief', 'strategyOverview']);
    // 100 calls of every use today, the last one a moment ago.
    const now = Date.now();
    writeLedger(uses.flatMap((use) => Array.from({ length: 100 }, (_, i) => ({ at: new Date(now - i * 10).toISOString(), use, inputTokens: 1, outputTokens: 1 }))));
    setRuntimeSettingsProvider(() => ({ provider: 'foundry', liveEnabled: true, sendConsent: true, configured: true }));
    const huge = 'あ'.repeat(300_000);
    for (const job of jobs) {
      expect(batchIntervalMs(job.request.use, new Map([[job.request.use, now]]), now)).toBe(0);
      expect(preflight(job.request).allowed).toBe(true);
      expect(preflight({ ...job.request, prompt: `${job.request.prompt}${huge}` }).reasons).toContain('inputTooLarge');
    }
    for (const job of jobs.filter((item) => item.request.use !== 'deliverableDraft' && item.request.use !== 'solutionDraft')) expect(job.request.timeoutMs).toBe(STEP_DRAFT_TIMEOUT_MS);
    setLiveTransport(async (call) => ({ text: response(call, ctx), inputTokens: 10, outputTokens: 10 }));
    const signal = new AbortController().signal;
    for (const job of jobs) saveBatchResult(job, await runBatchJob(job, signal), ctx, 'internal', 'foundry');
    expect(Object.keys(useFieldDrafts.getState().value)).toHaveLength(IMPROVEMENT_STEPS.length);
  });

  it('detects an independently changed saved draft', () => {
    const before = batchSourceStamp();
    useFieldDrafts.getState().set({ 'internal:asis': { fields: { problem: '他の作業' }, lang: 'ja', at: '2026-11-09' } });
    expect(batchSourceStamp()).not.toBe(before);
  });
});

describe('D-46: KPI/OKR drafts in the all-step batch', () => {
  const okr = {
    kpis: [
      { id: 'k-reach', name: 'Customer Reach', definition: 'FY27の顧客リーチ拡大', target: '10倍', unit: '倍', current: '未計測', period: 'FY27', sourceIds: [] },
      { id: 'k-wins', name: 'Platform Wins', definition: '最低5件', period: 'FY27', sourceIds: [] },
    ],
    objectives: [],
  };
  const savedProjects = useProjects.getState().projects;
  afterEach(() => {
    activatePack(samplePack, { kind: 'sample' });
    useProjects.setState({ projects: savedProjects });
    useKpiDrafts.getState().reset();
  });

  it('runs for the project\'s own pack: picks candidates, then estimates every empty field, and stores only drafts', async () => {
    const packData = { ...samplePack, extensions: { ...samplePack.extensions, okr } } as typeof samplePack;
    activatePack(packData, { kind: 'imported', projectId: 'pj-kpi' });
    useProjects.setState({ projects: [{ id: 'pj-kpi', companyId: '', brief: { purpose: '顧客接点の拡大' } } as never] });
    const ctx = context(packData);
    const jobs = createBatchPlan(ctx, 'ja', 'internal', 'pj-kpi', useOverview.getState().value);
    const job = jobs.find((j) => j.kind === 'kpiOkr');
    expect(job).toBeDefined();
    expect(createBatchPlan(ctx, 'ja', 'external', 'pj-kpi', useOverview.getState().value).some((j) => j.kind === 'kpiOkr')).toBe(false);

    setRuntimeSettingsProvider(() => ({ provider: 'foundry', liveEnabled: true, sendConsent: true, configured: true }));
    const calls: LiveCall[] = [];
    setLiveTransport(async (call) => {
      calls.push(call);
      if (call.prompt.includes('Mode: fill')) {
        const data = JSON.parse(call.prompt.split('\n')[2]!) as { kpis: { id: string; missing: string[] }[] };
        const value: Record<string, string> = { unit: '件', baseline: '0', current: '0', target: '5', deadline: '2027-06-30' };
        return { text: JSON.stringify({ kpis: data.kpis.map((k) => ({ id: k.id, fields: Object.fromEntries(k.missing.map((f) => [f, { value: value[f], why: '推定' }])) })), okrs: [] }), inputTokens: 1, outputTokens: 1 };
      }
      return { text: JSON.stringify({ kpis: [{ id: 'okr.kpi:k-reach', reason: '目的に合う' }, { id: 'okr.kpi:k-wins', reason: '目的に合う' }], okrs: [] }), inputTokens: 1, outputTokens: 1 };
    });
    const result = await runBatchJob(job!, new AbortController().signal);
    expect(calls.map((c) => c.use)).toEqual(['kpiOkrDraft', 'kpiOkrDraft']);
    expect(useKpiDrafts.getState().value.kpis).toHaveLength(0);
    saveBatchResult(job!, result, ctx, 'internal', 'foundry');
    const drafts = useKpiDrafts.getState().value.kpis;
    expect(drafts.map((d) => d.name)).toEqual(['Customer Reach', 'Platform Wins']);
    for (const d of drafts) expect(emptyKpiFields(d)).toEqual([]);
    expect(drafts[1]!.estimated).toMatchObject({ target: '推定', deadline: '推定' });
  });

  it('asks again while an answer leaves fields empty, then sets the rest provisionally so no field stays blank', async () => {
    const packData = { ...samplePack, extensions: { ...samplePack.extensions, okr } } as typeof samplePack;
    activatePack(packData, { kind: 'imported', projectId: 'pj-kpi' });
    useProjects.setState({ projects: [{ id: 'pj-kpi', companyId: '', brief: { purpose: '顧客接点の拡大' } } as never] });
    const ctx = context(packData);
    const job = createBatchPlan(ctx, 'ja', 'internal', 'pj-kpi', useOverview.getState().value).find((j) => j.kind === 'kpiOkr')!;
    setRuntimeSettingsProvider(() => ({ provider: 'foundry', liveEnabled: true, sendConsent: true, configured: true }));
    const fills: string[][] = [];
    setLiveTransport(async (call) => {
      if (!call.prompt.includes('Mode: fill')) {
        return { text: JSON.stringify({ kpis: [{ id: 'okr.kpi:k-reach', reason: '目的に合う' }, { id: 'okr.kpi:k-wins', reason: '目的に合う' }], okrs: [] }), inputTokens: 1, outputTokens: 1 };
      }
      const data = JSON.parse(call.prompt.split('\n')[2]!) as { kpis: { id: string; name: string; missing: string[] }[] };
      fills.push(data.kpis.flatMap((k) => k.missing.map((f) => `${k.name}.${f}`)));
      // Round 1 completes Customer Reach but answers Platform Wins with a period instead of a date; round 2 adds nothing.
      const answer = fills.length > 1 ? [] : data.kpis.map((k) => ({
        id: k.id,
        fields: k.name === 'Customer Reach'
          ? { baseline: { value: '1', why: '推定' }, current: { value: '1', why: '推定' }, deadline: { value: '2027-06-30', why: 'FY27 の期末' } }
          : { unit: { value: '件', why: '推定' }, deadline: { value: 'FY27', why: '日付でない' } },
      }));
      return { text: JSON.stringify({ kpis: answer, okrs: [] }), inputTokens: 1, outputTokens: 1 };
    });
    const result = await runBatchJob(job, new AbortController().signal);
    expect(fills).toEqual([
      ['Customer Reach.baseline', 'Customer Reach.current', 'Customer Reach.deadline', 'Platform Wins.unit', 'Platform Wins.baseline', 'Platform Wins.current', 'Platform Wins.target', 'Platform Wins.deadline'],
      ['Platform Wins.baseline', 'Platform Wins.current', 'Platform Wins.target', 'Platform Wins.deadline'],
    ]);
    expect(result).toMatchObject({ kind: 'kpiOkr', run: { fill: { rounds: 2, fields: 4, provisional: 4, remaining: 0 } } });
    saveBatchResult(job, result, ctx, 'internal', 'foundry');
    const wins = useKpiDrafts.getState().value.kpis.find((d) => d.name === 'Platform Wins')!;
    expect(emptyKpiFields(wins)).toEqual([]);
    expect(wins).toMatchObject({ unit: '件', baseline: '0', current: '0', target: '0', deadline: '2027-06-30' });
    expect(wins.estimated).toEqual({ unit: '推定' });
    expect(wins.provisional).toEqual({ baseline: 'baselineZero', current: 'currentBaseline', target: 'targetBaseline', deadline: 'deadlineSamePeriod' });
  });
});
