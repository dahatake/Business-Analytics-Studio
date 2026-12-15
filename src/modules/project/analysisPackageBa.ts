import { ADKAR, RequirementEvidenceExtension } from '../../data/extensionSchemas.ts';
import { translate, type MessageKey } from '../../i18n/core.ts';
import { ADKAR_ACTION, BARRIER_THRESHOLD, HEAT_ACTION_LABEL, adkarViews, capabilityHeat, journeyStages, painCauseRows, worstStage } from '../bizanalysis/insights.ts';
import { readiness, reconcileMining } from '../bizanalysis/mining.ts';
import { WHERE, type Kit } from './analysisPackageKit.ts';
import type { Block, Cell, DocId, PkgSection } from './analysisPackageModel.ts';

/**
 * FR-402: the sections the business analysis data adds to the decision package: the Capability Heatmap (doc 5), the
 * customer journey with its Service Blueprint and the pain–cause table (doc 4), process mining with its reconciliation
 * against the interviews (doc 4) and change adoption by ADKAR (doc 8). Each is built only from the data; what is missing
 * is an open item with the raw material and the place to enter it.
 */

const pct = (k: Kit, v: number | undefined) => (v === undefined ? '—' : `${k.fmt.number(v)}%`);
const h = (k: Kit, v: number | undefined) => (v === undefined ? '—' : `${k.fmt.number(v)} ${k.L({ ja: '時間', en: 'h' })}`);
const tr = (k: Kit, key: string) => translate(k.lang, key as MessageKey);
const evOf = (x: { sourceIds?: string[]; by?: string | undefined }) => (x.sourceIds?.length || x.by ? 'fact' as const : 'toConfirm' as const);

/* ---------- Capability heatmap (doc 5) ---------- */

export function capabilitySection(k: Kit, D: DocId): PkgSection {
  const L = k.L;
  const caps = k.ba?.capabilities ?? [];
  const title = L({ ja: '組織の能力の強み・弱み（どの能力が戦略の妨げか）', en: 'Capability heatmap (which capabilities hold the strategy back)' });
  if (!caps.length) {
    return { id: 'capabilities', title, blocks: [k.gap(D, 'capabilities', { ja: '組織の能力（ケイパビリティ）の一覧と、現在・目標の成熟度、重要度、差別化か標準か', en: 'Business capabilities with current and target maturity, importance, and whether each differentiates' }, 'org', WHERE.ba, '/bizanalysis?tab=capabilities', 'asis')] };
  }
  const rows = capabilityHeat(caps, k.solutions, k.lang);
  const rated = rows.filter((r) => r.priority !== null);
  const blocks: Block[] = [{
    kind: 'table',
    head: ['ID', L({ ja: '組織の能力', en: 'Capability' }), L({ ja: '位置付け', en: 'Role' }), L({ ja: '成熟度（現在 → 目標）', en: 'Maturity (now → target)' }), L({ ja: '重要度', en: 'Importance' }), L({ ja: '優先度（重要度 × 差）', en: 'Priority (importance × gap)' }), L({ ja: '打ち手', en: 'Action' }), L({ ja: '課題', en: 'Issues' }), L({ ja: '施策', en: 'Initiatives' })],
    rows: rows.map((r): Cell[] => {
      const c = caps.find((x) => x.id === r.id)!;
      return [
        k.ids.get('CAP', r.id) ?? '—', `${'　'.repeat(r.depth)}${r.name}`, r.role ? tr(k, `ba.o.role.${r.role}`) : '—',
        { text: `${r.maturity ?? '—'} → ${r.target ?? '—'}`, evidence: r.maturity === undefined ? undefined : evOf(c) }, r.importance === undefined ? '—' : String(r.importance),
        r.priority === null ? { text: '—', gap: true } : { text: String(r.priority), evidence: 'calc', tone: r.heat ?? 0 },
        L(HEAT_ACTION_LABEL[r.action]), k.ids.list('ISS', r.issueIds), k.ids.list('SOL', r.solutionIds),
      ];
    }),
  }];
  const top = rated.slice(0, 3);
  if (top.length) blocks.unshift({ kind: 'list', items: top.map((r) => ({ text: `${k.ids.get('CAP', r.id)} ${r.name} — ${L(HEAT_ACTION_LABEL[r.action])}（${L({ ja: '優先度', en: 'priority' })} ${r.priority}）`, evidence: 'calc' as const })) });
  const unrated = rows.filter((r) => r.priority === null && !rows.some((x) => x.parentId === r.id));
  if (unrated.length) blocks.push(k.gap(D, 'capabilities', { ja: `成熟度・目標・重要度の評価（${unrated.map((r) => k.ids.get('CAP', r.id)).join(', ')}）`, en: `Maturity, target and importance ratings (${unrated.map((r) => k.ids.get('CAP', r.id)).join(', ')})` }, 'org', WHERE.ba, '/bizanalysis?tab=capabilities', 'asis'));
  return { id: 'capabilities', title, blocks };
}

