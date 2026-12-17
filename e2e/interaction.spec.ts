import { expect, test } from '@playwright/test';
import { PARAMS } from '../src/config/params.ts';
import { splitPack } from '../src/data/packLayers.ts';
import { samplePack } from '../src/data/sample.ts';
import { card, open, scan, seedDeviceData, setup } from './helpers.ts';

test.describe('FR-379 collapsible nav rail', () => {
  test('collapsing widens main, keeps names and headings, shows tooltips and survives a reload', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, '/plan', { lang: 'en' });
    const main = page.locator('main#main');
    const nav = page.getByRole('navigation', { name: 'Main screens' });
    const toggle = page.getByTestId('nav-collapse-toggle');
    const before = (await main.boundingBox())!.width;
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAccessibleName('Expand menu');
    await expect(toggle).toBeFocused();
    await expect.poll(async () => (await main.boundingBox())!.width).toBeGreaterThan(before + 120);
    expect((await nav.boundingBox())!.width).toBeLessThanOrEqual(60);
    await expect(nav.getByRole('link', { name: 'Plan', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('heading', { name: 'Analyze' })).toBeAttached();
    expect((await nav.getByText('Plan', { exact: true }).boundingBox())!.width).toBeLessThanOrEqual(1);
    await nav.getByRole('link', { name: 'Map' }).hover();
    await expect(page.getByRole('tooltip').filter({ hasText: /^Map$/ })).toBeVisible();
    expect(await scan(page)).toEqual([]);

    await page.reload();
    await expect(page.getByTestId('nav-collapse-toggle')).toHaveAttribute('aria-expanded', 'false');
    await page.getByTestId('nav-collapse-toggle').click();
    await expect(page.getByTestId('nav-collapse-toggle')).toHaveAccessibleName('Collapse menu');
    await expect.poll(async () => Math.round((await main.boundingBox())!.width)).toBe(Math.round(before));
  });

  test('narrow screens keep the horizontal rail without the toggle', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 900 });
    await open(page, '/home', { lang: 'en' });
    await expect(page.getByTestId('nav-collapse-toggle')).toBeHidden();
    await expect(page.getByRole('navigation', { name: 'Main screens' }).getByText('Map')).toBeVisible();
  });

  test('secondary screens stay out of the way until requested and keep the current page visible', async ({ page }) => {
    await open(page, '/home', { lang: 'en' });
    const nav = page.getByRole('navigation', { name: 'Main screens' });
    const more = nav.getByRole('button', { name: 'More analysis and references' });
    const link = nav.locator('a[href="#/bizanalysis"]');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(link).toBeHidden();
    await expect(nav.locator('a[href="#/analysis"]')).toBeVisible();

    await more.focus();
    await page.keyboard.press('Enter');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'page');
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(link).toBeVisible();
    await expect(nav.locator('a[href="#/aifirst"]')).toBeHidden();
  });
});

