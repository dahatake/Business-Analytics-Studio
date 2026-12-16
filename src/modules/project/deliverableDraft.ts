import { runAgentLoop, type LoopAnswer } from '../../ai/agentLoop.ts';
import { AiLiveError, aiLive, liveErrorCode, type AiRequest, type AiResponse } from '../../ai/client.ts';
import { DELIVERABLE_DRAFT_TIMEOUT_MS } from '../../ai/policy.ts';
import { solutionMoney, type Entity, type EntityOf } from '../../data/schema.ts';
import { makeFormatters, translate, type Lang, type MessageKey } from '../../i18n/core.ts';
import { personaLabel } from '../../state/personas.ts';
import { IMPROVEMENT_STEPS, type ImprovementStep } from '../../state/projects.ts';
import { loc, type Localizable } from '../../state/text.ts';
import { computeAnalysis } from './analysis.ts';
import { describeInsight } from './analysisText.ts';
import { answeredReflection } from './reflection.ts';
import { activeFill, criterionMet, evaluateStep, FILL_FIELDS, fieldHintKey, fieldKey, isQualifiedOut, paybackLimit, paybackYears, qualificationOf, rankedIssues, resultKey, SCHEDULE_LAG_MAX, STEP_DEFS, todoKey, todoWhyKey, type CheckContext, type FillBasis, type FillField } from './deliverables.ts';
import { effectiveWorkflow, useProcessEdits } from '../process/store.ts';
import { workflowForPrompt } from '../process/workflowDraft.ts';
import { externalLinksOf, linksEmpty, linksForPrompt } from './externalLinks.ts';
import { isConfirmedUseCase, useCaseVisible } from '../usecases/store.ts';

/**
 * "Draft with Copilot": a draft of each step's deliverable, grounded only in the Project pack and the project data.
 * The request uses the shared AI gate and never substitutes a mock on failure.
 */

const MARK = '[bas-proj:deliverable:';
const TOP_ISSUES = 3;

type Audience = 'internal' | 'external';
type Bi = { ja: string; en: string };

/** One text per language; picks the active one. */
const L = (lang: Lang, b: Bi) => b[lang];
const provisionalPrefix = (lang: Lang) => translate(lang, 'dlv.draft.provisional');
export const isProvisionalDraftText = (text: string) => text.startsWith(provisionalPrefix('ja')) || text.startsWith(provisionalPrefix('en'));

export interface DraftInput {
  step: ImprovementStep;
  ctx: CheckContext;
  lang: Lang;
  audience: Audience;
  /** D-68 diff update: only these units (field ids and task-<todoId>) are written; `existing` is what stays as it is. */
  diff?: DraftDiff;
}

/** D-68: "diff" writes only what is missing; "full" rewrites every draft (a person's input and approvals are never changed). */
export type DraftMode = 'diff' | 'full';
export interface DraftDiff {
  units: string[];
  existing: Record<string, string>;
}

const recommendationOf = (ctx: CheckContext, audience: Audience, todoId: string) => {
  const recs = ctx.deliverables.recommendations ?? {};
  return recs[`${audience}:${todoId}`] ?? (audience === 'internal' ? recs[todoId] : undefined);
};

/**
 * D-68: what a diff update of the step writes. A field is present when a person entered it or a draft in the current
 * language holds it (a draft in another language is missing); a task is present when it has a draft or an approved
 * recommendation. `existing` is the present text, sent so the new sections agree with it (internal only, like the
 * other project data).
 */
export function draftDiff(input: Omit<DraftInput, 'diff'>, saved?: { fields: Record<string, string>; lang: Lang }): DraftDiff {
  const { step, ctx, lang, audience } = input;
  const doc = ctx.deliverables.docs[step] ?? {};
  const drafted = saved?.lang === lang ? saved.fields : {};
  const units: string[] = [];
  const existing: Record<string, string> = {};
  for (const f of STEP_DEFS[step].fields) {
    const text = doc[f.id]?.text.trim() || (drafted[f.id] && !isProvisionalDraftText(drafted[f.id]!) ? drafted[f.id]!.trim() : '');
    if (text) existing[f.id] = text;
    else units.push(f.id);
  }
  for (const todo of STEP_DEFS[step].todos) {
    const r = recommendationOf(ctx, audience, todo.id);
    const text = (r?.approved?.text ?? r?.draft?.text ?? '').trim();
    if (r?.approved || (r?.draft && !isProvisionalDraftText(r.draft.text))) {
      if (text) existing[`task-${todo.id}`] = text;
    } else units.push(`task-${todo.id}`);
  }
  return { units, existing: audience === 'internal' ? existing : {} };
}

/** Every unit of the step, in the order the draft is written. */
export const draftUnits = (step: ImprovementStep): string[] => [...STEP_DEFS[step].fields.map((f) => f.id), ...STEP_DEFS[step].todos.map((todo) => `task-${todo.id}`)];

/** What may be sent or shared for the audience: everything internally; externally only shareable items with shareable sources. */
export function entityVisible(ctx: Pick<CheckContext, 'pack'>, audience: Audience): (e: Entity) => boolean {
  return (e) => audience === 'internal' || (e.classification === 'shareable' && e.sourceIds.every((id) => ctx.pack.byId.get(id)?.classification === 'shareable'));
}

function visibleOf(ctx: CheckContext, audience: Audience) {
  const show = entityVisible(ctx, audience);
  const of = <K extends Entity['kind']>(kind: K) => ctx.pack.pack.entities.filter((e): e is EntityOf<K> => e.kind === kind && show(e));
  const get = (id: string) => {
    const e = ctx.pack.byId.get(id);
    return e && show(e) ? e : undefined;
  };
  return { of, get, show };
}

const bullets = (lines: string[]) => lines.filter(Boolean).map((l) => `- ${l}`).join('\n');

