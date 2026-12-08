import type { ProcessMining } from '../../data/extensionSchemas.ts';
import { RECONCILE_TOLERANCE, type ProcessView } from '../process/model.ts';
import { loc, type Localizable } from '../../state/text.ts';

/**
 * FR-402: process mining from an event log, in the browser (the log never leaves the device and only aggregates are
 * kept; resource names are counted, never stored). Order of work as an analyst does it (van der Aalst, Process Mining,
 * 2nd ed., 2016): check the log is usable (case id, activity, timestamp), map activities to the modelled steps, then
 * discover (variants, directly-follows transitions with waiting times), check conformance against the model, measure
 * rework and throughput, and reconcile with what interviews said.
 */

export const MAX_LOG_ROWS = 200_000;
export const MAX_VARIANTS = 20;
export const MAX_TRANSITIONS = 60;
export const MAX_ACTIVITIES = 200;
export const MAX_DEVIATIONS = 10;
/** A log is usable when at most this share of rows misses a key field or has an unreadable timestamp. */
export const READINESS_TOLERANCE = 0.01;
/** Fewer cases than this describe anecdotes, not a process. */
export const MIN_CASES = 30;
const HOUR = 3_600_000;
const DAYS_PER_MONTH = 30.44;
/** Code-point order: the same on every device (localeCompare depends on the device's locale). */
export const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/* ---------- CSV ---------- */

/** RFC 4180 CSV (quotes, doubled quotes, CRLF); the delimiter is whichever of `,` tab `;` splits the header most. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const end = src.search(/\r?\n/);
  const firstLine = end < 0 ? src : src.slice(0, end);
  const delim = [',', '\t', ';'].map((d) => [d, firstLine.split(d).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      if (rows.length > MAX_LOG_ROWS) break;
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

export interface LogColumns { caseId: number; activity: number; timestamp: number; resource?: number }

const COLUMN_WORDS: Record<keyof LogColumns, RegExp> = {
  caseId: /^(case[ _]?(id|key)?|caseid|case:concept:name|ケース(id)?|案件(番号|id)?|伝票番号|受注番号|チケット(番号|id)?|ticket[ _]?id|order[ _]?id)$/i,
  activity: /^(activity|concept:name|activity[ _]?name|event|アクティビティ|活動|処理|作業|ステータス|status|step)$/i,
  timestamp: /^(timestamp|time:timestamp|time|date[ _]?time|datetime|start[ _]?time|end[ _]?time|complete[ _]?time|日時|時刻|日付時刻|開始日時|完了日時|処理日時)$/i,
  resource: /^(resource|org:resource|user|user[ _]?name|担当|担当者|作業者|ユーザー)$/i,
};

/** The columns a header names (Celonis, Power Automate Process Mining and XES-style names, in either language). */
export function guessColumns(header: string[]): Partial<LogColumns> {
  const out: Partial<LogColumns> = {};
  for (const key of Object.keys(COLUMN_WORDS) as (keyof LogColumns)[]) {
    const i = header.findIndex((h) => COLUMN_WORDS[key].test(h.trim()));
    if (i >= 0) out[key] = i;
  }
  return out;
}

/** Time in ms. A date and time without a zone is read as UTC so the result does not depend on the device's zone. */
export function parseTimestamp(text: string): number | null {
  const s = text.trim();
  const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?$/.exec(s);
  if (m) return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0), Math.round(Number(`0.${m[7] ?? '0'}`) * 1000));
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

/* ---------- Mapping activities to workflow steps ---------- */

export interface StageName { id: string; names: string[] }
const norm = (s: string) => s.toLowerCase().normalize('NFKC').replace(/[\s・,，、.。()（）「」_\-/]+/g, '');

/** Activity → step by exact name, else by one name containing the other. Unmatched activities stay unmapped. */
export function autoMapping(activities: string[], stages: StageName[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of activities) {
    const n = norm(a);
    if (!n) continue;
    const exact = stages.find((s) => s.names.some((x) => norm(x) === n));
    const near = exact ?? stages.find((s) => s.names.some((x) => { const y = norm(x); return y.length >= 2 && (y.includes(n) || n.includes(y)); }));
    if (near) out[a] = near.id;
  }
  return out;
}

