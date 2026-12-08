import { Badge } from '@fluentui/react-components';
import { ADKAR, type BusinessAnalysisExtension, type ProcessMining } from '../../data/extensionSchemas.ts';
import { useI18n, type MessageKey } from '../../i18n/index.ts';
import { ScrollRegion } from '../project/common.tsx';
import type { ProcessView } from '../process/model.ts';
import { ADKAR_ACTION, BARRIER_THRESHOLD, HEAT_ACTION_LABEL, heatGroups, type AdkarView, type HeatRow, type JourneyStageView } from './insights.ts';
import { readiness, reconcileMining } from './mining.ts';

type Ba = BusinessAnalysisExtension;
type Risk = NonNullable<Ba['risks']>[number];
export type NameOf = (id: string) => string;

/** Heat 0–1 → a background that keeps 4.5:1 for dark text (light tints only). */
export const heatColor = (h: number | null) => (h === null ? 'var(--colorNeutralBackground3)' : `hsl(${Math.round(120 - 120 * Math.min(1, h * 1.6))} 70% ${Math.round(88 - 10 * Math.min(1, h))}%)`);

/** FR-402: the capability map as level-1 groups, each capability tinted by importance × maturity gap. */
export function HeatmapGrid({ rows }: { rows: HeatRow[] }) {
  const { t, lang } = useI18n();
  const groups = heatGroups(rows);
  return (
    <div className="ba-heat" data-testid="ba-heatmap" role="list" aria-label={t('ba.cap.heatmap')}>
      {groups.map(({ group, members }) => (
        <section key={group.id} className="ba-heat-col" role="listitem" aria-label={group.name}>
          <h4>{group.name}</h4>
          {members.map((m) => (
            <div key={m.id} className="ba-heat-cell" style={{ background: heatColor(m.heat) }} data-testid={`ba-heat-${m.id}`} data-priority={m.priority ?? ''}>
              <strong>{m.name}</strong>
              <span>{t('ba.cap.cell', { maturity: m.maturity ?? '—', target: m.target ?? '—', importance: m.importance ?? '—', priority: m.priority ?? '—' })}</span>
              <span>{HEAT_ACTION_LABEL[m.action][lang]}</span>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

/** FR-402: likelihood × impact, with the risks in each cell; risks without a rating are listed apart. */
export function RiskMatrix({ risks }: { risks: Risk[] }) {
  const { t } = useI18n();
  const levels = [5, 4, 3, 2, 1];
  const rated = risks.filter((r) => r.likelihood && r.impact);
  return (
    <ScrollRegion label={t('ba.risk.matrix')}>
      <table className="ba-matrix" data-testid="ba-risk-matrix">
        <caption>{t('ba.risk.matrixCaption', { unrated: risks.length - rated.length })}</caption>
        <thead><tr><th scope="col">{t('ba.risk.likelihoodImpact')}</th>{[1, 2, 3, 4, 5].map((i) => <th key={i} scope="col">{i}</th>)}</tr></thead>
        <tbody>
          {levels.map((l) => (
            <tr key={l}>
              <th scope="row">{l}</th>
              {[1, 2, 3, 4, 5].map((i) => {
                const here = rated.filter((r) => r.likelihood === l && r.impact === i);
                return <td key={i} style={{ background: heatColor((l * i) / 25) }}>{here.map((r) => r.id).join(', ')}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

/** FR-402: the feeling along the journey (−2 … +2) as a line, moments of truth marked. */
export function JourneyCurve({ stages, label }: { stages: JourneyStageView[]; label: string }) {
  const { t } = useI18n();
  const w = Math.max(320, stages.length * 140);
  const h = 150;
  const x = (i: number) => 60 + (i * (w - 100)) / Math.max(1, stages.length - 1);
  const y = (e: number) => 20 + ((2 - e) * (h - 50)) / 4;
  const pts = stages.map((s, i) => (s.emotion === null ? null : [x(i), y(s.emotion)] as const));
  const path = pts.filter((p) => p).map((p, i) => `${i ? 'L' : 'M'}${p![0]},${p![1]}`).join(' ');
  return (
    <figure className="ba-curve">
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" role="img" aria-label={t('ba.jr.curveLabel', { name: label, values: stages.map((s) => `${s.name} ${s.emotion ?? '—'}`).join(', ') })} data-testid="ba-journey-curve">
        {[-2, 0, 2].map((e) => <line key={e} x1={40} x2={w - 20} y1={y(e)} y2={y(e)} stroke="currentColor" strokeOpacity={e === 0 ? 0.5 : 0.15} />)}
        <path d={path} fill="none" stroke="var(--colorBrandForeground1)" strokeWidth={3} />
        {stages.map((s, i) => (
          <g key={s.stageId}>
            {s.emotion !== null && <circle cx={x(i)} cy={y(s.emotion)} r={s.momentOfTruth ? 9 : 6} fill={s.emotion < 0 ? 'var(--colorPaletteRedForeground1)' : 'var(--colorBrandForeground1)'} stroke="var(--colorNeutralBackground1)" strokeWidth={2} />}
            <text x={x(i)} y={h - 8} textAnchor="middle" fontSize={12} fill="currentColor">{s.momentOfTruth ? `★ ${s.name}` : s.name}</text>
          </g>
        ))}
      </svg>
    </figure>
  );
}

/** FR-402: Prosci ADKAR per group: scores at or below 3 are marked, the first of them is the barrier point. */
export function AdkarTable({ views }: { views: AdkarView[] }) {
  const { t, lang } = useI18n();
  return (
    <ScrollRegion label={t('ba.chg.table')}>
      <table className="proj-table ba-adkar" data-testid="ba-adkar">
        <thead>
          <tr>
            <th scope="col">{t('ba.f.group')}</th><th scope="col">{t('ba.f.size')}</th><th scope="col">{t('ba.f.changeImpact')}</th><th scope="col">{t('ba.f.respondents')}</th>
            {ADKAR.map((k) => <th key={k} scope="col">{t(`ba.f.${k}` as MessageKey)}</th>)}
            <th scope="col">{t('ba.chg.barrier')}</th><th scope="col">{t('ba.chg.action')}</th>
          </tr>
        </thead>
        <tbody>
          {views.map((v) => (
            <tr key={v.id} data-testid={`ba-adkar-${v.id}`}>
              <th scope="row">{v.group}</th>
              <td>{v.size ?? '—'}</td><td>{v.impact ?? '—'}</td><td>{v.respondents ?? '—'}</td>
              {ADKAR.map((k) => {
                const s = v.scores[k];
                return <td key={k} className={s !== undefined && s <= BARRIER_THRESHOLD ? 'ba-low' : undefined}>{v.suppressed ? t('ba.chg.hidden') : s ?? '—'}</td>;
              })}
              <td data-testid={`ba-barrier-${v.id}`}>{v.suppressed ? t('ba.chg.suppressed') : v.barrier === 'unknown' ? t('ba.chg.unknown') : v.barrier === null ? t('ba.chg.none') : t(`ba.f.${v.barrier}` as MessageKey)}</td>
              <td>{v.barrier && v.barrier !== 'unknown' && !v.suppressed ? ADKAR_ACTION[v.barrier][lang] : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

export function JourneyTable({ stages, nameOf }: { stages: JourneyStageView[]; nameOf: NameOf }) {
  const { t } = useI18n();
  const row = (label: string, cell: (s: JourneyStageView) => string) => (
    <tr><th scope="row">{label}</th>{stages.map((s) => <td key={s.stageId}>{cell(s) || '—'}</td>)}</tr>
  );
  const list = (ids: string[]) => ids.map(nameOf).join(', ');
  return (
    <ScrollRegion label={t('ba.jr.blueprint')}>
      <table className="proj-table ba-blueprint" data-testid="ba-blueprint">
        <thead><tr><th scope="col">{t('ba.jr.layer')}</th>{stages.map((s) => <th key={s.stageId} scope="col">{s.momentOfTruth ? `★ ${s.name}` : s.name}</th>)}</tr></thead>
        <tbody>
          {row(t('ba.f.customerAction'), (s) => s.action)}
          {row(t('ba.f.touchpoints'), (s) => [s.touchpoints.join(', '), s.channel].filter(Boolean).join(' / '))}
          {row(t('ba.f.emotion'), (s) => (s.emotion === null ? '' : String(s.emotion)))}
          {row(t('ba.f.painPoints'), (s) => s.pains.join(' / '))}
          {row(t('ba.jr.voc'), (s) => (s.vocCount ? t('ba.jr.vocCell', { n: s.vocCount, sev: s.vocMaxSeverity ?? '—' }) : ''))}
          <tr className="ba-visibility"><th scope="row" colSpan={stages.length + 1}>{t('ba.jr.lineOfVisibility')}</th></tr>
          {row(t('ba.f.backstage'), (s) => list(s.backstageIds))}
          {row(t('ba.f.issueIds'), (s) => list(s.issueIds))}
          {row(t('ba.f.kpiIds'), (s) => list(s.kpiIds))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

const hours = (n: number | undefined, unit: string) => (n === undefined ? '—' : `${Math.round(n * 10) / 10} ${unit}`);

/** FR-402: the process mining result: readiness, key figures, variants, waits, deviations and the reconciliation. */
export function MiningView({ m, model, nameOf }: { m: ProcessMining; model: ProcessView | null; nameOf: NameOf }) {
  const { t, lang, fmt } = useI18n();
  const r = readiness(m);
  const h = t('ba.min.hours');
  const top = m.variants.slice(0, 10);
  const recon = model ? reconcileMining(m, model, lang) : [];
  return (
    <div className="ba-mining" data-testid="ba-mining-result">
      <p className="muted">{t('ba.min.source', { file: m.fileName ?? m.system ?? '—', period: `${m.periodStart ?? '—'} – ${m.periodEnd ?? '—'}`, origin: t(m.origin === 'report' ? 'ba.min.origin.report' : 'ba.min.origin.eventLog') })}</p>
      <h4>{t('ba.min.readiness')}</h4>
      <p data-testid="ba-mining-readiness">
        <Badge appearance="tint" color={r.ok ? 'success' : 'warning'}>{r.ok ? t('ba.min.ready') : t('ba.min.notReady')}</Badge>{' '}
        {r.problems.map((p) => t(`ba.min.problem.${p.key}` as MessageKey, { n: p.n })).join(' / ')}
      </p>
      <dl className="ba-stats">
        <div><dt>{t('ba.min.cases')}</dt><dd>{fmt.integer(m.cases)}</dd></div>
        <div><dt>{t('ba.min.events')}</dt><dd>{fmt.integer(m.events)}</dd></div>
        <div><dt>{t('ba.min.throughput')}</dt><dd>{hours(m.throughputMedianHours, h)} / {hours(m.throughputP90Hours, h)}</dd></div>
        <div><dt>{t('ba.min.conformance')}</dt><dd data-testid="ba-mining-conformance">{m.conformancePct === undefined ? '—' : `${m.conformancePct}%`}</dd></div>
        <div><dt>{t('ba.min.rework')}</dt><dd>{m.reworkPct === undefined ? '—' : `${m.reworkPct}%`}</dd></div>
        <div><dt>{t('ba.min.variants')}</dt><dd>{fmt.integer(m.variants.length)}</dd></div>
      </dl>
      <h4>{t('ba.min.variantTitle')}</h4>
      <ScrollRegion label={t('ba.min.variantTitle')}>
        <table className="proj-table" data-testid="ba-mining-variants">
          <thead><tr><th scope="col">#</th><th scope="col">{t('ba.min.path')}</th><th scope="col">{t('ba.min.cases')}</th><th scope="col">{t('ba.min.share')}</th><th scope="col">{t('ba.min.median')}</th></tr></thead>
          <tbody>{top.map((v, i) => (
            <tr key={i}><td>{i + 1}</td><td>{v.activities.join(' → ')}</td><td>{v.cases}</td><td>{m.cases ? `${Math.round((v.cases / m.cases) * 1000) / 10}%` : '—'}</td><td>{hours(v.medianHours, h)}</td></tr>
          ))}</tbody>
        </table>
      </ScrollRegion>
      {(m.transitions ?? []).length > 0 && (
        <>
          <h4>{t('ba.min.waitTitle')}</h4>
          <ScrollRegion label={t('ba.min.waitTitle')}>
            <table className="proj-table" data-testid="ba-mining-waits">
              <thead><tr><th scope="col">{t('ba.min.from')}</th><th scope="col">{t('ba.min.to')}</th><th scope="col">{t('ba.min.count')}</th><th scope="col">{t('ba.min.median')}</th><th scope="col">{'P90'}</th></tr></thead>
              <tbody>{[...(m.transitions ?? [])].sort((a, b) => (b.medianHours ?? 0) - (a.medianHours ?? 0)).slice(0, 10).map((x, i) => (
                <tr key={i}><td>{x.from}</td><td>{x.to}</td><td>{x.count}</td><td>{hours(x.medianHours, h)}</td><td>{hours(x.p90Hours, h)}</td></tr>
              ))}</tbody>
            </table>
          </ScrollRegion>
        </>
      )}
      {(m.deviations ?? []).length > 0 && (
        <>
          <h4>{t('ba.min.deviationTitle')}</h4>
          <ul data-testid="ba-mining-deviations">{(m.deviations ?? []).map((d, i) => <li key={i}>{t('ba.min.deviation', { from: nameOf(d.from), to: nameOf(d.to), n: d.cases })}</li>)}</ul>
        </>
      )}
      {(m.reworkActivities ?? []).length > 0 && <p>{t('ba.min.reworkList', { list: (m.reworkActivities ?? []).map((x) => `${x.name} (${x.cases})`).join(', ') })}</p>}
      {recon.length > 0 && (
        <>
          <h4>{t('ba.min.reconTitle')}</h4>
          <ScrollRegion label={t('ba.min.reconTitle')}>
            <table className="proj-table" data-testid="ba-mining-recon">
              <thead><tr><th scope="col">{t('ba.min.step')}</th><th scope="col">{t('ba.min.metric')}</th><th scope="col">{t('ba.min.interview')}</th><th scope="col">{t('ba.min.log')}</th><th scope="col">{t('ba.min.gap')}</th></tr></thead>
              <tbody>{recon.map((x, i) => (
                <tr key={i}>
                  <td>{x.name}</td><td>{t(x.metric === 'volume' ? 'ba.min.metric.volume' : 'ba.min.metric.wait')}</td>
                  <td>{x.interview === null ? '—' : fmt.number(x.interview)}</td><td>{fmt.number(Math.round(x.log * 10) / 10)}</td>
                  <td>{x.gap === null ? '—' : `${x.ok ? '✓' : '✕'} ${fmt.percent(x.gap)}`}</td>
                </tr>
              ))}</tbody>
            </table>
          </ScrollRegion>
        </>
      )}
    </div>
  );
}
