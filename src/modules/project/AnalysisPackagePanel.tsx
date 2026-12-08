import { useMemo, useState } from 'react';
import { Badge, Button } from '@fluentui/react-components';
import { ArrowDownload20Regular, FolderArrowRight20Regular } from '@fluentui/react-icons';
import { useI18n } from '../../i18n/index.ts';
import type { ImprovementStep } from '../../state/projects.ts';
import { hrefFor } from '../../state/router.ts';
import { useSettings } from '../../state/settings.ts';
import { Panel } from '../../ui/Panel.tsx';
import { effectiveWorkflow, useProcessEdits } from '../process/store.ts';
import { effectiveBa, useBaEdits } from '../bizanalysis/store.ts';
import { buildAnalysisPackage } from './analysisPackage.ts';
import { packageEntries, packageHtml } from './analysisPackageHtml.ts';
import { docReadiness, docsForStep, LAYER_LABEL, QUALITY_GROUP_LABEL, QUALITY_GROUPS, type AnalysisPackage, type PkgDoc } from './analysisPackageModel.ts';
import { completionPrompt, packageFileNames, packageMarkdown } from './analysisPackageRender.ts';
import { useTargetNames } from './common.tsx';
import type { CheckContext } from './deliverables.ts';
import { canChooseLocation, saveFilesToFolder, saveTextAs, type SaveResult } from './saveFile.ts';

const MAX_ITEMS = 6;
type Saver = { (): Promise<SaveResult> };

/** FR-401: the decision package of the project, built from the data in the language and for the audience on screen. */
export function useAnalysisPackage(ctx: CheckContext): AnalysisPackage {
  const { lang } = useI18n();
  const audience = useSettings((s) => s.audience);
  const stored = useProcessEdits((s) => s.value);
  const storedBa = useBaEdits((s) => s.value);
  const names = useTargetNames();
  return useMemo(() => buildAnalysisPackage({
    ctx, workflow: effectiveWorkflow(stored).workflow, businessAnalysis: effectiveBa(storedBa).data, audience, lang, company: names.company, project: names.project, generatedAt: new Date().toISOString(),
  }), [ctx, stored, storedBa, audience, lang, names.company, names.project]);
}

function DocCard({ doc }: { doc: PkgDoc }) {
  const { t, lang } = useI18n();
  const r = docReadiness(doc);
  return (
    <li className="dlv-pkg-doc" data-testid={`dlv-pkg-doc-${doc.id}`}>
      <div className="proj-row">
        <strong>{`${doc.no}. ${doc.title}`}</strong>
        <Badge appearance="tint" color="informative">{LAYER_LABEL[doc.layer][lang]}</Badge>
        <Badge appearance="tint" color={doc.gaps.length ? 'warning' : 'success'} data-testid={`dlv-pkg-open-${doc.id}`}>{doc.gaps.length ? t('dlv.pkg.open', { n: doc.gaps.length }) : t('dlv.pkg.noOpen')}</Badge>
        <span className="muted">{t('dlv.pkg.ready', { filled: r.filled, total: r.total })}</span>
      </div>
      <p className="muted">{t('dlv.pkg.question', { q: doc.question })}</p>
      {doc.gaps.length > 0 && (
        <ul className="dlv-pkg-gaps">
          {doc.gaps.slice(0, MAX_ITEMS).map((g) => (
            <li key={g.id}>
              <span>{g.what}</span>{' '}
              <a href={hrefFor(g.href)}>{t('dlv.pkg.go')}</a>
              <br />
              <small className="muted">{t('dlv.pkg.raw', { raw: g.raw })}</small>
            </li>
          ))}
          {doc.gaps.length > MAX_ITEMS && <li className="muted">{t('dlv.pkg.more', { n: doc.gaps.length - MAX_ITEMS })}</li>}
        </ul>
      )}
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
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title={t('dlv.pkg.title')} className="span-full" testId="dlv-pkg" id="dlv-pkg">
      <p>{t('dlv.pkg.intro')}</p>
      <p className="muted" data-testid="dlv-pkg-summary">{t('dlv.pkg.summary', { docs: pkg.docs.length, open: pkg.gaps.length, ok, total: pkg.quality.length, ids: pkg.trace.entries.length })}</p>
      <h3 className="proj-h3">{step === 'deliverable' ? t('dlv.pkg.all') : t('dlv.pkg.stepDocs')}</h3>
      <ul className="dlv-pkg-docs">{docs.map((d) => <DocCard key={d.id} doc={d} />)}</ul>
      {step === 'deliverable' && (
        <>
          <h3 className="proj-h3">{t('dlv.pkg.quality')}</h3>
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
        </>
      )}
      <p className="muted">{t('dlv.pkg.audience', { audience: t(pkg.audience === 'internal' ? 'dlv.pkg.audience.internal' : 'dlv.pkg.audience.external') })}</p>
      <div className="proj-row">
        <Button appearance="primary" icon={<ArrowDownload20Regular />} disabled={busy} onClick={() => void run(() => saveTextAs(files.html, packageHtml(pkg), 'text/html', 'HTML'), files.html)} data-testid="dlv-pkg-save-html">{t('dlv.pkg.saveHtml')}</Button>
        <Button icon={<ArrowDownload20Regular />} disabled={busy} onClick={() => void run(() => saveTextAs(files.md, packageMarkdown(pkg), 'text/markdown', 'Markdown'), files.md)} data-testid="dlv-pkg-save-md">{t('dlv.pkg.saveMd')}</Button>
        <Button icon={<ArrowDownload20Regular />} disabled={busy} onClick={() => void run(() => saveTextAs(files.prompt, completionPrompt(pkg), 'text/plain', 'Text'), files.prompt)} data-testid="dlv-pkg-save-prompt">{t('dlv.pkg.savePrompt')}</Button>
        <Button icon={<FolderArrowRight20Regular />} disabled={busy} onClick={() => void run(() => saveFilesToFolder(packageEntries(pkg), `${files.base}.zip`), files.base)} data-testid="dlv-pkg-save-folder">{t('dlv.pkg.saveFolder')}</Button>
      </div>
      <p className="muted">{canChooseLocation() ? t('dlv.pkg.whereChoose') : t('dlv.pkg.whereDownload')} {t('dlv.pkg.promptHint')}</p>
      <p role="status" data-testid="dlv-pkg-status">{status}</p>
    </Panel>
  );
}
