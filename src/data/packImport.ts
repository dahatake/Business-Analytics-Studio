import { z } from 'zod';
import { CustomerPack, Entity, LText, type EntityKind } from './schema.ts';
import { samplePack } from './sample.ts';
import { EXTENSION_SCHEMAS, toProblem, verifyPack, type Problem, type VerifyResult } from './verify.ts';
import { T } from './messages.ts';
import { dropRejectedNulls, inferModelDrafts, repairModelShape, type ShapeFix } from '../ai/modelJson.ts';
import { parseDecisionReport, type ReportImport } from './reportImport.ts';
import { ImportDraftsExtension, METRIC_FIELDS, type DecisionReport } from './extensionSchemas.ts';
import { COLLECTION_SECTIONS, LEGACY_COLLECTION_SECTIONS } from './collection.ts';
import { BrandProfile, DEFAULT_PRIMARY, parseBrand } from '../modules/ops/brand.ts';
import { CONTRAST_TEXT, contrastRatio, ensureContrast, isHex, LIGHT_BG, normalizeHex } from '../modules/ops/color.ts';
import { composePack, mergeCompanyLayers, splitPack, type CompanyLayer, type CompanyMergePolicy } from './packLayers.ts';
import { appendAiPromptSuffix } from '../ai/promptSuffix.ts';
import { extractJson } from './jsonExtract.ts';

/**
 * FR-302〜FR-304: turn files or a pasted Microsoft 365 Copilot answer into one Project pack.
 * extract (```json blocks) → merge parts → normalize the shape (never the facts) → verify with the CLI's own rules.
 * Pure: no storage, no network. The screen (PackDataScreen) and the tests drive it.
 */

/** PARAM-142: upper size of one uploaded file. */
export const MAX_PACK_FILE_BYTES = 5 * 1024 * 1024;
/** Fix prompts list at most this many problems so the prompt stays within the chat input limit. */
export const FIX_PROMPT_MAX_PROBLEMS = 50;

export interface InputDoc {
  name: string;
  text: string;
  /** How the file was decoded when it was not plain UTF-8 (shown to the user). */
  encoding?: string;
}

export type FileStatus = 'used' | 'unrecognized' | 'parseError' | 'tooLarge' | 'unsupported';

export interface FileReport {
  name: string;
  status: FileStatus;
  fragments: number;
  /** Parser message (English, technical) for parseError. */
  detail?: string;
  /** The text encoding the file was read in, when it was not UTF-8. */
  encoding?: string;
}

export type NoteCode =
  | 'langFilled' | 'sourceIdsAdded' | 'classificationDefaulted' | 'authorDefaulted' | 'worldTypeFilled'
  | 'illustrationFilled' | 'numberParsed' | 'packIdGenerated' | 'isSampleDefaulted' | 'regionsDefaulted'
  | 'flowsDefaulted' | 'nullDropped' | 'duplicateDropped' | 'partMissing' | 'conflict' | 'reportRead' | 'industryNotStated'
  | 'shapeRepaired' | 'idNormalized' | 'valueDropped' | 'brandForegroundAdded' | 'conflictDrafted' | 'draftInferred' | 'jsonRelaxed';

/** A change made to the shape (not the facts) of the input, shown to the user before import. */
export interface Note {
  code: NoteCode;
  count: number;
  /** Paths, part labels or field names (technical). */
  detail?: string;
}

export interface PackSummary {
  company: { name: z.infer<typeof LText> | null; industry: z.infer<typeof LText> | null };
  isSample: boolean;
  byKind: Partial<Record<EntityKind, number>>;
  entities: number;
  internal: number;
  shareable: number;
  people: number;
  regions: number;
  flows: number;
  hasOptimization: boolean;
  hasBrand: boolean;
  /** The input contains a logo declaration (the image still requires permission). */
  hasLogo: boolean;
}

/** Strip logo data before persistence unless the user has explicitly approved its use. */
export function withoutPackLogo(pack: Record<string, unknown>): Record<string, unknown> {
  const extensions = pack.extensions;
  if (!isRecord(extensions) || !isRecord(extensions.brand)) return pack;
  const { logo: _logo, ...brand } = extensions.brand;
  return { ...pack, extensions: { ...extensions, brand } };
}

/** Prepare a portable logo without loading network resources or trusting a file extension. */
export function preparePackLogo(pack: Record<string, unknown>, approved: boolean, bytes?: Uint8Array): Record<string, unknown> {
  if (!approved) return withoutPackLogo(pack);
  const parsed = parseBrand(isRecord(pack.extensions) ? pack.extensions : undefined);
  if (!parsed.ok) throw new Error(parsed.issues.join('; '));
  const logo = parsed.profile?.logo;
  if (!bytes && logo?.image) {
    const encoded = logo.image.slice(logo.image.indexOf(',') + 1);
    try { bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)); }
    catch { throw new Error('invalid logo encoding'); }
  }
  if (!bytes) {
    if (logo) throw new Error('logo image file not found');
    return pack;
  }
  if (bytes.length > MAX_PACK_FILE_BYTES) throw new Error('logo is too large');
  const png = bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes![i] === v);
  const jpeg = bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const webp = bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
  if (!png && !jpeg && !webp) throw new Error('logo must be a PNG, JPEG or WebP image');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const image = `data:image/${png ? 'png' : jpeg ? 'jpeg' : 'webp'};base64,${btoa(binary)}`;
  const extensions = isRecord(pack.extensions) ? pack.extensions : {};
  const company = isRecord(pack.company) ? pack.company : {};
  const name = LText.safeParse(company.name);
  const brand = parsed.profile ?? { primary: DEFAULT_PRIMARY, source: { kind: 'defaultTheme' as const } };
  return {
    ...pack,
    extensions: { ...extensions, brand: { ...brand, logo: { ...logo, src: logo?.src ?? 'brand/logo', alt: logo?.alt ?? (name.success ? name.data : { ja: 'ロゴ', en: 'Logo' }), image } } },
  };
}

