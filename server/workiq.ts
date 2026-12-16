import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { SecretVault } from './vault.ts';
import { DEFAULT_WORKIQ_GRAPH_DEPTH, WORKIQ_MAX_ANSWER_CHARS, WORKIQ_SECTION_MAX_CHARS, isWorkIqGraphDepth, type WorkIqGraphDepth } from '../src/ai/policy.ts';
import { REQUIREMENTS, type ReadinessKey } from '../src/modules/project/analysisReadiness.ts';

/**
 * D-14 (user, 2026-11-11): Microsoft Work IQ as a material source for the in-app Project pack (FR-311), only when the
 * LLM provider is Microsoft Foundry. The relay calls the Work IQ REST API itself (no Foundry agent, no MCP server):
 *
 *   sign-in: OAuth 2.0 device code with the user's own public-client app registration (delegated WorkIQAgent.Ask;
 *            Work IQ has no app-only access). The refresh token is kept in the vault, the access token in memory.
 *   ask:     POST https://workiq.svc.cloud.microsoft/rest/conversations, then /{id}/chat with web grounding off.
 *
 * Contract: learn.microsoft.com/microsoft-365/copilot/extensibility/work-iq/rest/copilotconversation-chat and
 * …/work-iq/a2a/quickstart (public client registration). Nothing here logs or returns tokens.
 * When the tenant cannot consent to a custom app, server/workiqCli.ts reaches Work IQ through Microsoft's CLI instead.
 */

export const WORKIQ_HOST = 'workiq.svc.cloud.microsoft';
export const ENTRA_HOST = 'login.microsoftonline.com';
/** BAS_RELAY_OUTBOUND_HOSTS must list both when it is set. */
export const WORKIQ_OUTBOUND_HOSTS = [WORKIQ_HOST, ENTRA_HOST] as const;
export const WORKIQ_SCOPE = 'api://workiq.svc.cloud.microsoft/WorkIQAgent.Ask';
const SCOPES = `${WORKIQ_SCOPE} offline_access openid profile`;
const CONVERSATIONS_URL = `https://${WORKIQ_HOST}/rest/conversations`;
const SETTINGS_FILE = 'workiq.json';
/** Work IQ answers grounded in Microsoft 365 can take a while (synchronous chat). */
export const WORKIQ_TIMEOUT_MS = 120_000;
const AUTH_TIMEOUT_MS = 20_000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_WORKIQ_ANSWER_CHARS = WORKIQ_MAX_ANSWER_CHARS;
const MAX_CITATIONS = 30;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TENANT_DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
const TIME_ZONE = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/;

export interface WorkIqSettings {
  /** Directory (tenant) ID or verified domain. `common`/`organizations` are refused: the token must come from the user's home tenant. */
  tenantId: string;
  /** Application (client) ID of a public-client app registration with the delegated WorkIQAgent.Ask permission. */
  clientId: string;
}

export interface SavedWorkIq extends WorkIqSettings {
  /** UPN of the signed-in user (from the ID token), shown in the settings. */
  account: string | null;
  verifiedAt?: string;
  verification?: string;
}

/** The Work IQ CLI route (server/workiqCli.ts): no app registration in BAS; the CLI holds the sign-in. */
export interface SavedWorkIqCli {
  method: 'cli';
  graphDepth: WorkIqGraphDepth;
  verifiedAt?: string;
  verification?: string;
}

export type StoredWorkIq = (SavedWorkIq & { method: 'app' }) | SavedWorkIqCli;

/**
 * Work IQ through a Microsoft Foundry project connection (server/workiqFoundry.ts). Kept apart from workiq.json: the CLI
 * (or app) settings stay as they are, and this route takes over only once its own retrieval check passed.
 */
export interface SavedWorkIqFoundry {
  endpoint: string;
  connection: string;
  verifiedAt?: string;
  verification?: string;
  /** When Work IQ refused this project connection (tenant billing policy, license, consent); the screen then offers the CLI. */
  refusedAt?: string;
}
const FOUNDRY_SETTINGS_FILE = 'workiq-foundry.json';
export const WORKIQ_FOUNDRY_SETTINGS_FILE = FOUNDRY_SETTINGS_FILE;

export function loadWorkIqFoundry(dir: string): SavedWorkIqFoundry | null {
  const path = join(dir, FOUNDRY_SETTINGS_FILE);
  if (!existsSync(path)) return null;
  try {
    const v = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    if (typeof v.endpoint !== 'string' || typeof v.connection !== 'string') return null;
    const verified = typeof v.verifiedAt === 'string' && Number.isFinite(Date.parse(v.verifiedAt)) && typeof v.verification === 'string' && /^[a-f0-9]{64}$/.test(v.verification)
      ? { verifiedAt: v.verifiedAt, verification: v.verification } : {};
    const refused = !verified.verifiedAt && typeof v.refusedAt === 'string' && Number.isFinite(Date.parse(v.refusedAt)) ? { refusedAt: v.refusedAt } : {};
    return { endpoint: v.endpoint, connection: v.connection, ...verified, ...refused };
  } catch {
    return null;
  }
}

export function removeWorkIqFoundry(dir: string) {
  rmSync(join(dir, FOUNDRY_SETTINGS_FILE), { force: true });
}

export type WorkIqErrorCode =
  | 'invalidSettings' | 'notConfigured' | 'notSignedIn' | 'signInNotStarted' | 'signInExpired' | 'signInDeclined' | 'authFailed'
  | 'workiqForbidden' | 'workiqBusy' | 'workiqTimeout' | 'workiqUnavailable' | 'workiqModelLimit' | 'badWorkiqResponse' | 'workiqNoGrounding' | 'invalidQuestion'
  | 'workiqEulaRequired' | 'workiqCliMissing' | 'workiqViaFoundry' | 'foundryEntraRequired' | 'workiqNoProfile' | 'profileUnsupported';

export class WorkIqError extends Error {
  readonly code: WorkIqErrorCode;

  constructor(code: WorkIqErrorCode) {
    super(code);
    this.code = code;
  }
}

