import { readWorkIqCitations } from '../../data/workIqSources.ts';

/**
 * FR-414: a source Copilot (Work IQ) found, with what the reader needs to recognise it at a glance ("ah, that mail"):
 * the words of the answer that rest on it, when it was found and its label. Only named HTTPS links are kept.
 */
export interface WhyCitation {
  title: string;
  url: string;
  /** The sentence(s) of the Copilot answer that cite this source, as Copilot wrote them. */
  excerpt?: string;
  fetchedAt?: string;
  sensitivity?: string;
}

export const CITATION_KINDS = ['mail', 'meeting', 'chat', 'word', 'excel', 'powerpoint', 'pdf', 'onenote', 'page', 'file', 'web'] as const;
export type CitationKind = (typeof CITATION_KINDS)[number];

const EXCERPT_MAX = 220;

const EXTENSIONS: Array<[RegExp, CitationKind]> = [
  [/\.(docx?|docm|rtf)$/i, 'word'],
  [/\.(xlsx?|xlsm|xlsb|csv)$/i, 'excel'],
  [/\.(pptx?|pptm)$/i, 'powerpoint'],
  [/\.pdf$/i, 'pdf'],
  [/\.one$/i, 'onenote'],
];

const byExtension = (name: string): CitationKind | null => EXTENSIONS.find(([re]) => re.test(name.trim()))?.[1] ?? null;

/** What kind of thing the link opens (a mail, a Teams meeting, a Word file …), read from the URL and the title. */
export function citationKind(c: Pick<WhyCitation, 'url' | 'title'>): CitationKind {
  let url: URL;
  try {
    url = new URL(c.url);
  } catch {
    return 'web';
  }
  const host = url.hostname.toLowerCase();
  const path = decodeURIComponent(url.pathname).toLowerCase();
  if (/(^|\.)outlook\.(office|office365|live)\.com$/.test(host) || path.includes('/mail/')) {
    return path.includes('/calendar/') ? 'meeting' : 'mail';
  }
  if (/(^|\.)teams\.(microsoft|cloud\.microsoft)(\.com)?$/.test(host) || host === 'teams.live.com') {
    return /meetup-join|meeting/.test(path) ? 'meeting' : 'chat';
  }
  const fileParam = url.searchParams.get('file') ?? url.searchParams.get('FileName') ?? '';
  const ext = byExtension(path) ?? byExtension(fileParam) ?? byExtension(c.title);
  if (ext) return ext;
  if (host.endsWith('.sharepoint.com') || host.endsWith('onedrive.live.com') || host === '1drv.ms') {
    return path.includes('/sitepages/') || path.endsWith('.aspx') ? 'page' : 'file';
  }
  return 'web';
}

/** Where the source lives, in the words people use (Outlook, Teams, OneDrive, the SharePoint site's name, a host). */
export function citationLocation(c: Pick<WhyCitation, 'url'>): string {
  let url: URL;
  try {
    url = new URL(c.url);
  } catch {
    return '';
  }
  const host = url.hostname.toLowerCase();
  if (host.includes('outlook.')) return 'Outlook';
  if (host.includes('teams.')) return 'Teams';
  if (host.endsWith('-my.sharepoint.com') || host.endsWith('onedrive.live.com') || host === '1drv.ms') return 'OneDrive';
  if (host.endsWith('.sharepoint.com')) {
    const site = /^\/(?:sites|teams)\/([^/]+)/i.exec(decodeURIComponent(url.pathname))?.[1];
    return site ? `SharePoint · ${site}` : 'SharePoint';
  }
  return host.replace(/^www\./, '');
}

