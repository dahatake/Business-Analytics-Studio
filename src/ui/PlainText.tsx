import { Fragment } from 'react';
import { splitTermNotes, termMeaning } from './termNotes.ts';

/** Text whose bracketed specialist terms are shown one size smaller, after the plain words (FR-407). */
export function PlainText({ text }: { text: string }) {
  const parts = splitTermNotes(text);
  if (parts.length === 1 && 'text' in parts[0]!) return text;
  return parts.map((p, i) => ('note' in p
    ? <small key={i} className="term-note" title={termMeaning(p.note)}>{p.note}</small>
    : <Fragment key={i}>{p.text}</Fragment>));
}
