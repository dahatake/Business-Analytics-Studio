import { translate } from '../../i18n/core.ts';
import type { ImprovementStep } from '../../state/projects.ts';
import { valueClassSplit } from '../process/deep.ts';
import { effortHours, laneResources, RECONCILE_TOLERANCE, reconcile, totals, waitHotspots } from '../process/model.ts';
import { fieldKey } from './deliverables.ts';
import { joinTexts, stepRoute, WHERE, fieldWhere, isProvisional, type Kit } from './analysisPackageKit.ts';
import { capabilitySection, journeySection, miningSection } from './analysisPackageBa.ts';
import type { Bi, Block, Cell, DocId, PkgSection, RawId } from './analysisPackageModel.ts';

/** Both-language label of a deliverable field (the same words the step screen shows). */
export const fieldLabel = (step: ImprovementStep, id: string): Bi => ({ ja: translate('ja', fieldKey(step, id)), en: translate('en', fieldKey(step, id)) });

/** A deliverable field as a paragraph, or the gap that names where to write it. */
export function fieldBlock(k: Kit, docId: DocId, sectionId: string, step: ImprovementStep, id: string, raw: RawId): Block {
  const f = k.field(step, id);
  const label = fieldLabel(step, id);
  if (f) return { kind: 'para', text: `${k.L(label)}: ${f.text}`, evidence: f.evidence };
  return k.gap(docId, sectionId, label, raw, fieldWhere(step, label), stepRoute(step), step);
}

export const hours = (k: Kit, v: number | null | undefined) => (v === null || v === undefined ? '—' : `${k.fmt.number(v)} ${k.L({ ja: '時間', en: 'h' })}`);
const yen = (k: Kit, v: number | null | undefined) => (v === null || v === undefined ? '—' : k.fmt.yen(Math.round(v)));
const pct = (k: Kit, v: number | null | undefined) => (v === null || v === undefined ? '—' : k.fmt.percent(v));
const num = (k: Kit, v: number | null | undefined) => (v === null || v === undefined ? '—' : k.fmt.number(v));

/* ---------- 2. Analysis scope and methodology ---------- */

