import {
  DOC_DEFS, EVIDENCE, EVIDENCE_LABEL, EVIDENCE_NOTE, LAYER_LABEL, QUALITY_GROUP_LABEL, QUALITY_GROUPS, SELECTION_LABEL, TO_FILL_MARK, TRACE_LABEL,
  type AnalysisPackage, type Bi, type Block, type Cell, type Evidence,
} from './analysisPackageModel.ts';
import { completionPrompt, packageFileNames, packageMarkdown, WORDS } from './analysisPackageRender.ts';
import type { ZipEntry } from './zipFiles.ts';
import { glossaryHtml } from '../../i18n/plainTerms.ts';
import { splitTermNotes } from '../../ui/termNotes.ts';
import { DECISION } from './decisionReview.ts';
import { DECISION_HTML_CSS, decisionHtml } from './decisionReport.ts';
import reportScript from './reportInteractions.js?raw';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const multiline = (s: string) => esc(s).replace(/\r?\n/g, '<br>');
const prose = (pkg: AnalysisPackage, s: string) => pkg.lang === 'ja'
  ? splitTermNotes(s).map((part) => 'note' in part ? `<small class="term-note">${esc(part.note)}</small>` : multiline(part.text)).join('')
  : multiline(s);

/** Colours checked for 4.5:1 text contrast on their background (WCAG 2.2 1.4.3). */
const CSS = `
:root{--fg:#1b1a19;--muted:#5c5b5a;--line:#e1dfdd;--bg:#faf9f8;--card:#fff;--brand:#0f6cbd;--brand-bg:#ebf3fc}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;font:15px/1.65 "Segoe UI","Yu Gothic UI","Meiryo",system-ui,sans-serif;color:var(--fg);background:var(--bg)}
.cover{background:var(--card);border-bottom:1px solid var(--line);padding:24px 32px}
.cover h1{margin:0 0 6px;font-size:30px;line-height:1.3}.cover .sub{font-size:17px;opacity:.95;margin:0 0 20px}
.chips{display:flex;flex-wrap:wrap;gap:10px;margin:0;padding:0;list-style:none}
.chips li{background:var(--bg);border:1px solid var(--line);border-radius:999px;padding:4px 14px;font-size:13px}
.layout{display:grid;grid-template-columns:280px minmax(0,1fr);gap:28px;max-width:1500px;margin:0 auto;padding:28px 32px}
nav.toc{position:sticky;top:16px;align-self:start;max-height:calc(100vh - 32px);overflow:auto;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px}
nav.toc h2{font-size:14px;margin:0 0 8px;color:var(--muted)}nav.toc ol{margin:0;padding-left:20px}nav.toc li{margin:4px 0;font-size:14px}
nav.toc a{color:var(--fg);text-decoration:none}nav.toc a:hover,nav.toc a:focus{color:var(--brand);text-decoration:underline}
.count{display:inline-block;min-width:22px;margin-left:6px;padding:0 6px;border-radius:999px;background:#fde7e9;color:#a4262c;font-size:12px;text-align:center}
.count.zero{background:#dff6dd;color:#0e700e}
main{min-width:0}
section.doc,section.appendix,section.legend{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:24px 28px;margin:0 0 24px}
section.doc{border-top:5px solid var(--brand)}section.doc.layer-fact{border-top-color:#0e700e}section.doc.layer-design{border-top-color:#8764b8}section.doc.layer-decision{border-top-color:#c50f1f}
h2.doc-title{margin:0 0 4px;font-size:23px}h2.doc-title .no{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;margin-right:10px;border-radius:8px;background:var(--brand-bg);color:var(--brand)}
.layer{font-size:13px;color:var(--muted);margin:0 0 6px}.question{margin:8px 0 16px;padding:10px 14px;background:var(--brand-bg);border-radius:8px}
h3{font-size:17px;margin:22px 0 10px;padding-bottom:4px;border-bottom:1px solid var(--line)}
.table-wrap{overflow-x:auto;margin:8px 0 14px;border:1px solid var(--line);border-radius:8px}
table{border-collapse:collapse;width:100%;font-size:13.5px}th,td{padding:7px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{background:#f3f2f1;font-weight:600;white-space:nowrap}tbody tr:nth-child(even){background:#faf9f8}
caption{caption-side:bottom;text-align:left;padding:6px 10px;color:var(--muted);font-size:12.5px}
.ev{display:inline-block;margin-left:6px;padding:0 7px;border-radius:4px;font-size:11.5px;font-weight:600;white-space:nowrap;vertical-align:1px}
.ev-fact{background:#dff6dd;color:#0b5a08}.ev-calc{background:#deecf9;color:#004578}.ev-estimate{background:#fed9cc;color:#7a2e04}.ev-hypothesis{background:#efe6fb;color:#4b2a7a}.ev-toConfirm{background:#fde7e9;color:#8e1b20}
.gapcell{color:#8e1b20;font-weight:600}
.gap{margin:10px 0;padding:10px 14px;border-left:4px solid #c50f1f;background:#fdf3f4;border-radius:0 8px 8px 0}
.gap strong{color:#8e1b20}.gap .meta{display:block;font-size:13px;color:var(--muted);margin-top:2px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin:8px 0 14px}
.stat{border:1px solid var(--line);border-radius:10px;padding:10px 12px;background:#fff}.stat .v{font-size:20px;font-weight:600;line-height:1.3}.stat .l{font-size:12.5px;color:var(--muted)}
.bars{margin:8px 0 16px}.bars figcaption{font-weight:600;margin-bottom:6px}
.bar{display:grid;grid-template-columns:minmax(120px,34%) 1fr 80px;gap:10px;align-items:center;font-size:13px;margin:4px 0}
.bar .track{background:#edebe9;border-radius:4px;height:14px;overflow:hidden}.bar .fill{height:100%;background:linear-gradient(90deg,#0f6cbd,#5b5fc7)}
.bar .num{text-align:right;font-variant-numeric:tabular-nums}
ul.items{margin:6px 0 14px;padding-left:22px}ul.items li{margin:3px 0}
.legend ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:6px 18px;list-style:none;padding:0;margin:0}
.legend summary{cursor:pointer;min-height:24px;font-weight:600}.headline-links{display:flex;flex-wrap:wrap;gap:8px 18px;list-style:none;padding:0}
.term-note{font-size:.875em}
tr:target{outline:2px solid var(--brand);outline-offset:-2px}
.ok{color:#0e700e;font-weight:700}.ng{color:#a4262c;font-weight:700}
.q-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin-bottom:12px}
.q-card{border:1px solid var(--line);border-radius:10px;padding:12px}.q-card h4{margin:0 0 6px;font-size:14px}
.st-covered{color:#0e700e;font-weight:600}.st-partial{color:#7a2e04;font-weight:600}.st-missing{color:#a4262c;font-weight:600}
footer{max-width:1500px;margin:0 auto;padding:0 32px 40px;color:var(--muted);font-size:13px}
a.skip{position:absolute;left:-999px}a.skip:focus{left:16px;top:16px;background:#fff;color:var(--fg);padding:8px;z-index:9}
.visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media (max-width:900px){.layout{grid-template-columns:1fr;padding:16px}nav.toc{position:static;max-height:none}.cover{padding:28px 20px}}
@media print{body{background:#fff}nav.toc,a.skip,.headline-links{display:none}.layout{display:block;padding:0}.cover{-webkit-print-color-adjust:exact;print-color-adjust:exact}
.legend details::details-content{content-visibility:visible}
section.doc,section.appendix{break-before:page;border:none;padding:0}.table-wrap{overflow:visible;border:none}th{white-space:normal}}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
`;

