import { appendAiPromptSuffix } from '../../ai/promptSuffix.ts';
import { glossaryMarkdown } from '../../i18n/plainTerms.ts';
import { decisionSections } from './decisionReport.ts';
import {
  DOC_DEFS, EVIDENCE, EVIDENCE_LABEL, EVIDENCE_NOTE, LAYER_LABEL, QUALITY_GROUP_LABEL, QUALITY_GROUPS, SELECTION_LABEL, TO_FILL_MARK, TRACE_LABEL,
  type AnalysisPackage, type Bi, type Block, type Cell, type Evidence,
} from './analysisPackageModel.ts';

/** Words the renderers share (the package is written in one language; nothing here depends on the UI language). */
export const WORDS = {
  company: { ja: '企業', en: 'Company' },
  project: { ja: 'Project', en: 'Project' },
  generated: { ja: '作成日時', en: 'Generated' },
  asOf: { ja: '基準日', en: 'As of' },
  audience: { ja: '対象読者', en: 'Audience' },
  internal: { ja: '社内向け（社外秘を含む）', en: 'Internal (contains confidential items)' },
  external: { ja: '社外向け（共有可能な情報のみ）', en: 'External (shareable information only)' },
  docs: { ja: '文書', en: 'Documents' },
  open: { ja: '未記入', en: 'Open items' },
  quality: { ja: '品質基準', en: 'Quality criteria' },
  contents: { ja: '目次', en: 'Contents' },
  legend: { ja: '事実・推定・仮説の見分け方', en: 'How to distinguish facts, estimates and hypotheses' },
  question: { ja: '答える問い', en: 'Question answered' },
  raw: { ja: '集める生素材', en: 'Raw material to collect' },
  where: { ja: '入力場所', en: 'Where to enter' },
  appendixTrace: { ja: '付録 A 追跡マトリクス（経営目標 → KPI → 課題 → 業務 → 施策 → リスク）', en: 'Appendix A Traceability matrix (objective → KPI → issue → process → initiative → risk)' },
  appendixQuality: { ja: '付録 B ドキュメントの品質基準の判定', en: 'Appendix B Quality criteria' },
  appendixSelection: { ja: '付録 C 成果物を選ぶための判断表', en: 'Appendix C Deliverable selection table' },
  appendixGaps: { ja: '付録 D 未記入項目と集める生素材', en: 'Appendix D Open items and the raw material to collect' },
  appendixIds: { ja: '付録 E 追跡 ID の対応表', en: 'Appendix E Trace id register' },
  aiNote: { ja: 'AI を使う施策があるため、AI の 3 文書（機会と代替手段・リスクと監督・PoC と効果実現）を含みます。', en: 'Initiatives use AI, so the three AI documents (opportunity and alternatives, risk and oversight, PoC and benefits) are included.' },
  noAiNote: { ja: 'AI を使う施策がないため、AI の 3 文書は含みません。', en: 'No initiative uses AI, so the three AI documents are not included.' },
  breaks: { ja: '途切れのある施策', en: 'Initiatives with breaks' },
  firstDoc: { ja: '最初に作る成果物', en: 'First deliverable' },
  nextDoc: { ja: '次に必要な成果物', en: 'Next deliverable' },
  status: { ja: '状態', en: 'Status' },
  inPackage: { ja: '本パッケージの文書', en: 'Documents in this package' },
  note: { ja: '備考', en: 'Note' },
  group: { ja: '観点', en: 'Group' },
  criterion: { ja: '基準', en: 'Criterion' },
  result: { ja: '判定', en: 'Result' },
  detail: { ja: '根拠', en: 'Detail' },
  kind: { ja: '種類', en: 'Kind' },
  name: { ja: '名前', en: 'Name' },
  doc: { ja: '文書', en: 'Document' },
  item: { ja: '項目', en: 'Item' },
  footer: { ja: 'Business Analytics Studio が Project のデータから決定的に作成しました。【要記入】は創作せず、集める生素材と入力場所を示しています。', en: 'Generated deterministically by Business Analytics Studio from the project data. Open items are never invented; each names its raw material and where to enter it.' },
} as const satisfies Record<string, Bi>;

export const label = (lang: 'ja' | 'en', e: Evidence) => (lang === 'ja' ? `【${EVIDENCE_LABEL[e].ja}】` : `[${EVIDENCE_LABEL[e].en}]`);
const mdEscape = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');

function mdCell(pkg: AnalysisPackage, c: Cell): string {
  if (typeof c === 'string') return mdEscape(c || '—');
  if (c.gap) return `${pkg.lang === 'ja' ? TO_FILL_MARK.ja : TO_FILL_MARK.en}${c.text && c.text !== TO_FILL_MARK.ja && c.text !== TO_FILL_MARK.en ? ` ${mdEscape(c.text)}` : ''}`;
  return `${mdEscape(c.text || (c.evidence ? '' : '—'))}${c.evidence ? ` ${label(pkg.lang, c.evidence)}` : ''}`.trim();
}

