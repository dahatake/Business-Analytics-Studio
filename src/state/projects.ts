import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';
import { appStorage as localStorage, syncDeviceStore } from '../data/deviceStorage.ts';
import type { CompanyAnchor } from '../data/companyAnchor.ts';
import { companyAnchorKey, deleteCompanyAnchor, saveCompanyAnchor } from './companyAnchors.ts';
import { AlignmentSchema, alignmentEvaluationKey, type Alignment } from '../modules/project/companyAlignment.ts';
import { deleteCompanyLayer, setPackCompanyResolver } from '../data/packStore.ts';
import { isViewpoint, viewpointOf, type PersonaFields, type Viewpoint } from './persona.ts';
import type { DemoPackId } from '../data/demoPacks.ts';

/** PARAM-031: projects per company. */
export const MAX_PROJECTS_PER_COMPANY = 50;
/**
 * PARAM-030: business-improvement steps (現状分析→あるべき姿→KPI/OKR 定義→ソリューション作成→成果物).
 * The order follows the strategy-map logic (Kaplan & Norton): the gap between as-is and to-be is measured by KPIs/OKRs
 * before solutions are chosen, and every solution ends in the deliverable that fits its type (requirements definition
 * for digital ones, a plan for process/people/asset/partner changes).
 */
export const IMPROVEMENT_STEPS = ['asis', 'tobe', 'kpi', 'solution', 'deliverable'] as const;
export type ImprovementStep = (typeof IMPROVEMENT_STEPS)[number];
/** Step ids before the restructure (v1) → current ids. */
const LEGACY_STEPS: Record<string, ImprovementStep> = { define: 'asis', usecase: 'solution', plan: 'deliverable' };
/** Reads a stored step id (old or new); unknown values fall back to the first step. */
export function migrateStep(raw: unknown): ImprovementStep {
  if (typeof raw !== 'string') return 'asis';
  if ((IMPROVEMENT_STEPS as readonly string[]).includes(raw)) return raw as ImprovementStep;
  return LEGACY_STEPS[raw] ?? 'asis';
}

/** Facts about the customer that every project of the company shares (entered once, reused by each pack). */
export interface CompanyProfile {
  officialUrl?: string;
  industry?: string;
  notes?: string;
  anchorRef?: { key: string; version: number; asOf: string };
}

export interface Company extends CompanyProfile {
  id: string;
  name: string;
  createdAt: string;
}

/**
 * What the project is about, as the user entered it; the pack generator starts from this. FR-415: the persona fields
 * say who works on the project and which business decision maker it serves.
 */
export interface ProjectBrief extends PersonaFields {
  purpose?: string;
  focus?: string;
  /** FR-341: the business unit the project is about; empty lets generation estimate it from the material. */
  orgUnit?: string;
  asOf?: string;
  researchNote?: string;
  useNews?: boolean;
  publicWebTopic?: string;
  useWorkIq?: boolean;
  workIqRounds?: number;
  /** Names of the files attached at the last generation (their text lives in the pack). */
  materialNames?: string[];
}

/** A project folded into another after people agreed it is the same business issue; kept as the decision's trail. */
export interface MergeRecord {
  name: string;
  createdAt: string;
  mergedAt: string;
  brief?: ProjectBrief;
  alignments?: Alignment[];
  /** The evidence shown when the merge was agreed (as displayed, in the user's language). */
  reasons: string[];
  score: number;
  hadPack: boolean;
}

export interface Project {
  id: string;
  companyId: string;
  name: string;
  createdAt: string;
  step: ImprovementStep;
  brief?: ProjectBrief;
  alignments?: Alignment[];
  mergedFrom?: MergeRecord[];
}

/** People judged a warned pair to be different issues; the warning returns only when the evidence grows (PARAM-153). */
export interface MergeDismissal {
  id: string;
  companyId: string;
  a: string;
  b: string;
  score: number;
  at: string;
}

