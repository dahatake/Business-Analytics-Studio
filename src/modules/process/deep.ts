import { METRIC_FIELDS, type MetricField, type ValueClass } from '../../data/extensionSchemas.ts';
import { mulberry32, triangular, type Range3 } from '../project/simulate.ts';
import { RULE_DRAFT, type BenefitLine } from '../project/valueModel.ts';
import {
  effortHours, flowEdges, leadHours, metricsIn, presentIn, topoOrder, totals, wipEstimate,
  type Metrics, type ProcessView, type ProcState, type PStep,
} from './model.ts';

/**
 * Deeper analyses of the business process (docs/value-stream-mapping-study.md, stage 2). Every function is pure and is
 * run only when the person asks for it: nothing here is computed on load, saved, or written to another store by itself.
 */

const isOwn = (v: ProcessView, s: PStep) => v.lanes.find((l) => l.id === s.laneId)?.side !== 'external';
const KEY = { touchMinutes: 'touchMin', waitHours: 'waitH', volumePerMonth: 'volume', firstPassPct: 'firstPass', people: 'people' } as const;

/** A fingerprint of everything the analyses read, so a result is cleared only when the process really changed. */
export const processKey = (v: ProcessView): string => JSON.stringify([
  v.laborRate, v.lanes.map((l) => [l.id, l.side]), v.loops.map((l) => [l.from, l.to, l.state]),
  v.steps.map((s) => [s.id, s.laneId, s.next, s.change, s.valueClass, s.toBeHypothesis, s.asIs, s.toBe]),
]);

/* ---------- R-1: how much of the company's own data is there ---------- */

export interface FieldCoverage {
  field: MetricField;
  /** Present and labelled as stated in the material / as an estimate. */
  stated: number;
  estimate: number;
  /** Present but without a stated basis: the number is there, its origin is not. */
  unlabelled: number;
  missing: number;
}
export interface Coverage {
  state: ProcState;
  /** The company's own steps in this state (outside parties' steps are not the company's data and are left out). */
  steps: number;
  outsideSteps: number;
  fields: FieldCoverage[];
  /** Steps with the effort, wait and volume per month that lead time, effort and work in process need. */
  core: number;
  /** Steps with all five numbers. */
  complete: number;
}

export function dataCoverage(v: ProcessView, state: ProcState): Coverage {
  const present = v.steps.filter((s) => presentIn(s, state));
  const own = present.filter((s) => isOwn(v, s));
  const fields: FieldCoverage[] = METRIC_FIELDS.map((field) => {
    const row: FieldCoverage = { field, stated: 0, estimate: 0, unlabelled: 0, missing: 0 };
    for (const s of own) {
      const m = metricsIn(s, state)!;
      if (m[KEY[field]] === null) { row.missing++; continue; }
      const status = m.evidence?.[field]?.status ?? (m.estimate ? 'estimate' : 'unknown');
      if (status === 'stated') row.stated++; else if (status === 'estimate') row.estimate++; else row.unlabelled++;
    }
    return row;
  });
  const has = (m: Metrics, k: keyof typeof KEY) => m[KEY[k]] !== null;
  return {
    state, steps: own.length, outsideSteps: present.length - own.length, fields,
    core: own.filter((s) => { const m = metricsIn(s, state)!; return has(m, 'touchMinutes') && has(m, 'waitHours') && has(m, 'volumePerMonth'); }).length,
    complete: own.filter((s) => { const m = metricsIn(s, state)!; return METRIC_FIELDS.every((k) => has(m, k)); }).length,
  };
}

/* ---------- 2-3: lead time as a range ---------- */

/** Fixed so that the same inputs always give the same range (reproducible, testable). */
export const LEAD_RANGE_SEED = 20170601;
export const LEAD_RANGE_RUNS = 2000;

export interface Spread { low: number; mid: number; high: number; point: number }
export interface LeadRange {
  state: ProcState;
  runs: number;
  /** Steps that give a spread around their wait; the others stay at their stated value. */
  rangedSteps: number;
  /** End to end, and without the outside parties' time. P10 / P50 / P90 and the value of the single figures. */
  total: Spread;
  own: Spread;
}

const percentile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;

/**
 * The longest path through the flow when each step's wait is drawn from a triangular distribution (shortest, stated,
 * longest) with a fixed seed. The path is chosen again in every run, so a step that is only sometimes critical counts.
 * A step without a spread keeps its stated wait; a step without any time counts as zero, as in the single figure.
 */
