import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { CustomerPack, Entity } from '../src/data/schema.ts';
import { samplePack } from '../src/data/sample.ts';
import { activatePack, loadPack, loaded } from '../src/data/pack.ts';
import { COLLECTION_SECTIONS, CollectionReport, collectionPresence } from '../src/data/collection.ts';
import { ArchitectureExtension, CoreObjectExtension, GlossaryEntrySchema } from '../src/data/extensionSchemas.ts';
import { BrandProfile } from '../src/modules/ops/brand.ts';
import { CatalogItem } from '../src/modules/usecases/catalogSchema.ts';
import { catalogForScope } from '../src/modules/usecases/catalog.ts';
import { scopedKey, useProjects } from '../src/state/projects.ts';
import { buildArchitecture } from '../src/modules/threed/architecture.ts';
import { parseGlossary } from '../src/modules/project/discussion.ts';
import { verifyPack } from '../src/data/verify.ts';
import { verifyPack as cliVerifyPack } from '../scripts/lib/verify.ts';
import {
  analyzeImport, buildFixPrompt, composedImportProblems, extractJson, FIX_PROMPT_MAX_PROBLEMS, isReadableFile, mergeParts, normalizePack, preparePackLogo,
} from '../src/data/packImport.ts';
import {
  deleteImportedPack, importedPackMeta, loadCompanyLayer, loadImportedPack, loadImportedPackWithProvenance, loadProjectLayer, PACK_INDEX_KEY, saveImportedPack, setMemoryPackStore,
  SharedDataInUseError, type ImportedPackMeta,
} from '../src/data/packStore.ts';
import { composePack, diffCompanyLayers, mergeCompanyLayers, splitPack } from '../src/data/packLayers.ts';
import { workIqCitations } from '../src/data/workIqSources.ts';
import { commitPackChange } from '../src/state/packEdits.ts';
import { exportProjectPack, importProject, previewProjectPack } from '../src/modules/project/projectFile.ts';
import { copilotPrompt, copilotPromptDocument, copilotResearchPrompt, promptSection } from '../src/modules/project/packPrompt.ts';
import { createDestination, removeDestination } from '../src/modules/project/importDestination.ts';
import { companyAnchorPrompt } from '../src/data/companyAnchor.ts';
import { AI_PROMPT_SUFFIX } from '../src/ai/promptSuffix.ts';

it('appends the specified instruction to each prompt offered for copying', () => {
  const suffix = `私のタスクについての意図を深く理解をしてください。その上で、このタスクを「より大きく」ではなく「より深く」したいです。書き直す前に、次の4点を示してください。(1) この分野のトップ専門家なら、ここで私が頼んでいないどんなことをするか。(2) 私向けにすでに加工・要約された情報ではなく、専門家が出発点にする最も生の素材は何か。(3) 専門家が用いる具体的な手法とツールは何か。(4) あなたや私以外に、結果が正しいことを示してくれるものは何か。そのうえで、まさにそれを求める形に私のプロンプトを書き直してください。
その後で、書き直したプロンプトを実行してください。`;
  expect(AI_PROMPT_SUFFIX).toBe(suffix);
  for (const lang of ['ja', 'en'] as const) {
    for (const prompt of [copilotPrompt(lang), copilotResearchPrompt(lang), companyAnchorPrompt('Example', lang), buildFixPrompt([], lang)]) {
      expect(prompt.endsWith(`\n\n${suffix}`)).toBe(true);
    }
    for (const stage of ['prompt', 'research'] as const) {
      expect(promptSection(copilotPromptDocument(), lang, stage).endsWith(suffix)).toBe(true);
    }
  }
});

/** The built-in sample leaves sourceIds of some numbers empty (bas build adds them); give them the report as source. */
const sourcedSample = { ...samplePack, entities: samplePack.entities.map((e) => (e.sourceIds.length ? e : { ...e, sourceIds: ['src-annual-report'] })) };

const fence = (v: unknown) => `\`\`\`json\n${JSON.stringify(v, null, 2)}\n\`\`\``;

describe('logo permission at import', () => {
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aWQAAAAASUVORK5CYII=', 'base64'));
  const pack = {
    ...sourcedSample,
    extensions: { brand: { primary: '#1267B4', fonts: { family: 'Example', fallbacks: [] }, logo: { src: 'brand/logo.png', alt: { ja: 'ロゴ', en: 'Logo' } } } },
  };
  it('removes the logo without approval while retaining other brand information', () => {
    const result = preparePackLogo(pack, false, png);
    expect(result.extensions).toEqual({ brand: { primary: '#1267B4', fonts: { family: 'Example', fallbacks: [] } } });
    expect(pack.extensions.brand.logo).toBeDefined();
  });
  it('embeds an approved logo and preserves it through validation and reload', () => {
    const result = preparePackLogo(pack, true, png);
    const brand = BrandProfile.parse((result.extensions as { brand: unknown }).brand);
    expect(brand.logo?.image).toMatch(/^data:image\/png;base64,/);
    expect(BrandProfile.parse(loadPack(JSON.parse(JSON.stringify(result))).pack.extensions?.brand).logo?.image).toBe(brand.logo?.image);
    expect(preparePackLogo(result, true)).toEqual(result);
  });
  it('rejects missing and unsupported images rather than persisting a broken logo', () => {
    expect(() => preparePackLogo(pack, true)).toThrow('not found');
    expect(() => preparePackLogo(pack, true, new TextEncoder().encode('<svg/>'))).toThrow('PNG, JPEG or WebP');
  });
  it('allows an approved image even when no brand was researched', () => {
    const result = preparePackLogo({ ...sourcedSample, extensions: {} }, true, png);
    expect(BrandProfile.parse((result.extensions as { brand: unknown }).brand).logo?.image).toMatch(/^data:image\/png/);
  });
});

/** The sample pack as Microsoft 365 Copilot would answer it: prose + PART 1 (pack fields + sources) + entity PARTs. */
function copilotAnswers(pack = sourcedSample, perPart = 40): string[] {
  const sources = pack.entities.filter((e) => e.kind === 'source');
  const rest = pack.entities.filter((e) => e.kind !== 'source');
  const chunks: unknown[][] = [];
  for (let i = 0; i < rest.length; i += perPart) chunks.push(rest.slice(i, i + perPart));
  const total = chunks.length + 1;
  const { entities: _e, ...head } = pack;
  return [
    `資料の一覧\n| 資料名 | 種類 |\n|---|---|\n| 統合報告書 | PDF |\n\n${fence({ part: `1/${total}`, ...head, entities: sources })}\n続きは『続けて』と送ってください（PART 1/${total}）`,
    ...chunks.map((c, i) => `PART ${i + 2}\n${fence({ part: `${i + 2}/${total}`, entities: c })}`),
  ];
}