/**
 * How two projects of one company relate. 'same' and 'correlated' are symmetric; 'dependsOn' reads
 * "from depends on to" (to must be solved first). Kept apart from both companies and projects (FR-137).
 */
export const RELATION_KINDS = ['same', 'dependsOn', 'correlated'] as const;
export type RelationKind = (typeof RELATION_KINDS)[number];
export interface ProjectRelation {
  id: string;
  companyId: string;
  from: string;
  to: string;
  kind: RelationKind;
  note?: string;
  createdAt: string;
}
export type AddRelationResult = { ok: true; id: string } | { ok: false; reason: 'self' | 'notFound' | 'otherCompany' | 'duplicate' | 'cycle' };

/** A built-in sample target, an independent catalog demo, or a registered project. */
export type WorkTarget = { kind: 'demo'; packId?: DemoPackId } | { kind: 'project'; projectId: string };

export type AddProjectResult = { ok: true; id: string } | { ok: false; reason: 'limit' | 'noCompany' | 'emptyName' | 'duplicate' };
export type RenameResult = { ok: true } | { ok: false; reason: 'emptyName' | 'duplicate' | 'notFound' };

export type DroppedRelationReason = 'pair' | 'duplicate' | 'cycle';
export interface RelationMergePlan {
  /** Relations after the merge: the absorbed project's relations now point at the kept one. */
  relations: ProjectRelation[];
  moved: ProjectRelation[];
  dropped: { relation: ProjectRelation; reason: DroppedRelationReason }[];
}
export type MergeResult =
  | ({ ok: true } & Pick<RelationMergePlan, 'moved' | 'dropped'>)
  | { ok: false; reason: 'self' | 'notFound' | 'otherCompany' | 'emptyName' | 'duplicate' };
export interface MergeOptions {
  /** Name of the merged project (default: the kept project's name; the absorbed one's name is allowed). */
  name?: string;
  /** The merged inputs, as the user confirmed them (replaces the kept project's brief). */
  brief: ProjectBrief;
  reasons: string[];
  score: number;
  hadPack: boolean;
}

interface ProjectsState {
  companies: Company[];
  projects: Project[];
  relations: ProjectRelation[];
  mergeDismissals: MergeDismissal[];
  target: WorkTarget;
  /** The last project opened, offered first on the launch screen. */
  lastProjectId: string | null;
  demoStep: ImprovementStep;
  /** FR-415: the view the demo is read in (projects keep theirs in the brief). */
  demoViewpoint: Viewpoint;
  addCompany: (name: string, profile?: CompanyProfile) => { ok: true; id: string } | { ok: false; reason: 'emptyName' | 'duplicate' };
  renameCompany: (id: string, name: string) => RenameResult;
  /** Merges the given fields into the company profile; empty strings clear a field. */
  updateCompanyProfile: (id: string, profile: CompanyProfile) => void;
  setCompanyAnchor: (id: string, anchor: CompanyAnchor) => { ok: true; version: number } | { ok: false; reason: 'notFound' };
  deleteCompany: (id: string) => void;
  addProject: (companyId: string, name: string, brief?: ProjectBrief) => AddProjectResult;
  renameProject: (id: string, name: string) => RenameResult;
  /** Merges the given fields into the project brief; empty strings clear a field. */
  updateProjectBrief: (id: string, brief: ProjectBrief) => void;
  setProjectAlignments: (id: string, alignments: Alignment[]) => { ok: true } | { ok: false; reason: 'notFound' };
  deleteProject: (id: string) => void;
  addRelation: (from: string, to: string, kind: RelationKind, note?: string) => AddRelationResult;
  removeRelation: (id: string) => void;
  /** Folds `absorbId` into `keepId` (same company): inputs, relations and history move, the absorbed project's data is deleted. */
  mergeProjects: (keepId: string, absorbId: string, options: MergeOptions) => MergeResult;
  dismissMergeWarning: (a: string, b: string, score: number) => void;
  restoreMergeWarning: (id: string) => void;
  setTarget: (target: WorkTarget) => void;
  setStep: (step: ImprovementStep) => void;
  /** FR-415: switches the active target between the worker's and the decision maker's view. */
  setViewpoint: (viewpoint: Viewpoint) => void;
}

