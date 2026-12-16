import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { deviceSnapshot, expandBrief, JAPANESE, open, seedDeviceData, visibleTextExcludingOtherLang } from './helpers.ts';
import { emptyDeliverables, setField, setSignOff, STEP_DEFS } from '../src/modules/project/deliverables.ts';
import { samplePack } from '../src/data/sample.ts';
import type { ImprovementStep } from '../src/state/projects.ts';
import { workflowAnswer } from '../tests/fixtures/workflow.ts';
import { DIAGNOSIS_MARK, diagnosisMockAnswer } from '../src/modules/project/issueDiagnosis.ts';
import { mockSolutionDraft } from '../src/modules/project/solutionDraft.ts';
import { PROJECT_DATA_MARK, type DataPatch } from '../src/modules/project/projectDataDrafts.ts';

type Provider = 'foundry' | 'copilotSdk';
type RelayRequest = { use: string; provider: Provider; lang: 'ja' | 'en'; prompt: string; context: string; stage?: string };
const steps: ImprovementStep[] = ['asis', 'tobe', 'kpi', 'solution', 'deliverable'];
const taskText = [
  '事実・根拠: 事実', '不足情報: 要確認', '仮説: 仮説', '選択肢: 比較',
  '推奨: 検証', '理由: 根拠', '検証: 照合', '影響: 評価',
].join('\n');
const englishTaskText = [
  'Facts and evidence: Evidence', 'Missing information: To confirm', 'Hypotheses: Hypothesis', 'Options: Compare',
  'Recommendation: Verify', 'Reasoning: Evidence', 'Verification: Check', 'Impact: Evaluate',
].join('\n');

function answer(request: RelayRequest): string {
  if (request.prompt.startsWith(PROJECT_DATA_MARK)) {
    const row = request.prompt.split('\n').find((line) => line.startsWith('Targets: '))!;
    const targets: { id: string }[] = JSON.parse(row.slice('Targets: '.length));
    const items = targets.flatMap(({ id }): { id: string; patch: DataPatch; note: string }[] => {
      if (id === 'bizanalysis:processes:stage-batch-new') return [{ id, patch: { ownerRole: '受付担当', frequency: '依頼時', systems: ['依頼台帳'] }, note: '担当者に照会' }];
      if (id.startsWith('analysis:batch-analysis-fiveForces:') && !id.endsWith(':supplierPower')) {
        return [{ id, patch: { text: '担当者に検証する仮説', score: 3, weight: 1 }, note: '観測記録と比較する' }];
      }
      return [];
    });
    return JSON.stringify({ items });
  }
  if (request.prompt.startsWith('[bas-proj:workflowDraft]')) return JSON.stringify(workflowAnswer(request.prompt));
  if (request.prompt.startsWith('[bas-proj:decisionReview]')) return JSON.stringify({
    question: '試す案を決める', difference: '差を確かめる', outlook: '現状の傾向を確認する',
    reason: '試行と現状を比べる', switchWhen: '結果が変われば見直す', reviewMeasure: '手戻りを測る',
  });
  // FR-385: the issue diagnosis gets a complete answer (the app's own deterministic mock).
  if (request.prompt.startsWith(DIAGNOSIS_MARK)) return diagnosisMockAnswer(request.prompt);
  if (request.prompt.startsWith('[bas-proj:solution:')) {
    // FR-395: the app's own mock answers with a ladder that holds (eliminate first), so no repair call is needed.
    const context = JSON.parse(request.prompt.slice(request.prompt.indexOf('CONTEXT: ') + 9).split('\nREPAIR')[0]!) as Record<string, unknown>;
    return JSON.stringify(mockSolutionDraft(context, request.lang));
  }
  // FR-376: the task phase (and the resolution it reuses) gets no usable answer here, so every task draft is BAS's labelled rule.
  if (request.prompt.startsWith('[bas-proj:task:') || request.prompt.startsWith('[bas-proj:resolve')) return '{}';
  if (request.use === 'deliverableDraft') {
    const step = /\[bas-proj:deliverable:([a-z]+)\]/.exec(request.prompt)?.[1] as ImprovementStep;
    return [
      ...STEP_DEFS[step].fields.map((field) => `### ${field.id}\n提案`),
      ...STEP_DEFS[step].todos.map((todo) => `### task-${todo.id}\n${request.lang === 'en' ? englishTaskText : taskText}`),
    ].join('\n');
  }
  if (request.use === 'stepBrief') {
    return ['answer', 'situation', 'complication', 'question', 'findings', 'actions', 'caveats']
      .map((section) => `### ${section}\n提案`).join('\n');
  }
  return JSON.stringify({
    answer: '確認する', findings: [{ text: '根拠を確認', refs: ['issue-quality'] }],
    actions: [{ text: '検証する', refs: ['issue-quality'] }], caveats: ['仮説'], axis: 'impact',
    axisReason: '影響を評価', objectiveIssues: [], patches: [],
  });
}

async function setupBatch(page: Page, provider: Provider, failOnce?: string, audience: 'internal' | 'external' = 'internal', lang: 'ja' | 'en' = 'ja') {
  const requests: RelayRequest[] = [];
  let shouldFail = !!failOnce;
  await page.route('**/relay/status', (route) => route.fulfill({ json: {
    secrets: { foundryKey: true }, connection: { endpoint: 'https://test.invalid', deployment: 'fixture', apiVersion: '2024-10-21' },
    connectionVerifiedAt: '2026-01-01T00:00:00Z', copilot: { model: 'fixture-model' },
  } }));
  await page.route('**/relay/ai', async (route) => {
    const request = route.request().postDataJSON() as RelayRequest;
    // FR-376: the task phase's calls (stage tasks:<todo>) are counted by the task-draft test, not here.
    if (!request.stage?.startsWith('tasks:') && !request.stage?.startsWith('projectData:') && !request.stage?.startsWith('decision:')) requests.push(request);
    if (shouldFail && request.prompt.includes(failOnce!)) {
      shouldFail = false;
      await route.fulfill({ status: 504, json: { error: 'fixtureTimeout' } });
      return;
    }
    await route.fulfill({ json: { text: answer(request), inputTokens: 100, outputTokens: 100 } });
  });
  await open(page, '/deliverables?step=asis', { audience, lang });
  const at = '2026-11-09T00:00:00Z';
  const data = setSignOff(setField(emptyDeliverables(), 'asis', 'problem', { text: '人が入力した成果物', author: 'human', updatedAt: at }),
    'asis-field', { at, by: '担当者' });
  data.recommendations = { [`internal:${STEP_DEFS.asis.todos[0]!.id}`]: { approved: { text: '承認済みの提案', mock: false, at, by: '担当者' } } };
  await seedDeviceData(page, {
    'bas.ai.settings': JSON.stringify({ state: { provider, liveEnabled: true, sendConsent: true, authMethod: 'apiKey' }, version: 1 }),
    'bas.scope.demo.proj.deliverables': JSON.stringify(data),
  });
  await page.reload();
  await expect(page.locator('main#main')).toBeVisible();
  return requests;
}

