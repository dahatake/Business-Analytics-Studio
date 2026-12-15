import { translate, type MessageKey } from '../../i18n/core.ts';
import { IMPROVEMENT_STEPS } from '../../state/projects.ts';
import { PROC_STATES, totals, stepDelta } from '../process/model.ts';
import { paybackLimit, paybackYears } from './deliverables.ts';
import { ladderRows } from './stepDashboard.ts';
import { fieldBlock, hours, RISK_LABEL } from './analysisPackageFacts.ts';
import { adkarSection } from './analysisPackageBa.ts';
import { joinTexts, stepRoute, WHERE, type Kit } from './analysisPackageKit.ts';
import type { Bi, Cell, DocId, PkgSection } from './analysisPackageModel.ts';

const yen = (k: Kit, v: number | null | undefined) => (v === null || v === undefined ? '—' : k.fmt.yen(Math.round(v)));
const pct = (k: Kit, v: number | null | undefined) => (v === null || v === undefined ? '—' : k.fmt.percent(v));
const num = (k: Kit, v: number | null | undefined) => (v === null || v === undefined ? '—' : k.fmt.number(v));
const tr = (k: Kit, key: string) => translate(k.lang, key as MessageKey);

export const FINANCE: Bi = { ja: '財務部門に確認し、ステップ「要求定義・計画」の欄「ビジネスケース」に記入', en: 'Confirm with finance and write it in the "Business case" field of the "Requirements and plan" step' };

/** The type of a solution with "(estimated)" when no person confirmed it. */
export function typeLabel(k: Kit, solutionId: string): string {
  const ts = k.threadSolution(solutionId);
  if (!ts) return '—';
  return `${tr(k, `sol.type.${ts.type}`)}${ts.typeConfirmed ? '' : k.L({ ja: '（推定）', en: ' (estimated)' })}`;
}
export const rungLabel = (k: Kit, rung: string | undefined) => (rung ? tr(k, `sol.ladder.rung.${rung}`) : '—');

/* ---------- 6. To-be process / target operating model ---------- */

const CHANGE_LABEL: Record<string, Bi> = { keep: { ja: '維持', en: 'Keep' }, improve: { ja: '改善', en: 'Improve' }, combine: { ja: '統合', en: 'Combine' }, remove: { ja: '廃止', en: 'Remove' }, new: { ja: '新設', en: 'New' } };

