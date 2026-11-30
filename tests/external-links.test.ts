import { afterEach, describe, expect, it } from 'vitest';
import { samplePack } from '../src/data/sample.ts';
import { loadPack } from '../src/data/pack.ts';
import { demoWorkflow } from '../src/modules/process/demo.ts';
import { ExternalLinksExtension, LINK_STEPS } from '../src/data/extensionSchemas.ts';
import { verifyPack } from '../src/data/verify.ts';
import { IMPROVEMENT_STEPS } from '../src/state/projects.ts';
import { demoAnalyses } from '../src/modules/project/analysis.ts';
import { demoDiscussion } from '../src/modules/project/discussion.ts';
import { demoKpis } from '../src/modules/project/kpiOkr.ts';
import { demoUseCases } from '../src/modules/usecases/seed.ts';
import { emptyDeliverables, type CheckContext } from '../src/modules/project/deliverables.ts';
import { draftPrompt } from '../src/modules/project/deliverableDraft.ts';
import { repairExtensions } from '../src/modules/project/packGenerate.ts';
import { stepDashboard } from '../src/modules/project/stepDashboard.ts';
import { buildStepBrief } from '../src/modules/project/stepBrief.ts';
import { buildSolutionDoc } from '../src/modules/project/solutionDocs.ts';
import { emptyStrategy, strategyThread } from '../src/modules/project/strategy.ts';
import {
  addPartner, addResource, demoExternalLinks, effectiveExternalLinks, EMPTY_LINKS, freeLinkId, linksForStep, packExternalLinks, removeLink, sanitizeExternalLinks,
  saveExternalLinks, setLinkSteps, unscopedLinks, useLinksEdits, type ExternalLinks,
} from '../src/modules/project/externalLinks.ts';

const l = (ja: string, en: string) => ({ ja, en });
const packWith = (extensions: Record<string, unknown>) => loadPack({ ...samplePack, extensions: { ...(samplePack.extensions ?? {}), ...extensions } });
const sourceId = samplePack.entities.find((e) => e.kind === 'source')!.id;

const links: ExternalLinks = {
  partners: [
    { id: 'link-bank', name: l('取引銀行', 'Partner bank'), kind: 'company', relation: l('入金の通知を受け取る', 'Sends payment notices'), steps: ['asis', 'kpi'], sourceIds: [sourceId] },
    { id: 'link-legal', name: l('法務部', 'Legal'), kind: 'department', relation: l('契約を確認する', 'Reviews contracts'), steps: ['deliverable'] },
  ],
  resources: [
    { id: 'res-fx', name: l('為替レート API', 'FX rate API'), type: 'api', provider: l('中央銀行', 'Central bank'), direction: 'receive', purpose: l('外貨建ての換算', 'Convert foreign-currency amounts'), partnerId: 'link-bank', steps: ['solution', 'deliverable'] },
    { id: 'res-census', name: l('国勢調査データ', 'Census data'), type: 'data', provider: l('政府統計', 'Government statistics'), direction: 'receive', purpose: l('需要の見積り', 'Estimate demand') },
  ],
};

const ctx = (pack = loadPack(samplePack)): CheckContext => ({
  pack, discussion: demoDiscussion(), kpi: demoKpis(pack.pack), analysis: demoAnalyses(pack.pack), useCases: demoUseCases(), deliverables: emptyDeliverables(), today: '2026-11-09',
});

afterEach(() => useLinksEdits.getState().reset());

