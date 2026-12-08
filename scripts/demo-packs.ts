import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { samplePack } from '../src/data/sample.ts';
import type { CustomerPack, Entity, LText } from '../src/data/schema.ts';
import { verifyPack } from '../src/data/verify.ts';
import { demoWorkflow } from '../src/modules/process/demo.ts';
import { demoAiPlatform } from '../src/modules/aifirst/demo.ts';
import { demoBusinessAnalysis } from '../src/modules/bizanalysis/demo.ts';
import { demoKpis } from '../src/modules/project/kpiOkr.ts';

const l = (ja: string, en: string): LText => ({ ja, en });
const source = ['src-scenario'];
const assumption = l(
  'すべて架空のデモ用の仮定であり、実績・実測・承認済み計画ではありません。',
  'All values are fictional demo assumptions, not actuals, measurements or approved plans.',
);

interface Challenge {
  issue: LText;
  cause: LText;
  solution: LText;
  kpi: LText;
  unit: LText;
  baseline: number;
  target: number;
  direction: 'increase' | 'decrease';
}

interface Scenario {
  id: string;
  company: LText;
  industry: LText;
  customer: LText;
  customerIndustry: LText;
  product: LText;
  supplier: LText;
  site: LText;
  team: LText;
  workflow: LText;
  stages: [LText, LText, LText, LText];
  inputs: [LText, LText, LText, LText, LText];
  challenges: [Challenge, Challenge];
  physicalFlow: boolean;
}