export interface ImportAnalysis {
  files: FileReport[];
  notes: Note[];
  /** The normalized pack that would be stored (null when nothing usable was found). */
  pack: Record<string, unknown> | null;
  verify: VerifyResult | null;
  summary: PackSummary | null;
  /** FR-302: all or nothing — only a pack without errors can be imported. */
  canImport: boolean;
  /** FR-321: decision reports (Microsoft 365 Copilot Markdown) read from the input, for the coverage check. */
  reports?: { name: string; report: DecisionReport }[];
}

/* ---------- 1. Extract JSON from files or a pasted answer ---------- */

export { extractJson, type ExtractResult } from './jsonExtract.ts';

/* ---------- 2. Classify and merge parts ---------- */

const PACK_KEYS = ['packId', 'company', 'isSample', 'regions', 'entities', 'flows', 'optimization', 'extensions'] as const;
const SCALAR_KEYS = ['packId', 'company', 'isSample', 'optimization'] as const;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isEntityLike = (v: unknown) => isRecord(v) && typeof v.kind === 'string';
/** "1/3", "PART 1/3", "Part 1 of 3", full-width digits. */
const PART_LABEL = /^\s*(?:part\s*)?(\d+)\s*(?:\/|of)\s*(\d+)\s*$/i;

type Part = { order: number; total: number | null; label: string | null; value: Record<string, unknown> };

/**
 * A pack part, a bare entity array or a single entity become pack parts; anything else is unrecognized. An object whose
 * only pack key is packId (a manifest or metadata file next to pack.json) carries no pack data and is not a part.
 */
export function toPart(value: unknown, fallbackOrder: number): Part | null {
  if (Array.isArray(value)) {
    return value.length > 0 && value.every(isEntityLike) ? { order: fallbackOrder, total: null, label: null, value: { entities: value } } : null;
  }
  if (!isRecord(value)) return null;
  if ('part' in value || PACK_KEYS.some((k) => k !== 'packId' && k in value)) {
    const m = typeof value.part === 'string' ? PART_LABEL.exec(value.part.normalize('NFKC')) : null;
    return { order: m ? Number(m[1]) : fallbackOrder, total: m ? Number(m[2]) : null, label: m ? `${m[1]}/${m[2]}` : null, value };
  }
  if (isEntityLike(value) && typeof value.id === 'string') return { order: fallbackOrder, total: null, label: null, value: { entities: [value] } };
  return null;
}

/** Key order does not matter: Python's json.dumps and a model retyping a PART order keys differently. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (isRecord(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'undefined';
}

/** D-60: two values read for the same place. The first one read is used as a draft; the others are kept beside it. */
export interface MergeConflict { path: string; kept: unknown; alternatives: unknown[] }

