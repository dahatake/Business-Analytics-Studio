import { AiPlatformExtension, BusinessAnalysisExtension, DelayCostExtension, RequirementEvidenceExtension, type WorkflowExtension } from '../../data/extensionSchemas.ts';
import type { Entity, EntityOf } from '../../data/schema.ts';
import { rankIssues, type RankedIssue } from '../../domain/priority.ts';
import { DEFAULT_WEIGHTS } from '../../domain/summary.ts';
import { makeFormatters, type Lang } from '../../i18n/core.ts';
import type { ImprovementStep } from '../../state/projects.ts';
import { loc, type Localizable } from '../../state/text.ts';
import { buildProcess, type ProcessView } from '../process/model.ts';
import { entityVisible } from './deliverableDraft.ts';
import { isQualifiedOut, threadOf, type CheckContext } from './deliverables.ts';
import type { KpiDef } from './model.ts';
import { emptyStrategy, type StrategyThread, type ThreadSolution } from './strategy.ts';
import type { DocContext } from './solutionDocs.ts';
import type { buildDecisionReview } from './decisionReview.ts';
import type { WhyChains } from '../why/chains.ts';
import { stepBriefContext } from './overviewModel.ts';
import { RAW, TO_FILL_MARK, TraceIds, type Bi, type Block, type DocId, type Evidence, type Gap, type RawId } from './analysisPackageModel.ts';

export interface PackageInput {
  ctx: CheckContext;
  /** The process the project works on (its edit, else the pack's); null when there is none. */
  workflow: WorkflowExtension | null;
  audience: 'internal' | 'external';
  lang: Lang;
  company: string;
  project: string;
  /** FR-402: the project's business analysis data (its edits, else the pack's); absent = read from the pack. */
  businessAnalysis?: BusinessAnalysisExtension | null;
  decisionState?: Parameters<typeof buildDecisionReview>[3];
  whyChains?: WhyChains;
  /** ISO timestamp written into the package (passed in so the same data gives the same package). */
  generatedAt: string;
}

export type BaData = BusinessAnalysisExtension;
type BaProcess = NonNullable<BaData['processes']>[number];
type DelayRow = { value?: number; duration?: number; impact?: number; by: 'human' | 'pack' };

/** Everything the document builders read, resolved once for the audience. */
export interface Kit {
  input: PackageInput;
  lang: Lang;
  L: (b: Bi) => string;
  fmt: ReturnType<typeof makeFormatters>;
  internal: boolean;
  ids: TraceIds;
  ctx: DocContext & CheckContext;
  thread: StrategyThread;
  ranked: RankedIssue[];
  issues: EntityOf<'issue'>[];
  pursued: EntityOf<'issue'>[];
  causes: EntityOf<'cause'>[];
  solutions: EntityOf<'solution'>[];
  inits: EntityOf<'initiative'>[];
  sources: EntityOf<'source'>[];
  packKpis: EntityOf<'kpi'>[];
  kpis: KpiDef[];
  aiSolutions: EntityOf<'solution'>[];
  process: ProcessView | null;
  ba: BaData | null;
  aiPlatform: AiPlatformExtension | null;
  evidenceItems: RequirementEvidenceExtension['items'];
  delay: Map<string, DelayRow>;
  get: (id: string) => Entity | undefined;
  name: (id: string) => string;
  text: (t: Localizable | undefined) => string;
  ev: (e: Entity) => Evidence;
  hasSource: (e: Entity) => boolean;
  field: (step: ImprovementStep, id: string) => { text: string; evidence: Evidence } | null;
  threadSolution: (id: string) => ThreadSolution | undefined;
  processOf: (stageId: string) => BaProcess | undefined;
  stageIssues: (stageId: string) => string[];
  solutionStages: (solutionId: string) => string[];
  gaps: Gap[];
  gap: (docId: DocId, sectionId: string, what: Bi | string, raw: RawId, where: Bi, href: string, step: ImprovementStep) => Block;
}

const HYPOTHESIS = /【仮説】|\[Hypothesis\]/i;
const PROVISIONAL = /【仮評価】|\[Provisional rating\]/i;
/** Microsoft products whose capability is AI (Copilot, Foundry, Azure OpenAI, Azure AI services, Azure Machine Learning). */
const AI_PRODUCT = /Copilot|Foundry|OpenAI|Azure AI|Machine Learning/i;
export const isProvisional = (e: Entity) => PROVISIONAL.test(`${e.description.ja} ${e.description.en}`);

