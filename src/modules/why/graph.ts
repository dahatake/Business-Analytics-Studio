import type { EntityOf } from '../../data/schema.ts';
import { kpiProgress } from '../../domain/kpi.ts';
import { priorityScore } from '../../domain/priority.ts';
import { DEFAULT_WEIGHTS } from '../../domain/summary.ts';
import { makeFormatters, type Lang } from '../../i18n/core.ts';
import { loc, type Localizable } from '../../state/text.ts';
import { isHidden } from '../../ui/cardSpecs.ts';
import { projectHasKpi, rankedIssues, type AppCheckContext } from '../project/deliverables.ts';
import type { KpiSimulation } from '../project/simulate.ts';
import { strategyThread } from '../project/strategy.ts';
import { WHY_MAX_DEPTH, type WhyChains } from './chains.ts';

/**
 * FR-407: every As-Is and To-Be figure as a node of one graph, so the reader can keep asking "why?" from a number to
 * the item it describes, its causes, the people's own 5-Why ladder and the sources, and back ("so what?") to the KPI,
 * the OKR and the company objective. The graph is built deterministically from the project data: each figure carries
 * the calculation that produced it, so nothing is a black box.
 */

export const WHY_KINDS = ['objective', 'okr', 'kpi', 'issue', 'cause', 'why', 'solution', 'source'] as const;
export type WhyKind = (typeof WHY_KINDS)[number];

/** cause: why is it like this? · aim: what is it for? · effect: why will it get better? · evidence: what does it rest on? */
export const WHY_RELS = ['cause', 'effect', 'aim', 'evidence'] as const;
export type WhyRel = (typeof WHY_RELS)[number];

/** `to` answers "why?" about `from`; read backwards, `from` is the "so what?" of `to`. */
export interface WhyEdge {
  from: string;
  to: string;
  rel: WhyRel;
}

export type WhyTone = 'good' | 'warn' | 'bad' | 'neutral';

/** One line of the calculation or the evidence behind a node's figure. */
export interface WhyLine {
  label: string;
  value: string;
  /** How the value is calculated, in plain words with the actual numbers. */
  how?: string;
}

export type WhyMeter =
  | { kind: 'kpi'; baseline: number; current: number; target: number; p50?: number; unit: string }
  | { kind: 'share'; value: number }
  | { kind: 'depth'; value: number; confirmed: number };

export interface WhyNode {
  key: string;
  kind: WhyKind;
  /** The underlying id (entity, KPI, OKR, objective or why step). */
  id: string;
  name: string;
  /** The one figure shown on the card (none for items without a number). */
  figure?: string;
  tone: WhyTone;
  /** A short status word in plain language (e.g. "仮説", "目標に届く見込み 72%"). */
  status?: string;
  /** "結局、何？": at most two sentences. */
  bottomLine: string;
  lines: WhyLine[];
  meter?: WhyMeter;
  /** Why ladder: the anchor key and the step's depth (1-based). */
  anchor?: string;
  depth?: number;
  /** The node's kind can hold a why ladder written by a person. */
  ladder?: boolean;
  /** Order within its kind (rank for issues, Pareto order for causes). */
  order: number;
}

export interface WhyGraph {
  nodes: Map<string, WhyNode>;
  edges: WhyEdge[];
  /** Pack KPI ids that refer to the same measure as a project KPI. */
  aliases: Map<string, string>;
  /** Where the trail starts when nothing is chosen: the highest-priority issue. */
  start?: string;
}

type Bi = { ja: string; en: string };
const L = (lang: Lang, b: Bi) => b[lang];
const q = (lang: Lang, s: string) => (lang === 'ja' ? `「${s}」` : `"${s}"`);
export const nodeKey = (kind: WhyKind, id: string) => `${kind}:${id}`;

/** The reasons of a node grouped by kind of question, in the order a person asks them. */
export function reasonsOf(g: WhyGraph, key: string): WhyEdge[] {
  return g.edges.filter((e) => e.from === key && g.nodes.has(e.to)).sort((a, b) => WHY_RELS.indexOf(a.rel) - WHY_RELS.indexOf(b.rel) || order(g, a.to) - order(g, b.to));
}

