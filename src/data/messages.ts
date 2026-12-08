import { z } from 'zod';
import type { Problem } from './verify.ts';

/**
 * D-60: every sentence the pack check can report, in English and Japanese, in ONE table. The English text is the key
 * and the CLI prints it unchanged. `T(key, params)` is the only way verify.ts builds a message, so:
 *  - a sentence without a Japanese text cannot be written: the table's value is the Japanese text (compile error);
 *  - a wrong or missing {placeholder} in a call is a compile error (the params are typed from the key);
 *  - at run time nothing can fail: a missing value renders as an empty string and a Problem without Japanese text
 *    is shown in English.
 */
export const MESSAGES = {
  // causes
  'A collected source needs accessedDate and a web URL or M365 locator.': '収集した出典には accessedDate と、Web の URL または M365 の場所（locator）が必要です。',
  'A complete section needs data, sources and no missingFields.': '「complete」の区分には、データと出典があり、missingFields が空である必要があります。',
  'An alignment snapshot needs its company anchor snapshot.': '整合の記録には、その評価に使った会社分析の記録が必要です。',
  'An engagement has the same name as a deal, deliverable or initiative.': '取り組みの名前が、案件・成果物・施策のどれかと同じです。',
  'An engagement needs a period, customer or status as well as its name.': '取り組みには名前に加えて、期間・顧客・状態のいずれかが必要です。',
  'classified internal (FR-117).': '社外秘（internal）に分類されています（FR-117）。',
  'Demand length differs from regions length.': '需要の数が地域の数と一致しません。',
  'Duplicate collection section.': '収集報告の区分が重複しています。',
  'Duplicate plant.': '工場が重複しています。',
  'Engagement records are internal.': '取り組みの記録は社外秘です。',
  'Matrix dimensions differ from plants × regions.': '行列の大きさが「工場数 × 地域数」と一致しません。',
  'Numeric pack data has no sourceIds (legacy packs remain supported).': '数値データに sourceIds がありません（以前のパックも読み込めます）。',
  'Rules, user voices and evaluation data are internal.': '規程・利用者の声・評価データは社外秘です。',
  'Step numbers are given without a source and are not marked as estimates.': '工程の数値に出典がなく、推計（estimate）とも記されていません。',
  'The company analysis is in the future, older than 30 days, or has a later refresh event.': '会社分析の日付が未来か、30 日より古いか、その後に更新があります。',
  'The company analysis snapshot can contain internal sources, hypotheses and project records.': '会社分析の記録には、社内の出典・仮説・Project の記録が含まれることがあります。',
  'The project has no alignment assessment.': 'Project の整合評価がありません。',
  '"{id}" is not a supplier/site/customer/region.': '「{id}」は仕入先・拠点・顧客・地域のいずれでもありません。',
  '"{id}" is entities[{index}], which is disabled by its own error.': '「{id}」は entities[{index}] で、その項目自体のエラーにより無効になっています。',
  '"{id}" is not a solution.': '「{id}」は解決策ではありません。',
  '"{id}" is not an existing source.': '「{id}」は既存の出典ではありません。',
  '"{id}" is not an existing customer.': '「{id}」は既存の顧客ではありません。',
  '"{id}" is not an existing issue.': '「{id}」は既存の課題ではありません。',
  '"{id}" is not a plant site.': '「{id}」は工場の拠点ではありません。',
  '"{id}" does not exist in this pack.': '「{id}」はこのパックにありません。',
  '"{id}" is a {kind}, but {field} needs a {kinds}.': '「{id}」は {kind} ですが、{field} には {kinds} が必要です。',
  '"{id}" is a {kind}, not a source.': '「{id}」は {kind} で、出典ではありません。',
  '"{id}" is not a stage id.': '「{id}」は工程の id ではありません。',
  '"{id}" is not a party id.': '「{id}」は関係者の id ではありません。',
  '"{id}" is not a phase id.': '「{id}」はフェーズの id ではありません。',
  '"{id}" is not an entity id.': '「{id}」はエンティティの id ではありません。',
  '"{id}" is not a kpi entity.': '「{id}」は KPI のエンティティではありません。',
  '"{id}" is not an existing {kind}.': '「{id}」は既存の {kind} ではありません。',
  '"{id}" is not a capability id.': '「{id}」はケイパビリティの id ではありません。',
  '"{id}" appears twice.': '「{id}」が 2 回以上出ています。',
  'Capabilities, process attributes, risks and decisions are internal.': 'ケイパビリティ・業務の属性・リスク・意思決定は社外秘です。',
  'The item has no source.': 'この項目には出典がありません。',
  '{count} values were inferred at import as drafts ({low} with low confidence): {kinds}.': '取り込み時に {count} 件の値をドラフトとして推論しました（確からしさが低いもの {low} 件）: {kinds}。',
  'Alignment needs review: {items}.': '整合の評価を見直す必要があります: {items}。',
  'Collection section "{key}" is missing.': '収集報告に区分「{key}」がありません。',
  'Engagement id "{id}" is not unique.': '取り組みの id「{id}」が重複しています。',
  'External link id "{id}" is not unique.': '外部連携の id「{id}」が重複しています。',
  'External links name the business partners and external APIs or data of the project, so they are internal.': '外部連携は Project の業務上の連携先と外部の API・データを示すため、社外秘です。',
  '"{id}" is not a party of extensions.workflow.': '「{id}」は extensions.workflow の関係者ではありません。',
  '"{id}" is not a partner of extensions.externalLinks.': '「{id}」は extensions.externalLinks の連携先ではありません。',
  'Evidence id "{id}" is not unique.': '根拠の id「{id}」が重複しています。',
  'id "{id}" is already used by entities[{index}] (FR-114: ids must be unique).': 'id「{id}」は entities[{index}] ですでに使われています（FR-114: id は一意である必要があります）。',
  'Issue "{id}" has more than one delay-cost item.': '課題「{id}」に遅延コストの項目が複数あります。',
  'numeric values ({fields}) have no source (FR-115).': '数値（{fields}）に出典がありません（FR-115）。',
  'primary {primary} has {ratio}:1 against {bg} (needs {need}:1, PARAM-018).': 'ブランド色 {primary} は {bg} に対してコントラスト比 {ratio}:1 です（{need}:1 以上が必要。PARAM-018）。',
  'primary {primary} has {ratio}:1 against {bg} (needs {need}:1, PARAM-018); foreground {fg} also fails.': 'ブランド色 {primary} は {bg} に対してコントラスト比 {ratio}:1 です（{need}:1 以上が必要。PARAM-018）。文字色 {fg} も不足しています。',
  'region "{id}" is not in regions.': '地域「{id}」が regions にありません。',
  'Region id "{id}" is not unique across regions and entities.': '地域の id「{id}」が、地域・エンティティの中で重複しています。',
  'source "{id}" does not exist.': '出典「{id}」がありません。',
  'The decision report keeps the original analysis text ({claims} labelled claims, {hypotheses} hypotheses or items to confirm).': '業務分析レポートは原文をそのまま保持しています（ラベル付きの記述 {claims} 件、仮説・要確認 {hypotheses} 件）。',
  'The supplied excerpt does not contain: {items}.': '示された抜粋に次が含まれていません: {items}。',
  'Workflow stage id "{id}" is not unique.': '業務プロセスの工程 id「{id}」が重複しています。',
  'partMissing: {detail}': 'PART が足りません: {detail}',
  'conflict: {detail}': 'PART の番号や形を読めません: {detail}',
  // actions
  'Cite the source the item comes from, or remove the item.': '項目の根拠となる出典を示すか、項目を削除してください。',
  'Keep one item per id.': 'id ごとに項目を 1 つにしてください。',
  'Use an existing capability id or remove parentId.': '既存のケイパビリティの id を使うか、parentId を削除してください。',
  'Use an existing id or remove it.': '既存の id を使うか、削除してください。',
  'Use an extensions.workflow stage id or remove it.': 'extensions.workflow の工程の id を使うか、削除してください。',
  'Add the id of the source entity the numbers come from (research cache, report, or "sample").': '数値の根拠となる出典（調査キャッシュ・報告書・"sample"）の id を追加してください。',
  'Add the region to regions or use an existing region id.': '地域を regions に追加するか、既存の地域の id を使ってください。',
  'Add the source entity or remove the id.': '出典のエンティティを追加するか、その id を外してください。',
  'Ask the customer sponsor how the project supports an objective or obligation; generation is not blocked.': 'Project がどの目標・義務に役立つかを、顧客のスポンサーに確認してください。生成は止まりません。',
  'Check the source and keep the same work in only one representation.': '出典を確かめ、同じ取り組みは一つの形でだけ記録してください。',
  'Cite the source of the numbers, or set basis to "estimate".': '数値の出典を示すか、basis を "estimate" にしてください。',
  'Collect the source ids for these numeric facts; do not invent them.': 'この数値の出典 id を集めてください。作らないでください。',
  'Compare the value, metric, period, unit and scope against the original source; an excerpt match alone is not proof.': '値・指標・期間・単位・範囲を原典と照らしてください。抜粋が一致するだけでは裏付けになりません。',
  'Confirm each draft against the source material and correct it; until then it is a draft, not a fact.': '各ドラフトを資料と照らして確かめ、直してください。それまでは事実ではなくドラフトです。',
  'Do not share this raw pack without reviewing the snapshot and obtaining the data owner’s permission.': '記録を確かめ、データの持ち主の許可を得るまで、このパックをそのまま共有しないでください。',
  'Fix the brand profile, or remove it to use the default theme (FR-122). The app uses the default theme meanwhile.': 'ブランド設定を直すか、外して既定のテーマを使ってください（FR-122）。それまでアプリは既定のテーマを使います。',
  'Fix the listed fields. Until then the app disables only this item (FR-102); `bas build` self-correction can fill missing languages, ids and labels.': '示した項目を直してください。それまではこの項目だけが無効になります（FR-102）。`bas build` の自己修正で、足りない言語・id・ラベルを補えます。',
  'Fix this extension using its documented structure; the screen would otherwise ignore invalid data.': '決められた構造に沿ってこの拡張を直してください。直さないと、画面はこのデータを使いません。',
  'Fix this top-level field (see docs/pack.schema.json). The app cannot load this pack and starts with the built-in sample.': 'この最上位の項目を直してください（docs/pack.schema.json を参照）。このままではパックを読み込めず、組み込みのサンプルで起動します。',
  'Give each region a unique id and update references.': '地域ごとに一意の id を付け、参照も直してください。',
  'Give this item a unique id and update the references that mean it.': 'この項目に一意の id を付け、この項目を指す参照も直してください。',
  'Hidden for an external audience and excluded from AI prompts (D-2). Change to shareable only if the customer may see it.': '社外向けの表示では隠し、AI への送信からも外します（D-2）。顧客に見せてよい場合だけ shareable にしてください。',
  'Hidden for an external audience. Review sources before sharing the pack.': '社外向けの表示では隠します。パックを共有する前に出典を確かめてください。',
  'Include the company anchor used for the assessment.': '評価に使った会社分析の記録を含めてください。',
  'Keep one item per issue.': '課題ごとに項目を 1 つにしてください。',
  'Keep the actual source URL/location and access date. Do not invent a publication date.': '実際の出典の URL・場所と確認日を残してください。発行日を作らないでください。',
  'List each plant once.': '工場はそれぞれ 1 回だけ書いてください。',
  'Report each section exactly once.': '区分はそれぞれ 1 回だけ報告してください。',
  'Report every section, including unavailable and notApplicable sections.': 'unavailable・notApplicable の区分も含め、すべての区分を報告してください。',
  'Review the company analysis before relying on it.': '会社分析を使う前に見直してください。',
  'Review the evidence and company version with the customer; this warning does not block the pack.': '根拠と会社分析の版を顧客と確かめてください。この警告で取り込みは止まりません。',
  'Review the report before sharing this pack; confirm hypotheses with the customer before treating them as facts.': 'パックを共有する前にレポートを確かめてください。仮説は顧客に確かめてから事実として扱ってください。',
  'sourceIds may only point to entities of kind "source".': 'sourceIds には、種類が「source」のエンティティだけを指定できます。',
  'Supply one row per plant and one column per region in the same order.': '工場ごとに 1 行、地域ごとに 1 列を、同じ順番で書いてください。',
  'Use a unique engagement id.': '一意の取り組み id を使ってください。',
  'Use a unique external link id.': '一意の外部連携 id を使ってください。',
  'Use an existing partner id, or omit partnerId.': '既存の連携先 id を使うか、partnerId を省いてください。',
  'Use a unique evidence id.': '一意の根拠 id を使ってください。',
  'Use an existing customer id, or omit customerId and keep the customer text from the material.': '既存の顧客 id を使うか、customerId を省いて資料の顧客名を残してください。',
  'Use an existing issue id, or remove only this item.': '既存の課題 id を使うか、この項目だけを外してください。',
  'Use an existing solution id or remove it.': '既存の解決策 id を使うか、外してください。',
  'Use an existing source entity id.': '既存の出典エンティティの id を使ってください。',
  'Use an existing supplier/site/customer/region id or remove the flow.': '既存の仕入先・拠点・顧客・地域の id を使うか、この物の流れを外してください。',
  'Use context stated in the material, or remove only this item. Do not invent values.': '資料に書かれた情報を使うか、この項目だけを外してください。値を作らないでください。',
  'Use exactly one demand per region, in regions order.': '地域ごとに需要を 1 つずつ、regions の順に書いてください。',
  'Use partial/unavailable and list missing fields instead of claiming completeness.': '完了と書かず、partial・unavailable にして不足項目を挙げてください。',
  'Use the id of an existing plant site.': '既存の工場拠点の id を使ってください。',
  'Fix entities[{index}] first; this reference then resolves.': '先に entities[{index}] を直してください。そうすればこの参照も解決します。',
  'Point {field} to a {kinds} id.': '{field} には {kinds} の id を指定してください。',
  'Point {field} to an existing {kinds} id, or remove the reference.': '{field} には既存の {kinds} の id を指定するか、参照を外してください。',
  'Set extensions.brand.foreground to a darker brand colour such as {color} (the app applies this correction automatically, FR-060).': 'extensions.brand.foreground に、{color} のような濃いブランド色を設定してください（アプリはこの補正を自動で行います。FR-060）。',
  'Point next at an existing stage id, or name the team in handoffTo.': 'next には既存の工程 id を指定するか、handoffTo にチーム名を書いてください。',
  'Add the party to extensions.workflow.parties or name the lane in team.': '関係者を extensions.workflow.parties に追加するか、team にレーン名を書いてください。',
  'Add the phase to extensions.workflow.phases or remove phaseId.': 'フェーズを extensions.workflow.phases に追加するか、phaseId を外してください。',
  'Point into at the stage that absorbs this one.': 'into には、この工程を取り込む工程を指定してください。',
  'Use an existing party id or omit partyId.': '既存の関係者 id を使うか、partyId を省いてください。',
  'Use an existing customer/supplier/person/site id or omit entityId.': '既存の顧客・仕入先・人・拠点の id を使うか、entityId を省いてください。',
  'Point the loop at existing stage ids.': 'ループには既存の工程 id を指定してください。',
  'Use an existing kpi id.': '既存の KPI の id を使ってください。',
  'Use existing stage ids.': '既存の工程 id を使ってください。',
  'Give each workflow stage a unique id and update the references.': '業務プロセスの工程ごとに一意の id を付け、参照も更新してください。',
  'Provide every PART with readable numbering. Do not import an incomplete answer.': 'すべての PART を、読める番号付きで出してください。欠けた回答は取り込まないでください。',
  'Correct the malformed JSON block; valid blocks alone may omit required data.': '壊れた JSON ブロックを直してください。正しいブロックだけでは、必要なデータが欠けることがあります。',
} as const satisfies Record<string, string>;