export function validateWorkIqSettings(input: unknown): WorkIqSettings | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  if (Object.keys(o).some((k) => k !== 'tenantId' && k !== 'clientId')) return null;
  const tenantId = typeof o.tenantId === 'string' ? o.tenantId.trim().toLowerCase() : '';
  const clientId = typeof o.clientId === 'string' ? o.clientId.trim().toLowerCase() : '';
  if (!GUID.test(clientId)) return null;
  if (!GUID.test(tenantId) && !(TENANT_DOMAIN.test(tenantId) && tenantId.length <= 253)) return null;
  return { tenantId, clientId };
}

/** PUT /relay/workiq: the CLI with an optional graph setting, or the app registration. */
export function validateWorkIqInput(input: unknown): { method: 'cli'; graphDepth?: WorkIqGraphDepth } | ({ method: 'app' } & WorkIqSettings) | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const { method, ...rest } = input as Record<string, unknown>;
  if (method === 'cli') {
    if (Object.keys(rest).length === 0) return { method: 'cli' };
    return Object.keys(rest).length === 1 && isWorkIqGraphDepth(rest.graphDepth) ? { method: 'cli', graphDepth: rest.graphDepth } : null;
  }
  if (method !== undefined && method !== 'app') return null;
  const s = validateWorkIqSettings(rest);
  return s ? { method: 'app', ...s } : null;
}

export function loadWorkIqSettings(dir: string): StoredWorkIq | null {
  const path = join(dir, SETTINGS_FILE);
  if (!existsSync(path)) return null;
  try {
    const v = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    const verified = typeof v.verifiedAt === 'string' && Number.isFinite(Date.parse(v.verifiedAt)) && typeof v.verification === 'string' && /^[a-f0-9]{64}$/.test(v.verification)
      ? { verifiedAt: v.verifiedAt, verification: v.verification } : {};
    if (v.method === 'cli') {
      const graphDepth = v.graphDepth === undefined ? DEFAULT_WORKIQ_GRAPH_DEPTH : v.graphDepth;
      return isWorkIqGraphDepth(graphDepth) ? { method: 'cli', graphDepth, ...verified } : null;
    }
    const s = validateWorkIqSettings({ tenantId: v.tenantId, clientId: v.clientId });
    if (!s) return null;
    return { method: 'app', ...s, account: typeof v.account === 'string' && v.account.length <= 320 ? v.account : null, ...verified };
  } catch {
    return null;
  }
}

export function removeWorkIqSettings(dir: string) {
  rmSync(join(dir, SETTINGS_FILE), { force: true });
}

export const WORKIQ_SETTINGS_FILE = SETTINGS_FILE;

/** Binds a refresh token to the tenant and app it was issued for: changing either signs the user out. */
export function settingsSignature(s: WorkIqSettings): string {
  return createHash('sha256').update(`${s.tenantId}\n${s.clientId}`).digest('hex').slice(0, 32);
}

/* ---------- The question (built here from structured fields; the browser never sends free prompts to Work IQ) ---------- */

/**
 * Sections the pack needs from Microsoft 365 (D-14 follow-up, 2026-11-12). One combined question returned only a few
 * hits that all answered "what is this about"; one targeted search per section brings KPI definitions, process
 * hand-offs, data assets and locations that a combined question never reaches.
 */
export const WORKIQ_ASPECTS = ['org', 'kpi', 'process', 'data', 'locations', 'people', 'engagements', 'issues', 'kpiCompany', 'kpiUnit', 'rules', 'systems', 'voice', 'objectivesCompany', 'objectivesUnit', 'transformation'] as const;
export type WorkIqAspect = (typeof WORKIQ_ASPECTS)[number];
/**
 * Searches for a requirements definition (IPA requirements handbook 8.1, 12, 13): the rules a solution must obey, the
 * current systems and how they are run, and the voices of users. The requirements panel asks for them on demand and
 * keeps each answer as evidence a person approves; FR-401: pack generation also asks for rules and voice, the raw
 * material of the risk and control matrix (extensions.businessAnalysis.risks).
 */
export const WORKIQ_REQUIREMENT_ASPECTS: readonly WorkIqAspect[] = ['rules', 'systems', 'voice'];
/**
 * FR-341: KPI/OKR searches scoped to one organisation — the company as a whole (company name only, never the project)
 * and the business unit (`unit`). They stay sections of their own even with `expand`, so the pack can tell which
 * organisation a KPI belongs to; merged into the kpi section they would lose it. The requirement searches stay sections
 * of their own for the same reason: they feed no readiness item. FR-367: the business objectives of the company and of
 * the unit (the strategy map's top lane) are scoped too, so each objective keeps the organisation it was stated for.
 */
export const WORKIQ_SCOPED_ASPECTS: readonly WorkIqAspect[] = ['kpiCompany', 'kpiUnit', 'rules', 'systems', 'voice', 'objectivesCompany', 'objectivesUnit', 'transformation'];
/**
 * Follow-up searches built from the generator's own "what is missing" list (one round per stage). D-15: 4 → 8, every
 * round of the measured runs used all 4.
 */
export const MAX_WORKIQ_TOPICS = 8;

export interface WorkIqQuestion {
  company: string;
  project: string;
  purpose: string;
  focus: string;
  /** YYYY-MM-DD */
  asOf: string;
  lang: 'ja' | 'en';
  /** IANA time zone for Work IQ's required location hint. */
  timeZone: string;
  /** Section searches; empty = the single combined question. */
  aspects: WorkIqAspect[];
  /** Follow-up searches for missing items (short phrases, no instructions). */
  topics: string[];
  /** FR-341: the business unit the kpiUnit search is about ('' = none; kpiUnit then is refused). */
  unit?: string;
  /**
   * Plan every readiness ladder wording up front and merge the searches per readiness item (Work IQ CLI route only;
   * docs/workiq-agentic-retrieval-study.md). The relay builds those searches itself from analysisReadiness.
   */
  expand: boolean;
  /**
   * FR-369: leave out, source by source, the Work IQ results labelled Confidential or higher (the user has not allowed
   * them). Without it the app had to drop a whole section when one of its sources was confidential.
   */
  excludeConfidential?: boolean;
}

/**
 * `deepRead`: the top Microsoft 365 files of the section that Work IQ `ask` read in full (server/workiqCli.ts
 * deepReadPlan), and the error when that read failed (the section keeps its search results either way). `followUp`: the
 * files did not state it, so the same `ask` conversation was asked again over all of Microsoft 365.
 */
