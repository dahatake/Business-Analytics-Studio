import { BA_LISTS, BusinessAnalysisExtension, RequirementEvidenceExtension, sanitizeBusinessAnalysis, type BaList, type ProcessMining } from '../../data/extensionSchemas.ts';
import { loaded } from '../../data/pack.ts';
import { createScopedStore } from '../../state/projects.ts';
import { effectiveWorkflow, useProcessEdits } from '../process/store.ts';
import { demoBusinessAnalysis } from './demo.ts';

/**
 * FR-402: the business analysis data as this project works on it. A person's edits (capabilities, risks, decisions,
 * journeys, stakeholders) and an imported event log's summary are the project's work, so they live in a scoped store
 * exported with the project file and never overwrite the pack. Absent = the pack's `extensions.businessAnalysis`
 * (or the demo data for the sample pack).
 */
export interface StoredBa {
  data: unknown;
  /** The pack the edit started from; a different pack means the pack was replaced after editing. */
  basePackId: string;
  at: string;
}

export const BA_STORE = 'bizanalysis.data';
export const useBaEdits = createScopedStore<StoredBa | null>(BA_STORE, () => null);

export type BaOrigin = 'edited' | 'pack' | 'demo' | 'none';
export type Ba = BusinessAnalysisExtension;
export const EMPTY_BA: Ba = {};

/** The ids the data may point at: the pack's entities, the project's process steps and the pack's user voices. */
export function knownIds() {
  const es = loaded.pack.entities;
  const of = (k: string) => new Set(es.filter((e) => e.kind === k).map((e) => e.id));
  const wf = effectiveWorkflow(useProcessEdits.getState().value).workflow;
  const ev = RequirementEvidenceExtension.safeParse(loaded.pack.extensions?.requirementEvidence);
  return {
    sourceIds: of('source'), issueIds: of('issue'), solutionIds: of('solution'), kpiIds: of('kpi'),
    ...(wf ? { stageIds: new Set(wf.stages.map((s) => s.id)) } : {}),
    ...(ev.success ? { evidenceIds: new Set(ev.data.items.map((e) => e.id)) } : {}),
  };
}

export function packBa(): Ba | null {
  const raw = loaded.pack.extensions?.businessAnalysis;
  if (raw !== undefined) return sanitizeBusinessAnalysis(raw, knownIds());
  return loaded.pack.isSample ? sanitizeBusinessAnalysis(demoBusinessAnalysis, knownIds()) : null;
}

/** The data shown: the project's edit when it still reads, else the pack's (a broken edit never breaks the screen). */
export function effectiveBa(stored: StoredBa | null): { data: Ba; origin: BaOrigin; stale: boolean } {
  if (stored) {
    const d = BusinessAnalysisExtension.safeParse(stored.data);
    if (d.success) return { data: sanitizeBusinessAnalysis(d.data, knownIds()) ?? EMPTY_BA, origin: 'edited', stale: stored.basePackId !== loaded.pack.packId };
  }
  const pack = packBa();
  if (!pack) return { data: EMPTY_BA, origin: 'none', stale: false };
  return { data: pack, origin: loaded.pack.extensions?.businessAnalysis !== undefined ? 'pack' : 'demo', stale: false };
}

export function saveBa(data: Ba) {
  useBaEdits.getState().set({ data, basePackId: loaded.pack.packId, at: new Date().toISOString() });
}

/* ---------- Pure edits ---------- */

type Item = Record<string, unknown>;
const keyOf = (list: BaList, x: Item) => String(list === 'processes' ? x.stageId : x.id);

/** Adds or replaces one item (matched by id, or by stageId for process attributes). */
export function upsertItem(data: Ba, list: BaList, item: Item): Ba {
  const items = [...((data[list] ?? []) as Item[])];
  const i = items.findIndex((x) => keyOf(list, x) === keyOf(list, item));
  if (i < 0) items.push(item); else items[i] = item;
  return { ...data, [list]: items } as Ba;
}

export function removeItem(data: Ba, list: BaList, id: string): Ba {
  const items = ((data[list] ?? []) as Item[]).filter((x) => keyOf(list, x) !== id);
  // Children of a removed capability move up one level instead of pointing at nothing.
  const fixed = list === 'capabilities' ? items.map((x) => (x.parentId === id ? (({ parentId: _p, ...rest }) => rest)(x) : x)) : items;
  return { ...data, [list]: fixed } as Ba;
}

export function setMining(data: Ba, mining: ProcessMining | null): Ba {
  const { processMining: _old, ...rest } = data;
  return mining ? { ...rest, processMining: mining } : rest;
}

/** A free id with the prefix that the other items of the list do not use. */
export function freeId(data: Ba, list: BaList, prefix: string): string {
  const used = new Set(((data[list] ?? []) as Item[]).map((x) => keyOf(list, x)));
  let n = used.size + 1;
  while (used.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

export const countItems = (data: Ba) => BA_LISTS.reduce((n, k) => n + ((data[k] ?? []) as unknown[]).length, 0) + (data.processMining ? 1 : 0);