async function openBatch(page: Page) {
  await expect(page.getByTestId('dlv-draft')).toHaveText('全てのステップに対してCopilotでドラフト作成');
  await page.getByTestId('dlv-draft').click();
  await expect(page.getByTestId('dlv-batch-dialog')).toBeVisible();
  await expect(page.getByTestId('dlv-batch-dialog')).toContainText('議論テーマ別の提案、企業分析との整合案、添付を使う生成は対象外です。');
}

async function confirmBatch(page: Page) {
  await page.getByTestId('dlv-batch-generate').click();
  await expect(page.getByTestId('ai-live-confirm')).toHaveCount(0);
}

/** Holds the To-Be deliverable request in flight (D-41: there is no interval wait to stop in any more). */
async function holdTobe(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/relay/ai', async (route) => {
    const request = route.request().postDataJSON() as RelayRequest;
    if (!request.prompt.includes('[bas-proj:deliverable:tobe]')) return route.fallback();
    await gate;
    await route.fulfill({ json: { text: answer(request), inputTokens: 100, outputTokens: 100 } }).catch(() => undefined);
  });
  return release;
}

test.describe('all-step live drafts', () => {
  test.setTimeout(180_000);

  test('reviews analysis and process data after reload without applying generated drafts', async ({ page }) => {
    await setupBatch(page, 'copilotSdk');
    await page.route('**/relay/ai', (route) => {
      const request = route.request().postDataJSON() as RelayRequest;
      if (request.stage !== 'workflow') return route.fallback();
      const result = workflowAnswer(request.prompt);
      result.workflow.stages.push({ ...result.workflow.stages[0]!, id: 'stage-batch-new', name: '新しい受付工程', next: [] });
      return route.fulfill({ json: { text: JSON.stringify(result), inputTokens: 100, outputTokens: 100 } });
    });
    await seedDeviceData(page, { 'bas.scope.demo.proj.analysis': JSON.stringify({ analyses: [], activeId: null }) });
    await page.reload();
    await openBatch(page);
    await confirmBatch(page);
    await expect(page.getByTestId('dlv-batch-projectData')).toHaveAttribute('data-status', 'done', { timeout: 110_000 });
    const before = (await deviceSnapshot(page)).records;
    expect(JSON.parse(before['bas.scope.demo.proj.analysis']!.value!).analyses).toHaveLength(0);
    expect(before['bas.scope.demo.process.workflow']).toBeUndefined();
    const saved = JSON.parse(before['bas.scope.demo.proj.projectDataDrafts']!.value!) as { id: string; area: string; patch: unknown }[];
    const forces = saved.filter((d) => d.id.startsWith('analysis:batch-analysis-fiveForces:'));
    expect(forces).toHaveLength(5);
    expect(forces.filter((d) => !d.patch).map((d) => d.id)).toEqual(['analysis:batch-analysis-fiveForces:supplierPower']);
    for (const area of ['analysis', 'process', 'aifirst', 'bizanalysis', 'catalog']) {
      expect(saved.some((d) => d.area === area), area).toBe(true);
    }

    await page.reload();
    await page.getByTestId('dlv-data-review-open').click();
    const dialog = page.getByTestId('dlv-data-review');
    await expect(dialog).toBeVisible();
    const area = dialog.getByTestId('dlv-data-review-area');
    const item = dialog.getByTestId('dlv-data-review-item');
    await area.selectOption('analysis');
    await item.selectOption('analysis:batch-analysis-fiveForces:rivalry');
    await dialog.getByTestId('dlv-data-approve').click();
    await expect(dialog.getByRole('status')).toContainText('確定しました');

    await item.selectOption('analysis:batch-analysis-fiveForces:supplierPower');
    await expect(dialog.getByTestId('dlv-data-approve')).toBeDisabled();
    await dialog.getByTestId('dlv-data-edit').click();
    await dialog.getByTestId('dlv-data-field-text').fill('購買記録で確認した観察');
    await dialog.getByTestId('dlv-data-field-score').fill('4');
    await dialog.getByTestId('dlv-data-save-edit').click();
    await expect(dialog.getByRole('status')).toContainText('確定しました');

    await area.selectOption('bizanalysis');
    await item.selectOption('bizanalysis:processes:stage-batch-new');
    await expect(dialog.getByRole('status')).toContainText('先に業務プロセス');
    await expect(dialog.getByTestId('dlv-data-approve')).toBeDisabled();
    await area.selectOption('process');
    await dialog.getByTestId('dlv-data-approve').click();
    await expect(dialog.getByTestId('dlv-data-review-item')).toHaveCount(0);
    await area.selectOption('bizanalysis');
    await item.selectOption('bizanalysis:processes:stage-batch-new');
    await dialog.getByTestId('dlv-data-approve').click();
    await expect(dialog.getByRole('status')).toContainText('確定しました');
    const after = (await deviceSnapshot(page)).records;
    const analyses = JSON.parse(after['bas.scope.demo.proj.analysis']!.value!).analyses;
    expect(analyses[0]).toMatchObject({ method: 'fiveForces', items: [
      { category: 'rivalry', text: '担当者に検証する仮説' },
      { category: 'supplierPower', text: '購買記録で確認した観察', score: 4 },
    ] });
    expect(JSON.parse(after['bas.scope.demo.process.workflow']!.value!).workflow.stages.length).toBeGreaterThan(0);
    expect(JSON.parse(after['bas.scope.demo.bizanalysis.data']!.value!).data.processes).toContainEqual(expect.objectContaining({
      stageId: 'stage-batch-new', ownerRole: '受付担当', systems: ['依頼台帳'],
    }));
  });

  test('saves every missing-data proposal before drafting the steps and retains partial deliverables after reload', async ({ page }) => {
    const requests = await setupBatch(page, 'copilotSdk');
    const solution = samplePack.entities.find((e) => e.kind === 'solution' && e.id === 'sol-demand-planning');
    if (solution?.kind !== 'solution') throw new Error('Expected a solution fixture');
    const { costJpy: _cost, annualBenefitJpy: _benefit, ...upsert } = solution;
    const previousDraft = { lang: 'en', at: '2026-11-20T00:00:00Z', fields: { problem: 'Previous English draft' } };
    await seedDeviceData(page, {
      'bas.scope.demo.pack.edits': JSON.stringify({ upserts: [upsert], deleted: [], regions: [] }),
      'bas.scope.demo.proj.fieldDrafts': JSON.stringify({ 'internal:asis': previousDraft }),
    });
    await page.reload();
    await expect(page.locator('main#main')).toBeVisible();
    const benefit = `${solution.id}:annualBenefitJpy`;
    const cost = `${solution.id}:costJpy`;
    const fillPrompts: string[] = [];
    await page.route('**/relay/ai', (route) => {
      const request = route.request().postDataJSON() as RelayRequest;
      if (request.stage === 'fill') {
        fillPrompts.push(request.prompt);
        const items = fillPrompts.length === 1
          ? [{ gapId: benefit, value: 45_000_000, basis: 'estimate', note: { ja: '試算', en: 'Estimate' } }]
          : [];
        return route.fulfill({ json: { text: JSON.stringify({ items }), inputTokens: 100, outputTokens: 100 } });
      }
      if (request.stage?.startsWith('fields-asis')) return route.fulfill({ status: 503, json: { error: 'unavailable' } });
      if (request.stage?.startsWith('fields-deliverable')) {
        requests.push(request);
        return route.fulfill({ json: { text: '### businessCase\n保存する試算', inputTokens: 100, outputTokens: 100 } });
      }
      return route.fallback();
    });
    await openBatch(page);
    await confirmBatch(page);
    const fillRow = page.getByTestId('dlv-batch-fill');
    await expect(fillRow).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
    await expect(fillRow).toContainText('補完案 2 件を保存しました（うち未取得 1 件）');
    await expect(page.getByTestId('dlv-batch-tasks')).toHaveAttribute('data-status', 'done', { timeout: 110_000 });
    await expect(page.getByTestId('dlv-batch-fields-asis')).toHaveAttribute('data-status', 'failed');
    expect(fillPrompts).toHaveLength(2);
    expect(fillPrompts[1]).toContain(`"gapId":"${cost}"`);
    expect(fillPrompts[1]).not.toContain(`"gapId":"${benefit}"`);
    const textRequest = requests.find((r) => r.stage === 'fields-deliverable')!;
    expect(textRequest.prompt).toContain('"annualBenefitJpy":45000000');
    expect(textRequest.prompt).toContain('Copilot estimate, awaiting review');
    const saved = (await deviceSnapshot(page)).records;
    const data = JSON.parse(saved['bas.scope.demo.proj.fieldDrafts']!.value!);
    expect(data['internal:asis']).toMatchObject({ lang: 'en', fields: previousDraft.fields });
    expect(data['internal:asis'].fills.map((p: { gapId: string }) => p.gapId).sort()).toEqual([benefit, cost].sort());
    expect(data['internal:deliverable'].fields).toMatchObject({ businessCase: '保存する試算', roadmap: expect.stringContaining('BASの仮置き') });
    expect(JSON.parse(saved['bas.scope.demo.pack.edits']!.value!).upserts).toEqual([upsert]);
    await fillRow.getByRole('button').click();
    await expect(page.getByTestId(`dlv-fill-proposal-${solution.id}-costJpy`)).toHaveAttribute('data-basis', 'unacquired');
    await page.reload();
    await page.getByTestId('dlv-screen-draft').click();
    await expect(page.getByTestId(`dlv-fill-proposal-${solution.id}-annualBenefitJpy`)).toHaveAttribute('data-basis', 'estimate');
    await page.getByTestId('dlv-draft-apply').click();
    await expect(page.getByTestId('dlv-draft-dialog')).toHaveCount(0);
    await expect.poll(async () => {
      const records = (await deviceSnapshot(page)).records;
      return JSON.parse(records['bas.scope.demo.proj.fieldDrafts']!.value!)['internal:asis'];
    }).toMatchObject({ lang: 'en', fields: previousDraft.fields });
  });

  for (const provider of ['foundry', 'copilotSdk'] as const) {
    test(`${provider}: saved settings consent sends drafts without per-send prompts and protects existing work`, async ({ page }) => {
      const requests = await setupBatch(page, provider);
      await openBatch(page);
      if (provider === 'foundry') {
        const scan = await new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0])
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .exclude('[data-tabster-dummy]').analyze();
        expect(scan.violations.map((violation) => ({ id: violation.id, targets: violation.nodes.map((node) => node.target) }))).toEqual([]);
      }
      // D-68: a diff update is the default; nothing is drafted yet, so no job is skipped. copilotSdk checks the full update.
      const diff = provider === 'foundry';
      await expect(page.getByTestId('dlv-batch-mode-diff')).toBeChecked();
      await expect(page.getByTestId('dlv-batch-plan')).toHaveText('作成 22 項目・作成済みのため省略 0 項目');
      if (!diff) await page.getByTestId('dlv-batch-mode-full').check();
      await confirmBatch(page);
      await expect(page.getByTestId('dlv-batch-mode-full')).toBeDisabled();
      await expect(page.getByRole('dialog', { name: '全ステップと分析データのドラフトを一括作成' })).toBeVisible();
      await expect(page.getByTestId('dlv-batch-progress')).toContainText('22/22', { timeout: 110_000 });
      // D-44: the As-Is deliverable (22 sections) is drafted as a fields call and a tasks call.
      expect(requests).toHaveLength(20);
      expect(requests.every((request) => request.provider === provider)).toBe(true);
      expect(requests.filter((request) => request.use === 'deliverableDraft')).toHaveLength(8);
      expect(requests.filter((request) => request.use === 'solutionDraft')).toHaveLength(6);
      expect(requests.filter((request) => request.prompt.startsWith('[bas-proj:solution:'))).toHaveLength(6);
      expect(requests.filter((request) => request.use === 'stepBrief')).toHaveLength(5);
      expect(requests.filter((request) => request.use === 'strategyOverview')).toHaveLength(1);
      // FR-411: the decision screen's issues are drafted too, as unconfirmed Copilot suggestions.
      await expect(page.getByTestId('dlv-batch-decision')).toHaveAttribute('data-status', 'done');
      await expect(page.getByTestId('dlv-batch-decision-summary')).toContainText('件の課題の空欄に草案を入れました');
      await expect(page.getByTestId('dlv-batch-decision-summary')).toContainText('社内限定の課題');
      const reviews = JSON.parse((await deviceSnapshot(page)).records['bas.scope.demo.proj.decisionReview']!.value!).reviews as Record<string, { fields: Record<string, string>; fromDraft: string[] }>;
      expect(Object.keys(reviews).length).toBeGreaterThan(0);
      for (const review of Object.values(reviews)) {
        expect(review.fields.reason).toBe('試行と現状を比べる');
        expect(review.fromDraft).toEqual(expect.arrayContaining(['difference', 'outlook', 'reason', 'switchWhen', 'reviewMeasure']));
        expect(review.fields.decider).toBeUndefined();
      }
      const saved = (await deviceSnapshot(page)).records;
      const deliverables = JSON.parse(saved['bas.scope.demo.proj.deliverables']!.value!);
      const drafts = JSON.parse(saved['bas.scope.demo.proj.fieldDrafts']!.value!);
      const briefs = JSON.parse(saved['bas.scope.demo.proj.stepBriefs']!.value!);
      const solutionDrafts = JSON.parse(saved['bas.scope.demo.proj.solutionDrafts']!.value!);
      expect(Object.keys(solutionDrafts)).toHaveLength(6);
      expect(saved['bas.scope.demo.proj.strategy']).toBeUndefined();
      expect(deliverables.docs.asis.problem.text).toBe('人が入力した成果物');
      expect(deliverables.signOffs['asis-field'].by).toBe('担当者');
      expect(deliverables.recommendations[`internal:${STEP_DEFS.asis.todos[0]!.id}`].approved.text).toBe('承認済みの提案');
      for (const step of steps) {
        // A diff update does not draft the field a person entered; a full update drafts it (and keeps the person's text).
        const entered = diff && step === 'asis' ? 1 : 0;
        expect(Object.keys(drafts[`internal:${step}`].fields)).toHaveLength(STEP_DEFS[step].fields.length - entered);
        expect(briefs[`internal:${step}`].mode).toBe('live');
      }
      const asisFields = requests.find((request) => request.stage === 'fields-asis:fields')!;
      expect(asisFields.prompt.includes('人が入力した成果物')).toBe(diff);
      expect(drafts['internal:asis'].fields.problem).toBe(diff ? undefined : '提案');

      if (diff) {
        // Run again: everything drafted on the current data is skipped, and no deliverable section is sent again.
        await page.getByTestId('dlv-batch-dialog').getByRole('button', { name: '閉じる', exact: true }).click();
        await openBatch(page);
        for (const step of steps) await expect(page.getByTestId(`dlv-batch-fields-${step}`)).toHaveAttribute('data-status', 'skipped');
        await expect(page.getByTestId('dlv-batch-fields-asis')).toContainText('作成済みのため省略');
        const sent = requests.length;
        await confirmBatch(page);
        await expect(page.getByTestId('dlv-batch-tasks')).toHaveAttribute('data-status', 'done', { timeout: 110_000 });
        await expect(page.getByTestId('dlv-batch-projectData')).toHaveAttribute('data-status', 'done');
        const again = requests.slice(sent);
        expect(again.filter((request) => request.use === 'deliverableDraft' && request.prompt.includes('[bas-proj:deliverable:'))).toEqual([]);
        expect(again.filter((request) => request.use === 'solutionDraft')).toEqual([]);
        const after = JSON.parse((await deviceSnapshot(page)).records['bas.scope.demo.proj.fieldDrafts']!.value!);
        expect(after).toEqual(drafts);
      }

      const strategyLink = page.getByTestId('dlv-batch-strategy').getByRole('link');
      await expect(strategyLink).toBeVisible();
      await strategyLink.click();
      await expect(page.getByTestId('strategy-draft')).toBeVisible();
      await expect(page.getByTestId('strategy-stale')).toHaveCount(0);
      await page.reload();
      await expect(page.getByTestId('strategy-draft')).toBeVisible();
      await page.goto('/#/step?step=tobe&view=details');
      await expandBrief(page);
      await expect(page.getByTestId('step-dash-brief-ai')).toHaveAttribute('data-mode', 'live');
      await expect(page.getByTestId('step-dash-brief-ai')).toHaveAttribute('data-stale', 'false');
      await page.reload();
      await expandBrief(page);
      await expect(page.getByTestId('step-dash-brief-ai')).toHaveAttribute('data-mode', 'live');
      await page.goto('/#/deliverables?step=asis');
      await expect(page.getByTestId('dlv-field-problem')).toHaveValue('人が入力した成果物');
      await page.getByTestId('dlv-screen-draft').click();
      await expect(page.getByTestId('dlv-draft-mode')).toHaveAttribute('data-mode', 'live');
      await expect(page.getByTestId('dlv-draft-field-problem')).toContainText(diff ? '—' : '提案');
      await page.getByTestId('dlv-draft-apply').click();
      await expect(page.getByTestId('dlv-field-problem')).toHaveValue('人が入力した成果物');
    });
  }

  for (const lang of ['ja', 'en'] as const) {
    test(`token usage names every batch step and split call with its own reported counts (${lang})`, async ({ page }) => {
      await setupBatch(page, 'copilotSdk', undefined, 'internal', lang);
      const calls: { stage: string; input: number; output: number | null }[] = [];
      await page.route('**/relay/ai', async (route) => {
        const request = route.request().postDataJSON() as RelayRequest;
        if (!request.stage) throw new Error('Missing batch stage');
        const input = (calls.length + 1) * 101;
        const output = request.stage === 'brief-tobe' ? null : (calls.length + 1) * 13;
        calls.push({ stage: request.stage, input, output });
        await route.fulfill({ json: { text: answer(request), inputTokens: input, outputTokens: output } });
      });
      if (lang === 'ja') await openBatch(page);
      else await page.getByTestId('dlv-draft').click();
      await confirmBatch(page);
      await expect(page.getByTestId('dlv-batch-progress')).toContainText('22/22', { timeout: 110_000 });
      // FR-376: the task phase adds one row per task it asked Copilot about (tasks:<todo>).
      expect(calls.filter((call) => !call.stage.startsWith('tasks:') && !call.stage.startsWith('projectData:') && !call.stage.startsWith('decision:'))).toHaveLength(20);
      await expect(page.getByTestId('dlv-batch-tokens-row')).toHaveCount(calls.length);

      const unknown = lang === 'ja' ? '不明' : 'unknown';
      const num = (n: number | null) => n === null ? unknown : n.toLocaleString(lang === 'ja' ? 'ja-JP' : 'en-US');
      for (const { stage, input, output } of calls) {
        const row = page.locator(`[data-testid="dlv-batch-tokens-row"][data-step="${stage}"]`);
        const job = page.getByTestId(`dlv-batch-${stage.split(':')[0]}`);
        await expect(row.locator('th')).toContainText(await job.locator('strong').innerText());
        await expect(row.locator('td')).toHaveText([
          '1', num(input), num(output), num(output === null ? null : input + output),
        ]);
      }
      await expect(page.locator('[data-testid="dlv-batch-tokens-row"][data-step="fields-asis:fields"] th'))
        .toContainText(lang === 'ja' ? '成果物の各項目' : 'Deliverable fields');
      await expect(page.locator('[data-testid="dlv-batch-tokens-row"][data-step="fields-asis:tasks"] th'))
        .toContainText(lang === 'ja' ? 'タスク別の推奨案' : 'Task recommendations');
      await expect(page.getByTestId('dlv-batch-tokens-total').locator('td')).toHaveText([
        String(calls.length), num(calls.reduce((sum, call) => sum + call.input, 0)), unknown, unknown,
      ]);

      const scan = await new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0])
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .exclude('[data-tabster-dummy]').analyze();
      expect(scan.violations.map((violation) => ({ id: violation.id, targets: violation.nodes.map((node) => node.target) }))).toEqual([]);
      const dialog = page.getByTestId('dlv-batch-dialog');
      const table = page.getByTestId('dlv-batch-tokens');
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        const dialogBox = await dialog.boundingBox();
        const tableBox = await table.boundingBox();
        expect(tableBox!.x).toBeGreaterThanOrEqual(dialogBox!.x);
        expect(tableBox!.x + tableBox!.width).toBeLessThanOrEqual(dialogBox!.x + dialogBox!.width + 1);
        expect(await table.locator('th, td').evaluateAll((cells) =>
          cells.filter((cell) => cell.scrollWidth > cell.clientWidth + 1).map((cell) => cell.textContent))).toEqual([]);
      }
      await page.setViewportSize({ width: 1280, height: 720 });
      await dialog.getByRole('button', { name: lang === 'ja' ? '閉じる' : 'Close', exact: true }).click();
      await page.getByTestId('proj-export-all').click();
      await expect(page.getByTestId('proj-export-dialog')).toBeVisible();
      await expect(page.getByTestId('proj-export-tokens-table-row')).toHaveCount(calls.length + 1);
      await expect(page.getByTestId('proj-export-preview'))
        .toContainText(lang === 'ja' ? '成果物のドラフト作成' : 'Deliverable drafts');
      await expect(page.getByTestId('proj-export-tokens-table-total').locator('td')).toHaveText([
        String(calls.length), num(calls.reduce((sum, call) => sum + call.input, 0)), unknown, unknown,
      ]);
    });
  }

  test('D-41: runs to the end at any time, even after many calls today and with no interval', async ({ page }) => {
    const requests = await setupBatch(page, 'copilotSdk');
    const now = Date.now();
    const ledger = ['deliverableDraft', 'stepBrief', 'strategyOverview'].flatMap((use) =>
      Array.from({ length: 40 }, (_, i) => ({ at: new Date(now - i * 100).toISOString(), use, inputTokens: 1, outputTokens: 1, scope: 'demo' })));
    await seedDeviceData(page, { 'bas.ai.ledger': JSON.stringify(ledger) });
    await page.reload();
    await expect(page.locator('main#main')).toBeVisible();
    await openBatch(page);
    await confirmBatch(page);
    await expect(page.getByTestId('dlv-batch-progress')).toContainText('22/22', { timeout: 60_000 });
    await expect(page.getByTestId('dlv-batch-error')).toHaveCount(0);
    expect(requests).toHaveLength(20);
  });

  test('FR-376: every open task gets a checked draft; the person only edits or approves, and each value shows its data state', async ({ page }) => {
    await setupBatch(page, 'foundry');
    await openBatch(page);
    await confirmBatch(page);
    await expect(page.getByTestId('dlv-batch-progress')).toContainText('22/22', { timeout: 110_000 });
    await expect(page.getByTestId('dlv-batch-tasks-summary')).toContainText('件のタスクにドラフトを保存しました');
    // Nothing is applied by the batch: the sign-off still waits.
    let saved = JSON.parse((await deviceSnapshot(page)).records['bas.scope.demo.proj.deliverables']!.value!);
    expect(saved.signOffs['define-agree']).toBeUndefined();
    await page.getByTestId('dlv-batch-tasks-review').click();
    const review = page.getByTestId('dlv-td-review');
    await expect(review).toBeVisible();
    await expect(review.getByTestId('dlv-state-legend')).toContainText('規則による仮置き');
    await expect(page.getByTestId('dlv-td-row-define-agree')).toHaveAttribute('data-state', 'ready');
    const scan = await new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0])
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .exclude('[data-tabster-dummy]').analyze();
    expect(scan.violations.map((violation) => ({ id: violation.id, targets: violation.nodes.map((node) => node.target) }))).toEqual([]);

    // A sign-off record is edited to what the person confirmed, then approved: that is the sign-off.
    await page.getByTestId('dlv-td-row-review-define-agree').click();
    const dialog = page.getByTestId('dlv-td-dialog');
    await expect(dialog.getByTestId('dlv-td-verdict')).toContainText('承認すると、このタスクは完了します');
    await expect(dialog.getByTestId('dlv-td-signoff-note')).toContainText('Copilot は聞き取りや合意を行っていません');
    await expect(dialog.getByTestId('dlv-td-lines').locator('li').first()).toHaveAttribute('data-state', 'estimate');
    await dialog.getByTestId('dlv-td-edit-start').click();
    await dialog.getByTestId('dlv-td-edit-0-text').fill('2026-11-20 スポンサーと課題・範囲・成功の定義に合意');
    await expect(dialog.getByTestId('dlv-td-lines').locator('li').first()).toHaveAttribute('data-state', 'human');
    await dialog.getByTestId('dlv-td-approve').click();
    await expect(dialog.getByTestId('dlv-td-done')).toBeVisible();
    await dialog.getByTestId('dlv-td-close').click();
    saved = JSON.parse((await deviceSnapshot(page)).records['bas.scope.demo.proj.deliverables']!.value!);
    expect(saved.signOffs['define-agree']).toBeTruthy();
    expect(saved.recommendations['internal:define-agree'].approved.text).toContain('[人が入力] 2026-11-20 スポンサーと課題・範囲・成功の定義に合意');
    await expect(page.getByTestId('dlv-td-row-define-agree')).toHaveAttribute('data-state', 'done');

    // Approving the rest leaves no task that a draft could complete.
    await page.getByTestId('dlv-td-approve-all').click();
    await expect(page.getByTestId('dlv-td-review-message')).toContainText('件のドラフトを承認して保存しました');
    await expect(review.locator('li[data-state="ready"], li[data-state="viaOther"]')).toHaveCount(0);
    for (const id of ['asis-qualify', 'define-decision', 'define-agree', 'kpi-measure', 'plan-approve']) {
      await expect(page.getByTestId(`dlv-td-row-${id}`)).toHaveAttribute('data-state', 'done');
    }
    saved = JSON.parse((await deviceSnapshot(page)).records['bas.scope.demo.proj.deliverables']!.value!);
    expect(Object.keys(saved.qualifications ?? {}).length).toBeGreaterThan(0);
    expect(saved.docs.asis.problem.text).toBe('人が入力した成果物');
    expect(saved.signOffs['asis-field'].by).toBe('担当者');
    await page.getByTestId('dlv-td-review-close').click();
    await expect(page.getByTestId('dlv-td-state-define-agree').first()).toHaveAttribute('data-state', 'confirmed');
  });

  test('D-70: approves every draft from the task band, keeps human input, and reports what stays a draft', async ({ page }) => {
    await setupBatch(page, 'foundry');
    // Right after the all-step draft button.
    const actions = page.getByTestId('dlv-draft').locator('xpath=following-sibling::button[1]');
    await expect(actions).toHaveAttribute('data-testid', 'dlv-approve-all-drafts');
    await expect(page.getByTestId('dlv-approve-all-drafts')).toHaveText('全てのドラフトを承認');
    await openBatch(page);
    await confirmBatch(page);
    await expect(page.getByTestId('dlv-batch-progress')).toContainText('22/22', { timeout: 110_000 });
    await page.getByTestId('dlv-batch-dialog').getByRole('button', { name: '閉じる' }).click();
    await expect(page.getByTestId('dlv-batch-dialog')).toHaveCount(0);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByTestId('dlv-approve-all-drafts').click();
    const dialog = page.getByTestId('dlv-approve-all');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('dlv-approve-all-count-fields')).toHaveText('5');
    await expect(page.getByTestId('dlv-approve-all-count-brief')).toHaveText('5');
    await expect(page.getByTestId('dlv-approve-all-row-task')).toBeVisible();
    const scan = await new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0])
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .exclude('[data-tabster-dummy]').analyze();
    expect(scan.violations.map((violation) => ({ id: violation.id, targets: violation.nodes.map((node) => node.target) }))).toEqual([]);

    await page.getByTestId('dlv-approve-all-confirm').click();
    await expect(page.getByTestId('dlv-approve-all-result')).toContainText('件のドラフトを承認して保存しました', { timeout: 30_000 });
    const progress = (await page.getByTestId('dlv-approve-all-progress').textContent())!;
    const [before, after] = progress.match(/\d+/g)!.map(Number);
    expect(after).toBeGreaterThan(before!);
    // Drafts of tasks the other approvals completed stay drafts and are counted with their reason, not hidden.
    await expect(page.getByTestId('dlv-approve-all-row-task')).toContainText('この承認で別のドラフトにより完了した');
    await expect(page.getByTestId('dlv-approve-all-result')).not.toContainText('ドラフトのまま残したもの: 0 件');
    await expect(page.getByTestId('dlv-approve-all-confirm')).toHaveCount(0);

    const records = (await deviceSnapshot(page)).records;
    const saved = JSON.parse(records['bas.scope.demo.proj.deliverables']!.value!);
    expect(saved.docs.asis.problem.text).toBe('人が入力した成果物');
    expect(saved.signOffs['asis-field'].by).toBe('担当者');
    expect(Object.values(saved.recommendations as Record<string, { draft?: unknown }>).some((r) => r.draft)).toBe(false);
    const fieldDrafts = records['bas.scope.demo.proj.fieldDrafts']?.value;
    expect(fieldDrafts ? Object.keys(JSON.parse(fieldDrafts)) : []).toEqual([]);

    await page.getByTestId('dlv-approve-all-close').click();
    await page.getByTestId('dlv-approve-all-drafts').click();
    await expect(page.getByTestId('dlv-approve-all-confirm')).toBeDisabled();
  });

  test('D-44: a failure keeps completed drafts, the batch goes on, and retry runs only unfinished jobs', async ({ page }) => {
    const requests = await setupBatch(page, 'foundry', '[bas-proj:deliverable:tobe]');
    await openBatch(page);
    await confirmBatch(page);
    await expect(page.getByTestId('dlv-batch-progress')).toContainText('21/22', { timeout: 110_000 });
    await expect(page.getByTestId('dlv-batch-error')).toContainText('1 件を作成できませんでした');
    await expect(page.getByTestId('dlv-batch-failure-fields-tobe')).toContainText('実接続に失敗');
    await expect(page.getByTestId('dlv-batch-fields-asis')).toHaveAttribute('data-status', 'done');
    await expect(page.getByTestId('dlv-batch-fields-tobe')).toHaveAttribute('data-status', 'failed');
    await expect(page.getByTestId('dlv-batch-fields-kpi')).toHaveAttribute('data-status', 'done');
    await page.getByTestId('dlv-batch-generate').click();
    await expect(page.getByTestId('ai-live-confirm')).toHaveCount(0);
    await expect(page.getByTestId('dlv-batch-progress')).toContainText('22/22', { timeout: 110_000 });
    await expect(page.getByTestId('dlv-batch-error')).toHaveCount(0);
    expect(requests.filter((request) => request.prompt.includes('[bas-proj:deliverable:asis]'))).toHaveLength(2);
    expect(requests.filter((request) => request.prompt.includes('[bas-proj:deliverable:tobe]'))).toHaveLength(2);
  });

  test('D-44: an answer cut off at the output cap is retried split, then reported with its cause', async ({ page }) => {
    const requests = await setupBatch(page, 'foundry');
    await page.route('**/relay/ai', async (route) => {
      const request = route.request().postDataJSON() as RelayRequest;
      if (!request.prompt.includes('[bas-proj:deliverable:kpi]')) return route.fallback();
      requests.push(request);
      await route.fulfill({ status: 502, json: { error: 'outputLimit', inputTokens: 900, outputTokens: 32000, reasoningTokens: 32000 } });
    });
    await openBatch(page);
    await confirmBatch(page);
    await expect(page.getByTestId('dlv-batch-progress')).toContainText('21/22', { timeout: 110_000 });
    await expect(page.getByTestId('dlv-batch-failure-fields-kpi')).toContainText('出力上限');
    const kpi = requests.filter((request) => request.prompt.includes('[bas-proj:deliverable:kpi]'));
    expect(kpi).toHaveLength(2);
    expect(kpi[1]!.prompt).toContain('This call covers only the fields');
    expect(kpi[1]!.stage).toBe('fields-kpi:fields');
    const first = page.locator('[data-testid="dlv-batch-tokens-row"][data-step="fields-kpi"]');
    const retry = page.locator('[data-testid="dlv-batch-tokens-row"][data-step="fields-kpi:fields"]');
    await expect(first.locator('th')).toHaveText('KPI/OKR 定義: 成果物とタスク別の提案');
    await expect(retry.locator('th')).toContainText('KPI/OKR 定義: 成果物とタスク別の提案');
    await expect(retry.locator('th')).toContainText('成果物の各項目');
    await expect(first.locator('td')).toHaveText(['1', '900', '32,000', '32,900']);
    await expect(retry.locator('td')).toHaveText(['1', '900', '32,000', '32,900']);
  });

  test('shows the current split call, elapsed time and a wider responsive dialog', async ({ page }) => {
    await setupBatch(page, 'foundry');
    let releaseFields!: () => void;
    let releaseTasks!: () => void;
    const fields = new Promise<void>((resolve) => { releaseFields = resolve; });
    const tasks = new Promise<void>((resolve) => { releaseTasks = resolve; });
    await page.route('**/relay/ai', async (route) => {
      const request = route.request().postDataJSON() as RelayRequest;
      if (request.stage === 'fields-asis:fields') await fields;
      else if (request.stage === 'fields-asis:tasks') await tasks;
      else return route.fallback();
      await route.fulfill({ json: { text: answer(request), inputTokens: 100, outputTokens: 100 } }).catch(() => undefined);
    });
    try {
      await openBatch(page);
      const dialog = page.getByTestId('dlv-batch-dialog');
      const desktop = await dialog.boundingBox();
      expect(desktop!.width).toBeGreaterThan(1000);
      await confirmBatch(page);
      const current = page.getByTestId('dlv-batch-current');
      const progress = page.getByTestId('dlv-batch-current-progress');
      await expect(current).toContainText('現状分析: 成果物とタスク別の提案');
      await expect(progress).toHaveAttribute('data-activity', 'fields');
      await expect(progress).toContainText('成果物の各項目を作成しています');
      await expect(progress.getByTestId('dlv-batch-current-progress-detail')).toContainText('2 回のうち 1 回目');
      await expect(progress.getByTestId('dlv-batch-current-progress-status')).toContainText('この処理の開始から 0:02 経過', { timeout: 5000 });
      // Another draft can finish while both calls for the As-Is draft are still gated.
      await expect(page.getByTestId('dlv-batch-fields-tobe')).toHaveAttribute('data-status', 'done');
      await expect(page.getByTestId('dlv-batch-fields-asis')).toHaveAttribute('data-status', 'working');
      await expect(page.getByTestId('dlv-batch-tasks')).toHaveAttribute('data-status', 'pending');
      await expect(progress.getByTestId('dlv-batch-current-progress-bar')).toHaveAttribute('aria-valuetext', '3 段階中 1 段階完了');
      const scan = await new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0])
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .exclude('[data-tabster-dummy]').analyze();
      expect(scan.violations.map((violation) => ({ id: violation.id, targets: violation.nodes.map((node) => node.target) }))).toEqual([]);

      releaseFields();
      await expect(progress).toHaveAttribute('data-activity', 'tasks');
      await expect(progress).toContainText('タスク別の推奨案を作成しています');
      await expect(progress.getByTestId('dlv-batch-current-progress-detail')).toContainText('2 回のうち 2 回目');
      await expect(page.getByTestId('dlv-batch-tasks')).toHaveAttribute('data-status', 'pending');

      await page.setViewportSize({ width: 390, height: 844 });
      const mobile = await dialog.boundingBox();
      expect(mobile!.width).toBeGreaterThan(340);
      expect(mobile!.width).toBeLessThanOrEqual(358);
      await expect(page.getByTestId('dlv-batch-stop')).toBeVisible();
      await page.getByTestId('dlv-batch-stop').click();
      releaseTasks();
      await expect(page.getByTestId('dlv-batch-fields-asis')).toHaveAttribute('data-status', 'pending');
      await expect(current).toHaveCount(0);
      await expect(dialog).toContainText('実行を中断しました');
      const cancelled = page.locator('[data-testid="dlv-batch-tokens-row"][data-step="fields-asis:tasks"]');
      await expect(cancelled.locator('th')).toContainText('現状分析: 成果物とタスク別の提案');
      await expect(cancelled.locator('th')).toContainText('タスク別の推奨案');
      await expect(cancelled.locator('th')).toContainText('推定を含む');

      await page.getByTestId('dlv-batch-generate').click();
      await expect(page.getByTestId('dlv-batch-progress-bar')).toHaveAttribute('aria-valuenow', '1', { timeout: 110_000 });
      await expect(page.getByTestId('dlv-batch-progress-bar')).toHaveAttribute('aria-valuemax', '1');
    } finally {
      releaseFields();
      releaseTasks();
    }
  });

  test('stopping while a job is in flight preserves completed drafts', async ({ page }) => {
    const requests = await setupBatch(page, 'foundry');
    const release = await holdTobe(page);
    await openBatch(page);
    await confirmBatch(page);
    await expect(page.getByTestId('dlv-batch-fields-tobe')).toHaveAttribute('data-status', 'working', { timeout: 30_000 });
    await expect(page.getByTestId('dlv-batch-fields-asis')).toHaveAttribute('data-status', 'done');
    await page.getByTestId('dlv-batch-stop').click();
    release();
    await expect(page.getByTestId('dlv-batch-fields-tobe')).toHaveAttribute('data-status', 'pending');
    expect(requests.filter(({ stage }) => stage?.startsWith('fields-asis:'))).toHaveLength(2);
    await page.getByTestId('dlv-batch-fields-asis').getByRole('button', { name: 'この成果物のドラフトを確認' }).click();
    await expect(page.getByTestId('dlv-draft-mode')).toHaveAttribute('data-mode', 'live');
    const key = 'bas.scope.demo.proj.fieldDrafts';
    const current = JSON.parse((await deviceSnapshot(page)).records[key]!.value!);
    current['internal:asis'].fields.problem = '別の作業で更新';
    current['internal:asis'].at = '2026-11-10T00:00:00Z';
    await seedDeviceData(page, { [key]: JSON.stringify(current) });
    await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'bas.device.saved' })));
    await expect(page.getByTestId('dlv-draft-changed')).toBeVisible();
    await expect(page.getByTestId('dlv-draft-apply')).toBeDisabled();
    await expect(page.getByTestId('dlv-draft-discard')).toBeDisabled();
    await page.getByTestId('dlv-draft-dialog').getByRole('button', { name: '閉じる' }).click();
    await page.reload();
    await page.getByTestId('dlv-screen-draft').click();
    await expect(page.getByTestId('dlv-draft-field-problem')).toContainText('別の作業で更新');
  });

  test('stops rather than overwriting a draft changed in another device session', async ({ page }) => {
    await setupBatch(page, 'foundry');
    const release = await holdTobe(page);
    await openBatch(page);
    await confirmBatch(page);
    await expect(page.getByTestId('dlv-batch-fields-tobe')).toHaveAttribute('data-status', 'working', { timeout: 30_000 });
    await expect(page.getByTestId('dlv-batch-fields-asis')).toHaveAttribute('data-status', 'done');
    const key = 'bas.scope.demo.proj.fieldDrafts';
    const current = JSON.parse((await deviceSnapshot(page)).records[key]!.value!);
    current['internal:asis'].fields.problem = '別の作業で更新';
    await page.evaluate((changedKey) => {
      window.addEventListener('bas-device-change', (event) => {
        if (event instanceof CustomEvent && event.detail === changedKey) document.body.dataset.e2eDraftChanged = 'true';
      });
    }, key);
    await seedDeviceData(page, { [key]: JSON.stringify(current) });
    await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'bas.device.saved' })));
    await expect(page.locator('body')).toHaveAttribute('data-e2e-draft-changed', 'true');
    release();
    await expect(page.getByTestId('dlv-batch-error')).toContainText('変更されたため停止', { timeout: 30_000 });
    await expect(page.getByTestId('dlv-batch-generate')).toBeDisabled();
    const saved = JSON.parse((await deviceSnapshot(page)).records[key]!.value!);
    expect(saved['internal:asis'].fields.problem).toBe('別の作業で更新');
  });

  for (const changed of ['field', 'task'] as const) {
    test(`individual regeneration preserves a ${changed} draft changed while waiting for the model`, async ({ page }) => {
      await setupBatch(page, 'foundry');
      const fieldKey = 'bas.scope.demo.proj.fieldDrafts';
      const deliverableKey = 'bas.scope.demo.proj.deliverables';
      const taskKey = `internal:${STEP_DEFS.asis.todos[0]!.id}`;
      const draft = { 'internal:asis': { fields: { problem: '最初の下書き' }, lang: 'ja', at: '2026-11-09T00:00:00Z' } };
      await seedDeviceData(page, { [fieldKey]: JSON.stringify(draft) });
      await page.reload();

      let releaseResponse!: () => void;
      let notifyRequest!: () => void;
      const responseGate = new Promise<void>((resolve) => { releaseResponse = resolve; });
      const requestStarted = new Promise<void>((resolve) => { notifyRequest = resolve; });
      await page.route('**/relay/ai', async (route) => {
        const request = route.request().postDataJSON() as RelayRequest;
        notifyRequest();
        await responseGate;
        await route.fulfill({ json: { text: answer(request), inputTokens: 100, outputTokens: 100 } });
      });

      try {
        await page.getByTestId('dlv-screen-draft').click();
        await expect(page.getByTestId('dlv-draft-field-problem')).toContainText('最初の下書き');
        await page.getByTestId('dlv-draft-regenerate').click();
        await expect(page.getByTestId('ai-live-confirm')).toHaveCount(0);
        await requestStarted;

        const changedKey = changed === 'field' ? fieldKey : deliverableKey;
        await page.evaluate((key) => {
          window.addEventListener('bas-device-change', (event) => {
            if (event instanceof CustomEvent && event.detail === key) document.body.dataset.e2eDraftChanged = 'true';
          });
        }, changedKey);
        const deliverables = JSON.parse((await deviceSnapshot(page)).records[deliverableKey]!.value!);
        draft['internal:asis'].fields.problem = '別の作業で更新';
        draft['internal:asis'].at = '2026-11-10T00:00:00Z';
        deliverables.recommendations[taskKey].draft = { text: '別の作業で更新', mock: false, at: '2026-11-10T00:00:00Z' };
        await seedDeviceData(page, { [changedKey]: JSON.stringify(changed === 'field' ? draft : deliverables) });
        await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'bas.device.saved' })));
        await expect(page.locator('body')).toHaveAttribute('data-e2e-draft-changed', 'true');
        releaseResponse();

        await expect(page.getByTestId('dlv-draft-dialog')).toContainText('保存済みドラフトが別の操作で変更されました');
        const saved = JSON.parse((await deviceSnapshot(page)).records[changedKey]!.value!);
        const text = changed === 'field' ? saved['internal:asis'].fields.problem : saved.recommendations[taskKey].draft.text;
        expect(text).toBe('別の作業で更新');
      } finally {
        releaseResponse();
      }
    });
  }

  test('external-audience send excludes confidential and privately sourced data without a per-send prompt', async ({ page }) => {
    const requests = await setupBatch(page, 'foundry', undefined, 'external');
    await page.getByTestId('dlv-screen-draft').click();
    await page.getByTestId('dlv-draft-generate').click();
    await expect(page.getByTestId('ai-live-confirm')).toHaveCount(0);
    await expect.poll(() => requests.length).toBe(2);
    const sent = JSON.stringify(requests);
    for (const secret of ['熟練技能の継承', '技能伝承 Copilot', '現場インタビュー記録', 'cause-tacit-knowledge', 'src-interview']) {
      expect(sent).not.toContain(secret);
    }
  });

  for (const lang of ['ja', 'en'] as const) {
    test(`the all-step action fits on a narrow screen (${lang})`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await open(page, '/home', { lang });
      const button = page.getByTestId('dlv-draft');
      const box = await button.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(320);
      await button.click();
      await expect(page.getByTestId('dlv-batch-dialog')).toBeVisible();
    });
  }

  test('the batch dialog is localized in English', async ({ page }) => {
    await open(page, '/home', { lang: 'en' });
    await expect(page.getByTestId('dlv-draft')).toHaveText('Create drafts for all steps with Copilot');
    await page.getByTestId('dlv-draft').click();
    await expect(page.getByRole('dialog', { name: 'Create drafts for all steps and analysis data' })).toBeVisible();
    expect(await visibleTextExcludingOtherLang(page, 'en')).not.toMatch(JAPANESE);
  });
});
