import { z } from 'zod';

/** Bilingual sample text or text typed by the user. */
export const LocalizableSchema = z.union([z.string(), z.object({ ja: z.string(), en: z.string() })]);
export const ClassificationSchema = z.enum(['internal', 'shareable']);
export type Classification = z.infer<typeof ClassificationSchema>;

/* ---------- Discussion (FR-042, FR-048〜FR-050) ---------- */

/** 論点 (discussion theme). `parentId` builds the discussion tree (FR-042). */
export const ThemeSchema = z.object({
  id: z.string().min(1),
  parentId: z.string().nullable(),
  title: LocalizableSchema,
  classification: ClassificationSchema,
  /** Customer-pack entity ids this theme concerns (issues, solutions, KPIs, people). */
  relatedIds: z.array(z.string()),
});
export type Theme = z.infer<typeof ThemeSchema>;

/** decision = the customer's decision (human); suggestion = AI proposal (FR-050); action = 次のアクション. */
export const RECORD_KINDS = ['decision', 'suggestion', 'action', 'note'] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export const DiscussionRecordSchema = z.object({
  id: z.string().min(1),
  themeId: z.string().min(1),
  kind: z.enum(RECORD_KINDS),
  author: z.enum(['human', 'ai']),
  text: LocalizableSchema,
  owner: z.string().optional(),
  due: z.string().optional(),
  done: z.boolean().optional(),
  /** The AI answer came from a registered mock (must be labelled as mock). */
  mock: z.boolean().optional(),
  classification: ClassificationSchema,
  createdAt: z.string(),
});
export type DiscussionRecord = z.infer<typeof DiscussionRecordSchema>;

export const DiscussionDataSchema = z.object({
  themes: z.array(ThemeSchema),
  records: z.array(DiscussionRecordSchema),
});
export type DiscussionData = z.infer<typeof DiscussionDataSchema>;

/* ---------- KPI / OKR (FR-153, FR-154) ---------- */

/**
 * Where a KPI/OKR comes from (FR-313). customerDefined = the customer's own definition (scorecard, OKR sheet, plan),
 * companyAnchor = the company's published or stated objective/KPI, proposed = defined in this app because none was
 * found; a proposal is a hypothesis until the sponsor agrees to it.
 */
export const KPI_ORIGINS = ['customerDefined', 'companyAnchor', 'proposed'] as const;
export type KpiOrigin = (typeof KPI_ORIGINS)[number];

/**
 * FR-341: the organisation a KPI/OKR belongs to, on the same four levels as companyAnchor statedObjectives.scope.
 * group = グループ・持株会社, legalEntity = 全社・事業会社 (one legal entity), business = 事業部・事業本部,
 * department = 部門・チーム. inferred = the level/name was estimated from the purpose and Work IQ material, not stated.
 */
export const ORG_LEVELS = ['group', 'legalEntity', 'business', 'department'] as const;
export type OrgLevel = (typeof ORG_LEVELS)[number];
export const KpiOrgSchema = z.object({
  level: z.enum(ORG_LEVELS),
  name: z.string().optional(),
  inferred: z.boolean().optional(),
});
export type KpiOrg = z.infer<typeof KpiOrgSchema>;

export const KpiDefSchema = z.object({
  id: z.string().min(1),
  name: LocalizableSchema,
  unit: LocalizableSchema,
  baseline: z.number(),
  current: z.number(),
  target: z.number(),
  deadline: z.string(),
  origin: z.enum(KPI_ORIGINS).optional(),
  /** Pack source entity ids (or anchor source ids) the definition comes from. */
  sourceIds: z.array(z.string()).optional(),
  /** FR-325: the internal KPI/OKR candidate (extensions.okr) this KPI was adopted from. */
  adoptedFrom: z.string().optional(),
  /** FR-341: the organisation the KPI belongs to (全社 / 事業部 …). */
  org: KpiOrgSchema.optional(),
  /** FR-368: when a person inspected a `proposed` (provisional) KPI; until then it is a placeholder. */
  reviewedAt: z.string().optional(),
});
export type KpiDef = z.infer<typeof KpiDefSchema>;

