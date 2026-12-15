import type { Lang } from '../../i18n/core.ts';
import type { ImprovementStep } from '../../state/projects.ts';
import type { DecisionReview } from './decisionReview.ts';

/**
 * FR-401: the business analysis decision package (research report "業務分析ドキュメント_シナリオ別調査レポート").
 * A consultant's deliverables are not a fixed report set but documents chosen for the decision the client takes next and
 * linked to each other: objective → capability → process → facts → root cause → options → to-be → investment →
 * execution → benefits. This file holds the shared vocabulary: the documents of the standard minimum set (8 + 3 for AI),
 * the evidence labels, the raw material a missing item is filled from, and the traceability id prefixes.
 */

export type Bi = { ja: string; en: string };

/** How a statement is known. Every number and claim in the package carries one (report §7 "事実性"). */
export const EVIDENCE = ['fact', 'calc', 'estimate', 'hypothesis', 'toConfirm'] as const;
export type Evidence = (typeof EVIDENCE)[number];
export const EVIDENCE_LABEL: Record<Evidence, Bi> = {
  fact: { ja: '事実', en: 'Fact' },
  calc: { ja: '計算', en: 'Calculated' },
  estimate: { ja: '推定', en: 'Estimate' },
  hypothesis: { ja: '仮説', en: 'Hypothesis' },
  toConfirm: { ja: '要確認', en: 'To confirm' },
};
export const EVIDENCE_NOTE: Record<Evidence, Bi> = {
  fact: { ja: '記録で確認できる状態・件数など。原因や効果を証明するものではない', en: 'State or counts observable in the records, not proof of cause or effect' },
  calc: { ja: '登録値から計算した値。元の数字の確かさは出典で確認する', en: 'Computed from entered values; check the underlying sources' },
  estimate: { ja: '概算・推計。実測で置き換えるまで判断の根拠にしない', en: 'An approximation; replace it with a measurement before deciding on it' },
  hypothesis: { ja: '検証前の仮説（AI の提案を含む）', en: 'A hypothesis not yet tested (includes AI proposals)' },
  toConfirm: { ja: '人の記入・承認や出典の登録はある場合も、根拠との照合が必要', en: 'Check against the evidence even if entered, approved, or linked to a source' },
};

/** Marks an item the data cannot fill (the same marker as the requirements definition). */
export const TO_FILL_MARK: Bi = { ja: '【要記入】', en: '[TO FILL]' };

/** The documents of the standard minimum set (report §5): 8 core documents, and 3 more when AI is involved. */
export const CORE_DOCS = ['executiveSummary', 'scopeMethod', 'processInventory', 'asIsPerformance', 'issuesRootCauses', 'toBeTom', 'portfolioBusinessCase', 'roadmapKpiGovernance'] as const;
export const AI_DOCS = ['aiOpportunity', 'aiRiskOversight', 'pocBenefits'] as const;
export const DOC_IDS = [...CORE_DOCS, ...AI_DOCS] as const;
export type DocId = (typeof DOC_IDS)[number];

/** The report's three layers (§8): establish the facts, design the change, enable the decision and its execution. */
export type DocLayer = 'fact' | 'design' | 'decision';

export interface DocDef {
  id: DocId;
  layer: DocLayer;
  /** The improvement steps whose screen shows this document's open items. */
  steps: ImprovementStep[];
  title: Bi;
  /** The decision question the document answers (report §3 "答えるべき問い"). */
  question: Bi;
}