const scenarios: Scenario[] = [
  {
    id: 'retail',
    company: l('みのり流通（架空）', 'Minori Retail (fictional)'),
    industry: l('流通業', 'Retail and distribution'),
    customer: l('地域の買い物客（架空）', 'Local shoppers (fictional)'),
    customerIndustry: l('消費者', 'Consumers'),
    product: l('日用品の店舗・オンライン販売', 'In-store and online household goods'),
    supplier: l('ひなた日用品卸（架空）', 'Hinata Household Wholesaler (fictional)'),
    site: l('関東配送センター', 'Kanto distribution center'),
    team: l('商品・店舗運営部', 'Merchandising and store operations'),
    workflow: l('需要予測から店舗補充・販売まで', 'Demand forecasting through store replenishment and sales'),
    stages: [l('販売・在庫データを集める', 'Collect sales and inventory'), l('需要を予測する', 'Forecast demand'), l('仕入れ・補充を手配する', 'Order and replenish'), l('店舗・オンラインで販売する', 'Sell in stores and online')],
    inputs: [l('販売履歴と在庫表', 'Sales history and stock sheets'), l('統合した販売・在庫情報', 'Consolidated sales and inventory'), l('需要予測', 'Demand forecast'), l('補充指示と商品', 'Replenishment instruction and goods'), l('販売実績', 'Sales results')],
    challenges: [
      { issue: l('人気商品の欠品', 'Stockouts of popular items'), cause: l('店舗とECの在庫が分断され、補充が遅れる', 'Store and online stock are siloed and replenishment is late'), solution: l('店舗・EC在庫の可視化と補充提案', 'Unified store and online inventory with replenishment suggestions'), kpi: l('欠品率', 'Stockout rate'), unit: l('%', '%'), baseline: 8, target: 3, direction: 'decrease' },
      { issue: l('季節商品の売れ残り', 'Seasonal goods left unsold'), cause: l('過去の販売と販促を需要予測に反映できない', 'Sales history and promotions are not incorporated into forecasts'), solution: l('販促を考慮した需要予測', 'Demand forecasting with promotional effects'), kpi: l('季節商品の値引き率', 'Seasonal markdown rate'), unit: l('%', '%'), baseline: 18, target: 10, direction: 'decrease' },
    ],
    physicalFlow: true,
  },
  {
    id: 'finance',
    company: l('あおば金融サービス（架空）', 'Aoba Financial Services (fictional)'),
    industry: l('金融業', 'Financial services'),
    customer: l('地域の中小企業（架空）', 'Local small businesses (fictional)'),
    customerIndustry: l('中小企業', 'Small businesses'),
    product: l('中小企業向け融資サービス', 'Small-business lending service'),
    supplier: l('しらべ情報サービス（架空）', 'Shirabe Information Services (fictional)'),
    site: l('東京業務センター', 'Tokyo operations center'),
    team: l('融資審査部', 'Lending operations'),
    workflow: l('融資申込から審査・実行まで', 'Loan application through review and disbursement'),
    stages: [l('融資申込を受け付ける', 'Receive loan application'), l('必要書類を確認する', 'Check required documents'), l('人が審査・承認する', 'Review and approve with human oversight'), l('契約・融資を実行する', 'Execute contract and disburse')],
    inputs: [l('融資申込', 'Loan application'), l('申込情報', 'Application information'), l('確認済み書類', 'Verified documents'), l('人による承認結果', 'Human approval decision'), l('契約・融資記録', 'Contract and disbursement record')],
    challenges: [
      { issue: l('融資申込の処理に時間がかかる', 'Loan applications take too long'), cause: l('書類の不足確認が担当者間のメールに依存する', 'Missing-document checks rely on email between staff'), solution: l('申込書類のチェックと進捗共有', 'Document checklist and shared application progress'), kpi: l('申込から判断までの日数', 'Days from application to decision'), unit: l('日', 'days'), baseline: 12, target: 7, direction: 'decrease' },
      { issue: l('書類の差戻しが多い', 'Frequent document returns'), cause: l('受付時の確認項目が統一されていない', 'Intake checks are inconsistent'), solution: l('受付時の確認項目の標準化', 'Standardize intake checks'), kpi: l('書類差戻し率', 'Document return rate'), unit: l('%', '%'), baseline: 25, target: 12, direction: 'decrease' },
    ],
    physicalFlow: false,
  },
  {
    id: 'transport',
    company: l('つばき運輸（架空）', 'Tsubaki Transport (fictional)'),
    industry: l('運輸業', 'Transport'),
    customer: l('地域の荷主企業（架空）', 'Regional shippers (fictional)'),
    customerIndustry: l('荷主', 'Shippers'),
    product: l('地域間の配送サービス', 'Regional freight delivery service'),
    supplier: l('かえで輸送協力会社（架空）', 'Kaede Transport Partner (fictional)'),
    site: l('関東輸送センター', 'Kanto transport center'),
    team: l('配車・運行管理部', 'Dispatch and fleet operations'),
    workflow: l('配送依頼から配車・配達確認まで', 'Delivery request through dispatch and proof of delivery'),
    stages: [l('配送依頼を受ける', 'Receive delivery request'), l('車両とルートを計画する', 'Plan vehicles and routes'), l('荷物を集荷・輸送する', 'Collect and transport freight'), l('配達を確認し荷主に報告する', 'Confirm delivery and report to shipper')],
    inputs: [l('配送依頼', 'Delivery request'), l('集荷・配達条件', 'Collection and delivery requirements'), l('配車計画', 'Dispatch plan'), l('配達情報', 'Delivery information'), l('配達完了報告', 'Proof of delivery')],
    challenges: [
      { issue: l('配達遅延の連絡が遅い', 'Late notification of delivery delays'), cause: l('運行状況が電話と表計算に分散している', 'Trip status is scattered across calls and spreadsheets'), solution: l('運行状況と遅延の共有', 'Share trip status and delay alerts'), kpi: l('時間どおりの配達率', 'On-time delivery rate'), unit: l('%', '%'), baseline: 88, target: 95, direction: 'increase' },
      { issue: l('空車走行が多い', 'Excess empty running'), cause: l('帰り便の候補を担当者が個別に探す', 'Dispatchers search for return loads separately'), solution: l('帰り便の候補を配車時に共有', 'Share return-load candidates during dispatch'), kpi: l('空車走行率', 'Empty-running rate'), unit: l('%', '%'), baseline: 30, target: 20, direction: 'decrease' },
    ],
    physicalFlow: true,
  },
];