/** Deterministic draft of every field of the step (both languages share the same facts). */
export function buildDraft({ step, ctx, lang, audience }: DraftInput): Record<string, string> {
  const fmt = makeFormatters(lang);
  const v = visibleOf(ctx, audience);
  const name = (e: { name: Localizable }) => loc(e.name, lang);
  const ranked = rankedIssues(ctx.pack).filter(v.show);
  // FR-347: the person's verdicts decide the scope; the rank only orders the issues still pursued.
  const declined = ranked.filter((i) => isQualifiedOut(ctx.deliverables, i.id));
  const issues = ranked.filter((i) => !isQualifiedOut(ctx.deliverables, i.id));
  const top = issues.slice(0, TOP_ISSUES);
  // Reasons are free text of unknown classification: only an internal draft quotes them.
  const quote = (text: string | undefined) => (text && audience === 'internal' ? L(lang, { ja: `（${text}）`, en: ` (${text})` }) : '');
  const kpisOf = (i: EntityOf<'issue'>) => i.kpiIds.map(v.get).filter((e): e is EntityOf<'kpi'> => e?.kind === 'kpi');
  const causesOf = (i: EntityOf<'issue'>) => i.causeIds.map(v.get).filter((e): e is EntityOf<'cause'> => e?.kind === 'cause');
  const sourcesOf = (e: Entity) => e.sourceIds.map(v.get).filter((s): s is EntityOf<'source'> => s?.kind === 'source').map(name);
  const solutionsOf = (i: EntityOf<'issue'>) => v.of('solution').filter((s) => s.issueIds.includes(i.id));
  const roleOf = (personId: string | undefined, roleText?: Localizable) => {
    const p = personId ? v.get(personId) : undefined;
    if (p?.kind === 'person') return loc(p.role, lang);
    return roleText ? loc(roleText, lang) : L(lang, { ja: '（未定）', en: '(to be named)' });
  };
  /** Missing-data fill label after a filled value, so the text never presents a Copilot estimate as a fact. */
  const fillTag = (e: Entity, field: FillField) => {
    const r = activeFill(ctx.deliverables, e, field);
    if (!r) return '';
    if (r.basis === 'unacquired') return audience === 'internal' ? L(lang, { ja: `（未取得: ${r.note.ja}）`, en: ` (not acquired: ${r.note.en})` }) : L(lang, { ja: '（未取得）', en: ' (not acquired)' });
    if (r.basis === 'evidence') return L(lang, { ja: '（資料に記載）', en: ' (stated in a source)' });
    if (r.basis === 'human') return L(lang, { ja: '（人が入力）', en: ' (entered by a person)' });
    if (r.basis === 'provisional') return ` (${translate(lang, 'dlv.fill.basis.provisional')})`;
    return r.status === 'approved' ? L(lang, { ja: '（Copilot 推定・承認済み）', en: ' (Copilot estimate, approved)' }) : L(lang, { ja: '（Copilot 推定・レビュー待ち）', en: ' (Copilot estimate, awaiting review)' });
  };
  const ownerOf = (e: Entity & { ownerId?: string | undefined; ownerRole?: Localizable | undefined }) => `${roleOf(e.ownerId, e.ownerRole)}${fillTag(e, 'ownerRole')}`;
  const money = (s: EntityOf<'solution'>, field: 'costJpy' | 'annualBenefitJpy') => `${fmt.yenCompact(s[field])}${fillTag(s, field)}`;
  const deadlineOf = (k: EntityOf<'kpi'>) => ctx.kpi.kpis.find((p) => p.id === k.id)?.deadline ?? loc(k.period, lang);
  const num = (n: number, unit: Localizable) => `${fmt.number(n)} ${loc(unit, lang)}`;
  const uniq = <T,>(xs: T[]) => [...new Set(xs)];
  const topKpis = uniq(top.flatMap(kpisOf));

  const part = (key: 'define' | 'asis' | 'kpi' | 'usecase' | 'plan'): Record<string, string> => {
  switch (key) {
    case 'define': {
      const rest = issues.slice(TOP_ISSUES);
      return {
        problem: bullets(top.map((i) => {
          const k = kpisOf(i)[0];
          const gap = k ? L(lang, { ja: `（${name(k)}: 現状 ${num(k.current, k.unit)}、目標 ${num(k.target, k.unit)}）`, en: ` (${name(k)}: now ${num(k.current, k.unit)}, target ${num(k.target, k.unit)})` }) : '';
          return `${name(i)}: ${loc(i.description, lang)}${gap}`;
        })),
        impact: bullets(top.map((i) => {
          const known = solutionsOf(i).flatMap((s) => (s.annualBenefitJpy === undefined ? [] : [s.annualBenefitJpy]));
          const benefit = known.length ? known.reduce((a, b) => a + b, 0) : undefined;
          return L(lang, {
            ja: `${name(i)}: 影響度 ${i.impact}/5、解決した場合の年間効果の見込み ${fmt.yenCompact(benefit)}`,
            en: `${name(i)}: impact ${i.impact}/5, expected annual benefit if solved ${fmt.yenCompact(benefit)}`,
          });
        })),
        scopeIn: bullets([
          L(lang, { ja: `優先度の上位 ${top.length} 課題（影響度 60・実現性 40 の重み）`, en: `The top ${top.length} issues by priority (weights: impact 60, feasibility 40)` }),
          ...top.map(name),
        ]),
        scopeOut: rest.length || declined.length
          ? bullets([
            ...(declined.length ? [L(lang, { ja: '取り組まないと判断した課題（現状分析での見極め）', en: 'Issues qualified out (As-Is qualification)' })] : []),
            ...declined.map((i) => {
              const q = qualificationOf(ctx.deliverables, i.id)!;
              const verdict = L(lang, q.verdict === 'no' ? { ja: '取り組まない', en: 'no' } : { ja: '今は取り組まない', en: 'not now' });
              return `${name(i)}: ${verdict}${quote(q.reason)}`;
            }),
            ...(rest.length ? [L(lang, { ja: '今回は扱わない（次の段階で再評価）', en: 'Not in this phase (re-assess in the next phase)' }), ...rest.map(name)] : []),
          ])
          : L(lang, { ja: '対象外の課題はなし（すべての課題を扱う）', en: 'No issue is out of scope (all issues are covered)' }),
        sponsor: bullets(uniq(topKpis.map(ownerOf)).map((who) => L(lang, {
          ja: `${who}（KPI「${topKpis.filter((k) => ownerOf(k) === who).map(name).join('」「')}」の責任者）`,
          en: `${who} (accountable for ${topKpis.filter((k) => ownerOf(k) === who).map(name).join(', ')})`,
        }))),
        hypotheses: bullets(top.flatMap((i) => causesOf(i).map((c) => {
          const src = sourcesOf(c);
          return L(lang, {
            ja: `【仮説】${name(i)} ← ${name(c)}: ${loc(c.description, lang)}${src.length ? `（出典: ${src.join('、')}）` : '（出典なし・要確認）'}`,
            en: `[Hypothesis] ${name(i)} ← ${name(c)}: ${loc(c.description, lang)}${src.length ? ` (source: ${src.join(', ')})` : ' (no source, to be checked)'}`,
          });
        }))),
        success: bullets(topKpis.map((k) => L(lang, {
          ja: `${name(k)} を ${num(k.baseline, k.unit)} から ${num(k.target, k.unit)} にする（期限 ${deadlineOf(k)}）`,
          en: `${name(k)} from ${num(k.baseline, k.unit)} to ${num(k.target, k.unit)} (by ${deadlineOf(k)})`,
        }))),
      };
    }
    case 'asis': {
      const deals = v.of('deal').length;
      const deliverables = v.of('deliverable').length;
      const invoices = v.of('invoice');
      const overdue = invoices.filter((i) => i.status === 'overdue').length;
      const analyses = ctx.analysis.analyses.map((a) => `${loc(a.title, lang)}: ${describeInsight(computeAnalysis(a), (k, vars) => translate(lang, k, vars))}`);
      const causes = uniq(top.flatMap(causesOf));
      const unsourced = causes.filter((c) => sourcesOf(c).length === 0);
      const internal = ctx.pack.pack.entities.filter((e) => e.classification === 'internal').length;
      const solutions = uniq(top.flatMap(solutionsOf));
      const inits = v.of('initiative').filter((i) => solutions.some((s) => s.id === i.solutionId));
      const span = inits.length ? `${inits.map((i) => i.start).sort()[0]} – ${inits.map((i) => i.end).sort().at(-1)}` : '—';
      return {
        currentProcess: bullets([
          L(lang, { ja: `受注 ${deals} 件 → 納品 ${deliverables} 件 → 請求 ${invoices.length} 件（うち支払期限の超過 ${overdue} 件）`, en: `${deals} deals → ${deliverables} deliveries → ${invoices.length} invoices (${overdue} overdue)` }),
          ...causes.map((c) => `${name(c)}: ${loc(c.description, lang)}`),
        ]),
        evidence: bullets([
          ...topKpis.map((k) => {
            const src = sourcesOf(k);
            return L(lang, {
              ja: `${name(k)}: 基準 ${num(k.baseline, k.unit)} → 現状 ${num(k.current, k.unit)}（${loc(k.period, lang)}${src.length ? `、出典: ${src.join('、')}` : ''}）`,
              en: `${name(k)}: baseline ${num(k.baseline, k.unit)} → now ${num(k.current, k.unit)} (${loc(k.period, lang)}${src.length ? `, source: ${src.join(', ')}` : ''})`,
            });
          }),
          ...analyses,
        ]),
        rootCause: bullets(top.map((i) => L(lang, {
          ja: `${name(i)}: 真因の候補は「${causesOf(i).map(name).join('」「') || '未特定'}」。なぜなぜで 1 段深め、現場で確かめるまでは仮説として扱う`,
          en: `${name(i)}: candidate root cause "${causesOf(i).map(name).join('", "') || 'not identified'}". Ask "why" once more and treat it as a hypothesis until checked on site`,
        }))),
        dataGaps: bullets([
          ...causes.map((c) => L(lang, { ja: `「${name(c)}」を裏づける件数・時間・金額のデータ`, en: `Counts, hours or amounts that back "${name(c)}"` })),
          ...unsourced.map((c) => L(lang, { ja: `「${name(c)}」の出典（現在なし）`, en: `A source for "${name(c)}" (none yet)` })),
          internal > 0 && audience === 'internal' ? L(lang, { ja: `社外秘の項目 ${internal} 件は、社外と共有する前に扱いを確認する`, en: `Confirm how to handle the ${internal} internal items before sharing outside` }) : '',
        ]),
        constraints: bullets([
          L(lang, { ja: `予算: 上位課題の解決策の投資額は合計 ${fmt.yenCompact(solutions.reduce((a, s) => a + (s.costJpy ?? 0), 0))}`, en: `Budget: the solutions for the top issues need ${fmt.yenCompact(solutions.reduce((a, s) => a + (s.costJpy ?? 0), 0))} in total` }),
          L(lang, { ja: `期間: 関連する施策の期間は ${span}`, en: `Time: the related initiatives run ${span}` }),
          L(lang, { ja: `体制: KPI の責任者 ${uniq(topKpis.map(ownerOf)).length} 名が兼務で対応する前提`, en: `People: ${uniq(topKpis.map(ownerOf)).length} KPI owners work on this alongside their jobs` }),
          // What stopped it before will stop it again unless something is different this time (FR-347).
          ...top.map((i) => {
            const different = qualificationOf(ctx.deliverables, i.id)?.different;
            return different
              ? L(lang, { ja: `${name(i)}: 今回は何が違うか${quote(different) || '（記録済み）'}`, en: `${name(i)}: what is different this time${quote(different) || ' (recorded)'}` })
              : L(lang, { ja: `${name(i)}: これまで解決を妨げたものと、今回は何が違うかを確かめる（何も違わなければ結果も変わらない）`, en: `${name(i)}: confirm what stopped it before and what is different this time (if nothing is different, nothing will be)` });
          }),
        ]),
      };
    }
    case 'kpi': {
      const allKpis = v.of('kpi');
      const projectNames = new Map(ctx.kpi.kpis.map((k) => [k.id, k]));
      const trees = ctx.kpi.okrs.length
        ? ctx.kpi.okrs.map((o) => `${loc(o.objective, lang)} → ${o.keyResults.map((kr) => { const k = projectNames.get(kr.kpiId); return k ? loc(k.name, lang) : kr.kpiId; }).join(' / ')}`)
        : issues.map((i) => `${name(i)} → ${kpisOf(i).map(name).join(' / ') || '—'}`);
      const dir = (k: EntityOf<'kpi'>) => L(lang, k.direction === 'decrease' ? { ja: '減らす', en: 'lower is better' } : { ja: '増やす', en: 'higher is better' });
      return {
        kpiTree: bullets(trees),
        formula: bullets(allKpis.map((k) => L(lang, { ja: `${name(k)}: ${loc(k.description, lang)}（単位 ${loc(k.unit, lang)}、${dir(k)}）`, en: `${name(k)}: ${loc(k.description, lang)} (unit ${loc(k.unit, lang)}, ${dir(k)})` }))),
        dataSource: bullets(allKpis.map((k) => {
          const src = sourcesOf(k);
          return `${name(k)}: ${src.length ? src.join(L(lang, { ja: '、', en: ', ' })) : L(lang, { ja: '出典なし（取得元を決める）', en: 'no source (decide where it comes from)' })}`;
        })),
        frequency: bullets(allKpis.map((k) => `${name(k)}: ${loc(k.period, lang)}`)),
        owner: bullets(allKpis.map((k) => `${name(k)}: ${ownerOf(k)}`)),
      };
    }
    case 'usecase': {
      const ucs = ctx.useCases.filter((u) => isConfirmedUseCase(u) && useCaseVisible(u, audience, ctx.pack.byId));
      const kpiName = (id: string) => {
        const e = v.get(id);
        if (e?.kind === 'kpi') return `${name(e)} ${num(e.target, e.unit)}`;
        const p = ctx.kpi.kpis.find((k) => k.id === id);
        return p ? `${loc(p.name, lang)} ${num(p.target, p.unit)}` : null;
      };
      const solutions = uniq(ucs.flatMap((u) => u.relatedIds.map(v.get).filter((e): e is EntityOf<'solution'> => e?.kind === 'solution')));
      const internalUcs = ucs.filter((u) => u.relatedIds.some((id) => ctx.pack.byId.get(id)?.classification === 'internal')).length;
      return {
        actors: bullets(uniq(ucs.map((u) => u.persona)).map((p) => `${translate(lang, personaLabel(p) as MessageKey)}: ${ucs.filter((u) => u.persona === p).map((u) => loc(u.name, lang)).join(L(lang, { ja: '、', en: ', ' }))}`)),
        scenario: bullets(ucs.map((u) => `${loc(u.name, lang)}: ${u.steps.map((s) => loc(s.title, lang)).join(' → ')}`)),
        acceptance: bullets(ucs.map((u) => {
          const targets = u.relatedIds.map(kpiName).filter((x): x is string => x !== null);
          const effect = u.effect ? loc(u.effect, lang) : L(lang, { ja: '効果は未記入', en: 'effect not written' });
          return targets.length
            ? L(lang, { ja: `${loc(u.name, lang)}: ${effect}（KPI ${targets.join('、')} に達したら合格）`, en: `${loc(u.name, lang)}: ${effect} (accepted when KPI ${targets.join(', ')} is reached)` })
            : `${loc(u.name, lang)}: ${effect}`;
        })),
        dataNeeds: bullets(solutions.map((s) => `${name(s)}: ${s.msProducts.join(', ')}`)),
        risks: bullets([
          L(lang, { ja: '現場の操作の負荷が増えないこと（試行で手順を数える）', en: 'Field work must not get heavier (count the steps in the pilot)' }),
          L(lang, { ja: '必要なデータがそろうまで効果を測れない（現状分析のデータの不足を参照）', en: 'The effect cannot be measured until the data is in place (see the as-is data gaps)' }),
          internalUcs > 0 && audience === 'internal' ? L(lang, { ja: `社外秘の項目に関わるユースケース ${internalUcs} 件は共有の範囲に注意`, en: `${internalUcs} use cases touch internal items; watch the sharing scope` }) : '',
        ]),
      };
    }
    case 'plan': {
      const inits = [...v.of('initiative')].sort((a, b) => a.start.localeCompare(b.start));
      const solutions = v.of('solution');
      const solName = (id: string) => { const s = v.get(id); return s ? name(s) : '—'; };
      const cost = solutions.reduce((a, s) => a + (s.costJpy ?? 0), 0);
      const benefit = solutions.reduce((a, s) => a + (s.annualBenefitJpy ?? 0), 0);
      const unconfirmed = solutions.filter((s) => !solutionMoney(s)).length;
      const unconfirmedNote = (unconfirmed ? L(lang, { ja: `（金額が未確認の ${unconfirmed} 件を除く）`, en: ` (excluding ${unconfirmed} with no confirmed amount)` }) : '')
        + (solutions.some((s) => (['costJpy', 'annualBenefitJpy'] as const).some((f) => activeFill(ctx.deliverables, s, f)?.basis === 'estimate'))
          ? L(lang, { ja: '（Copilot 推定を含む）', en: ' (includes Copilot estimates)' }) : '');
      const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
      const lagging = inits.filter((i) => {
        const span = day(i.end) - day(i.start);
        if (span <= 0 || ctx.today <= i.start) return false;
        const expected = Math.min(1, (day(ctx.today) - day(i.start)) / span);
        return expected - i.progress > SCHEDULE_LAG_MAX;
      });
      const kpiOwnerOf = (solutionId: string) => {
        const s = v.get(solutionId);
        const k = s?.kind === 'solution' ? s.kpiIds.map(v.get).find((e) => e?.kind === 'kpi') : undefined;
        return k?.kind === 'kpi' ? ownerOf(k) : roleOf(undefined);
      };
      const next = inits.find((i) => i.progress === 0 && i.start >= ctx.today) ?? inits.find((i) => i.progress < 1);
      const solOrInit = (id: string) => {
        const e = v.get(id);
        return e ? name(e) : id;
      };
      return {
        roadmap: bullets(inits.map((i) => L(lang, {
          ja: `${i.start}〜${i.end} ${name(i)}（${solName(i.solutionId)}、進捗 ${fmt.percent(i.progress)}${i.dependsOn.length ? `、前提: ${i.dependsOn.map(solOrInit).join('、')}` : ''}）`,
          en: `${i.start} – ${i.end} ${name(i)} (${solName(i.solutionId)}, ${fmt.percent(i.progress)} done${i.dependsOn.length ? `, after: ${i.dependsOn.map(solOrInit).join(', ')}` : ''})`,
        }))),
        businessCase: bullets([
          ...solutions.map((s) => {
            const m = solutionMoney(s);
            const built = paybackYears(s, inits);
            if (!m || built === null) {
              return L(lang, {
                ja: `${name(s)}: 投資 ${money(s, 'costJpy')}、年間効果 ${money(s, 'annualBenefitJpy')}（未確認。社内の見積書・稟議で確認してから回収期間を判断する）`,
                en: `${name(s)}: invest ${money(s, 'costJpy')}, annual benefit ${money(s, 'annualBenefitJpy')} (unconfirmed; check an internal estimate or approval document before judging payback)`,
              });
            }
            return L(lang, {
              ja: `${name(s)}: 投資 ${money(s, 'costJpy')}、年間効果 ${money(s, 'annualBenefitJpy')}、回収 ${fmt.number(m.cost / m.benefit)} 年（構築期間を含め ${fmt.number(built)} 年）`,
              en: `${name(s)}: invest ${money(s, 'costJpy')}, annual benefit ${money(s, 'annualBenefitJpy')}, payback ${fmt.number(m.cost / m.benefit)} years (${fmt.number(built)} years with the build period)`,
            });
          }),
          L(lang, { ja: `合計: 投資 ${fmt.yenCompact(cost)}、年間効果 ${fmt.yenCompact(benefit)}${unconfirmedNote}（回収の上限は構築期間を含め ${fmt.number(paybackLimit(ctx.deliverables))} 年）`, en: `Total: invest ${fmt.yenCompact(cost)}, annual benefit ${fmt.yenCompact(benefit)}${unconfirmedNote} (payback limit ${fmt.number(paybackLimit(ctx.deliverables))} years, build period included)` }),
        ]),
        raci: bullets(inits.map((i) => L(lang, {
          ja: `${name(i)}: 実行責任（R）${ownerOf(i)} / 説明責任（A）${kpiOwnerOf(i.solutionId)} / 相談（C）IT 部門 / 報告（I）経営会議`,
          en: `${name(i)}: Responsible ${ownerOf(i)} / Accountable ${kpiOwnerOf(i.solutionId)} / Consulted IT / Informed executive meeting`,
        }))),
        risks: bullets([
          ...inits.filter((i) => i.dependsOn.length).map((i) => L(lang, { ja: `${name(i)} は前提の施策が遅れると連鎖して遅れる`, en: `${name(i)} slips if the initiative it depends on slips` })),
          ...lagging.map((i) => L(lang, { ja: `${name(i)} は予定より遅れている（進捗 ${fmt.percent(i.progress)}、${ctx.today} 時点）`, en: `${name(i)} is behind schedule (${fmt.percent(i.progress)} done as of ${ctx.today})` })),
          L(lang, { ja: '効果は KPI で確かめ、試行の結果が出るまで展開の投資を確定しない', en: 'Confirm the effect with the KPIs; do not commit the rollout budget before the pilot results' }),
        ]),
        ask: bullets([
          L(lang, { ja: `投資総額 ${fmt.yenCompact(cost)}${unconfirmedNote} の承認`, en: `Approve the total investment of ${fmt.yenCompact(cost)}${unconfirmedNote}` }),
          next ? L(lang, { ja: `次の施策「${name(next)}」の開始（${next.start}）`, en: `Start the next initiative "${name(next)}" (${next.start})` }) : '',
          L(lang, { ja: 'KPI の目標値と期限の確定', en: 'Fix the KPI targets and deadlines' }),
        ]),
      };
    }
  }
  };

  switch (step) {
    case 'asis': {
      const { hypotheses: _h, success: _s, ...define } = part('define');
      return { ...define, ...part('asis') };
    }
    case 'tobe': {
      const { hypotheses, success } = part('define');
      const objectives = ctx.objectives ?? [];
      const linked = new Set([...(ctx.projectObjectiveIds ?? []), ...ctx.kpi.okrs.flatMap((o) => o.companyObjectiveIds ?? [])]);
      const anchor = objectives.filter((o) => linked.has(o.id)).map((o) => o.text);
      const solutions = uniq(top.flatMap(solutionsOf));
      return {
        vision: bullets([
          ...(anchor.length ? anchor : objectives.map((o) => o.text)).map((o) => L(lang, { ja: `経営目標: ${o}`, en: `Company objective: ${o}` })),
          ...topKpis.map((k) => L(lang, { ja: `${deadlineOf(k)} までに ${name(k)} が ${num(k.target, k.unit)} になっている`, en: `By ${deadlineOf(k)}, ${name(k)} is ${num(k.target, k.unit)}` })),
        ]),
        toBeProcess: bullets(solutions.map((s) => `${name(s)}: ${loc(s.description, lang)}`)),
        gap: bullets(topKpis.map((k) => L(lang, {
          ja: `${name(k)}: 現状 ${num(k.current, k.unit)} → 目標 ${num(k.target, k.unit)}（差 ${num(Math.abs(k.target - k.current), k.unit)}）`,
          en: `${name(k)}: now ${num(k.current, k.unit)} → target ${num(k.target, k.unit)} (gap ${num(Math.abs(k.target - k.current), k.unit)})`,
        }))),
        hypotheses: hypotheses ?? '',
        success: success ?? '',
      };
    }
    case 'kpi': return part('kpi');
    case 'solution': {
      const solutions = v.of('solution');
      return {
        options: bullets(solutions.map((s) => L(lang, {
          ja: `${name(s)}: 投資 ${money(s, 'costJpy')}、年間効果 ${money(s, 'annualBenefitJpy')}${s.msProducts.length ? `（${s.msProducts.join(', ')}）` : ''}`,
          en: `${name(s)}: invest ${money(s, 'costJpy')}, annual benefit ${money(s, 'annualBenefitJpy')}${s.msProducts.length ? ` (${s.msProducts.join(', ')})` : ''}`,
        }))),
        ...part('usecase'),
      };
    }
    case 'deliverable': return part('plan');
  }
}