export function makeKit(input: PackageInput): Kit {
  const { lang, audience } = input;
  const L = (b: Bi) => b[lang];
  const internal = audience === 'internal';
  const base = input.ctx;
  const complete = { ...base, strategy: base.strategy ?? emptyStrategy(), objectives: base.objectives ?? [], projectObjectiveIds: base.projectObjectiveIds ?? [] };
  const ctx = stepBriefContext(complete, audience);
  const show = entityVisible(ctx, audience);
  const of = <K extends Entity['kind']>(kind: K) => ctx.pack.pack.entities.filter((e): e is EntityOf<K> => e.kind === kind && show(e));
  const get = (id: string) => {
    const e = ctx.pack.byId.get(id);
    return e && show(e) ? e : undefined;
  };
  const text = (t: Localizable | undefined) => (t === undefined ? '' : loc(t, lang).trim());
  const issues = of('issue');
  const ranked = rankIssues(issues, DEFAULT_WEIGHTS);
  const pursued = ranked.map((r) => r.issue).filter((i) => !isQualifiedOut(ctx.deliverables, i.id));
  const solutions = of('solution');
  const visibleSolutionIds = new Set(solutions.map((s) => s.id));
  const raw = ctx.pack.pack.extensions ?? {};
  const parsed = <T>(schema: { safeParse: (v: unknown) => { success: boolean; data?: T } }, v: unknown): T | null => {
    const r = schema.safeParse(v);
    return r.success && r.data !== undefined ? r.data : null;
  };
  // Internal-only material (FR-117): rules, AI platform state, capabilities, risks and decisions never reach an external reader.
  const ba = internal ? (input.businessAnalysis !== undefined ? input.businessAnalysis : parsed<BaData>(BusinessAnalysisExtension, raw.businessAnalysis)) : null;
  const aiPlatform = internal ? parsed<AiPlatformExtension>(AiPlatformExtension, raw.aiPlatform) : null;
  const evidenceItems = internal ? parsed<RequirementEvidenceExtension>(RequirementEvidenceExtension, raw.requirementEvidence)?.items ?? [] : [];
  const thread = threadOf(ctx);
  const threadSolution = (id: string) => thread.solutions.find((s) => s.id === id);
  const aiIds = new Set<string>([
    ...thread.solutions.filter((s) => s.type === 'prompt' || s.type === 'agent').map((s) => s.id),
    // A solution built on an AI product of the catalog (FR-394) uses AI even when its type is an application.
    ...solutions.filter((s) => s.msProducts.some((p) => AI_PRODUCT.test(p))).map((s) => s.id),
    ...Object.keys(ctx.strategy.approaches ?? {}),
    ...(aiPlatform?.areas ?? []).flatMap((a) => a.solutionIds),
  ].filter((id) => visibleSolutionIds.has(id)));
  const aiSolutions = solutions.filter((s) => aiIds.has(s.id));
  const process = internal && input.workflow ? buildProcess(input.workflow) : null;
  const processOf = (stageId: string) => ba?.processes?.find((p) => p.stageId === stageId);
  const stageIssues = (stageId: string) => [...new Set([
    ...(processOf(stageId)?.issueIds ?? []),
    ...(ba?.capabilities ?? []).filter((c) => c.stageIds?.includes(stageId)).flatMap((c) => c.issueIds ?? []),
  ])].filter((id) => !!get(id));
  const solutionStages = (solutionId: string) => {
    const s = solutions.find((x) => x.id === solutionId);
    if (!s || !process) return [];
    return process.steps.filter((st) => stageIssues(st.id).some((id) => s.issueIds.includes(id))
      || (ba?.risks ?? []).some((r) => r.solutionIds?.includes(solutionId) && r.stageIds?.includes(st.id))).map((st) => st.id);
  };

  const delay = new Map<string, DelayRow>();
  for (const item of (internal ? parsed<DelayCostExtension>(DelayCostExtension, raw.delayCost)?.items : undefined) ?? []) {
    if (!get(item.issueId)) continue;
    delay.set(item.issueId, { ...(item.valuePerMonthJpy ? { value: item.valuePerMonthJpy.mode } : {}), ...(item.durationMonths ? { duration: item.durationMonths.mode } : {}), ...(item.impactMonths ? { impact: item.impactMonths.mode } : {}), by: 'pack' });
  }
  for (const [issueId, e] of Object.entries(ctx.deliverables.delayEstimates ?? {})) {
    if (!get(issueId)) continue;
    delay.set(issueId, { ...(e.valuePerMonthJpy ? { value: e.valuePerMonthJpy.mode } : {}), ...(e.durationMonths ? { duration: e.durationMonths.mode } : {}), ...(e.impactMonths ? { impact: e.impactMonths.mode } : {}), by: 'human' });
  }

  const ids = new TraceIds();
  ctx.objectives.forEach((o) => ids.add('OBJ', o.id, o.text));
  ctx.kpi.okrs.forEach((o) => ids.add('OKR', o.id, text(o.objective)));
  ctx.kpi.kpis.forEach((k) => ids.add('KPI', k.id, text(k.name)));
  const packKpis = of('kpi');
  packKpis.forEach((k) => ids.add('KPI', k.id, text(k.name)));
  (ba?.capabilities ?? []).forEach((c) => ids.add('CAP', c.id, text(c.name)));
  (process?.steps ?? []).forEach((s) => ids.add('PRC', s.id, text(s.name)));
  issues.forEach((i) => ids.add('ISS', i.id, text(i.name)));
  const causes = of('cause');
  causes.forEach((c) => ids.add('CAU', c.id, text(c.name)));
  solutions.forEach((s) => ids.add('SOL', s.id, text(s.name)));
  aiSolutions.forEach((s) => ids.add('AI', s.id, text(s.name)));
  const inits = of('initiative');
  inits.forEach((i) => ids.add('INI', i.id, text(i.name)));
  (ba?.risks ?? []).forEach((r) => ids.add('RSK', r.id, text(r.title)));
  (ba?.decisions ?? []).forEach((d) => ids.add('DEC', d.id, text(d.question)));
  pursued.forEach((i) => {
    const f = ctx.deliverables.framings?.[i.id];
    if (f) ids.add('DEC', `framing:${i.id}`, f.question);
  });

  const gaps: Gap[] = [];
  const gap: Kit['gap'] = (docId, sectionId, what, rawId, where, href, step) => {
    const g: Gap = { id: `${docId}.${sectionId}.${gaps.filter((x) => x.docId === docId && x.sectionId === sectionId).length + 1}`, docId, sectionId, what: typeof what === 'string' ? what : L(what), raw: L(RAW[rawId]), where: L(where), href, step };
    gaps.push(g);
    return { kind: 'gap', gap: g };
  };

  return {
    input, lang, L, fmt: makeFormatters(lang), internal, ids, ctx, thread, ranked, issues, pursued, causes, solutions, inits,
    sources: of('source'), packKpis, kpis: ctx.kpi.kpis, aiSolutions, process, ba, aiPlatform, evidenceItems, delay,
    get,
    name: (id: string) => {
      const e = get(id);
      if (e) return text(e.name);
      const k = ctx.kpi.kpis.find((x) => x.id === id);
      return k ? text(k.name) : '—';
    },
    text,
    hasSource: (e) => e.sourceIds.some((id) => get(id)?.kind === 'source'),
    ev: (e) => {
      const d = `${e.description.ja} ${e.description.en}`;
      if (HYPOTHESIS.test(d)) return 'hypothesis';
      return 'toConfirm';
    },
    field: (step, id) => {
      const v = ctx.deliverables.docs[step]?.[id];
      const t = v?.text.trim() ?? '';
      if (!t || t.includes(TO_FILL_MARK.ja) || t.includes(TO_FILL_MARK.en)) return null;
      return { text: t, evidence: v?.author === 'ai' && !v.approved ? 'hypothesis' : 'toConfirm' };
    },
    threadSolution, processOf, stageIssues, solutionStages, gaps, gap,
  };
}

