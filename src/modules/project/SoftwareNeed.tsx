import { Badge, Field, Select } from '@fluentui/react-components';
import { getEntity } from '../../data/pack.ts';
import { useI18n, type MessageKey } from '../../i18n/index.ts';
import {
  answerKey, decideSurface, questionKey, SURFACE_ANSWERS, SURFACE_CRITERIA, surfaceKey, surfaceReasons,
  type SurfaceAnswers, type SurfaceAnswerValue, type SurfaceCriterion, type SurfaceSource,
} from './copilotSurface.ts';
import type { AppCheckContext } from './deliverables.ts';
import { rungKey } from './solutionLadder.ts';
import { surfaceOf } from './solutionDocs.ts';
import { normalizeStrategy, setSurface, softwareNeed, type SoftwareNeed, type SolutionType } from './strategy.ts';
import { useProjUi, useStrategy } from './stores.ts';

const NEED_COLOR: Record<SoftwareNeed, 'success' | 'brand' | 'informative'> = { none: 'success', copilot: 'brand', build: 'informative' };

/** FR-400: one answer to "does this need software?" for every screen (none / Copilot prompt only / build). */
export function SoftwareNeedBadge({ type, confirmed, testId }: { type: SolutionType; confirmed: boolean; testId?: string }) {
  const { t } = useI18n();
  const need = softwareNeed(type);
  const label = t(`sol.need.${need}`);
  return (
    <Badge size="small" appearance={confirmed ? 'filled' : 'outline'} color={NEED_COLOR[need]} data-need={need} data-confirmed={confirmed} {...(testId ? { 'data-testid': testId } : {})}>
      {confirmed ? label : t('sol.need.inferred', { label })}
    </Badge>
  );
}

/** Why the answer is what it is: the type, and the rung of the selection order the solution stands on. */
export function SoftwareNeedWhy({ solutionId, type, confirmed }: { solutionId: string; type: SolutionType; confirmed: boolean }) {
  const { t } = useI18n();
  const need = softwareNeed(type);
  const s = getEntity(solutionId);
  const rung = s?.kind === 'solution' ? s.rung : undefined;
  return (
    <p className="muted" data-testid={`sol-need-why-${solutionId}`}>
      {t(`sol.need.why.${need}`, { type: t(`sol.type.${type}`) })}
      {rung && <>{' '}{t('sol.need.rung', { rung: t(rungKey(rung)) })}</>}
      {!confirmed && <>{' '}{t('sol.need.why.inferred')}</>}
    </p>
  );
}

export function SurfaceBadge({ answers, source, testId }: { answers: SurfaceAnswers; source: SurfaceSource | null; testId?: string }) {
  const { t } = useI18n();
  const d = decideSurface(answers);
  const settled = source !== null && source !== 'rule';
  return (
    <Badge size="small" appearance={settled ? 'filled' : 'outline'} color="brand" data-surface={d.surface} data-source={source ?? 'none'} {...(testId ? { 'data-testid': testId } : {})}>
      {t('sol.surface.badge', { surface: t(surfaceKey(d.surface)) })}
    </Badge>
  );
}

/** The four answers and the reasons that follow from them (why this surface, why not the other, what it needs). */
export function SurfaceReasons({ answers, testId }: { answers: SurfaceAnswers; testId: string }) {
  const { t, lang } = useI18n();
  const d = decideSurface(answers);
  const r = surfaceReasons(d, lang);
  return (
    <div data-testid={testId} data-surface={d.surface}>
      <ul>
        {SURFACE_CRITERIA.map((c) => (
          <li key={c} data-criterion={c} data-answer={answers[c].answer}>
            {t(questionKey(c))}{': '}<strong>{t(answerKey(answers[c].answer))}</strong>
            {answers[c].evidence ? ` — ${answers[c].evidence}` : ''}
          </li>
        ))}
      </ul>
      {r.why.map((x) => <p key={x}>{t('sol.ladder.item', { label: t('sol.surface.whyLabel'), text: x })}</p>)}
      <p>{r.whyNot}</p>
      {r.unknown && <p className="muted">{r.unknown}</p>}
      <p className="muted">{r.needs}</p>
      {r.fallback && <p className="muted">{r.fallback}</p>}
    </div>
  );
}

/** FR-400: for a prompt solution, the four questions a person can answer, and the Chat/Cowork recommendation. */
export function CopilotSurfaceEditor({ solutionId, ctx }: { solutionId: string; ctx: AppCheckContext }) {
  const { t, lang } = useI18n();
  const setStrategy = useStrategy((s) => s.set);
  const s = getEntity(solutionId);
  if (s?.kind !== 'solution') return null;
  const { answers, source } = surfaceOf(s, normalizeStrategy(ctx.strategy), lang);
  const change = (c: SurfaceCriterion, value: SurfaceAnswerValue) => setStrategy((prev) => {
    const data = normalizeStrategy(prev);
    const base = surfaceOf(s, data, lang).answers;
    const next: SurfaceAnswers = { ...base, [c]: { answer: value, evidence: t('sol.surface.personEvidence') } };
    return setSurface(data, solutionId, { answers: next, source: 'person', by: useProjUi.getState().editor.trim(), at: new Date().toISOString() });
  });
  const sourceKey = `sol.surface.source.${source ?? 'none'}` as MessageKey;
  return (
    <section className="sol-surface" aria-label={t('sol.surface.title')} data-testid={`sol-surface-${solutionId}`}>
      <h4 className="proj-h3">
        {t('sol.surface.title')}{' '}
        <SurfaceBadge answers={answers} source={source} testId={`sol-surface-badge-${solutionId}`} />{' '}
        <span className="muted">{t(sourceKey)}</span>
      </h4>
      <p className="muted">{t('sol.surface.intro')}</p>
      {SURFACE_CRITERIA.map((c) => (
        <Field key={c} label={t(questionKey(c))}>
          <Select
            value={answers[c].answer}
            onChange={(_, d) => change(c, d.value as SurfaceAnswerValue)}
            data-testid={`sol-surface-${solutionId}-${c}`}
          >
            {SURFACE_ANSWERS.map((a) => <option key={a} value={a}>{t(answerKey(a))}</option>)}
          </Select>
        </Field>
      ))}
      <SurfaceReasons answers={answers} testId={`sol-surface-reasons-${solutionId}`} />
    </section>
  );
}