function createPack(s: Scenario): CustomerPack {
  const common = { classification: 'shareable' as const, author: 'sample' as const, sourceIds: source };
  const base = (kind: Entity['kind'], id: string, name: LText, description = assumption) => ({
    ...common, kind, id, name, description,
  });
  const entities: Entity[] = [
    { ...common, world: 'digital', type: 'data', kind: 'source', id: 'src-scenario', name: l('架空のデモシナリオ', 'Fictional demo scenario'), description: assumption, publisher: l('Business Analytics Studio（サンプル）', 'Business Analytics Studio (sample)'), publishedDate: '2026-11-20', sourceIds: [] },
    { ...base('site', 'site-hq', s.site), kind: 'site', world: 'real', type: 'site', role: s.physicalFlow ? 'dc' : 'office', lat: 35.681, lon: 139.767 },
    { ...base('person', 'person-owner', s.team), kind: 'person', world: 'real', type: 'person', role: s.team, siteId: 'site-hq' },
    { ...base('customer', 'customer-demo', s.customer), kind: 'customer', world: 'real', type: 'organization', industry: s.customerIndustry, regionId: 'region-kanto', illustration: { motif: 'car', hue: 210 } },
    { ...base('supplier', 'supplier-demo', s.supplier), kind: 'supplier', world: 'real', type: 'organization', regionId: 'region-kanto' },
    { ...base('product', 'product-service', s.product), kind: 'product', world: 'real', type: 'thing', category: s.industry, siteId: 'site-hq', illustration: { motif: 'gear', hue: 180 } },
    { ...base('deal', 'deal-demo', s.product), kind: 'deal', world: 'real', type: 'event', customerId: 'customer-demo', productIds: ['product-service'], ownerId: 'person-owner', stage: 'won', valueJpy: 1000000, closeDate: '2026-11-01' },
    { ...base('deliverable', 'deliverable-demo', s.inputs[4]), kind: 'deliverable', world: 'real', type: 'thing', dealId: 'deal-demo', dueDate: '2026-11-30', status: 'inProgress' },
  ];
  if (s.id !== 'finance') entities.push(
    { ...base('invoice', 'invoice-demo', l('請求（架空）', 'Invoice (fictional)')), kind: 'invoice', world: 'digital', type: 'data', deliverableId: 'deliverable-demo', amountJpy: 1000000, issuedDate: '2026-11-30', status: 'draft' },
  );
  s.challenges.forEach((c, i) => {
    const n = i + 1;
    entities.push(
      { ...base('cause', `cause-${n}`, c.cause), kind: 'cause', world: 'real', type: 'event' },
      { ...base('issue', `issue-${n}`, c.issue), kind: 'issue', world: 'real', type: 'event', impact: 4, feasibility: 3, causeIds: [`cause-${n}`], kpiIds: [`kpi-${n}`] },
      { ...base('kpi', `kpi-${n}`, c.kpi), kind: 'kpi', world: 'digital', type: 'metric', unit: c.unit, baseline: c.baseline, current: c.baseline, target: c.target, direction: c.direction, scale: 'ratio', period: l('2026年11月（架空）', 'November 2026 (fictional)'), ownerId: 'person-owner' },
      { ...base('solution', `solution-${n}`, c.solution), kind: 'solution', world: 'digital', type: 'system', issueIds: [`issue-${n}`], kpiIds: [`kpi-${n}`], msProducts: [] },
      { ...base('initiative', `initiative-${n}`, c.solution), kind: 'initiative', world: 'real', type: 'operation', solutionId: `solution-${n}`, start: '2026-12-01', end: '2027-03-31', progress: 0, dependsOn: [], ownerId: 'person-owner' },
    );
  });
  return {
    packId: `sample-${s.id}`,
    company: { name: s.company, industry: s.industry },
    isSample: true,
    regions: [{ id: 'region-kanto', name: l('関東', 'Kanto') }],
    entities,
    flows: s.physicalFlow ? [
      { source: 'supplier-demo', target: 'site-hq', valueT: 100, sourceIds: source },
      { source: 'site-hq', target: 'region-kanto', valueT: 100, sourceIds: source },
    ] : [],
    extensions: {
      ops: { preset: s.id === 'transport' ? 'logistics' : s.id },
      workflow: {
        title: s.workflow, draftNote: assumption,
        parties: [
          { id: 'party-customer', name: s.customer, side: 'external', kind: 'customer', entityId: 'customer-demo', sourceIds: source },
          { id: 'party-team', name: s.team, side: 'internal', kind: 'department', sourceIds: source },
          { id: 'party-supplier', name: s.supplier, side: 'external', kind: 'supplier', entityId: 'supplier-demo', sourceIds: source },
        ],
        stages: s.stages.map((name, i) => ({
          id: `stage-${i + 1}`, name, partyId: 'party-team',
          inputs: [s.inputs[i]], activities: [name], outputs: [s.inputs[i + 1]],
          next: i < s.stages.length - 1 ? [`stage-${i + 2}`] : [],
          asIs: { touchMinutes: [30, 60, 90, 30][i], waitHours: [4, 12, 24, 4][i], basis: 'estimate' },
          toBe: { change: 'improve', note: s.challenges[i % 2]!.solution, basis: 'hypothesis' },
          sourceIds: source,
        })),
      },
      okr: {
        definitionStatus: 'defined',
        kpis: s.challenges.map((c, i) => ({ id: `kpi-${i + 1}`, name: c.kpi, current: String(c.baseline), target: String(c.target), unit: c.unit.ja, period: '2026-11', owner: s.team, sourceIds: source })),
        objectives: [{ id: 'objective-demo', objective: s.workflow, owner: s.team, sourceIds: source, keyResults: s.challenges.map((c, i) => ({ text: c.kpi, target: String(c.target), kpiId: `kpi-${i + 1}` })) }],
      },
      dataCatalog: { items: s.inputs.slice(0, 4).map((name, i) => ({ id: `data-${i + 1}`, name: name.ja, description: `${name.en}; fictional demo data`, domain: s.industry.en, owner: s.team.en, provenance: 'Fictional demo scenario', personalData: 'Fictional', updateFrequency: 'Per case' })) },
      businessAnalysis: { capabilities: s.challenges.map((c, i) => ({ id: `capability-${i + 1}`, name: c.solution, issueIds: [`issue-${i + 1}`], stageIds: [`stage-${i + 1}`], sourceIds: source })) },
      aiPlatform: { capabilities: [], areas: [] },
      glossary: [],
    },
  };
}