export const OkrSchema = z.object({
  id: z.string().min(1),
  objective: LocalizableSchema,
  keyResults: z.array(z.object({ id: z.string().min(1), text: LocalizableSchema, kpiId: z.string().min(1) })).min(1),
  origin: z.enum(KPI_ORIGINS).optional(),
  /** Company-anchor objective ids (statedObjectives) this objective serves: the company ↔ project link. */
  companyObjectiveIds: z.array(z.string()).optional(),
  /** FR-325: the internal KPI/OKR candidate (extensions.okr) this OKR was adopted from. */
  adoptedFrom: z.string().optional(),
  sourceIds: z.array(z.string()).optional(),
  /** FR-341: the organisation the objective belongs to (全社 / 事業部 …). */
  org: KpiOrgSchema.optional(),
  /** FR-368: when a person inspected a `proposed` (provisional) OKR. */
  reviewedAt: z.string().optional(),
});
export type Okr = z.infer<typeof OkrSchema>;

export const KpiDataSchema = z.object({ kpis: z.array(KpiDefSchema), okrs: z.array(OkrSchema) });
export type KpiData = z.infer<typeof KpiDataSchema>;

/* ---------- Analyses (FR-133〜FR-135) ---------- */

export const METHODS = ['swot', 'fiveForces', 'valueChain', 'threeC', 'bsc'] as const;
export type MethodId = (typeof METHODS)[number];

export const AnalysisItemSchema = z.object({
  id: z.string().min(1),
  category: z.string().min(1),
  text: LocalizableSchema,
  score: z.number(),
  weight: z.number(),
  author: z.enum(['human', 'ai', 'sample']),
  mock: z.boolean().optional(),
});
export type AnalysisItem = z.infer<typeof AnalysisItemSchema>;

/** FR-405: who a reflection question is for. */
export const REFLECTION_AUDIENCES = ['exec', 'staff', 'it'] as const;
export type ReflectionAudience = (typeof REFLECTION_AUDIENCES)[number];

/** FR-405: the hand-typed answers to the questions under an analysis result, and questions the user added. */
export const ReflectionSchema = z.object({
  /** Question id → answer. */
  answers: z.record(z.string(), z.object({ text: z.string(), at: z.string() })),
  custom: z.array(z.object({
    id: z.string().min(1),
    audience: z.enum(REFLECTION_AUDIENCES),
    question: z.string(),
    answer: z.string(),
    at: z.string(),
  })),
});
export type Reflection = z.infer<typeof ReflectionSchema>;

export const AnalysisSchema = z.object({
  id: z.string().min(1),
  method: z.enum(METHODS),
  title: LocalizableSchema,
  items: z.array(AnalysisItemSchema),
  /** Category id → weight (FR-134). */
  weights: z.record(z.string(), z.number()),
  createdAt: z.string(),
  updatedAt: z.string(),
  draft: z.object({
    items: z.array(AnalysisItemSchema),
    baseline: z.string(),
    lang: z.enum(['ja', 'en']),
    audience: z.enum(['internal', 'external']),
    at: z.string(),
  }).optional(),
  reflection: ReflectionSchema.optional(),
});
export type Analysis = z.infer<typeof AnalysisSchema>;

export const AnalysisDataSchema = z.object({
  analyses: z.array(AnalysisSchema),
  activeId: z.string().nullable(),
  /** Methods shown side by side on the analysis dashboard; absent = every method that has an analysis. */
  shownMethods: z.array(z.enum(METHODS)).optional(),
});
export type AnalysisData = z.infer<typeof AnalysisDataSchema>;

/** Everything the project module stores per project (exported/restored together). */
export interface ProjectData {
  discussion: DiscussionData;
  kpi: KpiData;
  analysis: AnalysisData;
}

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
