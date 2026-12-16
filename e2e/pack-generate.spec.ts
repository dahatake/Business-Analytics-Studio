import { expect, test, type Page } from '@playwright/test';
import { deviceSnapshot, JAPANESE, scan, setup, visibleTextExcludingOtherLang } from './helpers.ts';
import { METHOD_CATEGORIES } from '../src/modules/project/analysis.ts';
import { workflowAnswer } from '../tests/fixtures/workflow.ts';
import { estimateTokens } from '../src/ai/budget.ts';
import { PACK_BUILD_MAX_PROMPT_CHARS, PER_USE_LIMITS } from '../src/ai/policy.ts';

/*
 * FR-311 (D-12): "Create Project pack with Copilot" on the launch screen and in project management, with the AI
 * settings reachable from there. These tests only read the relay; the live generation test changes the relay's saved
 * connection, so it lives in e2e/ai.spec.ts, whose tests run in order in one worker (the relay is shared by the server).
 */
test.describe.configure({ mode: 'default' });

async function seed(page: Page, lang: 'ja' | 'en', withInputs = false) {
  await setup(page, { skipLaunch: false, lang });
  await page.addInitScript((inputs) => {
    if (sessionStorage.getItem('bas.e2e.gen')) return;
    sessionStorage.setItem('bas.e2e.gen', '1');
    const createdAt = '2026-11-10T00:00:00.000Z';
    localStorage.setItem('bas.projects', JSON.stringify({
      version: 1,
      state: {
        companies: [{ id: 'co-c', name: 'Contoso', createdAt, ...(inputs ? { industry: 'IT サービス', officialUrl: 'https://www.contoso.example' } : {}) }],
        projects: [{
          id: 'pj-c', companyId: 'co-c', name: 'Delivery', createdAt, step: 'define',
          ...(inputs ? { brief: { purpose: '配送遅延を減らす\n顧客満足度を上げる', focus: '関東の物流', asOf: '2026-10-01' } } : {}),
        }],
        target: { kind: 'demo' }, lastProjectId: null, demoStep: 'define',
      },
    }));
  }, withInputs);
  await page.goto('/');
  await expect(page.getByTestId('launch-screen')).toBeVisible();
}

