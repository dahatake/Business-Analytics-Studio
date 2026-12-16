import { useEffect, useState } from 'react';
import { Spinner } from '@fluentui/react-components';
import { CheckmarkCircle20Filled, DismissCircle20Filled } from '@fluentui/react-icons';
import './progress.css';

export type ProgressStatus = 'pending' | 'current' | 'running' | 'done' | 'skipped' | 'failed';
type Segment = { id: string; status: ProgressStatus; fill?: number; weight?: number };

export const progressClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export function useProgressTime(startedAt: number, running = true, stepStartedAt = startedAt) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt, running]);
  const elapsedSince = (start: number) => Math.max(0, Math.floor((now - start) / 1000));
  return { elapsed: elapsedSince(startedAt), stageElapsed: elapsedSince(stepStartedAt) };
}

export function ProgressHeader({ percent, label, time, percentTestId, timeTestId, decorative, announce }: {
  percent?: string;
  label?: string;
  time?: string;
  percentTestId?: string;
  timeTestId?: string;
  decorative?: boolean;
  announce?: boolean;
}) {
  return (
    <div className="progress-head" aria-hidden={decorative}>
      {percent && <span className="progress-percent" data-testid={percentTestId}>{percent}</span>}
      {label && <strong className="progress-now" role={announce ? 'status' : undefined}>{label}</strong>}
      {time && <span className="progress-time" data-testid={timeTestId}>{time}</span>}
    </div>
  );
}

/** When the current phase has no measurable fraction, its segment sweeps without claiming a percentage. */
export function ProgressTrack({ segments, value, min = 0, max = 1, label, valueText, testId, className = '', decorative }: {
  segments?: readonly Segment[];
  value?: number;
  min?: number;
  max?: number;
  label?: string;
  valueText?: string;
  testId?: string;
  className?: string;
  decorative?: boolean;
}) {
  const items: readonly Segment[] = segments?.length ? segments : [
    { id: 'value', status: value === undefined ? 'running' : 'current', fill: value === undefined ? undefined : (value - min) / (max - min || 1) },
  ];
  return (
    <div className={`progress-track ${className}`} role={decorative ? undefined : 'progressbar'} aria-hidden={decorative}
      style={{ columnGap: `min(3px, calc(25% / ${items.length}))` }}
      aria-label={label} aria-valuemin={decorative ? undefined : min} aria-valuemax={decorative ? undefined : max}
      aria-valuenow={decorative ? undefined : value} aria-valuetext={valueText} data-testid={testId}>
      {items.map(({ id, status, fill, weight }) => (
        <span key={id} className="progress-segment" data-step={id} data-status={status}
          data-measured={fill !== undefined || undefined} style={{ flexGrow: weight ?? 1 }}>
          <span className="progress-fill" style={{ width: `${100 * Math.min(1, Math.max(0, fill ?? (status === 'done' || status === 'skipped' ? 1 : status === 'running' ? .35 : 0)))}%` }} />
        </span>
      ))}
    </div>
  );
}

export function ProgressStepMarker({ status }: { status: ProgressStatus }) {
  return (
    <div className="progress-step-marker" aria-hidden>
      {status === 'done' || status === 'skipped' ? <CheckmarkCircle20Filled className="progress-ok" />
        : status === 'failed' ? <DismissCircle20Filled className="progress-fail" />
        : status === 'running' ? <Spinner size="extra-tiny" />
        : <span className="progress-dot" />}
    </div>
  );
}
