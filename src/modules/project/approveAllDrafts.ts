import { deviceStatus, flushDeviceStorage } from '../../data/deviceStorage.ts';
import { getEntity, loaded } from '../../data/pack.ts';
import type { Lang } from '../../i18n/core.ts';
import { latestCompanyAnchor } from '../../state/companyAnchors.ts';
import { commitPackChange, commitPackChanges } from '../../state/packEdits.ts';
import { currentScope, IMPROVEMENT_STEPS, useProjects } from '../../state/projects.ts';
import { loc } from '../../state/text.ts';
import { isConfirmedUseCase, useCaseVisible, useUseCases, type UseCase } from '../usecases/store.ts';
import { mergeFills, fillChanges, savedProposals } from './dataFill.ts';
import { entityVisible } from './deliverableDraft.ts';
import { applyDraft, normalizeDeliverables, STEP_DEFS, threadOf, type AppCheckContext } from './deliverables.ts';
import { liveCheckContext, todayIn } from './deliverablesUi.tsx';
import { allParts, approveDiagnosis, diagnosisBaseline, diagnosisContext, useDiagnosisDrafts } from './issueDiagnosis.ts';
import { saveAllDrafts } from './kpiAdopt.ts';
import { objectiveDraftInput } from './objectiveDraft.ts';
import {
  checkOverviewDraft, overviewBaseline, overviewContext, proposalEntities, stepBriefContext, useOverview, validateOverviewProposal, type OverviewDraft,
} from './overviewModel.ts';
import { attachmentCandidates } from './solutionDocs.ts';
import { applySolutionDraft, solutionBaseline, solutionWithProducts } from './solutionDraft.ts';
import { approveGeneratedBrief, buildStepBrief, useStepBriefs, type StepBrief } from './stepBrief.ts';
import { stepDashboard } from './stepDashboard.ts';
import { kpisForScope, useDeliverables, useFieldDrafts, useKpiDrafts, useKpis, useObjectiveDrafts, useProjUi, useSolutionDrafts, useStrategy } from './stores.ts';
import { normalizeStrategy } from './strategy.ts';
import { approveProjectDataDraft, savedProjectDataDrafts, validateDataPatch } from './projectDataDrafts.ts';
import { projectDataTargets, workflowTarget } from './projectDataTargets.ts';
import { useProjectDataDrafts } from './stores.ts';
import { appendObjective } from './strategyPortal.ts';
import { approveTaskDrafts, TaskApprovalError } from './taskDraftCommit.ts';
import { allResults, approvalOrder, doneIds, normalizeTaskDrafts, taskDraftKey, taskStatuses, useTaskDrafts } from './taskDrafts.ts';

type Audience = 'internal' | 'external';

/** Every kind of draft BAS saves, in the order they are approved (see approveAllDrafts). */
export const DRAFT_KINDS = ['brief', 'overview', 'diagnosis', 'solution', 'objective', 'kpiOkr', 'fields', 'recommendation', 'useCase', 'projectData', 'task'] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];

/** Why a draft is left as a draft. Each reason names what the person does instead. */
export type SkipReason =
  | 'lang' | 'stale' | 'unverified' | 'conflict' | 'review' | 'superseded' | 'internalOnly' | 'noCompany'
  | 'incomplete' | 'invalid' | 'regress' | 'viaOther' | 'done' | 'completed' | 'changed' | 'error';
export interface SkippedDraft { kind: DraftKind; key: string; reason: SkipReason; detail?: string }

interface PlannedDraft { kind: DraftKind; key: string; snapshot: string; brief?: StepBrief }

/** D-70: what approving all drafts would do, judged on one snapshot of the data before anything is written. */
export interface ApprovalPlan {
  scope: string;
  audience: Audience;
  lang: Lang;
  items: PlannedDraft[];
  skipped: SkippedDraft[];
  /** Tasks complete before approval (all steps). */
  doneBefore: number;
}