/* ---------- Customer journey and Service Blueprint (doc 4) ---------- */

export function journeySection(k: Kit, D: DocId): PkgSection | null {
  const L = k.L;
  const journeys = k.ba?.journeys ?? [];
  const title = L({ ja: '顧客体験（カスタマージャーニーと Service Blueprint）', en: 'Customer experience (customer journey and Service Blueprint)' });
  const hasCustomer = !!k.process?.lanes.some((l) => l.side === 'external' && l.kind === 'customer');
  if (!journeys.length) {
    // Only a process with a customer lane calls for a journey (the report's scenario 12); otherwise nothing is asked.
    return hasCustomer ? { id: 'journey', title, blocks: [k.gap(D, 'journey', { ja: '顧客の段階ごとの行動・接点・感情・不満と、その裏側の業務（カスタマージャーニー）', en: 'Customer action, touchpoints, feeling and pain points per stage, and the work behind them (customer journey)' }, 'voc', WHERE.ba, '/bizanalysis?tab=journeys', 'asis')] } : null;
  }
  const evidence = k.internal ? (RequirementEvidenceExtension.safeParse(k.ctx.pack.pack.extensions?.requirementEvidence).data?.items ?? []) : [];
  const blocks: Block[] = [];
  for (const j of journeys) {
    const stages = journeyStages(j, evidence, k.lang);
    const worst = worstStage(stages);
    blocks.push({ kind: 'para', text: `${k.text(j.name)}${j.persona ? ` — ${k.text(j.persona)}` : ''}${worst ? L({ ja: `。最初に直す段階: ${worst.name}`, en: `. Stage to fix first: ${worst.name}` }) : ''}`, evidence: evOf(j) });
    blocks.push({ kind: 'line', title: L({ ja: '顧客の感情（−2〜+2、★は真実の瞬間）', en: 'Customer feeling (−2 to +2, ★ moment of truth)' }), min: -2, max: 2, points: stages.map((s) => ({ label: s.name, value: s.emotion, mark: s.momentOfTruth })) });
    const row = (label: string, cell: (s: (typeof stages)[number]) => string): Cell[] => [label, ...stages.map((s) => cell(s) || '—')];
    blocks.push({
      kind: 'table', head: [L({ ja: '層', en: 'Layer' }), ...stages.map((s) => (s.momentOfTruth ? `★ ${s.name}` : s.name))],
      rows: [
        row(L({ ja: '顧客の行動', en: 'Customer action' }), (s) => s.action),
        row(L({ ja: '接点・チャネル', en: 'Touchpoints / channel' }), (s) => [s.touchpoints.join(', '), s.channel].filter(Boolean).join(' / ')),
        row(L({ ja: '感情', en: 'Feeling' }), (s) => (s.emotion === null ? '' : String(s.emotion))),
        row(L({ ja: '不満・困りごと', en: 'Pain points' }), (s) => s.pains.join(' / ')),
        row(L({ ja: '利用者の声（件数）', en: 'User voices (records)' }), (s) => (s.vocCount ? String(s.vocCount) : '')),
        row(L({ ja: '── 可視線 ── 裏側の業務', en: '── line of visibility ── back-office steps' }), (s) => k.ids.list('PRC', s.backstageIds).replace('—', '')),
        row(L({ ja: '課題', en: 'Issues' }), (s) => k.ids.list('ISS', s.issueIds).replace('—', '')),
        row('KPI', (s) => k.ids.list('KPI', s.kpiIds).replace('—', '')),
      ],
    });
    const unlinked = stages.filter((s) => (s.pains.length || (s.emotion ?? 0) < 0) && !s.backstageIds.length);
    if (unlinked.length) blocks.push(k.gap(D, 'journey', { ja: `不満のある段階の裏側の業務（${unlinked.map((s) => s.name).join('、')}）`, en: `Back-office steps behind the stages with pain points (${unlinked.map((s) => s.name).join(', ')})` }, 'observation', WHERE.ba, '/bizanalysis?tab=journeys', 'asis'));
    if (!stages.some((s) => s.vocCount)) blocks.push(k.gap(D, 'journey', { ja: `段階ごとの利用者の声（問い合わせ・苦情・NPS の自由回答）の件数（${k.text(j.name)}）`, en: `Counts of user voices per stage (inquiries, complaints, NPS comments) (${k.text(j.name)})` }, 'voc', WHERE.pack, '/data', 'asis'));
  }
  const pains = painCauseRows(journeys, evidence, k.issues, k.lang);
  if (pains.length) {
    blocks.push({ kind: 'para', text: L({ ja: '顧客課題・業務原因対応表', en: 'Customer pain and business cause' }) });
    blocks.push({ kind: 'table', head: [L({ ja: '段階', en: 'Stage' }), L({ ja: '不満', en: 'Pain point' }), L({ ja: '利用者の声', en: 'Voices' }), L({ ja: '裏側の業務', en: 'Back-office steps' }), L({ ja: '課題', en: 'Issues' }), L({ ja: '原因', en: 'Causes' })], rows: pains.map((r) => [r.stage, r.pain, r.vocCount ? String(r.vocCount) : '—', k.ids.list('PRC', r.backstageIds), k.ids.list('ISS', r.issueIds), k.ids.list('CAU', r.causeIds)]) });
  }
  return { id: 'journey', title, blocks };
}

