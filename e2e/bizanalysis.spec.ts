import { expect, test } from '@playwright/test';
import { open, scan } from './helpers.ts';

test.describe('FR-402 business analysis data', () => {
  test('capabilities: the heatmap ranks the sample, a person adds a rated capability and it is kept after a reload', async ({ page }) => {
    await open(page, '/bizanalysis');
    await expect(page.getByTestId('ba-origin')).toContainText('サンプル');
    await expect(page.getByTestId('ba-heat-cap-forecast')).toHaveAttribute('data-priority', '10');
    await page.getByTestId('ba-add-capabilities').click();
    const dialog = page.getByTestId('ba-dialog-capabilities');
    await dialog.getByTestId('ba-dialog-save').click();
    await expect(dialog).toContainText('入力してください');
    await dialog.getByTestId('ba-field-name').fill('与信管理');
    await dialog.getByTestId('ba-field-role').selectOption('standard');
    await dialog.getByTestId('ba-field-maturity').fill('1');
    await dialog.getByTestId('ba-field-targetMaturity').fill('4');
    await dialog.getByTestId('ba-field-importance').fill('9');
    await dialog.getByTestId('ba-dialog-save').click();
    await expect(dialog).toContainText('1〜5 の数値を入力してください');
    await dialog.getByTestId('ba-field-importance').fill('4');
    await dialog.getByTestId('ba-dialog-save').click();
    await expect(dialog).toBeHidden();
    const row = page.getByTestId('ba-cap-table').getByRole('row', { name: /与信管理/ });
    await expect(row).toContainText('12');
    await expect(row).toContainText('標準化・既製品・外部委託で底上げ');
    await expect(page.getByTestId('ba-origin')).toContainText('この Project で編集した');
    await page.reload();
    await expect(page.getByTestId('ba-cap-table')).toContainText('与信管理');
    expect(await scan(page, 'main')).toEqual([]);
  });

  test('journey, ADKAR and risks show the worst moment of truth, the barrier point and the unrated risks', async ({ page }) => {
    await open(page, '/bizanalysis?tab=journeys');
    await expect(page.getByTestId('ba-journey-worst')).toContainText('回答を待つ');
    await expect(page.getByTestId('ba-journey-curve')).toBeVisible();
    await expect(page.getByTestId('ba-blueprint')).toContainText('可視線');
    await expect(page.getByTestId('ba-pain-cause')).toContainText('納期回答に 3 日かかる');
    expect(await scan(page, 'main')).toEqual([]);

    await page.getByTestId('ba-tab-change').click();
    await expect(page.getByTestId('ba-barrier-sh-planners')).toHaveText('欲求（Desire）');
    await expect(page.getByTestId('ba-barrier-sh-finance')).toContainText('5 人未満');
    const answers = ['group,awareness,desire,knowledge,ability,reinforcement', ...Array.from({ length: 6 }, () => '経理部,4,4,4,2,3')].join('\n');
    await page.getByTestId('ba-survey-file').setInputFiles({ name: 'answers.csv', mimeType: 'text/csv', buffer: Buffer.from(answers) });
    await expect(page.getByTestId('ba-change-status')).toContainText('1 グループ');
    await expect(page.getByTestId('ba-barrier-sh-finance')).toHaveText('能力（Ability）');
    expect(await scan(page, 'main')).toEqual([]);

    await page.getByTestId('ba-tab-risks').click();
    await expect(page.getByTestId('ba-risk-matrix')).toBeVisible();
    await expect(page.getByTestId('ba-risk-table')).toContainText('統制なし');
    expect(await scan(page, 'main')).toEqual([]);
  });

  test('process mining: the sample log is mapped, mined, reconciled with the interviews and feeds the documents', async ({ page }) => {
    await open(page, '/bizanalysis?tab=mining', { lang: 'en' });
    await page.getByTestId('ba-mining-demo').click();
    const mapping = page.getByTestId('ba-mining-mapping');
    await expect(mapping).toContainText('Columns of demo-event-log.csv');
    await expect(page.getByTestId('ba-mining-col-caseId')).toHaveValue('0');
    await page.getByTestId('ba-mining-run').click();
    const result = page.getByTestId('ba-mining-result');
    await expect(result).toContainText('Usable');
    await expect(page.getByTestId('ba-mining-conformance')).toHaveText(/\d+(\.\d)?%/);
    await expect(page.getByTestId('ba-mining-deviations')).toBeVisible();
    await expect(page.getByTestId('ba-mining-recon')).toContainText('Volume (items/month)');
    expect(await scan(page, 'main')).toEqual([]);

    await page.goto('/#/deliverables?step=asis');
    const doc = page.getByTestId('dlv-pkg-doc-asIsPerformance');
    await expect(doc).toBeVisible();
    await expect(doc).not.toContainText('Process mining of a system event log');
  });

  test('a file log: columns and mapping are chosen by the person, and names never reach the saved result', async ({ page }) => {
    await open(page, '/bizanalysis?tab=mining');
    const csv = ['Ticket,Step,When,Owner', ...Array.from({ length: 40 }, (_, i) => [`T${i},受注登録,2026-07-0${1 + (i % 9)} 09:00,佐藤 花子`, `T${i},受注内容の確認（仕様・納期）,2026-07-0${1 + (i % 9)} 15:00,鈴木 一郎`]).flat()].join('\n');
    await page.getByTestId('ba-mining-file').setInputFiles({ name: 'tickets.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await expect(page.getByTestId('ba-mining-run')).toBeDisabled();
    await page.getByTestId('ba-mining-col-caseId').selectOption('0');
    await page.getByTestId('ba-mining-col-activity').selectOption('1');
    await page.getByTestId('ba-mining-col-timestamp').selectOption('2');
    await page.getByTestId('ba-mining-col-resource').selectOption('3');
    await page.getByTestId('ba-mining-run').click();
    await expect(page.getByTestId('ba-mining-result')).toContainText('tickets.csv');
    const stored = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.includes('bizanalysis.data')).map(([, v]) => v).join(''));
    expect(stored).toContain('tickets.csv');
    expect(stored).not.toContain('佐藤');
    expect(stored).not.toContain('T12');
  });

  test('an external audience does not see the data', async ({ page }) => {
    await open(page, '/bizanalysis', { audience: 'external' });
    await expect(page.getByText('社外向けの表示では表示しません')).toBeVisible();
    await expect(page.getByTestId('ba-heatmap')).toHaveCount(0);
  });
});