export const PROJECTS_STORAGE_KEY = 'bas.projects';
export const SCOPE_PREFIX = 'bas.scope.';

const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const now = () => new Date().toISOString();

type DeletionListener = (projectId: string) => void;
const deletionListeners = new Set<DeletionListener>();

/** Modules that keep project data outside localStorage (e.g. IndexedDB) purge it here. Returns an unsubscribe. */
export function onProjectDeleted(fn: DeletionListener): () => void {
  deletionListeners.add(fn);
  return () => deletionListeners.delete(fn);
}

/** Remove every scoped key of a project, so deleted data cannot reappear in another project. */
function purgeScope(scope: string) {
  const prefix = `${SCOPE_PREFIX}${scope}.`;
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k?.startsWith(prefix)) localStorage.removeItem(k);
  }
}

/** Merge `patch` into `base`: strings are trimmed, and empty strings or empty arrays remove the field. */
function mergeFields<T extends object>(base: T | undefined, patch: object): T {
  const out: Record<string, unknown> = { ...(base ?? {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    const value = typeof v === 'string' ? v.trim() : v;
    if (value === '' || (Array.isArray(value) && value.length === 0)) delete out[k];
    else out[k] = value;
  }
  return out as T;
}

/** True when adding from→to as a dependency would close a loop (to already depends on from, directly or not). */
export function closesCycle(relations: ProjectRelation[], from: string, to: string): boolean {
  const next = new Map<string, string[]>();
  for (const r of relations) if (r.kind === 'dependsOn') next.set(r.from, [...(next.get(r.from) ?? []), r.to]);
  const seen = new Set<string>();
  const stack = [to];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === from) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(next.get(id) ?? []));
  }
  return false;
}

const samePairOf = (x: string, y: string) => (r: { from: string; to: string }) => (r.from === x && r.to === y) || (r.from === y && r.to === x);

/**
 * What merging `absorbId` into `keepId` does to the relations: the pair's own relation goes, each other relation of
 * the absorbed project is re-pointed at the kept one unless the kept one already has a relation with that project
 * (one per pair) or the re-pointed dependency would close a loop.
 */
export function planRelationMerge(relations: ProjectRelation[], keepId: string, absorbId: string): RelationMergePlan {
  const touches = (r: ProjectRelation) => r.from === absorbId || r.to === absorbId;
  const out = relations.filter((r) => !touches(r));
  const moved: ProjectRelation[] = [];
  const dropped: RelationMergePlan['dropped'] = [];
  for (const r of relations.filter(touches)) {
    const from = r.from === absorbId ? keepId : r.from;
    const to = r.to === absorbId ? keepId : r.to;
    if (from === to) dropped.push({ relation: r, reason: 'pair' });
    else if (out.some(samePairOf(from, to))) dropped.push({ relation: r, reason: 'duplicate' });
    else if (r.kind === 'dependsOn' && closesCycle(out, from, to)) dropped.push({ relation: r, reason: 'cycle' });
    else {
      const next = { ...r, from, to };
      out.push(next);
      moved.push(next);
    }
  }
  return { relations: out, moved, dropped };
}

