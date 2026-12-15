import { expect, test } from '@playwright/test';
import { expandBrief, open, scan } from './helpers.ts';

test.describe('FR-407 why explorer', () => {
  test('walks "why?" from the top issue to a cause and back, by click and by keyboard, at every zoom', async ({ page }) => {
    await open(page, '/why');
    const focus = page.getByTestId('why-focus');
    await expect(focus).toHaveAttribute('data-key', 'issue:issue-lead-time');
    await expect(page.getByTestId('why-bottom-line')).toContainText('優先度 1 位');
    await expect(page.getByTestId('why-depth')).toHaveAttribute('data-depth', '0');

    await page.getByTestId('why-reasons').locator('[data-key="cause:cause-manual-scheduling"]').click();
    await expect(focus).toHaveAttribute('data-key', 'cause:cause-manual-scheduling');
    await expect(page.getByTestId('why-depth')).toHaveAttribute('data-depth', '1');
    await expect(page.getByTestId('why-trail').locator('li')).toHaveCount(2);
    await expect(page.getByTestId('why-announce')).toContainText('表計算での手作業の生産計画');

    // ← goes back along the trail ("so what?"), → takes the first reason again.
    await page.keyboard.press('ArrowLeft');
    await expect(focus).toHaveAttribute('data-key', 'issue:issue-lead-time');
    await expect(page.getByTestId('why-trail').locator('li')).toHaveCount(1);
    await page.keyboard.press('ArrowRight');
    await expect(focus).toHaveAttribute('data-key', /^cause:/);
    await page.getByTestId('why-back').click();
    await expect(focus).toHaveAttribute('data-key', 'issue:issue-lead-time');

    await page.getByTestId('why-zoom-detail').click();
    await expect(page.getByTestId('why-lines')).toContainText('影響');
    expect(await scan(page)).toEqual([]);
    await page.keyboard.press('-');
    await page.keyboard.press('-');
    await expect(page.getByTestId('why-map')).toBeVisible();
    await expect(page.getByTestId('why-map').locator('[aria-current="true"]')).toHaveAttribute('data-key', 'issue:issue-lead-time');
    await page.getByTestId('why-map').locator('[data-key="kpi:kpi-lead-time"]').click();
    await expect(focus).toHaveCount(0);
    await page.getByTestId('why-zoom-link').click();
    await expect(focus).toHaveAttribute('data-key', /kpi-lead-time/);
    expect(await scan(page)).toEqual([]);
  });

  test('a 5 Whys ladder: each step stays a hypothesis until it says how it was confirmed, persists, and stops at five', async ({ page }) => {
    await open(page, '/why?focus=cause-manual-scheduling&zoom=detail');
    const ladder = page.getByTestId('why-ladder');
    const input = ladder.getByTestId('why-ladder-input');
    await input.fill('計画担当が 1 人しかいない');
    await ladder.getByTestId('why-ladder-add').click();
    const step = ladder.getByTestId('why-ladder-step').first();
    await expect(step).toHaveAttribute('data-status', 'hypothesis');
    await expect(step.getByTestId('why-ladder-confirm')).toHaveAttribute('aria-disabled', 'true');
    await step.getByTestId('why-ladder-evidence').fill('計画担当者に聞き取り（11/2）');
    await step.getByTestId('why-ladder-confirm').click();
    await expect(step).toHaveAttribute('data-status', 'confirmed');
    await expect(page.getByTestId('why-focus')).toContainText('1/5');

    // The step is now a reason of the cause, so the trail can go one level deeper.
    await page.getByTestId('why-reasons').locator('[data-key^="why:"]').click();
    await expect(page.getByTestId('why-focus')).toHaveAttribute('data-key', /^why:/);
    await expect(page.getByTestId('why-depth')).toHaveAttribute('data-depth', '1');

    await page.goto('/#/why?focus=cause-manual-scheduling&zoom=detail');
    await expect(ladder.getByTestId('why-ladder-step')).toHaveCount(1);
    await expect(ladder.getByTestId('why-ladder-step').first()).toHaveAttribute('data-status', 'confirmed');
    for (const text of ['2', '3', '4', '5']) {
      await input.fill(`理由 ${text}`);
      await input.press('Enter');
    }
    await expect(ladder.getByTestId('why-ladder-step')).toHaveCount(5);
    await expect(ladder.getByTestId('why-ladder-full')).toBeVisible();
    expect(await scan(page)).toEqual([]);
    await ladder.getByTestId('why-ladder-remove').nth(2).click();
    await expect(ladder.getByTestId('why-ladder-step')).toHaveCount(2);
  });

  test('the external view hides internal ladders and sources', async ({ page }) => {
    await open(page, '/why?focus=cause-manual-scheduling', { audience: 'external' });
    await expect(page.getByTestId('why-focus')).toHaveAttribute('data-key', 'cause:cause-manual-scheduling');
    await expect(page.getByTestId('why-ladder')).toHaveCount(0);
    await expect(page.getByTestId('why-reasons').locator('[data-key="source:src-interview"]')).toHaveCount(0);
  });

  test('the step summary links each figure to its "why?" trail, and jargon is set one size smaller', async ({ page }) => {
    await open(page, '/step?step=asis&view=details');
    await expandBrief(page);
    const link = page.getByTestId('brief-why-link').first();
    await expect(link).toBeVisible();
    await link.click();
    await expect(page.getByTestId('why-focus')).toBeVisible();
    await expect(page).toHaveURL(/#\/why\?focus=/);
    await page.goto('/#/why?focus=kpi-dso');
    await expect(page.getByTestId('why-focus').locator('small.term-note')).toContainText('DSO');
  });

  test('the home and decision view lead with the conclusion and trace the named issue', async ({ page }) => {
    await open(page, '/home');
    await page.getByTestId('proj-stepper').locator('[data-step="asis"]').click();
    const summary = page.getByTestId('ck-summary');
    const details = summary.getByTestId('ck-findings-details');
    await expect(details).not.toHaveAttribute('open', '');
    await details.locator('summary').click();
    await expect(summary.getByTestId('ck-findings')).toBeVisible();
    await summary.getByTestId('brief-answer-why').click();
    await expect(page.getByTestId('why-focus')).toHaveAttribute('data-key', 'issue:issue-lead-time');
    await page.goto('/#/home');
    const home = page.getByTestId('home-bottom-line');
    await expect(home).toBeVisible();
    const ranking = page.getByTestId('strategy-ranking-details');
    await expect(ranking).not.toHaveAttribute('open', '');
    await ranking.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(ranking).toHaveAttribute('open', '');
    expect(await home.evaluate((el) => !!(el.compareDocumentPosition(document.querySelector('[data-testid="strategy-panel"]')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    await home.getByTestId('brief-answer-why').click();
    await expect(page.getByTestId('why-focus')).toHaveAttribute('data-key', 'issue:issue-lead-time');
  });

  test('a missing or hidden requested item never silently opens a different item', async ({ page }) => {
    await open(page, '/why?focus=not-a-real-item');
    await expect(page.locator('.why-empty')).toContainText('指定された項目');
    await expect(page.getByTestId('why-focus')).toHaveCount(0);
    await page.getByRole('link', { name: '最初から' }).click();
    await expect(page.getByTestId('why-focus')).toHaveAttribute('data-key', 'issue:issue-lead-time');
  });

  test('the guidance is grouped on demand without hiding its warning count', async ({ page }) => {
    await open(page, '/deliverables?step=asis');
    const guidance = page.getByTestId('dlv-advice-details');
    await expect(guidance).not.toHaveAttribute('open', '');
    await expect(guidance.locator('summary').first()).toContainText(/確認 \d+ 件/);
    await expect(page.getByTestId('step-advice')).toBeHidden();
    await guidance.locator('summary').first().focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('step-advice')).toBeVisible();
    await expect(page.getByTestId('step-priority')).toBeVisible();
    await guidance.scrollIntoViewIfNeeded();
    expect(await scan(page, '[data-testid="dlv-advice-details"]')).toEqual([]);
  });
});
