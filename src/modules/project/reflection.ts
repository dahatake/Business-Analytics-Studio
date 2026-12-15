import type { MessageKey, Vars } from '../../i18n/core.ts';
import type { AnalysisResult, CategoryId } from './analysis.ts';
import { categoryKey } from './analysisText.ts';
import { REFLECTION_AUDIENCES, type Analysis, type Reflection, type ReflectionAudience } from './model.ts';

type Tr = (key: MessageKey, vars?: Vars) => string;

/**
 * FR-405: posts of the Runners Inc. blog (経営人材の育成支援, a long-time company president's notes on developing executives)
 * that the questions draw on. Only titles and links are kept; the questions paraphrase the ideas and never quote the posts.
 */
const BLOG = 'https://www.runs.co.jp/post/';
export const BLOG_SOURCES = {
  '001': ['status-quo-risk-sme-management', '「現状維持」を選んだ経営者が、じわじわと追い詰められていく理由'],
  '002': ['what-it-means-to-read-numbers-as-president', '経営者が「数字を読める」とは、どういうことか'],
  '004': ['keep-swinging', '壁にぶつかるのは、軌道に乗る前の“通過儀礼”にすぎない。'],
  '007': ['survive-uncertain-global-economy', '戦争と不安定な世界経済の中で、中小企業はどう生き残るのか'],
  '008': ['president-who-complains-about-employees', '「うちは良い給料を払っている」と言う社長の会社ほど、社員が育たない理由'],
  '016': ['standard', 'なぜか、社員を縛ってしまう社内ルール'],
  '017': ['business-model-vs-product', '本当に優れた経営者は、ビジネスモデルを磨く'],
  '027': ['anger-management-leadership', '“いいからやれ”の代償──指示待ち社員が生まれるメカニズム'],
  '028': ['reform-failure-true-issue', 'あなたの会社の改革が機能しない理由、分かっていますか？'],
  '029': ['why-i-built-keiei-dock', '二代目社長だった私が、税理士の先生に本当は話したかったこと'],
  '031': ['ceo-self-reform-company-change', '「うちの幹部が問題だ」と言う社長ほど、見えていないものがある'],
  '032': ['ai-chusho-keieisha', '中小企業の経営者が知るべきAI知識｜AI時代に取り残されないための実践ポイント'],
  '035': ['dxinvestment', '中小企業のDX戦略・・・正しい投資判断について解説します'],
  '039': ['ai-erodes-human-decision-making', 'AIが奪うのは機密情報だけではなく、人間の「決める力」かもしれない'],
  '040': ['marketing', '企業のマーケティング活動と消費行動について'],
  '041': ['same-business-difference', '稼ぐ経営者の思考と仕組み｜違いは“やり方”にある'],
  '047': ['newyear', '経営者として、年初に考えたいこと'],
  '055': ['webmkting', '小規模企業こそウェブマーケは必須'],
  '058': ['strengths', '中小企業で儲かっている会社の特徴は「〇〇〇〇〇〇」だ'],
  '069': ['digit', '社長が観るべき数字'],
  '073': ['accompanying', '同行営業はとても大事'],
  '076': ['cannot-read-numbers-ceo', '数字が読めない社長の特徴'],
  '077': ['sme-management-basics-first', '中小企業の経営で、本当に大事なことは「当たり前を、当たり前にやる」だけだ'],
  '081': ['anxiety', '【社長になる不安、コレを何とかする方法】'],
  '089': ['keep-improving-management', '「もうやることがない」と思ったときが、経営の終わり'],
  '090': ['ai-decision-danger', '便利すぎるAIが、経営者の脳を弱らせていく。'],
  '091': ['recruitment-1', '中途で人を採る前に、やるべきこと'],
  '095': ['supply-chain-crisis-sme-management', 'サプライチェーンが途絶えた日、経営者は何をすべきだったのか'],
  '096': ['ceo-should-not-do-job-ranking', '社長がやってはいけない仕事ランキング'],
  '105': ['_eval', '評価・組織体制の変更で注意すべきこと'],
  '113': ['reform', '新規事業ちょっと待った！ 業績を伸ばす３つのStep'],
  '117': ['___it', '社長はＩＴ音痴でも大丈夫か？'],
  '129': ['sales', '優秀な営業マンの見分け方'],
  '130': ['escape', 'トップダウン文化から脱却する方法'],
  '134': ['inspection', 'こんなハズじゃなかった！新規事業・・・'],
  '142': ['awareness', '社員を成長させる鍵は、”〇〇〇力"です'],
  '156': ['bizdev', '新規事業を失敗させない４つの掟'],
  '160': ['pricing', '稼ぐことに躊躇してはいけない？'],
  '161': ['_view', '経営層と社員の見ている問題は違う'],
  '167': ['finder', '「人材を見出す＝嗅ぎ分ける」の注意点'],
  '170': ['workingstyle', '今、自分に課しているノルマ'],
  '172': ['insentive', 'インセンティブ（＝報酬）と社員のパフォーマンスの関係性'],
  '173': ['growth', '会社の業績を伸ばす１つの方法'],
  '180': ['_cost', '後継者が社長までにやるべきこと'],
  '182': ['__kpi', '数値に基づく経営判断（KPI経営）'],
  '186': ['pricing-1', '悩ましい”値決め”について'],
  '188': ['strogpoints', '企業の根源的な強みの探り方'],
  '190': ['firststep', '最初に着手すべき経営改善'],
  '193': ['takakuka', '新規事業・新製品を考える上での注意点'],
  '196': ['experience', '人材を育てるために必要な、たった1つのこと'],
  '207': ['meter', '「会社の数字、何を見るべきか？」'],
  '244': ['20220216', '自社分析センスはとっても重要'],
  '248': ['20220930', '価格転嫁できない日本、ガラパゴス現象'],
  '252': ['blog5', '「何から手を着ける？」'],
} as const satisfies Record<string, readonly [string, string]>;
export type SourceId = keyof typeof BLOG_SOURCES;

