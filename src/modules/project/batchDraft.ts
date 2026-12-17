import { aiLive, AiLiveError, liveErrorCode, readLedger, type AiRequest } from '../../ai/client.ts';
import { PER_USE_LIMITS, STEP_DRAFT_TIMEOUT_MS, type AiUse, type Provider } from '../../ai/policy.ts';
import { appStorage } from '../../data/deviceStorage.ts';
import { loaded } from '../../data/pack.ts';
import type { Lang } from '../../i18n/core.ts';
import { companyAnchorKey, latestCompanyAnchor } from '../../state/companyAnchors.ts';
import { usePackVersion } from '../../state/packEdits.ts';
import { currentScope, IMPROVEMENT_STEPS, useProjects, type ImprovementStep } from '../../state/projects.ts';
import { useSettings, type Audience } from '../../state/settings.ts';
import { useUseCases } from '../usecases/store.ts';
import { useAiSettings } from '../ai/settingsStore.ts';
import { draftDiff, draftRequest, requestDeliverableDraft, type DraftInput, type DraftMode } from './deliverableDraft.ts';
import { findGaps, planFill, previewFillContext, requestFill, savedProposals, withDraftFills, type DataGap, type FillProposal, type FillRun } from './dataFill.ts';
import { fillRetriever } from './fillRetrieval.ts';
import { normalizeDeliverables, type AppCheckContext } from './deliverables.ts';
import {
  overviewBaseline, overviewContext, overviewPrompt, recommendedAxis, requestLiveOverview, stepBriefContext, strategyMap, useOverview,
  type OverviewProposal, type OverviewState,
} from './overviewModel.ts';
import { buildStepBrief, requestLiveStepBrief, setStepBrief, stepBriefRequest, useStepBriefs, type GeneratedBrief, type StepBrief } from './stepBrief.ts';
import { stepDashboard } from './stepDashboard.ts';
import {
  draftableSolutions, requestLiveSolutionDraft, solutionBaseline, solutionDraftKey, solutionDraftRequest,
  type SavedSolutionDraft, type SolutionDraft, type SolutionDraftInput,
} from './solutionDraft.ts';
import { collectObjectives, objectivePlanRequest, objectiveTarget, storeObjectives, type ObjectiveCollection, type ObjectiveSearch } from './objectiveDraft.ts';
import { normalizeStrategy } from './strategy.ts';
import { kpiOkrPlanRequest, kpiOkrTarget, runKpiOkrDraft, type KpiOkrRun } from './kpiAutoDraft.ts';
import { loc } from '../../state/text.ts';
import { translate } from '../../i18n/core.ts';
import { DELIVERABLE_DRAFT_TIMEOUT_MS } from '../../ai/policy.ts';
import { draftAllTasks, normalizeTaskDrafts, resolutionTransport, taskDraftKey, useTaskDrafts, type TaskDraft } from './taskDrafts.ts';
import { useAnalyses, useDeliverables, useDiscussion, useFieldDrafts, useKpiDrafts, useKpis, useObjectiveDrafts, useProjectDataDrafts, useProjUi, useSolutionDrafts, useStrategy } from './stores.ts';
import type { WorkflowExtension } from '../../data/extensionSchemas.ts';
import { generateProcess, processDraftRequest } from '../process/generate.ts';
import { effectiveWorkflow, useProcessEdits } from '../process/store.ts';
import { WorkflowDraftError, workflowGaps } from '../process/workflowDraft.ts';
import { useBaEdits } from '../bizanalysis/store.ts';
import { usePlatformEdits } from '../aifirst/store.ts';
import { catalogForScope, useCatalogImport } from '../usecases/catalog.ts';
import { dataDraft, planProjectData, projectDataRequest, runProjectDataDraft, savedProjectDataDrafts, saveProjectDataDrafts, type DataTarget, type ProjectDataDraft } from './projectDataDrafts.ts';
import { projectDataTargets, workflowTarget } from './projectDataTargets.ts';
import {
  diagnosisBaseline, diagnosisContext, diagnosisRequest, diagnosisRules, requestLiveDiagnosis, useDiagnosisDrafts,
  type DiagnosisContext, type DiagnosisRules, type DiagnosisRun, type SavedDiagnosis,
} from './issueDiagnosis.ts';
import {
  decisionDraftNumbers, decisionDraftTargets, mergeDecisionDrafts, parseDecisionDraft, useDecisionReviews,
  type DecisionDraft, type DecisionDraftTarget,
} from './decisionReview.ts';

