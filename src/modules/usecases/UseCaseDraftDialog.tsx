import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, MessageBar, MessageBarBody, Select, Spinner,
} from '@fluentui/react-components';
import { Sparkle20Regular } from '@fluentui/react-icons';
import { AiLiveError } from '../../ai/client.ts';
import { DELIVERABLE_DRAFT_TIMEOUT_MS } from '../../ai/policy.ts';
import { deviceStatus, flushDeviceStorage } from '../../data/deviceStorage.ts';
import { loaded } from '../../data/pack.ts';
import { useI18n, type MessageKey } from '../../i18n/index.ts';
import { personaLabel } from '../../state/personas.ts';
import { usePackVersion } from '../../state/packEdits.ts';
import { currentScope, useActiveProject, useCurrentScope, useProjects } from '../../state/projects.ts';
import { useSettings } from '../../state/settings.ts';
import { loc } from '../../state/text.ts';
import { reasonKey } from '../ai/AiCommon.tsx';
import { AiProgress } from '../ai/AiProgress.tsx';
import { ProgressHeader, ProgressStepMarker, ProgressTrack, progressClock, useProgressTime, type ProgressStatus } from '../../ui/Progress.tsx';
import { openAiSettings } from '../ai/uiStore.ts';
import { effectiveWorkflow, useProcessEdits } from '../process/store.ts';
import { openCandidates } from './derive.ts';
import {
  draftSources, requestUseCaseDraft, useCaseBatchTargets, useCaseDraftContext, UseCaseDraftError, type UseCaseBatchTarget, type UseCaseDraftContext,
} from './draft.ts';
import { UseCaseOverview } from './UseCaseOverview.tsx';
import { useCaseVisible, useUseCases, type UseCase } from './store.ts';

/** The source option that drafts every use case shown in the list, one request each. */
export const ALL_LISTED = '__all-listed__';

/** The context from the stores as they are now, to detect changes made while a request was running. */
function liveContext(sourceId: string, base?: UseCase): UseCaseDraftContext {
  const projects = useProjects.getState();
  const project = projects.projects.find((p) => p.id === currentScope());
  const company = projects.companies.find((c) => c.id === project?.companyId);
  const settings = useSettings.getState();
  return useCaseDraftContext({
    pack: loaded, workflow: effectiveWorkflow(useProcessEdits.getState().value).workflow,
    lang: settings.lang, audience: settings.audience, sourceId,
    company: company?.name ?? loc(loaded.pack.company.name, settings.lang), project: project?.name ?? '',
    purpose: project?.brief?.purpose ?? '', focus: project?.brief?.focus ?? '', useCases: useUseCases.getState().value,
    ...(base ? { base } : {}),
  });
}

function errorDetail(e: unknown, t: ReturnType<typeof useI18n>['t']): string {
  return e instanceof UseCaseDraftError ? t(`uc.ai.${e.code}`)
    : e instanceof AiLiveError ? `${e.reasons.map((r) => t(reasonKey(r))).join(' ')}${e.reasons.includes('liveFailed') ? ` (${e.message})` : ''}`
      : e instanceof Error ? e.message : String(e);
}

