import { useState } from 'react';
import { Badge, Button, Field, Textarea } from '@fluentui/react-components';
import { ArrowDownload20Regular, Checkmark16Regular, Eye20Regular, Sparkle20Regular } from '@fluentui/react-icons';
import { useI18n, type Lang } from '../../i18n/index.ts';
import { glossaryMarkdown } from '../../i18n/plainTerms.ts';
import type { ImprovementStep } from '../../state/projects.ts';
import { Panel } from '../../ui/Panel.tsx';
import { PlainText } from '../../ui/PlainText.tsx';
import { AuthorBadge, downloadText, useTargetNames } from './common.tsx';
import { approveField, fieldHintKey, fieldIsVague, fieldKey, hasDate, hasNumber, normalizeDeliverables, setField, STEP_DEFS, type CheckContext, type FieldDef } from './deliverables.ts';
import { safeFileStem } from './actionPlan.ts';
import { ArtifactPreview } from './ArtifactPreview.tsx';
import { deliverableNameKey, todayIn } from './deliverablesUi.tsx';
import { useDeliverables, useFieldDrafts, useProjTransient, useProjUi } from './stores.ts';

const ESSENTIAL_FIELDS: Record<ImprovementStep, readonly string[]> = {
  asis: ['problem', 'evidence'],
  tobe: ['vision', 'success'],
  kpi: ['formula', 'dataSource', 'owner'],
  solution: ['options', 'acceptance'],
  deliverable: ['ask', 'roadmap', 'raci'],
};

export function StepArtifactField({ step, field, doc, rows = 5 }: {
  step: ImprovementStep; field: FieldDef; doc: CheckContext['deliverables']['docs'][ImprovementStep] | undefined; rows?: number;
}) {
  const { t, fmt } = useI18n();
  const set = useDeliverables((s) => s.set);
  const v = doc?.[field.id];
  const text = v?.text ?? '';
  const missing = text.trim() !== '' && fieldIsVague(field, text);
  const message = missing ? t(field.quantified && !hasNumber(text) ? 'dlv.screen.needNumber' : field.timeBound && !hasDate(text) ? 'dlv.screen.needDate' : 'dlv.screen.needSpecific') : undefined;
  const label = t(fieldKey(step, field.id));
  const approvedDate = v?.approved ? fmt.date(todayIn(undefined, new Date(v.approved.at))) : '';
  return (
    <div className="dlv-field" data-testid={`dlv-field-box-${field.id}`} data-author={v?.author ?? 'none'}>
      <Field
        label={{ children: (
          <span className="dlv-field-label">
            <PlainText text={label} />
            {v && !v.approved && <AuthorBadge author={v.author} mock={v.mock} />}
            {v?.approved && <Badge appearance="filled" color="success" data-testid={`dlv-approved-${field.id}`}>{t('dlv.screen.approved')}</Badge>}
          </span>
        ) }}
        hint={<PlainText text={t(fieldHintKey(step, field.id))} />}
        validationState={missing ? 'warning' : 'none'}
        validationMessage={message}
      >
        <Textarea
          id={`dlv-field-${field.id}`}
          value={text}
          resize="vertical"
          rows={rows}
          onChange={(_, d) => set((prev) => setField(normalizeDeliverables(prev), step, field.id, d.value ? { text: d.value, author: 'human', updatedAt: new Date().toISOString() } : null))}
          data-testid={`dlv-field-${field.id}`}
        />
      </Field>
      {v?.author === 'ai' && text.trim() !== '' && (
        <div className="dlv-field-actions">
          <Button size="small" appearance="primary" icon={<Checkmark16Regular />}
            aria-label={t('dlv.screen.approveField', { field: label })}
            onClick={() => set((prev) => approveField(normalizeDeliverables(prev), step, field.id, text, useProjUi.getState().editor.trim(), new Date().toISOString()))}
            data-testid={`dlv-approve-${field.id}`}
          >
            {t('dlv.screen.approve')}
          </Button>
        </div>
      )}
      {v?.approved && (
        <p className="muted dlv-field-approval" data-testid={`dlv-approval-${field.id}`}>
          {t(v.approved.by ? 'dlv.screen.approvedBy' : 'dlv.screen.approvedAnon', { date: approvedDate, by: v.approved.by })}
          {v.approved.mock ? ` ${t('dlv.screen.approvedMock')}` : ''}
        </p>
      )}
    </div>
  );
}

