import { expect, test, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { open, scan, seedDeviceData } from './helpers.ts';
import { samplePack } from '../src/data/sample.ts';
import { emptyStrategy, setSolutionType } from '../src/modules/project/strategy.ts';

/** Stands in for the browser's save dialogs and records what would be written. */
async function stubPickers(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown> & { __saved: { name: string; text: string }[] };
    w.__saved = [];
    const writable = (name: string) => ({ write: async (b: Blob) => { w.__saved.push({ name, text: await b.text() }); }, close: async () => {} });
    w.showSaveFilePicker = async (o: { suggestedName: string }) => ({ createWritable: async () => writable(o.suggestedName) });
    w.showDirectoryPicker = async () => {
      const dir = (prefix: string): unknown => ({
        getDirectoryHandle: async (name: string) => dir(`${prefix}${name}/`),
        getFileHandle: async (name: string) => ({ createWritable: async () => writable(`${prefix}${name}`) }),
      });
      return dir('');
    };
  });
}
const saved = (page: Page) => page.evaluate(() => (window as unknown as { __saved: { name: string; text: string }[] }).__saved);

test.describe('FR-401 business analysis decision package', () => {
  test('step 5 shows the whole package and saves rich HTML, Markdown, the prompt and all three to a chosen place', async ({ page }) => {
    await stubPickers(page);
    await open(page, '/deliverables?step=deliverable');
    const panel = page.getByTestId('dlv-pkg');
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId('dlv-pkg-summary')).toContainText('11 文書');
    await expect(panel.locator('.dlv-pkg-doc')).toHaveCount(11);
    await expect(panel.getByTestId('dlv-pkg-quality')).toBeHidden();
    await panel.getByText('文書をどう確認したか見る', { exact: true }).click();
    await expect(panel.getByTestId('dlv-pkg-quality')).toContainText('事実性');
    await panel.getByText('文書をどう確認したか見る', { exact: true }).click();
    await expect(panel).toContainText('保存する場所とファイル名を選べます');

    await panel.getByTestId('dlv-pkg-save-html').click();
    await expect(panel.getByTestId('dlv-pkg-status')).toContainText('を保存しました');
    await panel.getByTestId('dlv-pkg-save-md').click();
    await panel.getByTestId('dlv-pkg-save-prompt').click();
    await expect.poll(async () => (await saved(page)).length).toBe(3);
    const [html, md, prompt] = await saved(page);
    expect(html!.name).toMatch(/業務分析ドキュメント-\d{4}-\d{2}-\d{2}\.html$/);
    expect(html!.text).toMatch(/^<!doctype html>/);
    expect(html!.text).toContain('施策の組み合わせと投資判断の資料<small class="term-note">（ビジネスケース）</small>');
    expect(md!.text).toContain('## 付録 A 追跡マトリクス');
    expect(prompt!.text).toContain('# 未記入項目');

    await panel.getByTestId('dlv-pkg-save-folder').click();
    await expect.poll(async () => (await saved(page)).length).toBe(6);
    expect((await saved(page)).slice(3).map((f) => f.name.split('.').pop())).toEqual(['html', 'md', 'txt']);
    expect(await scan(page, '[data-testid="dlv-pkg"]')).toEqual([]);
  });

  test('step 1 shows the documents it feeds and links each open item to where it is entered', async ({ page }) => {
    await open(page, '/deliverables?step=asis', { lang: 'en' });
    const panel = page.getByTestId('dlv-pkg');
    const inventory = panel.getByTestId('dlv-pkg-doc-processInventory');
    const scope = panel.getByTestId('dlv-pkg-doc-scopeMethod');
    await expect(panel.locator('.dlv-pkg-doc')).toHaveCount(4);
    await expect(inventory).toContainText('Business Process Inventory');
    await expect(scope.getByText(/Raw material to collect/).first()).toBeHidden();
    await scope.getByText('See the question and any missing evidence', { exact: true }).click();
    await expect(scope.getByText(/Raw material to collect/).first()).toBeVisible();
    await inventory.getByText('See the question and any missing evidence', { exact: true }).click();
    await inventory.getByRole('link').first().click();
    await expect(page).toHaveURL(/#\/(data|process|bizanalysis)/);
  });

  test('without a save dialog the file is downloaded', async ({ page }) => {
    await page.addInitScript(() => { (window as unknown as Record<string, unknown>).showSaveFilePicker = undefined; });
    await open(page, '/deliverables?step=deliverable', { lang: 'en' });
    const panel = page.getByTestId('dlv-pkg');
    await expect(panel).toContainText('files go to the download folder');
    const download = page.waitForEvent('download');
    await panel.getByTestId('dlv-pkg-save-md').click();
    expect((await download).suggestedFilename()).toMatch(/business-analysis-\d{4}-\d{2}-\d{2}\.md$/);
    await expect(panel.getByTestId('dlv-pkg-status')).toContainText('Downloaded');
  });

  test('the Project pack screen offers the business analysis supplement prompt', async ({ page }) => {
    await open(page, '/data');
    await expect(page.getByTestId('pack-supplement-copy')).toBeVisible();
    await page.getByTestId('pack-prompt').getByText('業務分析の追加取得プロンプトを表示').click();
    await expect(page.getByTestId('pack-supplement-text')).toHaveValue(/extensions\.businessAnalysis/);
  });

  test('the saved decision is shared with the offline report; assumptions recalculate and only the recorded software choice has a PRD', async ({ page }, testInfo) => {
    const option = samplePack.entities.find((e) => e.kind === 'solution' && e.issueIds.includes('issue-lead-time'));
    if (option?.kind !== 'solution' || option.costJpy === undefined || option.annualBenefitJpy === undefined) throw new Error('Sample has no priced option for the lead time issue');
    const annual = option.annualBenefitJpy;
    const cost = option.costJpy;
    await stubPickers(page);
    await open(page, '/decision', { lang: 'en' });
    await seedDeviceData(page, {
      'bas.scope.demo.proj.strategy': JSON.stringify(setSolutionType(emptyStrategy(), option.id, 'digital', 'Reviewer', '2026-12-15')),
    });
    await page.reload();
    const screen = page.getByTestId('decision-screen');
    await screen.getByLabel('Issue to decide on').selectOption('issue-lead-time');
    await expect(screen.getByText('Keep things as they are', { exact: true }).first()).toBeVisible();
    await screen.getByText('Enter the decision information', { exact: true }).click();
    const subject = 'Fund the pilot, or keep the current process?';
    await screen.getByLabel('What to decide today').fill(subject);
    await screen.getByLabel('What to decide today').press('Tab');
    await screen.getByLabel('Recorded choice').selectOption(`solution:${option.id}`);
    await screen.getByRole('button', { name: 'Record the chosen option' }).click();
    await screen.locator('summary').filter({ hasText: 'Enter each option’s gains and trade-offs' }).click();
    const scenario = 'The lending team loses capacity; the receiving line ships sooner.';
    const alternative = screen.getByRole('group', { name: option.name.en });
    const resources = alternative.getByLabel('Staff and budget needed; impact on both sides of any transfer');
    await resources.fill(scenario);
    await resources.press('Tab');
    await page.reload();
    await expect(screen.locator('.decision-answer').first()).toHaveText(subject);
    const lens = screen.getByLabel('View as');
    await lens.selectOption('headquarters');
    await expect(screen.locator('.decision-options > li > p').filter({ hasText: scenario })).toBeVisible();
    await lens.scrollIntoViewIfNeeded();
    expect(await scan(page, '[data-testid="decision-screen"]')).toEqual([]);

    await screen.getByRole('link', { name: 'Open the business analysis report' }).click();
    const panel = page.getByTestId('dlv-pkg');
    await page.setViewportSize({ width: 390, height: 844 });
    await panel.getByTestId('dlv-pkg-preview').click();
    const preview = page.getByTestId('dlv-pkg-preview-dialog');
    const frame = preview.getByTestId('dlv-preview-frame').contentFrame();
    const net = frame.locator('#decision-simulation-table').getByRole('row').filter({ hasText: option.name.en }).locator('[data-net]');
    const money = (x: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'JPY', maximumFractionDigits: 0 }).format(x);
    await expect(frame.getByText(subject, { exact: true })).toBeVisible();
    await expect(preview.getByRole('alert')).toHaveCount(0);
    expect(await preview.evaluate((dialog) => dialog.scrollWidth)).toBeLessThan(390);
    await expect(preview.getByTestId('dlv-preview-frame')).toHaveAttribute('sandbox', 'allow-same-origin');
    await expect(frame.locator('a[href]:not([href^="#"])')).toHaveCount(0);
    await frame.getByLabel('View as').selectOption('headquarters');
    await expect(frame.getByText(scenario, { exact: true }).first()).toBeVisible();
    await frame.getByText('Test different assumptions', { exact: true }).click();
    await frame.locator('input[name=years]').fill('2');
    await frame.locator('input[name=benefit]').fill('50');
    await expect(net).toHaveText(money(annual - cost));
    await frame.getByText('Analysis, sources and trace links', { exact: true }).click();
    await frame.locator('nav a[href="#doc-asIsPerformance"]').click();
    await expect(frame.locator('#doc-asIsPerformance')).toBeFocused();
    expect(await saved(page)).toEqual([]);
    await preview.getByRole('button', { name: 'Save this file' }).click();
    await expect.poll(async () => (await saved(page)).length).toBe(1);
    await preview.getByLabel('File to preview').selectOption('prd');
    const prdPreview = await preview.locator('pre').textContent();
    expect(prdPreview).toContain(subject);
    await preview.getByRole('button', { name: 'Save this file' }).click();
    await expect.poll(async () => (await saved(page)).length).toBe(2);
    const [html, prd] = await saved(page);
    expect(prd?.name).toBe('product-requirements.md');
    expect(prd?.text).toBe(prdPreview);
    expect(prd?.text).toContain(option.name.en);
    const reportPath = testInfo.outputPath('business-analysis.html');
    await writeFile(reportPath, html!.text, 'utf8');
    const report = await page.context().newPage();
    await report.context().setOffline(true);
    await report.goto(pathToFileURL(reportPath).href);
    await expect(report.getByText(subject, { exact: true })).toBeVisible();
    expect(await report.locator('.decision-grid h3').allTextContents()).toEqual([
      'What to decide today', 'Recommendation and why', 'Compare with keeping things as they are', 'When to revisit the decision',
    ]);
    await expect(report.getByText('Analysis, sources and trace links', { exact: true })).toBeVisible();
    await expect(report.locator('.report-annex')).not.toHaveAttribute('open');
    await report.getByLabel('View as').selectOption('headquarters');
    await expect(report.getByText(scenario, { exact: true }).first()).toBeVisible();
    await report.getByText('Test different assumptions', { exact: true }).click();
    const row = report.locator('#decision-simulation-table').getByRole('row').filter({ hasText: option.name.en });
    await expect(row.locator('[data-net]')).toHaveText(money(annual * 3 - cost));
    await report.locator('input[name=years]').fill('2');
    await report.locator('input[name=benefit]').fill('50');
    await expect(row.locator('[data-net]')).toHaveText(money(annual - cost));
    await expect(report.locator('#decision-simulation-table').getByRole('row').filter({ hasText: 'Keep things as they are' }).locator('[data-net]')).toHaveText(money(0));
    await report.locator('input[name=years]').fill('');
    await expect(row.locator('[data-net]')).toHaveText('Not confirmed');
    await expect(report.getByRole('alert')).toBeVisible();
    const download = report.waitForEvent('download');
    await report.getByRole('link', { name: 'Product Requirements Definition (PRD)' }).click();
    expect((await download).suggestedFilename()).toBe('product-requirements.md');
  });

  test('Copilot fills empty fields as a proposal without sending or replacing the person’s decision question', async ({ page }) => {
    await page.route('**/relay/status', (route) => route.fulfill({ json: {
      secrets: { foundryKey: true }, connection: { endpoint: 'https://test.invalid', deployment: 'fixture', apiVersion: '2024-10-21' },
      connectionVerifiedAt: '2026-01-01T00:00:00Z',
    } }));
    await page.route('**/relay/ai', async (route) => {
      const request = route.request().postDataJSON() as { prompt: string };
      expect(request.prompt).toContain('[bas-proj:decisionReview]');
      expect(request.prompt).not.toContain('Private manager question');
      await route.fulfill({ json: { text: JSON.stringify({
        question: 'Try a change or keep the current process?', difference: 'Check the gap in delivery time.',
        outlook: 'Look for repeated delays.', reason: 'Compare the work needed.',
        switchWhen: 'Switch if the measured wait does not improve.', reviewMeasure: 'Measure elapsed time.',
      }), inputTokens: 50, outputTokens: 70 } });
    });
    await open(page, '/decision', { lang: 'en' });
    await seedDeviceData(page, { 'bas.ai.settings': JSON.stringify({ state: { provider: 'foundry', liveEnabled: true, sendConsent: true, authMethod: 'apiKey' }, version: 1 }) });
    await page.reload();
    const screen = page.getByTestId('decision-screen');
    await screen.getByLabel('Issue to decide on').selectOption('issue-lead-time');
    await screen.getByText('Enter the decision information', { exact: true }).click();
    await screen.getByLabel('What to decide today').fill('Private manager question');
    await screen.getByLabel('What to decide today').press('Tab');
    await screen.locator('summary').filter({ hasText: 'Draft the explanation with Copilot' }).click();
    await screen.getByRole('button', { name: 'Draft the explanation with Copilot' }).click();
    await screen.getByRole('button', { name: 'Put the draft into empty fields only' }).click();
    await expect(screen.getByLabel('What to decide today')).toHaveValue('Private manager question');
    await expect(screen.getByText('Switch if the measured wait does not improve.', { exact: true })).toBeVisible();
    await expect(screen.getByText('Not decided yet', { exact: false }).first()).toBeVisible();
  });
});
