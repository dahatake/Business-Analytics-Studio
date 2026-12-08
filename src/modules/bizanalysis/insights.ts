import { ADKAR, type AdkarElement, type BusinessAnalysisExtension, type RequirementEvidenceExtension } from '../../data/extensionSchemas.ts';
import type { EntityOf } from '../../data/schema.ts';
import { loc, type Localizable } from '../../state/text.ts';
import { cmp, parseCsv } from './mining.ts';

type Bi = { ja: string; en: string };
type Ba = BusinessAnalysisExtension;
type Capability = NonNullable<Ba['capabilities']>[number];
type Journey = NonNullable<Ba['journeys']>[number];
type Stakeholder = NonNullable<Ba['stakeholders']>[number];

/* ---------- Capability heatmap (Capability-Based Planning) ---------- */

/**
 * FR-402: what to do with a capability. The gap (target − current maturity) weighted by importance ranks where to
 * change; whether the capability differentiates decides how: invest in a differentiating one, standardise, buy or
 * source out a standard one (the report's "差別化するか標準化するか"). Without a rating the capability is assessed first.
 */
export const HEAT_ACTIONS = ['invest', 'standardize', 'classify', 'maintain', 'assess'] as const;
export type HeatAction = (typeof HEAT_ACTIONS)[number];
export const HEAT_ACTION_LABEL: Record<HeatAction, Bi> = {
  invest: { ja: '投資して強化する（差別化）', en: 'Invest to strengthen (differentiating)' },
  standardize: { ja: '標準化・既製品・外部委託で底上げ', en: 'Raise it by standardising, buying or sourcing out' },
  classify: { ja: '差別化か標準かを決める', en: 'Decide whether it differentiates' },
  maintain: { ja: '維持（目標に到達）', en: 'Maintain (target reached)' },
  assess: { ja: '成熟度・目標・重要度を評価する', en: 'Rate maturity, target and importance' },
};
/** importance (5) × the largest gap (4) */
export const MAX_PRIORITY = 20;

export interface HeatRow {
  id: string;
  name: string;
  parentId: string | null;
  depth: number;
  role?: 'differentiating' | 'standard' | undefined;
  maturity?: number | undefined;
  target?: number | undefined;
  importance?: number | undefined;
  gap: number | null;
  /** importance × gap: the rank of the capability. */
  priority: number | null;
  /** priority ÷ MAX_PRIORITY, 0–1, for the colour. */
  heat: number | null;
  action: HeatAction;
  issueIds: string[];
  solutionIds: string[];
}

export function capabilityHeat(caps: Capability[], solutions: Pick<EntityOf<'solution'>, 'id' | 'issueIds'>[], lang: 'ja' | 'en'): HeatRow[] {
  const byId = new Map(caps.map((c) => [c.id, c]));
  const depth = (c: Capability, seen = new Set<string>()): number => {
    if (!c.parentId || seen.has(c.id) || !byId.has(c.parentId)) return 0;
    seen.add(c.id);
    return 1 + depth(byId.get(c.parentId)!, seen);
  };
  return caps.map((c): HeatRow => {
    const gap = c.maturity !== undefined && c.targetMaturity !== undefined ? Math.max(0, c.targetMaturity - c.maturity) : null;
    const priority = gap !== null && c.importance !== undefined ? c.importance * gap : null;
    const action: HeatAction = gap === null || c.importance === undefined ? 'assess' : gap === 0 ? 'maintain' : c.role === 'differentiating' ? 'invest' : c.role === 'standard' ? 'standardize' : 'classify';
    const issueIds = c.issueIds ?? [];
    return {
      id: c.id, name: loc(c.name, lang), parentId: c.parentId ?? null, depth: depth(c), role: c.role, maturity: c.maturity, target: c.targetMaturity, importance: c.importance,
      gap, priority, heat: priority === null ? null : priority / MAX_PRIORITY, action, issueIds,
      solutionIds: solutions.filter((s) => s.issueIds.some((id) => issueIds.includes(id))).map((s) => s.id),
    };
  }).sort((a, b) => (b.priority ?? -1) - (a.priority ?? -1) || cmp(a.id, b.id));
}