export const useProjects = create<ProjectsState>()(
  persist(
    (set, get) => ({
      companies: [],
      projects: [],
      relations: [],
      mergeDismissals: [],
      target: { kind: 'demo' },
      lastProjectId: null,
      demoStep: 'asis',
      demoViewpoint: 'worker',
      addCompany: (raw, profile) => {
        const name = raw.trim();
        if (!name) return { ok: false, reason: 'emptyName' };
        if (get().companies.some((c) => c.name === name)) return { ok: false, reason: 'duplicate' };
        const id = newId('co');
        set((s) => ({ companies: [...s.companies, { ...mergeFields<CompanyProfile>({}, profile ?? {}), id, name, createdAt: now() }] }));
        return { ok: true, id };
      },
      renameCompany: (id, raw) => {
        const name = raw.trim();
        if (!name) return { ok: false, reason: 'emptyName' };
        if (!get().companies.some((c) => c.id === id)) return { ok: false, reason: 'notFound' };
        if (get().companies.some((c) => c.id !== id && c.name === name)) return { ok: false, reason: 'duplicate' };
        set((s) => ({ companies: s.companies.map((c) => c.id === id ? { ...c, name } : c) }));
        return { ok: true };
      },
      updateCompanyProfile: (id, profile) => {
        const { officialUrl, industry, notes } = profile;
        set((s) => ({
          companies: s.companies.map((c) => {
            if (c.id !== id) return c;
            const { id: cid, name, createdAt } = c;
            return { ...mergeFields<CompanyProfile>(c, { officialUrl, industry, notes }), id: cid, name, createdAt };
          }),
        }));
      },
      setCompanyAnchor: (id, anchor) => {
        if (!get().companies.some((c) => c.id === id)) return { ok: false, reason: 'notFound' };
        const saved = saveCompanyAnchor(id, anchor);
        set((s) => ({
          companies: s.companies.map((c) => c.id === id
            ? { ...c, anchorRef: { key: companyAnchorKey(id), version: saved.version, asOf: saved.anchor.asOf } }
            : c),
        }));
        return { ok: true, version: saved.version };
      },
      deleteCompany: (id) => {
        get().projects.filter((p) => p.companyId === id).forEach((p) => get().deleteProject(p.id));
        deleteCompanyAnchor(id);
        void deleteCompanyLayer(id).catch(() => undefined);
        localStorage.removeItem(alignmentEvaluationKey(id));
        set((s) => ({
          companies: s.companies.filter((c) => c.id !== id),
          relations: s.relations.filter((r) => r.companyId !== id),
          mergeDismissals: s.mergeDismissals.filter((d) => d.companyId !== id),
        }));
      },
      addProject: (companyId, raw, brief) => {
        const name = raw.trim();
        if (!name) return { ok: false, reason: 'emptyName' };
        if (!get().companies.some((c) => c.id === companyId)) return { ok: false, reason: 'noCompany' };
        const siblings = get().projects.filter((p) => p.companyId === companyId);
        if (siblings.length >= MAX_PROJECTS_PER_COMPANY) return { ok: false, reason: 'limit' };
        if (siblings.some((p) => p.name === name)) return { ok: false, reason: 'duplicate' };
        const id = newId('pj');
        const cleaned = brief ? mergeFields<ProjectBrief>({}, brief) : {};
        const project: Project = { id, companyId, name, createdAt: now(), step: 'asis', ...(Object.keys(cleaned).length ? { brief: cleaned } : {}) };
        set((s) => ({ projects: [...s.projects, project] }));
        return { ok: true, id };
      },
      renameProject: (id, raw) => {
        const name = raw.trim();
        if (!name) return { ok: false, reason: 'emptyName' };
        const project = get().projects.find((p) => p.id === id);
        if (!project) return { ok: false, reason: 'notFound' };
        if (get().projects.some((p) => p.id !== id && p.companyId === project.companyId && p.name === name)) return { ok: false, reason: 'duplicate' };
        set((s) => ({ projects: s.projects.map((p) => p.id === id ? { ...p, name } : p) }));
        return { ok: true };
      },
      updateProjectBrief: (id, brief) => {
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== id) return p;
            const merged = mergeFields<ProjectBrief>(p.brief, brief);
            const { brief: _old, ...rest } = p;
            return Object.keys(merged).length ? { ...rest, brief: merged } : rest;
          }),
        }));
      },
      setProjectAlignments: (id, alignments) => {
        if (!get().projects.some((p) => p.id === id)) return { ok: false, reason: 'notFound' };
        const parsed = alignments.map((entry) => AlignmentSchema.parse(entry));
        set((s) => ({ projects: s.projects.map((p) => p.id === id ? { ...p, alignments: parsed } : p) }));
        return { ok: true };
      },
      deleteProject: (id) => {
        purgeScope(id);
        deletionListeners.forEach((fn) => fn(id));
        set((s) => ({
          projects: s.projects.filter((p) => p.id !== id),
          relations: s.relations.filter((r) => r.from !== id && r.to !== id),
          mergeDismissals: s.mergeDismissals.filter((d) => d.a !== id && d.b !== id),
          target: s.target.kind === 'project' && s.target.projectId === id ? { kind: 'demo' } : s.target,
          lastProjectId: s.lastProjectId === id ? null : s.lastProjectId,
        }));
      },
      addRelation: (from, to, kind, note) => {
        if (from === to) return { ok: false, reason: 'self' };
        const { projects, relations } = get();
        const a = projects.find((p) => p.id === from);
        const b = projects.find((p) => p.id === to);
        if (!a || !b) return { ok: false, reason: 'notFound' };
        if (a.companyId !== b.companyId) return { ok: false, reason: 'otherCompany' };
        const samePair = (r: ProjectRelation) => (r.from === from && r.to === to) || (r.from === to && r.to === from);
        // One relation per pair (a reverse dependency would be a cycle anyway).
        if (relations.some(samePair)) return { ok: false, reason: 'duplicate' };
        if (kind === 'dependsOn' && closesCycle(relations, from, to)) return { ok: false, reason: 'cycle' };
        const id = newId('rel');
        const trimmed = note?.trim();
        set((s) => ({ relations: [...s.relations, { id, companyId: a.companyId, from, to, kind, createdAt: now(), ...(trimmed ? { note: trimmed } : {}) }] }));
        return { ok: true, id };
      },
      removeRelation: (id) => set((s) => ({ relations: s.relations.filter((r) => r.id !== id) })),
      mergeProjects: (keepId, absorbId, options) => {
        if (keepId === absorbId) return { ok: false, reason: 'self' };
        const { projects, relations, target } = get();
        const keep = projects.find((p) => p.id === keepId);
        const absorb = projects.find((p) => p.id === absorbId);
        if (!keep || !absorb) return { ok: false, reason: 'notFound' };
        if (keep.companyId !== absorb.companyId) return { ok: false, reason: 'otherCompany' };
        const name = (options.name ?? keep.name).trim();
        if (!name) return { ok: false, reason: 'emptyName' };
        if (projects.some((p) => p.id !== keepId && p.id !== absorbId && p.companyId === keep.companyId && p.name === name)) return { ok: false, reason: 'duplicate' };
        const plan = planRelationMerge(relations, keepId, absorbId);
        const record: MergeRecord = {
          name: absorb.name, createdAt: absorb.createdAt, mergedAt: now(), reasons: options.reasons, score: options.score, hadPack: options.hadPack,
          ...(absorb.brief ? { brief: absorb.brief } : {}),
          ...(absorb.alignments ? { alignments: absorb.alignments } : {}),
        };
        const wasActive = target.kind === 'project' && target.projectId === absorbId;
        // Re-point first, so deleting the absorbed project (its scoped data, pack and listeners) leaves the moved relations.
        set({ relations: plan.relations });
        get().deleteProject(absorbId);
        const brief = mergeFields<ProjectBrief>({}, options.brief);
        set((s) => ({
          projects: s.projects.map((p) => {
            if (p.id !== keepId) return p;
            const { brief: _old, ...rest } = p;
            return {
              ...rest, name,
              ...(Object.keys(brief).length ? { brief } : {}),
              mergedFrom: [...(p.mergedFrom ?? []), ...(absorb.mergedFrom ?? []), record],
            };
          }),
          ...(wasActive ? { target: { kind: 'project' as const, projectId: keepId }, lastProjectId: keepId } : {}),
        }));
        return { ok: true, moved: plan.moved, dropped: plan.dropped };
      },
      dismissMergeWarning: (a, b, score) => {
        const pa = get().projects.find((p) => p.id === a);
        if (!pa || !get().projects.some((p) => p.id === b)) return;
        set((s) => ({
          mergeDismissals: [
            ...s.mergeDismissals.filter((d) => !samePairOf(a, b)({ from: d.a, to: d.b })),
            { id: newId('mdis'), companyId: pa.companyId, a, b, score, at: now() },
          ],
        }));
      },
      restoreMergeWarning: (id) => set((s) => ({ mergeDismissals: s.mergeDismissals.filter((d) => d.id !== id) })),
      setTarget: (target) => set(target.kind === 'project' ? { target, lastProjectId: target.projectId } : { target }),
      setStep: (step) => {
        const t = get().target;
        if (t.kind === 'demo') set({ demoStep: step });
        else set((s) => ({ projects: s.projects.map((p) => (p.id === t.projectId ? { ...p, step } : p)) }));
      },
      setViewpoint: (viewpoint) => {
        if (!isViewpoint(viewpoint)) return;
        const t = get().target;
        if (t.kind === 'demo') set({ demoViewpoint: viewpoint });
        else get().updateProjectBrief(t.projectId, { viewpoint });
      },
    }),
    {
      name: PROJECTS_STORAGE_KEY,
      // Stays at version 1: device storage validates bas.projects as version 1. Old step ids are mapped on every load.
      version: 1,
      storage: createJSONStorage(() => localStorage),
      merge: (persisted, current) => {
        const s = { ...((persisted ?? {}) as Partial<ProjectsState>) } as { projects?: { step?: unknown }[]; demoStep?: unknown };
        if (Array.isArray(s.projects)) s.projects = s.projects.map((p) => ({ ...p, step: migrateStep(p.step) }));
        if ('demoStep' in s) s.demoStep = migrateStep(s.demoStep);
        const v = s as { demoViewpoint?: unknown };
        if ('demoViewpoint' in v && !isViewpoint(v.demoViewpoint)) delete v.demoViewpoint;
        return { ...current, ...(s as Partial<ProjectsState>) };
      },
      partialize: ({ companies, projects, relations, mergeDismissals, target, lastProjectId, demoStep, demoViewpoint }) => ({ companies, projects, relations, mergeDismissals, target, lastProjectId, demoStep, demoViewpoint }),
    },
  ),
);
syncDeviceStore(PROJECTS_STORAGE_KEY, () => useProjects.persist.rehydrate());
// FR-342: packs of one company share its company layer.
setPackCompanyResolver((projectId) => useProjects.getState().projects.find((p) => p.id === projectId)?.companyId);

