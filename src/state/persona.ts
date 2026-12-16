/**
 * FR-415 / D-86: who uses the app (the worker persona) and who decides (the decision-maker persona), per project.
 * A job title read from the directory (Work IQ → Microsoft Graph `/me`) is only a draft: the abbreviations are expanded,
 * the level and job family are classified by rule, and the user confirms or edits every field.
 */
export type Lang = 'ja' | 'en';

export const VIEWPOINTS = ['worker', 'decision'] as const;
export type Viewpoint = (typeof VIEWPOINTS)[number];
export const PERSONA_LEVELS = ['staff', 'specialist', 'manager', 'executive'] as const;
export type PersonaLevel = (typeof PERSONA_LEVELS)[number];

export const isViewpoint = (v: unknown): v is Viewpoint => v === 'worker' || v === 'decision';
export const isPersonaLevel = (v: unknown): v is PersonaLevel => typeof v === 'string' && (PERSONA_LEVELS as readonly string[]).includes(v);

/** The business decision maker every project names (the user may write a more specific one, never none). */
export const DEFAULT_DECISION_MAKER: Record<Lang, string> = { ja: '事業本部長・事業担当役員', en: 'Head of the business division / business executive' };
/** The PRD's reader is fixed (D-86): it is written for the people who build the software. */
export const PRD_READER: Record<Lang, string> = { ja: 'ソフトウェアエンジニア', en: 'Software engineer' };

export const LEVEL_LABEL: Record<PersonaLevel, Record<Lang, string>> = {
  staff: { ja: '担当者', en: 'staff member' },
  specialist: { ja: '上級専門職', en: 'senior specialist' },
  manager: { ja: '管理職', en: 'manager' },
  executive: { ja: '経営層・事業責任者', en: 'executive / business head' },
};

/** Directory abbreviations seen in job titles (e.g. "Prin Sol Engineer"), expanded word by word. */
const ABBREVIATIONS: Record<string, string> = {
  prin: 'Principal', sr: 'Senior', snr: 'Senior', jr: 'Junior', assoc: 'Associate', asst: 'Assistant', dir: 'Director', mgr: 'Manager',
  mgmt: 'Management', mgt: 'Management', exec: 'Executive', sol: 'Solution', sols: 'Solutions', eng: 'Engineering', engr: 'Engineer',
  arch: 'Architect', spec: 'Specialist', spclst: 'Specialist', tech: 'Technical', svc: 'Service', svcs: 'Services', ops: 'Operations',
  dev: 'Development', prog: 'Program', pgm: 'Program', prod: 'Product', mktg: 'Marketing', mkt: 'Marketing', bus: 'Business', biz: 'Business',
  cust: 'Customer', acct: 'Account', admin: 'Administrator', cons: 'Consultant', consult: 'Consultant', ent: 'Enterprise', intl: 'International',
  gm: 'General Manager', vp: 'Vice President', svp: 'Senior Vice President', evp: 'Executive Vice President', cvp: 'Corporate Vice President',
};

export function expandTitle(title: string): string {
  return title.trim().replace(/\s+/g, ' ').split(' ').map((w) => {
    const bare = w.replace(/[.,]$/, '');
    return ABBREVIATIONS[bare.toLowerCase()] ?? w;
  }).join(' ');
}

const EXECUTIVE = /\b(chief [a-z ]*officer|c[efiomt]o|president|vice president|general manager|managing director|founder)\b|社長|役員|取締役|執行役|本部長|事業部長|事業責任者|統括/i;
const MANAGER = /\b(director|manager|leader|supervisor|head)\b|部長|課長|室長|所長|センター長|グループ長|マネージャ|マネジャ|リーダー/i;
const SPECIALIST = /\b(principal|senior|staff|distinguished|fellow|expert|lead)\b|主任|主査|上級|シニア|専門職|エキスパート/i;

/** Rule-based level: executive before manager before specialist (so "Senior Manager" is a manager). */
export function personaLevel(title: string): PersonaLevel {
  const t = expandTitle(title);
  if (EXECUTIVE.test(t)) return 'executive';
  if (MANAGER.test(t)) return 'manager';
  if (SPECIALIST.test(t)) return 'specialist';
  return 'staff';
}

/** Job families as a typical company names them; the first matching pattern wins (specific before generic). */
const FAMILIES: { re: RegExp; label: Record<Lang, string> }[] = [
  { re: /solution(s)? (engineer|engineering|specialist|architect)|sales engineer|pre-?sales|technical (specialist|seller|sales)|技術営業|プリセールス/i, label: { ja: '技術営業（プリセールス・ソリューション提案）', en: 'technical pre-sales (solution engineering)' } },
  { re: /architect|アーキテクト/i, label: { ja: 'IT アーキテクト（システム全体の設計）', en: 'IT architect' } },
  { re: /customer success|support|サポート|カスタマーサクセス/i, label: { ja: '顧客支援（カスタマーサクセス・サポート）', en: 'customer success and support' } },
  { re: /account|sales|seller|営業/i, label: { ja: '営業', en: 'sales' } },
  { re: /consult|コンサル/i, label: { ja: 'コンサルタント', en: 'consulting' } },
  { re: /marketing|マーケ/i, label: { ja: 'マーケティング', en: 'marketing' } },
  { re: /product manag|program manag|project manag|プロダクト|プログラム|プロジェクト/i, label: { ja: '製品・プロジェクト管理', en: 'product and project management' } },
  { re: /data|analyst|analytics|データ|分析/i, label: { ja: 'データ分析', en: 'data and analytics' } },
  { re: /financ|account(ing|ant)|controller|経理|財務/i, label: { ja: '経理・財務', en: 'finance' } },
  { re: /human resources|\bhr\b|talent|人事/i, label: { ja: '人事', en: 'human resources' } },
  { re: /engineer|developer|software|開発|エンジニア/i, label: { ja: 'エンジニア（技術職）', en: 'engineering' } },
  { re: /operations|業務|オペレーション|製造|物流/i, label: { ja: '業務運営', en: 'operations' } },
];

