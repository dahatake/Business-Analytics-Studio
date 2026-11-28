import type { z } from 'zod';

/**
 * D-57: the one boundary for JSON written by a generative model (Copilot, Foundry, Microsoft 365 Copilot answers).
 * Models write `null` for "unknown" even when told to omit the field, while the app's schemas mark such fields
 * `.optional()` (absent, never null). Measured 2026-11-27: a 25-minute Project pack run was discarded because the
 * business process answer had `"laborCostPerHourJpy": null`. Here a `null` the schema rejects is treated as the field
 * being absent; a `null` the schema accepts (`.nullable()`) is kept, and a `null` in a required field still fails.
 */

type Path = (string | number)[];
type Issue = { path: PropertyKey[]; code?: string; errors?: Issue[][] };

const MAX_PASSES = 8;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const containsNull = (v: unknown): boolean => v === null
  || (Array.isArray(v) ? v.some(containsNull) : isRecord(v) && Object.values(v).some(containsNull));

function valueAt(root: unknown, path: Path): unknown {
  let value = root;
  for (const key of path) {
    if (Array.isArray(value) && typeof key === 'number') value = value[key];
    else if (isRecord(value) && typeof key === 'string' && Object.hasOwn(value, key)) value = value[key];
    else return undefined;
  }
  return value;
}

function collect(issues: readonly Issue[], base: Path, root: unknown, out: Map<string, Path>) {
  for (const issue of issues) {
    if (issue.path.some((k) => typeof k !== 'string' && typeof k !== 'number')) continue;
    const path = [...base, ...(issue.path as Path)];
    if (path.length && valueAt(root, path) === null) out.set(JSON.stringify(path), path);
    // A union reports its members' issues relative to the union's own position.
    for (const branch of issue.errors ?? []) collect(branch, path, root, out);
  }
}

function remove(root: unknown, paths: Path[]) {
  // Object keys first (they shift nothing), then list items deepest and last first so earlier paths stay valid.
  const keyed = paths.filter((p) => typeof p.at(-1) === 'string');
  const items = paths.filter((p) => typeof p.at(-1) === 'number')
    .sort((a, b) => b.length - a.length || (b.at(-1) as number) - (a.at(-1) as number));
  for (const path of [...keyed, ...items]) {
    const parent = valueAt(root, path.slice(0, -1));
    const key = path.at(-1)!;
    if (Array.isArray(parent) && typeof key === 'number') parent.splice(key, 1);
    else if (isRecord(parent) && typeof key === 'string') delete parent[key];
  }
}

/** Removes every `null` the schema rejects (an optional field, a list item) and returns the removed JSON paths. The input is never changed; it is returned as is when nothing is removed. */
export function dropRejectedNulls(schema: z.ZodType, value: unknown): { value: unknown; dropped: Path[] } {
  if (value === null || typeof value !== 'object' || !containsNull(value)) return { value, dropped: [] };
  const copy: unknown = structuredClone(value);
  const dropped: Path[] = [];
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const parsed = schema.safeParse(copy);
    if (parsed.success) break;
    const found = new Map<string, Path>();
    collect(parsed.error.issues as unknown as Issue[], [], copy, found);
    if (!found.size) break;
    remove(copy, [...found.values()]);
    dropped.push(...found.values());
  }
  return { value: copy, dropped };
}

/**
 * How a model wrote a value in another shape than the schema's (D-59). Only the notation changes, never the fact:
 * text = a number or a {ja,en} pair where plain text is expected; number = "¥1,200,000", "１２０", "1.2億", "12.5%";
 * date = "2025/04/01", "2025年4月1日" or a timestamp; list = one value where a list is expected; option = an enum
 * value in another case or spacing; langText = plain text where a {ja,en} pair is expected (only with `bilingual`);
 * empty = "" in an optional field; partialDate = a year or year-month in an optional date field (a day is never made up).
 */