export type WorkIqSectionAnswer = (WorkIqAnswer & { key: string; searches?: string[]; deepRead?: { files: number; followUp?: boolean; error?: string } }) | { key: string; error: string };

/** One search per requested section and topic, in order. Keys: the aspect, or `topic-<n>`. */
export function workIqSearches(q: WorkIqQuestion): { key: string; query: string }[] {
  return [
    ...q.aspects.map((a) => ({ key: a, query: workIqAspectQuery(q, a) })),
    ...q.topics.map((topic, i) => ({ key: `topic-${i + 1}`, query: workIqTopicQuery(q, topic) })),
  ];
}

/** The readiness items each section search feeds (the pack prompt's "use each where it belongs" rule). */
export const ASPECT_ITEMS: Record<WorkIqAspect, readonly ReadinessKey[]> = {
  org: ['org'], people: ['org'], locations: ['locations'], process: ['workflow'], data: ['dataCatalog'],
  kpi: ['kpi'], engagements: ['customers', 'engagements'], issues: ['issues'], kpiCompany: ['kpi'], kpiUnit: ['kpi'],
  rules: [], systems: [], voice: [], objectivesCompany: [], objectivesUnit: [], transformation: [],
};

export interface PlannedSearch {
  key: string;
  query: string;
  /** scoped = a WORKIQ_SCOPED_ASPECTS search, answered as its own section like a topic. */
  kind: 'aspect' | 'scoped' | 'ladder' | 'purpose' | 'topic' | 'answer';
  items: readonly ReadinessKey[];
  /** The ladder wording behind a `ladder` search, as packGenerate's follow-up rounds would ask it. */
  wording?: string;
  /** An `answer` search's second wording (English keywords), asked once when the first returned an error or nothing. */
  alt?: string;
  /** `retrieve` capabilities this search is limited to (one Microsoft 365 source); absent = every source. */
  sources?: readonly WorkIqSource[];
}

/** `retrieve` capability names that select one Microsoft 365 source (People returned nothing for a purpose search, 2026-11-15). */
export type WorkIqSource = 'Email' | 'Meetings' | 'TeamsMessages' | 'OneDriveAndSharePoint';
export const WORKIQ_SOURCES: readonly WorkIqSource[] = ['OneDriveAndSharePoint', 'Email', 'Meetings', 'TeamsMessages'];
/**
 * Purpose concepts also searched source by source (Agentic Retrieval's knowledge-source selection). Measured 2026-11-15
 * on a real project: one search over every source returned 5 results; the same search limited to files returned 11 and
 * to mail 4, 18 distinct sources in all. Each source search ranks within its own source, so a concept that mail
 * dominates still reaches its files. The first concepts are the named things, the most specific.
 */
export const SOURCE_FANOUT_TOPICS = 4;

/** Purpose searches per planned fan-out: the clauses and the names the purpose and focus mention. */
export const MAX_PURPOSE_SEARCHES = 8;

/**
 * The concepts of the project purpose, searched one by one with `expand` (2026-11-13: the purpose of a real project named
 * a Viva Engage channel, account-team information sharing and competitive differentiation, and none of the readiness
 * wordings reached them). Named things (quoted, or Latin-script names such as "Viva Engage" or "Hubらじお") come first
 * because Microsoft 365 search matches them exactly; then each clause of the purpose, then the focus.
 */
export function purposeTopics(q: Pick<WorkIqQuestion, 'company' | 'project' | 'purpose' | 'focus' | 'lang'>): string[] {
  const known = new Set([q.company, q.project].map((s) => s.toLowerCase()));
  const names: string[] = [];
  const addName = (raw: string) => {
    const t = raw.replace(/\s+/g, ' ').trim();
    const key = t.toLowerCase();
    if (t.length < 3 || known.has(key)) return;
    known.add(key);
    names.push(t);
  };
  const text = `${q.purpose}\n${q.focus}`;
  for (const m of text.matchAll(/[「『"“`]([^「」『』"“”`\n]{2,})[」』"”`]/g)) {
    addName(m[1]!);
    if (names.length >= MAX_PURPOSE_SEARCHES) break;
  }
  // Latin-script names, with a kana suffix kept ("Hubらじお") and capitalised words joined ("Viva Engage"). In Japanese
  // text any Latin word is a name; in English only joined capitalised words and inner capitals ("PowerBI") are. A dot
  // belongs to a name only inside it ("Node.js"), so a sentence end never joins two sentences.
  if (names.length < MAX_PURPOSE_SEARCHES) {
    for (const m of text.matchAll(/[A-Za-z](?:[\w+&-]|\.(?=\w))*(?:[ \u3000][A-Z](?:[\w+&-]|\.(?=\w))*)*[ぁ-んァ-ヶー]*/g)) {
      const t = m[0].replace(/-+$/, '');
      if (/[ぁ-んァ-ヶー]/.test(t) || (/^[A-Z]/.test(t) && /\s/.test(t)) || /.[A-Z]/.test(t) || (q.lang === 'ja' && /[A-Za-z]{3}/.test(t))) addName(t);
      if (names.length >= MAX_PURPOSE_SEARCHES) break;
    }
  }
  const ja = q.lang === 'ja';
  const out = names.map((n) => (ja ? `${n} の内容・利用状況・関係者・数値・課題` : `${n}: what it is, usage, people involved, figures and issues`));
  if (out.length < MAX_PURPOSE_SEARCHES) {
    for (const m of q.purpose.matchAll(/[^。．.!?！？\n]+/g)) {
      const clause = m[0].replace(/\s+/g, ' ').trim();
      if (clause.length >= 6 && !out.includes(clause)) out.push(clause);
      if (out.length >= MAX_PURPOSE_SEARCHES) break;
    }
  }
  const focus = q.focus.trim();
  if (focus && out.length < MAX_PURPOSE_SEARCHES) {
    const topic = ja ? `重点「${focus}」に関する取り組み・事例・数値` : `focus "${focus}": initiatives, examples and figures`;
    if (!out.includes(topic)) out.push(topic);
  }
  return out;
}