describe('extractJson (FR-302: a pasted Copilot answer)', () => {
  it('reads only ```json blocks and ignores prose and other code blocks', () => {
    const text = 'はい、作成しました。\n```json\n{"a":1}\n```\n説明\n```python\nprint(1)\n```\n```\n[{"kind":"cause"}]\n```';
    const r = extractJson(text);
    expect(r.values).toEqual([{ a: 1 }, [{ kind: 'cause' }]]);
    expect(r.errors).toEqual([]);
  });

  it('reads a plain JSON file and the outermost object of free text', () => {
    expect(extractJson('\uFEFF{"x":true}').values).toEqual([{ x: true }]);
    expect(extractJson('結果は {"x": 2} です').values).toEqual([{ x: 2 }]);
    expect(extractJson('no json here').values).toEqual([]);
  });

  it('a ``` inside a JSON string does not end the block; ~~~ fences and an unclosed last block are read', () => {
    const value = { description: { ja: '例:\n```\ncode\n```', en: 'x' } };
    expect(extractJson(fence(value)).values).toEqual([value]);
    expect(extractJson('~~~json\n{"a":1}\n~~~').values).toEqual([{ a: 1 }]);
    const cut = extractJson('```json\n{"a":1}\n```\n続きです\n```json\n{"b":2}');
    expect(cut.values).toEqual([{ a: 1 }, { b: 2 }]);
    expect(extractJson('```json\n{"b":\n').errors[0]).toMatch(/^block 1 \(not closed\): /);
  });

  it('reads comments and trailing commas; a block that is still broken is reported instead of silently dropped', () => {
    const relaxed = extractJson('```json\n{"a":1, // note\n}\n```');
    expect(relaxed.values).toEqual([{ a: 1 }]);
    expect(relaxed.relaxed).toBe(1);
    const r = extractJson('```json\n{"a":}\n```');
    expect(r.values).toEqual([]);
    expect(r.errors[0]).toMatch(/^block 1: /);
  });
});

