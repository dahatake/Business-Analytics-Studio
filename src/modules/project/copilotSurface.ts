import { z } from 'zod';
import { translate, type Lang, type MessageKey } from '../../i18n/core.ts';

/**
 * FR-400 / D-71: where a prompt solution runs in Microsoft 365 Copilot — Copilot Chat or Copilot Cowork. The choice is
 * never the model's word: four fixed questions are answered with their evidence and the app decides. Cowork only when a
 * Cowork-only capability is needed (any "yes"); otherwise Chat, the least capable surface that does the work (the same
 * principle as the selection order of FR-395).
 *
 * Sources (Microsoft Learn): "How is Cowork different from Copilot Chat?" — Chat generates content and insights within a
 * single conversation, single step; Cowork completes multistep work across Microsoft 365 by taking action on your behalf
 * (https://learn.microsoft.com/copilot/cowork/cowork-faq). Cowork sends mail, posts in Teams, schedules meetings, creates
 * and edits Office files in OneDrive/SharePoint, runs scheduled and event-driven tasks, and asks for approval before
 * actions (https://learn.microsoft.com/copilot/cowork/). It needs a Microsoft 365 Copilot license, Cowork enabled and
 * usage-based billing (https://learn.microsoft.com/copilot/cowork/get-started); automated tasks run with the creator's
 * permissions and are audited (https://learn.microsoft.com/copilot/cowork/cowork-admin-governance).
 */

export const SURFACE_CRITERIA = ['act', 'files', 'multiStep', 'unattended'] as const;
export type SurfaceCriterion = (typeof SURFACE_CRITERIA)[number];
export const SURFACE_ANSWERS = ['yes', 'no', 'unknown'] as const;
export type SurfaceAnswerValue = (typeof SURFACE_ANSWERS)[number];
export type Surface = 'chat' | 'cowork';
export const SURFACE_SOURCES = ['copilot', 'rule', 'person'] as const;
export type SurfaceSource = (typeof SURFACE_SOURCES)[number];

const AnswerSchema = z.object({ answer: z.enum(SURFACE_ANSWERS), evidence: z.string() });
export type SurfaceAnswer = z.infer<typeof AnswerSchema>;
export type SurfaceAnswers = Record<SurfaceCriterion, SurfaceAnswer>;

export const SurfaceEntrySchema = z.object({
  answers: z.object(Object.fromEntries(SURFACE_CRITERIA.map((c) => [c, AnswerSchema])) as Record<SurfaceCriterion, typeof AnswerSchema>),
  source: z.enum(SURFACE_SOURCES),
  at: z.string(),
  by: z.string(),
});
export type SurfaceEntry = z.infer<typeof SurfaceEntrySchema>;

/** As the model writes it; `checkSurfaceAnswers` decides whether it holds. */
export const SurfaceDraftSchema = z.record(z.string(), z.object({ answer: z.string(), evidence: z.string().optional() }));

export interface SurfaceDecision {
  surface: Surface;
  /** The questions answered "yes": each alone needs Cowork. */
  decisive: SurfaceCriterion[];
  /** The questions not yet confirmed (treated as "no" until confirmed). */
  unknown: SurfaceCriterion[];
}

export function decideSurface(answers: SurfaceAnswers): SurfaceDecision {
  const decisive = SURFACE_CRITERIA.filter((c) => answers[c].answer === 'yes');
  return { surface: decisive.length ? 'cowork' : 'chat', decisive, unknown: SURFACE_CRITERIA.filter((c) => answers[c].answer === 'unknown') };
}

/** Every question answered yes, no or unknown, with evidence for yes and no; otherwise null (the rule is used instead). */
export function checkSurfaceAnswers(raw: z.infer<typeof SurfaceDraftSchema> | undefined): SurfaceAnswers | null {
  if (!raw) return null;
  const out: Partial<SurfaceAnswers> = {};
  for (const c of SURFACE_CRITERIA) {
    const item = raw[c];
    const answer = item?.answer.trim().toLowerCase();
    if (!item || !(SURFACE_ANSWERS as readonly string[]).includes(answer ?? '')) return null;
    const evidence = item.evidence?.trim() ?? '';
    if (answer !== 'unknown' && !evidence) return null;
    out[c] = { answer: answer as SurfaceAnswerValue, evidence };
  }
  return out as SurfaceAnswers;
}

/** Wording that indicates each question (Japanese and English); the first match is kept as the evidence. */
const SIGNALS: Record<SurfaceCriterion, RegExp> = {
  act: /メールを?(送信|送付|送る|返信|転送|配信)|(送信|送付|配信|返信|転送)する|(に|へ)通知する|Teams\s*(に|へ)(投稿|送|通知)|投稿する|会議を?(設定|予約|招集|調整)|日程(を)?調整|予定を?(登録|変更|入れ)|\bsend(s|ing)?\b|\breply\b|\bforward\b|\bnotif(y|ies)\b|\bpost(s|ing)? (to|in)\b|\bschedul(e|es|ing) (a |the )?meetings?\b|\bbook (a )?meeting\b/i,
  files: /(Word|Excel|PowerPoint|PDF)\s*(の)?(ファイル|文書|資料|ブック|スライド)?を?(作成|作る|更新|編集|保存)|スライド|プレゼン(テーション)?資料|共有(ファイル|フォルダー?)|OneDrive|SharePoint|フォルダー?を?(作成|整理)|\b(slide )?decks?\b|\bslides\b|\bspreadsheets?\b|\bworkbooks?\b|\b(docx|xlsx|pptx)\b|\bshared (file|folder)s?\b/i,
  multiStep: /横断|複数の(アプリ|システム|情報源|資料|部署)|(集め|収集し|調べ)て[^。.]{0,40}(作成|まとめ)[^。.]{0,40}(送|共有|配布|投稿)|一連の|end-to-end|\bmulti-?step\b|\bacross (apps|sources|tools|systems)\b|\bgather\b[^.]{0,60}\b(then|and)\b[^.]{0,40}\b(send|share|post|distribute)\b/i,
  unattended: /(毎(朝|日|週|月)|定期的に|定時に)[^。.]{0,30}(実行|送|作成|集計|まとめ|配信|通知|更新)|(受信|着信|届い|投稿され|メンションされ)(したら|たら|た時|たとき)|自動実行|\b(every (morning|day|week|month)|daily|weekly|monthly)\b[^.]{0,40}\b(run|send|compile|summari[sz]e|post|update|create|prepare)s?\b|\b(run|send|compile|summari[sz]e|post|update|create|prepare)s?\b[^.]{0,40}\bevery (morning|day|week|month)\b|\bon a schedule\b|\bscheduled (task|prompt|run)s?\b|\bwhen(ever)? (an? |my )?(e-?mail|message|mail)s? (arrives?|comes in|is received)\b/i,
};

