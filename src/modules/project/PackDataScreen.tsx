import { useEffect, useMemo, useRef, useState } from 'react';
import { reloadAfterDeviceSave } from '../../data/deviceStorage.ts';
import {
  Badge, Button, Checkbox, Field, Input, MessageBar, MessageBarBody, Textarea,
} from '@fluentui/react-components';
import {
  ArrowDownload20Regular, ArrowUpload20Regular, BotSparkle20Regular, Copy20Regular, Delete20Regular, Dismiss16Regular, DocumentCheckmark20Regular, Open20Regular,
} from '@fluentui/react-icons';
import { basePack, loaded, packOrigin } from '../../data/pack.ts';
import { CompanyAnchorVersionSchema } from '../../data/companyAnchor.ts';
import { CustomerPack, type EntityKind } from '../../data/schema.ts';
import { ImportDraftsExtension, REPORT_STEPS, type DecisionReport } from '../../data/extensionSchemas.ts';
import { problemText } from '../../data/messages.ts';
import type { DraftReason } from '../../ai/modelJson.ts';
import { reportCoverage } from '../../data/reportImport.ts';
import { buildReportRequirements } from './reportRequirements.ts';
import { CollectionReport, COLLECTION_SECTIONS, collectionPresence } from '../../data/collection.ts';
import {
  analyzeImport, buildFixPrompt, composedImportProblems, isReadableFile, MAX_PACK_FILE_BYTES, preparePackLogo, type FileReport, type ImportAnalysis, type InputDoc,
} from '../../data/packImport.ts';
import { deleteImportedPack, importedPackMeta, loadCompanyLayer, saveImportedPack } from '../../data/packStore.ts';
import { diffCompanyLayers, splitPack, type CompanyLayer, type CompanyMergePolicy } from '../../data/packLayers.ts';
import { useI18n } from '../../i18n/index.ts';
import { MAX_PROJECTS_PER_COMPANY, useActiveProject, useProjects } from '../../state/projects.ts';
import { useSettings } from '../../state/settings.ts';
import { PageHeader, Panel } from '../../ui/Panel.tsx';
import { ErrorBoundary } from '../../ui/ErrorBoundary.tsx';
import { BackToHome, ConfirmDialog, downloadText, ScrollRegion } from './common.tsx';
import { copilotPrompt, copilotPromptDocument, copilotResearchPrompt, copilotSupplementPrompt } from './packPrompt.ts';
import { isZipFile, readZipJson, readZipLogo } from '../../data/zipRead.ts';
import { decodeText } from '../../data/textDecode.ts';
import { parseBrand } from '../ops/brand.ts';
import { yyyymmdd } from './exportFormat.ts';
import { hrefFor, navigate } from '../../state/router.ts';
import { readiness } from './analysisReadiness.ts';
import { prefillFromPack, type GenerationReport } from './packGenerate.ts';
import { PackGenerateDialog } from './PackGenerateDialog.tsx';
import { AUTO_GENERATE_KEY } from './packAutoGenerate.ts';
import { SharedDataMerge } from './ProjectPackImportDialog.tsx';
import { createDestination, removeDestination, type CreatedDestination } from './importDestination.ts';
import { downloadProjectFile } from './ProjectMergeDialog.tsx';
import { analyzePackPriority } from './priorityAnalysis.ts';
import { packEntityName } from './priorityRobustness.ts';
import { DelayCostSummary } from './CostOfDelay.tsx';
import { TriageSummaryLine } from './IssueTriage.tsx';
import { ReadinessView } from './ReadinessView.tsx';
import { readinessDraftHref } from './strategyPortal.ts';
import { CompanyAlignmentSnapshotSchema, assessAlignment } from './companyAlignment.ts';
import './project.css';

/** Shown once after the reload that activates a newly imported pack. */
const JUST_IMPORTED_KEY = 'bas.pack.justImported';
const KIND_ORDER: EntityKind[] = ['source', 'site', 'person', 'customer', 'product', 'deal', 'deliverable', 'invoice', 'issue', 'cause', 'solution', 'kpi', 'initiative', 'supplier'];
const MAX_PROBLEM_ROWS = 200;

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Data management (FR-302〜FR-304): the Project pack each project works on. Shows the active pack, offers the
 * Microsoft 365 Copilot prompt that turns customer files into a pack, and imports Copilot's answer into the
 * current project after the same checks as `bas verify` and a human check. Import is all or nothing.
 */
export function PackDataScreen() {
  const { t } = useI18n();
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const raw = sessionStorage.getItem(JUST_IMPORTED_KEY);
    if (!raw) return;
    sessionStorage.removeItem(JUST_IMPORTED_KEY);
    setNotice(raw);
  }, []);

  return (
    <div className="screen proj-screen pack-screen">
      <PageHeader title={t('proj.pack.title')} subtitle={t('proj.pack.subtitle')} actions={<BackToHome />} />
      {notice && (
        <MessageBar intent="success" className="span-full" role="status" data-testid="pack-imported-notice">
          <MessageBarBody>{t('proj.pack.importedNotice', { name: notice })}</MessageBarBody>
        </MessageBar>
      )}
      <CurrentPackPanel />
      <ReadinessPanel />
      <PromptPanel />
      <ImportPanel />
    </div>
  );
}

