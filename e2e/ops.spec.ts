import { expect, test, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deviceSnapshot, JAPANESE, open, scan, seedDeviceData, setup, type Lang } from './helpers.ts';
import { startServer } from '../scripts/lib/serve.ts';

/** Visible text and accessible names inside the main area (other modules' chrome is checked by their own specs). */
const mainText = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector('main#main')!;
    const names = [...main.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label') ?? '');
    return `${(main as HTMLElement).innerText}\n${names.join('\n')}`;
  });

test.describe('ops: brand', () => {
  test('only tone and logo are shown; tone persists without changing other overrides', async ({ page }) => {
    await open(page, '/brand', { lang: 'en' });
    await expect(page.getByTestId('brand-tone')).toBeVisible();
    await seedDeviceData(page, {
      'bas.ops.brand': JSON.stringify({ state: { primary: '#C239B3', fontFamily: 'Meiryo', tone: null }, version: 1 }),
    });
    await page.reload();
    const main = page.locator('main#main');
    await expect(main.locator('.screen-ops > .panel')).toHaveCount(2);
    await expect(main.getByRole('heading', { level: 2 })).toHaveText(['Tone', 'Logo']);
    await expect(page.getByTestId('logo-placeholder')).toBeVisible();
    await page.getByRole('radio', { name: 'Friendly' }).check();
    await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Friendly' })).toBeChecked();
    await page.getByRole('radio', { name: 'Use the Project pack setting' }).check();
    await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Use the Project pack setting' })).toBeChecked();
    const record = (await deviceSnapshot(page)).records['bas.ops.brand']?.value;
    expect(record && JSON.parse(record).state).toEqual({ primary: '#C239B3', fontFamily: 'Meiryo', tone: null });
  });
});

test.describe('ops: external links (FR-392)', () => {
  test('shows partners and external APIs and data with the scope of impact of every step', async ({ page }) => {
    await open(page, '/integrations', { lang: 'en' });
    await expect(page.getByTestId('int-counts')).toHaveText('8 companies or departments, 2 external APIs or data sets');
    await expect(page.getByTestId('int-origin')).toContainText('fictional sample company');
    await expect(page.getByTestId('int-step-solution-resources')).toContainText('Carrier shipment-tracking API');
    await expect(page.getByTestId('int-step-solution-resources')).toContainText('Credit and company-rating data');
    await expect(page.getByTestId('int-step-kpi-partners')).toContainText('Finance');
    await expect(page.getByTestId('int-step-tobe-resources')).not.toContainText('Credit and company-rating data');
    const main = await mainText(page);
    expect(main).not.toMatch(/GitHub Copilot SDK|Microsoft Foundry|npm registry|Send condition/);
  });

  test('adding, rescoping and removing a link updates every step and persists', async ({ page }) => {
    await open(page, '/integrations', { lang: 'en' });
    const resourceRow = page.getByTestId('int-resources').getByRole('row').filter({ hasText: 'Weather forecast API' });
    await page.getByTestId('add-resource-name').fill('Weather forecast API');
    await page.getByTestId('add-resource-provider').fill('Weather service');
    await page.getByTestId('add-resource-purpose').fill('Plan deliveries around storms');
    await page.getByTestId('add-resource-button').click();
    await expect(page.getByRole('alert')).toContainText('choose at least one affected step');
    await page.getByTestId('add-resource').getByTestId('add-step-asis').check();
    await page.getByTestId('add-resource-button').click();
    await expect(resourceRow).toBeVisible();
    await expect(page.getByTestId('int-counts')).toHaveText('8 companies or departments, 3 external APIs or data sets');
    await expect(page.getByTestId('int-step-asis-resources')).toContainText('Weather forecast API');
    await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
    await page.reload();
    await expect(page.getByTestId('int-origin')).toContainText('Edited in this project');
    await expect(resourceRow).toBeVisible();

    const loose = resourceRow.getByRole('checkbox', { name: /1 \(/ });
    await loose.uncheck();
    await expect(page.getByTestId('int-unscoped')).toContainText('1 links name no affected step');
    await expect(page.getByTestId('int-step-asis-resources')).not.toContainText('Weather forecast API');
    await page.getByRole('button', { name: 'Remove Weather forecast API' }).click();
    await expect(resourceRow).toHaveCount(0);
    await page.getByTestId('int-reset').click();
    await expect(page.getByTestId('int-origin')).toContainText('fictional sample company');
  });
});

test('FR-101: a pack built by the CLI is shown without rebuilding the app', async ({ page }) => {
  test.setTimeout(90_000);
  const base = test.info().outputPath('cli-pack');
  mkdirSync(base, { recursive: true });
  const template = resolve(process.env.BAS_OUT ?? 'dist');
  const indexBefore = readFileSync(join(template, 'index.html'), 'utf8');
  const r = spawnSync(process.execPath, ['scripts/bas.ts', 'build', 'Contoso Robotics E2E', '--industry', 'logistics', '--lang', 'en',
    '--template', template, '--work', join(base, 'work'), '--cache', join(base, 'cache'), '--logs', join(base, 'logs')], { encoding: 'utf8' });
  expect(r.status, r.stdout + r.stderr).toBe(0);
  const app = join(base, 'work', 'contoso-robotics-e2e');
  expect(readFileSync(join(app, 'index.html'), 'utf8')).toBe(indexBefore);
  const served = await startServer(app, 0, '127.0.0.1', join(base, 'device'));
  try {
    await setup(page, { lang: 'en', deviceId: null });
    await page.goto(`${served.url}#/data`);
    const currentPack = page.getByTestId('pack-current');
    await expect(currentPack).toBeVisible();
    await expect(currentPack).toContainText('Contoso Robotics E2E');
    await expect(page.getByTestId('pack-origin')).toHaveText('The Project pack placed with the app (data/pack.json)');
    await page.reload();
    await expect(currentPack).toContainText('Contoso Robotics E2E');
    await expect(page.getByTestId('pack-origin')).toHaveText('The Project pack placed with the app (data/pack.json)');
    await page.goto(`${served.url}#/brand`);
    await expect(page.getByTestId('brand-tone')).toBeVisible();
    await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
    await page.reload();
    await expect(page.getByTestId('brand-tone')).toBeVisible();
  } finally {
    await served.close();
    rmSync(base, { recursive: true, force: true });
  }
});

test.describe('ops: accessibility and language', () => {
  for (const lang of ['ja', 'en'] as Lang[]) {
    test(`axe ${lang} with tone and settings open`, async ({ page }) => {
      await open(page, '/brand', { lang });
      await expect(page.getByTestId('brand-tone')).toBeVisible();
      expect(await scan(page), 'brand').toEqual([]);
      await page.goto('/#/integrations');
      await expect(page.getByTestId('int-counts')).toBeVisible();
      expect(await scan(page), 'external links').toEqual([]);
    });
  }

  test('English screens have no Japanese characters', async ({ page }) => {
    await open(page, '/brand', { lang: 'en' });
    await expect(page.getByTestId('brand-tone')).toBeVisible();
    expect((await mainText(page)).match(JAPANESE)).toBeNull();
    await page.goto('/#/integrations');
    await expect(page.getByTestId('int-counts')).toBeVisible();
    expect((await mainText(page)).match(JAPANESE)).toBeNull();
  });
});