export function mergeParts(parts: Part[]): { raw: Record<string, unknown>; notes: Note[]; conflicts: MergeConflict[] } {
  const notes: Note[] = [];
  // Structural problems (unreadable PART numbers, a list that is not a list) cannot be drafted: the answer is incomplete.
  const broken: string[] = [];
  const valueConflicts = new Map<string, MergeConflict>();
  const conflict = (path: string, kept: unknown, other: unknown) => {
    const c = valueConflicts.get(path) ?? { path, kept, alternatives: [] };
    if (stable(other) !== stable(c.kept) && !c.alternatives.some((a) => stable(a) === stable(other))) c.alternatives.push(other);
    valueConflicts.set(path, c);
  };
  const sorted = [...parts].sort((a, b) => a.order - b.order);
  const totals = new Set(sorted.map((p) => p.total).filter((t): t is number => t !== null));
  if (totals.size) {
    if (totals.size > 1 || sorted.some((p) => p.total !== null && (!Number.isSafeInteger(p.order) || !Number.isSafeInteger(p.total) || p.order < 1 || p.order > p.total || p.total > 10000))) {
      broken.push('PART numbering');
    }
    const total = Math.max(...totals);
    const seen = new Set(sorted.filter((p) => p.label).map((p) => p.order));
    const missing = Array.from({ length: Math.min(total, 10000) }, (_, i) => i + 1).filter((n) => !seen.has(n));
    if (missing.length) notes.push({ code: 'partMissing', count: missing.length, detail: missing.map((n) => `PART ${n}/${total}`).join(', ') });
  }
  const raw: Record<string, unknown> = {};
  for (const p of sorted) {
    if ('part' in p.value && p.label === null) broken.push('PART numbering');
    for (const key of ['entities', 'regions', 'flows'] as const) {
      if (key in p.value && !Array.isArray(p.value[key])) broken.push(`${key}: expected an array`);
    }
    for (const key of SCALAR_KEYS) {
      if (!(key in p.value)) continue;
      if (!(key in raw)) raw[key] = p.value[key];
      else if (stable(raw[key]) !== stable(p.value[key])) conflict(key, raw[key], p.value[key]);
    }
  }
  const mergeExtension = (previous: unknown, next: unknown, path: string): unknown => {
    if (previous === undefined || stable(previous) === stable(next)) return next;
    if (Array.isArray(previous) && Array.isArray(next)) {
      /*
       * An item a later part writes again under an id an earlier part used is the same item (the business stage sees the
       * foundation stage's answer), merged field by field: the first value read is the draft, the others are kept beside
       * it. Measured 2026-11-29: both stages wrote stage-account-brief with different text and the run failed on
       * "Duplicate workflow ids". Repeats inside one part are left to the extension's own rule (D-58, engagements).
       */
      const out: unknown[] = [];
      const seen = new Set<string>();
      const firstById = new Map<string, number>();
      const merged = new Set<number>();
      const push = (item: unknown): boolean => {
        const key = stable(item);
        if (seen.has(key)) return false;
        seen.add(key);
        out.push(item);
        return true;
      };
      for (const item of previous) {
        if (push(item) && isRecord(item) && typeof item.id === 'string' && !firstById.has(item.id)) firstById.set(item.id, out.length - 1);
      }
      for (const item of next) {
        const at = isRecord(item) && typeof item.id === 'string' ? firstById.get(item.id) : undefined;
        if (at === undefined || merged.has(at) || seen.has(stable(item))) { push(item); continue; }
        merged.add(at);
        out[at] = mergeExtension(out[at], item, `${path}[${(item as { id: string }).id}]`);
      }
      return out;
    }
    if (isRecord(previous) && isRecord(next)) {
      const merged = { ...previous };
      for (const [key, value] of Object.entries(next)) {
        const old = Object.hasOwn(merged, key) ? merged[key] : undefined;
        Object.defineProperty(merged, key, { value: mergeExtension(old, value, `${path}.${key}`), enumerable: true, writable: true, configurable: true });
      }
      return merged;
    }
    conflict(path, previous, next);
    return previous;
  };
  for (const p of sorted) {
    if ('extensions' in p.value) raw.extensions = mergeExtension(raw.extensions, p.value.extensions, 'extensions');
  }

  let dropped = 0;
  const concat = (key: 'entities' | 'flows') => {
    const out: unknown[] = [];
    const seen = new Set<string>();
    const byId = new Map<string, unknown>();
    for (const p of sorted) {
      const list = p.value[key];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        const s = stable(item);
        if (seen.has(s)) {
          dropped++;
          continue;
        }
        seen.add(s);
        // The same entity written twice with different values (a model repeating it while continuing): one is kept.
        const id = key === 'entities' && isRecord(item) && typeof item.id === 'string' ? item.id : null;
        if (id !== null && byId.has(id)) {
          conflict(`entities[${id}]`, byId.get(id), item);
          continue;
        }
        if (id !== null) byId.set(id, item);
        out.push(item);
      }
    }
    return out;
  };
  if (sorted.some((p) => Array.isArray(p.value.entities))) raw.entities = concat('entities');
  if (sorted.some((p) => Array.isArray(p.value.flows))) raw.flows = concat('flows');
  if (sorted.some((p) => Array.isArray(p.value.regions))) {
    const regions = new Map<string, unknown>();
    for (const p of sorted) {
      const list = p.value.regions;
      if (!Array.isArray(list)) continue;
      for (const r of list) {
        const id = isRecord(r) && typeof r.id === 'string' ? r.id : stable(r);
        if (!regions.has(id)) regions.set(id, r);
        else if (stable(regions.get(id)) === stable(r)) dropped++;
        else conflict(`regions[${id}]`, regions.get(id), r);
      }
    }
    raw.regions = [...regions.values()];
  }
  if (dropped) notes.push({ code: 'duplicateDropped', count: dropped });
  if (broken.length) notes.push({ code: 'conflict', count: new Set(broken).size, detail: [...new Set(broken)].join(', ') });
  const conflicts = [...valueConflicts.values()];
  if (conflicts.length) notes.push({ code: 'conflictDrafted', count: conflicts.length, detail: conflicts.map((c) => c.path).slice(0, 20).join(', ') });
  return { raw, notes, conflicts };
}
/* ---------- 3. Normalize the shape (never invent facts) ---------- */

type Shape = Record<string, z.ZodType>;
const optionShapes: Map<string, Shape> = new Map(
  Entity.options.map((o) => [String((o.shape.kind as z.ZodLiteral<string>).value), o.shape as unknown as Shape]),
);
/** Bilingual fields per kind, read from the schema so this never drifts from src/data/schema.ts. */
const LTEXT_FIELDS: Map<string, string[]> = new Map(
  [...optionShapes].map(([kind, shape]) => [kind, Object.keys(shape).filter((k) => shape[k] === LText || (shape[k] instanceof z.ZodOptional && (shape[k] as z.ZodOptional<z.ZodType>).unwrap() === LText))]),
);
const NUMBER_FIELDS: Map<string, string[]> = new Map(
  [...optionShapes].map(([kind, shape]) => [kind, Object.keys(shape).filter((k) => shape[k] instanceof z.ZodNumber || (shape[k] instanceof z.ZodOptional && (shape[k] as z.ZodOptional<z.ZodType>).unwrap() instanceof z.ZodNumber))]),
);
/** §3.7 world/type per kind, as used by the built-in sample. */
const WORLD_TYPE: Map<string, { world: string; type: string }> = new Map(
  samplePack.entities.map((e) => [e.kind, { world: e.world, type: e.type }] as const).reverse(),
);
const ILLUSTRATED = new Set(['customer', 'product']);