function CurrentPackPanel() {
  const { t, tx, fmt } = useI18n();
  const audience = useSettings((s) => s.audience);
  const target = useProjects((s) => s.target);
  const { project, company } = useActiveProject();
  const [confirm, setConfirm] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const meta = packOrigin.kind === 'imported' ? importedPackMeta(packOrigin.projectId) : null;
  const counts = useMemo(() => {
    const c = new Map<EntityKind, number>();
    for (const e of loaded.pack.entities) c.set(e.kind, (c.get(e.kind) ?? 0) + 1);
    return KIND_ORDER.filter((k) => c.has(k)).map((k) => [k, c.get(k)!] as const);
  }, []);
  const targetName = target.kind === 'demo' || !project ? t('proj.pack.demoTarget') : `${company?.name ?? ''}-${project.name}`;
  const extensions = loaded.pack.extensions;
  const generated = extensions?.generation as { inputs?: { companyAnchor?: unknown } } | undefined;
  const hasCompanySnapshot = !!(extensions?.companyAnchor || extensions?.companyAlignment || generated?.inputs?.companyAnchor);
  const origin = packOrigin.kind === 'imported'
    ? t('proj.pack.origin.imported', { date: meta ? fmt.date(meta.importedAt.slice(0, 10)) : '—', files: meta?.files.join(', ') || '—' })
    : t(packOrigin.kind === 'file' ? 'proj.pack.origin.file' : 'proj.pack.origin.sample');

  const onExport = () => {
    downloadText(`${loaded.pack.packId}-pack-${yyyymmdd(new Date())}.json`.replace(/[\\/:*?"<>|\s]+/g, '_'), JSON.stringify(loaded.pack, null, 2), 'application/json');
  };
  const onDelete = async () => {
    if (packOrigin.kind !== 'imported') return;
    await deleteImportedPack(packOrigin.projectId);
    reloadAfterDeviceSave();
  };

  return (
    <Panel
      title={t('proj.pack.current')}
      className="span-full"
      testId="pack-current"
      actions={(
        <>
          <Button size="small" icon={<ArrowDownload20Regular />} onClick={onExport} disabled={audience === 'external' && hasCompanySnapshot} data-testid="pack-export">{t('proj.pack.export')}</Button>
          {target.kind === 'project' && project && (
            <Button
              size="small"
              icon={<ArrowDownload20Regular />}
              onClick={() => { void downloadProjectFile(project.id).then((ok) => setExportFailed(!ok), () => setExportFailed(true)); }}
              data-testid="pack-export-project-pack"
            >
              {t('proj.pack.exportProjectPack')}
            </Button>
          )}
          {packOrigin.kind === 'imported' && (
            <Button size="small" icon={<Delete20Regular />} onClick={() => setConfirm(true)} data-testid="pack-delete">{t('proj.pack.delete')}</Button>
          )}
        </>
      )}
    >
      <dl className="meta-list pack-meta">
        <div><dt>{t('proj.pack.target')}</dt><dd data-testid="pack-target">{targetName}</dd></div>
        <div><dt>{t('proj.pack.origin')}</dt><dd data-testid="pack-origin">{origin}</dd></div>
        <div>
          <dt>{t('proj.pack.company')}</dt>
          <dd>
            {tx(loaded.pack.company.name)}
            {loaded.pack.isSample && <Badge appearance="tint" color="informative" className="proj-inline-badge">{t('badge.samplePack')}</Badge>}
          </dd>
        </div>
        <div>
          <dt>{t('proj.pack.items')}</dt>
          <dd data-testid="pack-counts">
            {counts.map(([k, n]) => t('proj.pack.kindCount', { kind: t(`proj.pack.kind.${k}`), count: fmt.integer(n) })).join(' · ')}
          </dd>
        </div>
        {loaded.issues.length > 0 && (
          <div><dt>{t('proj.pack.disabled')}</dt><dd>{t('proj.pack.disabledBody', { count: loaded.issues.length })}</dd></div>
        )}
      </dl>
      {target.kind === 'demo' && <p className="muted">{t('proj.pack.demoNote')}</p>}
      {exportFailed && <MessageBar intent="error"><MessageBarBody>{t('proj.anchor.exportFailed')}</MessageBarBody></MessageBar>}
      {hasCompanySnapshot && <MessageBar intent="warning"><MessageBarBody>{t('proj.anchor.exportWarning')}</MessageBarBody></MessageBar>}
      <CompanyAlignmentSnapshot />
      <CollectionCoverage raw={loaded.pack} />
      <ConfirmDialog
        open={confirm}
        title={t('proj.pack.deleteTitle')}
        body={t('proj.pack.deleteBody', { name: targetName })}
        confirmLabel={t('proj.delete')}
        onConfirm={() => { setConfirm(false); void onDelete(); }}
        onCancel={() => setConfirm(false)}
        testId="pack-delete-confirm"
      />
    </Panel>
  );
}

function CompanyAlignmentSnapshot() {
  const { t } = useI18n();
  const audience = useSettings((s) => s.audience);
  if (audience === 'external') return null;
  const anchor = CompanyAnchorVersionSchema.safeParse(loaded.pack.extensions?.companyAnchor);
  const alignment = CompanyAlignmentSnapshotSchema.safeParse(loaded.pack.extensions?.companyAlignment);
  if (!anchor.success || !alignment.success) return null;
  const sourceIds = loaded.pack.entities.filter((entity) => entity.kind === 'source').map((source) => source.id);
  return (
    <details className="pack-details" data-testid="pack-alignment-snapshot">
      <summary>{t('proj.align.snapshotTitle', { version: anchor.data.version, date: anchor.data.anchor.asOf })}</summary>
      <p>{t('proj.align.snapshotPurpose', { purpose: alignment.data.projectPurpose })}</p>
      {!alignment.data.alignments.length && <p>{t('proj.align.noAssessment')}</p>}
      <ul>{alignment.data.alignments.map((entry) => {
        const result = assessAlignment(alignment.data.projectPurpose, anchor.data, entry, sourceIds);
        const objectives = entry.objectiveIds.map((id) => anchor.data.anchor.statedObjectives.find((objective) => objective.id === id)?.text ?? id);
        return (
          <li key={entry.id}>
            <strong>{t(`proj.align.kind.${result.kind}`)}</strong>{` — ${t(`proj.align.status.${entry.status}`)}`}
            {objectives.length > 0 && <p>{t('proj.align.snapshotObjectives', { objectives: objectives.join(t('ai.listSep')) })}</p>}
            {entry.pathway && <p>{entry.pathway}</p>}
            {entry.reason && <p>{entry.reason}</p>}
            {entry.counterArguments.filter((argument) => argument.trim()).map((argument, index) => <p key={index}>{argument}</p>)}
            {result.issues.length > 0 && <ul>{result.issues.map((issue) => <li key={issue}>{t(`proj.align.issue.${issue}`)}</li>)}</ul>}
            {result.outdated && <p>{t('proj.align.outdated')}</p>}
            {result.kind === 'unaligned' && <p>{t('proj.align.question', { project: alignment.data.projectPurpose })}</p>}
          </li>
        );
      })}</ul>
      <p className="muted">{t('proj.align.checkLimit')}</p>
    </details>
  );
}

function ReadinessPanel() {
  const { t } = useI18n();
  const target = useProjects((s) => s.target);
  const setTarget = useProjects((s) => s.setTarget);
  const { project } = useActiveProject();
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    const id = sessionStorage.getItem(AUTO_GENERATE_KEY);
    if (!id) return;
    sessionStorage.removeItem(AUTO_GENERATE_KEY);
    if (target.kind === 'project' && target.projectId === id) { setFresh(true); setOpen(true); }
  }, []);
  const pack = loaded.pack as unknown as Record<string, unknown>;
  const items = useMemo(() => readiness(pack), [pack]);
  const gen = (loaded.pack.extensions as Record<string, unknown> | undefined)?.generation as Partial<GenerationReport> | undefined;
  const prefill = useMemo(() => prefillFromPack(loaded.pack), []);
  const canRefetch = target.kind === 'project' && !!project;
  return (
    <Panel
      title={t('proj.ready.title')}
      className="span-full"
      testId="pack-readiness"
      actions={canRefetch ? (
        <Button size="small" icon={<BotSparkle20Regular />} onClick={() => setOpen(true)} data-testid="pack-refetch">{t('proj.ready.refetch')}</Button>
      ) : undefined}
    >
      <p className="muted">{t('proj.ready.note')}</p>
      <ReadinessView
        items={items}
        rounds={Array.isArray(gen?.collectionRounds) ? gen.collectionRounds : undefined}
        stopReasons={gen?.stopReasons && typeof gen.stopReasons === 'object' ? gen.stopReasons : undefined}
        testId="pack-ready"
        draftHref={target.kind === 'project' ? readinessDraftHref : undefined}
      />
      {canRefetch && <p className="muted">{t('proj.ready.refetchHint')}</p>}
      {open && canRefetch && (
        <PackGenerateDialog
          open
          target={{ kind: 'project', projectId: project.id }}
          prefill={fresh ? null : prefill}
          onClose={() => { setOpen(false); setFresh(false); }}
          onOpenProject={(projectId) => {
            navigate(hrefFor('/'));
            setTarget({ kind: 'project', projectId });
            reloadAfterDeviceSave();
          }}
        />
      )}
    </Panel>
  );
}

function CollectionCoverage({ raw }: { raw: unknown }) {
  const { t } = useI18n();
  const parsed = CustomerPack.safeParse(raw);
  if (!parsed.success) return null;
  const presence = collectionPresence(parsed.data);
  const report = CollectionReport.safeParse(parsed.data.extensions?.collection);
  const sections = report.success ? report.data.sections : [];
  const labels = {
    company: 'proj.pack.company', regions: 'proj.pack.coverage.regions', flows: 'nav.flows',
    optimization: 'nav.optimize', brand: 'ops.title', dataCatalog: 'uc.nav.catalog',
    glossary: 'proj.pack.coverage.glossary', workflow: 'nav.process',
    architecture: 'proj.pack.coverage.architecture', coreObject: 'proj.pack.coverage.coreObject', aiPlatform: 'aif.nav',
  } as const;
  return (
    <details className="pack-details" data-testid="pack-coverage">
      <summary>{t('proj.pack.coverage.title')}</summary>
      <p>{t('proj.pack.coverage.note')}</p>
      <p>{report.success
        ? `${t('proj.pack.coverage.web')}: ${t(`proj.pack.coverage.web.${report.data.webSearch}`)} (${report.data.asOf}) · ${report.data.webSearchReason}`
        : t('proj.pack.coverage.unreported')}</p>
      <ScrollRegion label={t('proj.pack.coverage.title')}>
        <table className="data-table compact">
          <caption>{t('proj.pack.coverage.title')}</caption>
          <thead><tr>
            <th scope="col">{t('proj.pack.col.where')}</th>
            <th scope="col">{t('proj.pack.coverage.present')}</th>
            <th scope="col">{t('proj.pack.coverage.claim')}</th>
            <th scope="col">{t('proj.pack.col.cause')}</th>
            <th scope="col">{t('proj.pack.col.action')}</th>
          </tr></thead>
          <tbody>{COLLECTION_SECTIONS.map((key) => {
            const section = sections.find((s) => s.key === key);
            return (
              <tr key={key} data-testid={`pack-coverage-${key}`}>
                <th scope="row">{key in labels ? t(labels[key as keyof typeof labels]) : t(`proj.pack.kind.${key as EntityKind}`)}</th>
                <td>{t(presence[key] ? 'proj.pack.yes' : 'proj.pack.no')}</td>
                <td>{section ? t(`proj.pack.coverage.status.${section.status}`) : t('proj.pack.coverage.unknown')}</td>
                <td>{section ? [section.reason, section.missingFields.join(', '), section.sourceIds.filter((id) => !id.startsWith('source-news-')).join(', ')].filter(Boolean).join(' · ') : '—'}</td>
                <td>{section?.nextAction ?? '—'}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </ScrollRegion>
      <p className="muted">{t('proj.pack.coverage.projectState')}</p>
    </details>
  );
}

function PromptPanel() {
  const { t, lang } = useI18n();
  const prompt = copilotPrompt(lang);
  const researchPrompt = copilotResearchPrompt(lang);
  const supplementPrompt = copilotSupplementPrompt(lang);
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <Panel title={t('proj.pack.promptTitle')} className="span-full" testId="pack-prompt">
      <p>{t('proj.pack.promptBody')}</p>
      <ol className="pack-steps">
        <li>{t('proj.pack.promptStep1')}</li>
        <li>{t('proj.pack.promptStep2')}</li>
        <li>{t('proj.pack.promptStep3')}</li>
        <li>{t('proj.pack.promptStep4')}</li>
        <li>{t('proj.pack.supplementStep')}</li>
      </ol>
      <div className="proj-row">
        <Button icon={<Copy20Regular />} onClick={() => { void copyText(researchPrompt).then(setCopied); }} data-testid="pack-research-copy">{t('proj.pack.researchCopy')}</Button>
        <Button appearance="primary" icon={<Copy20Regular />} onClick={() => { void copyText(prompt).then(setCopied); }} data-testid="pack-prompt-copy">{t('proj.pack.promptCopy')}</Button>
        <Button icon={<Copy20Regular />} onClick={() => { void copyText(supplementPrompt).then(setCopied); }} data-testid="pack-supplement-copy">{t('proj.pack.supplementCopy')}</Button>
        <Button icon={<ArrowDownload20Regular />} onClick={() => downloadText('copilot-customer-pack-prompt.md', copilotPromptDocument(), 'text/markdown')} data-testid="pack-prompt-download">{t('proj.pack.promptDownload')}</Button>
        <span role="status" className="muted">{copied === true ? t('proj.pack.copied') : copied === false ? t('proj.pack.copyFailed') : ''}</span>
      </div>
      <details className="pack-details">
        <summary>{t('proj.pack.researchShow')}</summary>
        <Textarea readOnly value={researchPrompt} resize="vertical" rows={10} aria-label={t('proj.pack.researchShow')} className="pack-textarea" data-testid="pack-research-text" />
      </details>
      <details className="pack-details">
        <summary>{t('proj.pack.promptShow')}</summary>
        <Textarea readOnly value={prompt} resize="vertical" rows={14} aria-label={t('proj.pack.promptTitle')} className="pack-textarea" data-testid="pack-prompt-text" />
      </details>
      <details className="pack-details">
        <summary>{t('proj.pack.supplementShow')}</summary>
        <Textarea readOnly value={supplementPrompt} resize="vertical" rows={10} aria-label={t('proj.pack.supplementShow')} className="pack-textarea" data-testid="pack-supplement-text" />
      </details>
      <p className="muted">{t('proj.pack.promptPrivacy')}</p>
    </Panel>
  );
}

interface Picked {
  file: File;
  key: string;
}

function ImportPanel() {
  const { t } = useI18n();
  const [picked, setPicked] = useState<Picked[]>([]);
  const [paste, setPaste] = useState('');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const addFiles = (list: FileList | null) => {
    if (!list?.length) return;
    const next = [...picked];
    for (const file of Array.from(list)) {
      const key = `${file.name}|${file.size}|${file.lastModified}`;
      if (!next.some((p) => p.key === key)) next.push({ file, key });
    }
    setPicked(next);
    setAnalysis(null);
  };

  const check = async () => {
    setBusy(true);
    setAnalysis(null);
    setCheckError(null);
    try {
      const docs: InputDoc[] = [];
      const rejected: FileReport[] = [];
      for (const { file } of picked) {
        if (file.size > MAX_PACK_FILE_BYTES) rejected.push({ name: file.name, status: 'tooLarge', fragments: 0 });
        else if (isZipFile(file.name, file.type)) {
          const zip = await readZipJson(file.name, await file.arrayBuffer());
          docs.push(...zip.docs);
          rejected.push(...zip.rejected);
        } else if (!isReadableFile(file.name, file.type)) rejected.push({ name: file.name, status: 'unsupported', fragments: 0 });
        else {
          // UTF-16 (Windows PowerShell 5.1) and Shift_JIS (Notepad "ANSI") files are read too, not only UTF-8.
          const { text, encoding } = decodeText(new Uint8Array(await file.arrayBuffer()));
          docs.push({ name: file.name, text, ...(encoding !== 'utf-8' ? { encoding } : {}) });
        }
      }
      if (paste.trim()) docs.push({ name: t('proj.pack.pastedName'), text: paste });
      setAnalysis(analyzeImport(docs, rejected));
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
    requestAnimationFrame(() => resultRef.current?.focus());
  };

  const clear = () => {
    setPicked([]);
    setPaste('');
    setAnalysis(null);
    setCheckError(null);
  };

  return (
    <Panel title={t('proj.pack.importTitle')} className="span-full" testId="pack-import">
      <p>{t('proj.pack.importBody', { mb: MAX_PACK_FILE_BYTES / 1024 / 1024 })}</p>
      <div
        className={`pack-drop${dragging ? ' dragging' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}
        data-testid="pack-drop"
      >
        <ArrowUpload20Regular aria-hidden />
        <span>{t('proj.pack.dropHint')}</span>
        <Button onClick={() => fileRef.current?.click()}>{t('proj.pack.chooseFiles')}</Button>
        <input
          ref={fileRef}
          type="file"
          multiple
          accept=".zip,.json,.txt,.md,application/zip,application/json,text/plain,text/markdown"
          className="visually-hidden"
          tabIndex={-1}
          aria-label={t('proj.pack.chooseFiles')}
          onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
          data-testid="pack-file-input"
        />
      </div>
      {picked.length > 0 && (
        <ul className="pack-picked" aria-label={t('proj.pack.pickedLabel')}>
          {picked.map((p) => (
            <li key={p.key}>
              <span>{p.file.name}</span>
              <Button
                size="small"
                appearance="subtle"
                icon={<Dismiss16Regular />}
                aria-label={t('proj.pack.removeFile', { name: p.file.name })}
                onClick={() => { setPicked(picked.filter((x) => x.key !== p.key)); setAnalysis(null); }}
              />
            </li>
          ))}
        </ul>
      )}
      <Field label={t('proj.pack.pasteLabel')} hint={t('proj.pack.pasteHint')}>
        <Textarea value={paste} onChange={(_, d) => { setPaste(d.value); setAnalysis(null); }} resize="vertical" rows={6} className="pack-textarea" data-testid="pack-paste" />
      </Field>
      <div className="proj-row">
        <Button appearance="primary" icon={<DocumentCheckmark20Regular />} disabled={busy || (!picked.length && !paste.trim())} onClick={() => { void check(); }} data-testid="pack-check">
          {t('proj.pack.check')}
        </Button>
        <Button onClick={clear} disabled={busy}>{t('proj.pack.clear')}</Button>
      </div>
      {checkError && (
        <MessageBar intent="error" role="alert" data-testid="pack-check-error"><MessageBarBody>{t('proj.pack.checkFailed', { message: checkError })}</MessageBarBody></MessageBar>
      )}
      {analysis && (
        <div ref={resultRef} tabIndex={-1} className="pack-result" aria-label={t('proj.pack.resultTitle')} data-testid="pack-result">
          <ErrorBoundary resetKey={analysis} fallback={(error) => (
            <MessageBar intent="error" role="alert" data-testid="pack-result-error"><MessageBarBody>{t('proj.pack.resultFailed', { message: error.message })}</MessageBarBody></MessageBar>
          )}>
            <ResultView analysis={analysis} picked={picked} />
          </ErrorBoundary>
        </div>
      )}
    </Panel>
  );
}

const REPORT_COUNTS = ['issues', 'gaps', 'options', 'roadmap', 'kpis', 'risks'] as const;
const DRAFT_STEPS = ['asis', 'tobe', 'kpi', 'solution', 'deliverable'] as const;

/** FR-321: what was read from a business analysis report, so nothing is silently lost. */
function ReportCoverageView({ name, report }: { name: string; report: DecisionReport }) {
  const { t, fmt, lang } = useI18n();
  const coverage = reportCoverage(report);
  // FR-322: what the import will draft by logic, so the user knows what to confirm on each step.
  const draft = useMemo(() => buildReportRequirements(report, undefined, lang), [report, lang]);
  const steps = REPORT_STEPS.map((step) => {
    const rows = coverage.bySection.filter((s) => s.step === step);
    return { step, sections: rows.length, paragraphs: rows.reduce((n, s) => n + s.paragraphs, 0), structured: rows.reduce((n, s) => n + s.structured, 0) };
  }).filter((s) => s.sections > 0);
  return (
    <section aria-labelledby="pack-report-title" className="pack-notes" data-testid="pack-report">
      <h4 id="pack-report-title" className="proj-h2">{t('proj.pack.report.title', { name })}</h4>
      <p data-testid="pack-report-read">{t('proj.pack.report.read', { paragraphs: coverage.paragraphs, structured: coverage.structured, narrative: coverage.paragraphs - coverage.structured })}</p>
      <p data-testid="pack-report-drafts" data-decisions={draft.decisions.length} data-to-fill={draft.toFill}>
        {t('proj.pack.report.drafts', {
          decisions: draft.decisions.length,
          steps: DRAFT_STEPS.map((s) => [s, draft.decisions.filter((x) => x.step === s).length] as const).filter(([, n]) => n > 0)
            .map(([s, n]) => t('proj.pack.report.draftStep', { step: t(`proj.pack.report.step.${s}`), n })).join(t('proj.pack.report.draftSep')),
          reqs: draft.requirements.length, open: draft.toFill,
        })}
      </p>
      <dl className="meta-list pack-meta">
        {REPORT_COUNTS.map((k) => <div key={k}><dt>{t(`proj.pack.report.${k}`)}</dt><dd data-testid={`pack-report-${k}`}>{fmt.integer(report[k].length)}</dd></div>)}
        <div><dt>{t('proj.pack.report.questions')}</dt><dd data-testid="pack-report-questions">{fmt.integer(report.openQuestions.length)}</dd></div>
        <div><dt>{t('proj.pack.report.claims')}</dt><dd data-testid="pack-report-claims">{fmt.integer(report.claims.length)}</dd></div>
      </dl>
      <ScrollRegion label={t('proj.pack.report.caption')}>
        <table className="data-table compact" data-testid="pack-report-steps">
          <caption>{t('proj.pack.report.caption')}</caption>
          <thead><tr>
            <th scope="col">{t('proj.pack.report.col.step')}</th><th scope="col" className="num">{t('proj.pack.report.col.sections')}</th>
            <th scope="col" className="num">{t('proj.pack.report.col.paragraphs')}</th><th scope="col" className="num">{t('proj.pack.report.col.structured')}</th>
          </tr></thead>
          <tbody>
            {steps.map((s) => (
              <tr key={s.step}>
                <th scope="row">{t(`proj.pack.report.step.${s.step}`)}</th>
                <td className="num">{s.sections}</td><td className="num">{s.paragraphs}</td><td className="num">{s.structured}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </section>
  );
}

const MAX_DRAFT_ROWS = 50;
const ENCODING_LABEL: Readonly<Record<string, string>> = { 'utf-16le': 'UTF-16 LE', 'utf-16be': 'UTF-16 BE', shift_jis: 'Shift_JIS' };
const shortJson = (v: unknown) => {
  const s = v === undefined ? '—' : typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 120 ? `${s.slice(0, 117)}…` : s;
};

/** D-60: what the import inferred instead of failing, with the original and the reason, for a person to confirm. */
function ImportDraftList({ pack }: { pack: Record<string, unknown> }) {
  const { t } = useI18n();
  const ext = typeof pack.extensions === 'object' && pack.extensions !== null ? pack.extensions as Record<string, unknown> : {};
  const parsed = ImportDraftsExtension.safeParse(ext.importDrafts);
  if (!parsed.success || !parsed.data.items.length) return null;
  const items = parsed.data.items;
  return (
    <section aria-labelledby="pack-drafts-title" className="pack-notes" data-testid="pack-drafts">
      <h4 id="pack-drafts-title" className="proj-h2">{t('proj.pack.drafts.title', { count: items.length })}</h4>
      <p>{t('proj.pack.drafts.body')}</p>
      <ScrollRegion label={t('proj.pack.drafts.caption')}>
        <table className="data-table compact">
          <caption>{t('proj.pack.drafts.caption')}</caption>
          <thead><tr>
            <th scope="col">{t('proj.pack.drafts.col.where')}</th><th scope="col">{t('proj.pack.drafts.col.original')}</th>
            <th scope="col">{t('proj.pack.drafts.col.value')}</th><th scope="col">{t('proj.pack.drafts.col.reason')}</th>
            <th scope="col">{t('proj.pack.drafts.col.confidence')}</th>
          </tr></thead>
          <tbody>
            {items.slice(0, MAX_DRAFT_ROWS).map((d, i) => (
              <tr key={`${d.path}-${i}`} data-testid="pack-draft-row" data-kind={d.kind}>
                <th scope="row"><span className="pack-tech" lang="en">{d.path}</span><div className="muted">{t(`proj.pack.drafts.kind.${d.kind}`)}</div></th>
                <td lang="en">{shortJson(d.kind === 'conflict' ? d.alternatives : d.original)}</td>
                <td lang="en">{shortJson(d.value)}</td>
                <td>{d.reason === 'firstRead'
                  ? t('proj.pack.drafts.reason.firstRead', { others: shortJson(d.alternatives) })
                  : DRAFT_REASONS.includes(d.reason as DraftReason) ? t(`proj.pack.drafts.reason.${d.reason as DraftReason}`) : d.reason}</td>
                <td>{t(`proj.pack.drafts.confidence.${d.confidence}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      {items.length > MAX_DRAFT_ROWS && <p className="muted">{t('proj.pack.drafts.more', { count: items.length - MAX_DRAFT_ROWS })}</p>}
    </section>
  );
}
const DRAFT_REASONS: readonly DraftReason[] = ['synonym', 'similar', 'closest', 'rounded', 'percent', 'bound', 'placeholder'];

function ResultView({ analysis, picked }: { analysis: ImportAnalysis; picked: Picked[] }) {
  const { t, tx, fmt, lang } = useI18n();
  const { verify, summary } = analysis;
  const errors = verify?.problems.filter((p) => p.severity === 'error') ?? [];
  const dependent = errors.filter((p) => p.dependsOn).length;
  const warnings = verify?.problems.filter((p) => p.severity === 'warning') ?? [];
  const fixPrompt = useMemo(() => (verify ? buildFixPrompt(verify.problems, lang) : ''), [verify, lang]);
  const [copied, setCopied] = useState<boolean | null>(null);

  return (
    <>
      <h3 className="proj-h2">{t('proj.pack.resultTitle')}</h3>
      <ScrollRegion label={t('proj.pack.filesCaption')}>
        <table className="data-table compact" data-testid="pack-files">
          <caption>{t('proj.pack.filesCaption')}</caption>
          <thead><tr><th scope="col">{t('proj.pack.col.file')}</th><th scope="col">{t('proj.pack.col.status')}</th><th scope="col" className="num">{t('proj.pack.col.parts')}</th></tr></thead>
          <tbody>
            {analysis.files.map((f, i) => (
              <tr key={`${f.name}-${i}`}>
                <th scope="row">{f.name}</th>
                <td>
                  {t(`proj.pack.file.${f.status}`)}
                  {f.encoding && <div className="muted" data-testid="pack-file-encoding">{t('proj.pack.fileEncoding', { encoding: ENCODING_LABEL[f.encoding] ?? f.encoding })}</div>}
                  {f.detail && <div className="muted pack-tech" lang="en">{f.detail}</div>}
                </td>
                <td className="num">{f.fragments}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>

      {!analysis.pack && (
        <MessageBar intent="error" role="alert" data-testid="pack-verdict"><MessageBarBody>{t('proj.pack.nothingFound')}</MessageBarBody></MessageBar>
      )}

      {summary && (
        <dl className="meta-list pack-meta" data-testid="pack-summary">
          <div><dt>{t('proj.pack.company')}</dt><dd>{summary.company.name ? tx(summary.company.name) : '—'}{summary.company.industry ? ` · ${tx(summary.company.industry)}` : ''}</dd></div>
          <div>
            <dt>{t('proj.pack.items')}</dt>
            <dd>{KIND_ORDER.filter((k) => summary.byKind[k]).map((k) => t('proj.pack.kindCount', { kind: t(`proj.pack.kind.${k}`), count: fmt.integer(summary.byKind[k]!) })).join(' · ') || '—'}</dd>
          </div>
          <div><dt>{t('proj.pack.extras')}</dt><dd>{t('proj.pack.extrasValue', { regions: summary.regions, flows: summary.flows, optimization: t(summary.hasOptimization ? 'proj.pack.yes' : 'proj.pack.no') })}</dd></div>
          {analysis.pack && <PackRobustness pack={analysis.pack} />}
        </dl>
      )}
      {analysis.pack && <CollectionCoverage raw={analysis.pack} />}
      {analysis.reports?.map((r) => <ReportCoverageView key={r.name} name={r.name} report={r.report} />)}

      {analysis.notes.length > 0 && (
        <section aria-labelledby="pack-notes-title" className="pack-notes" data-testid="pack-notes">
          <h4 id="pack-notes-title" className="proj-h2">{t('proj.pack.notesTitle')}</h4>
          <ul>
            {analysis.notes.map((n) => (
              <li key={n.code}>
                {t(`proj.pack.note.${n.code}`, { count: n.count })}
                {n.detail && <span className="muted pack-tech" lang="en"> ({n.detail})</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis.pack && <ImportDraftList pack={analysis.pack} />}

      {verify && (
        <MessageBar intent={verify.ok ? 'success' : 'error'} role={verify.ok ? 'status' : 'alert'} data-testid="pack-verdict">
          <MessageBarBody>
            {verify.ok
              ? t('proj.pack.pass', { warnings: warnings.length, valid: verify.stats.validEntities, total: verify.stats.entities })
              : t('proj.pack.fail', { errors: errors.length, warnings: warnings.length })}
            {!verify.ok && dependent > 0 && <> {t('proj.pack.failDependent', { dependent, root: errors.length - dependent })}</>}
          </MessageBarBody>
        </MessageBar>
      )}

      {verify && verify.problems.length > 0 && (
        <ScrollRegion label={t('proj.pack.problemsCaption')}>
          <table className="data-table compact pack-problems" data-testid="pack-problems">
            <caption>{t('proj.pack.problemsCaption')}</caption>
            <thead><tr>
              <th scope="col">{t('proj.pack.col.severity')}</th><th scope="col">{t('proj.pack.col.code')}</th><th scope="col">{t('proj.pack.col.where')}</th>
              <th scope="col">{t('proj.pack.col.cause')}</th><th scope="col">{t('proj.pack.col.action')}</th>
            </tr></thead>
            <tbody>
              {verify.problems.slice(0, MAX_PROBLEM_ROWS).map((p, i) => {
                // D-60: Japanese cause and action for a Japanese user; the path stays technical (English).
                const text = problemText(p, lang);
                return (
                  <tr key={`${p.path}-${p.code}-${i}`}>
                    <td><Badge appearance="tint" color={p.severity === 'error' ? 'danger' : 'warning'}>{t(`proj.pack.sev.${p.severity}`)}</Badge></td>
                    <td>{t(`proj.pack.code.${p.code}`)}</td>
                    <td lang="en" className="pack-tech">{p.path}{p.entityId ? ` (${p.entityId})` : ''}</td>
                    <td lang={text.cause === p.cause ? 'en' : lang}>{text.cause}</td>
                    <td lang={text.action === p.action ? 'en' : lang}>{text.action}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {verify.problems.length > MAX_PROBLEM_ROWS && <p className="muted">{t('proj.pack.moreProblems', { count: verify.problems.length - MAX_PROBLEM_ROWS })}</p>}
        </ScrollRegion>
      )}

      {verify && !verify.ok && (
        <section aria-labelledby="pack-fix-title" className="pack-fix" data-testid="pack-fix">
          <h4 id="pack-fix-title" className="proj-h2">{t('proj.pack.fixTitle')}</h4>
          <p>{t('proj.pack.fixBody')}</p>
          <div className="proj-row">
            <Button appearance="primary" icon={<Copy20Regular />} onClick={() => { void copyText(fixPrompt).then(setCopied); }} data-testid="pack-fix-copy">{t('proj.pack.fixCopy')}</Button>
            <span role="status" className="muted">{copied === true ? t('proj.pack.copied') : copied === false ? t('proj.pack.copyFailed') : ''}</span>
          </div>
          <Textarea readOnly value={fixPrompt} resize="vertical" rows={8} aria-label={t('proj.pack.fixTitle')} className="pack-textarea" data-testid="pack-fix-text" />
        </section>
      )}

      {analysis.canImport && analysis.pack && summary && <ConfirmAndImport analysis={analysis} picked={picked} />}
    </>
  );
}

function ConfirmAndImport({ analysis, picked }: { analysis: ImportAnalysis; picked: Picked[] }) {
  const { t, lang } = useI18n();
  const summary = analysis.summary!;
  const target = useProjects((s) => s.target);
  const { project, company } = useActiveProject();
  const toDemo = target.kind === 'demo' || !project;
  const [approved, setApproved] = useState(false);
  const [classified, setClassified] = useState(false);
  const [people, setPeople] = useState(summary.people === 0);
  const [logo, setLogo] = useState(false);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [companyName, setCompanyName] = useState(summary.company.name?.[lang] ?? '');
  const [projectName, setProjectName] = useState(() => t('proj.pack.defaultProject', { date: new Date().toISOString().slice(0, 10) }));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const replacing = !toDemo && project ? importedPackMeta(project.id) !== null : false;
  const companies = useProjects((s) => s.companies);
  const sharedCompany = !toDemo && project ? companies.find((c) => c.id === project.companyId) : companies.find((c) => c.name === companyName.trim());
  const incoming = useMemo(() => splitPack(analysis.pack!).company, [analysis.pack]);
  const [existing, setExisting] = useState<{ companyId: string; layer: CompanyLayer | null } | null>(null);
  // Re-importing a corrected pack must apply the corrections: when no other project of the company uses the shared
  // data, this pack's values win by default; otherwise the shared data is kept unless the user chooses (FR-346, D-60).
  const projects = useProjects((s) => s.projects);
  const othersShare = sharedCompany ? projects.some((p) => p.companyId === sharedCompany.id && p.id !== project?.id && importedPackMeta(p.id) !== null) : false;
  const [chosenPolicy, setPolicy] = useState<CompanyMergePolicy | null>(null);
  const policy: CompanyMergePolicy = chosenPolicy ?? (othersShare ? 'keep' : 'incoming');
  useEffect(() => {
    const id = sharedCompany?.id;
    if (!id) return;
    let live = true;
    void loadCompanyLayer(id).then((layer) => { if (live) setExisting({ companyId: id, layer }); }, () => undefined);
    return () => { live = false; };
  }, [sharedCompany?.id]);
  const existingLayer = sharedCompany && existing?.companyId === sharedCompany.id ? existing.layer : null;
  const diff = existingLayer ? diffCompanyLayers(existingLayer, incoming) : null;
  // FR-346: the project will show the pack merged into the company's shared data, so check that, not only the file.
  const mergeProblems = useMemo(() => composedImportProblems(existingLayer, analysis.pack!, policy), [existingLayer, analysis.pack, policy]);
  const ready = approved && classified && people && (!toDemo || (companyName.trim() && projectName.trim())) && mergeProblems.length === 0;

  /** The destination project; a company or project created here is reported so a failed save removes it again (FR-302 all or nothing). */
  const resolveProject = (): { projectId: string; created: CreatedDestination } | null => {
    if (!toDemo && project) return { projectId: project.id, created: {} };
    const r = createDestination(companyName, projectName);
    if (r.ok) return { projectId: r.projectId, created: r.created };
    setError(t(r.reason === 'duplicateCompany' ? 'proj.err.duplicateCompany' : r.reason === 'limit' ? 'proj.err.limit' : r.reason === 'duplicate' ? 'proj.err.duplicateProject' : 'proj.err.required', { max: MAX_PROJECTS_PER_COMPANY }));
    return null;
  };

  const onImport = async () => {
    setSaving(true);
    setError(null);
    let pack: Record<string, unknown>;
    try {
      let bytes: Uint8Array | undefined;
      if (logo && logoFile) {
        if (logoFile.size > MAX_PACK_FILE_BYTES) throw new Error('logo is too large');
        bytes = new Uint8Array(await logoFile.arrayBuffer());
      } else if (logo && summary.hasLogo) {
        const extensions = analysis.pack!.extensions;
        const brand = parseBrand(extensions && typeof extensions === 'object' && !Array.isArray(extensions) ? extensions as Record<string, unknown> : undefined);
        const path = brand.ok ? brand.profile?.logo?.src : undefined;
        if (path && brand.ok && !brand.profile?.logo?.image) {
          for (const { file } of picked.filter(({ file }) => isZipFile(file.name, file.type))) {
            const found = await readZipLogo(await file.arrayBuffer(), path);
            if (found && bytes) throw new Error('logo found in multiple archives');
            if (found) bytes = found;
          }
        }
      }
      pack = preparePackLogo(analysis.pack!, logo, bytes);
    } catch (err) {
      setError(t('proj.pack.logoFailed', { message: (err as Error).message }));
      setSaving(false);
      return;
    }
    // The shared layer may have changed since the screen loaded it (another window or a slow load).
    const companyNow = sharedCompany ? await loadCompanyLayer(sharedCompany.id).catch(() => null) : null;
    const lateProblems = composedImportProblems(companyNow, pack, policy);
    if (lateProblems.length) {
      setError(t('proj.pack.mergeProblems', { count: lateProblems.length }));
      setSaving(false);
      return;
    }
    const resolved = resolveProject();
    if (!resolved) { setSaving(false); return; }
    const { projectId, created } = resolved;
    try {
      await saveImportedPack({
        projectId,
        packId: String(pack.packId),
        company: { name: summary.company.name ?? { ja: '—', en: '—' }, industry: summary.company.industry ?? { ja: '—', en: '—' } },
        isSample: summary.isSample,
        entities: summary.entities,
        importedAt: new Date().toISOString(),
        files: analysis.files.filter((f) => f.status === 'used').map((f) => f.name),
      }, pack, { company: policy });
    } catch (err) {
      removeDestination(created);
      setError(t('proj.pack.saveFailed', { message: (err as Error).message }));
      setSaving(false);
      return;
    }
    const p = useProjects.getState().projects.find((x) => x.id === projectId);
    const c = useProjects.getState().companies.find((x) => x.id === p?.companyId);
    sessionStorage.setItem(JUST_IMPORTED_KEY, `${c?.name ?? ''}-${p?.name ?? ''}`);
    // Switching the target reloads with the new pack (main.tsx); re-importing into the same project needs an explicit reload.
    useProjects.getState().setTarget({ kind: 'project', projectId });
    reloadAfterDeviceSave();
  };

  return (
    <section aria-labelledby="pack-confirm-title" className="pack-confirm" data-testid="pack-confirm">
      <h4 id="pack-confirm-title" className="proj-h2">{t('proj.pack.confirmTitle')}</h4>
      <p>{t('proj.pack.confirmBody')}</p>
      <div className="pack-checks">
        <Checkbox checked={approved} onChange={(_, d) => setApproved(d.checked === true)} label={t('proj.pack.checkApproved')} data-testid="pack-check-approved" />
        <Checkbox checked={classified} onChange={(_, d) => setClassified(d.checked === true)} label={t('proj.pack.checkClassified', { internal: summary.internal, shareable: summary.shareable })} data-testid="pack-check-classified" />
        {summary.people > 0 && (
          <Checkbox checked={people} onChange={(_, d) => setPeople(d.checked === true)} label={t('proj.pack.checkPeople', { count: summary.people })} data-testid="pack-check-people" />
        )}
        <Checkbox checked={logo} onChange={(_, d) => setLogo(d.checked === true)} label={t('proj.pack.checkLogo')} data-testid="pack-check-logo" />
        {logo && (
          <Field label={t('proj.pack.logoFile')} hint={t('proj.pack.logoHint')}>
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setLogoFile(e.target.files?.[0] ?? null)} data-testid="pack-logo-file" />
          </Field>
        )}
      </div>
      {summary.isSample && <MessageBar intent="info"><MessageBarBody>{t('proj.pack.isSampleNote')}</MessageBarBody></MessageBar>}
      <h5 className="proj-h2">{t('proj.pack.destination')}</h5>
      {toDemo ? (
        <>
          <p>{t('proj.pack.destinationNew')}</p>
          <div className="proj-form-row">
            <Field label={t('proj.projects.companyName')}><Input value={companyName} onChange={(_, d) => setCompanyName(d.value)} data-testid="pack-dest-company" /></Field>
            <Field label={t('proj.projects.newProject')}><Input value={projectName} onChange={(_, d) => setProjectName(d.value)} data-testid="pack-dest-project" /></Field>
          </div>
        </>
      ) : (
        <p data-testid="pack-destination">
          {t('proj.pack.destinationProject', { name: `${company?.name ?? ''}-${project?.name ?? ''}` })}
          {replacing && <> {t('proj.pack.replacing')}</>}
        </p>
      )}
      <h5 className="proj-h2">{t('proj.pack.sharedTitle')}</h5>
      <SharedDataMerge diff={diff} companyId={sharedCompany?.id} companyName={sharedCompany?.name ?? ''} policy={policy} onPolicy={setPolicy}
        recommended={othersShare ? 'keep' : 'incoming'} hint={t(othersShare ? 'proj.pack.sharedHintKeep' : 'proj.pack.sharedHintIncoming')} />
      {mergeProblems.length > 0 && (
        <MessageBar intent="error" role="alert" data-testid="pack-merge-problems"><MessageBarBody>
          {t('proj.pack.mergeProblems', { count: mergeProblems.length })}
          <ul className="pack-tech">{mergeProblems.slice(0, 10).map((p, i) => <li key={`${p.path}-${i}`}>{`${p.path}: ${problemText(p, lang).cause}`}</li>)}</ul>
        </MessageBarBody></MessageBar>
      )}
      {error && <MessageBar intent="error" role="alert"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
      <Button appearance="primary" icon={<Open20Regular />} disabled={!ready || saving} onClick={() => { void onImport(); }} data-testid="pack-import-apply">
        {t('proj.pack.apply')}
      </Button>
      {basePack.isSample && toDemo && <p className="muted">{t('proj.pack.demoStays')}</p>}
    </section>
  );
}

/** Firmness of the issue order (SMAA rank acceptability, FR-364) and the Cost of Delay order (FR-365) in the pack being imported. */
function PackRobustness({ pack }: { pack: Record<string, unknown> }) {
  const { t, lang, fmt } = useI18n();
  // The pack shown here may still fail the check: only well-formed entities are analysed.
  const analysis = useMemo(() => analyzePackPriority((Array.isArray(pack.entities) ? pack.entities : []).filter((e): e is Record<string, unknown> => typeof e === 'object' && e !== null && !Array.isArray(e)) as Parameters<typeof analyzePackPriority>[0], typeof pack.extensions === 'object' && pack.extensions !== null ? pack.extensions as Record<string, unknown> : undefined), [pack]);
  const rob = analysis.robustness;
  return (
    <>
      {rob && rob.verdict !== 'none' && (
        <div>
          <dt>{t('proj.gen.sum.robust')}</dt>
          <dd data-testid="pack-robust" data-verdict={rob.verdict}>
            {t('proj.gen.sum.robustValue', { share: fmt.percent(rob.pickShare), verdict: t(`proj.rob.badge.${rob.verdict === 'robust' ? 'robust' : 'contested'}`) })}
            {rob.weightDriven
              ? <><br />{t('proj.gen.sum.robustWeight')}</>
              : rob.next && <><br />{t('proj.gen.sum.robustNext', { name: packEntityName(pack, rob.next.id, lang), rating: t(`proj.rob.rating.${rob.next.rating}`) })}</>}
          </dd>
        </div>
      )}
      {analysis.triage && <div><TriageSummaryLine summary={analysis.triage} pack={pack} testId="pack-triage" /></div>}
      {analysis.costOfDelay && <div><DelayCostSummary summary={analysis.costOfDelay} pack={pack} testId="pack-cod" /></div>}
    </>
  );
}