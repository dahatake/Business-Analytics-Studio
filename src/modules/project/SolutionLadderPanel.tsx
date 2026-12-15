import { Badge, Button } from '@fluentui/react-components';
import { Sparkle20Regular } from '@fluentui/react-icons';
import { useI18n } from '../../i18n/index.ts';
import { useSettings } from '../../state/settings.ts';
import { EntityRef } from '../../ui/EntityRef.tsx';
import { Panel } from '../../ui/Panel.tsx';
import { ScrollRegion } from './common.tsx';
import { FEASIBLE, RUNGS, rungKey, type Rung } from './solutionLadder.ts';
import type { LadderCandidateRow, LadderRow } from './stepDashboard.ts';
import { useProjTransient } from './stores.ts';
import './solutionLadder.css';

type Visible = (id: string) => boolean;
type Column = Rung | 'unclassified';

function Candidate({ c, recommended }: { c: LadderCandidateRow; recommended: boolean }) {
  const { t } = useI18n();
  return (
    <li className="ladder-cand" data-testid={`ladder-cand-${c.id}`} data-recommended={recommended || undefined}>
      <EntityRef id={c.id} />
      <span className="ladder-badges">
        <Badge size="small" appearance="outline" color={c.feasibility === undefined ? 'subtle' : c.feasibility >= FEASIBLE ? 'success' : 'warning'}>
          {c.feasibility === undefined ? t('sol.ladder.panel.feasibilityUnknown') : t('sol.ladder.panel.feasibility', { n: c.feasibility })}
        </Badge>
        {recommended && <Badge size="small" appearance="filled" color="brand" data-testid="ladder-recommended">{t('sol.ladder.panel.recommended')}</Badge>}
      </span>
    </li>
  );
}

/**
 * FR-398: the solution step's selection order as a matrix: each pursued issue (rank order) from its causes through the
 * seven rungs, so "eliminate the work" is read first and a later rung is visibly a fallback. Every candidate shows its
 * feasibility; ★ marks the earliest rung that is feasible enough.
 */
export function SolutionLadderPanel({ rows, visible, maxItems }: { rows: LadderRow[]; visible: Visible; maxItems?: number | undefined }) {
  const { t, fmt } = useI18n();
  const audience = useSettings((s) => s.audience);
  const openBatchDraft = useProjTransient((s) => s.openBatchDraft);
  const shown = rows.filter((r) => visible(r.issueId));
  const display = maxItems === undefined ? shown : shown.slice(0, maxItems);
  const withUnclassified = shown.some((r) => r.candidates.some((c) => !c.rung && visible(c.id)));
  const cols: Column[] = withUnclassified ? [...RUNGS, 'unclassified'] : [...RUNGS];
  const eliminate = shown.flatMap((r) => r.candidates.filter((c) => c.rung === 'eliminate' && visible(c.id)));
  const summary = t('sol.ladder.panel.summary', {
    n: fmt.integer(eliminate.length),
    k: fmt.integer(shown.filter((r) => r.candidates.some((c) => c.rung === 'eliminate' && visible(c.id))).length),
    m: fmt.integer(shown.length),
    walked: fmt.integer(shown.filter((r) => r.walked).length),
  });
  const open = shown.some((r) => !r.walked);
  return (
    <Panel
      title={t('sol.ladder.panel.title')} rationale="sol.ladder.panel.why" testId="ck-ladder" id="sol-ladder-panel" className="span-full"
      actions={audience === 'internal' && open && maxItems === undefined
        ? <Button size="small" appearance="primary" icon={<Sparkle20Regular />} onClick={openBatchDraft} data-testid="ladder-draft">{t('sol.ladder.panel.action')}</Button>
        : undefined}
    >
      <p className="ck-lead">{t('sol.ladder.panel.lead', { min: FEASIBLE })}</p>
      {shown.length === 0 ? <p className="muted" data-testid="ladder-empty">{t('sol.ladder.panel.empty')}</p> : (
        <>
          <p className="ladder-summary" data-testid="ladder-summary">{summary}</p>
          {display.length < shown.length && <p className="muted">{t('ck.work.limited', { shown: display.length, total: shown.length })}</p>}
          <ScrollRegion label={t('sol.ladder.panel.title')}>
            <table className="data-table compact ladder-table">
              <thead><tr>
                <th scope="col">{t('sol.ladder.panel.issue')}</th>
                <th scope="col" className="ladder-cause-col">{t('sol.ladder.panel.cause')}</th>
                {cols.map((col) => (
                  <th key={col} scope="col" className={col === 'eliminate' ? 'ladder-eliminate' : undefined}>
                    {col === 'unclassified' ? t('sol.ladder.panel.unclassified') : t(rungKey(col))}
                  </th>
                ))}
              </tr></thead>
              <tbody>
                {display.map((r) => {
                  const mine = r.candidates.filter((c) => visible(c.id));
                  return (
                    <tr key={r.issueId} data-testid={`ladder-row-${r.issueId}`} data-walked={r.walked}>
                      <th scope="row"><EntityRef id={r.issueId} /></th>
                      <td className="ladder-cause-col">
                        {r.causeIds.filter(visible).length ? (
                          <ul className="ladder-list">{r.causeIds.filter(visible).map((id) => <li key={id}><EntityRef id={id} /></li>)}</ul>
                        ) : '—'}
                      </td>
                      {cols.map((col) => {
                        const here = mine.filter((c) => (col === 'unclassified' ? !c.rung : c.rung === col));
                        return (
                          <td key={col} className={col === 'eliminate' ? 'ladder-eliminate' : undefined} data-testid={`ladder-cell-${r.issueId}-${col}`}>
                            {here.length ? (
                              <ul className="ladder-list">{here.map((c) => <Candidate key={c.id} c={c} recommended={c.id === r.recommendedId} />)}</ul>
                            ) : col === 'eliminate'
                              ? (r.eliminateConsidered
                                ? <Badge size="small" appearance="tint" color="informative" data-testid="ladder-no-eliminate-stated">{t('sol.ladder.panel.noEliminateStated')}</Badge>
                                : <Badge size="small" appearance="tint" color="warning" data-testid="ladder-no-eliminate">{t('sol.ladder.panel.noEliminate')}</Badge>)
                              : <span className="muted">—</span>}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollRegion>
        </>
      )}
    </Panel>
  );
}