const mdTable = (pkg: AnalysisPackage, head: string[], rows: Cell[][]) => [
  `| ${head.map(mdEscape).join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map((c) => mdCell(pkg, c)).join(' | ')} |`),
];

function mdBlock(pkg: AnalysisPackage, b: Block): string[] {
  const L = (x: Bi) => x[pkg.lang];
  const tag = (e?: Evidence) => (e ? `${label(pkg.lang, e)}` : '');
  switch (b.kind) {
    case 'para': return [`${tag(b.evidence)}${b.text}`, ''];
    case 'list': return [...b.items.map((i) => `- ${tag(i.evidence)}${i.text.replace(/\r?\n/g, ' ')}`), ''];
    case 'table': return b.rows.length ? [...mdTable(pkg, b.head, b.rows), ...(b.caption ? ['', `_${b.caption}_`] : []), ''] : [];
    case 'stats': return [...mdTable(pkg, [L(WORDS.item), L({ ja: '値', en: 'Value' })], b.items.map((s) => [s.label, { text: s.value, evidence: s.evidence }])), ''];
    case 'bars': {
      const max = Math.max(...b.items.map((i) => i.value), 0);
      return [`**${b.title}**`, '', ...mdTable(pkg, [L(WORDS.item), `${L({ ja: '値', en: 'Value' })}${b.unit ? ` (${b.unit})` : ''}`, ''], b.items.map((i) => [i.label, String(Math.round(i.value * 10) / 10), '█'.repeat(max > 0 ? Math.max(1, Math.round((i.value / max) * 20)) : 0)])), ''];
    }
    case 'line': return [`**${b.title}**`, '', ...mdTable(pkg, [L(WORDS.item), L({ ja: '値', en: 'Value' })], b.points.map((p) => [`${p.mark ? '★ ' : ''}${p.label}`, p.value === null ? '—' : String(p.value)])), ''];
    case 'gap': return [`- **${L(TO_FILL_MARK)}** ${b.gap.what} — ${L(WORDS.raw)}: ${b.gap.raw} ／ ${L(WORDS.where)}: ${b.gap.where}`, ''];
  }
}