export function scopeMethod(k: Kit): PkgSection[] {
  const L = k.L;
  const D: DocId = 'scopeMethod';
  const purpose: PkgSection = {
    id: 'purpose', title: L({ ja: '目的・範囲・スポンサー', en: 'Purpose, scope and sponsor' }),
    blocks: ['problem', 'impact', 'scopeIn', 'scopeOut', 'sponsor'].map((id) => fieldBlock(k, D, 'purpose', 'asis', id, id === 'sponsor' ? 'org' : 'comms')),
  };
  const framed = k.pursued.flatMap((i) => {
    const f = k.ctx.deliverables.framings?.[i.id];
    return f ? [{ text: `${k.ids.get('ISS', i.id)} ${f.question}（${L({ ja: '決める役割', en: 'decided by' })}: ${f.owner}）`, evidence: f.origin === 'human' ? 'toConfirm' as const : 'hypothesis' as const }] : [];
  });
  const questions: PkgSection = {
    id: 'questions', title: L({ ja: '分析で答える問い', en: 'Questions the analysis answers' }),
    blocks: framed.length ? [{ kind: 'list', items: framed }]
      : [k.gap(D, 'questions', { ja: '追求する課題ごとの意思決定の問いと、決める役割', en: 'The decision question and deciding role of each pursued issue' }, 'steering', WHERE.qualify, stepRoute('asis'), 'asis')],
  };
  const byOrigin = new Map<string, number>();
  for (const s of k.sources) byOrigin.set(s.origin ?? 'other', (byOrigin.get(s.origin ?? 'other') ?? 0) + 1);
  const originLabel: Record<string, Bi> = { web: { ja: '公開 Web', en: 'Public web' }, m365: { ja: '社内（Microsoft 365）', en: 'Internal (Microsoft 365)' }, other: { ja: 'その他（資料・入力）', en: 'Other (documents, input)' } };
  const sources: PkgSection = {
    id: 'sources', title: L({ ja: '一次情報（出典）', en: 'Primary information (sources)' }),
    blocks: k.sources.length ? [
      { kind: 'stats', items: [...byOrigin].map(([o, n]) => ({ label: L(originLabel[o] ?? originLabel.other!), value: String(n), evidence: 'fact' as const })) },
      {
        kind: 'table', head: [L({ ja: '出典', en: 'Source' }), L({ ja: '発行者', en: 'Publisher' }), L({ ja: '発行日', en: 'Published' }), L({ ja: '確認日', en: 'Accessed' }), L({ ja: '種類', en: 'Origin' })],
        rows: k.sources.slice(0, 40).map((s) => [k.text(s.name), k.text(s.publisher), s.publishedDate ?? '—', s.accessedDate ?? '—', L(originLabel[s.origin ?? 'other'] ?? originLabel.other!)]),
        ...(k.sources.length > 40 ? { caption: L({ ja: `ほか ${k.sources.length - 40} 件`, en: `and ${k.sources.length - 40} more` }) } : {}),
      },
    ] : [k.gap(D, 'sources', { ja: '分析の根拠となる一次情報（出典）', en: 'Primary information (sources) the analysis rests on' }, 'rules', WHERE.pack, '/data', 'asis')],
  };
  const w = k.process;
  const contributions = k.ctx.strategy.contributions.length;
  const methodRows: [Bi, Bi, boolean][] = [
    [{ ja: '業務プロセス一覧', en: 'Process inventory' }, { ja: 'APQC PCF・Process Inventory', en: 'APQC PCF, process inventory' }, !!w],
    [{ ja: '業務フローと時間・工数', en: 'Process flow, time and effort' }, { ja: 'Value Stream Mapping・Little の法則', en: 'Value stream mapping, Little\'s law' }, !!w?.steps.some((s) => s.asIs)],
    [{ ja: '工数・コスト', en: 'Effort and cost' }, { ja: 'TDABC（件数 × 作業時間 × 時間単価）', en: 'TDABC (volume × time × hourly rate)' }, !!w?.laborRate],
    [{ ja: '課題の優先順位', en: 'Issue priority' }, { ja: '影響度 × 実現性（重み 60:40）', en: 'Impact × feasibility (weights 60:40)' }, k.issues.length > 0],
    [{ ja: '根本原因', en: 'Root causes' }, { ja: 'パレート分析・因果の連鎖', en: 'Pareto analysis, causal chain' }, k.causes.length > 0],
    [{ ja: '施策の選択肢', en: 'Options' }, { ja: '選ぶ順序（業務をなくす → 簡素化 → 仕組み → 既製品 → ローコード・AI → 開発 → 外部）', en: 'Selection order (eliminate → simplify → mechanism → buy → low-code/AI → build → external)' }, k.solutions.some((s) => !!s.rung)],
    [{ ja: '効果の見込み', en: 'Benefit outlook' }, { ja: '何度も試す計算（10 回に 8 回の範囲）', en: 'Monte Carlo (P10–P90)' }, contributions > 0],
    [{ ja: '遅延のコスト', en: 'Cost of delay' }, { ja: 'Cost of Delay', en: 'Cost of Delay' }, k.delay.size > 0],
    [{ ja: '戦略分析', en: 'Strategy analysis' }, { ja: 'SWOT・ファイブフォース・バリューチェーン・3C・BSC', en: 'SWOT, Five Forces, value chain, 3C, BSC' }, k.ctx.analysis.analyses.length > 0],
    [{ ja: 'リスクと統制', en: 'Risk and control' }, { ja: 'ISO 31000・Risk and Control Matrix', en: 'ISO 31000, risk and control matrix' }, !!k.ba?.risks?.length],
    [{ ja: 'AI のリスク管理', en: 'AI risk management' }, { ja: 'NIST AI RMF（Govern・Map・Measure・Manage）', en: 'NIST AI RMF (Govern, Map, Measure, Manage)' }, k.aiSolutions.length > 0],
  ];
  const methods: PkgSection = {
    id: 'methods', title: L({ ja: '手法と標準', en: 'Methods and standards' }),
    blocks: [{
      kind: 'table', head: [L({ ja: '分析の目的', en: 'Purpose' }), L({ ja: '手法・標準', en: 'Method / standard' }), L({ ja: '適用', en: 'Applied' })],
      rows: methodRows.map(([p, m, used]) => [L(p), L(m), used ? L({ ja: '✓ 適用（データあり）', en: '✓ applied (data present)' }) : L({ ja: '— データなし', en: '— no data' })]),
    }],
  };
  const steps = w?.steps ?? [];
  const metricSteps = steps.filter((s) => s.asIs);
  const estimates = metricSteps.filter((s) => s.asIs!.estimate).length;
  const sourcedIssues = k.issues.filter(k.hasSource).length;
  const provisional = k.issues.filter(isProvisional).length;
  const m = k.input.workflow?.measurement;
  const limits: PkgSection = {
    id: 'limits', title: L({ ja: 'データの限界', en: 'Limits of the data' }),
    blocks: [{
      kind: 'list', items: [
        { text: L({ ja: `出典のある課題: ${sourcedIssues}/${k.issues.length} 件`, en: `Issues with a source: ${sourcedIssues}/${k.issues.length}` }), evidence: 'calc' },
        { text: L({ ja: `影響度・実現性が仮評価の課題: ${provisional} 件`, en: `Issues with a provisional rating: ${provisional}` }), evidence: 'calc' },
        { text: L({ ja: `数値のある工程: ${metricSteps.length}/${steps.length}（うち推計 ${estimates}）`, en: `Steps with figures: ${metricSteps.length}/${steps.length} (estimates: ${estimates})` }), evidence: 'calc' },
        { text: m ? L({ ja: `作業記録の計測期間: ${m.periodStart}〜${m.periodEnd}（一部の記録のみ・${m.worker}）`, en: `Work record period: ${m.periodStart} to ${m.periodEnd} (partial, ${m.worker})` }) : L({ ja: '作業記録（ログ）による計測: なし（数値はヒアリング・資料・推計による）', en: 'Measurement from work records (logs): none (figures come from interviews, documents or estimates)' }), evidence: m ? 'fact' : 'toConfirm' },
      ],
    }],
  };
  return [purpose, questions, sources, methods, limits];
}

