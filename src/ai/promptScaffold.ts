import { relaxJson } from '../data/jsonExtract.ts';

/**
 * Every AI request carries the prompt-rewrite suffix (promptSuffix.ts). Its intermediate output — the four-point expert
 * review and the rewritten prompt — is working material, never answer data: it is removed before any caller parses,
 * shows or stores an answer.
 */

const LABEL_LINE = '(?:書き直す(?:前|まえ)の(?:専門家(?:による)?)?(?:レビュー|確認|検討)|(?:書き直した|書き換えた|改訂した|再作成した|改善した)\\s*プロンプト(?:の全文|の内容)?|(?:書き直したプロンプトの)?実行結果|(?:rewritten|revised|improved|original|input|system|user)\\s+prompt(?:\\s+text)?|expert review before rewriting)';
const HEADING = new RegExp(`【([^】\\n]{1,80})】|\\[([^\\]\\n]{1,80})\\]|^[ \\t]{0,3}#{1,6}[ \\t]+([^\\n]+)|^[ \\t]*\\*\\*([^*\\n]{1,80})\\*\\*[：:]?|^[ \\t]*(${LABEL_LINE})[ \\t]*(?:[：:]|$)`, 'gim');
const REVIEW = /^(?:書き直す(?:前|まえ)の(?:専門家(?:による)?)?(?:レビュー|確認|検討)|expert review before rewriting|pre-rewrite (?:expert )?review)$/i;
/** Only the rewrite workflow's own labels: a bare "プロンプト" heading can be real content (a drafted Copilot prompt). */
const REWRITTEN = /^(?:(?:書き直した|書き換えた|改訂した|再作成した|改善した)\s*プロンプト(?:の全文|の内容)?|(?:rewritten|revised|improved)\s+prompt(?:\s+text)?)$/i;
/** Strategy analysis never contains a prompt, so it also drops "元のプロンプト", "Prompt", "System prompt" and the like. */
const ANY_PROMPT = /^(?:(?:書き直した|書き換えた|改訂した|再作成した|改善した|元の|入力した|使用した)\s*)?(?:プロンプト|prompt)(?:\s*(?:の全文|の内容|text))?$|^(?:rewritten|revised|improved|original|input|system|user)\s+prompt(?:\s+text)?$/i;
const PREPARATION = /^(?:トップ専門家が加えること|出発点となる生の素材|具体的な手法とツール|第三者が確認できる証拠|what (?:a )?(?:top )?expert would add|raw materials|methods and tools|independent verification)$/i;
const RESULT = /^(?:(?:書き直したプロンプトの)?実行結果|(?:書き直したプロンプトの)?実行|execution result|result of (?:the )?rewritten prompt)$/i;
const NUMBERED_REVIEW = /^\s*[(（]\s*1\s*[)）][\s\S]*[(（]\s*4\s*[)）]/;
const HINT = /書き直|プロンプト|prompt|トップ専門家が加えること|expert would add/i;

type Kind = 'prompt' | 'review' | 'preparation' | 'result' | 'other';

export interface ScaffoldOptions {
  /** Also treat any prompt-named heading (original/system/user prompt, bare "Prompt") as a prompt section. */
  anyPrompt?: boolean;
}

/** Remove clearly marked prompt-rewrite sections from prose; ordinary mentions of prompts are kept. */
export function omitPromptSections(text: string, opts: ScaffoldOptions = {}): { text: string; omitted: boolean } {
  if (!HINT.test(text)) return { text, omitted: false };
  const promptLabel = opts.anyPrompt ? ANY_PROMPT : REWRITTEN;
  const headings = [...text.matchAll(HEADING)].map((m) => {
    const label = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? '').trim().replace(/^[【[]|[】\]]$/g, '').replace(/[：:]\s*$/, '').trim();
    const kind: Kind = promptLabel.test(label) ? 'prompt' : REVIEW.test(label) ? 'review' : PREPARATION.test(label) ? 'preparation' : RESULT.test(label) ? 'result' : 'other';
    return { start: m.index, end: m.index + m[0].length, kind };
  });
  // A standalone "methods and tools" section can be real analysis, not prompt preparation.
  const workflow = headings.some((h) => h.kind === 'prompt' || h.kind === 'review')
    || new Set(headings.filter((h) => h.kind === 'preparation').map((h) => text.slice(h.start, h.end).toLowerCase())).size >= 4;
  if (!workflow) return { text, omitted: false };
  const exclude = (kind: Kind) => kind === 'prompt' || kind === 'review' || kind === 'preparation';
  let cursor = 0;
  let result = '';
  let omitted = false;
  for (const heading of headings) {
    if (heading.start < cursor) continue;
    if (heading.kind === 'result') {
      result += text.slice(cursor, heading.start);
      cursor = heading.end;
      continue;
    }
    if (!exclude(heading.kind)) continue;
    const before = text.slice(cursor, heading.start);
    // The four points written without a heading right before the rewritten prompt.
    result += heading.kind === 'prompt' && NUMBERED_REVIEW.test(before) ? '' : before;
    omitted = true;
    cursor = sectionEnd(text, heading, headings);
  }
  if (!omitted) return { text, omitted: false };
  const core = (result + text.slice(cursor)).replace(/\n{3,}/g, '\n\n').trim();
  // Keep the outer whitespace: the text may be prose around a fenced JSON block.
  return { text: core ? `${/^\s*/.exec(text)![0]}${core}${/\s*$/.exec(text)![0]}` : '', omitted: true };
}

