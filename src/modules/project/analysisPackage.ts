import { reconcile, RECONCILE_TOLERANCE } from '../process/model.ts';
import { gapCount } from './strategy.ts';
import { ladderRows } from './stepDashboard.ts';
import { paybackYears } from './deliverables.ts';
import { aiOpportunity, aiRiskOversight, pocBenefits } from './analysisPackageAi.ts';
import { portfolioBusinessCase, rungLabel, roadmapKpiGovernance, toBeTom } from './analysisPackageDesign.ts';
import { asIsPerformance, issuesRootCauses, processInventory, scopeMethod } from './analysisPackageFacts.ts';
import { miningMismatches } from './analysisPackageBa.ts';
import { readiness as logReadiness } from '../bizanalysis/mining.ts';
import { adkarViews } from '../bizanalysis/insights.ts';
import { isProvisional, makeKit, stepRoute, WHERE, type Kit, type PackageInput } from './analysisPackageKit.ts';
import { buildDecisionReview, DECISION } from './decisionReview.ts';
import { buildSolutionDoc, solutionDocMarkdown } from './solutionDocs.ts';
import { FEASIBLE } from './solutionLadder.ts';
import {
  AI_DOCS, CORE_DOCS, DOC_DEFS, type AnalysisPackage, type Bi, type Cell, type DocId, type PkgDoc, type PkgSection, type QualityCheck, type SelectionRow,
} from './analysisPackageModel.ts';

export type { PackageInput } from './analysisPackageKit.ts';

const BUILDERS: Record<Exclude<DocId, 'executiveSummary'>, (k: Kit) => PkgSection[]> = {
  scopeMethod, processInventory, asIsPerformance, issuesRootCauses, toBeTom, portfolioBusinessCase, roadmapKpiGovernance, aiOpportunity, aiRiskOversight, pocBenefits,
};

/**
 * FR-401: builds the decision package from the project data, deterministically (the same data gives the same package).
 * Every value carries its evidence label, every object its traceability id, and what the data cannot say is an open
 * item that names the raw material that fills it and where to enter it. Nothing is estimated to fill a gap.
 */
export function buildAnalysisPackage(input: PackageInput): AnalysisPackage {
  const k = makeKit(input);
  const L = k.L;
  const aiIncluded = k.aiSolutions.length > 0;
  const ids = [...CORE_DOCS.filter((d) => d !== 'executiveSummary'), ...(aiIncluded ? AI_DOCS : [])] as Exclude<DocId, 'executiveSummary'>[];
  const built = new Map<DocId, PkgSection[]>(ids.map((id) => [id, BUILDERS[id](k)]));
  const quality = qualityChecks(k);
  built.set('executiveSummary', executiveSummary(k, quality, built));
  const order: DocId[] = [...CORE_DOCS, ...(aiIncluded ? AI_DOCS : [])];
  const docs: PkgDoc[] = order.map((id, i) => ({
    id, no: i + 1, layer: DOC_DEFS[id].layer, title: L(DOC_DEFS[id].title), question: L(DOC_DEFS[id].question), steps: DOC_DEFS[id].steps,
    sections: built.get(id)!, gaps: k.gaps.filter((g) => g.docId === id),
  }));
  const trace = traceMatrix(k);
  const decision = buildDecisionReview(k.ctx, k.lang, input.audience, input.decisionState, input.whyChains);
  const selected = decision.prd && k.get(decision.prd.id);
  const prd = selected?.kind === 'solution' && decision.prd ? {
    name: 'product-requirements.md',
    content: [
      `# ${L(DECISION.prd)} — ${k.text(selected.name)}`, '',
      `> ${L(DECISION.prdDraft)}`, '',
      `- ${L(DECISION.prdReader)}`,
      `- ${L(DECISION.issue)}: ${decision.issue?.name ?? L(DECISION.unknown)}`,
      `- ${L(DECISION.question)}: ${decision.fields.question || L(DECISION.unknown)}`,
      `- ${L(DECISION.adoptedAt)}: ${decision.adoption?.date ?? L(DECISION.unknown)}`,
      `- ${L(DECISION.reviewMeasure)}: ${decision.fields.reviewMeasure || L(DECISION.unknown)}`, '',
      solutionDocMarkdown(buildSolutionDoc(selected, decision.prd, k.thread, k.ctx, k.lang), k.text(selected.name), k.lang),
    ].join('\n'),
  } : undefined;
  return {
    title: L({ ja: '業務分析ドキュメント（意思決定パッケージ）', en: 'Business analysis documents (decision package)' }),
    company: input.company, project: input.project, lang: input.lang, audience: input.audience, generatedAt: input.generatedAt, asOf: k.ctx.today,
    aiIncluded, decision, ...(prd ? { prd } : {}), docs, trace, quality, selection: selectionTable(k, aiIncluded), gaps: docs.flatMap((d) => d.gaps),
  };
}

