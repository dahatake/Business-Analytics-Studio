import { useState } from 'react';
import { useI18n } from '../../i18n/index.ts';
import { ProgressHeader, ProgressStepMarker, ProgressTrack, progressClock, useProgressTime } from '../../ui/Progress.tsx';
import './ai.css';

export type AiStage = 'confirm' | 'generate' | 'verify';
export type AiActivity = 'generate' | 'workiq' | 'decision' | 'fill' | 'fields' | 'tasks' | 'process' | 'repair';
const STAGES: readonly AiStage[] = ['confirm', 'generate', 'verify'];

/** Completed phases are known, but the current non-streaming phase has no percentage. */
export function AiProgress({ stage, activity = 'generate', startedAt, stepStartedAt, elapsedKind, limitMs, detail, work, result = 'save', testId = 'ai-progress' }: {
  stage: AiStage;
  activity?: AiActivity;
  /** When the request was sent (ms epoch); the elapsed time is shown from then. */
  startedAt?: number;
  stepStartedAt?: number;
  elapsedKind?: 'send' | 'start' | 'stage';
  limitMs?: number;
  detail?: string;
  work?: { activities: readonly AiActivity[]; index: number };
  result?: 'save' | 'process';
  testId?: string;
}) {
  const { t } = useI18n();
  const [mountedAt] = useState(Date.now);
  const start = startedAt ?? mountedAt;
  const { elapsed, stageElapsed } = useProgressTime(start, true, stepStartedAt);
  const index = work?.index ?? STAGES.indexOf(stage);
  const timeKey = elapsedKind ?? (startedAt === undefined ? 'start' : 'send');
  const currentLabel = stage === 'generate' && activity !== 'generate'
    ? t(`ai.progress.activity.${activity}`)
    : stage === 'verify' && result === 'process' ? t('ai.progress.now.process') : t(`ai.progress.now.${stage}`);
  const labels = work ? work.activities.map((part, i) => ({
    id: `${part}-${i}`, label: t(`ai.progress.step.${part}`),
  })) : STAGES.map((s) => ({
    id: s, label: s === 'generate' && activity !== 'generate' ? t('ai.progress.step.work')
      : s === 'verify' && result === 'process' ? t('ai.progress.step.review') : t(`ai.progress.step.${s}`),
  }));
  const steps = labels.map((item, i) => ({ ...item, status: i < index ? 'done' as const : i === index ? 'running' as const : 'pending' as const }));
  const summary = t('ai.progress.status', { done: index, total: steps.length });
  return (
    <div className="ai-progress" data-testid={testId} data-stage={stage} data-activity={activity}>
      <ProgressHeader label={currentLabel} time={t('proj.gen.stepElapsed', { elapsed: progressClock(stageElapsed) })} announce timeTestId={`${testId}-step-elapsed`} />
      <ProgressTrack segments={steps} label={t('ai.progress.label')} valueText={summary} testId={`${testId}-bar`} />
      <p className="muted" data-testid={`${testId}-status`}>
        {summary}
        {' '}{t(`ai.progress.time.${timeKey}`, { elapsed: progressClock(elapsed) })}
      </p>
      <ol className="progress-steps">
        {steps.map(({ id, status, label }) => (
          <li key={id} data-step={id} data-status={status} aria-current={status === 'running' ? 'step' : undefined}>
            <ProgressStepMarker status={status} />
            <span>{label} <span className="visually-hidden">{t(`ai.progress.stepStatus.${status}`)}</span></span>
            {status === 'running' && detail && <p className="muted progress-step-detail" data-testid={`${testId}-detail`}>{detail}</p>}
          </li>
        ))}
      </ol>
      {stage === 'generate' && <p className="muted">{limitMs !== undefined
        ? t('ai.progress.limit', { minutes: limitMs / 60_000 })
        : t('ai.progress.unknown')}</p>}
    </div>
  );
}
