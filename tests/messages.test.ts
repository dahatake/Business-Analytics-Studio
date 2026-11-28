import { describe, expect, it } from 'vitest';
import { samplePack } from '../src/data/sample.ts';
import { formatProblem, verifyPack, type Problem } from '../src/data/verify.ts';
import { analyzeImport } from '../src/data/packImport.ts';
import { MESSAGES, problemText, T, type MessageKey } from '../src/data/messages.ts';

const names = (s: string) => [...s.matchAll(/\{([a-z]+)\}/gi)].map((m) => m[1]!).sort();

/**
 * D-60: a sentence of the pack check cannot exist without its Japanese text (MESSAGES is the only source, T() the
 * only way to build a message, both checked by the compiler), so nothing here depends on a test catching a gap.
 */
describe('pack check messages (D-60)', () => {
  it('the compiler rejects a sentence without a Japanese text and wrong placeholders', () => {
    // @ts-expect-error a sentence that is not in MESSAGES cannot be written
    T('A sentence nobody translated.');
    // @ts-expect-error a placeholder of the sentence is missing
    T('"{id}" is not an existing source.', {});
    // @ts-expect-error a sentence with placeholders needs its params
    T('"{id}" is not an existing source.');
    // @ts-expect-error a sentence without placeholders takes no params
    T('Duplicate plant.', { id: 'x' });
    expect(T('"{id}" is not an existing source.', { id: 'src-a' })).toEqual({ en: '"src-a" is not an existing source.', ja: '「src-a」は既存の出典ではありません。' });
  });

  it('every Japanese text uses the same placeholders as its English sentence', () => {
    const keys = Object.keys(MESSAGES) as MessageKey[];
    expect(keys.length).toBeGreaterThan(100);
    expect(keys.filter((k) => names(k).join() !== names(MESSAGES[k]).join())).toEqual([]);
    expect(keys.filter((k) => !MESSAGES[k].trim())).toEqual([]);
  });

  it('never fails at run time: a missing param renders empty, a problem without Japanese shows its English text', () => {
    expect(() => (T as (k: string, p?: unknown) => unknown)('"{id}" is not an existing source.')).not.toThrow();
    const english: Problem = { severity: 'error', code: 'SCHEMA', path: 'x', cause: 'Invalid input', action: 'Fix it' };
    expect(problemText(english, 'ja')).toEqual({ cause: 'Invalid input', action: 'Fix it' });
  });

  it('the CLI keeps printing the English sentences unchanged', () => {
    const p = structuredClone(samplePack) as unknown as Record<string, any>;
    p.optimization.plants = [...p.optimization.plants, p.optimization.plants[0]];
    const duplicate = verifyPack(p).problems.find((x) => x.code === 'OPTIMIZATION' && x.cause === 'Duplicate plant.')!;
    expect(formatProblem(duplicate)).toContain('cause:  Duplicate plant.\n        action: List each plant once.');
  });

  it('real problems from broken packs read in Japanese, including schema messages', () => {
    const base = structuredClone(samplePack) as unknown as Record<string, any>;
    const entities = base.entities as Record<string, any>[];
    entities.find((e) => e.kind === 'kpi')!.baseline = 'many';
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