/** The items this node explains ("so what?"). */
export function consequencesOf(g: WhyGraph, key: string): WhyEdge[] {
  return g.edges.filter((e) => e.to === key && g.nodes.has(e.from)).sort((a, b) => WHY_RELS.indexOf(a.rel) - WHY_RELS.indexOf(b.rel) || order(g, a.from) - order(g, b.from));
}

const order = (g: WhyGraph, key: string) => g.nodes.get(key)?.order ?? 0;

/** Resolves a focus given as a node key or a bare id (entity, KPI, OKR, objective). */
export function resolveFocus(g: WhyGraph, focus: string | null | undefined): string | undefined {
  if (!focus) return g.start;
  if (g.nodes.has(focus)) return focus;
  for (const kind of WHY_KINDS) if (g.nodes.has(nodeKey(kind, focus))) return nodeKey(kind, focus);
  return g.aliases.get(focus) ?? g.aliases.get(nodeKey('kpi', focus));
}

/**
 * The shortest "why?" path from `from` to `to` (breadth-first over the reasons), so a deep link can be shown as a
 * trail the reader can walk back along.
 */
export function whyPath(g: WhyGraph, from: string, to: string): string[] | null {
  if (from === to) return [from];
  const prev = new Map<string, string>([[from, from]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const e of reasonsOf(g, cur)) {
      if (prev.has(e.to)) continue;
      prev.set(e.to, cur);
      if (e.to === to) {
        const path = [to];
        for (let k = cur; k !== from; k = prev.get(k)!) path.unshift(k);
        return [from, ...path];
      }
      queue.push(e.to);
    }
  }
  return null;
}

const BASIS: Record<string, Bi> = {
  measured: { ja: '実際に測った値', en: 'measured' },
  benchmark: { ja: '他社などの例', en: 'benchmark' },
  expert: { ja: '詳しい人の見立て', en: 'expert judgement' },
  assumption: { ja: '仮に置いた値', en: 'assumption' },
};

export interface WhyGraphInput {
  ctx: AppCheckContext;
  chains: WhyChains;
  lang: Lang;
  audience: 'internal' | 'external';
}

