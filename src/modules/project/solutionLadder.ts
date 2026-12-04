import { z } from 'zod';
import { translate, type Lang, type MessageKey } from '../../i18n/core.ts';
import { SOLUTION_RUNGS } from '../../data/schema.ts';
import type { SolutionType } from './strategy.ts';

/**
 * FR-395 / D-66: the order in which the means of a solution are chosen. Before anything is added, the work itself is
 * questioned: eliminate it, then simplify and standardise it, then let the environment or a mechanism make the error
 * impossible, and only then buy, build with low-code or AI, build custom, or source out. A rung is chosen only when every
 * earlier rung was rejected (or applied in part) for a stated reason.
 *
 * Sources: ECRS (Eliminate, Combine, Rearrange, Simplify; ILO "Introduction to Work Study") and Hammer, "Reengineering
 * Work: Don't Automate, Obliterate" (HBR 1990) for eliminating before automating; Seddon, "Freedom from Command and
 * Control" (2003) for failure demand; the hierarchy of controls (NIOSH) and ISMP's rank order of error-reduction
 * strategies for mechanisms (forcing functions, defaults) over rules and training. Dialogue and training are recorded as
 * complements only, because on their own they are the weakest rung of those hierarchies.
 */

export const RUNGS = SOLUTION_RUNGS;
export type Rung = (typeof RUNGS)[number];
export const VERDICTS = ['adopt', 'partial', 'reject'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** The fixed questions that decide whether work can be removed (one answer each, with its evidence). */
export const ELIMINATION_TESTS = ['consumer', 'stop', 'mandate', 'failureDemand', 'duplicate'] as const;
export type EliminationTest = (typeof ELIMINATION_TESTS)[number];

/** The solution types (and so the deliverable) each rung ends in. */
export const RUNG_TYPES: Record<Rung, readonly SolutionType[]> = {
  eliminate: ['process'],
  simplify: ['process'],
  mechanism: ['process', 'asset', 'people'],
  buy: ['digital', 'prompt', 'asset'],
  lowcode: ['digital', 'prompt', 'agent'],
  custom: ['digital', 'agent'],
  external: ['partner'],
};

export const isRung = (v: string): v is Rung => (RUNGS as readonly string[]).includes(v);
export const rungKey = (r: Rung) => `sol.ladder.rung.${r}` as MessageKey;
export const verdictKey = (v: Verdict) => `sol.ladder.verdict.${v}` as MessageKey;
export const testKey = (t: EliminationTest) => `sol.ladder.test.${t}` as MessageKey;

/** The earliest rung whose deliverable is this type. */
export const earliestRung = (type: SolutionType): Rung => RUNGS.find((r) => RUNG_TYPES[r].includes(type))!;

interface Candidate { id: string; issueIds: readonly string[]; rung?: Rung; rungReason?: { ja: string; en: string }; feasibility?: number }

const reasoned = (s: Candidate) => !!s.rung && !!s.rungReason && !!(s.rungReason.ja.trim() || s.rungReason.en.trim());

/** FR-398: the reason states why the work cannot be eliminated, labelled as `withNoEliminate` writes it ("業務をなくせない理由: …"). */
export function statesNoEliminate(reason: { ja: string; en: string } | undefined): boolean {
  if (!reason) return false;
  return (['ja', 'en'] as const).some((l) => {
    const label = `${translate(l, 'sol.ladder.noEliminate')}:`;
    return reason[l].split('\n').some((line) => line.trim().startsWith(label) && line.trim().length > label.length);
  });
}

/** FR-398: eliminating the work was considered for the issue: a candidate eliminates it, or one states why it cannot. */
export function eliminateConsidered(issueId: string, solutions: readonly Candidate[]): boolean {
  const mine = solutions.filter((s) => s.issueIds.includes(issueId));
  return mine.some((s) => s.rung === 'eliminate') || mine.some((s) => statesNoEliminate(s.rungReason));
}

/**
 * FR-398: the issue's ladder is walked when it has candidates, every one stands on a rung with the reason for it
 * (for "eliminate": the tests and the stop trial; for a later rung: why the earlier rungs do not solve it), and the
 * first rung was not skipped: a candidate eliminates work or one states why no work can stop.
 */
export function ladderWalked(issueId: string, solutions: readonly Candidate[]): boolean {
  const mine = solutions.filter((s) => s.issueIds.includes(issueId));
  return mine.length > 0 && mine.every(reasoned) && eliminateConsidered(issueId, mine);
}

/** FR-398: candidates in the selection order (earliest rung first, then the more feasible); unclassified ones last. */
export function byLadder<T extends Candidate>(a: T, b: T): number {
  const rank = (s: T) => (s.rung ? RUNGS.indexOf(s.rung) : RUNGS.length);
  return rank(a) - rank(b) || (b.feasibility ?? 0) - (a.feasibility ?? 0) || a.id.localeCompare(b.id);
}

/** The feasibility from which a candidate is recommended (on a 1-5 scale). */
export const FEASIBLE = 3;

/**
 * FR-398: the recommended candidate: the earliest rung that is feasible enough. Eliminating the work wins over any later
 * rung once it is feasible; when nothing is, the most feasible candidate in ladder order.
 */
export function recommendedCandidate<T extends Candidate>(candidates: readonly T[]): T | undefined {
  const ranked = candidates.filter((s) => s.rung).sort(byLadder);
  return ranked.find((s) => (s.feasibility ?? 0) >= FEASIBLE)
    ?? [...ranked].sort((a, b) => (b.feasibility ?? 0) - (a.feasibility ?? 0) || byLadder(a, b))[0];
}

/** As the model writes it; `checkLadder` decides whether it holds. Loose so one bad step never discards the whole draft. */
export const LadderStepSchema = z.object({
  rung: z.string(),
  verdict: z.string(),
  reason: z.string().optional(),
  tests: z.record(z.string(), z.string()).optional(),
  remove: z.array(z.string()).optional(),
  verify: z.string().optional(),
});
export type LadderStepInput = z.infer<typeof LadderStepSchema>;

export interface LadderStep {
  rung: Rung;
  verdict: Verdict;
  reason: string;
  tests?: Record<EliminationTest, string>;
  remove?: string[];
  verify?: string;
}

export interface LadderCheck {
  /** The steps from "eliminate" to the chosen rung, normalised; empty when the ladder does not hold. */
  ladder: LadderStep[];
  primary: Rung | null;
  /** The chosen rung is earlier than the type a person confirmed: the draft questions that type instead of following it. */
  challenge: boolean;
  /** Why the ladder does not hold (English, sent back to the model in a repair). */
  problems: string[];
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * The hard gate: rungs in order from "eliminate" with none skipped, all five elimination tests answered with a way to
 * confirm the answer, what is removed when anything is, a reason for every rung, and the first adopted rung consistent
 * with the type. When a person confirmed the type, an earlier rung is kept as a challenge (shown, never applied silently).
 */
export function checkLadder(steps: readonly LadderStepInput[] | undefined, type: SolutionType, typeConfirmed: boolean): LadderCheck {
  const problems: string[] = [];
  const fail = (): LadderCheck => ({ ladder: [], primary: null, challenge: false, problems });
  if (!steps?.length) {
    problems.push('"ladder" is missing');
    return fail();
  }
  const ladder: LadderStep[] = [];
  for (const [i, raw] of steps.entries()) {
    const rung = text(raw.rung);
    const verdict = text(raw.verdict).toLowerCase();
    if (!isRung(rung) || RUNGS.indexOf(rung) !== i) {
      problems.push(`step ${i + 1} must be rung "${RUNGS[i] ?? '-'}" (rungs in order from "eliminate", none skipped)`);
      return fail();
    }
    if (!(VERDICTS as readonly string[]).includes(verdict)) {
      problems.push(`rung "${rung}" needs a verdict of adopt, partial or reject`);
      return fail();
    }
    const reason = text(raw.reason);
    if (!reason) problems.push(`rung "${rung}" needs a reason`);
    const step: LadderStep = { rung, verdict: verdict as Verdict, reason };
    if (rung === 'eliminate') {
      const tests = Object.fromEntries(ELIMINATION_TESTS.map((t) => [t, text(raw.tests?.[t])])) as Record<EliminationTest, string>;
      const unanswered = ELIMINATION_TESTS.filter((t) => !tests[t]);
      if (unanswered.length) problems.push(`rung "eliminate" must answer every test: ${unanswered.join(', ')}`);
      const verify = text(raw.verify);
      if (!verify) problems.push('rung "eliminate" needs "verify": how the answers are confirmed (a stop trial, or the law or contract that mandates the work)');
      const remove = (raw.remove ?? []).map(text).filter(Boolean);
      if (step.verdict !== 'reject' && !remove.length) problems.push('rung "eliminate" is adopted in whole or part, so "remove" must name the work removed');
      Object.assign(step, { tests, verify, ...(remove.length ? { remove } : {}) });
    }
    ladder.push(step);
    if (step.verdict === 'adopt') break;
  }
  const primary = ladder.at(-1)!;
  if (primary.verdict !== 'adopt') problems.push('no rung is adopted: the rung that solves the rest must be "adopt"');
  if (problems.length) return fail();
  const challenge = !RUNG_TYPES[primary.rung].includes(type);
  if (challenge && !(typeConfirmed && RUNGS.indexOf(primary.rung) < RUNGS.indexOf(earliestRung(type)))) {
    problems.push(`the adopted rung "${primary.rung}" ends in type ${RUNG_TYPES[primary.rung].join(' or ')}, not "${type}": change the type or the rung`);
    return fail();
  }
  return { ladder, primary: primary.rung, challenge, problems };
}

/** The ladder as the text of the "ladder" section (the app writes it; the model never writes this section itself). */
export function ladderText(ladder: readonly LadderStep[], support: string | undefined, lang: Lang): string {
  const t = (key: MessageKey, params?: Record<string, string>) => translate(lang, key, params);
  const primary = ladder.at(-1);
  const sep = lang === 'ja' ? '、' : ', ';
  const lines: string[] = [];
  if (primary) lines.push(t('sol.ladder.chosen', { rung: t(rungKey(primary.rung)) }), '');
  for (const step of ladder) {
    lines.push(`- ${t(rungKey(step.rung))} — ${t(verdictKey(step.verdict))}: ${step.reason}`);
    if (step.tests) for (const test of ELIMINATION_TESTS) lines.push(`  - ${t(testKey(test))}: ${step.tests[test]}`);
    if (step.remove?.length) lines.push(`  - ${t('sol.ladder.remove')}: ${step.remove.join(sep)}`);
    if (step.verify) lines.push(`  - ${t('sol.ladder.verify')}: ${step.verify}`);
  }
  if (support?.trim()) lines.push('', `${t('sol.ladder.support')}: ${support.trim()}`);
  return lines.join('\n');
}

/** The instructions the solution draft prompt carries for the ladder (English, like the rest of the prompt). */
export const LADDER_PROMPT: readonly string[] = [
  'Choose the means by the selection order, before the type. Rungs in order: "eliminate" (stop the work or the output), "simplify" (cut, merge, reorder and standardise steps, inputs and rules), "mechanism" (change the environment so the error cannot happen: defaults, forcing functions, layout, equipment, policy), "buy" (an existing product used as is, including Microsoft 365 Copilot with a prompt in Copilot Chat or Copilot Cowork), "lowcode" (low-code, workflow or an AI agent configured on a platform), "custom" (software built for this), "external" (an outside partner does it).',
  'Rung to type: eliminate and simplify -> process; mechanism -> process, asset or people; buy -> digital, prompt or asset; lowcode -> digital, prompt or agent; custom -> digital or agent; external -> partner.',
  '"ladder" lists the rungs in that order from "eliminate", none skipped, ending at the first rung whose verdict is "adopt". Every earlier rung is "reject" (with the reason it cannot solve the issue, citing a CONTEXT fact) or "partial" (what it removes or simplifies, the rest goes to the next rung).',
  'Always try hardest to eliminate. For "eliminate" answer every test in "tests" from CONTEXT facts, each marked "(仮説)" / "(assumption)" when inferred: "consumer" (who uses the output and for which decision), "stop" (what would happen if the work stopped tomorrow), "mandate" (law, regulation or contract that requires it, or "none found"), "failureDemand" (how much of the work exists only because something earlier failed: rework, inquiries, corrections), "duplicate" (where the same data or check is already made). "remove" names every task, report, approval or check that can stop. "verify" says how to confirm it: a time-boxed stop trial with whom and what to watch, or the clause that mandates the work.',
  'The type must be one the adopted rung ends in. Dialogue, meetings, communication and training are never the solution on their own; put them in "support" as complements to the adopted rung.',
];
