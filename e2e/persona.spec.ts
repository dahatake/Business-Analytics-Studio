import { expect, test, type Page } from '@playwright/test';
import { open, scan, setup } from './helpers.ts';

/** FR-415: a verified Work IQ CLI connection whose directory read returns the person's job. */
async function workIqProfile(page: Page) {
  await page.route('**/relay/status', (route) => route.fulfill({ json: {
    secrets: {}, connection: null, connectionVerifiedAt: null, keyProtection: null, copilot: null,
    workiq: { method: 'cli', graphDepth: 5, tenantId: null, clientId: null, account: null, signedIn: true, verifiedAt: '2026-12-16T00:00:00.000Z' },
  } }));
  let reads = 0;
  await page.route('**/relay/workiq/profile', (route) => {
    reads++;
    return route.fulfill({ json: { jobTitle: 'Prin Sol Engineer Hub', department: 'Microsoft Technology Center', managerTitle: 'Dir Sol Eng Mgmt Hub', fetchedAt: '2026-12-16T01:00:00.000Z' } });
  });
  return () => reads;
}

test('FR-415: the launch form drafts the persona from Work IQ, keeps the decision maker, and the project stores it', async ({ page }) => {
  const reads = await workIqProfile(page);
  await setup(page, { skipLaunch: false });
  await page.goto('/#/');
  const form = page.getByTestId('launch-persona');
  await expect(form.getByTestId('launch-persona-role')).toHaveValue('Principal Solution Engineer Hub（Microsoft Technology Center）');
  await expect(form.getByTestId('launch-persona-general')).toHaveValue('技術営業（プリセールス・ソリューション提案）の上級専門職');
  await expect(form.getByTestId('launch-persona-level')).toHaveValue('specialist');
  await expect(form.getByTestId('launch-persona-evidence')).toContainText('役職「Prin Sol Engineer Hub」');
  await expect(form.getByTestId('launch-persona-source')).toBeVisible();
  await expect(form.getByTestId('launch-persona-decision')).toHaveValue('事業本部長・事業担当役員');
  expect(reads()).toBe(1);

  // The decision maker cannot be left empty.
  await form.getByTestId('launch-persona-decision').fill('');
  await form.getByTestId('launch-persona-role').focus();
  await expect(form.getByTestId('launch-persona-decision')).toHaveValue('事業本部長・事業担当役員');
  expect(await scan(page, '[data-testid="launch-persona"]')).toEqual([]);

  await page.getByTestId('launch-company-name').fill('Contoso');
  await page.getByTestId('launch-project-name').fill('Persona');
  await page.getByTestId('launch-create').click();
  await expect(page.locator('main#main')).toBeVisible();

  await page.goto('/#/step?step=asis');
  const bar = page.getByTestId('persona-bar');
  await expect(bar).toHaveAttribute('data-viewpoint', 'worker');
  await expect(bar.getByTestId('persona-summary')).toContainText('技術営業（プリセールス・ソリューション提案）の上級専門職');
  await expect(bar.getByTestId('persona-summary')).toContainText('事業本部長・事業担当役員');
});

test('FR-415: the step screen switches between the worker and the decision maker, and the PRD reader stays fixed', async ({ page }) => {
  await open(page, '/step?step=asis');
  const bar = page.getByTestId('persona-bar');
  const guide = bar.getByTestId('persona-guide');
  await expect(bar).toHaveAttribute('data-viewpoint', 'worker');
  const workerText = await guide.textContent();
  await bar.getByTestId('persona-viewpoint-decision').check();
  await expect(bar).toHaveAttribute('data-viewpoint', 'decision');
  await expect(guide).not.toHaveText(workerText ?? '');
  await expect(bar.getByTestId('persona-prd-fixed')).toHaveCount(0);

  // The choice is kept across a reload and steps.
  await page.goto('/#/step?step=solution');
  await expect(page.getByTestId('persona-bar')).toHaveAttribute('data-viewpoint', 'decision');
  await expect(page.getByTestId('persona-prd-fixed')).toContainText('ソフトウェアエンジニア');
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await scan(page, '[data-testid="persona-bar"]')).toEqual([]);
});
