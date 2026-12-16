/**
 * The plain-Japanese glossary: one place that says how every specialist term is said to the people BAS is for
 * (business planners, executives and the teams who receive the deliverables).
 *
 * Rule for screen text and deliverables (checked by tests/plain-terms.test.ts): a Japanese string that uses `term`
 * also contains one of its `plain` phrases, so the plain words lead and the term only supplements them,
 * e.g. 「ここを超えないと商売にならない点（損益分岐点）」. A term may also be left out when the plain words suffice.
 */
export interface PlainTerm {
  /** The specialist term as shown in brackets after the plain words. */
  term: string;
  /** How to find the term in text; defaults to the literal term. */
  pattern?: RegExp;
  /** Plain phrases; a string using the term contains at least one of them. The first is the one to write. */
  plain: readonly string[];
  /** One plain sentence for the glossary of a deliverable. */
  meaning: string;
}

export const PLAIN_TERMS_JA: readonly PlainTerm[] = [
  { term: '損益分岐点', plain: ['ここを超えないと商売にならない'], meaning: '売上がここを超えないと、もうけが出ない（赤字になる）点。' },
  { term: 'NPV', pattern: /NPV|正味現在価値/, plain: ['正味のもうけ'], meaning: '将来のもうけを今のお金の価値に直し、投資額を引いた額。プラスなら投資する価値がある。' },
  { term: 'IRR', plain: ['もうけが 0 になる'], meaning: '正味のもうけがちょうど 0 になる利回り。求める利回りより高いほど、投資に余裕がある。' },
  { term: '割引率', plain: ['求める利回り'], meaning: '将来のお金を今の価値に直すときの年率。この投資に最低限求める利回り。' },
  { term: '資本コスト', plain: ['最低限ほしい利回り'], meaning: '会社がお金を集めるのにかかる率。投資はこれを上回る利回りが必要。' },
  { term: '現在価値', pattern: /(?<!正味)現在価値/, plain: ['今の価値'], meaning: '将来受け取るお金が、今のお金でいくらに当たるかに直した額。' },
  { term: '回収期間', plain: ['元が取れる'], meaning: '投資した額を、効果で取り戻すまでの年数。' },
  { term: 'ROI', plain: ['投資に対する', '投資対効果'], meaning: '投資額に対して、どれだけもうけが出るかの割合。' },
  { term: '最頻値', plain: ['いちばんありそう'], meaning: '見積もりの中で、最も起こりそうな値。' },
  { term: '中央値', plain: ['真ん中'], meaning: '小さい順に並べたとき、真ん中にくる値。' },
  { term: 'P50', plain: ['真ん中'], meaning: '結果の半分がこれより下、半分がこれより上になる値（中央値）。' },
  { term: 'P10〜P90', pattern: /P10|P90/, plain: ['8 割', '低め', '高め', '短め', '長め'], meaning: '10 回に 8 回の結果が入る幅。P10 は低め（短め）の側、P90 は高め（長め）の側。' },
  { term: 'ポートフォリオ', plain: ['組み合わせ'], meaning: '一緒に進める施策の組み合わせ全体。' },
  { term: 'ブラックスワン', plain: ['めったにない大失敗'], meaning: 'めったに起きないが、起きると大きな損害になる出来事。' },
  { term: '遅延コスト', plain: ['後回し'], meaning: '着手を遅らせるほど失う価値。1 か月あたりの額で表す。' },
  { term: 'WSJF', pattern: /WSJF|CD3/, plain: ['小さく早く効く', '後回し'], meaning: '後回しで失う価値を所要期間で割り、小さく早く効くものから着手する並べ方（CD3・WSJF）。' },
  { term: '反証', plain: ['間違い', '誤り'], meaning: '仮説が間違っていると分かる条件や事実。先に決めておくと、思い込みを防げる。' },
  { term: '限界価値', plain: ['加えると増える', '加えたときに増える'], meaning: '施策を組み合わせに加えたときに増える価値。' },
  { term: '相関', plain: ['一緒に動'], meaning: '2 つの値が一緒に増えたり減ったりする度合い。0 は無関係、1 は完全に連動。' },
  { term: 'モンテカルロ', plain: ['何度も試す'], meaning: '前提の値を幅の中で何千回も変えて試し、結果の幅を求める計算。' },
  { term: '感度', pattern: /感度|トルネード/, plain: ['動かす', '入れ替わる'], meaning: '前提を動かしたとき、結果がどれだけ変わるか（トルネード図で示す）。' },
  { term: '三角分布', plain: ['3 つの値'], meaning: '少なめ・いちばんありそう・多めの 3 つの値で表した見積もりの幅。' },
  { term: 'エンティティ', plain: ['データの種類'], meaning: '顧客・注文・製品など、業務で扱うデータのまとまり。' },
  { term: 'スキーマ', plain: ['決まった形'], meaning: 'データの項目と形式の決まり。' },
  { term: 'ケイパビリティ', pattern: /ケイパビリティ|Capability/, plain: ['組織の能力'], meaning: '組織が「何ができるか」。業務の工程やシステムとは分けて考える。' },
  { term: 'リードタイム', plain: ['かかる日数', 'かかる時間'], meaning: '仕事の始まりから終わりまでにかかる時間。' },
  { term: 'ボトルネック', plain: ['詰まって', '詰まる'], meaning: '全体の流れを遅くしている、いちばん詰まっている所。' },
  { term: 'トレーサビリティ', plain: ['たどれる'], meaning: '要求から課題・KPI まで、つながりをたどれること。' },
  { term: 'ReqIF', plain: ['要求管理ツール'], meaning: '要求管理ツールの間で要求を受け渡すための標準形式。' },
  { term: 'EULA', plain: ['使用許諾契約'], meaning: 'ソフトウェアを使う条件を定めた契約。' },
  { term: 'ADKAR', plain: ['定着'], meaning: '変革が定着するまでの 5 段階（認知・欲求・知識・能力・定着）。' },
  { term: 'BPR', plain: ['作り直'], meaning: '業務の流れを、目的から根本的に作り直すこと。' },
  { term: 'SMAA', plain: ['1 位になる確率'], meaning: '評価の重みが決まっていなくても、各案が 1 位になる確率を求める比較の方法。' },
  // Terms executives use when they read the numbers and the organization (FR-405).
  { term: '粗利', plain: ['もうけ（粗利）', '直接の費用を引いた'], meaning: '売上から、仕入れや材料など直接かかった費用を引いたもうけ。' },
  { term: '営業利益', plain: ['本業のもうけ'], meaning: 'もうけ（粗利）から、人件費や家賃など会社を動かす費用を引いた、本業で稼いだ額。' },
  { term: '資金繰り', plain: ['お金のやりくり'], meaning: '支払いに困らないよう、入るお金と出るお金の時期を合わせること。' },
  { term: 'キャッシュフロー', plain: ['お金の出入り'], meaning: '一定の期間に実際に入ったお金と出たお金。利益が出ていても、お金が足りなくなることがある。' },
  { term: '自己資本比率', plain: ['借りていないお金の割合'], meaning: '会社のお金のうち、返さなくてよいお金（借りていないお金）が占める割合。高いほど倒れにくい。' },
  { term: '固定費', plain: ['売上に関係なく毎月かかる'], meaning: '家賃や人件費など、売上が増えても減っても毎月かかる費用。' },
  { term: '価格転嫁', plain: ['値段に上乗せ'], meaning: '材料費や人件費が上がった分を、販売する値段に上乗せすること。' },
  { term: '管理会計', plain: ['社内で判断に使う数字'], meaning: '税金や報告のためではなく、社内で判断するために、部門や商品ごとに数字を分けて見る方法。' },
  { term: '予実', pattern: /予実/, plain: ['計画と実績'], meaning: '計画（予算）と実績を比べ、ずれとその理由を見ること。' },
  { term: '権限委譲', pattern: /権限[委移]譲/, plain: ['決める権限を任せる', '任せる'], meaning: '上の人が持っていた決める権限を、現場の人に任せること。' },
  { term: '心理的安全性', plain: ['安心して意見を言える'], meaning: '失敗や反対意見を言っても責められないと、皆が思えている状態。' },
  { term: '属人化', plain: ['特定の人に頼る'], meaning: '仕事のやり方が特定の人にしか分からず、その人がいないと回らない状態。' },
  { term: 'ストック型', pattern: /ストック型/, plain: ['積み上がる'], meaning: '契約が続く限り、毎月の売上が積み上がっていく商売の形。' },
  { term: '経営者保証', pattern: /経営者保証|個人保証/, plain: ['社長個人が返済を約束'], meaning: '会社の借金を、社長個人も返すと約束すること。' },
  { term: '減価償却', plain: ['何年かに分けて'], meaning: '設備などを買った費用を、使う年数に分けて少しずつ費用にすること。' },
  { term: 'どんぶり勘定', plain: ['大まかな'], meaning: '細かく分けずに大まかに計算すること。どこでもうけ、どこで損しているかが見えなくなる。' },
  // Terms of a "why?" investigation (FR-414).
  { term: '5 Whys', pattern: /5 Whys|なぜなぜ分析/, plain: ['「なぜ？」を'], meaning: '「なぜ？」を 5 回ほど繰り返して、おおもとの原因までたどる方法（なぜなぜ分析）。' },
  { term: '一次情報', plain: ['元の'], meaning: '人の手で要約される前の、元のメール・資料・会議の記録や、本人の言葉。' },
  { term: '三角測量', pattern: /三角測量|トライアンギュレーション/, plain: ['別々の情報源'], meaning: '同じことが別々の情報源でも言えるかを確かめ、思い込みや一人の見方に頼るのを防ぐ方法。' },
];