export function draftToText(fields: Record<string, string>): string {
  return Object.entries(fields).map(([id, text]) => `### ${id}\n${text}`).join('\n\n');
}

/** Reads "### fieldId" sections (the format asked from the model, and produced by the mock). Unknown ids are dropped. */
export function parseDraftText(step: ImprovementStep, text: string): Record<string, string> {
  const known = new Set(STEP_DEFS[step].fields.map((f) => f.id));
  const out: Record<string, string> = {};
  let current: string | null = null;
  let buf: string[] = [];
  const flush = () => {
    if (current && known.has(current)) {
      const body = buf.join('\n').trim();
      if (body) out[current] = body;
    }
  };
  for (const line of text.split(/\r?\n/)) {
    const m = /^#{2,3}\s*([A-Za-z0-9-]+)\s*$/.exec(line.trim());
    if (m) {
      flush();
      current = m[1]!;
      buf = [];
    } else if (current) buf.push(line);
  }
  flush();
  return out;
}

/** A mock is deliberately cautious: it cannot infer a customer's actual cause. */
export function buildTaskDrafts({ step, ctx, lang }: DraftInput): Record<string, string> {
  const tr = (k: MessageKey, vars?: Record<string, string | number>) => translate(lang, k, vars);
  return Object.fromEntries(evaluateStep(step, ctx).map((r) => {
    const status = r.outcome ? tr(resultKey(r.outcome.code), r.outcome.vars) : tr(criterionMet(r) ? 'dlv.status.done' : 'dlv.waiting');
    const cause = r.todo.id === 'define-causes' && !criterionMet(r);
    const guidance = cause
      ? L(lang, {
        ja: '選択肢: 業務手順、担当・体制、システム・データのいずれかに原因がある可能性、または複数の要因。推奨: まず担当者への聞き取りと記録の照合で候補を絞る。理由: 現時点では原因を裏付ける情報が不足し、特定の原因を最良とは判断できない。仮説を登録する際は出典と検証方法を記録する。',
        en: 'Options: process, people or organization, systems or data, or a combination. Recommendation: interview the people involved and check records first. Reason: there is not enough evidence to identify a best cause. Record the source and how each hypothesis will be tested.',
      })
      : L(lang, {
        ja: '選択肢: 既存データを確認・修正する、または不足情報を収集してから判断する。推奨: 根拠を確認し、不足があれば収集する。理由: 根拠のない確定や完了判定を避けるため。',
        en: 'Options: check and correct existing data, or collect missing information before deciding. Recommendation: check the evidence and collect what is missing. Reason: avoid an unsupported decision or completion.',
      });
    return [r.todo.id, `${status}\n${tr(todoWhyKey(r.todo.id))}\n${guidance}`];
  }));
}