describe('FR-392: external links (other companies and departments, external APIs and data)', () => {
  it('the steps a link can name are the improvement steps', () => {
    expect([...LINK_STEPS]).toEqual([...IMPROVEMENT_STEPS]);
  });

  it('shows the pack list, else the workflow parties, else the sample example, else nothing', () => {
    expect(packExternalLinks(packWith({ externalLinks: links })).origin).toBe('pack');
    const derived = packExternalLinks(packWith({ workflow: demoWorkflow }));
    expect(derived.origin).toBe('derived');
    expect(derived.links.partners.find((p) => p.partyId === 'party-customer')).toMatchObject({ kind: 'company' });
    expect(derived.links.partners.find((p) => p.partyId === 'party-finance')).toMatchObject({ kind: 'department' });
    expect(derived.links.resources).toEqual([]);
    expect(packExternalLinks(loadPack(samplePack))).toEqual({ links: demoExternalLinks, origin: 'demo' });
    expect(packExternalLinks(loadPack({ ...samplePack, isSample: false })).origin).toBe('none');
  });

  it('a project edit replaces the pack list for that pack only and can be reset', () => {
    const pack = packWith({ externalLinks: links });
    saveExternalLinks(pack, EMPTY_LINKS);
    expect(effectiveExternalLinks(pack, useLinksEdits.getState().value)).toEqual({ links: EMPTY_LINKS, origin: 'edited' });
    expect(effectiveExternalLinks(loadPack({ ...samplePack, packId: 'another-pack' }), useLinksEdits.getState().value).origin).toBe('demo');
    useLinksEdits.getState().reset();
    expect(effectiveExternalLinks(pack, useLinksEdits.getState().value).origin).toBe('pack');
  });

  it('adds, scopes and removes links without leaving a dangling partner', () => {
    let next = addPartner(links, { id: freeLinkId(links, 'link'), name: 'Acme', kind: 'company', relation: 'Supplies parts', steps: ['asis'] });
    next = addResource(next, { id: freeLinkId(next, 'res'), name: 'Parts API', type: 'api', provider: 'Acme', direction: 'both', purpose: 'Order status', steps: [] });
    expect(new Set([...next.partners, ...next.resources].map((x) => x.id)).size).toBe(6);
    expect(unscopedLinks(next)).toBe(2);
    next = setLinkSteps(next, 'res-census', ['deliverable', 'asis']);
    expect(next.resources.find((r) => r.id === 'res-census')!.steps).toEqual(['asis', 'deliverable']);
    expect(linksForStep(next, 'asis').resources.map((r) => r.id)).toEqual(['res-census']);
    const removed = removeLink(next, 'link-bank');
    expect(removed.partners.map((p) => p.id)).not.toContain('link-bank');
    expect(removed.resources.find((r) => r.id === 'res-fx')).not.toHaveProperty('partnerId');
  });

  it('verifyPack rejects duplicate ids and references that point nowhere, and marks the extension internal', () => {
    expect(ExternalLinksExtension.safeParse(links).success).toBe(true);
    const ok = verifyPack({ ...samplePack, extensions: { externalLinks: links } });
    expect(ok.problems.filter((p) => p.severity === 'error' && p.path.startsWith('extensions.externalLinks'))).toEqual([]);
    expect(ok.problems).toContainEqual(expect.objectContaining({ severity: 'warning', code: 'INTERNAL', path: 'extensions.externalLinks' }));
    const bad = {
      partners: [{ ...links.partners[0], partyId: 'party-none', sourceIds: ['src-none'] }, { ...links.partners[1], id: 'link-bank' }],
      resources: [{ ...links.resources[0], partnerId: 'link-none' }],
    };
    const paths = verifyPack({ ...samplePack, extensions: { workflow: demoWorkflow, externalLinks: bad } }).problems.filter((p) => p.severity === 'error').map((p) => p.path);
    expect(paths).toEqual(expect.arrayContaining([
      'extensions.externalLinks.partners[0].partyId', 'extensions.externalLinks.partners[0].sourceIds[0]',
      'extensions.externalLinks.partners[1].id', 'extensions.externalLinks.resources[0].partnerId',
    ]));
  });

  it('generated links keep every well-formed item and drop only what points nowhere', () => {
    const raw = {
      partners: [
        { name: 'No id', kind: 'company', relation: 'x', steps: ['asis', 'nonsense'], partyId: 'party-none', sourceIds: [sourceId, 'src-made-up'] },
        { id: 'link-x', name: 'Broken', kind: 'galaxy', relation: 'x' },
      ],
      resources: [{ id: 'res-a', name: 'API', type: 'api', provider: 'P', direction: 'receive', purpose: 'u', partnerId: 'link-gone', steps: ['kpi'] }],
    };
    const clean = sanitizeExternalLinks(raw, { sourceIds: new Set([sourceId]), partyIds: new Set(['party-a']) })!;
    expect(clean.partners).toHaveLength(1);
    expect(clean.partners![0]).toMatchObject({ id: 'link-1', steps: ['asis'], sourceIds: [sourceId] });
    expect(clean.partners![0]).not.toHaveProperty('partyId');
    expect(clean.resources![0]).not.toHaveProperty('partnerId');
    expect(sanitizeExternalLinks({ partners: [{ id: 'q' }] })).toBeNull();
    const repaired = repairExtensions({ entities: [{ id: sourceId, kind: 'source' }], extensions: { externalLinks: raw } } as never) as unknown as { extensions: { externalLinks: ExternalLinksExtension } };
    expect(repaired.extensions.externalLinks.partners).toHaveLength(1);
  });

  it('every step brief names what the step affects, and flags links with no step', () => {
    const pack = packWith({ externalLinks: { ...links, partners: [...links.partners, { id: 'link-loose', name: 'Loose', kind: 'company', relation: 'x' }] } });
    const c = ctx(pack);
    for (const step of IMPROVEMENT_STEPS) {
      const brief = buildStepBrief(stepDashboard(step, c), c, 'en', 'internal');
      const text = brief.caveats.join('\n');
      expect(text, step).toContain('Scope of impact (external links)');
      expect(text, step).toContain('External links with no affected step named: 2');
      const here = linksForStep({ partners: links.partners, resources: links.resources }, step);
      for (const item of [...here.partners, ...here.resources]) expect(text, `${step}: ${item.id}`).toContain((item.name as { en: string }).en);
    }
    const ja = buildStepBrief(stepDashboard('solution', c), c, 'ja', 'internal');
    expect(ja.caveats.join('\n')).toContain('為替レート API');
    const external = buildStepBrief(stepDashboard('solution', c), c, 'en', 'external');
    expect(external.caveats.join('\n')).not.toContain('external links');
  });

  it('the drafts and the requirements definition read the same list; an external audience gets none', () => {
    const pack = packWith({ externalLinks: links });
    const c = ctx(pack);
    const prompt = draftPrompt({ step: 'solution', ctx: c, lang: 'en', audience: 'internal' });
    expect(prompt).toContain('"externalLinks"');
    expect(prompt).toContain('FX rate API');
    expect(draftPrompt({ step: 'solution', ctx: c, lang: 'en', audience: 'external' })).not.toContain('FX rate API');

    const solution = pack.pack.entities.find((e) => e.kind === 'solution')!;
    const doc = { pack, kpi: demoKpis(pack.pack), useCases: demoUseCases(), strategy: emptyStrategy(), objectives: [], projectObjectiveIds: [], deliverables: emptyDeliverables(), today: '2026-11-09' };
    const thread = strategyThread(doc as never);
    const built = buildSolutionDoc(solution as never, thread.solutions.find((s) => s.id === solution.id)!, thread, doc as never, 'en');
    const section = (id: string) => built.sections.find((s) => s.id === id)!.text;
    expect(section('stakeholders')).toContain('Partner bank');
    expect(section('dataReq')).toContain('IF-res-fx: External API or data: FX rate API');
    expect(built.items.map((i) => i.id)).toEqual(expect.arrayContaining(['IF-link-bank', 'IF-link-legal', 'IF-res-fx', 'IF-res-census']));
    expect(built.items.find((i) => i.id === 'IF-res-census')!.verification).toContain('rights');
  });
});