export type MessageKey = keyof typeof MESSAGES;
type Names<S extends string> = S extends `${string}{${infer N}}${infer R}` ? N | Names<R> : never;
type Args<K extends string> = [Names<K>] extends [never] ? [] : [Record<Names<K>, string | number>];

/** A sentence in both languages; `ja` is absent only for text that comes from a schema the Japanese locale cannot express. */
export interface Msg { en: string; ja?: string }

const fill = (template: string, params: Record<string, string | number> | undefined) =>
  template.replace(/\{([a-z]+)\}/gi, (_, name: string) => String(params?.[name] ?? ''));

/** The one way to write a message of the pack check (see MESSAGES). */
export function T<K extends MessageKey>(key: K, ...args: Args<K>): Msg {
  const params = args[0] as Record<string, string | number> | undefined;
  // The compiler guarantees the key exists; if a JS caller bypasses it, the English sentence is shown instead of failing.
  const ja = (MESSAGES as Record<string, string>)[key];
  return { en: fill(key, params), ja: fill(ja ?? key, params) };
}

/** Messages of the schemas' own refinements (zod's Japanese locale only says "無効な入力" for these); best effort. */
const CUSTOM_MESSAGES: readonly (readonly [string, string])[] = [
  ['low ≤ mode ≤ high', '最小 ≤ 最頻 ≤ 最大 である必要があります'],
  ['valuePerMonthJpy, durationMonths or impactMonths is required', 'valuePerMonthJpy・durationMonths・impactMonths のいずれかが必要です'],
  ['A public source needs an HTTP(S) URL', '公開の出典には HTTP(S) の URL が必要です'],
  ['A numeric segment needs a source', '数値のある区分には出典が必要です'],
  ['A disclosed issue needs a source', '開示された課題には出典が必要です'],
  ['Versions must be consecutive', '版の番号は連番である必要があります'],
  ['Duplicate case ID', 'ケース ID が重複しています'],
  ['A negative control must be independently labelled unaligned', '陰性対照は、独立に unaligned と判定されている必要があります'],
  ['expected a hex colour such as #0F6CBD', '#0F6CBD のような 16 進の色を指定してください'],
  ['logo must be a relative path inside the pack (for example brand/logo.svg)', 'ロゴはパック内の相対パスで指定してください（例: brand/logo.svg）'],
];
const CUSTOM_PATTERNS: readonly (readonly [RegExp, (m: RegExpExecArray) => string])[] = [
  [/^Duplicate id: (.*)$/, (m) => `id が重複しています: ${m[1]}`],
  [/^Unknown source: (.*)$/, (m) => `不明な出典: ${m[1]}`],
  [/^Unknown objective: (.*)$/, (m) => `不明な目標: ${m[1]}`],
];