export function jobFamily(title: string, department = '', lang: Lang = 'ja'): string {
  const t = `${expandTitle(title)} ${department}`;
  return (FAMILIES.find((f) => f.re.test(t))?.label ?? { ja: '業務部門', en: 'business function' })[lang];
}

/** The directory fields the draft is made from (FR-415: Work IQ CLI `fetch` of `/me` and `/me/manager`). */
export interface DirectoryProfile {
  jobTitle?: string;
  department?: string;
  companyName?: string;
  managerTitle?: string;
  managerDepartment?: string;
  fetchedAt?: string;
}

export interface PersonaDraft {
  /** The job inside the user's company, as the directory states it (abbreviations expanded). */
  personaRole: string;
  /** The equivalent role at a typical company or organisation. */
  personaGeneralRole: string;
  personaLevel: PersonaLevel;
  viewpoint: Viewpoint;
  /** The raw fields the draft rests on, so a person can check the inference. */
  personaEvidence: string;
}

export function draftPersona(profile: DirectoryProfile, lang: Lang): PersonaDraft {
  const title = profile.jobTitle?.trim() ?? '';
  const dept = profile.department?.trim() ?? '';
  const expanded = title ? expandTitle(title) : '';
  let level = title ? personaLevel(title) : 'staff';
  // A manager whose own manager is not above them in the directory is rarely an executive: keep the rule's lower reading.
  if (level === 'executive' && profile.managerTitle && personaLevel(profile.managerTitle) !== 'executive') level = 'manager';
  const family = jobFamily(title, dept, lang);
  const general = lang === 'ja' ? `${family}の${LEVEL_LABEL[level].ja}` : `${LEVEL_LABEL[level].en[0]!.toUpperCase()}${LEVEL_LABEL[level].en.slice(1)} in ${family}`;
  const role = [expanded, dept && (lang === 'ja' ? `（${dept}）` : ` (${dept})`)].filter(Boolean).join('');
  const q = (s: string) => (lang === 'ja' ? `「${s}」` : `"${s}"`);
  const facts = [
    title && (lang === 'ja' ? `役職${q(title)}` : `job title ${q(title)}`),
    dept && (lang === 'ja' ? `部署${q(dept)}` : `department ${q(dept)}`),
    profile.managerTitle && (lang === 'ja' ? `上長の役職${q(profile.managerTitle)}` : `manager's title ${q(profile.managerTitle)}`),
  ].filter(Boolean).join(lang === 'ja' ? '、' : ', ');
  const at = profile.fetchedAt ? profile.fetchedAt.slice(0, 10) : '';
  return {
    personaRole: role,
    personaGeneralRole: general,
    personaLevel: level,
    viewpoint: level === 'executive' ? 'decision' : 'worker',
    personaEvidence: lang === 'ja' ? `Work IQ（Microsoft 365 の組織情報）: ${facts}${at ? `（${at} 取得）` : ''}` : `Work IQ (Microsoft 365 directory): ${facts}${at ? ` (read ${at})` : ''}`,
  };
}

/** The persona fields a project brief carries. */
export interface PersonaFields {
  personaRole?: string;
  personaGeneralRole?: string;
  personaLevel?: PersonaLevel;
  personaSource?: 'workiq' | 'manual';
  personaEvidence?: string;
  decisionMaker?: string;
  viewpoint?: Viewpoint;
}

export const decisionMakerOf = (brief: PersonaFields | undefined, lang: Lang): string => brief?.decisionMaker?.trim() || DEFAULT_DECISION_MAKER[lang];

/** The project's view; without a choice, a person at executive level reads as the decision maker, everyone else as the worker. */
export const viewpointOf = (brief: PersonaFields | undefined): Viewpoint =>
  brief?.viewpoint ?? (brief?.personaLevel === 'executive' ? 'decision' : 'worker');

/** The reader sent with a model call; the relay turns it into a fixed reader instruction (server/relay.ts readerInstruction). */
export interface AiReader {
  viewpoint: Viewpoint;
  self?: string;
  decisionMaker: string;
}

/** Labels go into the model's instructions as data: one line, short. */
const READER_LABEL_MAX = 80;
const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, READER_LABEL_MAX);

export function readerOf(brief: PersonaFields | undefined, lang: Lang, viewpoint: Viewpoint = viewpointOf(brief)): AiReader {
  const self = clean(brief?.personaGeneralRole || brief?.personaRole || '');
  return { viewpoint, ...(self ? { self } : {}), decisionMaker: clean(decisionMakerOf(brief, lang)) };
}

export const READER_LABEL_LIMIT = READER_LABEL_MAX;