/**
 * workIqSearches plus, with `expand`, every ladder wording of every readiness item (keys `<item>-<n>`) and the purpose
 * concepts (keys `purpose-<n>`). `ladder: false` keeps the purpose searches but drops the wordings, for the slower
 * synthesized `ask` fallback (server/workiqCli.ts). `sources: true` (the `retrieve` route; `ask` cannot select a source)
 * adds the first SOURCE_FANOUT_TOPICS purpose concepts once per Microsoft 365 source (keys `purpose-<n>-<source>`).
 * With `expand` and the ladder wordings (the `retrieve` route), each section is also searched as English keywords
 * (keys `<aspect>-en`), and `answers: true` adds Microsoft 365 Copilot's synthesized answer (`ask`) to the WORKIQ_ANSWER_ASPECTS sections
 * (keys `<aspect>-answer`, kind `answer`).
 */
export function workIqPlan(q: WorkIqQuestion, opts: { ladder?: boolean; sources?: boolean; answers?: boolean; topicWordings?: boolean } = {}): PlannedSearch[] {
  const ladder = q.expand && opts.ladder !== false;
  const purpose = q.expand ? purposeTopics(q) : [];
  const kind = (a: WorkIqAspect): PlannedSearch['kind'] => (WORKIQ_SCOPED_ASPECTS.includes(a) ? 'scoped' : 'aspect');
  return [
    ...q.aspects.map((a): PlannedSearch => ({ key: a, query: workIqAspectQuery(q, a), kind: kind(a), items: ASPECT_ITEMS[a] })),
    ...(ladder ? q.aspects.map((a): PlannedSearch => ({ key: `${a}-en`, query: workIqAspectKeywords(q, a), kind: kind(a), items: ASPECT_ITEMS[a] })) : []),
    ...(q.expand && opts.answers ? q.aspects.filter((a) => WORKIQ_ANSWER_ASPECTS.includes(a)).map((a): PlannedSearch => ({ key: `${a}-answer`, query: workIqAspectQuery(q, a), kind: 'answer', items: ASPECT_ITEMS[a], alt: workIqAspectKeywords(q, a) })) : []),
    ...(ladder ? REQUIREMENTS.flatMap((r) => r.ladder[q.lang].map((w, n): PlannedSearch => ({ key: `${r.key}-${n + 1}`, query: workIqTopicQuery(q, w), kind: 'ladder', items: [r.key], wording: w }))) : []),
    ...purpose.map((t, n): PlannedSearch => ({ key: `purpose-${n + 1}`, query: workIqTopicQuery(q, t), kind: 'purpose', items: [] })),
    ...(opts.sources ? purpose.slice(0, SOURCE_FANOUT_TOPICS).flatMap((t, n) => WORKIQ_SOURCES.map((s): PlannedSearch => ({ key: `purpose-${n + 1}-${s}`, query: workIqTopicQuery(q, t), kind: 'purpose', items: [], sources: [s] }))) : []),
    ...q.topics.flatMap((topic, i): PlannedSearch[] => (opts.topicWordings ? topicWordings(q, topic) : [workIqTopicQuery(q, topic)])
      .map((query) => ({ key: `topic-${i + 1}`, query, kind: 'topic', items: [] }))),
  ];
}

/**
 * The wordings one follow-up topic ("<item>: <facts>") is searched with on the `retrieve` route, fused into one section.
 * Measured 2026-11-25 (study §20) on 24 facts already cited in a saved pack: one search per fact found 4–12 of them
 * (it varied run to run); these four wordings found 16, as many as four searches planned by a model, and a model's
 * follow-up round after an insufficient result recovered none.
 */
export function topicWordings(q: WorkIqQuestion, topic: string): string[] {
  const at = topic.search(/[:：]/);
  const name = (at > 0 ? topic.slice(0, at) : topic).trim();
  const facts = at > 0 ? topic.slice(at + 1).trim() : '';
  return [...new Set([workIqTopicQuery(q, topic), topic, name, `${name} ${facts} report scorecard`.replace(/\s+/g, ' ').trim()])].filter((w) => w.length >= 2);
}

/**
 * The organisation a search is about, as plain words: the project name when it already names the company
 * ("Microsoft Innovation Hub FY27"), otherwise company and project. No quotes or brackets, which Work IQ's query
 * planner does not need (docs/workiq-agentic-retrieval-study.md §13).
 */
export function workIqSubject(q: Pick<WorkIqQuestion, 'company' | 'project'>): string {
  return q.project.toLowerCase().includes(q.company.toLowerCase()) ? q.project : `${q.company} ${q.project}`;
}

/**
 * A search about the organisation behind the project, worded as the short question a person would ask Microsoft 365
 * Copilot. Measured 2026-11-19 (study §13): Work IQ's query planner kept only the Latin subject words
 * (`searchTerms` microsoft, innovation, hub, fy27) of the former long Japanese compound requests ("…の KPI・OKR の
 * 定義の有無と所在資料、目標値・スコアカード…") and lost the topic, while the short question
 * "Microsoft Innovation HubのKPI/OKRは何ですか?" kept kpi and okr and ranked the strategy deck that defines them first.
 * Qualifiers (units, owners, periods) belong to the deep read and the synthesized answer, not to the search.
 */