/* ---------- 3. Business process inventory ---------- */

const CHANGE_TO_OPTION: Record<string, Bi> = {
  remove: { ja: '廃止', en: 'Eliminate' }, combine: { ja: '統合', en: 'Consolidate' }, improve: { ja: '改善・標準化', en: 'Improve / standardise' }, keep: { ja: '維持', en: 'Keep' }, new: { ja: '新設', en: 'New' },
};
export const OPTION_LABEL: Record<string, Bi> = {
  eliminate: { ja: '廃止', en: 'Eliminate' }, consolidate: { ja: '集約', en: 'Consolidate' }, standardize: { ja: '標準化', en: 'Standardise' },
  automate: { ja: 'ルールによる自動化', en: 'Rule-based automation' }, ai: { ja: 'AI', en: 'AI' }, outsource: { ja: '外部委託', en: 'Outsource' },
};
export const RISK_LABEL: Record<string, Bi> = {
  strategic: { ja: '戦略', en: 'Strategic' }, operational: { ja: '業務', en: 'Operational' }, financial: { ja: '財務', en: 'Financial' }, legal: { ja: '法令', en: 'Legal' },
  safety: { ja: '安全', en: 'Safety' }, privacy: { ja: 'プライバシー', en: 'Privacy' }, security: { ja: 'セキュリティ', en: 'Security' }, ai: { ja: 'AI', en: 'AI' },
};
const CONFIDENCE_LABEL: Record<string, Bi> = { high: { ja: '高', en: 'high' }, medium: { ja: '中', en: 'medium' }, low: { ja: '低', en: 'low' } };