/* ---------- Process mining (doc 4) ---------- */

export function miningSection(k: Kit, D: DocId): PkgSection {
  const L = k.L;
  const m = k.ba?.processMining;
  const title = L({ ja: '実態（プロセスマイニング）', en: 'What really happens (process mining)' });
  if (!m) return { id: 'mining', title, blocks: [k.gap(D, 'mining', { ja: 'システムのイベントログ（ケース ID・アクティビティ・日時）によるプロセスマイニング', en: 'Process mining of a system event log (case id, activity, timestamp)' }, 'eventLog', WHERE.ba, '/bizanalysis?tab=mining', 'asis')] };
  const r = readiness(m);
  const ev = m.origin === 'report' ? evOf(m) : 'calc' as const;
  const stage = (id: string) => (k.process?.byId.get(id) ? `${k.ids.get('PRC', id)} ${k.text(k.process.byId.get(id)!.name)}` : id);
  const blocks: Block[] = [
    { kind: 'para', text: L({ ja: `ログ: ${m.fileName ?? m.system ?? '—'}（${m.periodStart ?? '—'}〜${m.periodEnd ?? '—'}）${m.fileHash ? `、SHA-256 ${m.fileHash.slice(0, 12)}…` : ''}。ログの品質: ${r.ok ? '分析に使える' : `注意（${r.problems.map((p) => tr(k, `ba.min.problem.${p.key}`).replace('{n}', String(p.n))).join('、')}）`}`, en: `Log: ${m.fileName ?? m.system ?? '—'} (${m.periodStart ?? '—'} to ${m.periodEnd ?? '—'})${m.fileHash ? `, SHA-256 ${m.fileHash.slice(0, 12)}…` : ''}. Readiness: ${r.ok ? 'usable' : `needs attention (${r.problems.map((p) => tr(k, `ba.min.problem.${p.key}`).replace('{n}', String(p.n))).join(', ')})`}` }), evidence: r.ok ? 'fact' : 'toConfirm' },
    {
      kind: 'stats', items: [
        { label: L({ ja: 'ケース', en: 'Cases' }), value: k.fmt.integer(m.cases), evidence: ev },
        { label: L({ ja: 'イベント', en: 'Events' }), value: k.fmt.integer(m.events), evidence: ev },
        { label: L({ ja: '処理時間（真ん中の値）', en: 'Median throughput' }), value: h(k, m.throughputMedianHours), evidence: ev },
        { label: L({ ja: '処理時間の P90', en: 'P90 throughput' }), value: h(k, m.throughputP90Hours), evidence: ev },
        { label: L({ ja: 'モデルとの適合度', en: 'Conformance' }), value: pct(k, m.conformancePct), evidence: ev },
        { label: L({ ja: '手戻りのあるケース', en: 'Cases with rework' }), value: pct(k, m.reworkPct), evidence: ev },
      ],
    },
  ];
  if (m.variants.length) blocks.push({ kind: 'table', head: ['#', L({ ja: '経路（バリアント）', en: 'Path (variant)' }), L({ ja: 'ケース', en: 'Cases' }), L({ ja: '割合', en: 'Share' }), L({ ja: '真ん中の値', en: 'Median' })], rows: m.variants.slice(0, 8).map((v, i): Cell[] => [String(i + 1), v.activities.join(' → '), String(v.cases), { text: m.cases ? `${k.fmt.number(Math.round((v.cases / m.cases) * 1000) / 10)}%` : '—', evidence: 'calc' }, h(k, v.medianHours)]) });
  const waits = [...(m.transitions ?? [])].sort((a, b) => (b.medianHours ?? 0) - (a.medianHours ?? 0)).slice(0, 5);
  if (waits.length) blocks.push({ kind: 'bars', title: L({ ja: '待ち時間の長い移動（真ん中の値）', en: 'Moves with the longest waits (median)' }), unit: L({ ja: '時間', en: 'h' }), items: waits.map((w) => ({ label: `${w.from} → ${w.to}`, value: w.medianHours ?? 0 })) });
  if ((m.deviations ?? []).length) blocks.push({ kind: 'list', items: (m.deviations ?? []).map((d) => ({ text: L({ ja: `モデルにない移動: ${stage(d.from)} → ${stage(d.to)}（${d.cases} ケース）`, en: `Move not in the model: ${stage(d.from)} → ${stage(d.to)} (${d.cases} cases)` }), evidence: ev })) });
  const recon = k.process ? reconcileMining(m, k.process, k.lang) : [];
  if (recon.length) {
    blocks.push({
      kind: 'table', head: [L({ ja: '工程', en: 'Step' }), L({ ja: '指標', en: 'Measure' }), L({ ja: 'ヒアリング・資料', en: 'Interviews / material' }), L({ ja: 'ログ', en: 'Log' }), L({ ja: '差', en: 'Gap' }), L({ ja: '判定', en: 'Verdict' })],
      rows: recon.map((x): Cell[] => [
        stage(x.stageId), x.metric === 'volume' ? L({ ja: '件数（件/月）', en: 'Volume (items/month)' }) : L({ ja: '工程前の待ち（時間）', en: 'Wait before the step (h)' }),
        x.interview === null ? '—' : k.fmt.number(x.interview), { text: k.fmt.number(Math.round(x.log * 10) / 10), evidence: 'calc' },
        x.gap === null ? '—' : { text: k.fmt.percent(x.gap), evidence: 'calc' },
        x.ok === null ? '—' : x.ok ? L({ ja: '✓ 一致', en: '✓ consistent' }) : L({ ja: '✕ 不一致（ヒアリングかログの範囲を確認）', en: '✕ mismatch (check the interview or the log scope)' }),
      ]),
    });
  }
  if (!r.ok) blocks.push(k.gap(D, 'mining', { ja: 'ログの品質の問題の解消（欠損・読めない日時・対応しないアクティビティ）', en: 'Fix the log readiness problems (missing fields, unreadable timestamps, unmapped activities)' }, 'eventLog', WHERE.ba, '/bizanalysis?tab=mining', 'asis'));
  return { id: 'mining', title, blocks };
}