/**
 * FR-370: deletes the working data of a scope ('demo' or a project id) while keeping the project registered. The
 * imported pack is removed by the deletion listeners in the background; await deleteImportedPack to be sure.
 */
export function wipeScopeWorkData(scope: string) {
  purgeScope(scope);
  deletionListeners.forEach((fn) => fn(scope));
}

/**
 * FR-370: deletes what a company's projects learned (scoped data, packs, ink, the company anchor and alignment
 * evaluation, project alignments) and keeps the company, its projects, names, briefs and relations registered.
 */
export function wipeCompanyWorkData(companyId: string) {
  const { projects } = useProjects.getState();
  for (const p of projects) if (p.companyId === companyId) wipeScopeWorkData(p.id);
  purgeScope(companyId);
  deleteCompanyAnchor(companyId);
  localStorage.removeItem(alignmentEvaluationKey(companyId));
  useProjects.setState((s) => ({
    companies: s.companies.map((c) => {
      if (c.id !== companyId || !c.anchorRef) return c;
      const { anchorRef: _drop, ...rest } = c;
      return rest;
    }),
    projects: s.projects.map((p) => {
      if (p.companyId !== companyId || !p.alignments) return p;
      const { alignments: _drop, ...rest } = p;
      return rest;
    }),
  }));
}