/** Short display of a localizable list. */
export const joinTexts = (k: Kit, list: readonly (Localizable | undefined)[] | undefined) => (list ?? []).map((x) => k.text(x)).filter(Boolean).join(k.lang === 'ja' ? '、' : ', ') || '—';

/** Common places to enter missing data. */
export const WHERE = {
  pack: { ja: 'Projectパック（［Projectパック］画面の「業務分析の追加取得プロンプト」で取得して取り込む）', en: 'Project pack (collect with the "business analysis supplement prompt" on the Project pack screen and import it)' },
  process: { ja: '［業務プロセス］画面（ステップの数値・根拠・時間単価）', en: 'Business process screen (step figures, evidence, hourly rate)' },
  relations: { ja: '関係の表（課題・原因・解決策・KPI・施策の編集）', en: 'Relation table (edit issues, causes, solutions, KPIs, initiatives)' },
  kpi: { ja: '［分析］の KPI / OKR', en: 'Analysis → KPI / OKR' },
  qualify: { ja: 'ステップ 1 の課題の見極め・論点の設定', en: 'Step 1 issue qualification and framing' },
  solution: { ja: 'ステップ 4 ソリューション作成（種類・貢献・成果物の節）', en: 'Step 4 solution design (type, contribution, document sections)' },
  ba: { ja: '［業務分析データ］画面（または Projectパックの「業務分析の追加取得」）', en: 'Business analysis data screen (or the Project pack\'s business analysis supplement)' },
} as const satisfies Record<string, Bi>;

export const fieldWhere = (step: ImprovementStep, label: Bi): Bi => ({
  ja: `ステップ「${STEP_JA[step]}」の成果物の欄「${label.ja}」`,
  en: `Step "${STEP_EN[step]}" deliverable field "${label.en}"`,
});
const STEP_JA: Record<ImprovementStep, string> = { asis: '現状分析', tobe: 'あるべき姿', kpi: 'KPI/OKR 定義', solution: 'ソリューション作成', deliverable: '要求定義・計画' };
const STEP_EN: Record<ImprovementStep, string> = { asis: 'Current state', tobe: 'To-be', kpi: 'KPI/OKR definition', solution: 'Solution design', deliverable: 'Requirements and plan' };
export const stepRoute = (step: ImprovementStep) => `/deliverables?step=${step}`;
