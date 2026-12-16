import { afterEach, describe, expect, it } from 'vitest';
import { setLiveTransport, setRuntimeSettingsProvider, writeLedger, type LiveCall } from '../src/ai/client.ts';
import { IMPROVEMENT_STEPS, type ImprovementStep } from '../src/state/projects.ts';
import { approveAllDrafts, planApproveAll } from '../src/modules/project/approveAllDrafts.ts';
import { createBatchPlan, runBatchJob, saveBatchResult } from '../src/modules/project/batchDraft.ts';
import { emptyDeliverables, normalizeDeliverables, setField, STEP_DEFS, type AppCheckContext } from '../src/modules/project/deliverables.ts';
import { liveCheckContext } from '../src/modules/project/deliverablesUi.tsx';
import { diagnosisMockAnswer, DIAGNOSIS_MARK, useDiagnosisDrafts } from '../src/modules/project/issueDiagnosis.ts';
import { useOverview } from '../src/modules/project/overviewModel.ts';
import { mockSolutionDraft } from '../src/modules/project/solutionDraft.ts';
import { useStepBriefs } from '../src/modules/project/stepBrief.ts';
import { useDeliverables, useFieldDrafts, useKpiDrafts, useProjectDataDrafts, useSolutionDrafts, useStrategy } from '../src/modules/project/stores.ts';
import { savedProjectDataDrafts } from '../src/modules/project/projectDataDrafts.ts';
import { emptyStrategy } from '../src/modules/project/strategy.ts';
import { normalizeTaskDrafts, useTaskDrafts } from '../src/modules/project/taskDrafts.ts';
import { effectiveWorkflow, useProcessEdits } from '../src/modules/process/store.ts';
import { workflowAnswer } from './fixtures/workflow.ts';

const taskText = ['事実・根拠: 事実', '不足情報: 要確認', '仮説: 仮説', '選択肢: 比較', '推奨: 検証', '理由: 根拠', '検証: 照合', '影響: 評価'].join('\n');
const decisionAnswer = JSON.stringify({ question: 'どれを選ぶか?', difference: '待ち時間の差', outlook: '遅れが続く', reason: '手間を比べる', switchWhen: '改善しなければ見直す', reviewMeasure: '経過時間' });

function response(call: LiveCall, ctx: AppCheckContext): string {
  if (call.prompt.startsWith('[bas-proj:workflowDraft]')) return JSON.stringify(workflowAnswer(call.prompt));
  if (call.prompt.startsWith(DIAGNOSIS_MARK)) return diagnosisMockAnswer(call.prompt);
  if (call.prompt.startsWith('[bas-proj:decisionReview]')) return decisionAnswer;
  if (call.prompt.startsWith('[bas-proj:solution:')) return JSON.stringify(mockSolutionDraft(JSON.parse(call.prompt.slice(call.prompt.indexOf('CONTEXT: ') + 9)), 'ja'));
  if (call.use === 'deliverableDraft') {
    const step = /\[bas-proj:deliverable:([a-z]+)\]/.exec(call.prompt)?.[1] as ImprovementStep;
    return [...STEP_DEFS[step].fields.map((f) => `### ${f.id}\n提案`), ...STEP_DEFS[step].todos.map((todo) => `### task-${todo.id}\n${taskText}`)].join('\n');
  }
  if (call.use === 'stepBrief') return ['answer', 'situation', 'complication', 'question', 'findings', 'actions', 'caveats'].map((s) => `### ${s}\n提案`).join('\n');
  const issue = ctx.pack.pack.entities.find((e) => e.kind === 'issue')!;
  return JSON.stringify({
    answer: '確認する', findings: [{ text: '根拠を確認', refs: [issue.id] }], actions: [{ text: '検証する', refs: [issue.id] }],
    caveats: ['仮説'], axis: 'impact', axisReason: '影響を評価', objectiveIssues: [], patches: [],
  });
}

async function runBatch() {
  const ctx = liveCheckContext();
  setRuntimeSettingsProvider(() => ({ provider: 'foundry', liveEnabled: true, sendConsent: true, configured: true }));
  setLiveTransport(async (call) => ({ text: response(call, ctx), inputTokens: 10, outputTokens: 10 }));
  const signal = new AbortController().signal;
  for (const job of createBatchPlan(ctx, 'ja', 'internal', 'demo', useOverview.getState().value)) {
    saveBatchResult(job, await runBatchJob(job, signal), ctx, 'internal', 'foundry');
  }
}

const human = { text: '人が入力した成果物', author: 'human' as const, updatedAt: '2026-11-09T00:00:00Z' };

afterEach(() => {
  setLiveTransport(null);
  setRuntimeSettingsProvider(() => ({ liveEnabled: false, configured: false }));
  writeLedger([]);
  for (const store of [useDeliverables, useFieldDrafts, useSolutionDrafts, useStepBriefs, useOverview, useProcessEdits, useDiagnosisDrafts, useTaskDrafts, useKpiDrafts, useProjectDataDrafts]) store.getState().reset();
});

