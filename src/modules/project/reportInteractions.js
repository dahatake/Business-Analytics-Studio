// @ts-check

/** @param {Document} doc */
export function bindDecisionReport(doc) {
  const form = doc.forms.namedItem('decision-simulation');
  const table = doc.getElementById('decision-simulation-table');
  const alert = doc.getElementById('decision-simulation-error');
  const output = doc.getElementById('decision-simulation-output');
  const lens = doc.getElementById('decision-lens');
  if (!form || !table || !alert || !output || !lens) return false;
  const inputs = new Map([...form.querySelectorAll('input')].map((input) => [input.name, input]));
  const yearsInput = inputs.get('years');
  const benefitInput = inputs.get('benefit');
  const costInput = inputs.get('cost');
  if (!yearsInput || !benefitInput || !costInput) return false;
  const values = [yearsInput, benefitInput, costInput];
  const cells = [...table.querySelectorAll('td')].filter((cell) => cell.hasAttribute('data-net'));
  const money = new Intl.NumberFormat(doc.documentElement.lang === 'ja' ? 'ja-JP' : 'en-US',
    { style: 'currency', currency: 'JPY', maximumFractionDigits: 0 });
  const refresh = () => {
    const years = yearsInput.valueAsNumber;
    const benefit = benefitInput.valueAsNumber;
    const cost = costInput.valueAsNumber;
    const valid = values.every((input) => input.validity.valid && Number.isFinite(input.valueAsNumber));
    alert.hidden = valid;
    for (const cell of cells) {
      const { annual, upfront, unknown } = cell.dataset;
      const net = valid && annual && upfront ? Number(annual) * benefit / 100 * years - Number(upfront) * cost / 100 : NaN;
      cell.textContent = Number.isFinite(net) ? money.format(net) : unknown ?? '';
    }
    output.textContent = valid ? values.map((input) => input.value).join(' / ') : '';
  };
  form.addEventListener('input', refresh);
  form.addEventListener('submit', (event) => event.preventDefault());
  lens.addEventListener('change', () => {
    const division = doc.querySelector('#decision-lens option:checked')?.getAttribute('value') === 'headquarters';
    for (const element of doc.querySelectorAll('[data-lens]')) {
      element.toggleAttribute('hidden', division !== (element.getAttribute('data-lens') === 'headquarters'));
    }
  });
  refresh();
  return true;
}