export function parseTaskDrafts(step: ImprovementStep, text: string): Record<string, string> {
  const known = new Set(STEP_DEFS[step].todos.map((todo) => todo.id));
  const result: Record<string, string> = {};
  let id: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const heading = /^#{2,3}\s*([A-Za-z0-9-]+)\s*$/.exec(line.trim());
    if (heading) {
      const key = heading[1]!.startsWith('task-') ? heading[1]!.slice(5) : '';
      id = known.has(key) ? key : null;
    } else if (id) result[id] = `${result[id] ?? ''}${line}\n`;
  }
  return Object.fromEntries(Object.entries(result).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
}

const TASK_SECTIONS = {
  ja: ['事実・根拠', '不足情報', '仮説', '選択肢', '推奨', '理由', '検証', '影響'],
  en: ['Facts and evidence', 'Missing information', 'Hypotheses', 'Options', 'Recommendation', 'Reasoning', 'Verification', 'Impact'],
} as const;

function completeTaskDraft(text: string, lang: Lang): boolean {
  const lines = text.split(/\r?\n/).map((line) => line.replace(/\*\*/g, '').trim().replace(/^[-*]\s*/, ''));
  return TASK_SECTIONS[lang].every((label) => lines.some((line) => {
    const rest = line.slice(label.length);
    return line.startsWith(label) && /^[:：]\s*\S/.test(rest);
  }));
}

