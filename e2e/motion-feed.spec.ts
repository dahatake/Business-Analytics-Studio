import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { PARAMS } from '../src/config/params.ts';
import { expandAsisGroup, open, scan, seedDeviceData, setup } from './helpers.ts';

test.describe('F-3.1.5 motion and sound', () => {
  test('original BGM loops without signing in and respects the sound controls', async ({ page }) => {
    await page.route('**/relay/status', (route) => route.fulfill({ json: { entra: { signedIn: false } } }));
    await page.addInitScript(() => {
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
        start.apply(this, args);
        const ctx = this.context;
        const buffer = this.buffer;
        if (!(ctx instanceof AudioContext) || !buffer || !this.loop) return;
        const data = buffer.getChannelData(0);
        const peak = data.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
        const signals = { duration: buffer.duration, peak, seam: Math.abs(data[0]! - data[data.length - 1]!) };
        const html = document.documentElement;
        html.dataset.bgmScore = JSON.stringify(signals);
        const analyser = ctx.createAnalyser();
        this.connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        const observeSignal = () => {
          analyser.getFloatTimeDomainData(samples);
          if (samples.some((value) => Math.abs(value) > 0.003)) html.dataset.bgmSignal = 'present';
          else frame = requestAnimationFrame(observeSignal);
        };
        let frame = requestAnimationFrame(observeSignal);
        this.addEventListener('ended', () => {
          cancelAnimationFrame(frame);
          analyser.disconnect();
          html.dataset.bgmEnded = String(Number(html.dataset.bgmEnded ?? 0) + 1);
        }, { once: true });
        html.dataset.bgmStarted = String(Number(html.dataset.bgmStarted ?? 0) + 1);
      };
    });
    await open(page, '/settings', { lang: 'en' });
    const html = page.locator('html');
    const bgm = page.getByRole('switch', { name: 'Background music' });
    await expect(bgm).toBeDisabled();
    expect(await html.getAttribute('data-bgm-started')).toBeNull();
    await page.getByTestId('sound-toggle').click();
    await expect(html).toHaveAttribute('data-bgm-started', '1');
    await expect(html).toHaveAttribute('data-bgm-signal', 'present');
    const score = JSON.parse((await html.getAttribute('data-bgm-score'))!) as { duration: number; peak: number; seam: number };
    expect(score.duration).toBeCloseTo(32 * 60 / 76);
    expect(score.peak).toBeGreaterThan(0.05);
    expect(score.peak).toBeLessThan(1);
    expect(score.seam).toBeLessThan(0.001);
    await bgm.click();
    await expect(html).toHaveAttribute('data-bgm-ended', '1');
    await bgm.click();
    await expect(html).toHaveAttribute('data-bgm-started', '2');
    await page.getByTestId('sound-toggle').click();
    await expect(html).toHaveAttribute('data-bgm-ended', '2');
  });

  test('OS reduced-motion: no opening, data-motion=reduced, animations disabled', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await setup(page, { motion: 'system', skipOpening: false, skipLaunch: true });
    await page.goto('/#/');
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
    await expect(page.getByTestId('opening')).toHaveCount(0);
    const durations = await page.evaluate(() => ['.panel', '.aurora', '.main'].map((s) => getComputedStyle(document.querySelector(s)!).animationDuration));
    expect(durations.every((d) => d === '0s')).toBe(true);
  });

  test('full motion: the cinematic opening plays and can be skipped', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await setup(page, { motion: 'system', skipOpening: false });
    await page.goto('/#/');
    await expect(page.getByTestId('opening')).toBeVisible();
    // FR-076: the splash shows the application name only, never the sample customer's name.
    await expect(page.getByTestId('opening')).toContainText('Business Analytics Studio');
    await expect(page.getByTestId('opening')).not.toContainText(/青空精機|Aozora|架空|fictional/);
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'full');
    await page.getByRole('button', { name: /スキップ|Skip/ }).click();
    await expect(page.getByTestId('opening')).toHaveCount(0);
    // Start-up step 2 follows the splash.
    await expect(page.getByTestId('launch-screen')).toBeVisible();
    await page.getByTestId('launch-open-demo').click();
    await expect(page.locator('main#main')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('opening')).toBeVisible();
    await expect(page.locator('main#main')).toHaveCount(0);
    await page.getByRole('button', { name: /スキップ|Skip/ }).click();
    await expect(page.getByTestId('opening')).toHaveCount(0);
    await expect(page.locator('main#main')).toBeVisible();
    await expect(page.getByTestId('launch-screen')).toHaveCount(0);
  });

  test('Esc closes the opening', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await setup(page, { motion: 'full', skipOpening: false });
    await page.goto('/#/');
    await expect(page.getByTestId('opening')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('opening')).toHaveCount(0);
  });

  test('the opening closes itself and shows the selection screen', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await setup(page, { motion: 'full', skipOpening: false });
    await page.goto('/#/');
    await expect(page.getByTestId('opening')).toBeVisible();
    await expect(page.getByTestId('launch-screen')).toHaveCount(0);
    await expect(page.getByTestId('opening')).toHaveCount(0, { timeout: PARAMS.openingDurationMs + 3000 });
    await expect(page.getByTestId('launch-screen')).toBeVisible();
  });

  test('startup failure stays visible and retry shows the opening', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await setup(page, { motion: 'full', skipOpening: false });
    await page.route('**/device/state', (route) => route.fulfill({ status: 503, json: { error: 'deviceUnavailable' } }));
    await page.goto('/#/');
    await expect(page.getByTestId('device-startup-error')).toBeVisible();
    await expect(page.getByTestId('opening')).toHaveCount(0);
    await page.unroute('**/device/state');
    await page.getByRole('button', { name: /再読み込み|Reload/ }).click();
    await expect(page.getByTestId('opening')).toBeVisible();
    await page.getByRole('button', { name: /スキップ|Skip/ }).click();
    await expect(page.getByTestId('launch-screen')).toBeVisible();
  });

  test('reduced motion also stops Fluent UI motion (Web Animations), not only CSS animations', async ({ page }) => {
    const running = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, '/', { lang: 'en', motion: 'reduce' });
    await page.goto('/#/ai-settings');
    await expect(page.getByTestId('ai-settings-dialog')).toBeVisible();
    expect(await running()).toBe(0);
    await page.keyboard.press('Escape');
    await page.goto('/#/home');
    await page.getByTestId('motion-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'full');
    await page.goto('/#/ai-settings');
    await expect(page.getByTestId('ai-settings-dialog')).toBeVisible();
    expect(await running()).toBeGreaterThan(0);
  });

  test('the in-app motion toggle overrides the OS and persists', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, '/', { motion: 'full', lang: 'en' });
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'full');
    await page.getByTestId('motion-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
    await expect(page.getByTestId('motion-toggle')).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  });

  test('cinematic connections move, finish within five seconds, replay, and retain keyboard detail in reduced mode', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, '/home', { motion: 'full', lang: 'en' });
    const map = page.getByTestId('strategy-map');
    const replay = page.getByTestId('strategy-replay');
    const traces = map.locator('.strategy-flow');
    await expect(traces.first()).toBeAttached();
    // Light uses the registered paths only; it neither adds relationships nor lights draft paths.
    const connections = await map.locator('.strategy-link:not([data-draft])').evaluateAll((els) => els.map((el) => el.getAttribute('d')));
    expect(await traces.evaluateAll((els) => els.map((el) => el.getAttribute('d')))).toEqual(connections);
    await expect(page.getByTestId('strategy-motion-help')).toContainText('not actual activity');
    await replay.click();
    const offset = () => traces.first().evaluate((el) => getComputedStyle(el).strokeDashoffset);
    const start = await offset();
    await expect.poll(offset).not.toBe(start);
    const duration = await traces.first().evaluate((el) => el.getAnimations()[0]!.effect!.getComputedTiming().endTime);
    expect(Number(duration)).toBeLessThanOrEqual(5000);
    await expect.poll(() => traces.first().evaluate((el) => getComputedStyle(el).opacity), { timeout: 6000 }).toBe('0');
    // Wait for completion, not just the transparent beginning of a cycle.
    await expect.poll(() => traces.first().evaluate((el) => el.getAnimations()[0]?.playState ?? 'finished'), { timeout: 6000 }).toBe('finished');

    const issue = page.locator('[id="stg-node-issue:issue-lead-time"]');
    await issue.focus();
    await expect(map).toHaveClass(/has-focus/);
    const highlightedLinks = await map.locator('.strategy-link.is-related:not([data-draft])').count();
    await expect(traces).toHaveCount(highlightedLinks);
    // Replay replaces only decorative shapes, never the focused link or its keyboard target.
    await replay.evaluate((el: HTMLButtonElement) => el.click());
    await expect(issue).toBeFocused();
    expect(await traces.first().evaluate((el) => el.getAnimations()[0]!.playState)).toBe('running');

    await page.getByTestId('motion-toggle').click();
    await expect(page.getByTestId('motion-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(replay).toBeDisabled();
    await expect(traces.first()).toBeHidden();
    await expect(page.getByTestId('strategy-motion-help')).toContainText('Connections, highlights and breakdowns remain');
    await issue.focus();
    await expect(map).toHaveClass(/has-focus/);
    const detail = page.getByTestId('stg-toggle-issue:issue-lead-time');
    await detail.focus();
    await page.keyboard.press('Enter');
    await expect(detail).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[id="stg-row-issue:issue-lead-time-impact"]')).toBeAttached();
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await scan(page, '[data-testid="strategy-panel"]')).toEqual([]);

    await page.getByTestId('strategy-level-overview').click();
    await page.getByTestId('motion-toggle').click();
    await expect(replay).toBeEnabled();
    await replay.click();
    expect(await page.getByTestId('strategy-map-overview').locator('.strategy-flow').first()
      .evaluate((el) => el.getAnimations()[0]!.playState)).toBe('running');
  });

  test('step chart bars animate in full mode and show identical data immediately in reduced mode', async ({ page }) => {
    await open(page, '/step?step=asis&view=details', { motion: 'full', lang: 'en' });
    await expandAsisGroup(page, 'evidence');
    const bar = page.locator('.step-chart-bar.is-brand').first();
    await expect(bar).toBeAttached();
    await expect(bar).toHaveCSS('animation-name', 'grow');
    const width = await bar.evaluate((el) => (el as HTMLElement).style.width);
    await page.getByTestId('motion-toggle').click();
    await expect(page.getByTestId('motion-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(bar).toHaveCSS('animation-duration', '0s');
    await expect(bar).toHaveCSS('transform', 'none');
    expect(await bar.evaluate((el) => (el as HTMLElement).style.width)).toBe(width);
  });

  test('cinematic presentation keeps narrow-screen headings and forced-color relationships readable', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await open(page, '/home', { motion: 'full', lang: 'en' });
    const title = page.getByRole('heading', { level: 1 });
    await expect.poll(async () => {
      const box = (await title.boundingBox())!;
      return box.x + box.width;
    }).toBeLessThanOrEqual(320);
    await page.getByTestId('strategy-level-overview').click();
    await page.emulateMedia({ forcedColors: 'active' });
    const map = page.getByTestId('strategy-map-overview');
    await expect(map.locator('.strategy-flow').first()).toBeHidden();
    await expect(map.locator('.strategy-link').first()).toBeAttached();
    await expect(page.getByTestId('strategy-ov-issue')).toContainText('5 items');
    await page.getByTestId('motion-toggle').click();
    await expect(page.getByTestId('motion-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('strategy-replay')).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  test('sound starts muted; the mute toggle and settings persist', async ({ page }) => {
    await open(page, '/settings', { lang: 'en' });
    const toggle = page.getByTestId('sound-toggle');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('switch', { name: 'Background music' })).toBeDisabled();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('switch', { name: 'Background music' })).toBeEnabled();
    await page.reload();
    await expect(page.getByTestId('sound-toggle')).toHaveAttribute('aria-pressed', 'true');
  });

  test('startup splash visibility is a saved setting', async ({ page }) => {
    await open(page, '/settings', { lang: 'en' });
    const splashToggle = page.getByRole('switch', { name: 'Show the startup splash screen' });
    await expect(splashToggle).not.toBeChecked();
    await splashToggle.check();
    await expect(splashToggle).toBeChecked();

    let releasePack!: () => void;
    let markPackStarted!: () => void;
    const packReady = new Promise<void>((resolve) => { releasePack = resolve; });
    const packStarted = new Promise<void>((resolve) => { markPackStarted = resolve; });
    await page.route('**/data/pack.json', async (route) => { markPackStarted(); await packReady; await route.continue(); });
    await page.reload();
    await packStarted;
    await expect(page.getByTestId('startup-splash')).toBeVisible();
    releasePack();
    await expect(page.locator('main#main')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Show the startup splash screen' })).toBeChecked();

    await page.getByRole('switch', { name: 'Show the startup splash screen' }).uncheck();
    await page.reload();
    await expect(page.getByTestId('startup-splash')).toHaveCount(0);
    await expect(page.locator('main#main')).toBeVisible();
  });
});

