import { useEffect, useRef, useState } from 'react';
import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, ProgressBar, Spinner } from '@fluentui/react-components';
import { AiLiveError, liveErrorCode, preflight, readLedger, type Preflight } from '../../ai/client.ts';
import { type AiUse } from '../../ai/policy.ts';
import { aiRequestFits } from '../../ai/client.ts';
import { deviceStatus, flushDeviceStorage } from '../../data/deviceStorage.ts';
import { useI18n, type MessageKey } from '../../i18n/index.ts';
import { currentScope, useProjects } from '../../state/projects.ts';
import { hrefFor } from '../../state/router.ts';
import { useSettings } from '../../state/settings.ts';
import { recordsOfJob, summarizeTokens, tokenLineLabel, type TokenLine, type TokenSummary } from '../../ai/tokenUsage.ts';
import { reasonKey, TokenTable } from '../ai/AiCommon.tsx';
import { AiProgress, type AiStage } from '../ai/AiProgress.tsx';
import { useAiSettings } from '../ai/settingsStore.ts';
import { BATCH_FILL_STEP, batchIntervalMs, batchJobId, batchSourceStamp, createBatchPlan, runBatchJob, saveBatchResult, waitForBatchInterval, type BatchJob, type BatchJobProgress } from './batchDraft.ts';
import { useCheckContext } from './deliverablesUi.tsx';
import type { DraftMode } from './deliverableDraft.ts';
import { DraftModeChoice } from './DraftModeChoice.tsx';
import { PAYBACK_MAX_YEARS, todoKey } from './deliverables.ts';
import type { ObjectiveSearch } from './objectiveDraft.ts';
import { useOverview } from './overviewModel.ts';
import { useProjTransient, useProjUi } from './stores.ts';

type JobStatus = 'pending' | 'working' | 'waiting' | 'done' | 'failed' | 'skipped';
type JobStatuses = Record<string, JobStatus>;
type ActiveProgress = BatchJobProgress & { job: BatchJob; stage: AiStage; startedAt: number };

