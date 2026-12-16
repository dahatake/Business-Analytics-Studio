import { hrefFor } from '../../state/router.ts';
import { ladderOf, consequencesOf, reasonsOf, type WhyGraph, type WhyKind, type WhyNode } from './graph.ts';
import { whyHref } from './link.ts';
import type { WhyNotes } from './notes.ts';

/** The project steps a "why?" item feeds; the final deliverable is always the last stop. */
export type WhyStepId = 'asis' | 'tobe' | 'kpi' | 'solution';

const STEP_OF: Record<Exclude<WhyKind, 'why' | 'source'>, WhyStepId> = {
  issue: 'asis', cause: 'asis', objective: 'tobe', okr: 'kpi', kpi: 'kpi', solution: 'solution',
};

/** The step whose deliverable uses this item: a why step belongs to its anchor, a source to what it backs up. */
export function stepOfNode(g: WhyGraph, node: WhyNode): WhyStepId {
  if (node.kind === 'why') {
    const anchor = node.anchor ? g.nodes.get(node.anchor) : undefined;
    return anchor ? stepOfNode(g, anchor) : 'asis';
  }
  if (node.kind === 'source') {
    const user = consequencesOf(g, node.key).map((e) => g.nodes.get(e.from)).find((n) => n && n.kind !== 'source');
    return user ? stepOfNode(g, user) : 'asis';
  }
  return STEP_OF[node.kind];
}

export type NextActionId = 'writeWhy' | 'confirm' | 'research' | 'step' | 'deliverable' | 'final';

export interface NextAction {
  id: NextActionId;
  /** Where the action happens; `research` has none because it opens the dig-in window on this screen. */
  href?: string;
  step?: WhyStepId;
  count?: number;
}

/**
 * FR-414: what to do next from the item in focus, in the order an analyst works: write the "why?" chain, confirm the
 * guesses in it, find sources when nothing backs the item up, then carry the result into the step's deliverable and
 * the final one. The first three are internal work (the ladder and Copilot are never shown to external readers).
 */
export function nextActions(g: WhyGraph, node: WhyNode, notes: WhyNotes, audience: 'internal' | 'external'): NextAction[] {
  const out: NextAction[] = [];
  const step = stepOfNode(g, node);
  if (audience === 'internal') {
    const anchor = node.kind === 'why' ? node.anchor : node.ladder ? node.key : undefined;
    const ladder = anchor ? ladderOf(g, anchor) : [];
    if (anchor && node.kind !== 'why' && ladder.length === 0) out.push({ id: 'writeWhy', href: whyHref(anchor, 'detail') });
    const open = ladder.filter((n) => n.tone !== 'good').length;
    if (anchor && open > 0) out.push({ id: 'confirm', href: whyHref(anchor, 'detail'), count: open });
    const backed = node.kind === 'source'
      || reasonsOf(g, node.key).some((e) => e.rel === 'evidence')
      || (notes[node.key] ?? []).some((n) => n.citations.length > 0);
    if (!backed) out.push({ id: 'research' });
  }
  out.push({ id: 'step', step, href: hrefFor('/step', { step }) });
  out.push({ id: 'deliverable', step, href: hrefFor('/deliverables', { step, target: 'dlv-fields' }) });
  out.push({ id: 'final', href: hrefFor('/deliverables', { step: 'deliverable' }) });
  return out;
}
