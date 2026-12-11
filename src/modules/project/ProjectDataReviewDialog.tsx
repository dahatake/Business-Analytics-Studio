import { useId, useState } from 'react';
import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, Select, Textarea } from '@fluentui/react-components';
import { deviceStatus, flushDeviceStorage } from '../../data/deviceStorage.ts';
import { useI18n, type MessageKey } from '../../i18n/index.ts';
import { hrefFor } from '../../state/router.ts';
import { useSettings } from '../../state/settings.ts';
import { EntityRef } from '../../ui/EntityRef.tsx';
import { liveCheckContext, useCheckContext } from './deliverablesUi.tsx';
import { approveProjectDataDraft, DataDraftError, savedProjectDataDrafts, type DataTarget, type ProjectDataDraft, type ReviewArea } from './projectDataDrafts.ts';
import { projectDataTargets, workflowTarget } from './projectDataTargets.ts';
import { useProjectDataDrafts, useProjTransient } from './stores.ts';

const AREA_LABEL: Record<ReviewArea, MessageKey> = {
  analysis: 'proj.nav.analysis', usecases: 'uc.title', process: 'bp.title', aifirst: 'aif.nav',
  bizanalysis: 'ba.nav', map: 'nav.map', plan: 'nav.plan', catalog: 'uc.nav.catalog',
  directory: 'nav.directory', deliverables: 'dlv.nav',
};

const showValue = (value: unknown) => typeof value === 'string' ? value : JSON.stringify(value, null, 2) ?? '';

