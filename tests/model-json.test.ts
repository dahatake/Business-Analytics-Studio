import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { DRAFT_TEXT, dropRejectedNulls, inferModelDrafts, inferOption, parseLooseDate, parseLooseNumber, parseModelJson, parseModelOutput, repairModelShape } from '../src/ai/modelJson.ts';
import { normalizePack } from '../src/data/packImport.ts';
import { samplePack } from '../src/data/sample.ts';
import { verifyPack } from '../src/data/verify.ts';
import { demoWorkflow } from '../src/modules/process/demo.ts';

describe('D-57 model JSON boundary', () => {
  const Schema = z.object({
    rate: z.number().positive().optional(),
    note: z.string().nullable(),
    name: z.string(),
    tags: z.array(z.string()).default([]),
    items: z.array(z.union([z.string(), z.object({ name: z.string(), form: z.enum(['a', 'b']).optional() })])),
  });

  it('treats a rejected null as left out, keeps an accepted null and still rejects a null required value', () => {
    const answer = { rate: null, note: null, name: 'x', tags: null, items: ['a', null, { name: 'b', form: null }, null] };
    const parsed = parseModelOutput(Schema, answer);
    expect(parsed.success && parsed.data).toEqual({ note: null, name: 'x', tags: [], items: ['a', { name: 'b' }] });
    expect(dropRejectedNulls(Schema, answer).dropped).toEqual(expect.arrayContaining([['rate'], ['tags'], ['items', 1], ['items', 2, 'form'], ['items', 3]]));
    expect(answer.rate).toBeNull();
    expect(parseModelOutput(Schema, { note: null, name: null, items: [] }).success).toBe(false);
  });

  it('reads a bare or fenced JSON answer', () => {
    expect(parseModelJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseModelJson('```JSON {"a":1}')).toEqual({ a: 1 });
    expect(parseModelJson(' [1] ')).toEqual([1]);
    expect(() => parseModelJson('not json')).toThrow(SyntaxError);
  });

  it('normalizes a generated or imported pack whose optional fields are null so it checks like the same pack without them', () => {
    const errors = (p: Record<string, unknown>) => verifyPack(normalizePack(p).pack).problems.filter((x) => x.severity === 'error');
    const baseline = structuredClone(samplePack) as unknown as Record<string, unknown>;
    baseline.extensions = { ...(baseline.extensions as object), workflow: demoWorkflow };
    const pack = structuredClone(baseline);
    const kpi = (pack.entities as Record<string, unknown>[]).find((e) => e.kind === 'kpi' && e.ownerId !== undefined)!;
    kpi.ownerId = null;
    pack.extensions = { ...(pack.extensions as object), workflow: { ...demoWorkflow, laborCostPerHourJpy: null, draftNote: null } };
    const before = verifyPack(pack).problems.filter((x) => x.severity === 'error').length;
    expect(before).toBeGreaterThan(verifyPack(baseline).problems.filter((x) => x.severity === 'error').length);
    expect(errors(pack)).toEqual(errors(baseline));
    expect(normalizePack(pack).notes).toContainEqual(expect.objectContaining({ code: 'nullDropped', count: 3 }));
  });
});

describe('D-59 notation repair keeps the fact and leaves real errors', () => {
  const LT = z.object({ ja: z.string().min(1), en: z.string().min(1) });
  const Schema = z.object({
    amount: z.number().positive(),
    pct: z.number().optional(),
    progress: z.number().min(0).max(1).optional(),
    date: z.iso.date(),
    published: z.iso.date().optional(),
    url: z.url().optional(),
    label: z.string(),
    target: z.string().optional(),
    ids: z.array(z.string()),
    role: z.enum(['plant', 'hq']),
    title: LT.optional(),
    items: z.array(z.object({ name: z.string().optional() }).passthrough()).optional(),
  });

  it('rewrites only the notation and reports each change', () => {
    const answer = {
      amount: '¥1,200,000', pct: '12.5%', date: '2025年4月1日', published: '2024', url: '', label: { ja: '岐阜工場', en: 'Gifu Plant' },
      target: 95, ids: 'src-a', role: 'Plant', title: '計画',
    };
    const { value, fixes } = repairModelShape(Schema, answer, { bilingual: true });
    expect(value).toEqual({ amount: 1200000, pct: 12.5, date: '2025-04-01', label: '岐阜工場 / Gifu Plant', target: '95', ids: ['src-a'], role: 'plant', title: { ja: '計画', en: '計画' } });
    expect(Object.fromEntries(fixes.map((f) => [f.path.join('.'), f.kind]))).toEqual({
      amount: 'number', pct: 'number', date: 'date', published: 'partialDate', url: 'empty', label: 'text', target: 'text', ids: 'list', role: 'option', title: 'langText',
    });
    expect(answer.amount).toBe('¥1,200,000');
  });

  it('undoes a change the schema still rejects, so a real error stays an error', () => {
    const r = repairModelShape(Schema, { amount: '約100', date: '2025-04', label: '', ids: [], role: 'factory', progress: '50%', items: 'not a list' });
    expect(r.fixes).toEqual([]);
    expect(Schema.safeParse(r.value).success).toBe(false);
    // Without `bilingual`, plain text never becomes a {ja,en} pair (extension objects are mostly all-optional).
    expect(repairModelShape(z.object({ items: z.array(z.object({ name: z.string().optional() }).passthrough()) }), { items: ['x'] }).fixes).toEqual([]);
  });

  it('reads Japanese number and date notations', () => {
    expect(['１２０', '1.2億円', '3万', 'JPY 5,000', '-0.5'].map(parseLooseNumber)).toEqual([120, 120000000, 30000, 5000, -0.5]);
    expect(['約100', '1,2,a', ''].map(parseLooseNumber)).toEqual([null, null, null]);
    expect(['2025/4/1', '2025.04.01', '2025-04-01T09:00:00+09:00', '2025-02-30', '2025-04'].map(parseLooseDate)).toEqual(['2025-04-01', '2025-04-01', '2025-04-01', null, null]);
  });
});