/* ---------- 1. Executive summary ---------- */

function executiveSummary(k: Kit, quality: QualityCheck[], built: Map<DocId, PkgSection[]>): PkgSection[] {
  const L = k.L;
  const D: DocId = 'executiveSummary';
  const open = (k.ba?.decisions ?? []).filter((d) => d.status === 'open');
  const decisionRows: Cell[][] = [
    ...open.map((d) => [k.ids.get('DEC', d.id) ?? '—', k.text(d.question), k.text(d.deciderRole), d.due ?? '—']),
    ...k.pursued.slice(0, 5).flatMap((i) => {
      const f = k.ctx.deliverables.framings?.[i.id];
      return f ? [[k.ids.get('DEC', `framing:${i.id}`) ?? '—', f.question, f.owner, '—']] : [];
    }),
  ];
  const decisions: PkgSection = {
    id: 'decisions', title: L({ ja: '決めていただきたいこと', en: 'Decisions requested' }),
    blocks: decisionRows.length ? [{ kind: 'table', head: ['ID', L({ ja: '問い', en: 'Question' }), L({ ja: '決める役割', en: 'Decided by' }), L({ ja: '期限', en: 'Due' })], rows: decisionRows }]
      : [k.gap(D, 'decisions', { ja: '誰が何をいつ決めるか（意思決定の問い・決める役割・期限）', en: 'Who decides what by when (decision question, deciding role, due date)' }, 'steering', WHERE.qualify, stepRoute('asis'), 'deliverable')],
  };
  const sit = k.ctx.deliverables.situation;
  const crux = k.ctx.deliverables.crux;
  const SITUATION: Record<string, Bi> = { startUp: { ja: '立ち上げ', en: 'Start-up' }, turnaround: { ja: '立て直し', en: 'Turnaround' }, acceleratedGrowth: { ja: '急成長', en: 'Accelerated growth' }, realignment: { ja: '再調整', en: 'Realignment' }, sustainingSuccess: { ja: '成功の維持', en: 'Sustaining success' } };
  const situation: PkgSection = { id: 'situation', title: L({ ja: '状況と核心', en: 'Situation and crux' }), blocks: [] };
  if (sit && k.internal) situation.blocks.push({ kind: 'para', text: `${L({ ja: '状況', en: 'Situation' })}: ${L(SITUATION[sit.type]!)} — ${sit.reason}`, evidence: sit.origin === 'human' ? 'toConfirm' : 'hypothesis' });
  if (crux && k.internal) situation.blocks.push({ kind: 'para', text: `${L({ ja: '核心', en: 'Crux' })}: ${crux.name} — ${crux.reason}`, evidence: crux.origin === 'human' ? 'toConfirm' : 'hypothesis' });
  if (!sit || !crux) situation.blocks.push(k.gap(D, 'situation', { ja: '事業の状況（立ち上げ・立て直し・成長・再調整・維持）と核心', en: 'The business situation (start-up, turnaround, growth, realignment, sustaining) and the crux' }, 'steering', WHERE.qualify, stepRoute('asis'), 'asis'));
  const top = k.pursued.slice(0, 3);
  const findings: PkgSection = {
    id: 'findings', title: L({ ja: '主な発見（優先度の高い課題）', en: 'Key findings (highest-priority issues)' }),
    blocks: top.length ? [{
      kind: 'list', items: top.map((i) => {
        const r = k.ranked.find((x) => x.issue.id === i.id)!;
        const kpi = i.kpiIds.map((id) => k.get(id)).find((e) => e?.kind === 'kpi');
        const gap = kpi?.kind === 'kpi' ? L({ ja: `／${k.text(kpi.name)}: 現在 ${k.fmt.number(kpi.current)} → 目標 ${k.fmt.number(kpi.target)} ${k.text(kpi.unit)}`, en: ` / ${k.text(kpi.name)}: now ${k.fmt.number(kpi.current)} → target ${k.fmt.number(kpi.target)} ${k.text(kpi.unit)}` }) : '';
        return { text: `${k.ids.get('ISS', i.id)} ${k.text(i.name)}（${L({ ja: 'スコア', en: 'score' })} ${r.score}${L({ ja: '、原因', en: ', causes' })} ${k.ids.list('CAU', i.causeIds)}）${gap}`, evidence: isProvisional(i) ? 'toConfirm' : k.ev(i) };
      }),
    }] : [k.gap(D, 'findings', { ja: '追求する業務課題', en: 'Business issues to pursue' }, 'voc', WHERE.relations, '/relations', 'asis')],
  };
  const ladders = ladderRows(k.ctx).filter((r) => top.some((i) => i.id === r.issueId));
  const first = top[0];
  const firstOptionId = ladders.find((r) => r.issueId === first?.id)?.recommendedId;
  const firstOption = k.solutions.find((s) => s.id === firstOptionId && (s.feasibility ?? 0) >= FEASIBLE);
  const headline: PkgSection = {
    id: 'headline',
    title: L({ ja: 'まず押さえること', en: 'What matters first' }),
    blocks: [{ kind: 'para', text: first
      ? L({ ja: `今の評価で最優先の課題は「${k.text(first.name)}」です。`, en: `The current ranking puts “${k.text(first.name)}” first.` })
      : L({ ja: '優先して取り組む課題はまだ特定できていません。', en: 'No priority issue has been identified yet.' }),
    evidence: first && !isProvisional(first) ? 'calc' : 'toConfirm' }, {
      kind: 'para',
      text: firstOption
        ? L({ ja: `まず「${k.text(firstOption.name)}」で課題を改善できるか確かめます。`, en: `First, check whether “${k.text(firstOption.name)}” can address it.` })
        : first
          ? L({ ja: '原因を確かめ、対応案を比べるところから始めます。', en: 'Start by checking the causes and comparing options.' })
          : L({ ja: 'まず、現場の記録からどこに問題があるかを確かめます。', en: 'Start with work records to see where problems occur.' }),
    }],
  };
  const recs = ladders.flatMap((r) => {
    const s = r.recommendedId ? k.solutions.find((x) => x.id === r.recommendedId && (x.feasibility ?? 0) >= FEASIBLE) : undefined;
    if (!s) return [];
    const pb = paybackYears(s, k.inits);
    return [{ text: L({ ja: `${k.ids.get('ISS', r.issueId)} → ${k.ids.get('SOL', s.id)} ${k.text(s.name)}（${rungLabel(k, s.rung)}${pb !== null && Number.isFinite(pb) ? `、回収 ${k.fmt.number(pb)} 年` : ''}）`, en: `${k.ids.get('ISS', r.issueId)} → ${k.ids.get('SOL', s.id)} ${k.text(s.name)} (${rungLabel(k, s.rung)}${pb !== null && Number.isFinite(pb) ? `, payback ${k.fmt.number(pb)} y` : ''})` }), evidence: k.ev(s) }];
  });
  const recommendation: PkgSection = {
    id: 'recommendation', title: L({ ja: '先に確かめる案（検討順と実現性の評価）', en: 'Option to test first (selection order and assessed feasibility)' }),
    blocks: recs.length ? [{ kind: 'list', items: recs }] : [k.gap(D, 'recommendation', { ja: '上位の課題ごとの、実現性 3 以上の施策の候補', en: 'Initiative candidates with feasibility 3+ for the top issues' }, 'comms', WHERE.solution, stepRoute('solution'), 'solution')],
  };
  const priced = k.solutions.filter((s) => s.costJpy !== undefined && s.annualBenefitJpy !== undefined);
  const okChecks = quality.filter((q) => q.ok).length;
  const investment: PkgSection = {
    id: 'investment', title: L({ ja: '投資・効果と文書の品質', en: 'Investment, benefit and document quality' }),
    blocks: [{
      kind: 'stats', items: [
        { label: L({ ja: '費用・効果が登録された候補', en: 'Options with cost and benefit entered' }), value: String(priced.length), evidence: 'calc' },
        { label: L({ ja: '費用・効果が未確認の施策', en: 'Initiatives without cost/benefit' }), value: String(k.solutions.length - priced.length), evidence: 'calc' },
        { label: L({ ja: '品質基準を満たした項目', en: 'Quality criteria met' }), value: `${okChecks}/${quality.length}`, evidence: 'calc' },
      ],
    }],
  };
  const openItems: PkgSection = {
    id: 'openItems', title: L({ ja: '未記入の項目（次に集める証拠）', en: 'Open items (evidence to collect next)' }),
    blocks: [{
      kind: 'table', head: [L({ ja: '文書', en: 'Document' }), L({ ja: '未記入', en: 'Open' })],
      rows: [...built].filter(([id]) => id !== 'executiveSummary').map(([id]) => [L(DOC_DEFS[id].title), String(k.gaps.filter((g) => g.docId === id).length)]),
    }],
  };
  return [headline, decisions, situation, findings, recommendation, investment, openItems];
}