export function leadTimeRange(v: ProcessView, state: ProcState, runs = LEAD_RANGE_RUNS, seed = LEAD_RANGE_SEED): LeadRange {
  const present = v.steps.filter((s) => presentIn(s, state));
  const edges = flowEdges(v, state);
  const order = topoOrder(present.map((s) => s.id), edges);
  const preds = new Map<string, string[]>(present.map((s) => [s.id, []]));
  for (const [a, b] of edges) preds.get(b)?.push(a);
  const hasSucc = new Set(edges.map(([a]) => a));
  const ends = order.filter((id) => !hasSucc.has(id));
  const outside = new Set(present.filter((s) => !isOwn(v, s)).map((s) => s.id));
  const rand = mulberry32(seed);

  const longest = (draw: (m: Metrics) => number): { total: number; own: number } => {
    const hours = new Map<string, number>();
    const totalBest = new Map<string, number>();
    const ownBest = new Map<string, number>();
    for (const id of order) {
      const m = metricsIn(v.byId.get(id)!, state)!;
      const h = (m.touchMin ?? 0) / 60 + draw(m);
      hours.set(id, h);
      const before = preds.get(id) ?? [];
      totalBest.set(id, h + Math.max(0, ...before.map((p) => totalBest.get(p) ?? 0)));
      ownBest.set(id, (outside.has(id) ? 0 : h) + Math.max(0, ...before.map((p) => ownBest.get(p) ?? 0)));
    }
    return { total: Math.max(0, ...ends.map((e) => totalBest.get(e) ?? 0)), own: Math.max(0, ...ends.map((e) => ownBest.get(e) ?? 0)) };
  };

  const point = longest((m) => m.waitH ?? 0);
  const totals_: number[] = [];
  const owns: number[] = [];
  for (let i = 0; i < runs; i++) {
    const r = longest((m) => (m.waitH === null ? 0 : m.waitMin == null || m.waitMax == null ? m.waitH
      : triangular({ low: m.waitMin, mode: m.waitH, high: m.waitMax }, rand())));
    totals_.push(r.total);
    owns.push(r.own);
  }
  totals_.sort((a, b) => a - b);
  owns.sort((a, b) => a - b);
  const spread = (xs: number[], p: number): Spread => ({ low: percentile(xs, 0.1), mid: percentile(xs, 0.5), high: percentile(xs, 0.9), point: p });
  return {
    state, runs,
    rangedSteps: present.filter((s) => { const m = metricsIn(s, state)!; return m.waitMin != null && m.waitMax != null; }).length,
    total: spread(totals_, point.total), own: spread(owns, point.own),
  };
}

/* ---------- 2-2: value-added classification ---------- */

export type ClassKey = ValueClass | 'unclassified';
const CLASS_KEYS: ClassKey[] = ['value', 'necessary', 'waste', 'unclassified'];

export interface ValueClassSplit {
  state: ProcState;
  /** Hands-on hours per item along the longest path, in the company's own steps, by class. */
  touch: Record<ClassKey, number>;
  /** The company's own lead time on that path and the part of it that is waiting. */
  ownLead: number | null;
  ownWait: number | null;
  /** Value-added time ÷ own lead time. Null while no step is classified: it is never shown as 0. */
  valueAddedRatio: number | null;
  /** Share of the hands-on time that a person has classified. */
  classifiedShare: number | null;
  /** Hands-on hours per month for all items, by class. */
  effort: Record<ClassKey, number>;
}

const zero = (): Record<ClassKey, number> => ({ value: 0, necessary: 0, waste: 0, unclassified: 0 });

export function valueClassSplit(v: ProcessView, state: ProcState): ValueClassSplit {
  const t = totals(v, state);
  const touch = zero();
  for (const id of t.path) {
    const s = v.byId.get(id)!;
    if (!isOwn(v, s)) continue;
    touch[s.valueClass ?? 'unclassified'] += (metricsIn(s, state)?.touchMin ?? 0) / 60;
  }
  const effort = zero();
  for (const s of v.steps) if (presentIn(s, state) && isOwn(v, s)) effort[s.valueClass ?? 'unclassified'] += effortHours(metricsIn(s, state)) ?? 0;
  const sum = CLASS_KEYS.reduce((n, k) => n + touch[k], 0);
  const classified = sum - touch.unclassified;
  return {
    state, touch, effort,
    ownLead: t.ownLeadHours,
    ownWait: t.ownLeadHours === null ? null : t.ownLeadHours - sum,
    valueAddedRatio: classified > 0 && t.ownLeadHours ? touch.value / t.ownLeadHours : null,
    classifiedShare: sum > 0 ? classified / sum : null,
  };
}