export interface ApprovalResult {
  approved: Record<DraftKind, number>;
  skipped: SkippedDraft[];
  /** Values a person had entered that the drafts did not overwrite. */
  keptHuman: number;
  /** Approved step summaries whose data changed through the approvals that followed: regenerate them. */
  briefsOutdated: number;
  doneBefore: number;
  doneAfter: number;
}

const json = (value: unknown) => JSON.stringify(value) ?? '';
const by = () => useProjUi.getState().editor.trim();
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const countDone = (ctx: AppCheckContext) => doneIds(allResults(ctx)).size;
const ofAudience = (audience: Audience, key: string) => key.startsWith(`${audience}:`);

function briefOf(step: (typeof IMPROVEMENT_STEPS)[number], ctx: AppCheckContext, lang: Lang, audience: Audience): StepBrief {
  const briefCtx = stepBriefContext(ctx, audience);
  return buildStepBrief(stepDashboard(step, briefCtx), briefCtx, lang, audience);
}

function useCaseGaps(uc: UseCase, lang: Lang): boolean {
  return !loc(uc.name, lang).trim() || uc.steps.some((s) => !loc(s.title, lang).trim())
    || (!!uc.presentation && !loc(uc.presentation.illustration.alt, lang).trim());
}

function overviewDrafts(audience: Audience): [string, OverviewDraft][] {
  const state = useOverview.getState().value;
  return [
    ...(state.draft?.audience === audience ? [['shared', state.draft] as [string, OverviewDraft]] : []),
    ...Object.entries(state.stepDrafts ?? {}).filter(([key]) => ofAudience(audience, key)),
  ];
}

const overviewDraftAt = (key: string): OverviewDraft | undefined => {
  const state = useOverview.getState().value;
  return key === 'shared' ? state.draft : state.stepDrafts?.[key];
};

/**
 * D-70: lists every saved draft of the current project and audience, and judges each one with the same rule as its own
 * approve button — on one snapshot, before any approval changes the data the others were checked against.
 */