const manufacturingOkr = demoKpis(samplePack);
const manufacturing: CustomerPack = {
  ...samplePack,
  extensions: {
    ...samplePack.extensions, workflow: demoWorkflow, aiPlatform: demoAiPlatform, businessAnalysis: demoBusinessAnalysis,
    okr: {
      definitionStatus: 'defined',
      kpis: manufacturingOkr.kpis.map((k) => ({ id: k.id, name: k.name, current: String(k.current), target: String(k.target), sourceIds: k.sourceIds })),
      objectives: manufacturingOkr.okrs.map((o) => ({ id: o.id, objective: o.objective, keyResults: o.keyResults, sourceIds: ['src-demo-scenario'] })),
    },
  },
};

const output = join('public', 'demo-packs');
await mkdir(output, { recursive: true });
for (const [name, pack] of [['manufacturing', manufacturing], ...scenarios.map((s) => [s.id, createPack(s)] as const)] as const) {
  const result = verifyPack(pack);
  if (!result.ok) throw new Error(`${name}: ${JSON.stringify(result.problems.filter((p) => p.severity === 'error'))}`);
  const path = join(output, `${name}.json`);
  await writeFile(path, `${JSON.stringify(pack, null, 2)}\n`, 'utf8');
  console.log(`${path}: ${result.stats.entities} entities`);
}
