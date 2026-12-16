import { expect, test } from '@playwright/test';
import { expandBrief, open, scan, seedDeviceData } from './helpers.ts';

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

  test('FR-414: digs into a cause with notes and Copilot, shows the sources on hover and leads to the deliverable', async ({ page }) => {
    const MAIL = 'https://outlook.office.com/mail/id/AAMk-lead';
    const DOC = 'https://contoso.sharepoint.com/sites/Ops/Shared%20Documents/schedule.xlsx';
    await page.route('**/relay/status', (route) => route.fulfill({ json: {
      secrets: { foundryKey: true }, connection: { endpoint: 'https://test.invalid', deployment: 'fixture', apiVersion: '2024-10-21' },
      connectionVerifiedAt: '2026-01-01T00:00:00Z', workiq: { method: 'cli', signedIn: true, verifiedAt: '2026-01-01T00:00:00Z' },
    } }));
    await page.route('**/relay/workiq/ask', (route) => route.fulfill({ json: { sections: [{
      key: 'topic-1', question: '理由', fetchedAt: '2026-11-01T00:00:00Z', sensitivity: 'General',
      answer: '生産計画は毎週月曜に表計算で手作業で組み直している。[1] 急ぎの注文が入ると全体を組み直すため 2 日かかる[2]。',
      citations: [{ title: 'Re: 今週の生産計画', url: MAIL }, { title: 'schedule.xlsx', url: DOC }],
    }] } }));
    const prompts: string[] = [];
    await page.route('**/relay/ai', (route) => {
      prompts.push(String(route.request().postDataJSON().prompt));
      return route.fulfill({ json: { inputTokens: 100, outputTokens: 100, text: JSON.stringify({
        summary: '計画を手作業で組み直すことが遅れにつながっている。',
        facts: [{ text: '計画は毎週月曜に手作業で組み直している', sources: [1] }, { text: '担当者は 1 人だけ', sources: [] }],
        whys: [{ text: '急ぎの注文の割り込み方が決まっていない', sources: [2] }],
        unknowns: ['組み直しにかかる時間の実測'],
      }) } });
    });
    await open(page, '/why?focus=cause:cause-manual-scheduling&zoom=detail');
    await seedDeviceData(page, { 'bas.ai.settings': JSON.stringify({ state: { provider: 'foundry', liveEnabled: true, sendConsent: true, authMethod: 'apiKey' }, version: 1 }) });
    await page.reload();
    await expect(page.getByTestId('why-focus')).toHaveAttribute('data-key', 'cause:cause-manual-scheduling');
    await expect(page.getByTestId('why-next').locator('li[data-action="deliverable"] a')).toHaveAttribute('href', /deliverables.*step=asis/);
    await expect(page.getByTestId('why-next').locator('li[data-action="step"]')).toContainText('現状分析 の検討に使われます');

    await page.getByTestId('why-dig-open').click();
    const dig = page.getByTestId('why-dig');
    await expect(dig).toBeVisible();
    await page.getByTestId('why-dig-memo').fill('先月の会議で、計画担当が「月曜は計画で半日つぶれる」と言っていた');
    await dig.getByRole('radio', { name: '聞いた話' }).check();
    await page.getByTestId('why-dig-memo-save').click();
    await expect(page.getByTestId('why-dig-notes').locator('li')).toHaveCount(1);
    await expect(page.getByTestId('why-dig-notes')).toContainText('聞いた話');

    await page.getByTestId('why-dig-run').click();
    const result = page.getByTestId('why-dig-result');
    await expect(result).toBeVisible();
    expect(prompts.some((p) => p.includes('Re: 今週の生産計画'))).toBe(true);
    await expect(page.getByTestId('why-dig-facts').locator('li')).toHaveCount(1);
    // The fact the model gave no source for is not shown as a fact.
    await expect(page.getByTestId('why-dig-unknowns')).toContainText('担当者は 1 人だけ（情報源で確かめられていません）');
    const sources = page.getByTestId('why-dig-sources').getByTestId('why-cite-link');
    await expect(sources).toHaveCount(2);
    await expect(sources.first()).toHaveAttribute('data-kind', 'mail');
    await expect(sources.nth(1)).toHaveAttribute('data-kind', 'excel');
    await expect(sources.first()).toHaveAttribute('target', '_blank');

    await sources.first().hover();
    const card = page.getByTestId('why-cite-card');
    await expect(card).toBeVisible();
    await expect(card).toContainText('メール');
    await expect(card).toContainText('Outlook');
    await expect(card).toContainText('Copilot が 2026');
    await expect(card).toContainText('生産計画は毎週月曜に表計算で手作業で組み直している。');
    expect(await scan(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(dig).toBeVisible();

    await page.getByTestId('why-dig-add-why').first().click();
    await page.getByTestId('why-dig-close').click();
    await expect(dig).toHaveCount(0);
    await expect(page.getByTestId('why-dig-open')).toContainText('メモ 1 件');
    await expect(page.locator('.why-screen')).toContainText('急ぎの注文の割り込み方が決まっていない');
    await expect(page.getByTestId('why-focus-cites').getByTestId('why-cite-link').first()).toBeVisible();
    await page.getByTestId('why-next').locator('li[data-action="deliverable"] a').click();
    await expect(page).toHaveURL(/deliverables.*step=asis/);
  });
});
