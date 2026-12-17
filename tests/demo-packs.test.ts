import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEMO_PACKS } from '../src/data/demoPacks.ts';
import { WorkflowExtension } from '../src/data/extensionSchemas.ts';
import { loadPack } from '../src/data/pack.ts';
import { analyzeImport } from '../src/data/packImport.ts';
import { CustomerPack } from '../src/data/schema.ts';
import { verifyPack } from '../src/data/verify.ts';
import { packKpis } from '../src/modules/project/kpiOkr.ts';

const examples = [
  ['manufacturing', '青空精機', '受注から入金'],
  ['retail', 'みのり流通', '店舗補充'],
  ['finance', 'あおば金融サービス', '融資申込'],
  ['transport', 'つばき運輸', '配送依頼'],
] as const;

describe('fictional industry demo packs', () => {
  it('lists every generated pack with matching fictional company names', () => {
    expect(DEMO_PACKS.map(({ id }) => id)).toEqual(examples.map(([file]) => file));
    for (const demo of DEMO_PACKS) {
      const pack = CustomerPack.parse(JSON.parse(readFileSync(join('public', 'demo-packs', `${demo.id}.json`), 'utf8')));
      expect(pack.company.name.ja).toBe(demo.company.ja);
    }
  });

  it.each(examples)('%s is verifiable and importable with its own process', (file, company, process) => {
    const text = readFileSync(join('public', 'demo-packs', `${file}.json`), 'utf8');
    const raw: unknown = JSON.parse(text);
    const pack = CustomerPack.parse(raw);
    const result = verifyPack(pack);
    expect(result.problems.filter((p) => p.severity === 'error' || p.code === 'MISSING_SOURCE')).toEqual([]);
    expect(loadPack(pack).issues).toEqual([]);
    expect(pack.isSample).toBe(true);
    expect(pack.company.name.ja).toContain(company);
    expect(WorkflowExtension.parse(pack.extensions?.workflow).title).toMatchObject({ ja: expect.stringContaining(process) });
    const kpiData = packKpis(pack);
    expect(kpiData.kpis.length).toBeGreaterThan(0);
    expect(kpiData.okrs.length).toBeGreaterThan(0);
    expect(kpiData.okrs.flatMap((o) => o.keyResults).every((kr) => kpiData.kpis.some((k) => k.id === kr.kpiId))).toBe(true);
    const imported = analyzeImport([{ name: `${file}.json`, text }]);
    expect(imported.canImport, JSON.stringify(imported.verify?.problems)).toBe(true);
    expect(imported.pack?.isSample).toBe(true);
    expect(loadPack(imported.pack).issues).toEqual([]);
  });

  it.each(examples.slice(1))('%s does not inherit the manufacturing demo', (file) => {
    const pack = CustomerPack.parse(JSON.parse(readFileSync(join('public', 'demo-packs', `${file}.json`), 'utf8')));
    const workflow = WorkflowExtension.parse(pack.extensions?.workflow);
    const ids = new Set(workflow.stages.map((s) => s.id));
    expect(workflow.stages).toHaveLength(4);
    expect(workflow.stages.flatMap((s) => s.next).every((id) => ids.has(id))).toBe(true);
    expect(JSON.stringify(pack)).not.toContain('青空精機');
    expect(JSON.stringify(pack)).not.toContain('生産計画');
    expect(pack.extensions?.aiPlatform).toEqual({ capabilities: [], areas: [] });
    expect(pack.entities.filter((e) => e.kind === 'issue')).toHaveLength(2);
    expect(pack.entities.filter((e) => e.kind === 'solution')).toHaveLength(2);
  });
});