type FieldJob = { kind: 'fields'; step: ImprovementStep; input: DraftInput; request: AiRequest };
type BriefJob = { kind: 'brief'; step: ImprovementStep; brief: StepBrief; request: AiRequest };
type StrategyJob = { kind: 'strategy'; context: AppCheckContext; request: AiRequest };
type SolutionJob = { kind: 'solution'; solutionId: string; name: string; input: SolutionDraftInput; request: AiRequest };
/** FR-367: the company and unit objectives (Work IQ is searched when the job runs; the request here is for the checks). */
type ObjectivesJob = { kind: 'objectives'; request: AiRequest };
/** D-46: the project's KPI/OKR drafts from the internal candidates, every empty field estimated (the request is the first call, for the checks). */
type KpiOkrJob = { kind: 'kpiOkr'; request: AiRequest; today: string; fresh?: boolean };
/** FR-376: the last phase, a draft for every open task built on the data as it is when the job runs (the request is for the checks). */
type TasksJob = { kind: 'tasks'; request: AiRequest; ctx: AppCheckContext; audience: Audience; mode?: DraftMode };
type WorkflowJob = { kind: 'workflow'; request: AiRequest; target: DataTarget };
type ProjectDataJob = { kind: 'projectData'; request: AiRequest; ctx: AppCheckContext; diff: boolean };
type FillJob = { kind: 'fill'; request: AiRequest; ctx: AppCheckContext; audience: Audience; pending: DataGap[]; kept: FillProposal[] };
/** FR-385: the issue diagnosis (situation, crux, each issue's question and frame), drafted for a person to approve. */
type DiagnosisJob = { kind: 'diagnosis'; request: AiRequest; context: DiagnosisContext; rules: DiagnosisRules };
/** FR-411: the "Make a decision" explanation of every shareable issue, one call per issue (the request is the first, for the checks). */
type DecisionJob = { kind: 'decision'; request: AiRequest; targets: DecisionDraftTarget[]; withheld: number; replaceDrafts: boolean };
/** D-68: a diff update sends nothing for a skipped job, because everything it writes is already entered, approved or drafted. */
export type BatchJob = (FieldJob | BriefJob | StrategyJob | SolutionJob | ObjectivesJob | KpiOkrJob | TasksJob | WorkflowJob | DiagnosisJob | DecisionJob | FillJob | ProjectDataJob) & { skipped?: true };
export type DecisionBatchResult = { kind: 'decision'; drafts: { issueId: string; draft: DecisionDraft }[]; failed: { name: string; message: string }[]; withheld: number };
export type BatchResult =
  | { kind: 'fields'; fields: Record<string, string>; tasks: Record<string, string>; warning?: string }
  | { kind: 'brief'; brief: GeneratedBrief }
  | { kind: 'strategy'; proposal: OverviewProposal; inputTokens: number | null; outputTokens: number | null }
  | { kind: 'solution'; draft: SolutionDraft }
  | { kind: 'objectives'; collection: ObjectiveCollection }
  | { kind: 'kpiOkr'; run: KpiOkrRun }
  | { kind: 'workflow'; workflow: WorkflowExtension | null; warning?: string }
  | { kind: 'projectData'; drafts: ProjectDataDraft[]; warning?: string }
  | ({ kind: 'fill' } & FillRun)
  | { kind: 'diagnosis'; run: DiagnosisRun }
  | DecisionBatchResult
  | { kind: 'tasks'; drafts: TaskDraft[]; failed: { todoId: string; message: string }[] };

export interface BatchJobProgress {
  activity: 'workiq' | 'generate' | 'fields' | 'tasks' | 'fill';
  part?: { current: number; total: number };
  retry?: boolean;
  objectiveSearch?: ObjectiveSearch;
}

