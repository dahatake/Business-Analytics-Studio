import type { BusinessAnalysisExtension } from '../../data/extensionSchemas.ts';

/**
 * FR-402: business analysis data for the sample pack (fictitious, like the rest of the sample). It shows every analysis
 * of the screen and the package; a real pack brings its own from the material or a person writes it in the app.
 */
const l = (ja: string, en: string) => ({ ja, en });
const S = ['src-demo-scenario'];

export const demoBusinessAnalysis: BusinessAnalysisExtension = {
  capabilities: [
    { id: 'cap-supply', name: l('需給・生産計画', 'Demand and supply planning'), level: 1, sourceIds: S },
    { id: 'cap-forecast', name: l('需要予測', 'Demand forecasting'), parentId: 'cap-supply', level: 2, role: 'differentiating', maturity: 2, targetMaturity: 4, importance: 5, stageIds: ['st-plan'], issueIds: ['issue-lead-time'], sourceIds: S },
    { id: 'cap-inventory', name: l('在庫の可視化', 'Inventory visibility'), parentId: 'cap-supply', level: 2, role: 'standard', maturity: 2, targetMaturity: 4, importance: 4, stageIds: ['st-stock-check'], issueIds: ['issue-lead-time'], sourceIds: S },
    { id: 'cap-quality', name: l('品質保証', 'Quality assurance'), level: 1, sourceIds: S },
    { id: 'cap-inspection', name: l('外観検査', 'Visual inspection'), parentId: 'cap-quality', level: 2, role: 'differentiating', maturity: 3, targetMaturity: 4, importance: 4, stageIds: ['st-inspect'], issueIds: ['issue-quality'], sourceIds: S },
    { id: 'cap-finance', name: l('財務・請求', 'Finance and billing'), level: 1, sourceIds: S },
    { id: 'cap-billing', name: l('請求・入金消込', 'Billing and cash matching'), parentId: 'cap-finance', level: 2, role: 'standard', maturity: 2, targetMaturity: 3, importance: 3, stageIds: ['st-invoice', 'st-match'], issueIds: ['issue-cash'], sourceIds: S },
    { id: 'cap-skills', name: l('技能の伝承', 'Skills transfer'), parentId: 'cap-quality', level: 2, role: 'differentiating', maturity: 2, targetMaturity: 3, importance: 3, issueIds: ['issue-skills'], sourceIds: S },
  ],
  risks: [
    { id: 'risk-forecast-error', title: l('予測の誤りで欠品・過剰在庫が起きる', 'Forecast errors cause stock-outs or excess stock'), category: 'operational', likelihood: 3, impact: 4, ownerRole: l('サプライチェーン部長', 'Head of supply chain'), controls: [{ name: l('計画担当による週次の予測レビュー', 'Weekly forecast review by planners'), type: 'detective', test: l('レビュー記録の月次抽出', 'Monthly sample of review records') }], residual: 2, stageIds: ['st-plan'], solutionIds: ['sol-demand-planning'], issueIds: ['issue-lead-time'], sourceIds: S },
    { id: 'risk-ai-miss', title: l('AI 外観検査の見逃し', 'Defects missed by AI inspection'), category: 'ai', likelihood: 2, impact: 5, ownerRole: l('品質保証部長', 'Head of quality assurance'), controls: [{ name: l('判定が不確かな品は人が再検査する', 'People re-inspect items the model is unsure of'), type: 'preventive' }], residual: 3, stageIds: ['st-inspect'], solutionIds: ['sol-vision-inspection'], issueIds: ['issue-quality'], sourceIds: S },
    { id: 'risk-invoice', title: l('請求の誤りによる入金遅れ', 'Late payment caused by invoice errors'), category: 'financial', likelihood: 3, impact: 3, controls: [], stageIds: ['st-invoice'], issueIds: ['issue-cash'], sourceIds: S },
  ],
  decisions: [
    { id: 'dec-central-plan', question: l('拠点ごとの生産計画を一元化するか?', 'Centralise the per-site production plans?'), deciderRole: l('経営会議', 'Management committee'), due: '2026-12-20', options: [l('一元化する', 'Centralise'), l('拠点ごとに標準化だけ行う', 'Standardise per site only')], status: 'open', sourceIds: S },
    { id: 'dec-parts-billing', question: l('保守部品の都度請求をやめるか?', 'Stop billing spare parts per shipment?'), deciderRole: l('経理部長', 'Head of finance'), status: 'decided', outcome: l('年間保守契約に含める（2026-10 試行開始）', 'Include in the annual service contract (trial from 2026-10)'), sourceIds: S },
  ],
  journeys: [{
    id: 'jr-order', name: l('見積から入金まで（顧客の体験）', 'Quote to payment (customer experience)'), persona: l('自動車部品メーカーの購買担当', 'Buyer at an automotive parts maker'),
    stages: [
      { id: 'jst-ask', name: l('見積・納期を問い合わせる', 'Ask for a quote and date'), customerAction: l('メールで見積と納期を依頼', 'Requests a quote and date by mail'), touchpoints: [l('営業担当のメール', 'Sales rep e-mail')], channel: l('メール', 'E-mail'), emotion: 0, stageIds: ['st-stock-check', 'st-quote'] },
      { id: 'jst-wait', name: l('回答を待つ', 'Wait for the answer'), customerAction: l('回答が来るまで社内の計画を止める', 'Holds internal plans until the answer comes'), touchpoints: [l('催促の電話', 'Follow-up calls')], channel: l('電話', 'Phone'), emotion: -2, momentOfTruth: true, painPoints: [l('納期回答に 3 日かかる', 'The date takes 3 days to come back')], stageIds: ['st-stock-check'], issueIds: ['issue-lead-time'], kpiIds: ['kpi-lead-time'] },
      { id: 'jst-order', name: l('発注する', 'Place the order'), customerAction: l('注文書を送付', 'Sends the purchase order'), touchpoints: [l('注文書', 'Purchase order')], channel: l('PDF・メール', 'PDF by mail'), emotion: 0, stageIds: ['st-order-entry', 'st-order-confirm'] },
      { id: 'jst-receive', name: l('受け取る', 'Receive the goods'), customerAction: l('納品物を検収', 'Inspects the delivery'), touchpoints: [l('納品書', 'Delivery note')], emotion: -1, momentOfTruth: true, painPoints: [l('初期不良で再手配が必要になる', 'Early defects force a re-order')], stageIds: ['st-inspect', 'st-ship'], issueIds: ['issue-quality'], kpiIds: ['kpi-defect'] },
      { id: 'jst-pay', name: l('支払う', 'Pay'), customerAction: l('請求書を照合して支払う', 'Checks the invoice and pays'), touchpoints: [l('請求書（PDF）', 'Invoice (PDF)')], emotion: -1, painPoints: [l('請求書の誤りで照合に手間がかかる', 'Invoice errors make checking slow')], stageIds: ['st-invoice'], issueIds: ['issue-cash'], kpiIds: ['kpi-dso'] },
    ],
    sourceIds: S,
  }],
  stakeholders: [
    { id: 'sh-planners', group: l('生産管理部の計画担当', 'Production planners'), size: 12, impact: 5, influence: 4, sponsorRole: l('サプライチェーン部長', 'Head of supply chain'), adkar: { awareness: 4.2, desire: 2.8, knowledge: 2.5, ability: 2.1, reinforcement: 2 }, respondents: 11, sourceIds: S },
    { id: 'sh-sales', group: l('営業部', 'Sales'), size: 30, impact: 3, influence: 3, adkar: { awareness: 3.1, desire: 3.4, knowledge: 2.6, ability: 2.9, reinforcement: 2.4 }, respondents: 24, sourceIds: S },
    { id: 'sh-qa', group: l('品質保証部の検査員', 'QA inspectors'), size: 8, impact: 4, influence: 2, adkar: { awareness: 4, desire: 3.6, knowledge: 3.8, ability: 3.2, reinforcement: 3.1 }, respondents: 7, sourceIds: S },
    { id: 'sh-finance', group: l('経理部', 'Finance'), size: 6, impact: 3, influence: 3, respondents: 3, adkar: { awareness: 4, desire: 4, knowledge: 3, ability: 3, reinforcement: 3 }, sourceIds: S },
  ],
};

