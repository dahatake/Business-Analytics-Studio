import { PLAIN_TERMS_JA } from '../i18n/plainTerms.ts';

/**
 * FR-407 / D-78: plain words lead and the specialist term only supplements them, e.g. 「影響の 8 割を占める原因
 * （パレート分析）」. This splits such a bracketed term from the sentence so it can be shown one size smaller. Brackets
 * that explain in plain words, carry figures or are whole clauses stay in the sentence.
 */
export type TermPart = { text: string } | { note: string };

const BRACKET = /（([^（）]{1,24})）/g;
const KATAKANA_OR_LATIN = /[ァ-ヶーA-Za-z]/;
const CODE_LIKE = /^[A-Za-z0-9〜~\-–／/・.&+ ]+$/;
const GLOSSARY = new Set(PLAIN_TERMS_JA.map((t) => t.term));

export function isTermNote(inner: string): boolean {
  if (/[。、，,：:]/.test(inner)) return false;
  if (GLOSSARY.has(inner)) return true;
  if (/\d/.test(inner)) return CODE_LIKE.test(inner);
  return KATAKANA_OR_LATIN.test(inner);
}

export function splitTermNotes(s: string): TermPart[] {
  const out: TermPart[] = [];
  let last = 0;
  for (const m of s.matchAll(BRACKET)) {
    if (!isTermNote(m[1]!)) continue;
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    out.push({ note: m[0] });
    last = m.index + m[0].length;
  }
  if (last < s.length || out.length === 0) out.push({ text: s.slice(last) });
  return out;
}

/** The glossary meaning of a term note, for its tooltip. */
export function termMeaning(note: string): string | undefined {
  const inner = note.replace(/^（|）$/g, '');
  return PLAIN_TERMS_JA.find((t) => t.term === inner || (t.pattern?.test(inner) ?? false))?.meaning;
}