export function batchJobId(job: BatchJob): string {
  if (job.kind === 'solution') return `solution-${job.solutionId}`;
  if (!('step' in job)) return job.kind;
  return `${job.kind}-${job.step}`;
}

export async function runBatchQueue(
  jobs: readonly BatchJob[], signal: AbortSignal, run: (job: BatchJob) => Promise<void>, concurrency = 3,
): Promise<void> {
  const readyAfter = (job: BatchJob, before: BatchJob) => {
    // Both Work IQ lookups use the same local session. The KPI proposal also uses the saved objectives.
    if (job.kind === 'kpiOkr' || job.kind === 'workflow') return before.kind === 'objectives';
    if (job.kind === 'fields') return before.kind === 'fill';
    if (job.kind === 'strategy') return before.kind === 'objectives' || before.kind === 'fields';
    if (job.kind === 'tasks') return before.kind !== 'projectData';
    // After the task drafts, because project-data targets leave out what a ready task draft already covers.
    if (job.kind === 'projectData') return before.kind === 'workflow' || before.kind === 'fields' || before.kind === 'tasks';
    return false;
  };
  const pending = new Set(jobs);
  const active = new Map<BatchJob, Promise<{ job: BatchJob; error?: unknown }>>();
  try {
    while (pending.size || active.size) {
      signal.throwIfAborted();
      for (const job of pending) {
        if (active.size >= concurrency) break;
        if (jobs.some((before) => before !== job && (pending.has(before) || active.has(before)) && readyAfter(job, before))) continue;
        pending.delete(job);
        active.set(job, Promise.resolve().then(() => run(job)).then(() => ({ job }), (error: unknown) => ({ job, error })));
      }
      if (!active.size) throw new Error('Batch dependency cycle');
      const settled = await Promise.race(active.values());
      active.delete(settled.job);
      if ('error' in settled) throw settled.error;
    }
  } finally {
    // The failure handler in the caller aborts its controller before a fatal job error escapes.
    await Promise.all(active.values());
  }
}

// Project-wide proposals are reviewed once, in the first step's existing draft and approval flow.
export const BATCH_FILL_STEP = IMPROVEMENT_STEPS[0];
/** Same output cap as the decision screen's own draft button. */
const DECISION_DRAFT_TOKENS = 8000;

/**
 * FR-411: one call per issue, in order. An answer that cannot be read or quotes figures the prompt did not give is asked
 * once more; an issue that still fails is reported by name and the others go on. Only when every issue fails does the job fail.
 */
async function requestDecisionDrafts(job: DecisionJob, request: AiRequest, signal: AbortSignal, onProgress?: (progress: BatchJobProgress) => void): Promise<DecisionBatchResult> {
  const drafts: DecisionBatchResult['drafts'] = [];
  const failed: DecisionBatchResult['failed'] = [];
  let firstError: unknown;
  const numbersMessage = translate(request.lang, 'dlv.batch.decisionNumbers');
  // Consent, connection and sign-in problems are the same for every issue, so they end the job instead of repeating.
  const fatal = (err: unknown) => err instanceof AiLiveError && liveErrorCode(err) !== 'outputLimit' && !err.reasons.includes('liveFailed');
  for (const [i, target] of job.targets.entries()) {
    const ask = async (retry: boolean) => {
      onProgress?.({ activity: 'generate', part: { current: i + 1, total: job.targets.length }, retry });
      const response = await aiLive({ ...request, prompt: target.prompt, stage: `${batchJobId(job)}:${target.issueId}` }, signal);
      const draft = parseDecisionDraft(response.text);
      if (decisionDraftNumbers(draft, target.names).length) throw new Error(numbersMessage);
      return draft;
    };
    try {
      let draft: DecisionDraft;
      try {
        draft = await ask(false);
      } catch (err) {
        signal.throwIfAborted();
        if (fatal(err)) throw err;
        draft = await ask(true);
      }
      drafts.push({ issueId: target.issueId, draft });
    } catch (err) {
      signal.throwIfAborted();
      if (fatal(err)) throw err;
      firstError ??= err;
      const known = err instanceof AiLiveError || (err instanceof Error && err.message === numbersMessage);
      failed.push({ name: target.name, message: known ? err.message : translate(request.lang, 'dlv.batch.decisionInvalid') });
    }
  }
  if (!drafts.length && firstError !== undefined) throw firstError;
  return { kind: 'decision', drafts, failed, withheld: job.withheld };
}