export interface BlogSource { title: string; url: string }
export const blogSource = (id: SourceId): BlogSource => ({ title: BLOG_SOURCES[id][1], url: BLOG + BLOG_SOURCES[id][0] });

/** One question under an analysis result. Text lives in i18n under proj.refl.q|why|look.<id>. */
export interface ReflectionQuestion {
  id: string;
  audience: ReflectionAudience;
  /** Categories named in the text ({strongest}, {weakest}, {force}). */
  cats: Partial<Record<'strongest' | 'weakest' | 'force', CategoryId>>;
  sources: readonly SourceId[];
}

const q = (id: string, audience: ReflectionAudience, sources: readonly SourceId[], cats: ReflectionQuestion['cats'] = {}): ReflectionQuestion => ({ id, audience, cats, sources });

const COMMON: readonly ReflectionQuestion[] = [
  q('c.voice', 'exec', ['161', '031', '252']),
  q('c.fact', 'staff', ['244', '002', '076']),
  q('c.ai', 'it', ['039', '090', '029']),
];

const SWOT_STRATEGY: Record<'aggressive' | 'diversify' | 'turnaround' | 'defensive', readonly SourceId[]> = {
  aggressive: ['188', '058', '047'],
  diversify: ['190', '069', '017'],
  turnaround: ['008', '027', '031'],
  defensive: ['001', '007', '081'],
};

const FORCE: Record<string, readonly SourceId[]> = {
  buyerPower: ['186', '248', '160'],
  supplierPower: ['095', '007'],
  substitutes: ['156', '017', '040'],
  newEntrants: ['017', '041', '188'],
  rivalry: ['017', '041', '186'],
};

const BSC: Record<string, readonly SourceId[]> = {
  financial: ['069', '076', '207'],
  customerView: ['017', '041'],
  process: ['016', '096', '130'],
  learning: ['091', '196', '142'],
};

/**
 * The questions that turn a result into awareness rather than a verdict: about three for executives, two for the
 * improvement staff and two for development and IT. The result only picks which questions fit; it never answers them.
 */
export function reflectionQuestions(r: AnalysisResult): ReflectionQuestion[] {
  const i = r.insight;
  const own: ReflectionQuestion[] = [];
  switch (i.kind) {
    case 'swot':
      own.push(q(`swot.${i.strategy}`, 'exec', SWOT_STRATEGY[i.strategy]), q('swot.root', 'exec', ['188', '047', '058']),
        q('swot.staff', 'staff', ['028', '077', '089']), q('swot.it', 'it', ['032', '035', '117']));
      break;
    case 'fiveForces':
      if (i.strongest) own.push(q(`ff.${i.strongest}`, 'exec', FORCE[i.strongest] ?? [], { force: i.strongest }));
      own.push(q('ff.attract', 'exec', ['190', '069', '207']), q('ff.staff', 'staff', ['016', '105', '160']), q('ff.it', 'it', ['129', '182']));
      break;
    case 'valueChain':
      if (i.weakest) own.push(q('vc.weak', 'exec', ['008', '027', '180'], { weakest: i.weakest }));
      if (i.strongest) own.push(q('vc.strong', 'exec', ['047', '058', '167'], { strongest: i.strongest }));
      own.push(q('vc.staff', 'staff', ['180', '113', '172']), q('vc.it', 'it', ['032', '035', '077']));
      break;
    case 'threeC':
      if (i.advantage !== null) own.push(i.advantage >= 0 ? q('tc.ahead', 'exec', ['055', '073', '004']) : q('tc.behind', 'exec', ['004', '040', '186']));
      own.push(q('tc.customer', 'exec', ['193', '134', '004']), q('tc.staff', 'staff', ['129', '073']), q('tc.it', 'it', ['035', '117']));
      break;
    case 'bsc':
      if (i.weakest) own.push(q(`bsc.${i.weakest}`, 'exec', BSC[i.weakest] ?? [], { weakest: i.weakest }));
      own.push(q('bsc.link', 'exec', ['182', '173', '002']), q('bsc.staff', 'staff', ['182', '170', '207']), q('bsc.it', 'it', ['207', '182', '180']));
      break;
  }
  const all = [...own, ...COMMON];
  return REFLECTION_AUDIENCES.flatMap((a) => all.filter((x) => x.audience === a));
}

