import { describe, expect, it } from 'vitest';
import { samplePack } from '../src/data/sample.ts';
import { loadPack } from '../src/data/pack.ts';
import { sanitizeBusinessAnalysis } from '../src/data/extensionSchemas.ts';
import { verifyPack } from '../src/data/verify.ts';
import { demoAnalyses } from '../src/modules/project/analysis.ts';
import { demoDiscussion } from '../src/modules/project/discussion.ts';
import { demoKpis } from '../src/modules/project/kpiOkr.ts';
import { demoUseCases } from '../src/modules/usecases/seed.ts';
import { emptyDeliverables, setField, setFraming, type CheckContext } from '../src/modules/project/deliverables.ts';
import { demoWorkflow } from '../src/modules/process/demo.ts';
import { buildAnalysisPackage, type PackageInput } from '../src/modules/project/analysisPackage.ts';
import { packageEntries, packageHtml } from '../src/modules/project/analysisPackageHtml.ts';
import { completionPrompt, packageMarkdown } from '../src/modules/project/analysisPackageRender.ts';
import { AI_DOCS, CORE_DOCS, docsForStep } from '../src/modules/project/analysisPackageModel.ts';
import { systemBundle } from '../src/modules/project/copilotInstruction.ts';
import { buildProcess } from '../src/modules/process/model.ts';
import { demoBusinessAnalysis, demoEventLog } from '../src/modules/bizanalysis/demo.ts';
import { activitiesOf, autoMapping, guessColumns, mineEventLog, parseCsv, stageNamesOf } from '../src/modules/bizanalysis/mining.ts';

type Pack = typeof samplePack;
const clone = (): Pack => JSON.parse(JSON.stringify(samplePack)) as Pack;
const AT = '2026-12-08T05:00:00.000Z';

function input(over: Partial<PackageInput> = {}, mutate?: (p: Pack) => void, ctxOver: Partial<CheckContext> = {}): PackageInput {
  const raw = clone();
  mutate?.(raw);
  const pack = loadPack(raw);
  const ctx: CheckContext = { pack, discussion: demoDiscussion(), kpi: demoKpis(pack.pack), analysis: demoAnalyses(pack.pack), useCases: demoUseCases(), deliverables: emptyDeliverables(), today: '2026-11-09', ...ctxOver };
  return { ctx, workflow: demoWorkflow, audience: 'internal', lang: 'ja', company: 'Contoso', project: 'Demo', generatedAt: AT, ...over };
}

/** A risk, a decision and the attributes of one step, as the supplement prompt would add them. */
const withBusinessAnalysis = (p: Pack) => {
  const issue = p.entities.find((e) => e.kind === 'issue')!;
  const source = p.entities.find((e) => e.kind === 'source')!;
  (p as { extensions?: Record<string, unknown> }).extensions = {
    ...(p.extensions ?? {}),
    businessAnalysis: {
      processes: [{ stageId: demoWorkflow.stages[1]!.id, pcfId: '3.5.2', ownerRole: { ja: '生産管理部長', en: 'Head of production control' }, issueIds: [issue.id], confirmation: { by: '生産管理部長', at: '2026-11-01', confidence: 'high' }, sourceIds: [source.id] }],
      risks: [{ id: 'risk-secret', title: { ja: '秘密のリスク名', en: 'Secret risk name' }, category: 'operational', likelihood: 3, impact: 4, controls: [{ name: { ja: '二重確認', en: 'Four-eyes check' }, type: 'preventive' }], issueIds: [issue.id], sourceIds: [source.id] }],
      decisions: [{ id: 'dec-1', question: { ja: '計画の一元化に投資するか?', en: 'Invest in central planning?' }, deciderRole: { ja: '取締役会', en: 'Board' }, status: 'open', sourceIds: [source.id] }],
    },
  };
};

