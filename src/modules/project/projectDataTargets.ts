import { z } from 'zod';
import {
  AI_AREA_CHECKS, AI_CAPABILITIES, AiAreaCheckSchema, AiAreaSchema, AiCapabilityStateSchema,
  BA_LISTS, BusinessAnalysisExtension, sanitizeBusinessAnalysis, WorkflowExtension, type BaList,
} from '../../data/extensionSchemas.ts';
import { Entity, type EntityKind } from '../../data/schema.ts';
import { translate, type Lang } from '../../i18n/core.ts';
import { commitPackChanges } from '../../state/packEdits.ts';
import { currentScope } from '../../state/projects.ts';
import { hrefFor } from '../../state/router.ts';
import { loc, type Localizable } from '../../state/text.ts';
import { effectivePlatform, savePlatform, usePlatformEdits } from '../aifirst/store.ts';
import { effectiveBa, knownIds, saveBa, upsertItem, useBaEdits } from '../bizanalysis/store.ts';
import { effectiveWorkflow, saveWorkflow, useProcessEdits } from '../process/store.ts';
import { assertWorkflowReferences, workflowForPrompt, workflowGaps } from '../process/workflowDraft.ts';
import { catalogForScope, reconcile, useCatalogImport } from '../usecases/catalog.ts';
import { deriveDataModel } from '../usecases/catalogModel.ts';
import { CatalogItem } from '../usecases/catalogSchema.ts';
import { MAX_USECASE_STEPS, useUseCases, type UseCase } from '../usecases/store.ts';
import { routeFor } from '../../ui/cardSpecs.ts';
import { analysisDraftBaseline, categoriesOf, newAnalysis, validateItems } from './analysis.ts';
import { categoryKey, methodKey } from './analysisText.ts';
import { draftableSolutions } from './solutionDraft.ts';
import { STEP_DEFS, todoKey, type AppCheckContext } from './deliverables.ts';
import { provisionalTaskPlan } from './generalTaskResolution.ts';
import { AnalysisItemSchema, LocalizableSchema, METHODS, type Analysis } from './model.ts';
import { DataDraftError, savedProjectDataDrafts, type DataPatch, type DataTarget, type ReviewArea } from './projectDataDrafts.ts';
import { useAnalyses, useProjUi, useProjectDataDrafts } from './stores.ts';
import { normalizeTaskDrafts, taskStatuses, useTaskDrafts } from './taskDrafts.ts';

const text = LocalizableSchema.refine((v) => typeof v === 'string' ? !!v.trim() : !!v.ja.trim() && !!v.en.trim(), 'Enter nonempty text');
const textList = z.array(text).min(1);
const steps = z.array(z.object({ title: text, description: text })).min(1).max(MAX_USECASE_STEPS);
const refs = z.array(z.string().min(1)).min(1);
const hasText = (value: Localizable | undefined, lang: Lang) => !!value && !!loc(value, lang).trim();
const records = <T extends object>(list: T[], value: T, matches: (item: T) => boolean) =>
  list.some(matches) ? list.map((item) => matches(item) ? value : item) : [...list, value];

function target(ctx: AppCheckContext, area: ReviewArea, key: string, label: string, reason: string, before: unknown, config: Omit<DataTarget, 'id' | 'area' | 'label' | 'reason' | 'baseline'> = {}): DataTarget {
  return { id: `${area}:${key}`, area, label, reason, baseline: JSON.stringify([ctx.pack.pack.packId, before, config.fields ?? null]), ...config };
}