export interface ReflectionText { question: string; why: string; look: string }

export function questionText(x: ReflectionQuestion, t: Tr): ReflectionText {
  const vars: Vars = Object.fromEntries(Object.entries(x.cats).map(([k, c]) => [k, t(categoryKey(c))]));
  const key = (part: 'q' | 'why' | 'look') => `proj.refl.${part}.${x.id}` as MessageKey;
  return { question: t(key('q'), vars), why: t(key('why'), vars), look: t(key('look'), vars) };
}

export const answerOf = (a: Pick<Analysis, 'reflection'>, id: string) => a.reflection?.answers[id]?.text.trim() ?? '';

export function reflectionCounts(a: Pick<Analysis, 'reflection'>, qs: readonly ReflectionQuestion[]) {
  const custom = a.reflection?.custom ?? [];
  const total = qs.length + custom.length;
  const answered = qs.filter((x) => answerOf(a, x.id)).length + custom.filter((c) => c.answer.trim()).length;
  return { total, open: total - answered };
}

export const emptyReflection = (): Reflection => ({ answers: {}, custom: [] });

export function withAnswer(r: Reflection | undefined, id: string, text: string, at: string): Reflection {
  const base = r ?? emptyReflection();
  const answers = { ...base.answers };
  if (text) answers[id] = { text, at };
  else delete answers[id];
  return { ...base, answers };
}

/** Every question with its answer, grouped by audience; for the export and the AI context. */
export function reflectionMarkdown(a: Analysis, r: AnalysisResult, t: Tr, esc: (s: string) => string = (s) => s): string {
  const qs = reflectionQuestions(r);
  const custom = a.reflection?.custom ?? [];
  const lines: string[] = [`#### ${t('proj.refl.title')}`, '', t('proj.refl.lead'), ''];
  for (const aud of REFLECTION_AUDIENCES) {
    lines.push(`**${t(`proj.refl.aud.${aud}`)}**`, '');
    for (const x of qs.filter((y) => y.audience === aud)) {
      const text = questionText(x, t);
      lines.push(`- ${text.question}`, `  - ${t('proj.refl.look')}: ${text.look}`, `  - ${t('proj.refl.answer')}: ${esc(answerOf(a, x.id)) || t('proj.refl.unanswered')}`);
      if (x.sources.length) lines.push(`  - ${t('proj.refl.sources')}: ${x.sources.map((s) => { const b = blogSource(s); return `[${b.title}](${b.url})`; }).join(' / ')}`);
    }
    for (const c of custom.filter((y) => y.audience === aud)) {
      lines.push(`- ${esc(c.question.trim()) || t('proj.refl.custom')} — ${t('proj.refl.custom')}`, `  - ${t('proj.refl.answer')}: ${esc(c.answer.trim()) || t('proj.refl.unanswered')}`);
    }
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

/** Only the answered questions, for an AI prompt: people's own observations, which the AI must not override or invent. */
export function answeredReflection(a: Analysis, r: AnalysisResult, t: Tr): { audience: string; question: string; answer: string }[] {
  return [
    ...reflectionQuestions(r).filter((x) => answerOf(a, x.id)).map((x) => ({ audience: t(`proj.refl.aud.${x.audience}`), question: questionText(x, t).question, answer: answerOf(a, x.id) })),
    ...(a.reflection?.custom ?? []).filter((c) => c.question.trim() && c.answer.trim()).map((c) => ({ audience: t(`proj.refl.aud.${c.audience}`), question: c.question.trim(), answer: c.answer.trim() })),
  ];
}