/** "x" → {ja:"x", en:"x"}; {ja} → {ja, en: ja}. Returns the value unchanged when it is not fixable. */
function toLText(v: unknown): { value: unknown; fixed: boolean } {
  if (typeof v === 'string' && v.trim()) return { value: { ja: v, en: v }, fixed: true };
  if (isRecord(v)) {
    const ja = typeof v.ja === 'string' && v.ja.trim() ? v.ja : null;
    const en = typeof v.en === 'string' && v.en.trim() ? v.en : null;
    if (ja && !en) return { value: { ja, en: ja }, fixed: true };
    if (en && !ja) return { value: { ja: en, en }, fixed: true };
  }
  return { value: v, fixed: false };
}

const NUMERIC_TEXT = /^\s*-?[\d,]+(\.\d+)?\s*$/;
const hueOf = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

/** The pack without per-entity validation (each entity is checked on its own, as verifyPack does). */
const PackShell = CustomerPack.omit({ entities: true }).extend({ entities: z.array(z.unknown()) });

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

export function normalizePack(input: Record<string, unknown>, now: Date = new Date(), conflicts: readonly MergeConflict[] = []): { pack: Record<string, unknown>; notes: Note[] } {
  const counts = new Map<NoteCode, number>();
  const bump = (code: NoteCode, n = 1) => counts.set(code, (counts.get(code) ?? 0) + n);
  // D-57: a model writes null for "unknown"; where the schema has no null, it means the field was left out.
  const nullPaths: string[] = [];
  const dropNulls = (schema: z.ZodType, value: unknown, at: string) => {
    const r = dropRejectedNulls(schema, value);
    nullPaths.push(...r.dropped.map((p) => `${at}${p.map((k) => (typeof k === 'number' ? `[${k}]` : `.${k}`)).join('')}`.replace(/^\./, '')));
    return r.value;
  };
  const pack = structuredClone(dropNulls(PackShell, input, '')) as Record<string, unknown>;
  // An entity written as null is an entity left out (the list item itself, which PackShell's unknown[] accepts).
  if (Array.isArray(pack.entities)) {
    pack.entities = pack.entities.flatMap((e, i) => {
      if (e !== null) return [e];
      nullPaths.push(`entities[${i}]`);
      return [];
    });
  }
  if (Array.isArray(pack.entities)) pack.entities = pack.entities.map((e, i) => dropNulls(Entity, e, `entities[${i}]`));
  if (isRecord(pack.extensions)) {
    const ext = pack.extensions;
    for (const [key, schema] of Object.entries(EXTENSION_SCHEMAS)) {
      if (ext[key] === null) {
        delete ext[key];
        nullPaths.push(`extensions.${key}`);
      } else if (ext[key] !== undefined) ext[key] = dropNulls(schema, ext[key], `extensions.${key}`);
    }
  }
  if (nullPaths.length) bump('nullDropped', nullPaths.length);
  const fixLText = (obj: Record<string, unknown>, key: string) => {
    if (!(key in obj)) return;
    const r = toLText(obj[key]);
    if (r.fixed) {
      obj[key] = r.value;
      bump('langFilled');
    }
  };

  if (isRecord(pack.company)) {
    fixLText(pack.company, 'name');
    fixLText(pack.company, 'industry');
  }
  if (!('isSample' in pack)) {
    pack.isSample = false;
    bump('isSampleDefaulted');
  }
  if (!Array.isArray(pack.regions)) {
    pack.regions = [];
    bump('regionsDefaulted');
  }
  if (!Array.isArray(pack.flows)) {
    pack.flows = [];
    bump('flowsDefaulted');
  }
  if (!Array.isArray(pack.entities)) pack.entities = [];
  if (typeof pack.packId !== 'string' || !pack.packId.trim()) {
    const company = isRecord(pack.company) && isRecord(pack.company.name) ? String(pack.company.name.en ?? '') : '';
    const date = now.toISOString().slice(0, 10).replace(/-/g, '');
    pack.packId = ['import', slug(company), date].filter(Boolean).join('-');
    bump('packIdGenerated');
  }
  for (const r of pack.regions as unknown[]) if (isRecord(r)) fixLText(r, 'name');
  if (isRecord(pack.optimization)) fixLText(pack.optimization, 'period');

  for (const e of pack.entities as unknown[]) {
    if (!isRecord(e) || typeof e.kind !== 'string') continue;
    const kind = e.kind;
    const wt = WORLD_TYPE.get(kind);
    if (wt && (e.world === undefined || e.type === undefined)) {
      e.world ??= wt.world;
      e.type ??= wt.type;
      bump('worldTypeFilled');
    }
    for (const key of LTEXT_FIELDS.get(kind) ?? []) fixLText(e, key);
    for (const key of NUMBER_FIELDS.get(kind) ?? []) {
      const v = e[key];
      if (typeof v === 'string' && NUMERIC_TEXT.test(v)) {
        e[key] = Number(v.replace(/,/g, ''));
        bump('numberParsed');
      }
    }
    if (!Array.isArray(e.sourceIds)) {
      // One id written without its list is kept; anything else becomes the empty list (verify then asks for sources).
      e.sourceIds = typeof e.sourceIds === 'string' && e.sourceIds.trim() ? [e.sourceIds] : [];
      bump('sourceIdsAdded');
    }
    if (e.classification === undefined) {
      e.classification = 'internal';
      bump('classificationDefaulted');
    }
    if (e.author === undefined) {
      e.author = 'ai';
      bump('authorDefaulted');
    }
    if (ILLUSTRATED.has(kind) && e.illustration === undefined && typeof e.id === 'string') {
      e.illustration = { motif: 'generic', hue: hueOf(e.id) };
      bump('illustrationFilled');
    }
  }
  for (const f of pack.flows as unknown[]) {
    if (isRecord(f) && typeof f.valueT === 'string' && NUMERIC_TEXT.test(f.valueT)) {
      f.valueT = Number(f.valueT.replace(/,/g, ''));
      bump('numberParsed');
    }
  }
  // Keys of the pack only; the part marker is not part of the schema.
  delete pack.part;

  // D-59: values in another notation than the schema's, and the shapes the Copilot prompt can be read as.
  const repaired: string[] = [];
  const dropped: string[] = [];
  const record = (at: string, fixes: ShapeFix[]) => {
    for (const f of fixes) {
      const where = `${at}${f.path.map((k) => (typeof k === 'number' ? `[${k}]` : `.${k}`)).join('')}`.replace(/^\./, '');
      if (f.kind === 'empty' || f.kind === 'partialDate') dropped.push(`${where}=${JSON.stringify(f.from)}`);
      else repaired.push(`${where} (${f.kind})`);
    }
  };
  if (isRecord(pack.extensions)) repaired.push(...extensionNotation(pack.extensions));
  const shell = repairModelShape(PackShell, pack, { bilingual: true });
  if (shell.fixes.length) {
    Object.assign(pack, shell.value as Record<string, unknown>);
    record('', shell.fixes);
  }
  pack.entities = (pack.entities as unknown[]).map((e, i) => {
    const r = repairModelShape(Entity, e, { bilingual: true });
    record(`entities[${i}]`, r.fixes);
    return r.value;
  });
  if (isRecord(pack.extensions)) {
    const ext = pack.extensions;
    const schemas: [string, z.ZodType][] = [...Object.entries(EXTENSION_SCHEMAS), ['brand', BrandProfile]];
    for (const [key, schema] of schemas) {
      if (ext[key] === undefined) continue;
      const r = repairModelShape(schema, ext[key], { bilingual: key === 'brand' });
      record(`extensions.${key}`, r.fixes);
      ext[key] = r.value;
    }
    dropped.push(...unknownCollectionSections(ext));
  }
  const renamed = normalizeEntityIds(pack);
  const foreground = addBrandForeground(pack);
  const inferred = inferDrafts(pack, now, conflicts);
  if (repaired.length) bump('shapeRepaired', repaired.length);
  if (renamed.length) bump('idNormalized', renamed.length);
  if (dropped.length) bump('valueDropped', dropped.length);
  if (foreground) bump('brandForegroundAdded');
  if (inferred.length) bump('draftInferred', inferred.length);
  const details: Partial<Record<NoteCode, string[]>> = {
    nullDropped: nullPaths, shapeRepaired: repaired, idNormalized: renamed, valueDropped: dropped, brandForegroundAdded: foreground ? [foreground] : [], draftInferred: inferred,
  };
  const order: NoteCode[] = ['packIdGenerated', 'isSampleDefaulted', 'regionsDefaulted', 'flowsDefaulted', 'nullDropped', 'valueDropped', 'langFilled', 'numberParsed', 'shapeRepaired', 'idNormalized', 'brandForegroundAdded', 'draftInferred', 'worldTypeFilled', 'sourceIdsAdded', 'classificationDefaulted', 'authorDefaulted', 'illustrationFilled'];
  return { pack, notes: order.filter((c) => counts.has(c)).map((code) => ({
    code, count: counts.get(code)!, ...(details[code]?.length ? { detail: details[code].slice(0, 20).join(', ') } : {}),
  })) };
}

