import { lazy, Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  Button, Menu, MenuButton, MenuDivider, MenuGroup, MenuGroupHeader, MenuItem, MenuItemRadio, MenuList, MenuPopover, MenuTrigger,
} from '@fluentui/react-components';
import {
  ArrowDownload20Regular, Briefcase20Regular, CheckmarkCircle16Filled,
  ClipboardTask20Filled, ClipboardTask20Regular, DataTrending20Filled, DataTrending20Regular,
  Lightbulb20Filled, Lightbulb20Regular, Search20Filled, Search20Regular, Target20Filled, Target20Regular,
} from '@fluentui/react-icons';
import { useLaunch } from '../../state/launch.ts';
import { useI18n } from '../../i18n/index.ts';
import { useSettings } from '../../state/settings.ts';
import { IMPROVEMENT_STEPS, useActiveProject, useProjects, useWorkCompanies } from '../../state/projects.ts';
import { navigate, hrefFor } from '../../state/router.ts';
import { DraftDialog, StepTodoBand, useDeferredCheckContext } from './deliverablesUi.tsx';
import { handoffViews } from './handoff.ts';
import { importedPackMeta } from '../../data/packStore.ts';
import { loaded } from '../../data/pack.ts';
import { DEMO_PACKS, isDemoPackId } from '../../data/demoPacks.ts';
import { CompanyLogo } from './CompanyLogo.tsx';
import { useTargetLogo } from './common.tsx';
import { useProjectDataDrafts, useProjTransient, useProjUi } from './stores.ts';
import './project.css';

export { StepTodoBand as StepBand };

const BatchDraftDialog = lazy(() => import('./BatchDraftDialog.tsx').then((m) => ({ default: m.BatchDraftDialog })));
const TaskResolutionDialog = lazy(() => import('./TaskResolutionDialog.tsx').then((m) => ({ default: m.TaskResolutionDialog })));
const TaskDraftDialog = lazy(() => import('./TaskDraftDialogs.tsx').then((m) => ({ default: m.TaskDraftDialog })));
const TaskReviewDialog = lazy(() => import('./TaskDraftDialogs.tsx').then((m) => ({ default: m.TaskReviewDialog })));
const ExportDialog = lazy(() => import('./ExportDialog.tsx').then((m) => ({ default: m.ExportDialog })));
const ApproveAllDialog = lazy(() => import('./ApproveAllDialog.tsx').then((m) => ({ default: m.ApproveAllDialog })));
const ProjectDataReviewDialog = lazy(() => import('./ProjectDataReviewDialog.tsx').then((m) => ({ default: m.ProjectDataReviewDialog })));