export const stageNamesOf = (v: ProcessView): StageName[] => v.steps.map((s) => ({ id: s.id, names: typeof s.name === 'string' ? [s.name] : [s.name.ja, s.name.en] }));

/** The distinct activities of a log (for the mapping step), most frequent first. */
export function activitiesOf(rows: string[][], col: number): string[] {
  const n = new Map<string, number>();
  for (const r of rows) { const a = (r[col] ?? '').trim(); if (a) n.set(a, (n.get(a) ?? 0) + 1); }
  return [...n].sort((x, y) => y[1] - x[1] || cmp(x[0], y[0])).map(([a]) => a);
}

/* ---------- Mining ---------- */

interface Ev { c: string; a: string; t: number; i: number }

export function quantile(xs: number[], q: number): number | undefined {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}
const median = (xs: number[]) => quantile(xs, 0.5);
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

export interface MineInput {
  /** Data rows (without the header). */
  rows: string[][];
  columns: LogColumns;
  /** Activity → workflow step id; activities left out are not compared with the model. */
  mapping: Record<string, string>;
  /** The modelled process (as-is) the log is checked against; null = no conformance. */
  model: ProcessView | null;
  fileName?: string;
  fileHash?: string;
  system?: string;
}

/** Deterministic: the same rows, columns and mapping always give the same summary. */
export function mineEventLog(input: MineInput): ProcessMining {
  const { rows, columns: col } = input;
  let missingCase = 0, missingActivity = 0, missingTimestamp = 0, badTimestamp = 0, duplicates = 0;
  const resources = new Set<string>();
  const seen = new Set<string>();
  const events: Ev[] = [];
  rows.forEach((r, i) => {
    const c = (r[col.caseId] ?? '').trim();
    const a = (r[col.activity] ?? '').trim();
    const ts = (r[col.timestamp] ?? '').trim();
    if (!c) missingCase++;
    if (!a) missingActivity++;
    if (!ts) missingTimestamp++;
    const res = col.resource === undefined ? '' : (r[col.resource] ?? '').trim();
    if (res) resources.add(res);
    if (!c || !a || !ts) return;
    const t = parseTimestamp(ts);
    if (t === null) { badTimestamp++; return; }
    const key = `${c}\u0000${a}\u0000${t}`;
    if (seen.has(key)) { duplicates++; return; }
    seen.add(key);
    events.push({ c, a, t, i });
  });
  const byCase = new Map<string, Ev[]>();
  for (const e of events) {
    const list = byCase.get(e.c);
    if (list) list.push(e); else byCase.set(e.c, [e]);
  }
  const traces = [...byCase.entries()].sort((x, y) => cmp(x[0], y[0])).map(([, es]) => es.sort((x, y) => x.t - y.t || x.i - y.i));

  const actCount = new Map<string, { count: number; cases: number }>();
  const variants = new Map<string, { acts: string[]; durations: number[] }>();
  const trans = new Map<string, { from: string; to: string; waits: number[] }>();
  const reworkCases = new Map<string, number>();
  const throughputs: number[] = [];
  let reworked = 0;
  for (const es of traces) {
    const acts = es.map((e) => e.a);
    const counts = new Map<string, number>();
    for (const a of acts) counts.set(a, (counts.get(a) ?? 0) + 1);
    for (const [a, n] of counts) {
      const x = actCount.get(a) ?? { count: 0, cases: 0 };
      actCount.set(a, { count: x.count + n, cases: x.cases + 1 });
    }
    const repeated = [...counts].filter(([, n]) => n > 1).map(([a]) => a);
    if (repeated.length) reworked++;
    for (const a of repeated) reworkCases.set(a, (reworkCases.get(a) ?? 0) + 1);
    const dur = (es[es.length - 1]!.t - es[0]!.t) / HOUR;
    throughputs.push(dur);
    const key = acts.join('\u0001');
    const v = variants.get(key);
    if (v) v.durations.push(dur); else variants.set(key, { acts, durations: [dur] });
    for (let i = 1; i < es.length; i++) {
      const k = `${es[i - 1]!.a}\u0001${es[i]!.a}`;
      const w = (es[i]!.t - es[i - 1]!.t) / HOUR;
      const tr = trans.get(k);
      if (tr) tr.waits.push(w); else trans.set(k, { from: es[i - 1]!.a, to: es[i]!.a, waits: [w] });
    }
  }
  const cases = traces.length;
  const conf = input.model ? conformance(traces.map((es) => es.map((e) => e.a)), input.mapping, input.model) : null;

  // Per step: cases that reached it, events and the waiting time before entering it from another step.
  const stageStats = new Map<string, { cases: number; events: number; waits: number[] }>();
  for (const es of traces) {
    const visited = new Set<string>();
    es.forEach((e, i) => {
      const sid = input.mapping[e.a];
      if (!sid) return;
      let st = stageStats.get(sid);
      if (!st) stageStats.set(sid, (st = { cases: 0, events: 0, waits: [] }));
      st.events++;
      if (!visited.has(sid)) { visited.add(sid); st.cases++; }
      const prev = es[i - 1];
      if (prev && input.mapping[prev.a] !== sid) st.waits.push((e.t - prev.t) / HOUR);
    });
  }
  let first = Infinity;
  let last = -Infinity;
  for (const e of events) { if (e.t < first) first = e.t; if (e.t > last) last = e.t; }
  const tp50 = median(throughputs);
  const tp90 = quantile(throughputs, 0.9);
  return {
    origin: 'eventLog',
    ...(input.system ? { system: input.system } : {}),
    ...(input.fileName ? { fileName: input.fileName } : {}),
    ...(input.fileHash ? { fileHash: input.fileHash } : {}),
    ...(events.length ? { periodStart: isoDay(first), periodEnd: isoDay(last) } : {}),
    cases,
    events: events.length,
    readiness: { rows: rows.length, missingCase, missingActivity, missingTimestamp, badTimestamp, duplicates, ...(col.resource !== undefined ? { resources: resources.size } : {}) },
    activities: [...actCount].sort((x, y) => y[1].count - x[1].count || cmp(x[0], y[0])).slice(0, MAX_ACTIVITIES)
      .map(([name, x]) => ({ name, count: x.count, cases: x.cases, ...(input.mapping[name] ? { stageId: input.mapping[name] } : {}) })),
    variants: [...variants.values()].sort((x, y) => y.durations.length - x.durations.length || cmp(x.acts.join(), y.acts.join())).slice(0, MAX_VARIANTS)
      .map((v) => ({ activities: v.acts, cases: v.durations.length, medianHours: round(median(v.durations)!) })),
    transitions: [...trans.values()].sort((x, y) => y.waits.length - x.waits.length || cmp(x.from, y.from) || cmp(x.to, y.to)).slice(0, MAX_TRANSITIONS)
      .map((t) => ({ from: t.from, to: t.to, count: t.waits.length, medianHours: round(median(t.waits)!), p90Hours: round(quantile(t.waits, 0.9)!) })),
    ...(tp50 !== undefined && tp90 !== undefined ? { throughputMedianHours: round(tp50), throughputP90Hours: round(tp90) } : {}),
    reworkPct: cases ? round((reworked / cases) * 100, 1) : 0,
    reworkActivities: [...reworkCases].sort((x, y) => y[1] - x[1] || cmp(x[0], y[0])).slice(0, 10).map(([name, n]) => ({ name, cases: n })),
    ...(conf && conf.checked ? { conformancePct: conf.fitPct, deviations: conf.deviations } : {}),
    stages: [...stageStats].sort((x, y) => cmp(x[0], y[0])).map(([stageId, s]) => {
      const w = median(s.waits);
      return { stageId, cases: s.cases, events: s.events, ...(w !== undefined ? { medianWaitHours: round(w) } : {}) };
    }),
    sourceIds: [],
  };
}