/**
 * D-44: a step with more sections than this is drafted in two calls (fields, then tasks), so one answer never has to hold
 * every section plus the model's reasoning within the output cap. Today only "asis" (10 fields + 12 tasks) is split.
 */
export const DRAFT_SPLIT_SECTIONS = 16;
export type DraftPart = 'fields' | 'tasks';
export interface DraftCallProgress {
  part: DraftPart | null;
  current: number;
  total: number;
  retry: boolean;
  repair?: boolean;
}

/** The calls a step's draft needs: one with every section, or the fields and the tasks separately (D-68: of the units a diff writes). */
export function draftParts(step: ImprovementStep, units?: readonly string[]): (DraftPart | null)[] {
  if (!units) return STEP_DEFS[step].fields.length + STEP_DEFS[step].todos.length > DRAFT_SPLIT_SECTIONS ? ['fields', 'tasks'] : [null];
  const tasks = units.filter((u) => u.startsWith('task-')).length;
  return units.length > DRAFT_SPLIT_SECTIONS && tasks > 0 && tasks < units.length ? ['fields', 'tasks'] : [null];
}

/** The live prompt: what to write, the fields and the project data that is not in the entity context. */
export function draftPrompt(input: DraftInput, part: DraftPart | null = null, only?: ReadonlySet<string>): string {
  const { step, ctx, lang, audience, diff } = input;
  const tr = (k: MessageKey) => translate(lang, k);
  const subset = only ?? (diff ? new Set(diff.units) : undefined);
  const wantField = (id: string) => !subset || subset.has(id);
  const wantTask = (id: string) => !subset || subset.has(`task-${id}`);
  const fields = STEP_DEFS[step].fields.filter((f) => wantField(f.id)).map((f) => `- ${f.id}: ${tr(fieldKey(step, f.id))} — ${tr(fieldHintKey(step, f.id))}`).join('\n');
  const tasks = evaluateStep(step, ctx).filter((r) => wantTask(r.todo.id)).map((r) => `- task-${r.todo.id}: ${tr(todoKey(r.todo.id))}; ${audience === 'external' ? '' : (r.outcome ? translate(lang, resultKey(r.outcome.code), r.outcome.vars) : tr(criterionMet(r) ? 'dlv.status.done' : 'dlv.waiting'))}`).join('\n');
  const links = externalLinksOf(ctx.pack);
  const reflections = audience === 'internal' ? ctx.analysis.analyses.flatMap((a) => {
    const answers = answeredReflection(a, computeAnalysis(a), (k, vars) => translate(lang, k, vars));
    return answers.length ? [{ analysis: loc(a.title, lang), answers }] : [];
  }) : [];
  const project = audience === 'internal' ? {
    workflow: workflowForPrompt(effectiveWorkflow(useProcessEdits.getState().value).workflow),
    upstreamDeliverables: Object.fromEntries(IMPROVEMENT_STEPS.slice(0, IMPROVEMENT_STEPS.indexOf(step)).map((previous) => [
      previous,
      Object.fromEntries(Object.entries(ctx.deliverables.docs[previous] ?? {}).filter(([, value]) => value.text.trim()).map(([id, value]) => [
        id, { text: value.text, author: value.author, mock: value.mock ?? false },
      ])),
    ])),
    decisions: ctx.discussion.records.filter((r) => r.kind === 'decision').map((r) => loc(r.text, lang)),
    ...(reflections.length ? { reflections } : {}),
    ...(linksEmpty(links) ? {} : { externalLinks: linksForPrompt(links, lang) }),
    kpis: ctx.kpi.kpis.map((k) => ({ name: loc(k.name, lang), baseline: k.baseline, current: k.current, target: k.target, deadline: k.deadline })),
    useCases: ctx.useCases.filter(isConfirmedUseCase).map((u) => ({ name: loc(u.name, lang), effect: u.effect ? loc(u.effect, lang) : '', steps: u.steps.length })),
    qualifications: Object.entries(ctx.deliverables.qualifications ?? {}).filter(([id]) => ctx.pack.byId.get(id)?.kind === 'issue').map(([issueId, q]) => ({
      issueId, verdict: q.verdict, reason: q.reason, ...(q.different ? { differentThisTime: q.different } : {}),
    })),
  } : null;
  const entities = draftEntities(ctx, audience);
  const show = entityVisible(ctx, audience);
  const hasFill = (entity: Entity) => FILL_FIELDS.some((field) => activeFill(ctx.deliverables, entity, field));
  const filledProducts = ctx.pack.pack.entities.filter((e): e is EntityOf<'product'> => e.kind === 'product' && show(e) && hasFill(e));
  const siteIds = new Set(filledProducts.map((e) => e.siteId));
  const filledSites = ctx.pack.pack.entities.filter((e) => e.kind === 'site' && show(e) && (siteIds.has(e.id) || hasFill(e)));
  entities.push(...filledProducts, ...filledSites);
  const visibleIds = new Set(entities.map((e) => e.id));
  const labelText: Record<FillBasis, string> = { evidence: 'stated in a source', estimate: 'Copilot estimate', provisional: 'BAS rule-based placeholder', unacquired: 'not acquired', human: 'entered by a person' };
  const labelsOf = (e: Entity) => {
    const labels = Object.fromEntries(FILL_FIELDS.flatMap((f) => {
      const r = activeFill(ctx.deliverables, e, f);
      return r ? [[f, `${labelText[r.basis]}${r.basis === 'estimate' || r.basis === 'provisional' ? (r.status === 'approved' ? ', approved' : ', awaiting review') : ''}`]] : [];
    }));
    return Object.keys(labels).length ? { valueLabels: labels } : {};
  };
  const facts = entities.map((e) => ({
    id: e.id, kind: e.kind, name: loc(e.name, lang), description: loc(e.description, lang), sourceIds: e.sourceIds.filter((id) => visibleIds.has(id)),
    ...(e.kind === 'issue' ? { causeIds: e.causeIds.filter((id) => visibleIds.has(id)), kpiIds: e.kpiIds.filter((id) => visibleIds.has(id)), qualification: qualificationOf(ctx.deliverables, e.id)?.verdict ?? 'unqualified' } : {}),
    ...(e.kind === 'kpi' ? { baseline: e.baseline, current: e.current, target: e.target, unit: loc(e.unit, lang), period: loc(e.period, lang), direction: e.direction, scale: e.scale } : {}),
    ...(e.kind === 'solution' ? { issueIds: e.issueIds.filter((id) => visibleIds.has(id)), kpiIds: e.kpiIds.filter((id) => visibleIds.has(id)), costJpy: e.costJpy, annualBenefitJpy: e.annualBenefitJpy } : {}),
    ...(e.kind === 'initiative' ? { solutionId: visibleIds.has(e.solutionId) ? e.solutionId : null, start: e.start, end: e.end, progress: e.progress } : {}),
    ...(e.kind === 'site' ? { role: e.role, lat: e.lat, lon: e.lon, capacityTPerMonth: e.capacityTPerMonth } : {}),
    ...(e.kind === 'product' ? { siteId: e.siteId && visibleIds.has(e.siteId) ? e.siteId : undefined, unitPriceJpy: e.unitPriceJpy } : {}),
    ...((e.kind === 'kpi' || e.kind === 'initiative') && e.ownerRole && activeFill(ctx.deliverables, e, 'ownerRole') ? { ownerRole: loc(e.ownerRole, lang) } : {}),
    ...labelsOf(e),
  }));
  const labelled = facts.some((f) => 'valueLabels' in f);
  const fieldLines = [
    'Answer with one section per field, each starting with a line "### <fieldId>". Fields:',
    fields,
  ];
  const taskLines = [
    `${part === 'tasks' || (subset && !fields) ? 'Answer with' : 'Also write'} one section per task using "### task-<id>". The app checks that each task has exactly these labelled lines, each with content:`,
    TASK_SECTIONS[lang].map((label) => `- ${label}: ...`).join('\n'),
    'List at least two practical options, recommend one and explain why it is preferable, identify evidence and missing information, label inferred causes and consequences as hypotheses, state assumptions and how to verify them. For impact, state what could change and which inputs would calculate it, since a forecast needs those inputs first. If no evidence exists, say so and recommend how to obtain it.',
    tasks,
  ];
  // D-82: the marker line first (mocks and logs key on it), then the long data, then the instructions and the format.
  return [
    `${MARK}${step}]`,
    '<project_data>',
    `Entity facts and relationships: ${JSON.stringify(facts)}`,
    `Project data: ${JSON.stringify(project)}`,
    ...(diff && Object.keys(diff.existing).length ? [`Existing sections: ${JSON.stringify(diff.existing)}`] : []),
    '</project_data>',
    `Write a draft of "${tr(`dlv.${step}.name` as MessageKey)}" in ${lang === 'ja' ? 'Japanese' : 'English'}, grounded in the project data above.`,
    ...(part === 'fields' ? ['This call covers only the fields; the tasks are drafted in a separate call, so write no task sections.'] : []),
    ...(part === 'tasks' ? ['This call covers only the tasks; the fields are drafted in a separate call, so write no field sections.'] : []),
    'Mark hypotheses as such and include numbers, units and dates where the data has them.',
    ...(labelled ? ['"valueLabels" say how a value was obtained. Write the label next to every such value (for example "(Copilot estimate, awaiting review)"); never present an estimate or a BAS placeholder as a confirmed fact, and say where to obtain a value that is not acquired.'] : []),
    'Upstream deliverables are previously applied project text, not independently verified evidence. Keep their hypotheses, mock and provisional labels, and treat them as earlier drafts rather than new observations or proof of human sign-off.',
    ...(audience === 'internal' && !linksEmpty(links) ? [`"externalLinks" are the business partners (other companies and departments) and the external APIs and data of the project, each with the steps it affects. In this step (${step}) use the ones whose steps include it, name them as written, and add no partner, API or data that is not listed.`] : []),
    'Each issue has a qualification by a person: "pursue", "notNow" or "no" (decided not to solve now; list it as out of scope with its reason and draft no solution, use case or KPI for it) or "unqualified" (a yellow light: say what evidence and impact would decide it; do not assume it must be solved).',
    ...(reflections.length ? ['"reflections" are answers people typed to the questions under the analysis results. Treat them as their observations, not verified facts; keep their meaning, never answer unanswered questions on their behalf, and where an answer says something is not yet known, write it as an open question.'] : []),
    ...(only ? ['This is a repair call: the other sections were already accepted, so write just the sections listed below, each complete.'] : []),
    ...(diff && !only ? ['This call completes a deliverable that is partly written: the other sections already exist (entered by a person or drafted earlier) and stay as they are, so write just the missing sections listed below, each complete.'] : []),
    ...(diff && Object.keys(diff.existing).length ? ['"Existing sections" in the project data are already in the deliverable: keep the new sections consistent with them and build on them rather than repeating or rewriting them.'] : []),
    ...(part === 'tasks' || (subset && !fields) ? [] : fieldLines),
    ...(part === 'fields' || (subset && !tasks) ? [] : taskLines),
  ].join('\n');
}