describe('D-70: approve all drafts', () => {
  it('approves every draft the all-step batch saved, keeps what a person entered, and completes tasks', async () => {
    useStrategy.getState().set(emptyStrategy());
    useDeliverables.getState().set(setField(emptyDeliverables(), 'asis', 'problem', human));
    await runBatch();
    expect(Object.keys(useFieldDrafts.getState().value)).toHaveLength(IMPROVEMENT_STEPS.length);

    const plan = planApproveAll('internal', 'ja');
    const kinds = new Set(plan.items.map((i) => i.kind));
    for (const kind of ['brief', 'fields', 'recommendation', 'task', 'solution', 'diagnosis'] as const) expect(kinds).toContain(kind);
    // FR-403: the batch's process draft is confirmed first; drafts without a value stay for review with their reason.
    expect(kinds).toContain('projectData');
    expect(plan.items.find((i) => i.kind === 'projectData' && i.key === 'process:workflow')).toBeDefined();
    expect(effectiveWorkflow(useProcessEdits.getState().value).origin).not.toBe('edited');
    const result = await approveAllDrafts(plan);
    expect(result.approved.projectData).toBeGreaterThan(0);
    expect(effectiveWorkflow(useProcessEdits.getState().value).origin).toBe('edited');
    const open = savedProjectDataDrafts(useProjectDataDrafts.getState().value).filter((d) => d.lang === 'ja');
    expect(open.length).toBeGreaterThan(0);
    for (const draft of open.filter((d) => !d.patch)) expect(result.skipped).toContainEqual(expect.objectContaining({ kind: 'projectData', key: draft.id, reason: 'review' }));

    expect(result.approved.fields).toBe(IMPROVEMENT_STEPS.length);
    expect(useFieldDrafts.getState().value).toEqual({});
    expect(useSolutionDrafts.getState().value).toEqual({});
    expect(useDiagnosisDrafts.getState().value.internal).toBeUndefined();
    expect(Object.values(useStepBriefs.getState().value).filter((b) => !b.approval)).toHaveLength(0);
    const data = normalizeDeliverables(useDeliverables.getState().value);
    expect(data.docs.asis?.problem).toEqual(human);
    expect(result.keptHuman).toBeGreaterThan(0);
    expect(Object.values(data.recommendations ?? {}).some((r) => r.draft)).toBe(false);
    expect(result.approved.task).toBeGreaterThan(0);
    expect(result.doneAfter).toBeGreaterThan(result.doneBefore);
    // Every task draft that stays a draft is reported with its reason, never silently dropped.
    const left = Object.keys(normalizeTaskDrafts(useTaskDrafts.getState().value)).filter((k) => k.startsWith('internal:')).map((k) => k.slice(9));
    const reported = new Set(result.skipped.filter((s) => s.kind === 'task').map((s) => s.key));
    expect(left.filter((id) => !reported.has(id))).toEqual([]);
    expect(result.skipped.some((s) => s.kind === 'task' && s.reason === 'completed')).toBe(true);
    // Reopened, the same drafts are listed again as left, so the result and the next plan agree.
    const again = planApproveAll('internal', 'ja');
    expect(again.items.filter((i) => i.kind === 'task')).toEqual([]);
    expect(new Set(again.skipped.filter((s) => s.kind === 'task').map((s) => s.key))).toEqual(new Set(left));
  });

  it('leaves stale, other-language and changed drafts as drafts with their reasons', async () => {
    useStrategy.getState().set(emptyStrategy());
    await runBatch();
    const [first, second, third] = IMPROVEMENT_STEPS.map((s) => `internal:${s}`);
    useStepBriefs.getState().set((v) => ({ ...v, [first!]: { ...v[first!]!, hash: 'outdated' } }));
    useFieldDrafts.getState().set((v) => ({ ...v, [second!]: { ...v[second!]!, lang: 'en' } }));
    const plan = planApproveAll('internal', 'ja');
    expect(plan.skipped).toContainEqual({ kind: 'brief', key: first, reason: 'stale' });
    expect(plan.skipped).toContainEqual({ kind: 'fields', key: second, reason: 'lang' });

    // Edited between the confirmation and the approval: approve what was shown, not what changed.
    useFieldDrafts.getState().set((v) => ({ ...v, [third!]: { ...v[third!]!, at: '2099-01-01T00:00:00Z' } }));
    const result = await approveAllDrafts(plan);
    expect(result.skipped).toContainEqual({ kind: 'fields', key: third, reason: 'changed' });
    expect(Object.keys(useFieldDrafts.getState().value).sort()).toEqual([second, third].sort());
    expect(useStepBriefs.getState().value[first!]?.approval).toBeUndefined();
  });

  it('does not approve internal-only drafts from the external view', async () => {
    useKpiDrafts.getState().set({ kpis: [{ id: 'kd1' } as never], okrs: [] });
    const plan = planApproveAll('external', 'ja');
    expect(plan.skipped).toContainEqual({ kind: 'kpiOkr', key: 'kd1', reason: 'internalOnly' });
    expect(plan.items.some((i) => i.kind === 'kpiOkr')).toBe(false);
  });
});
