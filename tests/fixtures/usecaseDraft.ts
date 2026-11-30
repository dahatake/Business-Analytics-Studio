import type { UseCaseDraftContext } from '../../src/modules/usecases/draft.ts';

export function useCaseDraftAnswer(context: UseCaseDraftContext) {
  const ja = context.lang === 'ja';
  return {
    name: ja ? '納期回答の可視化' : 'Visible delivery-date decisions',
    summary: ja ? '営業が在庫と生産計画を確認して納期を回答する。' : 'Sales checks inventory and production plans before promising a date.',
    executiveSummary: ja ? '納期回答の遅れを減らす仮説。現場で実測して効果を確認する。' : 'A hypothesis for faster date promises, to be measured with the team.',
    narrative: ja ? '営業担当者が注文を確認し、在庫を調べて、顧客に確認済みの納期を伝える。' : 'A salesperson reviews an order, checks stock and tells the customer the confirmed date.',
    persona: 'business',
    effect: ja ? '回答までの時間短縮を検証する。' : 'Test whether response time decreases.',
    steps: ja
      ? [{ title: '注文を確認', description: '注文の内容を確認する。' }, { title: '在庫を確認', description: '拠点の在庫と生産予定を見る。' }, { title: '納期を回答', description: '確認した納期を顧客に伝える。' }]
      : [{ title: 'Review the order', description: 'Check the order details.' }, { title: 'Check stock', description: 'Review stock and production plans.' }, { title: 'Promise the date', description: 'Tell the customer the confirmed date.' }],
    relatedIds: context.facts.filter((fact) => fact.kind === 'solution' || fact.kind === 'kpi').slice(0, 3).map((fact) => fact.id),
    processStageIds: context.process.slice(1, 2).map((stage) => stage.id),
    illustration: {
      alt: ja ? '注文と在庫を確認して納期を決める営業担当者のイラスト' : 'A salesperson checks orders and inventory to decide a delivery date',
      background: '#F3F7FC',
      shapes: [
        { type: 'rect', x: 65, y: 80, width: 250, height: 190, rx: 12, fill: '#D9E8FA' },
        { type: 'rect', x: 90, y: 115, width: 190, height: 20, rx: 4, fill: '#1A4D80' },
        { type: 'rect', x: 90, y: 155, width: 140, height: 20, rx: 4, fill: '#4879A9' },
        { type: 'circle', cx: 440, cy: 140, r: 45, fill: '#1A4D80' },
        { type: 'path', d: 'M 360 275 C 370 190 510 190 520 275 Z', fill: '#4879A9' },
      ],
    },
  };
}
