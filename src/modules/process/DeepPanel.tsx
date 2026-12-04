import { useEffect, useState, type ReactNode } from 'react';
import { Button, Field, Input, Select } from '@fluentui/react-components';
import { entitiesOf } from '../../data/pack.ts';
import { useI18n } from '../../i18n/index.ts';
import { loc } from '../../state/text.ts';
import { Panel } from '../../ui/Panel.tsx';
import { EntityEditorDialog } from '../../ui/entry/EntityEditorDialog.tsx';
import { useValueModel } from '../project/stores.ts';
import { normalizeValue, RULE_DRAFT, upsertBenefit, type BenefitLine } from '../project/valueModel.ts';
import {
  changeCandidates, dataCoverage, LEAD_RANGE_RUNS, LEAD_RANGE_SEED, leadTimeRange, processKey, valueBasis, valueClassSplit, valueLines,
  type ChangeCandidate, type ClassKey, type Coverage, type LeadRange, type ValueBasis, type ValueClassSplit,
} from './deep.ts';
import { duration, hoursMonth } from './format.ts';
import { metricStatus, metricsIn, type ProcessView, type ProcState, type PStep } from './model.ts';

const CLASS_ORDER: ClassKey[] = ['value', 'necessary', 'waste', 'unclassified'];
const FIELD_LABEL = { touchMinutes: 'bp.ed.touch', waitHours: 'bp.ed.wait', volumePerMonth: 'bp.ed.volume', firstPassPct: 'bp.ed.firstPass', people: 'bp.ed.people' } as const;

function Section({ title, hint, action, testId, children }: { title: string; hint: string; action: ReactNode; testId: string; children?: ReactNode }) {
  return (
    <section className="bp-deep-section" data-testid={testId}>
      <h3>{title}</h3>
      <p className="muted">{hint}</p>
      <div>{action}</div>
      {children}
    </section>
  );
}

/**
 * Deeper analyses (stage 2 of the value stream study). Each one is computed only when its button is pressed, from the
 * process as it is at that moment; nothing runs on load, and nothing is saved except by the explicit "add" actions.
 */