export function StepArtifact({ step, ctx }: { step: ImprovementStep; ctx: CheckContext }) {
  const { t, lang } = useI18n();
  const names = useTargetNames();
  const doc = ctx.deliverables.docs[step];
  const scope = useDeliverables((s) => s.scope);
  const [preview, setPreview] = useState<{ scope: string; step: ImprovementStep; lang: Lang; body: string; filename: string } | null>(null);
  const openDraft = useProjTransient((s) => s.openDraft);
  const savedDraft = useFieldDrafts((s) => s.value[`internal:${step}`]);
  const ids = ESSENTIAL_FIELDS[step];
  const fields = STEP_DEFS[step].fields.filter((f) => ids.includes(f.id)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  const notes = fields.map((f) => {
    const v = doc?.[f.id];
    return { field: f, text: v?.author === 'human' && !v.approved?.mock ? v.text.trim() : '' };
  });
  const count = notes.filter((n) => n.text).length;
  const title = t(deliverableNameKey(step));
  const artifact = () => {
    const body = [
      `# ${title} — ${t('ck.artifact.title')}`, '', `> ${t('ck.artifact.note')}`, '',
      ...notes.flatMap(({ field, text }) => [
        `## ${t(fieldKey(step, field.id))}`, '',
        text || t('ck.artifact.missing'),
        ...(text && fieldIsVague(field, text) ? ['', `> ${t('ck.artifact.check')}`] : []), '',
      ]),
    ].join('\n');
    const filename = `${safeFileStem(`${names.project}-${title}-${t('ck.artifact.title')}`)}.md`;
    return { scope, step, lang, body: body + glossaryMarkdown(body, lang), filename };
  };
  const save = ({ filename, body }: ReturnType<typeof artifact>) => downloadText(filename, body, 'text/markdown');
  return (
    <Panel title={t('ck.artifact.title')} testId="ck-artifact" className="span-full">
      <p className="ck-lead"><strong><PlainText text={title} /></strong> — {t('ck.artifact.note')}</p>
      <div className="dlv-fields ck-artifact-fields">
        {fields.map((f) => <StepArtifactField key={f.id} step={step} field={f} doc={doc} rows={2} />)}
      </div>
      <p className="muted ck-small" role="status" data-testid="ck-artifact-count">{t('ck.artifact.count', { count, total: fields.length })}</p>
      <div className="ck-actions">
        <Button appearance="primary" icon={<Eye20Regular />} onClick={() => setPreview(artifact())} data-testid="ck-artifact-preview">{t('dlv.preview.open')}</Button>
        <Button icon={<ArrowDownload20Regular />} disabled={!count} onClick={() => save(artifact())} data-testid="ck-artifact-save">{t('ck.artifact.save')}</Button>
        <Button icon={<Sparkle20Regular />} onClick={() => openDraft(step)} data-testid="ck-artifact-draft">
          {t(savedDraft?.lang === lang || savedDraft?.fills?.length ? 'dlv.draft.review' : 'ck.artifact.draft')}
        </Button>
      </div>
      {preview?.scope === scope && preview.step === step && preview.lang === lang && (
        <ArtifactPreview title={t('dlv.preview.title', { name: t('ck.artifact.title') })} onClose={() => setPreview(null)}
          busy={!count} onSave={() => save(preview)} testId="ck-artifact-preview-dialog">
          <pre className="dlv-preview-text">{preview.body}</pre>
        </ArtifactPreview>
      )}
    </Panel>
  );
}