/**
 * D-60: what the schema still rejects after the shape repair is replaced by an inferred draft (inferModelDrafts), and
 * every PART conflict keeps its first value; both are recorded in extensions.importDrafts (with the earlier ones of a
 * re-imported pack) so a person confirms them. Returns "path: original→value" per inferred draft.
 */
function inferDrafts(pack: Record<string, unknown>, now: Date, conflicts: readonly MergeConflict[]): string[] {
  const at = now.toISOString().slice(0, 10);
  const items: ImportDraftsExtension['items'] = conflicts.map((c) => ({
    path: c.path, kind: 'conflict', value: c.kept, alternatives: c.alternatives, reason: 'firstRead', confidence: 'low', at,
  }));
  const shown: string[] = [];
  const where = (base: string, path: (string | number)[]) => `${base}${path.map((k) => (typeof k === 'number' ? `[${k}]` : `.${k}`)).join('')}`.replace(/^\./, '');
  const infer = (schema: z.ZodType, value: unknown, base: string) => {
    const r = inferModelDrafts(schema, value);
    for (const d of r.drafts) {
      const path = where(base, d.path);
      items.push({ path, kind: d.kind, original: d.from, value: d.to, reason: d.reason, confidence: d.confidence, at });
      shown.push(`${path}: ${JSON.stringify(d.from)}→${JSON.stringify(d.to)}`);
    }
    return r.value;
  };
  Object.assign(pack, infer(PackShell, pack, '') as Record<string, unknown>);
  pack.entities = (pack.entities as unknown[]).map((e, i) => infer(Entity, e, `entities[${isRecord(e) && typeof e.id === 'string' ? e.id : i}]`));
  if (isRecord(pack.extensions)) {
    const ext = pack.extensions;
    const schemas: [string, z.ZodType][] = [...Object.entries(EXTENSION_SCHEMAS).filter(([key]) => key !== 'importDrafts'), ['brand', BrandProfile]];
    for (const [key, schema] of schemas) if (ext[key] !== undefined) ext[key] = infer(schema, ext[key], `extensions.${key}`);
  }
  if (items.length) {
    const ext = isRecord(pack.extensions) ? pack.extensions : (pack.extensions = {});
    const earlier = ImportDraftsExtension.safeParse(ext.importDrafts);
    ext.importDrafts = { items: [...(earlier.success ? earlier.data.items : []), ...items] };
  }
  return shown;
}