/** Share of mapped cases whose step-to-step moves are all in the model, and the most frequent moves that are not. */
export function conformance(traces: string[][], mapping: Record<string, string>, model: ProcessView): { fitPct: number; checked: number; deviations: { from: string; to: string; cases: number }[] } {
  const loops = new Set(model.loops.map((l) => `${l.from}>${l.to}`));
  const allowed = (a: string, b: string) => a === b || !!model.byId.get(a)?.next.includes(b) || loops.has(`${a}>${b}`);
  const dev = new Map<string, number>();
  let checked = 0;
  let fit = 0;
  for (const acts of traces) {
    const steps = acts.map((a) => mapping[a]).filter((s): s is string => !!s && model.byId.has(s)).filter((s, i, xs) => i === 0 || xs[i - 1] !== s);
    if (!steps.length) continue;
    checked++;
    const bad = new Set<string>();
    for (let i = 1; i < steps.length; i++) if (!allowed(steps[i - 1]!, steps[i]!)) bad.add(`${steps[i - 1]}>${steps[i]}`);
    if (!bad.size) fit++;
    for (const k of bad) dev.set(k, (dev.get(k) ?? 0) + 1);
  }
  return {
    fitPct: checked ? round((fit / checked) * 100, 1) : 0,
    checked,
    deviations: [...dev].sort((x, y) => y[1] - x[1] || cmp(x[0], y[0])).slice(0, MAX_DEVIATIONS).map(([k, cases]) => { const [from, to] = k.split('>') as [string, string]; return { from, to, cases }; }),
  };
}