/**
 * D-68: the jobs of the batch. "full" (re)writes every draft. "diff" writes only what is missing: a job whose output is
 * already entered, approved or drafted in the current language on the current data is returned with `skipped`, and a
 * deliverable step drafts only its missing sections.
 */
export function createBatchPlan(ctx: AppCheckContext, lang: Lang, audience: Audience, scope: string, overview: OverviewState, mode: DraftMode = 'full'): BatchJob[] {
  const diff = mode === 'diff';
  const jobs: BatchJob[] = [];
  const add = (job: BatchJob, present: boolean) => jobs.push(diff && present ? { ...job, skipped: true } : job);
  const fieldDrafts = useFieldDrafts.getState().value;
  const fill = planFill(ctx, lang, audience, findGaps(ctx, audience), diff ? fieldDrafts[`${audience}:${BATCH_FILL_STEP}`]?.fills : undefined);
  if (fill.request) jobs.push({ kind: 'fill', ctx, audience, pending: fill.pending, kept: fill.kept, request: { ...fill.request, scope } });
  // First, so the objectives are in place before the rest is reviewed. Internal only: they are the customer's own goals.
  const objectives = audience === 'internal' ? objectivePlanRequest(ctx.pack.pack, lang, scope) : null;
  if (objectives) add({ kind: 'objectives', request: objectives }, objectivesPresent());
  // After the objectives, so the OKRs can be linked to them. Internal only: the candidates are the customer's internal KPIs.
  // A diff update picks only the open candidates and fills only the empty fields; a full update starts from no drafts.
  const kpiTarget = audience === 'internal' ? kpiOkrTarget(scope) : null;
  const today = new Date().toISOString().slice(0, 10);
  const kpiOkr = kpiTarget ? kpiOkrPlanRequest(kpiTarget, ctx.pack.pack, lang, today, !diff) : null;
  if (kpiOkr) jobs.push({ kind: 'kpiOkr', request: kpiOkr, today, ...(diff ? {} : { fresh: true }) });
  if (audience === 'internal') {
    const target = workflowTarget(ctx, lang);
    const { workflow, origin } = effectiveWorkflow(useProcessEdits.getState().value);
    const pending = savedProjectDataDrafts(useProjectDataDrafts.getState().value).some((draft) => draft.id === target.id && draft.lang === lang && draft.baseline === target.baseline && draft.patch !== null);
    add({ kind: 'workflow', target, request: processDraftRequest(lang, scope) }, pending || (origin === 'edited' && !!workflow && !workflowGaps(workflow).length));
  }
  const briefCtx = stepBriefContext(ctx, audience);
  const briefs = useStepBriefs.getState().value;
  for (const step of IMPROVEMENT_STEPS) {
    const plain: DraftInput = { step, ctx, lang, audience };
    const input: DraftInput = diff ? { ...plain, diff: draftDiff(plain, fieldDrafts[`${audience}:${step}`]) } : plain;
    const brief = buildStepBrief(stepDashboard(step, briefCtx), briefCtx, lang, audience);
    const savedBrief = briefs[`${audience}:${step}`];
    add({ kind: 'fields', step, input, request: { ...draftRequest(input), scope } }, !!input.diff && input.diff.units.length === 0);
    add({ kind: 'brief', step, brief, request: stepBriefRequest(brief, briefCtx, lang, scope) }, savedBrief?.lang === lang && savedBrief.hash === brief.hash);
  }
  const context = overviewContext(ctx, audience);
  const state = audience === 'internal' ? overview : { ...overview, objectiveIssues: [] };
  if (strategyMap(context, state, recommendedAxis(context), lang).nodes.length) {
    const draft = overview.draft;
    const present = !!overview.approved || (!!draft && draft.lang === lang && draft.audience === audience && draft.baseline === overviewBaseline(ctx, overview));
    add({ kind: 'strategy', context, request: { use: 'strategyOverview', lang, prompt: overviewPrompt(context, state, lang, audience), scope, timeoutMs: STEP_DRAFT_TIMEOUT_MS } }, present);
  }
  // The last phase: each solution's type and every open section of its requirements definition, specification or plan.
  const solutionDrafts = useSolutionDrafts.getState().value;
  const strategy = normalizeStrategy(useStrategy.getState().value);
  for (const solution of draftableSolutions(ctx, audience)) {
    const input: SolutionDraftInput = { solutionId: solution.id, ctx, lang, audience };
    const request = solutionDraftRequest(input);
    const saved = solutionDrafts[solutionDraftKey(audience, solution.id)];
    if (request) add({ kind: 'solution', solutionId: solution.id, name: loc(solution.name, lang), input, request: { ...request, scope } }, saved?.lang === lang && saved.baseline === solutionBaseline(strategy, solution.id));
  }
  // FR-385: internal only (the issues may be internal); after the drafts above, before the tasks.
  if (audience === 'internal') {
    const context = diagnosisContext(ctx, lang, 'internal');
    const saved = useDiagnosisDrafts.getState().value[audience];
    if (context.issues.length) add({ kind: 'diagnosis', context, rules: diagnosisRules(ctx, context), request: diagnosisRequest(context, scope) }, saved?.lang === lang && saved.baseline === diagnosisBaseline(context));
    // FR-411: the decision screen's explanation for every issue; a full update also redoes the drafts nobody has confirmed yet.
    const decision = decisionDraftTargets(ctx, lang, useDecisionReviews.getState().value, !diff);
    if (decision.issues) {
      const first = decision.targets[0];
      const job: BatchJob = {
        kind: 'decision', targets: decision.targets, withheld: decision.withheld, replaceDrafts: !diff,
        request: { use: 'deliverableDraft', lang, prompt: first?.prompt ?? '[bas-proj:decisionReview]', scope, maxOutputTokens: DECISION_DRAFT_TOKENS, timeoutMs: DELIVERABLE_DRAFT_TIMEOUT_MS },
      };
      jobs.push(first ? job : { ...job, skipped: true });
    }
  }
  // FR-376: last, so each task is drafted after the deliverable drafts its sign-off records and fields come from.
  // A diff update keeps the task drafts in the current language and drafts the other open tasks on top of them.
  jobs.push({ kind: 'tasks', ctx, audience, mode, request: { use: 'deliverableDraft', lang, prompt: '[bas-proj:task:all]', scope, timeoutMs: DELIVERABLE_DRAFT_TIMEOUT_MS } });
  if (audience === 'internal') jobs.push({ kind: 'projectData', ctx, diff, request: projectDataRequest(lang, scope) });
  return jobs;
}

