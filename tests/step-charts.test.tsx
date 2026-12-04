import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GanttChart, KpiQualityChart, TopIssueChart } from '../src/modules/project/stepCharts.tsx';
import type { InitiativeRow, IssueCoverage, KpiRow } from '../src/modules/project/stepDashboard.ts';
import { useSettings } from '../src/state/settings.ts';

beforeEach(() => useSettings.setState({ lang: 'en', audience: 'internal' }));
afterEach(cleanup);

const name = (id: string) => `name-${id}`;
const kpi = (id: string, gaps: number): KpiRow => ({
  id, name: id, unit: '', baseline: 0, current: 0, target: 10, deadline: '2030-01-01',
  valid: gaps < 1, ahead: gaps < 2, inOkr: gaps < 3,
});
const plan = (id: string, start: string, conflict = false): InitiativeRow => ({ id, solutionId: 's', start, end: '2027-12-31', progress: 0, conflict });

describe('primary figures of the details view (at most five items)', () => {
  it('draws the KPIs with the most gaps first and keeps every KPI in the heading and the table', () => {
    const kpis = [kpi('a', 0), kpi('b', 1), kpi('c', 0), kpi('d', 3), kpi('e', 0), kpi('f', 2), kpi('g', 0)];
    const view = render(<KpiQualityChart kpis={kpis} maxItems={5} />);
    const drawn = [...view.container.querySelectorAll('.step-chart-heat-row')].map((el) => el.getAttribute('data-kpi'));
    expect(drawn).toEqual(['d', 'f', 'b', 'a', 'c']);
    expect(view.container.querySelectorAll('tbody tr')).toHaveLength(7);
    expect(view.container.querySelector('figcaption')!.textContent).toContain('4 of 7 KPIs');
    expect(view.container.querySelector('.step-chart-read')!.textContent).toContain('remaining 2');
  });

  it('keeps late schedule conflicts among the drawn initiatives and draws them in time order', () => {
    const rows = [
      plan('i1', '2026-01-01'), plan('i2', '2026-02-01'), plan('i3', '2026-03-01'), plan('i4', '2026-04-01'),
      plan('i5', '2026-05-01'), plan('i6', '2026-06-01', true), plan('i7', '2026-07-01', true),
    ];
    const view = render(<GanttChart rows={rows} today="2026-01-15" nameOf={name} maxItems={5} />);
    const drawn = [...view.container.querySelectorAll('.step-chart-row[data-initiative]')].map((el) => el.getAttribute('data-initiative'));
    expect(drawn).toEqual(['i1', 'i2', 'i3', 'i6', 'i7']);
    expect(view.container.querySelectorAll('tbody tr')).toHaveLength(7);
    expect(view.container.querySelector('figcaption')!.textContent).toContain('2 of 7 initiatives');
    expect(view.container.querySelector('.step-chart-read')!.textContent).toContain('remaining 2');
  });

  it('names the highest-ranked top issue that has no solved state', () => {
    const issues: IssueCoverage[] = [
      { id: 'x', rank: 1, score: 9, useCaseIds: ['uc'], solutionIds: [] },
      { id: 'y', rank: 2, score: 8, useCaseIds: [], solutionIds: [] },
      { id: 'z', rank: 3, score: 7, useCaseIds: [], solutionIds: [] },
    ];
    const view = render(<TopIssueChart issues={issues} nameOf={name} useCaseName={(id) => `case-${id}`} />);
    expect(view.container.querySelector('figcaption')!.textContent).toBe('2 of the top 3 issues have no solved state; first: "name-y"');
    const items = [...view.container.querySelectorAll('.step-chart-cover-item')];
    expect(items.map((el) => el.getAttribute('data-covered'))).toEqual(['true', 'false', 'false']);
    expect(items[0]!.textContent).toContain('case-uc');
    expect(items[1]!.textContent).toContain('No use case');
  });
});