/** Internal requirement and parameter ids (PARAM-170, FR-132, D-7…) mean nothing to the reader and never appear on screen. */
export const INTERNAL_ID = /\b(?:PARAM|FR|NFR|AC|D)-\d+\b/;

const find = (t: PlainTerm) => t.pattern ?? new RegExp(t.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

/** The glossary terms a text uses, in glossary order. */
export function termsUsedIn(text: string): PlainTerm[] {
  return PLAIN_TERMS_JA.filter((t) => find(t).test(text));
}

/** Terms used in `text` without any of their plain phrases (the rule above). */
export function unplainTerms(text: string): PlainTerm[] {
  return termsUsedIn(text).filter((t) => !t.plain.some((p) => text.includes(p)));
}

/** "## 用語の説明" for a Japanese Markdown deliverable: only the terms the document uses; empty for English or none. */
export function glossaryMarkdown(text: string, lang: 'ja' | 'en', level = 2): string {
  if (lang !== 'ja') return '';
  const used = termsUsedIn(text);
  if (used.length === 0) return '';
  return [`${'#'.repeat(level)} 用語の説明`, '', ...used.map((t) => `- **${t.term}**: ${t.meaning}`), ''].join('\n');
}

/** The same glossary as an HTML section; `esc` is the document's own escaper. */
export function glossaryHtml(text: string, lang: 'ja' | 'en', esc: (s: string) => string): string {
  if (lang !== 'ja') return '';
  const used = termsUsedIn(text);
  if (used.length === 0) return '';
  return `<section class="glossary"><h2>用語の説明</h2><dl>${used.map((t) => `<dt>${esc(t.term)}</dt><dd>${esc(t.meaning)}</dd>`).join('')}</dl></section>`;
}
