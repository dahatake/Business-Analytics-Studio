import { createScopedStore } from '../../state/projects.ts';
import { normalizeCitations, type WhyCitation } from './citations.ts';

/**
 * FR-414: what a person knows about an item on the "why?" trail, and what Copilot found about it. Each note says
 * whether it is something seen or measured, something heard, an idea or a question still open, because a 5 Whys chain
 * goes wrong when a guess is read as a fact. A Copilot note counts as a fact only with at least one source to open.
 */
export const NOTE_KINDS = ['fact', 'heard', 'idea', 'open'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export type NoteOrigin = 'person' | 'copilot';

export interface WhyNote {
  id: string;
  text: string;
  kind: NoteKind;
  origin: NoteOrigin;
  citations: WhyCitation[];
  at: string;
}

/** Graph node key (e.g. "cause:cause-manual-scheduling") → its notes, oldest first. */
export type WhyNotes = Record<string, WhyNote[]>;

export const WHY_NOTES_STORE = 'why.notes';
export const useWhyNotes = createScopedStore<WhyNotes>(WHY_NOTES_STORE, () => ({}));
export const NOTE_MAX_CHARS = 2000;

const nextId = (notes: WhyNotes) => {
  const used = new Set(Object.values(notes).flatMap((list) => list.map((n) => n.id)));
  let n = used.size + 1;
  while (used.has(`n${n}`)) n += 1;
  return `n${n}`;
};

/** A Copilot "fact" with no source to open is only an idea until a person checks it. */
const settledKind = (kind: NoteKind, origin: NoteOrigin, citations: readonly WhyCitation[]): NoteKind =>
  origin === 'copilot' && kind === 'fact' && citations.length === 0 ? 'idea' : kind;

export function addNote(notes: WhyNotes, key: string, note: Omit<WhyNote, 'id' | 'at'>, at: string): WhyNotes {
  const text = note.text.trim().slice(0, NOTE_MAX_CHARS);
  if (!text) return notes;
  const citations = normalizeCitations(note.citations);
  const next: WhyNote = { id: nextId(notes), text, kind: settledKind(note.kind, note.origin, citations), origin: note.origin, citations, at };
  return { ...notes, [key]: [...(notes[key] ?? []), next] };
}

export function removeNote(notes: WhyNotes, key: string, id: string): WhyNotes {
  const list = notes[key];
  if (!list?.some((n) => n.id === id)) return notes;
  const rest = list.filter((n) => n.id !== id);
  const next = { ...notes };
  if (rest.length) next[key] = rest;
  else delete next[key];
  return next;
}

export function normalizeNotes(raw: unknown): WhyNotes {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: WhyNotes = {};
  for (const [key, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const ok = list.flatMap((r): WhyNote[] => {
      const n = r as Partial<WhyNote> | null;
      if (!n || typeof n.id !== 'string' || typeof n.text !== 'string' || !n.text.trim() || typeof n.at !== 'string') return [];
      if (!NOTE_KINDS.includes(n.kind as NoteKind) || (n.origin !== 'person' && n.origin !== 'copilot')) return [];
      const citations = normalizeCitations(n.citations);
      return [{ id: n.id, text: n.text.trim().slice(0, NOTE_MAX_CHARS), kind: settledKind(n.kind as NoteKind, n.origin, citations), origin: n.origin, citations, at: n.at }];
    });
    if (ok.length) out[key] = ok;
  }
  return out;
}