export function workIqAspectQuery(q: WorkIqQuestion, aspect: WorkIqAspect): string {
  const s = workIqSubject(q);
  const unit = workIqUnitSubject(q);
  const text: Record<WorkIqAspect, string> = q.lang === 'ja'
    ? {
      org: `${s}の組織体制と役割は何ですか?`,
      kpi: `${s}のKPI/OKRは何ですか?`,
      process: `${s}の業務プロセスは何ですか?`,
      data: `${s}で使うデータ・レポート・ダッシュボードは何ですか?`,
      locations: `${s}の拠点はどこですか?`,
      people: `${s}の主要な関係者と役割は誰ですか?`,
      engagements: `${s}の顧客事例と案件は何ですか?`,
      issues: `${s}の課題は何ですか?`,
      kpiCompany: `${q.company}の全社のKPI/OKRは何ですか?`,
      kpiUnit: `${unit}のKPI/OKRは何ですか?`,
      rules: `${s}に適用される規程・ガイドライン・セキュリティ基準・SLAは何ですか?`,
      systems: `${s}の現行システムと運用手順は何ですか?`,
      voice: `${s}の問い合わせ・クレーム・障害・監査指摘は何ですか?`,
      objectivesCompany: `${q.company}の経営目標・中期経営計画・ビジョンは何ですか?`,
      objectivesUnit: `${unit}の事業目標・年度目標・重点施策は何ですか?`,
      transformation: `${s}のプロセスマイニングの分析結果、カスタマージャーニー・顧客満足度（NPS）の調査、変革準備度・従業員調査（ADKAR）、ケイパビリティの成熟度評価は何ですか?`,
    }
    : {
      org: `What is the organisation structure of ${s} and its roles?`,
      kpi: `What are the KPIs/OKRs of ${s}?`,
      process: `What is the business process of ${s}?`,
      data: `What data, reports and dashboards does ${s} use?`,
      locations: `Where are the locations of ${s}?`,
      people: `Who are the key people of ${s} and their roles?`,
      engagements: `What are the customer engagements and opportunities of ${s}?`,
      issues: `What are the issues of ${s}?`,
      kpiCompany: `What are the company-wide KPIs/OKRs of ${q.company}?`,
      kpiUnit: `What are the KPIs/OKRs of ${unit}?`,
      rules: `What policies, guidelines, security standards and SLAs apply to ${s}?`,
      systems: `What are the current systems and operating procedures of ${s}?`,
      voice: `What are the inquiries, complaints, incidents and audit findings of ${s}?`,
      objectivesCompany: `What are the business objectives, mid-term plan and vision of ${q.company}?`,
      objectivesUnit: `What are the business objectives, annual goals and priorities of ${unit}?`,
      transformation: `What are the process mining results, customer journey and satisfaction (NPS) surveys, change readiness and employee surveys (ADKAR) and capability maturity assessments of ${s}?`,
    };
  return text[aspect];
}

/**
 * FR-341: the business unit as search words — company and unit, without the project, so the search reaches the unit's
 * own scorecard rather than the project's. A unit that already names the company is used as it is.
 */
export function workIqUnitSubject(q: Pick<WorkIqQuestion, 'company' | 'project' | 'unit'>): string {
  const unit = (q.unit ?? '').trim();
  if (!unit) return workIqSubject(q);
  return unit.toLowerCase().includes(q.company.toLowerCase()) ? unit : `${q.company} ${unit}`;
}

/**
 * The same aspect as English keywords, searched alongside the question with `expand`. Work IQ's planner turns a query
 * into English search terms; given English keywords it keeps every one (2026-11-19: "… organization team structure
 * roles", "… engagement process request intake delivery handoff"), which the Japanese question alone may not.
 */
export function workIqAspectKeywords(q: Pick<WorkIqQuestion, 'company' | 'project' | 'unit'>, aspect: WorkIqAspect): string {
  if (aspect === 'kpiCompany') return `${q.company} company-wide KPI OKR targets mid-term plan`;
  if (aspect === 'kpiUnit') return `${workIqUnitSubject(q)} division KPI OKR targets scorecard`;
  if (aspect === 'rules') return `${workIqSubject(q)} policy guideline security standard SLA compliance AI usage policy`;
  if (aspect === 'systems') return `${workIqSubject(q)} current systems applications operations runbook`;
  if (aspect === 'voice') return `${workIqSubject(q)} inquiries complaints incidents audit findings feedback`;
  if (aspect === 'objectivesCompany') return `${q.company} business objectives mid-term plan vision strategy goals`;
  if (aspect === 'objectivesUnit') return `${workIqUnitSubject(q)} division objectives annual goals priorities plan`;
  if (aspect === 'transformation') return `${workIqSubject(q)} process mining variants conformance customer journey NPS survey change readiness ADKAR capability maturity`;
  const words: Record<Exclude<WorkIqAspect, 'kpiCompany' | 'kpiUnit' | 'rules' | 'systems' | 'voice' | 'objectivesCompany' | 'objectivesUnit' | 'transformation'>, string> = {
    org: 'organization team structure roles',
    kpi: 'KPI OKR targets scorecard',
    process: 'engagement process request intake delivery handoff',
    data: 'data reports dashboards systems tools',
    locations: 'locations offices sites',
    people: 'key people roles leaders',
    engagements: 'customer engagements opportunities wins examples',
    issues: 'issues challenges risks improvements',
  };
  return `${workIqSubject(q)} ${words[aspect]}`;
}

/**
 * Sections that also get Microsoft 365 Copilot's synthesized answer (`ask`) on the `retrieve` route: Agentic
 * Retrieval's answer synthesis. On 2026-11-19 the KPI question as `ask` returned the defined KPIs with their targets,
 * which no search excerpt contained whole. On 2026-11-20 (study §16) `retrieve` returned 2–7 hits per section where `ask`
 * returned 8–20 cited sources and the facts themselves (41 hub locations, the organisation's leaders and roles, named
 * customer engagements, the issues of an analysis report), so every content section now gets one.
 */
export const WORKIQ_ANSWER_ASPECTS: readonly WorkIqAspect[] = ['org', 'kpi', 'process', 'data', 'locations', 'people', 'engagements', 'issues'];

export function workIqTopicQuery(q: WorkIqQuestion, topic: string): string {
  return `${workIqSubject(q)} ${topic}`;
}