function sectionEnd(text: string, heading: { end: number; kind: Kind }, headings: { start: number }[]): number {
  const first = heading.end + (text.slice(heading.end).match(/^\s*/)?.[0].length ?? 0);
  const open = text[first];
  const close = open === '「' ? '」' : open === '『' ? '』' : open === '“' ? '”' : open === '"' ? '"' : undefined;
  if (open && close) {
    let depth = 1;
    for (let j = first + 1; j < text.length; j++) {
      if (text[j] === open && open !== close) depth++;
      else if (text[j] === close && --depth === 0) return j + 1;
    }
  }
  const next = headings.find((h) => h.start >= heading.end)?.start ?? text.length;
  const blankAfter = (from: number) => {
    const m = /\n[ \t]*\n/.exec(text.slice(from, next));
    return m ? from + m.index : next;
  };
  if (heading.kind === 'prompt') return blankAfter(first);
  if (heading.kind === 'review' && next === text.length) {
    const four = text.slice(first).search(/[(（]\s*4\s*[)）]/);
    if (four >= 0) return blankAfter(first + four);
  }
  return next;
}

function walk(value: unknown, opts: ScaffoldOptions): { value: unknown; changed: boolean } {
  if (typeof value === 'string') {
    const r = omitPromptSections(value, opts);
    return { value: r.text, changed: r.omitted };
  }
  if (Array.isArray(value)) {
    let changed = false;
    const out: unknown[] = [];
    for (const item of value) {
      const r = walk(item, opts);
      changed ||= r.changed;
      // A list entry that was only the rewrite workflow is dropped rather than kept as an empty item.
      if (r.changed && typeof r.value === 'string' && !r.value.trim()) continue;
      out.push(r.value);
    }
    return { value: out, changed };
  }
  if (value && typeof value === 'object') {
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const r = walk(item, opts);
      changed ||= r.changed;
      out[key] = r.value;
    }
    return { value: out, changed };
  }
  return { value, changed: false };
}

/** The end of a balanced JSON object/array starting at `start`, skipping string contents; -1 when unbalanced. */
function jsonEnd(text: string, start: number): number {
  const stack: string[] = [];
  for (let i = start; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"') {
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++;
    } else if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']');
    else if (c === '}' || c === ']') {
      if (stack.pop() !== c) return -1;
      if (!stack.length) return i + 1;
    }
  }
  return -1;
}

function parseJson(s: string): { ok: true; value: unknown } | { ok: false } {
  try { return { ok: true, value: JSON.parse(s) }; } catch { /* try the relaxed form */ }
  try { return { ok: true, value: JSON.parse(relaxJson(s)) }; } catch { return { ok: false }; }
}

/**
 * A model answer without the rewrite workflow's intermediate output: JSON values keep their shape (only string values are
 * cleaned, list entries that were only the workflow are dropped), surrounding prose is cleaned section by section.
 */
export function stripPromptScaffolding(text: string, opts: ScaffoldOptions = {}): string {
  if (!HINT.test(text)) return text;
  let out = '';
  let prose = '';
  let changed = false;
  const flush = () => {
    const r = omitPromptSections(prose, opts);
    changed ||= r.omitted;
    out += r.text;
    prose = '';
  };
  for (let i = 0; i < text.length;) {
    const c = text[i]!;
    if (c === '{' || c === '[') {
      const end = jsonEnd(text, i);
      const parsed = end > 0 ? parseJson(text.slice(i, end)) : { ok: false as const };
      if (parsed.ok) {
        flush();
        const r = walk(parsed.value, opts);
        changed ||= r.changed;
        out += r.changed ? JSON.stringify(r.value) : text.slice(i, end);
        i = end;
        continue;
      }
    }
    prose += c;
    i++;
  }
  flush();
  return changed ? out.trim() : text;
}