describe('D-60 draft inference replaces what is still rejected, and says how sure it is', () => {
  const Schema = z.object({
    change: z.enum(['keep', 'improve', 'combine', 'remove', 'new']),
    role: z.enum(['hq', 'plant', 'dc', 'office']).optional(),
    people: z.number().int().nonnegative().optional(),
    progress: z.number().min(0).max(1),
    impact: z.number().min(1).max(5),
    reason: z.string().min(1),
    amount: z.number().positive().optional(),
  });

  it('infers each draft with its reason and confidence', () => {
    const { value, drafts } = inferModelDrafts(Schema, { change: 'automate', role: '工場', people: 2.5, progress: 50, impact: 7, reason: '' });
    expect(value).toEqual({ change: 'improve', role: 'plant', people: 3, progress: 0.5, impact: 5, reason: DRAFT_TEXT });
    expect(Object.fromEntries(drafts.map((d) => [d.path.join('.'), `${d.kind}/${d.reason}/${d.confidence}`]))).toEqual({
      change: 'option/synonym/high', role: 'option/synonym/high', people: 'integer/rounded/high', progress: 'range/percent/high', impact: 'range/bound/low', reason: 'text/placeholder/low',
    });
    expect(drafts.find((d) => d.path[0] === 'people')).toMatchObject({ from: 2.5, to: 3 });
  });

  it('reads Japanese words, spelling slips and unknown words, and leaves what it cannot bound', () => {
    expect(inferOption('統合する', ['keep', 'improve', 'combine'])).toEqual({ value: 'combine', reason: 'synonym', confidence: 'high' });
    expect(inferOption('improv', ['keep', 'improve', 'combine'])).toMatchObject({ value: 'improve', confidence: 'high' });
    expect(inferOption('zzz', ['keep', 'improve'])).toMatchObject({ confidence: 'low', reason: 'closest' });
    // "na" (not applicable) must not match inside an unrelated word.
    expect(inferOption('unavailable', ['notApplicable', 'unavailable'])?.value).toBe('unavailable');
    // A positive amount of 0 has no bound to move to: it stays an error.
    expect(inferModelDrafts(Schema, { change: 'keep', progress: 0.1, impact: 1, reason: 'r', amount: 0 }).drafts).toEqual([]);
  });
});

describe('every model answer passes the shared boundary (src/ai/modelJson.ts)', () => {
  const files = (readdirSync('src', { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => ({ path: `src/${f.split(sep).join('/')}`, text: readFileSync(join('src', f), 'utf8') }))
    .filter((f) => f.path !== 'src/ai/modelJson.ts');
  /** Modules that call a model but validate only data that already passed the boundary (the loaded or normalized pack). */
  const NOT_MODEL_OUTPUT: Record<string, string> = {
    'src/modules/project/GeneralTaskResolutionDialog.tsx': 'zod checks only the user\'s edited local task operations',
    'src/modules/project/KpiAdoptUi.tsx': 'zod checks only the loaded pack OKR',
    'src/modules/project/kpiAutoDraft.ts': 'zod checks only the loaded pack OKR',
    'src/modules/project/PackGenerateDialog.tsx': 'zod checks only the user\'s news request',
    'src/modules/project/ProjectAlignmentDialog.tsx': 'zod checks only the loaded pack',
  };

  it('no module strips a ```json fence on its own', () => {
    expect(files.filter((f) => f.text.includes('```(?:json)?')).map((f) => f.path)).toEqual([]);
  });

  it('a module that reads a model answer and validates it with zod uses parseModelOutput', () => {
    const offenders = files.filter((f) => {
      const readsModel = /extractJson\(|aiLive\(|aiComplete\(|transport\.send\(/.test(f.text);
      const validates = /\.(safeParse|parse)\(/.test(f.text.replace(/(JSON|Date)\.parse\(/g, ''));
      return readsModel && validates && !f.text.includes('/ai/modelJson.ts') && !(f.path in NOT_MODEL_OUTPUT);
    });
    expect(offenders.map((f) => f.path)).toEqual([]);
  });
});