/** Entities the draft is grounded in (what a live model would receive, after redaction by the gate). */
export function draftEntities(ctx: CheckContext, audience: Audience = 'internal'): Entity[] {
  const kinds = new Set(['issue', 'cause', 'kpi', 'solution', 'initiative', 'source']);
  const { show } = visibleOf(ctx, audience);
  return ctx.pack.pack.entities.filter((e) => kinds.has(e.kind) && show(e));
}

export function draftRequest(input: DraftInput, part: DraftPart | null = null): AiRequest {
  return { use: 'deliverableDraft', lang: input.lang, prompt: draftPrompt(input, part), entities: draftEntities(input.ctx, input.audience), sendEntityContext: false, timeoutMs: DELIVERABLE_DRAFT_TIMEOUT_MS };
}

function provisionalSections(input: DraftInput, missing: string[]): Record<string, string> {
  const { lang, step } = input;
  const tr = (key: MessageKey) => translate(lang, key);
  const known = input.audience === 'internal' && missing.some((id) => !id.startsWith('task-')) ? buildDraft(input) : {};
  const taskSteps = [
    { ja: '根拠を確認する、または判断を保留する。', en: 'Check the evidence, or defer the decision.' },
    { ja: '資料と担当者を確認する。', en: 'Check the records and consult the owner.' },
    { ja: '未検証のまま判断・完了扱いにしないため。', en: 'Do not decide or mark work done without verification.' },
    { ja: '元資料と担当者の回答を照合する。', en: "Cross-check the source records and the owner's response." },
    { ja: '確認結果を受けて影響を評価する。', en: 'Assess the impact after verification.' },
  ].map((text) => L(lang, text));
  return Object.fromEntries(missing.map((id) => {
    let text: string;
    if (id.startsWith('task-')) {
      const why = tr(todoWhyKey(id.slice(5)));
      const lines = [tr('dlv.draft.verifyEvidence'), why, tr('dlv.draft.verifyHypothesis'), ...taskSteps];
      text = TASK_SECTIONS[lang].map((label, i) => `${label}: ${lines[i]}`).join('\n');
    } else {
      text = [known[id]?.trim(), tr(fieldHintKey(step, id))].filter(Boolean).join('\n');
    }
    return [id, `${provisionalPrefix(lang)}\n${text}`];
  }));
}