/* ---------- Readiness and reconciliation ---------- */

export type ReadinessProblem = 'missingCase' | 'missingActivity' | 'missingTimestamp' | 'badTimestamp' | 'duplicates' | 'fewCases' | 'unmapped';
export interface Readiness { ok: boolean; problems: { key: ReadinessProblem; n: number }[] }

/** Event Log Readiness Assessment: key fields complete, timestamps readable, enough cases, activities mapped to steps. */
export function readiness(m: ProcessMining): Readiness {
  const r = m.readiness;
  const problems: Readiness['problems'] = [];
  if (r) for (const key of ['missingCase', 'missingActivity', 'missingTimestamp', 'badTimestamp', 'duplicates'] as const) if (r[key] > r.rows * READINESS_TOLERANCE) problems.push({ key, n: r[key] });
  if (m.cases < MIN_CASES) problems.push({ key: 'fewCases', n: m.cases });
  const all = m.activities.reduce((n, a) => n + a.count, 0);
  const mapped = m.activities.filter((a) => a.stageId).reduce((n, a) => n + a.count, 0);
  if (all && mapped / all < 0.8) problems.push({ key: 'unmapped', n: all - mapped });
  return { ok: problems.length === 0, problems };
}

export interface MiningReconRow {
  stageId: string;
  name: string;
  metric: 'volume' | 'wait';
  interview: number | null;
  log: number;
  /** (log − interview) ÷ interview. */
  gap: number | null;
  ok: boolean | null;
}

/** Months covered by the log (at least one day). */
export function monthsOf(m: ProcessMining): number | null {
  if (!m.periodStart || !m.periodEnd) return null;
  const days = (Date.parse(`${m.periodEnd}T00:00:00Z`) - Date.parse(`${m.periodStart}T00:00:00Z`)) / 86_400_000 + 1;
  return Number.isFinite(days) ? Math.max(1, days) / DAYS_PER_MONTH : null;
}

/** What interviews said (as-is volume per month and wait before the step) against what the log shows, per step. */
export function reconcileMining(m: ProcessMining, v: ProcessView, lang: 'ja' | 'en'): MiningReconRow[] {
  const months = monthsOf(m);
  const name = (t: Localizable) => loc(t, lang);
  const gapOf = (interview: number | null, log: number) => (interview === null || interview === 0 ? null : (log - interview) / interview);
  return (m.stages ?? []).flatMap((s): MiningReconRow[] => {
    const step = v.byId.get(s.stageId);
    if (!step) return [];
    const rows: MiningReconRow[] = [];
    if (months !== null) {
      const log = s.cases / months;
      const interview = step.asIs?.volume ?? null;
      const gap = gapOf(interview, log);
      rows.push({ stageId: s.stageId, name: name(step.name), metric: 'volume', interview, log, gap, ok: gap === null ? null : Math.abs(gap) <= RECONCILE_TOLERANCE });
    }
    if (s.medianWaitHours !== undefined) {
      const interview = step.asIs?.waitH ?? null;
      const gap = gapOf(interview, s.medianWaitHours);
      rows.push({ stageId: s.stageId, name: name(step.name), metric: 'wait', interview, log: s.medianWaitHours, gap, ok: gap === null ? null : Math.abs(gap) <= RECONCILE_TOLERANCE });
    }
    return rows;
  });
}

/** SHA-256 of the file text (hex), so a reader can check two summaries came from the same log. */
export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