/** BAS's rule: a question is "yes" when the solution's wording names it, else "no" — always labelled as the rule's. */
export function inferSurfaceAnswers(text: string, lang: Lang): SurfaceAnswers {
  return Object.fromEntries(SURFACE_CRITERIA.map((c) => {
    const m = SIGNALS[c].exec(text);
    return [c, m
      ? { answer: 'yes' as const, evidence: translate(lang, 'sol.surface.rule.match', { match: m[0] }) }
      : { answer: 'no' as const, evidence: translate(lang, 'sol.surface.rule.none') }];
  })) as SurfaceAnswers;
}

export const surfaceKey = (s: Surface) => `sol.surface.${s}` as MessageKey;
export const questionKey = (c: SurfaceCriterion) => `sol.surface.q.${c}` as MessageKey;
export const shortKey = (c: SurfaceCriterion) => `sol.surface.short.${c}` as MessageKey;
export const answerKey = (a: SurfaceAnswerValue) => `sol.surface.a.${a}` as MessageKey;
export const whyKey = (c: SurfaceCriterion) => `sol.surface.why.${c}` as MessageKey;

/** The reasons for the decision: why this surface, why not the other, what it needs, and what to do without it. */
export function surfaceReasons(d: SurfaceDecision, lang: Lang): { why: string[]; whyNot: string; needs: string; fallback?: string; unknown?: string } {
  const t = (key: MessageKey, params?: Record<string, string>) => translate(lang, key, params);
  const list = (cs: readonly SurfaceCriterion[]) => cs.map((c) => t(shortKey(c))).join(t('sol.ladder.sep'));
  const unknown = d.unknown.length ? t('sol.surface.unknown', { items: list(d.unknown) }) : undefined;
  if (d.surface === 'chat') {
    return { why: [t('sol.surface.why.chat')], whyNot: t('sol.surface.whyNot.cowork'), needs: t('sol.surface.pre.chat'), ...(unknown ? { unknown } : {}) };
  }
  return {
    why: d.decisive.map((c) => t(whyKey(c))),
    whyNot: t('sol.surface.whyNot.chat', { items: list(d.decisive) }),
    needs: t('sol.surface.pre.cowork'),
    fallback: t('sol.surface.fallback', { items: list(d.decisive) }),
    ...(unknown ? { unknown } : {}),
  };
}

/** The text of the "copilotSurface" section (the app writes it; the model answers the questions only). */
export function surfaceText(answers: SurfaceAnswers, source: SurfaceSource, lang: Lang): string {
  const t = (key: MessageKey, params?: Record<string, string>) => translate(lang, key, params);
  const d = decideSurface(answers);
  const r = surfaceReasons(d, lang);
  return [
    t('sol.surface.recommend', { surface: t(surfaceKey(d.surface)) }),
    '',
    ...SURFACE_CRITERIA.map((c) => `- ${t(questionKey(c))}: ${t(answerKey(answers[c].answer))}${answers[c].evidence ? ` — ${answers[c].evidence}` : ''}`),
    '',
    ...r.why.map((x) => `${t('sol.surface.whyLabel')}: ${x}`),
    r.whyNot,
    ...(r.unknown ? [r.unknown] : []),
    r.needs,
    ...(r.fallback ? [r.fallback] : []),
    ...(source === 'rule' ? [t('sol.surface.byRule')] : []),
    t('sol.surface.sources'),
  ].join('\n');
}

/** The instructions the solution draft prompt carries for the surface (English, like the rest of the prompt). */
export const SURFACE_PROMPT: readonly string[] = [
  'For type "prompt" also answer "copilotSurface" with exactly these keys, each {"answer": "yes" | "no" | "unknown", "evidence": the CONTEXT fact it rests on, marked "(仮説)" / "(assumption)" when inferred}: "act" (must Copilot act on the person\'s behalf: send or reply to mail, post in Teams, schedule or change meetings?), "files" (must it create several Word, Excel, PowerPoint or PDF files, or update shared files or folders in OneDrive or SharePoint, rather than give an answer the person copies?), "multiStep" (must it run several dependent steps across apps or sources, such as gather, analyse, produce and share, rather than one answer in one conversation?), "unattended" (must it run without a person starting it, on a schedule or when a mail or Teams message arrives?). Answer "no" only when the facts show it is not needed; "unknown" when they do not say. BAS decides Copilot Chat or Copilot Cowork from these answers; do not name the surface yourself.',
];
