import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, MessageBar, MessageBarBody, Select, Spinner,
} from '@fluentui/react-components';
import { Sparkle20Regular } from '@fluentui/react-icons';
import { AiLiveError } from '../../ai/client.ts';
import { DELIVERABLE_DRAFT_TIMEOUT_MS } from '../../ai/policy.ts';
import { loaded } from '../../data/pack.ts';
import { useI18n } from '../../i18n/index.ts';
import { usePackVersion } from '../../state/packEdits.ts';
import { currentScope, useActiveProject, useCurrentScope, useProjects } from '../../state/projects.ts';
import { useSettings } from '../../state/settings.ts';
import { loc } from '../../state/text.ts';
import { reasonKey } from '../ai/AiCommon.tsx';
import { AiProgress } from '../ai/AiProgress.tsx';
import { openAiSettings } from '../ai/uiStore.ts';
import { effectiveWorkflow, useProcessEdits } from '../process/store.ts';
import { draftSources, requestUseCaseDraft, useCaseDraftContext, UseCaseDraftError } from './draft.ts';
import { UseCaseOverview } from './UseCaseOverview.tsx';
import { useCaseVisible, useUseCases, type UseCase } from './store.ts';

export function UseCaseDraftDialog({ open, initialSource, onClose, onSave }: {
  open: boolean;
  initialSource: string;
  onClose: () => void;
  onSave: (uc: UseCase) => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog open={open} onOpenChange={(_, d) => { if (!d.open) onClose(); }}>
      {open
        ? <Surface initialSource={initialSource} onClose={onClose} onSave={onSave} />
        : <DialogSurface aria-label={t('uc.ai.title')} />}
    </Dialog>
  );
}

function Surface({ initialSource, onClose, onSave }: {
  initialSource: string;
  onClose: () => void;
  onSave: (uc: UseCase) => void;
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

  const sources = useMemo(() => draftSources(loaded, audience, lang), [packVersion, audience, lang]);
  const sourceMissing = !!sourceId && !sources.some((s) => s.id === sourceId);
  const context = useMemo(() => useCaseDraftContext({
    pack: loaded, workflow: effectiveWorkflow(storedProcess).workflow, lang, audience, sourceId: sourceMissing ? '' : sourceId,
    company: company?.name ?? loc(loaded.pack.company.name, lang), project: project?.name ?? '',
    purpose: project?.brief?.purpose ?? '', focus: project?.brief?.focus ?? '', useCases,
  }), [packVersion, storedProcess, lang, audience, sourceId, sourceMissing, company, project, useCases]);
  const baseline = JSON.stringify(context);
  const stale = !!pending && (pending.baseline !== baseline || pending.scope !== scope || sourceMissing);
  const previewVisible = !!pending && pending.scope === scope && useCaseVisible(pending.uc, audience, loaded.byId);

  const generate = async () => {
    if (abort.current || sourceMissing) return;
    const controller = new AbortController();
    abort.current = controller;
    cancel.current?.focus();
    setBusy(true);
    setError('');
    try {
      const uc = await requestUseCaseDraft(context, scope, controller.signal);
      if (!controller.signal.aborted) setPending({ uc, baseline, scope });
    } catch (e) {
      if (!controller.signal.aborted) {
        const detail = e instanceof UseCaseDraftError ? t(`uc.ai.${e.code}`)
          : e instanceof AiLiveError ? `${e.reasons.map((r) => t(reasonKey(r))).join(' ')}${e.reasons.includes('liveFailed') ? ` (${e.message})` : ''}`
            : e instanceof Error ? e.message : String(e);
        setError(detail);
      }
    } finally {
      if (abort.current === controller) {
        abort.current = null;
        setBusy(false);
      }
    }
  };

  const save = () => {
    if (!pending || stale) return;
    const projects = useProjects.getState();
    const currentProject = projects.projects.find((p) => p.id === currentScope());
    const currentCompany = projects.companies.find((c) => c.id === currentProject?.companyId);
    const settings = useSettings.getState();
    try {
      const now = useCaseDraftContext({
        pack: loaded, workflow: effectiveWorkflow(useProcessEdits.getState().value).workflow,
        lang: settings.lang, audience: settings.audience, sourceId,
        company: currentCompany?.name ?? loc(loaded.pack.company.name, settings.lang), project: currentProject?.name ?? '',
        purpose: currentProject?.brief?.purpose ?? '', focus: currentProject?.brief?.focus ?? '', useCases: useUseCases.getState().value,
      });
      if (currentScope() !== pending.scope || JSON.stringify(now) !== pending.baseline) {
        setError(t('uc.ai.stale'));
        return;
      }
      onSave(pending.uc);
      onClose();
    } catch (e) {
      setError(e instanceof Error && e.message !== 'unavailableSource' ? e.message : t('uc.ai.stale'));
    }
  };

  return (
    <DialogSurface className="form-surface uc-draft-surface" data-testid="uc-ai-dialog" aria-describedby="uc-ai-intro">
      <DialogBody>
        <DialogTitle>{t('uc.ai.title')}</DialogTitle>
        <DialogContent className="uc-draft-content">
          <p id="uc-ai-intro">{t('uc.ai.intro')}</p>
          <p className="muted">{t('uc.ai.privacy')}</p>
          <Field label={t('uc.ai.source')} hint={t('uc.ai.sourceHint')}>
            <Select value={sourceId} onChange={(_, d) => setSourceId(d.value)} disabled={busy} data-testid="uc-ai-source">
              <option value="">{t('uc.ai.wholeProject')}</option>
              {sources.map((s) => <option key={s.id} value={s.id}>{t(`uc.ai.source.${s.kind}`)}: {s.name}</option>)}
            </Select>
          </Field>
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