test('launch screen: AI settings and the generator are reachable; missing required fields are listed and block the start', async ({ page }) => {
  await seed(page, 'en');
  await page.getByTestId('launch-settings').click();
  await page.getByTestId('settings-tab-ai').click();
  const settings = page.getByTestId('ai-settings-dialog');
  await expect(settings).toBeVisible();
  await expect(settings.getByTestId('ai-endpoint')).toBeVisible();
  await expect(settings.getByTestId('ai-workiq')).toBeVisible();
  await expect(settings.getByTestId('ai-workiq-route-cli')).toBeChecked(); // D-14: Microsoft's Work IQ CLI is the default route
  await expect(settings.getByTestId('ai-workiq-check')).toBeDisabled(); // nothing saved yet
  await settings.getByTestId('ai-provider-copilot').check();
  await expect(settings.getByTestId('ai-copilot')).toBeVisible();
  await expect(settings.getByTestId('ai-workiq')).toBeVisible(); // D-14: optional with GitHub Copilot (required with Foundry)
  await expect(settings.getByTestId('ai-copilot-signin')).toContainText('Not checked');
  await expect(settings.getByTestId('ai-endpoint')).toHaveCount(0);
  await expect(settings.getByTestId('ai-price-request')).toHaveCount(0);
  await expect(settings.getByTestId('ai-provider-cost-note')).toHaveCount(0);
  await expect(settings.getByTestId('ai-send-consent')).toBeVisible(); // the dialog is the full AI settings, consent included
  await expect(settings.getByTestId('ai-readiness-consent')).toBeVisible();
  expect(await scan(page)).toEqual([]);
  await settings.getByTestId('ai-provider-foundry').check();
  await settings.getByTestId('ai-settings-dialog-close').click();
  await expect(settings).toHaveCount(0);

  await page.getByTestId('launch-generate-pj-c').click();
  const dialog = page.getByTestId('gen-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('gen-company')).toHaveValue('Contoso');
  await expect(dialog.getByTestId('gen-project')).toHaveValue('Delivery');
  await expect(dialog.getByTestId('gen-missing')).toHaveText('Required fields missing: Purpose (improvement theme)');
  await expect(dialog.getByTestId('gen-start')).toBeDisabled();
  await expect(dialog.getByTestId('ai-readiness')).toContainText('To do');
  await expect(dialog.getByTestId('gen-workiq')).toBeDisabled(); // Foundry is selected, but nobody signed in to Work IQ
  await expect(dialog.getByTestId('gen-workiq-note')).toContainText('choose the Work IQ CLI');
  await dialog.getByTestId('gen-purpose').fill('Reduce late deliveries');
  await expect(dialog.getByTestId('gen-missing')).toHaveCount(0);
  await expect(dialog.getByTestId('gen-start')).toBeDisabled(); // AI not configured, confirmations not given
  const text = await visibleTextExcludingOtherLang(page, 'en');
  expect(text.split('\n').filter((l) => JAPANESE.test(l))).toEqual([]);
  expect(await scan(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  await page.getByTestId('launch-generate').click();
  await expect(page.getByRole('alert')).toBeVisible(); // nothing is created without both names
});

test('Japanese labels on the launch screen', async ({ page }) => {
  await seed(page, 'ja');
  await expect(page.getByTestId('launch-generate')).toHaveText('Projectパックを Copilot で作成');
  await expect(page.getByTestId('launch-settings')).toHaveText('設定');
  await page.getByTestId('launch-generate').click();
  await expect(page.getByRole('alert')).toBeVisible();
});

test('long Project inputs reach Work IQ and the confirmed public news search without being cut off', async ({ page }) => {
  const connection = { endpoint: 'https://test.openai.azure.com', deployment: 'model-router', apiVersion: '2024-10-21' };
  await page.addInitScript((connection) => {
    if (sessionStorage.getItem('bas.e2e.ai-seeded')) return;
    sessionStorage.setItem('bas.e2e.ai-seeded', '1');
    localStorage.setItem('bas.ai.settings', JSON.stringify({
      version: 4, state: { ...connection, provider: 'foundry', authMethod: 'apiKey', liveEnabled: true, sendConsent: true },
    }));
  }, connection);
  await page.route('**/relay/status', (route) => route.fulfill({ json: {
    secrets: { foundryKey: true }, connection, connectionVerifiedAt: '2026-11-18T00:00:00Z', keyProtection: 'file',
    copilot: null, entra: null, workiq: { method: 'cli', account: 'test@example.com', signedIn: true, verifiedAt: '2026-11-18T00:00:00Z' },
  } }));
  await page.route('**/relay/workiq/ask', (route) => route.fulfill({ json: { sections: [] } }));
  await page.route('**/relay/news', (route) => route.fulfill({ json: { articles: [], fetchedAt: '2026-11-18T00:00:00Z' } }));
  await page.route('**/relay/ai', (route) => route.fulfill({ status: 503, json: { error: 'providerUnavailable' } }));
  await seed(page, 'ja');
  const company = `${'企業'.repeat(160)}末尾`;
  const project = `${'案件'.repeat(160)}末尾`;
  const purpose = `${'目的'.repeat(160)}末尾`;
  const focus = `${'重点'.repeat(160)}末尾`;
  const unit = `${'事業部'.repeat(110)}末尾`;
  const topic = `${'公開情報'.repeat(80)}末尾`;
  await page.getByTestId('launch-company-name').fill(company);
  await page.getByTestId('launch-project-name').fill(project);
  await page.getByTestId('launch-generate').click();
  const dialog = page.getByTestId('gen-dialog');
  await dialog.getByTestId('gen-purpose').fill(purpose);
  await dialog.getByTestId('gen-focus').fill(focus);
  await dialog.getByTestId('gen-org-unit').fill(unit);
  await expect(dialog.getByTestId('gen-org-unit')).toHaveValue(unit);
  await dialog.getByTestId('gen-public-topic').fill(topic);
  await expect(dialog.getByTestId('gen-public-topic')).toHaveValue(topic);
  await dialog.getByTestId('gen-public-topic-consent').check();
  await dialog.getByTestId('gen-check-approved').check();
  const workiqRequest = page.waitForRequest((req) => req.url().endsWith('/relay/workiq/ask'));
  const newsRequest = page.waitForRequest((req) => req.url().endsWith('/relay/news'));
  await dialog.getByTestId('gen-start').click();
  expect((await workiqRequest).postDataJSON()).toMatchObject({ company, project, purpose, focus, unit, expand: true });
  expect((await newsRequest).postDataJSON()).toMatchObject({ company, topic, topicConfirmed: true });
});

test('a Foundry Work IQ model limit is explained in the saved generation report', async ({ page }) => {
  const connection = { endpoint: 'https://test.openai.azure.com', deployment: 'model-router', apiVersion: '2024-10-21' };
  await page.addInitScript((connection) => {
    if (sessionStorage.getItem('bas.e2e.ai-seeded')) return;
    sessionStorage.setItem('bas.e2e.ai-seeded', '1');
    localStorage.setItem('bas.ai.settings', JSON.stringify({
      version: 4, state: { ...connection, provider: 'foundry', authMethod: 'apiKey', liveEnabled: true, sendConsent: true },
    }));
  }, connection);
  await page.route('**/relay/status', (route) => route.fulfill({ json: {
    secrets: { foundryKey: true }, connection, connectionVerifiedAt: '2026-11-18T00:00:00Z', keyProtection: 'file',
    copilot: null, entra: null, workiq: { method: 'cli', account: 'test@example.com', signedIn: true, verifiedAt: '2026-11-18T00:00:00Z' },
  } }));
  await page.route('**/relay/workiq/ask', (route) => route.fulfill({ status: 502, json: { error: 'workiqModelLimit' } }));
  const text = (s: string) => ({ ja: s, en: s });
  const foundation = { packId: 'contoso', company: { name: text('Contoso'), industry: text('IT') }, isSample: false, regions: [], entities: [], flows: [] };
  const analysis = { analyses: Object.entries(METHOD_CATEGORIES).map(([method, categories]) => ({
    method, items: categories.map((category) => ({ category, text: text(`${method} ${category}`), score: 3 })),
  })) };
  await page.route('**/relay/ai', (route) => {
    const prompt = String(route.request().postDataJSON().prompt);
    const answer = prompt.startsWith('[bas-proj:workflowDraft]') ? workflowAnswer(prompt) : prompt.includes('# 検査済みProjectパック') ? analysis
      : prompt.startsWith('次の企業の') ? foundation
        : prompt.startsWith('同じProjectパック') ? { entities: [] } : { remove: [], replace: [] };
    return route.fulfill({ json: { text: JSON.stringify(answer), inputTokens: 100, outputTokens: 100 } });
  });
  await seed(page, 'ja');
  await page.getByTestId('launch-generate-pj-c').click();
  const dialog = page.getByTestId('gen-dialog');
  await dialog.getByTestId('gen-purpose').fill('配送遅延を減らす');
  await dialog.getByTestId('gen-news').uncheck();
  await dialog.getByTestId('gen-check-approved').check();
  await dialog.getByTestId('gen-start').click();
  await expect(dialog.getByTestId('gen-saved')).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByTestId('gen-sum-workiq-model-limit')).toContainText('Foundry モデルの入力または出力の上限');
});

test('Work IQ citation warnings survive generation and saving', async ({ page }) => {
  const connection = { endpoint: 'https://test.openai.azure.com', deployment: 'model-router', apiVersion: '2024-10-21' };
  await page.addInitScript((connection) => {
    if (sessionStorage.getItem('bas.e2e.ai-seeded')) return;
    sessionStorage.setItem('bas.e2e.ai-seeded', '1');
    localStorage.setItem('bas.ai.settings', JSON.stringify({
      version: 4, state: { ...connection, provider: 'foundry', authMethod: 'apiKey', liveEnabled: true, sendConsent: true },
    }));
  }, connection);
  await page.route('**/relay/status', (route) => route.fulfill({ json: {
    secrets: { foundryKey: true }, connection, connectionVerifiedAt: '2026-11-18T00:00:00Z', keyProtection: 'file',
    copilot: null, entra: null, workiq: { method: 'cli', account: 'test@example.com', signedIn: true, verifiedAt: '2026-11-18T00:00:00Z' },
  } }));
  await page.route('**/relay/workiq/ask', (route) => {
    const request = route.request().postDataJSON() as { aspects?: string[] };
    const sections = request.aspects?.length ? [{
      key: 'org', question: 'Where is the office?', answer: 'The office is in Tokyo.',
      fetchedAt: '2026-11-18T00:00:00Z', sensitivity: null, citations: [
        { title: 'Planning mail', url: 'https://outlook.office.com/mail/one' },
        { title: 'Unsafe', url: 'javascript:alert(1)' },
        { url: 'https://example.com/untitled' },
      ],
    }] : [];
    return route.fulfill({ json: { sections } });
  });
  const text = (s: string) => ({ ja: s, en: s });
  const foundation = {
    packId: 'contoso', company: { name: text('Contoso'), industry: text('IT') }, isSample: false, regions: [], flows: [],
    entities: [{
      id: 'site-e2e-office', kind: 'site', name: text('Tokyo office'), description: text('Office in Tokyo'),
      world: 'real', type: 'site', classification: 'internal', author: 'ai', role: 'office', sourceIds: ['source-workiq-org'],
    }],
  };
  const analysis = { analyses: Object.entries(METHOD_CATEGORIES).map(([method, categories]) => ({
    method, items: categories.map((category) => ({ category, text: text(`${method} ${category}`), score: 3 })),
  })) };
  await page.route('**/relay/ai', (route) => {
    const prompt = String(route.request().postDataJSON().prompt);
    const answer = prompt.startsWith('[bas-proj:workflowDraft]') ? workflowAnswer(prompt) : prompt.includes('# 検査済みProjectパック') ? analysis
      : prompt.startsWith('次の企業の') ? foundation
        : prompt.startsWith('同じProjectパック') ? { entities: [] } : { remove: [], replace: [] };
    return route.fulfill({ json: { text: JSON.stringify(answer), inputTokens: 100, outputTokens: 100 } });
  });
  await seed(page, 'ja');
  await page.getByTestId('launch-generate-pj-c').click();
  const dialog = page.getByTestId('gen-dialog');
  await dialog.getByTestId('gen-purpose').fill('配送遅延を減らす');
  await dialog.getByTestId('gen-news').uncheck();
  await dialog.getByTestId('gen-check-approved').check();
  await dialog.getByTestId('gen-start').click();
  await expect(dialog.getByTestId('gen-saved')).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByTestId('gen-sum-workiq-sections')).toContainText('安全な URL または題名がない引用 2 件');
  await expect(dialog.getByTestId('gen-sum-workiq-sections').getByRole('link', { name: 'Planning mail' })).toHaveAttribute('href', 'https://outlook.office.com/mail/one');

  await dialog.getByTestId('gen-open').click();
  await expect(page.locator('main#main')).toBeVisible();
  await expect(page.getByTestId('dlv-batch-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto('/#/relations');
  const row = page.getByTestId('relation-table').locator('tbody tr').filter({ has: page.locator('[data-entity-ref="site-e2e-office"]') });
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: 'Work IQ（Microsoft 365 の社内情報）' }).click();
  const card = page.locator('#bas-detail-card');
  await expect(card.getByRole('link', { name: 'Planning mail' })).toHaveAttribute('href', 'https://outlook.office.com/mail/one');
  await expect(card).toContainText('安全な URL または題名がない引用 2 件');
  await expect(card.getByRole('link', { name: 'Unsafe' })).toHaveCount(0);
});

for (const scenario of ['repaired', 'settled', 'nullFilled', 'oversizedAnalysis'] as const) {
  const title = {
    repaired: 'invalid workflow party kind is repaired and saved',
    // D-63: measured 2026-11-29, a run failed on 141 numbers the repair calls left open.
    settled: 'a workflow the repair calls leave invalid and incomplete is settled as a draft and saved',
    // D-57: measured 2026-11-27, a 25-minute run was lost on `"laborCostPerHourJpy": null`.
    nullFilled: 'a null labour cost is treated as missing, filled by the repair call and saved',
    oversizedAnalysis: 'Copilot partitions oversized analysis, saves the complete pack and retains it after reload',
  }[scenario];
  test(title, async ({ page }) => {
    const connection = { endpoint: 'https://test.openai.azure.com', deployment: 'model-router', apiVersion: '2024-10-21' };
    const oversized = scenario === 'oversizedAnalysis';
    const provider = oversized ? 'copilotSdk' : 'foundry';
    await page.addInitScript(({ connection, provider }) => {
      if (sessionStorage.getItem('bas.e2e.ai-seeded')) return;
      sessionStorage.setItem('bas.e2e.ai-seeded', '1');
      localStorage.setItem('bas.ai.settings', JSON.stringify({
        version: 4, state: { ...connection, provider, authMethod: 'apiKey', liveEnabled: true, sendConsent: true },
      }));
    }, { connection, provider });
    await page.route('**/relay/status', (route) => route.fulfill({ json: {
      secrets: { foundryKey: true }, connection, connectionVerifiedAt: '2026-11-18T00:00:00Z', keyProtection: 'file',
      copilot: oversized ? { model: 'fixture-model' } : null, entra: null, workiq: { method: 'cli', account: 'test@example.com', signedIn: true, verifiedAt: '2026-11-18T00:00:00Z' },
    } }));
    await page.route('**/relay/copilot/status', (route) => route.fulfill({ json: {
      available: true, authenticated: true, login: 'fixture', models: [{ id: 'fixture-model' }], settings: { model: 'fixture-model' },
    } }));
    const text = (s: string) => ({ ja: s, en: s });
    const description = `START-${'根拠'.repeat(60_000)}-END`;
    const foundation = {
      packId: 'contoso', company: { name: text('Contoso'), industry: text('IT') }, isSample: false, regions: [], flows: [],
      entities: oversized ? [{
        id: 'site-long', kind: 'site', world: 'real', type: 'site', name: text('Office'), description: text(description),
        classification: 'internal', author: 'ai', role: 'office', sourceIds: ['source-brief-1'],
      }] : [],
    };
    const analysis = { analyses: Object.entries(METHOD_CATEGORIES).map(([method, categories]) => ({
      method, items: categories.map((category) => ({ category, text: text(`${method} ${category}`), score: 3 })),
    })) };
    const stages: string[] = [];
    await page.route('**/relay/ai', (route) => {
      const request = route.request().postDataJSON() as { prompt: string; context: string; stage: string; provider: string };
      stages.push(request.stage);
      expect(request.provider).toBe(provider);
      expect(request.prompt.length + request.context.length).toBeLessThanOrEqual(PACK_BUILD_MAX_PROMPT_CHARS);
      expect(estimateTokens(request.prompt + request.context)).toBeLessThanOrEqual(PER_USE_LIMITS.packBuild!.maxInputTokens!);
      let answer: unknown;
      if (request.stage === 'workflow') {
        const workflow = workflowAnswer(request.prompt);
        answer = oversized ? workflow : scenario === 'nullFilled'
          ? { workflow: { ...workflow.workflow, laborCostPerHourJpy: null, laborCostEvidence: null } }
          : { workflow: { ...workflow.workflow, parties: [{ ...workflow.workflow.parties![0], kind: 'employee' }], ...(scenario === 'settled' ? { laborCostPerHourJpy: null, laborCostEvidence: null } : {}) } };
      } else if (request.stage.startsWith('workflow-repair-')) {
        if (scenario === 'nullFilled') {
          const { problems } = JSON.parse(request.prompt.split('\n').at(-1)!) as { problems: { path: unknown[] }[] };
          answer = { fixes: problems.map((p) => ({ path: p.path, value: 4200 })) };
        } else answer = { fixes: [{ path: ['parties', 0, 'kind'], value: scenario === 'repaired' ? 'team' : 'employee' }] };
      } else if (request.prompt.includes('# 検査済みProjectパック')) answer = analysis;
      else if (request.stage === 'foundation') answer = foundation;
      else if (request.stage === 'business') answer = { entities: [] };
      else answer = { remove: [], replace: [] };
      return route.fulfill({ json: { text: JSON.stringify(answer), inputTokens: 100, outputTokens: 100 } });
    });
    await seed(page, 'ja');
    await page.getByTestId('launch-generate-pj-c').click();
    const dialog = page.getByTestId('gen-dialog');
    await dialog.getByTestId('gen-purpose').fill('配送遅延を減らす');
    await dialog.getByTestId('gen-news').uncheck();
    await dialog.getByTestId('gen-workiq').uncheck();
    await dialog.getByTestId('gen-check-approved').check();
    await dialog.getByTestId('gen-start').click();
    await expect(dialog.getByTestId('gen-saved')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
    const snapshot = await deviceSnapshot(page);
    const index = JSON.parse(snapshot.records['bas.packs.index']!.value!);
    expect(index['pj-c'].packId).toBe('contoso');
    const pack = JSON.parse(snapshot.records['bas.binary.pack.pj-c']!.value!);
    const saved = () => pack.extensions.workflow;
    if (oversized) {
      const company = JSON.parse(snapshot.records['bas.binary.company.co-c']!.value!);
      expect(company.entities).toContainEqual(expect.objectContaining({ id: 'site-long', description: text(description) }));
      const analyses = JSON.parse(snapshot.records['bas.scope.pj-c.proj.analysis']!.value!).analyses;
      expect(analyses).toHaveLength(5);
      for (const analysis of analyses) expect(analysis.items.length).toBeGreaterThan(0);
      expect(stages.filter((stage) => stage === 'analysis').length).toBeGreaterThan(1);
      expect(pack.extensions.generation.calls.filter((call: { stage: string }) => call.stage === 'analysis')).toHaveLength(stages.filter((stage) => stage === 'analysis').length);
    } else if (scenario === 'nullFilled') {
      expect(saved().laborCostPerHourJpy).toBe(4200);
      expect(saved().laborCostEvidence.status).toBe('estimate');
    } else if (scenario === 'repaired') expect(saved().parties[0].kind).toBe('team');
    else {
      // The value no repair could fix is dropped; the number no repair gave is a labelled draft.
      expect(saved().parties[0].kind).toBeUndefined();
      expect(saved().laborCostPerHourJpy).toBe(4500);
      expect(saved().laborCostEvidence).toMatchObject({ status: 'estimate', method: expect.stringContaining('自動補完') });
    }
    await page.reload();
    if (oversized) {
      const reloaded = await deviceSnapshot(page);
      const persisted = JSON.parse(reloaded.records['bas.binary.company.co-c']!.value!);
      expect(persisted.entities).toContainEqual(expect.objectContaining({ id: 'site-long', description: text(description) }));
      expect(reloaded.records['bas.scope.pj-c.proj.analysis']!.value).toBe(snapshot.records['bas.scope.pj-c.proj.analysis']!.value);
      expect(stages.filter((stage) => stage === 'analysis')).toHaveLength(pack.extensions.generation.calls.filter((call: { stage: string }) => call.stage === 'analysis').length);
    }
    if (scenario === 'repaired') expect(JSON.parse((await deviceSnapshot(page)).records['bas.binary.pack.pj-c']!.value!).extensions.workflow.parties[0].kind).toBe('team');
    expect(stages.filter((stage) => stage.startsWith('workflow-repair-'))).toEqual(oversized ? [] : scenario === 'settled' ? ['workflow-repair-1', 'workflow-repair-2'] : ['workflow-repair-1']);
  });
}

test('a Foundry quota rejection explains the cause and does not retry before the requested wait', async ({ page }) => {
  const connection = { endpoint: 'https://test.openai.azure.com', deployment: 'model-router', apiVersion: '2024-10-21' };
  await page.addInitScript((connection) => {
    if (sessionStorage.getItem('bas.e2e.ai-seeded')) return;
    sessionStorage.setItem('bas.e2e.ai-seeded', '1');
    localStorage.setItem('bas.ai.settings', JSON.stringify({
      version: 4, state: { ...connection, provider: 'foundry', authMethod: 'apiKey', liveEnabled: true, sendConsent: true },
    }));
  }, connection);
  await page.route('**/relay/status', (route) => route.fulfill({ json: {
    secrets: { foundryKey: true }, connection, connectionVerifiedAt: '2026-11-18T00:00:00Z', keyProtection: 'file',
    copilot: null, entra: null, workiq: { method: 'cli', account: 'test@example.com', signedIn: true, verifiedAt: '2026-11-18T00:00:00Z' },
  } }));
  let sends = 0;
  await page.route('**/relay/ai', (route) => {
    sends++;
    return route.fulfill({ status: 502, json: { error: 'providerBusy', providerStatus: 429, retryAfterMs: 120000 } });
  });
  await seed(page, 'ja');
  await page.getByTestId('launch-generate-pj-c').click();
  const dialog = page.getByTestId('gen-dialog');
  await dialog.getByTestId('gen-purpose').fill('配送遅延を減らす');
  await dialog.getByTestId('gen-news').uncheck();
  await dialog.getByTestId('gen-workiq').uncheck();
  await dialog.getByTestId('gen-check-approved').check();
  await dialog.getByTestId('gen-start').click();
  await expect(dialog.getByTestId('gen-error')).toContainText('Microsoft Foundry');
  await expect(dialog.getByTestId('gen-error')).toContainText('HTTP 429');
  await expect(dialog.getByTestId('gen-error')).toContainText('120 秒');
  await expect(dialog.getByTestId('gen-error')).toContainText('何も保存していません');
  expect(sends).toBe(1);
});

test('FR-311: progress is a segmented bar weighted by measured step times; collect moves only when a source finishes', async ({ page }) => {
  const connection = { endpoint: 'https://test.openai.azure.com', deployment: 'model-router', apiVersion: '2024-10-21' };
  await page.addInitScript((connection) => {
    if (sessionStorage.getItem('bas.e2e.ai-seeded')) return;
    sessionStorage.setItem('bas.e2e.ai-seeded', '1');
    localStorage.setItem('bas.ai.settings', JSON.stringify({
      version: 4, state: { ...connection, provider: 'foundry', authMethod: 'apiKey', liveEnabled: true, sendConsent: true },
    }));
  }, connection);
  await page.route('**/relay/status', (route) => route.fulfill({ json: {
    secrets: { foundryKey: true }, connection, connectionVerifiedAt: '2026-11-18T00:00:00Z', keyProtection: 'file',
    copilot: null, entra: null, workiq: { method: 'cli', account: 'test@example.com', signedIn: true, verifiedAt: '2026-11-18T00:00:00Z' },
  } }));
  await page.route('**/relay/site', (route) => route.fulfill({ status: 502, json: { error: 'siteUnreachable' } }));
  await page.route('**/relay/news', (route) => route.fulfill({ json: { provider: 'test', fetchedAt: '2026-11-18T00:00:00Z', articles: [] } }));
  await page.route('**/relay/workiq/ask', () => { /* Work IQ never answers: the run stays in the collect step */ });
  await seed(page, 'ja', true);
  await page.getByTestId('launch-generate-pj-c').click();
  const dialog = page.getByTestId('gen-dialog');
  await expect(dialog.getByTestId('gen-workiq')).toBeChecked();
  await dialog.getByTestId('gen-check-approved').check();
  await dialog.getByTestId('gen-start').click();

  const bar = dialog.getByTestId('gen-progress-bar');
  await expect(bar).toHaveAttribute('role', 'progressbar');
  await expect(bar.locator('.progress-segment')).toHaveCount(7);
  await expect(bar.locator('.progress-segment[data-step="collect"]')).toHaveAttribute('data-status', 'running');
  const active = dialog.locator('li[aria-current="step"]');
  const marker = await active.locator('.progress-step-marker').boundingBox();
  const label = await active.getByText('資料の取得（公式サイト・ニュース・Work IQ）', { exact: true }).boundingBox();
  expect(marker!.x + marker!.width).toBeLessThan(label!.x);
  expect(Math.abs(marker!.y + marker!.height / 2 - label!.y - label!.height / 2)).toBeLessThan(2);
  const sources = dialog.getByTestId('gen-sources');
  await expect(sources.locator('[data-source="site"]')).toHaveAttribute('data-status', 'failed');
  await expect(sources.locator('[data-source="news"]')).toHaveAttribute('data-status', 'done');
  await expect(sources.locator('[data-source="workiq"]')).toHaveAttribute('data-status', 'running');
  // Collect is about 40% of a Work IQ run; site + news are 2 of the 10 source weights, so the bar shows 8% honestly.
  const now = Number(await bar.getAttribute('aria-valuenow'));
  expect(now).toBeGreaterThan(5);
  expect(now).toBeLessThan(11);
  const collectWidth = await bar.locator('.progress-segment[data-step="collect"]').evaluate((el) => el.getBoundingClientRect().width);
  const barWidth = await bar.evaluate((el) => el.getBoundingClientRect().width);
  expect(collectWidth / barWidth).toBeGreaterThan(0.33);
  await expect(dialog.getByTestId('gen-step-elapsed')).toContainText('0:0');
  await expect(dialog.getByTestId('gen-wait-workiq')).toBeVisible({ timeout: 25_000 });
  expect(await scan(page)).toEqual([]);
  await dialog.screenshot({ path: test.info().outputPath('gen-progress.png') });
});

test('generator fits narrow screens and can be resized in both directions', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seed(page, 'ja');
  await page.getByTestId('launch-generate-pj-c').click();
  const dialog = page.getByTestId('gen-dialog');
  await dialog.getByTestId('gen-public-topic').fill('a'.repeat(80));
  await dialog.getByTestId('gen-files').setInputFiles({
    name: `${'longfilename'.repeat(12)}.txt`, mimeType: 'text/plain', buffer: Buffer.from('material'),
  });

  const assertFits = async () => {
    const overflow = await dialog.evaluate((surface) => {
      const elements = surface.querySelectorAll('.fui-DialogContent, .gen-form, .gen-grid, .gen-llm, .fui-Checkbox__label, .gen-file-list li');
      return [...elements].filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => ({ className: el.className, width: el.clientWidth, scrollWidth: el.scrollWidth }));
    });
    expect(overflow).toEqual([]);
    await expect(dialog.getByTestId('gen-start')).toBeInViewport();
    await expect(dialog.getByRole('button', { name: 'キャンセル' })).toBeInViewport();
  };

  await assertFits();
  const before = (await dialog.boundingBox())!;
  await page.mouse.move(before.x + before.width - 3, before.y + before.height - 3);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width - 203, before.y + before.height - 203, { steps: 10 });
  await page.mouse.up();
  const after = (await dialog.boundingBox())!;
  expect(after.width).toBeLessThan(before.width - 100);
  expect(after.height).toBeLessThan(before.height - 100);
  await assertFits();
  await page.mouse.move(after.x + after.width - 3, after.y + after.height - 3);
  await page.mouse.down();
  await page.mouse.move(after.x + after.width + 147, after.y + after.height + 147, { steps: 10 });
  await page.mouse.up();
  const enlarged = (await dialog.boundingBox())!;
  expect(enlarged.width).toBeGreaterThan(after.width + 100);
  expect(enlarged.height).toBeGreaterThan(after.height + 100);
  await assertFits();
  await dialog.getByTestId('gen-purpose').fill('入力内容を保持する');

  for (const viewport of [{ width: 768, height: 700 }, { width: 320, height: 700 }, { width: 320, height: 400 }]) {
    await page.setViewportSize(viewport);
    await assertFits();
    await expect(dialog.getByTestId('gen-purpose')).toHaveValue('入力内容を保持する');
    await dialog.getByTestId('gen-workiq-section').scrollIntoViewIfNeeded();
    await expect(dialog.getByTestId('gen-workiq-note')).toBeVisible();
  }
});

