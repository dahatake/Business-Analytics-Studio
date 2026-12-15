import { useMemo, useState } from 'react';
import { Badge, Button } from '@fluentui/react-components';
import { ArrowDownload20Regular, FolderArrowRight20Regular } from '@fluentui/react-icons';
import { useI18n } from '../../i18n/index.ts';
import type { ImprovementStep } from '../../state/projects.ts';
import { hrefFor } from '../../state/router.ts';
import { useSettings } from '../../state/settings.ts';
import { Panel } from '../../ui/Panel.tsx';
import { PlainText } from '../../ui/PlainText.tsx';
import { effectiveWorkflow, useProcessEdits } from '../process/store.ts';
import { effectiveBa, useBaEdits } from '../bizanalysis/store.ts';
import { useWhyChains } from '../why/chains.ts';
import { buildAnalysisPackage } from './analysisPackage.ts';
import { packageEntries, packageHtml } from './analysisPackageHtml.ts';
import { docReadiness, docsForStep, LAYER_LABEL, QUALITY_GROUP_LABEL, QUALITY_GROUPS, type AnalysisPackage, type PkgDoc } from './analysisPackageModel.ts';
import { completionPrompt, packageFileNames, packageMarkdown } from './analysisPackageRender.ts';
import { useTargetNames } from './common.tsx';
import type { CheckContext } from './deliverables.ts';
import { DECISION, useDecisionReviews } from './decisionReview.ts';
import { canChooseLocation, saveFilesToFolder, saveTextAs, type SaveResult } from './saveFile.ts';

type Saver = { (): Promise<SaveResult> };

/** FR-401: the decision package of the project, built from the data in the language and for the audience on screen. */
export function useAnalysisPackage(ctx: CheckContext): AnalysisPackage {
  const { lang } = useI18n();
  const audience = useSettings((s) => s.audience);
  const stored = useProcessEdits((s) => s.value);
  const storedBa = useBaEdits((s) => s.value);
  const decisionState = useDecisionReviews((s) => s.value);
  const whyChains = useWhyChains((s) => s.value);
  const names = useTargetNames();
  return useMemo(() => buildAnalysisPackage({
    ctx, workflow: effectiveWorkflow(stored).workflow, businessAnalysis: effectiveBa(storedBa).data, audience, lang, company: names.company, project: names.project,
    decisionState, whyChains, generatedAt: new Date().toISOString(),
  }), [ctx, stored, storedBa, decisionState, whyChains, audience, lang, names.company, names.project]);
}

function DocCard({ doc }: { doc: PkgDoc }) {
  const { t, lang } = useI18n();
  const r = docReadiness(doc);
  return (
    <li className="dlv-pkg-doc" data-testid={`dlv-pkg-doc-${doc.id}`}>
      <div className="proj-row">
        <strong><PlainText text={`${doc.no}. ${doc.title}`} /></strong>
        <Badge appearance="tint" color="informative">{LAYER_LABEL[doc.layer][lang]}</Badge>
        <Badge appearance="tint" color={doc.gaps.length ? 'warning' : 'success'} data-testid={`dlv-pkg-open-${doc.id}`}>{doc.gaps.length ? t('dlv.pkg.open', { n: doc.gaps.length }) : t('dlv.pkg.noOpen')}</Badge>
        <span className="muted">{t('dlv.pkg.ready', { filled: r.filled, total: r.total })}</span>
      </div>
      <details className="dlv-pkg-details">
        <summary>{t('dlv.pkg.docDetails')}</summary>
        <p className="muted">{t('dlv.pkg.question', { q: doc.question })}</p>
        {doc.gaps.length > 0 && <ul className="dlv-pkg-gaps">
          {doc.gaps.map((g) => (
            <li key={g.id}>
              <span>{g.what}</span>{' '}
              <a href={hrefFor(g.href)}>{t('dlv.pkg.go')}</a>
              <br />
              <small className="muted">{t('dlv.pkg.raw', { raw: g.raw })}</small>
            </li>
          ))}
        </ul>}
      </details>
    </li>
  );
}

/**
 * FR-401: on every step's deliverable screen, the documents of the decision package this step feeds and what they
 * still miss; on the last step, the whole package. Each step can save the package as rich HTML, Markdown and the
 * Copilot prompt that fills the open items, to a place the person chooses.
 */
