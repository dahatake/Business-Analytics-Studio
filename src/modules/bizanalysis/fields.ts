import {
  ADKAR, CAPABILITY_ROLES, CONFIDENCE_LEVELS, CONTROL_TYPES, DECISION_STATUSES, RISK_CATEGORIES, TRANSFORM_OPTIONS, type BaList,
} from '../../data/extensionSchemas.ts';
import { loc, type Localizable } from '../../state/text.ts';

/**
 * FR-402: what a person can write for each kind of business analysis item. One declarative list per kind drives the
 * edit dialog, so a field is read and written the same way everywhere. Text is stored as typed (one language); ratings
 * only as numbers in their range; references only to ids that exist (the choices come from the project).
 */
export type FieldKind = 'text' | 'textarea' | 'number' | 'select' | 'multi' | 'lines' | 'bool' | 'date' | 'controls';
export type ChoiceSource = 'stages' | 'issues' | 'solutions' | 'kpis' | 'evidence' | 'capabilities' | 'journeys';

export interface FieldSpec {
  /** i18n key suffix: `ba.f.<key>`. */
  key: string;
  /** Where the value lives in the item ("adkar.desire", "confirmation.by"). */
  path: string;
  kind: FieldKind;
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  /** Fixed choices: values with i18n keys `ba.o.<optionGroup>.<value>`. */
  options?: readonly (string | number)[];
  optionGroup?: string;
  /** Choices read from the project. */
  source?: ChoiceSource;
}

export type EditKind = BaList | 'journeyStages';

const rating = (key: string, path = key): FieldSpec => ({ key, path, kind: 'number', min: 1, max: 5, step: 1 });