export function parseWorkIqQuestion(input: unknown): WorkIqQuestion | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  const text = (k: string, required: boolean) => {
    const v = o[k];
    if (v === undefined && !required) return '';
    if (typeof v !== 'string') return null;
    const t = v.replace(/[\r\n\t]+/g, ' ').trim();
    if (required && !t) return null;
    return t;
  };
  const company = text('company', true);
  const project = text('project', true);
  const purpose = text('purpose', true);
  const focus = text('focus', false);
  const unit = text('unit', false);
  const asOf = typeof o.asOf === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.asOf) && !Number.isNaN(Date.parse(o.asOf)) ? o.asOf : null;
  const lang = o.lang === 'ja' || o.lang === 'en' ? o.lang : null;
  const timeZone = typeof o.timeZone === 'string' && o.timeZone.length <= 64 && TIME_ZONE.test(o.timeZone) ? o.timeZone : null;
  if (company === null || project === null || purpose === null || focus === null || unit === null || !asOf || !lang || !timeZone) return null;
  let aspects: WorkIqAspect[] = [];
  if (o.aspects !== undefined) {
    if (!Array.isArray(o.aspects) || o.aspects.length > WORKIQ_ASPECTS.length || !o.aspects.every((a) => (WORKIQ_ASPECTS as readonly unknown[]).includes(a))) return null;
    aspects = [...new Set(o.aspects as WorkIqAspect[])];
  }
  // A unit search without a unit would silently search the project again under the unit's name.
  if ((aspects.includes('kpiUnit') || aspects.includes('objectivesUnit')) && !unit) return null;
  let topics: string[] = [];
  if (o.topics !== undefined) {
    if (!Array.isArray(o.topics) || o.topics.length > MAX_WORKIQ_TOPICS || !o.topics.every((t) => typeof t === 'string')) return null;
    topics = (o.topics as string[]).map((t) => t.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
  }
  if (o.expand !== undefined && typeof o.expand !== 'boolean') return null;
  if (o.excludeConfidential !== undefined && typeof o.excludeConfidential !== 'boolean') return null;
  return { company, project, purpose, focus, asOf, lang, timeZone, aspects, topics, expand: o.expand === true, ...(unit ? { unit } : {}), ...(o.excludeConfidential === true ? { excludeConfidential: true } : {}) };
}

export function workIqPrompt(q: WorkIqQuestion): string {
  if (q.lang === 'ja') {
    return [
      `顧客「${q.company}」について、私がアクセスできる Microsoft 365 の情報（メール・会議・Teams のチャット・OneDrive と SharePoint のファイル）から、事実だけを日本語でまとめてください。`,
      `用途: BAS の Project「${q.project}」（目的: ${q.purpose}${q.focus ? `、重点: ${q.focus}` : ''}、基準日: ${q.asOf}）のProjectパック作成の材料。`,
      '項目: 1) 企業の概要・拠点・製品やサービス 2) 顧客・仕入先・パートナーとの関係 3) 関係者の役割（氏名と役職のみ。連絡先は書かない） 4) 課題とその原因 5) KPI と数値（単位と時期を付ける） 6) 進行中の商談・提案・成果物・請求。',
      '各項目に根拠の文書・会議・メールの名前と日付を付けてください。推測や一般論は書かず、見つからない項目は「見つからない」と書いてください。',
    ].join('\n');
  }
  return [
    `Summarise, in English, only facts about the customer "${q.company}" from the Microsoft 365 information I can access (mail, meetings, Teams chats, OneDrive and SharePoint files).`,
    `Use: material for the Project pack of the BAS project "${q.project}" (purpose: ${q.purpose}${q.focus ? `; focus: ${q.focus}` : ''}; as of ${q.asOf}).`,
    'Items: 1) company overview, sites, products or services 2) relationships with customers, suppliers and partners 3) roles of the people involved (name and title only, no contact details) 4) issues and their causes 5) KPIs and figures (with unit and period) 6) open deals, proposals, deliverables and invoices.',
    'Give the name and date of the document, meeting or mail behind each item. Do not guess or generalise; write "not found" for items you cannot find.',
  ].join('\n');
}

/* ---------- Responses ---------- */

export interface WorkIqCitation {
  title: string;
  url: string;
}

export interface WorkIqAnswer {
  question: string;
  answer: string;
  citations: WorkIqCitation[];
  /** Display name of the most restrictive sensitivity label among the resources used, if any. */
  sensitivity: string | null;
  fetchedAt: string;
  /** Sources left out because their label is Confidential or higher (WorkIqQuestion.excludeConfidential). */
  withheld?: number;
}

/** The last response message of a copilotConversation, with its citations (attributionType "citation", https only). */
export function parseChatResponse(body: unknown, question: string, maxChars = MAX_WORKIQ_ANSWER_CHARS): Omit<WorkIqAnswer, 'fetchedAt' | 'question'> {
  const messages = body && typeof body === 'object' && Array.isArray((body as { messages?: unknown }).messages)
    ? ((body as { messages: unknown[] }).messages.filter((m) => m && typeof m === 'object') as Record<string, unknown>[])
    : [];
  const replies = messages.filter((m) => typeof m.text === 'string' && (m.text as string).trim() !== '' && (m.text as string).trim() !== question.trim());
  const last = replies.at(-1);
  if (!last) throw new WorkIqError('badWorkiqResponse');
  const text = (last.text as string).trim();
  const answer = text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
  const seen = new Set<string>();
  const citations: WorkIqCitation[] = [];
  for (const a of Array.isArray(last.attributions) ? (last.attributions as Record<string, unknown>[]) : []) {
    if (!a || a.attributionType !== 'citation' || typeof a.seeMoreWebUrl !== 'string') continue;
    let url: URL;
    try {
      url = new URL(a.seeMoreWebUrl);
    } catch {
      continue;
    }
    if (url.protocol !== 'https:' || url.username || url.password || seen.has(url.href)) continue;
    seen.add(url.href);
    const title = typeof a.providerDisplayName === 'string' && a.providerDisplayName.trim() ? a.providerDisplayName.trim().slice(0, 200) : url.hostname;
    citations.push({ title, url: url.href });
    if (citations.length >= MAX_CITATIONS) break;
  }
  const label = last.sensitivityLabel as Record<string, unknown> | null | undefined;
  const sensitivity = label && typeof label.displayName === 'string' && label.displayName.trim() ? label.displayName.trim().slice(0, 100) : null;
  return { answer, citations, sensitivity };
}

/** `preferred_username` of an ID token, for display only (the token is not used for authorisation here). */
export function accountOf(idToken: unknown): string | null {
  if (typeof idToken !== 'string') return null;
  const part = idToken.split('.')[1];
  if (!part) return null;
  try {
    const claims = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
    const name = claims.preferred_username ?? claims.upn ?? claims.email;
    return typeof name === 'string' && name.length <= 320 ? name : null;
  } catch {
    return null;
  }
}

/* ---------- Service ---------- */

