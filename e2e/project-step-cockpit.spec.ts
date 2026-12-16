import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { JAPANESE, expandStepGroup, open, scan, seedDeviceData, visibleTextExcludingOtherLang, type Lang } from './helpers.ts';
import { samplePack } from '../src/data/sample.ts';

const STEPS = ['asis', 'tobe', 'kpi', 'solution', 'deliverable'] as const;
const FIGURES = { asis: 'step-dash-chart-matrix', tobe: 'step-dash-chart-top', kpi: 'step-dash-chart-quality', solution: 'ck-ladder', deliverable: 'step-dash-chart-gantt' } as const;
const SHOTS = process.env.BAS_SHOTS;

async function openPlanTools(page: Page) {
  await page.getByTestId('ck-plan-tools').locator('summary').first().click();
}

async function go(page: Page, route: string, lang: Lang = 'ja', audience: 'internal' | 'external' = 'internal') {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('bas.e2e.ck')) return;
    sessionStorage.setItem('bas.e2e.ck', '1');
    localStorage.setItem('bas.proj.ui', JSON.stringify({ state: { editor: 'E2E', editMode: true, lens: 'business', analysisLayout: 'split', firstRunDone: true, todoCollapsed: true }, version: 1 }));
  });
  await open(page, route, { lang, audience });
}

