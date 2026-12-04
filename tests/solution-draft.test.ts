import { afterEach, describe, expect, it } from 'vitest';
import { setLiveTransport, setRuntimeSettingsProvider, writeLedger } from '../src/ai/client.ts';
import { loadPack } from '../src/data/pack.ts';
import { samplePack } from '../src/data/sample.ts';
import { demoUseCases } from '../src/modules/usecases/seed.ts';
import { demoAnalyses } from '../src/modules/project/analysis.ts';
import { instructionFiles, instructionReady, systemBundle } from '../src/modules/project/copilotInstruction.ts';
import { AI_PROMPT_SUFFIX } from '../src/ai/promptSuffix.ts';
import { demoDiscussion } from '../src/modules/project/discussion.ts';
import { emptyDeliverables, threadOf, type AppCheckContext } from '../src/modules/project/deliverables.ts';
import { demoKpis } from '../src/modules/project/kpiOkr.ts';
import { attachmentCandidates, buildSolutionDoc, hasToFill, NEED_OF_KIND, solutionDocMarkdown } from '../src/modules/project/solutionDocs.ts';
import { checkSurfaceAnswers, decideSurface, inferSurfaceAnswers, SURFACE_CRITERIA, surfaceText, type SurfaceCriterion } from '../src/modules/project/copilotSurface.ts';
import { inferActions, isDevType } from '../src/modules/project/actionPlan.ts';
import {
  applySolutionDraft, checkSolutionDraft, mockSolutionDraft, requestLiveSolutionDraft, solutionBaseline, solutionDraftContext, solutionDraftRequest, solutionWithProducts, type SolutionDraft, type SolutionDraftInput,
} from '../src/modules/project/solutionDraft.ts';
import { earliestRung, ladderWalked, recommendedCandidate, RUNGS, statesNoEliminate, type LadderStepInput } from '../src/modules/project/solutionLadder.ts';
import { MS_PRODUCTS } from '../src/modules/project/msProducts.ts';
import { Entity, type EntityOf } from '../src/data/schema.ts';
import {
  DELIVERABLE_OF, emptyStrategy, normalizeStrategy, setSection, setSolutionApproach, setSolutionType, setSurface, softwareNeed, solutionType, SOLUTION_TYPES, type SolutionType, type StrategyData,
} from '../src/modules/project/strategy.ts';
import { crc32, zipFiles } from '../src/modules/project/zipFiles.ts';

const SOLUTION = 'sol-knowledge-copilot';

function context(strategy: StrategyData = emptyStrategy()): AppCheckContext {
  const pack = loadPack(samplePack);
  return {
    pack, discussion: demoDiscussion(), kpi: demoKpis(pack.pack), analysis: demoAnalyses(pack.pack), useCases: demoUseCases(),
    deliverables: emptyDeliverables(), strategy, objectives: [], projectObjectiveIds: [], today: '2026-11-20',
  };
}

const input = (ctx: AppCheckContext): SolutionDraftInput => ({ solutionId: SOLUTION, ctx, lang: 'ja', audience: 'internal' });
type Ctx = { types: Record<string, { open: string[] }>; attachments: { id: string }[] };

const ELIMINATE: LadderStepInput = {
  rung: 'eliminate', verdict: 'partial', reason: '重複する報告はなくせるが中心業務は残る（仮説）',
  tests: { consumer: '班長が配置判断に使う', stop: '配置が遅れる', mandate: '見つからない', failureDemand: '再確認の 3 割', duplicate: '日報と同じ数値' },
  remove: ['重複する週報'], verify: '週報を 2 週間止めて問い合わせ件数を見る',
};
/** A ladder that holds for the type: eliminate in part, reject up to the type's earliest rung, adopt it. */
function ladderFor(type: SolutionType): LadderStepInput[] {
  const primary = type === 'process' ? 'simplify' : earliestRung(type);
  return RUNGS.slice(0, RUNGS.indexOf(primary) + 1).map((rung) => (rung === 'eliminate' ? ELIMINATE
    : { rung, verdict: rung === primary ? 'adopt' : 'reject', reason: `${rung} の判断理由（仮説）` }));
}