export function BatchDraftDialog() {
  const { t, lang } = useI18n();
  const ctx = useCheckContext();
  const audience = useSettings((s) => s.audience);
  const close = useProjTransient((s) => s.closeBatchDraft);
  const openDraft = useProjTransient((s) => s.openDraft);
  const openTaskReview = useProjTransient((s) => s.openTaskReview);
  const openDataDraftReview = useProjTransient((s) => s.openDataDraftReview);
  const [scope] = useState(currentScope);
  const [provider] = useState(() => useAiSettings.getState().provider);
  // D-68: a diff update by default; the mode can be changed until the first job has run.
  const plan = (value: DraftMode) => createBatchPlan(ctx, lang, audience, scope, useOverview.getState().value, value);
  const initialStatuses = (list: BatchJob[]): JobStatuses => Object.fromEntries(list.map((job) => [batchJobId(job), job.skipped ? 'skipped' : 'pending']));
  const [mode, setMode] = useState<DraftMode>('diff');
  const [jobs, setJobs] = useState(() => plan('diff'));
  const [statuses, setStatuses] = useState<JobStatuses>(() => initialStatuses(jobs));
  const [started, setStarted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failures, setFailures] = useState<{ id: string; name: string; message: string }[]>([]);
  const [interrupted, setInterrupted] = useState(false);
  const [activeProgress, setActiveProgress] = useState<ActiveProgress | null>(null);
  const [objectiveNotice, setObjectiveNotice] = useState<string | null>(null);
  const [fillNotice, setFillNotice] = useState<{ n: number; unacquired: number; warning?: string } | null>(null);
  const [fieldWarnings, setFieldWarnings] = useState<Record<string, string>>({});
  const [taskSummary, setTaskSummary] = useState<{ drafts: number; failed: string[] } | null>(null);
  const [dataSummary, setDataSummary] = useState<{ n: number; open: number; warning?: string } | null>(null);
  const completed = useRef(new Set<string>());
  const attempts = useRef(new Map<AiUse, number>());
  const [startedAt] = useState(() => new Date().toISOString());
  const [tokens, setTokens] = useState<TokenSummary | null>(null);
  const [initialSource] = useState(batchSourceStamp);
  const source = useRef(initialSource);
  const running = useRef(false);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => {
    controller.current?.abort();
    const target = useProjects.getState().target;
    if (target.kind === 'project') useProjUi.getState().unqueueAutoDraft(target.projectId);
  }, []);

  const nameOf = (job: BatchJob): string => {
    if (job.kind === 'fill') return t('dlv.batch.fill');
    if (job.kind === 'workflow') return t('bp.title');
    if (job.kind === 'diagnosis') return t('dlv.batch.diagnosis');
    if (job.kind === 'strategy') return t('dlv.batch.strategy');
    if (job.kind === 'objectives') return t('dlv.batch.objectives');
    if (job.kind === 'kpiOkr') return t('dlv.batch.kpiOkr');
    if (job.kind === 'solution') return t('dlv.batch.solution', { name: job.name });
    if (job.kind === 'tasks') return t('dlv.batch.tasks');
    if (job.kind === 'projectData') return t('dlv.dataReview.title');
    return t(job.kind === 'fields' ? 'dlv.batch.fields' : 'dlv.batch.brief', { step: t(`proj.step.${job.step}`) });
  };
  const tokenNameOf = (line: TokenLine): string => {
    const [stage, part] = line.step?.split(':') ?? [];
    const job = jobs.find((candidate) => candidate.request.use === line.use
      && (stage === batchJobId(candidate) || (!stage && candidate.kind === 'objectives')));
    if (!job) return tokenLineLabel(line, lang);
    let partKey: MessageKey | undefined;
    if (job.kind === 'tasks' && part) return `${nameOf(job)} — ${t(todoKey(part), { max: PAYBACK_MAX_YEARS })}`;
    if (job.kind === 'fields' && part === 'fields') partKey = 'dlv.batch.tokenFields';
    else if (job.kind === 'fields' && part === 'tasks') partKey = 'dlv.batch.tokenTasks';
    else if (job.kind === 'kpiOkr' && part === 'pick') partKey = 'dlv.batch.tokenPick';
    else if (job.kind === 'kpiOkr' && part === 'fill') partKey = 'dlv.batch.tokenFill';
    return `${nameOf(job)}${partKey ? ` — ${t(partKey)}` : ''}`;
  };
  const refreshTokens = () => {
    const uses = [...new Set(jobs.map((job) => job.request.use))];
    const summary = summarizeTokens(recordsOfJob(readLedger(), { scope, since: startedAt, uses }));
    setTokens(summary.total.calls > 0 ? summary : null);
  };
  const setStatus = (job: BatchJob, status: JobStatus) => setStatuses((current) => ({ ...current, [batchJobId(job)]: status }));
  const assertCurrent = () => {
    if (batchSourceStamp() !== source.current) {
      setInvalid(true);
      throw new Error(t('dlv.batch.changed'));
    }
  };
  const errorText = (value: unknown) => {
    if (liveErrorCode(value) === 'outputLimit') return t('dlv.batch.outputLimit');
    if (value instanceof AiLiveError) {
      return value.reasons.includes('liveFailed')
        ? t('dlv.batch.liveFailed', { detail: value.message })
        : value.reasons.map((reason) => t(reasonKey(reason))).join(' ');
    }
    return value instanceof Error ? value.message : String(value);
  };
  const searchNotice = (c: ObjectiveSearch) => {
    const notice = !c.workIqUsed ? t('dlv.batch.objectivesWorkIqOff')
      : c.workIqError || !c.workIqAnswers ? t('dlv.batch.objectivesWorkIqFailed', { detail: c.workIqError ?? t('dlv.batch.objectivesWorkIqEmpty') })
        : '';
    return [
      notice,
      c.workIqFailedSections ? t('workiq.partialSearch', { n: c.workIqFailedSections }) : '',
      c.workIqWithheld ? t('workiq.excludedMaterial') : '',
    ].filter(Boolean).join(' ') || null;
  };

  // D-41: only consent and the connection are checked; there is no daily count, interval or input-size limit.
  const prepare = (pending: BatchJob[]): Preflight[] => {
    const checks = pending.map((job) => preflight(job.request));
    for (let i = 0; i < pending.length; i += 1) {
      const job = pending[i]!;
      const check = checks[i]!;
      const reasons = check.reasons.filter((reason) => reason !== 'budget');
      if (reasons.length) throw new Error(`${nameOf(job)}: ${reasons.map((reason) => t(reasonKey(reason))).join(' ')}`);
      if (!aiRequestFits(job.request, check.context)) throw new Error(`${nameOf(job)}: ${t('dlv.draft.tooLarge')}`);
    }
    return checks;
  };

  const changeMode = (value: DraftMode) => {
    if (started || running.current) return;
    const next = plan(value);
    setMode(value);
    setJobs(next);
    setStatuses(initialStatuses(next));
  };

  const run = async () => {
    if (running.current || invalid) return;
    running.current = true;
    setStarted(true);
    setBusy(true);
    setError(null);
    setFailures([]);
    setInterrupted(false);
    const abort = new AbortController();
    controller.current = abort;
    let active: BatchJob | undefined;
    // D-44: a job the model could not answer is marked failed and the batch goes on; a changed source or a storage error still stops it.
    const failed: { id: string; name: string; message: string }[] = [];
    try {
      assertCurrent();
      const pending = jobs.filter((job) => !job.skipped && !completed.current.has(batchJobId(job)));
      prepare(pending);
      assertCurrent();
      for (const job of pending) {
        active = job;
        if (job.kind === 'objectives') setObjectiveNotice(null);
        assertCurrent();
        const delay = batchIntervalMs(job.request.use, attempts.current);
        if (delay > 0) setStatus(job, 'waiting');
        await waitForBatchInterval(delay, abort.signal);
        assertCurrent();
        setStatus(job, 'working');
        attempts.current.set(job.request.use, Date.now());
        let result;
        try {
          result = await runBatchJob(job, abort.signal, (progress) => {
            if (!abort.signal.aborted) {
              if (progress.objectiveSearch) setObjectiveNotice(searchNotice(progress.objectiveSearch));
              setActiveProgress({ job, stage: 'generate', startedAt: Date.now(), ...progress });
            }
          }).finally(refreshTokens);
        } catch (value) {
          if (abort.signal.aborted) throw value;
          setActiveProgress(null);
          failed.push({ id: batchJobId(job), name: nameOf(job), message: errorText(value) });
          setFailures([...failed]);
          setStatus(job, 'failed');
          active = undefined;
          continue;
        }
        if (abort.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        assertCurrent();
        setActiveProgress({ job, stage: 'verify', activity: 'generate', startedAt: Date.now() });
        saveBatchResult(job, result, ctx, audience, provider);
        source.current = batchSourceStamp();
        await flushDeviceStorage();
        if (deviceStatus() !== 'saved') throw new Error(t('dlv.batch.storageError'));
        assertCurrent();
        if (result.kind === 'objectives') setObjectiveNotice(searchNotice(result.collection));
        if (result.kind === 'fill') setFillNotice({
          n: result.proposals.length,
          unacquired: result.proposals.filter((p) => p.basis === 'unacquired').length,
          ...(result.warning ? { warning: result.warning } : {}),
        });
        if ((result.kind === 'fields' || result.kind === 'workflow') && result.warning) {
          const detail = result.warning;
          setFieldWarnings((current) => ({ ...current, [batchJobId(job)]: detail }));
        }
        if (result.kind === 'tasks') setTaskSummary({ drafts: result.drafts.length, failed: result.failed.map((f) => `${t(todoKey(f.todoId), { max: PAYBACK_MAX_YEARS })}: ${f.message}`) });
        if (result.kind === 'projectData') setDataSummary({ n: result.drafts.length, open: result.drafts.filter((draft) => draft.patch === null).length, warning: result.warning });
        completed.current.add(batchJobId(job));
        setStatus(job, 'done');
        setActiveProgress(null);
        active = undefined;
      }
      if (failed.length) setError(t('dlv.batch.someFailed', { n: failed.length }));
    } catch (value) {
      if (abort.signal.aborted) {
        if (active) setStatus(active, 'pending');
        setInterrupted(true);
      } else {
        if (active) setStatus(active, 'failed');
        setError(errorText(value));
      }
    } finally {
      controller.current = null;
      running.current = false;
      setActiveProgress(null);
      setBusy(false);
    }
  };

  const skipped = jobs.filter((job) => job.skipped).length;
  const done = Object.values(statuses).filter((status) => status === 'done' || status === 'skipped').length;
  const strategySkipped = !jobs.some((job) => job.kind === 'strategy');
  const review = (job: BatchJob) => {
    if (job.kind !== 'fields' && job.kind !== 'fill') return;
    close();
    openDraft(job.kind === 'fill' ? BATCH_FILL_STEP : job.step);
  };

  return (
      <Dialog open onOpenChange={(_, data) => { if (!data.open && !busy) close(); }}>
        <DialogSurface className="dlv-draft-surface dlv-batch-surface" data-testid="dlv-batch-dialog">
          <DialogBody>
            <DialogTitle>{t('dlv.batch.title')}</DialogTitle>
            <DialogContent tabIndex={0}>
              <p>{t('dlv.batch.intro', { n: jobs.length })}</p>
              <DraftModeChoice mode={mode} onChange={changeMode} disabled={busy || started} testId="dlv-batch-mode" />
              <p className="muted">{t(mode === 'diff' ? 'dlv.mode.diffHint' : 'dlv.mode.fullHint')}</p>
              <p role="status" data-testid="dlv-batch-plan">{t('dlv.batch.plan', { n: jobs.length - skipped, m: skipped })}</p>
              <p>{t('dlv.batch.note')}</p>
              <p className="muted">{t('dlv.batch.limits')}</p>
              {strategySkipped && <p role="status">{t('dlv.batch.strategySkipped')}</p>}
              <ProgressBar value={jobs.length ? done / jobs.length : 0} aria-label={t('dlv.batch.progress', { done, total: jobs.length })} data-testid="dlv-batch-progress-bar" />
              <p role="status" data-testid="dlv-batch-progress">{t('dlv.batch.progress', { done, total: jobs.length })}</p>
              {activeProgress && (
                <section className="dlv-batch-current" aria-label={t('dlv.batch.current', { name: nameOf(activeProgress.job) })} data-testid="dlv-batch-current">
                  <strong>{t('dlv.batch.current', { name: nameOf(activeProgress.job) })}</strong>
                  <AiProgress stage={activeProgress.stage} activity={activeProgress.activity} startedAt={activeProgress.startedAt} elapsedKind="stage"
                    limitMs={activeProgress.activity === 'workiq' ? undefined : activeProgress.job.request.timeoutMs}
                    detail={[
                      activeProgress.part ? t('ai.progress.part', activeProgress.part) : '',
                      activeProgress.retry ? t('ai.progress.retry') : '',
                    ].filter(Boolean).join(' ')}
                    testId="dlv-batch-current-progress" />
                </section>
              )}
              {error && (
                <div role="alert" data-testid="dlv-batch-error">
                  <p>{error}</p>
                  {failures.length > 0 && <ul>{failures.map((f) => <li key={f.id} data-testid={`dlv-batch-failure-${f.id}`}>{f.name}{': '}{f.message}</li>)}</ul>}
                </div>
              )}
              {interrupted && <p role="status">{t('dlv.batch.interrupted')}</p>}
              {started && done === jobs.length && !strategySkipped && <p role="status">{t('dlv.batch.complete')}</p>}
              {tokens && <TokenTable summary={tokens} testId="dlv-batch-tokens" caption={t('ai.tokens.job')} lineLabel={tokenNameOf} />}
              <ol className="dlv-batch-list">
                {jobs.map((job) => {
                  const id = batchJobId(job);
                  const status = statuses[id] ?? 'pending';
                  const statusKey = `dlv.batch.${status}` as MessageKey;
                  const ready = status === 'done' || status === 'skipped';
                  return (
                    <li key={id} data-testid={`dlv-batch-${id}`} data-status={status}>
                      <strong>{nameOf(job)}</strong>{' — '}{t(statusKey)}
                      {(status === 'working' || status === 'waiting') && <Spinner size="tiny" aria-hidden />}
                      {job.kind === 'objectives' && objectiveNotice && <p role="status" data-testid="dlv-batch-objectives-note">{objectiveNotice}</p>}
                      {job.kind === 'fill' && fillNotice && (
                        <>
                          <p role="status">{t('dlv.batch.fillResult', fillNotice)}</p>
                          {fillNotice.warning && <p role="alert">{t('dlv.fill.failed', { detail: fillNotice.warning })}</p>}
                        </>
                      )}
                      {fieldWarnings[id] && <p role="alert">{t('dlv.batch.liveFailed', { detail: fieldWarnings[id] })}</p>}
                      {!busy && ready && (job.kind === 'fields' || job.kind === 'fill') && <Button size="small" onClick={() => review(job)}>{t('dlv.batch.review')}</Button>}
                      {!busy && ready && job.kind === 'brief' && <a href={hrefFor('/step', { step: job.step })} onClick={close}>{t('dlv.batch.briefLink')}</a>}
                      {!busy && ready && (job.kind === 'workflow' || job.kind === 'projectData') && <Button size="small" onClick={() => { close(); openDataDraftReview(); }} data-testid={`dlv-batch-review-${job.kind}`}>{t('dlv.dataReview.title')}</Button>}
                      {job.kind === 'projectData' && dataSummary && (
                        <>
                          <p role="status">{t('dlv.dataReview.summary', dataSummary)}</p>
                          {dataSummary.warning && <p role="alert">{t('dlv.batch.liveFailed', { detail: dataSummary.warning })}</p>}
                        </>
                      )}
                      {!busy && ready && job.kind === 'diagnosis' && <a href={hrefFor('/step', { step: 'asis', view: 'details', target: 'step-diagnosis' })} onClick={close}>{t('dlv.batch.diagnosisLink')}</a>}
                      {!busy && ready && job.kind === 'strategy' && <a href={hrefFor('/', { draft: 'shared' })} onClick={close}>{t('dlv.batch.strategyLink')}</a>}
                      {!busy && ready && job.kind === 'objectives' && <a href={hrefFor('/')} onClick={close}>{t('dlv.batch.objectivesLink')}</a>}
                      {!busy && ready && job.kind === 'kpiOkr' && <a href={hrefFor('/analysis', { tab: 'kpi' })} onClick={close}>{t('dlv.batch.kpiOkrLink')}</a>}
                      {!busy && ready && job.kind === 'solution' && <a href={`${hrefFor('/deliverables', { step: 'deliverable' })}`} onClick={close}>{t('dlv.batch.solutionLink')}</a>}
                      {job.kind === 'tasks' && taskSummary && (
                        <div role="status" data-testid="dlv-batch-tasks-summary">
                          <p>{t('dlv.batch.tasksSummary', { n: taskSummary.drafts })}</p>
                          {taskSummary.failed.length > 0 && <ul>{taskSummary.failed.map((f) => <li key={f}>{f}</li>)}</ul>}
                        </div>
                      )}
                      {!busy && ready && job.kind === 'tasks' && <Button size="small" onClick={() => { close(); openTaskReview(); }} data-testid="dlv-batch-tasks-review">{t('dlv.batch.tasksLink')}</Button>}
                    </li>
                  );
                })}
              </ol>
            </DialogContent>
            <DialogActions>
              {busy
                ? <Button onClick={() => controller.current?.abort()} data-testid="dlv-batch-stop">{t('dlv.batch.stop')}</Button>
                : <Button appearance="primary" disabled={invalid || done === jobs.length} onClick={() => void run()} data-testid="dlv-batch-generate">
                  {t(started ? 'dlv.batch.retry' : 'dlv.batch.start')}
                </Button>}
              <Button disabled={busy} onClick={close}>{t('dlv.batch.close')}</Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
  );
}