describe('FR-401 business analysis decision package', () => {
  it('builds the standard minimum set, adds the three AI documents only when an initiative uses AI, and is deterministic', () => {
    const withAi = buildAnalysisPackage(input());
    expect(withAi.aiIncluded).toBe(true);
    expect(withAi.docs.map((d) => d.id)).toEqual([...CORE_DOCS, ...AI_DOCS]);
    expect(withAi.docs.map((d) => d.no)).toEqual(withAi.docs.map((_, i) => i + 1));
    expect(packageMarkdown(buildAnalysisPackage(input()))).toBe(packageMarkdown(withAi));

    const noAi = buildAnalysisPackage(input({}, (p) => { for (const e of p.entities) if (e.kind === 'solution') e.msProducts = []; }));
    expect(noAi.aiIncluded).toBe(false);
    expect(noAi.docs.map((d) => d.id)).toEqual([...CORE_DOCS]);
  });

  it('gives every object one trace id in data order and uses the same id in every document', () => {
    const pkg = buildAnalysisPackage(input());
    const issues = samplePack.entities.filter((e) => e.kind === 'issue');
    const iss = pkg.trace.entries.filter((e) => e.kind === 'ISS');
    expect(iss.map((e) => e.ref)).toEqual(issues.map((i) => i.id));
    expect(iss[0]!.traceId).toBe('ISS-001');
    expect(new Set(pkg.trace.entries.map((e) => e.traceId)).size).toBe(pkg.trace.entries.length);
    const md = packageMarkdown(pkg);
    const used = new Set(md.match(/\b(?:OBJ|OKR|KPI|CAP|PRC|ISS|CAU|SOL|AI|INI|RSK|DEC)-\d{2,3}\b/g));
    for (const id of used) expect(pkg.trace.entries.some((e) => e.traceId === id), id).toBe(true);
  });

  it('never invents what the data does not say: an empty project yields open items that name the raw material and where to enter it', () => {
    const pkg = buildAnalysisPackage(input({ workflow: null }, undefined, { kpi: { kpis: [], okrs: [] }, useCases: [] }));
    expect(pkg.gaps.length).toBeGreaterThan(20);
    for (const g of pkg.gaps) {
      expect(g.raw.length).toBeGreaterThan(0);
      expect(g.where.length).toBeGreaterThan(0);
      expect(g.href.startsWith('/')).toBe(true);
    }
    const inventory = pkg.docs.find((d) => d.id === 'processInventory')!;
    expect(inventory.gaps[0]!.raw).toContain('イベントログ');
    expect(pkg.quality.find((q) => q.id === 'baseline')!.ok).toBe(false);
    expect(packageMarkdown(pkg)).toContain('【要記入】');
  });

  it('closes an open item when the data is entered, and labels what a person wrote as a fact', () => {
    const before = buildAnalysisPackage(input());
    expect(before.gaps.some((g) => g.docId === 'scopeMethod' && g.what.includes('対象範囲（含める）'))).toBe(true);
    const deliverables = setField(emptyDeliverables(), 'asis', 'scopeIn', { text: '受注から出荷までの国内 3 工場', author: 'human', updatedAt: AT });
    const issue = samplePack.entities.find((e) => e.kind === 'issue')!;
    const framed = setFraming(deliverables, issue.id, { question: '計画を一元化すべきか?', owner: 'サプライチェーン部長', hypothesis: '一元化でリードタイムが短くなる', falsifier: '試行の 3 か月でリードタイムが 10% 以上縮まない', frame: 'threat', control: 'full', reason: '計画が拠点ごと', origin: 'human', at: AT, by: 'tester' });
    const after = buildAnalysisPackage(input({}, undefined, { deliverables: framed }));
    expect(after.gaps.some((g) => g.docId === 'scopeMethod' && g.what.includes('対象範囲（含める）'))).toBe(false);
    const md = packageMarkdown(after);
    expect(md).toContain('【事実】対象範囲（含める）: 受注から出荷までの国内 3 工場');
    expect(md).toContain('計画を一元化すべきか?');
    expect(md).toContain('DEC-01');
  });

  it('uses the business analysis extension internally and leaves it, and internal entities, out for an external audience', () => {
    const internal = buildAnalysisPackage(input({}, withBusinessAnalysis));
    const md = packageMarkdown(internal);
    expect(md).toContain('秘密のリスク名');
    expect(md).toContain('3.5.2');
    expect(md).toContain('計画の一元化に投資するか?');
    expect(internal.trace.entries.some((e) => e.kind === 'RSK')).toBe(true);

    const external = buildAnalysisPackage(input({ audience: 'external' }, withBusinessAnalysis));
    const ext = packageMarkdown(external) + packageHtml(external);
    expect(ext).not.toContain('秘密のリスク名');
    expect(ext).not.toContain('3.5.2');
    const hidden = samplePack.entities.filter((e) => e.classification === 'internal' && e.kind !== 'source');
    expect(hidden.length).toBeGreaterThan(0);
    for (const e of hidden) expect(ext, e.id).not.toContain(e.name.ja);
  });

  it('flags a mismatch between the step times and a KPI instead of hiding it', () => {
    const pkg = buildAnalysisPackage(input({}, (p) => {
      const k = p.entities.find((e) => e.kind === 'kpi' && demoWorkflow.kpiSpans?.some((s) => s.kpiId === e.id)) as { current: number } | undefined;
      if (k) k.current = 1;
    }));
    expect(pkg.quality.find((q) => q.id === 'reconciled')!.ok).toBe(false);
    expect(packageMarkdown(pkg)).toContain('✕ 不一致');
  });

  it('writes self-contained, escaped HTML and a Copilot prompt that lists every open item', () => {
    const pkg = buildAnalysisPackage(input({ lang: 'en' }, (p) => { p.entities.find((e) => e.kind === 'issue')!.name.en = '<script>alert(1)</script>'; }));
    const html = packageHtml(pkg);
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain('lang="en"');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toMatch(/<link |src="http/);
    const prompt = completionPrompt(pkg);
    for (const g of pkg.gaps) expect(prompt).toContain(g.what.replace(/\|/g, '/'));
    expect(prompt).toContain('[TO FILL]');
    expect(packageEntries(pkg).map((e) => e.name.split('.').pop())).toEqual(['html', 'md', 'txt']);
  });

  it('shows each step the documents it feeds, and puts the package into the software bundle', () => {
    const pkg = buildAnalysisPackage(input());
    expect(docsForStep(pkg, 'asis').map((d) => d.id)).toEqual(['scopeMethod', 'processInventory', 'asIsPerformance', 'issuesRootCauses']);
    expect(docsForStep(pkg, 'tobe').map((d) => d.id)).toEqual(['toBeTom']);
    const bundle = systemBundle([], 'Bundle', 'ja', { folder: '00-pkg/', title: pkg.title, entries: packageEntries(pkg, '00-pkg/'), open: pkg.gaps.length });
    expect(bundle[0]!.content).toContain('00-pkg/');
    expect(bundle.filter((e) => e.name.startsWith('00-pkg/'))).toHaveLength(3);
  });
});

describe('FR-401 extensions.businessAnalysis in the pack', () => {
  it('is checked: an unknown step or issue is a dangling reference, and the extension is internal', () => {
    const p = clone();
    withBusinessAnalysis(p);
    const ba = (p as unknown as { extensions: { businessAnalysis: { processes: { stageId: string }[]; risks: { issueIds: string[] }[] } } }).extensions.businessAnalysis;
    (p as { extensions: Record<string, unknown> }).extensions.workflow = demoWorkflow;
    expect(verifyPack(p).problems.filter((x) => x.path.startsWith('extensions.businessAnalysis') && x.severity === 'error')).toEqual([]);
    ba.processes[0]!.stageId = 'stage-none';
    ba.risks[0]!.issueIds = ['issue-none'];
    const errors = verifyPack(p).problems.filter((x) => x.path.startsWith('extensions.businessAnalysis') && x.severity === 'error').map((x) => x.path);
    expect(errors).toEqual(expect.arrayContaining(['extensions.businessAnalysis.processes[0].stageId', 'extensions.businessAnalysis.risks[0].issueIds[0]']));
    expect(verifyPack(p).problems.some((x) => x.path === 'extensions.businessAnalysis' && x.code === 'INTERNAL')).toBe(true);
  });

  it('keeps every sourced item when repairing a generated answer and drops only references that point nowhere', () => {
    const clean = sanitizeBusinessAnalysis({
      risks: [
        { id: 'risk-a', title: 'A', category: 'legal', controls: [], issueIds: ['issue-1', 'issue-x'], sourceIds: ['source-1', 'source-x'] },
        { id: 'risk-b', title: 'B', category: 'legal', controls: [], sourceIds: ['source-x'] },
      ],
      processes: [{ stageId: 'st-gone', sourceIds: ['source-1'] }],
      capabilities: [{ id: 'cap-1', name: 'Plan', parentId: 'cap-none', sourceIds: ['source-1'] }],
    }, { sourceIds: new Set(['source-1']), issueIds: new Set(['issue-1']), stageIds: new Set(['st-1']) });
    expect(clean!.risks!.map((r) => r.id)).toEqual(['risk-a']);
    expect(clean!.risks![0]!.issueIds).toEqual(['issue-1']);
    expect(clean!.risks![0]!.sourceIds).toEqual(['source-1']);
    expect(clean!.processes).toEqual([]);
    expect(clean!.capabilities![0]!.parentId).toBeUndefined();
    expect(sanitizeBusinessAnalysis({ risks: [{ id: 'r', title: 'x', category: 'legal', controls: [], sourceIds: [] }] })).toBeNull();
  });
});

describe('FR-402 business analysis data in the decision package', () => {
  const withBa = (extra: Partial<PackageInput> = {}) => buildAnalysisPackage(input({ businessAnalysis: demoBusinessAnalysis, ...extra }));

  it('adds the capability heatmap, the journey with its blueprint and the ADKAR table, ranked as the data says', () => {
    const pkg = withBa();
    const md = packageMarkdown(pkg);
    expect(md).toContain('組織の能力の強み・弱み');
    expect(md).toMatch(/CAP-02 需要予測 — 投資して強化する（差別化）（優先度 10）/);
    expect(md).toContain('最初に直す段階: 回答を待つ');
    expect(md).toContain('顧客課題・業務原因対応表');
    expect(md).toContain('変革の定着（5 段階。Prosci ADKAR）');
    expect(md).toContain('回答 5 人未満のため非表示');
    const html = packageHtml(pkg);
    expect(html).toMatch(/<svg[^>]+aria-label="顧客の感情/);
    expect(html).toMatch(/<td style="background:hsl\(/);
    expect(pkg.selection.find((r) => r.id === 'where')!.status).not.toBe('missing');
    expect(pkg.selection.find((r) => r.id === 'adoption')!.status).toBe('covered');
  });

  it('puts a mined log into the as-is document and reconciles it with the interviews', () => {
    const v = buildProcess(demoWorkflow);
    const [header, ...rows] = parseCsv(demoEventLog());
    const columns = guessColumns(header!) as { caseId: number; activity: number; timestamp: number };
    const mining = mineEventLog({ rows, columns, mapping: autoMapping(activitiesOf(rows, columns.activity), stageNamesOf(v)), model: v, fileName: 'demo.csv' });
    const pkg = withBa({ businessAnalysis: { ...demoBusinessAnalysis, processMining: mining } });
    const asis = pkg.docs.find((d) => d.id === 'asIsPerformance')!;
    expect(asis.gaps.some((g) => g.sectionId === 'mining')).toBe(false);
    const md = packageMarkdown(pkg);
    expect(md).toContain('実態（プロセスマイニング）');
    expect(md).toContain('ログ: demo.csv');
    expect(md).toMatch(/モデルにない移動: PRC-\d{3}/);
    expect(md).toMatch(/件数（件\/月）/);
    expect(pkg.selection.find((r) => r.id === 'actual')!.status).toBe('covered');
    // Without the log, the document asks for the raw event log instead of inventing figures.
    const none = withBa();
    expect(none.docs.find((d) => d.id === 'asIsPerformance')!.gaps.find((g) => g.sectionId === 'mining')!.raw).toContain('イベントログ');
  });

  it('leaves all business analysis data out for an external audience', () => {
    const ext = packageMarkdown(withBa({ audience: 'external' }));
    expect(ext).not.toMatch(/CAP-\d{2}/);
    expect(ext).not.toContain('投資して強化する');
    expect(ext).not.toContain('Prosci ADKAR');
    expect(ext).not.toContain('回答を待つ');
  });
});