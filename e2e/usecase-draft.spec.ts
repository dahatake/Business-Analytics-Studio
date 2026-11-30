import { expect, test, type Page } from '@playwright/test';
import type { UseCaseDraftContext } from '../src/modules/usecases/draft.ts';
import { demoUseCases } from '../src/modules/usecases/seed.ts';
import type { UseCase } from '../src/modules/usecases/store.ts';
import { useCaseDraftAnswer } from '../tests/fixtures/usecaseDraft.ts';
import { deviceSnapshot, open, scan, seedDeviceData, type Lang } from './helpers.ts';

async function prepare(page: Page, lang: Lang = 'ja', audience: 'internal' | 'external' = 'internal') {
  await page.route('**/relay/status', (route) => route.fulfill({ json: {
    secrets: { foundryKey: true }, connection: { endpoint: 'https://test.invalid', deployment: 'fixture', apiVersion: '2024-10-21' },
    connectionVerifiedAt: '2026-01-01T00:00:00Z',
  } }));
  await open(page, '/usecases', { lang, audience });
  await seedDeviceData(page, {
    'bas.ai.settings': JSON.stringify({ state: { provider: 'foundry', liveEnabled: true, sendConsent: true, authMethod: 'apiKey' }, version: 1 }),
  });
  await page.reload();
  await expect(page.locator('main#main')).toBeVisible();
}

function contextOf(prompt: string): UseCaseDraftContext {
  const marker = 'PROJECT DATA: ';
  const start = prompt.indexOf(marker);
  if (start < 0) throw new Error('Use-case request has no project data');
  return JSON.parse(prompt.slice(start + marker.length).split('\nThe previous answer was invalid:')[0]!) as UseCaseDraftContext;
}

async function savedUseCases(page: Page): Promise<UseCase[]> {
  await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
  const record = (await deviceSnapshot(page)).records['bas.scope.demo.usecases'];
  return record?.value ? JSON.parse(record.value) as UseCase[] : [];
}