/** Level-1 groups with their capabilities (the map's layout): a capability without a parent is its own group. */
export function heatGroups(rows: HeatRow[]): { group: HeatRow; members: HeatRow[] }[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const root = (r: HeatRow, seen = new Set<string>()): HeatRow => (r.parentId && byId.has(r.parentId) && !seen.has(r.id) ? (seen.add(r.id), root(byId.get(r.parentId)!, seen)) : r);
  const groups = new Map<string, { group: HeatRow; members: HeatRow[] }>();
  for (const r of [...rows].sort((a, b) => cmp(a.id, b.id))) {
    const g = root(r);
    const entry = groups.get(g.id) ?? groups.set(g.id, { group: g, members: [] }).get(g.id)!;
    if (r.id !== g.id) entry.members.push(r);
  }
  for (const e of groups.values()) if (!e.members.length) e.members.push(e.group);
  return [...groups.values()].sort((a, b) => cmp(a.group.id, b.group.id));
}

/* ---------- Customer journey and Service Blueprint ---------- */

export interface JourneyStageView {
  stageId: string;
  name: string;
  action: string;
  touchpoints: string[];
  channel: string;
  emotion: number | null;
  momentOfTruth: boolean;
  pains: string[];
  /** User voices heard here (inquiries, complaints, feedback) and how many records they stand for. */
  vocCount: number;
  vocMaxSeverity: number | null;
  vocTitles: string[];
  backstageIds: string[];
  issueIds: string[];
  kpiIds: string[];
}

export function journeyStages(j: Journey, evidence: RequirementEvidenceExtension['items'], lang: 'ja' | 'en'): JourneyStageView[] {
  const L = (t: Localizable | undefined) => (t === undefined ? '' : loc(t, lang));
  return j.stages.map((s) => {
    const voc = evidence.filter((e) => s.evidenceIds?.includes(e.id));
    const severities = voc.map((e) => e.severity).filter((x): x is number => typeof x === 'number');
    return {
      stageId: s.id, name: L(s.name), action: L(s.customerAction), touchpoints: (s.touchpoints ?? []).map(L), channel: L(s.channel),
      emotion: s.emotion ?? null, momentOfTruth: !!s.momentOfTruth, pains: (s.painPoints ?? []).map(L),
      vocCount: voc.reduce((n, e) => n + (e.count ?? 1), 0), vocMaxSeverity: severities.length ? Math.max(...severities) : null, vocTitles: voc.map((e) => L(e.title)),
      backstageIds: s.stageIds ?? [], issueIds: s.issueIds ?? [], kpiIds: s.kpiIds ?? [],
    };
  });
}

/**
 * The stage to fix first: a moment of truth with the lowest feeling, then the lowest feeling, then the most voices.
 * Null when no stage has a feeling or a voice (nothing to rank by).
 */
export function worstStage(stages: JourneyStageView[]): JourneyStageView | null {
  const rated = stages.filter((s) => s.emotion !== null || s.vocCount > 0);
  if (!rated.length) return null;
  return [...rated].sort((a, b) => Number(b.momentOfTruth && (b.emotion ?? 0) < 0) - Number(a.momentOfTruth && (a.emotion ?? 0) < 0)
    || (a.emotion ?? 0) - (b.emotion ?? 0) || b.vocCount - a.vocCount)[0]!;
}

export interface PainCauseRow { journeyId: string; stageId: string; stage: string; pain: string; vocCount: number; backstageIds: string[]; issueIds: string[]; causeIds: string[] }

/** The report's "顧客課題・業務原因対応表": each pain point with the back-office steps, issues and causes behind it. */
export function painCauseRows(journeys: Journey[], evidence: RequirementEvidenceExtension['items'], issues: Pick<EntityOf<'issue'>, 'id' | 'causeIds'>[], lang: 'ja' | 'en'): PainCauseRow[] {
  return journeys.flatMap((j) => journeyStages(j, evidence, lang).flatMap((s) => (s.pains.length ? s.pains : s.vocCount ? s.vocTitles : []).map((pain) => ({
    journeyId: j.id, stageId: s.stageId, stage: s.name, pain, vocCount: s.vocCount, backstageIds: s.backstageIds, issueIds: s.issueIds,
    causeIds: [...new Set(issues.filter((i) => s.issueIds.includes(i.id)).flatMap((i) => i.causeIds))],
  }))));
}