export function processInventory(k: Kit): PkgSection[] {
  const L = k.L;
  const D: DocId = 'processInventory';
  const v = k.process;
  if (!v) {
    return [{
      id: 'inventory', title: L({ ja: '業務の一覧', en: 'Inventory' }),
      blocks: [k.gap(D, 'inventory', { ja: '業務の流れ（工程・担当・入出力・件数・時間）', en: 'The process (steps, owners, inputs/outputs, volumes, times)' }, 'eventLog', WHERE.process, '/process', 'asis')],
    }];
  }
  const laneName = (id: string) => k.text(v.lanes.find((l) => l.id === id)?.name);
  const phaseName = (id: string) => k.text(v.phases.find((p) => p.id === id)?.name ?? undefined) || '—';
  const withVolume = v.steps.filter((s) => s.asIs?.volume !== null && s.asIs?.volume !== undefined).length;
  const withSource = v.steps.filter((s) => s.sourceIds.length > 0).length;
  const confirmed = v.steps.filter((s) => k.processOf(s.id)?.confirmation).length;
  const overview: PkgSection = {
    id: 'overview', title: L({ ja: '概要', en: 'Overview' }),
    blocks: [{
      kind: 'stats', items: [
        { label: L({ ja: '工程', en: 'Steps' }), value: String(v.steps.length), evidence: 'fact' },
        { label: L({ ja: '担当（レーン）', en: 'Lanes' }), value: String(v.lanes.length), evidence: 'fact' },
        { label: L({ ja: '件数が分かる工程', en: 'Steps with volume' }), value: `${withVolume}/${v.steps.length}`, evidence: 'calc' },
        { label: L({ ja: '出典のある工程', en: 'Steps with a source' }), value: `${withSource}/${v.steps.length}`, evidence: 'calc' },
        { label: L({ ja: '業務オーナーが確認した工程', en: 'Steps confirmed by the owner' }), value: `${confirmed}/${v.steps.length}`, evidence: 'calc' },
      ],
    }],
  };
  const rows: Cell[][] = v.steps.map((s) => {
    const p = k.processOf(s.id);
    const m = s.asIs;
    const est = m?.estimate ? 'estimate' as const : 'fact' as const;
    const options = p?.options?.length ? p.options.map((o) => L(OPTION_LABEL[o]!)).join(', ') : s.change !== 'keep' ? `${L(CHANGE_TO_OPTION[s.change]!)}${L({ ja: '（To-Be より）', en: ' (from to-be)' })}` : '—';
    const conf = p?.confirmation ? `${p.confirmation.by} ${p.confirmation.at}（${L(CONFIDENCE_LABEL[p.confirmation.confidence]!)}）` : '—';
    return [
      k.ids.get('PRC', s.id) ?? '—',
      phaseName(s.phaseId),
      k.text(s.name),
      p?.pcfId ?? { text: '—', gap: true },
      [laneName(s.laneId), k.text(p?.ownerRole)].filter(Boolean).join(' / ') || '—',
      { text: num(k, m?.volume), evidence: m?.volume !== null && m?.volume !== undefined ? est : undefined },
      { text: num(k, m?.touchMin), evidence: m?.touchMin !== null && m?.touchMin !== undefined ? est : undefined },
      { text: num(k, m?.waitH), evidence: m?.waitH !== null && m?.waitH !== undefined ? est : undefined },
      p?.exceptionRatePct !== undefined ? `${k.fmt.number(p.exceptionRatePct)}%` : '—',
      p?.systems?.length ? joinTexts(k, p.systems) : s.data.length ? joinTexts(k, s.data) : '—',
      k.ids.list('ISS', k.stageIssues(s.id)),
      options,
      p?.riskCategories?.length ? p.riskCategories.map((r) => L(RISK_LABEL[r]!)).join(', ') : '—',
      `${s.sourceIds.length} / ${conf}`,
    ];
  });
  const inventory: PkgSection = {
    id: 'inventory', title: L({ ja: '業務の一覧（L1 フェーズ → L2 工程）', en: 'Inventory (L1 phase → L2 step)' }),
    blocks: [{
      kind: 'table',
      head: ['ID', L({ ja: 'L1', en: 'L1' }), L({ ja: '工程', en: 'Step' }), 'APQC PCF', L({ ja: '担当・業務オーナー', en: 'Lane / owner' }), L({ ja: '件数/月', en: 'Items/month' }), L({ ja: '作業（分/件）', en: 'Touch (min/item)' }), L({ ja: '待ち（時間）', en: 'Wait (h)' }), L({ ja: '例外率', en: 'Exceptions' }), L({ ja: 'システム・データ', en: 'Systems / data' }), L({ ja: '課題', en: 'Issues' }), L({ ja: '変革の選択肢', en: 'Options' }), L({ ja: 'リスク', en: 'Risks' }), L({ ja: '出典数 / 確認', en: 'Sources / confirmed' })],
      rows,
    }],
  };
  const missingAttr = v.steps.filter((s) => !k.processOf(s.id)?.pcfId || !k.processOf(s.id)?.ownerRole || !k.processOf(s.id)?.confirmation).length;
  if (missingAttr) inventory.blocks.push(k.gap(D, 'inventory', { ja: `APQC PCF ID・業務オーナーの役割・例外率・業務オーナーの確認（${missingAttr} 工程）`, en: `APQC PCF id, owner role, exception rate and the owner's confirmation (${missingAttr} steps)` }, 'org', WHERE.ba, '/bizanalysis?tab=processes', 'asis'));
  if (withVolume < v.steps.length) inventory.blocks.push(k.gap(D, 'inventory', { ja: `件数・作業時間・待ち時間（${v.steps.length - withVolume} 工程）`, en: `Volumes, touch and waiting times (${v.steps.length - withVolume} steps)` }, 'volumes', WHERE.process, '/process', 'asis'));
  return [overview, inventory];
}

/* ---------- 4. As-is process and performance ---------- */

