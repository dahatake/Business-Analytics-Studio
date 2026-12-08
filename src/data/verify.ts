import { z } from 'zod';
import { CustomerPack, Entity, type EntityKind } from './schema.ts';
import { BrandProfile, parseBrand } from '../modules/ops/brand.ts';
import { T, zodCauseJa, zodMessageJa, type Msg } from './messages.ts';
import { CONTRAST_TEXT, contrastRatio, ensureContrast, isHex, LIGHT_BG, normalizeHex } from '../modules/ops/color.ts';
import { CollectionReport, COLLECTION_SECTIONS, collectionPresence, LATER_COLLECTION_SECTIONS, LEGACY_COLLECTION_SECTIONS } from './collection.ts';
import { AiPlatformExtension, ArchitectureExtension, BA_LISTS, BusinessAnalysisExtension, CoreObjectExtension, DecisionReportExtension, DelayCostExtension, EngagementsExtension, ExternalLinksExtension, GlossarySchema, hasEngagementContext, ImportDraftsExtension, OkrExtension, RequirementEvidenceExtension, WorkflowExtension } from './extensionSchemas.ts';
import { PackCatalog } from '../modules/usecases/catalogSchema.ts';
import { CompanyAnchorVersionSchema, anchorEvidenceChecks, anchorFreshness } from './companyAnchor.ts';
import { CompanyAlignmentSnapshotSchema, assessAlignment } from '../modules/project/companyAlignment.ts';

/**
 * FR-127 / FR-303 verify: acceptance check of a Project pack. Pure (no file access) so the CLI, build's self-correction
 * and the in-app import (FR-302) run the same rules.
 * Every problem carries a cause and the next action. FR-102 partial disabling itself lives in src/data/pack.ts.
 */
export type ProblemCode =
  | 'PARSE' | 'SCHEMA' | 'ENTITY_SCHEMA' | 'DUPLICATE_ID' | 'DANGLING_REF' | 'MISSING_SOURCE' | 'SOURCE_KIND'
  | 'BRAND_SCHEMA' | 'BRAND_CONTRAST' | 'INTERNAL' | 'EXTENSION_SCHEMA' | 'COLLECTION' | 'OPTIMIZATION' | 'DRAFT';

export interface Problem {
  severity: 'error' | 'warning';
  code: ProblemCode;
  /** JSON path, e.g. entities[3].sourceIds */
  path: string;
  /** Entity id when the problem belongs to one entity. */
  entityId?: string;
  /** Set when the problem disappears once another (disabled) item is fixed. */
  dependsOn?: string;
  cause: string;
  action: string;
  /** D-60: the same sentences in Japanese (messages.ts); absent only for text a schema supplies. */
  causeJa?: string;
  actionJa?: string;
}

/** A problem as verify.ts writes it: every sentence is a Msg built with T(), so it always carries its Japanese text. */
export type ProblemInput = Omit<Problem, 'cause' | 'action' | 'causeJa' | 'actionJa'> & { cause: Msg; action: Msg };

/** Turns what verify.ts wrote into a Problem (English for the CLI, Japanese for the import screen). */
export function toProblem({ cause, action, ...rest }: ProblemInput): Problem {
  return { ...rest, cause: cause.en, action: action.en, ...(cause.ja !== undefined ? { causeJa: cause.ja } : {}), ...(action.ja !== undefined ? { actionJa: action.ja } : {}) };
}

export interface VerifyResult {
  ok: boolean;
  problems: Problem[];
  stats: { entities: number; validEntities: number; internal: number; elapsedMs: number };
}

/** FR-115: fields holding numeric facts that need a source. Scores and coordinates of a site are included. */
export const NUMERIC_FACTS: Partial<Record<EntityKind, string[]>> = {
  site: ['capacityTPerMonth', 'lat', 'lon'],
  product: ['unitPriceJpy'],
  deal: ['valueJpy'],
  invoice: ['amountJpy'],
  issue: ['impact', 'feasibility'],
  solution: ['costJpy', 'annualBenefitJpy'],
  kpi: ['baseline', 'current', 'target'],
  initiative: ['progress'],
};

/** FR-114: reference fields and the kinds they must point to. */
export const REFERENCES: Partial<Record<EntityKind, Record<string, EntityKind[]>>> = {
  person: { siteId: ['site'] },
  product: { siteId: ['site'] },
  deal: { customerId: ['customer'], productIds: ['product'], ownerId: ['person'] },
  deliverable: { dealId: ['deal'] },
  invoice: { deliverableId: ['deliverable'] },
  issue: { causeIds: ['cause'], kpiIds: ['kpi'] },
  solution: { issueIds: ['issue'], kpiIds: ['kpi'] },
  kpi: { ownerId: ['person'] },
  initiative: { solutionId: ['solution'], dependsOn: ['initiative'], ownerId: ['person'] },
};

const zodIssues = (e: z.ZodError) => e.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');