/**
 * The Copilot prompt asks for evidence on "each metrics and laborCostPerHourJpy"; a model may write it as one object
 * beside the numbers. Moved to where the schema keeps it (laborCostEvidence, evidence per metric field); nothing is added.
 */
function extensionNotation(ext: Record<string, unknown>): string[] {
  const changes: string[] = [];
  const wf = ext.workflow;
  if (!isRecord(wf)) return changes;
  const labor = wf.laborCostPerHourJpy;
  if (isRecord(labor) && typeof labor.value === 'number') {
    if (wf.laborCostEvidence === undefined && labor.evidence !== undefined) wf.laborCostEvidence = labor.evidence;
    wf.laborCostPerHourJpy = labor.value;
    changes.push('extensions.workflow.laborCostPerHourJpy (evidence)');
  }
  (Array.isArray(wf.stages) ? wf.stages : []).forEach((stage, i) => {
    if (!isRecord(stage)) return;
    const metrics: [string, unknown][] = [['asIs', stage.asIs], ['toBe.metrics', isRecord(stage.toBe) ? stage.toBe.metrics : undefined]];
    for (const [at, m] of metrics) {
      if (!isRecord(m) || !isRecord(m.evidence) || typeof m.evidence.status !== 'string') continue;
      const single = m.evidence;
      const fields = METRIC_FIELDS.filter((f) => m[f] !== undefined);
      if (!fields.length) continue;
      m.evidence = Object.fromEntries(fields.map((f) => [f, structuredClone(single)]));
      changes.push(`extensions.workflow.stages[${i}].${at}.evidence (evidence)`);
    }
  });
  return changes;
}

/** Sections the app has no place for (e.g. "okr" reported out of diligence) are left out instead of failing the pack. */
function unknownCollectionSections(ext: Record<string, unknown>): string[] {
  const c = ext.collection;
  if (!isRecord(c) || !Array.isArray(c.sections)) return [];
  const known = new Set<string>([...COLLECTION_SECTIONS, ...LEGACY_COLLECTION_SECTIONS]);
  const out: string[] = [];
  c.sections = c.sections.filter((s, i) => {
    if (!isRecord(s) || typeof s.key !== 'string' || known.has(s.key)) return true;
    out.push(`extensions.collection.sections[${i}]=${JSON.stringify(s.key)}`);
    return false;
  });
  return out;
}

const ENTITY_ID = /^[a-z]+-[a-z0-9-]+$/;
const isPairText = (v: Record<string, unknown>) => Object.keys(v).length > 0 && Object.keys(v).every((k) => k === 'ja' || k === 'en');

/**
 * Ids in another notation ("KPI-01", "kpi_01", "Ｋ１") become the schema's lowercase-hyphen form, and every reference
 * to the old id (entity fields, flows, optimization, extensions) follows, so no reference is cut. Display text and the
 * own ids of extension items are left alone. Returns "old→new" per renamed entity.
 */
function normalizeEntityIds(pack: Record<string, unknown>): string[] {
  const entities = (pack.entities as unknown[]).filter(isRecord);
  const taken = new Set<string>([
    ...entities.map((e) => e.id).filter((id): id is string => typeof id === 'string' && ENTITY_ID.test(id)),
    ...(Array.isArray(pack.regions) ? pack.regions : []).filter(isRecord).map((r) => r.id).filter((id): id is string => typeof id === 'string'),
  ]);
  const renames = new Map<string, string>();
  for (const e of entities) {
    if ((typeof e.id !== 'string' && typeof e.id !== 'number') || typeof e.kind !== 'string' || !/^[a-z]+$/.test(e.kind)) continue;
    const old = String(e.id);
    if (ENTITY_ID.test(old)) continue;
    let next = renames.get(old);
    if (!next) {
      const body = old.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      const base = ENTITY_ID.test(body) ? body : `${e.kind}-${body && body !== e.kind ? body : 'item'}`;
      next = base;
      for (let n = 2; taken.has(next); n++) next = `${base}-${n}`;
      taken.add(next);
      renames.set(old, next);
    }
    e.id = next;
  }
  if (!renames.size) return [];
  const rewrite = (v: unknown): unknown => {
    if (typeof v === 'string') return renames.get(v) ?? v;
    if (Array.isArray(v)) return v.map(rewrite);
    if (!isRecord(v) || isPairText(v)) return v;
    for (const [k, x] of Object.entries(v)) if (k !== 'id') v[k] = rewrite(x);
    return v;
  };
  for (const key of ['entities', 'flows', 'optimization', 'extensions'] as const) if (pack[key] !== undefined) pack[key] = rewrite(pack[key]);
  return [...renames].map(([a, b]) => `${a}→${b}`);
}

