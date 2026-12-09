import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, Textarea } from '@fluentui/react-components';
import { AiLiveError, liveErrorCode } from '../../ai/client.ts';
import { DELIVERABLE_DRAFT_TIMEOUT_MS } from '../../ai/policy.ts';
import { deviceStatus, flushDeviceStorage } from '../../data/deviceStorage.ts';
import { useI18n } from '../../i18n/index.ts';
import { currentScope, useCurrentScope } from '../../state/projects.ts';
import { useSettings } from '../../state/settings.ts';
import { loc } from '../../state/text.ts';
import { EntityRef } from '../../ui/EntityRef.tsx';
import { reasonKey } from '../ai/AiCommon.tsx';
import { AiProgress } from '../ai/AiProgress.tsx';
import { batchSourceStamp } from './batchDraft.ts';
import { criterionMet, normalizeDeliverables, resultKey, STEP_DEFS, todoKey } from './deliverables.ts';
import { Refs, todoHref, useCheckContext } from './deliverablesUi.tsx';
import {
  applyContributionSuggestions, contributionCandidates, generalGrounding, generalResolutionRequest, GeneralResolutionError, isRuleRationale, provisionalTaskPlan, resolveGeneral,
} from './generalTaskResolution.ts';
import { useDeliverables, useProjTransient, useProjUi } from './stores.ts';
import { BulkDraftActions } from './BulkDraftActions.tsx';
import { approveTaskDrafts, saveTaskDraft } from './taskDraftCommit.ts';
import { draftLines, draftTask, editDraft, normalizeTaskDrafts, resolutionTransport, taskDraftKey, TaskOpSchema, taskStatuses, useTaskDrafts, type TaskDraft } from './taskDrafts.ts';
import { DataStateBadge, DataStateLegend, approvalError } from './taskDraftsUi.tsx';
import { OpEditor } from './TaskDraftDialogs.tsx';
import { resolutionTodo, type ResolutionInput } from './taskResolution.ts';