/** A complete answer for the given type, as a model following the prompt would give. */
function answer(ctx: AppCheckContext, type: string, extra: Partial<SolutionDraft> = {}): SolutionDraft {
  const c = solutionDraftContext(input(ctx)) as unknown as Ctx;
  return {
    type: type as SolutionDraft['type'], reason: '添付と手順で完結するため（仮説）', ladder: ladderFor(type as SolutionType),
    sections: Object.fromEntries(c.types[type]!.open.map((id) => [id, `${id} の下書き（仮説）`])), ...extra,
  };
}

afterEach(() => {
  setLiveTransport(null);
  setRuntimeSettingsProvider(() => ({ liveEnabled: false, configured: false }));
  writeLedger([]);
});

describe('solution type and whole-document draft (last phase of a Project pack)', () => {
  it('drafts every open section; approval completes the prompt spec and its Microsoft 365 Copilot instructions without overwriting a person', () => {
    const ctx = context();
    const raw = answer(ctx, 'prompt', { attachmentIds: ['kpis', 'issues', 'made-up'] });
    const { draft, missing } = checkSolutionDraft(input(ctx), raw);
    expect(missing).toEqual([]);
    expect(draft?.attachmentIds).toEqual(['kpis', 'issues']);
    expect(Object.keys(draft!.sections)).toContain('copilotPrompt');

    // A person writes a section after the draft was made: approval keeps it.
    const person = setSection(ctx.strategy, SOLUTION, 'scope', '担当者が書いた範囲', { by: '担当者', at: '2026-11-20' });
    const s = ctx.pack.byId.get(SOLUTION);
    if (s?.kind !== 'solution') throw new Error('fixture');
    const ts = threadOf(ctx).solutions.find((x) => x.id === SOLUTION)!;
    const candidates = attachmentCandidates(s, ts, ctx, 'ja');
    const approved = applySolutionDraft(person, SOLUTION, draft!, candidates, { by: 'レビュー者', at: '2026-11-20' });
    expect(approved.types[SOLUTION]?.type).toBe('prompt');
    expect(approved.sections[SOLUTION]?.scope).toBe('担当者が書いた範囲');

    const after = context(approved);
    const doc = buildSolutionDoc(s, threadOf(after).solutions.find((x) => x.id === SOLUTION)!, threadOf(after), after, 'ja');
    expect(doc.kind).toBe('promptSpec');
    expect(doc.sections.filter((x) => x.open).map((x) => x.id)).toEqual([]);
    expect(instructionReady(doc)).toBe(true);

    const files = instructionFiles(doc, '技能伝承', candidates, 'ja');
    const byName = Object.fromEntries(files.map((f) => [f.name, String(f.content)]));
    expect(byName['prompt.txt']).toBe(`copilotPrompt の下書き（仮説）\n\n${AI_PROMPT_SUFFIX}`);
    expect(Object.keys(byName).filter((n) => n.startsWith('attachments/')).sort()).toEqual(['attachments/issues.md', 'attachments/kpi.csv']);
    expect(byName['attachments/kpi.csv']!.startsWith('\uFEFFKPI,')).toBe(true);
    expect(byName['指示書.md']).toContain('attachments/kpi.csv');
    expect(byName['指示書.md']).toContain('状態: 全節が記入済み');
  });

  it('refuses a type a person did not leave open, an unfilled section or an incomplete live answer', async () => {
    const confirmed = context(setSolutionType(emptyStrategy(), SOLUTION, 'digital', '担当者', '2026-11-20'));
    expect(Object.keys((solutionDraftContext(input(confirmed)) as unknown as Ctx).types)).toEqual(['digital']);
    expect(checkSolutionDraft(input(confirmed), answer(context(), 'prompt'))).toMatchObject({ draft: null, missing: ['type'] });

    const full = answer(confirmed, 'digital');
    const [first, second] = Object.keys(full.sections);
    const partial = { ...full, sections: { ...full.sections, [second!]: '【要記入】 後で' } };
    delete partial.sections[first!];
    expect(checkSolutionDraft(input(confirmed), partial).missing).toEqual([first, second]);
    expect(hasToFill(JSON.stringify(checkSolutionDraft(input(confirmed), partial).draft))).toBe(false);

    setRuntimeSettingsProvider(() => ({ provider: 'foundry', liveEnabled: true, sendConsent: true, configured: true }));
    setLiveTransport(async () => ({ text: JSON.stringify(partial), inputTokens: 1, outputTokens: 1 }));
    await expect(requestLiveSolutionDraft(input(confirmed), solutionDraftRequest(input(confirmed))!)).rejects.toThrow(`必要な項目がありません: ${first}, ${second}`);

    // D-51: a repair that supplies exactly the missing sections completes the draft without redoing the accepted ones.
    const repairs: string[] = [];
    setLiveTransport(async (call) => {
      if (!call.prompt.includes('REPAIR:')) return { text: JSON.stringify(partial), inputTokens: 1, outputTokens: 1 };
      repairs.push(call.prompt);
      return { text: JSON.stringify({ ...full, sections: { [first!]: 'fixed 1', [second!]: 'fixed 2' } }), inputTokens: 1, outputTokens: 1 };
    });
    const repaired = await requestLiveSolutionDraft(input(confirmed), solutionDraftRequest(input(confirmed))!);
    expect(repairs).toHaveLength(1);
    expect(repaired.sections[first!]).toBe('fixed 1');
    expect(Object.keys(repaired.sections).sort()).toEqual([...Object.keys(full.sections), 'ladder'].sort());
  });

  it('FR-395: the ladder is a hard gate — eliminate first with every test answered, no rung skipped, the type follows the adopted rung', () => {
    const ctx = context();
    expect((solutionDraftContext(input(ctx)) as unknown as Ctx).types.prompt!.open).not.toContain('ladder');
    expect(solutionDraftRequest(input(ctx))!.prompt).toContain('Always try hardest to eliminate');
    const check = (type: string, ladder: LadderStepInput[]) => checkSolutionDraft(input(ctx), answer(ctx, type, { ladder }));

    expect(check('prompt', ladderFor('prompt')).missing).toEqual([]);
    const fourTests = Object.fromEntries(Object.entries(ELIMINATE.tests!).filter(([test]) => test !== 'mandate'));
    const unanswered = check('prompt', [{ ...ELIMINATE, tests: fourTests }, ...ladderFor('prompt').slice(1)]);
    expect(unanswered.missing).toEqual(['ladder']);
    expect(unanswered.ladderProblems.join()).toContain('mandate');
    expect(check('prompt', [{ ...ELIMINATE, verify: '' }, ...ladderFor('prompt').slice(1)]).missing).toEqual(['ladder']);
    expect(check('prompt', [{ ...ELIMINATE, remove: [] }, ...ladderFor('prompt').slice(1)]).missing).toEqual(['ladder']);
    // A skipped rung (straight from eliminate to buy) and a ladder with no adopted rung do not hold.
    expect(check('prompt', [ELIMINATE, ...ladderFor('prompt').slice(3)]).ladderProblems.join()).toContain('none skipped');
    expect(check('prompt', ladderFor('prompt').map((s) => ({ ...s, verdict: s.rung === 'eliminate' ? 'partial' : 'reject' }))).missing).toEqual(['ladder']);
    // Copilot chose the type itself, so an adopted rung that ends in another type is a contradiction.
    expect(check('prompt', ladderFor('process')).ladderProblems.join()).toContain('change the type or the rung');

    // Eliminating the whole work ends in a process change.
    const whole = check('process', [{ ...ELIMINATE, verdict: 'adopt' }]).draft!;
    expect(whole.ladder!.map((s) => s.rung)).toEqual(['eliminate']);
    expect(whole.sections.ladder).toContain('採用した段階: ① 業務をなくす');
    expect(whole.sections.ladder).toContain('法令・契約による義務: 見つからない');
    expect(whole.sections.ladder).toContain('なくす業務: 重複する週報');
  });

  it('FR-395: against a type a person confirmed, an earlier rung is kept as a challenge, never silently applied', () => {
    const confirmed = context(setSolutionType(emptyStrategy(), SOLUTION, 'digital', '担当者', '2026-11-20'));
    const { draft, missing } = checkSolutionDraft(input(confirmed), answer(confirmed, 'digital', { ladder: ladderFor('process') }));
    expect(missing).toEqual([]);
    expect(draft!.ladderChallenge).toBe(true);
    expect(draft!.type).toBe('digital');
    expect(checkSolutionDraft(input(confirmed), answer(confirmed, 'digital')).draft!.ladderChallenge).toBeUndefined();
    // A later rung that still ends in the confirmed type holds; one that ends in another type does not.
    const upToLowcode = ladderFor('agent').map((s) => (s.rung === 'lowcode' ? { ...s, verdict: 'reject' } : s));
    expect(checkSolutionDraft(input(confirmed), answer(confirmed, 'digital', { ladder: [...upToLowcode, { rung: 'custom', verdict: 'adopt', reason: 'r' }] })).missing).toEqual([]);
    expect(checkSolutionDraft(input(confirmed), answer(confirmed, 'digital', { ladder: [...upToLowcode, { rung: 'custom', verdict: 'reject', reason: 'r' }, { rung: 'external', verdict: 'adopt', reason: 'r' }] })).missing).toEqual(['ladder']);
  });

  it('FR-395: approval writes the ladder section from the structured ladder (support as a complement) unless a person wrote it', () => {
    const ctx = context();
    const { draft } = checkSolutionDraft(input(ctx), answer(ctx, 'process', { support: '班長会での説明', sections: { ...answer(ctx, 'process').sections, ladder: 'モデルが書いた文' } }));
    expect(draft!.sections.ladder).not.toContain('モデルが書いた文');
    expect(draft!.sections.ladder).toContain('補完（対話・研修。単独では解決策にしない）: 班長会での説明');
    const approved = applySolutionDraft(ctx.strategy, SOLUTION, draft!, [], { by: 'レビュー者', at: '2026-11-20' });
    expect(approved.sections[SOLUTION]?.ladder).toBe(draft!.sections.ladder);
    const person = setSection(ctx.strategy, SOLUTION, 'ladder', '人が書いた選定理由', { by: '担当者', at: '2026-11-20' });
    expect(applySolutionDraft(person, SOLUTION, draft!, [], { by: 'レビュー者', at: '2026-11-20' }).sections[SOLUTION]?.ladder).toBe('人が書いた選定理由');
  });

  it('FR-395: a live ladder that does not hold is repaired with its problems; the mock holds for every type', async () => {
    const ctx = context();
    const full = answer(ctx, 'prompt');
    const broken = { ...full, ladder: ladderFor('prompt').slice(1) };
    const repairs: string[] = [];
    setRuntimeSettingsProvider(() => ({ provider: 'foundry', liveEnabled: true, sendConsent: true, configured: true }));
    setLiveTransport(async (call) => {
      if (!call.prompt.includes('REPAIR:')) return { text: JSON.stringify(broken), inputTokens: 1, outputTokens: 1 };
      repairs.push(call.prompt);
      return { text: JSON.stringify({ ladder: ladderFor('prompt') }), inputTokens: 1, outputTokens: 1 };
    });
    const repaired = await requestLiveSolutionDraft(input(ctx), solutionDraftRequest(input(ctx))!);
    expect(repairs).toHaveLength(1);
    expect(repairs[0]).toContain('step 1 must be rung "eliminate"');
    expect(repaired.ladder!.map((s) => s.rung)).toEqual(['eliminate', 'simplify', 'mechanism', 'buy']);
    expect(repaired.sections.copilotPrompt).toBe(full.sections.copilotPrompt);

    setLiveTransport(async () => ({ text: JSON.stringify(broken), inputTokens: 1, outputTokens: 1 }));
    await expect(requestLiveSolutionDraft(input(ctx), solutionDraftRequest(input(ctx))!)).rejects.toThrow('必要な項目がありません: ladder');

    for (const type of SOLUTION_TYPES) {
      const typed = context(setSolutionType(emptyStrategy(), SOLUTION, type, '担当者', '2026-11-20'));
      const mock = mockSolutionDraft(solutionDraftContext(input(typed))!, 'ja');
      const { draft, missing } = checkSolutionDraft(input(typed), mock);
      expect(missing, type).toEqual([]);
      expect(draft!.ladder![0]).toMatchObject({ rung: 'eliminate', verdict: 'partial' });
      expect(draft!.ladderChallenge, type).toBeUndefined();
    }
  });

  it('FR-394: a solution without Microsoft products gets catalogued products with reasons; otherwise a labelled rule pick', () => {
    const raw = structuredClone(samplePack) as { entities: Record<string, unknown>[] } & Record<string, unknown>;
    raw.entities = raw.entities.map((e) => (e.id === SOLUTION ? { ...e, msProducts: [] } : e));
    const pack = loadPack(raw);
    const ctx = { ...context(), pack };
    const solution = pack.byId.get(SOLUTION);
    if (solution?.kind !== 'solution') throw new Error('fixture');
    // The catalog is offered only when the solution names no product yet.
    expect((solutionDraftContext(input(ctx)) as { productCatalog?: unknown[] }).productCatalog?.length).toBe(MS_PRODUCTS.length);
    expect((solutionDraftContext(input(context())) as { productCatalog?: unknown[] }).productCatalog).toBeUndefined();

    const products = [
      { name: 'Azure AI Search', reason: '手順書の検索に時間がかかる原因に、ハイブリッド検索で根拠を取り出す機能が効く' },
      { name: 'Contoso Brain', reason: '架空の製品' },
      { name: 'Foundry IQ', reason: '重複' },
    ];
    const agent = checkSolutionDraft(input(ctx), answer(ctx, 'agent', { products })).draft!;
    expect(agent.products).toEqual([{ name: 'Foundry IQ (Azure AI Search)', reason: products[0]!.reason }]);
    expect(agent.productsByRule).toBeUndefined();
    // A business change needs no product; a solution that already names products is not changed.
    expect(checkSolutionDraft(input(ctx), answer(ctx, 'process', { products })).draft!.products).toBeUndefined();
    expect(checkSolutionDraft(input(context()), answer(context(), 'agent', { products })).draft!.products).toBeUndefined();

    // Only invented names: BAS's rule picks catalogued products and says it is provisional.
    const rule = checkSolutionDraft(input(ctx), answer(ctx, 'agent', { products: [products[1]!] })).draft!;
    expect(rule.productsByRule).toBe(true);
    expect(rule.products!.length).toBeGreaterThan(0);
    for (const x of rule.products!) {
      expect(MS_PRODUCTS.some((m) => m.name === x.name)).toBe(true);
      expect(x.reason).toContain('仮の選定');
    }

    // Approval stores names and one reason line per product, and the entity stays valid.
    const saved = solutionWithProducts(solution, agent)!;
    expect(saved.msProducts).toEqual(['Foundry IQ (Azure AI Search)']);
    expect(saved.msProductReason?.ja).toBe(`・Foundry IQ (Azure AI Search): ${products[0]!.reason}`);
    expect(Entity.safeParse(saved).success).toBe(true);
    expect(solutionWithProducts({ ...solution, msProducts: ['Power BI'] }, agent)).toBeNull();
  });

  it('FR-384: the chosen AI approach is stored defensively and reaches the draft context and baseline', () => {
    const first = setSolutionApproach(emptyStrategy(), SOLUTION, 'first', '担当者', '2026-11-27');
    const c = solutionDraftContext(input(context(first))) as { solution: { aiApproach: string | null } };
    expect(c.solution.aiApproach).toBe('first');
    expect((solutionDraftContext(input(context())) as typeof c).solution.aiApproach).toBeNull();
    expect(solutionBaseline(first, SOLUTION)).not.toBe(solutionBaseline(emptyStrategy(), SOLUTION));
    expect(solutionBaseline(emptyStrategy(), SOLUTION)).toBe(JSON.stringify({ type: null, sections: {} }));

    const stored = normalizeStrategy(JSON.parse(JSON.stringify({ ...first, approaches: { ...first.approaches, other: { approach: 'bpr', by: 'x', at: 'y' } } })));
    expect(stored.approaches).toEqual({ [SOLUTION]: { approach: 'first', by: '担当者', at: '2026-11-27' } });
    expect(setSolutionApproach(first, SOLUTION, null, '担当者', '2026-11-27')).toEqual(emptyStrategy());
  });

  it('bundles only software-solvable work and lists the rest as not included', () => {
    const ctx = context(setSolutionType(emptyStrategy(), 'sol-energy-twin', 'process', '担当者', '2026-11-20'));
    const thread = threadOf(ctx);
    const items = thread.solutions.map((ts) => {
      const s = ctx.pack.byId.get(ts.id);
      if (s?.kind !== 'solution') throw new Error('fixture');
      return { name: ts.id, doc: buildSolutionDoc(s, ts, thread, ctx, 'ja'), candidates: [], system: ts.type !== 'process' };
    });
    const names = systemBundle(items, '成果物', 'ja').map((e) => e.name);
    expect(names[0]).toBe('README.md');
    expect(names.some((n) => n.includes('sol-energy-twin'))).toBe(false);
    expect(String(systemBundle(items, '成果物', 'ja')[0]!.content)).toContain('| — | sol-energy-twin | ');
    expect(names.filter((n) => n.endsWith('/要求定義書.md'))).toHaveLength(4);
  });

  it('writes a ZIP that standard tools read (CRC-32, UTF-8 names, central directory)', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    const bytes = zipFiles([{ name: 'a/指示書.md', content: 'あ' }, { name: 'b.txt', content: new Uint8Array([1, 2]) }], new Date(2026, 10, 20));
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(6, true) & 0x0800).toBe(0x0800);
    const end = bytes.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(2);
    const central = view.getUint32(end + 16, true);
    expect(view.getUint32(central, true)).toBe(0x02014b50);
    expect(new TextDecoder().decode(bytes.subarray(central + 46, central + 46 + view.getUint16(central + 28, true)))).toBe('a/指示書.md');
    expect(() => zipFiles([{ name: 'x', content: '' }, { name: 'x', content: '' }])).toThrow('Duplicate');
  });
});