export function toBeTom(k: Kit): PkgSection[] {
  const L = k.L;
  const D: DocId = 'toBeTom';
  const principles: PkgSection = { id: 'principles', title: L({ ja: '変革デザイン原則とあるべき姿', en: 'Design principles and target state' }), blocks: [fieldBlock(k, D, 'principles', 'tobe', 'vision', 'steering'), fieldBlock(k, D, 'principles', 'tobe', 'toBeProcess', 'observation'), fieldBlock(k, D, 'principles', 'tobe', 'hypotheses', 'comms')] };
  const v = k.process;
  const changed = v ? v.steps.filter((s) => s.change !== 'keep') : [];
  const changes: PkgSection = {
    id: 'changes', title: L({ ja: '工程ごとの変更（ECRS）', en: 'Changes per step (ECRS)' }),
    blocks: changed.length ? [{
      kind: 'table', head: ['ID', L({ ja: '工程', en: 'Step' }), L({ ja: '変更', en: 'Change' }), L({ ja: '内容', en: 'What' }), L({ ja: 'かかる日数の変化', en: 'Lead-time change' }), L({ ja: '工数の変化', en: 'Effort change' })],
      rows: changed.map((s) => {
        const d = stepDelta(s);
        const ev = s.toBeHypothesis ? 'hypothesis' as const : 'fact' as const;
        return [k.ids.get('PRC', s.id) ?? '—', k.text(s.name), { text: L(CHANGE_LABEL[s.change]!), evidence: ev }, k.text(s.note ?? undefined) || '—', { text: pct(k, d.lead), evidence: d.lead === null ? undefined : 'calc' }, { text: pct(k, d.effort), evidence: d.effort === null ? undefined : 'calc' }];
      }),
    }] : [k.gap(D, 'changes', { ja: 'To-Be で各工程をどう変えるか（なくす・統合・改善・新設）', en: 'What becomes of each step in the to-be (remove, combine, improve, new)' }, 'observation', WHERE.process, '/process', 'tobe')],
  };
  const compare: PkgSection = { id: 'compare', title: L({ ja: 'As-Is と To-Be の比較', en: 'As-is versus to-be' }), blocks: [] };
  if (v && v.hasToBe) {
    const [a, b] = PROC_STATES.map((s) => totals(v, s)) as [ReturnType<typeof totals>, ReturnType<typeof totals>];
    compare.blocks.push({
      kind: 'table', head: [L({ ja: '指標', en: 'Measure' }), 'As-Is', 'To-Be'],
      rows: [
        [L({ ja: '工程数', en: 'Steps' }), String(a.steps), String(b.steps)],
        [L({ ja: 'かかる時間', en: 'Lead time' }), hours(k, a.leadHours), { text: hours(k, b.leadHours), evidence: b.estimates ? 'hypothesis' : 'calc' }],
        [L({ ja: '月間工数', en: 'Effort/month' }), hours(k, a.effortHours), { text: hours(k, b.effortHours), evidence: b.estimates ? 'hypothesis' : 'calc' }],
        ['FTE', num(k, a.fte), num(k, b.fte)],
        [L({ ja: '月間人件費', en: 'Labour cost/month' }), yen(k, a.costJpy), yen(k, b.costJpy)],
        [L({ ja: '部門間の受け渡し', en: 'Hand-offs' }), String(a.handoffs), String(b.handoffs)],
      ],
    });
  } else {
    compare.blocks.push(k.gap(D, 'compare', { ja: 'To-Be の工程の数値（目標または仮説）', en: 'To-be figures per step (target or hypothesis)' }, 'observation', WHERE.process, '/process', 'tobe'));
  }
  // Target operating model: the report's ten views, each filled from the data that speaks to it.
  const ts = k.solutions.map((s) => ({ s, t: k.threadSolution(s.id) })).filter((x) => !!x.t);
  const ofType = (...types: string[]) => ts.filter((x) => types.includes(x.t!.type)).map((x) => `${k.ids.get('SOL', x.s.id)} ${k.text(x.s.name)}`);
  const external = v ? v.lanes.filter((l) => l.side === 'external').map((l) => k.text(l.name)) : [];
  const internalLanes = v ? v.lanes.filter((l) => l.side === 'internal').map((l) => k.text(l.name)) : [];
  const products = [...new Set(k.solutions.flatMap((s) => s.msProducts))];
  const catalog = k.ctx.catalog?.length ?? 0;
  const packCatalog = (k.ctx.pack.pack.extensions?.dataCatalog as { items?: unknown[] } | undefined)?.items?.length ?? 0;
  const raci = k.field('deliverable', 'raci');
  const removed = v ? v.steps.filter((s) => s.change === 'remove' || s.change === 'combine').length : 0;
  const tom: [Bi, string][] = [
    [{ ja: '戦略', en: 'Strategy' }, k.ctx.objectives.length || k.ctx.kpi.okrs.length ? L({ ja: `経営目標 ${k.ctx.objectives.length}・OKR ${k.ctx.kpi.okrs.length}`, en: `${k.ctx.objectives.length} objectives, ${k.ctx.kpi.okrs.length} OKRs` }) : ''],
    [{ ja: '顧客', en: 'Customer' }, external.join(', ')],
    [{ ja: 'プロセス', en: 'Process' }, changed.length ? L({ ja: `変更する工程 ${changed.length}（廃止・統合 ${removed}）`, en: `${changed.length} steps change (${removed} removed or combined)` }) : ''],
    [{ ja: '組織', en: 'Organization' }, [internalLanes.join(', '), raci ? L({ ja: 'RACI 記入済み', en: 'RACI written' }) : ''].filter(Boolean).join(' / ')],
    [{ ja: '人材', en: 'People' }, ofType('people').join(', ')],
    [{ ja: '技術', en: 'Technology' }, [...ofType('digital', 'prompt', 'agent'), ...(products.length ? [products.join(', ')] : [])].join(', ')],
    [{ ja: 'データ', en: 'Data' }, [catalog || packCatalog ? L({ ja: `データ辞書 ${catalog || packCatalog} 件`, en: `${catalog || packCatalog} data dictionary items` }) : '', k.field('solution', 'dataNeeds') ? L({ ja: '必要なデータを記入済み', en: 'Data needs written' }) : ''].filter(Boolean).join(' / ')],
    [{ ja: 'ガバナンス', en: 'Governance' }, [(k.ba?.decisions?.length ? L({ ja: `意思決定 ${k.ba.decisions.length}`, en: `${k.ba.decisions.length} decisions` }) : ''), (k.ba?.risks?.length ? L({ ja: `リスクと統制 ${k.ba.risks.length}`, en: `${k.ba.risks.length} risks with controls` }) : ''), raci ? 'RACI' : ''].filter(Boolean).join(' / ')],
    [{ ja: '成果指標', en: 'Performance' }, k.kpis.length ? L({ ja: `KPI ${k.kpis.length}（目標と期限あり ${k.kpis.filter((x) => x.target !== x.baseline && !!x.deadline).length}）`, en: `${k.kpis.length} KPIs (${k.kpis.filter((x) => x.target !== x.baseline && !!x.deadline).length} with target and deadline)` }) : ''],
    [{ ja: '調達・外部委託', en: 'Sourcing' }, ofType('partner').join(', ')],
  ];
  const missing = tom.filter(([, text]) => !text).map(([dim]) => L(dim));
  const tomSec: PkgSection = {
    id: 'tom', title: L({ ja: 'ターゲット・オペレーティング・モデル（10 の観点）', en: 'Target operating model (ten views)' }),
    blocks: [{ kind: 'table', head: [L({ ja: '観点', en: 'View' }), L({ ja: '現在のデータ', en: 'What the data says' }), L({ ja: '状態', en: 'State' })], rows: tom.map(([dim, text]): Cell[] => [L(dim), text || '—', text ? '✓' : { text: L({ ja: '未設計', en: 'Not designed' }), gap: true }]) }],
  };
  if (missing.length) tomSec.blocks.push(k.gap(D, 'tom', { ja: `TOM の未設計の観点: ${missing.join('、')}`, en: `TOM views not designed: ${missing.join(', ')}` }, 'org', WHERE.solution, stepRoute('solution'), 'tobe'));
  const gapSec: PkgSection = { id: 'gap', title: L({ ja: 'ギャップと成功の定義', en: 'Gap and definition of success' }), blocks: [fieldBlock(k, D, 'gap', 'tobe', 'gap', 'kpiActuals'), fieldBlock(k, D, 'gap', 'tobe', 'success', 'kpiActuals')] };
  return [principles, changes, compare, tomSec, gapSec];
}