/** A local, reviewable proposal is always present, even if the task has no data that can safely be changed. */
export function GeneralTaskResolutionDialog({ todoId }: { todoId: string }) {
  const { t, lang } = useI18n();
  const ctx = useCheckContext();
  const scope = useCurrentScope();
  const audience = useSettings((s) => s.audience);
  const editor = useProjUi((s) => s.editor);
  const close = useProjTransient((s) => s.closeResolution);
  const step = Object.values(STEP_DEFS).find((def) => def.todos.some((todo) => todo.id === todoId))!.step;
  const [snapshot] = useState(() => {
    const input: ResolutionInput = { step, ctx, lang, audience, todoId };
    const saved = audience === 'internal' ? normalizeTaskDrafts(useTaskDrafts.getState().value)[taskDraftKey(audience, todoId)] : undefined;
    return { input, scope, editor, saved, stamp: batchSourceStamp(), savedText: ctx.deliverables.recommendations?.[taskDraftKey(audience, todoId)]?.draft };
  });
  const [stamp, setStamp] = useState(snapshot.stamp);
  const [draft, setDraft] = useState<TaskDraft | null>(() => snapshot.saved ?? null);
  const [initialPlan] = useState(() => {
    const textIsNewer = snapshot.savedText?.text.trim()
      && (!snapshot.saved?.rationale.trim() || Date.parse(snapshot.savedText.at) > Date.parse(snapshot.saved.at));
    const text = textIsNewer ? snapshot.savedText?.text : snapshot.saved?.rationale;
    // A rule draft's rationale explains its data edits; it is not a solution plan, so show the concrete provisional plan instead.
    const ruleOnly = !textIsNewer && !snapshot.saved?.rationaleState && !!text && isRuleRationale(text);
    return {
      text: (!ruleOnly && text) || provisionalTaskPlan(snapshot.input),
      state: (textIsNewer ? snapshot.savedText?.resolutionState : snapshot.saved?.rationaleState) ?? 'provisional',
      sourceIds: (textIsNewer ? snapshot.savedText?.resolutionSourceIds : snapshot.saved?.rationaleSourceIds) ?? [],
    };
  });
  const [plan, setPlan] = useState(initialPlan.text);
  const [planState, setPlanState] = useState<'provisional' | 'estimate' | 'human'>(initialPlan.state);
  const [cited, setCited] = useState<string[]>(initialPlan.sourceIds);
  const [contributionNotice, setContributionNotice] = useState<string | null>(null);
  const [repairNotice, setRepairNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [invalidOps, setInvalidOps] = useState<Set<number>>(() => new Set());
  const [busy, setBusy] = useState<'generate' | 'save' | 'apply' | null>(null);
  const [startedAt, setStartedAt] = useState<number>();
  const [saved, setSaved] = useState(false);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const running = useRef(false);
  const grounding = useMemo(() => generalGrounding(snapshot.input), [snapshot]);
  const visibleCited = cited.filter((id) => grounding.sources.some((source) => source.id === id));
  const result = resolutionTodo({ step, ctx, lang, audience, todoId });
  const stale = !applied && batchSourceStamp() !== stamp;
  const lines = useMemo(() => draft ? draftLines(draft, snapshot.input.ctx, lang) : [], [draft, snapshot, lang]);
  const status = useMemo(() => draft
    ? taskStatuses(snapshot.input.ctx, { [taskDraftKey(audience, todoId)]: draft }, audience).get(todoId)
    : undefined, [draft, snapshot, audience, todoId]);
  const safeDraft = !!draft && !draft.ops.some((op) => op.op === 'companyObjective');
  const overwritesExisting = todoId === 'sol-contribution' && !!draft && draft.ops.some((op) =>
    (op.op === 'contribution' && snapshot.input.ctx.strategy?.contributions.some((item) => item.id === op.value.id))
    || (op.op === 'kpi' && snapshot.input.ctx.kpi.kpis.some((item) => item.id === op.value.id)));
  const validOps = !!draft && draft.ops.every((op) => TaskOpSchema.safeParse(op).success);
  const canApply = safeDraft && !overwritesExisting && validOps && (status?.state === 'ready' || status?.state === 'open') && invalidOps.size === 0;
  const visibleRefs = (result.outcome?.refs ?? []).filter((ref) => {
    if (audience === 'internal') return true;
    return ref.type === 'field' || (ref.type === 'entity' && grounding.entities.some((entity) => entity.id === ref.id));
  });
  const visibleResult = audience === 'external' && result.outcome ? { ...result, outcome: { ...result.outcome, refs: visibleRefs } } : result;

  useEffect(() => {
    if (snapshot.saved || snapshot.input.audience !== 'internal') return;
    let active = true;
    void draftTask({ ...snapshot.input, editor: snapshot.editor }, null).then((value) => {
      if (active && batchSourceStamp() === snapshot.stamp && value) setDraft(value);
    }).catch((value: unknown) => {
      if (active) setError(t('dlv.resolve.general.localError', { detail: value instanceof Error ? value.message : String(value) }));
    });
    return () => { active = false; };
  }, [snapshot, t]);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (scope !== snapshot.scope || audience !== snapshot.input.audience || lang !== snapshot.input.lang) {
      controller.current?.abort();
      close();
    }
  }, [scope, audience, lang, snapshot, close]);

  const assertCurrent = () => {
    if (currentScope() !== snapshot.scope || batchSourceStamp() !== stamp) throw new Error(t('dlv.resolve.changed'));
  };
  const answerError = (value: unknown) => value instanceof GeneralResolutionError
    ? t(`dlv.resolve.general.error.${value.code}`)
    : value instanceof AiLiveError
      ? value.reasons.includes('liveFailed') ? t('dlv.batch.liveFailed', { detail: value.message }) : value.reasons.map((reason) => t(reasonKey(reason))).join(' ')
      : value instanceof Error ? value.message : String(value);

  const generate = async () => {
    if (running.current || applied || invalidOps.size > 0) return;
    running.current = true;
    const abort = new AbortController();
    controller.current = abort;
    setBusy('generate');
    setStartedAt(Date.now());
    setError(null);
    setRepairNotice(null);
    try {
      assertCurrent();
      const candidates = contributionCandidates(snapshot.input, grounding, draft);
      const request = generalResolutionRequest(snapshot.input, grounding, candidates);
      const transport = resolutionTransport(scope, abort.signal, (reasons) => reasons.map((reason) => t(reasonKey(reason as Parameters<typeof reasonKey>[0]))).join(' '), () => t('dlv.draft.tooLarge'));
      if (!transport.fits(request)) throw transport.tooLarge();
      const { answer, repairs } = await resolveGeneral(request, grounding, candidates, (next) => {
        if (!transport.fits(next)) throw transport.tooLarge();
        assertCurrent();
        return transport.send(next);
      }, { aborted: () => abort.signal.aborted, errorCode: liveErrorCode });
      if (abort.signal.aborted) return;
      assertCurrent();
      const generated = `${answer.proposal}\n${t('dlv.resolve.general.verify')}: ${answer.verification || t('dlv.resolve.plan.verify')}`;
      if (planState === 'human' && plan.trim()) {
        setPlan(`${plan.trim()}\n\n${t('dlv.resolve.general.additional')}:\n${generated}`);
      } else {
        setPlan(generated);
        setPlanState('estimate');
      }
      setCited(answer.sourceIds);
      const { sentences, citations, contributions } = answer.issues;
      setRepairNotice(repairs || sentences.length || citations.length || contributions.length
        ? t('dlv.resolve.general.repaired', { repairs, sentences: sentences.length, citations: citations.length, contributions: contributions.length })
        : null);
      setContributionNotice(candidates.length > answer.contributionDrafts.length
        ? t('dlv.resolve.general.contributionFallback', { n: candidates.length - answer.contributionDrafts.length }) : null);
      if (answer.contributionDrafts.length) setDraft((current) => current && applyContributionSuggestions(current, candidates, answer.contributionDrafts, snapshot.input));
      setSaved(false);
    } catch (value) {
      if (abort.signal.aborted) setError(t('dlv.batch.interrupted'));
      else setError(answerError(value));
    } finally {
      controller.current = null;
      running.current = false;
      setBusy(null);
    }
  };

  const draftWithPlan = () => draft && { ...draft, rationale: plan.trim(), rationaleSourceIds: visibleCited, rationaleState: planState };
  const save = async () => {
    if (running.current || !plan.trim()) return;
    running.current = true;
    setBusy('save');
    setError(null);
    try {
      assertCurrent();
      const candidate = draftWithPlan();
      if (candidate && canApply) {
        const savedCandidate = { ...candidate, at: new Date().toISOString() };
        saveTaskDraft(savedCandidate, audience);
        setDraft(savedCandidate);
      } else {
        useDeliverables.getState().set((value) => {
          const data = normalizeDeliverables(value);
          const key = taskDraftKey(audience, todoId);
          return {
            ...data,
            recommendations: { ...data.recommendations, [key]: {
              ...data.recommendations?.[key], draft: {
                text: plan.trim(), mock: false, at: new Date().toISOString(), resolutionSourceIds: visibleCited, resolutionState: planState,
              },
            } },
          };
        });
      }
      await flushDeviceStorage();
      if (deviceStatus() !== 'saved') throw new Error(t('dlv.batch.storageError'));
      setStamp(batchSourceStamp());
      setSaved(true);
    } catch (value) {
      setError(answerError(value));
    } finally {
      running.current = false;
      setBusy(null);
    }
  };

  const apply = async () => {
    const candidate = draftWithPlan();
    if (!candidate || !canApply || running.current) return;
    running.current = true;
    setBusy('apply');
    setError(null);
    try {
      assertCurrent();
      await approveTaskDrafts([todoId], snapshot.input.ctx, audience, lang, candidate);
      setApplied(true);
    } catch (value) {
      setError(approvalError(t, value));
    } finally {
      running.current = false;
      setBusy(null);
    }
  };

  const verdict = status?.state === 'ready' ? t('dlv.td.verify.ready')
    : status?.state === 'open' ? t('dlv.td.verify.open', { reason: status.outcome ? t(resultKey(status.outcome.code), status.outcome.vars) : '' })
      : status?.state === 'invalid' ? t('dlv.td.verify.invalid', { detail: status.regresses?.join(', ') || status.error || '' })
        : '';
  return (
    <Dialog open onOpenChange={(_, data) => { if (!data.open && !busy) close(); }}>
      <DialogSurface className="dlv-draft-surface form-surface" data-testid="dlv-resolve-dialog">
        <DialogBody>
          <DialogTitle>{t('dlv.resolve.title', { todo: t(todoKey(todoId)) })}</DialogTitle>
          <DialogContent>
            <p>{t('dlv.resolve.general.note')}</p>
            <p>{audience === 'external' ? t('dlv.resolve.externalStatus') : t(resultKey(result.outcome!.code), result.outcome!.vars)}</p>
            <Refs refs={visibleRefs} />
            {busy === 'generate' && <AiProgress stage="generate" startedAt={startedAt} limitMs={DELIVERABLE_DRAFT_TIMEOUT_MS} result="process" testId="dlv-resolve-progress" />}
            {error && <p role="alert" data-testid="dlv-resolve-error">{error}</p>}
            {stale && <p role="alert">{t('dlv.resolve.changed')}</p>}
            {applied ? (
              <p role="status" data-testid="dlv-resolve-result">{t(criterionMet(result) ? 'dlv.resolve.resolved' : 'dlv.resolve.general.appliedOpen')}</p>
            ) : (
              <>
                <div data-testid="dlv-resolve-recommendation">
                  <DataStateBadge state={planState} />
                  <Field label={t('dlv.resolve.general.plan')} hint={t('dlv.resolve.general.planHint')}>
                    <Textarea value={plan} resize="vertical" rows={6} disabled={!!busy}
                      onChange={(_, data) => { setPlan(data.value); setPlanState('human'); setCited([]); setSaved(false); }}
                      data-testid="dlv-resolve-general-plan" />
                  </Field>
                  {!plan.trim() && <p className="proj-prewrap">{provisionalTaskPlan(snapshot.input)}</p>}
                  {repairNotice && <p role="status" data-testid="dlv-resolve-general-repaired">{repairNotice}</p>}
                </div>
                <section aria-label={t('dlv.resolve.general.sources')}>
                  <strong>{t('dlv.resolve.general.sources')}</strong>
                  <p>{grounding.sources.length ? t('dlv.resolve.general.sourcesNote') : t('dlv.resolve.general.noSources')}</p>
                  {grounding.sources.length > 0 && (
                    <ul data-testid="dlv-resolve-general-sources">
                      {grounding.sources.map((source) => (
                        <li key={source.id}>
                          <EntityRef id={source.id} />{visibleCited.includes(source.id) ? ` ${t('dlv.resolve.general.cited')}` : ''}
                          <p className="proj-prewrap">{loc(source.description, lang)}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  {grounding.sources.length > 0 && !visibleCited.length && <p>{t('dlv.resolve.unsourced')}</p>}
                </section>
                {draft && (
                  <>
                    <p>{t(todoId === 'sol-contribution' ? 'dlv.resolve.general.contributionOperationsNote' : 'dlv.resolve.general.operationsNote')}</p>
                    {contributionNotice && <p role="status">{contributionNotice}</p>}
                    <p role="status" data-testid="dlv-resolve-preview">{verdict || t('dlv.resolve.general.unavailable')}</p>
                    {!safeDraft && <p role="status">{t('dlv.resolve.general.unavailable')}</p>}
                    {overwritesExisting && <p role="alert">{t('dlv.resolve.general.overwrite')}</p>}
                    {!validOps && <p role="alert">{t('dlv.td.edit.invalid', { detail: t('dlv.td.badAnswer') })}</p>}
                    {!canApply && <p>{t('dlv.resolve.general.saveTextOnly')}</p>}
                    {draft.notice && <p className="proj-prewrap">{draft.notice}</p>}
                    <DataStateLegend />
                    <ol className="dlv-td-lines" data-testid="dlv-resolve-general-operations">
                      {lines.map((line) => <li key={line.key}><DataStateBadge state={line.state} /><span className="proj-prewrap">{line.text}</span></li>)}
                    </ol>
                    {editing && draft.ops.map((op, index) => (
                      <fieldset key={index} disabled={!!busy}>
                        <legend>{lines.find((line) => line.key === String(index))?.text.split('\n')[0]}</legend>
                        <OpEditor op={op} index={index} onChange={(next, keys) => { setDraft(editDraft(draft, index, next, keys)); setSaved(false); }}
                          onValidityChange={(valid) => setInvalidOps((prev) => {
                            const next = new Set(prev);
                            if (valid) next.delete(index); else next.add(index);
                            return next;
                          })} />
                      </fieldset>
                    ))}
                  </>
                )}
                {!draft && <p role="status" data-testid="dlv-resolve-general-unavailable">{t('dlv.resolve.general.unavailable')}</p>}
                {saved && <p role="status" data-testid="dlv-resolve-general-saved">{t('dlv.resolve.general.saved')}</p>}
              </>
            )}
            <p><a href={todoHref(visibleResult)} onClick={() => { if (!busy) close(); }}>{t('dlv.task.openAction')}</a></p>
          </DialogContent>
          <DialogActions>
            <BulkDraftActions busy={!!busy} />
            {!applied && <Button disabled={!!busy || stale || invalidOps.size > 0} onClick={() => void generate()} data-testid="dlv-resolve-generate">{t('dlv.resolve.generate')}</Button>}
            {!applied && draft && <Button disabled={!!busy || (editing && invalidOps.size > 0)} onClick={() => setEditing(!editing)} data-testid="dlv-resolve-general-edit">{t(editing ? 'dlv.resolve.general.editDone' : 'dlv.td.edit')}</Button>}
            {!applied && <Button disabled={!!busy || stale || !plan.trim() || invalidOps.size > 0} onClick={() => void save()} data-testid="dlv-resolve-general-save">{t('dlv.resolve.general.save')}</Button>}
            {!applied && draft && <Button appearance="primary" disabled={!!busy || stale || !plan.trim() || !canApply} onClick={() => void apply()} data-testid="dlv-resolve-apply">{t('dlv.resolve.apply')}</Button>}
            {busy === 'generate' && <Button onClick={() => controller.current?.abort()}>{t('dlv.batch.stop')}</Button>}
            <Button disabled={!!busy} onClick={close}>{t('dlv.batch.close')}</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