/** FR-060: a brand colour too light for text gets the darker brand foreground the app would apply (as `bas build` does). */
function addBrandForeground(pack: Record<string, unknown>): string | null {
  const brand = isRecord(pack.extensions) && isRecord(pack.extensions.brand) ? pack.extensions.brand : null;
  if (!brand || typeof brand.primary !== 'string' || !isHex(brand.primary)) return null;
  const primary = normalizeHex(brand.primary);
  if (contrastRatio(primary, LIGHT_BG) >= CONTRAST_TEXT) return null;
  if (typeof brand.foreground === 'string' && isHex(brand.foreground) && contrastRatio(normalizeHex(brand.foreground), LIGHT_BG) >= CONTRAST_TEXT) return null;
  const fg = ensureContrast(primary, LIGHT_BG, CONTRAST_TEXT);
  brand.foreground = fg;
  return `${primary}→${fg}`;
}

/* ---------- 4. Summary for the human check (FR-304) ---------- */

export function summarize(pack: Record<string, unknown>): PackSummary {
  const entities = (Array.isArray(pack.entities) ? pack.entities : []).filter(isRecord);
  const byKind: Partial<Record<EntityKind, number>> = {};
  for (const e of entities) {
    if (typeof e.kind === 'string') byKind[e.kind as EntityKind] = (byKind[e.kind as EntityKind] ?? 0) + 1;
  }
  const company = isRecord(pack.company) ? pack.company : {};
  const ltext = (v: unknown) => (LText.safeParse(v).success ? (v as z.infer<typeof LText>) : null);
  const brand = isRecord(pack.extensions) && isRecord(pack.extensions.brand) ? pack.extensions.brand : null;
  return {
    company: { name: ltext(company.name), industry: ltext(company.industry) },
    isSample: pack.isSample === true,
    byKind,
    entities: entities.length,
    internal: entities.filter((e) => e.classification === 'internal').length,
    shareable: entities.filter((e) => e.classification === 'shareable').length,
    people: byKind.person ?? 0,
    regions: Array.isArray(pack.regions) ? pack.regions.length : 0,
    flows: Array.isArray(pack.flows) ? pack.flows.length : 0,
    hasOptimization: isRecord(pack.optimization),
    hasBrand: brand !== null,
    hasLogo: brand !== null && isRecord(brand.logo),
  };
}

/* ---------- 5. The whole pipeline ---------- */

const TEXT_EXT = /\.(json|txt|md|markdown)$/i;

/** Files the import can read: JSON or text (a saved Copilot answer). Office/PDF files go to Copilot, not here. */
export function isReadableFile(name: string, type: string): boolean {
  return TEXT_EXT.test(name) || type.startsWith('text/') || type === 'application/json';
}

export function analyzeImport(docs: InputDoc[], rejected: FileReport[] = [], now: Date = new Date()): ImportAnalysis {
  const files: FileReport[] = [...rejected];
  const parts: Part[] = [];
  const reports: ReportImport[] = [];
  const reportFiles: string[] = [];
  const relaxedFiles: string[] = [];
  let order = 1000;
  for (const doc of docs) {
    const { values, errors, relaxed } = extractJson(doc.text);
    if (relaxed) relaxedFiles.push(doc.name);
    const enc = doc.encoding && doc.encoding !== 'utf-8' ? { encoding: doc.encoding } : {};
    const docParts = values.map((v) => toPart(v, order++)).filter((p): p is Part => p !== null);
    // FR-321: a Markdown business report without JSON is read as a decision report.
    const report = docParts.length ? null : parseDecisionReport(doc.name, doc.text, now.toISOString().slice(0, 10));
    if (report) {
      reports.push(report);
      reportFiles.push(doc.name);
      parts.push({ order: order++, total: null, label: null, value: report.part });
      files.push({ name: doc.name, status: 'used', fragments: 1, ...enc });
      continue;
    }
    parts.push(...docParts);
    if (errors.length && !docParts.length) files.push({ name: doc.name, status: 'parseError', fragments: 0, detail: errors.join('\n'), ...enc });
    else if (!docParts.length) files.push({ name: doc.name, status: 'unrecognized', fragments: 0, ...enc });
    else files.push({ name: doc.name, status: 'used', fragments: docParts.length, ...(errors.length ? { detail: errors.join('\n') } : {}), ...enc });
  }
  if (!parts.length) return { files, notes: [], pack: null, verify: null, summary: null, canImport: false };
  const merged = mergeParts(parts);
  const reportNotes: Note[] = relaxedFiles.length ? [{ code: 'jsonRelaxed', count: relaxedFiles.length, detail: relaxedFiles.join(', ') }] : [];
  if (reports.length) {
    reportNotes.push({ code: 'reportRead', count: reports.length, detail: reportFiles.join(', ') });
    if (reports.length > 1 && isRecord(merged.raw.extensions)) {
      // One decision report per pack: the last one read is used as a draft and the others are kept beside it (D-60).
      const kept = reports[reports.length - 1]!.report;
      merged.raw.extensions.decisionReport = kept;
      const conflict = { path: 'extensions.decisionReport', kept: { title: kept.title, file: reportFiles[reports.length - 1] }, alternatives: reports.slice(0, -1).map((r, i) => ({ title: r.report.title, file: reportFiles[i] })) };
      merged.conflicts.push(conflict);
      const note = merged.notes.find((n) => n.code === 'conflictDrafted');
      if (note) { note.count++; note.detail = `${note.detail}, ${conflict.path}`; }
      else merged.notes.push({ code: 'conflictDrafted', count: 1, detail: conflict.path });
    }
    const company = reports.find((r) => r.company)?.company;
    if (!('company' in merged.raw) && company) {
      merged.raw.company = company;
      reportNotes.push({ code: 'industryNotStated', count: 1 });
    }
  }
  const normalized = normalizePack(merged.raw, now, merged.conflicts);
  const verify = verifyPack(normalized.pack);
  const importErrors: Problem[] = [
    ...merged.notes.filter((n) => n.code === 'partMissing' || n.code === 'conflict').map((n): Problem => toProblem({
      severity: 'error', code: 'PARSE', path: 'parts',
      cause: n.code === 'partMissing' ? T('partMissing: {detail}', { detail: n.detail ?? '' }) : T('conflict: {detail}', { detail: n.detail ?? '' }),
      action: T('Provide every PART with readable numbering. Do not import an incomplete answer.'),
    })),
    ...files.filter((f) => f.status === 'used' && f.detail).map((f): Problem => toProblem({
      severity: 'error', code: 'PARSE', path: f.name,
      cause: { en: f.detail!, ja: `JSON として読めません: ${f.detail}` },
      action: T('Correct the malformed JSON block; valid blocks alone may omit required data.'),
    })),
  ];
  verify.problems.push(...importErrors);
  if (importErrors.length) verify.ok = false;
  return {
    files,
    notes: [...merged.notes, ...reportNotes, ...normalized.notes],
    pack: normalized.pack,
    verify,
    summary: summarize(normalized.pack),
    canImport: verify.ok,
    ...(reports.length ? { reports: reports.map((r, i) => ({ name: reportFiles[i]!, report: r.report })) } : {}),
  };
}

