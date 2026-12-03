import { useEffect, useMemo } from 'react';
import { Badge, Button, ProgressBar, Tab, TabList } from '@fluentui/react-components';
import { DocumentText20Regular } from '@fluentui/react-icons';
import { useI18n, type MessageKey } from '../../i18n/index.ts';
import { IMPROVEMENT_STEPS, useActiveProject, useProjects, type ImprovementStep } from '../../state/projects.ts';
import { hrefFor, replaceQuery, revisitRouteTarget, useRoute } from '../../state/router.ts';
import { useSettings } from '../../state/settings.ts';
import { loc } from '../../state/text.ts';
import { isHidden } from '../../ui/cardSpecs.ts';
import { EntityRef } from '../../ui/EntityRef.tsx';
import { PageHeader, Panel } from '../../ui/Panel.tsx';
import { kpiProgress } from '../../domain/kpi.ts';
import { ScrollRegion } from './common.tsx';
import { criterionMet, inputKey, unresolvedApprovals, type CheckContext, type TodoResult } from './deliverables.ts';
import { todoHref, todoLabel, useCheckContext, usePaybackLimit } from './deliverablesUi.tsx';
import { QualifyCell } from './IssueQualification.tsx';
import { DiscoveryAdvicePanel } from './DiscoveryAdvice.tsx';
import { PriorityBriefPanel } from './PriorityBrief.tsx';
import { IssueDiagnosisPanel } from './IssueDiagnosis.tsx';
import { OutcomesWorkspace } from './OutcomesWorkspace.tsx';
import { SimulationLink } from './SimulationLink.tsx';
import { StepBriefPanel } from './StepBriefPanel.tsx';
import { HandoffPanel } from './HandoffPanel.tsx';
import { DecisionSupport, useDecisionReport } from './DecisionSupport.tsx';
import { StrategyOverview } from './StrategyOverview.tsx';
import { useOverview } from './overviewModel.ts';
import { isSystemType } from './strategy.ts';
import { KpiBasisNote, OriginBadge } from './StrategyPanels.tsx';
import { BridgeChart, CauseParetoChart, GanttChart, GapChart, KpiQualityChart, PaybackChart, PriorityMatrix, RangeChart, type NameOf } from './stepCharts.tsx';
import { stepDashboard, tileTone, type DashTile, type DetailOf, type KpiRow, type OkrRow, type SolutionRow, type StepDashboard, type StepDetail } from './stepDashboard.ts';
import { StepCockpit } from './StepCockpit.tsx';
import { SolutionProposalPanel } from './SolutionProposalPanel.tsx';
import { SolutionLadderPanel } from './SolutionLadderPanel.tsx';
import { rungKey } from './solutionLadder.ts';
import './project.css';

const isStep = (s: string | null): s is ImprovementStep => !!s && (IMPROVEMENT_STEPS as readonly string[]).includes(s);
type Visible = (id: string) => boolean;

/** Hash link for a stored "path?query" string. */
const linkOf = (href: string) => {
  const [path = '/', query = ''] = href.split('?');
  return hrefFor(path, new URLSearchParams(query));
};

function YesNo({ ok }: { ok: boolean }) {
  const { t } = useI18n();
  return <span className={ok ? 'step-dash-yes' : 'step-dash-no'}>{t(ok ? 'proj.dash.yes' : 'proj.dash.no')}</span>;
}

function OkNg({ ok }: { ok: boolean }) {
  const { t } = useI18n();
  return <span className={ok ? 'step-dash-yes' : 'step-dash-no'}>{t(ok ? 'proj.dash.ok' : 'proj.dash.ng')}</span>;
}

function HiddenNote({ n }: { n: number }) {
  const { t } = useI18n();
  return n > 0 ? <p className="muted" data-testid="step-dash-hidden">{t('proj.dash.hidden', { n })}</p> : null;
}

/** FR-347: issues a person qualified out in the As-Is are not counted here; say so rather than silently drop them. */
function QualifiedOutNote({ n }: { n: number }) {
  const { t } = useI18n();
  return n > 0 ? (
    <p className="muted" data-testid="step-dash-qualified-out">
      {t('proj.dash.qualifiedOut', { n })}{' '}
      <a href={hrefFor('/step', { step: 'asis', target: 'step-dash-issues' })} onClick={revisitRouteTarget}>{t('proj.dash.qualifiedOutLink')}</a>
    </p>
  ) : null;
}

function Empty({ text = 'proj.dash.empty' }: { text?: MessageKey }) {
  const { t } = useI18n();
  return <p className="muted step-dash-empty">{t(text)}</p>;
}

