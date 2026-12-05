import { expect, test, type Page } from '@playwright/test';
import { demoUseCases } from '../src/modules/usecases/seed.ts';
import type { UiMockContext } from '../src/modules/usecases/uiMock.ts';
import { deviceSnapshot, open, scan, seedDeviceData } from './helpers.ts';

const SEED = 'Promise reliable delivery dates instantly';

async function prepare(page: Page, audience: 'internal' | 'external' = 'internal') {
  await page.route('**/relay/status', (route) => route.fulfill({ json: {
    secrets: { foundryKey: true }, connection: { endpoint: 'https://test.invalid', deployment: 'fixture', apiVersion: '2024-10-21' },
    connectionVerifiedAt: '2026-01-01T00:00:00Z',
  } }));
  await open(page, '/usecases', { lang: 'en', audience });
  await seedDeviceData(page, {
    'bas.ai.settings': JSON.stringify({ state: { provider: 'foundry', liveEnabled: true, sendConsent: true, authMethod: 'apiKey' }, version: 1 }),
  });
  await page.reload();
  await expect(page.locator('main#main')).toBeVisible();
  await page.getByRole('button', { name: new RegExp(SEED) }).click();
  await page.getByRole('tab', { name: 'Mock app' }).click();
}

function contextOf(prompt: string): UiMockContext {
  return JSON.parse(prompt.split('PROJECT DATA: ')[1]!.split('\nREPAIR')[0]!) as UiMockContext;
}

function answerFor(context: UiMockContext) {
  const step = context.useCase.steps[0]?.title ?? 'Step';
  if (context.pattern === 'chat') {
    return {
      pattern: 'chat', title: `${context.useCase.name} in Teams`, rationale: 'Sales asks during a customer call, so a chat answer is fastest.',
      screens: [{ id: 'ask', title: 'Ask for a date', purpose: step, blocks: [{
        type: 'chat',
        messages: [
          { from: 'user', text: 'When can order 1024 ship?' },
          { from: 'assistant', text: 'It can ship on Friday.', card: { title: 'Order 1024', facts: [{ label: 'Stock', value: 'Available' }, { label: 'Ship date', value: 'Fri' }], actions: ['Send to customer'] } },
        ],
        suggestions: ['Show other orders'],
      }] }],
    };
  }
  return {
    pattern: 'app', title: context.useCase.name, rationale: 'Office staff check orders on a PC.',
    datasets: [{ id: 'orders', label: 'Orders', fields: [
      { id: 'name', label: 'Order', input: 'text', required: true },
      { id: 'status', label: 'Status', input: 'select', required: true, options: ['Open', 'Done'] },
    ], rows: [['Order 1024', 'Open']] }],
    screens: [
      { id: 'list', title: 'Orders', purpose: step, blocks: [
        { type: 'kpis', items: [{ label: 'On-time answers', value: '92%', status: 'ok' }] },
        { type: 'table', columns: ['Order', 'Date'], rows: [['1024', 'Fri']] },
        { type: 'recordCount', dataset: 'orders', label: 'Sample orders' },
        { type: 'recordTable', dataset: 'orders', editScreen: 'answer' },
        { type: 'actions', items: [{ label: 'Open answer form', goTo: 'answer', primary: true }] },
      ] },
      { id: 'answer', title: 'Answer', purpose: 'Reply with the date', blocks: [
        { type: 'form', fields: [{ label: 'Ship date', input: 'date' }], submit: 'Send answer' },
        { type: 'recordForm', dataset: 'orders' },
      ] },
    ],
  };
}