test('D-14: with GitHub Copilot as the provider Work IQ is optional and does not block the start until it is set up', async ({ page }) => {
  await seed(page, 'en');
  await page.getByTestId('launch-settings').click();
  await page.getByTestId('settings-tab-ai').click();
  const settings = page.getByTestId('ai-settings-dialog');
  await settings.getByTestId('ai-provider-copilot').check();
  await settings.getByTestId('ai-settings-dialog-close').click();
  await page.getByTestId('launch-generate-pj-c').click();
  const dialog = page.getByTestId('gen-dialog');
  await expect(dialog.getByTestId('gen-news')).toBeVisible();
  await expect(dialog.getByTestId('gen-workiq')).not.toBeChecked();
  await expect(dialog.getByTestId('gen-workiq')).toBeDisabled(); // nobody verified Work IQ retrieval
  await expect(dialog.getByTestId('gen-workiq-note')).toContainText('optional with GitHub Copilot');
  await expect(dialog.getByTestId('gen-sends')).not.toContainText('Work IQ');
});

test('D-14: with GitHub Copilot and a verified Work IQ CLI, Work IQ is used by default and its destination is named', async ({ page }) => {
  await page.route('**/relay/status', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ json: { ...await response.json(), workiq: { method: 'cli', tenantId: null, clientId: null, account: null, signedIn: true, verifiedAt: '2026-11-19T00:00:00.000Z' } } });
  });
  await seed(page, 'en');
  await page.getByTestId('launch-settings').click();
  await page.getByTestId('settings-tab-ai').click();
  const settings = page.getByTestId('ai-settings-dialog');
  await settings.getByTestId('ai-provider-copilot').check();
  await settings.getByTestId('ai-settings-dialog-close').click();
  await page.getByTestId('launch-generate-pj-c').click();
  const dialog = page.getByTestId('gen-dialog');
  await expect(dialog.getByTestId('gen-workiq')).toBeEnabled();
  await expect(dialog.getByTestId('gen-workiq')).toBeChecked();
  await expect(dialog.getByTestId('gen-workiq-section')).toContainText('send the answers and citations to GitHub Copilot');
  await expect(dialog.getByTestId('gen-sends')).toContainText('Work IQ');
  await dialog.getByTestId('gen-workiq').uncheck();
  await expect(dialog.getByTestId('gen-sends')).not.toContainText('Work IQ');
});