/* ---------- ADKAR (Prosci) ---------- */

/** Prosci: the first element, in order, that scores 3 or less is the barrier point; work on it before the next. */
export const BARRIER_THRESHOLD = 3;
/** A group with fewer answers is not shown: individuals could be identified. */
export const MIN_GROUP_RESPONDENTS = 5;
export const ADKAR_LABEL: Record<AdkarElement, Bi> = {
  awareness: { ja: '認知（変革が必要な理由を知っている）', en: 'Awareness (of the need for change)' },
  desire: { ja: '欲求（参加し支持したい）', en: 'Desire (to participate and support)' },
  knowledge: { ja: '知識（どう変わればよいか知っている）', en: 'Knowledge (of how to change)' },
  ability: { ja: '能力（新しいやり方で実際にできる）', en: 'Ability (to implement the change)' },
  reinforcement: { ja: '定着（続ける仕組みがある）', en: 'Reinforcement (to sustain the change)' },
};
export const ADKAR_ACTION: Record<AdkarElement, Bi> = {
  awareness: { ja: 'スポンサーが変革の理由と、変えないことのリスクを直接伝える', en: 'The sponsor explains the reason for change and the risk of not changing, in person' },
  desire: { ja: '直属の管理職が一人ひとりの利点と懸念を話し合い、抵抗の理由を聞く', en: 'Line managers discuss each person\'s benefits and concerns and hear the reasons for resistance' },
  knowledge: { ja: '新しい手順の研修・手順書・試行環境を用意する', en: 'Provide training, procedures and a sandbox for the new way of working' },
  ability: { ja: '実務の中でのコーチング・練習の時間・支援窓口を確保する', en: 'Coach on the job, give time to practise and set up a help desk' },
  reinforcement: { ja: '成果の測定・表彰・評価への反映で旧手順に戻らないようにする', en: 'Measure, recognise and reflect it in appraisals so people do not slip back' },
};

export interface AdkarView {
  id: string;
  group: string;
  size: number | null;
  impact: number | null;
  respondents: number | null;
  scores: Partial<Record<AdkarElement, number>>;
  /** The first element ≤ 3; null when all are above 3; 'unknown' when an earlier element is not scored. */
  barrier: AdkarElement | null | 'unknown';
  /** Fewer than MIN_GROUP_RESPONDENTS answers: scores are hidden. */
  suppressed: boolean;
}

export function barrierPoint(scores: Partial<Record<AdkarElement, number>>): AdkarElement | null | 'unknown' {
  for (const k of ADKAR) {
    const v = scores[k];
    if (v === undefined) return 'unknown';
    if (v <= BARRIER_THRESHOLD) return k;
  }
  return null;
}

export function adkarViews(list: Stakeholder[], lang: 'ja' | 'en'): AdkarView[] {
  return list.map((s): AdkarView => {
    const suppressed = s.respondents !== undefined && s.respondents < MIN_GROUP_RESPONDENTS;
    const scores = suppressed ? {} : (s.adkar ?? {});
    const any = ADKAR.some((k) => scores[k] !== undefined);
    return {
      id: s.id, group: loc(s.group, lang), size: s.size ?? null, impact: s.impact ?? null, respondents: s.respondents ?? null,
      scores, barrier: any ? barrierPoint(scores) : 'unknown', suppressed,
    };
  }).sort((a, b) => Number(b.barrier !== null) - Number(a.barrier !== null) || (b.impact ?? 0) - (a.impact ?? 0) || (b.size ?? 0) - (a.size ?? 0) || cmp(a.id, b.id));
}