export function planApproveAll(audience: Audience, lang: Lang): ApprovalPlan {
  const ctx = liveCheckContext();
  const scope = currentScope();
  const items: PlannedDraft[] = [];
  const skipped: SkippedDraft[] = [];
  const plan = (kind: DraftKind, key: string, value: unknown, extra: Partial<PlannedDraft> = {}) => items.push({ kind, key, snapshot: json(value), ...extra });
  const skip = (kind: DraftKind, key: string, reason: SkipReason, detail?: string) => skipped.push({ kind, key, reason, ...(detail ? { detail } : {}) });
  const internal = audience === 'internal';

  const briefs = useStepBriefs.getState().value;
  for (const step of IMPROVEMENT_STEPS) {
    const key = `${audience}:${step}`;
    const generated = briefs[key];
    if (!generated || generated.approval) continue;
    const brief = briefOf(step, ctx, lang, audience);
    if (generated.lang !== lang) skip('brief', key, 'lang');
    else if (generated.hash !== brief.hash) skip('brief', key, 'stale');
    else if (generated.check.unverified.length) skip('brief', key, 'unverified');
    else plan('brief', key, generated, { brief });
  }

  // Each overview draft rewrites the same map: the newest current one is approved, the others stay for a person.
  const overviewCtx = overviewContext(ctx, audience);
  const objectiveIssues = useOverview.getState().value.objectiveIssues;
  const current: [string, OverviewDraft][] = [];
  for (const [key, draft] of overviewDrafts(audience)) {
    const check = checkOverviewDraft(draft, ctx, { objectiveIssues }, lang, overviewCtx);
    if (check.status === 'current') current.push([key, draft]);
    else if (check.status === 'changed') skip('overview', key, 'review');
    else skip('overview', key, check.conflicts.some((c) => c.kind === 'lang') ? 'lang' : 'conflict');
  }
  current.sort(([, a], [, b]) => b.at.localeCompare(a.at));
  current.forEach(([key, draft], i) => (i === 0 ? plan('overview', key, draft) : skip('overview', key, 'superseded')));

  const diagnosis = useDiagnosisDrafts.getState().value[audience];
  if (diagnosis) {
    if (diagnosis.lang !== lang) skip('diagnosis', audience, 'lang');
    else if (diagnosis.baseline !== diagnosisBaseline(diagnosisContext(ctx, lang, audience))) skip('diagnosis', audience, 'stale');
    else plan('diagnosis', audience, diagnosis);
  }

  const strategy = normalizeStrategy(useStrategy.getState().value);
  const thread = threadOf(ctx);
  for (const [key, draft] of Object.entries(useSolutionDrafts.getState().value)) {
    if (!ofAudience(audience, key)) continue;
    const id = key.slice(audience.length + 1);
    if (getEntity(id)?.kind !== 'solution' || !thread.solutions.some((s) => s.id === id)) skip('solution', key, 'invalid');
    else if (draft.lang !== lang) skip('solution', key, 'lang');
    else if (draft.baseline !== solutionBaseline(strategy, id)) skip('solution', key, 'stale');
    else plan('solution', key, draft);
  }

  // The customer's own objectives and KPIs/OKRs are internal working data: they are confirmed in the internal view.
  const objectives = useObjectiveDrafts.getState().value;
  const kpiDrafts = useKpiDrafts.getState().value;
  const kpiIds = [...kpiDrafts.kpis.map((k) => k.id), ...kpiDrafts.okrs.map((o) => o.id)];
  if (!internal) {
    objectives.forEach((d) => skip('objective', d.id, 'internalOnly'));
    kpiIds.forEach((id) => skip('kpiOkr', id, 'internalOnly'));
  } else {
    const company = activeCompany();
    let anchor = company ? latestCompanyAnchor(company.id)?.anchor ?? null : null;
    for (const d of objectives) {
      if (!company) { skip('objective', d.id, 'noCompany'); continue; }
      const result = appendObjective(anchor, objectiveInput(d), company.name, todayIn());
      if (!result.ok) { skip('objective', d.id, 'incomplete', result.errors.join(', ')); continue; }
      anchor = result.anchor;
      plan('objective', d.id, d);
    }
    const trial = saveAllDrafts(kpisForScope(useKpis.getState().value, useKpis.getState().scope), kpiDrafts);
    const failed = new Set(trial.errors.map((e) => e.draftId));
    for (const id of kpiIds) {
      if (failed.has(id)) skip('kpiOkr', id, 'incomplete', trial.errors.filter((e) => e.draftId === id).map((e) => e.kind).join(', '));
      else plan('kpiOkr', id, null);
    }
  }

  const fieldDrafts = useFieldDrafts.getState().value;
  for (const step of IMPROVEMENT_STEPS) {
    const key = `${audience}:${step}`;
    const saved = fieldDrafts[key];
    if (!saved) continue;
    if (saved.lang !== lang) skip('fields', key, 'lang');
    else plan('fields', key, saved);
  }

  for (const [key, item] of Object.entries(ctx.deliverables.recommendations ?? {})) {
    if (!item.draft) continue;
    if (ofAudience(audience, key) || (internal && !key.includes(':'))) plan('recommendation', key, item);
  }

  for (const uc of useUseCases.getState().value) {
    if (uc.status !== 'draft' || !useCaseVisible(uc, audience, loaded.byId)) continue;
    if (useCaseGaps(uc, lang)) skip('useCase', uc.id, 'incomplete');
    else plan('useCase', uc.id, uc);
  }

  if (internal) {
    const targets = new Map([...projectDataTargets(ctx, lang, false), workflowTarget(ctx, lang)].map((target) => [target.id, target]));
    for (const draft of savedProjectDataDrafts(useProjectDataDrafts.getState().value)) {
      const target = targets.get(draft.id);
      if (draft.lang !== lang) skip('projectData', draft.id, 'lang');
      else if (!draft.patch) skip('projectData', draft.id, 'review', draft.label);
      else if (!target || target.baseline !== draft.baseline) skip('projectData', draft.id, 'stale', draft.label);
      else {
        try {
          validateDataPatch(target, draft.patch);
          plan('projectData', draft.id, draft);
        } catch (e) { skip('projectData', draft.id, 'invalid', errorText(e)); }
      }
    }
  }

  const drafts = normalizeTaskDrafts(useTaskDrafts.getState().value);
  const statuses = taskStatuses(ctx, drafts, audience);
  for (const [todoId, s] of statuses) {
    if (!drafts[taskDraftKey(audience, todoId)]) continue;
    if (s.state === 'ready' || s.state === 'open') plan('task', todoId, null);
    else if (s.state === 'invalid') skip('task', todoId, s.regresses?.length ? 'regress' : 'invalid', s.error);
    else if (s.state === 'viaOther') skip('task', todoId, 'viaOther', s.by);
    else if (s.state === 'done') skip('task', todoId, 'done');
  }

  return { scope, audience, lang, items, skipped, doneBefore: countDone(ctx) };
}

