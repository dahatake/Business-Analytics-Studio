import type { CustomerPack, EntityOf } from '../../data/schema.ts';
import { emptyStrategy, type Contribution, type StrategyData } from './strategy.ts';

/** Fictional estimates for the built-in scenario, not customer evidence or approved solution types. */
export function demoStrategy(pack: CustomerPack): StrategyData {
  const data = emptyStrategy();
  if (!pack.isSample || pack.packId !== 'sample-aozora-precision') return data;
  const solutions = new Map(pack.entities.filter((e): e is EntityOf<'solution'> => e.kind === 'solution').map((e) => [e.id, e]));
  const kpis = new Map(pack.entities.filter((e): e is EntityOf<'kpi'> => e.kind === 'kpi').map((e) => [e.id, e]));
  const pairs = [
    ['sol-demand-planning', 'kpi-lead-time'],
    ['sol-demand-planning', 'kpi-otd'],
    ['sol-vision-inspection', 'kpi-defect'],
    ['sol-energy-twin', 'kpi-co2'],
    ['sol-e-invoice', 'kpi-dso'],
    ['sol-stop-parts-billing', 'kpi-dso'],
    ['sol-knowledge-copilot', 'kpi-engagement'],
  ] as const;
  const contributions: Contribution[] = [];
  // Solutions that move the same KPI split its effect by their stated annual benefit, so the scenario never doubles a gap.
  const benefit = (id: string) => Math.max(solutions.get(id)?.annualBenefitJpy ?? 0, 0);
  const share = (solutionId: string, kpiId: string) => {
    const peers = pairs.filter(([s, k]) => k === kpiId && solutions.get(s)?.kpiIds.includes(k));
    const total = peers.reduce((sum, [s]) => sum + benefit(s), 0);
    return total > 0 ? benefit(solutionId) / total : 1 / Math.max(peers.length, 1);
  };
  for (const [solutionId, kpiId] of pairs) {
    const solution = solutions.get(solutionId);
    const kpi = kpis.get(kpiId);
    if (!solution?.kpiIds.includes(kpiId) || !kpi) continue;
    const gap = Math.abs(kpi.target - kpi.current) * share(solutionId, kpiId);
    if (!Number.isFinite(gap) || gap === 0) continue;
    contributions.push({
      id: `contrib-demo-${solutionId}-${kpiId}`, solutionId, kpiId,
      lever: 'Adoption effect', leverUnit: 'scenario',
      amount: { low: 1, mode: 1, high: 1 },
      effectPerUnit: { low: gap * 0.3, mode: gap * 0.9, high: gap * 1.3 },
      rampStart: '2026-11-20', fullEffect: '2027-03-31',
      basis: 'assumption', evidence: 'Fictional demo assumption (not validated)',
    });
  }
  return { ...data, contributions };
}