export interface DeviceCodeStart {
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export type SignInPoll = { status: 'pending'; interval: number } | { status: 'signedIn'; account: string | null };

interface PendingSignIn {
  signature: string;
  deviceCode: string;
  expiresAt: number;
  interval: number;
  nextPollAt: number;
}

export interface WorkIqServiceOptions {
  fetch?: typeof fetch;
  now?: () => number;
  /** Saves the account name after a sign-in (the relay writes workiq.json). */
  saveAccount?: (account: string | null) => void;
}

async function readJson(res: Response): Promise<unknown> {
  const reader = res.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) throw new WorkIqError('badWorkiqResponse');
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    return null;
  }
}

function linked(signal: AbortSignal | undefined, ms: number): { signal: AbortSignal; timedOut: () => boolean; done: () => void } {
  const controller = new AbortController();
  let timeout = false;
  const timer = setTimeout(() => { timeout = true; controller.abort(); }, ms);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  if (signal?.aborted) controller.abort();
  return { signal: controller.signal, timedOut: () => timeout, done: () => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); } };
}

/** Delegated Work IQ access for one PC user. One sign-in and one question at a time. */
export class WorkIqService {
  private readonly vault: SecretVault;
  private readonly doFetch: typeof fetch;
  private readonly now: () => number;
  private readonly saveAccount: (account: string | null) => void;
  private pending: PendingSignIn | null = null;
  private access: { signature: string; token: string; expiresAt: number } | null = null;
  private asking = false;
  private lastVerification = -Infinity;
  private authRevision = 0;

  constructor(vault: SecretVault, opts: WorkIqServiceOptions = {}) {
    this.vault = vault;
    this.doFetch = opts.fetch ?? fetch;
    this.now = opts.now ?? Date.now;
    this.saveAccount = opts.saveAccount ?? (() => {});
  }

  /** Signed in = a refresh token issued for exactly these settings is in the vault. */
  signedIn(settings: WorkIqSettings): boolean {
    return this.refreshEntry(settings) !== null;
  }

  verification(settings: WorkIqSettings, at: string): string | null {
    const refresh = this.refreshEntry(settings);
    return refresh ? createHmac('sha256', refresh).update(`${settingsSignature(settings)}\n${at}`).digest('hex') : null;
  }

  verifiedAt(settings: SavedWorkIq): string | null {
    if (!settings.verifiedAt || !settings.verification) return null;
    const expected = this.verification(settings, settings.verifiedAt);
    return expected && timingSafeEqual(Buffer.from(expected), Buffer.from(settings.verification)) ? settings.verifiedAt : null;
  }

  /** Forgets everything about the user's sign-in (settings changed or deleted). */
  signOut() {
    this.authRevision++;
    this.pending = null;
    this.access = null;
    this.vault.delete('workiqRefreshToken');
  }

  private refreshEntry(settings: WorkIqSettings): string | null {
    let stored: string | undefined;
    try {
      stored = this.vault.get('workiqRefreshToken');
    } catch {
      return null;
    }
    if (!stored) return null;
    const sep = stored.indexOf(':');
    return sep > 0 && stored.slice(0, sep) === settingsSignature(settings) ? stored.slice(sep + 1) : null;
  }