export const DOC_DEFS: Record<DocId, DocDef> = {
  executiveSummary: { id: 'executiveSummary', layer: 'decision', steps: ['deliverable'], title: { ja: '判断の要点（エグゼクティブサマリー）', en: 'Executive Summary' }, question: { ja: '誰が、何を、いつ決めるか。何に投資し、何をしないか', en: 'Who decides what, and when? What to invest in and what not' } },
  scopeMethod: { id: 'scopeMethod', layer: 'fact', steps: ['asis'], title: { ja: '分析範囲と方法', en: 'Analysis Scope and Methodology' }, question: { ja: '何を、どの範囲で、どの証拠と手法で分析したか', en: 'What was analysed, within which scope, on which evidence and with which methods' } },
  processInventory: { id: 'processInventory', layer: 'fact', steps: ['asis'], title: { ja: '業務プロセス一覧（Business Process Inventory）', en: 'Business Process Inventory' }, question: { ja: 'どの業務がどこにあり、誰が実行し、どれだけの量・コスト・リスクがあるか', en: 'Which work exists where, who does it, and how much volume, cost and risk it carries' } },
  asIsPerformance: { id: 'asIsPerformance', layer: 'fact', steps: ['asis'], title: { ja: '現状プロセスとパフォーマンス分析', en: 'As-Is Process and Performance Analysis' }, question: { ja: 'どの工程が、どれだけ遅く・高く・手戻りしているか', en: 'Which steps are slow, costly or reworked, and by how much' } },
  issuesRootCauses: { id: 'issuesRootCauses', layer: 'design', steps: ['asis'], title: { ja: '主要課題と根本原因', en: 'Key Issues and Root Causes' }, question: { ja: '何が本当の問題で、根本原因は何か', en: 'What the real problems are and what causes them' } },
  toBeTom: { id: 'toBeTom', layer: 'design', steps: ['tobe'], title: { ja: 'To-Be プロセスとターゲット・オペレーティング・モデル', en: 'To-Be Process / Target Operating Model' }, question: { ja: '将来どう働くべきか（業務・組織・人・技術・データ・統制を一体で）', en: 'How the work should run in future (process, organisation, people, technology, data and control together)' } },
  portfolioBusinessCase: { id: 'portfolioBusinessCase', layer: 'decision', steps: ['solution', 'deliverable'], title: { ja: '施策の組み合わせと投資判断の資料（ビジネスケース）', en: 'Initiative Portfolio and Business Case' }, question: { ja: 'どの施策に投資し、どれを見送るか。効果・費用・リスクは比較できるか', en: 'Which initiatives to fund and which to defer; are benefit, cost and risk comparable' } },
  roadmapKpiGovernance: { id: 'roadmapKpiGovernance', layer: 'decision', steps: ['kpi', 'deliverable'], title: { ja: 'ロードマップ・KPI・ガバナンス', en: 'Roadmap, KPI and Governance' }, question: { ja: 'どの順で実行し、何で成果を測り、誰が責任を持つか', en: 'In which order to execute, how to measure the outcome and who is accountable' } },
  aiOpportunity: { id: 'aiOpportunity', layer: 'design', steps: ['solution'], title: { ja: 'AI 機会と代替手段の評価', en: 'AI Opportunity and Alternatives Assessment' }, question: { ja: 'AI をどこに使うべきか。廃止・簡素化・標準化・ルール化の方が良くないか', en: 'Where AI should be used, and whether removing, simplifying, standardising or rules would do better' } },
  aiRiskOversight: { id: 'aiRiskOversight', layer: 'design', steps: ['solution'], title: { ja: 'AI リスクと人による監督の設計', en: 'AI Risk and Human Oversight Design' }, question: { ja: 'AI のリスクをどう管理し、人は何の判断・承認を保持するか', en: 'How AI risk is managed and which judgements and approvals people keep' } },
  pocBenefits: { id: 'pocBenefits', layer: 'decision', steps: ['kpi', 'solution', 'deliverable'], title: { ja: 'PoC 評価と効果実現計画', en: 'PoC Evaluation and Benefits Realization Plan' }, question: { ja: 'PoC で何を測り、どの条件で中止・修正・拡張し、効果をどう刈り取るか', en: 'What the PoC measures, when to stop, change or scale, and how the benefit is realised' } },
};

export const LAYER_LABEL: Record<DocLayer, Bi> = {
  fact: { ja: '第 1 層: 事実を確立する', en: 'Layer 1: establish the facts' },
  design: { ja: '第 2 層: 変革を設計する', en: 'Layer 2: design the change' },
  decision: { ja: '第 3 層: 意思決定と実行を可能にする', en: 'Layer 3: enable the decision and execution' },
};