describe('FR-400: one answer to "does it need software?" and Copilot Chat or Cowork', () => {
  const sol = (over: Partial<EntityOf<'solution'>>): EntityOf<'solution'> => {
    const base = context().pack.byId.get(SOLUTION);
    if (base?.kind !== 'solution') throw new Error('fixture');
    return { ...base, id: 'sol-x', msProducts: [], ...over };
  };
  const ans = (v: Partial<Record<SurfaceCriterion, 'yes' | 'no' | 'unknown'>>) => Object.fromEntries(SURFACE_CRITERIA.map((c) => [c, { answer: v[c] ?? 'no', evidence: v[c] === 'unknown' ? '' : `${c} の根拠（仮説）` }]));

  it('never contradicts itself: the rung bounds the inferred type, and a business change gets no software action', () => {
    const copilotOnly = solutionType(sol({ msProducts: ['Microsoft 365 Copilot'], rung: 'buy' }), emptyStrategy()).type;
    expect([copilotOnly, softwareNeed(copilotOnly), DELIVERABLE_OF[copilotOnly]]).toEqual(['prompt', 'copilot', 'promptSpec']);
    expect(solutionType(sol({ msProducts: ['Power BI'], rung: 'eliminate' }), emptyStrategy()).type).toBe('process');
    expect(solutionType(sol({ msProducts: ['Microsoft 365 Copilot'], rung: 'custom' }), emptyStrategy()).type).toBe('digital');

    const wording = sol({ name: { ja: '部門間の連携ルールを見直す', en: 'Revise hand-offs' }, description: { ja: '画面確認の手順を統一する', en: 'One screen-check procedure' } });
    expect(inferActions(wording, 'process').map((a) => a.type)).toEqual(['process']);
    expect(inferActions(wording, 'digital').some((a) => isDevType(a.type))).toBe(true);
    for (const t of SOLUTION_TYPES) expect(NEED_OF_KIND[DELIVERABLE_OF[t]]).toBe(softwareNeed(t));
  });

  it('decides Cowork only when a Cowork-only capability is needed, and gives both reasons', () => {
    expect(decideSurface(ans({}) as never)).toEqual({ surface: 'chat', decisive: [], unknown: [] });
    expect(decideSurface(ans({ unattended: 'yes', files: 'unknown' }) as never)).toEqual({ surface: 'cowork', decisive: ['unattended'], unknown: ['files'] });
    const chat = surfaceText(ans({ act: 'unknown' }) as never, 'copilot', 'ja');
    expect(chat).toContain('推奨: Copilot Chat');
    expect(chat).toContain('Cowork にしない理由');
    expect(chat).toContain('未確認の問い: 本人に代わる操作');
    const cowork = surfaceText(ans({ act: 'yes', multiStep: 'yes' }) as never, 'copilot', 'en');
    expect(cowork).toContain('Recommended: Copilot Cowork');
    expect(cowork).toContain('Why not Copilot Chat');
    expect(cowork).toContain('Fallback: without Cowork, draft the output in Copilot Chat and do acting for the person, several steps by hand.');
    expect(cowork).toContain('https://learn.microsoft.com/copilot/cowork/cowork-faq');

    expect(checkSurfaceAnswers({ act: { answer: 'yes' } })).toBeNull();
    expect(checkSurfaceAnswers({ ...ans({}), act: { answer: 'yes', evidence: ' ' } })).toBeNull();
    expect(checkSurfaceAnswers({ ...ans({}), files: { answer: 'maybe', evidence: 'x' } })).toBeNull();
    expect(decideSurface(inferSurfaceAnswers('毎朝 8 時に受注状況を集計して Teams に投稿する', 'ja')).decisive).toEqual(['act', 'unattended']);
    expect(decideSurface(inferSurfaceAnswers('会議の議事録を要約し、決定事項を一覧にする', 'ja')).surface).toBe('chat');
    expect(decideSurface(inferSurfaceAnswers('Used daily by planners to review the forecast', 'en')).surface).toBe('chat');
  });

  it('a prompt draft answers the questions, BAS decides; approval reaches the document, the instructions and the bundle', () => {
    const ctx = context();
    const prompt = solutionDraftRequest(input(ctx))!.prompt;
    expect(prompt).toContain('"copilotSurface"');
    expect(prompt).toContain('do not name the surface yourself');
    expect((solutionDraftContext(input(ctx)) as unknown as Ctx).types.prompt!.open).not.toContain('copilotSurface');

    const s = ctx.pack.byId.get(SOLUTION);
    if (s?.kind !== 'solution') throw new Error('fixture');
    const promptThread = (c: AppCheckContext) => threadOf(c).solutions.find((x) => x.id === SOLUTION)!;
    const before = context(setSolutionType(emptyStrategy(), SOLUTION, 'prompt', '担当者', '2026-12-04'));
    expect(buildSolutionDoc(s, promptThread(before), threadOf(before), before, 'ja').sections.find((x) => x.id === 'copilotSurface')!.open).toBe(true);

    const { draft } = checkSolutionDraft(input(ctx), answer(ctx, 'prompt', { copilotSurface: ans({ act: 'yes', files: 'yes' }) }));
    expect(draft?.surfaceByRule).toBeUndefined();
    const approved = applySolutionDraft(ctx.strategy, SOLUTION, draft!, [], { by: 'レビュー者', at: '2026-12-04' });
    expect(approved.surfaces?.[SOLUTION]?.source).toBe('copilot');
    expect(normalizeStrategy(JSON.parse(JSON.stringify(approved))).surfaces).toEqual(approved.surfaces);
    expect(solutionBaseline(approved, SOLUTION)).toContain('"surface"');

    const after = context(approved);
    const doc = buildSolutionDoc(s, promptThread(after), threadOf(after), after, 'ja');
    expect(doc.copilotSurface).toEqual({ surface: 'cowork', source: 'copilot' });
    expect(doc.sections.find((x) => x.id === 'copilotSurface')).toMatchObject({ open: false });
    expect(solutionDocMarkdown(doc, '技能伝承', 'ja')).toContain('> ソフトウェアの要否: Copilot にプロンプトだけ（開発なし）。実行場所: Copilot Cowork');
    const readme = String(instructionFiles(doc, '技能伝承', [], 'ja')[0]!.content);
    expect(readme).toContain('上部の切り替えで Cowork を選ぶ');
    expect(readme).toContain('Copilot Chat にしない理由');
    expect(String(systemBundle([{ name: '技能伝承', doc, candidates: [], system: true }], '成果物', 'ja')[0]!.content)).toContain('プロンプト仕様書（Copilot Cowork）');

    // A person's answers survive a later draft; an answer the rule cannot trust is labelled as the rule's.
    const person = setSurface(approved, SOLUTION, { answers: ans({}) as never, source: 'person', by: '担当者', at: '2026-12-04' });
    expect(applySolutionDraft(person, SOLUTION, draft!, [], { by: 'レビュー者', at: '2026-12-05' }).surfaces?.[SOLUTION]?.source).toBe('person');
    const byRule = checkSolutionDraft(input(ctx), answer(ctx, 'prompt', { copilotSurface: { act: { answer: 'yes', evidence: '' } } })).draft!;
    expect(byRule.surfaceByRule).toBe(true);
    expect(applySolutionDraft(ctx.strategy, SOLUTION, byRule, [], { by: 'レビュー者', at: '2026-12-04' }).surfaces?.[SOLUTION]?.source).toBe('rule');
    expect(checkSolutionDraft(input(ctx), answer(ctx, 'digital', { copilotSurface: ans({ act: 'yes' }) })).draft?.copilotSurface).toBeUndefined();
  });
});

