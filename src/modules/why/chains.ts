import { createScopedStore } from '../../state/projects.ts';
import { normalizeCitations, type WhyCitation } from './citations.ts';

/**
 * FR-407: the "why?" ladder a person writes under an item (usually a cause): each step answers "why?" about the one
 * above it, up to five steps (5 Whys). A step stays a hypothesis until someone records how it was confirmed, so the
 * chain never passes off a guess as a finding. Project work, so it lives in a scoped store exported with the project.
 */
export const WHY_MAX_DEPTH = 5;
export const WHY_STATUSES = ['hypothesis', 'confirmed'] as const;
export type WhyStatus = (typeof WHY_STATUSES)[number];

export interface WhyStep {
  id: string;
  text: string;
  status: WhyStatus;
  /** How it was confirmed (who said it, what was observed); required to mark a step confirmed. */
  evidence: string;
  /** A pack source the step rests on. */
  sourceId?: string;
  /** FR-414: the sources Copilot gave for this step when it was suggested; a person still has to confirm it. */
  citations?: WhyCitation[];
  at: string;
}

/** Graph node key of the anchor (e.g. "cause:cause-paper-invoicing") → its ladder, top (why 1) first. */
export type WhyChains = Record<string, WhyStep[]>;

export const WHY_STORE = 'why.chains';
export const useWhyChains = createScopedStore<WhyChains>(WHY_STORE, () => ({}));

const nextId = (chains: WhyChains) => {
  const used = new Set(Object.values(chains).flatMap((steps) => steps.map((s) => s.id)));
  let n = used.size + 1;
  while (used.has(`w${n}`)) n += 1;
  return `w${n}`;
};

const confirmable = (s: Pick<WhyStep, 'evidence' | 'sourceId'>) => s.evidence.trim() !== '' || !!s.sourceId;

/** Adds the next "why?" under the anchor; unchanged when the ladder is full or the text is blank. */
export function addWhy(chains: WhyChains, anchor: string, text: string, at: string, citations: readonly WhyCitation[] = []): WhyChains {
  const steps = chains[anchor] ?? [];
  if (steps.length >= WHY_MAX_DEPTH || !text.trim()) return chains;
  const cited = normalizeCitations(citations);
  const step: WhyStep = { id: nextId(chains), text: text.trim(), status: 'hypothesis', evidence: '', ...(cited.length ? { citations: cited } : {}), at };
  return { ...chains, [anchor]: [...steps, step] };
}

export function updateWhy(chains: WhyChains, anchor: string, id: string, patch: Partial<Pick<WhyStep, 'text' | 'evidence' | 'sourceId'>>, at: string): WhyChains {
  const steps = chains[anchor];
  if (!steps?.some((s) => s.id === id)) return chains;
  if (patch.text !== undefined && !patch.text.trim()) return chains;
  const index = steps.findIndex((s) => s.id === id);
  const changedText = patch.text !== undefined && patch.text.trim() !== steps[index]!.text.trim();
  return {
    ...chains,
    [anchor]: steps.map((s, i) => {
      if (i !== index) return changedText && i > index && s.status === 'confirmed' ? { ...s, status: 'hypothesis', at } : s;
      const next: WhyStep = { ...s, ...patch, at };
      if (!next.sourceId) delete next.sourceId;
      if (changedText || next.evidence !== s.evidence || next.sourceId !== s.sourceId || !confirmable(next)) next.status = 'hypothesis';
      return next;
    }),
  };
}

/** Marks a step confirmed only when it says how (evidence text or a source); otherwise it stays a hypothesis. */
export function setWhyStatus(chains: WhyChains, anchor: string, id: string, status: WhyStatus, at: string): WhyChains {
  const steps = chains[anchor];
  const step = steps?.find((s) => s.id === id);
  if (!steps || !step) return chains;
  if (status === 'confirmed' && !confirmable(step)) return chains;
  return { ...chains, [anchor]: steps.map((s) => (s.id === id ? { ...s, status, at } : s)) };
}

/** Removes the step and every deeper step: a deeper "why?" answers the removed one, so it cannot stand alone. */
export function removeWhy(chains: WhyChains, anchor: string, id: string): WhyChains {
  const steps = chains[anchor];
  const i = steps?.findIndex((s) => s.id === id) ?? -1;
  if (!steps || i < 0) return chains;
  const next = { ...chains };
  if (i > 0) next[anchor] = steps.slice(0, i);
  else delete next[anchor];
  return next;
}

/** Keeps only well-formed steps (an imported project file may carry anything). */
export function normalizeChains(raw: unknown): WhyChains {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: WhyChains = {};
  for (const [anchor, steps] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(steps)) continue;
    const ok = steps
      .filter((s): s is WhyStep => {
        const w = s as Partial<WhyStep> | null;
        return !!w && typeof w.id === 'string' && typeof w.text === 'string' && w.text.trim() !== ''
          && WHY_STATUSES.includes(w.status as WhyStatus) && typeof w.evidence === 'string' && typeof w.at === 'string'
          && (w.sourceId === undefined || typeof w.sourceId === 'string');
      })
      .slice(0, WHY_MAX_DEPTH)
      .map((s) => {
        const { citations: rawCitations, ...rest } = s;
        const citations = normalizeCitations(rawCitations);
        const step: WhyStep = citations.length ? { ...rest, citations } : rest;
        return step.status === 'confirmed' && !confirmable(step) ? { ...step, status: 'hypothesis' as const } : step;
      });
    if (ok.length) out[anchor] = ok;
  }
  return out;
}