/* ---------- 6. The pack as it will be stored: merged into the company's shared layer (FR-346) ---------- */

const problemKey = (p: Problem) => [p.code, p.entityId ?? '', p.path, p.cause].join('|').replace(/\[\d+\]/g, '[]');

/**
 * Errors the merge into the company's shared data would introduce: the incoming pack is checked on its own, but the
 * project then shows the composed pack (e.g. 'keep' retains an optimization input sized for fewer regions). Errors
 * that the incoming pack or the existing shared data already had are not counted here.
 */
export function composedImportProblems(existing: CompanyLayer | null, pack: Record<string, unknown>, policy: CompanyMergePolicy): Problem[] {
  if (!existing) return [];
  const { company, project } = splitPack(pack);
  const composed = verifyPack(composePack(mergeCompanyLayers(existing, company, policy), project));
  if (composed.ok) return [];
  const shared = verifyPack(composePack(existing, { packId: pack.packId, company: pack.company, isSample: pack.isSample, regions: [], entities: [], flows: [] }));
  const known = new Set([...verifyPack(pack).problems, ...shared.problems].map(problemKey));
  return composed.problems.filter((p) => p.severity === 'error' && !known.has(problemKey(p)));
}

/* ---------- 7. Prompt back to Copilot with the problems (closing the loop) ---------- */

const FIX_INTRO = {
  ja: [
    'Business Analytics Studio（BAS）で、あなたが出力したProjectパックを検査したところ、次の問題が見つかりました。',
    '直し方のルール:',
    '- 問題のある項目だけを直し、それ以外の項目は変えないでください。',
    '- 承認済みの資料・公開Webの出典だけを使い、根拠のない値は作らないでください。必須の値や参照先が見つからない場合は、そのエンティティと、それに依存して成立しないエンティティも除外し、extensions.collection に不足と次の取得方法を記録してください。必須の参照を空にしてはいけません。',
    '- 修正後のProjectパック全体を前回と同じ方法で出し直してください（pack.json を含む zip。ファイルを作れない場合は ```json のコードブロックで、40 エンティティを超えるときは PART k/N に分割）。',
    '- 最後に、何を直したかを 1 行ずつ箇条書きで示してください。',
  ],
  en: [
    'Business Analytics Studio (BAS) checked the Project pack you produced and found the problems below.',
    'Rules for the fix:',
    '- Change only the items with a problem; leave every other item as it is.',
    '- Use only approved material and public web sources; never invent values. If a required value or reference cannot be sourced, omit that entity and dependent entities that can no longer be valid. Record the gaps and next actions in extensions.collection; never leave required references empty.',
    '- Output the whole corrected pack again the same way as before (a zip with pack.json; if you cannot create files, ```json code blocks split into PART k/N above 40 entities).',
    '- Finish with a bullet list of what you changed, one line per fix.',
  ],
} as const;

export function buildFixPrompt(problems: Problem[], lang: 'ja' | 'en'): string {
  const errors = problems.filter((p) => p.severity === 'error' && !p.dependsOn);
  const shown = errors.slice(0, FIX_PROMPT_MAX_PROBLEMS);
  const head = lang === 'ja'
    ? `問題（${errors.length} 件${errors.length > shown.length ? `。先頭の ${shown.length} 件` : ''}）:`
    : `Problems (${errors.length}${errors.length > shown.length ? `; the first ${shown.length}` : ''}):`;
  const lines = shown.map((p, i) => [
    `${i + 1}. [${p.code}] ${p.path}${p.entityId ? ` (${p.entityId})` : ''}`,
    `   cause: ${p.cause}`,
    `   action: ${p.action}`,
  ].join('\n'));
  return appendAiPromptSuffix([...FIX_INTRO[lang], '', head, ...lines].join('\n'));
}