test.describe('Copilot use-case draft', () => {
  test('previews, saves, links, edits and confirms a persistent draft without replacing existing cases', async ({ page }) => {
    test.setTimeout(120_000);
    const calls: UseCaseDraftContext[] = [];
    await page.route('**/relay/ai', async (route) => {
      const request = route.request().postDataJSON() as { prompt: string; stage: string };
      expect(request.stage).toBe('usecase-draft');
      const context = contextOf(request.prompt);
      calls.push(context);
      await route.fulfill({ json: { text: JSON.stringify(useCaseDraftAnswer(context)), inputTokens: 100, outputTokens: 200 } });
    });
    await prepare(page);
    const list = page.getByTestId('uc-list');
    await expect(list.locator('button[data-uc-id]').first()).toBeVisible();
    const before = await list.locator('button[data-uc-id]').count();
    await expect(page.getByTestId('uc-ai-open')).toHaveText('Copilotでドラフト作成');
    await page.getByTestId('uc-ai-open').click();
    await page.getByTestId('uc-ai-source').selectOption('issue-lead-time');
    await page.getByTestId('uc-ai-generate').click();
    const preview = page.getByTestId('uc-ai-preview');
    await expect(preview).toBeVisible();
    await expect(preview).toContainText('納期回答の可視化');
    await expect(preview.getByTestId('uc-executive-summary')).toContainText('現場で実測');
    await expect(preview.getByTestId('uc-narrative')).toContainText('営業担当者');
    await expect(preview.getByTestId('uc-ai-related')).toContainText('受注から出荷までが長い');
    await expect(preview.getByRole('img', { name: /注文と在庫を確認/ })).toBeVisible();
    await expect(preview.getByTestId('uc-workflow').locator('li')).toHaveCount(3);
    await expect(list.getByRole('button', { name: /納期回答の可視化/ })).toHaveCount(0);
    expect(await scan(page, '[data-testid="uc-ai-dialog"]')).toEqual([]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.sourceId).toBe('issue-lead-time');
    expect(calls[0]!.process.some((stage) => stage.id === 'st-stock-check')).toBe(true);

    await page.getByTestId('uc-ai-save').click();
    await expect(page.getByTestId('uc-status')).toContainText('ドラフトとして保存');
    await expect(list.locator('button[data-uc-id]')).toHaveCount(before + 1);
    const savedButton = list.getByRole('button', { name: /納期回答の可視化/ });
    const id = await savedButton.getAttribute('data-uc-id');
    expect(id).toBeTruthy();
    await expect(page.getByTestId('uc-overview')).toBeVisible();
    await expect(page.getByTestId('uc-overview').getByRole('link', { name: '在庫・空き能力の照会と集計' })).toHaveAttribute('href', /st-stock-check/);
    let records = await savedUseCases(page);
    expect(records.find((item) => item.id === id)).toMatchObject({
      status: 'draft', classification: 'internal', relatedIds: expect.arrayContaining(['issue-lead-time', 'sol-demand-planning']),
      presentation: { inputEntityIds: expect.arrayContaining(['issue-lead-time']), illustration: { shapes: expect.arrayContaining([{ type: 'circle', cx: 440, cy: 140, r: 45, fill: '#1A4D80' }]) } },
    });
    await page.reload();
    await expect(page.getByTestId('uc-overview')).toContainText('現場で実測');

    await page.goto('/#/catalog');
    const matrix = page.getByTestId('uc-matrix');
    const header = matrix.getByRole('columnheader', { name: /納期回答の可視化/ });
    await expect(header).toBeVisible();
    await expect(header).toContainText('ドラフト');
    const index = await header.evaluate((cell) => (cell as HTMLTableCellElement).cellIndex);
    await expect(matrix.locator(`tbody tr td:nth-child(${index + 1}) .uc-derived-mark`).first()).toBeVisible();
    await page.getByTestId('uc-import-file').setInputFiles({ name: 'catalog.csv', mimeType: 'text/csv', buffer: Buffer.from('name\nOther entity\n') });
    await page.getByRole('button', { name: /カタログにないエンティティを ToDo に追加/ }).click();
    await expect(page.getByTestId('uc-todos')).toContainText('納期回答の可視化（ドラフト）');

    await page.goto('/#/analysis');
    await page.getByTestId('proj-tg-step-tobe').click();
    await page.getByTestId('proj-tg-table').locator('summary').click();
    await expect(page.getByTestId(`proj-tg-row-uc:${id}`)).toContainText('ドラフト');
    await expect(page.getByTestId(`proj-tg-bubble-uc:${id}`)).toHaveAttribute('aria-label', /ドラフト/);

    await page.goto(`/#/usecases?uc=${encodeURIComponent(id!)}&tab=edit`);
    await page.locator('#uc-narrative-edit').fill('担当者が確認して修正したナラティブ。');
    await page.locator('#uc-step-title-1').fill('在庫と生産計画を確認');
    await page.locator('.uc-editor').getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByTestId('uc-detail')).toContainText('ドラフト');
    await page.getByRole('tab', { name: 'ユースケース概要' }).click();
    await expect(page.getByTestId('uc-narrative')).toHaveText('担当者が確認して修正したナラティブ。');
    await expect(page.getByTestId('uc-workflow')).toContainText('在庫と生産計画を確認');
    await page.getByRole('tab', { name: '編集' }).click();
    await page.getByTestId('uc-confirm-draft').click();
    await expect(page.getByTestId('uc-status')).toContainText('確認して登録しました');
    records = await savedUseCases(page);
    expect(records.find((item) => item.id === id)).toMatchObject({ classification: 'internal', presentation: { narrative: '担当者が確認して修正したナラティブ。' } });
    expect(records.find((item) => item.id === id)?.status).toBeUndefined();
    await page.reload();
    await expect(page.getByTestId('uc-detail')).toContainText('登録済み');

    await page.getByTestId('audience-toggle').click();
    await expect(list.getByRole('button', { name: /納期回答の可視化/ })).toHaveCount(0);
    await expect(page.getByTestId('uc-detail')).not.toContainText('納期回答の可視化');
    await page.goto('/#/catalog');
    await expect(page.getByTestId('uc-matrix').getByRole('columnheader', { name: '納期回答の可視化' })).toHaveCount(0);
    await expect(page.getByTestId('uc-todos')).not.toContainText('納期回答の可視化');
    await page.getByTestId('audience-toggle').click();
    await expect(page.getByTestId('uc-todos')).toContainText('納期回答の可視化（ドラフト）');
    await page.goto(`/#/usecases?uc=${encodeURIComponent(id!)}&tab=overview`);
    await expect(page.getByTestId('uc-overview')).toContainText('担当者が確認して修正したナラティブ。');
  });

  test('external generation excludes internal data and remains available to the external audience', async ({ page }) => {
    const calls: UseCaseDraftContext[] = [];
    await page.route('**/relay/ai', async (route) => {
      const request = route.request().postDataJSON() as { prompt: string };
      const context = contextOf(request.prompt);
      calls.push(context);
      await route.fulfill({ json: { text: JSON.stringify(useCaseDraftAnswer(context)), inputTokens: 1, outputTokens: 1 } });
    });
    await prepare(page, 'en', 'external');
    await page.getByTestId('uc-ai-open').click();
    await expect(page.getByTestId('uc-ai-source').locator('option[value="issue-skills"]')).toHaveCount(0);
    await page.getByTestId('uc-ai-source').selectOption('issue-lead-time');
    await page.getByTestId('uc-ai-generate').click();
    await expect(page.getByTestId('uc-ai-preview')).toContainText('Visible delivery-date decisions');
    expect(await scan(page, '[data-testid="uc-ai-dialog"]')).toEqual([]);
    expect(calls[0]).toMatchObject({ audience: 'external', process: [], purpose: '', focus: '' });
    expect(calls[0]!.facts.map((fact) => fact.id)).not.toContain('src-interview');
    await page.getByTestId('uc-ai-save').click();
    await expect(page.getByTestId('uc-list').getByRole('button', { name: /Visible delivery-date decisions/ })).toBeVisible();
    expect((await savedUseCases(page)).find((item) => item.name === 'Visible delivery-date decisions')).toMatchObject({
      status: 'draft', classification: 'shareable', presentation: { processStages: [] },
    });
    await page.reload();
    await expect(page.getByTestId('uc-overview')).toContainText('A hypothesis for faster date promises');
  });

  test('keeps an unclassified imported draft internal after confirmation', async ({ page }) => {
    await prepare(page, 'en');
    const imported: UseCase = {
      id: 'uc-unclassified', name: 'Unclassified draft', summary: 'Needs review', persona: 'business',
      steps: [], relatedIds: [], origin: 'registered', status: 'draft', updatedAt: '2026-11-01T00:00:00.000Z',
    };
    await seedDeviceData(page, { 'bas.scope.demo.usecases': JSON.stringify([imported]) });
    await page.reload();
    const list = page.getByTestId('uc-list');
    await list.getByRole('button', { name: /Unclassified draft/ }).click();
    await page.getByTestId('uc-confirm-draft').click();
    expect((await savedUseCases(page)).find((item) => item.id === imported.id)).toMatchObject({ classification: 'internal' });
    await page.getByTestId('audience-toggle').click();
    await expect(list.getByRole('button', { name: /Unclassified draft/ })).toHaveCount(0);
  });

  test('keeps generated drafts in their project when switching work targets', async ({ page }) => {
    await page.route('**/relay/ai', async (route) => {
      const request = route.request().postDataJSON() as { prompt: string };
      const context = contextOf(request.prompt);
      expect(context).toMatchObject({ company: 'E2E Company', project: 'E2E Project' });
      await route.fulfill({ json: { text: JSON.stringify(useCaseDraftAnswer(context)), inputTokens: 1, outputTokens: 1 } });
    });
    await prepare(page, 'en');
    await seedDeviceData(page, {
      'bas.projects': JSON.stringify({ state: {
        companies: [{ id: 'co-draft', name: 'E2E Company', createdAt: '2026-11-01T00:00:00.000Z' }],
        projects: [{ id: 'pj-draft', companyId: 'co-draft', name: 'E2E Project', createdAt: '2026-11-01T00:00:00.000Z', step: 'tobe' }],
        target: { kind: 'project', projectId: 'pj-draft' }, lastProjectId: 'pj-draft', demoStep: 'asis',
      }, version: 1 }),
    });
    await page.reload();
    await expect(page.getByTestId('proj-target-menu')).toContainText('E2E Project');
    await page.getByTestId('uc-ai-open').click();
    await page.getByTestId('uc-ai-source').selectOption('issue-lead-time');
    await page.getByTestId('uc-ai-generate').click();
    await expect(page.getByTestId('uc-ai-preview')).toBeVisible();
    await page.getByTestId('uc-ai-save').click();
    const list = page.getByTestId('uc-list');
    await expect(list.getByRole('button', { name: /Visible delivery-date decisions/ })).toBeVisible();
    await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
    const projectRecord = (await deviceSnapshot(page)).records['bas.scope.pj-draft.usecases'];
    expect(projectRecord?.value).toContain('Visible delivery-date decisions');

    await page.getByTestId('proj-target-menu').click();
    await page.getByRole('menuitemradio', { name: 'Demo (sample data)' }).click();
    await expect(list.getByRole('button', { name: /Visible delivery-date decisions/ })).toHaveCount(0);
    await page.getByTestId('proj-target-menu').click();
    await page.getByRole('menuitemradio', { name: 'E2E Project' }).click();
    await expect(list.getByRole('button', { name: /Visible delivery-date decisions/ })).toBeVisible();
    await page.reload();
    await expect(list.getByRole('button', { name: /Visible delivery-date decisions/ })).toBeVisible();
  });

  test('shows provider failures and prevents stale or cancelled previews from being saved', async ({ page }) => {
    let fail = true;
    await page.route('**/relay/ai', async (route) => {
      if (fail) {
        fail = false;
        await route.fulfill({ status: 502, json: { error: 'fixtureFailure' } });
        return;
      }
      const request = route.request().postDataJSON() as { prompt: string };
      const context = contextOf(request.prompt);
      await route.fulfill({ json: { text: JSON.stringify(useCaseDraftAnswer(context)), inputTokens: 1, outputTokens: 1 } });
    });
    await prepare(page);
    await page.getByTestId('uc-ai-open').click();
    await page.getByTestId('uc-ai-source').selectOption('issue-lead-time');
    await page.getByTestId('uc-ai-generate').click();
    await expect(page.getByTestId('uc-ai-error')).toBeVisible();
    await expect(page.getByTestId('uc-ai-save')).toBeDisabled();
    await page.getByTestId('uc-ai-generate').click();
    await expect(page.getByTestId('uc-ai-preview')).toBeVisible();
    await page.getByTestId('uc-ai-source').selectOption('issue-quality');
    await expect(page.getByTestId('uc-ai-stale')).toBeVisible();
    await expect(page.getByTestId('uc-ai-save')).toBeDisabled();
    await page.getByTestId('uc-ai-generate').click();
    await expect(page.getByTestId('uc-ai-stale')).toHaveCount(0);
    await expect(page.getByTestId('uc-ai-save')).toBeEnabled();
    await page.getByTestId('audience-toggle').evaluate((button: HTMLElement) => button.click());
    await expect(page.getByTestId('uc-ai-preview-hidden')).toBeVisible();
    await expect(page.getByTestId('uc-ai-preview').getByRole('img')).toHaveCount(0);
    await expect(page.getByTestId('uc-ai-save')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('uc-ai-dialog')).toHaveCount(0);
    expect((await savedUseCases(page)).some((item) => item.name === '納期回答の可視化')).toBe(false);
  });

  test('drafts every listed use case, continues past a failure, retries only the rest and replaces the original on confirmation', async ({ page }) => {
    test.setTimeout(180_000);
    const stages: string[] = [];
    const contexts = new Map<string, UseCaseDraftContext>();
    let failCash = true;
    await page.route('**/relay/ai', async (route) => {
      const request = route.request().postDataJSON() as { prompt: string; stage: string };
      stages.push(request.stage);
      const context = contextOf(request.prompt);
      contexts.set(context.base!.id, context);
      if (failCash && context.base!.id === 'uc-demo-exec-cash') {
        failCash = false;
        await route.fulfill({ status: 502, json: { error: 'fixtureFailure' } });
        return;
      }
      await route.fulfill({ json: { text: JSON.stringify(useCaseDraftAnswer(context)), inputTokens: 1, outputTokens: 1 } });
    });
    await prepare(page);
    const list = page.getByTestId('uc-list');
    await expect(list.locator('button[data-uc-id]').first()).toBeVisible();
    const listed = await list.locator('button[data-uc-id]').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('data-uc-id')!));
    expect(listed).toContain('uc-demo-exec-cash');
    expect(listed.some((id) => id.startsWith('derived-'))).toBe(true);


    await page.getByTestId('uc-ai-open').click();
    await expect(page.getByTestId('uc-ai-source').locator('option[value="__all-listed__"]')).toHaveText(`一覧のすべてのユースケース（${listed.length} 件）`);
    await page.getByTestId('uc-ai-source').selectOption('__all-listed__');
    await expect(page.getByTestId('uc-ai-generate')).toHaveText(`${listed.length} 件のドラフトを生成`);
    expect(await scan(page, '[data-testid="uc-ai-dialog"]')).toEqual([]);
    await page.getByTestId('uc-ai-generate').click();
    await expect(page.getByTestId('uc-ai-batch-failed')).toContainText('1 件のドラフトを作成できませんでした');
    await expect(page.getByTestId('uc-ai-batch-progress')).toHaveText(`${listed.length} 件中 ${listed.length - 1} 件のドラフトを保存しました`);
    await expect(page.getByTestId('uc-ai-batch-uc-demo-exec-cash')).toHaveAttribute('data-status', 'failed');
    expect(stages).toEqual(listed.map((id) => `usecase-draft:${id}`));
    const cash = contexts.get('uc-demo-exec-cash')!;
    expect(cash.facts.map((fact) => fact.id)).toEqual(expect.arrayContaining(['issue-cash', 'sol-e-invoice', 'kpi-dso']));
    expect(cash.facts.map((fact) => fact.id)).not.toContain('issue-lead-time');
    expect(cash.base).toMatchObject({ persona: 'executive' });
    expect(await scan(page, '[data-testid="uc-ai-dialog"]')).toEqual([]);

    await expect(page.getByTestId('uc-ai-generate')).toHaveText('残りの 1 件を生成');
    await page.getByTestId('uc-ai-generate').click();
    await expect(page.getByTestId('uc-ai-batch-complete')).toBeVisible();
    expect(stages).toHaveLength(listed.length + 1);
    expect(stages.at(-1)).toBe('usecase-draft:uc-demo-exec-cash');
    await expect(page.getByTestId('uc-ai-generate')).toBeDisabled();

    let records = await savedUseCases(page);
    const drafts = records.filter((u) => u.status === 'draft');
    expect(drafts.map((u) => u.presentation?.basedOnId).sort()).toEqual([...listed].sort());
    expect(records.filter((u) => u.status !== 'draft')).toEqual(demoUseCases());
    const cashDraft = drafts.find((u) => u.presentation?.basedOnId === 'uc-demo-exec-cash')!;
    expect(cashDraft).toMatchObject({ persona: 'executive', relatedIds: expect.arrayContaining(['issue-cash', 'sol-e-invoice', 'kpi-dso']) });
    const candidateDraft = drafts.find((u) => u.presentation?.basedOnId?.startsWith('derived-'))!;
    expect(candidateDraft.derivedFrom).toBe(candidateDraft.presentation!.basedOnId!.slice('derived-'.length));

    await page.getByRole('button', { name: '閉じる' }).click();
    await page.getByTestId('uc-ai-open').click();
    await page.getByTestId('uc-ai-source').selectOption('__all-listed__');
    await expect(page.getByTestId('uc-ai-batch-none')).toBeVisible();
    await expect(page.getByTestId('uc-ai-batch-uc-demo-exec-cash')).toContainText('このユースケースのドラフトがあります');
    await expect(page.getByTestId('uc-ai-generate')).toBeDisabled();
    await page.getByRole('button', { name: '閉じる' }).click();
    expect(stages).toHaveLength(listed.length + 1);

    await page.goto(`/#/usecases?uc=${encodeURIComponent(cashDraft.id)}&tab=overview`);
    await expect(page.getByTestId('uc-based-on')).toBeVisible();
    await page.getByRole('tab', { name: '編集' }).click();
    await page.getByTestId('uc-confirm-draft').click();
    await expect(page.getByTestId('uc-status')).toContainText('更新しました');
    await expect(page).toHaveURL(/uc=uc-demo-exec-cash/);
    records = await savedUseCases(page);
    expect(records.some((u) => u.id === cashDraft.id)).toBe(false);
    const replaced = records.find((u) => u.id === 'uc-demo-exec-cash')!;
    expect(replaced).toMatchObject({ name: cashDraft.name, persona: 'executive', presentation: { narrative: cashDraft.presentation!.narrative } });
    expect(replaced.status).toBeUndefined();
    expect(replaced.presentation?.basedOnId).toBeUndefined();
    expect(records.filter((u) => u.id === 'uc-demo-exec-cash')).toHaveLength(1);
  });

  test('stops an all-list run without losing saved drafts and resumes with only the rest', async ({ page }) => {
    let calls = 0;
    let started!: () => void;
    const secondStarted = new Promise<void>((resolve) => { started = resolve; });
    await page.route('**/relay/ai', async (route) => {
      calls += 1;
      const context = contextOf((route.request().postDataJSON() as { prompt: string }).prompt);
      if (calls === 2) {
        started();
        return; // Never answered: the run is stopped while this request is in flight.
      }
      await route.fulfill({ json: { text: JSON.stringify(useCaseDraftAnswer(context)), inputTokens: 1, outputTokens: 1 } });
    });
    await prepare(page, 'en');
    const list = page.getByTestId('uc-list');
    await expect(list.locator('button[data-uc-id]').first()).toBeVisible();
    const total = await list.locator('button[data-uc-id]').count();
    await page.getByTestId('uc-ai-open').click();
    await page.getByTestId('uc-ai-source').selectOption('__all-listed__');
    await page.getByTestId('uc-ai-generate').click();
    await secondStarted;
    await expect(page.getByTestId('uc-ai-batch-current')).toBeVisible();
    await expect(page.getByTestId('uc-ai-batch-stop')).toBeFocused();
    await page.getByTestId('uc-ai-batch-stop').click();
    await expect(page.getByText('Stopped. Drafts already saved are kept.')).toBeVisible();
    await expect(page.getByTestId('uc-ai-batch-progress')).toHaveText(`Saved 1 of ${total} drafts`);
    expect((await savedUseCases(page)).filter((u) => u.status === 'draft')).toHaveLength(1);
    await expect(page.getByTestId('uc-ai-generate')).toHaveText(`Generate the remaining ${total - 1}`);
    await page.getByTestId('uc-ai-generate').click();
    await expect(page.getByTestId('uc-ai-batch-complete')).toBeVisible();
    expect(calls).toBe(total + 1);
    expect((await savedUseCases(page)).filter((u) => u.status === 'draft')).toHaveLength(total);
  });

  test('keeps focus in the dialog and cancels an in-flight request', async ({ page }) => {
    let started!: () => void;
    let release!: () => void;
    const requestStarted = new Promise<void>((resolve) => { started = resolve; });
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/relay/ai', async (route) => {
      started();
      await blocked;
      await route.fulfill({ json: { text: '{}' } });
    });
    try {
      await prepare(page);
      await page.getByTestId('uc-ai-open').click();
      await page.getByTestId('uc-ai-generate').click();
      await requestStarted;
      await expect(page.getByTestId('uc-ai-progress')).toBeVisible();
      await expect(page.getByRole('button', { name: 'キャンセル' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('uc-ai-dialog')).toHaveCount(0);
      expect((await savedUseCases(page)).filter((item) => item.status === 'draft')).toHaveLength(0);
    } finally {
      release();
    }
  });
});