/* ---------- 2-1: from time to value ---------- */

export interface ValueBasisInput {
  /** The share of the saved effort and work in process that really becomes cash (never 1 by assumption). */
  conversion: Range3;
  /** Money one item of work in process ties up (yen). Absent = no amount is computed for the capital effect. */
  valuePerItem: number | null;
}

export interface ValueBasis {
  rate: number | null;
  effortAsIs: number | null;
  effortToBe: number | null;
  /** Hands-on hours per month saved. Null when either side is unknown. */
  effortSaved: number | null;
  /** The company's own steps without effort in either state: the figure leaves them out. */
  effortUnknown: number;
  /** Gross yearly cost of the saved hours before any share becomes cash. */
  annualCostJpy: number | null;
  wipAsIs: number | null;
  wipToBe: number | null;
  wipReduction: number | null;
  /** Own steps whose work in process cannot be estimated in either state. */
  wipUnknown: number;
  /** Gross one-off money tied up in the work in process that is gone. */
  capitalJpy: number | null;
  /** Steps whose numbers are estimates or hypotheses. */
  estimates: number;
}

const wipSum = (v: ProcessView, state: ProcState) => {
  const own = v.steps.filter((s) => presentIn(s, state) && isOwn(v, s));
  const known = own.map((s) => wipEstimate(metricsIn(s, state))).filter((x): x is number => x !== null);
  return { sum: known.length ? known.reduce((a, b) => a + b, 0) : null, unknown: own.length - known.length };
};
const effortMissing = (v: ProcessView, state: ProcState) => v.steps.filter((s) => presentIn(s, state) && isOwn(v, s) && effortHours(metricsIn(s, state)) === null).length;

export function valueBasis(v: ProcessView, input: Pick<ValueBasisInput, 'valuePerItem'>): ValueBasis {
  const a = totals(v, 'asIs');
  const b = totals(v, 'toBe');
  const saved = a.effortHours !== null && b.effortHours !== null ? a.effortHours - b.effortHours : null;
  const wa = wipSum(v, 'asIs');
  const wb = wipSum(v, 'toBe');
  const reduction = wa.sum !== null && wb.sum !== null ? wa.sum - wb.sum : null;
  return {
    rate: v.laborRate,
    effortAsIs: a.effortHours, effortToBe: b.effortHours, effortSaved: saved, effortUnknown: Math.max(effortMissing(v, 'asIs'), effortMissing(v, 'toBe')),
    annualCostJpy: saved !== null && v.laborRate !== null ? saved * 12 * v.laborRate : null,
    wipAsIs: wa.sum, wipToBe: wb.sum, wipReduction: reduction, wipUnknown: Math.max(wa.unknown, wb.unknown),
    capitalJpy: reduction !== null && input.valuePerItem !== null ? reduction * input.valuePerItem : null,
    estimates: b.estimates,
  };
}

const L = (ja: string, en: string) => ({ ja, en });
const spreadOf = (base: number) => ({ low: base * RULE_DRAFT.benefit.low, mode: base * RULE_DRAFT.benefit.mode, high: base * RULE_DRAFT.benefit.high });
const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Lines for the value model, built only from the process's own numbers. The saved hours become money only through the
 * conversion share the person sets; the work in process becomes an amount only when the person gives the money one
 * item ties up (otherwise the line is counted, not priced). The lines are proposals: the person picks the solution and
 * adds them; ids are stable so adding again replaces the line instead of duplicating it.
 */
