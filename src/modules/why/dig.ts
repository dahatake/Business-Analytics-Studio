import type { WhyCitation } from './citations.ts';
import type { WhyNote } from './notes.ts';

/**
 * FR-414: the draft Copilot writes for one item on the "why?" trail. Every fact names the numbered sources it rests
 * on; a fact without a valid source number is not kept as a fact but moved to "not known yet", and every suggested
 * "why?" stays a hypothesis until a person confirms it.
 */
export interface DigClaim {
  text: string;
  /** 1-based numbers into the source list. */
  sources: number[];
}

export interface DigDraft {
  summary: string;
  facts: DigClaim[];
  whys: DigClaim[];
  unknowns: string[];
}

export interface DigContext {
  lang: 'ja' | 'en';
  company: string;
  project: string;
  kind: string;
  name: string;
  bottomLine: string;
  lines: Array<{ label: string; value: string }>;
  /** Reasons and consequences already on the trail, by name. */
  reasons: string[];
  consequences: string[];
  /** The why ladder written so far under the item (top first). */
  ladder: string[];
  question: string;
  notes: readonly Pick<WhyNote, 'text' | 'kind' | 'origin'>[];
  /** Work IQ answers, each with the numbers its citations got in `sources`. */
  answers: Array<{ answer: string; numbers: number[] }>;
  sources: readonly WhyCitation[];
}

const MAX_ITEMS = 6;
const MAX_TEXT = 400;
const MAX_ANSWER = 6000;

const list = (xs: readonly string[]) => (xs.length ? xs.map((x) => `- ${x}`).join('\n') : '- (none)');

/** The prefilled research question asks "why?" for problems and their causes, and "what is behind it?" otherwise. */
export const asksWhy = (kind: string) => kind === 'issue' || kind === 'cause' || kind === 'why';

export function digPrompt(c: DigContext): string {
  const noteLines = c.notes.map((n) => `- [${n.kind}${n.origin === 'copilot' ? ', copilot' : ''}] ${n.text}`);
  const sourceLines = c.sources.map((s, i) => `[${i + 1}] ${s.title}${s.excerpt ? ` — "${s.excerpt}"` : ''}`);
  const answers = c.answers.map((a) => `(sources ${a.numbers.map((n) => `[${n}]`).join(' ') || 'none'})\n${a.answer.slice(0, MAX_ANSWER)}`);
  return [
    `You help a non-specialist dig into one item of a "why?" analysis (5 Whys) for ${c.company} / ${c.project}.`,
    `Write in ${c.lang === 'ja' ? 'plain Japanese a non-specialist understands; when a specialist term is needed put it in parentheses after the plain words' : 'plain English'}.`,
    '',
    `Item (${c.kind}): ${c.name}`,
    `In short: ${c.bottomLine}`,
    ...c.lines.slice(0, 8).map((l) => `${l.label}: ${l.value}`),
    'Reasons already known:', list(c.reasons.slice(0, 8)),
    'What it leads to:', list(c.consequences.slice(0, 8)),
    'Why ladder written so far (top first):', list(c.ladder),
    'Notes by the team (fact = seen or measured, heard = someone said it, idea = a guess):', list(noteLines),
    '',
    `Question: ${c.question}`,
    '',
    'Numbered sources found in the company\'s Microsoft 365 (mails, chats, meetings, files):', list(sourceLines),
    'Search answers:', answers.join('\n\n') || '(no search was run)',
    '',
    'Rules:',
    '- A fact must come from the sources; cite their numbers. Do not invent numbers, names or dates.',
    '- A note marked heard or idea is not a fact; if a source backs it, cite the source.',
    '- whys: up to 3 candidate answers to "why?" one level deeper than the item; each is a hypothesis to confirm. Cite sources when any support it.',
    '- unknowns: what is still not known and who or what could answer it.',
    `Answer only JSON: {"summary": "at most two sentences", "facts": [{"text": "...", "sources": [1]}], "whys": [{"text": "...", "sources": []}], "unknowns": ["..."]}`,
  ].join('\n');
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, MAX_TEXT) : '');

const claims = (raw: unknown, sourceCount: number): DigClaim[] => (Array.isArray(raw) ? raw : []).flatMap((r): DigClaim[] => {
  const text = typeof r === 'string' ? str(r) : str((r as { text?: unknown } | null)?.text);
  if (!text) return [];
  const nums = Array.isArray((r as { sources?: unknown } | null)?.sources) ? (r as { sources: unknown[] }).sources : [];
  const sources = [...new Set(nums.map((n) => (typeof n === 'string' ? Number.parseInt(n, 10) : n)).filter((n): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= sourceCount))];
  return [{ text, sources }];
});

/** Reads the model's JSON; a fact without a valid source moves to the unknowns, marked by `unsourced`. */
export function parseDigDraft(raw: unknown, sourceCount: number, unsourced: (text: string) => string): DigDraft {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const all = claims(o.facts, sourceCount);
  const unsourcedFacts = all.filter((f) => f.sources.length === 0).map((f) => unsourced(f.text));
  const unknowns = [...unsourcedFacts, ...(Array.isArray(o.unknowns) ? o.unknowns.map(str).filter(Boolean) : [])];
  return {
    summary: str(o.summary),
    facts: all.filter((f) => f.sources.length > 0).slice(0, MAX_ITEMS),
    whys: claims(o.whys, sourceCount).slice(0, 3),
    unknowns: [...new Set(unknowns)].slice(0, MAX_ITEMS),
  };
}

/** Without the AI the search answers themselves are the draft: each one is a fact backed by its own sources. */
export function draftFromAnswers(answers: DigContext['answers']): DigDraft {
  const facts = answers.filter((a) => a.answer.trim() && a.numbers.length).map((a) => ({ text: a.answer.trim().slice(0, MAX_TEXT * 2), sources: a.numbers }));
  return { summary: '', facts, whys: [], unknowns: [] };
}

/** The draft as text to paste into a deliverable, with numbered sources and their links at the end. */
export function draftText(d: DigDraft, sources: readonly WhyCitation[], labels: { facts: string; whys: string; unknowns: string; sources: string }): string {
  const cite = (ns: number[]) => (ns.length ? ` ${ns.map((n) => `[${n}]`).join('')}` : '');
  const used = [...new Set([...d.facts, ...d.whys].flatMap((c) => c.sources))].sort((a, b) => a - b);
  return [
    ...(d.summary ? [d.summary, ''] : []),
    ...(d.facts.length ? [labels.facts, ...d.facts.map((f) => `- ${f.text}${cite(f.sources)}`), ''] : []),
    ...(d.whys.length ? [labels.whys, ...d.whys.map((f) => `- ${f.text}${cite(f.sources)}`), ''] : []),
    ...(d.unknowns.length ? [labels.unknowns, ...d.unknowns.map((u) => `- ${u}`), ''] : []),
    ...(used.length ? [labels.sources, ...used.flatMap((n) => (sources[n - 1] ? [`[${n}] ${sources[n - 1]!.title} ${sources[n - 1]!.url}`] : []))] : []),
  ].join('\n').trim();
}