export function ProjectDataReviewDialog() {
  const { t, lang } = useI18n();
  const { value, scope } = useProjectDataDrafts();
  const audience = useSettings((s) => s.audience);
  const ctx = useCheckContext();
  const close = useProjTransient((s) => s.closeDataDraftReview);
  const [area, setArea] = useState('all');
  const [selected, setSelected] = useState<string>();
  const [editing, setEditing] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<string>();
  const titleId = useId();
  if (audience !== 'internal') return null;

  const drafts = savedProjectDataDrafts(value).filter((draft) => draft.lang === lang);
  const list = drafts.filter((item) => area === 'all' || item.area === area);
  const draft = list.find((item) => item.id === selected) ?? list[0];
  const currentTarget = (item: ProjectDataDraft, source = ctx): DataTarget | undefined =>
    item.area === 'process' ? workflowTarget(source, lang) : projectDataTargets(source, lang).find((target) => target.id === item.id);
  const target = draft ? currentTarget(draft) : undefined;
  const fresh = !!draft && target?.baseline === draft.baseline;
  const native = target?.link ?? (draft ? hrefFor(`/${draft.area}`) : undefined);
  const fieldNames = Object.keys(target?.fields ?? {});
  const changeSelection = () => { setEditing(null); setError(undefined); setSaved(undefined); };
  const inputValue = (field: string) => draft?.patch?.[field] ?? target?.fields?.[field];
  const initialEdit = (field: string) => {
    if (draft?.patch) return showValue(inputValue(field));
    if (target?.humanOnly && typeof inputValue(field) === 'number') return '';
    return showValue(inputValue(field));
  };
  const approve = async () => {
    if (!draft || busy || !fresh) return;
    setError(undefined);
    setSaved(undefined);
    setBusy(true);
    try {
      const live = liveCheckContext();
      const edited = editing ? Object.fromEntries(fieldNames.map((field) => [field,
        typeof inputValue(field) === 'string' ? editing[field] : JSON.parse(editing[field] ?? ''),
      ])) : undefined;
      await approveProjectDataDraft(draft, currentTarget(draft, live), scope, live.pack, edited);
      await flushDeviceStorage();
      if (deviceStatus() !== 'saved') throw new DataDraftError(t('dlv.batch.storageError'));
      setSaved(t('dlv.dataReview.saved', { name: draft.label }));
      setEditing(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(_, data) => { if (!data.open && !busy) close(); }}>
      <DialogSurface className="dlv-draft-surface dlv-batch-surface" data-testid="dlv-data-review">
        <DialogBody>
          <DialogTitle>{t('dlv.dataReview.title')}</DialogTitle>
          <DialogContent>
            <p>{t('dlv.dataReview.intro')}</p>
            <Field label={t('dlv.dataReview.area')}>
              <Select value={area} disabled={busy} onChange={(_, d) => { setArea(d.value); setSelected(undefined); changeSelection(); }} data-testid="dlv-data-review-area">
                <option value="all">{t('dlv.dataReview.all')}</option>
                {Object.entries(AREA_LABEL).filter(([key]) => drafts.some((item) => item.area === key)).map(([key, label]) =>
                  <option key={key} value={key}>{t(label)}{` (${drafts.filter((item) => item.area === key).length})`}</option>)}
              </Select>
            </Field>
            {list.length > 0 && (
              <Field label={t('dlv.dataReview.item')}>
                <Select value={draft?.id} disabled={busy} onChange={(_, d) => { setSelected(d.value); changeSelection(); }} data-testid="dlv-data-review-item">
                  {list.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </Select>
              </Field>
            )}
            {saved && <p role="status">{saved}</p>}
            {error && <p role="alert">{error}</p>}
            {!draft ? <p>{t('dlv.dataReview.empty')}</p> : (
              <section aria-labelledby={titleId} data-testid="dlv-data-review-selected">
                <h3 id={titleId}>{draft.label}</h3>
                <p>{draft.reason}</p>
                <strong>{t(draft.patch ? 'dlv.dataReview.draft' : 'dlv.dataReview.unresolved')}</strong>
                <p>{draft.note}</p>
                {draft.sourceIds.length > 0 && <ul aria-label={t('dlv.dataReview.sources')}>{draft.sourceIds.map((id) => <li key={id}><EntityRef id={id} /></li>)}</ul>}
                {!fresh && <p role="status">{t('dlv.dataReview.changed')}</p>}
                {fresh && target?.waitsForWorkflow && <p role="status">{t('dlv.dataReview.workflowFirst')}</p>}
                {target?.current && fieldNames.some((field) => Object.hasOwn(target.current!, field)) && (
                  <details>
                    <summary>{t('dlv.dataReview.current')}</summary>
                    <pre className="dlv-data-value">{showValue(Object.fromEntries(Object.entries(target.current).filter(([field]) => fieldNames.includes(field))))}</pre>
                  </details>
                )}
                {editing ? (
                  <>
                    <p>{t('dlv.dataReview.editHint')}</p>
                    {fieldNames.map((field) => (
                      <Field key={field} label={field}>
                        <Textarea rows={field === 'workflow' || Array.isArray(inputValue(field)) ? 7 : 2}
                          value={editing[field] ?? ''} disabled={busy}
                          onChange={(_, d) => setEditing((current) => current ? { ...current, [field]: d.value } : current)}
                          data-testid={`dlv-data-field-${field}`} />
                      </Field>
                    ))}
                  </>
                ) : draft.patch && (
                  <details>
                    <summary>{t('dlv.dataReview.values')}</summary>
                    {Object.entries(draft.patch).map(([field, value]) => (
                      <div key={field}><strong>{field}</strong><pre className="dlv-data-value">{showValue(value)}</pre></div>
                    ))}
                  </details>
                )}
                {native && <p><a href={native} onClick={close}>{t(fieldNames.length ? 'dlv.dataReview.openArea' : 'dlv.dataReview.edit')}</a></p>}
              </section>
            )}
          </DialogContent>
          <DialogActions>
            {fresh && fieldNames.length > 0 && (editing ? (
              <Button appearance="primary" disabled={busy} onClick={() => void approve()} data-testid="dlv-data-save-edit">{t('dlv.dataReview.saveEdit')}</Button>
            ) : (
              <>
                <Button appearance="primary" disabled={busy || !draft?.patch || target?.waitsForWorkflow} onClick={() => void approve()} data-testid="dlv-data-approve">{t('dlv.dataReview.approve')}</Button>
                <Button disabled={busy || target?.waitsForWorkflow} onClick={() => { setError(undefined); setEditing(Object.fromEntries(fieldNames.map((field) => [field, initialEdit(field)]))); }} data-testid="dlv-data-edit">{t('dlv.dataReview.edit')}</Button>
              </>
            ))}
            <Button disabled={busy} onClick={editing ? () => setEditing(null) : close}>{t(editing ? 'dlv.dataReview.cancel' : 'dlv.batch.close')}</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
