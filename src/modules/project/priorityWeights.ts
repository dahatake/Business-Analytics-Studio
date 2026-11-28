import type { PriorityWeights } from '../../domain/priority.ts';

/**
 * FR-364/FR-365: the impact/feasibility weights every prioritisation method shares. A leaf module so the methods
 * (robustness, Cost of Delay) and the analysis that combines them never import each other (D-60).
 */
export const PRIORITY_WEIGHTS: PriorityWeights = { impact: 60, feasibility: 40 };
