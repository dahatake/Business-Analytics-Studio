import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { JAPANESE, open, scan, type Lang } from './helpers.ts';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Mark the first-run dialog as seen (once per test, so reloads keep the app's own state). */
async function skipFirstRun(page: Page) {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('bas.e2e.proj')) return;
    sessionStorage.setItem('bas.e2e.proj', '1');
    localStorage.setItem('bas.proj.ui', JSON.stringify({ state: { editor: '', editMode: true, lens: 'business', analysisLayout: 'split', firstRunDone: true }, version: 1 }));
  });
}

async function go(page: Page, route: string, lang: Lang = 'ja') {
  await skipFirstRun(page);
  await open(page, route, { lang });
}

/** Navigate inside the running app (keeps in-memory state such as the undo stack). */
async function nav(page: Page, route: string) {
  await page.evaluate((r) => { window.location.hash = r; }, route);
  await expect(page.locator('main#main')).toBeVisible();
}

async function createCompanyAndProjects(page: Page, company: string, projects: string[]) {
  await nav(page, '/projects');
  await page.getByTestId('proj-company-name').fill(company);
  await page.getByRole('button', { name: '登録', exact: true }).click();
  for (const p of projects) {
    await page.getByTestId(`proj-project-name-${company}`).fill(p);
    await page.getByTestId(`proj-company-${company}`).getByRole('button', { name: 'Project を作成' }).click();
    await expect(page.getByRole('rowheader', { name: p })).toBeVisible();
  }
}

async function chooseTarget(page: Page, name: string | RegExp) {
  await page.getByTestId('proj-target-menu').click();
  await page.getByRole('menuitemradio', { name }).click();
}