/* ---------- 7. Initiative portfolio and business case ---------- */

export function portfolioBusinessCase(k: Kit): PkgSection[] {
  const L = k.L;
  const D: DocId = 'portfolioBusinessCase';
  const limit = paybackLimit(k.ctx.deliverables);
  const portfolio: PkgSection = {
    id: 'portfolio', title: L({ ja: '施策の組み合わせ', en: 'Initiative portfolio' }),
    blocks: k.solutions.length ? [{
      kind: 'table',
      head: ['ID', L({ ja: '施策', en: 'Initiative' }), L({ ja: '種類', en: 'Type' }), L({ ja: '選ぶ順序', en: 'Selection order' }), L({ ja: '課題', en: 'Issues' }), 'KPI', L({ ja: '実現性', en: 'Feasibility' }), L({ ja: '投資額', en: 'Investment' }), L({ ja: '年間効果', en: 'Annual benefit' }), L({ ja: '回収年数', en: 'Payback (years)' }), L({ ja: `判定（上限 ${limit} 年）`, en: `Verdict (limit ${limit} y)` })],
      rows: k.solutions.map((s) => {
        const pb = paybackYears(s, k.inits);
        const money = s.costJpy !== undefined && s.annualBenefitJpy !== undefined;
        return [
          k.ids.get('SOL', s.id) ?? '—', k.text(s.name), typeLabel(k, s.id), rungLabel(k, s.rung), k.ids.list('ISS', s.issueIds), k.ids.list('KPI', s.kpiIds), s.feasibility ? String(s.feasibility) : '—',
          { text: yen(k, s.costJpy), evidence: s.costJpy === undefined ? undefined : k.ev(s) }, { text: yen(k, s.annualBenefitJpy), evidence: s.annualBenefitJpy === undefined ? undefined : k.ev(s) },
          { text: pb === null || !Number.isFinite(pb) ? '—' : k.fmt.number(pb), evidence: pb === null ? undefined : 'calc' },
          !money ? { text: L({ ja: '費用・効果が未確認', en: 'Cost/benefit unknown' }), gap: true } : pb !== null && pb <= limit ? L({ ja: '✓ 上限内', en: '✓ within' }) : L({ ja: '✕ 上限超え', en: '✕ over' }),
        ];
      }),
    }] : [k.gap(D, 'portfolio', { ja: '課題に結び付く施策の候補', en: 'Initiative candidates tied to the issues' }, 'comms', WHERE.solution, stepRoute('solution'), 'solution')],
  };
  const unpriced = k.solutions.filter((s) => s.costJpy === undefined || s.annualBenefitJpy === undefined);
  if (unpriced.length) portfolio.blocks.push(k.gap(D, 'portfolio', { ja: `投資額と年間効果（${unpriced.map((s) => k.ids.get('SOL', s.id)).join(', ')}）`, en: `Investment and annual benefit (${unpriced.map((s) => k.ids.get('SOL', s.id)).join(', ')})` }, 'budget', WHERE.relations, '/relations', 'solution'));
  const ladders = ladderRows(k.ctx).filter((r) => !!k.get(r.issueId));
  const alternatives: PkgSection = {
    id: 'alternatives', title: L({ ja: '課題ごとの選択肢（採用・不採用を比べられるか）', en: 'Options per issue (can adoption be compared with rejection)' }),
    blocks: ladders.length ? [{
      kind: 'table', head: ['ID', L({ ja: '課題', en: 'Issue' }), L({ ja: '候補', en: 'Candidates' }), L({ ja: '推奨', en: 'Recommended' }), L({ ja: '「業務をなくす」を検討', en: '"Eliminate" considered' }), L({ ja: '選択肢 2 つ以上', en: '2+ options' })],
      rows: ladders.map((r) => {
        const cands = r.candidates.filter((c) => !!k.get(c.id));
        return [k.ids.get('ISS', r.issueId) ?? '—', k.name(r.issueId), k.ids.list('SOL', cands.map((c) => c.id)), r.recommendedId ? k.ids.get('SOL', r.recommendedId) ?? '—' : '—', r.eliminateConsidered ? '✓' : '✕', cands.length >= 2 ? '✓' : '✕'];
      }),
    }] : [k.gap(D, 'alternatives', { ja: '追求する課題（課題の見極め）', en: 'Pursued issues (issue qualification)' }, 'steering', WHERE.qualify, stepRoute('asis'), 'solution')],
  };
  const sims = k.thread.sims.filter((s) => k.kpis.some((x) => x.id === s.kpiId));
  const kpiSim: PkgSection = {
    id: 'kpiSim', title: L({ ja: 'KPI への効果の見込み（10 回に 8 回はこの範囲）', en: 'Expected effect on the KPIs (P10–P90)' }),
    blocks: sims.length ? [{
      kind: 'table', head: ['KPI', L({ ja: '目標', en: 'Target' }), L({ ja: '低め', en: 'P10' }), L({ ja: '真ん中', en: 'P50' }), L({ ja: '高め', en: 'P90' }), L({ ja: '達成確率', en: 'Probability' }), L({ ja: '施策', en: 'Initiatives' })],
      rows: sims.map((s) => {
        const def = k.kpis.find((x) => x.id === s.kpiId)!;
        return [`${k.ids.get('KPI', s.kpiId)} ${k.text(def.name)}`, num(k, def.target), { text: num(k, s.p10), evidence: 'calc' }, { text: num(k, s.p50), evidence: 'calc' }, { text: num(k, s.p90), evidence: 'calc' }, { text: pct(k, s.probability), evidence: 'calc' }, k.ids.list('SOL', s.solutions)];
      }),
    }] : [k.gap(D, 'kpiSim', { ja: '施策ごとの KPI への貢献（量 × 1 単位の効果 × 立ち上がり、3 点見積り）', en: 'Each initiative\'s contribution to a KPI (amount × effect per unit × ramp, three-point)' }, 'kpiActuals', WHERE.solution, stepRoute('solution'), 'solution')],
  };
  const out = k.issues.filter((i) => k.ctx.deliverables.qualifications?.[i.id] && k.ctx.deliverables.qualifications[i.id]!.verdict !== 'pursue');
  const uncovered = k.pursued.filter((i) => !k.solutions.some((s) => s.issueIds.includes(i.id)));
  const nonInvest: PkgSection = {
    id: 'nonInvest', title: L({ ja: '投資しない領域', en: 'Areas not funded' }),
    blocks: [{
      kind: 'list', items: [
        ...out.map((i) => ({ text: `${k.ids.get('ISS', i.id)} ${k.text(i.name)} — ${k.ctx.deliverables.qualifications![i.id]!.reason}`, evidence: 'fact' as const })),
        ...uncovered.map((i) => ({ text: L({ ja: `${k.ids.get('ISS', i.id)} ${k.text(i.name)} — 施策の候補がまだありません`, en: `${k.ids.get('ISS', i.id)} ${k.text(i.name)} — no initiative yet` }), evidence: 'toConfirm' as const })),
      ],
    }],
  };
  if (!out.length && !uncovered.length) nonInvest.blocks = [{ kind: 'para', text: L({ ja: '「今はしない」「しない」と判断した課題はまだありません。投資しない判断も記録してください（課題の見極め）。', en: 'No issue has been judged "not now" or "no" yet. Record the decision not to invest too (issue qualification).' }), evidence: 'toConfirm' }];
  const priced = k.solutions.filter((s) => s.costJpy !== undefined && s.annualBenefitJpy !== undefined);
  const cost = priced.reduce((a, s) => a + s.costJpy!, 0);
  const benefit = priced.reduce((a, s) => a + s.annualBenefitJpy!, 0);
  const financials: PkgSection = {
    id: 'financials', title: L({ ja: '投資判断の数値', en: 'Investment figures' }),
    blocks: [
      {
        kind: 'stats', items: [
          { label: L({ ja: '投資額の合計（判明分）', en: 'Total investment (known)' }), value: yen(k, priced.length ? cost : null), evidence: 'calc' },
          { label: L({ ja: '年間効果の合計（判明分）', en: 'Total annual benefit (known)' }), value: yen(k, priced.length ? benefit : null), evidence: 'calc' },
          { label: L({ ja: '単純回収年数（合計）', en: 'Simple payback (total)' }), value: priced.length && benefit > 0 ? k.fmt.number(cost / benefit) : '—', evidence: 'calc' },
          { label: L({ ja: '3 年の純効果（割引なし）', en: '3-year net benefit (undiscounted)' }), value: yen(k, priced.length ? benefit * 3 - cost : null), evidence: 'calc' },
          { label: L({ ja: '費用・効果が未確認の施策', en: 'Initiatives without cost/benefit' }), value: String(k.solutions.length - priced.length), evidence: 'calc' },
        ],
      },
      fieldBlock(k, D, 'financials', 'deliverable', 'businessCase', 'budget'),
      k.gap(D, 'financials', { ja: '求める利回り（割引率）・評価期間・前提を動かす幅（正味のもうけ＝NPV と、もうけが 0 になる利回り＝IRR を計算するため）', en: 'Discount rate, horizon and sensitivity assumptions (to compute NPV and IRR)' }, 'budget', FINANCE, stepRoute('deliverable'), 'deliverable'),
    ],
  };
  return [portfolio, alternatives, kpiSim, nonInvest, financials];
}