/** FR-402: mismatches between interviews and the log, as trace ids (for the quality check). */
export function miningMismatches(k: Kit): string[] {
  const m = k.ba?.processMining;
  if (!m || !k.process) return [];
  return reconcileMining(m, k.process, k.lang).filter((x) => x.ok === false).map((x) => k.ids.get('PRC', x.stageId) ?? x.stageId);
}

/* ---------- Change adoption, ADKAR (doc 8) ---------- */

export function adkarSection(k: Kit, D: DocId): PkgSection | null {
  const L = k.L;
  const list = k.ba?.stakeholders ?? [];
  if (!list.length) return null;
  const views = adkarViews(list, k.lang);
  const blocks: Block[] = [{
    kind: 'table',
    head: [L({ ja: 'グループ', en: 'Group' }), L({ ja: '人数', en: 'People' }), L({ ja: '影響度', en: 'Impact' }), L({ ja: '回答', en: 'Answers' }), ...ADKAR.map((a) => tr(k, `ba.f.${a}`)), L({ ja: '阻害点', en: 'Barrier point' }), L({ ja: '打ち手', en: 'Action' })],
    rows: views.map((v): Cell[] => [
      v.group, v.size === null ? '—' : String(v.size), v.impact === null ? '—' : String(v.impact), v.respondents === null ? '—' : String(v.respondents),
      ...ADKAR.map((a): Cell => {
        const s = v.scores[a];
        return v.suppressed ? L({ ja: '非表示', en: 'hidden' }) : s === undefined ? '—' : { text: k.fmt.number(s), evidence: 'fact', ...(s <= BARRIER_THRESHOLD ? { tone: 1 } : {}) };
      }),
      v.suppressed ? L({ ja: '回答 5 人未満のため非表示', en: 'hidden (under 5 answers)' }) : v.barrier === 'unknown' ? { text: L({ ja: '未評価', en: 'not rated' }), gap: true } : v.barrier === null ? L({ ja: 'なし', en: 'none' }) : tr(k, `ba.f.${v.barrier}`),
      v.barrier && v.barrier !== 'unknown' && !v.suppressed ? L(ADKAR_ACTION[v.barrier]) : '—',
    ]),
  }];
  const affected = list.filter((s) => (s.impact ?? 0) >= 4).reduce((n, s) => n + (s.size ?? 0), 0);
  blocks.unshift({ kind: 'para', text: L({ ja: `影響度 4 以上のグループの人数: ${affected} 人。阻害点は Prosci の規則（認知 → 欲求 → 知識 → 能力 → 定着の順に、最初に 3 以下になった要素）。`, en: `People in groups with impact 4 or more: ${affected}. Barrier point by Prosci's rule (in the order awareness → desire → knowledge → ability → reinforcement, the first element at 3 or below).` }), evidence: 'calc' });
  if (views.some((v) => v.barrier === 'unknown' && !v.suppressed)) blocks.push(k.gap(D, 'change', { ja: '変革の定着度の調査（ADKAR）の回答', en: 'Answers to the change readiness survey (ADKAR)' }, 'org', WHERE.ba, '/bizanalysis?tab=change', 'deliverable'));
  return { id: 'change', title: L({ ja: '変革の定着（5 段階。Prosci ADKAR）', en: 'Change adoption (Prosci ADKAR)' }), blocks };
}