/** A target's storage scope. The default demo and each catalog demo have independent work data. */
export function scopeOf(target: WorkTarget): string {
  return target.kind === 'demo' ? (target.packId ? `demo.${target.packId}` : 'demo') : target.projectId;
}

export function currentScope(): string {
  return scopeOf(useProjects.getState().target);
}

export function useCurrentScope(): string {
  return useProjects((s) => scopeOf(s.target));
}

/** Company work stays within its company; the demo remains an explicit entry to manage all companies. */
export function companiesForTarget({ companies, projects, target }: Pick<ProjectsState, 'companies' | 'projects' | 'target'>): Company[] {
  if (target.kind === 'demo') return companies;
  const companyId = projects.find((p) => p.id === target.projectId)?.companyId;
  return companies.filter((c) => c.id === companyId);
}

export function useWorkCompanies(): Company[] {
  return useProjects(useShallow(companiesForTarget));
}

export function useActiveProject(): { project: Project | null; company: Company | null; step: ImprovementStep } {
  return useProjects(useShallow((s: ProjectsState) => {
    if (s.target.kind === 'demo') return { project: null, company: null, step: s.demoStep };
    const projectId = s.target.projectId;
    const project = s.projects.find((p) => p.id === projectId) ?? null;
    const company = project ? s.companies.find((c) => c.id === project.companyId) ?? null : null;
    return { project, company, step: project?.step ?? 'asis' };
  }));
}