function activeCompany() {
  const { target, projects, companies } = useProjects.getState();
  if (target.kind !== 'project') return null;
  const project = projects.find((p) => p.id === target.projectId);
  return companies.find((c) => c.id === project?.companyId) ?? null;
}

/** As the objective dialog saves it, keeping the draft's id so OKR drafts that already cite it stay linked. */
function objectiveInput(d: Parameters<typeof objectiveDraftInput>[0]) {
  const input = objectiveDraftInput(d);
  return { ...input, id: d.id, source: { ...input.source, type: input.basis === 'published' ? 'public' as const : 'internal' as const } };
}

export class ApproveAllError extends Error {
  constructor(readonly code: 'target' | 'storage') {
    super(code);
    this.name = 'ApproveAllError';
  }
}

/**
 * D-70: approves the planned drafts with each kind's own approval, in dependency order: the step summaries (a stamp on the
 * figures they were checked against), the strategy map, the diagnosis and the solutions, the company objectives, KPIs and
 * OKRs, the deliverable fields (empty fields only), the task recommendations, the use cases, and last the task drafts,
 * re-judged on the data the earlier approvals produced. A draft changed since the plan is skipped; nothing a person entered
 * is overwritten.
 */
export async function approveAllDrafts(plan: ApprovalPlan): Promise<ApprovalResult> {
  const { audience, lang, scope } = plan;
  const sameTarget = () => currentScope() === scope;
  if (!sameTarget()) throw new ApproveAllError('target');
  const approved = Object.fromEntries(DRAFT_KINDS.map((k) => [k, 0])) as Record<DraftKind, number>;
  const skipped: SkippedDraft[] = [...plan.skipped];
  let keptHuman = 0;
  const at = new Date().toISOString();
  const editor = by();
  const meta = { by: editor, at };
  const planned = (kind: DraftKind) => plan.items.filter((i) => i.kind === kind);
  const unchanged = (item: PlannedDraft, now: unknown) => {
    if (json(now) === item.snapshot) return true;
    skipped.push({ kind: item.kind, key: item.key, reason: 'changed' });
    return false;
  };
  const failed = (item: PlannedDraft, e: unknown) => skipped.push({ kind: item.kind, key: item.key, reason: 'error', detail: errorText(e) });

  for (const item of planned('brief')) {
    const now = useStepBriefs.getState().value[item.key];
    if (!unchanged(item, now) || !now || !item.brief) continue;
    try {
      const stamped = approveGeneratedBrief(now, item.brief, lang, editor, at);
      useStepBriefs.getState().set((value) => ({ ...value, [item.key]: stamped }));
      approved.brief += 1;
    } catch (e) { failed(item, e); }
  }

  for (const item of planned('overview')) {
    const draft = overviewDraftAt(item.key);
    if (!unchanged(item, draft) || !draft) continue;
    try {
      const raw = liveCheckContext();
      const proposal = validateOverviewProposal(draft.proposal, overviewContext(raw, audience), draft.step, draft.audience);
      const entities = proposalEntities(proposal, overviewContext(raw, audience));
      await commitPackChanges(entities.map((entity) => ({ op: 'upsert' as const, entity })), scope, raw.pack);
      if (!sameTarget()) throw new ApproveAllError('target');
      const value = useOverview.getState().value;
      const rest = item.key === 'shared'
        ? (({ draft: _draft, ...remaining }) => remaining)(value)
        : { ...value, stepDrafts: Object.fromEntries(Object.entries(value.stepDrafts ?? {}).filter(([key]) => key !== item.key)) };
      const next = { ...rest, axis: proposal.axis, objectiveIssues: proposal.objectiveIssues };
      const approvedBaseline = overviewBaseline({ ...liveCheckContext(), pack: loaded }, next);
      useOverview.getState().set({ ...next, approved: { ...draft, baseline: approvedBaseline, by: editor } });
      approved.overview += 1;
    } catch (e) {
      if (e instanceof ApproveAllError) throw e;
      failed(item, e);
    }
  }

  for (const item of planned('diagnosis')) {
    const draft = useDiagnosisDrafts.getState().value[item.key];
    if (!unchanged(item, draft) || !draft) continue;
    const data = normalizeDeliverables(useDeliverables.getState().value);
    keptHuman += [data.situation, draft.crux.issueIds.length ? data.crux : undefined, ...Object.keys(draft.issues).map((id) => data.framings?.[id])]
      .filter((x) => x?.origin === 'human').length;
    useDeliverables.getState().set(approveDiagnosis(data, draft, allParts(draft), meta, false));
    useDiagnosisDrafts.getState().set((value) => { const next = { ...value }; delete next[item.key]; return next; });
    approved.diagnosis += 1;
  }

  for (const item of planned('solution')) {
    const draft = useSolutionDrafts.getState().value[item.key];
    if (!unchanged(item, draft) || !draft) continue;
    const id = item.key.slice(audience.length + 1);
    try {
      const ctx = liveCheckContext();
      const solution = getEntity(id);
      const ts = threadOf(ctx).solutions.find((s) => s.id === id);
      if (solution?.kind !== 'solution' || !ts) throw new Error(id);
      const withProducts = solutionWithProducts(solution, draft);
      if (withProducts) await commitPackChange({ op: 'upsert', entity: withProducts });
      const candidates = attachmentCandidates(solution, ts, ctx, lang, entityVisible(ctx, audience), audience === 'internal');
      const own = ctx.strategy.sections[id] ?? {};
      keptHuman += Object.keys(draft.sections).filter((k) => !!own[k]?.trim() && !/to fill|要記入/i.test(own[k]!)).length;
      useStrategy.getState().set((prev) => applySolutionDraft(normalizeStrategy(prev), id, draft, candidates, meta));
      useSolutionDrafts.getState().set((value) => { const next = { ...value }; delete next[item.key]; return next; });
      approved.solution += 1;
    } catch (e) { failed(item, e); }
  }

  const objectives = planned('objective');
  if (objectives.length) {
    const company = activeCompany();
    let anchor = company ? latestCompanyAnchor(company.id)?.anchor ?? null : null;
    const saved: string[] = [];
    for (const item of objectives) {
      const draft = useObjectiveDrafts.getState().value.find((d) => d.id === item.key);
      if (!unchanged(item, draft) || !draft || !company) continue;
      const result = appendObjective(anchor, objectiveInput(draft), company.name, todayIn());
      if (!result.ok) { skipped.push({ kind: 'objective', key: item.key, reason: 'incomplete', detail: result.errors.join(', ') }); continue; }
      anchor = result.anchor;
      saved.push(item.key);
    }
    if (company && anchor && saved.length) {
      const stored = useProjects.getState().setCompanyAnchor(company.id, anchor);
      if (!stored.ok) objectives.filter((i) => saved.includes(i.key)).forEach((i) => failed(i, stored.reason));
      else {
        useObjectiveDrafts.getState().set((list) => list.filter((d) => !saved.includes(d.id)));
        approved.objective += saved.length;
      }
    }
  }

  if (planned('kpiOkr').length) {
    const kpis = useKpis.getState();
    const result = saveAllDrafts(kpisForScope(kpis.value, kpis.scope), useKpiDrafts.getState().value);
    if (result.saved) {
      useKpis.getState().set(result.data);
      useKpiDrafts.getState().set(result.drafts);
    }
    approved.kpiOkr += result.saved;
    const failedIds = new Set(result.errors.map((e) => e.draftId));
    for (const id of failedIds) {
      if (planned('kpiOkr').some((i) => i.key === id)) skipped.push({ kind: 'kpiOkr', key: id, reason: 'incomplete', detail: result.errors.filter((e) => e.draftId === id).map((e) => e.kind).join(', ') });
    }
  }

  for (const item of planned('fields')) {
    const saved = useFieldDrafts.getState().value[item.key];
    if (!unchanged(item, saved) || !saved) continue;
    const step = IMPROVEMENT_STEPS.find((s) => item.key === `${audience}:${s}`)!;
    try {
      const fills = savedProposals(saved.fills);
      if (fills.length) {
        // Against the data as it is now: a value entered meanwhile is kept, never overwritten.
        const live = { ...liveCheckContext(), pack: loaded };
        const change = fillChanges(live, fills, at, audience);
        await commitPackChanges(change.changes, scope, live.pack);
        if (!sameTarget()) throw new ApproveAllError('target');
        useDeliverables.getState().set((v) => mergeFills(normalizeDeliverables(v), change.fills));
        keptHuman += change.skipped.length;
      }
      const doc = normalizeDeliverables(useDeliverables.getState().value).docs[step] ?? {};
      keptHuman += STEP_DEFS[step].fields.filter((f) => saved.fields[f.id] && doc[f.id]?.text.trim()).length;
      useDeliverables.getState().set((v) => applyDraft(normalizeDeliverables(v), step, saved.fields, { overwrite: false, mock: false, at }).data);
      useFieldDrafts.getState().set((value) => { const next = { ...value }; delete next[item.key]; return next; });
      approved.fields += 1;
    } catch (e) {
      if (e instanceof ApproveAllError) throw e;
      failed(item, e);
    }
  }

  for (const item of planned('recommendation')) {
    const data = normalizeDeliverables(useDeliverables.getState().value);
    const now = data.recommendations?.[item.key];
    if (!unchanged(item, now) || !now?.draft) continue;
    const key = item.key.includes(':') ? item.key : `${audience}:${item.key}`;
    const recommendations = { ...data.recommendations, [key]: { approved: { ...now.draft, ...meta } } };
    if (key !== item.key) delete recommendations[item.key];
    useDeliverables.getState().set({ ...data, recommendations });
    approved.recommendation += 1;
  }

  for (const item of planned('useCase')) {
    const list = useUseCases.getState().value;
    const uc = list.find((u) => u.id === item.key);
    if (!unchanged(item, uc) || !uc) continue;
    const { status: _status, ...rest } = uc;
    const confirmed: UseCase = { ...rest, classification: uc.classification ?? 'internal', updatedAt: at };
    // A draft written from a registered use case takes its place (and id) once confirmed, as the use-case screen does.
    const originalId = uc.presentation?.basedOnId;
    const original = originalId ? list.find((u) => u.id === originalId && u.id !== uc.id && isConfirmedUseCase(u) && useCaseVisible(u, audience, loaded.byId)) : undefined;
    if (original && confirmed.presentation) {
      const { basedOnId: _basedOn, ...presentation } = confirmed.presentation;
      const merged: UseCase = { ...confirmed, id: original.id, presentation, ...(original.derivedFrom ? { derivedFrom: original.derivedFrom } : {}) };
      useUseCases.getState().set(list.filter((u) => u.id !== uc.id).map((u) => (u.id === original.id ? merged : u)));
    } else {
      useUseCases.getState().set(list.map((u) => (u.id === uc.id ? confirmed : u)));
    }
    approved.useCase += 1;
  }

  const projectData = planned('projectData');
  for (const item of [...projectData.filter((i) => i.key === 'process:workflow'), ...projectData.filter((i) => i.key !== 'process:workflow')]) {
    const draft = savedProjectDataDrafts(useProjectDataDrafts.getState().value).find((d) => d.id === item.key && d.lang === lang);
    if (!unchanged(item, draft) || !draft) continue;
    const ctx = liveCheckContext();
    const target = draft.area === 'process' ? workflowTarget(ctx, lang) : projectDataTargets(ctx, lang, false).find((candidate) => candidate.id === draft.id);
    try {
      await approveProjectDataDraft(draft, target, scope, ctx.pack);
      approved.projectData += 1;
    } catch (e) {
      if (!sameTarget()) throw new ApproveAllError('target');
      failed(item, e);
    }
  }

  const taskIds = planned('task').map((i) => i.key);
  if (taskIds.length) {
    const approvedTasks = new Set<string>();
    const pending = () => {
      const ctx = liveCheckContext();
      return { ctx, order: approvalOrder(taskIds, taskStatuses(ctx, normalizeTaskDrafts(useTaskDrafts.getState().value), audience)) };
    };
    const first = pending();
    try {
      if (first.order.length) (await approveTaskDrafts(first.order, first.ctx, audience, lang)).forEach((id) => approvedTasks.add(id));
    } catch (e) {
      if (!(e instanceof TaskApprovalError) || e.code === 'storage') throw e instanceof TaskApprovalError ? new ApproveAllError('storage') : e;
      // One draft undoes another's result or changed meanwhile: approve the rest one at a time and report the ones that fail.
      for (const id of first.order) {
        if (approvedTasks.has(id)) continue;
        const { ctx, order } = pending();
        if (!order.includes(id)) continue;
        try {
          (await approveTaskDrafts([id], ctx, audience, lang)).forEach((x) => approvedTasks.add(x));
        } catch (error) {
          if (error instanceof TaskApprovalError && error.code === 'storage') throw new ApproveAllError('storage');
          skipped.push({ kind: 'task', key: id, reason: error instanceof TaskApprovalError && error.code === 'regress' ? 'regress' : 'error', detail: error instanceof TaskApprovalError ? error.detail : errorText(error) });
        }
      }
    }
    approved.task = approvedTasks.size;
    const statuses = taskStatuses(liveCheckContext(), normalizeTaskDrafts(useTaskDrafts.getState().value), audience);
    for (const id of taskIds) {
      if (approvedTasks.has(id) || skipped.some((s) => s.kind === 'task' && s.key === id)) continue;
      const s = statuses.get(id);
      // Completed meanwhile by the other approvals: its own draft is not applied (it could duplicate or overwrite the data
      // that completed it), and it stays a draft that is reported, never counted as approved or silently dropped.
      const reason: SkipReason = s?.state === 'done' ? 'completed' : s?.state === 'viaOther' ? 'viaOther'
        : s?.state === 'invalid' ? (s.regresses?.length ? 'regress' : 'invalid') : 'changed';
      skipped.push({ kind: 'task', key: id, reason, ...(s?.by ? { detail: s.by } : {}) });
    }
  }

  await flushDeviceStorage();
  if (deviceStatus() !== 'saved') throw new ApproveAllError('storage');
  const after = liveCheckContext();
  const briefs = useStepBriefs.getState().value;
  const briefsOutdated = IMPROVEMENT_STEPS.filter((step) => {
    const b = briefs[`${audience}:${step}`];
    return b?.approval?.at === at && b.hash !== briefOf(step, after, lang, audience).hash;
  }).length;
  return { approved, skipped, keptHuman, briefsOutdated, doneBefore: plan.doneBefore, doneAfter: countDone(after) };
}