/** FR-401: the whole package as Markdown (tables, evidence labels, open items). */
export function packageMarkdown(pkg: AnalysisPackage): string {
  const L = (x: Bi) => x[pkg.lang];
  const ok = pkg.quality.filter((q) => q.ok).length;
  const [summary, ...docs] = pkg.docs;
  const { l, value, recommendation, reasons, owner } = decisionSections(pkg.decision);
  const doc = (d: AnalysisPackage['docs'][number]) => [
    `## ${d.no}. ${d.title}`, '', `> ${L(WORDS.question)}: ${d.question}（${L(LAYER_LABEL[d.layer])}）`, '',
    ...d.sections.flatMap((s, i) => [`### ${d.no}.${i + 1} ${s.title}`, '', ...s.blocks.flatMap((b) => mdBlock(pkg, b))]),
  ];
  const out: string[] = [
    `# ${pkg.title}`, '',
    `**${pkg.company}** — ${pkg.project}`, '',
    `> ${L(WORDS.asOf)}: ${pkg.asOf} · ${L(WORDS[pkg.audience])}`, '',
    `## ${l('question')}`, '', value('question'),
    `- ${l('decider')}: ${value('decider')}`, `- ${l('due')}: ${value('due')}`, `- ${l('delay')}: ${value('delay')}`, '',
    `## ${l('recommendation')}`, '', recommendation, ...reasons, `- ${l('adoption')}: ${pkg.decision.adopted?.name ?? l('pending')}`, '',
    `## ${l('compare')}`, '', `${l('comparePeriod')}: ${value('comparePeriod')}`,
    ...mdTable(pkg, [l('option'), l('financial'), l('customers'), l('resources')], pkg.decision.options.map((o) =>
      [o.name, o.financial || l('unknown'), o.customers || l('unknown'), o.resources || l('unknown')])), '',
    `## ${l('review')}`, '', value('switchWhen'), ...owner.map(([key, val]) => `- ${key}: ${val}`), '',
    `## ${l('evidence')}`, '', `- ${l('difference')}: ${value('difference')}`, `- ${l('outlook')}: ${value('outlook')} (${l('hypothesis')})`,
    `- ${l('observations')}: ${value('observations')}`, ...(pkg.decision.checkSource ? [`- ${l('source')}: ${pkg.decision.checkSource.name} ${pkg.decision.checkSource.locator ?? ''}`] : []),
    ...pkg.decision.kpis.map((k) => `- ${k.name}: ${k.current} → ${k.target} (${l('asOfGap')}: ${k.gap})`), '',
    ...(pkg.prd ? [`- [${l('prd')}](${pkg.prd.name})`, ''] : []),
    ...(summary ? doc(summary) : []),
    ...mdTable(pkg, [L(WORDS.item), L({ ja: '内容', en: 'Value' })], [
      [L(WORDS.generated), pkg.generatedAt.slice(0, 16).replace('T', ' ')], [L(WORDS.asOf), pkg.asOf], [L(WORDS.audience), L(WORDS[pkg.audience])],
      [L(WORDS.docs), String(pkg.docs.length)], [L(WORDS.open), String(pkg.gaps.length)], [L(WORDS.quality), `${ok}/${pkg.quality.length}`],
    ]), '',
    `> ${L(pkg.aiIncluded ? WORDS.aiNote : WORDS.noAiNote)}`, '',
    `## ${L(WORDS.legend)}`, '',
    ...EVIDENCE.map((e) => `- ${label(pkg.lang, e)} ${L(EVIDENCE_NOTE[e])}`), `- **${L(TO_FILL_MARK)}** ${L({ ja: 'データで言えない項目。集める生素材と入力場所を示す', en: 'What the data cannot say; names the raw material and where to enter it' })}`, '',
    `## ${L(WORDS.contents)}`, '',
    ...pkg.docs.map((d) => `${d.no}. ${d.title}（${L(LAYER_LABEL[d.layer])}・${L(WORDS.open)} ${d.gaps.length}）`),
    `- ${L(WORDS.appendixTrace)}`, `- ${L(WORDS.appendixQuality)}`, `- ${L(WORDS.appendixSelection)}`, `- ${L(WORDS.appendixGaps)}`, `- ${L(WORDS.appendixIds)}`, '',
  ];
  for (const d of docs) out.push(...doc(d));
  out.push(`## ${L(WORDS.appendixTrace)}`, '', `${L(WORDS.breaks)}: ${pkg.trace.breaks}/${pkg.trace.rows.length}`, '', ...mdTable(pkg, pkg.trace.head, pkg.trace.rows), '');
  out.push(`## ${L(WORDS.appendixQuality)}`, '', ...mdTable(pkg, [L(WORDS.group), L(WORDS.criterion), L(WORDS.result), L(WORDS.detail)], QUALITY_GROUPS.flatMap((g) => pkg.quality.filter((q) => q.group === g).map((q) => [L(QUALITY_GROUP_LABEL[g]), q.title, q.ok ? '✓' : '✕', q.detail]))), '');
  out.push(`## ${L(WORDS.appendixSelection)}`, '', ...mdTable(pkg, [L({ ja: 'クライアントの問い', en: 'Client question' }), L(WORDS.firstDoc), L(WORDS.nextDoc), L(WORDS.status), L(WORDS.inPackage), L(WORDS.note)], pkg.selection.map((r) => [r.question, r.first, r.next, L(SELECTION_LABEL[r.status]), r.docIds.map((id) => pkg.docs.find((d) => d.id === id)?.no).filter(Boolean).join(', ') || '—', r.note])), '');
  out.push(`## ${L(WORDS.appendixGaps)}`, '', ...mdTable(pkg, ['#', L(WORDS.doc), L(WORDS.item), L(WORDS.raw), L(WORDS.where)], pkg.gaps.map((g, i) => [String(i + 1), `${pkg.docs.find((d) => d.id === g.docId)?.no}. ${L(DOC_DEFS[g.docId].title)}`, g.what, g.raw, g.where])), '');
  out.push(`## ${L(WORDS.appendixIds)}`, '', ...mdTable(pkg, ['ID', L(WORDS.kind), L(WORDS.name)], pkg.trace.entries.map((e) => [e.traceId, L(TRACE_LABEL[e.kind]), e.name])), '');
  out.push('---', '', `_${L(WORDS.footer)}_`, '');
  const body = out.join('\n');
  const glossary = glossaryMarkdown(body, pkg.lang);
  return glossary ? `${body}\n${glossary}` : body;
}

/**
 * FR-401: the Microsoft 365 Copilot prompt that fills the open items from the raw material, keeping the ids and the
 * evidence labels, inventing nothing (attach the Markdown package to it).
 */
