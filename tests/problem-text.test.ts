import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { samplePack } from '../src/data/sample.ts';
import { verifyPack, type Problem } from '../src/data/verify.ts';
import { analyzeImport } from '../src/data/packImport.ts';
import { ACTION_RULES, CAUSE_RULES, CUSTOM_RULES, FRAGMENT_RULES, problemText, WHAT_JA } from '../src/data/problemText.ts';

/** Every string and template literal of a source file, `${…}` written as {} (nested templates included), comments skipped. */
function literals(src: string): string[] {
  const out: string[] = [];
  const template = (start: number): number => {
    let text = '';
    let i = start + 1;
    while (i < src.length && src[i] !== '`') {
      if (src[i] === '\\') { text += src.slice(i, i + 2); i += 2; continue; }
      if (src[i] === '$' && src[i + 1] === '{') {
        text += '{}';
        i = code(i + 2, '}');
        continue;
      }
      text += src[i++];
    }
    out.push(text);
    return i + 1;
  };
  const quoted = (start: number): number => {
    const q = src[start];
    let i = start + 1;
    let text = '';
    while (i < src.length && src[i] !== q) {
      if (src[i] === '\\') { text += src[i + 1]; i += 2; continue; }
      text += src[i++];
    }
    out.push(text);
    return i + 1;
  };
  /** Code until `end` at depth 0; returns the index after it. */
  const code = (start: number, end?: string): number => {
    let depth = 0;
    let i = start;
    while (i < src.length) {
      const c = src[i]!;
      if (end && c === end && depth === 0) return i + 1;
      if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 2; continue; }
      if (c === '`') { i = template(i); continue; }
      if (c === '\'' || c === '"') { i = quoted(i); continue; }
      if (c === '{') depth++;
      if (c === '}') depth--;
      i++;
    }
    return i;
  };
  code(0);
  return out;
}

const norm = (s: string) => s.replace(/\{[a-z]*\}/gi, '{}');
const covered = new Set([...CAUSE_RULES, ...ACTION_RULES, ...FRAGMENT_RULES, ...CUSTOM_RULES].map(([en]) => norm(en)).concat(Object.keys(WHAT_JA)));
/** Literals of verify.ts that are not sentences shown to the user (paths, codes, list items). */
const isSentence = (s: string) => / /.test(s) && /[A-Za-z]{3}/.test(s) && !/^[{}\w.[\]/-]+$/.test(s);
/** The CLI's own layout in formatProblem (the CLI prints English). */
const CLI_LAYOUT = new Set(['WARN ', '[{}] {} at {}{}\\n        cause:  {}\\n        action: {}']);

describe('Japanese problem text (D-60)', () => {
  it('every sentence verify.ts can report has a Japanese rule', () => {
    const sentences = [...new Set(literals(readFileSync('src/data/verify.ts', 'utf8')).filter(isSentence).map(norm))];
    expect(sentences.length).toBeGreaterThan(80);
    expect(sentences.filter((s) => !covered.has(s) && !CLI_LAYOUT.has(s))).toEqual([]);
  });

  it('the import-specific sentences of packImport.ts have rules too', () => {
    const src = readFileSync('src/data/packImport.ts', 'utf8');
    const actions = [...src.matchAll(/action: '([^']+)'/g)].map((m) => m[1]!);
    expect(actions.length).toBeGreaterThanOrEqual(2);
    expect(actions.filter((a) => !covered.has(norm(a)))).toEqual([]);
  });

  it('real problems from broken packs read in Japanese, including schema messages', () => {
    const base = structuredClone(samplePack) as unknown as Record<string, any>;
    const entities = base.entities as Record<string, any>[];
    const kpi = entities.find((e) => e.kind === 'kpi')!;
    kpi.baseline = 'many';
    const site = entities.find((e) => e.kind === 'site')!;
    entities.push({ ...structuredClone(entities.find((e) => e.kind === 'cause')), id: site.id });
    entities.find((e) => e.kind === 'deal')!.customerId = 'cust-missing';
    base.flows = [{ source: 'kpi-x', target: site.id, valueT: 1 }];
    base.extensions = {
      brand: { primary: '#FFEE00', logo: { src: 'https://x', alt: { ja: 'a', en: 'a' } } },
      workflow: { stages: [{ id: 's1', name: 'a', next: ['s9'] }] },
      collection: { asOf: '2026-01-01', webSearch: 'blocked', webSearchReason: 'r', sections: [] },
      delayCost: { items: [{ issueId: 'issue-x', quote: 'q', sourceIds: ['src-x'], valuePerMonthJpy: { low: 3, mode: 2, high: 1 } }] },
    };
    const problems: Problem[] = [...verifyPack(base).problems, ...verifyPack({ ...base, company: 'x' }).problems,
      ...analyzeImport([{ name: 'a', text: '```json\n{"part":"1/2","entities":[]}\n```' }]).verify!.problems];
    expect(new Set(problems.map((p) => p.code)).size).toBeGreaterThan(6);
    const untranslated = problems.map((p) => ({ p, ja: problemText(p, 'ja') })).filter(({ p, ja }) => ja.cause === p.cause || ja.action === p.action || /Invalid|expected|received/.test(ja.cause));
    expect(untranslated.map(({ p }) => `${p.code}: ${p.cause} / ${p.action}`)).toEqual([]);
    const schema = problems.find((p) => p.code === 'ENTITY_SCHEMA')!;
    expect(problemText(schema, 'ja').cause).toContain('baseline: 無効な入力');
    expect(problemText(schema, 'en')).toEqual({ cause: schema.cause, action: schema.action });
  });
});