export function workflowTarget(ctx: AppCheckContext, lang: Lang): DataTarget {
  const stored = useProcessEdits.getState().value;
  const { workflow } = effectiveWorkflow(stored);
  const structure = workflowForPrompt(workflow);
  return target(ctx, 'process', 'workflow', translate(lang, 'bp.title'), workflow ? workflowGaps(workflow).join(', ') || translate(lang, 'dlv.dataReview.verify') : translate(lang, 'dlv.dataReview.missing'), [stored?.at, structure], {
    fields: { workflow: { stages: [] } },
    current: structure ? { workflow: structure } : undefined,
    validate: (patch) => {
      const next = WorkflowExtension.parse(patch.workflow);
      assertWorkflowReferences(next);
      const proposedIds = new Set(next.stages.map((s) => s.id));
      if (workflow?.stages.some((s) => !proposedIds.has(s.id))) throw new DataDraftError('Existing workflow stages cannot be removed in draft review.');
      const { measurement: _measurement, ...structure } = next;
      return () => saveWorkflow({ ...structure, ...(workflow?.measurement ? { measurement: workflow.measurement } : {}) });
    },
  });
}

export function projectDataTargets(ctx: AppCheckContext, lang: Lang, includeTasks = true): DataTarget[] {
  const out: DataTarget[] = [];
  const tr = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const missing = tr('dlv.dataReview.missing');
  const conflict = tr('dlv.dataReview.conflict');
  const add = (...args: Parameters<typeof target> extends [AppCheckContext, ...infer Rest] ? Rest : never) => out.push(target(ctx, ...args));
  const scope = currentScope();
  const workflowDraft = useProcessEdits.getState().value;
  const { workflow } = effectiveWorkflow(workflowDraft);
  const workflowReview = workflowTarget(ctx, lang);
  const pendingWorkflow = savedProjectDataDrafts(useProjectDataDrafts.getState().value)
    .find((item) => item.id === workflowReview.id && item.lang === lang && item.baseline === workflowReview.baseline);
  const proposedWorkflow = WorkflowExtension.safeParse(pendingWorkflow?.patch?.workflow);
  const confirmedStages = new Set(workflow?.stages.map((stage) => stage.id));
  const workflowStages = [...(workflow?.stages ?? []), ...(proposedWorkflow.success
    ? proposedWorkflow.data.stages.filter((stage) => !confirmedStages.has(stage.id)) : [])];
  const taskDrafts = normalizeTaskDrafts(useTaskDrafts.getState().value);
  const statuses = includeTasks ? taskStatuses(ctx, taskDrafts, 'internal') : undefined;
  const taskOps = Object.entries(taskDrafts).flatMap(([key, draft]) =>
    key.startsWith('internal:') && draft.lang === lang && statuses?.get(draft.todoId)?.state === 'ready' ? draft.ops : []);

  const analyses = ctx.analysis.analyses;
  for (const method of METHODS) {
    const forMethod: (Analysis | undefined)[] = analyses.filter((a) => a.method === method);
    if (!forMethod.length) forMethod.push(undefined);
    for (const analysis of forMethod) {
      const aid = analysis?.id ?? `batch-analysis-${method}`;
      const title = analysis ? loc(analysis.title, lang) : tr(methodKey(method));
      const native = analysis?.draft?.lang === lang && analysis.draft.audience === 'internal' && analysis.draft.baseline === analysisDraftBaseline(analysis)
        ? analysis.draft.items.filter((i) => !validateItems([i]).length) : [];
      // Like approveAnalysisDraft, an approved Copilot proposal keeps its AI label; only an edited value is the person's.
      const writeItem = (category: string, itemId: string, prior: Analysis['items'][number] | undefined, patch: DataPatch, edited: boolean) => {
        const next = AnalysisItemSchema.parse({ ...prior, ...patch, id: itemId, category, author: edited ? 'human' : 'ai' });
        if (validateItems([next]).length) throw new DataDraftError('Use a nonempty observation, a score from 1 to 5 and a weight from 0 to 5.');
        const at = new Date().toISOString();
        return () => useAnalyses.getState().set((value) => {
          const a = value.analyses.find((item) => item.id === aid) ?? newAnalysis(method, { ja: translate('ja', methodKey(method)), en: translate('en', methodKey(method)) }, aid, at);
          const shown = value.shownMethods;
          return { ...value, activeId: value.activeId ?? aid, analyses: records(value.analyses, { ...a, items: records(a.items, next, (i) => i.id === itemId), updatedAt: at }, (i) => i.id === aid),
            ...(shown && !analysis && !shown.includes(method) ? { shownMethods: [...shown, method] } : {}) };
        });
      };
      for (const category of categoriesOf(method)) {
        if (analysis?.items.some((i) => i.category === category) || native.some((i) => i.category === category)
          || taskOps.some((op) => op.op === 'analysis' && op.value.method === method && op.value.items.some((i) => i.category === category))) continue;
        const id = `${aid}-${category}`;
        add('analysis', `${aid}:${category}`, `${title} / ${tr(categoryKey(category))}`, missing, null, {
          fields: { text: '', score: 3, weight: 1 },
          validate: (patch, edited) => writeItem(category, id, undefined, patch, edited),
        });
      }
      for (const item of analysis?.items ?? []) {
        const invalid = validateItems([item]).map((i) => i.field);
        if (!invalid.length) continue;
        const fields = Object.fromEntries(invalid.map((field) => [field, field === 'text' ? '' : field === 'score' ? 3 : 1]));
        add('analysis', `${aid}:item:${item.id}`, `${title} / ${tr(categoryKey(item.category))}`, `${conflict} ${invalid.join(', ')}`, item, {
          fields, current: Object.fromEntries(invalid.map((field) => [field, item[field]])),
          validate: (patch, edited) => writeItem(item.category, item.id, item, patch, edited),
        });
      }
    }
  }

  const useCases = ctx.useCases;
  const packIds = ctx.pack.byId;
  const solutions = draftableSolutions(ctx, 'internal');
  const relevant = (id: string) => ['issue', 'solution', 'kpi'].includes(packIds.get(id)?.kind ?? '');
  const covered = new Set([...useCases, ...taskOps.flatMap((op) => op.op === 'useCase' ? [op.value] : [])].flatMap((uc) => [...uc.relatedIds, uc.derivedFrom, uc.presentation?.basedOnId]));
  const useCase = (id: string, label: string, base?: UseCase, sourceId?: string) => {
    const fields: DataPatch = {};
    if (!base || !hasText(base.name, lang)) fields.name = '';
    if (!base || !hasText(base.summary, lang)) fields.summary = '';
    if (!base || !hasText(base.effect, lang)) fields.effect = '';
    if (!base || base.steps.length < 3 || base.steps.some((step) => !hasText(step.title, lang) || !hasText(step.description, lang))) fields.steps = [{ title: '', description: '' }];
    if (!base || !base.relatedIds.some(relevant) || base.relatedIds.some((ref) => !packIds.has(ref))) fields.relatedIds = sourceId ? [sourceId] : ['issue-id'];
    if (!Object.keys(fields).length) return;
    add('usecases', id, label, `${missing} ${Object.keys(fields).join(', ')}`, base ?? sourceId, {
      fields,
      current: base ? { steps: base.steps, summary: base.summary } : { sourceId },
      validate: (patch) => {
        const proposed = z.object({ name: text, summary: text, effect: text.optional(), steps, relatedIds: refs }).parse({ ...base, ...patch });
        if (proposed.steps.length < 3) throw new DataDraftError('Enter at least three use case steps.');
        if (proposed.relatedIds.some((ref) => !packIds.has(ref)) || !proposed.relatedIds.some(relevant)
          || (sourceId && !proposed.relatedIds.includes(sourceId))) throw new DataDraftError('Link the use case to available project facts and its source.');
        const next: UseCase = {
          persona: 'business', origin: 'registered', ...base, ...proposed, id,
          classification: 'internal', updatedAt: new Date().toISOString(),
          ...(sourceId && packIds.get(sourceId)?.kind === 'solution' ? { derivedFrom: sourceId } : {}),
        };
        return () => useUseCases.getState().set((list) => records(list, next, (uc) => uc.id === id));
      },
    });
  };
  for (const uc of useCases) if (uc.origin === 'registered' && uc.status !== 'draft' && !useCases.some((d) => d.status === 'draft' && d.presentation?.basedOnId === uc.id)) useCase(uc.id, loc(uc.name, lang), uc);
  const roots = [...solutions, ...ctx.pack.pack.entities.filter((e) => e.kind === 'issue' && !solutions.some((s) => s.issueIds.includes(e.id))
    && (ctx.deliverables.qualifications?.[e.id]?.verdict === 'pursue' || !ctx.deliverables.qualifications?.[e.id]))];
  for (const entity of roots) if (!covered.has(entity.id)) useCase(`uc-batch-${entity.id}`, loc(entity.name, lang), undefined, entity.id);
  if (!useCases.length && !roots.length) add('usecases', 'no-source', tr('uc.title'), missing, null);

  const platform = effectivePlatform(usePlatformEdits.getState().value).platform;
  for (const id of AI_CAPABILITIES) {
    if (platform.capabilities.some((item) => item.id === id)) continue;
    add('aifirst', `capability:${id}`, tr(`aif.cap.${id}`), missing, null, {
      fields: { level: 0, note: '' },
      humanOnly: true,
      validate: (patch) => {
        const value = AiCapabilityStateSchema.parse({ ...patch, id, basis: 'selfReport', note: text.parse(patch.note) });
        return () => savePlatform({ ...platform, capabilities: [...platform.capabilities, value] });
      },
    });
  }
  for (const solution of solutions) {
    if (platform.areas.some((area) => area.solutionIds.includes(solution.id))) continue;
    add('aifirst', `area:${solution.id}`, loc(solution.name, lang), missing, null, {
      fields: { name: loc(solution.name, lang), approach: 'adoption' },
      current: { solutionId: solution.id },
      validate: (patch) => {
        const area = AiAreaSchema.parse({ ...patch, id: `area-${solution.id}`, name: text.parse(patch.name), solutionIds: [solution.id] });
        if (!area.approach || platform.areas.some((item) => item.id === area.id)) throw new DataDraftError('Use an available area id and choose an AI approach.');
        return () => savePlatform({ ...platform, areas: [...platform.areas, area] });
      },
    });
  }
  for (const area of platform.areas) {
    for (const id of AI_AREA_CHECKS) {
      if (area.checks.some((check) => check.id === id)) continue;
      add('aifirst', `check:${area.id}:${id}`, `${loc(area.name, lang)} / ${tr(`aif.check.${id}`)}`, missing, area.solutionIds, {
        fields: { met: false, note: '' },
        current: { solutionIds: area.solutionIds },
        validate: (patch, edited) => {
          // An unverified model answer must not advance a gate.
          const value = AiAreaCheckSchema.parse({ ...patch, id, basis: 'selfReport', note: text.parse(patch.note) });
          if (value.met && !edited) throw new DataDraftError('Verify an achieved criterion in the editor.');
          return () => savePlatform({ ...platform, areas: records(platform.areas, { ...area, checks: [...area.checks, value] }, (a) => a.id === area.id) });
        },
      });
    }
  }

  const ba = effectiveBa(useBaEdits.getState().value).data;
  const templates = {
    capabilities: { name: '', role: 'standard' },
    processes: { ownerRole: '', frequency: '', systems: [''] },
    risks: { title: '', category: 'operational', ownerRole: '', controls: [{ name: '', test: '' }] },
    decisions: { question: '', deciderRole: '', options: [''] },
    journeys: { name: '', persona: '', stages: [{ id: 'stage-1', name: '', customerAction: '', painPoints: [''] }] },
    stakeholders: { group: '', sponsorRole: '' },
  } satisfies Record<BaList, DataPatch>;
  const baItem = (list: BaList, id: string, label: string, prior: DataPatch, before: unknown, waitsForWorkflow = false) => {
    const fields = Object.fromEntries(Object.entries(templates[list]).filter(([field]) => {
      const value = prior[field];
      return value === undefined || (typeof value === 'string' && !value.trim()) || (Array.isArray(value) && !value.length);
    }));
    if (!Object.keys(fields).length) return;
    const tab = list === 'stakeholders' ? 'change' : list;
    add('bizanalysis', `${list}:${id}`, `${tr(`ba.tab.${tab}`)} / ${label}`, `${missing} ${Object.keys(fields).join(', ')}`, before, {
      fields,
      waitsForWorkflow,
      current: list === 'processes' ? { stageId: id, name: label } : undefined,
      link: hrefFor('/bizanalysis', { tab }),
      validate: (patch) => {
        for (const [field, example] of Object.entries(fields)) {
          if (typeof example === 'string') text.parse(patch[field]);
          else if (Array.isArray(example) && typeof example[0] === 'string') textList.parse(patch[field]);
        }
        if (patch.controls !== undefined) z.array(z.strictObject({ name: text, test: text })).min(1).parse(patch.controls);
        if (patch.stages !== undefined) z.array(z.strictObject({ id: z.string().min(1), name: text, customerAction: text, painPoints: textList })).min(1).parse(patch.stages);
        const item = {
          ...(list === 'decisions' ? { status: 'open' } : {}),
          ...prior, ...patch, ...(list === 'processes' ? { stageId: id } : { id }),
          at: new Date().toISOString(), by: useProjUi.getState().editor.trim() || tr('dlv.dataReview.reviewer'),
        };
        const parsed = BusinessAnalysisExtension.shape[list].parse([item]);
        const ids = knownIds();
        const clean = sanitizeBusinessAnalysis({ [list]: parsed }, waitsForWorkflow ? { ...ids, stageIds: new Set([id]) } : ids)?.[list]?.[0];
        if (!clean) throw new DataDraftError('Invalid business analysis item or unknown reference.');
        return () => saveBa(upsertItem(ba, list, clean));
      },
    });
  };
  for (const list of BA_LISTS) {
    if (list === 'processes') {
      for (const stage of workflowStages) {
        const prior = ba.processes?.find((item) => item.stageId === stage.id);
        baItem(list, stage.id, loc(stage.name, lang), prior ?? {}, [prior, stage.name], !confirmedStages.has(stage.id));
      }
      if (!workflowStages.length) add('bizanalysis', 'processes:source', tr('ba.tab.processes'), missing, workflowDraft, {
        link: hrefFor('/process'), guidance: tr('dlv.dataReview.workflowFirst'),
      });
      continue;
    }
    const items = ba[list] ?? [];
    if (!items.length) baItem(list, `batch-${list}`, tr('dlv.dataReview.new'), {}, null);
    for (const item of items) {
      const label = z.object({ name: text.optional(), title: text.optional(), question: text.optional(), group: text.optional() }).safeParse(item);
      const name = label.success ? label.data.name ?? label.data.title ?? label.data.question ?? label.data.group : undefined;
      baItem(list, item.id, name ? loc(name, lang) : item.id, item, item);
      if (list === 'decisions' && 'status' in item && item.status === 'decided' && !item.outcome) {
        const current = BusinessAnalysisExtension.shape.decisions.unwrap().element.parse(item);
        add('bizanalysis', `decision-outcome:${item.id}`, name ? loc(name, lang) : item.id, conflict, item, {
          fields: { outcome: '' },
          humanOnly: true,
          guidance: tr('dlv.dataReview.decisionSource'),
          link: hrefFor('/bizanalysis', { tab: 'decisions' }),
          validate: (patch) => {
            const outcome = text.parse(patch.outcome);
            return () => saveBa(upsertItem(ba, 'decisions', { ...current, outcome }));
          },
        });
      }
    }
  }
  if (!ba.processMining || ba.processMining.events < ba.processMining.cases) {
    add('bizanalysis', 'mining:source', tr('ba.tab.mining'), ba.processMining ? conflict : missing, ba.processMining, {
      link: hrefFor('/bizanalysis', { tab: 'mining' }), guidance: tr('dlv.dataReview.eventLogSource'),
    });
  }

  const catalogStore = useCatalogImport.getState();
  const catalog = catalogForScope(catalogStore.value, catalogStore.scope);
  const dataEntities = deriveDataModel(useCases, ctx.pack).entities;
  for (const row of reconcile(dataEntities, catalog?.items ?? [])) {
    const { entity, item } = row;
    if (row.category === 'difference' && entity && item && catalog) {
      // A schema disagreement is not a reason to overwrite the imported catalog with an inferred column list.
      const fields = Object.fromEntries(row.reasons.map((field) => [field, field === 'name' ? item.name : item.columns ?? []]));
      const packColumns = entity.columns.filter((column) => column.source === 'pack').map((column) => column.name);
      add('catalog', `difference:${entity.id}`, item.name, `${conflict} ${row.reasons.map((id) => tr(`uc.recon.reason.${id}`)).join(', ')}`,
        [catalog.fileName, catalog.importedAt, catalog.items.indexOf(item), item.id, entity.id, entity.name, packColumns, fields], {
        fields,
        current: fields,
        humanOnly: true,
        guidance: tr('dlv.dataReview.catalogSource'),
        validate: (patch) => {
          const value = CatalogItem.parse({ ...item, ...patch });
          const items = catalog.items.map((row) => row === item ? value : row);
          const result = reconcile(dataEntities, items).find((row) => row.item === value);
          if ((row.reasons.includes('columns') && !value.columns?.length) || result?.category !== 'match' || result.entity?.id !== entity.id) {
            throw new DataDraftError(tr('dlv.dataReview.catalogMismatch'));
          }
          return () => catalogStore.set({ ...catalog, items });
        },
      });
    } else if (row.category === 'basOnly' && entity) {
      add('catalog', `missing:${entity.id}`, loc(entity.name, lang), missing, [entity.id, entity.name, entity.columns], {
        fields: { description: '' },
        current: { id: entity.id, name: loc(entity.name, lang), columns: entity.columns.map((c) => c.name) },
        validate: (patch) => {
          const item = CatalogItem.parse({ ...patch, description: z.string().trim().min(1).parse(patch.description), id: entity.id, name: loc(entity.name, lang), columns: entity.columns.map((c) => c.name) });
          return () => catalogStore.set({ fileName: catalog?.fileName ?? 'BAS', importedAt: catalog?.importedAt ?? new Date().toISOString(), items: [...(catalog?.items ?? []), item] });
        },
      });
    }
    if (item && catalog) {
      for (const field of ['description', 'columns', 'domain', 'owner', 'provenance', 'license', 'personalData', 'quality', 'updateFrequency', 'retention'] as const) {
        const value = item[field];
        if (value && (!Array.isArray(value) || value.length)) continue;
        const index = catalog.items.indexOf(item);
        const identity = item.id ?? item.name;
        add('catalog', `metadata:${index}:${identity}:${field}`, `${item.name} / ${field}`, missing, [catalog.fileName, catalog.importedAt, index, identity, value], {
          fields: { [field]: field === 'columns' ? [] : '' },
          humanOnly: true,
          validate: (patch) => {
            const value = CatalogItem.parse({ ...item, ...patch });
            if (!value[field] || (Array.isArray(value[field]) && !value[field].length)) throw new DataDraftError('Enter verified catalog metadata.');
            return () => catalogStore.set({ ...catalog, items: catalog.items.map((item, i) => i === index ? value : item) });
          },
        });
      }
    }
  }

  const byKind = (id: string, kind: EntityKind) => packIds.get(id)?.kind === kind;
  for (const e of ctx.pack.pack.entities) {
    if (e.kind === 'site') {
      const fields = Object.fromEntries((['lat', 'lon'] as const).filter((key) => e[key] !== undefined && Math.abs(e[key]) > (key === 'lat' ? 90 : 180)).map((key) => [key, 0]));
      if (Object.keys(fields).length) add('map', e.id, loc(e.name, lang), `${conflict} ${Object.keys(fields).join(', ')}`, e, {
        fields, current: { lat: e.lat, lon: e.lon }, humanOnly: true,
        validate: (patch) => {
          const next = Entity.parse({ ...e, ...z.object({ lat: z.number().min(-90).max(90).optional(), lon: z.number().min(-180).max(180).optional() }).parse(patch) });
          return () => commitPackChanges([{ op: 'upsert', entity: next }], scope, ctx.pack);
        },
      });
    }
    const broken: Record<string, { current: string | string[]; kind?: EntityKind }> = {};
    const ref = (field: string, id: string | undefined, kind: EntityKind) => {
      if (id && !byKind(id, kind)) broken[field] = { current: id, kind };
    };
    if (e.kind === 'person' || e.kind === 'product') ref('siteId', e.siteId, 'site');
    if (e.kind === 'deal') {
      ref('customerId', e.customerId, 'customer');
      ref('ownerId', e.ownerId, 'person');
      if (e.productIds.some((id) => !byKind(id, 'product'))) broken.productIds = { current: e.productIds, kind: 'product' };
    }
    if (e.kind === 'invoice') ref('deliverableId', e.deliverableId, 'deliverable');
    if (e.kind === 'deliverable') ref('dealId', e.dealId, 'deal');
    if (e.kind === 'customer' && !ctx.pack.pack.regions.some((r) => r.id === e.regionId)) broken.regionId = { current: e.regionId };
    if (Object.keys(broken).length) {
      const path = routeFor(e);
      add('directory', e.id, loc(e.name, lang), `${conflict} ${Object.keys(broken).join(', ')}`, broken, {
        fields: Object.fromEntries(Object.entries(broken).map(([field, v]) => [field, Array.isArray(v.current) ? [] : ''])),
        current: Object.fromEntries(Object.entries(broken).map(([field, v]) => [field, v.current])),
        humanOnly: true, ...(path ? { link: hrefFor(path) } : {}),
        validate: (patch) => {
          for (const [field, { kind, current }] of Object.entries(broken)) {
            const values = Array.isArray(current) ? refs.parse(patch[field]) : [z.string().trim().min(1).parse(patch[field])];
            if (values.some((id) => kind ? !byKind(id, kind) : !ctx.pack.pack.regions.some((r) => r.id === id))) throw new DataDraftError('Use ids of the correct kind from the project.');
          }
          const next = Entity.parse({ ...e, ...patch });
          return () => commitPackChanges([{ op: 'upsert', entity: next }], scope, ctx.pack);
        },
      });
    }
  }
  for (const issue of ctx.pack.issues.filter((item) => item.path.startsWith('entities['))) {
    add('deliverables', `pack:${issue.path}`, issue.path, issue.message, issue.message, { link: hrefFor('/data') });
  }

  if (statuses) {
    for (const status of statuses.values()) {
      if (status.state !== 'none' && status.state !== 'invalid' && !(status.state === 'open' && status.outcome)) continue;
      const input = { ctx, step: status.step, todoId: status.todoId, lang, audience: 'internal' as const };
      const area = status.todoId.startsWith('plan-') ? 'plan' : 'deliverables';
      const reason = STEP_DEFS[status.step].todos.find((todo) => todo.id === status.todoId)?.kind === 'auto' ? provisionalTaskPlan(input) : missing;
      add(area, `task:${status.todoId}`, tr(todoKey(status.todoId)), reason, status.outcome, { link: hrefFor('/deliverables', { step: status.step }) });
    }
  }
  return out;
}