/** The raw material an expert starts from (report §1.2); a missing item names the one that fills it. */
export const RAW = {
  eventLog: { ja: 'ERP・CRM・ワークフロー・チケットのイベントログ（Case ID・Activity・Timestamp）', en: 'Event logs of ERP, CRM, workflow and ticketing (case id, activity, timestamp)' },
  transactions: { ja: '受注・請求・在庫・購買・勤怠などの取引明細', en: 'Transaction records (orders, invoices, stock, purchasing, attendance)' },
  rules: { ja: '業務規程・手順書・帳票・申請フォーム', en: 'Business rules, procedures, forms and request templates' },
  comms: { ja: '会議録・メール・チャット・問い合わせ履歴', en: 'Meeting notes, mail, chat and inquiry history' },
  observation: { ja: '現場観察・担当者ヒアリング・画面操作の記録', en: 'Field observation, interviews and screen recordings' },
  volumes: { ja: '処理件数・工数・待ち時間・手戻り・エラー・例外処理の記録', en: 'Records of volumes, effort, waiting, rework, errors and exceptions' },
  org: { ja: '組織図・役割記述・権限表', en: 'Organisation chart, role descriptions and authority matrix' },
  voc: { ja: '顧客苦情・VOC・SLA・監査指摘', en: 'Complaints, voice of the customer, SLAs and audit findings' },
  budget: { ja: '予算・費用配賦・外注費・システム運用費', en: 'Budget, cost allocation, outsourcing and system running costs' },
  kpiActuals: { ja: '施策開始前後の KPI 実績', en: 'KPI actuals before and after the initiative' },
  steering: { ja: 'ステアリングコミッティーの議題・決裁記録', en: 'Steering committee agenda and decision records' },
} as const satisfies Record<string, Bi>;
export type RawId = keyof typeof RAW;

/** Traceability objects (report §6) and the extra ones the app holds. */
export const TRACE_KINDS = ['OBJ', 'OKR', 'KPI', 'CAP', 'PRC', 'ISS', 'CAU', 'SOL', 'AI', 'INI', 'RSK', 'DEC'] as const;
export type TraceKind = (typeof TRACE_KINDS)[number];
export const TRACE_LABEL: Record<TraceKind, Bi> = {
  OBJ: { ja: '経営目標', en: 'Business objective' },
  OKR: { ja: 'OKR の目標', en: 'OKR objective' },
  KPI: { ja: 'KPI', en: 'KPI' },
  CAP: { ja: '組織の能力', en: 'Capability' },
  PRC: { ja: '業務プロセス', en: 'Process' },
  ISS: { ja: '課題', en: 'Issue' },
  CAU: { ja: '原因', en: 'Cause' },
  SOL: { ja: '施策（解決策）', en: 'Initiative (solution)' },
  AI: { ja: 'AI ユースケース', en: 'AI use case' },
  INI: { ja: '実行計画の項目', en: 'Roadmap item' },
  RSK: { ja: 'リスク', en: 'Risk' },
  DEC: { ja: '意思決定', en: 'Decision' },
};
const TRACE_WIDTH: Partial<Record<TraceKind, number>> = { OBJ: 2, OKR: 2, CAP: 2, DEC: 2 };

export interface TraceEntry { traceId: string; kind: TraceKind; ref: string; name: string }

/** Stable ids in the order the data lists the objects: the same data always gives the same ids. */
export class TraceIds {
  private readonly map = new Map<string, string>();
  private readonly counts = new Map<TraceKind, number>();
  readonly entries: TraceEntry[] = [];
  add(kind: TraceKind, ref: string, name: string): string {
    const key = `${kind}:${ref}`;
    const found = this.map.get(key);
    if (found) return found;
    const n = (this.counts.get(kind) ?? 0) + 1;
    this.counts.set(kind, n);
    const traceId = `${kind}-${String(n).padStart(TRACE_WIDTH[kind] ?? 3, '0')}`;
    this.map.set(key, traceId);
    this.entries.push({ traceId, kind, ref, name });
    return traceId;
  }
  get(kind: TraceKind, ref: string): string | undefined {
    return this.map.get(`${kind}:${ref}`);
  }
  list(kind: TraceKind, refs: readonly string[]): string {
    const ids = [...new Set(refs.map((r) => this.get(kind, r)).filter((x): x is string => !!x))];
    return ids.length ? ids.join(', ') : '—';
  }
}

