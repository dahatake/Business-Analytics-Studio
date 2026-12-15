import { expect, test, type Page } from '@playwright/test';
import { open, scan } from './helpers.ts';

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
    await expect(panel.getByTestId('dlv-pkg-quality')).toContainText('事実性');
    await expect(panel).toContainText('保存する場所とファイル名を選べます');

    await panel.getByTestId('dlv-pkg-save-html').click();
    await expect(panel.getByTestId('dlv-pkg-status')).toContainText('を保存しました');
    await panel.getByTestId('dlv-pkg-save-md').click();
    await panel.getByTestId('dlv-pkg-save-prompt').click();
    await expect.poll(async () => (await saved(page)).length).toBe(3);
    const [html, md, prompt] = await saved(page);
    expect(html!.name).toMatch(/業務分析ドキュメント-\d{4}-\d{2}-\d{2}\.html$/);
    expect(html!.text).toMatch(/^<!doctype html>/);
    expect(html!.text).toContain('施策の組み合わせと投資判断の資料（ビジネスケース）');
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
    await expect(panel.locator('.dlv-pkg-doc')).toHaveCount(4);
    await expect(panel.getByTestId('dlv-pkg-doc-processInventory')).toContainText('Business Process Inventory');
    await expect(panel.getByTestId('dlv-pkg-doc-scopeMethod')).toContainText('Raw material to collect');
    await panel.getByTestId('dlv-pkg-doc-processInventory').getByRole('link').first().click();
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
});