const stripMarkup = (s: string) => s
  .replace(/!?\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
  .replace(/\[\^?\d+\]|【\d+】|\[\d+(?:\s*[,、]\s*\d+)*\]/g, '')
  .replace(/https?:\/\/\S+/g, '')
  .replace(/[*_`>#]+/g, '')
  .replace(/^\s*(?:[-・•]|\d+[.)])\s*/, '')
  .replace(/\s+/g, ' ')
  .trim();

const titleStem = (title: string) => title.replace(/\.[a-z0-9]{2,5}$/i, '').trim();

/**
 * The sentence(s) of a Copilot answer that rest on citation `n` (1-based): those that link its URL, carry its marker
 * ([n], [^n], 【n】) or name its title. Empty when the answer does not say which sentence uses the source, so the card
 * never shows a sentence that was not tied to it.
 */
export function citationExcerpt(answer: string, c: Pick<WhyCitation, 'url' | 'title'>, n: number): string {
  if (!answer.trim()) return '';
  const stem = titleStem(c.title);
  const markers = [`[${n}]`, `[^${n}]`, `【${n}】`];
  const listMarker = new RegExp(`\\[(?:\\d+\\s*[,、]\\s*)*${n}(?:\\s*[,、]\\s*\\d+)*\\]`);
  // A marker written after the full stop ("…遅れている。[1]") belongs to the sentence before it.
  const tied = answer.replace(/([。．！？!?.])\s*((?:\[\^?\d+\]|【\d+】|\[\d+(?:\s*[,、]\s*\d+)*\])+)/g, '$2$1');
  const sentences = tied.split(/(?<=[。．！？!?])|(?<=\.)\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const scored = sentences.map((s, i) => {
    let score = 0;
    if (s.includes(c.url)) score += 3;
    if (markers.some((m) => s.includes(m)) || listMarker.test(s)) score += 3;
    if (stem.length >= 4 && s.toLowerCase().includes(stem.toLowerCase())) score += 2;
    return { s, i, score };
  }).filter((x) => x.score > 0 && stripMarkup(x.s).length > 0);
  if (!scored.length) return '';
  const best = Math.max(...scored.map((x) => x.score));
  const text = scored.filter((x) => x.score === best).slice(0, 2).map((x) => stripMarkup(x.s)).join(' ');
  return text.length > EXCERPT_MAX ? `${text.slice(0, EXCERPT_MAX - 1)}…` : text;
}

/** Citations of one Copilot answer, each with its own excerpt, the time it was found and the answer's label. */
export function citationsOfAnswer(a: { answer: string; citations: unknown; fetchedAt?: string; sensitivity?: string | null }): WhyCitation[] {
  return readWorkIqCitations(a.citations).citations.map((c, i) => {
    const excerpt = citationExcerpt(a.answer, c, i + 1);
    return {
      ...c,
      ...(excerpt ? { excerpt } : {}),
      ...(a.fetchedAt ? { fetchedAt: a.fetchedAt } : {}),
      ...(a.sensitivity ? { sensitivity: a.sensitivity } : {}),
    };
  });
}

/** Keeps only valid citations (an imported project file may carry anything); extra fields are trimmed to size. */
export function normalizeCitations(raw: unknown): WhyCitation[] {
  if (!Array.isArray(raw)) return [];
  const valid = readWorkIqCitations(raw).citations;
  return valid.map((c) => {
    const src = raw.find((r) => r && typeof r === 'object' && (r as { url?: unknown }).url !== undefined && safeHref((r as { url: unknown }).url) === c.url) as Partial<WhyCitation> | undefined;
    return {
      ...c,
      ...(typeof src?.excerpt === 'string' && src.excerpt.trim() ? { excerpt: src.excerpt.trim().slice(0, EXCERPT_MAX) } : {}),
      ...(typeof src?.fetchedAt === 'string' ? { fetchedAt: src.fetchedAt } : {}),
      ...(typeof src?.sensitivity === 'string' && src.sensitivity ? { sensitivity: src.sensitivity } : {}),
    };
  });
}

const safeHref = (u: unknown) => {
  try {
    return typeof u === 'string' ? new URL(u).href : '';
  } catch {
    return '';
  }
};

/** Distinct by URL, first seen first. */
export function mergeCitations(...lists: ReadonlyArray<readonly WhyCitation[]>): WhyCitation[] {
  const seen = new Map<string, WhyCitation>();
  for (const list of lists) for (const c of list) if (!seen.has(c.url)) seen.set(c.url, c);
  return [...seen.values()];
}