test.describe('Copilot UI mock (FR-393)', () => {
  test('creates a chat UI for the chosen channel, keeps it after reload and passes axe', async ({ page }) => {
    const calls: UiMockContext[] = [];
    await page.route('**/relay/ai', async (route) => {
      const request = route.request().postDataJSON() as { prompt: string; stage: string };
      expect(request.stage).toMatch(/^usecase-ui:/);
      const context = contextOf(request.prompt);
      calls.push(context);
      await route.fulfill({ json: { text: JSON.stringify(answerFor(context)), inputTokens: 100, outputTokens: 200 } });
    });
    await prepare(page);
    await page.getByTestId('uc-ui-pattern-select').selectOption('chat');
    await page.getByTestId('uc-ui-generate').click();
    const mock = page.getByTestId('uc-ui-mock');
    await expect(mock).toHaveAttribute('data-pattern', 'chat');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.pattern).toBe('chat');
    expect(calls[0]!.useCase.name).toBe(SEED);
    await expect(mock.getByTestId('uc-ui-pattern')).toHaveText('Chat (Teams, Copilot)');
    await expect(mock.getByText('Order 1024', { exact: true })).toBeVisible();
    await mock.getByLabel('Type a message').fill('Any delay risk?');
    await mock.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(mock.getByText('Any delay risk?')).toBeVisible();
    await expect(mock.getByText(/^\(mock\) Received/)).toBeVisible();
    await mock.getByRole('button', { name: 'Send to customer' }).click();
    await expect(mock.getByTestId('uc-ui-status')).toContainText('"Send to customer" simulated');
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await scan(page, '[data-testid="uc-detail"]')).toEqual([]);

    await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
    await page.reload();
    await page.getByRole('button', { name: new RegExp(SEED) }).click();
    await page.getByRole('tab', { name: 'Mock app' }).click();
    await expect(page.getByTestId('uc-ui-mock')).toHaveAttribute('data-pattern', 'chat');
    await expect(page.getByTestId('uc-ui-generate')).toHaveText('Create UI again with Copilot');
    expect(calls).toHaveLength(1);
  });

  test('lets Copilot choose a business app whose screens link to each other', async ({ page }) => {
    await page.route('**/relay/ai', async (route) => {
      const context = contextOf((route.request().postDataJSON() as { prompt: string }).prompt);
      expect(context.pattern).toBe('auto');
      await route.fulfill({ json: { text: JSON.stringify(answerFor(context)), inputTokens: 100, outputTokens: 200 } });
    });
    await prepare(page);
    await page.getByTestId('uc-ui-generate').click();
    const mock = page.getByTestId('uc-ui-mock');
    await expect(mock).toHaveAttribute('data-pattern', 'app');
    await expect(mock).toHaveAttribute('data-screens', '2');
    await mock.getByRole('button', { name: 'Open answer form' }).click();
    await expect(mock.locator('[data-screen="answer"]')).toBeVisible();
    await mock.getByRole('button', { name: 'Send answer' }).click();
    await expect(mock.getByTestId('uc-ui-status')).toContainText('"Submit" simulated');
  });

  test('repairs an app response without connected sample data before saving', async ({ page }) => {
    let calls = 0;
    await page.route('**/relay/ai', async (route) => {
      const request = route.request().postDataJSON() as { prompt: string };
      const context = contextOf(request.prompt);
      calls++;
      if (calls === 2) expect(request.prompt).toContain('REPAIR:');
      const result = calls === 1
        ? { pattern: 'app', title: 'Incomplete', rationale: 'For the team.', screens: [{ id: 'list', title: 'Orders', purpose: 'Review', blocks: [{ type: 'text', text: 'No interactions' }] }] }
        : answerFor(context);
      await route.fulfill({ json: { text: JSON.stringify(result), inputTokens: 100, outputTokens: 200 } });
    });
    await prepare(page);
    await page.getByTestId('uc-ui-generate').click();
    await expect(page.getByTestId('uc-ui-mock').getByRole('button', { name: 'Edit Order 1024' })).toBeVisible();
    expect(calls).toBe(2);
  });

  test('searches, edits and adds linked sample records without changing saved business data', async ({ page }) => {
    await page.route('**/relay/ai', async (route) => {
      const context = contextOf((route.request().postDataJSON() as { prompt: string }).prompt);
      await route.fulfill({ json: { text: JSON.stringify(answerFor(context)), inputTokens: 100, outputTokens: 200 } });
    });
    await prepare(page);
    await page.getByTestId('uc-ui-generate').click();
    const mock = page.getByTestId('uc-ui-mock');
    await expect(mock.getByText('Sample orders').locator('..')).toContainText('1');
    await mock.getByLabel('Search Orders').fill('missing');
    await expect(mock.getByText('No matching sample records.')).toBeVisible();
    await mock.getByLabel('Search Orders').fill('');
    await mock.getByRole('button', { name: 'Edit Order 1024' }).click();
    await mock.getByRole('combobox', { name: 'Status' }).selectOption('Done');
    await mock.getByRole('button', { name: 'Save sample' }).click();
    await expect(mock.getByTestId('uc-ui-status')).toContainText('Business data was not changed');
    await mock.getByRole('button', { name: /1: Orders/ }).click();
    await expect(mock.getByRole('row', { name: /Order 1024 Done/ })).toBeVisible();
    await mock.getByRole('button', { name: 'Add sample' }).click();
    await mock.getByRole('textbox', { name: 'Order' }).fill('Order 2048');
    await mock.getByRole('combobox', { name: 'Status' }).selectOption('Open');
    await mock.getByRole('button', { name: 'Save sample' }).click();
    await mock.getByRole('button', { name: /1: Orders/ }).click();
    await expect(mock.getByText('Sample orders').locator('..')).toContainText('2');
    await expect(mock.getByRole('row', { name: /Order 2048 Open/ })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await scan(page, '[data-testid="uc-detail"]')).toEqual([]);
    await page.getByRole('button', { name: '日本語' }).click();
    await expect(mock.getByRole('button', { name: 'サンプルを追加' })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await scan(page, '[data-testid="uc-detail"]')).toEqual([]);
    await page.getByRole('button', { name: 'English', exact: true }).click();
    await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
    const saved = await deviceSnapshot(page);
    expect(saved.records['bas.scope.demo.usecases.uiMocks']!.value).not.toContain('Order 2048');
    await page.reload();
    await page.getByRole('button', { name: new RegExp(SEED) }).click();
    await page.getByRole('tab', { name: 'Mock app' }).click();
    await expect(page.getByTestId('uc-ui-mock').getByRole('row', { name: /Order 1024 Open/ })).toBeVisible();
    await expect(page.getByTestId('uc-ui-mock').getByText('Order 2048')).toHaveCount(0);
  });

  test('shows the reason and keeps the simple mock available when Copilot fails', async ({ page }) => {
    await page.route('**/relay/ai', (route) => route.fulfill({ status: 502, json: { error: 'upstream down' } }));
    await prepare(page);
    await page.getByTestId('uc-ui-generate').click();
    await expect(page.getByTestId('uc-ui-error')).toBeVisible();
    await expect(page.getByTestId('uc-ui-mock')).toHaveCount(0);
    await page.getByRole('button', { name: 'Generate mock app' }).click();
    await expect(page.getByTestId('uc-mock')).toBeVisible();
  });

  test('fits a 390px phone width', async ({ page }) => {
    await page.route('**/relay/ai', async (route) => {
      const context = contextOf((route.request().postDataJSON() as { prompt: string }).prompt);
      await route.fulfill({ json: { text: JSON.stringify(answerFor(context)), inputTokens: 100, outputTokens: 200 } });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await prepare(page);
    await page.getByTestId('uc-ui-generate').click();
    const mock = page.getByTestId('uc-ui-mock');
    await expect(mock).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('keeps a newly generated external UI available after reload and in the presentation', async ({ page }) => {
    await page.route('**/relay/ai', async (route) => {
      const context = contextOf((route.request().postDataJSON() as { prompt: string }).prompt);
      expect(context.audience).toBe('external');
      expect(context.related.map((entity) => entity.id)).not.toContain('issue-skills');
      await route.fulfill({ json: { text: JSON.stringify(answerFor(context)), inputTokens: 100, outputTokens: 200 } });
    });
    await prepare(page, 'external');
    const cases = demoUseCases().map((item) => item.id === 'uc-demo-biz-promise' ? { ...item, relatedIds: [...item.relatedIds, 'issue-skills'] } : item);
    await seedDeviceData(page, { 'bas.scope.demo.usecases': JSON.stringify(cases) });
    await page.reload();
    await page.getByTestId('uc-ui-generate').click();
    await expect(page.getByTestId('uc-ui-mock')).toBeVisible();
    await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
    const snapshot = await deviceSnapshot(page);
    const saved: Record<string, { inputEntityIds: string[] }> = JSON.parse(snapshot.records['bas.scope.demo.usecases.uiMocks']!.value!);
    expect(saved['uc-demo-biz-promise']!.inputEntityIds).toEqual(expect.arrayContaining(['issue-lead-time', 'src-annual-report']));
    expect(saved['uc-demo-biz-promise']!.inputEntityIds).not.toContain('issue-skills');
    await page.reload();
    await expect(page.getByTestId('uc-ui-mock')).toBeVisible();
    await page.getByRole('tab', { name: 'Storyboard' }).click();
    await page.getByRole('button', { name: 'Create storyboard' }).click();
    const preview = page.getByTestId('uc-sb-preview');
    await preview.getByRole('button', { name: /Go to 4:/ }).click();
    await expect(preview.getByTestId('uc-ui-mock')).toBeVisible();
  });

  test('applies saved source visibility to both the mock and the storyboard', async ({ page }) => {
    await open(page, '/usecases', { lang: 'en', audience: 'external' });
    const id = 'uc-demo-biz-promise';
    const record = {
      createdAt: '2026-11-29T00:00:00.000Z', requested: 'app', lang: 'en', classification: 'shareable',
      inputEntityIds: ['src-annual-report'],
      spec: {
        pattern: 'app', title: 'Shareable UI example', rationale: 'For the sales team.',
        screens: [{ id: 'list', title: 'Orders', purpose: 'Review orders', blocks: [{ type: 'text', text: 'Example order' }] }],
      },
    };
    await seedDeviceData(page, {
      'bas.scope.demo.usecases.uiMocks': JSON.stringify({ [id]: record }),
      'bas.scope.demo.usecases.storyboards': JSON.stringify({ [id]: { createdAt: record.createdAt, style: 'minimal', includeSteps: false } }),
    });
    await page.goto(`/#/usecases?uc=${id}&tab=storyboard`);
    await page.reload();
    const preview = page.getByTestId('uc-sb-preview');
    await preview.getByRole('button', { name: /Go to 4:/ }).click();
    await expect(preview.getByTestId('uc-ui-mock')).toContainText('Shareable UI example');
    await page.getByRole('tab', { name: 'Mock app' }).click();
    await expect(page.getByTestId('uc-ui-mock')).toContainText('Shareable UI example');

    await seedDeviceData(page, {
      'bas.scope.demo.usecases.uiMocks': JSON.stringify({ [id]: { ...record, inputEntityIds: ['issue-skills'] } }),
    });
    await page.reload();
    await expect(page.getByTestId('uc-ui-hidden')).toBeVisible();
    await expect(page.getByTestId('uc-ui-mock')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Storyboard' }).click();
    await expect(page.getByTestId('uc-sb-summary')).toContainText('hidden in the external view');
    await expect(page.getByTestId('uc-detail')).not.toContainText('Shareable UI example');
    await expect(page.getByTestId('uc-sb-preview').getByTestId('uc-ui-mock')).toHaveCount(0);
  });
});