/* ---------- Traceability (report §6) ---------- */

function traceMatrix(k: Kit): AnalysisPackage['trace'] {
  const L = k.L;
  let breaks = 0;
  const rows = k.solutions.map((s): Cell[] => {
    const ts = k.threadSolution(s.id);
    const kpiIds = [...new Set([...s.kpiIds, ...(ts?.kpiIds ?? [])])];
    const okrs = k.thread.okrs.filter((o) => o.kpiIds.some((id) => kpiIds.includes(id)));
    const objIds = [...new Set(okrs.flatMap((o) => o.objectiveIds))];
    const issues = s.issueIds.filter((id) => !!k.get(id));
    const causes = [...new Set(issues.flatMap((id) => { const e = k.get(id); return e?.kind === 'issue' ? e.causeIds : []; }))];
    const stages = k.solutionStages(s.id);
    const inits = k.inits.filter((i) => i.solutionId === s.id).map((i) => i.id);
    const risks = (k.ba?.risks ?? []).filter((r) => r.solutionIds?.includes(s.id) || r.issueIds?.some((id) => issues.includes(id))).map((r) => r.id);
    const missing = [
      ...(objIds.length ? [] : ['OBJ']), ...(kpiIds.length ? [] : ['KPI']), ...(issues.length ? [] : ['ISS']),
      ...(stages.length ? [] : ['PRC']), ...(inits.length ? [] : ['INI']),
    ];
    if (missing.length) breaks += 1;
    return [
      k.ids.get('SOL', s.id) ?? '—', k.ids.get('AI', s.id) ?? '—', k.ids.list('OBJ', objIds), k.ids.list('OKR', okrs.map((o) => o.id)), k.ids.list('KPI', kpiIds), k.ids.list('ISS', issues),
      k.ids.list('CAU', causes), k.ids.list('PRC', stages), k.ids.list('INI', inits), k.ids.list('RSK', risks),
      missing.length ? { text: missing.join(', '), gap: true } : '✓',
    ];
  });
  return { entries: k.ids.entries, head: ['SOL', 'AI', 'OBJ', 'OKR', 'KPI', 'ISS', 'CAU', 'PRC', 'INI', 'RSK', L({ ja: '途切れ', en: 'Breaks' })], rows, breaks };
}

