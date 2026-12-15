import { expect, test, type Page } from '@playwright/test';
import { JAPANESE, deviceSnapshot, expandAsisGroup, expandBrief, expandStepGroup, open, scan, seedDeviceData, visibleTextExcludingOtherLang, type Lang } from './helpers.ts';
import { STEP_DEFS } from '../src/modules/project/deliverables.ts';
import { samplePack } from '../src/data/sample.ts';

const STEPS = ['asis', 'tobe', 'kpi', 'solution', 'deliverable'] as const;

async function go(page: Page, route: string, lang: Lang = 'ja') {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('bas.e2e.dash')) return;
    sessionStorage.setItem('bas.e2e.dash', '1');
    localStorage.setItem('bas.proj.ui', JSON.stringify({ state: { editor: 'E2E', editMode: true, lens: 'business', analysisLayout: 'split', firstRunDone: true, todoCollapsed: false }, version: 1 }));
  });
  await open(page, route, { lang });
}

/** Every tile tied to an exit criterion must agree with the band, which evaluates the criteria independently. */
async function expectTilesMatchBand(page: Page) {
  const tiles = page.locator('.step-dash-tile[data-todo]');
  const n = await tiles.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const tile = tiles.nth(i);
    const todo = await tile.getAttribute('data-todo');
    const tone = await tile.getAttribute('data-tone');
    const done = await page.getByTestId('dlv-band').getByTestId(`dlv-todo-${todo}`).getAttribute('data-done');
    if (done === 'true') expect(tone, `${todo} is done`).toBe('ok');
    else expect(tone, `${todo} is open`).not.toBe('ok');
  }
}