test.describe('project module', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`header preserves selected and focused states in ${scheme} forced colors`, async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
      await go(page, '/relations', 'en');
      const current = page.locator('.proj-step[data-step="asis"]');
      const other = page.locator('.proj-step[data-step="tobe"]');
      const english = page.getByRole('button', { name: 'English', exact: true });
      const japanese = page.getByRole('button', { name: '日本語', exact: true });
      const motion = page.getByTestId('motion-toggle');
      const systemColors = await page.evaluate(() => {
        const probe = document.createElement('span');
        document.body.append(probe);
        const color = (value: string) => {
          probe.style.color = value;
          return getComputedStyle(probe).color;
        };
        const result = { highlight: color('Highlight'), buttonText: color('ButtonText'), canvasText: color('CanvasText') };
        probe.remove();
        return result;
      });
      const border = (selector: import('@playwright/test').Locator) => selector.evaluate((el) => getComputedStyle(el).borderTopColor);

      await expect(english).toHaveAttribute('aria-pressed', 'true');
      await expect(motion).toHaveAttribute('aria-pressed', 'true');
      await expect(current).toHaveAttribute('aria-current', 'step');
      expect(await border(current)).toBe(systemColors.highlight);
      expect(await border(other)).not.toBe(systemColors.highlight);
      expect(await border(english)).toBe(systemColors.highlight);
      expect(await border(japanese)).not.toBe(systemColors.highlight);
      expect(await border(motion)).toBe(systemColors.highlight);
      await expect(motion).toHaveCSS('border-top-width', '2px');
      for (const element of [page.getByTestId('sample-pack-badge'), page.locator('.proj-target-prefix'), page.locator('.proj-target-name')]) {
        expect([systemColors.buttonText, systemColors.canvasText]).toContain(await element.evaluate((el) => getComputedStyle(el).color));
      }

      await english.focus();
      const outline = await english.evaluate((el) => ({ style: getComputedStyle(el).outlineStyle, color: getComputedStyle(el).outlineColor }));
      expect(outline.style).not.toBe('none');
      expect(outline.color).toBe(systemColors.highlight);
      await motion.click();
      await expect(motion).toHaveAttribute('aria-pressed', 'false');
      await expect(motion).toHaveCSS('border-top-width', '1px');
      await page.mouse.move(0, 0);
      await english.focus();
      expect(await border(motion)).not.toBe(systemColors.highlight);
      await other.click();
      await expect(other).toHaveAttribute('aria-current', 'step');
      expect(await border(other)).toBe(systemColors.highlight);
      expect(await border(current)).not.toBe(systemColors.highlight);
      await japanese.click();
      await expect(japanese).toHaveAttribute('aria-pressed', 'true');
      expect(await border(japanese)).toBe(systemColors.highlight);
      expect(await border(english)).not.toBe(systemColors.highlight);
      const accessibility = await new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0])
        .withTags(TAGS).include('header.topbar').analyze();
      expect(accessibility.violations).toEqual([]);
    });
  }

  test('start-up: sample companies stay separate from registered projects (FR-144, FR-267)', async ({ page }) => {
    await open(page, '/home', { skipLaunch: false });
    await expect(page.getByTestId('launch-screen')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('企業と Project を選ぶ');
    const samples = page.getByTestId('launch-sample');
    await expect(samples.getByRole('heading', { name: 'サンプル企業とプロジェクト' })).toBeVisible();
    await expect(samples.getByTestId('launch-demo-retail')).toContainText('みのり流通（架空）');
    await expect(samples.getByTestId('launch-demo-finance')).toContainText('あおば金融サービス（架空）');
    const primary = await page.locator('.launch-primary').boundingBox();
    const sampleArea = await samples.boundingBox();
    expect(primary && sampleArea && sampleArea.x > primary.x + primary.width / 2).toBe(true);
    await expect(page.getByTestId('launch-company-Contoso')).toHaveCount(0);
    expect(await scan(page)).toEqual([]);

    await page.getByTestId('launch-company-name').fill('Contoso');
    await page.getByTestId('launch-project-name').fill('Alpha');
    await page.getByTestId('launch-create').click();
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Contoso-Alpha');
    await expect(page.getByTestId('strategy-panel')).toBeVisible();
    await expect(page.getByRole('link', { name: 'メイン画面' })).toHaveAttribute('aria-current', 'page');

    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Contoso-Alpha');
    await page.getByTestId('proj-target-menu').click();
    await page.getByTestId('proj-target-launch').click();
    await expect(page.getByTestId('launch-company-Contoso')).toContainText('Alpha');
    await page.getByTestId('launch-open-demo').click();
    await expect(page.getByTestId('proj-target-menu')).toContainText('青空精機（架空）-生産計画・品質改善');
    await expect(page.locator('header.topbar')).toContainText('青空精機（架空）');
  });

  test('opens and switches between fictional demo packs without registering them', async ({ page }) => {
    await open(page, '/home', { skipLaunch: false });
    await page.getByTestId('launch-open-demo-retail').click();
    await expect(page.getByTestId('proj-target-menu')).toContainText('みのり流通（架空）-店舗補充');
    await expect(page.getByTestId('sample-pack-badge')).toBeVisible();

    await page.getByTestId('proj-target-menu').click();
    await page.getByRole('menuitemradio', { name: /あおば金融サービス（架空）.*融資申込/ }).click();
    await expect(page.getByTestId('proj-target-menu')).toContainText('あおば金融サービス（架空）-融資申込');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('あおば金融サービス（架空）');

    await page.getByTestId('proj-target-menu').click();
    await page.getByTestId('proj-target-launch').click();
    await expect(page.getByTestId('launch-screen')).toBeVisible();
    await expect(page.getByRole('heading', { name: '登録済みの企業と Project' }).locator('..')).toContainText('まだ企業が登録されていません');
  });

  test('companies and projects; the top menu switches target and data never mixes (FR-137, FR-138, FR-148, G-007)', async ({ page }) => {
    await go(page, '/home');
    await createCompanyAndProjects(page, 'Contoso', ['Alpha', 'Beta']);
    await expect(page.getByText('2 / 50 件')).toBeVisible();
    expect(await scan(page)).toEqual([]);

    await chooseTarget(page, 'Alpha');
    await expect(page.getByTestId('proj-target-menu')).toContainText('Contoso-Alpha');
    await nav(page, '/discussion');
    await expect(page.getByTestId('proj-tree')).toContainText('論点はまだありません。');
    await page.getByTestId('proj-theme-title').fill('Alpha only theme');
    await page.getByTestId('proj-theme-add').click();
    await expect(page.getByTestId('proj-canvas-title')).toHaveText('Alpha only theme');

    await chooseTarget(page, 'Beta');
    await expect(page.getByTestId('proj-target-menu')).toContainText('Contoso-Beta');
    await expect(page.getByText('Alpha only theme')).toHaveCount(0);
    await expect(page.getByTestId('proj-tree')).toContainText('論点はまだありません。');

    await chooseTarget(page, /^デモ/);
    await expect(page.getByText('Alpha only theme')).toHaveCount(0);
    await expect(page.getByTestId('proj-tree')).toContainText('受注から出荷までのリードタイムを短くする');

    await chooseTarget(page, 'Alpha');
    await expect(page.getByTestId('proj-canvas-title')).toHaveText('Alpha only theme');

    // FR-186: the main screen's h1 is "company-project" of the open target, and the screen is the project workflow,
    // not the company/project quick start.
    await nav(page, '/home');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Contoso-Alpha');
    await expect(page.getByTestId('strategy-panel')).toBeVisible();
    // The next task is shown once, in the task band, not repeated on the main screen.
    await expect(page.getByTestId('strategy-next')).toHaveCount(0);
    await expect(page.getByTestId('dlv-next')).toBeVisible();
    await expect(page.getByTestId('executive-summary')).toBeVisible();
    await expect(page.getByRole('heading', { name: '企業を登録する' })).toHaveCount(0);
    await chooseTarget(page, /^デモ/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('青空精機（架空）-デモ');
  });

  test('company work only lists its own projects, persists after reload, and preserves other companies', async ({ page }) => {
    await go(page, '/projects');
    await createCompanyAndProjects(page, '青空精機', ['Other company project']);
    await createCompanyAndProjects(page, 'Microsoft Corporation', []);
    const microsoft = page.getByTestId('proj-company-Microsoft Corporation');
    await expect(microsoft.getByRole('cell', { name: 'Project はまだありません。', exact: true })).toBeVisible();
    await expect(microsoft.getByRole('rowheader')).toHaveCount(0);
    for (const name of ['Microsoft project', 'Microsoft second project']) {
      await microsoft.getByTestId('proj-project-name-Microsoft Corporation').fill(name);
      await microsoft.getByRole('button', { name: 'Project を作成', exact: true }).click();
    }

    await chooseTarget(page, 'Microsoft project');
    await nav(page, '/projects');
    const checkCompany = async () => {
      await expect(microsoft).toBeVisible();
      await expect(page.getByTestId('proj-company-青空精機')).toHaveCount(0);
      await expect(page.getByRole('rowheader', { name: 'Other company project' })).toHaveCount(0);
      await page.getByTestId('proj-target-menu').click();
      await expect(page.getByRole('menuitemradio', { name: 'Microsoft project', exact: true })).toBeVisible();
      await expect(page.getByRole('menuitemradio', { name: 'Microsoft second project', exact: true })).toBeVisible();
      await expect(page.getByRole('menuitemradio', { name: 'Other company project', exact: true })).toHaveCount(0);
      await page.keyboard.press('Escape');
    };
    await checkCompany();
    await page.reload();
    await checkCompany();
    await chooseTarget(page, 'Microsoft second project');
    await expect(page.getByTestId('proj-target-menu')).toContainText('Microsoft Corporation-Microsoft second project');

    // A company registered while working has no project; it is offered on the explicit company selection screen.
    await page.getByTestId('proj-company-name').fill('Empty company');
    await page.getByRole('button', { name: '登録', exact: true }).click();
    const empty = page.getByTestId('launch-company-Empty company');
    await expect(empty).toContainText('Project がありません');
    await expect(empty.locator('[data-testid^="launch-project-"]')).toHaveCount(0);
    await page.reload();
    await expect(empty).toContainText('Project がありません');
    await expect(empty.locator('[data-testid^="launch-project-"]')).toHaveCount(0);
    await expect(page.getByTestId('launch-company-青空精機')).toContainText('Other company project');
    await page.getByRole('button', { name: '青空精機-Other company project を開く', exact: true }).click();
    await nav(page, '/projects');
    await expect(page.getByTestId('proj-company-青空精機')).toBeVisible();
    await expect(microsoft).toHaveCount(0);
    await page.getByTestId('proj-target-menu').click();
    await expect(page.getByRole('menuitemradio', { name: 'Other company project', exact: true })).toBeVisible();
    await expect(page.getByRole('menuitemradio', { name: 'Microsoft project', exact: true })).toHaveCount(0);
  });

  test('app title opens the main screen by click and keyboard without losing project work', async ({ page }) => {
    await go(page, '/home');
    await createCompanyAndProjects(page, 'Contoso', ['Alpha']);
    await chooseTarget(page, 'Alpha');
    await nav(page, '/discussion');
    await page.getByTestId('proj-theme-title').fill('Keep this project work');
    await page.getByTestId('proj-theme-add').click();
    await expect(page.getByTestId('proj-canvas-title')).toHaveText('Keep this project work');

    const title = page.getByRole('button', { name: 'Business Analytics Studio', exact: true });
    const home = page.getByRole('heading', { level: 1, name: 'Contoso-Alpha' });
    const reopenProject = async () => {
      await page.getByRole('button', { name: 'Contoso-Alpha を開く', exact: true }).click();
      await expect(page.getByTestId('proj-target-menu')).toContainText('Contoso-Alpha');
    };
    await title.click();
    await expect(page).toHaveURL(/#\/home/);
    await expect(home).toBeVisible();
    await expect(page.locator('#main')).toBeFocused();
    await page.getByTestId('proj-target-menu').click();
    await page.getByTestId('proj-target-launch').click();
    await expect(page.getByTestId('launch-screen')).toBeVisible();
    await expect(page.getByTestId('launch-company-Contoso')).toContainText('Alpha');
    await reopenProject();
    await nav(page, '/discussion');
    await expect(page.getByTestId('proj-canvas-title')).toHaveText('Keep this project work');

    for (const key of ['Enter', 'Space']) {
      await title.focus();
      await title.press(key);
      await expect(page).toHaveURL(/#\/home/);
      await expect(home).toBeVisible();
      await expect(page.locator('#main')).toBeFocused();
      await nav(page, '/discussion');
    }
    await nav(page, '/discussion');
    await expect(page.getByTestId('proj-canvas-title')).toHaveText('Keep this project work');
  });

  test('stepper shows the current step and is operable by keyboard (FR-136, G-006, PARAM-086)', async ({ page }) => {
    await go(page, '/home');
    const stepper = page.getByTestId('proj-stepper');
    const current = stepper.locator('[aria-current="step"]');
    await expect(current).toHaveAccessibleName('1 現状分析 現状の業務と課題を整理 未完了');
    await expect(current.getByText('現在', { exact: true })).toBeVisible();
    const descriptions = stepper.locator('.proj-step-description');
    await expect(descriptions).toHaveText([
      '現状の業務と課題を整理',
      '目指す業務と効果を描く',
      '成果の指標と目標値を決める',
      '解決策とユースケースを具体化',
      '要件と実行計画をまとめる',
    ]);
    for (const description of await descriptions.all()) await expect(description).toBeInViewport();
    const rowTops = await stepper.getByRole('button').evaluateAll((buttons) =>
      buttons.map((button) => button.getBoundingClientRect().top),
    );
    expect(new Set(rowTops).size).toBe(1);
    await expect(page.getByTestId('proj-home-step')).toHaveCount(0);
    const topSections = await page.locator('.chrome').evaluate((chrome) =>
      [...chrome.querySelectorAll('[data-testid="news-feed"], [data-testid="business-outcomes"], [data-testid="dlv-band"]')]
        .map((element) => element.getAttribute('data-testid')),
    );
    // The fictional sample has no news row.
    expect(topSections).toEqual(['business-outcomes', 'dlv-band']);
    const labelStyles = await page.locator('.chrome').evaluate((chrome) =>
      ['.live-feed .chrome-section-label', '.business-outcomes-title', '.dlv-band-title .chrome-section-label']
        .map((selector) => {
          const label = chrome.querySelector(selector);
          if (!label) return null;
          const style = getComputedStyle(label);
          return [style.fontSize, style.lineHeight, style.fontWeight];
        }),
    );
    expect(labelStyles[1]).toEqual(labelStyles[2]);
    const iconSizes = await page.locator('.live-feed .fui-Button__icon svg:not(.collapse-toggle-icon), .business-outcomes-bar .fui-Button__icon svg:not(.collapse-toggle-icon), .dlv-band-actions .fui-Button__icon svg:not(.collapse-toggle-icon)').evaluateAll((icons) =>
      icons.map((icon) => getComputedStyle(icon).width),
    );
    expect(iconSizes.length).toBeGreaterThan(0);
    expect(iconSizes.every((size) => size === '20px')).toBe(true);
    const box = await current.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await current.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(current).toContainText('KPI/OKR 定義');
    // Activating a step opens its dashboard (FR-317); focus stays on the stepper for further keyboard use.
    await expect(page).toHaveURL(/#\/step\?step=kpi/);
    await expect(page.getByTestId('step-dash')).toHaveAttribute('data-step', 'kpi');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Space');
    await expect(current).toContainText('あるべき姿');
    await expect(page.getByTestId('step-dash')).toHaveAttribute('data-step', 'tobe');
    for (const b of await stepper.getByRole('button').all()) {
      const bb = await b.boundingBox();
      expect(bb!.height).toBeGreaterThanOrEqual(44);
      expect(bb!.width).toBeGreaterThanOrEqual(44);
    }
  });

  test('stepper reflows without clipping descriptions at narrow widths in English and Japanese', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await go(page, '/home', 'en');
    const stepper = page.getByRole('navigation', { name: 'Improvement steps' });
    const descriptions = stepper.locator('.proj-step-description');
    await expect(descriptions).toHaveText([
      'Map workflows and issues',
      'Outline future work and benefits',
      'Set metrics and targets',
      'Design solutions and use cases',
      'Plan the work and define requirements',
    ]);
    await expect(stepper.getByText('Current', { exact: true })).toBeVisible();

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const text of await stepper.locator('.proj-step-label, .proj-step-description').all()) {
        await expect(text).toBeVisible();
        expect(await text.evaluate((element) => {
          const button = element.closest('button')!.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(element);
          return [...range.getClientRects()].filter((line) => line.width > 0).every((line) =>
            line.left >= button.left && line.right <= Math.min(button.right, window.innerWidth)
              && line.top >= button.top && line.bottom <= button.bottom,
          );
        })).toBe(true);
      }
    }

    expect(await scan(page, '[data-testid="proj-stepper"]')).toEqual([]);
    await page.getByRole('button', { name: '日本語', exact: true }).click();
    const japanese = page.getByRole('navigation', { name: '業務改善ステップ' });
    await expect(japanese.getByText('要件と実行計画をまとめる', { exact: true })).toBeVisible();
    await japanese.getByRole('button', { name: /^5 要求定義・計画/ }).click();
    await expect(page.getByTestId('step-dash')).toHaveAttribute('data-step', 'deliverable');
  });

  test('help panel is closed by default and toggles with aria-expanded (FR-266, FR-268)', async ({ page }) => {
    await go(page, '/home');
    const toggle = page.getByTestId('proj-help-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('proj-help')).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('proj-help')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'はじめての方へ' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Projectパックとは' })).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('proj-help')).toBeHidden();
    // FR-187: analysis screens lead back to the main screen.
    await nav(page, '/analysis');
    await page.getByTestId('back-to-home').click();
    await expect(page).toHaveURL(/#\/home/);
  });

  test('analysis: each result asks executives, improvement staff and IT their own questions, answered by hand (FR-405)', async ({ page }) => {
    await go(page, '/analysis');
    const swot = page.getByTestId('proj-tile-swot');
    await expect(swot.getByTestId('proj-insight')).toContainText('かもしれません');
    const panel = swot.getByTestId('proj-refl');
    await panel.locator('summary').click();
    await expect(panel.getByTestId('proj-refl-count')).toHaveText('問い 7 件・未回答 7 件');
    await expect(panel.getByRole('tab', { name: '経営者 (3)' })).toHaveAttribute('aria-selected', 'true');
    await expect(panel.locator('.proj-refl-item')).toHaveCount(3);
    await expect(panel.getByRole('link', { name: /企業の根源的な強みの探り方/ }).first()).toHaveAttribute('href', 'https://www.runs.co.jp/post/strogpoints');
    await panel.getByTestId('proj-refl-answer-swot.root').fill('強みは製品より、設計の 2 人のノウハウ。まだ手順になっていない');
    await expect(panel.getByTestId('proj-refl-count')).toHaveText('問い 7 件・未回答 6 件');
    await panel.getByRole('tab', { name: /開発・IT部門/ }).click();
    await expect(panel.locator('.proj-refl-item')).toHaveCount(2);
    await panel.getByTestId('proj-refl-add').click();
    await panel.getByTestId('proj-refl-custom-question').fill('受注の記録は誰が持っている？');
    await expect(panel.getByTestId('proj-refl-count')).toHaveText('問い 8 件・未回答 7 件');
    await panel.locator('.proj-refl-sources a').first().evaluate((e) => e.scrollIntoView({ block: 'center' }));
    expect(await scan(page, '[data-testid="proj-refl"]')).toEqual([]);
    await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
    await page.reload();
    await swot.getByTestId('proj-refl').locator('summary').click();
    await expect(swot.getByTestId('proj-refl-count')).toHaveText('問い 8 件・未回答 7 件');
    await expect(swot.getByTestId('proj-refl-answer-swot.root')).toHaveValue('強みは製品より、設計の 2 人のノウハウ。まだ手順になっていない');
  });

  test('@perf analysis: changing a parameter updates the result within 2 s (FR-134, PARAM-032) and viewers switch (FR-135)', async ({ page }) => {
    await go(page, '/analysis');
    const swot = page.getByTestId('proj-tile-swot');
    await expect(swot.getByTestId('proj-result-plot')).toBeVisible();
    await swot.getByRole('radio', { name: '表', exact: true }).check();
    const cell = swot.getByTestId('proj-score-strengths');
    await expect(cell).toHaveText('4.00');
    const t0 = Date.now();
    await page.getByRole('slider', { name: '項目 1 の評価' }).press('Home');
    await expect(cell).not.toHaveText('4.00', { timeout: 2000 });
    expect(Date.now() - t0).toBeLessThan(2000);
    const insight = await swot.getByTestId('proj-insight').textContent();
    await page.getByRole('slider', { name: '脅威' }).press('End');
    await expect(swot.getByTestId('proj-insight')).not.toHaveText(insight ?? '', { timeout: 2000 });
    await swot.getByRole('radio', { name: 'グラフ' }).check();
    await expect(swot.getByTestId('proj-result-chart')).toBeVisible();

    // FR-133: add a method to the dashboard and start it; FR-140: AI draft is labelled as mock.
    const ff = page.getByTestId('proj-method-fiveForces');
    await expect(ff).toHaveAttribute('aria-pressed', 'false');
    await ff.click();
    await expect(ff).toHaveAttribute('aria-pressed', 'true');
    const tile = page.getByTestId('proj-tile-fiveForces');
    await tile.getByTestId('proj-start-fiveForces').click();
    await expect(tile.getByTestId('proj-insight')).toHaveText('項目を追加すると結果が表示されます。');
    await page.getByTestId('proj-ai-draft').click();
    await expect(page.getByTestId('proj-ai-review')).toContainText('モック');
    await expect(tile.getByTestId('proj-overall')).toHaveCount(0);
    await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
    await page.reload();
    await expect(page.getByTestId('proj-ai-review')).toBeVisible();
    await expect(tile.getByTestId('proj-overall')).toHaveCount(0);
    await page.getByTestId('proj-ai-approve').click();
    await expect(page.getByTestId('proj-ai-note')).toContainText('モック');
    await expect(tile.getByTestId('proj-overall')).toBeVisible();
    await expect(page.getByTestId('proj-ai-review')).toHaveCount(0);

    // FR-153/154: KPI status text.
    await page.getByRole('tab', { name: 'KPI・OKR' }).click();
    await expect(page.getByTestId('proj-kpi-panel')).toBeVisible();
    await expect(page.getByTestId('proj-okr-panel')).toContainText('納期と品質で選ばれる工場になる');
  });

  test('analysis drafts can be discarded and become inapplicable when their inputs change', async ({ page }) => {
    await go(page, '/analysis');
    await page.getByTestId('proj-ai-draft').click();
    await expect(page.getByTestId('proj-ai-approve')).toBeEnabled();
    await page.getByRole('slider', { name: '項目 1 の評価' }).press('Home');
    await expect(page.getByTestId('proj-ai-approve')).toBeDisabled();
    await page.getByTestId('proj-ai-discard').click();
    await expect(page.getByTestId('proj-ai-review')).toHaveCount(0);
  });

  test('analysis dashboard: several methods side by side, and selecting an item highlights related items in every tile (FR-135)', async ({ page }) => {
    await go(page, '/analysis');
    await expect(page.getByTestId('proj-method-swot')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('proj-method-bsc')).toHaveAttribute('aria-pressed', 'true');
    const swot = page.getByTestId('proj-tile-swot');
    const bsc = page.getByTestId('proj-tile-bsc');
    // The default view is the d3 dot plot: one dot per item.
    await expect(bsc.getByTestId('proj-result-plot')).toBeVisible();
    await expect(swot.locator('.proj-plot-dot')).not.toHaveCount(0);

    // Hovering a dot shows its details.
    const weakness = swot.getByRole('button', { name: /受注から出荷までが長い/ });
    await weakness.hover();
    await expect(swot.getByTestId('proj-plot-tip')).toContainText('受注から出荷までが長い');

    // An issue (weakness) is measured by KPIs in the BSC and resolved by a solution (opportunity) in the SWOT.
    await weakness.click();
    await expect(weakness).toHaveAttribute('aria-pressed', 'true');
    await expect(weakness).toHaveClass(/is-selected/);
    await expect(page.getByTestId('proj-link-status')).toContainText('受注から出荷までが長い');
    await expect(bsc.getByTestId('proj-link-count-bsc')).toBeVisible();
    await expect(bsc.getByRole('button', { name: /納期遵守率/ })).toHaveClass(/is-related-(same|near)/);
    await expect(swot.getByRole('button', { name: /需要予測と生産計画の最適化/ })).toHaveClass(/is-related-near/);
    await expect(bsc.locator('.proj-plot-dot.is-dimmed').first()).toBeVisible();

    // Arrow keys move the focus from dot to dot; Enter selects the focused dot.
    await weakness.focus();
    await page.keyboard.press('ArrowDown');
    const focused = page.locator('.proj-plot-dot:focus');
    await expect(focused).toHaveCount(1);
    await expect(weakness).not.toBeFocused();
    await page.keyboard.press('Enter');
    await expect(focused).toHaveAttribute('aria-pressed', 'true');
    await expect(weakness).toHaveAttribute('aria-pressed', 'false');
    await weakness.click();

    // The same selection holds in the other views of a tile; the chart overlays the highlighted items' value.
    await bsc.getByRole('radio', { name: 'マトリクス' }).check();
    await expect(bsc.locator('.proj-link-li.is-related', { hasText: '納期遵守率' })).toBeVisible();
    await bsc.getByRole('radio', { name: '表', exact: true }).check();
    await expect(bsc.locator('.proj-link-row.is-related')).not.toHaveCount(0);
    await bsc.getByRole('radio', { name: 'グラフ' }).check();
    await expect(bsc.getByTestId('proj-result-chart')).toHaveClass(/has-highlight/);
    await expect(bsc.getByTestId('proj-chart-hl-customerView')).not.toHaveAttribute('data-value', '');
    await expect(bsc.getByTestId('proj-chart-hl-customerView')).not.toHaveAttribute('width', '0');

    // A click on the empty area of a visual clears the selection, as in BI tools; so does Esc.
    await swot.locator('.proj-plot-bg').click({ position: { x: 4, y: 4 } });
    await expect(weakness).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.is-related, .is-related-same, .is-related-near')).toHaveCount(0);
    await weakness.click();
    await expect(weakness).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(weakness).toHaveAttribute('aria-pressed', 'false');

    // Hiding a method removes its tile, and the choice survives a reload.
    await page.getByTestId('proj-method-bsc').click();
    await expect(bsc).toBeHidden();
    await page.reload();
    await expect(page.getByTestId('proj-tile-swot')).toBeVisible();
    await expect(page.getByTestId('proj-method-bsc')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('proj-tile-bsc')).toBeHidden();
  });

  test('analysis: selecting a tile switches the parameters; analysis targets per step cross-highlight the dashboard (FR-340)', async ({ page }) => {
    await go(page, '/analysis');
    const swot = page.getByTestId('proj-tile-swot');
    const bsc = page.getByTestId('proj-tile-bsc');
    const params = page.getByTestId('proj-params-target');
    // No edit button and no "analysis to edit" field: the tile itself is the selector (AC-939).
    await expect(page.getByTestId('proj-analysis-select')).toHaveCount(0);
    await expect(page.getByTestId('proj-edit-swot')).toHaveCount(0);
    await bsc.getByTestId('proj-tile-pick-bsc').click();
    await expect(bsc).toHaveAttribute('data-current', 'true');
    await expect(bsc.getByTestId('proj-tile-current-bsc')).toBeVisible();
    await expect(params).toContainText('バランスト・スコアカード');
    await expect(swot).not.toHaveAttribute('data-current', 'true');
    // A click anywhere on another tile (not only its title) switches too.
    await swot.locator('.proj-tile-head').click({ position: { x: 4, y: 4 } });
    await expect(swot).toHaveAttribute('data-current', 'true');
    await expect(params).toContainText('SWOT');

    // The overview is written from the current data, and its names select the target (AC-940).
    const overview = page.getByTestId('proj-tg-overview');
    await expect(overview).toContainText('件の分析');
    await expect(page.getByTestId('proj-tg-ov-top')).toBeVisible();
    const before = await overview.textContent();
    await page.getByRole('slider', { name: '弱み' }).press('Home');
    await expect(overview).not.toHaveText(before ?? '');

    // Targets of each deliverable step; selecting one highlights its evidence on the dashboard (AC-941).
    const field = page.getByTestId('proj-tg-field');
    await page.getByTestId('proj-tg-step-asis').click();
    await page.getByRole('slider', { name: '弱み' }).press('End');
    const lead = field.getByTestId('proj-tg-bubble-issue-lead-time');
    await expect(lead).toBeVisible();
    await lead.click();
    await expect(lead).toHaveAttribute('aria-pressed', 'true');
    await expect(lead).toHaveClass(/is-selected/);
    await expect(page.getByTestId('proj-tg-detail')).toBeVisible();
    await expect(page.getByTestId('proj-tg-basis')).toContainText('優先度スコア');
    await expect(page.getByTestId('proj-tg-evidence').locator('li')).not.toHaveCount(0);
    await expect(page.getByTestId('proj-link-status')).toContainText('分析対象');
    await expect(swot.getByRole('button', { name: /受注から出荷までが長い/ })).toHaveClass(/is-related-same/);
    await expect(field.locator('.proj-tg-bubble.is-dimmed').first()).toBeAttached();
    expect(await scan(page)).toEqual([]); // AC-943
    await page.keyboard.press('Escape');
    await expect(lead).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('proj-tg-detail')).toHaveCount(0);

    // Keyboard: arrow keys walk the bubbles in rank order, Enter selects (AC-942).
    await lead.focus();
    await page.keyboard.press('ArrowRight');
    const focused = field.locator('.proj-tg-bubble:focus');
    await expect(focused).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(focused).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');

    // Reverse direction: selecting a dashboard item marks the targets it is evidence for (AC-942).
    await swot.getByRole('button', { name: /受注から出荷までが長い/ }).click();
    await expect(page.getByTestId('proj-tg-linked')).toContainText(/分析対象 [1-9]\d* 件/);
    await expect(lead).toHaveClass(/is-linked/);
    await page.keyboard.press('Escape');

    // Other steps, and the list view of the same data.
    await page.getByTestId('proj-tg-step-deliverable').click();
    await expect(page.getByTestId('proj-tg-step-deliverable')).toHaveAttribute('aria-selected', 'true');
    await expect(field.locator('.proj-tg-bubble:not(.exiting)')).not.toHaveCount(0);
    await page.getByTestId('proj-tg-table').locator('summary').click();
    const row = page.getByTestId('proj-tg-table').getByRole('button').first();
    await row.click();
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('proj-tg-detail')).toBeVisible();
  });

  test('analysis dot plot: editing a score moves the same dot (d3 keyed join), and reduced motion applies it at once (FR-134/135)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await go(page, '/analysis');
    const swot = page.getByTestId('proj-tile-swot');
    const dots = swot.locator('.proj-plot-dot');
    await expect(dots).not.toHaveCount(0);
    // Tag the DOM nodes: a keyed join updates them in place instead of re-creating them.
    const read = () => dots.evaluateAll((els) => els.map((el) => ({
      id: el.getAttribute('data-item-id'),
      cat: el.getAttribute('data-category'),
      score: el.getAttribute('data-score'),
      cx: Number(el.getAttribute('cx')),
      cy: Number(el.getAttribute('cy')),
      tagged: (el as unknown as { bas?: number }).bas === 1,
    })));
    await dots.evaluateAll((els) => els.forEach((el) => { (el as unknown as { bas?: number }).bas = 1; }));
    const before = await read();
    const was = (id: string | null) => before.find((x) => x.id === id)!;
    await page.getByRole('slider', { name: '項目 1 の評価' }).press('Home');
    await expect.poll(async () => (await read()).filter((d) => d.score !== was(d.id).score).length).toBe(1);
    const first = await read();
    const edited = first.find((d) => d.score !== was(d.id).score)!;
    expect(edited.score).toBe('1');
    expect(edited.cx).toBeLessThan(was(edited.id).cx);
    // Other categories keep their layout (a row only shifts as a whole when a row above changes height).
    const others = first.filter((x) => x.cat !== edited.cat);
    expect(others.length).toBeGreaterThan(0);
    for (const d of others) expect(d.cx).toBeCloseTo(was(d.id).cx, 6);
    for (const cat of new Set(others.map((d) => d.cat))) {
      const shifts = others.filter((d) => d.cat === cat).map((d) => d.cy - was(d.id).cy);
      for (const sh of shifts) expect(sh).toBeCloseTo(shifts[0]!, 6);
    }
    await page.waitForTimeout(200);
    // Reduced motion: the first changed frame is already the final position (no transition in flight).
    expect(await read()).toEqual(first);
    expect(first.every((d) => d.tagged)).toBe(true);
  });

  test('discussion: themes, decisions, next actions, undo/redo, export with default name and restore (FR-044〜FR-056)', async ({ page }) => {
    await go(page, '/home');
    await createCompanyAndProjects(page, 'Contoso', ['Alpha']);
    await chooseTarget(page, 'Alpha');
    await nav(page, '/discussion');

    await page.getByTestId('proj-theme-title').fill('Pricing');
    await page.getByTestId('proj-theme-add').click();
    await page.getByTestId('proj-rec-kind').selectOption('decision');
    await page.getByTestId('proj-rec-text').fill('Raise list prices by 3%');
    await page.getByTestId('proj-rec-add').click();
    await page.getByTestId('proj-rec-kind').selectOption('action');
    await page.getByTestId('proj-rec-text').fill('Draft the new price table');
    await page.getByTestId('proj-rec-owner').fill('Aki');
    await page.getByTestId('proj-rec-add').click();
    await expect(page.getByTestId('proj-section-decision')).toContainText('Raise list prices by 3%');
    await expect(page.getByTestId('proj-section-action')).toContainText('Draft the new price table');
    await expect(page.getByTestId('proj-goal-summary')).toContainText('論点 1 件のうち 1 件');

    // Validation (FR-046)
    await page.getByTestId('proj-rec-add').click();
    await expect(page.getByText('入力してください。')).toBeVisible();

    await page.getByTestId('proj-undo').click();
    await expect(page.getByTestId('proj-section-action')).not.toContainText('Draft the new price table');
    await page.getByTestId('proj-redo').click();
    await expect(page.getByTestId('proj-section-action')).toContainText('Draft the new price table');
    await expect(page.getByTestId('proj-history')).toContainText('元に戻す');
    expect(await scan(page)).toEqual([]);

    // Export (FR-051/054): default file name and Markdown content.
    await page.getByTestId('proj-export').click();
    const dialog = page.getByTestId('proj-export-dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('proj-export-preview')).toContainText('Raise list prices by 3%');
    const name = await page.getByTestId('proj-export-filename').inputValue();
    expect(name).toMatch(/^Contoso-Alpha-discussion-\d{8}\.md$/);
    const downloadPromise = page.waitForEvent('download', (d) => d.suggestedFilename().includes('-discussion-'));
    await page.getByTestId('proj-export-confirm').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(name);
    const path = await download.path();
    const md = readFileSync(path!, 'utf8');
    expect(md).toContain('#### 決定事項（顧客の決定）');
    expect(md).toContain('- Raise list prices by 3%');

    // Delete the theme, then restore it from the exported Markdown (FR-056).
    await page.getByTestId('proj-canvas').getByRole('button', { name: '削除', exact: true }).first().click();
    await expect(page.getByTestId('proj-tree')).toContainText('論点はまだありません。');
    await page.getByTestId('proj-import').setInputFiles(path!);
    await expect(page.getByTestId('proj-import-msg')).toContainText('論点 1 件・記録 2 件を復元しました');
    await expect(page.getByTestId('proj-section-decision')).toContainText('Raise list prices by 3%');
    await expect(page.getByTestId('proj-section-action')).toContainText('Draft the new price table');
  });

  test('export with people asks for confirmation with count and scope; shortcut opens it (FR-052, FR-219)', async ({ page }) => {
    await go(page, '/discussion');
    await page.keyboard.press('Control+Shift+E');
    await expect(page.getByTestId('proj-export-dialog')).toBeVisible();
    await page.getByTestId('proj-export-confirm').click();
    const confirm = page.getByTestId('proj-persons-confirm');
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText('4 件');
    await expect(confirm).toContainText('すべての論点');
    await confirm.getByRole('button', { name: 'キャンセル' }).click();
    await expect(page.getByTestId('proj-export-dialog')).toBeVisible();
    // External audience: internal items are excluded and reported.
    await page.getByRole('radio', { name: '社外' }).check();
    await expect(page.getByTestId('proj-export-dialog')).toContainText('社外秘の');
    await expect(page.getByTestId('proj-export-preview')).not.toContainText('請求書の電子化で入金を早める');
    await page.getByTestId('proj-export-confirm').click();
    const downloadPromise = page.waitForEvent('download', (d) => d.suggestedFilename().includes('-discussion-'));
    await page.getByTestId('proj-persons-confirm').getByRole('button', { name: '続行してエクスポート' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/-デモ-discussion-\d{8}\.md$/);
  });

  test('top-bar export button is always visible', async ({ page }) => {
    await go(page, '/');
    await expect(page.getByTestId('proj-export-all')).toBeVisible();
    await page.getByTestId('proj-export-all').click();
    await expect(page.getByTestId('proj-export-dialog')).toBeVisible();
    expect(await scan(page)).toEqual([]);
  });

  for (const lang of ['ja', 'en'] as Lang[]) {
    test(`axe ${lang} on the project screens`, async ({ page }) => {
      test.setTimeout(120_000);
      await go(page, '/home', lang);
      for (const route of ['/home', '/projects', '/analysis', '/analysis?tab=kpi', '/discussion']) {
        await nav(page, route);
        await page.waitForTimeout(400);
        expect(await scan(page), route).toEqual([]);
      }
    });
  }

  test('axe with the help panel open and with the person confirmation', async ({ page }) => {
    await go(page, '/home', 'en');
    await page.getByTestId('proj-help-toggle').click();
    expect(await scan(page)).toEqual([]);
    await page.getByTestId('proj-export-all').click();
    await page.getByTestId('proj-export-confirm').click();
    await expect(page.getByTestId('proj-persons-confirm')).toBeVisible();
    expect(await scan(page)).toEqual([]);
  });

  test('English shows no Japanese on the project screens (except user-typed data)', async ({ page }) => {
    await go(page, '/home', 'en');
    for (const route of ['/home', '/projects', '/analysis', '/analysis?tab=kpi', '/discussion']) {
      await nav(page, route);
      await page.waitForTimeout(200);
      const text = await page.evaluate(() => {
        const roots = [document.querySelector('main'), document.querySelector('.proj-topbar')].filter((x): x is Element => !!x);
        const parts: string[] = [];
        for (const r of roots) {
          const walker = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const el = n.parentElement;
            if (!el || el.closest('[lang="ja"]')) continue;
            const s = getComputedStyle(el);
            if (s.display === 'none' || s.visibility === 'hidden') continue;
            parts.push(n.textContent ?? '');
          }
          r.querySelectorAll('[aria-label]').forEach((e) => parts.push(e.getAttribute('aria-label') ?? ''));
          r.querySelectorAll('option').forEach((e) => parts.push(e.textContent ?? ''));
        }
        return parts.join('\n');
      });
      const leaked = text.split('\n').filter((l) => JAPANESE.test(l));
      expect(leaked, route).toEqual([]);
    }
  });
});
