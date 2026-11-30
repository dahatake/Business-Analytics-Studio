import { useMemo } from 'react';
import { useI18n } from '../../i18n/index.ts';
import { usePackVersion } from '../../state/packEdits.ts';
import { hrefFor } from '../../state/router.ts';
import { loc } from '../../state/text.ts';
import { effectiveWorkflow, useProcessEdits } from '../process/store.ts';
import { UseCaseIllustrationSchema, type UseCaseIllustration } from './illustration.ts';
import type { UseCase } from './store.ts';

export function Illustration({ illustration }: { illustration: UseCaseIllustration }) {
  const { lang } = useI18n();
  return (
    <svg viewBox="0 0 640 360" role="img" aria-label={loc(illustration.alt, lang)} className="uc-illustration" data-testid="uc-illustration">
      <rect width="640" height="360" fill={illustration.background} />
      {illustration.shapes.map((s, i) => {
        switch (s.type) {
          case 'rect': return <rect key={i} x={s.x} y={s.y} width={s.width} height={s.height} rx={s.rx} fill={s.fill} stroke={s.stroke} strokeWidth={s.strokeWidth} />;
          case 'circle': return <circle key={i} cx={s.cx} cy={s.cy} r={s.r} fill={s.fill} stroke={s.stroke} strokeWidth={s.strokeWidth} />;
          case 'ellipse': return <ellipse key={i} cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} fill={s.fill} stroke={s.stroke} strokeWidth={s.strokeWidth} />;
          case 'line': return <line key={i} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={s.stroke} strokeWidth={s.strokeWidth} />;
          case 'path': return <path key={i} d={s.d} fill={s.fill} stroke={s.stroke} strokeWidth={s.strokeWidth} />;
          case 'text': return <text key={i} x={s.x} y={s.y} fill={s.fill} fontSize={s.fontSize}>{s.text}</text>;
        }
      })}
    </svg>
  );
}

export function UseCaseOverview({ uc, preview = false }: { uc: UseCase; preview?: boolean }) {
  const { t, lang } = useI18n();
  const storedProcess = useProcessEdits((s) => s.value);
  const packVersion = usePackVersion((s) => s.version);
  const stageIds = useMemo(
    () => new Set(effectiveWorkflow(storedProcess).workflow?.stages.map((s) => s.id) ?? []),
    [storedProcess, packVersion],
  );
  const presentation = uc.presentation;
  if (!presentation) return null;
  const illustration = UseCaseIllustrationSchema.safeParse(presentation.illustration);
  return (
    <div className="uc-overview" data-testid={preview ? 'uc-draft-overview' : 'uc-overview'}>
      <div className="uc-overview-hero">
        <figure className="uc-overview-figure">
          {illustration.success
            ? <Illustration illustration={illustration.data} />
            : <p role="alert">{t('uc.ai.invalidImage')}</p>}
          {illustration.success && <figcaption>{loc(illustration.data.alt, lang)} · {t('uc.ai.vectorCaption')}</figcaption>}
        </figure>
        <section>
          <h3>{t('uc.overview.executive')}</h3>
          <p className="uc-overview-text" data-testid="uc-executive-summary">{loc(presentation.executiveSummary, lang)}</p>
        </section>
      </div>
      <section>
        <h3>{t('uc.overview.narrative')}</h3>
        <p className="uc-overview-text" data-testid="uc-narrative">{loc(presentation.narrative, lang)}</p>
      </section>
      <section>
        <h3>{t('uc.overview.workflow')}</h3>
        <p className="muted">{t('uc.overview.workflowHint')}</p>
        <ol className="uc-workflow" aria-label={t('uc.overview.workflow')} data-testid="uc-workflow">
          {uc.steps.map((step, i) => (
            <li key={i}>
              <span className="uc-workflow-number" aria-hidden>{i + 1}</span>
              <div><strong>{loc(step.title, lang)}</strong><p>{loc(step.description, lang)}</p></div>
            </li>
          ))}
        </ol>
      </section>
      {uc.effect && <section><h3>{t('uc.field.effect')}</h3><p className="uc-overview-text">{loc(uc.effect, lang)}</p></section>}
      {presentation.processStages.length > 0 && (
        <section>
          <h3>{t('uc.overview.process')}</h3>
          <ul className="uc-process-links">
            {presentation.processStages.map((stage) => (
              <li key={stage.id}>
                {!preview && stageIds.has(stage.id)
                  ? <a href={hrefFor('/process', { level: 'steps', sel: stage.id })}>{loc(stage.name, lang)}</a>
                  : <span>{loc(stage.name, lang)}{!preview && !stageIds.has(stage.id) ? ` (${t('uc.overview.processMissing')})` : ''}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