export const FIELDS: Record<EditKind, FieldSpec[]> = {
  capabilities: [
    { key: 'name', path: 'name', kind: 'text', required: true },
    { key: 'parentId', path: 'parentId', kind: 'select', source: 'capabilities' },
    { key: 'level', path: 'level', kind: 'select', options: [1, 2, 3], optionGroup: 'level' },
    { key: 'role', path: 'role', kind: 'select', options: CAPABILITY_ROLES, optionGroup: 'role' },
    rating('maturity'), rating('targetMaturity'), rating('importance'),
    { key: 'stageIds', path: 'stageIds', kind: 'multi', source: 'stages' },
    { key: 'issueIds', path: 'issueIds', kind: 'multi', source: 'issues' },
  ],
  processes: [
    { key: 'stageId', path: 'stageId', kind: 'select', source: 'stages', required: true },
    { key: 'pcfId', path: 'pcfId', kind: 'text' },
    { key: 'ownerRole', path: 'ownerRole', kind: 'text' },
    { key: 'approverRole', path: 'approverRole', kind: 'text' },
    { key: 'frequency', path: 'frequency', kind: 'text' },
    { key: 'exceptionRatePct', path: 'exceptionRatePct', kind: 'number', min: 0, max: 100, step: 0.1 },
    { key: 'errorRatePct', path: 'errorRatePct', kind: 'number', min: 0, max: 100, step: 0.1 },
    { key: 'systems', path: 'systems', kind: 'lines' },
    { key: 'issueIds', path: 'issueIds', kind: 'multi', source: 'issues' },
    { key: 'transformOptions', path: 'options', kind: 'multi', options: TRANSFORM_OPTIONS, optionGroup: 'option' },
    { key: 'riskCategories', path: 'riskCategories', kind: 'multi', options: RISK_CATEGORIES, optionGroup: 'category' },
    { key: 'confirmedBy', path: 'confirmation.by', kind: 'text' },
    { key: 'confirmedAt', path: 'confirmation.at', kind: 'date' },
    { key: 'confidence', path: 'confirmation.confidence', kind: 'select', options: CONFIDENCE_LEVELS, optionGroup: 'confidence' },
  ],
  risks: [
    { key: 'title', path: 'title', kind: 'text', required: true },
    { key: 'category', path: 'category', kind: 'select', options: RISK_CATEGORIES, optionGroup: 'category', required: true },
    rating('likelihood'), rating('impact'),
    { key: 'ownerRole', path: 'ownerRole', kind: 'text' },
    { key: 'controls', path: 'controls', kind: 'controls' },
    rating('residual'),
    { key: 'stageIds', path: 'stageIds', kind: 'multi', source: 'stages' },
    { key: 'solutionIds', path: 'solutionIds', kind: 'multi', source: 'solutions' },
    { key: 'issueIds', path: 'issueIds', kind: 'multi', source: 'issues' },
  ],
  decisions: [
    { key: 'question', path: 'question', kind: 'text', required: true },
    { key: 'deciderRole', path: 'deciderRole', kind: 'text', required: true },
    { key: 'due', path: 'due', kind: 'date' },
    { key: 'decisionOptions', path: 'options', kind: 'lines' },
    { key: 'status', path: 'status', kind: 'select', options: DECISION_STATUSES, optionGroup: 'status', required: true },
    { key: 'outcome', path: 'outcome', kind: 'textarea' },
  ],
  journeys: [
    { key: 'name', path: 'name', kind: 'text', required: true },
    { key: 'persona', path: 'persona', kind: 'text' },
  ],
  journeyStages: [
    { key: 'journeyId', path: 'journeyId', kind: 'select', source: 'journeys', required: true },
    { key: 'name', path: 'name', kind: 'text', required: true },
    { key: 'customerAction', path: 'customerAction', kind: 'textarea' },
    { key: 'touchpoints', path: 'touchpoints', kind: 'lines' },
    { key: 'channel', path: 'channel', kind: 'text' },
    { key: 'emotion', path: 'emotion', kind: 'select', options: [2, 1, 0, -1, -2], optionGroup: 'emotion' },
    { key: 'painPoints', path: 'painPoints', kind: 'lines' },
    { key: 'momentOfTruth', path: 'momentOfTruth', kind: 'bool' },
    { key: 'backstage', path: 'stageIds', kind: 'multi', source: 'stages' },
    { key: 'issueIds', path: 'issueIds', kind: 'multi', source: 'issues' },
    { key: 'evidenceIds', path: 'evidenceIds', kind: 'multi', source: 'evidence' },
    { key: 'kpiIds', path: 'kpiIds', kind: 'multi', source: 'kpis' },
  ],
  stakeholders: [
    { key: 'group', path: 'group', kind: 'text', required: true },
    { key: 'size', path: 'size', kind: 'number', min: 0, max: 1_000_000, step: 1 },
    rating('changeImpact', 'impact'), rating('influence'),
    { key: 'sponsorRole', path: 'sponsorRole', kind: 'text' },
    ...ADKAR.map((k): FieldSpec => ({ key: k, path: `adkar.${k}`, kind: 'number', min: 1, max: 5, step: 0.1 })),
    { key: 'respondents', path: 'respondents', kind: 'number', min: 0, max: 1_000_000, step: 1 },
  ],
};

export { CONTROL_TYPES };

export type FormValue = string | string[] | boolean;
export type FormState = Record<string, FormValue>;

const getPath = (o: Record<string, unknown>, path: string): unknown => path.split('.').reduce<unknown>((x, k) => (x && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined), o);
const asText = (v: unknown, lang: 'ja' | 'en') => (typeof v === 'string' || (v && typeof v === 'object' && 'ja' in v) ? loc(v as Localizable, lang) : '');