export function completionPrompt(pkg: AnalysisPackage): string {
  const ja = pkg.lang === 'ja';
  const rows = pkg.gaps.map((g, i) => `| ${i + 1} | ${pkg.docs.find((d) => d.id === g.docId)?.no}. ${DOC_DEFS[g.docId].title[pkg.lang]} | ${g.what.replace(/\|/g, '/')} | ${g.raw.replace(/\|/g, '/')} | ${g.where.replace(/\|/g, '/')} |`);
  const body = ja ? [
    '# 業務分析ドキュメント（意思決定パッケージ）の未記入項目を埋める',
    'あなたは戦略・業務改革・DX・AI Transformation に精通したシニアコンサルタントです。添付の「業務分析ドキュメント」（Markdown）の【要記入】の項目を、Microsoft 365 の社内資料（会議録・メール・Teams・SharePoint/OneDrive のファイル）と添付資料だけを根拠に埋めてください。',
    '# 対象', `- 企業: ${pkg.company}`, `- Project: ${pkg.project}`, `- 基準日: ${pkg.asOf}`,
    '# 進め方',
    '1. 下の「未記入項目」の行ごとに、「集める生素材」に挙げた種類の資料を探して開く（イベントログ・取引明細・規程・会議録・組織図・監査指摘・予算など、要約ではなく一次資料を優先する）。',
    '2. 資料に書かれている内容だけを書く。数値・日付・役割・出典を作らない。見つからない項目は「未取得」とし、誰（役割）に何を聞けば分かるかを書く。',
    '3. 全項目に区分を付ける: 【事実】引用箇所で確かめた内容／【推定】概算／【仮説】検証前／【要確認】未確認。資料名だけでは事実とせず、該当箇所・日付・集計期間を添える。',
    '4. パッケージの ID（ISS-001・PRC-003 など）をそのまま使い、新しい ID を作らない。新しい対象が必要なら「新規」と書く。',
    '5. 個人名は書かず、役割（例: 営業部長）で書く。社外秘の情報は「社外秘」と明記する。',
    '6. 最後に品質基準（事実性・意思決定可能性・再現性・検証可能性）で自己点検し、まだ満たさない基準と、その理由を挙げる。',
    '# 出力',
    '1. 表: | # | 文書 | 項目 | 記入内容 | 根拠区分 | 出典 | 入力場所 |',
    '2. 未取得の一覧: | # | 質問する相手（役割） | 質問文 | 必要な資料 |',
    '3. 自己点検の結果',
    '# 未記入項目', '| # | 文書 | 項目 | 集める生素材 | 入力場所 |', '|---|---|---|---|---|', ...rows,
  ] : [
    '# Fill the open items of the business analysis documents (decision package)',
    'You are a senior consultant in strategy, business transformation, DX and AI transformation. Fill the [TO FILL] items of the attached "Business analysis documents" (Markdown) using only the Microsoft 365 internal material (meeting notes, mail, Teams, SharePoint/OneDrive files) and the attachments.',
    '# Scope', `- Company: ${pkg.company}`, `- Project: ${pkg.project}`, `- As of: ${pkg.asOf}`,
    '# How to work',
    '1. For each row of "Open items", find and open the kind of material named in "Raw material to collect" (prefer primary material such as event logs, transaction records, rules, meeting notes, organisation charts, audit findings and budgets over summaries).',
    '2. Write only what the material states. Never invent numbers, dates, roles or sources. Mark an item you cannot find as "not found" and say which role to ask what.',
    '3. Label every statement: [Fact] checked against the cited passage / [Estimate] approximation / [Hypothesis] untested / [To confirm] unverified. A source title alone is not proof; give the passage, date and measurement period.',
    '4. Keep the package ids (ISS-001, PRC-003 …); never make new ids. Write "new" when a new object is needed.',
    '5. Use roles, never personal names. Mark confidential information as "confidential".',
    '6. Finally check the result against the quality criteria (factuality, decidability, reproducibility, verifiability) and list the criteria still not met and why.',
    '# Output',
    '1. Table: | # | Document | Item | Content | Evidence label | Source | Where to enter |',
    '2. Not found: | # | Role to ask | Question | Material needed |',
    '3. The self-check',
    '# Open items', '| # | Document | Item | Raw material to collect | Where to enter |', '|---|---|---|---|---|', ...rows,
  ];
  return appendAiPromptSuffix(body.join('\n'));
}

/** File names of the package (Markdown, rich HTML, Copilot prompt), safe for every file system. */
export function packageFileNames(pkg: AnalysisPackage): { md: string; html: string; prompt: string; base: string } {
  const base = `${pkg.company}-${pkg.project}-${pkg.lang === 'ja' ? '業務分析ドキュメント' : 'business-analysis'}-${pkg.asOf}`.replace(/[\\/:*?"<>|\r\n]+/g, '_').trim().slice(0, 120) || 'business-analysis';
  return { base, md: `${base}.md`, html: `${base}.html`, prompt: `${base}-copilot-prompt.txt` };
}
