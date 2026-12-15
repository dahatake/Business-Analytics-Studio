import { makeFormatters } from '../../i18n/core.ts';
import type { AnalysisPackage, Cell } from './analysisPackageModel.ts';
import { DECISION, type DecisionField, type DecisionReview } from './decisionReview.ts';

const REVIEW_FIELDS = ['owner', 'start', 'reviewDate', 'reviewMeasure', 'continueWhen', 'changeWhen', 'stopWhen'] as const;

export function decisionSections(d: DecisionReview) {
  const l = (k: keyof typeof DECISION) => DECISION[k][d.lang];
  const value = (k: DecisionField) =>
    `${d.fields[k] || l('unknown')}${d.record.fromDraft?.includes(k) ? ` (${l('draftReview')})` : ''}`;
  const recommendation = d.recommendation?.name ?? d.suggested?.name ?? l('pending');
  const reasons = [value('reason'), ...(!d.recommendation && d.suggested ? [l('candidate')] : [])];
  return { l, value, recommendation, reasons, owner: REVIEW_FIELDS.map((k) => [l(k), value(k)] as const) };
}

export const DECISION_HTML_CSS = `
.decision-cover{max-width:1150px;margin:auto;padding:16px 32px 0}
.decision-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
@media(max-width:670px){.decision-grid{grid-template-columns:minmax(0,1fr)}.decision-cover{padding:10px}}
.decision-grid h3{margin-top:0}.decision-grid p{margin:6px 0;overflow-wrap:anywhere}
.decision-grid header,.decision-lead{font-size:1.13em;font-weight:600}
.decision-controls{display:flex;flex-wrap:wrap;gap:12px;margin:12px 0}
.decision-controls label{display:flex;flex-direction:column;gap:4px}
.decision-controls input,.decision-controls select{font:inherit;min-height:32px;max-width:100%}
.decision-detail{margin:14px 0}.decision-detail summary,.report-annex>summary{cursor:pointer;min-height:28px;font-weight:600}
.decision-detail li{margin:6px 0;overflow-wrap:anywhere}.decision-detail dl{margin:0}.decision-detail dd{margin:0 0 8px}
.decision-detail small,.decision-grid small{color:var(--muted)}
.decision-panel .table-wrap td{overflow-wrap:anywhere;min-width:100px}
.report-annex{margin-top:16px}.report-annex>summary{padding:10px 24px}
@media print{.decision-cover{padding:0}.decision-panel .decision-detail,.report-annex,.decision-controls,.decision-panel .legend,.decision-panel a[download]{display:none}
.decision-panel{break-before:auto!important}.decision-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.decision-grid h3{margin-bottom:3px}.decision-grid div{break-inside:avoid}
.decision-panel .table-wrap{overflow:visible}.decision-panel table{font-size:11px}}
`;

const REPORT_SCRIPT = `
(() => {
  const form = document.getElementById('decision-simulation');
  if (!form) return;
  const table = document.getElementById('decision-simulation-table');
  const alert = document.getElementById('decision-simulation-error');
  const output = document.getElementById('decision-simulation-output');
  const money = new Intl.NumberFormat(document.documentElement.lang === 'ja' ? 'ja-JP' : 'en-US',
    { style: 'currency', currency: 'JPY', maximumFractionDigits: 0 });
  const refresh = () => {
    const values = ['years', 'benefit', 'cost'].map((key) => form.elements.namedItem(key));
    const valid = values.every((input) => input.validity.valid && Number.isFinite(input.valueAsNumber));
    const [years, benefit, cost] = values.map((input) => input.valueAsNumber);
    alert.hidden = valid;
    for (const cell of table.querySelectorAll('[data-net]')) {
      const { annual, upfront, unknown } = cell.dataset;
      const net = annual === '' || upfront === '' ? NaN : Number(annual) * benefit / 100 * years - Number(upfront) * cost / 100;
      cell.textContent = valid && Number.isFinite(net) ? money.format(net) : unknown;
    }
    output.textContent = valid ? values.map((input) => input.value).join(' / ') : '';
  };
  form.addEventListener('input', refresh);
  form.addEventListener('submit', (event) => event.preventDefault());
  document.getElementById('decision-lens').addEventListener('change', (event) => {
    const division = event.target.value === 'headquarters';
    for (const element of document.querySelectorAll('[data-lens]')) element.hidden = division !== (element.dataset.lens === 'headquarters');
  });
  refresh();
})();
`;