test('company information is entered once and reused; the project inputs come back multi-line in the generator', async ({ page }) => {
  await seed(page, 'ja', true);
  await expect(page.getByTestId('launch-purpose-pj-c')).toContainText('配送遅延を減らす');
  await page.getByTestId('launch-generate-pj-c').click();
  const dialog = page.getByTestId('gen-dialog');
  await expect(dialog.getByTestId('gen-company-note')).toContainText('登録済みの企業です');
  await expect(dialog.getByTestId('gen-industry')).toHaveValue('IT サービス');
  await expect(dialog.getByTestId('gen-url')).toHaveValue('https://www.contoso.example');
  await expect(dialog.getByTestId('gen-purpose')).toHaveValue('配送遅延を減らす\n顧客満足度を上げる');
  await expect(dialog.getByTestId('gen-focus')).toHaveValue('関東の物流');
  await expect(dialog.getByTestId('gen-asof')).toHaveValue('2026-10-01');
  await expect(dialog.getByTestId('gen-missing')).toHaveCount(0);
  await expect(dialog.getByTestId('gen-replaces')).toHaveCount(0); // no pack yet
  // Company first, then the project.
  expect(await dialog.evaluate((el) => {
    const company = el.querySelector('[data-testid="gen-company-section"]')!;
    const purpose = el.querySelector('[data-testid="gen-purpose"]')!;
    return Boolean(company.compareDocumentPosition(purpose) & Node.DOCUMENT_POSITION_FOLLOWING);
  })).toBe(true);
  expect(await scan(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'キャンセル' }).click();

  // A new project of the same company does not ask for the company information again.
  await page.getByTestId('launch-company-name').fill('Contoso');
  await page.getByTestId('launch-project-name').fill('Billing');
  await page.getByTestId('launch-generate').click();
  await expect(page).toHaveURL(/\/data/);
  await expect(page.getByTestId('gen-dialog')).toBeVisible();
  await expect(dialog.getByTestId('gen-company-note')).toContainText('登録済みの企業です');
  await expect(dialog.getByTestId('gen-industry')).toHaveValue('IT サービス');
  await expect(dialog.getByTestId('gen-url')).toHaveValue('https://www.contoso.example');
  await expect(dialog.getByTestId('gen-purpose')).toHaveValue('');
});

test('the launch screen opens the settings with 一般 and AI 設定 tabs', async ({ page }) => {
  await seed(page, 'ja');
  await page.getByTestId('launch-settings').click();
  const settings = page.getByTestId('ai-settings-dialog');
  await expect(settings.getByTestId('settings-tab-general')).toHaveText('一般');
  await expect(settings.getByTestId('confidential-days')).toBeVisible();
  await settings.getByTestId('settings-tab-ai').click();
  await expect(settings.getByTestId('ai-provider-copilot')).toBeVisible();
  await settings.getByTestId('settings-tab-general').click();
  await expect(settings.getByTestId('confidential-days')).toBeVisible();
});