export function valueLines(b: ValueBasis, input: ValueBasisInput, to: { solutionId: string; owner: string; kpiId?: string }): BenefitLine[] {
  const lines: BenefitLine[] = [];
  const assumed = b.estimates > 0 || b.effortUnknown > 0;
  if (b.effortSaved !== null && b.effortSaved > 0 && b.annualCostJpy !== null && b.annualCostJpy > 0) {
    lines.push({
      id: `val-proc-${to.solutionId}-cost`, solutionId: to.solutionId,
      label: L('業務プロセスの工数の削減（人件費）', 'Process effort saved (labour cost)'),
      lever: 'cost', nature: 'financial', timing: 'annual', sign: 'benefit',
      amountJpy: spreadOf(b.annualCostJpy), conversion: input.conversion, ...(to.kpiId ? { kpiId: to.kpiId } : {}), owner: to.owner, basis: 'assumption',
      evidence: L(
        `業務プロセスの工数が月 ${round(b.effortSaved)} 時間減る（現状 ${round(b.effortAsIs!)} → あるべき姿 ${round(b.effortToBe!)}）。年額 ＝ ${round(b.effortSaved)} × 12 × 人件費 ${b.rate} 円。時間の削減は、残業・外注・採用の削減か再配置先の価値になる分だけ現金になるため、現金になる割合を掛ける。`,
        `Process effort falls by ${round(b.effortSaved)} hours a month (${round(b.effortAsIs!)} → ${round(b.effortToBe!)}). Yearly = ${round(b.effortSaved)} × 12 × labour rate ${b.rate} yen. Time saved is cash only as far as it cuts overtime, outsourcing or hiring, or is redeployed to something of value, so the conversion share applies.`),
      provenance: {
        by: 'rule', status: assumed ? 'assumed' : 'derived', formula: '(effort as-is − effort to-be) × 12 × labour rate',
        inputs: [
          { name: 'effortSavedHoursPerMonth', value: round(b.effortSaved), verified: !assumed },
          { name: 'laborRateJpyPerHour', value: b.rate!, verified: true },
        ],
        rationale: L('業務プロセスの数値から規則で求めた。幅は ±の規則（下 50%・上 120%）で、現金になる割合は人が設定した。', 'Derived by rule from the process numbers. The range follows the rule (50% / 120%); the conversion share was set by a person.'),
      },
    });
  }
  if (b.wipReduction !== null && b.wipReduction > 0) {
    const priced = b.capitalJpy !== null && b.capitalJpy > 0;
    lines.push({
      id: `val-proc-${to.solutionId}-capital`, solutionId: to.solutionId,
      label: L('仕掛りの減少（寝ている資金）', 'Work in process released (tied-up cash)'),
      lever: 'capital', nature: priced ? 'financial' : 'quantifiable', timing: 'oneOff', sign: 'benefit',
      ...(priced ? { amountJpy: spreadOf(b.capitalJpy!) } : {}), conversion: input.conversion, ...(to.kpiId ? { kpiId: to.kpiId } : {}), owner: to.owner, basis: 'assumption',
      evidence: L(
        `仕掛りが約 ${round(b.wipAsIs!)} 件から約 ${round(b.wipToBe!)} 件へ減る（Little の法則による推計。流れが安定している前提）。${priced ? `1 件あたり ${input.valuePerItem} 円として金額にした。` : '1 件あたりの金額が未入力のため、金額にはしていない（件数だけを数える）。'}`,
        `Work in process falls from about ${round(b.wipAsIs!)} to about ${round(b.wipToBe!)} items (Little's law estimate, stable flow assumed). ${priced ? `Priced at ${input.valuePerItem} yen per item.` : 'No amount is given because the money one item ties up was not entered; the line only counts items.'}`),
      provenance: {
        by: 'rule', status: 'assumed', formula: 'Σ(volume per month ÷ 730 × hours per item) as-is − to-be',
        inputs: [{ name: 'wipReductionItems', value: round(b.wipReduction), verified: false }, ...(input.valuePerItem !== null ? [{ name: 'valuePerItemJpy', value: input.valuePerItem, verified: false }] : [])],
        rationale: L('仕掛りは推計で、実測ではない。', 'Work in process is an estimate, not a measurement.'),
      },
    });
  }
  return lines;
}

/* ---------- 2-4: step changes as initiative candidates ---------- */

export interface ChangeCandidate {
  stepId: string;
  change: PStep['change'];
  /** Hours per item and hands-on hours per month the change saves; null when a side is unknown. */
  leadSaved: number | null;
  effortSaved: number | null;
  /** The to-be is a hypothesis from the issues, not a stated target. */
  hypothesis: boolean;
}

/** The steps the to-be process changes, the biggest effort saving first (unknown last). */
export function changeCandidates(v: ProcessView): ChangeCandidate[] {
  const diff = (a: number | null, b: number | null) => (a === null ? null : a - (b ?? 0));
  return v.steps.filter((s) => s.change !== 'keep')
    .map((s) => ({
      stepId: s.id, change: s.change, hypothesis: s.toBeHypothesis,
      leadSaved: diff(leadHours(s.asIs), s.toBe ? leadHours(s.toBe) : 0),
      effortSaved: diff(effortHours(s.asIs), s.toBe ? effortHours(s.toBe) : 0),
    }))
    .sort((a, b) => (b.effortSaved ?? -Infinity) - (a.effortSaved ?? -Infinity));
}