/* ---------- Document content ---------- */

export interface Gap {
  id: string;
  docId: DocId;
  sectionId: string;
  /** What is missing, phrased so it can be asked. */
  what: string;
  /** The raw material that fills it. */
  raw: string;
  /** Where in the app it is entered. */
  where: string;
  /** In-app route of the place to enter it. */
  href: string;
  step: ImprovementStep;
}

/** tone: 0–1 heat for a coloured cell (Capability Heatmap, risk score); the Markdown keeps the text only. */
export type Cell = string | { text: string; evidence?: Evidence | undefined; gap?: boolean; tone?: number };

export type Block =
  | { kind: 'para'; text: string; evidence?: Evidence | undefined }
  | { kind: 'list'; items: { text: string; evidence?: Evidence | undefined }[] }
  | { kind: 'table'; head: string[]; rows: Cell[][]; caption?: string }
  | { kind: 'stats'; items: { label: string; value: string; evidence?: Evidence | undefined }[] }
  | { kind: 'bars'; title: string; unit: string; items: { label: string; value: number }[] }
  /** FR-402: a line over ordered points (the customer's feeling along a journey); `mark` flags a moment of truth. */
  | { kind: 'line'; title: string; min: number; max: number; points: { label: string; value: number | null; mark?: boolean }[] }
  | { kind: 'gap'; gap: Gap };

export interface PkgSection { id: string; title: string; blocks: Block[] }

export interface PkgDoc {
  id: DocId;
  no: number;
  layer: DocLayer;
  title: string;
  question: string;
  steps: ImprovementStep[];
  sections: PkgSection[];
  /** Items the data could not fill. */
  gaps: Gap[];
}

export const QUALITY_GROUPS = ['factuality', 'decidability', 'reproducibility', 'verifiability'] as const;
export type QualityGroup = (typeof QUALITY_GROUPS)[number];
export const QUALITY_GROUP_LABEL: Record<QualityGroup, Bi> = {
  factuality: { ja: '事実性', en: 'Factuality' },
  decidability: { ja: '意思決定可能性', en: 'Decidability' },
  reproducibility: { ja: '再現性', en: 'Reproducibility' },
  verifiability: { ja: '検証可能性', en: 'Verifiability' },
};

export interface QualityCheck { id: string; group: QualityGroup; ok: boolean; title: string; detail: string }

export type SelectionStatus = 'covered' | 'partial' | 'missing';
export const SELECTION_LABEL: Record<SelectionStatus, Bi> = {
  covered: { ja: '作成済み', en: 'Covered' },
  partial: { ja: '一部', en: 'Partial' },
  missing: { ja: 'データ不足', en: 'Data missing' },
};

/** One row of the report's selection table (§4): the client's question and the documents it calls for. */
export interface SelectionRow {
  id: string;
  question: string;
  first: string;
  next: string;
  status: SelectionStatus;
  /** Documents of this package that answer it. */
  docIds: DocId[];
  /** What this package says, or the raw material still needed. */
  note: string;
}

export interface AnalysisPackage {
  title: string;
  company: string;
  project: string;
  lang: Lang;
  audience: 'internal' | 'external';
  generatedAt: string;
  asOf: string;
  aiIncluded: boolean;
  decision: DecisionReview;
  prd?: { name: string; content: string };
  docs: PkgDoc[];
  trace: { entries: TraceEntry[]; head: string[]; rows: Cell[][]; breaks: number };
  quality: QualityCheck[];
  selection: SelectionRow[];
  gaps: Gap[];
}

/** The documents that show open items on a step's screen. */
export function docsForStep(pkg: AnalysisPackage, step: ImprovementStep): PkgDoc[] {
  return pkg.docs.filter((d) => d.steps.includes(step));
}

/** Filled share of a document: sections without a gap ÷ sections. */
export function docReadiness(doc: PkgDoc): { filled: number; total: number } {
  const total = doc.sections.length;
  const open = new Set(doc.gaps.map((g) => g.sectionId));
  return { filled: total - doc.sections.filter((s) => open.has(s.id)).length, total };
}