/**
 * Sends the draft in the calls draftParts asks for. A single call cut off at the output cap ('outputLimit') is retried
 * once as separate fields and tasks calls (D-44), so the user gets the draft instead of the error.
 */
export async function requestDeliverableDraft(
  input: DraftInput, request: AiRequest, signal?: AbortSignal, onProgress?: (progress: DraftCallProgress) => void,
): Promise<{ response: AiResponse; fields: Record<string, string>; tasks: Record<string, string>; warning?: string }> {
  let splitError: AiLiveError | undefined;
  const send = async (parts: (DraftPart | null)[], retry = false) => {
    const answers: { part: DraftPart | null; text: string; inputTokens: number | null; outputTokens: number | null }[] = [];
    for (const [index, part] of parts.entries()) {
      onProgress?.({ part, current: index + 1, total: parts.length, retry });
      const req = part ? { ...request, prompt: draftPrompt(input, part), ...(request.stage ? { stage: `${request.stage}:${part}` } : {}) } : request;
      try {
        answers.push({ part, ...(await aiLive(req, signal)) });
      } catch (error) {
        signal?.throwIfAborted();
        if (!answers.length || !(error instanceof AiLiveError) || !error.reasons.includes('liveFailed')) throw error;
        // Keep an earlier split answer and let the repair round request the missing sections.
        splitError = error;
        break;
      }
    }
    return answers;
  };
  const units = input.diff?.units ?? draftUnits(input.step);
  if (!units.length) return { response: { mode: 'live', text: '', blockedReasons: [], withheldIds: [], context: '' }, fields: {}, tasks: {} };
  const planned = draftParts(input.step, input.diff?.units);
  const first = async (): Promise<LoopAnswer> => {
    let answers;
    try {
      answers = await send(planned);
    } catch (err) {
      if (planned[0] !== null || signal?.aborted || liveErrorCode(err) !== 'outputLimit') throw err;
      const hasTasks = units.some((u) => u.startsWith('task-'));
      const hasFields = units.some((u) => !u.startsWith('task-'));
      answers = await send([...(hasFields ? ['fields' as const] : []), ...(hasTasks ? ['tasks' as const] : [])], true);
    }
    const sum = (key: 'inputTokens' | 'outputTokens') => (answers.every((a) => a[key] !== null) ? answers.reduce((n, a) => n + a[key]!, 0) : null);
    return { text: answers.map((a) => a.text).join('\n'), inputTokens: sum('inputTokens'), outputTokens: sum('outputTokens') };
  };
  // D-51: a missing or incomplete section is asked for again on its own instead of failing the whole draft.
  const loop = await runAgentLoop<string>({
    units,
    signal,
    ask: async (pending, round) => {
      if (round === 1) return first();
      onProgress?.({ part: null, current: 1, total: 1, retry: true, repair: true });
      const only = new Set(pending);
      return aiLive({ ...request, prompt: draftPrompt(input, null, only), ...(request.stage ? { stage: `${request.stage}:repair${round - 1}` } : {}) }, signal);
    },
    verify: (answer, pending) => {
      const fields = parseDraftText(input.step, answer.text);
      const tasks = parseTaskDrafts(input.step, answer.text);
      const out: Record<string, string> = {};
      for (const id of pending) {
        if (id.startsWith('task-')) {
          const body = tasks[id.slice(5)];
          if (body && completeTaskDraft(body, input.lang)) out[id] = body;
        } else if (fields[id]) out[id] = fields[id]!;
      }
      return out;
    },
  });
  signal?.throwIfAborted();
  if (loop.error !== undefined && (!(loop.error instanceof AiLiveError) || !loop.error.reasons.includes('liveFailed'))) throw loop.error;
  const warning = loop.missing.length ? (loop.error ?? splitError)?.message : undefined;
  const fields: Record<string, string> = {};
  const tasks: Record<string, string> = {};
  for (const [id, value] of Object.entries({ ...loop.values, ...provisionalSections(input, loop.missing) })) {
    if (id.startsWith('task-')) tasks[id.slice(5)] = value;
    else fields[id] = value;
  }
  const text = loop.answers.map((a) => a.text).join('\n');
  const response: AiResponse = { mode: 'live', text, blockedReasons: [], withheldIds: [], context: '', usage: { inputTokens: loop.inputTokens, outputTokens: loop.outputTokens } };
  return { response, fields, tasks, ...(warning ? { warning } : {}) };
}