function badge(lang: 'ja' | 'en', e?: Evidence): string {
  return e ? `<span class="ev ev-${e}" title="${esc(EVIDENCE_NOTE[e][lang])}">${esc(EVIDENCE_LABEL[e][lang])}</span>` : '';
}

function cell(pkg: AnalysisPackage, c: Cell): string {
  if (typeof c === 'string') return multiline(c || '—');
  if (c.gap) return `<span class="gapcell">${esc(TO_FILL_MARK[pkg.lang])}</span>${c.text && c.text !== TO_FILL_MARK.ja && c.text !== TO_FILL_MARK.en ? ` ${multiline(c.text)}` : ''}`;
  return `${multiline(c.text)}${badge(pkg.lang, c.evidence)}`;
}

/** Heat 0–1 → a light tint that keeps 4.5:1 for the dark text (green → red). */
const toneColor = (h: number) => `hsl(${Math.round(120 - 120 * Math.min(1, h * 1.6))} 70% ${Math.round(88 - 10 * Math.min(1, h))}%)`;
const tdOf = (c: Cell) => (typeof c === 'object' && c.tone !== undefined ? `<td style="background:${toneColor(c.tone)}">` : '<td>');

const table = (pkg: AnalysisPackage, head: string[], rows: Cell[][], caption?: string, links?: {
  cell?: (c: Cell) => string;
  rowId?: (row: Cell[]) => string;
}) =>
  `<div class="table-wrap" role="region" tabindex="0" aria-label="${esc(head.slice(0, 3).join(' / '))}"><table>${caption ? `<caption>${esc(caption)}</caption>` : ''}<thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr${links?.rowId ? ` id="${esc(links.rowId(r))}"` : ''}>${r.map((c) => `${tdOf(c)}${links?.cell ? links.cell(c) : cell(pkg, c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

function block(pkg: AnalysisPackage, b: Block): string {
  const L = (x: Bi) => x[pkg.lang];
  switch (b.kind) {
    case 'para': return `<p>${prose(pkg, b.text)}${badge(pkg.lang, b.evidence)}</p>`;
    case 'list': return `<ul class="items">${b.items.map((i) => `<li>${prose(pkg, i.text)}${badge(pkg.lang, i.evidence)}</li>`).join('')}</ul>`;
    case 'table': return b.rows.length ? table(pkg, b.head, b.rows, b.caption) : '';
    case 'stats': return `<div class="stats">${b.items.map((s) => `<div class="stat"><div class="v">${esc(s.value)}${badge(pkg.lang, s.evidence)}</div><div class="l">${esc(s.label)}</div></div>`).join('')}</div>`;
    case 'bars': {
      const max = Math.max(...b.items.map((i) => i.value), 0);
      return `<figure class="bars"><figcaption>${esc(b.title)}${b.unit ? `（${esc(b.unit)}）` : ''}</figcaption>${b.items.map((i) => `<div class="bar"><span>${esc(i.label)}</span><span class="track" aria-hidden="true"><span class="fill" style="display:block;width:${max > 0 ? Math.max(2, Math.round((i.value / max) * 100)) : 0}%"></span></span><span class="num">${esc(String(Math.round(i.value * 10) / 10))}</span></div>`).join('')}</figure>`;
    }
    case 'line': return lineSvg(b);
    case 'gap': return `<div class="gap"><strong>${esc(L(TO_FILL_MARK))}</strong> ${esc(b.gap.what)}<span class="meta">${esc(L(WORDS.raw))}: ${esc(b.gap.raw)} ／ ${esc(L(WORDS.where))}: ${esc(b.gap.where)}</span></div>`;
  }
}

/** FR-402: a line chart as inline SVG (the customer's feeling along a journey), with the values as text for screen readers. */
function lineSvg(b: Extract<Block, { kind: 'line' }>): string {
  const w = Math.max(360, b.points.length * 150);
  const h = 160;
  const x = (i: number) => 60 + (i * (w - 110)) / Math.max(1, b.points.length - 1);
  const y = (v: number) => 20 + ((b.max - v) * (h - 60)) / Math.max(1, b.max - b.min);
  const pts = b.points.map((p, i) => (p.value === null ? null : `${x(i)},${y(p.value)}`)).filter((p): p is string => !!p);
  const label = `${b.title}: ${b.points.map((p) => `${p.label} ${p.value ?? '—'}`).join(', ')}`;
  return `<figure class="bars"><figcaption>${esc(b.title)}</figcaption><svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="${esc(label)}">`
    + [b.min, (b.min + b.max) / 2, b.max].map((v) => `<line x1="40" x2="${w - 20}" y1="${y(v)}" y2="${y(v)}" stroke="#c8c6c4"/><text x="34" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#5c5b5a">${v}</text>`).join('')
    + `<polyline points="${pts.join(' ')}" fill="none" stroke="#0f6cbd" stroke-width="3"/>`
    + b.points.map((p, i) => (p.value === null ? '' : `<circle cx="${x(i)}" cy="${y(p.value)}" r="${p.mark ? 8 : 5}" fill="${p.value < 0 ? '#c50f1f' : '#0f6cbd'}" stroke="#fff" stroke-width="2"/>`)).join('')
    + b.points.map((p, i) => `<text x="${x(i)}" y="${h - 10}" text-anchor="middle" font-size="12" fill="#1b1a19">${esc(`${p.mark ? '★ ' : ''}${p.label}`)}</text>`).join('')
    + '</svg></figure>';
}

/** FR-401: the package as one self-contained HTML file (no external resources; prints one document per page). */
export function packageHtml(pkg: AnalysisPackage, mode: 'file' | 'preview' = 'file'): string {
  const preview = mode === 'preview';
  const L = (x: Bi) => x[pkg.lang];
  const toc = [
    ...pkg.docs.map((d) => `<li><a href="#doc-${d.id}">${esc(d.title)}</a><span class="count${d.gaps.length ? '' : ' zero'}" aria-label="${esc(`${L(WORDS.open)} ${d.gaps.length}`)}">${d.gaps.length}</span></li>`),
  ].join('');
  const evidenceLinks = [
    ['#doc-asIsPerformance', L({ ja: '現状の数字', en: 'Current figures' })],
    ['#doc-issuesRootCauses', L({ ja: '課題と原因', en: 'Issues and causes' })],
    ['#doc-toBeTom', L({ ja: '解決策の中身', en: 'Proposed changes' })],
    ['#appendix-trace', L({ ja: '数字・課題・解決策のつながり', en: 'How figures, issues and solutions connect' })],
    ['#appendix-gaps', L({ ja: 'まだ足りない資料', en: 'Evidence still missing' })],
  ] as const;
  const byTraceId = new Map(pkg.trace.entries.map((entry) => [entry.traceId, entry.name]));
  const traceCell = (c: Cell) => typeof c !== 'string' ? cell(pkg, c) : c.split(', ').map((id) => {
    const name = byTraceId.get(id);
    return name === undefined ? esc(id) : `<a href="#trace-${esc(id)}" aria-label="${esc(`${name} (${id})`)}">${esc(id)}</a>`;
  }).join(', ');
  const [summary, ...docs] = pkg.docs.map((d) => `
<section class="doc layer-${d.layer}" id="doc-${d.id}" aria-labelledby="h-${d.id}">
<h2 class="doc-title" id="h-${d.id}"><span class="no">${d.no}</span>${prose(pkg, d.title)}</h2>
<p class="layer">${esc(L(LAYER_LABEL[d.layer]))}</p>
<p class="question"><strong>${esc(L(WORDS.question))}:</strong> ${esc(d.question)}</p>
${d.sections.map((s, i) => `<h3 id="${d.id}-${s.id}">${d.no}.${i + 1} ${prose(pkg, s.title)}</h3>${s.blocks.map((b) => block(pkg, b)).join('\n')}${s.id === 'headline' && d.id === 'executiveSummary'
    ? `<ul class="headline-links">${evidenceLinks.map(([href, text]) => `<li><a href="${esc(href)}">${esc(text)}</a></li>`).join('')}</ul>` : ''}`).join('\n')}
</section>`);
  const quality = QUALITY_GROUPS.map((g) => {
    const qs = pkg.quality.filter((q) => q.group === g);
    return `<div class="q-card"><h4>${esc(L(QUALITY_GROUP_LABEL[g]))} <span class="${qs.every((q) => q.ok) ? 'ok' : 'ng'}">${qs.filter((q) => q.ok).length}/${qs.length}</span></h4><ul class="items">${qs.map((q) => `<li><span class="${q.ok ? 'ok' : 'ng'}" aria-hidden="true">${q.ok ? '✓' : '✕'}</span> ${esc(q.title)}<br><small>${esc(q.detail)}</small></li>`).join('')}</ul></div>`;
  }).join('');
  const selection = pkg.selection.map((r): Cell[] => [r.question, r.first, r.next, { text: L(SELECTION_LABEL[r.status]) }, r.docIds.map((id) => pkg.docs.find((d) => d.id === id)?.no).filter(Boolean).join(', ') || '—', r.note]);
  const selectionHtml = table(pkg, [L({ ja: 'クライアントの問い', en: 'Client question' }), L(WORDS.firstDoc), L(WORDS.nextDoc), L(WORDS.status), L(WORDS.inPackage), L(WORDS.note)], selection)
    .replace(new RegExp(`<td>(${Object.values(SELECTION_LABEL).map((x) => esc(x[pkg.lang])).join('|')})</td>`, 'g'), (m, text: string) => {
      const key = (Object.keys(SELECTION_LABEL) as (keyof typeof SELECTION_LABEL)[]).find((x) => esc(SELECTION_LABEL[x][pkg.lang]) === text);
      return key ? `<td class="st-${key}">${text}</td>` : m;
    });
  return `<!doctype html>
<html lang="${pkg.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${preview ? "'none'" : "'unsafe-inline'"}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="generator" content="Business Analytics Studio">
<title>${esc(`${pkg.title} — ${pkg.company} ${pkg.project}`)}</title>
<style>${CSS}${DECISION_HTML_CSS}</style>
</head>
<body>
<a class="skip" href="#main">${esc(L({ ja: '本文へ移動', en: 'Skip to content' }))}</a>
<header class="cover">
<h1>${prose(pkg, pkg.title)}</h1>
<p class="sub">${esc(pkg.company)} — ${esc(pkg.project)}</p>
<ul class="chips">
<li>${esc(L(WORDS.asOf))}: ${esc(pkg.asOf)}</li>
<li>${esc(L(WORDS.generated))}: ${esc(pkg.generatedAt.slice(0, 16).replace('T', ' '))}</li>
<li>${esc(L(WORDS[pkg.audience]))}</li>
</ul>
</header>
<main id="main">
<div class="decision-cover">
<section class="doc decision-panel" id="doc-executiveSummary" aria-labelledby="h-executiveSummary">
<h2 class="doc-title" id="h-executiveSummary">${prose(pkg, pkg.docs[0]?.title ?? L(DECISION.title))}</h2>
${decisionHtml(pkg, (s) => prose(pkg, s), esc, (head, rows) => table(pkg, head, rows), preview)}
${preview ? '' : `<script type="module">${reportScript}\nbindDecisionReport(document);</script>`}
</section>
</div>
<details class="report-annex">
<summary>${esc(L(DECISION.annex))}</summary>
<div class="layout">
<nav class="toc" aria-label="${esc(L(WORDS.contents))}">
<h2>${esc(L(WORDS.contents))}</h2>
<ol>${toc}</ol>
<ul class="items">
<li><a href="#appendix-trace">${esc(L(WORDS.appendixTrace))}</a></li>
<li><a href="#appendix-quality">${esc(L(WORDS.appendixQuality))}</a></li>
<li><a href="#appendix-selection">${esc(L(WORDS.appendixSelection))}</a></li>
<li><a href="#appendix-gaps">${esc(L(WORDS.appendixGaps))}</a></li>
<li><a href="#appendix-ids">${esc(L(WORDS.appendixIds))}</a></li>
</ul>
</nav>
<div>
${summary?.replace('id="doc-executiveSummary"', 'id="executive-summary-notes"').replaceAll('h-executiveSummary', 'h-executive-summary-notes') ?? ''}
<section class="legend">
<details><summary>${esc(L(WORDS.legend))}</summary>
<p>${esc(L(pkg.aiIncluded ? WORDS.aiNote : WORDS.noAiNote))}</p>
<ul>${EVIDENCE.map((e) => `<li>${badge(pkg.lang, e)} ${esc(L(EVIDENCE_NOTE[e]))}</li>`).join('')}<li><span class="gapcell">${esc(L(TO_FILL_MARK))}</span> ${esc(L({ ja: 'データで言えない項目。集める生素材と入力場所を示す', en: 'What the data cannot say; names the raw material and where to enter it' }))}</li></ul>
</details>
</section>
${docs.join('\n')}
<section class="appendix" id="appendix-trace" aria-labelledby="h-trace"><h2 id="h-trace">${esc(L(WORDS.appendixTrace))}</h2>
<p>${esc(L(WORDS.breaks))}: ${pkg.trace.breaks}/${pkg.trace.rows.length}</p>${table(pkg, pkg.trace.head, pkg.trace.rows, undefined, { cell: traceCell })}</section>
<section class="appendix" id="appendix-quality" aria-labelledby="h-quality"><h2 id="h-quality">${esc(L(WORDS.appendixQuality))}</h2><div class="q-grid">${quality}</div></section>
<section class="appendix" id="appendix-selection" aria-labelledby="h-selection"><h2 id="h-selection">${esc(L(WORDS.appendixSelection))}</h2>${selectionHtml}</section>
<section class="appendix" id="appendix-gaps" aria-labelledby="h-gaps"><h2 id="h-gaps">${esc(L(WORDS.appendixGaps))}</h2>${table(pkg, ['#', L(WORDS.doc), L(WORDS.item), L(WORDS.raw), L(WORDS.where)], pkg.gaps.map((g, i) => [String(i + 1), `${pkg.docs.find((d) => d.id === g.docId)?.no}. ${L(DOC_DEFS[g.docId].title)}`, g.what, g.raw, g.where]))}</section>
<section class="appendix" id="appendix-ids" aria-labelledby="h-ids"><h2 id="h-ids">${esc(L(WORDS.appendixIds))}</h2>${table(pkg, ['ID', L(WORDS.kind), L(WORDS.name)], pkg.trace.entries.map((e) => [e.traceId, L(TRACE_LABEL[e.kind]), e.name]), undefined, { rowId: ([id]) => `trace-${id}` })}</section>
${glossaryHtml(packageMarkdown(pkg), pkg.lang, esc)}
</div>
</div>
</details>
</main>
<footer>${esc(L(WORDS.footer))}</footer>
</body>
</html>
`;
}

/** The package as files for a folder or an archive: Markdown, rich HTML and the Copilot prompt. */
export function packageEntries(pkg: AnalysisPackage, folder = ''): ZipEntry[] {
  const n = packageFileNames(pkg);
  return [
    { name: `${folder}${n.html}`, content: packageHtml(pkg) },
    { name: `${folder}${n.md}`, content: packageMarkdown(pkg) },
    { name: `${folder}${n.prompt}`, content: completionPrompt(pkg) },
    ...(pkg.prd ? [{ ...pkg.prd, name: `${folder}${pkg.prd.name}` }] : []),
  ];
}
