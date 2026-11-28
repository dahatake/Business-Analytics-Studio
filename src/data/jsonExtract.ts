/**
 * Reads JSON out of a model answer or a saved file (FR-302). Pure and dependency-free, so the modules the pack
 * check uses (company anchor, company alignment) can read answers without importing packImport.ts, which imports
 * the check itself (the cycle verify → companyAnchor → packImport → verify left E2E specs unloadable, D-60).
 */

export interface ExtractResult {
  values: unknown[];
  errors: string[];
  /** How many values parsed only after comments or trailing commas were removed (shown to the user). */
  relaxed: number;
}

interface Block { lang: string; body: string; closed: boolean }

/** Fenced blocks found line by line, so a ``` inside a JSON string (always on the line of its key) never ends a block. */
export function fencedBlocks(text: string): Block[] {
  const lines = text.split(/\r?\n/);
  const out: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const open = /^\s*(`{3,}|~{3,})\s*([A-Za-z0-9_+-]*)[^`]*$/.exec(lines[i]!);
    if (!open) continue;
    const mark = open[1]!;
    const closer = new RegExp(`^\\s*${mark[0] === '`' ? '`' : '~'}{${mark.length},}\\s*$`);
    let close = -1;
    for (let j = i + 1; j < lines.length; j++) if (closer.test(lines[j]!)) { close = j; break; }
    out.push({ lang: open[2] ?? '', body: lines.slice(i + 1, close < 0 ? lines.length : close).join('\n'), closed: close >= 0 });
    if (close < 0) break;
    i = close;
  }
  return out;
}

/** JSON with // and /* *\/ comments or trailing commas, as models and people sometimes write it; strings are left intact. */
export function relaxJson(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === '"') {
      let j = i + 1;
      for (; j < s.length; j++) {
        if (s[j] === '\\') j++;
        else if (s[j] === '"') break;
      }
      out += s.slice(i, j + 1);
      i = j;
    } else if (c === '/' && s[i + 1] === '/') {
      while (i < s.length && s[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && s[i + 1] === '*') {
      const end = s.indexOf('*/', i + 2);
      i = end < 0 ? s.length : end + 1;
    } else if (c === ',') {
      // Look past whitespace and comments: a trailing comma may be followed by "// note" before the closing bracket.
      let j = i + 1;
      for (;;) {
        while (j < s.length && /\s/.test(s[j]!)) j++;
        if (s[j] === '/' && s[j + 1] === '/') { while (j < s.length && s[j] !== '\n') j++; continue; }
        if (s[j] === '/' && s[j + 1] === '*') { const end = s.indexOf('*/', j + 2); j = end < 0 ? s.length : end + 2; continue; }
        break;
      }
      if (s[j] !== '}' && s[j] !== ']') out += c;
    } else out += c;
  }
  return out;
}

/** ```json blocks first (a Copilot answer mixes prose and code); otherwise the whole text, then the outermost {...}. */
export function extractJson(text: string): ExtractResult {
  const clean = text.replace(/^\uFEFF/, '');
  const result: ExtractResult = { values: [], errors: [], relaxed: 0 };
  const tryParse = (s: string, label: string) => {
    try {
      result.values.push(JSON.parse(s));
    } catch (err) {
      try {
        result.values.push(JSON.parse(relaxJson(s)));
        result.relaxed++;
      } catch {
        result.errors.push(`${label}: ${(err as Error).message}`);
      }
    }
  };
  const blocks = fencedBlocks(clean);
  if (blocks.length) {
    blocks.forEach((b, i) => {
      const lang = b.lang.toLowerCase();
      const body = b.body.trim();
      if (lang && !lang.startsWith('json')) return;
      if (!body.startsWith('{') && !body.startsWith('[')) return;
      tryParse(body, `block ${i + 1}${b.closed ? '' : ' (not closed)'}`);
    });
    return result;
  }
  const trimmed = clean.trim();
  if (!trimmed) return result;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    tryParse(trimmed, 'text');
    return result;
  }
  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first >= 0 && last > first) tryParse(trimmed.slice(first, last + 1), 'text');
  return result;
}