export function UseCaseDraftDialog({ open, initialSource, listed, onClose, onSave, onSaveListed, onOpen }: {
  open: boolean;
  initialSource: string;
  /** The use cases shown in the list (drafts, registered and candidates under the current filter). */
  listed: UseCase[];
  onClose: () => void;
  onSave: (uc: UseCase) => void;
  /** Saves one draft of the all-list generation without leaving the dialog. */
  onSaveListed: (uc: UseCase) => string;
  onOpen: (id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog open={open} onOpenChange={(_, d) => { if (!d.open) onClose(); }}>
      {open
        ? <Surface initialSource={initialSource} listed={listed} onClose={onClose} onSave={onSave} onSaveListed={onSaveListed} onOpen={onOpen} />
        : <DialogSurface aria-label={t('uc.ai.title')} />}
    </Dialog>
  );
}

function Surface({ initialSource, listed, onClose, onSave, onSaveListed, onOpen }: {
  initialSource: string;
  listed: UseCase[];
  onClose: () => void;
  onSave: (uc: UseCase) => void;
  onSaveListed: (uc: UseCase) => string;
  onOpen: (id: string) => void;
}) {
  const { t, lang } = useI18n();
  const audience = useSettings((s) => s.audience);
  const scope = useCurrentScope();
  const { project, company } = useActiveProject();
  const packVersion = usePackVersion((s) => s.version);
  const storedProcess = useProcessEdits((s) => s.value);
  const useCases = useUseCases((s) => s.value);
  const [sourceId, setSourceId] = useState(initialSource);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<{ uc: UseCase; baseline: string; scope: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const batch = sourceId === ALL_LISTED;
  const sources = useMemo(() => draftSources(loaded, audience, lang), [packVersion, audience, lang]);
  const sourceMissing = !batch && !!sourceId && !sources.some((s) => s.id === sourceId);
  const context = useMemo(() => batch ? null : useCaseDraftContext({
    pack: loaded, workflow: effectiveWorkflow(storedProcess).workflow, lang, audience, sourceId: sourceMissing ? '' : sourceId,
    company: company?.name ?? loc(loaded.pack.company.name, lang), project: project?.name ?? '',
    purpose: project?.brief?.purpose ?? '', focus: project?.brief?.focus ?? '', useCases,
  }), [batch, packVersion, storedProcess, lang, audience, sourceId, sourceMissing, company, project, useCases]);
  const baseline = JSON.stringify(context);
  const stale = !!pending && (pending.baseline !== baseline || pending.scope !== scope || sourceMissing);
  const previewVisible = !!pending && pending.scope === scope && useCaseVisible(pending.uc, audience, loaded.byId);

  const generate = async () => {
    if (abort.current || sourceMissing || !context) return;
    const controller = new AbortController();
    abort.current = controller;
    cancel.current?.focus();
    setBusy(true);
    setError('');
    try {
      const uc = await requestUseCaseDraft(context, scope, controller.signal);
      if (!controller.signal.aborted) setPending({ uc, baseline, scope });
    } catch (e) {
      if (!controller.signal.aborted) setError(errorDetail(e, t));
    } finally {
      if (abort.current === controller) {
        abort.current = null;
        setBusy(false);
      }
    }
  };

  const save = () => {
    if (!pending || stale) return;
    try {
      if (currentScope() !== pending.scope || JSON.stringify(liveContext(sourceId)) !== pending.baseline) {
        setError(t('uc.ai.stale'));
        return;
      }
      onSave(pending.uc);
      onClose();
    } catch (e) {
      setError(e instanceof Error && e.message !== 'unavailableSource' ? e.message : t('uc.ai.stale'));
    }
  };

  const header = (
    <>
      <p id="uc-ai-intro">{t('uc.ai.intro')}</p>
      <p className="muted">{t('uc.ai.privacy')}</p>
      <Field label={t('uc.ai.source')} hint={t(batch ? 'uc.ai.batch.hint' : 'uc.ai.sourceHint')}>
        <Select value={sourceId} onChange={(_, d) => { setSourceId(d.value); setError(''); }} disabled={busy} data-testid="uc-ai-source">
          <option value="">{t('uc.ai.wholeProject')}</option>
          <option value={ALL_LISTED}>{t('uc.ai.allListed', { n: listed.length })}</option>
          {sources.map((s) => <option key={s.id} value={s.id}>{t(`uc.ai.source.${s.kind}`)}: {s.name}</option>)}
        </Select>
      </Field>
    </>
  );

  if (batch) {
    return (
      <DialogSurface className="form-surface uc-draft-surface" data-testid="uc-ai-dialog" aria-describedby="uc-ai-intro">
        <DialogBody>
          <DialogTitle>{t('uc.ai.title')}</DialogTitle>
          <BatchBody header={header} listed={listed} onBusy={setBusy} onSaved={onSaveListed} onOpen={onOpen} onClose={onClose} />
        </DialogBody>
      </DialogSurface>
    );
  }

  return (
    <DialogSurface className="form-surface uc-draft-surface" data-testid="uc-ai-dialog" aria-describedby="uc-ai-intro">
      <DialogBody>
        <DialogTitle>{t('uc.ai.title')}</DialogTitle>
        <DialogContent className="uc-draft-content">
          {header}
          {sourceMissing && <p role="alert" className="uc-error">{t('uc.ai.sourceMissing')}</p>}
          <div className="toolbar">
            <Button appearance="primary" icon={busy ? <Spinner size="tiny" aria-hidden /> : <Sparkle20Regular />} disabled={busy || sourceMissing}
              onClick={() => void generate()} data-testid="uc-ai-generate">
              {t(pending ? 'uc.ai.regenerate' : 'uc.ai.generate')}
            </Button>
            <Button disabled={busy} onClick={() => { onClose(); openAiSettings(); }}>{t('uc.ai.settings')}</Button>
          </div>
          {busy && <AiProgress stage="generate" limitMs={DELIVERABLE_DRAFT_TIMEOUT_MS} testId="uc-ai-progress" />}
          {error && <MessageBar intent="error" data-testid="uc-ai-error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
          {pending && (
            <section className="uc-draft-preview" aria-label={t('uc.ai.preview')} data-testid="uc-ai-preview">
              <h3>{t('uc.ai.preview')}</h3>
              <p>{t('uc.ai.review')}</p>
              {stale && <MessageBar intent="warning" data-testid="uc-ai-stale"><MessageBarBody>{t('uc.ai.stale')}</MessageBarBody></MessageBar>}
              {previewVisible ? (
                <>
                  <h3>{loc(pending.uc.name, lang)}</h3>
                  <p>{loc(pending.uc.summary, lang)}</p>
                  {pending.uc.relatedIds.length > 0 && (
                    <section aria-label={t('uc.ai.related')} data-testid="uc-ai-related">
                      <h4>{t('uc.ai.related')}</h4>
                      <ul>{pending.uc.relatedIds.map((id) => {
                        const entity = loaded.byId.get(id);
                        return <li key={id}>{entity ? loc(entity.name, lang) : id}</li>;
                      })}</ul>
                    </section>
                  )}
                  <UseCaseOverview uc={pending.uc} preview />
                </>
              ) : <p data-testid="uc-ai-preview-hidden">{t('uc.ai.previewHidden')}</p>}
            </section>
          )}
        </DialogContent>
        <DialogActions>
          <Button appearance="primary" disabled={!pending || stale || busy} onClick={save} data-testid="uc-ai-save">{t('uc.ai.save')}</Button>
          <Button ref={cancel} onClick={onClose}>{t('uc.editor.cancel')}</Button>
        </DialogActions>
      </DialogBody>
    </DialogSurface>
  );
}

type JobStatus = 'pending' | 'working' | 'done' | 'failed' | 'skipped';
const progressStatus = (value: JobStatus): ProgressStatus => value === 'working' ? 'running' : value;

/** The listed use case as it is now: a registered one by id, a candidate while it is still open. */
function currentBase(target: UseCase): UseCase | undefined {
  const list = useUseCases.getState().value;
  return target.origin === 'derived' ? openCandidates(list).find((c) => c.id === target.id) : list.find((u) => u.id === target.id);
}

/**
 * All-list generation: one request per listed use case, each answer saved as its own draft as soon as it is checked.
 * A failed use case does not stop the others; a stop keeps the drafts already saved and a retry runs only the rest.
 */
function BatchBody({ header, listed, onBusy, onSaved, onOpen, onClose }: {
  header: ReactNode;
  listed: UseCase[];
  onBusy: (busy: boolean) => void;
  onSaved: (uc: UseCase) => string;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const { t, lang, fmt } = useI18n();
  const [targets] = useState<UseCaseBatchTarget[]>(() => useCaseBatchTargets(listed, useUseCases.getState().value));
  const jobs = targets.filter((target) => !target.skip);
  const [statuses, setStatuses] = useState<Record<string, JobStatus>>(() => Object.fromEntries(targets.map((x) => [x.uc.id, x.skip ? 'skipped' : 'pending'])));
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [failures, setFailures] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [startedAt, setStartedAt] = useState<number>();
  const { elapsed } = useProgressTime(startedAt ?? 0, busy);
  const [error, setError] = useState('');
  const [interrupted, setInterrupted] = useState(false);
  const [current, setCurrent] = useState<{ id: string; startedAt: number } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const saved = useRef(new Set<string>());
  const stop = useRef<HTMLButtonElement>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const done = jobs.filter((job) => statuses[job.uc.id] === 'done').length;
  const failedCount = jobs.filter((job) => statuses[job.uc.id] === 'failed').length;
  const status = (id: string, value: JobStatus) => setStatuses((s) => ({ ...s, [id]: value }));
  const fail = (id: string, message: string) => {
    status(id, 'failed');
    setFailures((f) => ({ ...f, [id]: message }));
  };

  const run = async () => {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setStartedAt(Date.now());
    setBusy(true);
    onBusy(true);
    setError('');
    setInterrupted(false);
    requestAnimationFrame(() => stop.current?.focus());
    const scope = currentScope();
    let active = '';
    try {
      for (const job of jobs) {
        const id = job.uc.id;
        if (saved.current.has(id)) continue;
        active = id;
        status(id, 'working');
        setFailures(({ [id]: _, ...rest }) => rest);
        setCurrent({ id, startedAt: Date.now() });
        const base = currentBase(job.uc);
        if (!base || currentScope() !== scope) {
          fail(id, t('uc.ai.batch.changed'));
          continue;
        }
        let draft: UseCase;
        let stamp: string;
        try {
          const context = liveContext('', base);
          stamp = JSON.stringify(context);
          draft = await requestUseCaseDraft(context, scope, abort.signal);
        } catch (e) {
          if (abort.signal.aborted) throw e;
          // Consent, connection or settings problems apply to every use case, so the run stops at the first one.
          if (e instanceof AiLiveError && !e.reasons.includes('liveFailed')) {
            status(id, 'pending');
            throw e;
          }
          fail(id, errorDetail(e, t));
          continue;
        }
        if (abort.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        const now = currentBase(job.uc);
        let changed = currentScope() !== scope || !now || JSON.stringify(now) !== JSON.stringify(base);
        try {
          changed ||= JSON.stringify(liveContext('', now)) !== stamp;
        } catch {
          changed = true;
        }
        if (changed) {
          fail(id, t('uc.ai.stale'));
          continue;
        }
        const savedId = onSaved(draft);
        await flushDeviceStorage();
        if (deviceStatus() !== 'saved') throw new Error(t('uc.ai.batch.storageError'));
        setDrafts((d) => ({ ...d, [id]: savedId }));
        saved.current.add(id);
        status(id, 'done');
      }
      active = '';
    } catch (e) {
      if (abort.signal.aborted) {
        if (active) status(active, 'pending');
        setInterrupted(true);
      } else {
        if (active && !saved.current.has(active)) status(active, 'pending');
        setError(errorDetail(e, t));
      }
    } finally {
      controller.current = null;
      setCurrent(null);
      setBusy(false);
      onBusy(false);
    }
  };

  const statusKey = (target: UseCaseBatchTarget): MessageKey => target.skip
    ? `uc.ai.batch.skip.${target.skip}`
    : `uc.ai.batch.${statuses[target.uc.id] ?? 'pending'}` as MessageKey;
  const currentName = current ? targets.find((x) => x.uc.id === current.id)?.uc.name : undefined;

  return (
    <>
      <DialogContent className="uc-draft-content">
        {header}
        <p>{t('uc.ai.batch.intro')}</p>
        {jobs.length === 0 ? <p role="status" data-testid="uc-ai-batch-none">{t('uc.ai.batch.none')}</p> : (
          <>
            <ProgressHeader percent={fmt.percent(done / jobs.length)} label={currentName ? loc(currentName, lang) : undefined}
              time={startedAt === undefined ? undefined : t('ai.progress.time.start', { elapsed: progressClock(elapsed) })} />
            <ProgressTrack value={done / jobs.length} label={t('uc.ai.batch.progress', { done, total: jobs.length })}
              segments={jobs.map(({ uc }) => ({ id: uc.id, status: progressStatus(statuses[uc.id] ?? 'pending') }))} />
            <p role="status" data-testid="uc-ai-batch-progress">{t('uc.ai.batch.progress', { done, total: jobs.length })}</p>
          </>
        )}
        {current && currentName && (
          <section aria-label={t('uc.ai.batch.current', { name: loc(currentName, lang) })} data-testid="uc-ai-batch-current">
            <strong>{t('uc.ai.batch.current', { name: loc(currentName, lang) })}</strong>
            <AiProgress key={current.id} stage="generate" startedAt={current.startedAt} limitMs={DELIVERABLE_DRAFT_TIMEOUT_MS} testId="uc-ai-progress" />
          </section>
        )}
        {error && <MessageBar intent="error" data-testid="uc-ai-error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
        {!busy && !error && failedCount > 0 && <p role="alert" data-testid="uc-ai-batch-failed">{t('uc.ai.batch.someFailed', { n: failedCount })}</p>}
        {interrupted && <p role="status">{t('uc.ai.batch.interrupted')}</p>}
        {jobs.length > 0 && done === jobs.length && <p role="status" data-testid="uc-ai-batch-complete">{t('uc.ai.batch.complete')}</p>}
        <section aria-label={t('uc.ai.batch.list')}>
          <h3>{t('uc.ai.batch.list')}</h3>
          <ol className="progress-steps uc-batch-list">
            {targets.map((target) => {
              const id = target.uc.id;
              const value = statuses[id] ?? 'pending';
              return (
                <li key={id} data-testid={`uc-ai-batch-${id}`} data-status={value} aria-current={value === 'working' ? 'step' : undefined}>
                  <ProgressStepMarker status={progressStatus(value)} />
                  <span><strong>{loc(target.uc.name, lang)}</strong>
                    <small className="muted"> ({t(personaLabel(target.uc.persona))})</small>
                    {' — '}{t(statusKey(target))}</span>
                  {failures[id] && <p className="uc-error">{failures[id]}</p>}
                  {!busy && drafts[id] && (
                    <Button size="small" appearance="transparent" onClick={() => onOpen(drafts[id]!)}>{t('uc.ai.batch.open')}</Button>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      </DialogContent>
      <DialogActions>
        {busy
          ? <Button ref={stop} onClick={() => controller.current?.abort()} data-testid="uc-ai-batch-stop">{t('uc.ai.batch.stop')}</Button>
          : <Button appearance="primary" icon={<Sparkle20Regular />} disabled={done === jobs.length} onClick={() => void run()} data-testid="uc-ai-generate">
            {t(done > 0 || failedCount > 0 || interrupted || error ? 'uc.ai.batch.retry' : 'uc.ai.batch.generate', { n: jobs.length - done })}
          </Button>}
        <Button disabled={busy} onClick={() => { onClose(); openAiSettings(); }}>{t('uc.ai.settings')}</Button>
        <Button onClick={onClose}>{t('uc.ai.batch.close')}</Button>
      </DialogActions>
    </>
  );
}
