import { expect, test, type Page } from '@playwright/test';
import { demoUseCases } from '../src/modules/usecases/seed.ts';
import { JAPANESE, open, scan, seedDeviceData, type Lang } from './helpers.ts';

/** Visible text and accessible names inside the main area. */
async function mainText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const main = document.querySelector('main#main')!;
    const out = [(main as HTMLElement).innerText];
    main.querySelectorAll('[aria-label]').forEach((e) => out.push(e.getAttribute('aria-label') ?? ''));
    return out.join('\n');
  });
}

const CSV = [
  'id,name,description,columns,domain,url',
  'C-001,受注,Orders,,Sales,https://catalog.example.com/orders',
  'de-invoice,Billing document,Invoices,,Finance,',
  'C-003,Warehouse bins,Stock by bin,,Logistics,',
  'C-004,Customer,Customers,,Sales,',
  'C-005,,no name,,,',
].join('\n');

const SEED = 'Promise reliable delivery dates instantly';

async function openSeed(page: Page, tab: 'Storyboard' | 'Mock app' | 'Edit') {
  await page.getByRole('button', { name: new RegExp(SEED) }).click();
  await page.getByRole('tab', { name: tab }).click();
}

test.describe('Use cases (FR-158, FR-155〜157, FR-163〜167, FR-043)', () => {
  test('uses the full screen width and puts item actions before detail metadata', async ({ page }) => {
    await open(page, '/usecases', { lang: 'en' });
    await page.setViewportSize({ width: 1440, height: 900 });

    const layout = page.locator('.uc-layout');
    await expect(layout).toBeVisible();
    const bounds = await layout.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.width).toBeGreaterThan(1100);

    await openSeed(page, 'Edit');
    const tabs = page.getByTestId('uc-detail-tabs');
    const meta = page.locator('.uc-detail-meta');
    const tabBounds = await tabs.boundingBox();
    const metaBounds = await meta.boundingBox();
    expect(tabBounds).not.toBeNull();
    expect(metaBounds).not.toBeNull();
    expect(tabBounds!.y).toBeLessThan(metaBounds!.y);
    for (const name of ['Edit', 'Storyboard', 'Mock app']) {
      await expect(tabs.getByRole('tab', { name, exact: true })).toBeVisible();
    }
    await expect(tabs.getByRole('tab', { name: 'Animation', exact: true })).toHaveCount(0);
  });

  test('keeps main actions at the top of each use case tab while scrolling', async ({ page }) => {
    await open(page, '/usecases', { lang: 'en' });
    await page.setViewportSize({ width: 1440, height: 800 });

    await openSeed(page, 'Edit');
    const editorActions = page.locator('.uc-editor .uc-action-area');
    await expect(editorActions).toBeVisible();
    expect(await page.locator('#uc-name').evaluate((name, actions) => name.compareDocumentPosition(actions as Node) & Node.DOCUMENT_POSITION_PRECEDING, await editorActions.elementHandle())).toBeTruthy();
    await page.locator('#uc-step-desc-3').scrollIntoViewIfNeeded();
    const chromeBottom = await page.locator('.chrome').evaluate((el) => el.getBoundingClientRect().bottom);
    const editorTop = (await editorActions.boundingBox())!.y;
    expect(editorTop).toBeGreaterThanOrEqual(chromeBottom);
    expect(editorTop).toBeLessThan(chromeBottom + 100);

    await page.setViewportSize({ width: 390, height: 844 });
    for (const [tab, action] of [
      ['Storyboard', 'Create storyboard'],
      ['Mock app', 'Generate mock app'],
    ] as const) {
      await page.getByRole('tab', { name: tab }).click();
      const actionArea = page.locator('.uc-tab-body .uc-action-area');
      await expect(actionArea.getByRole('button', { name: action })).toBeVisible();
      expect(await actionArea.evaluate((el) => el.parentElement?.firstElementChild === el)).toBeTruthy();
      expect(await actionArea.evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
      const bounds = await actionArea.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
      expect(bounds!.y).toBeLessThan(844);
    }
  });

  test('keeps the executive summary readable beneath sticky actions', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await open(page, '/usecases', { lang: 'ja' });
    await page.getByRole('button', { name: /確実な納期を即答する/ }).click();
    await page.getByRole('tab', { name: 'ストーリーボード' }).click();
    const summary = page.getByTestId('uc-sb-summary');
    await summary.scrollIntoViewIfNeeded();
    const exposedHeight = await page.evaluate(() => {
      const actions = document.querySelector('.uc-tab-body .uc-action-area')!.getBoundingClientRect();
      const card = document.querySelector('[data-testid="uc-sb-summary"]')!.getBoundingClientRect();
      return Math.min(card.bottom, window.innerHeight) - Math.max(card.top, actions.bottom);
    });
    expect(exposedHeight).toBeGreaterThan(180);
  });

  test('places Use cases immediately after Analysis in the Analyze rail group', async ({ page }) => {
    await open(page, '/usecases', { lang: 'en' });
    const rail = page.locator('nav.rail');
    const analyze = rail.locator('.rail-group').filter({ has: page.getByRole('heading', { name: 'Analyze', exact: true }) });
    const links = analyze.locator('a');
    const paths = await links.evaluateAll((items) => items.map((item) => item.getAttribute('href')));
    const analysisIndex = paths.indexOf('#/analysis');
    const useCasesIndex = paths.indexOf('#/usecases');
    const processIndex = paths.indexOf('#/process');
    expect(analysisIndex).toBeGreaterThanOrEqual(0);
    expect(useCasesIndex).toBe(analysisIndex + 1);
    expect(processIndex).toBe(useCasesIndex + 1);
  });

  test('creates a use case with ordered steps using only the keyboard', async ({ page }) => {
    await open(page, '/usecases', { lang: 'en' });
    await page.getByRole('button', { name: 'New use case' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#uc-name')).toBeFocused();
    await page.keyboard.type('Keyboard case');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Made only with keys');
    const addStep = page.getByRole('button', { name: 'Add step' });
    for (let i = 0; i < 4 && !(await addStep.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(addStep).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#uc-step-title-0')).toBeFocused();
    await page.keyboard.type('Open the order');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Find the customer order');
    for (let i = 0; i < 6 && !(await addStep.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(addStep).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#uc-step-title-1')).toBeFocused();
    await page.keyboard.type('Confirm the date');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('uc-status')).toContainText('Saved "Keyboard case"');
    await expect(page.getByTestId('uc-list').getByRole('button', { name: /Keyboard case/ })).toBeVisible();
    await expect(page.locator('#uc-step-title-0')).toHaveValue('Open the order');
    await expect(page.locator('#uc-step-title-1')).toHaveValue('Confirm the date');
    // Persisted in the work target.
    await page.reload();
    await expect(page.getByTestId('uc-list').getByRole('button', { name: /Keyboard case/ })).toBeVisible();
  });

  test('@perf storyboard is playable within 2 s and retains detailed animation controls', async ({ page }) => {
    await open(page, '/usecases', { lang: 'en', motion: 'full' });
    await openSeed(page, 'Storyboard');
    await page.getByRole('checkbox', { name: 'Show every step as a separate scene' }).check();
    const player = page.getByTestId('uc-sb-preview');
    const t0 = Date.now();
    await page.getByRole('button', { name: 'Create storyboard' }).click();
    await expect(player).toHaveAttribute('data-ready', 'true', { timeout: 2000 });
    await expect(player.getByRole('button', { name: 'Pause' })).toBeEnabled({ timeout: 2000 });
    expect(Date.now() - t0).toBeLessThan(2000);
    await expect(player).toHaveAttribute('data-state', 'playing');
    await expect(player).toHaveAttribute('data-total-ms', '30000');
    await player.getByRole('button', { name: 'Pause' }).click();
    await expect(player).toHaveAttribute('data-state', 'paused');
    await player.getByRole('button', { name: 'Next scene' }).click();
    await expect(player).toHaveAttribute('data-scene', '1');
    await player.getByRole('button', { name: 'Next scene' }).click();
    await expect(page.getByTestId('uc-sb-preview-stage')).toContainText('Step 1');
    await player.getByRole('button', { name: /Go to 7:/ }).click();
    await expect(player).toHaveAttribute('data-scene', '6');
    await player.getByRole('button', { name: 'Previous scene' }).click();
    await expect(player).toHaveAttribute('data-scene', '5');
    // Text alternative lists every scene.
    await expect(page.getByRole('list', { name: 'Text alternative (all scenes)' }).getByRole('listitem')).toHaveCount(7);
  });

  test('with reduced motion the storyboard does not autoplay and shows static slides', async ({ page }) => {
    await open(page, '/usecases', { lang: 'en', motion: 'reduce' });
    await openSeed(page, 'Storyboard');
    await page.getByRole('button', { name: 'Create storyboard' }).click();
    const player = page.getByTestId('uc-sb-preview');
    await expect(player).toHaveAttribute('data-state', 'paused');
    await expect(page.getByTestId('uc-sb-preview-stage')).toHaveClass(/static/);
  });

  test('stops local read-aloud when either presentation player is paused', async ({ page }) => {
    await page.addInitScript(() => {
      const events: string[] = [];
      Object.defineProperty(window, '__storySpeechEvents', { value: events });
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true, value: {
          cancel: () => events.push('cancel'), speak: () => events.push('speak'), getVoices: () => [],
        },
      });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        configurable: true, value: class { constructor(public text: string) {} },
      });
    });
    const events = () => page.evaluate(() => {
      const value: unknown = Reflect.get(window, '__storySpeechEvents');
      if (!Array.isArray(value) || !value.every((event: unknown): event is string => typeof event === 'string')) throw new Error('Speech log is unavailable');
      return value;
    });
    await open(page, '/usecases', { lang: 'en', motion: 'full' });
    await openSeed(page, 'Storyboard');
    await page.getByRole('switch', { name: 'Read captions aloud' }).check();
    await page.getByRole('button', { name: 'Create storyboard' }).click();
    const preview = page.getByTestId('uc-sb-preview');
    await expect.poll(async () => (await events()).filter((e) => e === 'speak').length).toBeGreaterThan(0);
    const spoke = (await events()).filter((e) => e === 'speak').length;
    await preview.getByRole('button', { name: 'Pause' }).click();
    await expect.poll(async () => (await events()).at(-1)).toBe('cancel');
    await preview.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(async () => (await events()).filter((e) => e === 'speak').length).toBeGreaterThan(spoke);
    await page.getByRole('button', { name: 'Play full screen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Storyboard playback' });
    await expect.poll(async () => (await events()).at(-1)).toBe('speak');
    await dialog.getByRole('button', { name: 'Pause' }).click();
    await expect.poll(async () => (await events()).at(-1)).toBe('cancel');
    await page.keyboard.press('Escape');
  });

  test('storyboard plays full screen for about 30 s with telops of at most 20 characters', async ({ page }) => {
    await open(page, '/usecases', { lang: 'ja' });
    await page.getByRole('button', { name: /確実な納期を即答する/ }).click();
    await page.getByRole('tab', { name: 'ストーリーボード' }).click();
    await page.getByRole('radio', { name: /ボールド/ }).check();
    await page.getByRole('button', { name: 'ストーリーボードを作成' }).click();
    const total = Number(await page.getByTestId('uc-sb-total').getAttribute('data-total-ms'));
    expect(total).toBeGreaterThanOrEqual(25_000);
    expect(total).toBeLessThanOrEqual(35_000);
    await page.locator('.uc-sb-details > summary').click();
    const telops = await page.locator('.uc-sb-details tbody strong').allInnerTexts();
    expect(telops.length).toBeGreaterThan(3);
    for (const t of telops) expect(Array.from(t).length).toBeLessThanOrEqual(20);
    await page.getByRole('button', { name: '全画面で再生' }).click();
    const dialog = page.getByRole('dialog', { name: 'ストーリーボードの再生' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('data-total-ms', String(total));
    await expect(dialog).toHaveClass(/uc-style-bold/);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('presents the value, illustration and created apps, and preserves their audience boundaries', async ({ page }) => {
    await open(page, '/usecases', { lang: 'en', motion: 'full' });
    const cases = demoUseCases().map((item) => item.id === 'uc-demo-biz-promise' ? {
      ...item,
      presentation: {
        executiveSummary: 'A faster response is a hypothesis to verify.',
        narrative: 'Sales reviews orders and stock.',
        processStages: [],
        illustration: {
          alt: 'A salesperson checking stock', background: '#ffffff',
          shapes: Array.from({ length: 4 }, (_, i) => ({ type: 'rect', x: i * 40, y: 30, width: 30, height: 30, fill: '#005a9e' })),
        },
      },
    } : item);
    const uiRecord = {
      createdAt: '2026-11-29T00:00:00.000Z', requested: 'chat', lang: 'en', classification: 'internal',
      spec: {
        pattern: 'chat', title: 'INTERNAL MOCK EXAMPLE', rationale: 'Sales asks during a meeting.',
        screens: [{
          id: 'ask', title: 'Ask about delivery', purpose: 'Check the date',
          blocks: [{ type: 'chat', messages: [{ from: 'user', text: 'When can it ship?' }, { from: 'assistant', text: 'Check the stock.' }] }],
        }],
      },
    };
    await seedDeviceData(page, {
      'bas.scope.demo.usecases': JSON.stringify(cases),
      'bas.scope.demo.usecases.uiMocks': JSON.stringify({ 'uc-demo-biz-promise': uiRecord }),
    });
    await page.reload();
    await openSeed(page, 'Mock app');
    await page.getByRole('button', { name: 'Generate mock app', exact: true }).click();
    await page.getByRole('tab', { name: 'Storyboard' }).click();
    const summary = page.getByTestId('uc-sb-summary');
    await expect(summary).toContainText('A faster response is a hypothesis to verify');
    await expect(summary).toContainText('Long order-to-ship lead time');
    await expect(summary).toContainText('Lead time 16 → 10 days');
    await expect(summary).toContainText('expected benefit');
    await expect(summary.getByRole('img', { name: 'A salesperson checking stock' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Show every step as a separate scene' })).not.toBeChecked();
    await page.getByRole('button', { name: 'Create storyboard' }).click();
    const player = page.getByTestId('uc-sb-preview');
    await expect(player.getByRole('img', { name: 'A salesperson checking stock' })).toBeVisible();
    await expect(player.getByRole('list', { name: 'Text alternative (all scenes)' }).getByRole('listitem')).toHaveCount(6);
    await player.getByRole('button', { name: 'Pause' }).click();
    await player.getByRole('button', { name: /Go to 4:/ }).click();
    const ui = player.getByTestId('uc-ui-mock');
    await expect(ui).toContainText('INTERNAL MOCK EXAMPLE');
    await player.getByRole('button', { name: 'Play', exact: true }).click();
    await ui.getByLabel('Type a message').fill('Can it ship tomorrow?');
    await expect(player).toHaveAttribute('data-state', 'paused');
    await ui.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(ui).toContainText('Can it ship tomorrow?');
    await player.getByRole('button', { name: /Go to 5:/ }).click();
    await expect(player.getByTestId('uc-mock')).toBeVisible();

    await page.getByRole('button', { name: 'Play full screen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Storyboard playback' });
    await expect(player).toHaveAttribute('data-state', 'paused');
    await expect(dialog.getByRole('img', { name: 'A salesperson checking stock' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Pause' }).click();
    for (let i = 0; i < 3; i++) await dialog.getByRole('button', { name: 'Next scene' }).click();
    const fullScreenUi = dialog.getByTestId('uc-ui-mock');
    await expect(fullScreenUi).toContainText('INTERNAL MOCK EXAMPLE');
    await dialog.getByRole('button', { name: 'Close', exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(fullScreenUi.getByLabel('Type a message')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
    await fullScreenUi.getByLabel('Type a message').pressSequentially('Can it ship tomorrow?');
    await expect(fullScreenUi.getByLabel('Type a message')).toHaveValue('Can it ship tomorrow?');
    await expect(dialog).toHaveAttribute('data-state', 'paused');
    expect(await scan(page, '[data-testid="uc-sb-player"]')).toEqual([]);
    await dialog.getByRole('button', { name: 'Next scene' }).click();
    await dialog.getByRole('button', { name: 'Next scene' }).click();
    await expect(dialog.getByTestId('uc-sb-scene')).toContainText('Lead time 16 → 10 days');
    await expect(dialog.getByTestId('uc-sb-scene')).toContainText('expected benefit, not a measured result');
    await page.keyboard.press('Escape');

    await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
    await page.reload();
    await expect(page.getByTestId('uc-sb-preview').getByRole('img', { name: 'A salesperson checking stock' })).toBeVisible();
    await page.getByTestId('uc-sb-preview').getByRole('button', { name: /Go to 5:/ }).click();
    await expect(page.getByTestId('uc-sb-preview').getByTestId('uc-mock')).toBeVisible();
    await page.getByTestId('audience-toggle').click();
    await expect(page.getByTestId('uc-sb-summary')).toContainText('hidden in the external view');
    await expect(page.getByTestId('uc-detail')).not.toContainText('INTERNAL MOCK EXAMPLE');
    await expect(page.getByTestId('uc-sb-preview').getByTestId('uc-ui-mock')).toHaveCount(0);
    await expect(page.getByTestId('uc-sb-preview').getByTestId('uc-mock')).toBeVisible();
  });

  test('opens a saved legacy animation through the storyboard without losing its detailed steps', async ({ page }) => {
    await open(page, '/usecases', { lang: 'en' });
    await seedDeviceData(page, {
      'bas.scope.demo.usecases.animations': JSON.stringify({
        'uc-demo-biz-promise': { createdAt: '2026-11-29T00:00:00.000Z' },
      }),
    });
    await page.goto('/#/usecases?uc=uc-demo-biz-promise&tab=animation');
    await page.reload();
    await expect(page.getByRole('tab', { name: 'Storyboard' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: 'Animation', exact: true })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: 'Show every step as a separate scene' })).toBeChecked();
    await expect(page.getByTestId('uc-sb-preview').getByRole('list', { name: 'Text alternative (all scenes)' }).getByRole('listitem')).toHaveCount(7);
    await expect(page.getByRole('button', { name: 'Create storyboard again' })).toBeVisible();
  });

  test('removes previously displayed internal mock data immediately when the audience changes', async ({ page }) => {
    await open(page, '/usecases', { lang: 'en', motion: 'reduce' });
    const cases = demoUseCases().map((item) => item.id === 'uc-demo-biz-promise' ? { ...item, relatedIds: ['issue-skills'] } : item);
    await seedDeviceData(page, { 'bas.scope.demo.usecases': JSON.stringify(cases) });
    await page.reload();
    await openSeed(page, 'Mock app');
    await page.getByRole('button', { name: 'Generate mock app', exact: true }).click();
    await expect(page.getByTestId('uc-mock')).toContainText('Transferring expert skills');
    await page.getByTestId('audience-toggle').click();
    await expect(page.getByTestId('uc-mock')).not.toContainText('Transferring expert skills');
    await expect(page.getByTestId('uc-mock')).toContainText('Enter the order');

    await page.getByTestId('audience-toggle').click();
    await page.getByRole('tab', { name: 'Storyboard' }).click();
    await page.getByRole('button', { name: 'Create storyboard' }).click();
    const preview = page.getByTestId('uc-sb-preview');
    await preview.getByRole('button', { name: /Go to 4:/ }).click();
    await expect(preview.getByTestId('uc-mock')).toContainText('Transferring expert skills');
    await page.getByTestId('audience-toggle').click();
    await expect(preview.getByTestId('uc-mock')).not.toContainText('Transferring expert skills');
    await expect(preview.getByTestId('uc-mock')).toContainText('Enter the order');
  });

  test('keeps the presentation and embedded mock usable at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, '/usecases', { lang: 'en', motion: 'reduce' });
    await openSeed(page, 'Mock app');
    await page.getByRole('button', { name: 'Generate mock app', exact: true }).click();
    await page.getByRole('tab', { name: 'Storyboard' }).click();
    await page.getByRole('button', { name: 'Create storyboard' }).click();
    const preview = page.getByTestId('uc-sb-preview');
    await preview.getByRole('button', { name: /Go to 4:/ }).click();
    await expect(preview.getByTestId('uc-mock')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    await page.getByRole('button', { name: 'Play full screen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Storyboard playback' });
    for (let i = 0; i < 3; i++) await dialog.getByRole('button', { name: 'Next scene' }).click();
    const mock = dialog.getByTestId('uc-mock');
    await mock.getByRole('button', { name: 'Screen 2: Form' }).click();
    await mock.getByLabel('Enter the order').fill('Order 123');
    await expect(mock.getByLabel('Enter the order')).toHaveValue('Order 123');
    expect(await dialog.locator('.uc-sb-frame').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    expect(await scan(page, '[data-testid="uc-sb-player"]')).toEqual([]);
    await page.keyboard.press('Escape');
  });

  test('generates an interactive mock app of 1 to 3 screens labelled as mock', async ({ page }) => {
    await open(page, '/usecases', { lang: 'en' });
    await openSeed(page, 'Mock app');
    await page.getByRole('button', { name: 'Generate mock app' }).click();
    const mock = page.getByTestId('uc-mock');
    const n = Number(await mock.getAttribute('data-screens'));
    expect(n).toBeGreaterThanOrEqual(1);
    expect(n).toBeLessThanOrEqual(3);
    await expect(mock.getByText('Mock', { exact: true })).toBeVisible();
    await mock.getByRole('button', { name: /Screen 2: Form/ }).click();
    await mock.getByLabel('Enter the order').fill('Order from e2e');
    await mock.getByRole('button', { name: 'Submit (mock)' }).click();
    await mock.getByRole('button', { name: /Screen 1: List/ }).click();
    await expect(mock.getByRole('cell', { name: 'Order from e2e' })).toBeVisible();
  });

  test('a use case added in a project is not visible in the demo (G-007)', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('uc.e2e.proj')) return;
      sessionStorage.setItem('uc.e2e.proj', '1');
      localStorage.setItem('bas.projects', JSON.stringify({
        state: {
          companies: [{ id: 'co-e2e', name: 'E2E Co', createdAt: '2026-11-01T00:00:00.000Z' }],
          projects: [{ id: 'pj-e2e', companyId: 'co-e2e', name: 'E2E Project', createdAt: '2026-11-01T00:00:00.000Z', step: 'define' }],
          target: { kind: 'project', projectId: 'pj-e2e' },
          lastProjectId: 'pj-e2e',
          demoStep: 'define',
        },
        version: 1,
      }));
    });
    await open(page, '/usecases', { lang: 'en' });
    await expect(page.getByText('No use cases registered yet.')).toBeVisible();
    await page.getByRole('button', { name: 'New use case' }).click();
    await page.locator('#uc-name').fill('Project only case');
    await page.getByRole('button', { name: 'Register', exact: true }).click();
    await expect(page.getByTestId('uc-list').getByRole('button', { name: /Project only case/ })).toBeVisible();

    const projectRegistry = await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('bas.projects')!);
      s.state.target = { kind: 'demo' };
      return JSON.stringify(s);
    });
    await seedDeviceData(page, { 'bas.projects': projectRegistry });
    await page.goto('/#/usecases');
    await page.reload();
    await expect(page.getByTestId('uc-list').getByRole('button', { name: new RegExp(SEED) })).toBeVisible();
    await expect(page.getByTestId('uc-list').getByRole('button', { name: /Project only case/ })).toHaveCount(0);
  });
});

test.describe('Data catalog (FR-159〜162, FR-169〜172)', () => {
  test('uses the available screen width at desktop and mobile sizes', async ({ page }) => {
    await open(page, '/catalog', { lang: 'en' });

    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      const widths = await page.locator('.uc-catalog-screen').evaluate((screen) => {
        const bounds = screen.getBoundingClientRect();
        return [...screen.children].map((child) => {
          const childBounds = child.getBoundingClientRect();
          return { width: childBounds.width, left: childBounds.left, screenWidth: bounds.width, screenLeft: bounds.left };
        });
      });

      expect(widths.length).toBeGreaterThan(0);
      for (const child of widths) {
        expect(child.width).toBeGreaterThanOrEqual(child.screenWidth - 1);
        expect(Math.abs(child.left - child.screenLeft)).toBeLessThanOrEqual(1);
      }
    }
  });

  test('imports a CSV, shows the 4 reconciliation categories and adds missing entities to ToDos once', async ({ page }) => {
    await open(page, '/catalog', { lang: 'en' });
    await page.getByTestId('uc-import-file').setInputFiles({ name: 'catalog.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV, 'utf8') });
    await expect(page.getByTestId('uc-import-status')).toContainText('Imported 4 items');
    await expect(page.getByTestId('uc-import-status')).toContainText('Item 5: invalid name');
    const count = async (c: string) => Number(await page.getByTestId(`uc-recon-${c}`).getAttribute('data-count'));
    expect(await count('match')).toBeGreaterThanOrEqual(2);
    expect(await count('difference')).toBe(1);
    expect(await count('catalogOnly')).toBe(1);
    const basOnly = await count('basOnly');
    expect(basOnly).toBeGreaterThan(0);
    await page.getByTestId('uc-recon-difference').click();
    await expect(page.locator('tr[data-category]')).toHaveCount(1);
    await expect(page.locator('tr[data-category="difference"]')).toContainText('Billing document');

    await page.getByRole('button', { name: /Add entities missing from the catalog to ToDos/ }).click();
    await expect(page.getByTestId('uc-todos')).toHaveAttribute('data-count', String(basOnly));
    await page.getByRole('button', { name: /Add entities missing from the catalog to ToDos/ }).click();
    await expect(page.getByTestId('uc-todo-status')).toContainText('No new ToDos');
    await expect(page.getByTestId('uc-todos')).toHaveAttribute('data-count', String(basOnly));
    await expect(page.getByTestId('uc-todos')).toContainText('Related use cases:');
  });

  test('rejects a file over 5 MB and keeps the existing import', async ({ page }) => {
    await open(page, '/catalog', { lang: 'en' });
    await page.getByTestId('uc-import-file').setInputFiles({ name: 'catalog.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV, 'utf8') });
    await expect(page.getByTestId('uc-import-status')).toContainText('Imported 4 items');
    await page.getByTestId('uc-import-file').setInputFiles({ name: 'big.csv', mimeType: 'text/csv', buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 'a') });
    await expect(page.getByTestId('uc-import-status')).toContainText('too large');
    await expect(page.getByTestId('uc-recon-difference')).toHaveAttribute('data-count', '1');
  });

  test('explicit links can be added and removed in the matrix', async ({ page }) => {
    await open(page, '/catalog', { lang: 'en' });
    const btn = page.getByTestId('uc-matrix').locator('button[data-link]').first();
    const key = await btn.getAttribute('data-link');
    await btn.click();
    await expect(page.locator(`button[data-link="${key}"]`)).toHaveAttribute('aria-pressed', 'true');
    await page.locator(`button[data-link="${key}"]`).click();
    await expect(page.locator(`button[data-link="${key}"]`)).toHaveAttribute('aria-pressed', 'false');
  });

  test('falls back to 2D and the table when WebGL is unavailable', async ({ page }) => {
    await page.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (/webgl/i.test(type)) return null;
        return (orig as (...a: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof orig;
    });
    await open(page, '/catalog', { lang: 'en' });
    const viewer = page.getByTestId('uc-viewer');
    await expect(viewer).toHaveAttribute('data-webgl', 'false');
    await expect(page.getByTestId('uc-viewer-fallback')).toBeVisible();
    await expect(viewer.getByRole('button', { name: '3D' })).toBeDisabled();
    await expect(viewer).toHaveAttribute('data-mode', '2d');
    await viewer.getByRole('button', { name: 'Entities', exact: true }).click();
    await page.getByTestId('uc-entities').getByRole('button', { name: 'Invoice', exact: true }).click();
    await expect(viewer.locator('[data-entity-node="de-invoice"]')).toHaveClass(/sel/);
    await viewer.locator('.uc-viewer-box').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const target = await viewer.evaluate((root) => {
      const frame = root.querySelector('.uc-viewer-box')!.getBoundingClientRect();
      for (const g of root.querySelectorAll('[data-entity-node]')) {
        const r = g.querySelector('rect')!.getBoundingClientRect();
        const id = g.getAttribute('data-entity-node')!;
        if (id !== 'de-invoice' && r.left > frame.left + 4 && r.right < frame.right - 4 && r.top > frame.top + 4 && r.bottom < frame.bottom - 4) {
          return { id, x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
      }
      return null;
    });
    expect(target).not.toBeNull();
    await page.mouse.click(target!.x, target!.y);
    await expect(page.locator(`tr[data-entity-id="${target!.id}"]`)).toHaveAttribute('data-selected', 'true');
    await expect(viewer).toHaveAttribute('data-selected', target!.id);
  });
});

test.describe('Use cases and catalog: accessibility and language', () => {
  for (const lang of ['ja', 'en'] as Lang[]) {
    test(`axe ${lang} /usecases`, async ({ page }) => {
      await open(page, '/usecases', { lang });
      await page.waitForTimeout(400);
      expect(await scan(page)).toEqual([]);
      await page.goto('/#/usecases?uc=uc-demo-biz-promise&tab=animation');
      await page.getByRole('button', { name: lang === 'ja' ? 'ストーリーボードを作成' : 'Create storyboard' }).click();
      await expect(page.getByTestId('uc-sb-preview')).toBeVisible();
      await expect(page.getByTestId('uc-sb-total')).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      expect(await scan(page)).toEqual([]);
      await page.getByRole('tab', { name: lang === 'ja' ? 'モックアプリ' : 'Mock app' }).click();
      await page.getByRole('button', { name: lang === 'ja' ? 'モックアプリを生成' : 'Generate mock app' }).click();
      await page.evaluate(() => window.scrollTo(0, 0));
      expect(await scan(page)).toEqual([]);
      await page.goto('/#/usecases?uc=new');
      await expect(page.locator('#uc-name')).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });

    test(`axe ${lang} /catalog`, async ({ page }) => {
      await open(page, '/catalog', { lang });
      await page.waitForTimeout(400);
      expect(await scan(page)).toEqual([]);
      await page.getByTestId('uc-import-file').setInputFiles({ name: 'catalog.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV, 'utf8') });
      await expect(page.getByTestId('uc-recon-match')).toBeVisible();
      await page.getByTestId('uc-entities').locator('tbody button').first().click();
      await expect(page.getByTestId('uc-entity-detail')).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });
  }

  test('English screens contain no Japanese (no user-typed data present)', async ({ page }) => {
    await open(page, '/usecases', { lang: 'en' });
    expect(await mainText(page)).not.toMatch(JAPANESE);
    for (const tab of ['Edit', 'Storyboard', 'Mock app'] as const) {
      await page.goto('/#/usecases?uc=uc-demo-it-data');
      await page.getByRole('tab', { name: tab }).click();
      const create = { Edit: null, Storyboard: 'Create storyboard', 'Mock app': 'Generate mock app' }[tab];
      if (create) await page.getByRole('button', { name: create }).click();
      const text = await mainText(page);
      expect(text.match(new RegExp(`.{0,30}${JAPANESE.source}.{0,30}`))?.[0] ?? '', tab).toBe('');
    }
    await page.goto('/#/usecases?uc=derived-sol-e-invoice');
    expect(await mainText(page)).not.toMatch(JAPANESE);
    await page.goto('/#/catalog');
    await page.getByTestId('uc-entities').locator('tbody button').first().click();
    const text = await mainText(page);
    expect(text.match(new RegExp(`.{0,30}${JAPANESE.source}.{0,30}`))?.[0] ?? '').toBe('');
  });
});