/** The company's stated objectives or the project's objective drafts already exist. */
function objectivesPresent(): boolean {
  if (useObjectiveDrafts.getState().value.length) return true;
  const target = objectiveTarget();
  if (!target) return false;
  try {
    return (latestCompanyAnchor(target.companyId)?.anchor.statedObjectives.length ?? 0) > 0;
  } catch {
    return false;
  }
}

export async function runBatchJob(job: BatchJob, signal: AbortSignal, onProgress?: (progress: BatchJobProgress) => void): Promise<BatchResult> {
  // The job id goes to the relay's diagnostics log, so a failure there names the job it belongs to (D-44).
  const request: AiRequest = { ...job.request, stage: batchJobId(job) };
  if (job.kind === 'fill') {
    onProgress?.({ activity: 'fill' });
    const run = await requestFill(request, job.pending, job.ctx, job.audience, signal, {
      retrieve: job.audience === 'internal' ? fillRetriever(request.lang) : null,
      onActivity: (activity) => onProgress?.({ activity }),
    });
    return { kind: 'fill', ...run, proposals: [...job.kept, ...run.proposals] };
  }
  if (job.kind === 'workflow') {
    try {
      return { kind: 'workflow', workflow: await generateProcess(request, signal, (activity) => onProgress?.({ activity })) };
    } catch (e) {
      signal.throwIfAborted();
      if (!(e instanceof SyntaxError || e instanceof WorkflowDraftError || (e instanceof AiLiveError && e.reasons.includes('liveFailed')))) throw e;
      return { kind: 'workflow', workflow: null, warning: e.message };
    }
  }
  if (job.kind === 'projectData') {
    const catalog = useCatalogImport.getState();
    const ctx = {
      ...job.ctx, analysis: useAnalyses.getState().value, useCases: useUseCases.getState().value,
      deliverables: normalizeDeliverables(useDeliverables.getState().value), catalog: catalogForScope(catalog.value, catalog.scope)?.items,
    };
    const plan = planProjectData(ctx, request.lang, job.diff, projectDataTargets(ctx, request.lang));
    const result = await runProjectDataDraft(request, ctx, plan, signal, (current, total) => onProgress?.({ activity: 'generate', part: { current, total } }));
    return { kind: 'projectData', ...result };
  }
  if (job.kind === 'diagnosis') {
    onProgress?.({ activity: 'generate' });
    return { kind: 'diagnosis', run: await requestLiveDiagnosis(job.context, job.rules, request, signal) };
  }
  if (job.kind === 'decision') return requestDecisionDrafts(job, request, signal, onProgress);
  if (job.kind === 'fields') {
    const { input } = job;
    const fills = savedProposals(useFieldDrafts.getState().value[`${input.audience}:${BATCH_FILL_STEP}`]?.fills);
    const filled = fills.length ? { ...input, ctx: previewFillContext(input.ctx, fills, new Date().toISOString(), input.audience) } : input;
    const result = await requestDeliverableDraft(filled, { ...request, ...draftRequest(filled) }, signal, (progress) => onProgress?.({
      activity: progress.part ?? 'generate',
      ...(progress.total > 1 ? { part: { current: progress.current, total: progress.total } } : {}),
      retry: progress.retry,
    }));
    return { kind: 'fields', fields: result.fields, tasks: result.tasks, ...(result.warning ? { warning: result.warning } : {}) };
  }
  if (job.kind === 'objectives') return {
    kind: 'objectives',
    collection: await collectObjectives(loaded.pack, request.lang, signal, undefined, (activity, objectiveSearch) => onProgress?.({
      activity, ...(objectiveSearch ? { objectiveSearch } : {}),
    })),
  };
  if (job.kind === 'kpiOkr') {
    const target = kpiOkrTarget(job.request.scope ?? '');
    if (!target) throw new Error('The Project pack of this project is no longer active');
    onProgress?.({ activity: 'generate' });
    return { kind: 'kpiOkr', run: await runKpiOkrDraft(target, loaded.pack, request.lang, job.today, signal, (step) => onProgress?.({ activity: 'generate', part: { current: step === 'pick' ? 1 : 2, total: 2 } }), job.fresh) };
  }
  if (job.kind === 'tasks') {
    const lang = request.lang;
    const deliverables = normalizeDeliverables(useDeliverables.getState().value);
    const ctx: AppCheckContext = { ...job.ctx, pack: loaded, deliverables, discussion: useDiscussion.getState().value };
    let current = '';
    const transport = resolutionTransport(job.request.scope ?? '', signal, (reasons) => reasons.join(' '), () => translate(lang, 'dlv.draft.tooLarge'), () => `tasks:${current}`);
    const fieldDrafts = useFieldDrafts.getState().value;
    const keep = job.mode === 'diff'
      ? Object.entries(normalizeTaskDrafts(useTaskDrafts.getState().value)).filter(([key, draft]) => key.startsWith(`${job.audience}:`) && draft.lang === lang).map(([, draft]) => draft)
      : [];
    const result = await draftAllTasks(
      { ctx, lang, audience: job.audience, editor: useProjUi.getState().editor },
      {
        recommendation: (todoId) => deliverables.recommendations?.[`${job.audience}:${todoId}`]?.draft?.text,
        fieldDraft: (step) => fieldDrafts[`${job.audience}:${step}`]?.fields,
        keep,
      },
      { transport, aborted: () => signal.aborted },
      (progress) => {
        current = progress.todoId;
        onProgress?.({ activity: 'generate', part: { current: progress.current, total: progress.total } });
      },
    );
    return { kind: 'tasks', ...result };
  }
  // An answer cut off at the output cap varies with the model's reasoning, so one more attempt usually completes (D-44).
  const once = async <T>(call: () => Promise<T>): Promise<T> => {
    onProgress?.({ activity: 'generate' });
    try {
      return await call();
    } catch (err) {
      if (signal.aborted || liveErrorCode(err) !== 'outputLimit') throw err;
      onProgress?.({ activity: 'generate', retry: true });
      return call();
    }
  };
  if (job.kind === 'brief') return { kind: 'brief', brief: await once(() => requestLiveStepBrief(job.brief, request, signal)) };
  if (job.kind === 'solution') return { kind: 'solution', draft: await once(() => requestLiveSolutionDraft(job.input, request, signal)) };
  const live = await once(() => requestLiveOverview(request, job.context, request.lang, undefined, 'internal', signal));
  return { kind: 'strategy', proposal: live.proposal, inputTokens: live.inputTokens, outputTokens: live.outputTokens };
}