export function asIsPerformance(k: Kit): PkgSection[] {
  const L = k.L;
  const D: DocId = 'asIsPerformance';
  const v = k.process;
  const narrative: PkgSection = { id: 'narrative', title: L({ ja: '現状の業務と証拠', en: 'Current process and evidence' }), blocks: [fieldBlock(k, D, 'narrative', 'asis', 'currentProcess', 'observation'), fieldBlock(k, D, 'narrative', 'asis', 'evidence', 'volumes')] };
  if (!v) {
    const extra = [miningSection(k, D), journeySection(k, D)].filter((x): x is PkgSection => !!x);
    return [narrative, ...extra, { id: 'totals', title: L({ ja: '全体の指標', en: 'Totals' }), blocks: [k.gap(D, 'totals', { ja: '工程ごとの件数・作業時間・待ち時間（ログまたはヒアリング）', en: 'Volumes, touch and waiting times per step (logs or interviews)' }, 'eventLog', WHERE.process, '/process', 'asis')] }];
  }
  const t = totals(v, 'asIs');
  const ev = t.estimates > 0 ? 'estimate' as const : 'calc' as const;
  const totalsSec: PkgSection = {
    id: 'totals', title: L({ ja: '全体の指標（As-Is）', en: 'Totals (as-is)' }),
    blocks: [{
      kind: 'stats', items: [
        { label: L({ ja: 'かかる時間（最長の経路）', en: 'Lead time (longest path)' }), value: hours(k, t.leadHours), evidence: ev },
        { label: L({ ja: '自社でかかる時間', en: 'Own lead time' }), value: hours(k, t.ownLeadHours), evidence: ev },
        { label: L({ ja: 'プロセス効率（作業時間 ÷ 自社でかかる時間）', en: 'Process efficiency (touch ÷ own lead)' }), value: pct(k, t.efficiency), evidence: ev },
        { label: L({ ja: '月間工数', en: 'Effort per month' }), value: hours(k, t.effortHours), evidence: ev },
        { label: 'FTE', value: num(k, t.fte), evidence: ev },
        { label: L({ ja: '月間人件費（TDABC）', en: 'Labour cost per month (TDABC)' }), value: yen(k, t.costJpy), evidence: ev },
        { label: L({ ja: '一発で通る率（全工程の積）', en: 'Rolled first-pass yield' }), value: pct(k, t.rolledYield), evidence: ev },
        { label: L({ ja: '部門間の受け渡し', en: 'Hand-offs between lanes' }), value: String(t.handoffs), evidence: 'calc' },
        { label: L({ ja: '手作業の媒体・隠れた作業', en: 'Manual media / hidden work' }), value: `${t.manualArtifacts} / ${t.hiddenWork}`, evidence: 'calc' },
      ],
    }, { kind: 'para', text: L({ ja: `値が分からない工程は合計に含めていません（最長経路上 ${t.unknownOnPath}、工数 ${t.effortUnknown}）。推計を含む工程: ${t.estimates}。`, en: `Steps without figures are left out of the totals (on the path: ${t.unknownOnPath}, effort: ${t.effortUnknown}). Steps with estimates: ${t.estimates}.` }), evidence: 'calc' }],
  };
  if (t.leadHours === null || t.effortHours === null) totalsSec.blocks.push(k.gap(D, 'totals', { ja: '最長経路の作業時間・待ち時間と、工程ごとの件数', en: 'Touch and waiting times on the longest path, and volumes per step' }, 'eventLog', WHERE.process, '/process', 'asis'));
  const hot = waitHotspots(v, 'asIs');
  const bottlenecks: PkgSection = {
    id: 'bottlenecks', title: L({ ja: '詰まっている工程（ボトルネック。待ちの長い自社の工程）', en: 'Bottlenecks (own steps with the longest waits)' }),
    blocks: hot.length ? [
      { kind: 'bars', title: L({ ja: '待ち時間', en: 'Waiting time' }), unit: L({ ja: '時間', en: 'h' }), items: hot.map((h) => ({ label: `${k.ids.get('PRC', h.stepId)} ${k.text(v.byId.get(h.stepId)?.name)}`, value: h.waitH })) },
      { kind: 'table', head: ['ID', L({ ja: '工程', en: 'Step' }), L({ ja: '待ち', en: 'Wait' }), L({ ja: '自社の待ちに占める割合', en: 'Share of own waiting' }), L({ ja: '仕掛り（推定）', en: 'WIP (estimate)' })], rows: hot.map((h) => [k.ids.get('PRC', h.stepId) ?? '—', k.text(v.byId.get(h.stepId)?.name), hours(k, h.waitH), { text: pct(k, h.share), evidence: 'calc' }, { text: num(k, h.wip), evidence: h.wip === null ? undefined : 'estimate' }]) },
    ] : [k.gap(D, 'bottlenecks', { ja: '工程ごとの待ち時間', en: 'Waiting time per step' }, 'eventLog', WHERE.process, '/process', 'asis')],
  };
  const costRows = v.steps.map((s) => ({ s, e: effortHours(s.asIs) })).filter((x): x is { s: typeof x.s; e: number } => x.e !== null).sort((a, b) => b.e - a.e).slice(0, 10);
  const cost: PkgSection = {
    id: 'cost', title: L({ ja: '工数とコスト（Activity-Based）', en: 'Effort and cost (activity-based)' }),
    blocks: costRows.length ? [
      { kind: 'bars', title: L({ ja: '月間工数', en: 'Effort per month' }), unit: L({ ja: '時間', en: 'h' }), items: costRows.map((x) => ({ label: `${k.ids.get('PRC', x.s.id)} ${k.text(x.s.name)}`, value: x.e })) },
      { kind: 'table', head: ['ID', L({ ja: '工程', en: 'Step' }), L({ ja: '月間工数', en: 'Effort/month' }), L({ ja: '月間コスト', en: 'Cost/month' }), L({ ja: '算式', en: 'Formula' })], rows: costRows.map((x) => [k.ids.get('PRC', x.s.id) ?? '—', k.text(x.s.name), { text: hours(k, x.e), evidence: x.s.asIs?.estimate ? 'estimate' : 'calc' }, { text: v.laborRate ? yen(k, x.e * v.laborRate) : '—', evidence: v.laborRate ? 'calc' : undefined }, L({ ja: '件数 × 作業時間 × 時間単価', en: 'volume × touch time × hourly rate' })]) },
    ] : [k.gap(D, 'cost', { ja: '工程ごとの件数と作業時間', en: 'Volume and touch time per step' }, 'volumes', WHERE.process, '/process', 'asis')],
  };
  if (v.laborRate === null) cost.blocks.push(k.gap(D, 'cost', { ja: '時間単価（人件費の費用配賦）', en: 'Hourly labour rate (cost allocation)' }, 'budget', WHERE.process, '/process', 'asis'));
  else cost.blocks.push({ kind: 'para', text: L({ ja: `時間単価 ${yen(k, v.laborRate)}（${v.laborEvidence?.status === 'stated' || v.laborEvidence?.status === 'measured' ? '資料' : '入力・推計'}）、1 FTE = 月 160 時間。削減できる時間と、財務的に削減できる費用は別です（人員・外注・残業の削減として実現するまで効果にしない）。`, en: `Hourly rate ${yen(k, v.laborRate)} (${v.laborEvidence?.status === 'stated' || v.laborEvidence?.status === 'measured' ? 'documented' : 'entered or estimated'}), 1 FTE = 160 h/month. Hours saved are not money saved until they become fewer people, less outsourcing or less overtime.` }), evidence: v.laborEvidence?.status === 'stated' || v.laborEvidence?.status === 'measured' ? 'fact' : 'estimate' });
  const lanes = laneResources(v).filter((r) => r.steps.asIs > 0);
  const departments: PkgSection = {
    id: 'departments', title: L({ ja: '部門・担当ごとの負荷', en: 'Load by lane' }),
    blocks: [{ kind: 'table', head: [L({ ja: '担当', en: 'Lane' }), L({ ja: '工程', en: 'Steps' }), L({ ja: '月間工数', en: 'Effort/month' }), 'FTE', L({ ja: '月間コスト', en: 'Cost/month' }), L({ ja: '手作業の媒体・隠れた作業', en: 'Manual media / hidden work' })], rows: lanes.map((r) => [k.text(v.lanes.find((l) => l.id === r.laneId)?.name), String(r.steps.asIs), hours(k, r.effortHours.asIs), num(k, r.fte.asIs), yen(k, r.costJpy.asIs), String(r.artifacts.asIs)]) }],
  };
  const rework = v.loops.filter((l) => l.kind === 'rework' && l.state !== 'toBe');
  const quality: PkgSection = {
    id: 'rework', title: L({ ja: '手戻り・品質', en: 'Rework and quality' }),
    blocks: rework.length ? [{ kind: 'table', head: [L({ ja: '戻り元', en: 'From' }), L({ ja: '戻り先', en: 'Back to' }), L({ ja: '手戻り率', en: 'Rate' }), L({ ja: '内容', en: 'What' })], rows: rework.map((l): Cell[] => [`${k.ids.get('PRC', l.from)} ${k.text(v.byId.get(l.from)?.name)}`, `${k.ids.get('PRC', l.to)} ${k.text(v.byId.get(l.to)?.name)}`, { text: l.ratePct === null ? '—' : `${k.fmt.number(l.ratePct)}%`, evidence: l.ratePct === null ? undefined : l.rateEvidence?.status === 'estimate' ? 'estimate' : 'fact' }, k.text(l.label ?? undefined) || '—']) }]
      : [{ kind: 'para', text: L({ ja: '手戻りの記録はありません（ないことの証明ではありません）。', en: 'No rework is recorded (this does not prove there is none).' }), evidence: 'toConfirm' }],
  };
  const split = valueClassSplit(v, 'asIs');
  if (split.classifiedShare !== null && split.classifiedShare > 0) {
    quality.blocks.push({ kind: 'para', text: L({ ja: `付加価値の時間の比率: ${pct(k, split.valueAddedRatio)}（分類済みの作業時間 ${pct(k, split.classifiedShare)}）`, en: `Value-added ratio: ${pct(k, split.valueAddedRatio)} (classified touch time ${pct(k, split.classifiedShare)})` }), evidence: 'calc' });
  }
  const rec = reconcile(v, k.ctx.pack.pack.entities.filter((e) => !!k.get(e.id)));
  const recon: PkgSection = {
    id: 'reconcile', title: L({ ja: 'ヒアリングとログ・KPI の突合', en: 'Interviews reconciled with logs and KPIs' }),
    blocks: rec.length ? [{
      kind: 'table', head: ['KPI', L({ ja: '状態', en: 'State' }), L({ ja: '工程の合計', en: 'Sum of steps' }), L({ ja: 'KPI の値', en: 'KPI value' }), L({ ja: '差', en: 'Gap' }), L({ ja: '判定', en: 'Verdict' })],
      rows: rec.flatMap((r) => r.rows.map((row): Cell[] => [
        `${k.ids.get('KPI', r.kpiId) ?? ''} ${k.name(r.kpiId)}`, row.state === 'asIs' ? 'As-Is' : 'To-Be', hours(k, row.stepsHours), hours(k, row.kpiHours), { text: pct(k, row.gap), evidence: 'calc' },
        row.gap === null ? '—' : Math.abs(row.gap) > RECONCILE_TOLERANCE ? L({ ja: '✕ 不一致（定義か工程の数値を確認）', en: '✕ mismatch (check the definition or the step figures)' }) : L({ ja: '✓ 一致', en: '✓ consistent' }),
      ])),
    }] : [k.gap(D, 'reconcile', { ja: '時間の KPI を測る区間（開始・終了の工程）と、システムログによる実績', en: 'The span a time KPI measures (start and end step) and actuals from system logs' }, 'eventLog', WHERE.process, '/process', 'asis')],
  };
  const journey = journeySection(k, D);
  return [narrative, totalsSec, bottlenecks, cost, departments, quality, recon, miningSection(k, D), ...(journey ? [journey] : [])];
}