/** The questionnaire (one statement per element, answered 1 = strongly disagree … 5 = strongly agree), e.g. for Microsoft Forms. */
export function surveyQuestions(lang: 'ja' | 'en', change: string): string {
  const q: Record<AdkarElement, Bi> = {
    awareness: { ja: `「${change}」がなぜ必要なのかを理解している。`, en: `I understand why "${change}" is needed.` },
    desire: { ja: `「${change}」に自分から参加し、支持したいと思う。`, en: `I want to take part in and support "${change}".` },
    knowledge: { ja: `「${change}」の後、自分の仕事で何をどう変えればよいか知っている。`, en: `I know what to do differently in my work after "${change}".` },
    ability: { ja: `新しいやり方を、今の仕事の中で実際に行える（時間・道具・支援がある）。`, en: 'I can actually work the new way in my job (I have the time, tools and support).' },
    reinforcement: { ja: `新しいやり方を続けると認められ、元のやり方に戻らない仕組みがある。`, en: 'Working the new way is recognised, and there is something that keeps us from slipping back.' },
  };
  const ja = lang === 'ja';
  return [
    ja ? `# 変革準備度の調査（ADKAR）: ${change}` : `# Change readiness survey (ADKAR): ${change}`,
    '',
    ja ? '回答は 1（まったくそう思わない）〜 5（とてもそう思う）。所属グループ（部門・役割）を選んでください。氏名は聞きません。回答が 5 人未満のグループの結果は表示しません。'
      : 'Answer 1 (strongly disagree) to 5 (strongly agree). Choose your group (department or role). Names are not asked. Results of groups with fewer than 5 answers are not shown.',
    '',
    `0. ${ja ? '所属グループ' : 'Your group'}`,
    ...ADKAR.map((k, i) => `${i + 1}. ${q[k][lang]}`),
    '',
    ja ? '結果は次の列の CSV で書き出し、BAS の［業務分析データ］→［変革の定着］で取り込みます。' : 'Export the answers as CSV with the columns below and import them in BAS: Business analysis data → Adoption.',
    '',
    '```csv',
    SURVEY_HEADER.join(','),
    '```',
  ].join('\n');
}

export const SURVEY_HEADER = ['group', ...ADKAR] as const;

export interface SurveyGroup { group: string; n: number; scores: Record<AdkarElement, number> }

/** Answers (one row per respondent) → the mean per group. Rows with a score outside 1–5 are skipped and counted. */
export function aggregateSurvey(text: string): { groups: SurveyGroup[]; skipped: number } {
  const rows = parseCsv(text);
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const at = (k: string) => header.indexOf(k);
  if (SURVEY_HEADER.some((k) => at(k) < 0)) return { groups: [], skipped: Math.max(0, rows.length - 1) };
  const sums = new Map<string, { n: number; s: Record<AdkarElement, number> }>();
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const g = (r[at('group')] ?? '').trim();
    const vals = ADKAR.map((k) => Number((r[at(k)] ?? '').trim()));
    if (!g || vals.some((v) => !Number.isFinite(v) || v < 1 || v > 5)) { skipped++; continue; }
    const e = sums.get(g) ?? { n: 0, s: { awareness: 0, desire: 0, knowledge: 0, ability: 0, reinforcement: 0 } };
    e.n++;
    ADKAR.forEach((k, i) => { e.s[k] += vals[i]!; });
    sums.set(g, e);
  }
  const groups = [...sums].sort((a, b) => cmp(a[0], b[0])).map(([group, e]) => ({
    group, n: e.n, scores: Object.fromEntries(ADKAR.map((k) => [k, Math.round((e.s[k] / e.n) * 10) / 10])) as Record<AdkarElement, number>,
  }));
  return { groups, skipped };
}

/** Survey means into the stakeholder list: a group with the same name is updated, a new one is added. */
export function mergeSurvey(list: Stakeholder[], groups: SurveyGroup[], by: string, at: string, newId: (i: number) => string): Stakeholder[] {
  const out = [...list];
  groups.forEach((g, i) => {
    const idx = out.findIndex((s) => (typeof s.group === 'string' ? [s.group] : [s.group.ja, s.group.en]).some((n) => n.trim() === g.group));
    const patch = { adkar: g.scores, respondents: g.n, surveyedAt: at.slice(0, 10), by, at };
    if (idx >= 0) out[idx] = { ...out[idx]!, ...patch };
    else out.push({ id: newId(i), group: g.group, sourceIds: [], ...patch });
  });
  return out;
}
