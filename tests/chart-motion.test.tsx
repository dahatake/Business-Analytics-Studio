import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BeforeAfterChart, type Comparison } from '../src/charts/BeforeAfterChart.tsx';
import { KpiGauge } from '../src/charts/KpiGauge.tsx';
import { samplePack } from '../src/data/sample.ts';
import { useSettings } from '../src/state/settings.ts';

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock('../src/state/motion.ts', () => ({ useReducedMotion: () => motion.reduced }));
vi.mock('../src/ui/EntityRef.tsx', () => ({ EntityRef: ({ id }: { id: string }) => <span>{id}</span> }));

beforeEach(() => {
  motion.reduced = false;
  useSettings.setState({ lang: 'en', audience: 'internal' });
});
afterEach(cleanup);

describe('interruptible chart presentation', () => {
  it.each(['kpi-lead-time', 'kpi-engagement'])('stops %s mid-draw at its final shape when motion is reduced', async (id) => {
    const kpi = samplePack.entities.find((e) => e.kind === 'kpi' && e.id === id);
    if (!kpi || kpi.kind !== 'kpi') throw new Error(`Missing KPI fixture: ${id}`);
    const view = render(<KpiGauge kpi={kpi} />);
    const shape = () => {
      const path = view.container.querySelector('path.value');
      return path ? path.getAttribute('d') : view.container.querySelector('rect.value')!.getAttribute('width');
    };
    const initial = shape();
    await waitFor(() => expect(shape()).not.toBe(initial));
    const partial = shape();
    motion.reduced = true;
    view.rerender(<KpiGauge kpi={kpi} />);
    const final = shape();
    expect(final).not.toBe(partial);
    expect(final).not.toBeNull();
    // Compare with a freshly drawn reduced-mode chart, then ensure no queued timer changes it.
    const instant = render(<KpiGauge kpi={kpi} />);
    const expected = instant.container.querySelector('path.value')?.getAttribute('d')
      ?? instant.container.querySelector('rect.value')!.getAttribute('width');
    expect(final).toBe(expected);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(shape()).toBe(final);
  });

  it('finishes both staggered comparison bars immediately, including the pending bar', async () => {
    const metric: Comparison = {
      id: 'motion', label: 'Cost', unit: 'JPY', before: 100, after: 60, lowerIsBetter: true, format: String,
    };
    const view = render(<BeforeAfterChart metric={metric} />);
    const heights = () => [...view.container.querySelectorAll('rect.bar')].map((el) => Number(el.getAttribute('height')));
    expect(heights()).toEqual([0, 0]);
    await waitFor(() => expect(heights()[0]).toBeGreaterThan(0));
    const partial = heights();
    motion.reduced = true;
    view.rerender(<BeforeAfterChart metric={metric} />);
    const final = heights();
    expect(final[0]).toBeGreaterThan(partial[0]!);
    expect(final[1]).toBeGreaterThan(0);
    expect(final[1]! / final[0]!).toBeCloseTo(0.6);
    await new Promise((resolve) => setTimeout(resolve, 180));
    expect(heights()).toEqual(final);
  });
});