/** One decision input. Its state is the verdict of the exit criterion it stands for, so it agrees with the to-do band. */
function Tile({ tile, results }: { tile: DashTile; results: TodoResult[] }) {
  const { t, fmt } = useI18n();
  const tone = tileTone(tile, results);
  const r = tile.todoId ? results.find((x) => x.todo.id === tile.todoId) : undefined;
  const label = t(`proj.dash.tile.${tile.id}` as MessageKey);
  const value = tone === 'empty'
    ? t('proj.dash.noData')
    : tile.kind === 'ratio'
      ? t('proj.dash.ratio', { value: fmt.number(tile.value), total: fmt.number(tile.total) })
      : t('proj.dash.items', { value: fmt.number(tile.value) });
  const state = t(`proj.dash.tone.${tone}`);
  const color = tone === 'ok' ? 'success' : tone === 'open' ? 'warning' : 'informative';
  return (
    <li>
      <a
        className="step-dash-tile"
        href={r ? todoHref(r) : linkOf(tile.href)}
        onClick={revisitRouteTarget}
        data-testid={`step-dash-tile-${tile.id}`}
        data-tone={tone}
        data-todo={tile.todoId}
        data-value={tile.value}
        data-total={tile.total}
      >
        <span className="step-dash-tile-label">{label}</span>
        <span className="step-dash-tile-value">{value}</span>
        {tile.kind === 'ratio' && tone !== 'empty' && (
          <ProgressBar value={tile.total ? tile.value / tile.total : 0} color={tone === 'ok' ? 'success' : 'warning'} thickness="large" aria-hidden />
        )}
        {tile.kind === 'problems' && tone !== 'empty' && <span className="step-dash-tile-sub">{t('proj.dash.ofChecked', { total: fmt.number(tile.total) })}</span>}
        <Badge size="small" appearance="tint" color={color} className="step-dash-tile-state">{state}</Badge>
      </a>
    </li>
  );
}