/* ---------- 5. Key issues and root causes ---------- */

const QUADRANT: Record<string, Bi> = { quick: { ja: 'すぐ効く', en: 'Quick win' }, bet: { ja: '大きな賭け', en: 'Big bet' }, spare: { ja: '余力で', en: 'Fill-in' }, later: { ja: '後回し', en: 'Later' } };
const quadrant = (impact: number, feasibility: number) => (impact >= 3 ? (feasibility >= 3 ? 'quick' : 'bet') : feasibility >= 3 ? 'spare' : 'later');
const VERDICT: Record<string, Bi> = { pursue: { ja: '取り組む', en: 'Pursue' }, notNow: { ja: '今はしない', en: 'Not now' }, no: { ja: 'しない', en: 'No' } };

export function issuesRootCauses(k: Kit): PkgSection[] {
  const L = k.L;
  const D: DocId = 'issuesRootCauses';
  const issuesSec: PkgSection = {
    id: 'issues', title: L({ ja: '課題の優先順位（影響度 × 実現性）', en: 'Issue priority (impact × feasibility)' }),
    blocks: k.ranked.length ? [{
      kind: 'table',
      head: ['ID', L({ ja: '課題', en: 'Issue' }), L({ ja: '影響度', en: 'Impact' }), L({ ja: '実現性', en: 'Feasibility' }), L({ ja: 'スコア', en: 'Score' }), L({ ja: '順位', en: 'Rank' }), L({ ja: '象限', en: 'Quadrant' }), L({ ja: '原因', en: 'Causes' }), 'KPI', L({ ja: '見極め', en: 'Qualified' }), L({ ja: '根拠', en: 'Basis' })],
      rows: k.ranked.map((r) => {
        const q = k.ctx.deliverables.qualifications?.[r.issue.id];
        const rating = isProvisional(r.issue) ? 'toConfirm' as const : 'fact' as const;
        return [
          k.ids.get('ISS', r.issue.id) ?? '—', k.text(r.issue.name), { text: String(r.issue.impact), evidence: rating }, { text: String(r.issue.feasibility), evidence: rating },
          { text: String(r.score), evidence: 'calc' }, String(r.rank), L(QUADRANT[quadrant(r.issue.impact, r.issue.feasibility)]!), k.ids.list('CAU', r.issue.causeIds), k.ids.list('KPI', r.issue.kpiIds),
          q ? L(VERDICT[q.verdict]!) : L({ ja: '未判定', en: 'Not yet' }), { text: '', evidence: k.ev(r.issue) },
        ];
      }),
    }] : [k.gap(D, 'issues', { ja: '業務課題（影響度・実現性・出典）', en: 'Business issues (impact, feasibility, source)' }, 'voc', WHERE.relations, '/relations', 'asis')],
  };
  // Root-cause Pareto: impact of the issues each cause drives, cumulative share, the vital few up to 80%.
  const bars = k.causes.map((c) => {
    const linked = k.issues.filter((i) => i.causeIds.includes(c.id));
    return { c, n: linked.length, impact: linked.reduce((a, i) => a + i.impact, 0) };
  }).filter((x) => x.n > 0).sort((a, b) => b.impact - a.impact || a.c.id.localeCompare(b.c.id));
  const total = bars.reduce((a, b) => a + b.impact, 0);
  let acc = 0;
  const pareto: PkgSection = {
    id: 'pareto', title: L({ ja: '原因の候補を調べる順（パレート分析）', en: 'Which proposed causes to check first (Pareto analysis)' }),
    blocks: bars.length ? [
      { kind: 'para', text: L({ ja: '人が付けた課題の影響点を、登録された原因候補ごとに足しています。同じ課題が複数の候補に入ることがあり、実際の損失や原因の寄与率ではありません。', en: 'Adds subjective issue impact ratings for each proposed cause. An issue may count under several causes; these are not shares of actual losses or causal effects.' }) },
      { kind: 'bars', title: L({ ja: '原因候補に結び付いた課題の評価点', en: 'Issue ratings linked to each proposed cause' }), unit: '', items: bars.map((b) => ({ label: `${k.ids.get('CAU', b.c.id)} ${k.text(b.c.name)}`, value: b.impact })) },
      {
        kind: 'table', head: ['ID', L({ ja: '原因', en: 'Cause' }), L({ ja: '課題数', en: 'Issues' }), L({ ja: '影響度の合計', en: 'Impact sum' }), L({ ja: '累積', en: 'Cumulative' }), L({ ja: '重要な少数', en: 'Vital few' }), L({ ja: '根拠', en: 'Basis' })],
        rows: bars.map((b) => {
          const before = acc / total;
          acc += b.impact;
          return [k.ids.get('CAU', b.c.id) ?? '—', k.text(b.c.name), String(b.n), String(b.impact), { text: pct(k, acc / total), evidence: 'calc' }, before < 0.8 ? '✓' : '', { text: '', evidence: k.ev(b.c) }];
        }),
      },
    ] : [k.gap(D, 'pareto', { ja: '課題と原因の結び付き（なぜなぜ・因果）', en: 'Links between issues and causes (5 whys, causality)' }, 'observation', WHERE.relations, '/relations', 'asis')],
  };
  const crux = k.ctx.deliverables.crux;
  const cruxSec: PkgSection = {
    id: 'crux', title: L({ ja: '核心（最も効く一点）', en: 'The crux' }),
    blocks: [fieldBlock(k, D, 'crux', 'asis', 'rootCause', 'observation')],
  };
  if (crux) cruxSec.blocks.unshift({ kind: 'para', text: L({ ja: `${crux.name} — 理由: ${crux.reason}／乗り越えられる理由: ${crux.addressable}（対象: ${k.ids.list('ISS', crux.issueIds)}）`, en: `${crux.name} — why: ${crux.reason} / why it can be overcome: ${crux.addressable} (issues: ${k.ids.list('ISS', crux.issueIds)})` }), evidence: crux.origin === 'human' ? 'toConfirm' : 'hypothesis' });
  const unframed = k.pursued.filter((i) => !k.ctx.deliverables.framings?.[i.id]);
  const framing: PkgSection = {
    id: 'framing', title: L({ ja: '論点（問い・決める役割・仮説・間違いと分かる条件）', en: 'Framing (question, decider, hypothesis, falsifier)' }),
    blocks: [{
      kind: 'table', head: ['ID', L({ ja: '問い', en: 'Question' }), L({ ja: '決める役割', en: 'Decided by' }), L({ ja: '仮説', en: 'Hypothesis' }), L({ ja: '間違いと分かる条件', en: 'Falsifier' })],
      rows: k.pursued.flatMap((i) => {
        const f = k.ctx.deliverables.framings?.[i.id];
        return f ? [[k.ids.get('ISS', i.id) ?? '—', f.question, f.owner, { text: f.hypothesis, evidence: 'hypothesis' as const }, f.falsifier]] : [];
      }),
    }],
  };
  if (unframed.length) framing.blocks.push(k.gap(D, 'framing', { ja: `問い・決める役割・仮説・間違いと分かる条件（${unframed.map((i) => k.ids.get('ISS', i.id)).join(', ')}）`, en: `Question, deciding role, hypothesis and falsifier (${unframed.map((i) => k.ids.get('ISS', i.id)).join(', ')})` }, 'steering', WHERE.qualify, stepRoute('asis'), 'asis'));
  const delayRows = [...k.delay].map(([issueId, d]) => [k.ids.get('ISS', issueId) ?? '—', k.name(issueId), { text: yen(k, d.value), evidence: d.value === undefined ? undefined : d.by === 'human' ? 'estimate' as const : 'fact' as const }, num(k, d.duration), num(k, d.impact), d.by === 'human' ? L({ ja: '人の見積り', en: 'Person\'s estimate' }) : L({ ja: '資料', en: 'Document' })]);
  const delay: PkgSection = {
    id: 'delay', title: L({ ja: '解決しないことのコスト（Cost of Delay）', en: 'Cost of delay' }),
    blocks: delayRows.length ? [{ kind: 'table', head: ['ID', L({ ja: '課題', en: 'Issue' }), L({ ja: '月あたりの損失（最頻）', en: 'Loss per month (mode)' }), L({ ja: '解決までの月数', en: 'Months to solve' }), L({ ja: '影響が出るまでの月数', en: 'Months to impact' }), L({ ja: '出どころ', en: 'Origin' })], rows: delayRows }]
      : [k.gap(D, 'delay', { ja: '課題ごとの、解決しない間に失う金額と期間', en: 'Money lost per issue while unsolved, and for how long' }, 'budget', WHERE.qualify, stepRoute('asis'), 'asis')],
  };
  return [capabilitySection(k, D), issuesSec, pareto, cruxSec, framing, delay];
}