/** Each pack extension and the schema its screen reads (also used by normalizePack to drop rejected nulls, D-57). */
export const EXTENSION_SCHEMAS: Record<string, z.ZodType> = {
  glossary: GlossarySchema, dataCatalog: PackCatalog,
  architecture: ArchitectureExtension, coreObject: CoreObjectExtension, collection: CollectionReport,
  workflow: WorkflowExtension, okr: OkrExtension, engagements: EngagementsExtension, requirementEvidence: RequirementEvidenceExtension,
    externalLinks: ExternalLinksExtension,
  decisionReport: DecisionReportExtension, delayCost: DelayCostExtension,
  aiPlatform: AiPlatformExtension,
  businessAnalysis: BusinessAnalysisExtension,
  companyAnchor: CompanyAnchorVersionSchema,
  companyAlignment: CompanyAlignmentSnapshotSchema,
  importDrafts: ImportDraftsExtension,
};

export function verifyPack(raw: unknown): VerifyResult {
  const t0 = performance.now();
  const problems: Problem[] = [];
  const add = (p: ProblemInput) => problems.push(toProblem(p));
  const done = (entities = 0, validEntities = 0, internal = 0): VerifyResult => ({
    ok: !problems.some((p) => p.severity === 'error'),
    problems,
    stats: { entities, validEntities, internal, elapsedMs: Math.round(performance.now() - t0) },
  });

  // reportInput: the Japanese message names the type received, as the English one does (D-60).
  const shell = CustomerPack.omit({ entities: true }).extend({ entities: z.array(z.unknown()) }).safeParse(raw, { reportInput: true } as never);
  if (!shell.success) {
    for (const i of shell.error.issues) {
      add({
        severity: 'error', code: 'SCHEMA', path: i.path.join('.') || '(root)', cause: { en: i.message, ja: zodMessageJa(i) },
        action: T('Fix this top-level field (see docs/pack.schema.json). The app cannot load this pack and starts with the built-in sample.'),
      });
    }
    return done();
  }
  const pack = shell.data;
  const valid: Entity[] = [];
  const indexOf = new Map<string, number>();
  const disabled = new Map<string, number>();
  pack.entities.forEach((candidate, index) => {
    const r = Entity.safeParse(candidate);
    const id = typeof (candidate as { id?: unknown })?.id === 'string' ? (candidate as { id: string }).id : undefined;
    if (!r.success) {
      if (id) disabled.set(id, index);
      add({
        severity: 'error', code: 'ENTITY_SCHEMA', path: `entities[${index}]`, ...(id ? { entityId: id } : {}),         cause: { en: zodIssues(r.error), ja: zodCauseJa(Entity, candidate) },
                action: T('Fix the listed fields. Until then the app disables only this item (FR-102); `bas build` self-correction can fill missing languages, ids and labels.'),
      });
      return;
    }
    if (indexOf.has(r.data.id)) {
      add({
        severity: 'error', code: 'DUPLICATE_ID', path: `entities[${index}].id`, entityId: r.data.id,
        cause: T('id "{id}" is already used by entities[{index}] (FR-114: ids must be unique).', { id: r.data.id, index: indexOf.get(r.data.id) ?? '' }),
        action: T('Give this item a unique id and update the references that mean it.'),
      });
      return;
    }
    indexOf.set(r.data.id, index);
    valid.push(r.data);
  });
  const byId = new Map(valid.map((e) => [e.id, e] as const));
  const regionIds = new Set(pack.regions.map((r) => r.id));
  /** A reference to an item disabled by its own error resolves once that item is fixed (one cause, not many). */
  const viaDisabled = (id: string | undefined): Pick<ProblemInput, 'dependsOn' | 'cause' | 'action'> | null => (id !== undefined && disabled.has(id) ? {
    dependsOn: `entities[${disabled.get(id)}]`,
    cause: T('"{id}" is entities[{index}], which is disabled by its own error.', { id, index: disabled.get(id) ?? '' }),
    action: T('Fix entities[{index}] first; this reference then resolves.', { index: disabled.get(id) ?? '' }),
  } : null);
  const checkSources = (ids: string[] | undefined, path: string) => {
    if (!ids?.length) {
      add({ severity: 'warning', code: 'MISSING_SOURCE', path, cause: T('Numeric pack data has no sourceIds (legacy packs remain supported).'), action: T('Collect the source ids for these numeric facts; do not invent them.') });
    }
    ids?.forEach((id, i) => {
      if (byId.get(id)?.kind !== 'source') add({ severity: 'error', code: 'SOURCE_KIND', path: `${path}[${i}]`, cause: T('"{id}" is not an existing source.', { id }), action: T('Use an existing source entity id.'), ...viaDisabled(id) });
    });
  };
  const seenRegions = new Set<string>();
  pack.regions.forEach((r, i) => {
    if (seenRegions.has(r.id) || byId.has(r.id)) add({ severity: 'error', code: 'DUPLICATE_ID', path: `regions[${i}].id`, cause: T('Region id "{id}" is not unique across regions and entities.', { id: r.id }), action: T('Give each region a unique id and update references.') });
    seenRegions.add(r.id);
  });

  for (const e of valid) {
    const i = indexOf.get(e.id)!;
    if (e.kind === 'source' && e.origin !== undefined) {
      if (!e.accessedDate || (e.origin === 'web' ? !e.url : !e.locator)) add({
        severity: 'error', code: 'ENTITY_SCHEMA', path: `entities[${i}]`, entityId: e.id,
        cause: T('A collected source needs accessedDate and a web URL or M365 locator.'),
        action: T('Keep the actual source URL/location and access date. Do not invent a publication date.'),
      });
    }
    const rec = e as unknown as Record<string, unknown>;
    for (const [field, kinds] of Object.entries(REFERENCES[e.kind] ?? {})) {
      const value = rec[field];
      // An absent single reference is an optional field left out (schema.ts), not a reference to "undefined".
      if (value === undefined || value === null) continue;
      const ids = Array.isArray(value) ? (value as string[]) : [value as string];
      ids.forEach((ref, j) => {
        const target = byId.get(ref);
        const path = Array.isArray(value) ? `entities[${i}].${field}[${j}]` : `entities[${i}].${field}`;
        if (!target) {
          add({ severity: 'error', code: 'DANGLING_REF', path, entityId: e.id, ...(disabled.has(ref) ? { dependsOn: `entities[${disabled.get(ref)}]` } : {}), cause: disabled.has(ref) ? T('"{id}" is entities[{index}], which is disabled by its own error.', { id: ref, index: disabled.get(ref) ?? '' }) : T('"{id}" does not exist in this pack.', { id: ref }), action: disabled.has(ref) ? T('Fix entities[{index}] first; this reference then resolves.', { index: disabled.get(ref) ?? '' }) : T('Point {field} to an existing {kinds} id, or remove the reference.', { field, kinds: kinds.join('/') }) });
        } else if (!kinds.includes(target.kind)) {
          add({ severity: 'error', code: 'DANGLING_REF', path, entityId: e.id, cause: T('"{id}" is a {kind}, but {field} needs a {kinds}.', { id: ref, kind: target.kind, field, kinds: kinds.join('/') }), action: T('Point {field} to a {kinds} id.', { field, kinds: kinds.join('/') }) });
        }
      });
    }
    if ((e.kind === 'customer' || e.kind === 'supplier') && !regionIds.has(e.regionId)) {
      add({ severity: 'error', code: 'DANGLING_REF', path: `entities[${i}].regionId`, entityId: e.id, cause: T('region "{id}" is not in regions.', { id: e.regionId }), action: T('Add the region to regions or use an existing region id.') });
    }
    e.sourceIds.forEach((s, j) => {
      const src = byId.get(s);
      if (!src) add({ severity: 'error', code: 'DANGLING_REF', path: `entities[${i}].sourceIds[${j}]`, entityId: e.id, cause: T('source "{id}" does not exist.', { id: s }), action: T('Add the source entity or remove the id.'), ...viaDisabled(s) });
      else if (src.kind !== 'source') add({ severity: 'error', code: 'SOURCE_KIND', path: `entities[${i}].sourceIds[${j}]`, entityId: e.id, cause: T('"{id}" is a {kind}, not a source.', { id: s, kind: src.kind }), action: T('sourceIds may only point to entities of kind "source".') });
    });
    const facts = NUMERIC_FACTS[e.kind];
    // FR-115: a number that is stated needs its source. A site or product without coordinates, capacity or price states none.
    const stated = (facts ?? []).filter((f) => rec[f] !== undefined);
    if (stated.length && e.sourceIds.length === 0) {
      add({
        severity: 'error', code: 'MISSING_SOURCE', path: `entities[${i}].sourceIds`, entityId: e.id,
        cause: T('numeric values ({fields}) have no source (FR-115).', { fields: stated.join(', ') }),
        action: T('Add the id of the source entity the numbers come from (research cache, report, or "sample").'),
      });
    }
    if (e.classification === 'internal') {
      add({
        severity: 'warning', code: 'INTERNAL', path: `entities[${i}]`, entityId: e.id,
        cause: T('classified internal (FR-117).'),
        action: T('Hidden for an external audience and excluded from AI prompts (D-2). Change to shareable only if the customer may see it.'),
      });
    }
  }
  pack.flows.forEach((f, j) => {
    checkSources(f.sourceIds, `flows[${j}].sourceIds`);
    for (const end of ['source', 'target'] as const) {
      const entity = byId.get(f[end]);
      if (!regionIds.has(f[end]) && (!entity || !['supplier', 'site', 'customer'].includes(entity.kind))) add({ severity: 'error', code: 'DANGLING_REF', path: `flows[${j}].${end}`, cause: T('"{id}" is not a supplier/site/customer/region.', { id: f[end] }), action: T('Use an existing supplier/site/customer/region id or remove the flow.'), ...viaDisabled(f[end]) });
    }
  });
  const opt = pack.optimization;
  if (opt) {
    checkSources(opt.sourceIds, 'optimization.sourceIds');
    const plants = new Set<string>();
    opt.plants.forEach((p, j) => {
      const site = byId.get(p.siteId);
      if (site?.kind !== 'site' || site.role !== 'plant') add({ severity: 'error', code: 'DANGLING_REF', path: `optimization.plants[${j}].siteId`, cause: T('"{id}" is not a plant site.', { id: p.siteId }), action: T('Use the id of an existing plant site.'), ...viaDisabled(p.siteId) });
      if (plants.has(p.siteId)) add({ severity: 'error', code: 'OPTIMIZATION', path: `optimization.plants[${j}]`, cause: T('Duplicate plant.'), action: T('List each plant once.') });
      plants.add(p.siteId);
    });
    if (opt.regionDemandT.length !== pack.regions.length) add({ severity: 'error', code: 'OPTIMIZATION', path: 'optimization.regionDemandT', cause: T('Demand length differs from regions length.'), action: T('Use exactly one demand per region, in regions order.') });
    for (const key of ['transportCostPerT', 'leadTimeDays', 'co2TransportPerT', 'currentAllocation'] as const) {
      if (opt[key].length !== opt.plants.length || opt[key].some((row) => row.length !== pack.regions.length)) add({ severity: 'error', code: 'OPTIMIZATION', path: `optimization.${key}`, cause: T('Matrix dimensions differ from plants × regions.'), action: T('Supply one row per plant and one column per region in the same order.') });
    }
  }

  for (const [key, schema] of Object.entries(EXTENSION_SCHEMAS)) {
    const raw = pack.extensions?.[key];
    if (raw === undefined) continue;
    const result = schema.safeParse(raw);
    if (!result.success) add({ severity: 'error', code: 'EXTENSION_SCHEMA', path: `extensions.${key}`, cause: { en: zodIssues(result.error), ja: zodCauseJa(schema, raw) }, action: T('Fix this extension using its documented structure; the screen would otherwise ignore invalid data.') });
  }
  const sourceRefs = (ids: string[] | undefined, path: string) => ids?.forEach((id, i) => {
    if (byId.get(id)?.kind !== 'source') add({ severity: 'error', code: 'SOURCE_KIND', path: `${path}[${i}]`, cause: T('"{id}" is not an existing source.', { id }), action: T('Use an existing source entity id.'), ...viaDisabled(id) });
  });
  const companyAnchor = CompanyAnchorVersionSchema.safeParse(pack.extensions?.companyAnchor);
  const alignment = CompanyAlignmentSnapshotSchema.safeParse(pack.extensions?.companyAlignment);
  if (alignment.success && !companyAnchor.success) add({
    severity: 'error', code: 'EXTENSION_SCHEMA', path: 'extensions.companyAlignment',
    cause: T('An alignment snapshot needs its company anchor snapshot.'),
    action: T('Include the company anchor used for the assessment.'),
  });
  if (companyAnchor.success) {
    const checks = anchorEvidenceChecks(companyAnchor.data.anchor);
    for (const result of checks.filter((entry) => entry.missing.length)) add({
      severity: 'warning', code: 'MISSING_SOURCE', path: `extensions.companyAnchor.anchor.${result.path}`,
      cause: T('The supplied excerpt does not contain: {items}.', { items: result.missing.join(', ') }),
      action: T('Compare the value, metric, period, unit and scope against the original source; an excerpt match alone is not proof.'),
    });
    const freshness = anchorFreshness(companyAnchor.data.anchor, new Date());
    if (freshness.stale || freshness.future) add({
      severity: 'warning', code: 'EXTENSION_SCHEMA', path: 'extensions.companyAnchor.anchor.asOf',
      cause: T('The company analysis is in the future, older than 30 days, or has a later refresh event.'),
      action: T('Review the company analysis before relying on it.'),
    });
    add({
      severity: 'warning', code: 'INTERNAL', path: 'extensions.companyAnchor',
      cause: T('The company analysis snapshot can contain internal sources, hypotheses and project records.'),
      action: T('Do not share this raw pack without reviewing the snapshot and obtaining the data owner’s permission.'),
    });
  }
  if (alignment.success && companyAnchor.success) {
    const sourceIds = valid.filter((entity) => entity.kind === 'source').map((entity) => entity.id);
    if (!alignment.data.alignments.length) add({
      severity: 'warning', code: 'EXTENSION_SCHEMA', path: 'extensions.companyAlignment.alignments',
      cause: T('The project has no alignment assessment.'),
      action: T('Ask the customer sponsor how the project supports an objective or obligation; generation is not blocked.'),
    });
    alignment.data.alignments.forEach((item, index) => {
      const result = assessAlignment(alignment.data.projectPurpose, companyAnchor.data, item, sourceIds);
      if (result.issues.length || result.outdated || item.status === 'draft' || result.kind === 'unaligned') add({
        severity: 'warning', code: 'EXTENSION_SCHEMA', path: `extensions.companyAlignment.alignments[${index}]`,
        cause: T('Alignment needs review: {items}.', { items: [...result.issues, ...(result.outdated ? ['outdated'] : []), ...(item.status === 'draft' ? ['draft'] : []), ...(result.kind === 'unaligned' ? ['unaligned'] : [])].join(', ') }),
        action: T('Review the evidence and company version with the customer; this warning does not block the pack.'),
      });
    });
  }
  const workflow = WorkflowExtension.safeParse(pack.extensions?.workflow);
  if (workflow.success) {
    const w = workflow.data;
    const stageIds = new Set(w.stages.map((s) => s.id));
    const partyIds = new Set((w.parties ?? []).map((p) => p.id));
    const phaseIds = new Set((w.phases ?? []).map((p) => p.id));
    const seenStageIds = new Set<string>();
    const dangling = (path: string, cause: Msg, action: Msg) => add({ severity: 'error', code: 'DANGLING_REF', path, cause, action });
    w.stages.forEach((s, i) => {
      const at = `extensions.workflow.stages[${i}]`;
      if (seenStageIds.has(s.id)) add({
        severity: 'error', code: 'DUPLICATE_ID', path: `${at}.id`,
        cause: T('Workflow stage id "{id}" is not unique.', { id: s.id }),
        action: T('Give each workflow stage a unique id and update the references.'),
      });
      seenStageIds.add(s.id);
      s.next.forEach((n, j) => {
        if (!stageIds.has(n)) dangling(`${at}.next[${j}]`, T('"{id}" is not a stage id.', { id: n }), T('Point next at an existing stage id, or name the team in handoffTo.'));
      });
      if (s.partyId && !partyIds.has(s.partyId)) dangling(`${at}.partyId`, T('"{id}" is not a party id.', { id: s.partyId }), T('Add the party to extensions.workflow.parties or name the lane in team.'));
      if (s.phaseId && !phaseIds.has(s.phaseId)) dangling(`${at}.phaseId`, T('"{id}" is not a phase id.', { id: s.phaseId }), T('Add the phase to extensions.workflow.phases or remove phaseId.'));
      if (s.toBe?.into && !stageIds.has(s.toBe.into)) dangling(`${at}.toBe.into`, T('"{id}" is not a stage id.', { id: s.toBe.into }), T('Point into at the stage that absorbs this one.'));
      [...s.inputs, ...s.outputs].forEach((a) => {
        if (typeof a === 'object' && 'partyId' in a && typeof a.partyId === 'string' && !partyIds.has(a.partyId)) dangling(`${at}.inputs/outputs`, T('"{id}" is not a party id.', { id: a.partyId }), T('Use an existing party id or omit partyId.'));
      });
      sourceRefs(s.sourceIds, `${at}.sourceIds`);
      // A stated number needs its source; an estimate is labelled as one and may stand without it.
      const stated = [s.asIs, s.toBe?.metrics].some((m) => m && m.basis !== 'estimate' && ['touchMinutes', 'waitHours', 'volumePerMonth', 'firstPassPct'].some((k) => (m as Record<string, unknown>)[k] !== undefined));
      if (stated && !s.sourceIds?.length && s.toBe?.basis !== 'hypothesis') add({ severity: 'warning', code: 'MISSING_SOURCE', path: `${at}.sourceIds`, cause: T('Step numbers are given without a source and are not marked as estimates.'), action: T('Cite the source of the numbers, or set basis to "estimate".') });
    });
    (w.parties ?? []).forEach((p, i) => {
      if (p.entityId && !byId.has(p.entityId)) dangling(`extensions.workflow.parties[${i}].entityId`, T('"{id}" is not an entity id.', { id: p.entityId }), T('Use an existing customer/supplier/person/site id or omit entityId.'));
      sourceRefs(p.sourceIds, `extensions.workflow.parties[${i}].sourceIds`);
    });
    (w.loops ?? []).forEach((l, i) => {
      for (const end of ['from', 'to'] as const) if (!stageIds.has(l[end])) dangling(`extensions.workflow.loops[${i}].${end}`, T('"{id}" is not a stage id.', { id: l[end] }), T('Point the loop at existing stage ids.'));
      sourceRefs(l.sourceIds, `extensions.workflow.loops[${i}].sourceIds`);
    });
    (w.kpiSpans ?? []).forEach((k, i) => {
      if (byId.get(k.kpiId)?.kind !== 'kpi') dangling(`extensions.workflow.kpiSpans[${i}].kpiId`, T('"{id}" is not a kpi entity.', { id: k.kpiId }), T('Use an existing kpi id.'));
      for (const end of ['from', 'to'] as const) if (!stageIds.has(k[end])) dangling(`extensions.workflow.kpiSpans[${i}].${end}`, T('"{id}" is not a stage id.', { id: k[end] }), T('Use existing stage ids.'));
    });
  }
  const aiPlatform = AiPlatformExtension.safeParse(pack.extensions?.aiPlatform);
  if (pack.extensions?.aiPlatform !== undefined && aiPlatform.success) {
    aiPlatform.data.capabilities.forEach((c, i) => sourceRefs(c.sourceIds, `extensions.aiPlatform.capabilities[${i}].sourceIds`));
    aiPlatform.data.areas.forEach((a, i) => {
      const at = `extensions.aiPlatform.areas[${i}]`;
      a.solutionIds.forEach((id, j) => {
        if (byId.get(id)?.kind !== 'solution') add({ severity: 'error', code: 'DANGLING_REF', path: `${at}.solutionIds[${j}]`, cause: T('"{id}" is not a solution.', { id }), action: T('Use an existing solution id or remove it.'), ...viaDisabled(id) });
      });
      a.checks.forEach((c, j) => sourceRefs(c.sourceIds, `${at}.checks[${j}].sourceIds`));
      a.evaluations.forEach((e, j) => sourceRefs(e.sourceIds, `${at}.evaluations[${j}].sourceIds`));
    });
  }
  const ba = BusinessAnalysisExtension.safeParse(pack.extensions?.businessAnalysis);
  if (pack.extensions?.businessAnalysis !== undefined && ba.success) {
    // FR-401: every item cites a source and points only at stages, issues, solutions and capabilities that exist.
    const stageIds = workflow.success ? new Set(workflow.data.stages.map((s) => s.id)) : null;
    const capIds = new Set((ba.data.capabilities ?? []).map((c) => c.id));
    const ref = (path: string, id: string, kind: 'issue' | 'solution') => {
      if (byId.get(id)?.kind !== kind) add({ severity: 'error', code: 'DANGLING_REF', path, cause: T('"{id}" is not an existing {kind}.', { id, kind }), action: T('Use an existing id or remove it.'), ...viaDisabled(id) });
    };
    const stageRef = (path: string, id: string) => {
      if (stageIds && !stageIds.has(id)) add({ severity: 'error', code: 'DANGLING_REF', path, cause: T('"{id}" is not a stage id.', { id }), action: T('Use an extensions.workflow stage id or remove it.') });
    };
    const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    const lists: [string, Record<string, unknown>[]][] = BA_LISTS.map((k) => [k, (ba.data[k] ?? []) as Record<string, unknown>[]]);
    const evidenceIds = new Set(RequirementEvidenceExtension.safeParse(pack.extensions?.requirementEvidence).data?.items.map((e) => e.id) ?? []);
    const check = (item: Record<string, unknown>, at: string) => {
      strs(item.stageIds).forEach((s, j) => stageRef(`${at}.stageIds[${j}]`, s));
      strs(item.issueIds).forEach((s, j) => ref(`${at}.issueIds[${j}]`, s, 'issue'));
      strs(item.solutionIds).forEach((s, j) => ref(`${at}.solutionIds[${j}]`, s, 'solution'));
      strs(item.kpiIds).forEach((s, j) => { if (byId.get(s)?.kind !== 'kpi') add({ severity: 'error', code: 'DANGLING_REF', path: `${at}.kpiIds[${j}]`, cause: T('"{id}" is not a kpi entity.', { id: s }), action: T('Use an existing kpi id.') }); });
      strs(item.evidenceIds).forEach((s, j) => { if (!evidenceIds.has(s)) add({ severity: 'error', code: 'DANGLING_REF', path: `${at}.evidenceIds[${j}]`, cause: T('"{id}" is not an existing {kind}.', { id: s, kind: 'requirementEvidence' }), action: T('Use an existing id or remove it.') }); });
    };
    // FR-402: a pack item needs a source; an item a person wrote in the app names who wrote it instead.
    const basis = (item: Record<string, unknown>, at: string) => {
      if (!strs(item.sourceIds).length && !(typeof item.by === 'string' && item.by.trim())) add({ severity: 'error', code: 'MISSING_SOURCE', path: `${at}.sourceIds`, cause: T('The item has no source.'), action: T('Cite the source the item comes from, or remove the item.') });
    };
    for (const [key, items] of lists) {
      const seen = new Set<string>();
      items.forEach((item, i) => {
        const at = `extensions.businessAnalysis.${key}[${i}]`;
        const id = String(key === 'processes' ? item.stageId : item.id);
        if (seen.has(id)) add({ severity: 'error', code: 'DUPLICATE_ID', path: at, cause: T('"{id}" appears twice.', { id }), action: T('Keep one item per id.') });
        seen.add(id);
        sourceRefs(strs(item.sourceIds), `${at}.sourceIds`);
        basis(item, at);
        if (key === 'processes') stageRef(`${at}.stageId`, id);
        check(item, at);
        if (Array.isArray(item.stages)) (item.stages as Record<string, unknown>[]).forEach((st, j) => check(st, `${at}.stages[${j}]`));
        if (typeof item.parentId === 'string' && !capIds.has(item.parentId)) add({ severity: 'error', code: 'DANGLING_REF', path: `${at}.parentId`, cause: T('"{id}" is not a capability id.', { id: item.parentId }), action: T('Use an existing capability id or remove parentId.') });
      });
    }
    const mining = ba.data.processMining;
    if (mining) {
      sourceRefs(mining.sourceIds, 'extensions.businessAnalysis.processMining.sourceIds');
      basis(mining, 'extensions.businessAnalysis.processMining');
      mining.activities.forEach((a, i) => { if (a.stageId) stageRef(`extensions.businessAnalysis.processMining.activities[${i}].stageId`, a.stageId); });
    }

    add({ severity: 'warning', code: 'INTERNAL', path: 'extensions.businessAnalysis', cause: T('Capabilities, process attributes, risks and decisions are internal.'), action: T('Hidden for an external audience. Review sources before sharing the pack.') });
  }
  const okr = OkrExtension.safeParse(pack.extensions?.okr);
  if (okr.success) {
    okr.data.kpis.forEach((k, i) => sourceRefs(k.sourceIds, `extensions.okr.kpis[${i}].sourceIds`));
    okr.data.objectives.forEach((o, i) => sourceRefs(o.sourceIds, `extensions.okr.objectives[${i}].sourceIds`));
  }
  const drafts = ImportDraftsExtension.safeParse(pack.extensions?.importDrafts);
  if (drafts.success && drafts.data.items.length) {
    const low = drafts.data.items.filter((d) => d.confidence === 'low').length;
    add({
      severity: 'warning', code: 'DRAFT', path: 'extensions.importDrafts',
      cause: T('{count} values were inferred at import as drafts ({low} with low confidence): {kinds}.', { count: drafts.data.items.length, low, kinds: [...new Set(drafts.data.items.map((d) => d.kind))].join(', ') }),
      action: T('Confirm each draft against the source material and correct it; until then it is a draft, not a fact.'),
    });
  }
  const decision = DecisionReportExtension.safeParse(pack.extensions?.decisionReport);
  if (decision.success) {
    sourceRefs([decision.data.sourceId], 'extensions.decisionReport.sourceId');
    const hypotheses = decision.data.claims.filter((c) => c.evidence === 'hypothesis' || c.evidence === 'toConfirm').length;
    add({
      severity: 'warning', code: 'INTERNAL', path: 'extensions.decisionReport',
      cause: T('The decision report keeps the original analysis text ({claims} labelled claims, {hypotheses} hypotheses or items to confirm).', { claims: decision.data.claims.length, hypotheses }),
      action: T('Review the report before sharing this pack; confirm hypotheses with the customer before treating them as facts.'),
    });
  }
  const evidenceExt = RequirementEvidenceExtension.safeParse(pack.extensions?.requirementEvidence);
  if (evidenceExt.success) {
    const ids = new Set<string>();
    evidenceExt.data.items.forEach((item, i) => {
      const path = `extensions.requirementEvidence.items[${i}]`;
      if (ids.has(item.id)) add({ severity: 'error', code: 'DUPLICATE_ID', path: `${path}.id`, cause: T('Evidence id "{id}" is not unique.', { id: item.id }), action: T('Use a unique evidence id.') });
      ids.add(item.id);
      sourceRefs(item.sourceIds, `${path}.sourceIds`);
    });
    if (evidenceExt.data.items.length) add({ severity: 'warning', code: 'INTERNAL', path: 'extensions.requirementEvidence', cause: T('Rules, user voices and evaluation data are internal.'), action: T('Hidden for an external audience. Review sources before sharing the pack.') });
  }
  const delayCost = DelayCostExtension.safeParse(pack.extensions?.delayCost);
  if (delayCost.success) {
    const seenIssues = new Set<string>();
    delayCost.data.items.forEach((item, i) => {
      const path = `extensions.delayCost.items[${i}]`;
      if (byId.get(item.issueId)?.kind !== 'issue') add({ severity: 'error', code: 'DANGLING_REF', path: `${path}.issueId`, cause: T('"{id}" is not an existing issue.', { id: item.issueId }), action: T('Use an existing issue id, or remove only this item.'), ...viaDisabled(item.issueId) });
      if (seenIssues.has(item.issueId)) add({ severity: 'error', code: 'DUPLICATE_ID', path: `${path}.issueId`, cause: T('Issue "{id}" has more than one delay-cost item.', { id: item.issueId }), action: T('Keep one item per issue.') });
      seenIssues.add(item.issueId);
      sourceRefs(item.sourceIds, `${path}.sourceIds`);
    });
  }
  const engagements = EngagementsExtension.safeParse(pack.extensions?.engagements);
  if (engagements.success) {
    const ids = new Set<string>();
    const names = valid.filter((e) => ['deal', 'deliverable', 'initiative'].includes(e.kind))
      .flatMap((e) => [e.name.ja.trim().toLowerCase(), e.name.en.trim().toLowerCase()]);
    engagements.data.items.forEach((item, i) => {
      const path = `extensions.engagements.items[${i}]`;
      if (ids.has(item.id) || byId.has(item.id)) add({ severity: 'error', code: 'DUPLICATE_ID', path: `${path}.id`, cause: T('Engagement id "{id}" is not unique.', { id: item.id }), action: T('Use a unique engagement id.') });
      ids.add(item.id);
      if (!hasEngagementContext(item)) add({ severity: 'error', code: 'EXTENSION_SCHEMA', path, cause: T('An engagement needs a period, customer or status as well as its name.'), action: T('Use context stated in the material, or remove only this item. Do not invent values.') });
      if (item.customerId && byId.get(item.customerId)?.kind !== 'customer') add({ severity: 'error', code: 'DANGLING_REF', path: `${path}.customerId`, cause: T('"{id}" is not an existing customer.', { id: item.customerId }), action: T('Use an existing customer id, or omit customerId and keep the customer text from the material.'), ...viaDisabled(item.customerId) });
      sourceRefs(item.sourceIds, `${path}.sourceIds`);
      const itemNames = typeof item.name === 'string' ? [item.name] : [item.name.ja, item.name.en];
      if (itemNames.some((name) => names.includes(name.trim().toLowerCase()))) add({ severity: 'warning', code: 'EXTENSION_SCHEMA', path, cause: T('An engagement has the same name as a deal, deliverable or initiative.'), action: T('Check the source and keep the same work in only one representation.') });
    });
    if (engagements.data.items.length) add({ severity: 'warning', code: 'INTERNAL', path: 'extensions.engagements', cause: T('Engagement records are internal.'), action: T('Hidden for an external audience. Review sources before sharing the pack.') });
  }
  const links = ExternalLinksExtension.safeParse(pack.extensions?.externalLinks);
  if (links.success) {
    const ids = new Set<string>();
    const partnerIds = new Set((links.data.partners ?? []).map((p) => p.id));
    const parties = WorkflowExtension.safeParse(pack.extensions?.workflow);
    const partyIds = new Set(parties.success ? (parties.data.parties ?? []).map((p) => p.id) : []);
    const each = (kind: 'partners' | 'resources') => (links.data[kind] ?? []).forEach((item, i) => {
      const path = `extensions.externalLinks.${kind}[${i}]`;
      if (ids.has(item.id) || byId.has(item.id)) add({ severity: 'error', code: 'DUPLICATE_ID', path: `${path}.id`, cause: T('External link id "{id}" is not unique.', { id: item.id }), action: T('Use a unique external link id.') });
      ids.add(item.id);
      sourceRefs(item.sourceIds, `${path}.sourceIds`);
      if (kind === 'partners' && 'partyId' in item && typeof item.partyId === 'string' && parties.success && !partyIds.has(item.partyId)) add({ severity: 'error', code: 'DANGLING_REF', path: `${path}.partyId`, cause: T('"{id}" is not a party of extensions.workflow.', { id: item.partyId }), action: T('Use an existing party id or omit partyId.') });
      if (kind === 'resources' && 'partnerId' in item && typeof item.partnerId === 'string' && !partnerIds.has(item.partnerId)) add({ severity: 'error', code: 'DANGLING_REF', path: `${path}.partnerId`, cause: T('"{id}" is not a partner of extensions.externalLinks.', { id: item.partnerId }), action: T('Use an existing partner id, or omit partnerId.') });
    });
    each('partners');
    each('resources');
    if (ids.size) add({ severity: 'warning', code: 'INTERNAL', path: 'extensions.externalLinks', cause: T('External links name the business partners and external APIs or data of the project, so they are internal.'), action: T('Hidden for an external audience. Review sources before sharing the pack.') });
  }
  const report = CollectionReport.safeParse(pack.extensions?.collection);
  if (report.success) {
    const presence = collectionPresence({ ...pack, entities: valid });
    const seen = new Set<string>();
    report.data.sections.forEach((section, i) => {
      const path = `extensions.collection.sections[${i}]`;
      if (seen.has(section.key)) add({ severity: 'error', code: 'COLLECTION', path, cause: T('Duplicate collection section.'), action: T('Report each section exactly once.') });
      seen.add(section.key);
      if ((LEGACY_COLLECTION_SECTIONS as readonly string[]).includes(section.key)) return;
      if (section.status === 'complete' && (!presence[section.key as keyof typeof presence] || section.missingFields.length > 0 || section.sourceIds.length === 0)) add({ severity: 'error', code: 'COLLECTION', path, cause: T('A complete section needs data, sources and no missingFields.'), action: T('Use partial/unavailable and list missing fields instead of claiming completeness.') });
      section.sourceIds.forEach((id) => {
        if (byId.get(id)?.kind !== 'source') add({ severity: 'error', code: 'SOURCE_KIND', path: `${path}.sourceIds`, cause: T('"{id}" is not an existing source.', { id }), action: T('Use an existing source entity id.'), ...viaDisabled(id) });
      });
    });
    for (const key of COLLECTION_SECTIONS) {
      if (!seen.has(key)) add({ severity: LATER_COLLECTION_SECTIONS.includes(key) ? 'warning' : 'error', code: 'COLLECTION', path: 'extensions.collection.sections', cause: T('Collection section "{key}" is missing.', { key }), action: T('Report every section, including unavailable and notApplicable sections.') });
    }
  }

  const brand = parseBrand(pack.extensions);
  if (!brand.ok) {
    add({ severity: 'error', code: 'BRAND_SCHEMA', path: 'extensions.brand', cause: { en: brand.issues.join('; '), ja: zodCauseJa(BrandProfile, pack.extensions?.brand, ['brand']) }, action: T('Fix the brand profile, or remove it to use the default theme (FR-122). The app uses the default theme meanwhile.') });
  } else if (brand.profile) {
    const p = normalizeHex(brand.profile.primary);
    const ratio = contrastRatio(p, LIGHT_BG);
    const fg = brand.profile.foreground && isHex(brand.profile.foreground) ? normalizeHex(brand.profile.foreground) : null;
    const fgOk = fg !== null && contrastRatio(fg, LIGHT_BG) >= CONTRAST_TEXT;
    if (ratio < CONTRAST_TEXT && !fgOk) {
      const values = { primary: p, ratio: ratio.toFixed(2), bg: LIGHT_BG, need: CONTRAST_TEXT };
      add({
        severity: 'error', code: 'BRAND_CONTRAST', path: 'extensions.brand.primary',
        cause: fg ? T('primary {primary} has {ratio}:1 against {bg} (needs {need}:1, PARAM-018); foreground {fg} also fails.', { ...values, fg }) : T('primary {primary} has {ratio}:1 against {bg} (needs {need}:1, PARAM-018).', values),
        action: T('Set extensions.brand.foreground to a darker brand colour such as {color} (the app applies this correction automatically, FR-060).', { color: ensureContrast(p, LIGHT_BG, CONTRAST_TEXT) }),
      });
    }
  }
  return done(pack.entities.length, valid.length, valid.filter((e) => e.classification === 'internal').length);
}

export function formatProblem(p: Problem): string {
  const tag = p.severity === 'error' ? 'ERROR' : 'WARN ';
  return `[${tag}] ${p.code} at ${p.path}${p.entityId ? ` (${p.entityId})` : ''}\n        cause:  ${p.cause}\n        action: ${p.action}`;
}