/** Snapshot all mutable inputs and existing drafts so another tab cannot silently overwrite them. */
export function batchSourceStamp(includePack = true): string {
  const projects = useProjects.getState();
  const scope = currentScope();
  const project = projects.projects.find((item) => item.id === scope);
  const company = projects.companies.find((item) => item.id === project?.companyId);
  const ai = useAiSettings.getState();
  return JSON.stringify({
    scope, project, company, anchor: company ? appStorage.getItem(companyAnchorKey(company.id)) : null,
    pack: includePack ? loaded.pack : null, packVersion: includePack ? usePackVersion.getState().version : null,
    discussion: useDiscussion.getState().value, kpi: useKpis.getState().value, analysis: useAnalyses.getState().value,
    useCases: useUseCases.getState().value, deliverables: useDeliverables.getState().value, strategy: useStrategy.getState().value,
    fieldDrafts: useFieldDrafts.getState().value, objectiveDrafts: useObjectiveDrafts.getState().value, kpiDrafts: useKpiDrafts.getState().value, solutionDrafts: useSolutionDrafts.getState().value, briefs: useStepBriefs.getState().value, overview: useOverview.getState().value,
    taskDrafts: useTaskDrafts.getState().value,
    diagnosisDrafts: useDiagnosisDrafts.getState().value,
    decisionReviews: useDecisionReviews.getState().value,
    workflow: useProcessEdits.getState().value, platform: usePlatformEdits.getState().value, businessAnalysis: useBaEdits.getState().value,
    catalog: useCatalogImport.getState().value, projectDataDrafts: useProjectDataDrafts.getState().value,
    audience: useSettings.getState().audience, lang: useSettings.getState().lang,
    provider: ai.provider, liveEnabled: ai.liveEnabled, model: ai.copilotModel, connection: ai.relayConnection,
    relayReachable: ai.relayReachable, foundryKeySaved: ai.foundryKeySaved,
    connectionVerifiedAt: ai.connectionVerifiedAt, authMethod: ai.authMethod,
  });
}