  private async tokenRequest(settings: WorkIqSettings, path: 'devicecode' | 'token', form: Record<string, string>, signal?: AbortSignal): Promise<{ status: number; body: Record<string, unknown> }> {
    const t = linked(signal, AUTH_TIMEOUT_MS);
    try {
      const res = await this.doFetch(`https://${ENTRA_HOST}/${encodeURIComponent(settings.tenantId)}/oauth2/v2.0/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ client_id: settings.clientId, ...form }).toString(),
        redirect: 'error',
        signal: t.signal,
      });
      const body = await readJson(res);
      return { status: res.status, body: body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {} };
    } catch (error) {
      if (error instanceof WorkIqError) throw error;
      throw new WorkIqError(t.timedOut() ? 'workiqTimeout' : 'workiqUnavailable');
    } finally {
      t.done();
    }
  }

  private keepTokens(settings: WorkIqSettings, body: Record<string, unknown>): string {
    const token = body.access_token;
    if (typeof token !== 'string' || !token) throw new WorkIqError('authFailed');
    const expiresIn = typeof body.expires_in === 'number' ? body.expires_in : Number(body.expires_in);
    const signature = settingsSignature(settings);
    this.access = { signature, token, expiresAt: this.now() + (Number.isFinite(expiresIn) && expiresIn > 120 ? expiresIn - 60 : 60) * 1000 };
    if (typeof body.refresh_token === 'string' && body.refresh_token) this.vault.set('workiqRefreshToken', `${signature}:${body.refresh_token}`);
    return token;
  }

  async startSignIn(settings: WorkIqSettings, signal?: AbortSignal): Promise<DeviceCodeStart> {
    this.authRevision++;
    const r = await this.tokenRequest(settings, 'devicecode', { scope: SCOPES }, signal);
    const b = r.body;
    if (r.status !== 200 || typeof b.device_code !== 'string' || typeof b.user_code !== 'string' || typeof b.verification_uri !== 'string') {
      throw new WorkIqError(r.status >= 500 ? 'workiqUnavailable' : 'authFailed');
    }
    let verification: URL;
    try {
      verification = new URL(b.verification_uri);
    } catch {
      throw new WorkIqError('authFailed');
    }
    if (verification.protocol !== 'https:') throw new WorkIqError('authFailed');
    const expiresIn = Math.min(Math.max(Number(b.expires_in) || 900, 60), 1800);
    const interval = Math.min(Math.max(Number(b.interval) || 5, 1), 30);
    const now = this.now();
    this.pending = { signature: settingsSignature(settings), deviceCode: b.device_code, expiresAt: now + expiresIn * 1000, interval, nextPollAt: now };
    return { userCode: b.user_code.slice(0, 32), verificationUri: verification.href, expiresIn, interval };
  }

  async pollSignIn(settings: WorkIqSettings, signal?: AbortSignal): Promise<SignInPoll> {
    const p = this.pending;
    if (!p || p.signature !== settingsSignature(settings)) throw new WorkIqError('signInNotStarted');
    const now = this.now();
    if (now >= p.expiresAt) {
      this.pending = null;
      throw new WorkIqError('signInExpired');
    }
    if (now < p.nextPollAt) return { status: 'pending', interval: p.interval };
    p.nextPollAt = now + p.interval * 1000;
    const r = await this.tokenRequest(settings, 'token', { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: p.deviceCode }, signal);
    if (r.status === 200) {
      this.pending = null;
      this.authRevision++;
      this.keepTokens(settings, r.body);
      const account = accountOf(r.body.id_token);
      this.saveAccount(account);
      return { status: 'signedIn', account };
    }
    const code = r.body.error;
    if (code === 'authorization_pending') return { status: 'pending', interval: p.interval };
    if (code === 'slow_down') {
      p.interval = Math.min(p.interval + 5, 30);
      p.nextPollAt = now + p.interval * 1000;
      return { status: 'pending', interval: p.interval };
    }
    this.pending = null;
    if (code === 'expired_token') throw new WorkIqError('signInExpired');
    if (code === 'authorization_declined' || code === 'access_denied') throw new WorkIqError('signInDeclined');
    throw new WorkIqError('authFailed');
  }

  private async accessToken(settings: WorkIqSettings, signal?: AbortSignal): Promise<string> {
    const signature = settingsSignature(settings);
    if (this.access && this.access.signature === signature && this.access.expiresAt > this.now()) return this.access.token;
    const refresh = this.refreshEntry(settings);
    if (!refresh) throw new WorkIqError('notSignedIn');
    const r = await this.tokenRequest(settings, 'token', { grant_type: 'refresh_token', refresh_token: refresh, scope: SCOPES }, signal);
    if (r.status === 200) return this.keepTokens(settings, r.body);
    if (r.status >= 500) throw new WorkIqError('workiqUnavailable');
    // invalid_grant and friends: the sign-in is no longer valid (revoked consent, expired, password change).
    this.signOut();
    throw new WorkIqError('notSignedIn');
  }

  private async post(url: string, token: string, body: unknown, signal: AbortSignal): Promise<{ status: number; body: unknown }> {
    const res = await this.doFetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal,
    });
    return { status: res.status, body: res.ok ? await readJson(res) : (await res.body?.cancel(), null) };
  }

  /** One question about the customer; the answer stays on the PC until the pack generator sends it to Foundry. */
  async ask(settings: WorkIqSettings, question: WorkIqQuestion, signal?: AbortSignal): Promise<WorkIqAnswer> {
    return this.query(settings, workIqPrompt(question), question.timeZone, signal);
  }

  /**
   * One chat per section search, one after another (the REST route is one conversation per question). A section that
   * fails is reported in its place; sign-in and permission failures stop the run because every later call would fail.
   */
  async askSections(settings: WorkIqSettings, question: WorkIqQuestion, signal?: AbortSignal): Promise<WorkIqSectionAnswer[]> {
    const out: WorkIqSectionAnswer[] = [];
    for (const s of workIqSearches(question)) {
      if (signal?.aborted) throw new WorkIqError('workiqUnavailable');
      try {
        const a = await this.query(settings, s.query, question.timeZone, signal, WORKIQ_SECTION_MAX_CHARS);
        out.push({ key: s.key, ...a });
      } catch (error) {
        const code = error instanceof WorkIqError ? error.code : 'workiqUnavailable';
        if (code === 'notSignedIn' || code === 'workiqForbidden') throw error;
        out.push({ key: s.key, error: code });
      }
    }
    if (out.every((s) => 'error' in s)) throw new WorkIqError(((out[0] as { error: string } | undefined)?.error ?? 'workiqUnavailable') as WorkIqErrorCode);
    return out;
  }

  /** Proves retrieval, not merely token acquisition. Retrieved text and source URLs are never returned or saved. */
  async verify(settings: WorkIqSettings, signal?: AbortSignal): Promise<void> {
    if (this.now() - this.lastVerification < 5_000) throw new WorkIqError('workiqBusy');
    this.lastVerification = this.now();
    const revision = this.authRevision;
    const result = await this.query(settings,
      'Connection diagnostic: find one recent OneDrive or SharePoint file I can access and cite its source. Do not reproduce file contents or personal information. If no file is available, say so. Do not use the web.',
      'UTC', signal);
    if (revision !== this.authRevision) throw new WorkIqError('notSignedIn');
    if (result.citations.length === 0) throw new WorkIqError('workiqNoGrounding');
  }

  private async query(settings: WorkIqSettings, prompt: string, timeZone: string, signal?: AbortSignal, maxChars = MAX_WORKIQ_ANSWER_CHARS): Promise<WorkIqAnswer> {
    if (this.asking) throw new WorkIqError('workiqBusy');
    this.asking = true;
    const t = linked(signal, WORKIQ_TIMEOUT_MS);
    try {
      for (let attempt = 0; ; attempt++) {
        const token = await this.accessToken(settings, t.signal);
        const created = await this.post(CONVERSATIONS_URL, token, {}, t.signal);
        if (created.status === 401 && attempt === 0) {
          this.access = null;
          continue;
        }
        failOn(created.status);
        const id = created.body && typeof created.body === 'object' ? (created.body as { id?: unknown }).id : undefined;
        if (typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id)) throw new WorkIqError('badWorkiqResponse');
        const chat = await this.post(`${CONVERSATIONS_URL}/${encodeURIComponent(id)}/chat`, token, {
          message: { text: prompt },
          locationHint: { timeZone },
          // Work IQ's own web grounding is off: public material comes from the relay's site and news readers.
          contextualResources: { webContext: { isWebEnabled: false } },
        }, t.signal);
        failOn(chat.status);
        return { question: prompt, ...parseChatResponse(chat.body, prompt, maxChars), fetchedAt: new Date(this.now()).toISOString() };
      }
    } catch (error) {
      if (error instanceof WorkIqError) throw error;
      throw new WorkIqError(t.timedOut() ? 'workiqTimeout' : 'workiqUnavailable');
    } finally {
      t.done();
      this.asking = false;
    }
  }
}

function failOn(status: number) {
  if (status >= 200 && status < 300) return;
  if (status === 401) throw new WorkIqError('notSignedIn');
  if (status === 403) throw new WorkIqError('workiqForbidden');
  if (status === 429) throw new WorkIqError('workiqBusy');
  if (status === 408 || status === 504) throw new WorkIqError('workiqTimeout');
  throw new WorkIqError('workiqUnavailable');
}