/** FR-415: the active target's persona fields and the view it is read in. */
export function personaOf(s: Pick<ProjectsState, 'target' | 'projects' | 'demoViewpoint'>): { brief: PersonaFields | undefined; viewpoint: Viewpoint } {
  if (s.target.kind === 'demo') return { brief: undefined, viewpoint: s.demoViewpoint ?? 'worker' };
  const projectId = s.target.projectId;
  const brief = s.projects.find((p) => p.id === projectId)?.brief;
  return { brief, viewpoint: viewpointOf(brief) };
}

export function useActivePersona(): { brief: PersonaFields | undefined; viewpoint: Viewpoint } {
  return useProjects(useShallow(personaOf));
}

export interface ScopedState<T> {
  scope: string;
  value: T;
  set: (update: T | ((prev: T) => T)) => void;
  reset: () => void;
}

export function scopedKey(scope: string, name: string): string {
  return `${SCOPE_PREFIX}${scope}.${name}`;
}

/**
 * A store whose value lives under `bas.scope.<scope>.<name>` and is swapped when the work target changes.
 * `initial(scope)` lets the demo scope start from sample data while new projects start empty.
 */
export function createScopedStore<T>(name: string, initial: (scope: string) => T): UseBoundStore<StoreApi<ScopedState<T>>> {
  const load = (scope: string): T => {
    try {
      const raw = localStorage.getItem(scopedKey(scope, name));
      return raw === null ? initial(scope) : (JSON.parse(raw) as T);
    } catch {
      return initial(scope);
    }
  };
  const save = (scope: string, value: T) => localStorage.setItem(scopedKey(scope, name), JSON.stringify(value));
  const scope0 = currentScope();
  const store = create<ScopedState<T>>()((set, get) => ({
    scope: scope0,
    value: load(scope0),
    set: (update) => {
      const next = typeof update === 'function' ? (update as (p: T) => T)(get().value) : update;
      save(get().scope, next);
      set({ value: next });
    },
    reset: () => {
      localStorage.removeItem(scopedKey(get().scope, name));
      set({ value: initial(get().scope) });
    },
  }));
  useProjects.subscribe((s) => {
    const scope = scopeOf(s.target);
    if (scope !== store.getState().scope) store.setState({ scope, value: load(scope) });
  });
  if (typeof window !== 'undefined') window.addEventListener('bas-device-change', (event) => {
    if (event instanceof CustomEvent && event.detail === scopedKey(store.getState().scope, name)) {
      store.setState({ value: load(store.getState().scope) });
    }
  });
  return store;
}