/** A small deterministic event log of the sample's order-to-cash process (mostly the model, some rework and shortcuts). */
export function demoEventLog(): string {
  let seed = 20261208;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const happy: [string, number][] = [['在庫・空き能力の照会と集計', 30], ['見積・納期回答の作成', 10], ['受注登録', 16], ['受注内容の確認（仕様・納期）', 24], ['生産計画の作成', 30], ['資材の手配', 24], ['製造', 72], ['外観検査', 20], ['出荷', 30], ['請求書の作成・送付', 96], ['入金の消込', 48]];
  const lines = ['case_id,activity,timestamp,resource'];
  const start = Date.UTC(2026, 6, 1, 0, 0, 0);
  for (let c = 1; c <= 60; c++) {
    let t = start + Math.floor(rnd() * 60) * 86_400_000 + 9 * 3_600_000;
    const id = `SO-${String(1000 + c)}`;
    const steps = [...happy];
    if (c % 5 === 0) steps.splice(4, 0, ['受注登録', 8]);
    if (c % 7 === 0) steps.splice(steps.findIndex((s) => s[0] === '外観検査') + 1, 0, ['製造', 24], ['外観検査', 12]);
    if (c % 11 === 0) steps.splice(steps.findIndex((s) => s[0] === '受注内容の確認（仕様・納期）'), 1);
    for (const [act, h] of steps) {
      t += Math.round(h * (0.6 + rnd() * 0.8) * 3_600_000);
      lines.push(`${id},${act},${new Date(t).toISOString().slice(0, 19).replace('T', ' ')},user-${1 + Math.floor(rnd() * 9)}`);
    }
  }
  return lines.join('\n');
}