/* ---------- 8. Roadmap, KPI and governance ---------- */

const ORIGIN_LABEL: Record<string, Bi> = { customerDefined: { ja: '顧客の定義', en: 'Customer-defined' }, companyAnchor: { ja: '会社の目標', en: 'Company objective' }, proposed: { ja: '定義案（仮説）', en: 'Proposed definition (hypothesis)' } };

export function roadmapKpiGovernance(k: Kit): PkgSection[] {
  const L = k.L;
  const D: DocId = 'roadmapKpiGovernance';
  const ownerOf = (ownerId: string | undefined, ownerRole: Parameters<Kit['text']>[0]) => {
    const p = ownerId ? k.get(ownerId) : undefined;
    return p?.kind === 'person' ? k.text(p.role) : k.text(ownerRole) || '';
  };
  const noOwner = k.inits.filter((i) => !ownerOf(i.ownerId, i.ownerRole));
  const roadmap: PkgSection = {
    id: 'roadmap', title: L({ ja: 'ロードマップ', en: 'Roadmap' }),
    blocks: k.inits.length ? [{
      kind: 'table', head: ['ID', L({ ja: '項目', en: 'Item' }), L({ ja: '施策', en: 'Initiative' }), L({ ja: '開始', en: 'Start' }), L({ ja: '終了', en: 'End' }), L({ ja: '進捗', en: 'Progress' }), L({ ja: '責任（役割）', en: 'Accountable (role)' }), L({ ja: '依存', en: 'Depends on' })],
      rows: [...k.inits].sort((a, b) => a.start.localeCompare(b.start)).map((i) => [k.ids.get('INI', i.id) ?? '—', k.text(i.name), k.ids.get('SOL', i.solutionId) ?? '—', i.start, i.end, pct(k, i.progress), ownerOf(i.ownerId, i.ownerRole) || { text: '—', gap: true }, k.ids.list('INI', i.dependsOn)]),
    }, fieldBlock(k, D, 'roadmap', 'deliverable', 'roadmap', 'steering')] : [fieldBlock(k, D, 'roadmap', 'deliverable', 'roadmap', 'steering')],
  };
  if (noOwner.length) roadmap.blocks.push(k.gap(D, 'roadmap', { ja: `責任者の役割（${noOwner.map((i) => k.ids.get('INI', i.id)).join(', ')}）`, en: `Accountable role (${noOwner.map((i) => k.ids.get('INI', i.id)).join(', ')})` }, 'org', WHERE.relations, '/relations', 'deliverable'));
  const kpis: PkgSection = {
    id: 'kpis', title: L({ ja: 'KPI（基準値・目標・出典）', en: 'KPIs (baseline, target, source)' }),
    blocks: k.kpis.length ? [{
      kind: 'table', head: ['ID', 'KPI', L({ ja: '単位', en: 'Unit' }), L({ ja: '基準値', en: 'Baseline' }), L({ ja: '現在', en: 'Current' }), L({ ja: '目標', en: 'Target' }), L({ ja: '期限', en: 'Deadline' }), L({ ja: '出どころ', en: 'Origin' }), L({ ja: '出典数', en: 'Sources' })],
      rows: k.kpis.map((x) => {
        const ev = x.origin === 'proposed' && !x.reviewedAt ? 'hypothesis' as const : (x.sourceIds?.length ?? 0) > 0 || x.origin === 'customerDefined' ? 'fact' as const : 'toConfirm' as const;
        return [k.ids.get('KPI', x.id) ?? '—', k.text(x.name), k.text(x.unit), { text: num(k, x.baseline), evidence: ev }, { text: num(k, x.current), evidence: ev }, { text: num(k, x.target), evidence: ev }, x.deadline || '—', x.origin ? L(ORIGIN_LABEL[x.origin]!) : '—', String(x.sourceIds?.length ?? 0)];
      }),
    }] : [k.gap(D, 'kpis', { ja: 'Project の KPI（基準値・目標・期限・出典）', en: 'Project KPIs (baseline, target, deadline, source)' }, 'kpiActuals', WHERE.kpi, '/analysis', 'kpi')],
  };
  const kpiDefs: PkgSection = { id: 'kpiDefs', title: L({ ja: 'KPI の定義（算式・データ源・頻度・責任）', en: 'KPI definitions (formula, data source, frequency, owner)' }), blocks: ['kpiTree', 'formula', 'dataSource', 'frequency', 'owner'].map((id) => fieldBlock(k, D, 'kpiDefs', 'kpi', id, id === 'dataSource' ? 'transactions' : id === 'owner' ? 'org' : 'kpiActuals')) };
  const decisions: Cell[][] = [
    ...(k.ba?.decisions ?? []).map((d) => [k.ids.get('DEC', d.id) ?? '—', k.text(d.question), k.text(d.deciderRole), d.due ?? '—', joinTexts(k, d.options), d.status === 'decided' ? `${L({ ja: '決定', en: 'Decided' })}: ${k.text(d.outcome) || '—'}` : L({ ja: '未決', en: 'Open' })]),
    ...k.pursued.flatMap((i) => {
      const f = k.ctx.deliverables.framings?.[i.id];
      return f ? [[k.ids.get('DEC', `framing:${i.id}`) ?? '—', f.question, f.owner, '—', '—', `${L({ ja: '仮説', en: 'Hypothesis' })}: ${f.hypothesis}`]] : [];
    }),
  ];
  const handoffs = k.ctx.deliverables.handoffs ?? {};
  const governance: PkgSection = {
    id: 'governance', title: L({ ja: 'ガバナンス（意思決定・責任分担・承認）', en: 'Governance (decisions, responsibilities, approvals)' }),
    blocks: [
      decisions.length ? { kind: 'table', head: ['ID', L({ ja: '決めること', en: 'Decision' }), L({ ja: '決める役割', en: 'Decided by' }), L({ ja: '期限', en: 'Due' }), L({ ja: '選択肢', en: 'Options' }), L({ ja: '状態', en: 'State' })], rows: decisions }
        : k.gap(D, 'governance', { ja: '意思決定の一覧（問い・決める役割・期限・選択肢）', en: 'Decision log (question, deciding role, due date, options)' }, 'steering', WHERE.ba, '/bizanalysis?tab=decisions', 'deliverable'),
      fieldBlock(k, D, 'governance', 'deliverable', 'raci', 'org'),
      fieldBlock(k, D, 'governance', 'deliverable', 'ask', 'steering'),
      { kind: 'table', head: [L({ ja: 'ステップ', en: 'Step' }), L({ ja: '人の確認（引き継ぎ）', en: 'Person\'s confirmation (hand-off)' })], rows: IMPROVEMENT_STEPS.map((s) => [tr(k, `proj.step.${s}`), handoffs[s] ? { text: `${handoffs[s]!.at.slice(0, 10)} ${handoffs[s]!.by}`, evidence: 'fact' } : { text: L({ ja: '未確認', en: 'Not confirmed' }), gap: true }]) },
    ],
  };
  const risks = k.ba?.risks ?? [];
  const riskSec: PkgSection = {
    id: 'risks', title: L({ ja: 'リスクと統制（Risk and Control Matrix）', en: 'Risk and control matrix' }),
    blocks: risks.length ? [{
      kind: 'table', head: ['ID', L({ ja: 'リスク', en: 'Risk' }), L({ ja: '区分', en: 'Category' }), L({ ja: '発生可能性 × 影響', en: 'Likelihood × impact' }), L({ ja: '統制（種類・テスト）', en: 'Controls (type, test)' }), L({ ja: '責任（役割）', en: 'Owner (role)' }), L({ ja: '残余', en: 'Residual' }), L({ ja: '対象', en: 'Applies to' })],
      rows: risks.map((r): Cell[] => [k.ids.get('RSK', r.id) ?? '—', k.text(r.title), L(RISK_LABEL[r.category]!), r.likelihood && r.impact ? { text: `${r.likelihood} × ${r.impact} = ${r.likelihood * r.impact}`, evidence: 'fact' } : { text: L({ ja: '未評価', en: 'Not rated' }), gap: true }, r.controls.length ? r.controls.map((c) => `${k.text(c.name)}${c.type ? `（${c.type}）` : ''}${c.test ? ` — ${k.L({ ja: 'テスト', en: 'test' })}: ${k.text(c.test)}` : ''}`).join(' / ') : { text: L({ ja: '統制なし', en: 'No control' }), gap: true }, k.text(r.ownerRole) || '—', r.residual ? String(r.residual) : '—', [k.ids.list('PRC', r.stageIds ?? []), k.ids.list('SOL', r.solutionIds ?? [])].filter((x) => x !== '—').join(' / ') || '—']),
    }] : [fieldBlock(k, D, 'risks', 'deliverable', 'risks', 'voc'), k.gap(D, 'risks', { ja: 'リスクごとの統制・テスト・責任・残余リスク（RCM）', en: 'Controls, tests, owner and residual risk per risk (RCM)' }, 'voc', WHERE.ba, '/bizanalysis?tab=risks', 'deliverable')],
  };
  const peopleSolutions = k.solutions.filter((s) => k.threadSolution(s.id)?.type === 'people');
  const change: PkgSection = {
    id: 'change', title: L({ ja: '変革の定着（Change management）', en: 'Change management' }),
    blocks: peopleSolutions.length ? [{ kind: 'list', items: peopleSolutions.map((s) => ({ text: `${k.ids.get('SOL', s.id)} ${k.text(s.name)} — ${L({ ja: '成果物: 変革計画（ステップ 5）', en: 'deliverable: change plan (step 5)' })}`, evidence: k.ev(s) })) }]
      : [k.gap(D, 'change', { ja: '定着の施策（利害関係者・定着の 5 段階（ADKAR）・教育・抵抗への対応）。人・組織の種類の施策として登録', en: 'Adoption initiatives (stakeholders, ADKAR, training, resistance), registered as a people/organisation initiative' }, 'org', WHERE.solution, stepRoute('solution'), 'deliverable')],
  };
  return [roadmap, kpis, kpiDefs, governance, riskSec, adkarSection(k, D) ?? change];
}