export function batchIntervalMs(use: AiUse, attempts: ReadonlyMap<AiUse, number>, now = Date.now()): number {
  const interval = PER_USE_LIMITS[use]?.minIntervalMs ?? 0;
  const times = readLedger().filter((entry) => entry.use === use).map((entry) => Date.parse(entry.at)).filter(Number.isFinite);
  const last = Math.max(attempts.get(use) ?? 0, ...times, 0);
  return Math.max(0, last + interval - now);
}

export function waitForBatchInterval(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

export function saveBatchResult(
  job: BatchJob, result: BatchResult, ctx: AppCheckContext, audience: Audience, provider: Provider,
): void {
  if (job.kind === 'workflow' && result.kind === 'workflow') {
    const { target, request: { lang } } = job;
    const workflow = result.workflow;
    const note = workflow ? loc(workflow.draftNote ?? '', lang) || translate(lang, 'dlv.dataReview.draft') : translate(lang, 'dlv.dataReview.unanswered');
    const patch = workflow ? { workflow: Object.fromEntries(Object.entries(workflow).filter(([key]) => key !== 'measurement')) } : null;
    saveProjectDataDrafts([dataDraft(target, lang, { id: target.id, note, patch, sourceIds: [] })],
      (draft) => draft.id === target.id && draft.lang === lang);
  } else if (job.kind === 'projectData' && result.kind === 'projectData') {
    saveProjectDataDrafts(result.drafts, (draft) => draft.area !== 'process' && draft.lang === job.request.lang);
  } else if (job.kind === 'fill' && result.kind === 'fill') {
    const key = `${audience}:${BATCH_FILL_STEP}`;
    const { lang } = job.request;
    useFieldDrafts.getState().set((value) => ({
      ...value, [key]: withDraftFills(value[key], lang, new Date().toISOString(), result.proposals),
    }));
  } else if (job.kind === 'diagnosis' && result.kind === 'diagnosis') {
    const saved: SavedDiagnosis = { ...result.run, lang: job.request.lang, at: new Date().toISOString(), baseline: diagnosisBaseline(job.context) };
    useDiagnosisDrafts.getState().set((value) => ({ ...value, [audience]: saved }));
  } else if (job.kind === 'decision' && result.kind === 'decision') {
    // Merged on the data as it is now, so a field a person filled during the run keeps the person's text.
    const current = { ...ctx, deliverables: normalizeDeliverables(useDeliverables.getState().value) };
    useDecisionReviews.getState().set((value) => mergeDecisionDrafts(current, job.request.lang, value, result.drafts, job.replaceDrafts).state);
  } else if (job.kind === 'fields' && result.kind === 'fields') {
    const at = new Date().toISOString();
    useDeliverables.getState().set((value) => {
      const data = normalizeDeliverables(value);
      const recommendations = { ...data.recommendations };
      for (const [id, text] of Object.entries(result.tasks)) {
        const key = `${audience}:${id}`;
        recommendations[key] = { ...recommendations[key], draft: { text, mock: false, at } };
      }
      return { ...data, recommendations };
    });
    useFieldDrafts.getState().set((value) => {
      const key = `${audience}:${job.step}`;
      const saved = value[key];
      // D-68: a diff update adds the missing sections to the draft in the current language; a full update replaces it.
      const keep = job.input.diff && saved?.lang === job.request.lang ? saved : undefined;
      return { ...value, [key]: { ...(saved?.fills ? { fills: saved.fills } : {}), fields: { ...keep?.fields, ...result.fields }, lang: job.request.lang, at } };
    });
  } else if (job.kind === 'brief' && result.kind === 'brief') {
    setStepBrief(`${audience}:${job.step}`, result.brief);
  } else if (job.kind === 'strategy' && result.kind === 'strategy') {
    const current = { ...ctx, deliverables: normalizeDeliverables(useDeliverables.getState().value) };
    const baseline = overviewBaseline(current, useOverview.getState().value);
    useOverview.getState().set((value) => ({
      ...value,
      draft: { proposal: result.proposal, baseline, lang: job.request.lang, audience, at: new Date().toISOString(), provider, inputTokens: result.inputTokens, outputTokens: result.outputTokens },
    }));
  } else if (job.kind === 'solution' && result.kind === 'solution') {
    const draft: SavedSolutionDraft = {
      ...result.draft, lang: job.request.lang, at: new Date().toISOString(), mock: false,
      baseline: solutionBaseline(normalizeStrategy(useStrategy.getState().value), job.solutionId),
    };
    useSolutionDrafts.getState().set((value) => ({ ...value, [solutionDraftKey(audience, job.solutionId)]: draft }));
  } else if (job.kind === 'objectives' && result.kind === 'objectives') {
    storeObjectives(result.collection);
  } else if (job.kind === 'kpiOkr' && result.kind === 'kpiOkr') {
    useKpiDrafts.getState().set(result.run.drafts);
  } else if (job.kind === 'tasks' && result.kind === 'tasks') {
    // A full update replaces this audience's task drafts; a diff update adds to them. The other audience's stay.
    useTaskDrafts.getState().set((value) => ({
      ...Object.fromEntries(Object.entries(normalizeTaskDrafts(value)).filter(([key]) => job.mode === 'diff' || !key.startsWith(`${audience}:`))),
      ...Object.fromEntries(result.drafts.map((draft) => [taskDraftKey(audience, draft.todoId), draft])),
    }));
  } else {
    throw new Error('Batch result does not match its request');
  }
}