export function AnalysisPackagePanel({ step, ctx }: { step: ImprovementStep; ctx: CheckContext }) {
  const { t, lang } = useI18n();
  const pkg = useAnalysisPackage(ctx);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const files = packageFileNames(pkg);
  const docs = step === 'deliverable' ? pkg.docs : docsForStep(pkg, step);
  const ok = pkg.quality.filter((q) => q.ok).length;
  const report = (r: SaveResult, file: string) => setStatus(r === 'cancelled' ? t('dlv.pkg.cancelled') : t(r === 'saved' ? 'dlv.pkg.saved' : 'dlv.pkg.downloaded', { file }));
  const run = async (save: Saver, file: string) => {
    setBusy(true);
    try {
      report(await save(), file);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title={t('dlv.pkg.title')} className="span-full" testId="dlv-pkg" id="dlv-pkg">
      <p>{t('dlv.pkg.intro')}</p>
      <p><a href={hrefFor('/decision')}>{t('nav.decision')}</a>{pkg.decision.fields.question && <> · <PlainText text={pkg.decision.fields.question} /></>}</p>
      <p className="muted" data-testid="dlv-pkg-summary">{t('dlv.pkg.summary', { docs: pkg.docs.length, open: pkg.gaps.length, ok, total: pkg.quality.length, ids: pkg.trace.entries.length })}</p>
      {step === 'deliverable'
        ? <details className="dlv-pkg-details"><summary>{t('dlv.pkg.all')}</summary>
          <ul className="dlv-pkg-docs">{docs.map((d) => <DocCard key={d.id} doc={d} />)}</ul>
        </details>
        : <><h3 className="proj-h3">{t('dlv.pkg.stepDocs')}</h3>
          <ul className="dlv-pkg-docs">{docs.map((d) => <DocCard key={d.id} doc={d} />)}</ul></>}
      {step === 'deliverable' && (
        <details className="dlv-pkg-details">
          <summary>{t('dlv.pkg.quality')}</summary>
          <ul className="dlv-pkg-quality" data-testid="dlv-pkg-quality">
            {QUALITY_GROUPS.map((g) => {
              const qs = pkg.quality.filter((q) => q.group === g);
              return (
                <li key={g}>
                  <strong>{QUALITY_GROUP_LABEL[g][lang]}</strong>{' '}
                  <Badge appearance="tint" color={qs.every((q) => q.ok) ? 'success' : 'warning'}>{`${qs.filter((q) => q.ok).length}/${qs.length}`}</Badge>
                  <ul>{qs.map((q) => <li key={q.id}><span aria-hidden="true">{q.ok ? '✓ ' : '✕ '}</span>{q.title} — <span className="muted">{q.detail}</span></li>)}</ul>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      <p className="muted">{t('dlv.pkg.audience', { audience: t(pkg.audience === 'internal' ? 'dlv.pkg.audience.internal' : 'dlv.pkg.audience.external') })}</p>
      <div className="proj-row">
        <Button appearance="primary" icon={<ArrowDownload20Regular />} disabled={busy} onClick={() => void run(() => saveTextAs(files.html, packageHtml(pkg), 'text/html', 'HTML'), files.html)} data-testid="dlv-pkg-save-html">{t('dlv.pkg.saveHtml')}</Button>
        {pkg.prd && <Button icon={<ArrowDownload20Regular />} disabled={busy} onClick={() => {
          const prd = pkg.prd;
          if (prd) void run(() => saveTextAs(prd.name, prd.content, 'text/markdown', 'Markdown'), prd.name);
        }} data-testid="dlv-pkg-save-prd"><PlainText text={DECISION.prd[lang]} /></Button>}
        <Button icon={<ArrowDownload20Regular />} disabled={busy} onClick={() => void run(() => saveTextAs(files.md, packageMarkdown(pkg), 'text/markdown', 'Markdown'), files.md)} data-testid="dlv-pkg-save-md">{t('dlv.pkg.saveMd')}</Button>
        <Button icon={<ArrowDownload20Regular />} disabled={busy} onClick={() => void run(() => saveTextAs(files.prompt, completionPrompt(pkg), 'text/plain', 'Text'), files.prompt)} data-testid="dlv-pkg-save-prompt">{t('dlv.pkg.savePrompt')}</Button>
        <Button icon={<FolderArrowRight20Regular />} disabled={busy} onClick={() => void run(() => saveFilesToFolder(packageEntries(pkg), `${files.base}.zip`), files.base)} data-testid="dlv-pkg-save-folder">{t('dlv.pkg.saveFolder')}</Button>
      </div>
      {pkg.audience === 'internal' && <p className="muted"><PlainText text={DECISION.prdRule[lang]} /></p>}
      <p className="muted">{canChooseLocation() ? t('dlv.pkg.whereChoose') : t('dlv.pkg.whereDownload')} {t('dlv.pkg.promptHint')}</p>
      <p role="status" data-testid="dlv-pkg-status">{status}</p>
    </Panel>
  );
}