test.describe('step dashboard', () => {
  for (const { lang, width } of [{ lang: 'ja', width: 1280 }, { lang: 'en', width: 390 }] as const) {
    test(`As-Is details lead with a compact summary and the five highest priorities (${lang}, ${width}px)`, async ({ page }) => {
      await go(page, '/step?step=asis&view=details', lang);
      const issue = samplePack.entities.find((e) => e.kind === 'issue');
      if (!issue || issue.kind !== 'issue') throw new Error('Sample issue is missing');
      const upserts = [
        { ...issue, id: 'issue-e2e-high', name: { ja: '優先度が最も高い課題', en: 'Highest-priority issue' }, impact: 5, feasibility: 5 },
        { ...issue, id: 'issue-e2e-low', name: { ja: '優先度が低い課題', en: 'Lower-priority issue' }, impact: 1, feasibility: 1 },
      ];
      await seedDeviceData(page, { 'bas.scope.demo.pack.edits': JSON.stringify({ upserts, deleted: [], regions: [] }) });
      await page.setViewportSize({ width, height: 900 });
      await page.reload();

      const brief = page.getByTestId('step-dash-brief');
      const matrix = page.getByTestId('step-dash-chart-matrix');
      await expect(brief.getByTestId('step-dash-brief-overview-answer')).not.toBeEmpty();
      const findingCount = await brief.getByTestId('step-dash-brief-overview-findings').locator('li').count();
      expect(findingCount).toBeGreaterThan(0);
      expect(findingCount).toBeLessThanOrEqual(3);
      expect((await brief.boundingBox())!.y).toBeLessThan((await matrix.boundingBox())!.y);
      await expect(page.getByTestId('step-dash-brief-details')).not.toHaveAttribute('open');
      const groups = page.locator('details[data-testid^="asis-group-"]');
      await expect(groups).toHaveCount(6);
      for (const group of await groups.all()) await expect(group).not.toHaveAttribute('open');

      await expect(matrix.locator('[role="img"]')).toHaveAccessibleName(/\S/);
      await expect(matrix.locator('figcaption')).toContainText(lang === 'ja' ? '7 件中' : 'of 7 issues');
      await expect(matrix.locator('.step-chart-read')).toContainText(lang === 'ja' ? '残り 2 件' : 'remaining 2');
      const points = matrix.locator('.step-chart-quadrant-list li[data-issue]');
      await expect(points).toHaveCount(5);
      const table = page.getByTestId('step-dash-chart-matrix-data');
      await table.locator('summary').click();
      const rows = table.locator('tbody tr');
      await expect(rows).toHaveCount(7);
      const ranked = await rows.evaluateAll((els) => els.map((el) => el.querySelector('th[scope="row"]')?.textContent?.trim()));
      const plotted = await points.evaluateAll((els) => els.map((el) => el.textContent?.replace(/^\d+\.\s*/, '').trim()));
      expect(new Set(plotted)).toEqual(new Set(ranked.slice(0, 5)));
      await expect(matrix.locator('.step-chart-quadrant-list li[data-issue="issue-e2e-high"]')).toHaveCount(1);
      await expect(matrix.locator('.step-chart-quadrant-list li[data-issue="issue-e2e-low"]')).toHaveCount(0);
      const box = (await matrix.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
      if (width < 500) {
        const region = table.getByRole('region');
        const size = await region.evaluate((el) => ({ right: el.getBoundingClientRect().right, content: el.scrollWidth, visible: el.clientWidth }));
        expect(size.right).toBeLessThanOrEqual(width + 1);
        expect(size.content).toBeGreaterThan(size.visible);
        await region.focus();
        await page.keyboard.press('ArrowRight');
        await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      expect(await scan(page)).toEqual([]);
      if (lang === 'en') expect(await visibleTextExcludingOtherLang(page, 'en')).not.toMatch(JAPANESE);
    });
  }

  const LATER = {
    tobe: { figure: 'top', item: '.step-chart-cover-item', groups: ['coverage', 'objectives', 'strategy', 'advice', 'handoff'] },
    kpi: { figure: 'quality', item: '.step-chart-heat-row', groups: ['definitions', 'strategy', 'advice', 'handoff'] },
    solution: { figure: null, item: '', groups: ['mapping', 'effect', 'proposals', 'strategy', 'advice', 'handoff'] },
    deliverable: { figure: 'gantt', item: '.step-chart-row[data-initiative]', groups: ['trace', 'plan', 'payback', 'strategy', 'advice', 'handoff'] },
  } as const;
  for (const { lang, width } of [{ lang: 'ja', width: 1280 }, { lang: 'en', width: 390 }] as const) {
    test(`steps 2–5 details lead with the summary and one primary figure of at most five items (${lang}, ${width}px)`, async ({ page }) => {
      await go(page, '/step?step=tobe&view=details', lang);
      await page.setViewportSize({ width, height: 900 });
      for (const step of ['tobe', 'kpi', 'solution', 'deliverable'] as const) {
        const spec = LATER[step];
        await page.goto(`/#/step?step=${step}&view=details`);
        await expect(page.getByTestId('step-dash')).toHaveAttribute('data-step', step);
        const brief = page.getByTestId('step-dash-brief');
        await expect(brief.getByTestId('step-dash-brief-overview-answer')).not.toBeEmpty();
        await expect(page.getByTestId('step-dash-brief-details')).not.toHaveAttribute('open');
        const groups = page.locator(`details[data-testid^="${step}-group-"]`);
        expect(await groups.evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')))).toEqual(spec.groups.map((g) => `${step}-group-${g}`));
        for (const group of await groups.all()) await expect(group).not.toHaveAttribute('open');
        // Nothing of the strategy analysis, the advice or the to-do tiles shows before a group is opened.
        await expect(page.getByTestId('strategy-panel')).toBeHidden();
        await expect(page.getByTestId('step-dash-tiles')).toBeHidden();

        const primary = spec.figure ? page.getByTestId(`step-dash-chart-${spec.figure}`) : page.getByTestId('ck-ladder');
        await expect(primary).toBeVisible();
        const top = async (l: typeof primary) => (await l.boundingBox())!.y;
        expect(await top(brief), step).toBeLessThan(await top(primary));
        expect(await top(primary), step).toBeLessThan(await top(groups.first()));
        const box = (await primary.boundingBox())!;
        expect(box.x + box.width, step).toBeLessThanOrEqual(width + 1);
        if (spec.figure) {
          await expect(primary.locator('[role="img"]')).toHaveAccessibleName(/\S/);
          const shown = await primary.locator(spec.item).count();
          expect(shown, step).toBeGreaterThan(0);
          expect(shown, step).toBeLessThanOrEqual(5);
          const data = page.getByTestId(`step-dash-chart-${spec.figure}-data`);
          await data.locator('summary').click();
          const total = await data.locator('tbody tr').count();
          const read = primary.locator('.step-chart-read');
          if (total > shown) await expect(read, step).toContainText(lang === 'ja' ? `残り ${total - shown} 件` : `remaining ${total - shown}`);
          else await expect(read, step).not.toContainText(lang === 'ja' ? '残り' : 'remaining');
          if (step === 'deliverable') {
            // The demo plan has more initiatives than the figure draws; every conflict is still among those drawn.
            expect(total).toBeGreaterThan(shown);
            const conflicts = await data.locator('tbody tr .step-chart-ng').count();
            await expect(primary.locator('.step-chart-row[data-conflict="true"]')).toHaveCount(Math.min(conflicts, shown));
          }
          await data.locator('summary').click();
        }
        if (step === 'deliverable') {
          // A closed group says how many items in it need checking; the count matches what the group shows.
          const group = page.getByTestId('deliverable-group-payback');
          const badge = Number(await group.getAttribute('data-to-check'));
          await expandStepGroup(page, 'deliverable', 'payback');
          await expect(group.locator('.step-chart-row[data-ok="false"]')).toHaveCount(badge);
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        expect(await scan(page), step).toEqual([]);
        if (lang === 'en') expect(await visibleTextExcludingOtherLang(page, 'en'), step).not.toMatch(JAPANESE);
      }
    });
  }

  test('deep links and the strategy map return open the correct details and restore focus', async ({ page }) => {
    await go(page, '/step?step=asis&view=details&target=step-diagnosis', 'en');
    await expect(page.getByTestId('asis-group-diagnosis')).toHaveAttribute('open', '');
    await expect(page.getByTestId('step-diagnosis')).toBeFocused();
    await expect(page.getByTestId('asis-group-issues')).not.toHaveAttribute('open');

    await page.goto('/#/step?step=asis&view=details');
    await expandAsisGroup(page, 'strategy');
    const node = page.locator('[id="stg-node-issue:issue-lead-time"]');
    await node.click();
    await expect(page).toHaveURL(/#\/relations\?.*edit=issue-lead-time/);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByTestId('portal-return-link').click();
    await expect(page.getByTestId('asis-group-strategy')).toHaveAttribute('open', '');
    await expect(node).toBeFocused();
  });

  test('a previously approved analysis hides prompt sections without changing saved data', async ({ page }) => {
    await go(page, '/step?step=asis&view=details');
    const key = 'bas.scope.demo.proj.overview';
    const record = {
      objectiveIssues: [],
      approved: {
        proposal: {
          answer: '【戦略診断】現場で原因を検証する。【トップ専門家が加えること】作業過程1。【出発点となる生の素材】作業過程2。【具体的な手法とツール】作業過程3。【第三者が確認できる証拠】作業過程4。【書き直したプロンプト】「不要な指示文を実行する。」【次のステップ】担当者に確認する。',
          findings: [{ text: '根拠を確認する。', refs: ['issue-lead-time'] }],
          actions: [{ text: '【プロンプト】「表示しない指示」', refs: ['issue-lead-time'] }],
          caveats: ['プロンプト設計そのものは課題として検討する。'],
          axis: 'impact', axisReason: '事業への影響に基づく。', objectiveIssues: [], patches: [],
        },
        step: 'asis', baseline: '', lang: 'ja', audience: 'internal', at: '2026-11-09T00:00:00Z', provider: 'foundry', by: 'E2E',
      },
    };
    const stored = JSON.stringify(record);
    await seedDeviceData(page, { [key]: stored });
    await page.reload();
    await expandAsisGroup(page, 'strategy');
    const approved = page.getByTestId('strategy-approved');
    await expect(approved).toContainText('現場で原因を検証する');
    await expect(approved).toContainText('担当者に確認する');
    await expect(approved).toContainText('プロンプト設計そのものは課題');
    await expect(approved).not.toContainText('不要な指示文を実行する');
    await expect(approved).not.toContainText('作業過程1');
    await expect(approved).not.toContainText('作業過程4');
    await expect(approved).not.toContainText('表示しない指示');
    await expect(approved.getByTestId('strategy-prompt-omitted')).toBeVisible();
    expect((await deviceSnapshot(page)).records[key]!.value).toBe(stored);

    await page.reload();
    await expandAsisGroup(page, 'strategy');
    await expect(approved).not.toContainText('不要な指示文を実行する');
    await page.goto('/#/');
    await expect(page.getByTestId('strategy-approved')).toContainText('現場で原因を検証する');
    await expect(page.getByTestId('strategy-approved')).not.toContainText('不要な指示文を実行する');
    expect((await deviceSnapshot(page)).records[key]!.value).toBe(stored);

    const promptOnly = JSON.stringify({
      ...record, approved: { ...record.approved, proposal: { ...record.approved.proposal, answer: '【書き直したプロンプト】「分析せよ。」' } },
    });
    await seedDeviceData(page, { [key]: promptOnly });
    await page.reload();
    await expect(page.getByTestId('strategy-approved')).toContainText('結論欄に分析本文がありません');
    expect((await deviceSnapshot(page)).records[key]!.value).toBe(promptOnly);
  });

  test('an empty issue set shows the summary and a clear empty matrix', async ({ page }) => {
    await go(page, '/step?step=asis&view=details');
    const deleted = samplePack.entities.filter((e) => e.kind === 'issue').map((e) => e.id);
    await seedDeviceData(page, { 'bas.scope.demo.pack.edits': JSON.stringify({ upserts: [], deleted, regions: [] }) });
    await page.reload();
    await expect(page.getByTestId('step-dash-brief-overview')).toBeVisible();
    await expect(page.getByTestId('step-dash-chart-matrix-empty')).toHaveText('課題がまだありません。');
    await expandAsisGroup(page, 'issues');
    await expect(page.getByTestId('step-dash-issues').locator('tbody tr')).toHaveCount(0);
    expect(await scan(page)).toEqual([]);
  });

  test('each stepper button opens its dashboard, and every tile agrees with the exit criteria', async ({ page }) => {
    await go(page, '/home');
    const stepper = page.getByTestId('proj-stepper');
    for (const step of STEPS) {
      await stepper.locator(`[data-step="${step}"]`).click();
      await expect(page).toHaveURL(new RegExp(`#/step\\?step=${step}`));
      await page.getByTestId('step-dash-view-details').click();
      await expect(page.getByTestId('step-dash')).toHaveAttribute('data-step', step);
      await expect(stepper.locator(`[data-step="${step}"]`)).toHaveAttribute('aria-current', 'step');
      await expandStepGroup(page, step, 'handoff');
      await expect(page.getByTestId('step-dash-tile-doc')).toBeVisible();
      await expectTilesMatchBand(page);
    }
    expect(await scan(page)).toEqual([]);
  });

  for (const lang of ['ja', 'en'] as const) {
    test(`FR-398: the solution step shows each issue through the selection order with feasibility and one recommendation (${lang})`, async ({ page }) => {
      await go(page, '/step?step=solution', lang);
      const ladder = page.getByTestId('ck-ladder');
      await expect(ladder).toBeVisible();
      await expect(ladder.locator('thead th').nth(2)).toHaveText(lang === 'ja' ? '① 業務をなくす' : '1. Eliminate the work');
      await expect(page.getByTestId('ladder-summary')).toBeVisible();
      const rows = ladder.locator('tbody tr');
      expect(await rows.count()).toBeGreaterThan(0);
      // Every issue with candidates recommends exactly one; each candidate shows its feasibility.
      for (const row of await rows.all()) {
        const n = await row.locator('[data-testid^="ladder-cand-"]').count();
        await expect(row.getByTestId('ladder-recommended')).toHaveCount(n ? 1 : 0);
      }
      const sample = page.getByTestId('ladder-cand-sol-e-invoice');
      await expect(sample).toContainText(lang === 'ja' ? '実現性 4/5' : 'Feasibility 4/5');
      await expect(page.locator('[data-testid$="-buy"] [data-testid="ladder-cand-sol-e-invoice"]')).toHaveCount(1);
      // The cash issue eliminates work first: the stop-billing candidate stands on rung 1 and, being feasible, is the recommendation.
      const cashEliminate = page.locator('[data-testid="ladder-row-issue-cash"] [data-testid="ladder-cell-issue-cash-eliminate"]');
      const stop = cashEliminate.getByTestId('ladder-cand-sol-stop-parts-billing');
      await expect(stop).toContainText(lang === 'ja' ? '実現性 4/5' : 'Feasibility 4/5');
      await expect(stop).toHaveAttribute('data-recommended', 'true');
      await expect(page.getByTestId('ladder-row-issue-cash').getByTestId('ladder-recommended')).toHaveCount(1);
      // No other issue skips "eliminate" silently: the sample issues state why their work cannot stop.
      const energyEliminate = page.getByTestId('ladder-cell-issue-energy-eliminate');
      await expect(energyEliminate.getByTestId('ladder-no-eliminate-stated')).toHaveText(lang === 'ja' ? 'なくせない理由を記載済み' : 'Reason it cannot be eliminated is recorded');
      await expect(ladder.getByTestId('ladder-no-eliminate')).toHaveCount(0);
      // The details view shows the same matrix and the rung column.
      await page.goto('/#/step?step=solution&view=details');
      await expect(page.getByTestId('ck-ladder')).toBeVisible();
      await expandStepGroup(page, 'solution', 'mapping');
      await expect(page.getByTestId('sol-rung-sol-e-invoice')).toHaveText(lang === 'ja' ? '④ 既製品を買う・使う' : '4. Buy or use an existing product');
      await page.evaluate(() => window.scrollTo(0, 0));
      expect(await scan(page)).toEqual([]);
    });
  }

  test('use-case references show names and open the selected use case in every dashboard section', async ({ page }) => {
    await go(page, '/step?step=tobe&view=details');
    await expandStepGroup(page, 'tobe', 'coverage');
    const topIssueRefs = page.getByTestId('step-dash-top-issues').locator('[data-usecase-ref]');
    await expect(topIssueRefs.first()).toBeVisible();
    await expect(topIssueRefs.first()).toHaveText(/\S/);

    await page.goto('/#/step?step=solution&view=details');
    await expandStepGroup(page, 'solution', 'mapping');
    const issueSolutionRefs = page.getByTestId('step-dash-issue-solutions').locator('[data-usecase-ref]');
    await expect(issueSolutionRefs.first()).toBeVisible();
    await expect(issueSolutionRefs.first()).toHaveText(/\S/);

    await page.goto('/#/step?step=deliverable&view=details');
    await expandStepGroup(page, 'deliverable', 'trace');
    const traceRefs = page.getByTestId('step-dash-trace').locator('[data-usecase-ref]');
    await expect(traceRefs.first()).toBeVisible();
    await expect(traceRefs.first()).toHaveText(/\S/);

    const useCaseId = await traceRefs.first().getAttribute('data-usecase-ref');
    await traceRefs.first().click();
    await expect(page).toHaveURL(new RegExp(`#\\/usecases\\?uc=${useCaseId}`));
    await expect(page.locator(`.uc-list-item[data-uc-id="${useCaseId}"]`)).toHaveAttribute('aria-current', 'true');
  });

  test('a tile reflects a change to the underlying data and links to where the work is done', async ({ page }) => {
    await go(page, '/step?step=asis&view=details');
    await expandAsisGroup(page, 'handoff');
    const doc = page.getByTestId('step-dash-tile-doc');
    await expect(doc).toHaveAttribute('data-tone', 'open');
    await page.getByTestId('step-dash-open').click();
    await expect(page).toHaveURL(/#\/deliverables\?step=asis/);
    for (const field of STEP_DEFS.asis.fields) {
      await page.getByTestId(`dlv-field-${field.id}`).fill('2026-11-09 16');
    }
    await page.goto('/#/step?step=asis&view=details');
    await expandAsisGroup(page, 'handoff');
    await expect(doc).toHaveAttribute('data-tone', 'ok');
    await expect(page.getByTestId('step-dash-sign-asis-field')).toHaveAttribute('data-done', 'false');
    await expectTilesMatchBand(page);

    await page.getByTestId('step-dash-tile-decisions').click();
    await expect(page).toHaveURL(/#\/discussion/);
  });

  test('a new project shows "no data" instead of a false completion', async ({ page }) => {
    await go(page, '/projects');
    await page.getByTestId('proj-company-name').fill('ダッシュ社');
    await page.getByRole('button', { name: '登録', exact: true }).click();
    await page.getByTestId('proj-project-name-ダッシュ社').fill('空Project');
    await page.getByRole('button', { name: 'Project を作成' }).click();
    await page.getByTestId('proj-target-menu').click();
    await page.getByRole('menuitemradio', { name: '空Project' }).click();
    await page.getByTestId('proj-stepper').locator('[data-step="asis"]').click();
    await page.getByTestId('step-dash-view-details').click();
    await expect(page.getByTestId('step-dash-brief-overview')).toBeVisible();
    await expandAsisGroup(page, 'handoff');
    const tile = page.getByTestId('step-dash-tile-decisions');
    await expect(tile).toHaveAttribute('data-tone', 'empty');
    await expect(tile).toContainText('データなし');
    await expect(page.getByTestId('dlv-next')).toBeVisible();
    await expect(page.locator('.step-dash-tile[data-tone="ok"]:not([data-todo])')).toHaveCount(0);
    await expectTilesMatchBand(page);
  });

  test('each step shows its decision chart, a data table alternative and a rule-based executive summary', async ({ page }) => {
    await go(page, '/step?step=asis&view=details');
    const charts: Record<(typeof STEPS)[number], string[]> = {
      asis: ['matrix', 'pareto', 'gap'], tobe: ['top'], kpi: ['quality'], solution: ['range', 'bridge'], deliverable: ['gantt', 'payback'],
    };
    for (const step of STEPS) {
      await page.getByTestId('proj-stepper').locator(`[data-step="${step}"]`).click();
      await expect(page.getByTestId('step-dash')).toHaveAttribute('data-step', step);
      await page.getByTestId('step-dash-view-details').click();
      const brief = page.getByTestId('step-dash-brief');
      await expandBrief(page);
      if (step === 'asis') await expandAsisGroup(page, 'evidence');
      if (step === 'solution') await expandStepGroup(page, 'solution', 'effect');
      if (step === 'deliverable') await expandStepGroup(page, 'deliverable', 'payback');
      await expect(brief.getByTestId('step-dash-brief-answer')).not.toBeEmpty();
      await expect(brief.getByTestId('step-dash-brief-ledger')).toBeVisible();
      await expect(brief.getByTestId('step-dash-brief-maturity')).toHaveAttribute('data-maturity', /^(hypothesis|evidenced|agreed)$/);
      for (const id of charts[step]) {
        const chart = page.getByTestId(`step-dash-chart-${id}`);
        const empty = page.getByTestId(`step-dash-chart-${id}-empty`);
        await expect(chart.or(empty)).toBeVisible();
        if (await chart.isVisible()) {
          await expect(chart.locator('[role="img"]')).toHaveAccessibleName(/\S/);
          const data = page.getByTestId(`step-dash-chart-${id}-data`);
          await data.locator('summary').click();
          await expect(data.locator('table')).toBeVisible();
        }
      }
      expect(await scan(page), step).toEqual([]);
    }
  });

  test('the asis Pareto marks the vital few up to 80% and the payback chart flags solutions over the limit', async ({ page }) => {
    await go(page, '/step?step=asis&view=details');
    await expandAsisGroup(page, 'evidence');
    const rows = page.getByTestId('step-dash-chart-pareto').locator('.step-chart-row');
    await expect(rows.first()).toHaveAttribute('data-vital', 'true');
    await expect(page.getByTestId('step-dash-chart-pareto').locator('.step-chart-bar.is-brand').first()).toBeVisible();
    await page.goto('/#/step?step=deliverable&view=details');
    await expandStepGroup(page, 'deliverable', 'payback');
    const pay = page.getByTestId('step-dash-chart-payback').or(page.getByTestId('step-dash-chart-payback-empty'));
    await expect(pay).toBeVisible();
    await expect(page.getByTestId('step-dash')).toHaveAttribute('data-step', 'deliverable');
    const bars = page.getByTestId('step-dash-chart-payback').locator('.step-chart-row');
    for (let i = 0; i < await bars.count(); i++) {
      const ok = await bars.nth(i).getAttribute('data-ok');
      await expect(bars.nth(i).locator(ok === 'true' ? '.step-chart-ok' : '.step-chart-ng')).toBeVisible();
    }
  });

  test('[Copilot で生成] without a live connection shows a labelled mock whose figures all match the fact ledger', async ({ page }) => {
    await go(page, '/step?step=kpi&view=details');
    await expandBrief(page);
    const gen = page.getByTestId('step-dash-brief-generate');
    await expect(gen).toHaveText(/Copilot で生成/);
    await gen.click();
    const ai = page.getByTestId('step-dash-brief-ai');
    await expect(ai).toHaveAttribute('data-mode', 'mock');
    await expect(ai.getByTestId('ai-mock-label')).toBeVisible();
    await expect(ai.getByTestId('step-dash-brief-verified')).toBeVisible();
    await expect(ai.getByTestId('step-dash-brief-unverified')).toHaveCount(0);
    await expect(ai.getByTestId('step-dash-brief-ai-answer')).not.toBeEmpty();
    await expect(ai).toHaveAttribute('data-approved', 'false');
    await ai.getByTestId('step-dash-brief-approve').click();
    await expect(ai).toHaveAttribute('data-approved', 'true');
    await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
    await page.reload();
    await expandBrief(page);
    await expect(ai).toHaveAttribute('data-approved', 'true');
    await expect(page.getByTestId('step-dash-brief-approved-at')).toContainText('E2E');
    await page.goto('/#/deliverables?step=kpi');
    const sign = page.getByTestId('dlv-exit').getByTestId('dlv-sign-kpi-measure');
    await expect(sign).not.toBeChecked();
    await sign.check();
    await page.goto('/#/step?step=kpi&view=details');
    await expandBrief(page);
    await expect(ai).toHaveAttribute('data-stale', 'true');
    await expect(ai).toHaveAttribute('data-approved', 'false');
    await expect(gen).toHaveText(/再生成/);
    expect(await scan(page)).toEqual([]);
    await gen.click();
    await expect(ai).toHaveAttribute('data-approved', 'false');
    await ai.getByTestId('step-dash-brief-dismiss').click();
    await expect(ai).toHaveCount(0);
  });
});

test.describe('issue qualification (FR-347)', () => {
  test('every issue starts as a yellow light; a verdict needs its reason, "pursue" also what is different, and a "no" leaves the solution path', async ({ page }) => {
    await go(page, '/step?step=asis&view=details');
    await expandAsisGroup(page, 'handoff');
    const tile = page.getByTestId('step-dash-tile-issuesQualified');
    await expect(tile).toHaveAttribute('data-tone', 'open');
    await expect(tile).toHaveAttribute('data-value', '0');
    const issues = page.getByTestId('step-dash-issues');
    const first = issues.locator('tbody tr').first();
    const firstId = (await first.getAttribute('data-issue'))!;
    await expect(page.getByTestId(`qualify-cell-${firstId}`)).toContainText('未判断（黄信号）');

    // The criterion's link opens this table.
    await page.getByTestId('dlv-band').getByTestId('dlv-todo-asis-qualify').getByRole('link', { name: /対応する/ }).click();
    await expect(page).toHaveURL(/#\/step\?step=asis.*target=step-dash-issues/);
    await expect(page.locator('#step-dash-issues')).toBeFocused();

    // "No": the evidence is shown, the reason is required.
    await page.getByTestId(`qualify-open-${firstId}`).click();
    const dialog = page.getByTestId('qualify-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('qualify-evidence')).toContainText('現状');
    expect(await scan(page)).toEqual([]);
    await dialog.getByTestId('qualify-save').click();
    await expect(dialog).toContainText('判断を選んでください。');
    await dialog.getByTestId('qualify-verdict-no').check();
    await expect(dialog.getByTestId('qualify-different')).toHaveCount(0);
    await dialog.getByTestId('qualify-save').click();
    await expect(dialog).toContainText('入力してください。');
    await dialog.getByTestId('qualify-reason').fill('競合も同じ水準で、差の価値が投資に見合わない');
    await dialog.getByTestId('qualify-save').click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId(`qualify-cell-${firstId}`)).toHaveAttribute('data-verdict', 'no');
    await expect(tile).toHaveAttribute('data-value', '1');

    // "Pursue" asks what is different this time.
    const second = (await issues.locator('tbody tr').nth(1).getAttribute('data-issue'))!;
    await page.getByTestId(`qualify-open-${second}`).click();
    await dialog.getByTestId('qualify-verdict-pursue').check();
    await dialog.getByTestId('qualify-reason').fill('失注の主因で、年 1.2 億円の差');
    await dialog.getByTestId('qualify-save').click();
    await expect(dialog).toBeVisible();
    await dialog.getByTestId('qualify-different').fill('全社の計画統合が今期の経営方針になった');
    await dialog.getByTestId('qualify-save').click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId(`qualify-cell-${second}`)).toHaveAttribute('data-verdict', 'pursue');

    // Kept after a reload, with who recorded it; downstream steps say the "no" was left out.
    await page.reload();
    await expandAsisGroup(page, 'issues');
    await expect(page.getByTestId(`qualify-cell-${firstId}`)).toHaveAttribute('data-verdict', 'no');
    await page.getByTestId(`qualify-open-${firstId}`).click();
    await expect(dialog.getByTestId('qualify-saved')).toContainText('E2E');
    await dialog.getByRole('button', { name: 'キャンセル' }).click();
    await page.goto('/#/step?step=solution&view=details');
    await expandStepGroup(page, 'solution', 'mapping');
    await expandStepGroup(page, 'solution', 'handoff');
    await expect(page.getByTestId('step-dash-qualified-out')).toContainText('1 件');
    await expect(page.getByTestId('step-dash-issue-solutions').locator(`tr[data-issue="${firstId}"]`)).toHaveCount(0);
    await expectTilesMatchBand(page);
  });

  test('the qualification dialog has no accessibility violations in English', async ({ page }) => {
    await go(page, '/step?step=asis&view=details', 'en');
    await expandAsisGroup(page, 'issues');
    const id = (await page.getByTestId('step-dash-issues').locator('tbody tr').first().getAttribute('data-issue'))!;
    await page.getByTestId(`qualify-open-${id}`).click();
    const dialog = page.getByTestId('qualify-dialog');
    await dialog.getByTestId('qualify-verdict-pursue').check();
    await expect(dialog.getByTestId('qualify-different')).toBeVisible();
    await expect(dialog).toContainText('What is different this time');
    expect(await scan(page)).toEqual([]);
    expect(await visibleTextExcludingOtherLang(page, 'en')).not.toMatch(JAPANESE);
  });
});

test.describe('Order by cost of delay, the data each method needs, and a person\'s estimate (FR-365)', () => {
  test('As-is compares CD3 with impact × feasibility, and an estimate changes the order and is kept', async ({ page }) => {
    await go(page, '/step?step=asis&view=details');
    await page.getByTestId('simulation-link').click();
    const panel = page.getByTestId('step-cod');
    await expect(panel).toBeVisible();
    const verdict = panel.getByTestId('step-cod-verdict');
    await expect(verdict).toHaveAttribute('data-verdict', 'differs');
    await expect(verdict).toHaveAttribute('data-pick', 'issue-cash');
    await expect(panel.getByTestId('step-cod-ifpick')).toBeVisible();
    await expect(panel.getByTestId('step-cod-row-issue-cash')).toBeVisible();
    await expect(panel.getByTestId('step-cod-saving')).toHaveText(/13,971,21\d/);
    await expect(panel.getByTestId('step-cod-ready-costOfDelay')).toHaveAttribute('data-status', 'ready');
    await expect(panel.getByTestId('step-cod-ready-costOfDelay')).toHaveAttribute('data-changes', 'yes');
    await expect(panel.getByTestId('step-cod-ready-kano')).toHaveAttribute('data-status', 'notStored');

    await panel.getByTestId('step-cod-sim').locator('summary').click();
    await panel.getByTestId('step-cod-exclude-issue-cash').check();
    await expect(verdict).toHaveAttribute('data-pick', 'issue-lead-time');
    await panel.getByTestId('step-cod-reset').click();
    await expect(verdict).toHaveAttribute('data-pick', 'issue-cash');

    await panel.getByTestId('step-cod-estimate-issue-lead-time').click();
    const dialog = page.getByTestId('cod-est-dialog');
    await dialog.getByTestId('cod-est-duration-low').fill('0.5');
    await dialog.getByTestId('cod-est-duration-mode').fill('0.5');
    await dialog.getByTestId('cod-est-duration-high').fill('0.5');
    await dialog.getByTestId('cod-est-save').click();
    await expect(dialog.getByTestId('cod-est-note')).toHaveAttribute('aria-invalid', 'true');
    await dialog.getByTestId('cod-est-note').fill('Plant manager interview');
    await dialog.getByTestId('cod-est-save').click();
    await expect(dialog).toHaveCount(0);
    await expect(verdict).toHaveAttribute('data-pick', 'issue-lead-time');
    await expect(verdict).toHaveAttribute('data-verdict', 'agree');

    await page.reload();
    await expect(page.getByTestId('step-cod-verdict')).toHaveAttribute('data-pick', 'issue-lead-time');
    await page.getByTestId('step-cod-estimate-issue-lead-time').click();
    await page.getByTestId('cod-est-clear').click();
    await expect(page.getByTestId('step-cod-verdict')).toHaveAttribute('data-pick', 'issue-cash');
    await page.goto('/#/step?step=kpi&view=details');
    await expandStepGroup(page, 'kpi', 'advice');
    await expect(page.getByTestId('step-priority')).toBeVisible();
    await expect(page.getByTestId('step-cod')).toHaveCount(0);
  });

  test('the panel and the estimate dialog pass axe, in English with no Japanese', async ({ page }) => {
    await go(page, '/step?step=asis&view=details', 'en');
    await page.getByTestId('simulation-link').click();
    const panel = page.getByTestId('step-cod');
    await expect(panel).toContainText('Order by cost of delay');
    await panel.getByTestId('step-cod-sim').locator('summary').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await scan(page)).toEqual([]);
    expect(await visibleTextExcludingOtherLang(page, 'en')).not.toMatch(JAPANESE);
    await panel.getByTestId('step-cod-estimate-issue-cash').click();
    await expect(page.getByTestId('cod-est-dialog')).toBeVisible();
    expect(await scan(page)).toEqual([]);
    expect(await visibleTextExcludingOtherLang(page, 'en')).not.toMatch(JAPANESE);
  });
});

test.describe('Ansoff disposition: impact × urgency from time (FR-383)', () => {
  test('timing an issue turns it into "respond now", puts it first, flags the step and is kept', async ({ page }) => {
    await go(page, '/step?step=asis&view=details');
    await page.getByTestId('simulation-link').click();
    const panel = page.getByTestId('step-triage');
    await expect(panel).toBeVisible();
    const verdict = panel.getByTestId('step-triage-verdict');
    await expect(verdict).toHaveAttribute('data-unassessed', '5');
    await expect(verdict).toHaveAttribute('data-timed', '0');
    await expect(panel.getByTestId('step-triage-untimed')).toBeVisible();
    await expect(panel.getByTestId('step-triage-next-issue')).toHaveAttribute('data-issue', 'issue-lead-time');
    await expect(panel.getByTestId('step-triage-row-issue-skills')).toHaveAttribute('data-order', '5');

    await panel.getByTestId('step-triage-estimate-issue-skills').click();
    const dialog = page.getByTestId('cod-est-dialog');
    for (const [k, v] of [['low', '6'], ['mode', '12'], ['high', '24']] as const) await dialog.getByTestId(`cod-est-impact-${k}`).fill(v);
    for (const [k, v] of [['low', '24'], ['mode', '36'], ['high', '48']] as const) await dialog.getByTestId(`cod-est-duration-${k}`).fill(v);
    await dialog.getByTestId('cod-est-note').fill('HR plan: first retirements within a year');
    await dialog.getByTestId('cod-est-save').click();
    await expect(dialog).toHaveCount(0);
    const row = panel.getByTestId('step-triage-row-issue-skills');
    await expect(row).toHaveAttribute('data-disposition', 'act');
    await expect(row).toHaveAttribute('data-urgency', 'pressing');
    await expect(row).toHaveAttribute('data-order', '1');
    await expect(verdict).toHaveAttribute('data-act', '1');
    await expect(panel.getByTestId('step-triage-act')).toBeVisible();

    await page.reload();
    await expect(page.getByTestId('step-triage-row-issue-skills')).toHaveAttribute('data-disposition', 'act');
    await page.goto('/#/step?step=asis&view=details');
    await expandAsisGroup(page, 'advice');
    await expect(page.getByTestId('step-priority-emph-pressing')).toBeVisible();
    await page.getByTestId('simulation-link').click();
    await page.getByTestId('step-triage-estimate-issue-skills').click();
    await page.getByTestId('cod-est-clear').click();
    await expect(page.getByTestId('step-triage-row-issue-skills')).toHaveAttribute('data-disposition', 'unassessed');
  });

  test('the panel, its table and the time dialog pass axe, in English with no Japanese', async ({ page }) => {
    await go(page, '/step?step=asis&view=details', 'en');
    await page.getByTestId('simulation-link').click();
    const panel = page.getByTestId('step-triage');
    await expect(panel).toContainText('What to do with each issue');
    await panel.getByTestId('step-triage-anchors').locator('summary').click();
    await panel.getByTestId('step-dash-chart-triage-data').locator('summary').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await scan(page)).toEqual([]);
    expect(await visibleTextExcludingOtherLang(page, 'en')).not.toMatch(JAPANESE);
    await panel.getByTestId('step-triage-next-estimate').click();
    await expect(page.getByTestId('cod-est-impact')).toBeVisible();
    expect(await scan(page)).toEqual([]);
    expect(await visibleTextExcludingOtherLang(page, 'en')).not.toMatch(JAPANESE);
  });
});

test.describe('Issue diagnosis: every datum to judge, a Copilot draft, a person\'s approval (FR-385)', () => {
  test('the draft covers every issue, approval confirms it, and a person\'s own judgment changes the urgency cycle and is kept', async ({ page }) => {
    await go(page, '/step?step=asis&view=details');
    await expandAsisGroup(page, 'diagnosis');
    const panel = page.getByTestId('step-diagnosis');
    await expect(panel).toBeVisible();
    const situation = panel.getByTestId('step-dx-situation');
    await expect(situation).toHaveAttribute('data-cycle', '12');
    await expect(panel.getByTestId('step-dx-situation-evidence')).toContainText('改善');
    await expect(panel.getByTestId('step-dx-noshared')).toBeVisible();
    const rows = panel.locator('[data-testid^="step-dx-row-"]');
    await expect(rows).toHaveCount(5);
    await expect(panel.getByTestId('step-dx-row-issue-skills')).toHaveAttribute('data-state', 'none');
    await expect(panel.getByTestId('step-dx-row-issue-skills')).toContainText('出典');

    // No live connection: the draft is the labelled mock, every issue covered.
    await panel.getByTestId('step-dx-generate').click();
    await expect(panel.getByTestId('step-dx-draft')).toHaveAttribute('data-mode', 'mock');
    await expect(panel.locator('[data-testid^="step-dx-row-"][data-state="draft-rule"]')).toHaveCount(5);
    await expect(panel.getByTestId('step-dx-question-issue-cash')).toContainText('？');
    await expect(situation).toHaveAttribute('data-confirmed', 'none');
    await panel.getByTestId('step-dx-approve-all').click();
    await expect(panel.locator('[data-testid^="step-dx-row-"][data-state="confirmed-rule"]')).toHaveCount(5);
    await expect(panel.getByTestId('step-dx-crux-confirmed')).toBeVisible();
    await expect(situation).not.toHaveAttribute('data-confirmed', 'none');

    // A person's own situation sets the planning cycle of the urgency.
    await situation.getByTestId('step-dx-situation-own').locator('summary').click();
    await situation.getByRole('radio', { name: '立て直し' }).check();
    await situation.getByTestId('step-dx-situation-reason').fill('受注の減少で資金繰りが厳しい');
    await situation.getByTestId('step-dx-situation-save').click();
    await expect(situation).toHaveAttribute('data-confirmed', 'turnaround');
    await expect(situation).toHaveAttribute('data-cycle', '3');

    // A person's framing: the question must end with a question mark.
    await panel.getByTestId('step-dx-edit-issue-cash').click();
    const dialog = page.getByTestId('dx-framing-dialog');
    await dialog.getByTestId('dx-f-question').fill('請求の電子化に投資するか');
    await dialog.getByTestId('dx-f-save').click();
    await expect(dialog.getByTestId('dx-f-question')).toHaveAttribute('aria-invalid', 'true');
    await dialog.getByTestId('dx-f-question').fill('請求の電子化に今期投資するか？');
    await dialog.getByRole('radio', { name: '機会（利得・制御できる）' }).check();
    await dialog.getByTestId('dx-f-save').click();
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByTestId('step-dx-row-issue-cash')).toHaveAttribute('data-state', 'confirmed-human');
    await expect(panel.getByTestId('step-dx-frame-issue-cash')).toHaveAttribute('data-frame', 'opportunity');

    await page.reload();
    await expandAsisGroup(page, 'diagnosis');
    await expect(page.getByTestId('step-dx-row-issue-cash')).toHaveAttribute('data-state', 'confirmed-human');
    await expect(page.getByTestId('step-dx-situation')).toHaveAttribute('data-cycle', '3');
    await page.goto('/#/step?step=kpi&view=details');
    await expandStepGroup(page, 'kpi', 'advice');
    await expect(page.getByTestId('step-priority')).toBeVisible();
    await expect(page.getByTestId('step-diagnosis')).toHaveCount(0);
  });

  test('the panel, its draft and the framing dialog pass axe, in English with no Japanese', async ({ page }) => {
    await go(page, '/step?step=asis&view=details', 'en');
    await expandAsisGroup(page, 'diagnosis');
    const panel = page.getByTestId('step-diagnosis');
    await expect(panel).toContainText('Issue diagnosis');
    await panel.getByTestId('step-dx-generate').click();
    await expect(panel.getByTestId('step-dx-draft')).toHaveAttribute('data-mode', 'mock');
    await panel.getByTestId('step-dx-situation-own').locator('summary').click();
    await panel.getByTestId('step-dx-crux-own').locator('summary').click();
    await panel.evaluate((el) => el.scrollIntoView());
    expect(await scan(page)).toEqual([]);
    expect(await visibleTextExcludingOtherLang(page, 'en')).not.toMatch(JAPANESE);
    await panel.getByTestId('step-dx-edit-issue-quality').click();
    await expect(page.getByTestId('dx-framing-dialog')).toBeVisible();
    expect(await scan(page)).toEqual([]);
    expect(await visibleTextExcludingOtherLang(page, 'en')).not.toMatch(JAPANESE);
  });
});

test.describe('Khalsa advice on every step screen (FR-351)', () => {
  test('each step shows its advice and priority aids (FR-358) on the dashboard and on the deliverable screen', async ({ page }) => {
    await go(page, '/step?step=asis&view=details');
    for (const step of STEPS) {
      await page.goto(`/#/step?step=${step}&view=details`);
      await expandStepGroup(page, step, 'advice');
      const advice = page.getByTestId('step-advice');
      await expect(advice).toBeVisible();
      await expect(advice.getByTestId(`step-advice-ask.${step}`)).toBeVisible();
      const panel = page.getByTestId('step-priority');
      await expect(panel).toBeVisible();
      await expect(panel.getByTestId('step-priority-summary')).not.toBeEmpty();
      await expect(panel.getByTestId('step-priority-critique')).not.toBeEmpty();
      expect(await panel.getByTestId('step-priority-sources').getByRole('link', { includeHidden: true }).count()).toBeGreaterThan(0);
      await page.goto(`/#/deliverables?step=${step}`);
      const guidance = page.getByTestId('dlv-advice-details');
      await expect(guidance).not.toHaveAttribute('open', '');
      await guidance.locator('summary').first().click();
      await expect(page.getByTestId('step-advice')).toBeVisible();
      await expect(page.getByTestId(`step-advice-ask.${step}`)).toBeVisible();
      await expect(page.getByTestId('step-priority')).toBeVisible();
    }
    // FR-358 candidates stay on the deliverable screen; the As-Is details already rank them in the issue list and the matrix.
    await page.goto('/#/deliverables?step=asis');
    await page.getByTestId('dlv-advice-details').locator('summary').first().click();
    await expect(page.getByTestId('step-priority-candidates')).toBeVisible();
    await page.goto('/#/step?step=asis&view=details');
    await expandAsisGroup(page, 'issues');
    await expect(page.getByTestId('step-dash-issues')).toBeVisible();
    await expect(page.getByTestId('step-priority-candidates')).toHaveCount(0);
  });

  test('the advice follows the data: qualifying the issues removes the yellow light, and its link opens the work', async ({ page }) => {
    await go(page, '/step?step=asis&view=details');
    await expandAsisGroup(page, 'advice');
    const item = page.getByTestId('step-advice-unqualified');
    await expect(item).toHaveAttribute('data-tone', 'yellow');
    await expect(item).toContainText('決めていない課題が 5 件');
    await expect(page.getByTestId('step-advice-summary')).toBeVisible();
    await item.getByRole('link', { name: '対応する' }).click();
    await expect(page.locator('#step-dash-issues')).toBeFocused();
    const rows = page.getByTestId('step-dash-issues').locator('tbody tr');
    const n = await rows.count();
    for (let i = 0; i < n; i++) {
      const id = (await rows.nth(i).getAttribute('data-issue'))!;
      await page.getByTestId(`qualify-open-${id}`).click();
      const dialog = page.getByTestId('qualify-dialog');
      await dialog.getByTestId('qualify-verdict-no').check();
      await dialog.getByTestId('qualify-reason').fill('差は年 4,000 万円で、投資に見合わない');
      await dialog.getByTestId('qualify-save').click();
      await expect(dialog).toBeHidden();
    }
    await expect(page.getByTestId('step-advice-unqualified')).toHaveCount(0);
    await expect(page.getByTestId('step-advice-allDeclined')).toHaveAttribute('data-tone', 'info');
    await page.goto('/#/step?step=solution&view=details');
    await expandStepGroup(page, 'solution', 'advice');
    await expect(page.getByTestId('step-advice-noPursued')).toBeVisible();
  });

  test('the advice panel and the priority aids (FR-358) pass axe on every step in English and have no Japanese', async ({ page }) => {
    await go(page, '/step?step=asis&view=details', 'en');
    for (const step of STEPS) {
      await page.goto(`/#/step?step=${step}&view=details`);
      await expandStepGroup(page, step, 'advice');
      await expect(page.getByTestId('step-priority')).toContainText('Priority aids');
      await expect(page.getByTestId('step-advice')).toBeVisible();
      await expect(page.getByTestId('step-advice')).toContainText('Advice based on Khalsa');
      await page.evaluate(() => window.scrollTo(0, 0));
      expect(await scan(page), step).toEqual([]);
      expect(await visibleTextExcludingOtherLang(page, 'en')).not.toMatch(JAPANESE);
    }
  });
});

test.describe('Firmness of the issue order and the one check worth making next (FR-364)', () => {
  test('As-is and To-be show rank acceptability, and the simulation re-ranks without saving', async ({ page }) => {
    await go(page, '/step?step=asis&view=details');
    await page.getByTestId('simulation-link').click();
    const panel = page.getByTestId('step-robust');
    await expect(panel).toBeVisible();
    const verdict = panel.getByTestId('step-robust-verdict');
    await expect(verdict).toHaveAttribute('data-verdict', /^(robust|contested)$/);
    await expect(verdict).toHaveAttribute('data-pick', 'issue-lead-time');
    await expect(panel.getByTestId('step-robust-row-issue-lead-time')).toBeVisible();
    await expect(panel.getByTestId('step-robust-next')).toBeVisible();

    await panel.getByTestId('step-robust-sim').locator('summary').click();
    await panel.getByTestId('step-robust-exclude-issue-lead-time').check();
    await expect(verdict).not.toHaveAttribute('data-pick', 'issue-lead-time');
    await expect(panel.getByTestId('step-robust-row-issue-lead-time')).toHaveCount(0);
    await panel.getByTestId('step-robust-reset').click();
    await expect(verdict).toHaveAttribute('data-pick', 'issue-lead-time');

    await page.reload();
    await expect(page.getByTestId('step-robust-verdict')).toHaveAttribute('data-pick', 'issue-lead-time');
    await page.goto('/#/step?step=tobe&view=details');
    await page.getByTestId('simulation-link').click();
    await expect(page.getByTestId('step-robust')).toBeVisible();
    await page.goto('/#/deliverables?step=asis');
    await page.getByTestId('simulation-link').click();
    await expect(page.getByTestId('step-robust')).toBeVisible();
    await page.goto('/#/step?step=kpi&view=details');
    await expandStepGroup(page, 'kpi', 'advice');
    await expect(page.getByTestId('step-priority')).toBeVisible();
    await expect(page.getByTestId('step-robust')).toHaveCount(0);
  });

  test('the panel passes axe with the simulation open, in English with no Japanese', async ({ page }) => {
    await go(page, '/step?step=asis&view=details', 'en');
    await page.getByTestId('simulation-link').click();
    const panel = page.getByTestId('step-robust');
    await expect(panel).toContainText('How firm the ranking is');
    await panel.getByTestId('step-robust-sim').locator('summary').click();
    await expect(panel.getByTestId('step-robust-weight')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await scan(page)).toEqual([]);
    expect(await visibleTextExcludingOtherLang(page, 'en')).not.toMatch(JAPANESE);
  });
});