test.describe('F-3.4.1 expected business outcomes', () => {
  test('shows source-backed outcomes, detailed hover content, and all KPI/OKR results as an inline card row (FR-337)', async ({ page }) => {
    await open(page, '/', { lang: 'en' });
    // The demo ships fictional contributions; these checks start from a project with no forecast yet.
    await seedDeviceData(page, { 'bas.scope.demo.proj.strategy': JSON.stringify({ types: {}, contributions: [], sections: {} }) });
    await page.reload();
    const outcomes = page.getByRole('region', { name: 'Expected business impact' });
    await expect(outcomes.getByTestId('outcome-preview')).toContainText(/annual benefit stated in pack/i);
    await outcomes.getByTestId('outcome-preview').hover();
    await expect(page.getByRole('tooltip')).toContainText('not a simulation result or an actual result');

    const toggle = outcomes.getByTestId('outcomes-expand');
    const strip = page.getByTestId('outcomes-strip');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(strip).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(strip).toBeVisible();
    await expect(strip.getByTestId('outcome-kpi-kpi-lead-time')).toContainText('No forecast');
    await expect(strip.getByTestId('outcome-okr-okr-demo-delivery')).toBeAttached();
    // One horizontal row inside the window, like the ToDo band.
    const boxes = await strip.locator('.outcome-strip-list > li').evaluateAll((items) => items.map((li) => li.getBoundingClientRect().top));
    expect(boxes.length).toBeGreaterThan(1);
    expect(new Set(boxes.map((top) => Math.round(top))).size).toBe(1);
    const stripBox = (await strip.boundingBox())!;
    expect(stripBox.y + stripBox.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    const violations = (await new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0])
      .include('[data-testid="outcomes-strip"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations;
    expect(violations.map((v) => v.id)).toEqual([]);
    await toggle.click();
    await expect(strip).toBeHidden();
    await toggle.click();

    await seedDeviceData(page, {
      'bas.scope.demo.proj.strategy': JSON.stringify({
        types: {},
        contributions: [{
          id: 'outcome-e2e-contribution',
          solutionId: 'sol-demand-planning',
          kpiId: 'kpi-lead-time',
          lever: 'pilot volume',
          leverUnit: 'units',
          amount: { low: 10, mode: 10, high: 10 },
          effectPerUnit: { low: 0.1, mode: 0.1, high: 0.1 },
          rampStart: '2026-01-01',
          fullEffect: '2026-11-01',
          basis: 'measured',
          evidence: 'pilot report',
        }],
        sections: {},
      }),
    });
    await page.reload();
    const forecast = page.getByTestId('business-outcomes').getByTestId('outcome-preview');
    await expect(forecast).toContainText(/P50|真ん中/);
    await forecast.hover();
    await expect(page.getByRole('tooltip')).toContainText('pilot report');
    // The open state is remembered across reloads.
    await expect(page.getByTestId('outcomes-expand')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('outcomes-strip').getByTestId('outcome-kpi-kpi-lead-time')).toContainText('Forecast available');
  });

  test('FR-382: compact summary cards pop up their related information and open the outcome in Step 2 with the simulation', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, '/', { lang: 'en' });
    // The demo ships fictional contributions; these checks start from a project with no forecast yet.
    await seedDeviceData(page, { 'bas.scope.demo.proj.strategy': JSON.stringify({ types: {}, contributions: [], sections: {} }) });
    await page.reload();
    const nav = page.getByRole('navigation', { name: 'Main screens' });
    await expect(nav.getByRole('link', { name: 'Simulation' })).toHaveCount(0);
    await page.getByTestId('outcomes-expand').click();
    const strip = page.getByTestId('outcomes-strip');
    await expect(strip).toBeVisible();
    // The unfolded row is a strip of summaries, not a page of details (it used to be ~700 px tall).
    await expect.poll(async () => (await strip.boundingBox())!.height).toBeLessThanOrEqual(240);
    const card = strip.getByTestId('outcome-kpi-kpi-lead-time');
    await expect(card).toContainText('No forecast');
    await expect(card).not.toContainText('Sources');

    await card.hover();
    const popup = page.getByRole('tooltip').filter({ has: page.getByTestId('outcome-popup-kpi-kpi-lead-time') });
    await expect(popup).toBeVisible();
    await expect(popup).toContainText('Sources');
    await page.keyboard.press('Escape');
    await expect(popup).toBeHidden();
    // Keyboard focus shows the same popup (WCAG 1.4.13).
    await card.focus();
    await expect(popup).toBeVisible();

    await card.click();
    await expect(page).toHaveURL(/#\/step\?.*step=tobe.*view=outcomes.*outcome=kpi-kpi-lead-time/);
    await expect(page.getByTestId('step-dash')).toHaveAttribute('data-view', 'outcomes');
    await expect(page.getByTestId('step-dash-view-outcomes')).toHaveAttribute('aria-selected', 'true');
    const detail = page.getByTestId('outcome-detail');
    await expect(detail).toHaveAttribute('data-outcome', 'kpi-kpi-lead-time');
    await expect(page.getByTestId('outcome-ws-kpi-kpi-lead-time')).toHaveAttribute('aria-current', 'true');
    // The bar and Step 2 tell the same story about the same outcome.
    await expect(page.getByTestId('outcome-ws-kpi-kpi-lead-time-headline')).toHaveText(await strip.getByTestId('outcome-kpi-kpi-lead-time-headline').textContent() ?? '');
    await expect(page.getByTestId('simulation-workbench')).toBeVisible();
    await expect(page.getByTestId('sim-tab-kpi')).toHaveAttribute('aria-current', 'page');

    // Editing the KPI here updates the outcome everywhere.
    await detail.getByTestId('outcome-kpi-target').fill('3');
    await detail.getByTestId('outcome-kpi-save').click();
    await expect(detail.getByRole('status')).toContainText('Saved');
    await expect(page.getByTestId('outcome-ws-kpi-kpi-lead-time-headline')).toContainText('target 3');
    await expect(strip.getByTestId('outcome-kpi-kpi-lead-time-headline')).toContainText('target 3');
    expect(await scan(page)).toEqual([]);

    // Old simulation links still work.
    await page.goto('/#/optimize?tab=solutions');
    await expect(page).toHaveURL(/#\/step\?.*view=outcomes.*sim=solutions/);
    await expect(page.getByTestId('simulation-workbench')).toBeVisible();
  });

  test(`@perf agreed load: ${PARAMS.liveFeedLoadRatePerSec}/s for ${PARAMS.liveFeedLoadDurationMs / 1000}s keeps p95 latency ≤ ${PARAMS.liveFeedLatencyBudgetP95Ms} ms`, async ({ page }) => {
    test.setTimeout(60_000);
    await open(page, '/', { lang: 'en' });
    await page.evaluate(() => (window as unknown as { __basFeed: { startLoad: () => void } }).__basFeed.startLoad());
    await page.waitForTimeout(PARAMS.liveFeedLoadDurationMs);
    const stats = await page.evaluate(() => (window as unknown as { __basFeed: { stats: () => { count: number; p50: number; p95: number; max: number } } }).__basFeed.stats());
    await page.evaluate(() => (window as unknown as { __basFeed: { stopLoad: () => void } }).__basFeed.stopLoad());
    test.info().annotations.push({ type: 'latency', description: JSON.stringify(stats) });
    console.log('feed render latency under load', JSON.stringify(stats));
    const expected = (PARAMS.liveFeedLoadRatePerSec * PARAMS.liveFeedLoadDurationMs) / 1000;
    expect(stats.count).toBeGreaterThanOrEqual(Math.floor(expected * 0.8));
    expect(stats.p95).toBeLessThanOrEqual(PARAMS.liveFeedLatencyBudgetP95Ms);
  });
});