describe('FR-398: candidates in the selection order', () => {
  const bi = { ja: '理由', en: 'Reason' };
  const c = (id: string, rung?: (typeof RUNGS)[number], feasibility?: number) => ({ id, issueIds: ['issue-a'], ...(rung ? { rung, rungReason: bi } : {}), ...(feasibility ? { feasibility } : {}) });

  it('recommends the earliest feasible rung: eliminating the work wins once it is feasible, else the most feasible', () => {
    expect(recommendedCandidate([c('buy', 'buy', 5), c('elim', 'eliminate', 3), c('simp', 'simplify', 4)])?.id).toBe('elim');
    expect(recommendedCandidate([c('buy', 'buy', 4), c('elim', 'eliminate', 2), c('simp', 'simplify', 2)])?.id).toBe('buy');
    expect(recommendedCandidate([c('buy', 'buy', 2), c('elim', 'eliminate', 2)])?.id).toBe('elim');
    expect(recommendedCandidate([c('none')])).toBeUndefined();
  });

  it('an issue\'s ladder is walked only when it has candidates, every one has a rung with a reason, and eliminating the work was considered', () => {
    expect(ladderWalked('issue-a', [])).toBe(false);
    expect(ladderWalked('issue-a', [c('elim', 'eliminate', 3), c('none')])).toBe(false);
    expect(ladderWalked('issue-a', [c('elim', 'eliminate'), c('buy', 'buy', 4)])).toBe(true);
    // The first rung is never skipped silently: a later rung alone needs the stated reason no work can stop.
    expect(ladderWalked('issue-a', [c('buy', 'buy', 4)])).toBe(false);
    const stated = (l: 'ja' | 'en') => ({ ...c('buy', 'buy', 4), rungReason: { ...bi, [l]: `${l === 'ja' ? '業務をなくせない理由' : 'Why the work cannot be eliminated'}: 契約で必須\n${bi[l]}` } });
    expect(ladderWalked('issue-a', [stated('ja')])).toBe(true);
    expect(ladderWalked('issue-a', [stated('en')])).toBe(true);
    expect(statesNoEliminate({ ja: '業務をなくせない理由:', en: '' })).toBe(false);
  });
});