test.describe('F-3.2.1 detail cards', () => {
  test('hover opens after a delay, the card is hoverable, and leaving closes it', async ({ page }) => {
    await open(page, '/directory?tab=people', { lang: 'en' });
    const ref = page.locator('main [data-entity-ref="person-ito-mariko"]').first();
    await ref.hover();
    await expect(card(page)).toHaveCount(0);
    await page.waitForTimeout(PARAMS.cardOpenDelayMs + 150);
    await expect(card(page)).toBeVisible();
    await expect(card(page)).toHaveAttribute('data-entity-id', 'person-ito-mariko');
    await expect(card(page)).toContainText('Head of Quality Assurance');
    await expect(ref).toHaveAttribute('aria-expanded', 'true');

    // Move onto the card: it must stay open (WCAG 1.4.13 hoverable).
    const box = (await card(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 20, { steps: 5 });
    await page.waitForTimeout(PARAMS.cardCloseDelayMs + 200);
    await expect(card(page)).toBeVisible();

    await page.mouse.move(5, 600);
    await page.waitForTimeout(PARAMS.cardCloseDelayMs + 200);
    await expect(card(page)).toHaveCount(0);
  });

  test('keyboard focus opens, Escape dismisses and keeps focus on the trigger', async ({ page }) => {
    await open(page, '/directory?tab=customers', { lang: 'en' });
    await page.locator('#dir-filter').focus();
    let found = false;
    for (let i = 0; i < 12 && !found; i++) {
      await page.keyboard.press('Tab');
      found = await page.evaluate(() => document.activeElement?.getAttribute('data-entity-ref') === 'cust-sakura-motors');
    }
    expect(found).toBe(true);
    await expect(card(page)).toBeVisible();
    await expect(card(page)).toHaveAttribute('data-via', 'focus');
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-entity-ref'))).toBe('cust-sakura-motors');
  });

  test('inputs, checkboxes and sliders never open a card', async ({ page }) => {
    await open(page, '/directory?tab=people', { lang: 'en' });
    await page.locator('#dir-search').focus();
    await page.locator('#dir-search').fill('Ito');
    await page.getByRole('checkbox').first().focus();
    await page.getByRole('checkbox').first().hover();
    await page.waitForTimeout(PARAMS.cardOpenDelayMs + 200);
    await expect(card(page)).toHaveCount(0);
  });

  test('external audience: confidential values are hidden in cards and lists', async ({ page }) => {
    await open(page, '/directory?tab=deals', { lang: 'en', audience: 'external' });
    await expect(page.getByTestId('directory-panel')).toContainText('1 confidential item(s) hidden');
    await expect(page.locator('main [data-entity-ref="deal-tsubasa-cobot"]')).toHaveCount(0);
    await expect(page.getByTestId('directory-table')).not.toContainText('¥186M');
    await page.locator('main [data-entity-ref="deal-sakura-ev"]').first().hover();
    await expect(card(page)).toBeVisible();
    await expect(card(page)).toContainText('confidential value(s) hidden');
    await expect(card(page)).not.toContainText('¥186M');
  });

  test('internal audience shows the same values', async ({ page }) => {
    await open(page, '/directory?tab=deals', { lang: 'en', audience: 'internal' });
    await expect(page.getByTestId('directory-table')).toContainText('¥186M');
    await page.locator('main [data-entity-ref="deal-sakura-ev"]').first().hover();
    await expect(card(page)).toContainText('¥186M');
  });

  test('matrix points and Gantt bars use the same card', async ({ page }) => {
    await open(page, '/workspace', { lang: 'en' });
    await page.locator('.priority-matrix [data-entity-ref="issue-lead-time"]').hover();
    await expect(card(page)).toHaveAttribute('data-entity-id', 'issue-lead-time');
    await open(page, '/plan', { lang: 'en' });
    await page.locator('.gantt [data-entity-ref="init-dp-rollout"]').focus();
    await expect(card(page)).toHaveAttribute('data-entity-id', 'init-dp-rollout');
  });
});

test.describe('F-3.2.3 drill-through', () => {
  test('a reference with a destination is a link; Back restores search, filter, tab and selection', async ({ page }) => {
    await open(page, '/directory', { lang: 'en' });
    await page.getByRole('tab', { name: 'Deals' }).click();
    await page.locator('#dir-search').fill('valve');
    await page.locator('#dir-filter').selectOption('won');
    await page.getByRole('checkbox', { name: 'Select Hygienic valve upgrade' }).check();
    await expect(page.getByTestId('directory-table').locator('tbody tr')).toHaveCount(1);

    const link = page.getByRole('link', { name: 'Hygienic valve upgrade' });
    await link.click();
    await expect(page).toHaveURL(/#\/entity\/deal-umi-hygiene/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hygienic valve upgrade');

    await page.goBack();
    await expect(page.locator('#dir-search')).toHaveValue('valve');
    await expect(page.locator('#dir-filter')).toHaveValue('won');
    await expect(page.getByRole('tab', { name: 'Deals' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('checkbox', { name: 'Select Hygienic valve upgrade' })).toBeChecked();
    await expect(page.getByTestId('directory-table').locator('tbody tr')).toHaveCount(1);
  });

  test('the in-page Back button also restores state', async ({ page }) => {
    await open(page, '/directory?tab=customers&q=energy', { lang: 'en' });
    await page.getByRole('link', { name: 'Kaze Wind Energy' }).click();
    await page.getByTestId('back').click();
    await expect(page.locator('#dir-search')).toHaveValue('energy');
  });

  test('selection is separate from navigation: the checkbox does not navigate', async ({ page }) => {
    await open(page, '/directory?tab=people', { lang: 'en' });
    await page.getByRole('checkbox', { name: 'Select Yui Sato' }).check();
    await expect(page).toHaveURL(/#\/directory\?.*sel=person-sato-yui/);
    await expect(page.getByText('1 selected')).toBeVisible();
  });

  test('a reference without a destination is not a link (sources)', async ({ page }) => {
    await open(page, '/entity/issue-lead-time', { lang: 'en' });
    const source = page.locator('main [data-entity-ref="src-annual-report"]');
    await expect(source).toHaveJSProperty('tagName', 'BUTTON');
    await expect(page.getByRole('link', { name: 'Integrated Report 2025 (sample)' })).toHaveCount(0);
    await source.click();
    await expect(card(page)).toBeVisible();
    await expect(card(page)).toContainText('no detail screen');
  });
});

test.describe('F-3.2.2 map popups', () => {
  test('a site opens the same entity card by hover and keyboard, Enter selects it', async ({ page }) => {
    await open(page, '/map', { lang: 'en' });
    const marker = page.locator('.geo-map [data-entity-ref="site-nagoya"]');
    await marker.hover();
    await expect(card(page)).toHaveAttribute('data-entity-id', 'site-nagoya');
    await page.mouse.move(5, 600);
    await expect(card(page)).toHaveCount(0);

    await marker.focus();
    await expect(card(page)).toHaveAttribute('data-entity-id', 'site-nagoya');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/sel=site-nagoya/);
    await expect(page.getByTestId('map-selection')).toContainText('Ren Tanaka');
  });
});

test.describe('F-3.2.4 business relationships', () => {
  test('news-feed headlines and items resting on them alone are left out; the rest is analysed', async ({ page }) => {
    const l = (s: string) => ({ ja: s, en: s });
    const common = { world: 'digital', type: 'data', classification: 'shareable', author: 'ai', description: l('About') };
    const news = (n: number) => ({ ...common, kind: 'source', id: `source-news-${n}`, name: l(`Headline ${n}`), sourceIds: [], publisher: l('Paper'), url: `https://news.example.com/${n}`, origin: 'web' });
    const pack = {
      ...samplePack,
      entities: [
        ...samplePack.entities.map((e) => (e.id === 'issue-quality' ? { ...e, sourceIds: [...e.sourceIds, 'source-news-1'] } : e)),
        news(1), news(2),
        { ...common, world: 'real', type: 'event', kind: 'issue', id: 'issue-outage', name: l('Outage'), impact: 3, feasibility: 3, causeIds: [], kpiIds: [], sourceIds: ['source-news-2'] },
      ],
    };
    await page.route('**/data/pack.json', (route) => route.fulfill({ json: pack }));
    await open(page, '/relations', { lang: 'en' });
    await expect(page.getByTestId('news-excluded')).toContainText('headlines (2) and items supported only by them (1)');
    await expect(page.getByTestId('relation-table').locator('tbody tr').first()).toBeVisible();
    await expect(page.getByTestId('relation-table').locator('[data-entity-ref^="source-news-"], [data-entity-ref="issue-outage"]')).toHaveCount(0);

    await open(page, '/', { lang: 'en' });
    await expect(page.locator('[data-entity-ref="issue-outage"], [data-entity-ref^="source-news-"]')).toHaveCount(0);
    await open(page, '/entity/source-news-1', { lang: 'en' });
    await expect(page.getByRole('heading', { name: 'Headline 1' })).toHaveCount(0);
  });

  test('Work IQ sources combine duplicate relationships and show the actual citations', async ({ page }) => {
    const l = (s: string) => ({ ja: s, en: s });
    const source = (id: string, name: string, citations?: { title: string; url: string }[]) => ({
      id, kind: 'source', name: l(name), description: l('Work IQ answer'), world: 'digital', type: 'data',
      classification: 'internal', author: 'ai', sourceIds: [], publisher: l('Microsoft 365 (Work IQ)'),
      origin: 'm365', ...(citations ? { citations } : {}),
    });
    const first = source('source-workiq-a2-topic-6', 'Work IQ answer: a2-topic-6');
    const second = source('source-workiq-locations', 'Work IQ answer: locations', [
      { title: 'Office plan', url: 'https://contoso.sharepoint.com/office' },
      { title: 'Planning meeting', url: 'https://outlook.office.com/calendar/meeting' },
      { title: 'Planning chat', url: 'https://teams.microsoft.com/l/message/thread/123' },
    ]);
    const unrelated = source('source-workiq-unrelated', 'Unrelated answer', [
      { title: 'Other mail', url: 'https://outlook.office.com/mail/other' },
    ]);
    const site = {
      id: 'site-hub-one', kind: 'site', name: l('Innovation Hub Tokyo'), description: l('Hub office'),
      world: 'real', type: 'site', classification: 'shareable', author: 'ai', role: 'office',
      lat: 35.68, lon: 139.76, sourceIds: [first.id, first.id, 'src-annual-report'],
    };
    const person = {
      id: 'person-hub-two', kind: 'person', name: l('Office analyst'), description: l('Works at the duplicate site'),
      world: 'real', type: 'person', classification: 'shareable', author: 'ai', role: l('Analyst'),
      siteId: 'site-hub-two', sourceIds: [],
    };
    const pack = {
      ...samplePack,
      entities: [...samplePack.entities, first, second, unrelated, site, { ...site, id: 'site-hub-two', description: l('Another account of the office'), sourceIds: [second.id] }, person],
      extensions: {
        ...samplePack.extensions,
        generation: { retrieved: [
          { kind: 'workiq', sourceId: first.id, citations: [
            { title: 'Planning mail', url: 'https://outlook.office.com/mail/one' },
            { title: 'Office plan', url: 'https://contoso.sharepoint.com/office' },
            { title: 'Unsafe', url: 'javascript:alert(1)' },
          ] },
        ] },
      },
    };
    await page.route('**/data/pack.json', (route) => route.fulfill({ json: pack }));
    await open(page, '/relations', { lang: 'ja' });
    const collection = page.getByTestId('source-url-collection');
    await expect(collection.getByRole('link')).toHaveCount(5);
    await expect(collection.getByRole('link', { name: 'Other mail' })).toHaveAttribute('href', 'https://outlook.office.com/mail/other');
    await expect(collection.getByRole('link', { name: 'Office plan' })).toHaveCount(1);
    const rows = page.getByTestId('relation-table').locator('tbody tr').filter({ has: page.locator('td:first-child [data-entity-ref="site-hub-one"]') });
    await expect(rows).toHaveCount(2);
    const workIq = rows.getByRole('button', { name: 'Work IQ（Microsoft 365 の社内情報）' });
    await expect(workIq).toHaveCount(1);
    await workIq.focus();
    await expect(card(page)).toBeVisible();
    await expect(card(page)).not.toContainText('a2-topic-6');
    const mail = card(page).getByRole('link', { name: 'Planning mail' });
    await expect(mail).toHaveAttribute('href', 'https://outlook.office.com/mail/one');
    await expect(card(page).getByRole('link', { name: 'Office plan' })).toHaveCount(1);
    await expect(card(page).getByRole('link', { name: 'Planning meeting' })).toHaveAttribute('href', 'https://outlook.office.com/calendar/meeting');
    await expect(card(page).getByRole('link', { name: 'Planning chat' })).toHaveAttribute('href', 'https://teams.microsoft.com/l/message/thread/123');
    await expect(card(page).getByRole('link', { name: 'Other mail' })).toHaveCount(0);
    await expect(card(page)).toContainText('https://outlook.office.com/mail/one');
    await expect(card(page)).toContainText('安全な URL または題名がない引用 1 件');
    await expect(card(page).getByRole('link', { name: 'Unsafe' })).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(mail).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(workIq).toBeFocused();
    await page.keyboard.press('Escape');

    await page.goto('/#/entity/site-hub-one');
    await expect(page.getByText('同じ拠点の別の説明：')).toBeVisible();
    await expect(page.getByText('Another account of the office')).toBeVisible();
    await expect(page.getByTestId('related-panel')).toContainText('Office analyst');
    const sources = page.getByRole('region', { name: '出典' });
    const originals = page.getByRole('region', { name: '引用されたファイル・メールなど' });
    await expect(originals.getByRole('link')).toHaveCount(4);
    await expect(originals.getByRole('link', { name: 'Other mail' })).toHaveCount(0);
    const grouped = sources.getByRole('button', { name: 'Work IQ（Microsoft 365 の社内情報）' });
    await expect(grouped).toHaveCount(1);
    await grouped.click();
    await expect(card(page).getByRole('link', { name: 'Planning meeting' })).toBeVisible();
    expect(await scan(page)).toEqual([]);
    await page.reload();
    await expect(originals.getByRole('link', { name: 'Planning chat' })).toHaveAttribute('href', 'https://teams.microsoft.com/l/message/thread/123');
    await page.goto('/#/relations');
    await page.locator('td:first-child [data-entity-ref="site-hub-one"]').first().focus();
    await expect(card(page).getByRole('link', { name: 'Planning mail' })).toHaveAttribute('href', 'https://outlook.office.com/mail/one');
    await expect(card(page).getByRole('link', { name: 'Other mail' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.context().route('https://outlook.office.com/mail/one', (route) => route.fulfill({
      contentType: 'text/html', body: '<title>Planning mail</title><p>Original planning message</p>',
    }));
    const originalOpened = page.waitForEvent('popup');
    await collection.getByRole('link', { name: 'Planning mail' }).click();
    const original = await originalOpened;
    await expect(original).toHaveURL('https://outlook.office.com/mail/one');
    await expect(original.getByText('Original planning message')).toBeVisible();
    await original.close();
  });

  test('Work IQ citations are hidden in the external view', async ({ page }) => {
    const l = (s: string) => ({ ja: s, en: s });
    const pack = {
      ...samplePack,
      entities: [
        ...samplePack.entities,
        { id: 'source-workiq-private', kind: 'source', name: l('Work IQ answer: private'), description: l('Private'),
          world: 'digital', type: 'data', classification: 'internal', author: 'ai', sourceIds: [], publisher: l('Work IQ'),
          origin: 'm365', citations: [{ title: 'Private email', url: 'https://outlook.office.com/mail/private' }] },
        { id: 'site-public', kind: 'site', name: l('Public hub'), description: l('Public'),
          world: 'real', type: 'site', classification: 'shareable', author: 'ai', role: 'office', sourceIds: ['source-workiq-private'] },
      ],
    };
    await page.route('**/data/pack.json', (route) => route.fulfill({ json: pack }));
    await open(page, '/relations', { lang: 'en', audience: 'external' });
    await expect(page.getByTestId('relation-table')).not.toContainText('Work IQ');
    await expect(page.getByText('Private email')).toHaveCount(0);
    await expect(page.getByTestId('source-url-collection')).toHaveCount(0);
    await page.goto('/#/entity/site-public');
    await expect(page.getByText('Private email')).toHaveCount(0);
    await expect(page.locator('[data-entity-ref="source-workiq-private"]')).toHaveAttribute('data-restricted', 'true');
    await expect(page.getByRole('region', { name: 'Cited files, emails and other sources' })).toHaveCount(0);
  });

  test('a merged customer detail retains deals from each matching record', async ({ page }) => {
    const customer = samplePack.entities.find((entity) => entity.kind === 'customer' && entity.id === 'cust-sakura-motors')!;
    const deal = samplePack.entities.find((entity) => entity.kind === 'deal' && entity.id === 'deal-sakura-ev')!;
    const pack = {
      ...samplePack,
      entities: [
        ...samplePack.entities,
        { ...customer, id: 'cust-sakura-copy' },
        { ...deal, id: 'deal-from-copy', customerId: 'cust-sakura-copy', name: { ja: '追加の案件', en: 'Additional deal' } },
      ],
    };
    await page.route('**/data/pack.json', (route) => route.fulfill({ json: pack }));
    await open(page, '/entity/cust-sakura-motors', { lang: 'ja' });
    await expect(page.getByTestId('related-panel')).toContainText('追加の案件');
    await expect(page.getByTestId('business-chain')).toContainText('追加の案件');
  });

  test('Work IQ citations do not cross project boundaries for shared sources', async ({ page }) => {
    const text = (value: string) => ({ ja: value, en: value });
    const citation = (value: string) => ({ title: value, url: `https://example.com/${value}` });
    const source = (id: string, citations?: { title: string; url: string }[]) => ({
      id, kind: 'source', name: text(id), description: text('Work IQ answer'), world: 'digital', type: 'data',
      classification: 'internal', author: 'ai', sourceIds: [], publisher: text('Work IQ'), origin: 'm365',
      ...(citations ? { citations } : {}),
    });
    const legacy = source('source-workiq-legacy');
    const current = source('source-workiq-current', [citation('Company-A')]);
    const site = {
      id: 'site-shared', kind: 'site', name: text('Shared site'), description: text('Shared site'),
      world: 'real', type: 'site', classification: 'shareable', author: 'ai', role: 'office',
      sourceIds: [legacy.id, current.id],
    };
    const pack = (project: string) => ({
      ...samplePack, isSample: false,
      entities: [...samplePack.entities, legacy, { ...current, citations: [citation(project)] }, site],
      extensions: { ...samplePack.extensions, generation: { retrieved: [
        { kind: 'workiq', sourceId: legacy.id, citations: [citation(`Legacy-${project}`)] },
        { kind: 'workiq', sourceId: current.id, citations: [citation(project)] },
      ] } },
    });
    const company = splitPack(pack('Company-A')).company;
    const project = splitPack(pack('Project-B')).project;
    await setup(page, { lang: 'ja' });
    await page.addInitScript(() => {
      if (sessionStorage.getItem('bas.e2e.sharedSources')) return;
      sessionStorage.setItem('bas.e2e.sharedSources', '1');
      const createdAt = '2026-11-10T00:00:00.000Z';
      localStorage.setItem('bas.projects', JSON.stringify({ version: 1, state: {
        companies: [{ id: 'co-a', name: 'Contoso', createdAt }],
        projects: [{ id: 'pj-b', companyId: 'co-a', name: 'B', createdAt, step: 'asis' }],
        target: { kind: 'project', projectId: 'pj-b' }, lastProjectId: 'pj-b', demoStep: 'asis',
      } }));
    });
    await page.goto('/#/relations');
    await expect(page.locator('main#main')).toBeVisible();
    await seedDeviceData(page, {
      'bas.packs.index': JSON.stringify({ 'pj-b': {
        projectId: 'pj-b', packId: samplePack.packId, company: samplePack.company, isSample: false,
        entities: pack('Project-B').entities.length, importedAt: '2026-11-10T00:00:00.000Z', files: ['synthetic.json'],
      } }),
      'bas.binary.company.co-a': JSON.stringify(company),
      'bas.binary.pack.pj-b': JSON.stringify(project),
    });
    await page.reload();
    const row = page.getByTestId('relation-table').locator('tbody tr').filter({ has: page.locator('[data-entity-ref="site-shared"]') });
    await expect(row).toHaveCount(1);
    await row.getByRole('button', { name: 'Work IQ（Microsoft 365 の社内情報）' }).click();
    await expect(card(page)).toContainText('共有出典 2 件は引用との対応を確認できないため表示できません');
    await expect(card(page)).not.toContainText('Legacy-Project-B');
    await expect(card(page)).not.toContainText('Company-A');
    await expect(card(page)).not.toContainText('Project-B');
    expect(await scan(page)).toEqual([]);
  });
});

test.describe('FR-417 plan with no initiative', () => {
  test('explains why the plan is empty and asks questions instead of a blank chart', async ({ page }) => {
    const pack = { ...samplePack, isSample: false, packId: 'no-initiative-pack', entities: samplePack.entities.filter((e) => e.kind !== 'initiative') };
    await page.route('**/data/pack.json', (route) => route.fulfill({ json: pack }));
    await open(page, '/plan');
    const empty = page.getByTestId('plan-empty');
    await expect(empty).toContainText('施策（取り組みの計画）はまだありません');
    await expect(empty).toContainText(`解決策は ${samplePack.entities.filter((e) => e.kind === 'solution').length} 件`);
    await expect(page.getByTestId('plan-empty-questions').locator('li')).toHaveCount(3);
    await expect(empty).not.toContainText('すべき');
    await expect(page.locator('svg.gantt')).toHaveCount(0);
    expect(await scan(page)).toEqual([]);
  });
});