export function buildWhyGraph({ ctx, chains, lang, audience }: WhyGraphInput): WhyGraph {
  const fmt = makeFormatters(lang);
  const num = (v: number) => fmt.number(v);
  const nodes = new Map<string, WhyNode>();
  const edges: WhyEdge[] = [];
  const seen = new Set<string>();
  const link = (from: string, to: string, rel: WhyRel) => {
    const id = `${from}>${to}`;
    if (from === to || seen.has(id)) return;
    seen.add(id);
    edges.push({ from, to, rel });
  };
  const all = ctx.pack.pack.entities;
  const visible = <K extends 'cause' | 'solution' | 'source' | 'kpi'>(kind: K) =>
    all.filter((e): e is EntityOf<K> => e.kind === kind && !isHidden(e, audience));
  const name = (t: Localizable) => loc(t, lang);

  /* ---------- Sources ---------- */
  visible('source').forEach((s, i) => {
    const date = s.publishedDate ?? s.accessedDate;
    nodes.set(nodeKey('source', s.id), {
      key: nodeKey('source', s.id), kind: 'source', id: s.id, name: name(s.name), order: i,
      tone: s.classification === 'internal' ? 'warn' : 'neutral',
      ...(s.classification === 'internal' ? { status: L(lang, { ja: '社外秘', en: 'Internal' }) } : {}),
      bottomLine: L(lang, {
        ja: `${name(s.publisher)}${date ? `（${fmt.date(date)}）` : ''}の資料です。${s.classification === 'internal' ? '社外の人には見せられません。' : '社外にも示せます。'}`,
        en: `A document by ${name(s.publisher)}${date ? ` (${fmt.date(date)})` : ''}. ${s.classification === 'internal' ? 'Not for external readers.' : 'Can be shown outside the company.'}`,
      }),
      lines: [
        { label: L(lang, { ja: '出した所', en: 'Publisher' }), value: name(s.publisher) },
        ...(date ? [{ label: L(lang, { ja: '日付', en: 'Date' }), value: fmt.date(date) }] : []),
        ...(s.locator ? [{ label: L(lang, { ja: '載っている場所', en: 'Where in it' }), value: s.locator }] : []),
        ...(s.url ? [{ label: 'URL', value: s.url }] : []),
        { label: L(lang, { ja: '内容', en: 'About' }), value: name(s.description) },
      ],
    });
  });
  const sourceEdges = (from: string, ids: readonly string[] | undefined) => {
    for (const id of ids ?? []) if (nodes.has(nodeKey('source', id))) link(from, nodeKey('source', id), 'evidence');
  };

  /* ---------- KPIs (project KPIs first; pack KPIs the project has not registered) ---------- */
  const thread = strategyThread(ctx);
  const simOf = new Map<string, KpiSimulation>(thread.sims.map((s) => [s.kpiId, s]));
  const packKpis = visible('kpi');
  const kpiKeyOfPack = new Map<string, string>();
  const solutionsAll = visible('solution');
  const contributionText = (kpiId: string, unit: string) => ctx.strategy.contributions.filter((c) => c.kpiId === kpiId).flatMap((c) => {
    const sol = ctx.pack.byId.get(c.solutionId);
    if (!sol || isHidden(sol, audience)) return [];
    const product = c.amount.mode * c.effectPerUnit.mode;
    return [{
      label: L(lang, { ja: `${q(lang, name(sol.name))}の効き目`, en: `Effect of ${q(lang, name(sol.name))}` }),
      value: `${num(product)} ${unit}`,
      how: L(lang, {
        ja: `${c.lever} ${num(c.amount.mode)}${c.leverUnit} × 1${c.leverUnit}あたり ${num(c.effectPerUnit.mode)} ${unit}（いちばんありそうな値。根拠: ${BASIS[c.basis]!.ja}${c.evidence ? `「${c.evidence}」` : ''}）`,
        en: `${c.lever} ${num(c.amount.mode)} ${c.leverUnit} × ${num(c.effectPerUnit.mode)} ${unit} per ${c.leverUnit} (most likely value; basis: ${BASIS[c.basis]!.en}${c.evidence ? `, "${c.evidence}"` : ''})`,
      }),
    }];
  });
  const addKpi = (k: { id: string; name: string; unit: string; baseline: number; current: number; target: number; deadline?: string; sourceIds?: readonly string[] }, i: number) => {
    const key = nodeKey('kpi', k.id);
    const sim = simOf.get(k.id);
    const gap = k.target - k.current;
    const span = k.target - k.baseline;
    const progress = span !== 0 ? kpiProgress(k) : null;
    const reached = span === 0 ? k.current === k.target : (progress ?? 0) >= 1;
    const worse = progress !== null && progress < 0;
    const u = k.unit;
    const prob = sim ? fmt.percent(sim.probability) : null;
    nodes.set(key, {
      key, kind: 'kpi', id: k.id, name: k.name, order: i, ladder: true,
      figure: `${num(k.current)} ${u} → ${L(lang, { ja: '目標', en: 'target' })} ${num(k.target)} ${u}`,
      tone: reached ? 'good' : worse ? 'bad' : sim && sim.probability < 0.5 ? 'warn' : sim ? 'good' : 'neutral',
      status: reached
        ? L(lang, { ja: '目標に届いています', en: 'On target' })
        : prob ? L(lang, { ja: `届く見込み ${prob}`, en: `${prob} chance to reach` }) : L(lang, { ja: '効き目の見積もりなし', en: 'No estimate yet' }),
      bottomLine: reached
        ? L(lang, { ja: `${q(lang, k.name)}は今 ${num(k.current)} ${u}で、目標 ${num(k.target)} ${u}に届いています。`, en: `${q(lang, k.name)} is ${num(k.current)} ${u}, on its target of ${num(k.target)} ${u}.` })
        : L(lang, {
          ja: `${q(lang, k.name)}は今 ${num(k.current)} ${u}で、目標 ${num(k.target)} ${u}まであと ${num(Math.abs(gap))} ${u}です。${sim ? `今の打ち手で期限までに届く見込みは ${prob} です。` : 'どの打ち手でどれだけ縮むかは、まだ見積もられていません。'}`,
          en: `${q(lang, k.name)} is ${num(k.current)} ${u}, ${num(Math.abs(gap))} ${u} from its target of ${num(k.target)} ${u}. ${sim ? `With the current solutions the chance of reaching it by the deadline is ${prob}.` : 'How much the solutions would close the gap is not estimated yet.'}`,
        }),
      lines: [
        { label: L(lang, { ja: '始めた時', en: 'Baseline' }), value: `${num(k.baseline)} ${u}` },
        { label: L(lang, { ja: '今', en: 'Now' }), value: `${num(k.current)} ${u}` },
        { label: L(lang, { ja: '目標', en: 'Target' }), value: `${num(k.target)} ${u}${k.deadline ? L(lang, { ja: `（${k.deadline} まで）`, en: ` (by ${k.deadline})` }) : ''}` },
        ...(progress !== null ? [{
          label: L(lang, { ja: '進み具合', en: 'Progress' }), value: fmt.percent(progress),
          how: L(lang, { ja: `（今 ${num(k.current)} − 始めた時 ${num(k.baseline)}）÷（目標 ${num(k.target)} − 始めた時 ${num(k.baseline)}）`, en: `(now ${num(k.current)} − baseline ${num(k.baseline)}) ÷ (target ${num(k.target)} − baseline ${num(k.baseline)})` }),
        }] : []),
        ...(sim ? [
          {
            label: L(lang, { ja: '期限の時点の見込み', en: 'Expected at the deadline' }), value: `${num(sim.p50)} ${u}`,
            how: L(lang, { ja: `打ち手の効き目を幅の中で何度も試した真ん中の値。10 回に 8 回は ${num(sim.p10)}〜${num(sim.p90)} ${u}に入ります（P10〜P90）。`, en: `The median of many trial runs over the solutions' ranges; 8 runs in 10 fall between ${num(sim.p10)} and ${num(sim.p90)} ${u} (P10–P90).` }),
          },
          { label: L(lang, { ja: '目標に届く見込み', en: 'Chance of reaching the target' }), value: fmt.percent(sim.probability) },
          ...contributionText(k.id, u),
        ] : []),
      ],
      meter: { kind: 'kpi', baseline: k.baseline, current: k.current, target: k.target, ...(sim ? { p50: sim.p50 } : {}), unit: u },
    });
    sourceEdges(key, k.sourceIds);
    return key;
  };
  ctx.kpi.kpis.forEach((k, i) => {
    const key = addKpi({ id: k.id, name: name(k.name), unit: name(k.unit), baseline: k.baseline, current: k.current, target: k.target, deadline: k.deadline, ...(k.sourceIds ? { sourceIds: k.sourceIds } : {}) }, i);
    for (const pk of packKpis) if (projectHasKpi([k], pk) && !kpiKeyOfPack.has(pk.id)) kpiKeyOfPack.set(pk.id, key);
  });
  packKpis.forEach((k, i) => {
    if (kpiKeyOfPack.has(k.id)) {
      sourceEdges(kpiKeyOfPack.get(k.id)!, k.sourceIds);
      return;
    }
    kpiKeyOfPack.set(k.id, addKpi({ id: k.id, name: name(k.name), unit: name(k.unit), baseline: k.baseline, current: k.current, target: k.target, deadline: name(k.period), sourceIds: k.sourceIds }, ctx.kpi.kpis.length + i));
  });

  /* ---------- Objectives and OKRs (what the numbers are for) ---------- */
  thread.objectives.forEach((o, i) => {
    const key = nodeKey('objective', o.id);
    nodes.set(key, {
      key, kind: 'objective', id: o.id, name: o.text, order: i, tone: o.okrIds.length ? 'neutral' : 'warn',
      ...(o.okrIds.length ? {} : { status: L(lang, { ja: '測る数字がまだない', en: 'Not measured yet' }) }),
      bottomLine: L(lang, {
        ja: `会社として${q(lang, o.text)}を目指しています。${o.okrIds.length ? `この Project では ${o.okrIds.length} 個の目標（OKR）で進み具合を測ります。` : 'この Project にはまだ、これを測る目標（OKR）がありません。'}`,
        en: `The company aims at ${q(lang, o.text)}. ${o.okrIds.length ? `This project measures it with ${o.okrIds.length} OKRs.` : 'No OKR of this project measures it yet.'}`,
      }),
      lines: [],
    });
  });
  ctx.kpi.okrs.forEach((o, i) => {
    const key = nodeKey('okr', o.id);
    const t = thread.okrs.find((x) => x.id === o.id);
    const krs = o.keyResults.map((kr) => ({ kr, kpi: nodes.get(nodeKey('kpi', kr.kpiId)) }));
    nodes.set(key, {
      key, kind: 'okr', id: o.id, name: name(o.objective), order: i, tone: t?.objectiveIds.length ? 'neutral' : 'warn',
      ...(t?.objectiveIds.length ? {} : { status: L(lang, { ja: '会社の目標とつながっていない', en: 'Not tied to a company objective' }) }),
      bottomLine: L(lang, {
        ja: `${q(lang, name(o.objective))}を、${krs.length} 個の数字で測ります。${t?.objectiveIds.length ? '会社の目標につながっています。' : 'まだ会社の目標とはつながっていません。'}`,
        en: `${q(lang, name(o.objective))} is measured by ${krs.length} figures. ${t?.objectiveIds.length ? 'It serves a company objective.' : 'It is not tied to a company objective yet.'}`,
      }),
      lines: krs.map(({ kr, kpi }) => ({ label: name(kr.text), value: kpi?.figure ?? '—' })),
    });
    for (const objId of t?.objectiveIds ?? []) link(key, nodeKey('objective', objId), 'aim');
    for (const kr of o.keyResults) link(nodeKey('kpi', kr.kpiId), key, 'aim');
    sourceEdges(key, o.sourceIds);
  });

  /* ---------- Issues and causes (why the As-Is is as it is) ---------- */
  const ranked = rankedIssues(ctx.pack).filter((i) => !isHidden(i, audience));
  const causesAll = visible('cause');
  const weights = causesAll.map((c) => {
    const linked = ranked.filter((i) => i.causeIds.includes(c.id));
    return { c, linked, weight: linked.reduce((a, i) => a + i.impact, 0) };
  }).sort((a, b) => b.weight - a.weight || a.c.id.localeCompare(b.c.id));
  const totalWeight = weights.reduce((a, x) => a + x.weight, 0);
  const wI = DEFAULT_WEIGHTS.impact;
  const wF = DEFAULT_WEIGHTS.feasibility;
  ranked.forEach((issue, i) => {
    const key = nodeKey('issue', issue.id);
    const score = priorityScore(issue, DEFAULT_WEIGHTS);
    const causes = issue.causeIds.filter((id) => causesAll.some((c) => c.id === id));
    const firstCause = causesAll.find((c) => c.id === causes[0]);
    nodes.set(key, {
      key, kind: 'issue', id: issue.id, name: name(issue.name), order: i, ladder: true,
      figure: L(lang, { ja: `優先度 ${score} 点（${i + 1} 位）`, en: `Priority ${score} (#${i + 1})` }),
      tone: causes.length ? (i === 0 ? 'bad' : 'warn') : 'warn',
      ...(causes.length ? {} : { status: L(lang, { ja: '原因がまだ分からない', en: 'No cause yet' }) }),
      bottomLine: L(lang, {
        ja: `${q(lang, name(issue.name))}は、${ranked.length} 件の課題のうち優先度 ${i + 1} 位（${score} 点）です。${firstCause ? `原因候補として${q(lang, name(firstCause.name))}${causes.length > 1 ? `ほか ${causes.length - 1} 件` : ''}が登録されています。` : '原因はまだ書かれていません。'}`,
        en: `${q(lang, name(issue.name))} ranks #${i + 1} of ${ranked.length} issues (${score} points). ${firstCause ? `Proposed causes include ${q(lang, name(firstCause.name))}${causes.length > 1 ? ` and ${causes.length - 1} more` : ''}.` : 'No cause is written yet.'}`,
      }),
      lines: [
        {
          label: L(lang, { ja: '優先度', en: 'Priority' }), value: L(lang, { ja: `${score} 点`, en: `${score} points` }),
          how: L(lang, {
            ja: `影響の大きさ ${issue.impact}/5 と 手の付けやすさ ${issue.feasibility}/5 を、${wI}:${wF} の重みで 100 点満点にした値。（${wI}×(${issue.impact}−1)÷4 ＋ ${wF}×(${issue.feasibility}−1)÷4）÷ ${wI + wF} × 100`,
            en: `Impact ${issue.impact}/5 and ease of action ${issue.feasibility}/5 weighted ${wI}:${wF} on a 0–100 scale: (${wI}×(${issue.impact}−1)/4 + ${wF}×(${issue.feasibility}−1)/4) ÷ ${wI + wF} × 100`,
          }),
        },
        { label: L(lang, { ja: '順位', en: 'Rank' }), value: L(lang, { ja: `${i + 1} 位 / ${ranked.length} 件`, en: `#${i + 1} of ${ranked.length}` }) },
        { label: L(lang, { ja: '注意', en: 'Note' }), value: L(lang, { ja: '影響と手の付けやすさは、人が 1〜5 で付けた点です。付ける人や重みを変えると順位が変わることがあります。', en: 'Impact and ease are 1–5 ratings by people; another rater or weighting may change the order.' }) },
        { label: L(lang, { ja: '内容', en: 'About' }), value: name(issue.description) },
      ],
      meter: { kind: 'share', value: score / 100 },
    });
    for (const kid of issue.kpiIds) {
      const kk = kpiKeyOfPack.get(kid);
      if (kk) link(kk, key, 'cause');
    }
    sourceEdges(key, issue.sourceIds);
  });
  weights.forEach(({ c, linked, weight }, i) => {
    const key = nodeKey('cause', c.id);
    const share = totalWeight ? weight / totalWeight : 0;
    const steps = (chains[key] ?? []);
    const confirmed = steps.filter((s) => s.status === 'confirmed').length;
    nodes.set(key, {
      key, kind: 'cause', id: c.id, name: name(c.name), order: i, ladder: true,
      figure: L(lang, { ja: `関連する課題 ${linked.length} 件`, en: `${linked.length} related issues` }),
      tone: steps.length === 0 ? 'warn' : confirmed === steps.length ? 'good' : 'neutral',
      status: steps.length === 0
        ? L(lang, { ja: 'なぜ？がまだない', en: 'No why yet' })
        : L(lang, { ja: `なぜ？ ${steps.length}/${WHY_MAX_DEPTH} 段（確かめた ${confirmed}）`, en: `Why ${steps.length}/${WHY_MAX_DEPTH} (${confirmed} confirmed)` }),
      bottomLine: L(lang, {
        ja: `${q(lang, name(c.name))}は${linked.length} 件の課題に原因候補として結び付いています。${steps.length ? `${steps.length} 段まで「なぜ？」をたどっています。` : 'これより奥の「なぜ？」はまだ書かれていません。'}`,
        en: `${q(lang, name(c.name))} is linked as a proposed cause for ${linked.length} issues. ${steps.length ? `It is traced ${steps.length} whys deep.` : 'No deeper "why?" is written yet.'}`,
      }),
      lines: [
        {
          label: L(lang, { ja: '影響の重さ', en: 'Weight' }), value: num(weight),
          how: linked.length ? linked.map((x) => L(lang, { ja: `${q(lang, name(x.name))}の影響 ${x.impact}`, en: `${q(lang, name(x.name))} impact ${x.impact}` })).join(' ＋ ') : '0',
        },
        {
          label: L(lang, { ja: '評価点の割合（実測ではない）', en: 'Share of ratings (not measured impact)' }), value: fmt.percent(share),
          how: L(lang, { ja: `${num(weight)} ÷ 原因候補ごとの評価点の合計 ${num(totalWeight)}。同じ課題が複数の候補に入ることがあり、損失の割合ではありません。`, en: `${num(weight)} ÷ summed ratings across proposed causes ${num(totalWeight)}. Issues may count more than once; this is not a share of losses.` }),
        },
        { label: L(lang, { ja: '内容', en: 'About' }), value: name(c.description) },
      ],
      meter: { kind: 'depth', value: steps.length, confirmed },
    });
    for (const issue of linked) link(nodeKey('issue', issue.id), key, 'cause');
    sourceEdges(key, c.sourceIds);
  });

  /* ---------- Solutions (why the To-Be should come true) ---------- */
  solutionsAll.forEach((s, i) => {
    const key = nodeKey('solution', s.id);
    const ts = thread.solutions.find((x) => x.id === s.id);
    const money = s.costJpy !== undefined && s.annualBenefitJpy !== undefined ? { cost: s.costJpy, benefit: s.annualBenefitJpy } : null;
    const issues = s.issueIds.map((id) => ranked.find((x) => x.id === id)).filter((x): x is EntityOf<'issue'> => !!x);
    const estimated = (ts?.contributionKpiIds.length ?? 0) > 0;
    nodes.set(key, {
      key, kind: 'solution', id: s.id, name: name(s.name), order: i, ladder: true,
      ...(money ? { figure: L(lang, { ja: `年 ${fmt.yenCompact(money.benefit)}／投資 ${fmt.yenCompact(money.cost)}`, en: `${fmt.yenCompact(money.benefit)}/yr for ${fmt.yenCompact(money.cost)}` }) } : {}),
      tone: money && estimated ? 'good' : 'warn',
      status: !money ? L(lang, { ja: '費用と効果は仮説', en: 'Cost and benefit unknown' }) : !estimated ? L(lang, { ja: 'KPI への効き目が未見積もり', en: 'KPI effect not estimated' }) : L(lang, { ja: '見積もりあり', en: 'Estimated' }),
      bottomLine: L(lang, {
        ja: `${q(lang, name(s.name))}は、${issues.length ? issues.map((x) => q(lang, name(x.name))).slice(0, 2).join('と') : '課題'}を解くための打ち手です。${money ? `投資 ${fmt.yenCompact(money.cost)}に対し、年 ${fmt.yenCompact(money.benefit)}の効果を見込みます（${(money.cost / money.benefit).toFixed(1)} 年で元が取れる計算）。` : '費用と効果はまだ分かっておらず、仮説の段階です。'}`,
        en: `${q(lang, name(s.name))} is a solution for ${issues.length ? issues.map((x) => q(lang, name(x.name))).slice(0, 2).join(' and ') : 'the issues'}. ${money ? `It costs ${fmt.yenCompact(money.cost)} for ${fmt.yenCompact(money.benefit)} a year (pays back in ${(money.cost / money.benefit).toFixed(1)} years).` : 'Cost and benefit are not known yet; it is a hypothesis.'}`,
      }),
      lines: [
        ...(money ? [
          { label: L(lang, { ja: '投資', en: 'Investment' }), value: fmt.yenCompact(money.cost) },
          { label: L(lang, { ja: '1 年の効果', en: 'Annual benefit' }), value: fmt.yenCompact(money.benefit) },
          {
            label: L(lang, { ja: '元が取れるまで', en: 'Payback' }), value: L(lang, { ja: `${(money.cost / money.benefit).toFixed(1)} 年`, en: `${(money.cost / money.benefit).toFixed(1)} years` }),
            how: L(lang, { ja: `投資 ${fmt.yenCompact(money.cost)} ÷ 1 年の効果 ${fmt.yenCompact(money.benefit)}（割引なし）`, en: `investment ${fmt.yenCompact(money.cost)} ÷ annual benefit ${fmt.yenCompact(money.benefit)} (undiscounted)` }),
          },
        ] : []),
        ...(s.feasibility ? [{ label: L(lang, { ja: '実現しやすさ', en: 'Feasibility' }), value: `${s.feasibility}/5`, ...(s.feasibilityReason ? { how: name(s.feasibilityReason) } : {}) }] : []),
        ...(s.rungReason ? [{ label: L(lang, { ja: 'この手段を選んだ理由', en: 'Why this means' }), value: name(s.rungReason) }] : []),
        { label: L(lang, { ja: '内容', en: 'About' }), value: name(s.description) },
      ],
    });
    for (const issue of issues) link(key, nodeKey('issue', issue.id), 'aim');
    for (const kid of ts?.kpiIds ?? []) link(nodeKey('kpi', kid), key, 'effect');
    for (const kid of s.kpiIds) {
      const kk = kpiKeyOfPack.get(kid);
      if (kk) link(kk, key, 'effect');
    }
    sourceEdges(key, s.sourceIds);
  });

  /* ---------- The people's own "why?" ladders (5 Whys) ---------- */
  if (audience === 'internal') {
    for (const [anchor, steps] of Object.entries(chains)) {
      if (!nodes.has(anchor)) continue;
      let parent = anchor;
      steps.slice(0, WHY_MAX_DEPTH).forEach((s, i) => {
        const key = nodeKey('why', `${anchor}#${s.id}`);
        const confirmed = s.status === 'confirmed';
        const src = s.sourceId ? nodes.get(nodeKey('source', s.sourceId)) : undefined;
        nodes.set(key, {
          key, kind: 'why', id: s.id, name: s.text, order: i, anchor, depth: i + 1,
          figure: L(lang, { ja: `なぜ ${i + 1}/${WHY_MAX_DEPTH}`, en: `Why ${i + 1}/${WHY_MAX_DEPTH}` }),
          tone: confirmed ? 'good' : 'neutral',
          status: confirmed ? L(lang, { ja: '確かめた', en: 'Confirmed' }) : L(lang, { ja: '仮説', en: 'Hypothesis' }),
          bottomLine: L(lang, {
            ja: `${q(lang, s.text)}。${confirmed ? `確かめた方法: ${s.evidence || src?.name || ''}。` : 'まだ確かめていない仮説です。'}`.replace(/。。/g, '。'),
            en: `${q(lang, s.text)}. ${confirmed ? `Confirmed by: ${s.evidence || src?.name || ''}.` : 'A hypothesis not confirmed yet.'}`.replace(/\.\./g, '.'),
          }),
          lines: [
            { label: L(lang, { ja: '確かめ方', en: 'How confirmed' }), value: s.evidence || '—' },
            ...(src ? [{ label: L(lang, { ja: '資料', en: 'Source' }), value: src.name }] : []),
          ],
        });
        link(parent, key, 'cause');
        if (src) link(key, src.key, 'evidence');
        parent = key;
      });
    }
  }

  const aliases = new Map([...kpiKeyOfPack].map(([id, key]) => [nodeKey('kpi', id), key]));
  return { nodes, edges, aliases, ...(ranked[0] ? { start: nodeKey('issue', ranked[0].id) } : nodes.size ? { start: nodes.keys().next().value! } : {}) };
}

/** The ladder under an anchor as nodes, top first. */
export function ladderOf(g: WhyGraph, anchor: string): WhyNode[] {
  return [...g.nodes.values()].filter((n) => n.kind === 'why' && n.anchor === anchor).sort((a, b) => (a.depth ?? 0) - (b.depth ?? 0));
}