describe('analyzeImport: split → merge → normalize → verify (FR-302, FR-303)', () => {
  it('a pack answered in PARTs merges back to the same pack and passes the CLI verify', () => {
    const answers = copilotAnswers();
    expect(answers.length).toBeGreaterThan(2);
    // Out of order and split over a file and a paste.
    const a = analyzeImport([{ name: 'part2.txt', text: answers.slice(1).join('\n\n') }, { name: 'part1.json', text: answers[0]! }]);
    expect(a.files.map((f) => f.status)).toEqual(['used', 'used']);
    expect(a.notes).toEqual([]);
    expect(a.verify?.ok).toBe(true);
    expect(a.canImport).toBe(true);
    expect(a.summary?.entities).toBe(samplePack.entities.length);
    expect(new Set((a.pack!.entities as { id: string }[]).map((e) => e.id))).toEqual(new Set(samplePack.entities.map((e) => e.id)));
    expect(a.pack!.optimization).toEqual(samplePack.optimization);
    expect(a.pack).not.toHaveProperty('part');
    // Same verdict as the CLI: one implementation (FR-303).
    expect(cliVerifyPack).toBe(verifyPack);
    expect(cliVerifyPack(a.pack).ok).toBe(true);
  });

  it('flags missing PARTs; when PARTs disagree the first value is a draft and the other is kept (D-60)', () => {
    const answers = copilotAnswers();
    const conflicting = answers[1]!.replace(/"entities"/, '"isSample": false, "entities"');
    const a = analyzeImport([{ name: 'answer', text: [answers[0], conflicting].join('\n') }]);
    expect(a.notes.find((n) => n.code === 'partMissing')?.count).toBe(answers.length - 2);
    expect(a.notes.find((n) => n.code === 'conflictDrafted')?.detail).toBe('isSample');
    expect(a.pack!.isSample).toBe(true);
    expect((a.pack!.extensions as { importDrafts: { items: unknown[] } }).importDrafts.items).toContainEqual(expect.objectContaining({ path: 'isSample', kind: 'conflict', value: true, alternatives: [false] }));
    expect(a.canImport).toBe(false);
  });

  describe('collection audit regressions', () => {
    const report = () => ({
      asOf: '2026-11-10', webSearch: 'blocked', webSearchReason: 'Disabled by policy',
      sections: COLLECTION_SECTIONS.map((key) => ({
        key, status: 'partial', sourceIds: ['src-annual-report'], missingFields: ['scope not confirmed'],
        reason: 'Only supplied material', nextAction: 'Ask the data owner',
      })),
    });
    const analyze = (raw: unknown) => analyzeImport([{ name: 'answer.json', text: JSON.stringify(raw) }]);
    const extensions = () => ({
      brand: { primary: '#1267B4' },
      dataCatalog: { items: [{ name: 'Orders', columns: ['orderId'], url: 'https://example.com/dictionary' }] },
      glossary: [{ term: 'OTD', definition: 'On time delivery' }],
      workflow: { parties: [{ id: 'party-sales', name: 'Sales', side: 'internal' }], stages: [{ id: 'st-1', name: 'Take the order', partyId: 'party-sales', inputs: [{ name: 'Order', form: 'email' }] }] },
      architecture: { asIs: [{ layer: 'data', name: 'ERP actual' }], toBe: [{ layer: 'experience', name: 'Approved portal' }] },
      coreObject: { candidates: [{ name: 'Selected product', summary: 'Sourced candidate' }], reason: 'Documented choice' },
      collection: report(),
    });

    it('keeps URL, locator and access date through normalization, load and export; unknown publication dates stay unknown', () => {
      const raw = {
        ...sourcedSample,
        entities: sourcedSample.entities.map((e) => {
          if (e.kind !== 'source') return e;
          const { publishedDate: _date, ...source } = e;
          return { ...source, url: 'https://example.com/ir', locator: 'page 7', accessedDate: '2026-11-10', origin: 'web' };
        }),
      };
      const result = analyze(raw);
      expect(result.canImport).toBe(true);
      const exported = JSON.parse(JSON.stringify(loadPack(result.pack).pack));
      const source = exported.entities.find((e: { kind: string }) => e.kind === 'source');
      expect(source).toMatchObject({ url: 'https://example.com/ir', locator: 'page 7', accessedDate: '2026-11-10', origin: 'web' });
      expect(source).not.toHaveProperty('publishedDate');
      const invalid = structuredClone(raw);
      delete (invalid.entities.find((e) => e.kind === 'source') as { url?: string }).url;
      expect(analyze(invalid).canImport).toBe(false);
    });

    it('all six extensions and the report survive split answers and are consumed by their screen models', () => {
      const ext = extensions();
      const text = [
        fence({ part: '1/3', ...sourcedSample, isSample: false, extensions: { brand: ext.brand, dataCatalog: ext.dataCatalog, workflow: ext.workflow } }),
        fence({ part: '2/3', extensions: { dataCatalog: { items: [{ name: 'Invoices' }] }, glossary: ext.glossary, architecture: ext.architecture } }),
        fence({ part: '3/3', extensions: { coreObject: ext.coreObject, collection: ext.collection } }),
      ].join('\n');
      const result = analyzeImport([{ name: 'answer', text }]);
      expect(result.verify?.problems.filter((p) => p.severity === 'error')).toEqual([]);
      expect(result.canImport).toBe(true);
      const data = loadPack(result.pack);
      expect(buildArchitecture('asis', data).layers.flatMap((l) => l.blocks).map((b) => b.label)).toContainEqual({ text: 'ERP actual' });
      expect(CoreObjectExtension.parse(data.pack.extensions?.coreObject).candidates?.[0]?.name).toBe('Selected product');
      expect(parseGlossary(data.pack.extensions?.glossary)).toHaveLength(1);
      expect(CollectionReport.parse(data.pack.extensions?.collection).sections).toHaveLength(COLLECTION_SECTIONS.length);
      expect(collectionPresence(data.pack)).toMatchObject({ brand: true, dataCatalog: true, glossary: true, workflow: true, architecture: true, coreObject: true });

      localStorage.removeItem(scopedKey('pj-audit', 'catalog.import'));
      try {
        activatePack(result.pack, { kind: 'imported', projectId: 'pj-audit' });
        expect(catalogForScope(null, 'pj-audit')?.items.map((i) => i.name)).toEqual(['Orders', 'Invoices']);
        expect(catalogForScope(null, 'pj-other')).toBeNull();
        localStorage.setItem(scopedKey('pj-audit', 'catalog.import'), 'null');
        expect(catalogForScope(null, 'pj-audit')).toBeNull();
      } finally {
        localStorage.removeItem(scopedKey('pj-audit', 'catalog.import'));
        activatePack(samplePack, { kind: 'sample' });
      }
    });

    it.each([
      ['dataCatalog', { items: [{ columns: ['x'] }] }],
      ['glossary', [{ term: 'missing definition' }]],
      ['coreObject', { candidates: 'not an array' }],
      ['collection', { asOf: 'not-a-date' }],
    ])('rejects invalid %s instead of silently ignoring it', (key, value) => {
      const result = analyze({ ...sourcedSample, extensions: { [key as string]: value } });
      expect(result.canImport).toBe(false);
      expect(result.verify?.problems.some((p) => p.code === 'EXTENSION_SCHEMA')).toBe(true);
    });

    it('D-60: an option outside the list becomes the closest option as a low-confidence draft, never silently', () => {
      const result = analyze({ ...sourcedSample, extensions: { architecture: { asIs: [{ layer: 'not-a-layer', name: 'ERP' }] } } });
      expect(result.canImport).toBe(true);
      const draft = (result.pack!.extensions as { importDrafts: { items: Record<string, unknown>[] } }).importDrafts.items[0];
      expect(draft).toMatchObject({ path: 'extensions.architecture.asIs[0].layer', kind: 'option', original: 'not-a-layer', confidence: 'low' });
      expect(result.verify?.problems.some((p) => p.code === 'DRAFT' && p.severity === 'warning')).toBe(true);
    });

    it('FR-380: reads an older report with a graph section and without a workflow section (warning only)', () => {
      const old = report();
      old.sections = old.sections.filter((s) => s.key !== 'workflow');
      old.sections.push({ ...old.sections[0]!, key: 'graph' as never, status: 'complete' });
      const result = analyze({ ...sourcedSample, extensions: { collection: old } });
      expect(result.canImport).toBe(true);
      expect(result.verify?.problems.filter((p) => p.code === 'COLLECTION').map((p) => p.severity)).toEqual(['warning']);
    });

    it('ignores a legacy graph extension like any unknown extension', () => {
      const result = analyze({ ...sourcedSample, extensions: { graph: { relations: [{ source: 'site-missing', target: 'site-nagoya', semantic: 'dependency' }] } } });
      expect(result.canImport).toBe(true);
      expect(result.verify?.problems.some((p) => p.path.startsWith('extensions.graph'))).toBe(false);
    });

    it('distinguishes no report, empty extension, and a partial/blocked report without fabricating completeness', () => {
      const pack = CustomerPack.parse({ ...sourcedSample, extensions: { workflow: { stages: [] }, dataCatalog: { items: [] } } });
      expect(collectionPresence(pack)).toMatchObject({ workflow: false, dataCatalog: false, site: true });
      expect(analyze({ ...sourcedSample, extensions: { collection: report() } }).canImport).toBe(true);
      const missing = report();
      // A section every report must carry (the later sections workflow and aiPlatform only warn).
      missing.sections.splice(missing.sections.findIndex((s) => s.key === 'coreObject'), 1);
      expect(analyze({ ...sourcedSample, extensions: { collection: missing } }).canImport).toBe(false);
      const falseClaim = report();
      falseClaim.sections[0]!.status = 'complete';
      expect(analyze({ ...sourcedSample, extensions: { collection: falseClaim } }).canImport).toBe(false);
    });

    it('rejects missing parts and malformed blocks; differing values between blocks become drafts (D-60)', () => {
      const good = fence({ ...sourcedSample, part: '1/2' });
      expect(analyzeImport([{ name: 'a', text: good }]).canImport).toBe(false);
      expect(analyzeImport([{ name: 'a', text: `${good}\n${fence({ part: '2/3', entities: [] })}` }]).canImport).toBe(false);
      expect(analyze({ ...sourcedSample, part: '1/not-known' }).canImport).toBe(false);
      expect(analyze({ ...sourcedSample, regions: 'unreadable' }).canImport).toBe(false);
      expect(analyzeImport([{ name: 'a', text: `${fence(sourcedSample)}\n${fence({ entities: 'unreadable' })}` }]).canImport).toBe(false);
      expect(analyzeImport([{ name: 'a', text: `${fence(sourcedSample)}\n\`\`\`json\n{"entities": [}\n\`\`\`` }]).canImport).toBe(false);
      const conflict = analyzeImport([{ name: 'a', text: `${fence({ ...sourcedSample, extensions: { brand: { primary: '#1267B4' } } })}\n${fence({ extensions: { brand: { primary: '#000000' } } })}` }]);
      expect(conflict.canImport).toBe(true);
      expect((conflict.pack!.extensions as { brand: { primary: string } }).brand.primary).toBe('#1267B4');
      expect(conflict.notes.find((n) => n.code === 'conflictDrafted')?.detail).toBe('extensions.brand.primary');
    });

    it('merges an extension item that a later PART writes again with the same id, keeping the first value as the draft', () => {
      const step = (name: string, extra: Record<string, unknown> = {}) => ({ id: 'stage-closeout', name, inputs: [], activities: [], outputs: [], next: [], ...extra });
      const { raw, conflicts } = mergeParts([
        { order: 1, total: null, label: null, value: { extensions: { workflow: { stages: [step('完了報告', { activities: ['報告する'] }), step('完了報告の別案')] } } } },
        { order: 2, total: null, label: null, value: { extensions: { workflow: { stages: [step('完了報告と振り返り', { activities: ['振り返る'] }), { id: 'stage-new', name: '新しい段' }] } } } },
      ]);
      const stages = (raw.extensions as { workflow: { stages: Record<string, unknown>[] } }).workflow.stages;
      // The repeat inside PART 1 stays for the workflow's own rule (D-58); PART 2's item with the same id is the same step.
      expect(stages.map((s) => [s.id, s.name])).toEqual([['stage-closeout', '完了報告'], ['stage-closeout', '完了報告の別案'], ['stage-new', '新しい段']]);
      expect(stages[0]!.activities).toEqual(['報告する', '振り返る']);
      expect(conflicts).toContainEqual({ path: 'extensions.workflow.stages[stage-closeout].name', kept: '完了報告', alternatives: ['完了報告と振り返り'] });
    });

    it('rejects incorrect flow kinds and matrix dimensions; a region written twice with different names is a draft', () => {
      expect(verifyPack({ ...sourcedSample, regions: [...sourcedSample.regions, sourcedSample.regions[0]] }).ok).toBe(false);
      const region = analyze({ ...sourcedSample, regions: [...sourcedSample.regions, { ...sourcedSample.regions[0], name: { ja: '異なる地域', en: 'Different region' } }] });
      expect(region.canImport).toBe(true);
      expect(region.pack!.regions).toHaveLength(sourcedSample.regions.length);
      expect((region.pack!.extensions as { importDrafts: { items: Record<string, unknown>[] } }).importDrafts.items[0]).toMatchObject({ path: `regions[${sourcedSample.regions[0]!.id}]`, kind: 'conflict' });
      expect(analyze({ ...sourcedSample, flows: [{ source: 'kpi-otd', target: 'site-nagoya', valueT: 1 }] }).canImport).toBe(false);
      expect(analyze({ ...sourcedSample, optimization: { ...sourcedSample.optimization, transportCostPerT: [[1]] } }).canImport).toBe(false);
      expect(analyze({ ...sourcedSample, optimization: { ...sourcedSample.optimization, regionDemandT: [1] } }).canImport).toBe(false);
      expect(analyze({ ...sourcedSample, flows: [{ source: 'site-nagoya', target: 'site-osaka', valueT: 1, sourceIds: ['kpi-otd'] }] }).canImport).toBe(false);
    });
  });

  it('drops exact duplicates (Copilot repeats items when continuing); a repeat with other values keeps the first as a draft', () => {
    const kpi = sourcedSample.entities.find((e) => e.kind === 'kpi')!;
    const answers = copilotAnswers();
    const repeat = fence({ entities: [kpi] });
    const ok = analyzeImport([{ name: 'a', text: [...answers, repeat].join('\n') }]);
    expect(ok.notes.find((n) => n.code === 'duplicateDropped')?.count).toBe(1);
    expect(ok.verify?.ok).toBe(true);
    const changed = fence({ entities: [{ ...kpi, current: kpi.current + 1 }] });
    const drafted = analyzeImport([{ name: 'a', text: [...answers, changed].join('\n') }]);
    expect(drafted.verify?.problems.some((p) => p.code === 'DUPLICATE_ID')).toBe(false);
    expect(drafted.canImport).toBe(true);
    expect((drafted.pack!.entities as { id: string; current: number }[]).find((e) => e.id === kpi.id)!.current).toBe(kpi.current);
    expect((drafted.pack!.extensions as { importDrafts: { items: Record<string, any>[] } }).importDrafts.items[0]).toMatchObject({ path: `entities[${kpi.id}]`, kind: 'conflict', alternatives: [expect.objectContaining({ current: kpi.current + 1 })] });
  });

  it('a pack without optimization, flows and regions still loads (FR-241) — nothing is invented', () => {
    const sources = samplePack.entities.filter((e) => e.kind === 'source' || e.kind === 'cause');
    const a = analyzeImport([{ name: 'min.json', text: JSON.stringify({ company: samplePack.company, entities: sources }) }]);
    expect(a.verify?.ok).toBe(true);
    expect(a.pack).not.toHaveProperty('optimization');
    expect(a.pack!.flows).toEqual([]);
    expect(a.pack!.regions).toEqual([]);
    expect(a.pack!.isSample).toBe(false);
    expect(a.notes.map((n) => n.code)).toEqual(expect.arrayContaining(['packIdGenerated', 'isSampleDefaulted', 'regionsDefaulted', 'flowsDefaulted']));
    expect(loadPack(a.pack).pack.optimization).toBeUndefined();
  });

  it('unreadable inputs are listed and skipped; the rest can still be imported', () => {
    const answers = copilotAnswers();
    const a = analyzeImport(
      [{ name: 'memo.txt', text: '議事録のメモ' }, { name: 'broken.json', text: '{"packId": ' }, { name: 'pack.txt', text: answers.join('\n') }],
      [{ name: 'report.xlsx', status: 'unsupported', fragments: 0 }],
    );
    expect(a.files.map((f) => [f.name, f.status])).toEqual([
      ['report.xlsx', 'unsupported'], ['memo.txt', 'unrecognized'], ['broken.json', 'parseError'], ['pack.txt', 'used'],
    ]);
    expect(a.canImport).toBe(true);
    expect(isReadableFile('report.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe(false);
    expect(isReadableFile('answer.md', '')).toBe(true);
  });

  it('nothing usable → no pack and no import', () => {
    const a = analyzeImport([{ name: 'x', text: 'こんにちは' }]);
    expect(a.pack).toBeNull();
    expect(a.canImport).toBe(false);
  });
});

describe('import audit 2026-11-28: what the Copilot prompt yields is imported, real errors still stop it (D-59)', () => {
  type Raw = Record<string, any>;
  const pack = (): Raw => ({ ...structuredClone(sourcedSample), isSample: false });
  const first = (p: Raw, kind: string): Raw => p.entities.find((e: Raw) => e.kind === kind);
  const analyze = (p: unknown) => analyzeImport([{ name: 'answer', text: fence(p) }], [], new Date('2026-11-28'));
  const errors = (a: ReturnType<typeof analyze>) => a.verify?.problems.filter((p) => p.severity === 'error') ?? [];

  it('D-60: the four cases the audit left as errors are imported as recorded drafts', () => {
    const p = pack();
    p.extensions = {
      workflow: { stages: [{ id: 's1', name: '受付', asIs: { people: 2.5 }, toBe: { change: 'automate' } }] },
      collection: { asOf: '2026-11-10', webSearch: 'blocked', webSearchReason: 'policy', sections: COLLECTION_SECTIONS.map((key, i) => ({ key, status: 'partial', sourceIds: [], missingFields: [], reason: i === 0 ? '' : 'r', nextAction: 'n' })) },
    };
    const { entities, ...head } = p;
    const a = analyzeImport([{ name: 'a', text: `${fence({ ...head, entities })}\n${fence({ packId: `${p.packId}-v2`, entities: [] })}` }], [], new Date('2026-11-28'));
    expect(errors(a)).toEqual([]);
    expect(a.canImport).toBe(true);
    const out = a.pack as Raw;
    expect(out.extensions.workflow.stages[0].toBe.change).toBe('improve');
    expect(out.extensions.workflow.stages[0].asIs.people).toBe(3);
    expect(out.extensions.collection.sections[0].reason).toContain('要確認');
    expect(out.packId).toBe(p.packId);
    const items = out.extensions.importDrafts.items as Raw[];
    expect(items.map((d) => `${d.kind}:${d.path}`).sort()).toEqual([
      'conflict:packId', 'integer:extensions.workflow.stages[0].asIs.people', 'option:extensions.workflow.stages[0].toBe.change', 'text:extensions.collection.sections[0].reason',
    ]);
    expect(items.every((d) => d.at === '2026-11-28')).toBe(true);
    expect(a.verify?.problems.find((x) => x.code === 'DRAFT')).toMatchObject({ severity: 'warning' });
    expect(a.notes.map((n) => n.code)).toEqual(expect.arrayContaining(['conflictDrafted', 'draftInferred']));
  });

  it('D-60: a save that fails after the destination was created takes away exactly what was created', () => {
    useProjects.setState({ companies: [], projects: [], relations: [] });
    const fresh = createDestination(' Fabrikam ', '需要予測');
    expect(fresh.ok && fresh.created.companyId && fresh.created.projectId).toBeTruthy();
    if (fresh.ok) removeDestination(fresh.created);
    expect(useProjects.getState().companies).toEqual([]);
    expect(useProjects.getState().projects).toEqual([]);
    // An existing company stays; only the new project goes, so a retry with the same names succeeds.
    const existing = useProjects.getState().addCompany('Contoso');
    const second = createDestination('Contoso', '在庫');
    expect(second.ok && second.created.companyId).toBeUndefined();
    if (second.ok) removeDestination(second.created);
    expect(useProjects.getState().companies.map((c) => c.name)).toEqual(['Contoso']);
    expect(useProjects.getState().projects).toEqual([]);
    expect(createDestination('Contoso', '在庫').ok).toBe(true);
    // A project that cannot be created leaves no new company behind.
    expect(createDestination('Northwind', ' ')).toEqual({ ok: false, reason: 'emptyName' });
    expect(useProjects.getState().companies.map((c) => c.name)).toEqual(['Contoso']);
    expect(existing.ok).toBe(true);
  });

  it('reads values written in another notation and says so', () => {
    const p = pack();
    first(p, 'deal').closeDate = '2025/04/01';
    first(p, 'deal').valueJpy = '¥1,200,000';
    first(p, 'kpi').baseline = '12.5%';
    const kpi = first(p, 'kpi');
    delete kpi.ownerId;
    kpi.ownerRole = '営業部長';
    p.extensions = {
      brand: { primary: '#1267B4', logo: { src: 'brand/logo.png', alt: 'ロゴ' } },
      okr: { kpis: [{ id: 'okr-1', name: '稼働率', target: 95 }], orgUnits: [{ id: 'org-1', level: 'business', name: { ja: '営業本部', en: 'Sales' }, basis: 'stated' }] },
      coreObject: { candidates: [{ name: first(p, 'product').name, scores: { volume: 120 } }], criteria: [{ id: 'volume', label: { ja: '量', en: 'Volume' } }] },
      architecture: { toBe: [{ layer: 'data', name: { ja: 'データ基盤', en: 'Data platform' } }] },
      engagements: { items: [{ id: 'eng-1', name: 'WS', period: '2025', count: 3, sourceIds: ['src-interview'] }] },
      workflow: {
        laborCostPerHourJpy: { value: 5000, evidence: { status: 'estimate', method: '賃金統計', sourceIds: [] } },
        stages: [{ id: 's1', name: '受付', handoffTo: '物流部', asIs: { touchMinutes: 10, evidence: { status: 'estimate', method: '聞き取り', sourceIds: [] } } }],
      },
    };
    const a = analyze(p);
    expect(errors(a)).toEqual([]);
    expect(a.canImport).toBe(true);
    const out = a.pack as Raw;
    expect([first(out, 'deal').closeDate, first(out, 'deal').valueJpy, first(out, 'kpi').baseline]).toEqual(['2025-04-01', 1200000, 12.5]);
    expect(first(out, 'kpi').ownerRole).toEqual({ ja: '営業部長', en: '営業部長' });
    expect(out.extensions.okr.kpis[0].target).toBe('95');
    expect(out.extensions.coreObject.candidates[0].name).toBe(`${first(p, 'product').name.ja} / ${first(p, 'product').name.en}`);
    expect(out.extensions.workflow.laborCostPerHourJpy).toBe(5000);
    expect(out.extensions.workflow.laborCostEvidence).toMatchObject({ method: '賃金統計' });
    expect(out.extensions.workflow.stages[0].asIs.evidence).toEqual({ touchMinutes: { status: 'estimate', method: '聞き取り', sourceIds: [] } });
    expect(out.extensions.workflow.stages[0].handoffTo).toEqual(['物流部']);
    expect(a.notes.find((n) => n.code === 'shapeRepaired')?.detail).toContain('entities');
  });

  it('rewrites ids in another notation together with every reference to them', () => {
    const p = pack();
    const kpi = first(p, 'kpi');
    const old = kpi.id as string;
    kpi.id = 'KPI_Lead Time';
    for (const e of p.entities) if (Array.isArray(e.kpiIds)) e.kpiIds = e.kpiIds.map((x: string) => (x === old ? kpi.id : x));
    p.extensions = { delayCost: undefined, workflow: { stages: [{ id: 's1', name: 'A' }, { id: 's2', name: 'B' }], kpiSpans: [{ kpiId: kpi.id, from: 's1', to: 's2' }] } };
    const a = analyze(p);
    expect(a.canImport).toBe(true);
    const out = a.pack as Raw;
    expect(out.entities.some((e: Raw) => e.id === 'KPI_Lead Time')).toBe(false);
    expect(first(out, 'kpi').id).toBe(old);
    expect(out.entities.filter((e: Raw) => e.kpiIds?.includes(old)).length).toBeGreaterThan(0);
    expect(out.extensions.workflow.kpiSpans[0].kpiId).toBe(old);
    expect(a.notes.find((n) => n.code === 'idNormalized')?.detail).toBe(`KPI_Lead Time→${old}`);
  });

  it('leaves out a date without a day or an empty optional value, and shows the original; a required one stays an error', () => {
    const p = pack();
    const source = first(p, 'source');
    source.publishedDate = '2024年';
    Object.assign(source, { origin: 'm365', accessedDate: '2026-11-01', locator: 'SharePoint/報告書', url: '' });
    const a = analyze(p);
    expect(a.canImport).toBe(true);
    expect(first(a.pack as Raw, 'source')).not.toHaveProperty('publishedDate');
    expect(a.notes.find((n) => n.code === 'valueDropped')?.detail).toContain('publishedDate="2024年"');
    const q = pack();
    first(q, 'deal').closeDate = '2025-04';
    expect(errors(analyze(q)).some((e) => e.code === 'ENTITY_SCHEMA' && e.cause.includes('closeDate'))).toBe(true);
  });

  it('adds the darker brand foreground the app applies instead of refusing a light brand colour', () => {
    const a = analyze({ ...pack(), extensions: { brand: { primary: '#00A0E9' } } });
    expect(a.canImport).toBe(true);
    const brand = BrandProfile.parse((a.pack as Raw).extensions.brand);
    expect(brand.primary).toBe('#00A0E9');
    expect(brand.foreground).toMatch(/^#[0-9A-F]{6}$/i);
    expect(a.notes.map((n) => n.code)).toContain('brandForegroundAdded');
  });

  it('leaves out a null entity and a collection section the app has no place for', () => {
    const p = pack();
    p.entities.splice(3, 0, null);
    const a = analyze(p);
    expect(a.canImport).toBe(true);
    expect(a.notes.find((n) => n.code === 'nullDropped')?.detail).toBe('entities[3]');
    const c = analyze({ ...pack(), extensions: { collection: { asOf: '2026-11-10', webSearch: 'blocked', webSearchReason: 'policy', sections: [
      ...COLLECTION_SECTIONS.map((key) => ({ key, status: 'partial', sourceIds: [], missingFields: [], reason: 'r', nextAction: 'n' })),
      { key: 'okr', status: 'partial', sourceIds: [], missingFields: [], reason: 'r', nextAction: 'n' },
    ] } } });
    expect(c.canImport).toBe(true);
    expect(c.notes.find((n) => n.code === 'valueDropped')?.detail).toContain('"okr"');
  });

  it('one broken source is one problem: the references to it depend on it and stay out of the fix prompt', () => {
    const p = pack();
    first(p, 'source').url = 'not a url';
    const a = analyze(p);
    const errs = errors(a);
    const roots = errs.filter((e) => !e.dependsOn);
    expect(roots).toHaveLength(1);
    expect(roots[0]!.code).toBe('ENTITY_SCHEMA');
    expect(errs.length).toBeGreaterThan(10);
    expect(errs.filter((e) => e.dependsOn).every((e) => e.dependsOn === roots[0]!.path)).toBe(true);
    expect(buildFixPrompt(a.verify!.problems, 'en')).toContain('Problems (1)');
  });

  it('PARTs: key order and "PART k/N" labels do not conflict; a manifest beside pack.json is not a part', () => {
    const answers = copilotAnswers();
    const reordered = answers[0]!.replace(/"part": "1\/(\d+)"/, '"part": "PART 1/$1"');
    const { name, industry } = sourcedSample.company;
    // PART 2 repeats the company with its keys in another order (a model retyping it).
    const part2 = answers[1]!.replace(/("part": "2\/\d+",)/, `$1 "company": ${JSON.stringify({ industry, name })},`);
    expect(part2).toContain('"company"');
    const a = analyzeImport([{ name: 'a', text: [reordered, part2, ...answers.slice(2)].join('\n') }]);
    expect(a.notes.filter((n) => n.code === 'conflict' || n.code === 'partMissing')).toEqual([]);
    expect(a.canImport).toBe(true);
    const withManifest = analyzeImport([{ name: 'pack.json', text: JSON.stringify(sourcedSample) }, { name: 'manifest.json', text: JSON.stringify({ packId: 'other', files: ['pack.json'] }) }]);
    expect(withManifest.files.map((f) => f.status)).toEqual(['used', 'unrecognized']);
    expect(withManifest.canImport).toBe(true);
  });

  it('checks the pack as it will be stored: merged into the company\'s shared data', () => {
    const existing = splitPack(pack()).company;
    const incoming = pack();
    incoming.regions = [...incoming.regions, { id: 'region-hokkaido', name: { ja: '北海道', en: 'Hokkaido' } }];
    incoming.optimization.regionDemandT = [...incoming.optimization.regionDemandT, 10];
    for (const k of ['transportCostPerT', 'leadTimeDays', 'co2TransportPerT', 'currentAllocation']) incoming.optimization[k] = incoming.optimization[k].map((r: number[]) => [...r, 1]);
    expect(verifyPack(incoming).ok).toBe(true);
    expect(composedImportProblems(existing, incoming, 'keep').map((p) => p.code)).toContain('OPTIMIZATION');
    expect(composedImportProblems(existing, incoming, 'incoming')).toEqual([]);
    expect(composedImportProblems(null, incoming, 'keep')).toEqual([]);
    expect(composedImportProblems(existing, pack(), 'keep')).toEqual([]);
  });
});

describe('normalizePack fixes the shape, never the facts', () => {
  it('fills languages, parses numbers, adds world/type, defaults classification to internal and author to ai', () => {
    const raw = {
      packId: 'p-1',
      company: { name: 'Contoso', industry: { ja: '製造' } },
      isSample: false,
      regions: [{ id: 'region-east', name: '東日本' }],
      flows: [],
      entities: [
        { id: 'src-plan', kind: 'source', name: '中期経営計画', description: { en: 'Mid-term plan' }, sourceIds: [], publisher: 'Contoso', publishedDate: '2026-04-01' },
        { id: 'site-a', kind: 'site', name: 'A 工場', description: '主力工場', sourceIds: ['src-plan'], role: 'plant', lat: '35.1', lon: '136.9', capacityTPerMonth: '1,200' },
        { id: 'cust-x', kind: 'customer', name: 'X 社', description: '顧客', sourceIds: [], industry: '自動車', regionId: 'region-east' },
      ],
    };
    const { pack, notes } = normalizePack(raw);
    const [src, site, cust] = pack.entities as Record<string, unknown>[];
    expect(pack.company).toEqual({ name: { ja: 'Contoso', en: 'Contoso' }, industry: { ja: '製造', en: '製造' } });
    expect(src!.description).toEqual({ ja: 'Mid-term plan', en: 'Mid-term plan' });
    expect([src!.world, src!.type, site!.world, site!.type, cust!.type]).toEqual(['digital', 'data', 'real', 'site', 'organization']);
    expect([site!.lat, site!.lon, site!.capacityTPerMonth]).toEqual([35.1, 136.9, 1200]);
    expect([site!.classification, site!.author]).toEqual(['internal', 'ai']);
    expect(cust!.illustration).toMatchObject({ motif: 'generic' });
    expect(Object.fromEntries(notes.map((n) => [n.code, n.count]))).toMatchObject({ numberParsed: 3, worldTypeFilled: 3, classificationDefaulted: 3, authorDefaulted: 3, illustrationFilled: 1 });
    expect(raw.entities[1]!.lat).toBe('35.1');
    expect(verifyPack(pack).ok).toBe(true);
  });

  it('a number without a source stays an error (A-76 (1)); the fix prompt carries cause and action', () => {
    const kpi = { ...samplePack.entities.find((e) => e.kind === 'kpi')!, sourceIds: undefined };
    const owner = samplePack.entities.find((e) => e.id === kpi.ownerId)!;
    const site = samplePack.entities.find((e) => e.kind === 'site' && e.id === (owner as { siteId: string }).siteId)!;
    const a = analyzeImport([{ name: 'a', text: fence({ company: samplePack.company, entities: [kpi, owner, site, ...samplePack.entities.filter((e) => e.kind === 'source')] }) }]);
    expect(a.canImport).toBe(false);
    const missing = a.verify!.problems.find((p) => p.code === 'MISSING_SOURCE');
    expect(missing?.entityId).toBe(kpi.id);
    const ja = buildFixPrompt(a.verify!.problems, 'ja');
    expect(ja).toContain('問題のある項目だけを直し');
    expect(ja).toContain(`[MISSING_SOURCE] ${missing!.path} (${kpi.id})`);
    expect(ja).toContain(`action: ${missing!.action}`);
    expect(buildFixPrompt(a.verify!.problems, 'en')).toContain('Change only the items with a problem');
  });

  it('the fix prompt is capped and skips problems that resolve once another item is fixed', () => {
    const problems = Array.from({ length: FIX_PROMPT_MAX_PROBLEMS + 5 }, (_, i) => ({ severity: 'error' as const, code: 'DANGLING_REF' as const, path: `entities[${i}].x`, cause: 'c', action: 'a' }));
    problems.push({ severity: 'error', code: 'DANGLING_REF', path: 'dep', cause: 'c', action: 'a', dependsOn: 'entities[0]' } as never);
    const text = buildFixPrompt(problems, 'en');
    expect(text).toContain(`Problems (${FIX_PROMPT_MAX_PROBLEMS + 5}; the first ${FIX_PROMPT_MAX_PROBLEMS})`);
    expect(text).not.toContain('] dep');
  });
});

describe('real people need no invented personal attributes (privacy)', () => {
  it('a person without ageBand, gender and portrait is valid', () => {
    const person = samplePack.entities.find((e) => e.kind === 'person')!;
    const { ageBand: _a, gender: _g, portrait: _p, ...rest } = person as Record<string, unknown>;
    expect(Entity.safeParse(rest).success).toBe(true);
  });
});

describe('packStore: per-project storage, all or nothing (FR-302)', () => {
  const meta = (projectId: string): ImportedPackMeta => ({
    projectId, packId: 'p', company: samplePack.company, isSample: false, entities: 1, importedAt: '2026-11-09T00:00:00Z', files: ['a.json'],
  });
  beforeEach(() => {
    localStorage.clear();
    setMemoryPackStore();
  });

  it('saves, loads and deletes one pack per project', async () => {
    await saveImportedPack(meta('pj-1'), { packId: 'one' });
    await saveImportedPack(meta('pj-2'), { packId: 'two' });
    expect(importedPackMeta('pj-1')?.files).toEqual(['a.json']);
    expect(await loadImportedPack('pj-2')).toEqual({ packId: 'two' });
    await deleteImportedPack('pj-1');
    expect(importedPackMeta('pj-1')).toBeNull();
    expect(await loadImportedPack('pj-1')).toBeNull();
    expect(await loadImportedPack('pj-2')).toEqual({ packId: 'two' });
  });

  it('restores the previous pack when the index cannot be written', async () => {
    await saveImportedPack(meta('pj-1'), { packId: 'old' });
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === PACK_INDEX_KEY) throw new Error('QuotaExceededError');
      return original.call(this, key, value);
    };
    try {
      await expect(saveImportedPack(meta('pj-1'), { packId: 'new' })).rejects.toThrow('QuotaExceededError');
    } finally {
      Storage.prototype.setItem = original;
    }
    expect(await loadImportedPack('pj-1')).toEqual({ packId: 'old' });
  });
});

describe('Project pack: company data shared by the projects of one company (FR-342)', () => {
  type Raw = Record<string, unknown> & { entities: (Record<string, unknown> & { id: string; kind: string })[] };
  const sample = JSON.parse(JSON.stringify(samplePack)) as Raw;
  const byId = (pack: unknown) => [...(pack as Raw).entities].sort((a, b) => a.id.localeCompare(b.id));
  const meta = (projectId: string): ImportedPackMeta => ({
    projectId, packId: 'p', company: samplePack.company, isSample: false, entities: 1, importedAt: '2026-11-09T00:00:00Z', files: ['a.json'],
  });
  const customer = sample.entities.find((e) => e.kind === 'customer' && sample.entities.some((d) => d.kind === 'deal' && d.customerId === e.id))!;
  const twoProjects = () => {
    const s = useProjects.getState();
    const c = s.addCompany('Contoso');
    if (!c.ok) throw new Error();
    const a = s.addProject(c.id, 'A');
    const b = s.addProject(c.id, 'B');
    if (!a.ok || !b.ok) throw new Error();
    return { companyId: c.id, a: a.id, b: b.id };
  };
  beforeEach(() => {
    localStorage.clear();
    setMemoryPackStore();
    useProjects.setState({ companies: [], projects: [], relations: [] });
  });

  it('splits the master data from the project data and composes them back without loss', () => {
    const { company, project } = splitPack(sample);
    const kinds = (es: { kind?: unknown }[]) => [...new Set(es.map((e) => String(e.kind)))].sort();
    expect(kinds(company.entities).every((k) => ['site', 'person', 'customer', 'product', 'supplier', 'source'].includes(k))).toBe(true);
    expect(kinds(project.entities as Raw['entities'])).toContain('deal');
    expect(kinds(project.entities as Raw['entities'])).not.toContain('customer');
    // Sources the company data cites travel with it, so the shared layer is self-contained.
    const sharedIds = new Set(company.entities.map((e) => e.id));
    for (const e of company.entities) for (const s of (e.sourceIds as string[] | undefined) ?? []) expect(sharedIds.has(s)).toBe(true);
    const back = composePack(company, project);
    expect(byId(back)).toEqual(byId(sample));
    expect({ ...back, entities: [] }).toEqual({ ...sample, entities: [] });
  });

  it('stores the company data once and shows it in every project of the company', async () => {
    const { companyId, a, b } = twoProjects();
    await saveImportedPack(meta(a), sample);
    const extra = { ...customer, id: 'customer-only-in-b', name: { ja: 'B社', en: 'B Corp' } };
    await saveImportedPack(meta(b), { ...sample, entities: [...sample.entities, extra] }, { company: 'keep' });
    const shared = await loadCompanyLayer(companyId);
    expect(shared?.entities.filter((e) => e.id === customer.id)).toHaveLength(1);
    expect(shared?.entities.some((e) => e.id === extra.id)).toBe(true);
    expect(((await loadProjectLayer(a)) as Raw).entities.some((e) => e.kind === 'customer')).toBe(false);
    expect(((await loadImportedPack(a)) as Raw).entities.some((e) => e.id === extra.id)).toBe(true);
  });

  it('does not attach another project’s Work IQ citations to a shared source with the same id', async () => {
    const { a, b } = twoProjects();
    const text = (value: string) => ({ ja: value, en: value });
    const citation = (title: string) => ({ title, url: `https://example.com/${title}` });
    const source = (id: string, citations?: { title: string; url: string }[]) => ({
      id, kind: 'source', name: text(id), description: text('Work IQ'), world: 'digital', type: 'data',
      classification: 'internal', author: 'ai', sourceIds: [], publisher: text('Work IQ'), origin: 'm365',
      ...(citations ? { citations } : {}),
    });
    const legacy = source('source-workiq-legacy');
    const owned = source('source-workiq-owned');
    const shared = source('source-workiq-shared', [citation('A')]);
    const site = {
      id: 'site-evidence', kind: 'site', name: text('Site'), description: text('Site'), world: 'real', type: 'site',
      classification: 'internal', author: 'ai', sourceIds: [legacy.id, shared.id], role: 'office',
    };
    const cause = {
      id: 'cause-evidence', kind: 'cause', name: text('Cause'), description: text('Cause'), world: 'real', type: 'event',
      classification: 'internal', author: 'ai', sourceIds: [owned.id],
    };
    const packFor = (project: string) => ({
      ...samplePack,
      entities: [legacy, { ...shared, citations: [citation(project)] }, owned, site, cause],
      flows: [],
      extensions: { generation: { retrieved: [
        { kind: 'workiq', sourceId: legacy.id, citations: [citation(`legacy-${project}`)] },
        { kind: 'workiq', sourceId: shared.id, citations: [citation(project)] },
        { kind: 'workiq', sourceId: owned.id, citations: [citation(`owned-${project}`)] },
      ] } },
    });
    await saveImportedPack(meta(a), packFor('A'));
    await saveImportedPack(meta(b), packFor('B'), { company: 'keep' });
    const load = async (id: string) => {
      const { pack, provenance } = await loadImportedPackWithProvenance(id);
      return loadPack(pack, provenance);
    };
    const first = await load(a);
    const second = await load(b);
    expect(workIqCitations([legacy.id], first)).toEqual({ citations: [], invalid: 0, unverified: 1 });
    expect(workIqCitations([legacy.id], second)).toEqual({ citations: [], invalid: 0, unverified: 1 });
    expect(workIqCitations([shared.id], first)).toEqual({ citations: [citation('A')], invalid: 0, unverified: 0 });
    expect(workIqCitations([shared.id], second)).toEqual({ citations: [], invalid: 0, unverified: 1 });
    expect(workIqCitations([owned.id], second)).toEqual({ citations: [citation('owned-B')], invalid: 0, unverified: 0 });

    activatePack(second.pack, { kind: 'imported', projectId: b }, second.provenance);
    await commitPackChange({ op: 'upsert', entity: { ...second.byId.get(cause.id)!, description: text('Edited') } });
    expect(workIqCitations([shared.id, legacy.id], loaded)).toEqual({ citations: [], invalid: 0, unverified: 2 });
    activatePack(samplePack, { kind: 'sample' });
  });

  it('refuses to delete shared data another project still cites, and allows it when none does', async () => {
    const { companyId, a, b } = twoProjects();
    await saveImportedPack(meta(a), sample);
    await saveImportedPack(meta(b), { ...sample, entities: [...sample.entities, { ...customer, id: 'customer-spare' }] }, { company: 'keep' });
    const composed = (await loadImportedPack(a)) as Raw;
    const without = (id: string) => ({ ...composed, entities: composed.entities.filter((e) => e.id !== id) });
    const error = await saveImportedPack(meta(a), without(customer.id)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SharedDataInUseError);
    expect((error as SharedDataInUseError).uses).toEqual([{ projectId: b, ids: [customer.id] }]);
    expect((await loadCompanyLayer(companyId))?.entities.some((e) => e.id === customer.id)).toBe(true);
    await saveImportedPack(meta(a), without('customer-spare'));
    expect((await loadCompanyLayer(companyId))?.entities.some((e) => e.id === 'customer-spare')).toBe(false);
  });

  it('merges incoming company data as a union; the user decides same-id conflicts', () => {
    const existing = splitPack(sample).company;
    const renamed = { ...customer, name: { ja: '改名', en: 'Renamed' } };
    const twin = { ...customer, id: 'customer-twin' };
    const incoming = { ...existing, entities: [renamed, twin] };
    expect(diffCompanyLayers(existing, incoming)).toMatchObject({
      differing: [{ id: customer.id, kind: 'customer' }], possibleDuplicates: [{ id: 'customer-twin', existingId: customer.id }],
    });
    const keep = mergeCompanyLayers(existing, incoming, 'keep');
    const take = mergeCompanyLayers(existing, incoming, 'incoming');
    expect(keep.entities.find((e) => e.id === customer.id)?.name).toEqual(customer.name);
    expect(take.entities.find((e) => e.id === customer.id)?.name).toEqual(renamed.name);
    for (const merged of [keep, take]) {
      expect(merged.entities).toHaveLength(existing.entities.length + 1);
    }
  });

  it('exports a Project pack (company over project) and imports it back to the same pack', async () => {
    const { companyId, a, b } = twoProjects();
    await saveImportedPack(meta(a), sample);
    await saveImportedPack(meta(b), sample, { company: 'keep' });
    localStorage.setItem(scopedKey(a, 'proj.discussion'), JSON.stringify({ themes: [], records: [] }));
    const before = await loadImportedPack(a);
    const file = JSON.parse(JSON.stringify(await exportProjectPack(a)));
    expect(file).toMatchObject({ format: 'bas-project-pack', company: { id: companyId, shared: { format: 'bas-company-layer' } }, project: { id: a, companyId } });
    expect(file.project.pack.layer.entities.some((e: { kind: string }) => e.kind === 'customer')).toBe(false);

    // Into a fresh PC: the company is created from the file with its shared data.
    localStorage.clear();
    setMemoryPackStore();
    useProjects.setState({ companies: [], projects: [], relations: [] });
    const preview = await previewProjectPack(JSON.stringify(file));
    expect(preview).toMatchObject({ ok: true, preview: { companyMatch: 'new', sharedDiff: null, legacy: false } });
    expect(await importProject(JSON.stringify(file))).toMatchObject({ ok: true, projectId: a });
    expect(await loadImportedPack(a)).toEqual(before);
    expect(JSON.parse(localStorage.getItem(scopedKey(a, 'proj.discussion'))!)).toEqual({ themes: [], records: [] });

    // Next to the company's other project: matched by id, nothing to resolve, shared data stays single.
    useProjects.getState().deleteProject(a);
    await deleteImportedPack(a);
    const again = await previewProjectPack(JSON.stringify(file));
    expect(again).toMatchObject({ ok: true, preview: { companyMatch: 'id', sharedDiff: { differing: [], added: [] } } });
  });

  it('still imports a project file of the older format (bas-project v1, no pack)', async () => {
    const v1 = {
      format: 'bas-project', version: 1,
      company: { id: 'co-old', name: 'Old Co', createdAt: '2026-01-01T00:00:00Z' },
      project: { id: 'pj-old', companyId: 'co-old', name: 'Legacy', createdAt: '2026-01-01T00:00:00Z', step: 'understand' },
      data: { 'proj.discussion': { themes: [], records: [] } },
    };
    const preview = await previewProjectPack(JSON.stringify(v1));
    expect(preview).toMatchObject({ ok: true, preview: { legacy: true } });
    expect(await importProject(JSON.stringify(v1))).toEqual({ ok: true, name: 'Old Co-Legacy', projectId: 'pj-old' });
    expect(importedPackMeta('pj-old')).toBeNull();
  });

  it('rejects a Project pack whose pack data is broken, writing nothing', async () => {
    const { a } = twoProjects();
    await saveImportedPack(meta(a), sample);
    const file = JSON.parse(JSON.stringify(await exportProjectPack(a)));
    useProjects.setState({ companies: [], projects: [], relations: [] });
    file.project.pack.layer.entities = 'broken';
    expect(await importProject(JSON.stringify(file))).toEqual({ ok: false, error: 'invalid' });
    expect(useProjects.getState().projects).toEqual([]);
  });
});

describe('the Microsoft 365 Copilot prompt stays in step with the schema', () => {
  const doc = readFileSync(resolve(process.cwd(), 'docs/copilot-customer-pack-prompt.md'), 'utf8');
  const sections = { ja: promptSection(doc, 'ja'), en: promptSection(doc, 'en') };
  /** Decorative fields BAS fills itself; the prompt tells Copilot not to write them. */
  const notAsked = new Set(['illustration']);

  it.each(['ja', 'en'] as const)('%s prompt names every kind, every field and the world/type of each kind', (lang) => {
    const text = sections[lang];
    expect(text.length).toBeGreaterThan(1000);
    // Keep each copyable stage within our 8,000-character prompt budget.
    expect(text.length).toBeLessThan(8000);
    const worldType = new Map(samplePack.entities.map((e) => [e.kind, `${e.world}/${e.type}`] as const));
    for (const option of Entity.options) {
      const kind = String(option.shape.kind.value);
      const line = text.split('\n').find((l) => l.startsWith(`- ${kind} (`) || l.startsWith(`- ${kind}（`));
      expect(line, `${lang}: line for ${kind}`).toBeDefined();
      expect(line, `${lang}: world/type of ${kind}`).toContain(worldType.get(option.shape.kind.value as never)!);
      for (const field of Object.keys(option.shape)) {
        if (notAsked.has(field)) continue;
        expect(text, `${lang}: field ${kind}.${field}`).toContain(field);
      }
    }
    for (const field of ['packId', 'company', 'isSample', 'regions', 'flows', 'optimization', 'regionDemandT', 'currentAllocation']) expect(text).toContain(field);
    for (const key of COLLECTION_SECTIONS) expect(text).toContain(key);
    for (const schema of [ArchitectureExtension, CoreObjectExtension, GlossaryEntrySchema, BrandProfile, CatalogItem, CollectionReport]) {
      for (const key of Object.keys(schema.shape)) {
        if (key !== 'logo') expect(text, `${lang}: extension field ${key}`).toContain(key);
      }
    }
    // Two stages keep internal terms out of Bing queries before anything is sent (FR-308):
    // the web research prompt takes only public inputs; the pack prompt never searches the web.
    const research = promptSection(doc, lang, 'research');
    expect(research.length).toBeGreaterThan(500);
    expect(research.length).toBeLessThan(8000);
    expect(research.match(/\{\{[^}]*\}\}/g), `${lang}: research inputs are public only`).toHaveLength(3);
    expect(research).not.toMatch(/Project|\/ (で|to) /);
    for (const word of ['blocked', 'URL', 'Bing', 'W1']) expect(research, `${lang} research: ${word}`).toContain(word);
    for (const word of ['zip', 'pack.json', 'README.md', 'blocked', 'Bing', 'W1', 'json.loads', 'PART', 'notRequested']) expect(text, `${lang}: ${word}`).toContain(word);
    expect(text).toContain('notApplicable');
    expect(text).toContain('missingFields');
  });

  it.each(['ja', 'en'] as const)('%s prompts ask for every property of docs/pack.schema.json except the declared decorative exclusions', (lang) => {
    // FR-401: prompt 3 (the business analysis supplement, sent next in the same chat) asks for extensions.businessAnalysis.
    const supplement = promptSection(doc, lang, 'supplement');
    expect(supplement.length).toBeGreaterThan(1000);
    expect(supplement.length).toBeLessThan(8000);
    const text = `${sections[lang]}\n${supplement}`;
    const schema: unknown = JSON.parse(readFileSync(resolve(process.cwd(), 'docs/pack.schema.json'), 'utf8'));
    const names = new Set<string>();
    const walk = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      const props = (node as { properties?: unknown }).properties;
      if (props && typeof props === 'object') for (const key of Object.keys(props)) names.add(key);
      for (const value of Object.values(node)) walk(value);
    };
    walk(schema);
    // Generated by BAS for display (FR-241); asking Copilot would invent a real person's appearance.
    const excluded = new Set(['ja', 'en', 'skin', 'hair', 'hairColor', 'glasses', 'beard', 'outfitHue', 'motif', 'hue']);
    const missing = [...names].filter((n) => !excluded.has(n) && !text.includes(n));
    expect(names.size).toBeGreaterThan(50);
    expect(missing, `${lang}: schema properties the prompt never asks for`).toEqual([]);
    for (const parent of ['portrait', 'illustration']) expect(text, `${lang}: exclusion of ${parent} is stated`).toContain(parent);
  });
});