/* ---------- Quality criteria (report §7) ---------- */

function qualityChecks(k: Kit): QualityCheck[] {
  const L = k.L;
  const out: QualityCheck[] = [];
  const add = (group: QualityCheck['group'], id: string, ok: boolean, title: Bi, detail: string) => out.push({ id, group, ok, title: L(title), detail });
  const ratio = (n: number, d: number) => `${n}/${d}`;
  const core = [...k.issues, ...k.causes, ...k.solutions, ...k.packKpis];
  const sourced = core.filter(k.hasSource).length;
  add('factuality', 'sourced', core.length > 0 && sourced === core.length, { ja: '一次資料の出典がある', en: 'Primary sources are cited' }, L({ ja: `出典のある課題・原因・施策・KPI: ${ratio(sourced, core.length)}`, en: `Issues, causes, initiatives and KPIs with a source: ${ratio(sourced, core.length)}` }));
  const provisional = k.issues.filter(isProvisional).length;
  const hypotheses = core.filter((e) => k.ev(e) === 'hypothesis').length;
  add('factuality', 'labelled', provisional === 0, { ja: '事実・仮説・要確認を区別している', en: 'Facts, hypotheses and open points are told apart' }, L({ ja: `仮評価のまま: ${provisional}、仮説として表示: ${hypotheses}`, en: `Provisional ratings left: ${provisional}; shown as hypotheses: ${hypotheses}` }));
  const kpiOk = k.kpis.filter((x) => k.text(x.unit) && x.deadline).length;
  const metricSteps = k.process?.steps.filter((s) => s.asIs) ?? [];
  const metricOk = metricSteps.filter((s) => s.sourceIds.length > 0 || s.asIs!.estimate).length;
  add('factuality', 'denominator', k.kpis.length > 0 && kpiOk === k.kpis.length && metricOk === metricSteps.length, { ja: '数値の単位・期間・根拠を明記している', en: 'Numbers state unit, period and basis' }, L({ ja: `単位と期限のある KPI: ${ratio(kpiOk, k.kpis.length)}、出典か推計の印のある工程の数値: ${ratio(metricOk, metricSteps.length)}`, en: `KPIs with unit and deadline: ${ratio(kpiOk, k.kpis.length)}; step figures with a source or estimate mark: ${ratio(metricOk, metricSteps.length)}` }));
  const rec = k.process ? reconcile(k.process, k.ctx.pack.pack.entities.filter((e) => !!k.get(e.id))) : [];
  // FR-402: the log against the interviews counts as reconciliation too (the report's first means of verification).
  const mismatches = [...rec.flatMap((r) => r.rows.filter((x) => x.gap !== null && Math.abs(x.gap) > RECONCILE_TOLERANCE).map(() => k.ids.get('KPI', r.kpiId) ?? r.kpiId)), ...miningMismatches(k)];
  const reconciledAny = rec.length > 0 || !!(k.ba?.processMining?.stages ?? []).length;
  add('factuality', 'reconciled', reconciledAny && mismatches.length === 0, { ja: 'ヒアリング・ログ・KPI の不一致を隠さない', en: 'Mismatches between interviews, logs and KPIs are shown' }, reconciledAny ? L({ ja: `突合した KPI: ${rec.length}、ログとの突合: ${k.ba?.processMining ? 'あり' : 'なし'}、不一致: ${mismatches.length ? mismatches.join(', ') : 'なし'}`, en: `KPIs reconciled: ${rec.length}; log reconciled: ${k.ba?.processMining ? 'yes' : 'no'}; mismatches: ${mismatches.length ? mismatches.join(', ') : 'none'}` }) : L({ ja: '工程の時間と KPI を突合する区間も、イベントログもありません', en: 'No span reconciles step times with a KPI, and there is no event log' }));

  const framed = k.pursued.filter((i) => k.ctx.deliverables.framings?.[i.id]).length;
  const decided = (k.ba?.decisions ?? []).length;
  add('decidability', 'decider', k.pursued.length > 0 && (framed === k.pursued.length || decided > 0), { ja: '誰が何をいつ決めるかが明確', en: 'Who decides what, and when, is clear' }, L({ ja: `問いと決める役割のある課題: ${ratio(framed, k.pursued.length)}、意思決定の一覧: ${decided}`, en: `Pursued issues with a question and decider: ${ratio(framed, k.pursued.length)}; decision log: ${decided}` }));
  const withOptions = k.pursued.filter((i) => k.solutions.filter((s) => s.issueIds.includes(i.id)).length >= 2).length;
  add('decidability', 'options', k.pursued.length > 0 && withOptions === k.pursued.length, { ja: '採用・不採用を比べる選択肢がある', en: 'There are options to adopt or reject' }, L({ ja: `施策の候補が 2 つ以上の課題: ${ratio(withOptions, k.pursued.length)}`, en: `Issues with 2+ candidates: ${ratio(withOptions, k.pursued.length)}` }));
  const compared = k.solutions.filter((s) => s.costJpy !== undefined && s.annualBenefitJpy !== undefined && s.feasibility !== undefined).length;
  add('decidability', 'compared', k.solutions.length > 0 && compared === k.solutions.length, { ja: '効果・費用・実現難易度を比べられる', en: 'Benefit, cost and difficulty are comparable' }, L({ ja: `費用・効果・実現性のそろう施策: ${ratio(compared, k.solutions.length)}`, en: `Initiatives with cost, benefit and feasibility: ${ratio(compared, k.solutions.length)}` }));
  const owned = k.inits.filter((i) => (i.ownerId && k.get(i.ownerId)) || k.text(i.ownerRole)).length;
  add('decidability', 'actions', k.inits.length > 0 && owned === k.inits.length, { ja: 'アクション・責任者・期限がある', en: 'Actions have an owner and a deadline' }, L({ ja: `責任者と期限のある実行項目: ${ratio(owned, k.inits.length)}`, en: `Roadmap items with owner and end date: ${ratio(owned, k.inits.length)}` }));

  const criterion = k.ctx.deliverables.criteria?.paybackMaxYears;
  add('reproducibility', 'criteria', !!criterion, { ja: '評価基準と重みが公開されている', en: 'Criteria and weights are published' }, L({ ja: `課題の重み 影響度 60・実現性 40（公開）、回収年数の上限: ${criterion ? `${criterion.value} 年（人が設定）` : '既定値（顧客の基準ではない）'}`, en: `Issue weights impact 60 / feasibility 40 (published); payback limit: ${criterion ? `${criterion.value} years (set by a person)` : 'default (not the customer\'s)'}` }));
  const needRate = metricSteps.some((s) => s.asIs!.volume !== null && s.asIs!.touchMin !== null);
  const formula = !!k.field('kpi', 'formula');
  add('reproducibility', 'assumptions', formula && (!needRate || k.process?.laborRate !== null), { ja: '計算式・仮定が残っている', en: 'Formulas and assumptions are recorded' }, L({ ja: `KPI の算式: ${formula ? 'あり' : 'なし'}、時間単価: ${k.process?.laborRate ? 'あり' : needRate ? 'なし' : '不要'}`, en: `KPI formula: ${formula ? 'yes' : 'no'}; hourly rate: ${k.process?.laborRate ? 'yes' : needRate ? 'no' : 'not needed'}` }));
  const byId = k.ctx.pack.byId;
  const dangling = k.ctx.pack.pack.entities.reduce((n, e) => {
    if (e.kind === 'solution') return n + e.issueIds.filter((id) => byId.get(id)?.kind !== 'issue').length;
    if (e.kind === 'initiative') return n + (byId.get(e.solutionId)?.kind === 'solution' ? 0 : 1);
    if (e.kind === 'issue') return n + e.causeIds.filter((id) => byId.get(id)?.kind !== 'cause').length;
    return n;
  }, 0);
  add('reproducibility', 'ids', dangling === 0, { ja: '文書間の ID が一貫している', en: 'Ids are consistent across documents' }, L({ ja: `存在しない参照: ${dangling}（追跡 ID ${k.ids.entries.length} 件はデータの順に採番）`, en: `References that point nowhere: ${dangling} (${k.ids.entries.length} trace ids numbered in data order)` }));
  const chainBreaks = gapCount(k.thread);
  add('reproducibility', 'chain', chainBreaks === 0, { ja: '経営目標から施策まで鎖がつながっている', en: 'The chain from objective to initiative is unbroken' }, L({ ja: `鎖の切れ: ${chainBreaks}`, en: `Breaks in the chain: ${chainBreaks}` }));

  const baselined = k.kpis.filter((x) => x.baseline !== x.target && !!x.deadline).length;
  add('verifiability', 'baseline', k.kpis.length > 0 && baselined === k.kpis.length, { ja: 'ベースラインと目標値がある', en: 'Baselines and targets exist' }, L({ ja: `基準値≠目標で期限のある KPI: ${ratio(baselined, k.kpis.length)}`, en: `KPIs with baseline ≠ target and a deadline: ${ratio(baselined, k.kpis.length)}` }));
  const falsified = k.pursued.filter((i) => k.ctx.deliverables.framings?.[i.id]?.falsifier).length;
  add('verifiability', 'falsifiers', k.pursued.length > 0 && falsified === k.pursued.length, { ja: '中止・修正・拡張の判定条件がある', en: 'Stop, change and scale conditions exist' }, L({ ja: `間違いと分かる条件のある課題: ${ratio(falsified, k.pursued.length)}`, en: `Issues with a falsifier: ${ratio(falsified, k.pursued.length)}` }));
  const evaluated = k.aiSolutions.length
    ? k.aiSolutions.filter((s) => k.ctx.strategy.sections[s.id]?.promptEval || k.ctx.strategy.sections[s.id]?.evaluation || (k.aiPlatform?.areas ?? []).some((a) => a.solutionIds.includes(s.id) && a.evaluations.length)).length
    : k.solutions.length - k.thread.gaps.solutionsWithoutContribution.filter((id) => !!k.get(id)).length;
  const evalTotal = k.aiSolutions.length || k.solutions.length;
  add('verifiability', 'evaluation', evalTotal > 0 && evaluated === evalTotal, { ja: 'PoC・並行運用の評価条件がある', en: 'PoC or parallel-run evaluation conditions exist' }, k.aiSolutions.length ? L({ ja: `評価方法か評価結果のある AI ユースケース: ${ratio(evaluated, evalTotal)}`, en: `AI use cases with an evaluation method or result: ${ratio(evaluated, evalTotal)}` }) : L({ ja: `KPI への貢献を見積もった施策: ${ratio(evaluated, evalTotal)}`, en: `Initiatives with an estimated KPI contribution: ${ratio(evaluated, evalTotal)}` }));
  const handed = Object.keys(k.ctx.deliverables.handoffs ?? {}).length;
  add('verifiability', 'reviewed', handed >= 5, { ja: '現場・業務オーナー・財務・リスク部門が確認した', en: 'Field, owners, finance and risk have reviewed' }, L({ ja: `人が確認して引き継いだステップ: ${handed}/5`, en: `Steps confirmed and handed off by a person: ${handed}/5` }));
  return out;
}