function Summary({ d }: { d: StepDashboard }) {
  const { t } = useI18n();
  const limit = usePaybackLimit();
  const manual = d.results.filter((r) => r.todo.kind === 'manual');
  const unresolved = unresolvedApprovals(d.results).length;
  // Progress, the next task and the deliverable name are already in the to-do band above; only sign-offs are added here.
  if (manual.length === 0 && unresolved === 0) return null;
  return (
    <Panel title={t('proj.dash.signoffs')} testId="step-dash-summary" className="span-full">
      <div className="step-dash-summary">
        {unresolved > 0 && <p role="status">{t('dlv.taskCompletion.unresolvedCount', { n: unresolved })}</p>}
        {manual.length > 0 && (
          <ul className="step-dash-signoffs">
            {manual.map((r) => (
              <li key={r.todo.id} data-testid={`step-dash-sign-${r.todo.id}`} data-done={criterionMet(r)}>
                <a href={todoHref(r)} onClick={revisitRouteTarget}>{todoLabel(t, r.todo.id, limit)}</a>{' '}
                <Badge size="small" appearance="tint" color={criterionMet(r) ? 'success' : 'warning'}>{t(criterionMet(r) ? 'proj.dash.signed' : 'dlv.waiting')}</Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

/** Links to the visible entities of a list, or "no" when there are none; hidden ones are only counted. */
function Refs({ ids, visible }: { ids: string[]; visible: Visible }) {
  const { t } = useI18n();
  if (ids.length === 0) return <YesNo ok={false} />;
  const shown = ids.filter(visible);
  return (
    <span className="step-dash-refs">
      {shown.map((id) => <EntityRef key={id} id={id} />)}
      {shown.length < ids.length && <span className="muted">{t('proj.dash.hiddenRefs', { n: ids.length - shown.length })}</span>}
    </span>
  );
}

function UseCaseRefs({ ids, useCases }: { ids: string[]; useCases: CheckContext['useCases'] }) {
  const { t, lang } = useI18n();
  if (ids.length === 0) return <YesNo ok={false} />;
  const byId = new Map(useCases.map((useCase) => [useCase.id, useCase]));
  const shown = ids.flatMap((id) => {
    const useCase = byId.get(id);
    return useCase ? [{ id, useCase }] : [];
  });
  return (
    <span className="step-dash-refs">
      {shown.map(({ id, useCase }) => (
        <a key={id} className="ref ref-link" data-usecase-ref={id} href={hrefFor('/usecases', { uc: id })}>
          <span className="ref-text">{loc(useCase.name, lang)}</span>
        </a>
      ))}
      {shown.length < ids.length && <span className="muted">{t('proj.dash.hiddenRefs', { n: ids.length - shown.length })}</span>}
    </span>
  );
}

function AsisDetail({ d, visible, nameOf, ctx, part = 'all' }: {
  d: DetailOf<'asis'>; visible: Visible; nameOf: NameOf; ctx: CheckContext; part?: 'all' | 'issues' | 'matrix' | 'evidence';
}) {
  const { t, lang, fmt } = useI18n();
  const issues = d.issues.filter((i) => visible(i.id));
  const kpis = d.kpis.filter((k) => visible(k.id));
  const mismatches = d.mismatches.filter((m) => m.where.type !== 'issue' || visible(m.where.id));
  return (
    <>
      {(part === 'all' || part === 'issues') && <Panel title={t('proj.dash.asis.issues')} note="proj.dash.asis.issuesHint" testId="step-dash-issues" id="step-dash-issues" className="span-full">
        <p className="muted">{t('proj.qualify.hint')}</p>
        {d.issues.length === 0 ? <Empty /> : (
          <ScrollRegion label={t('proj.dash.asis.issues')}>
            <table className="data-table compact">
              <thead><tr>
                <th scope="col" className="num">{t('proj.dash.col.rank')}</th>
                <th scope="col">{t('proj.dash.col.issue')}</th>
                <th scope="col" className="num">{t('proj.dash.col.score')}</th>
                <th scope="col" className="num">{t('proj.dash.col.impact')}</th>
                <th scope="col" className="num">{t('proj.dash.col.feasibility')}</th>
                <th scope="col" className="num">{t('proj.dash.col.kpiGap')}</th>
                <th scope="col">{t('proj.dash.col.tracked')}</th>
                <th scope="col">{t('proj.dash.col.source')}</th>
                <th scope="col">{t('proj.dash.col.cause')}</th>
                <th scope="col">{t('proj.dash.col.solution')}</th>
                <th scope="col">{t('proj.dash.col.verdict')}</th>
              </tr></thead>
              <tbody>
                {issues.map((i) => {
                  const issue = ctx.pack.byId.get(i.id);
                  return (
                    <tr key={i.id} data-issue={i.id} data-verdict={i.verdict ?? 'none'}>
                      <td className="num">{i.rank}</td>
                      <th scope="row"><EntityRef id={i.id} /></th>
                      <td className="num">{fmt.number(i.score)}</td>
                      <td className="num">{fmt.number(i.impact)}</td>
                      <td className="num">{fmt.number(i.feasibility)}</td>
                      <td className="num">{i.gap ? fmt.percent(i.gap.remaining) : '–'}</td>
                      <td><YesNo ok={i.inProject} /></td>
                      <td><YesNo ok={i.sourced} /></td>
                      <td><YesNo ok={i.caused} /></td>
                      <td><YesNo ok={i.solutionIds.length > 0} /></td>
                      <td>{issue?.kind === 'issue' && <QualifyCell issue={issue} ctx={ctx} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollRegion>
        )}
        <HiddenNote n={d.issues.length - issues.length} />
      </Panel>}
      {(part === 'all' || part === 'matrix') && <Panel title={t('proj.dash.chart.matrix.panel')} testId="step-dash-matrix" className="span-full">
        <PriorityMatrix issues={issues} nameOf={nameOf} maxItems={part === 'matrix' ? 5 : undefined} />
      </Panel>}
      {(part === 'all' || part === 'evidence') && <>
      <Panel title={t('proj.dash.chart.pareto.panel')} testId="step-dash-pareto" className="span-full">
        <CauseParetoChart causes={d.causes} nameOf={nameOf} />
      </Panel>
      <Panel title={t('proj.dash.asis.kpis')} testId="step-dash-gaps" className="span-full">
        {d.kpis.length === 0 ? <Empty text="proj.dash.asis.noKpis" /> : <GapChart kpis={kpis} nameOf={nameOf} />}
        <HiddenNote n={d.kpis.length - kpis.length} />
      </Panel>
      {/* With no mismatch the "number mismatches" tile already says so; the panel appears only when there is one to fix. */}
      {d.mismatches.length > 0 && <Panel title={t('proj.dash.asis.mismatches')} testId="step-dash-mismatches" className="span-full">
          <ScrollRegion label={t('proj.dash.asis.mismatches')}>
            <table className="data-table compact">
              <thead><tr>
                <th scope="col">{t('proj.dash.col.where')}</th>
                <th scope="col" className="num">{t('proj.dash.col.stated')}</th>
                <th scope="col">{t('proj.dash.col.recorded')}</th>
              </tr></thead>
              <tbody>
                {mismatches.map((m, n) => (
                  <tr key={`${m.where.id}-${n}`}>
                    <th scope="row">{m.where.type === 'issue' ? <EntityRef id={m.where.id} /> : loc(m.label, lang)}</th>
                    <td className="num">{fmt.number(m.stated)} {loc(m.unit, lang)}</td>
                    <td>{m.kpis.map((k, i) => <div key={i}>{`${loc(k.name, lang)}: ${fmt.number(k.baseline)} / ${fmt.number(k.current)} / ${fmt.number(k.target)}`}</div>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        <HiddenNote n={d.mismatches.length - mismatches.length} />
      </Panel>}
      </>}
    </>
  );
}

function KpiTable({ rows, label }: { rows: KpiRow[]; label: string }) {
  const { t, lang, fmt } = useI18n();
  return (
    <ScrollRegion label={label}>
      <table className="data-table compact">
        <thead><tr>
          <th scope="col">{t('proj.dash.col.kpi')}</th>
          <th scope="col" className="num">{t('proj.dash.col.baseline')}</th>
          <th scope="col" className="num">{t('proj.dash.col.current')}</th>
          <th scope="col" className="num">{t('proj.dash.col.target')}</th>
          <th scope="col" className="num">{t('proj.dash.col.progress')}</th>
          <th scope="col">{t('proj.dash.col.deadline')}</th>
          <th scope="col">{t('proj.dash.col.valid')}</th>
          <th scope="col">{t('proj.dash.col.okr')}</th>
        </tr></thead>
        <tbody>
          {rows.map((k) => {
            const unit = loc(k.unit, lang);
            return (
              <tr key={k.id}>
                <th scope="row">{loc(k.name, lang)} <OriginBadge origin={k.origin} reviewedAt={k.reviewedAt ?? null} /></th>
                <td className="num">{fmt.number(k.baseline)} {unit}</td>
                <td className="num">{fmt.number(k.current)} {unit}</td>
                <td className="num">{fmt.number(k.target)} {unit}</td>
                <td className="num">{k.target === k.baseline ? '–' : fmt.percent(kpiProgress(k))}</td>
                <td>{k.deadline ? fmt.date(k.deadline) : '–'} {!k.ahead && <OkNg ok={false} />}</td>
                <td><OkNg ok={k.valid} /></td>
                <td><YesNo ok={k.inOkr} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

function OkrTable({ rows, label }: { rows: OkrRow[]; label: string }) {
  const { t, lang } = useI18n();
  return (
    <ScrollRegion label={label}>
      <table className="data-table compact">
        <thead><tr>
          <th scope="col">{t('proj.dash.col.okr')}</th>
          <th scope="col" className="num">{t('proj.dash.col.keyResults')}</th>
          <th scope="col">{t('proj.dash.col.kpi')}</th>
          <th scope="col">{t('proj.dash.col.objective')}</th>
        </tr></thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id}>
              <th scope="row">{loc(o.objective, lang)} <OriginBadge origin={o.origin} reviewedAt={o.reviewedAt ?? null} /></th>
              <td className="num">{o.keyResults}</td>
              <td><YesNo ok={o.linked} /></td>
              <td><YesNo ok={o.aligned} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

function TobeDetail({ d, visible, useCases }: { d: DetailOf<'tobe'>; visible: Visible; useCases: CheckContext['useCases'] }) {
  const { t, lang, fmt } = useI18n();
  const top = d.topIssues.filter((i) => visible(i.id));
  const ucs = d.useCases.filter((u) => visible(u.id));
  const hasProposed = d.proposed.kpis.length + d.proposed.okrs.length > 0;
  return (
    <>
      <Panel title={t('proj.dash.tobe.topIssues')} testId="step-dash-top-issues" className="span-full">
        <p className="muted">{t('proj.dash.tobe.topIssuesHint')}</p>
        {d.topIssues.length === 0 ? <Empty text="proj.dash.tobe.noIssues" /> : (
          <ScrollRegion label={t('proj.dash.tobe.topIssues')}>
            <table className="data-table compact">
              <thead><tr>
                <th scope="col" className="num">{t('proj.dash.col.rank')}</th>
                <th scope="col">{t('proj.dash.col.issue')}</th>
                <th scope="col" className="num">{t('proj.dash.col.score')}</th>
                <th scope="col">{t('proj.dash.col.useCases')}</th>
              </tr></thead>
              <tbody>
                {top.map((i) => (
                  <tr key={i.id} data-issue={i.id} data-covered={i.useCaseIds.length > 0}>
                    <td className="num">{i.rank}</td>
                    <th scope="row"><EntityRef id={i.id} /></th>
                    <td className="num">{fmt.number(i.score)}</td>
                    <td><UseCaseRefs ids={i.useCaseIds} useCases={useCases} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
        <HiddenNote n={d.topIssues.length - top.length} />
        <QualifiedOutNote n={d.qualifiedOut} />
      </Panel>
      <Panel title={t('proj.dash.tobe.useCases')} testId="step-dash-use-cases" className="span-full">
        {d.useCases.length === 0 ? <Empty text="proj.dash.tobe.noUseCases" /> : (
          <ScrollRegion label={t('proj.dash.tobe.useCases')}>
            <table className="data-table compact">
              <thead><tr>
                <th scope="col">{t('proj.dash.col.useCase')}</th>
                <th scope="col">{t('proj.dash.col.persona')}</th>
                <th scope="col" className="num">{t('proj.dash.col.steps')}</th>
                <th scope="col">{t('proj.dash.col.effect')}</th>
                <th scope="col">{t('proj.dash.col.issue')}</th>
                <th scope="col" className="num">{t('proj.dash.col.kpis')}</th>
              </tr></thead>
              <tbody>
                {ucs.map((u) => (
                  <tr key={u.id}>
                    <th scope="row">{loc(u.name, lang)}</th>
                    <td>{t(`persona.${u.persona}` as MessageKey)}</td>
                    <td className="num">{u.steps}</td>
                    <td><YesNo ok={u.hasEffect} /></td>
                    <td><Refs ids={u.issueIds} visible={visible} /></td>
                    <td className="num">{u.kpis}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
        <HiddenNote n={d.useCases.length - ucs.length} />
      </Panel>
      <Panel title={t('proj.dash.tobe.objectives')} testId="step-dash-objectives" className="span-full">
        {d.objectives.length === 0 ? <Empty text="proj.dash.tobe.noObjectives" /> : (
          <ScrollRegion label={t('proj.dash.tobe.objectives')}>
            <table className="data-table compact">
              <thead><tr><th scope="col">{t('proj.dash.col.objective')}</th><th scope="col">{t('proj.dash.col.linked')}</th></tr></thead>
              <tbody>
                {d.objectives.map((o) => <tr key={o.id}><th scope="row">{o.text}</th><td><YesNo ok={o.linked} /></td></tr>)}
              </tbody>
            </table>
          </ScrollRegion>
        )}
      </Panel>
      <Panel title={t('proj.dash.tobe.proposed')} testId="step-dash-proposed" className="span-full">
        <p className="muted">{t('proj.dash.tobe.proposedHint')}</p>
        {!hasProposed && <Empty text="proj.dash.tobe.noProposed" />}
        {d.proposed.kpis.length > 0 && <KpiTable rows={d.proposed.kpis} label={t('proj.dash.tobe.proposed')} />}
        {d.proposed.okrs.length > 0 && <OkrTable rows={d.proposed.okrs} label={t('proj.dash.kpi.okrs')} />}
      </Panel>
    </>
  );
}

function KpiDetail({ d }: { d: DetailOf<'kpi'> }) {
  const { t } = useI18n();
  return (
    <>
      <Panel title={t('proj.dash.chart.quality.panel')} testId="step-dash-quality" className="span-full">
        <KpiQualityChart kpis={d.kpis} />
      </Panel>
      <Panel title={t('proj.dash.kpi.kpis')} testId="step-dash-kpis" className="span-full">
        <p className="muted">{t('proj.dash.kpi.definition', { status: t(`sol.def.status.${d.definition}` as MessageKey) })}</p>
        <KpiBasisNote info={d.basis} testId="step-dash-kpi-basis" />
        {d.kpis.length === 0 ? <Empty /> : <KpiTable rows={d.kpis} label={t('proj.dash.kpi.kpis')} />}
      </Panel>
      <Panel title={t('proj.dash.kpi.okrs')} testId="step-dash-okrs" className="span-full">
        {d.okrs.length === 0 ? <Empty /> : <OkrTable rows={d.okrs} label={t('proj.dash.kpi.okrs')} />}
      </Panel>
    </>
  );
}

function SolutionsTable({ rows, visible, limit, title }: { rows: SolutionRow[]; visible: Visible; limit?: number; title: string }) {
  const { t, fmt } = useI18n();
  const shown = rows.filter((s) => visible(s.id));
  if (rows.length === 0) return <Empty />;
  return (
    <>
      <ScrollRegion label={title}>
        <table className="data-table compact">
          <thead><tr>
            <th scope="col">{t('proj.dash.col.solution')}</th>
            <th scope="col">{t('proj.dash.col.rung')}</th>
            <th scope="col">{t('proj.dash.col.type')}</th>
            <th scope="col" className="num">{t('proj.dash.col.contributions')}</th>
            <th scope="col" className="num">{t('proj.dash.col.cost')}</th>
            <th scope="col" className="num">{t('proj.dash.col.benefit')}</th>
            <th scope="col" className="num">{t('proj.dash.col.payback')}</th>
          </tr></thead>
          <tbody>
            {shown.map((s) => (
              <tr key={s.id}>
                <th scope="row"><EntityRef id={s.id} /></th>
                <td data-testid={`sol-rung-${s.id}`}>{s.rung ? t(rungKey(s.rung)) : t('sol.ladder.panel.unclassified')}</td>
                <td>{t(`sol.type.${s.type}` as MessageKey)} <Badge size="small" appearance="outline" color={s.confirmed ? 'success' : 'warning'}>{t(s.confirmed ? 'proj.dash.confirmed' : 'proj.dash.inferred')}</Badge></td>
                <td className="num">{s.contributions}</td>
                <td className="num">{fmt.yen(s.costJpy)}</td>
                <td className="num">{fmt.yen(s.annualBenefitJpy)}</td>
                <td className="num">
                  {s.payback === null ? '—' : Number.isFinite(s.payback) ? t('proj.dash.years', { n: s.payback.toFixed(1) }) : t('proj.dash.never')}
                  {limit !== undefined && s.payback !== null && <> <OkNg ok={s.payback <= limit} /></>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <HiddenNote n={rows.length - shown.length} />
    </>
  );
}

function SolutionDetail({ d, visible, nameOf, useCases }: { d: DetailOf<'solution'>; visible: Visible; nameOf: NameOf; useCases: CheckContext['useCases'] }) {
  const { t, lang, fmt } = useI18n();
  const issues = d.issues.filter((i) => visible(i.id));
  return (
    <>
      <SolutionLadderPanel rows={d.ladder} visible={visible} />
      <Panel title={t('proj.dash.sol.issues')} testId="step-dash-issue-solutions" className="span-full">
        <p className="muted">{t('proj.dash.sol.issuesHint')}</p>
        {d.issues.length === 0 ? <Empty text="proj.dash.tobe.noIssues" /> : (
          <ScrollRegion label={t('proj.dash.sol.issues')}>
            <table className="data-table compact">
              <thead><tr>
                <th scope="col" className="num">{t('proj.dash.col.rank')}</th>
                <th scope="col">{t('proj.dash.col.issue')}</th>
                <th scope="col" className="num">{t('proj.dash.col.score')}</th>
                <th scope="col">{t('proj.dash.col.solution')}</th>
                <th scope="col">{t('proj.dash.col.useCases')}</th>
              </tr></thead>
              <tbody>
                {issues.map((i) => (
                  <tr key={i.id} data-issue={i.id} data-solved={i.solutionIds.length > 0}>
                    <td className="num">{i.rank}</td>
                    <th scope="row"><EntityRef id={i.id} /></th>
                    <td className="num">{fmt.number(i.score)}</td>
                    <td><Refs ids={i.solutionIds} visible={visible} /></td>
                    <td><UseCaseRefs ids={i.useCaseIds} useCases={useCases} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
        <HiddenNote n={d.issues.length - issues.length} />
        <QualifiedOutNote n={d.qualifiedOut} />
      </Panel>
      <Panel title={t('proj.dash.chart.range.panel')} testId="step-dash-range" className="span-full">
        <RangeChart sims={d.sims} />
      </Panel>
      <Panel title={t('proj.dash.chart.bridge.panel')} testId="step-dash-bridge" className="span-full">
        <BridgeChart sims={d.sims} nameOf={nameOf} />
      </Panel>
      <Panel title={t('proj.dash.sol.solutions')} testId="step-dash-solutions" className="span-full">
        <SolutionsTable rows={d.solutions} visible={visible} title={t('proj.dash.sol.solutions')} />
      </Panel>
      <Panel title={t('proj.dash.sol.coverage')} testId="step-dash-coverage" className="span-full">
        {d.coverage.length === 0 ? <Empty /> : (
          <ScrollRegion label={t('proj.dash.sol.coverage')}>
            <table className="data-table compact">
              <thead><tr>
                <th scope="col">{t('proj.dash.col.kpi')}</th>
                <th scope="col" className="num">{t('proj.dash.col.coverage')}</th>
                <th scope="col" className="num">{t('proj.dash.col.probability')}</th>
              </tr></thead>
              <tbody>
                {d.coverage.map((r) => (
                  <tr key={r.kpiId}>
                    <th scope="row">{loc(r.name, lang)}</th>
                    <td className="num">
                      {r.coverage === undefined ? t('proj.dash.notEstimated') : r.coverage === null ? t('proj.dash.noGap') : <>{fmt.percent(r.coverage)} <OkNg ok={r.coverage >= 1} /></>}
                    </td>
                    <td className="num">{r.probability === undefined ? '–' : fmt.percent(r.probability)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
      </Panel>
    </>
  );
}

function DeliverableDetail({ d, visible, nameOf, today, useCases }: { d: DetailOf<'deliverable'>; visible: Visible; nameOf: NameOf; today: string; useCases: CheckContext['useCases'] }) {
  const { t, fmt } = useI18n();
  const rows = d.initiatives.filter((i) => visible(i.id));
  const trace = d.trace.filter((r) => visible(r.solutionId));
  return (
    <>
      <Panel title={t('proj.dash.dlv.trace')} testId="step-dash-trace" className="span-full">
        <p className="muted">{t('proj.dash.dlv.traceHint')}</p>
        {d.trace.length === 0 ? <Empty /> : (
          <ScrollRegion label={t('proj.dash.dlv.trace')}>
            <table className="data-table compact">
              <thead><tr>
                <th scope="col">{t('proj.dash.col.solution')}</th>
                <th scope="col">{t('proj.dash.col.issue')}</th>
                <th scope="col" className="num">{t('proj.dash.col.kpis')}</th>
                <th scope="col">{t('proj.dash.col.useCases')}</th>
                <th scope="col">{t('proj.dash.col.initiative')}</th>
                <th scope="col" className="num">{t('proj.dash.col.owned')}</th>
                <th scope="col">{t('proj.dash.col.traced')}</th>
              </tr></thead>
              <tbody>
                {trace.map((r) => (
                  <tr key={r.solutionId} data-solution={r.solutionId} data-complete={r.complete}>
                    <th scope="row"><EntityRef id={r.solutionId} /> <span className="muted">{t(`sol.type.${r.type}` as MessageKey)}</span></th>
                    <td><Refs ids={r.issueIds} visible={visible} /></td>
                    <td className="num">{r.kpiIds.length}</td>
                    <td>{isSystemType(r.type) ? <UseCaseRefs ids={r.useCaseIds} useCases={useCases} /> : '–'}</td>
                    <td><Refs ids={r.initiativeIds} visible={visible} /></td>
                    <td className="num">{t('proj.dash.ratio', { value: fmt.number(r.owned), total: fmt.number(r.initiativeIds.length) })}</td>
                    <td><OkNg ok={r.complete} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
        <HiddenNote n={d.trace.length - trace.length} />
      </Panel>
      <Panel title={t('proj.dash.dlv.initiatives')} testId="step-dash-initiatives" className="span-full">
        <GanttChart rows={d.initiatives} today={today} nameOf={nameOf} />
        {d.initiatives.length > 0 && (
          <ScrollRegion label={t('proj.dash.dlv.initiatives')}>
            <table className="data-table compact">
              <thead><tr>
                <th scope="col">{t('proj.dash.col.initiative')}</th>
                <th scope="col">{t('proj.dash.col.solution')}</th>
                <th scope="col">{t('proj.dash.col.period')}</th>
                <th scope="col">{t('proj.dash.col.owner')}</th>
                <th scope="col" className="num">{t('proj.dash.col.progress')}</th>
                <th scope="col">{t('proj.dash.col.schedule')}</th>
              </tr></thead>
              <tbody>
                {rows.map((i) => (
                  <tr key={i.id}>
                    <th scope="row"><EntityRef id={i.id} /></th>
                    <td><EntityRef id={i.solutionId} /></td>
                    <td>{`${fmt.date(i.start)} – ${fmt.date(i.end)}`}</td>
                    <td>{i.ownerId ? <EntityRef id={i.ownerId} /> : <YesNo ok={false} />}</td>
                    <td className="num">{fmt.percent(i.progress)}</td>
                    <td><OkNg ok={!i.conflict} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
        <HiddenNote n={d.initiatives.length - rows.length} />
      </Panel>
      <Panel title={t('proj.dash.sol.solutions')} testId="step-dash-payback" className="span-full">
        <p className="muted">{t('proj.dash.dlv.payback', { max: d.paybackLimit })}</p>
        <PaybackChart rows={d.solutions} limit={d.paybackLimit} nameOf={nameOf} />
        <SolutionsTable rows={d.solutions} visible={visible} limit={d.paybackLimit} title={t('proj.dash.sol.solutions')} />
      </Panel>
    </>
  );
}

function StepDetailPanels({ d, visible, nameOf, today, ctx }: { d: StepDetail; visible: Visible; nameOf: NameOf; today: string; ctx: CheckContext }) {
  switch (d.step) {
    case 'asis': return <AsisDetail d={d} visible={visible} nameOf={nameOf} ctx={ctx} />;
    case 'tobe': return <TobeDetail d={d} visible={visible} useCases={ctx.useCases} />;
    case 'kpi': return <KpiDetail d={d} />;
    case 'solution': return <SolutionDetail d={d} visible={visible} nameOf={nameOf} useCases={ctx.useCases} />;
    case 'deliverable': return <DeliverableDetail d={d} visible={visible} nameOf={nameOf} today={today} useCases={ctx.useCases} />;
  }
}

function InputsPanel({ d }: { d: StepDashboard }) {
  const { t } = useI18n();
  return (
    <Panel title={t('proj.dash.inputs')} testId="step-dash-inputs">
      <ul className="step-dash-inputs">
        {d.inputs.map((i) => (
          <li key={i.id}>
            <a href={linkOf(i.href)}>{t(inputKey(i.id))}</a>{' '}
            <Badge appearance="outline" color={i.count ? 'informative' : 'warning'} data-testid={`step-dash-input-${i.id}`}>
              {i.count ? t('dlv.screen.count', { n: i.count }) : t('proj.dash.noData')}
            </Badge>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** FR-317: the step dashboard opened from the stepper — everything the step decides on, in one place. */
export function StepDashboardScreen() {
  const { t, lang } = useI18n();
  const route = useRoute();
  const { step: activeStep } = useActiveProject();
  const setStep = useProjects((s) => s.setStep);
  const q = route.query.get('step');
  const step: ImprovementStep = isStep(q) ? q : activeStep;
  // A shared link or the back button opens a step other than the current one: make it current so the stepper agrees.
  // A simulation link that evaluates another step's task (FR-382 `simStep`) only visits the workbench here; the step being
  // worked on stays current, so its to-do band and the way back are not lost.
  const visiting = route.query.get('sim') !== null && isStep(route.query.get('simStep'));
  useEffect(() => { if (step !== activeStep && !visiting) setStep(step); }, [step, activeStep, setStep, visiting]);
  const ctx = useCheckContext();
  const audience = useSettings((s) => s.audience);
  const overview = useOverview((s) => s.value);
  const d = useMemo(() => stepDashboard(step, ctx), [step, ctx]);
  const visible = useMemo<Visible>(() => (id) => {
    const e = ctx.pack.byId.get(id);
    return !e || !isHidden(e, audience);
  }, [ctx, audience]);
  const nameOf = useMemo<NameOf>(() => (id) => {
    const e = ctx.pack.byId.get(id);
    if (!e) return id;
    return isHidden(e, audience) ? t('proj.dash.chart.hidden') : loc(e.name, lang);
  }, [ctx, audience, lang, t]);
  const n = IMPROVEMENT_STEPS.indexOf(step) + 1;
  const report = useDecisionReport(ctx.pack.pack.extensions);
  const hasStrategyDraft = !!overview.stepDrafts?.[`${audience}:${step}`] || overview.draft?.audience === audience;
  // FR-378: the decision view is the default; a deep link to a detail panel (`target`) opens the details.
  // FR-382: Step 2 (To-Be) also holds the business outcomes and the simulation that values them.
  const view: 'decision' | 'details' | 'outcomes' = step === 'tobe' && route.query.get('view') === 'outcomes'
    ? 'outcomes'
    : route.query.get('view') === 'details' || (route.query.get('view') === null && !!route.query.get('target')) ? 'details' : 'decision';
  return (
    <div className="screen proj-screen step-dash" data-testid="step-dash" data-step={step} data-view={view}>
      <PageHeader
        title={t('proj.dash.title', { n, total: IMPROVEMENT_STEPS.length, step: t(`proj.step.${step}`) })}
        subtitle={t(`dlv.${step}.purpose` as MessageKey)}
        actions={(
          <Button as="a" href={hrefFor('/deliverables', { step })} appearance="primary" icon={<DocumentText20Regular />} data-testid="step-dash-open">
            {t('dlv.band.open')}
          </Button>
        )}
      />
      <TabList selectedValue={view} onTabSelect={(_, data) => replaceQuery({ view: data.value === 'details' || data.value === 'outcomes' ? data.value : undefined })} aria-label={t('ck.views')} data-testid="step-dash-views">
        <Tab value="decision" data-testid="step-dash-view-decision">{t('ck.view.decision')}</Tab>
        {step === 'tobe' && <Tab value="outcomes" data-testid="step-dash-view-outcomes">{t('ck.view.outcomes')}</Tab>}
        <Tab value="details" data-testid="step-dash-view-details">{t('ck.view.details')}</Tab>
      </TabList>
      {step === 'solution' && <SolutionProposalPanel ctx={ctx} />}
      {view === 'outcomes' ? <OutcomesWorkspace ctx={ctx} /> : view === 'decision' ? <StepCockpit step={step} d={d} ctx={ctx} audience={audience} visible={visible} nameOf={nameOf} /> : d.detail.step === 'asis' ? (
        <>
          <StepBriefPanel d={d} ctx={ctx} audience={audience} compact />
          <AsisDetail d={d.detail} visible={visible} nameOf={nameOf} ctx={ctx} part="matrix" />
          <SimulationLink step={step} />
          <details className="step-dash-disclosure span-full" data-testid="asis-group-issues">
            <summary>{t('proj.dash.asis.group.issues')}</summary>
            <div className="step-dash-disclosure-body">
              <AsisDetail d={d.detail} visible={visible} nameOf={nameOf} ctx={ctx} part="issues" />
            </div>
          </details>
          <details className="step-dash-disclosure span-full" data-testid="asis-group-evidence">
            <summary>
              {t('proj.dash.asis.group.evidence')}
              {d.detail.mismatches.filter((m) => m.where.type !== 'issue' || visible(m.where.id)).length > 0 && (
                <Badge appearance="tint" color="warning">{t('proj.dash.asis.group.mismatches', { n: d.detail.mismatches.filter((m) => m.where.type !== 'issue' || visible(m.where.id)).length })}</Badge>
              )}
            </summary>
            <div className="step-dash-disclosure-body">
              <AsisDetail d={d.detail} visible={visible} nameOf={nameOf} ctx={ctx} part="evidence" />
            </div>
          </details>
          <details className="step-dash-disclosure span-full" data-testid="asis-group-strategy">
            <summary>
              {t('proj.dash.asis.group.strategy')}
              {hasStrategyDraft && <Badge appearance="tint" color="warning">{t('stg.draft')}</Badge>}
            </summary>
            <div className="step-dash-disclosure-body"><StrategyOverview ctx={ctx} step={step} /></div>
          </details>
          <details className="step-dash-disclosure span-full" data-testid="asis-group-diagnosis">
            <summary>{t('proj.dash.asis.group.diagnosis')}</summary>
            <div className="step-dash-disclosure-body"><IssueDiagnosisPanel ctx={ctx} /></div>
          </details>
          <details className="step-dash-disclosure span-full" data-testid="asis-group-advice">
            <summary>{t('proj.dash.asis.group.advice')}</summary>
            <div className="step-dash-disclosure-body">
              <PriorityBriefPanel step={step} ctx={ctx} candidates={false} />
              <DiscoveryAdvicePanel step={step} ctx={ctx} />
              <DecisionSupport step={step} report={report} visible={report ? visible(report.sourceId) : false} />
            </div>
          </details>
          <details className="step-dash-disclosure span-full" data-testid="asis-group-handoff">
            <summary>{t('proj.dash.asis.group.handoff')}</summary>
            <div className="step-dash-disclosure-body">
              <Summary d={d} />
              <HandoffPanel ctx={ctx} step={step} />
              <Panel title={t('proj.dash.tiles')} note="proj.dash.tilesHint" testId="step-dash-tiles" className="span-full">
                <ul className="step-dash-tiles">
                  {d.tiles.map((tile) => <Tile key={tile.id} tile={tile} results={d.results} />)}
                </ul>
              </Panel>
              <InputsPanel d={d} />
            </div>
          </details>
          <a className="span-full" href={hrefFor('/analysis')}>{t('proj.dash.asis.group.frameworks')}</a>
        </>
      ) : (
        <>
          <StrategyOverview ctx={ctx} step={step} />
          <StepBriefPanel d={d} ctx={ctx} audience={audience} />
          <Summary d={d} />
          <PriorityBriefPanel step={step} ctx={ctx} candidates={step !== 'asis'} />
          {step === 'asis' && <IssueDiagnosisPanel ctx={ctx} />}
          <SimulationLink step={step} />
          <DiscoveryAdvicePanel step={step} ctx={ctx} />
          <HandoffPanel ctx={ctx} step={step} />
          <Panel title={t('proj.dash.tiles')} note="proj.dash.tilesHint" testId="step-dash-tiles" className="span-full">
            <ul className="step-dash-tiles">
              {d.tiles.map((tile) => <Tile key={tile.id} tile={tile} results={d.results} />)}
            </ul>
          </Panel>
          <StepDetailPanels d={d.detail} visible={visible} nameOf={nameOf} today={ctx.today} ctx={ctx} />
          <DecisionSupport step={step} report={report} visible={report ? visible(report.sourceId) : false} />
          <InputsPanel d={d} />
        </>
      )}
    </div>
  );
}