export function DeepPanel({ view, onSelect }: { view: ProcessView; onSelect: (id: string) => void }) {
  const i18n = useI18n();
  const { t, lang, fmt } = i18n;
  const key = processKey(view);
  const [coverage, setCoverage] = useState<Coverage[] | null>(null);
  const [range, setRange] = useState<LeadRange[] | null>(null);
  const [split, setSplit] = useState<ValueClassSplit[] | null>(null);
  const [candidates, setCandidates] = useState<ChangeCandidate[] | null>(null);
  const [candidate, setCandidate] = useState<string | null>(null);
  // The process changed (an edit, another project): results computed from the old one are cleared, never shown as current.
  useEffect(() => { setCoverage(null); setRange(null); setSplit(null); setCandidates(null); }, [key]);
  const stateName = (s: ProcState) => t(`bp.state.${s}`);
  const stepName = (id: string) => loc(view.byId.get(id)!.name, lang);
  const pct = (v: number | null) => (v === null ? t('bp.unknown') : fmt.percent(v));

  return (
    <Panel title={t('bp.deep.title')} rationale="bp.rationale.deep" testId="bp-deep" expandable>
      <p className="muted">{t('bp.deep.hint')}</p>
      <p className="muted" aria-live="polite">{t('bp.deep.fresh')}</p>

      <Section testId="bp-cov" title={t('bp.cov.title')} hint={t('bp.cov.hint')}
        action={<Button onClick={() => setCoverage((['asIs', 'toBe'] as const).map((s) => dataCoverage(view, s)))} data-testid="bp-cov-run">{t('bp.deep.run')}</Button>}>
        {coverage && (
          <>
            {coverage.map((c) => (
              <div key={c.state} data-testid={`bp-cov-${c.state}`}>
                <p>{t('bp.cov.summary', { state: stateName(c.state), steps: c.steps, outside: c.outsideSteps, core: c.core, complete: c.complete })}</p>
                <div className="table-scroll" role="region" aria-label={`${t('bp.cov.title')} ${stateName(c.state)}`} tabIndex={0}>
                  <table className="data-table">
                    <thead><tr>
                      <th scope="col">{t('bp.cov.col.field')}</th><th scope="col" className="num">{t('bp.cov.col.stated')}</th><th scope="col" className="num">{t('bp.cov.col.estimate')}</th>
                      <th scope="col" className="num">{t('bp.cov.col.unlabelled')}</th><th scope="col" className="num">{t('bp.cov.col.missing')}</th>
                    </tr></thead>
                    <tbody>
                      {c.fields.map((f) => (
                        <tr key={f.field}><th scope="row">{t(FIELD_LABEL[f.field])}</th><td className="num">{f.stated}</td><td className="num">{f.estimate}</td><td className="num">{f.unlabelled}</td><td className="num">{f.missing}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
            <p className="muted">{t('bp.cov.note')}</p>
          </>
        )}
      </Section>

      <Section testId="bp-range" title={t('bp.range.title')} hint={t('bp.range.hint')}
        action={<Button onClick={() => setRange((['asIs', 'toBe'] as const).map((s) => leadTimeRange(view, s)))} data-testid="bp-range-run">{t('bp.deep.run')}</Button>}>
        {range && (
          <>
            {range.every((r) => r.rangedSteps === 0) && <p role="status" data-testid="bp-range-none">{t('bp.range.none')}</p>}
            <div className="table-scroll" role="region" aria-label={t('bp.range.title')} tabIndex={0}>
              <table className="data-table" data-testid="bp-range-table">
                <thead><tr>
                  <th scope="col">{t('bp.card.state')}</th><th scope="col">{t('bp.range.col.scope')}</th><th scope="col" className="num">{t('bp.range.col.p10')}</th>
                  <th scope="col" className="num">{t('bp.range.col.p50')}</th><th scope="col" className="num">{t('bp.range.col.p90')}</th><th scope="col" className="num">{t('bp.range.col.point')}</th>
                </tr></thead>
                <tbody>
                  {range.flatMap((r) => (['own', 'total'] as const).map((k) => (
                    <tr key={`${r.state}-${k}`} data-testid={`bp-range-${r.state}-${k}`}>
                      <th scope="row">{stateName(r.state)}</th><td>{t(`bp.range.scope.${k}`)}</td>
                      <td className="num">{duration(r[k].low, t, fmt)}</td><td className="num">{duration(r[k].mid, t, fmt)}</td>
                      <td className="num">{duration(r[k].high, t, fmt)}</td><td className="num">{duration(r[k].point, t, fmt)}</td>
                    </tr>
                  )))}
                </tbody>
              </table>
            </div>
            <p className="muted">{t('bp.range.note', { runs: LEAD_RANGE_RUNS, seed: LEAD_RANGE_SEED, steps: range.map((r) => `${stateName(r.state)} ${r.rangedSteps}`).join(' / ') })}</p>
          </>
        )}
      </Section>

      <Section testId="bp-vc" title={t('bp.vc.title')} hint={t('bp.vc.hint')}
        action={<Button onClick={() => setSplit((['asIs', 'toBe'] as const).map((s) => valueClassSplit(view, s)))} data-testid="bp-vc-run">{t('bp.deep.run')}</Button>}>
        {split && (
          <>
            {split.every((x) => x.classifiedShare === null || x.classifiedShare === 0) && <p role="status" data-testid="bp-vc-none">{t('bp.vc.none')}</p>}
            <div className="table-scroll" role="region" aria-label={t('bp.vc.title')} tabIndex={0}>
              <table className="data-table" data-testid="bp-vc-table">
                <thead><tr>
                  <th scope="col">{t('bp.card.state')}</th>
                  {CLASS_ORDER.map((k) => <th key={k} scope="col" className="num">{t(k === 'unclassified' ? 'bp.valueClass.none' : `bp.valueClass.${k}`)}</th>)}
                  <th scope="col" className="num">{t('bp.vc.col.wait')}</th><th scope="col" className="num">{t('bp.vc.col.ratio')}</th>
                </tr></thead>
                <tbody>
                  {split.map((x) => (
                    <tr key={x.state} data-testid={`bp-vc-${x.state}`}>
                      <th scope="row">{stateName(x.state)}</th>
                      {CLASS_ORDER.map((k) => <td key={k} className="num">{duration(x.touch[k], t, fmt)}</td>)}
                      <td className="num">{duration(x.ownWait, t, fmt)}</td><td className="num">{pct(x.valueAddedRatio)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted">{t('bp.vc.note')}</p>
          </>
        )}
      </Section>

      <ValueSection view={view} />

      <Section testId="bp-chg" title={t('bp.chg.title')} hint={t('bp.chg.hint')}
        action={<Button onClick={() => setCandidates(changeCandidates(view))} data-testid="bp-chg-run">{t('bp.deep.run')}</Button>}>
        {candidates && (candidates.length === 0 ? <p className="muted" data-testid="bp-chg-empty">{t('bp.chg.none')}</p> : (
          <div className="table-scroll" role="region" aria-label={t('bp.chg.title')} tabIndex={0}>
            <table className="data-table" data-testid="bp-chg-table">
              <thead><tr>
                <th scope="col">{t('bp.col.step')}</th><th scope="col">{t('bp.col.change')}</th><th scope="col" className="num">{t('bp.chg.col.lead')}</th>
                <th scope="col" className="num">{t('bp.chg.col.effort')}</th><th scope="col">{t('bp.chg.col.add')}</th>
              </tr></thead>
              <tbody>
                {candidates.map((c) => (
                  <tr key={c.stepId}>
                    <th scope="row"><Button size="small" appearance="transparent" onClick={() => onSelect(c.stepId)}>{stepName(c.stepId)}</Button></th>
                    <td>{t(`bp.change.${c.change}`)}{c.hypothesis ? ` (${t('bp.basis.hypothesis')})` : ''}</td>
                    <td className="num">{duration(c.leadSaved, t, fmt)}</td>
                    <td className="num">{hoursMonth(c.effortSaved, t, fmt)}</td>
                    <td><Button size="small" onClick={() => setCandidate(c.stepId)} data-testid={`bp-chg-add-${c.stepId}`}>{t('bp.chg.add')}</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </Section>
      <p className="muted">{t('bp.deep.stateNote')}</p>
      <EntityEditorDialog
        kind={candidate ? 'initiative' : null}
        onClose={() => setCandidate(null)}
        seed={candidate ? { name: t('bp.chg.seedName', { change: t(`bp.change.${view.byId.get(candidate)!.change}`), step: stepName(candidate) }) } : undefined}
        evidence={candidate ? [{ text: changeFacts(view.byId.get(candidate)!, candidates ?? [], i18n), source: t('bp.wait.source', { title: view.title ? loc(view.title, lang) : t('bp.wait.sourceDefault') }) }] : undefined}
      />
    </Panel>
  );
}

type I18n = ReturnType<typeof useI18n>;

function changeFacts(step: PStep, list: ChangeCandidate[], { t, lang, fmt }: I18n): string {
  const c = list.find((x) => x.stepId === step.id);
  const status = metricStatus(metricsIn(step, 'asIs')).map((s) => t(`bp.status.${s}`)).join(' / ');
  return t('bp.chg.fact', {
    step: loc(step.name, lang), change: t(`bp.change.${step.change}`), lead: duration(c?.leadSaved ?? null, t, fmt), effort: hoursMonth(c?.effortSaved ?? null, t, fmt),
    basis: step.toBeHypothesis ? t('bp.basis.hypothesis') : t('bp.status.stated'), status,
    note: step.note ? loc(step.note, lang) : t('bp.card.none'),
  });
}

/* ---------- From time to value ---------- */

function ValueSection({ view }: { view: ProcessView }) {
  const { t, lang, fmt } = useI18n();
  const key = processKey(view);
  const set = useValueModel((s) => s.set);
  const solutions = entitiesOf('solution');
  const [solutionId, setSolutionId] = useState('');
  const [owner, setOwner] = useState('');
  const [conv, setConv] = useState({ low: String(RULE_DRAFT.conversion.low * 100), mode: String(RULE_DRAFT.conversion.mode * 100), high: String(RULE_DRAFT.conversion.high * 100) });
  const [perItem, setPerItem] = useState('');
  const [basis, setBasis] = useState<ValueBasis | null>(null);
  const [added, setAdded] = useState<string[] | null>(null);
  useEffect(() => { setBasis(null); setAdded(null); }, [key]);

  const share = { low: Number(conv.low) / 100, mode: Number(conv.mode) / 100, high: Number(conv.high) / 100 };
  const shareOk = [share.low, share.mode, share.high].every((x) => Number.isFinite(x)) && 0 <= share.low && share.low <= share.mode && share.mode <= share.high && share.high <= 1;
  const valuePerItem = perItem.trim() === '' || !(Number(perItem) > 0) ? null : Number(perItem);
  const input = { conversion: share, valuePerItem };
  const lines: BenefitLine[] = basis && shareOk && solutionId && owner.trim() ? valueLines(basis, input, { solutionId, owner: owner.trim() }) : [];

  const add = () => {
    set((prev) => lines.reduce((d, line) => upsertBenefit(d, line), normalizeValue(prev)));
    setAdded(lines.map((l) => (typeof l.label === 'string' ? l.label : l.label[lang])));
  };

  return (
    <Section testId="bp-val" title={t('bp.val.title')} hint={t('bp.val.hint')}
      action={<Button onClick={() => { setBasis(valueBasis(view, { valuePerItem })); setAdded(null); }} data-testid="bp-val-run">{t('bp.deep.run')}</Button>}>
      <div className="bp-ed-grid">
        <Field label={t('bp.val.perItem')} hint={t('bp.val.perItemHint')}><Input type="number" min={0} value={perItem} onChange={(_, d) => setPerItem(d.value)} data-testid="bp-val-per-item" /></Field>
      </div>
      {basis && (
        <>
          <ul data-testid="bp-val-basis">
            <li>{t('bp.val.effort', { before: hoursMonth(basis.effortAsIs, t, fmt), after: hoursMonth(basis.effortToBe, t, fmt), saved: hoursMonth(basis.effortSaved, t, fmt), unknown: basis.effortUnknown })}</li>
            <li>{basis.annualCostJpy === null ? t('bp.val.noCost') : t('bp.val.cost', { yen: fmt.yen(basis.annualCostJpy), rate: fmt.yen(basis.rate!) })}</li>
            <li>{basis.wipReduction === null ? t('bp.val.noWip') : t('bp.val.wip', { before: fmt.number(basis.wipAsIs!), after: fmt.number(basis.wipToBe!), unknown: basis.wipUnknown })}</li>
            <li>{basis.capitalJpy === null ? t('bp.val.noCapital') : t('bp.val.capital', { yen: fmt.yen(basis.capitalJpy) })}</li>
            <li>{t('bp.val.estimates', { n: basis.estimates })}</li>
          </ul>
          <p className="muted">{t('bp.val.cash')}</p>
          <div className="bp-ed-grid">
            <Field label={t('bp.val.solution')} required>
              <Select value={solutionId} onChange={(_, d) => { setSolutionId(d.value); setAdded(null); }} data-testid="bp-val-solution">
                <option value="">{t('bp.val.choose')}</option>
                {solutions.map((s) => <option key={s.id} value={s.id}>{loc(s.name, lang)}</option>)}
              </Select>
            </Field>
            <Field label={t('bp.val.owner')} required><Input value={owner} onChange={(_, d) => setOwner(d.value)} data-testid="bp-val-owner" /></Field>
          </div>
          <div className="bp-ed-grid">
            {(['low', 'mode', 'high'] as const).map((k) => (
              <Field key={k} label={t(`bp.val.conv.${k}`)} validationState={shareOk ? 'none' : 'error'} validationMessage={shareOk ? undefined : t('bp.val.convInvalid')}>
                <Input type="number" min={0} max={100} value={conv[k]} onChange={(_, d) => setConv({ ...conv, [k]: d.value })} data-testid={`bp-val-conv-${k}`} />
              </Field>
            ))}
          </div>
          <Button appearance="primary" disabled={lines.length === 0} onClick={add} data-testid="bp-val-add">{t('bp.val.add', { n: lines.length })}</Button>
          {lines.length === 0 && <p className="muted" data-testid="bp-val-nothing">{t('bp.val.nothing')}</p>}
          {added && <p role="status" data-testid="bp-val-added">{t('bp.val.added', { list: added.join(' / ') })}</p>}
        </>
      )}
    </Section>
  );
}