/* ---------- Selection table (report §4) ---------- */

function selectionTable(k: Kit, aiIncluded: boolean): SelectionRow[] {
  const L = k.L;
  const v = k.process;
  const metrics = v?.steps.filter((s) => s.asIs).length ?? 0;
  const types = new Set(k.thread.solutions.filter((s) => !!k.get(s.id)).map((s) => s.type));
  const row = (id: string, q: Bi, first: Bi, next: Bi, status: SelectionRow['status'], docIds: DocId[], note: Bi): SelectionRow => ({ id, question: L(q), first: L(first), next: L(next), status, docIds, note: L(note) });
  const raw = (b: Bi) => ({ ja: `次に集める生素材: ${b.ja}`, en: `Raw material to collect next: ${b.en}` });
  const ratedCaps = (k.ba?.capabilities ?? []).filter((c) => c.maturity !== undefined && c.targetMaturity !== undefined && c.importance !== undefined).length;
  const mining = k.ba?.processMining;
  const adkarScored = adkarViews(k.ba?.stakeholders ?? [], k.lang).filter((v) => !v.suppressed && v.barrier !== 'unknown').length;
  return [
    row('where', { ja: 'どこを変えるべきか', en: 'Where should we change' }, { ja: '経営課題整理、組織の能力の一覧', en: 'Business issues, capability map' }, { ja: '強み・弱みの図、変革する施策の組み合わせ', en: 'Heatmap, transformation portfolio' },
      ratedCaps && k.ctx.objectives.length ? 'covered' : ratedCaps || k.ctx.objectives.length || k.issues.length ? 'partial' : 'missing', ['issuesRootCauses', 'portfolioBusinessCase'],
      ratedCaps ? { ja: `評価済みの組織の能力 ${ratedCaps} 件を強み・弱みの図に記載（文書 5）`, en: `${ratedCaps} rated capabilities in the heatmap (document 5)` } : raw({ ja: '中期経営計画・組織図（組織の能力と成熟度の評価）', en: 'Mid-term plan, organisation chart (capabilities and maturity ratings)' })),
    row('what', { ja: 'どんな業務があるか', en: 'What work exists' }, { ja: '業務体系図、Process Inventory', en: 'Process hierarchy, process inventory' }, { ja: '業務量調査、成熟度評価', en: 'Volume survey, maturity assessment' },
      v && metrics === v.steps.length ? 'covered' : v ? 'partial' : 'missing', ['processInventory'], v ? { ja: `工程 ${v.steps.length}（数値あり ${metrics}）`, en: `${v.steps.length} steps (${metrics} with figures)` } : raw({ ja: '業務規程・手順書・組織図', en: 'Rules, procedures, organisation chart' })),
    row('why', { ja: 'なぜ遅い・高いのか', en: 'Why is it slow or costly' }, { ja: 'As-Is、工数分析', en: 'As-is, effort analysis' }, { ja: '根本原因分析、改善案', en: 'Root-cause analysis, improvements' },
      metrics && k.causes.length ? 'covered' : metrics || k.causes.length ? 'partial' : 'missing', ['asIsPerformance', 'issuesRootCauses'], metrics ? { ja: '詰まっている工程・工数・件数の多い順の内訳を記載', en: 'Bottlenecks, effort and Pareto included' } : raw({ ja: '処理件数・工数・待ち時間の記録', en: 'Volume, effort and waiting records' })),
    row('actual', { ja: '実際にはどう処理されているか', en: 'How is work actually processed' }, { ja: 'Event Log Assessment', en: 'Event log assessment' }, { ja: 'Process Mining Report', en: 'Process mining report' },
      mining && logReadiness(mining).ok ? 'covered' : mining || k.input.workflow?.measurement ? 'partial' : 'missing', ['asIsPerformance'],
      mining ? { ja: `イベントログ ${mining.cases} ケースを分析（適合度 ${mining.conformancePct ?? '—'}%）`, en: `${mining.cases} cases mined (conformance ${mining.conformancePct ?? '—'}%)` } : k.input.workflow?.measurement ? { ja: '作業記録（一部）で計測。プロセスマイニングは未実施', en: 'Measured from partial work records; no process mining yet' } : raw({ ja: 'ERP・CRM・ワークフローのイベントログ（Case ID・Activity・Timestamp・Resource）', en: 'ERP/CRM/workflow event logs (case id, activity, timestamp, resource)' })),
    row('future', { ja: '将来どう働くべきか', en: 'How should we work in future' }, { ja: 'Design Principles、To-Be', en: 'Design principles, to-be' }, { ja: 'Target Operating Model', en: 'Target operating model' },
      k.field('tobe', 'vision') && v?.hasToBe ? 'covered' : k.field('tobe', 'vision') || v?.hasToBe ? 'partial' : 'missing', ['toBeTom'], { ja: 'TOM の 10 の観点で設計状況を記載', en: 'Design status in the ten TOM views' }),
    row('system', { ja: 'どのシステム要件が必要か', en: 'Which system requirements are needed' }, { ja: 'Business Requirements', en: 'Business requirements' }, { ja: 'Fit-Gap、Traceability Matrix', en: 'Fit-gap, traceability matrix' },
      types.has('digital') || types.has('agent') || types.has('prompt') ? 'covered' : 'missing', ['portfolioBusinessCase'], types.has('digital') || types.has('agent') || types.has('prompt') ? { ja: '要求定義書・仕様書・Copilot 指示書は「ソフトウェアの成果物」に同梱', en: 'Requirements, specifications and Copilot sheets are in the software bundle' } : { ja: 'ソフトウェアで解決する施策はありません', en: 'No initiative is solved by software' }),
    row('source', { ja: '集約・外注できるか', en: 'Can we consolidate or outsource' }, { ja: '標準化評価、Volume Analysis', en: 'Standardisation assessment, volume analysis' }, { ja: 'Sourcing Case、SLA', en: 'Sourcing case, SLA' },
      types.has('partner') ? 'partial' : 'missing', ['portfolioBusinessCase'], types.has('partner') ? { ja: '外部連携・調達の施策あり（調達と提携計画）', en: 'Partner initiatives exist (sourcing plan)' } : raw({ ja: '拠点・部門別の業務量、SLA・外注費', en: 'Volumes by site and unit, SLAs, outsourcing costs' })),
    row('cost', { ja: 'いくら削減できるか', en: 'How much can we save' }, { ja: 'Cost Baseline', en: 'Cost baseline' }, { ja: 'Business Case、Benefit Plan', en: 'Business case, benefit plan' },
      v?.laborRate && k.solutions.some((s) => s.annualBenefitJpy !== undefined) ? 'covered' : v?.laborRate || k.solutions.some((s) => s.annualBenefitJpy !== undefined) ? 'partial' : 'missing', ['asIsPerformance', 'portfolioBusinessCase'], raw({ ja: '予算・費用配賦・外注費（財務部門の確認）', en: 'Budget, cost allocation, outsourcing (confirmed by finance)' })),
    row('ai', { ja: 'AI をどこに使うか', en: 'Where should AI be used' }, { ja: 'AI Opportunity Inventory', en: 'AI opportunity inventory' }, { ja: 'Risk、Data、PoC Plan', en: 'Risk, data, PoC plan' },
      aiIncluded ? 'covered' : 'missing', aiIncluded ? ['aiOpportunity', 'aiRiskOversight', 'pocBenefits'] : [], aiIncluded ? { ja: `AI ユースケース ${k.aiSolutions.length} 件`, en: `${k.aiSolutions.length} AI use cases` } : { ja: 'AI を使う施策はありません（AI の 3 文書は作りません）', en: 'No initiative uses AI (the three AI documents are not produced)' }),
    row('control', { ja: '安全・統制を守れるか', en: 'Can we keep safety and control' }, { ja: 'Risk and Control Matrix', en: 'Risk and control matrix' }, { ja: 'Control Test、Residual Risk', en: 'Control test, residual risk' },
      k.ba?.risks?.some((r) => r.controls.length) ? 'covered' : k.ba?.risks?.length || k.evidenceItems.length ? 'partial' : 'missing', ['roadmapKpiGovernance'], raw({ ja: '業務規程・権限表・監査指摘', en: 'Rules, authority matrix, audit findings' })),
    row('transition', { ja: 'どう移行するか', en: 'How do we transition' }, { ja: 'Gap Analysis', en: 'Gap analysis' }, { ja: 'Roadmap、Transition Plan', en: 'Roadmap, transition plan' },
      k.field('tobe', 'gap') && k.inits.length ? 'covered' : k.field('tobe', 'gap') || k.inits.length ? 'partial' : 'missing', ['toBeTom', 'roadmapKpiGovernance'], { ja: 'ギャップとロードマップを記載', en: 'Gap and roadmap included' }),
    row('adoption', { ja: '現場に定着するか', en: 'Will it stick' }, { ja: 'Change Impact Assessment', en: 'Change impact assessment' }, { ja: 'Adoption、Training、Sustainment', en: 'Adoption, training, sustainment' },
      adkarScored ? 'covered' : types.has('people') || (k.ba?.stakeholders ?? []).length ? 'partial' : 'missing', ['roadmapKpiGovernance'],
      adkarScored ? { ja: `変革の定着度を評価したグループ ${adkarScored}（文書 8）`, en: `${adkarScored} groups with ADKAR scores (document 8)` } : raw({ ja: '影響を受ける部門と人数、変革の定着度の調査（ADKAR）の回答', en: 'Affected groups and headcount, answers to the change readiness survey (ADKAR)' })),
  ];
}