/** Controls as lines "name / type / test / owner role" (type: preventive, detective or corrective). */
export function controlsToText(v: unknown, lang: 'ja' | 'en'): string {
  return (Array.isArray(v) ? v : []).map((c: Record<string, unknown>) => [asText(c.name, lang), String(c.type ?? ''), asText(c.test, lang), asText(c.ownerRole, lang)].join(' / ').replace(/( \/ )+$/, '')).join('\n');
}
export function textToControls(text: string): Record<string, unknown>[] {
  return text.split(/\r?\n/).map((l) => l.split('/').map((x) => x.trim())).filter((p) => p[0]).map(([name, type, test, owner]) => ({
    name: name!,
    ...(type && (CONTROL_TYPES as readonly string[]).includes(type) ? { type } : {}),
    ...(test ? { test } : {}),
    ...(owner ? { ownerRole: owner } : {}),
  }));
}

/** The form values of an item (empty for a new one). */
export function toForm(kind: EditKind, item: Record<string, unknown> | null, lang: 'ja' | 'en'): FormState {
  const out: FormState = {};
  for (const f of FIELDS[kind]) {
    const v = item ? getPath(item, f.path) : undefined;
    if (f.kind === 'multi') out[f.key] = Array.isArray(v) ? v.map(String) : [];
    else if (f.kind === 'lines') out[f.key] = Array.isArray(v) ? v.map((x) => asText(x, lang)).join('\n') : '';
    else if (f.kind === 'bool') out[f.key] = v === true;
    else if (f.kind === 'controls') out[f.key] = controlsToText(v, lang);
    else if (f.kind === 'number' || (f.kind === 'select' && typeof v === 'number')) out[f.key] = v === undefined || v === null ? '' : String(v);
    else out[f.key] = v === undefined || v === null ? '' : asText(v, lang) || String(v);
  }
  return out;
}

export interface FormProblem { key: string; code: 'required' | 'range' }

/** Validates and turns the form into the item's fields; unchanged parts of the original item (sources, ids) are kept. */
export function fromForm(kind: EditKind, form: FormState, base: Record<string, unknown>): { item: Record<string, unknown>; problems: FormProblem[] } {
  const item: Record<string, unknown> = structuredClone(base);
  const problems: FormProblem[] = [];
  const set = (path: string, value: unknown) => {
    const keys = path.split('.');
    let o = item;
    for (const k of keys.slice(0, -1)) o = (o[k] && typeof o[k] === 'object' ? o[k] : (o[k] = {})) as Record<string, unknown>;
    const last = keys[keys.length - 1]!;
    if (value === undefined) delete o[last]; else o[last] = value;
  };
  for (const f of FIELDS[kind]) {
    const raw = form[f.key];
    let value: unknown;
    if (f.kind === 'multi') value = Array.isArray(raw) && raw.length ? (f.options && typeof f.options[0] === 'number' ? raw.map(Number) : raw) : undefined;
    else if (f.kind === 'lines') value = typeof raw === 'string' && raw.trim() ? raw.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) : undefined;
    else if (f.kind === 'bool') value = raw === true ? true : undefined;
    else if (f.kind === 'controls') value = textToControls(typeof raw === 'string' ? raw : '');
    else {
      const s = typeof raw === 'string' ? raw.trim() : '';
      if (!s) value = undefined;
      else if (f.kind === 'number' || (f.options && typeof f.options[0] === 'number')) {
        const n = Number(s);
        if (!Number.isFinite(n) || (f.min !== undefined && n < f.min) || (f.max !== undefined && n > f.max) || (f.step === 1 && !Number.isInteger(n))) { problems.push({ key: f.key, code: 'range' }); continue; }
        value = n;
      } else value = s;
    }
    if (f.required && (value === undefined || (Array.isArray(value) && !value.length))) problems.push({ key: f.key, code: 'required' });
    set(f.path, value);
  }
  // A process confirmation counts only when who, when and how sure are all given.
  if (kind === 'processes') {
    const c = item.confirmation as Record<string, unknown> | undefined;
    if (c && !(c.by && c.at && c.confidence)) delete item.confirmation;
  }
  for (const k of ['adkar', 'confirmation']) if (item[k] && typeof item[k] === 'object' && !Object.keys(item[k] as object).length) delete item[k];
  return { item, problems };
}