/** FR-148 / FR-176: the work-target menu (demo or company → project) at the top of every screen. */
function WorkTargetMenu() {
  const { t, tx } = useI18n();
  const companies = useWorkCompanies();
  const projects = useProjects((s) => s.projects);
  const target = useProjects((s) => s.target);
  const setTarget = useProjects((s) => s.setTarget);
  const reopenLaunch = useLaunch((s) => s.reopen);
  const { project, company } = useActiveProject();
  const logo = useTargetLogo();
  const value = target.kind === 'demo' ? (target.packId ? `demo:${target.packId}` : 'demo') : target.projectId;
  const demo = target.kind === 'demo' && target.packId ? DEMO_PACKS.find((pack) => pack.id === target.packId) : undefined;
  const label = target.kind === 'demo' ? (demo ? `${tx(demo.company)}-${tx(demo.project)}` : t('proj.target.demo')) : !project ? t('proj.target.demo') : `${company?.name ?? ''}-${project.name}`;
  return (
    <Menu
      checkedValues={{ target: [value] }}
      onCheckedValueChange={(_, d) => {
        const v = d.checkedItems[0];
        if (!v) return;
        if (v === 'demo') setTarget({ kind: 'demo' });
        else if (v.startsWith('demo:')) {
          const packId = v.slice(5);
          if (isDemoPackId(packId)) setTarget({ kind: 'demo', packId });
        }
        else setTarget({ kind: 'project', projectId: v });
      }}
    >
      <MenuTrigger disableButtonEnhancement>
        <MenuButton appearance="subtle" icon={logo ? undefined : <Briefcase20Regular />} data-testid="proj-target-menu" className="proj-target-button">
          {logo && <CompanyLogo key={`${project?.id}:${logo.image ?? logo.src}`} logo={logo} />}
          <span className="proj-target-prefix">{t('proj.target.label')}</span>
          <span className="proj-target-name">{label}</span>
        </MenuButton>
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          <MenuItemRadio name="target" value="demo">{t('proj.target.demoItem')}</MenuItemRadio>
          {DEMO_PACKS.map((pack) => (
            <MenuItemRadio key={pack.id} name="target" value={`demo:${pack.id}`}>{`${tx(pack.company)} — ${tx(pack.project)}`}</MenuItemRadio>
          ))}
          {companies.map((c) => {
            const list = projects.filter((p) => p.companyId === c.id);
            return (
              <MenuGroup key={c.id}>
                <MenuDivider />
                <MenuGroupHeader>{c.name}</MenuGroupHeader>
                {list.length === 0 && <MenuItem disabled>{t('proj.target.noProjects')}</MenuItem>}
                {list.map((p) => (
                  <MenuItemRadio key={p.id} name="target" value={p.id}>{p.name}</MenuItemRadio>
                ))}
              </MenuGroup>
            );
          })}
          <MenuDivider />
          <MenuItem onClick={() => navigate(hrefFor('/projects'))}>{t('proj.target.manage')}</MenuItem>
          <MenuItem onClick={() => reopenLaunch()} data-testid="proj-target-launch">{t('proj.target.launch')}</MenuItem>
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}

const STEP_ICONS = {
  asis: { regular: Search20Regular, filled: Search20Filled },
  tobe: { regular: Target20Regular, filled: Target20Filled },
  kpi: { regular: DataTrending20Regular, filled: DataTrending20Filled },
  solution: { regular: Lightbulb20Regular, filled: Lightbulb20Filled },
  deliverable: { regular: ClipboardTask20Regular, filled: ClipboardTask20Filled },
};

/** FR-136 / G-006: the five improvement steps (PARAM-030), current step marked, keyboard operable, ≥ 44 px (PARAM-086). FR-317: a click also opens the step dashboard. */
export function Stepper() {
  const { t, lang } = useI18n();
  const { step } = useActiveProject();
  const setStep = useProjects((s) => s.setStep);
  const ctx = useDeferredCheckContext();
  const handoffs = useMemo(() => ctx ? handoffViews(ctx, lang) : null, [ctx, lang]);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = IMPROVEMENT_STEPS.indexOf(step);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? IMPROVEMENT_STEPS.length - 1 : -1;
    if (next < 0 || next >= IMPROVEMENT_STEPS.length) return;
    e.preventDefault();
    refs.current[next]?.focus();
  };
  return (
    <nav className="proj-stepper" aria-label={t('proj.stepper.label')} aria-busy={handoffs ? undefined : true} data-testid="proj-stepper">
      <ol role="list">
        {IMPROVEMENT_STEPS.map((s, i) => {
          const isCurrent = i === current;
          // handoffViews already judged every step's to-dos on this ctx; reuse it instead of evaluating each step again.
          const view = handoffs?.[i];
          const complete = view?.todos.complete ?? false;
          const Icon = STEP_ICONS[s][isCurrent ? 'filled' : 'regular'];
          return (
            <li key={s}>
              <button
                ref={(el) => { refs.current[i] = el; }}
                type="button"
                className="proj-step"
                aria-current={isCurrent ? 'step' : undefined}
                data-step={s}
                data-complete={view ? complete : undefined}
                data-handoff={view?.status}
                title={`${i + 1} ${t(`proj.step.${s}`)}${complete ? ` — ${t('dlv.status.done')}` : ''}${view ? ` — ${t(`dlv.handoff.status.${view.status}`)}` : ''}`}
                onClick={() => { setStep(s); navigate(hrefFor('/step', { step: s })); }}
                onKeyDown={(e) => onKey(e, i)}
              >
                <span className="proj-step-icon" aria-hidden><Icon /></span>
                <span className="proj-step-copy">
                  <span className="proj-step-heading">
                    <span className="proj-step-label">{i + 1}{' '}{t(`proj.step.${s}`)}</span>
                    {complete && <CheckmarkCircle16Filled aria-hidden className="proj-step-check" />}
                    {isCurrent && <span className="proj-step-current" aria-hidden>{t('proj.stepper.current')}</span>}
                  </span>
                  <span className="proj-step-description">{t(`proj.stepper.description.${s}`)}</span>
                </span>
                {view && <span className="visually-hidden">{t(complete ? 'dlv.status.done' : 'dlv.status.todo')}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function ExportButton() {
  const { t } = useI18n();
  const openExport = useProjTransient((s) => s.openExport);
  return (
    <Button appearance="subtle" icon={<ArrowDownload20Regular />} aria-keyshortcuts="Control+Shift+E" onClick={() => openExport(null)} data-testid="proj-export-all">
      {t('proj.export.button')}
    </Button>
  );
}

export function TopBarSlot({ restricted = false }: { restricted?: boolean }) {
  const { t, lang } = useI18n();
  const internal = useSettings((s) => s.audience === 'internal');
  const pending = useProjectDataDrafts((s) => Array.isArray(s.value) && s.value.some((draft) => draft?.lang === lang));
  const openReview = useProjTransient((s) => s.openDataDraftReview);
  return (
    <div className="proj-topbar">
      <WorkTargetMenu />
      {!restricted && internal && pending && <Button appearance="subtle" onClick={openReview} data-testid="dlv-data-review-open">{t('dlv.dataReview.title')}</Button>}
      {!restricted && <ExportButton />}
    </div>
  );
}

export function Overlay() {
  const openExport = useProjTransient((s) => s.openExport);
  const batchOpen = useProjTransient((s) => s.batchDraftOpen);
  const resolutionTodoId = useProjTransient((s) => s.resolutionTodoId);
  const taskDraftTodoId = useProjTransient((s) => s.taskDraftTodoId);
  const taskReviewOpen = useProjTransient((s) => s.taskReviewOpen);
  const approveAllOpen = useProjTransient((s) => s.approveAllOpen);
  const dataDraftReviewOpen = useProjTransient((s) => s.dataDraftReviewOpen);
  const target = useProjects((s) => s.target);
  const queued = useProjUi((s) => s.autoDraftProjects);
  const openBatchDraft = useProjTransient((s) => s.openBatchDraft);
  useEffect(() => {
    // A new pack is not finished until every data item has an AI draft to approve; the dialog still asks before anything is sent.
    // Only once that pack is the loaded one: the page restarts to load it, and a dialog opened before that would be lost.
    if (target.kind !== 'project' || !queued.includes(target.projectId)) return;
    const meta = importedPackMeta(target.projectId);
    if (!meta || String(loaded.pack.packId) !== meta.packId) return;
    openBatchDraft();
  }, [target, queued, openBatchDraft]);
  useEffect(() => {
    // FR-052: Ctrl+Shift+E opens the full export from anywhere.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        openExport(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openExport]);
  const exportOpen = useProjTransient((s) => s.exportOpen);
  // Loaded on first use, then kept mounted so the dialog keeps its closing transition.
  const [exportUsed, setExportUsed] = useState(false);
  if (exportOpen && !exportUsed) setExportUsed(true);
  return (
    <>
      {exportUsed && <Suspense fallback={null}><ExportDialog /></Suspense>}
      <DraftDialog />
      {batchOpen && <Suspense fallback={null}><BatchDraftDialog /></Suspense>}
      {resolutionTodoId && <Suspense fallback={null}><TaskResolutionDialog key={resolutionTodoId} todoId={resolutionTodoId} /></Suspense>}
      {taskReviewOpen && <Suspense fallback={null}><TaskReviewDialog /></Suspense>}
      {approveAllOpen && <Suspense fallback={null}><ApproveAllDialog /></Suspense>}
      {dataDraftReviewOpen && <Suspense fallback={null}><ProjectDataReviewDialog /></Suspense>}
      {taskDraftTodoId && <Suspense fallback={null}><TaskDraftDialog key={taskDraftTodoId} todoId={taskDraftTodoId} /></Suspense>}
    </>
  );
}