type Table = (head: string[], rows: Cell[][]) => string;
export function decisionHtml(pkg: AnalysisPackage, prose: (s: string) => string, esc: (s: string) => string, table: Table): string {
  const d = pkg.decision;
  const { l, value, recommendation, reasons, owner } = decisionSections(d);
  const fmt = makeFormatters(d.lang);
  const p = (key: DecisionField) => `<p>${esc(l(key))}: ${prose(value(key))}</p>`;
  const sources = (ss: NonNullable<DecisionReview['issue']>['sources']) => ss.length ? `<ul>${ss.map((s) => `
    <li>${s.url ? `<a href="${esc(s.url)}" rel="noreferrer">${prose(s.name)}</a>` : prose(s.name)}
    <small>${esc([s.publisher, s.date, s.locator].filter(Boolean).join(' · '))}</small></li>`).join('')}</ul>` : `<small>${esc(l('unknown'))}</small>`;
  const why = (chain: NonNullable<DecisionReview['issue']>['chain']) => chain.length ? `<ol>${chain.map((w) => `
    <li>${prose(w.text)} <small>${esc(l(w.status === 'confirmed' ? 'checkedByUser' : 'hypothesis'))}</small>
    ${w.evidence ? `<p>${prose(w.evidence)}</p>` : ''}${w.sources.length ? sources(w.sources) : ''}</li>`).join('')}</ol>` : '';
  const evidence = `<details class="decision-detail"><summary>${esc(l('evidence'))}</summary>
    <p><small>${esc(l('evidenceWarning'))}</small></p>${p('difference')}
    ${d.kpis.length ? `<ul>${d.kpis.map((k) => `<li>${prose(k.name)}: ${esc(k.current)} → ${esc(k.target)}
      <small>${esc(l('asOfGap'))}: ${esc(k.gap)}</small>${sources(k.sources)}</li>`).join('')}</ul>` : `<p>${esc(l('measure'))}: ${esc(l('unknown'))}</p>`}
    ${d.issue ? `<p>${prose(d.issue.text)}</p>${sources(d.issue.sources)}${why(d.issue.chain)}` : ''}
    <details class="decision-detail"><summary>${esc(l('why'))}</summary>
    ${d.causes.length ? `<ul>${d.causes.map((c) => `<li><strong>${prose(c.name)}</strong> <small>${esc(l('hypothesis'))}</small>
      <p>${prose(c.text)}</p>${sources(c.sources)}${why(c.chain)}</li>`).join('')}</ul>` : `<p>${esc(l('noCause'))}</p>`}</details>
    ${p('outlook')}<small>${esc(l('hypothesis'))}</small>${p('observations')}${d.checkSource ? sources([d.checkSource]) : ''}</details>`;
  const simRows = d.options.map((o) => {
    const { cost, benefit } = o;
    const money = (n: number | undefined) => n === undefined ? l('unknown') : fmt.yen(n);
    return `<tr><th scope="row">${prose(o.name)}</th><td>${esc(money(cost))}</td><td>${esc(money(benefit))}</td>
    <td data-net data-upfront="${cost ?? ''}" data-annual="${benefit ?? ''}" data-unknown="${esc(l('unknown'))}">${esc(money(cost !== undefined && benefit !== undefined ? benefit * 3 - cost : undefined))}</td></tr>`;
  }).join('');
  const input = (key: string, label: string, start: number, min: number, max: number) =>
    `<label>${esc(label)} (${min}–${max})<input type="number" name="${key}" value="${start}" min="${min}" max="${max}" required></label>`;
  const annex = pkg.prd ? `<p><a download="${esc(pkg.prd.name)}" href="data:text/markdown;charset=utf-8,${esc(encodeURIComponent(pkg.prd.content))}">${prose(l('prd'))}</a></p>` : '';
  const comparison = (options: DecisionReview['options']) => `<ul>${options.map((o) => `<li><strong>${prose(o.name)}</strong>:
    <span data-lens="business">${prose(o.customers || l('unknown'))}</span><span data-lens="headquarters" hidden>${prose(o.resources || l('unknown'))}</span></li>`).join('')}</ul>`;
  const other = d.options.filter((o) => !d.featured.includes(o));
  return `<div class="decision-panel">
  <div class="decision-grid">
    <div><h3>${esc(l('question'))}</h3><p class="decision-lead">${prose(value('question'))}</p>
    <p><small>${prose(d.issue?.name ?? l('noIssue'))} · ${esc(l('decider'))}: ${prose(value('decider'))} · ${esc(l('due'))}: ${prose(value('due'))}</small></p>
    ${d.fields.delay ? p('delay') : ''}</div>
    <div><h3>${esc(l('recommendation'))}</h3><p class="decision-lead">${prose(recommendation)}</p>
    ${reasons.map((r) => `<p>${prose(r)}</p>`).join('')}
    <p><small>${esc(l('adoption'))}: ${prose(d.adopted?.name ?? l('pending'))}${d.adoption ? ` (${esc(d.adoption.date)})` : ''}</small></p></div>
    <div><h3>${esc(l('compare'))}</h3><p>${esc(l('comparePeriod'))}: ${prose(value('comparePeriod'))}</p>
    <div class="decision-controls"><label>${esc(l('lens'))}<select id="decision-lens"><option value="business">${esc(l('business'))}</option>
    <option value="headquarters">${esc(l('headquarters'))}</option></select></label></div>
    <p data-lens="business"><small>${esc(l('businessHint'))}</small></p><p data-lens="headquarters" hidden><small>${esc(l('headquartersHint'))}</small></p>
    ${comparison(d.featured)}
    ${other.length ? `<details class="decision-detail"><summary>${esc(l('moreOptions'))}</summary>${comparison(other)}</details>` : ''}
    ${d.options.length < 2 ? `<p>${esc(l('noOption'))}</p>` : ''}</div>
    <div><h3>${esc(l('review'))}</h3><p>${prose(value('switchWhen'))}</p>
    <p><small>${esc(l('owner'))}: ${prose(value('owner'))} · ${esc(l('reviewDate'))}: ${prose(value('reviewDate'))}</small></p>
    <details class="decision-detail"><summary>${esc(l('reviewMeasure'))}</summary><dl>${owner.map(([key, val]) =>
      `<dt>${esc(key)}</dt><dd>${prose(val)}</dd>`).join('')}</dl></details></div>
  </div>
  ${evidence}
  <details class="decision-detail"><summary>${esc(l('simulate'))}</summary>
    <p>${esc(l('simNote'))}</p><p><small>${esc(l('estimate'))}</small></p>
    <form class="decision-controls" id="decision-simulation">
      ${input('years', l('years'), 3, 1, 15)}${input('benefit', l('benefitPct'), 100, 0, 300)}${input('cost', l('costPct'), 100, 0, 300)}
    </form>
    <p id="decision-simulation-error" role="alert" hidden>${esc(l('invalidNumbers'))}</p>
    <output id="decision-simulation-output" class="visually-hidden" aria-label="${esc(l('simulate'))}"></output>
    <div class="table-wrap"><table id="decision-simulation-table"><thead><tr>${(['option', 'cost', 'benefit', 'net'] as const).map((k) =>
      `<th scope="col">${esc(l(k))}</th>`).join('')}</tr></thead><tbody>${simRows}</tbody></table></div>
    ${d.options.map((o) => `<details class="decision-detail"><summary>${prose(o.name)}</summary>
      <p>${esc(l('financial'))}: ${prose(o.financial || l('unknown'))}</p><p>${esc(l('customers'))}: ${prose(o.customers || l('unknown'))}</p>
      <p>${esc(l('resources'))}: ${prose(o.resources || l('unknown'))}</p>${sources(o.sources)}</details>`).join('')}
  </details>
  ${d.internal ? `<details class="decision-detail"><summary>${esc(l('missing'))}</summary>${table([l('missing')], [
    ...d.missing.map((key) => [l(key)]), ...(!d.comparisonReady ? [[l('comparisonEdit')]] : []), ...(!d.checkSource ? [[l('source')]] : []),
  ])}</details><p><small>${prose(l('prdRule'))}</small></p>${annex}` : `<p><small>${esc(l('external'))}</small></p>`}
</div><script>${REPORT_SCRIPT}</script>`;
}