test.describe('FR-378 step decision view', () => {
  test('the refreshed demo simulates fictional assumptions without replacing saved strategy', async ({ page }) => {
    await go(page, '/step?step=tobe&view=outcomes&sim=kpi&simStep=kpi');
    await expect(page.getByTestId('ck-wi-kpi-effect')).toBeVisible();
    await expect(page.getByTestId('ck-wi-kpi-nosim')).toHaveCount(0);

    await seedDeviceData(page, {
      'bas.scope.demo.proj.strategy': JSON.stringify({ types: {}, contributions: [], sections: {} }),
    });
    await page.reload();
    await expect(page.getByTestId('ck-wi-kpi-nosim')).toBeVisible();
    await expect(page.getByTestId('ck-wi-kpi-effect')).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('ck-wi-kpi-nosim')).toBeVisible();
  });

  test('FR-387 includes an unapproved structured task draft as a project-wide source', async ({ page }) => {
    await go(page, '/step?step=deliverable');
    await seedDeviceData(page, {
      'bas.scope.demo.proj.taskDrafts': JSON.stringify({
        'internal:asis-doc': {
          todoId: 'asis-doc', step: 'asis', lang: 'ja', at: '2026-11-29T00:00:00Z',
          ops: [{ op: 'field', step: 'asis', field: 'problem', text: '検討中の業務要求メモ' }],
          states: { 0: 'provisional' }, rationale: '未検証の検討案', notice: '出典の確認が必要',
        },
      }),
    });
    await page.reload();
    await openPlanTools(page);
    const doc = page.getByTestId('ck-doc-sol-demand-planning');
    await doc.getByText('内容を確認する').click();
    const preview = doc.getByTestId('ck-doc-preview-sol-demand-planning');
    await expect(preview).toContainText('未承認の変更案');
    await expect(preview).toContainText('未検証の検討案');
    await expect(preview).toContainText('検討中の業務要求メモ');
    await expect(preview).toContainText('出典の確認が必要');
  });

  test('FR-387 withholds an external document whose solution uses an internal source', async ({ page }) => {
    await go(page, '/step?step=deliverable', 'ja', 'external');
    const solution = samplePack.entities.find((entity) => entity.kind === 'solution' && entity.id === 'sol-demand-planning');
    expect(solution).toBeDefined();
    await seedDeviceData(page, {
      'bas.scope.demo.pack.edits': JSON.stringify({ upserts: [{ ...solution, sourceIds: ['src-interview'] }], deleted: [], regions: [] }),
    });
    await page.reload();
    await openPlanTools(page);
    await expect(page.getByTestId('ck-artifact')).toHaveCount(0);
    await expect(page.getByTestId('ck-insight')).toHaveCount(0);
    await expect(page.getByTestId('ck-doc-withheld')).toContainText('共有可能と確認できない');
    await expect(page.getByTestId('ck-doc-sol-demand-planning')).toHaveCount(0);
    await expect(page.getByTestId('ck-doc-save-all')).toBeVisible();
  });

  test('each step leads with the question and one decision figure; evidence and advanced tools stay closed', async ({ page }) => {
    await go(page, '/home');
    const stepper = page.getByTestId('proj-stepper');
    for (const step of STEPS) {
      await stepper.locator(`[data-step="${step}"]`).click();
      const dash = page.getByTestId('step-dash');
      await expect(dash).toHaveAttribute('data-step', step);
      await expect(dash).toHaveAttribute('data-view', 'decision');
      await expect(page.getByTestId('ck-question')).toBeVisible();
      await expect(page.getByTestId('ck-answer')).not.toBeEmpty();
      const figure = page.getByTestId('ck-data').getByTestId(FIGURES[step]);
      await expect(figure.or(page.getByTestId(`${FIGURES[step]}-empty`))).toBeVisible();
      await expect(page.getByTestId('ck-insight-generate')).toBeHidden();
      await expect(page.getByTestId('ck-artifact')).toBeVisible();
      if (step === 'deliverable') await expect(page.getByTestId('ck-plan')).toBeHidden();
      if (step === 'solution') await expect(page.getByTestId('sol-proposals')).toBeHidden();
      await expect(page.getByTestId('simulation-link')).toHaveAttribute('href', /#\/step\?.*view=outcomes/);
      // The detail panels are not shown in the decision view.
      await expect(page.getByTestId('step-dash-tiles')).toHaveCount(0);
      await expect(page.getByTestId('strategy-panel')).toHaveCount(0);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/cockpit-${step}.png`, fullPage: true });
      expect(await scan(page), step).toEqual([]);
    }
    await page.getByTestId('step-dash-view-details').click();
    await expect(page.getByTestId('step-dash')).toHaveAttribute('data-view', 'details');
    await expandStepGroup(page, 'deliverable', 'handoff');
    await expect(page.getByTestId('step-dash-tiles')).toBeVisible();
    await expect(page).toHaveURL(/view=details/);
  });

  test('a new Project can record and save each step’s essentials and Copilot cannot apply its questions', async ({ page }) => {
    // Targets without an imported pack inherit the template's base data.
    await page.route('**/data/pack.json', (route) => route.fulfill({ json: {
      packId: 'empty-e2e', company: samplePack.company, entities: [], regions: [], flows: [], isSample: false,
    } }));
    await go(page, '/projects');
    await page.getByTestId('proj-company-name').fill('記録を確かめる会社');
    await page.getByRole('button', { name: '登録', exact: true }).click();
    await page.getByTestId('proj-project-name-記録を確かめる会社').fill('判断の検証');
    await page.getByRole('button', { name: 'Project を作成' }).click();
    await page.getByTestId('proj-target-menu').click();
    await page.getByRole('menuitemradio', { name: '判断の検証' }).click();
    const stepper = page.getByTestId('proj-stepper');
    const first = { asis: 'problem', tobe: 'vision', kpi: 'formula', solution: 'options', deliverable: 'ask' };
    for (const step of STEPS) {
      await stepper.locator(`[data-step="${step}"]`).click();
      const empty = step === 'solution' ? 'ladder-empty' : `${FIGURES[step]}-empty`;
      await expect(page.getByTestId('ck-data').getByTestId(empty)).toBeVisible();
      const artifact = page.getByTestId('ck-artifact');
      const save = artifact.getByTestId('ck-artifact-save');
      await expect(save).toBeDisabled();
      await artifact.getByTestId('ck-artifact-draft').click();
      await expect(page.getByTestId('dlv-draft-dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const memo = `現場確認用メモ ${step}`;
      const input = artifact.getByTestId(`dlv-field-${first[step]}`);
      await input.fill(memo);
      const insight = page.getByTestId('ck-insight');
      await insight.locator('summary').click();
      await insight.getByTestId('ck-insight-generate').click();
      await expect(insight.getByTestId('ck-insight-result')).toHaveAttribute('data-mode', 'mock');
      await expect(insight.getByRole('heading', { name: '確認のための仮説・問い' })).toBeVisible();
      await expect(insight.getByRole('button')).toHaveCount(1);
      await expect(input).toHaveValue(memo);
      await expect(artifact.getByTestId('ck-artifact-count')).toContainText('1 /');
      await artifact.getByTestId('ck-artifact-preview').click();
      const preview = page.getByTestId('ck-artifact-preview-dialog');
      const text = await preview.locator('pre').textContent();
      expect(text).toContain(memo);
      expect(text).toContain('未記入・未確認');
      const downloaded = page.waitForEvent('download');
      await preview.getByRole('button', { name: 'このファイルを保存' }).click();
      const file = await downloaded;
      const markdown = await readFile(await file.path(), 'utf8');
      expect(markdown).toBe(text);
      expect(markdown).not.toContain('確認のための仮説・問い');
      await preview.getByRole('button', { name: '閉じる' }).click();
      await page.getByTestId('step-dash-open').click();
      await expect(page.getByTestId('dlv-fields').getByTestId(`dlv-field-${first[step]}`)).toHaveValue(memo);
    }
    await page.getByTestId('dlv-export').click();
    const documentPreview = page.getByTestId('dlv-step-preview');
    await expect(documentPreview.locator('pre')).toContainText('現場確認用メモ deliverable');
    await documentPreview.getByRole('button', { name: '閉じる' }).click();
    await page.reload();
    await expect(page.getByTestId('dlv-fields').getByTestId('dlv-field-ask')).toHaveValue('現場確認用メモ deliverable');
  });

  test('Copilot questions use shareable data without sending or changing the person’s notes', async ({ page }) => {
    await page.route('**/relay/status', (route) => route.fulfill({ json: {
      secrets: { foundryKey: true }, connection: { endpoint: 'https://test.invalid', deployment: 'fixture', apiVersion: '2024-10-21' },
      connectionVerifiedAt: '2026-01-01T00:00:00Z',
    } }));
    await page.route('**/relay/ai', async (route) => {
      const request = route.request().postDataJSON() as { prompt: string };
      expect(request.prompt).toContain('[bas-proj:stepBrief:asis]');
      expect(request.prompt).toContain('MODE: DECISION REVIEW.');
      expect(request.prompt).toContain('Long order-to-ship lead time');
      expect(request.prompt).not.toContain('Private manager note');
      expect(request.prompt).not.toContain('Shop-floor interview notes');
      expect(request.prompt).not.toContain('Inconsistent visual inspection');
      await route.fulfill({ json: { text: [
        '### Answer\nWhat else could explain the delay?',
        '### Findings\n- Does the delay only occur at one site?',
        '### Actions\n- Compare the original order and shipping timestamps across sites.',
      ].join('\n'), inputTokens: 50, outputTokens: 70 } });
    });
    await go(page, '/step?step=asis', 'en');
    await seedDeviceData(page, { 'bas.ai.settings': JSON.stringify({ state: { provider: 'foundry', liveEnabled: true, sendConsent: true, authMethod: 'apiKey' }, version: 1 }) });
    await page.reload();
    const artifact = page.getByTestId('ck-artifact');
    const note = artifact.getByTestId('dlv-field-problem');
    await note.fill('Private manager note');
    const insight = page.getByTestId('ck-insight');
    await insight.locator('summary').click();
    await insight.getByTestId('ck-insight-generate').click();
    await expect(insight.getByTestId('ck-insight-result')).toHaveAttribute('data-mode', 'live');
    await expect(insight).toContainText('Compare the original order and shipping timestamps across sites.');
    await expect(insight.getByRole('button')).toHaveCount(1);
    await expect(note).toHaveValue('Private manager note');
    await expect(artifact.getByTestId('dlv-field-evidence')).toBeEmpty();
  });

  test('the measurement step shows recorded objectives even before measures are linked', async ({ page }) => {
    await go(page, '/step?step=kpi', 'en');
    await seedDeviceData(page, {
      'bas.scope.demo.proj.kpi': JSON.stringify({ kpis: [], okrs: [{
        id: 'reduce-delays', objective: 'Reduce shipping delays', keyResults: [],
      }] }),
    });
    await page.reload();
    await expect(page.getByTestId('ck-answer')).toContainText('Objectives are recorded');
    const figure = page.getByTestId('ck-data');
    await expect(figure.getByRole('table').getByRole('rowheader', { name: 'Reduce shipping delays' })).toBeVisible();
    await expect(figure.getByTestId('step-dash-chart-quality-empty')).toHaveCount(0);
    await expect(page.getByTestId('ck-next-input')).toHaveAttribute('href', /#\/analysis\?tab=kpi/);
  });

  for (const [lang, label] of [['ja', '影響度（上ほど高い）'], ['en', 'Impact (higher up)']] as const) {
    test(`priority matrix impact label reads upright in ${lang}`, async ({ page }) => {
      await go(page, '/step?step=asis', lang);
      const chart = page.getByTestId('ck-data').getByTestId('step-dash-chart-matrix');
      const axis = chart.locator('.step-chart-matrix-axis.is-y');
      const grid = chart.locator('.step-chart-matrix-grid');
      await expect(axis).toHaveText(label);
      for (const width of [1440, 600]) {
        await page.setViewportSize({ width, height: 1000 });
        await expect(axis).toBeVisible();
        await expect(axis).toHaveCSS('writing-mode', 'vertical-rl');
        await expect(axis).toHaveCSS('transform', 'none');
        const axisBox = await axis.boundingBox();
        const gridBox = await grid.boundingBox();
        expect(axisBox).not.toBeNull();
        expect(gridBox).not.toBeNull();
        expect(axisBox!.x + axisBox!.width).toBeLessThan(gridBox!.x);
        expect(axisBox!.height).toBeGreaterThan(axisBox!.width);
      }

      await page.goto('/#/step?step=asis&view=details');
      const detailAxis = page.getByTestId('step-dash-matrix').locator('.step-chart-matrix-axis.is-y');
      await expect(detailAxis).toHaveText(label);
      await expect(detailAxis).toHaveCSS('writing-mode', 'vertical-rl');
      await expect(detailAxis).toHaveCSS('transform', 'none');
    });
  }

  test('the issue what-if re-ranks against the baseline, saves and compares scenarios, and resets', async ({ page }) => {
    await go(page, '/step?step=asis');
    await page.getByTestId('simulation-link').click();
    const wi = page.getByTestId('ck-wi-issue');
    const headline = wi.getByTestId('ck-wi-issue-headline');
    const before = await headline.getAttribute('data-top');
    expect(before).toBeTruthy();
    // Rescore the current first place: execution 1 and value 1 push it down.
    await wi.getByTestId('ck-wi-issue-item-select').selectOption(before!);
    await wi.getByTestId('ck-wi-issue-score-value').selectOption('1');
    await wi.getByTestId('ck-wi-issue-score-execution').selectOption('1');
    await wi.getByTestId('ck-wi-issue-score-size').selectOption('5');
    await expect(headline).not.toHaveAttribute('data-top', before!);
    const row = wi.locator(`.ck-rank-row[data-id="${before}"]`);
    await expect(row.locator('.ck-delta')).toHaveClass(/is-down/);
    await expect(row).toContainText('変更');
    await wi.getByTestId('ck-wi-issue-save').click();
    await wi.getByTestId('ck-wi-issue-preset-speed').click();
    await expect(wi.getByTestId('ck-wi-issue-preset-speed')).toHaveAttribute('aria-pressed', 'true');
    await wi.getByTestId('ck-wi-issue-tab-compare').click();
    const cmp = wi.getByTestId('ck-wi-issue-compare');
    await expect(cmp.locator('th', { hasText: 'シナリオ A' })).toBeVisible();
    await wi.getByTestId('ck-wi-issue-tab-sensitivity').click();
    await expect(wi.getByTestId('ck-wi-issue-tool-sensitivity').locator('.ck-rank-row')).toHaveCount(6);
    await wi.getByTestId('ck-wi-issue-tab-stability').click();
    await expect(wi.getByTestId('ck-wi-issue-stab-rows')).toBeVisible();
    // The scenario is kept across a reload (project data).
    await page.reload();
    await expect(page.getByTestId('ck-wi-issue-preset-speed')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('ck-wi-issue-reset').click();
    await expect(page.getByTestId('ck-wi-issue-headline')).toHaveAttribute('data-top', before!);
    expect(await scan(page, '[data-testid="ck-wi-issue"]')).toEqual([]);
  });

  test('a budget cap funds the best combination and the frontier shows the trade-off', async ({ page }) => {
    await go(page, '/step?step=solution');
    await page.getByTestId('simulation-link').click();
    const wi = page.getByTestId('ck-wi-solution');
    await expect(wi.getByTestId('ck-wi-solution-stat-funded')).toContainText('6 / 6');
    await wi.getByTestId('ck-wi-solution-budget').fill('60');
    await expect(wi.getByTestId('ck-wi-solution-stat-funded')).not.toContainText('6 / 6');
    await expect(wi.getByTestId('ck-wi-solution-stat-cost')).toContainText('60');
    await wi.getByTestId('ck-wi-solution-tab-frontier').click();
    await expect(wi.getByTestId('ck-wi-solution-tool-frontier').locator('.ck-rank-row')).toHaveCount(11);
    await expect(wi.locator('.ck-rank-row.is-mark')).toHaveCount(1);
  });

  test('the KPI what-if moves the required pace with target and deadline', async ({ page }) => {
    await go(page, '/step?step=kpi');
    await seedDeviceData(page, {
      'bas.scope.demo.proj.strategy': JSON.stringify({ types: {}, contributions: [], sections: {} }),
    });
    await page.reload();
    await page.getByTestId('simulation-link').click();
    const wi = page.getByTestId('ck-wi-kpi');
    await expect(wi.getByTestId('ck-wi-kpi-rows').locator('.ck-rank-row').first()).toBeVisible();
    const slider = wi.getByTestId('ck-wi-kpi-deadline');
    await slider.focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await expect(wi.getByTestId('ck-wi-kpi-headline')).toContainText('この条件で');
    await expect(wi.getByTestId('ck-wi-kpi-reset')).toBeEnabled();
  });

  test('the last step lists the kinds of action, builds the plan and saves the requirements into the project folder', async ({ page }) => {
    await go(page, '/step?step=deliverable');
    await openPlanTools(page);
    const list = page.getByTestId('ck-solutions');
    const types = list.getByTestId('ck-sol-types-sol-demand-planning');
    for (const type of ['dataPipeline', 'analytics', 'mlModel', 'change']) await expect(types.locator(`[data-type="${type}"]`)).toBeVisible();
    await expect(list.getByTestId('ck-sol-types-sol-knowledge-copilot').locator('[data-type="copilotPrompt"]')).toBeVisible();
    // Add an AI agent to the demand-planning solution.
    await list.getByTestId('ck-sol-edit-sol-demand-planning').click();
    await list.getByTestId('ck-sol-type-sol-demand-planning-agent').check();
    await expect(types.locator('[data-type="agent"]')).toBeVisible();
    // Plan with two lanes: the what-if's item cap.
    await page.getByTestId('simulation-link').click();
    await page.getByTestId('ck-wi-solution-max').fill('2');
    await page.getByTestId('ck-wi-solution-max').press('Tab');
    await page.getByTestId('ck-wi-solution-use').click();
    await page.getByRole('link', { name: 'ステップの判断画面に戻る' }).click();
    await openPlanTools(page);
    // Add the demand-planning solution to the plan by hand.
    await list.getByTestId('ck-sol-include-sol-demand-planning').check();
    await expect(list.locator('[data-solution="sol-demand-planning"]')).toHaveAttribute('data-in-plan', 'true');
    const plan = page.getByTestId('ck-plan');
    await expect(plan.getByTestId('ck-plan-rows').locator('.ck-rank-row').first()).toBeVisible();
    const analytics = plan.locator('.ck-rank-row[data-key="sol-demand-planning:analytics"]');
    const pipeline = plan.locator('.ck-rank-row[data-key="sol-demand-planning:dataPipeline"]');
    expect(Number(await analytics.getAttribute('data-start'))).toBe(Number(await pipeline.getAttribute('data-end')));
    // Save the requirements definition of the demand-planning solution.
    const doc = plan.getByTestId('ck-doc-sol-demand-planning');
    await expect(doc.getByTestId('ck-doc-file-sol-demand-planning')).toHaveText('需要予測と生産計画の最適化-Production-Requirements-Definision.md');
    await doc.getByTestId('ck-doc-save-sol-demand-planning').click();
    await expect(plan.getByTestId('ck-doc-message')).toContainText('Production-Requirements-Definision.md');
    const path = (await doc.getByTestId('ck-doc-path-sol-demand-planning').textContent())!;
    try {
      expect(existsSync(path)).toBe(true);
      const md = readFileSync(path, 'utf8');
      expect(md).toContain('# 需要予測と生産計画の最適化 — 本番開発の要求定義書');
      expect(md).toContain('エージェントのループを持つ AI エージェントの開発');
      expect(md).toContain('【要記入】');
      // Saving again asks before replacing the file.
      await doc.getByTestId('ck-doc-save-sol-demand-planning').click();
      await expect(page.getByTestId('ck-doc-exists')).toBeVisible();
      await page.getByTestId('ck-doc-exists').getByRole('button', { name: '上書きする' }).click();
      await expect(plan.getByTestId('ck-doc-message')).toContainText('1 件を保存しました');
      expect(await scan(page)).toEqual([]);
    } finally {
      rmSync(dirname(path), { recursive: true, force: true });
    }
  });

  test('English decision views fit a narrow screen, contain no Japanese and pass axe', async ({ page }) => {
    await go(page, '/home', 'en');
    await page.setViewportSize({ width: 390, height: 900 });
    for (const step of STEPS) {
      await page.goto(`/#/step?step=${step}`);
      await expect(page.getByTestId('ck-question')).toBeVisible();
      const bounds = await page.getByTestId('ck-data').boundingBox();
      expect(bounds!.x + bounds!.width, step).toBeLessThanOrEqual(391);
      const text = await visibleTextExcludingOtherLang(page, 'en');
      expect(text.match(new RegExp(`.{0,40}${JAPANESE.source}.{0,20}`, 'g')), step).toBeNull();
      expect(await scan(page), step).toEqual([]);
    }
  });
});
