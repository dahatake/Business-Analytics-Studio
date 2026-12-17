export const DEMO_PACKS = [
  {
    id: 'manufacturing',
    company: { ja: '青空精機（架空）', en: 'Aozora Precision (fictional)' },
    project: { ja: '生産計画・品質改善', en: 'Production planning and quality improvement' },
    description: { ja: '受注から生産・出荷までの業務を試せます。', en: 'Explore the process from order through production and shipping.' },
  },
  {
    id: 'retail',
    company: { ja: 'みのり流通（架空）', en: 'Minori Retail (fictional)' },
    project: { ja: '店舗補充', en: 'Store replenishment' },
    description: { ja: '需要予測から店舗・オンライン販売までの業務を試せます。', en: 'Explore demand forecasting through store and online sales.' },
  },
  {
    id: 'finance',
    company: { ja: 'あおば金融サービス（架空）', en: 'Aoba Financial Services (fictional)' },
    project: { ja: '融資申込', en: 'Loan applications' },
    description: { ja: '融資申込の受付から審査・実行までの業務を試せます。', en: 'Explore loan intake through review and disbursement.' },
  },
  {
    id: 'transport',
    company: { ja: 'つばき運輸（架空）', en: 'Tsubaki Transport (fictional)' },
    project: { ja: '配送業務', en: 'Delivery operations' },
    description: { ja: '配送依頼から配車・配達確認までの業務を試せます。', en: 'Explore delivery requests through dispatch and proof of delivery.' },
  },
] as const;

export type DemoPackId = (typeof DEMO_PACKS)[number]['id'];

export function isDemoPackId(value: string): value is DemoPackId {
  return DEMO_PACKS.some((pack) => pack.id === value);
}
