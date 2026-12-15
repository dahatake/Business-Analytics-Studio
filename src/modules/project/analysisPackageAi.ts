import type { EntityOf } from '../../data/schema.ts';
import { buildSolutionDoc } from './solutionDocs.ts';
import { paybackLimit, paybackYears } from './deliverables.ts';
import { RISK_LABEL } from './analysisPackageFacts.ts';
import { rungLabel, typeLabel } from './analysisPackageDesign.ts';
import { stepRoute, WHERE, type Kit } from './analysisPackageKit.ts';
import { TO_FILL_MARK, type Bi, type Cell, type DocId, type Evidence, type PkgSection } from './analysisPackageModel.ts';

const yen = (k: Kit, v: number | null | undefined) => (v === null || v === undefined ? '—' : k.fmt.yen(Math.round(v)));
const num = (k: Kit, v: number | null | undefined) => (v === null || v === undefined ? '—' : k.fmt.number(v));
const clip = (s: string, n = 80) => {
  const line = s.split('\n').map((x) => x.replace(/^[-*#\s]+/, '').trim()).find(Boolean) ?? '';
  return line.length > n ? `${line.slice(0, n)}…` : line;
};
const missingCell = (k: Kit): Cell => ({ text: k.L(TO_FILL_MARK), gap: true });

/** The sections of the solution's own specification (the same document the requirements bundle exports). */
function specSections(k: Kit, s: EntityOf<'solution'>): Map<string, { text: string; open: boolean }> {
  const ts = k.threadSolution(s.id);
  if (!ts) return new Map();
  const doc = buildSolutionDoc(s, ts, k.thread, k.ctx, k.lang);
  return new Map(doc.sections.map((x) => [x.id, { text: x.text, open: x.open }]));
}

const areaOf = (k: Kit, solutionId: string) => (k.aiPlatform?.areas ?? []).find((a) => a.solutionIds.includes(solutionId));
const checkMet = (k: Kit, solutionId: string, id: string) => !!areaOf(k, solutionId)?.checks.some((c) => c.id === id && c.met);
const capLevel = (k: Kit, id: string) => k.aiPlatform?.capabilities.find((c) => c.id === id)?.level;
const aiRisks = (k: Kit) => (k.ba?.risks ?? []).filter((r) => r.category === 'ai' || r.category === 'privacy' || r.category === 'security' || (r.solutionIds ?? []).some((id) => k.aiSolutions.some((s) => s.id === id)));
const APPROACH: Record<string, Bi> = { adoption: { ja: '現行業務に組み込む（Adoption）', en: 'Embed in today\'s process (adoption)' }, first: { ja: 'AI 前提で再設計（AI First）', en: 'Redesign with AI as a premise (AI first)' } };

/* ---------- 9. AI opportunity and alternatives ---------- */

export function aiOpportunity(k: Kit): PkgSection[] {
  const L = k.L;
  const D: DocId = 'aiOpportunity';
  const inventory: PkgSection = {
    id: 'inventory', title: L({ ja: 'AI ユースケース一覧', en: 'AI use-case inventory' }),
    blocks: [{
      kind: 'table', head: ['ID', 'SOL', L({ ja: 'ユースケース', en: 'Use case' }), L({ ja: '種類', en: 'Type' }), L({ ja: 'AI の使い方', en: 'AI approach' }), L({ ja: '選ぶ順序', en: 'Selection order' }), L({ ja: '課題', en: 'Issues' }), L({ ja: '対象工程', en: 'Process steps' })],
      rows: k.aiSolutions.map((s) => {
        const a = k.ctx.strategy.approaches?.[s.id]?.approach ?? areaOf(k, s.id)?.approach;
        return [k.ids.get('AI', s.id) ?? '—', k.ids.get('SOL', s.id) ?? '—', k.text(s.name), typeLabel(k, s.id), a ? L(APPROACH[a]!) : '—', rungLabel(k, s.rung), k.ids.list('ISS', s.issueIds), k.ids.list('PRC', k.solutionStages(s.id))];
      }),
    }],
  };
  // The report's order of options: remove, simplify, standardise, rules, RPA/workflow, then generative AI and agents.
  const earlier = ['eliminate', 'simplify', 'mechanism', 'buy'] as const;
  const alternatives: PkgSection = {
    id: 'alternatives', title: L({ ja: 'AI より前の選択肢（なくす → 簡素化・標準化 → ルール → 既製品）', en: 'Options before AI (remove → simplify/standardise → rules → buy)' }),
    blocks: [{
      kind: 'table', head: ['ID', ...earlier.map((r) => rungLabel(k, r)), L({ ja: 'この案の段と理由', en: 'This option\'s rung and reason' })],
      rows: k.aiSolutions.map((s) => {
        const others = k.solutions.filter((o) => o.id !== s.id && o.issueIds.some((id) => s.issueIds.includes(id)));
        return [
          k.ids.get('AI', s.id) ?? '—',
          ...earlier.map((r) => k.ids.list('SOL', others.filter((o) => o.rung === r).map((o) => o.id))),
          s.rungReason ? { text: `${rungLabel(k, s.rung)}: ${clip(k.text(s.rungReason), 120)}`, evidence: k.ev(s) } : missingCell(k),
        ];
      }),
    }],
  };
  const noReason = k.aiSolutions.filter((s) => !s.rungReason);
  if (noReason.length) alternatives.blocks.push(k.gap(D, 'alternatives', { ja: `なぜ業務をなくす・簡素化・ルール化ではなく AI なのか（${noReason.map((s) => k.ids.get('AI', s.id)).join(', ')}）`, en: `Why AI rather than removing, simplifying or rules (${noReason.map((s) => k.ids.get('AI', s.id)).join(', ')})` }, 'observation', WHERE.solution, stepRoute('solution'), 'solution'));
  const head = ['ID', 'Business Value', 'Process Readiness', 'Data Readiness', 'Technical Feasibility', 'Risk', 'Human Oversight', 'Adoption', 'Economics'];
  const missingBy: string[] = [];
  const rows = k.aiSolutions.map((s): Cell[] => {
    const spec = specSections(k, s);
    const stages = k.solutionStages(s.id).map((id) => k.process?.byId.get(id)).filter((x) => !!x);
    const volume = stages.reduce((a, st) => a + (st!.asIs?.volume ?? 0), 0);
    const contributions = k.ctx.strategy.contributions.filter((c) => c.solutionId === s.id);
    const risks = (k.ba?.risks ?? []).filter((r) => r.solutionIds?.includes(s.id));
    const pb = paybackYears(s, k.inits);
    const dataOk = checkMet(k, s.id, 'dataProduct') || checkMet(k, s.id, 'grounded') || (spec.get('dataReq') && !spec.get('dataReq')!.open) || !!k.field('solution', 'dataNeeds');
    const hitlOk = checkMet(k, s.id, 'hitl') || (spec.get('roleSplit') && !spec.get('roleSplit')!.open) || (spec.get('reviewProcedure') && !spec.get('reviewProcedure')!.open);
    const cells: (Cell | null)[] = [
      s.annualBenefitJpy !== undefined ? { text: yen(k, s.annualBenefitJpy), evidence: k.ev(s) } : contributions.length ? { text: L({ ja: `KPI への貢献 ${contributions.length}`, en: `${contributions.length} KPI contributions` }), evidence: 'estimate' } : null,
      stages.length ? { text: L({ ja: `工程 ${stages.length}・${num(k, volume)} 件/月`, en: `${stages.length} steps, ${num(k, volume)} items/month` }), evidence: 'calc' } : null,
      dataOk ? { text: L({ ja: '必要なデータを特定済み', en: 'Data identified' }), evidence: 'fact' } : null,
      s.feasibility ? { text: `${s.feasibility}/5${s.feasibilityReason ? ` — ${clip(k.text(s.feasibilityReason), 60)}` : ''}`, evidence: k.ev(s) } : null,
      risks.length ? { text: L({ ja: `リスク ${risks.length}（最大 ${Math.max(0, ...risks.map((r) => (r.likelihood ?? 0) * (r.impact ?? 0))) || '未評価'}）`, en: `${risks.length} risks (max ${Math.max(0, ...risks.map((r) => (r.likelihood ?? 0) * (r.impact ?? 0))) || 'not rated'})` }), evidence: 'fact' } : null,
      hitlOk ? { text: L({ ja: '人の確認点あり', en: 'Human checkpoints set' }), evidence: 'fact' } : null,
      checkMet(k, s.id, 'adoption') ? { text: L({ ja: '日常で利用', en: 'Used daily' }), evidence: 'fact' } : (k.threadSolution(s.id)?.useCaseIds.length ? { text: L({ ja: `ユースケース ${k.threadSolution(s.id)!.useCaseIds.length}`, en: `${k.threadSolution(s.id)!.useCaseIds.length} use cases` }), evidence: 'fact' } : null),
      s.costJpy !== undefined ? { text: `${yen(k, s.costJpy)}${pb !== null && Number.isFinite(pb) ? ` / ${k.fmt.number(pb)}${L({ ja: '年', en: ' y' })}` : ''}`, evidence: k.ev(s) } : null,
    ];
    const missing = cells.map((c, i) => (c ? null : head[i + 1]!)).filter((x): x is string => !!x);
    if (missing.length) missingBy.push(`${k.ids.get('AI', s.id)}: ${missing.join(', ')}`);
    return [k.ids.get('AI', s.id) ?? '—', ...cells.map((c) => c ?? missingCell(k))];
  });
  const scoring: PkgSection = { id: 'scoring', title: L({ ja: 'AI 機会の評価（8 区分）', en: 'AI opportunity assessment (eight categories)' }), blocks: [{ kind: 'table', head, rows }] };
  if (missingBy.length) scoring.blocks.push(k.gap(D, 'scoring', { ja: `評価の不足: ${missingBy.join(' / ')}`, en: `Missing assessments: ${missingBy.join(' / ')}` }, 'volumes', WHERE.solution, stepRoute('solution'), 'solution'));
  return [inventory, alternatives, scoring];
}

/* ---------- 10. AI risk and human oversight ---------- */

export function aiRiskOversight(k: Kit): PkgSection[] {
  const L = k.L;
  const D: DocId = 'aiRiskOversight';
  const risks = aiRisks(k);
  const riskSec: PkgSection = {
    id: 'risks', title: L({ ja: 'AI のリスクと統制', en: 'AI risks and controls' }),
    blocks: risks.length ? [{
      kind: 'table', head: ['ID', L({ ja: 'リスク', en: 'Risk' }), L({ ja: '区分', en: 'Category' }), L({ ja: '発生可能性 × 影響', en: 'Likelihood × impact' }), L({ ja: '統制', en: 'Controls' }), L({ ja: '責任（役割）', en: 'Owner (role)' }), L({ ja: '残余', en: 'Residual' })],
      rows: risks.map((r): Cell[] => [k.ids.get('RSK', r.id) ?? '—', k.text(r.title), L(RISK_LABEL[r.category]!), r.likelihood && r.impact ? `${r.likelihood} × ${r.impact}` : missingCell(k), r.controls.length ? r.controls.map((c) => k.text(c.name)).join(' / ') : missingCell(k), k.text(r.ownerRole) || '—', r.residual ? String(r.residual) : '—']),
    }] : [k.gap(D, 'risks', { ja: 'AI ユースケースのリスク（安全・法令・プライバシー・バイアス）と統制', en: 'Risks of the AI use cases (safety, law, privacy, bias) and their controls' }, 'rules', WHERE.ba, '/bizanalysis?tab=risks', 'solution')],
  };
  const policies = k.evidenceItems.filter((e) => e.kind === 'aiPolicy' || e.kind === 'privacy' || e.kind === 'security');
  const specs = new Map(k.aiSolutions.map((s) => [s.id, specSections(k, s)]));
  const filled = (id: string) => [...specs.values()].some((m) => m.get(id) && !m.get(id)!.open);
  const nist: [string, Bi, boolean][] = [
    ['Govern', { ja: `AI の方針・規程 ${policies.length} 件、推進体制（CoE）レベル ${capLevel(k, 'coe') ?? '—'}`, en: `${policies.length} AI policies and rules, CoE level ${capLevel(k, 'coe') ?? '—'}` }, policies.length > 0 || (capLevel(k, 'coe') ?? 0) > 0],
    ['Map', { ja: `工程に対応づいた AI ユースケース ${k.aiSolutions.filter((s) => k.solutionStages(s.id).length).length}/${k.aiSolutions.length}`, en: `${k.aiSolutions.filter((s) => k.solutionStages(s.id).length).length}/${k.aiSolutions.length} AI use cases mapped to process steps` }, k.aiSolutions.some((s) => k.solutionStages(s.id).length > 0)],
    ['Measure', { ja: `評価・観測のレベル ${capLevel(k, 'evals') ?? '—'}、評価結果 ${(k.aiPlatform?.areas ?? []).reduce((a, x) => a + x.evaluations.length, 0)} 件、評価方法の記入 ${filled('promptEval') || filled('evaluation') ? 'あり' : 'なし'}`, en: `Evaluation level ${capLevel(k, 'evals') ?? '—'}, ${(k.aiPlatform?.areas ?? []).reduce((a, x) => a + x.evaluations.length, 0)} results, evaluation method ${filled('promptEval') || filled('evaluation') ? 'written' : 'not written'}` }, filled('promptEval') || filled('evaluation') || (capLevel(k, 'evals') ?? 0) > 0],
    ['Manage', { ja: `統制のある AI リスク ${risks.filter((r) => r.controls.length).length}/${risks.length}、監視・代替手段の記入 ${filled('monitoring') || filled('fallback') ? 'あり' : 'なし'}`, en: `${risks.filter((r) => r.controls.length).length}/${risks.length} AI risks with controls, monitoring/fallback ${filled('monitoring') || filled('fallback') ? 'written' : 'not written'}` }, risks.some((r) => r.controls.length > 0) || filled('monitoring') || filled('fallback')],
  ];
  const nistSec: PkgSection = {
    id: 'nist', title: 'NIST AI RMF',
    blocks: [{ kind: 'table', head: [L({ ja: '機能', en: 'Function' }), L({ ja: 'データ', en: 'Data' }), L({ ja: '状態', en: 'State' })], rows: nist.map(([fn, text, ok]): Cell[] => [fn, L(text), ok ? '✓' : missingCell(k)]) }],
  };
  const notMet = nist.filter(([, , ok]) => !ok).map(([fn]) => fn);
  if (notMet.length) nistSec.blocks.push(k.gap(D, 'nist', { ja: `NIST AI RMF の未対応の機能: ${notMet.join(', ')}`, en: `NIST AI RMF functions not covered: ${notMet.join(', ')}` }, 'rules', WHERE.solution, stepRoute('solution'), 'solution'));
  const OVERSIGHT: Record<string, string[]> = { prompt: ['reviewProcedure', 'acceptance'], agent: ['roleSplit', 'uncertainty', 'fallback', 'monitoring'], digital: ['acceptance', 'risks'] };
  const label = (id: string): Bi => ({ ja: ({ reviewProcedure: '確認の手順', acceptance: '受入基準', risks: 'リスクと対策', roleSplit: '人と AI の役割分担', uncertainty: '不確かなときの扱い', fallback: '代替手段', monitoring: '監視' } as Record<string, string>)[id] ?? id, en: ({ reviewProcedure: 'Review procedure', acceptance: 'Acceptance', risks: 'Risks and mitigations', roleSplit: 'Human/AI split', uncertainty: 'Uncertainty handling', fallback: 'Fallback', monitoring: 'Monitoring' } as Record<string, string>)[id] ?? id });
  const openBy: string[] = [];
  const hitlRows = k.aiSolutions.flatMap((s) => {
    const type = k.threadSolution(s.id)?.type;
    const ids = OVERSIGHT[type ?? ''] ?? OVERSIGHT.agent!;
    const spec = specs.get(s.id)!;
    const open = ids.filter((id) => !spec.get(id) || spec.get(id)!.open);
    if (open.length) openBy.push(`${k.ids.get('AI', s.id)}: ${open.map((id) => L(label(id))).join(', ')}`);
    return ids.map((id): Cell[] => {
      const sec = spec.get(id);
      return [k.ids.get('AI', s.id) ?? '—', L(label(id)), sec && !sec.open ? { text: clip(sec.text, 100), evidence: 'fact' } : missingCell(k)];
    });
  });
  const hitl: PkgSection = {
    id: 'hitl', title: L({ ja: '人と AI の責任分担（Human-in-the-loop）', en: 'Human–AI responsibility (human in the loop)' }),
    blocks: [{ kind: 'table', head: ['ID', L({ ja: '項目', en: 'Item' }), L({ ja: '内容（仕様書の節）', en: 'Content (specification section)' })], rows: hitlRows }],
  };
  if (openBy.length) hitl.blocks.push(k.gap(D, 'hitl', { ja: `人が保持する判断・承認と、AI 停止時の代替（${openBy.join(' / ')}）`, en: `Judgements and approvals people keep, and the fallback when AI stops (${openBy.join(' / ')})` }, 'rules', WHERE.solution, stepRoute('deliverable'), 'solution'));
  const policySec: PkgSection = {
    id: 'policy', title: L({ ja: '守るべき方針・規程', en: 'Policies and rules to follow' }),
    blocks: policies.length ? [{ kind: 'list', items: policies.map((p) => ({ text: `${k.text(p.title)} — ${clip(k.text(p.summary), 120)}`, evidence: 'fact' as const })) }]
      : [k.gap(D, 'policy', { ja: 'AI 利用方針・プライバシー・セキュリティの規程', en: 'AI use policy, privacy and security rules' }, 'rules', WHERE.pack, '/data', 'solution')],
  };
  return [riskSec, nistSec, hitl, policySec];
}

/* ---------- 11. PoC evaluation and benefits realisation ---------- */

const BASIS_EVIDENCE: Record<string, Evidence> = { measured: 'fact', benchmark: 'estimate', expert: 'estimate', assumption: 'hypothesis' };
const BASIS_LABEL: Record<string, Bi> = { measured: { ja: '実測', en: 'Measured' }, benchmark: { ja: 'ベンチマーク', en: 'Benchmark' }, expert: { ja: '専門家の見積り', en: 'Expert estimate' }, assumption: { ja: '仮定', en: 'Assumption' } };

export function pocBenefits(k: Kit): PkgSection[] {
  const L = k.L;
  const D: DocId = 'pocBenefits';
  const noFalsifier: string[] = [];
  const poc: PkgSection = {
    id: 'poc', title: L({ ja: 'PoC の設計（仮説・間違いと分かる条件・評価指標・判定基準）', en: 'PoC design (hypothesis, falsifier, metric, criteria)' }),
    blocks: [{
      kind: 'table', head: ['ID', L({ ja: '仮説', en: 'Hypothesis' }), L({ ja: '間違いと分かる条件（中止の条件）', en: 'Falsifier (stop condition)' }), L({ ja: '評価指標', en: 'Metric' }), L({ ja: '基準値 → 目標', en: 'Baseline → target' }), L({ ja: '判定の基準（仕様書）', en: 'Criteria (specification)' })],
      rows: k.aiSolutions.map((s): Cell[] => {
        const f = s.issueIds.map((id) => k.ctx.deliverables.framings?.[id]).find((x) => !!x);
        if (!f) noFalsifier.push(k.ids.get('AI', s.id) ?? s.id);
        const kpi = k.kpis.find((x) => s.kpiIds.includes(x.id) || k.ctx.strategy.contributions.some((c) => c.solutionId === s.id && c.kpiId === x.id));
        const evals = areaOf(k, s.id)?.evaluations ?? [];
        const spec = specSections(k, s);
        const crit = spec.get('promptEval') ?? spec.get('evaluation');
        return [
          k.ids.get('AI', s.id) ?? '—',
          f ? { text: f.hypothesis, evidence: 'hypothesis' } : missingCell(k),
          f ? f.falsifier : missingCell(k),
          evals.length ? k.text(evals[evals.length - 1]!.metric) : kpi ? `${k.ids.get('KPI', kpi.id)} ${k.text(kpi.name)}` : missingCell(k),
          kpi ? `${num(k, kpi.baseline)} → ${num(k, kpi.target)} ${k.text(kpi.unit)}` : missingCell(k),
          crit && !crit.open ? { text: clip(crit.text, 100), evidence: 'fact' } : missingCell(k),
        ];
      }),
    }],
  };
  if (noFalsifier.length) poc.blocks.push(k.gap(D, 'poc', { ja: `仮説と、間違いと分かる条件（${noFalsifier.join(', ')} の課題の論点）`, en: `Hypothesis and falsifier (framing of the issues of ${noFalsifier.join(', ')})` }, 'steering', WHERE.qualify, stepRoute('asis'), 'solution'));
  const evaluations = (k.aiPlatform?.areas ?? []).flatMap((a) => a.evaluations.map((e) => [k.text(a.name), e.date, { text: String(e.score), evidence: 'fact' as const }, k.text(e.metric)] as Cell[]));
  const evalSec: PkgSection = {
    id: 'evaluations', title: L({ ja: '評価の記録（精度・処理時間・見逃し率・再作業率）', en: 'Evaluation records (accuracy, time, misses, rework)' }),
    blocks: evaluations.length ? [{ kind: 'table', head: [L({ ja: '業務領域', en: 'Area' }), L({ ja: '日付', en: 'Date' }), L({ ja: '点数', en: 'Score' }), L({ ja: '評価したこと', en: 'Metric' })], rows: evaluations }]
      : [k.gap(D, 'evaluations', { ja: 'PoC・並行運用での評価結果（精度・処理時間・見逃し率・再作業率）', en: 'PoC or parallel-run results (accuracy, time, miss rate, rework rate)' }, 'kpiActuals', WHERE.pack, '/data', 'solution')],
  };
  const visible = new Set(k.solutions.map((s) => s.id));
  const contributions = k.ctx.strategy.contributions.filter((c) => visible.has(c.solutionId));
  const benefits: PkgSection = {
    id: 'benefits', title: L({ ja: '効果実現計画（施策 → KPI）', en: 'Benefits realisation (initiative → KPI)' }),
    blocks: contributions.length ? [{
      kind: 'table', head: ['SOL', 'KPI', L({ ja: '施策の量（最頻）', en: 'Amount (mode)' }), L({ ja: '1 単位の効果（最頻）', en: 'Effect per unit (mode)' }), L({ ja: '立ち上がり', en: 'Ramp start' }), L({ ja: '全効果', en: 'Full effect' }), L({ ja: '根拠', en: 'Basis' }), L({ ja: '根拠の説明', en: 'Evidence' })],
      rows: contributions.map((c) => [k.ids.get('SOL', c.solutionId) ?? '—', k.ids.get('KPI', c.kpiId) ?? '—', `${num(k, c.amount.mode)} ${c.leverUnit}`, num(k, c.effectPerUnit.mode), c.rampStart, c.fullEffect, { text: L(BASIS_LABEL[c.basis]!), evidence: BASIS_EVIDENCE[c.basis] }, c.evidence || '—']),
    }] : [k.gap(D, 'benefits', { ja: '施策ごとの KPI への貢献（量・効果・立ち上がり・根拠）', en: 'Each initiative\'s contribution to a KPI (amount, effect, ramp, basis)' }, 'kpiActuals', WHERE.solution, stepRoute('solution'), 'kpi')],
  };
  const criterion = k.ctx.deliverables.criteria?.paybackMaxYears;
  const criteria: PkgSection = {
    id: 'criteria', title: L({ ja: '中止・修正・拡張の判定条件', en: 'Stop, change and scale criteria' }),
    blocks: [{
      kind: 'list', items: [
        { text: L({ ja: `投資回収の上限: ${paybackLimit(k.ctx.deliverables)} 年（${criterion ? `${criterion.by || '担当者'} が ${criterion.at.slice(0, 10)} に設定` : 'アプリの既定値。顧客の基準ではない'}）`, en: `Payback limit: ${paybackLimit(k.ctx.deliverables)} years (${criterion ? `set by ${criterion.by || 'a person'} on ${criterion.at.slice(0, 10)}` : 'the app default, not the customer\'s criterion'})` }), evidence: criterion ? 'fact' : 'toConfirm' },
        ...k.aiSolutions.flatMap((s) => {
          const f = s.issueIds.map((id) => k.ctx.deliverables.framings?.[id]).find((x) => !!x);
          return f ? [{ text: L({ ja: `${k.ids.get('AI', s.id)}: 中止 — ${f.falsifier}`, en: `${k.ids.get('AI', s.id)}: stop — ${f.falsifier}` }), evidence: 'fact' as const }] : [];
        }),
      ],
    }],
  };
  if (!criterion) criteria.blocks.push(k.gap(D, 'criteria', { ja: '顧客の投資基準（回収年数の上限）', en: 'The customer\'s investment criterion (payback limit)' }, 'budget', { ja: 'ステップ「要求定義・計画」の投資基準', en: 'Investment criterion of the "Requirements and plan" step' }, stepRoute('deliverable'), 'deliverable'));
  return [poc, evalSec, benefits, criteria];
}