const jaLocale = z.locales.ja();

/** One schema issue in Japanese: zod's Japanese locale, or the text of a schema's own refinement; English when neither applies. */
export function zodMessageJa(issue: z.core.$ZodIssue): string {
  if (issue.code === 'custom') {
    const exact = CUSTOM_MESSAGES.find(([en]) => en === issue.message)?.[1];
    if (exact) return exact;
    for (const [re, ja] of CUSTOM_PATTERNS) { const m = re.exec(issue.message); if (m) return ja(m); }
    return issue.message;
  }
  try {
    const m = jaLocale.localeError(issue as never);
    return typeof m === 'string' ? m : m?.message ?? issue.message;
  } catch {
    return issue.message;
  }
}

/** The Japanese cause for a value a schema rejects, in the "path: message" form verify.ts uses ("；" between issues). */
export function zodCauseJa(schema: z.ZodType, value: unknown, prefix: (string | number)[] = []): string | undefined {
  // reportInput lets the locale name the type that was received ("数値が入力されました"), as the English message does.
  const r = schema.safeParse(value, { reportInput: true } as never);
  if (r.success) return undefined;
  return r.error.issues.map((i) => `${[...prefix, ...i.path].map(String).join('.') || '(root)'}: ${zodMessageJa(i)}`).join('；');
}

/** What the import screen shows for a problem: the Japanese text for a Japanese user (English when it has none). */
export function problemText(p: Problem, lang: 'ja' | 'en'): { cause: string; action: string } {
  if (lang === 'en') return { cause: p.cause, action: p.action };
  return { cause: p.causeJa ?? p.cause, action: p.actionJa ?? p.action };
}