export type ShapeFixKind = 'text' | 'number' | 'date' | 'list' | 'option' | 'langText' | 'empty' | 'partialDate';
export interface ShapeFix { path: Path; kind: ShapeFixKind; from: unknown }

const REMOVE = Symbol('remove');
const MULTIPLIER: Record<string, number> = { 千: 1e3, 万: 1e4, 億: 1e8, 兆: 1e12 };

/** A number written as text: currency marks, thousands separators, full-width digits, 千/万/億/兆 and a trailing % (kept as is). */
export function parseLooseNumber(text: string): number | null {
  const t = text.normalize('NFKC').trim()
    .replace(/^(?:¥|JPY)\s*/i, '').replace(/\s*(?:円|JPY|yen)$/i, '').replace(/,/g, '').replace(/\s+/g, '');
  const m = /^(-?\d+(?:\.\d+)?)(千|万|億|兆)?%?$/.exec(t);
  if (!m) return null;
  const value = Number(m[1]) * (m[2] ? MULTIPLIER[m[2]]! : 1);
  return Number.isFinite(value) ? Math.round(value * 1e6) / 1e6 : null;
}

/** A full date in another notation → YYYY-MM-DD; null when it is not a real calendar date. */
export function parseLooseDate(text: string): string | null {
  const t = text.normalize('NFKC').trim();
  const stamp = /^(\d{4}-\d{2}-\d{2})T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?$/.exec(t);
  const m = stamp ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(stamp[1]!) : /^(\d{4})\s*[/.\-年]\s*(\d{1,2})\s*[/.\-月]\s*(\d{1,2})\s*日?$/.exec(t);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return `${m[1]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const PARTIAL_DATE = /^\d{4}\s*年?(?:\s*[/.\-]?\s*\d{1,2}\s*月?)?$/;
const isPair = (v: unknown): v is { ja?: string; en?: string } => isRecord(v) && Object.keys(v).length > 0
  && Object.keys(v).every((k) => (k === 'ja' || k === 'en') && typeof v[k] === 'string');
/** One text for a field that holds plain text: the shared wording, or both when the languages differ. */
export function pairText(v: { ja?: string; en?: string }): string {
  const ja = v.ja?.trim() ?? '';
  const en = v.en?.trim() ?? '';
  return !ja || ja === en ? en : !en ? ja : `${ja} / ${en}`;
}
const squash = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s_-]+/g, '');

function suggest(issue: Issue & { expected?: string; format?: string; values?: unknown[] }, value: unknown, bilingual: boolean): { kind: ShapeFixKind; next: unknown } | null {
  if (value === '') return { kind: 'empty', next: REMOVE };
  if (issue.code === 'invalid_type') {
    if (issue.expected === 'string') {
      if (typeof value === 'number' && Number.isFinite(value)) return { kind: 'text', next: String(value) };
      if (isPair(value) && pairText(value)) return { kind: 'text', next: pairText(value) };
    }
    if (issue.expected === 'number' && typeof value === 'string') {
      const n = parseLooseNumber(value);
      return n === null ? null : { kind: 'number', next: n };
    }
    if (issue.expected === 'array' && ((typeof value === 'string' && value.trim()) || isRecord(value))) return { kind: 'list', next: [value] };
    if (issue.expected === 'object' && bilingual && typeof value === 'string' && value.trim()) return { kind: 'langText', next: { ja: value, en: value } };
  }
  if (issue.code === 'invalid_format' && issue.format === 'date' && typeof value === 'string') {
    const date = parseLooseDate(value);
    if (date) return { kind: 'date', next: date };
    if (PARTIAL_DATE.test(value.normalize('NFKC').trim())) return { kind: 'partialDate', next: REMOVE };
  }
  if (issue.code === 'invalid_value' && Array.isArray(issue.values) && typeof value === 'string') {
    const hits = issue.values.filter((o): o is string => typeof o === 'string' && squash(o) === squash(value));
    if (hits.length === 1 && hits[0] !== value) return { kind: 'option', next: hits[0] };
  }
  return null;
}

function issuePaths(issues: readonly Issue[], base: Path, out: Path[]) {
  for (const issue of issues) {
    if (issue.path.some((k) => typeof k !== 'string' && typeof k !== 'number')) continue;
    const path = [...base, ...(issue.path as Path)];
    out.push(path);
    for (const branch of issue.errors ?? []) issuePaths(branch, path, out);
  }
  return out;
}

type Suggest<K> = (issue: Issue & { expected?: string; format?: string; values?: unknown[] }, value: unknown) => ({ kind: K; next: unknown } & Record<string, unknown>) | null;

function candidates<K>(issues: readonly Issue[], base: Path, root: unknown, suggestFix: Suggest<K>, out: Map<string, { path: Path; kind: K; next: unknown } & Record<string, unknown>>) {
  for (const issue of issues) {
    if (issue.path.some((k) => typeof k !== 'string' && typeof k !== 'number')) continue;
    const path = [...base, ...(issue.path as Path)];
    const key = JSON.stringify(path);
    const value = valueAt(root, path);
    const fix = path.length && !out.has(key) ? suggestFix(issue, value) : null;
    // An empty value can only be removed from an object (removing a list item would shift the others).
    if (fix && !(fix.next === REMOVE && typeof path.at(-1) !== 'string')) out.set(key, { path, ...fix });
    for (const branch of issue.errors ?? []) candidates(branch, path, root, suggestFix, out);
  }
}

function setAt(root: unknown, path: Path, next: unknown) {
  const parent = valueAt(root, path.slice(0, -1));
  const key = path.at(-1)!;
  if (next === REMOVE) { if (isRecord(parent) && typeof key === 'string') delete parent[key]; }
  else if (Array.isArray(parent) && typeof key === 'number') parent[key] = next;
  else if (isRecord(parent) && typeof key === 'string') parent[key] = next;
}

const within = (path: Path, prefix: Path) => prefix.length <= path.length && prefix.every((k, i) => path[i] === k);

type Applied<K> = { path: Path; kind: K; from: unknown; to: unknown; extra: Record<string, unknown> };

/** Tries each suggestion where the schema rejects a value and keeps it only when the schema then accepts that place. */
function fixLoop<K>(schema: z.ZodType, value: unknown, suggestFix: Suggest<K>): { value: unknown; applied: Applied<K>[] } {
  if (value === null || typeof value !== 'object') return { value, applied: [] };
  let parsed = schema.safeParse(value);
  if (parsed.success) return { value, applied: [] };
  const copy: unknown = structuredClone(value);
  const applied: Applied<K>[] = [];
  const tried = new Set<string>();
  for (let pass = 0; pass < MAX_PASSES && !parsed.success; pass++) {
    const found = new Map<string, { path: Path; kind: K; next: unknown } & Record<string, unknown>>();
    candidates(parsed.error.issues as unknown as Issue[], [], copy, suggestFix, found);
    const fresh = [...found.values()].filter((c) => !tried.has(`${JSON.stringify(c.path)}|${String(c.kind)}`));
    if (!fresh.length) break;
    const before = fresh.map((c) => {
      tried.add(`${JSON.stringify(c.path)}|${String(c.kind)}`);
      const parent = valueAt(copy, c.path.slice(0, -1));
      const key = c.path.at(-1)!;
      const had = (isRecord(parent) && typeof key === 'string' && Object.hasOwn(parent, key)) || Array.isArray(parent);
      const old = valueAt(copy, c.path);
      setAt(copy, c.path, c.next);
      return { c, old: had ? old : REMOVE };
    });
    parsed = schema.safeParse(copy);
    const remaining = parsed.success ? [] : issuePaths(parsed.error.issues as unknown as Issue[], [], []);
    let kept = 0;
    for (const { c, old } of before) {
      if (remaining.some((p) => within(p, c.path))) setAt(copy, c.path, old);
      else {
        const { path, kind, next, ...extra } = c;
        applied.push({ path, kind, from: old === REMOVE ? undefined : old, to: next === REMOVE ? undefined : next, extra });
        kept++;
      }
    }
    if (kept !== before.length) parsed = schema.safeParse(copy);
    if (!kept) break;
  }
  return applied.length ? { value: copy, applied } : { value, applied: [] };
}

/**
 * D-59: rewrites values the schema rejects only because of their notation (see ShapeFixKind). Each change is kept only
 * when the schema then accepts that place; otherwise it is undone, so a real error stays an error. The input is never
 * changed. `bilingual` allows plain text → {ja,en} (entities, brand, pack fields; never extensions, whose objects are
 * mostly all-optional and would accept any pair).
 */
export function repairModelShape(schema: z.ZodType, value: unknown, opts: { bilingual?: boolean } = {}): { value: unknown; fixes: ShapeFix[] } {
  const r = fixLoop<ShapeFixKind>(schema, value, (issue, v) => suggest(issue, v, !!opts.bilingual));
  return { value: r.value, fixes: r.applied.map(({ path, kind, from }) => ({ path, kind, from })) };
}

/**
 * D-60: a value the schema still rejects after the notation repair, replaced by an inferred draft instead of failing the
 * import (the user asked for drafts, not errors). option = the enum value meant (synonym, spelling, closest);
 * integer = a fraction where a whole number is expected, rounded; range = a percentage where a 0–1 share is expected,
 * or a value beyond an inclusive bound, set to the bound; text = an empty required text, marked "to be confirmed".
 * Every draft keeps the original, the reason and a confidence, so a person confirms it (never shown as a fact).
 */
export type DraftKind = 'option' | 'integer' | 'range' | 'text';
export type DraftReason = 'synonym' | 'similar' | 'closest' | 'rounded' | 'percent' | 'bound' | 'placeholder';
export interface DraftFix { path: Path; kind: DraftKind; from: unknown; to: unknown; reason: DraftReason; confidence: 'high' | 'low' }

/** The text an empty required field gets: visibly a draft in both languages. */
export const DRAFT_TEXT = '要確認（取り込み時のドラフト） / To be confirmed (import draft)';

/**
 * Words a model or a person uses for each enum value of the pack schemas (lowercase, NFKC). Only values the schema
 * offers at that place are considered, so one table serves every enum.
 */
const OPTION_SYNONYMS: Record<string, readonly string[]> = {
  improve: ['automate', 'automation', 'digitize', 'digitise', 'digitalize', 'systemize', 'streamline', 'simplify', 'standardize', 'standardise', 'optimize', 'optimise', 'enhance', 'upgrade', 'modify', 'change', 'replace', 'redesign', '改善', '自動化', 'デジタル化', 'システム化', '効率化', '標準化', '簡素化', '見直し', '変更', '置換'],
  remove: ['eliminate', 'elimination', 'delete', 'drop', 'abolish', 'retire', 'stop', 'discontinue', 'removal', '廃止', '削除', '撤廃', '排除', 'なくす', '不要'],
  combine: ['merge', 'integrate', 'consolidate', 'unify', 'combined', 'integration', '統合', '集約', '一本化', '合併', 'まとめる'],
  new: ['add', 'introduce', 'create', 'added', 'new step', 'addition', '新規', '追加', '新設', '導入'],
  keep: ['maintain', 'continue', 'retain', 'as is', 'asis', 'no change', 'unchanged', 'same', '維持', '継続', '現状', '現状維持', '変更なし'],
  plant: ['factory', 'mill', 'works', 'manufacturing', 'production site', '工場', '製造所', '製作所', '生産拠点'],
  dc: ['warehouse', 'distribution center', 'distribution centre', 'depot', 'logistics center', 'logistics centre', 'hub', '倉庫', '物流センター', '配送センター', '物流拠点'],
  hq: ['headquarters', 'head office', 'head quarters', 'main office', 'corporate', '本社', '本店'],
  office: ['branch', 'sales office', 'site office', 'store', 'shop', '支店', '営業所', '事業所', '事務所', '支社', '店舗'],
  lead: ['prospect', 'opportunity', 'inquiry', '見込み', '引合い', '引き合い'],
  proposal: ['proposed', 'quote', 'quotation', 'offer', '提案', '見積', '見積もり'],
  negotiation: ['negotiating', 'in negotiation', '交渉', '商談中'],
  won: ['closed won', 'win', 'contracted', 'signed', 'ordered', '受注', '成約', '契約'],
  delivered: ['completed', 'shipped', 'fulfilled', '納品', '納品済み', '出荷済み'],
  planned: ['plan', 'not started', 'todo', 'scheduled', '計画', '予定', '未着手'],
  inProgress: ['in progress', 'ongoing', 'started', 'wip', 'running', 'active', '進行中', '実施中', '対応中', '着手'],
  done: ['complete', 'completed', 'finished', 'closed', '完了', '済み', '終了'],
  draft: ['drafted', '下書き', '作成中'],
  sent: ['issued', 'invoiced', '送付', '発行', '請求済み'],
  paid: ['settled', 'received', '入金', '入金済み', '支払済み'],
  overdue: ['late', 'past due', 'delinquent', '延滞', '期限切れ', '未入金'],
  increase: ['up', 'higher', 'raise', 'grow', 'maximize', 'maximise', 'higher is better', '増加', '向上', '上昇', '最大化', '増やす'],
  decrease: ['down', 'lower', 'reduce', 'reduction', 'cut', 'minimize', 'minimise', 'lower is better', '減少', '削減', '低減', '短縮', '最小化', '減らす'],
  internal: ['confidential', 'private', 'secret', 'restricted', 'internal only', '社外秘', '機密', '社内', '社内限り'],
  shareable: ['public', 'shared', 'external', 'open', '公開', '共有可', '社外公開'],
  ai: ['generated', 'model', 'copilot', 'llm', 'machine'],
  human: ['person', 'manual', 'user', 'staff', '人', '人手'],
  external: ['outside', 'customer side', 'third party', '社外', '外部'],
  rework: ['redo', 'correction', 'fix', 'return', '手戻り', '差し戻し', 'やり直し'],
  iteration: ['repeat', 'cycle', 'loop', 'recurring', '繰り返し', '反復', '定期'],
  stated: ['documented', 'measured', 'actual', 'fact', 'confirmed', '記載', '実績', '実測', '確認済み'],
  estimate: ['estimated', 'assumption', 'assumed', 'approximate', 'guess', '推計', '推定', '概算', '仮定', '仮置き'],
  hypothesis: ['assumed', 'proposal', 'target', '仮説'],
  partial: ['incomplete', 'some', 'partly', '一部', '部分的'],
  unavailable: ['not available', 'missing', 'none', 'not found', '取得不可', '入手不可', 'なし'],
  notApplicable: ['n/a', 'na', 'not applicable', 'none needed', '対象外', '該当なし'],
  complete: ['completed', 'full', 'done', '完了', '取得済み'],
};

function levenshtein(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length]!;
}

/** The enum value a written word most likely means, and how sure that is. */
export function inferOption(written: string, options: readonly string[]): { value: string; reason: DraftReason; confidence: 'high' | 'low' } | null {
  if (!options.length || !written.trim()) return null;
  const w = squash(written);
  const lower = written.normalize('NFKC').toLowerCase().trim();
  for (const o of options) {
    const words = OPTION_SYNONYMS[o] ?? [];
    // A short English word ("na", "up", "cut") only matches whole; longer or Japanese words may sit inside a phrase.
    if (words.some((s) => squash(s) === w || ((s.length >= 4 || /[^\x00-\x7f]/.test(s)) && lower.includes(s)))) return { value: o, reason: 'synonym', confidence: 'high' };
  }
  const contained = options.filter((o) => w.includes(squash(o)) || (w.length >= 3 && squash(o).includes(w)));
  if (contained.length === 1) return { value: contained[0]!, reason: 'similar', confidence: 'high' };
  const scored = options.map((o) => ({ o, d: levenshtein(w, squash(o)) / Math.max(w.length, squash(o).length) })).sort((a, b) => a.d - b.d);
  const best = scored[0]!;
  return { value: best.o, reason: best.d <= 0.34 ? 'similar' : 'closest', confidence: best.d <= 0.34 ? 'high' : 'low' };
}

type DraftIssue = Issue & { expected?: string; values?: unknown[]; origin?: string; maximum?: number | bigint; minimum?: number | bigint; inclusive?: boolean };

function suggestDraft(issue: DraftIssue, value: unknown): { kind: DraftKind; next: unknown; reason: DraftReason; confidence: 'high' | 'low' } | null {
  if (issue.code === 'invalid_value' && Array.isArray(issue.values) && (typeof value === 'string' || typeof value === 'number')) {
    const options = issue.values.filter((o): o is string => typeof o === 'string');
    const hit = inferOption(String(value), options);
    return hit ? { kind: 'option', next: hit.value, reason: hit.reason, confidence: hit.confidence } : null;
  }
  if (issue.code === 'invalid_type' && issue.expected === 'int' && typeof value === 'number' && Number.isFinite(value)) {
    return { kind: 'integer', next: Math.round(value), reason: 'rounded', confidence: 'high' };
  }
  if ((issue.code === 'too_big' || issue.code === 'too_small') && issue.origin === 'number' && typeof value === 'number') {
    const bound = Number(issue.code === 'too_big' ? issue.maximum : issue.minimum);
    if (issue.code === 'too_big' && bound === 1 && value > 1 && value <= 100) return { kind: 'range', next: value / 100, reason: 'percent', confidence: 'high' };
    if (issue.inclusive !== false && Number.isFinite(bound)) return { kind: 'range', next: bound, reason: 'bound', confidence: 'low' };
    return null;
  }
  if (issue.code === 'too_small' && issue.origin === 'string' && typeof value === 'string' && !value.trim()) {
    return { kind: 'text', next: DRAFT_TEXT, reason: 'placeholder', confidence: 'low' };
  }
  return null;
}

/** D-60: replaces what the schema still rejects by an inferred draft (see DraftKind); the input is never changed. */
export function inferModelDrafts(schema: z.ZodType, value: unknown): { value: unknown; drafts: DraftFix[] } {
  const r = fixLoop<DraftKind>(schema, value, (issue, v) => suggestDraft(issue as DraftIssue, v));
  return { value: r.value, drafts: r.applied.map(({ path, kind, from, to, extra }) => ({ path, kind, from, to, reason: extra.reason as DraftReason, confidence: extra.confidence as 'high' | 'low' })) };
}

/** `schema.safeParse` for model output: a rejected `null` means the field was left out. */
export function parseModelOutput<S extends z.ZodType>(schema: S, value: unknown): z.ZodSafeParseResult<z.output<S>> {
  return schema.safeParse(dropRejectedNulls(schema, value).value) as z.ZodSafeParseResult<z.output<S>>;
}

/** `schema.parse` for model output (throws the schema's error, like `parse`). */
export function parseModelOutputOrThrow<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const parsed = parseModelOutput(schema, value);
  if (!parsed.success) throw parsed.error;
  return parsed.data;
}

/** Reads a model's JSON answer, with or without a surrounding ```json fence. Throws SyntaxError when it is not JSON. */
export function parseModelJson(text: string): unknown {
  return JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
}
