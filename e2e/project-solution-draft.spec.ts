import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { JAPANESE, open, seedDeviceData, visibleTextExcludingOtherLang, type Lang } from './helpers.ts';
import { PROPOSAL_CRITERIA } from '../src/modules/project/solutionProposal.ts';
import { emptyDeliverables } from '../src/modules/project/deliverables.ts';

/**
 * The last phase after the drafts: Copilot proposes each solution's type and every open section, the person approves, and
 * the software-solvable work is handed off — a requirements definition for an application, Microsoft 365 Copilot
 * instructions (prompt + attachments) for a prompt.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SOL = 'sol-knowledge-copilot';

async function scan(page: Page) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const result = await new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0]).withTags(TAGS)
    .exclude('[data-tabster-dummy]').analyze();
  return result.violations.map((v) => ({ id: v.id, targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) }));
}

/** Names inside a stored ZIP (the central directory). */
function zipNames(bytes: Buffer): string[] {
  const end = bytes.length - 22;
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  const names: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const len = bytes.readUInt16LE(at + 28);
    names.push(bytes.subarray(at + 46, at + 46 + len).toString('utf8'));
    at += 46 + len + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return names;
}

async function promptSolution(page: Page, lang: Lang) {
  await open(page, '/deliverables?step=solution', { lang });
  await page.getByTestId(`sol-solution-${SOL}`).evaluate((el) => { (el as HTMLDetailsElement).open = true; });
  await page.getByTestId(`sol-type-${SOL}`).selectOption('prompt');
  await page.getByTestId('dlv-tab-deliverable').click();
  await page.getByTestId(`sol-doc-${SOL}`).evaluate((el) => { (el as HTMLDetailsElement).open = true; });
}

test.describe('solution drafts and the software hand-off', () => {
  test('draft → approve fills the prompt spec; the Copilot instructions and the bundle download as ZIP', async ({ page }) => {
    await promptSolution(page, 'ja');
    await expect(page.getByTestId(`sol-doc-state-${SOL}`)).toContainText('未記入');
    await expect(page.getByTestId(`sol-doc-instruction-${SOL}`)).toBeDisabled();

    await page.getByTestId(`sol-draft-generate-${SOL}`).click();
    const review = page.getByTestId(`sol-draft-review-${SOL}`);
    await expect(review).toBeVisible();
    await expect(review).toHaveAttribute('data-mode', 'mock');
    await expect(page.getByTestId(`sol-draft-type-${SOL}`)).toHaveAttribute('data-type', 'prompt');
    await expect(page.getByTestId(`sol-draft-section-${SOL}-copilotPrompt`)).toContainText('添付ファイル');
    // FR-395: the means is chosen by the selection order, eliminate first; earlier rungs carry why they fall short.
    const ladder = page.getByTestId(`sol-draft-ladder-${SOL}`);
    await expect(ladder).toHaveAttribute('data-primary', 'buy');
    await expect(page.getByTestId(`sol-draft-ladder-${SOL}-eliminate`)).toHaveAttribute('data-verdict', 'partial');
    await expect(page.getByTestId(`sol-draft-ladder-${SOL}-simplify`)).toHaveAttribute('data-verdict', 'reject');
    await expect(page.getByTestId(`sol-draft-ladder-remove-${SOL}`)).toBeVisible();
    await expect(page.getByTestId(`sol-draft-ladder-${SOL}-lowcode`)).toHaveCount(0);
    // Nothing is written before approval.
    await expect(page.getByTestId(`sol-doc-state-${SOL}`)).toContainText('未記入');
    expect(await scan(page)).toEqual([]);

    await page.getByTestId(`sol-draft-approve-${SOL}`).click();
    await expect(review).toHaveCount(0);
    await expect(page.getByTestId(`sol-doc-state-${SOL}`)).toHaveText('記入済み');
    await expect(page.getByTestId(`sol-doc-${SOL}-copilotAttachments`)).toHaveValue(/kpi\.csv/);
    await expect(page.getByTestId(`sol-doc-${SOL}-ladder`)).toHaveValue(/業務をなくす/);

    const instruction = page.waitForEvent('download');
    await page.getByTestId(`sol-doc-instruction-${SOL}`).click();
    const file = await instruction;
    expect(file.suggestedFilename()).toMatch(/-copilot\.zip$/);
    const names = zipNames(await readFile((await file.path())!));
    expect(names).toEqual(expect.arrayContaining(['指示書.md', 'prompt.txt', 'attachments/kpi.csv']));

    const bundle = page.waitForEvent('download');
    await page.getByTestId('sol-docs-bundle').click();
    const all = zipNames(await readFile((await (await bundle).path())!));
    expect(all[0]).toBe('README.md');
    expect(all.filter((n) => n.endsWith('/prompt.txt'))).toHaveLength(1);
    expect(all.filter((n) => n.endsWith('/要求定義書.md')).length).toBeGreaterThan(0);
  });

  test('FR-400: every solution says whether it needs software; a prompt shows Copilot Chat or Cowork with its reasons', async ({ page }) => {
    await open(page, '/deliverables?step=solution', { lang: 'ja' });
    await expect(page.getByTestId('sol-need-sol-stop-parts-billing')).toHaveAttribute('data-need', 'none');
    await expect(page.getByTestId('sol-need-sol-demand-planning')).toHaveAttribute('data-need', 'build');
    await page.getByTestId(`sol-solution-${SOL}`).evaluate((el) => { (el as HTMLDetailsElement).open = true; });
    await page.getByTestId(`sol-type-${SOL}`).selectOption('prompt');
    await expect(page.getByTestId(`sol-need-${SOL}`)).toHaveAttribute('data-need', 'copilot');
    await expect(page.getByTestId(`sol-need-why-${SOL}`)).toContainText('④ 既製品を買う・使う');
    const badge = page.getByTestId(`sol-surface-badge-${SOL}`);
    await expect(badge).toHaveAttribute('data-surface', 'chat');
    await expect(badge).toHaveAttribute('data-source', 'none');
    await expect(page.getByTestId(`sol-surface-reasons-${SOL}`)).toContainText('Cowork にしない理由');

    await page.getByTestId(`sol-surface-${SOL}-unattended`).selectOption('yes');
    await expect(badge).toHaveAttribute('data-surface', 'cowork');
    await expect(badge).toHaveAttribute('data-source', 'person');
    await expect(page.getByTestId(`sol-surface-summary-${SOL}`)).toHaveAttribute('data-surface', 'cowork');
    await expect(page.getByTestId(`sol-surface-reasons-${SOL}`)).toContainText('Copilot Chat にしない理由');
    await expect(page.getByTestId(`sol-surface-reasons-${SOL}`)).toContainText('代わりの手段');
    expect(await scan(page)).toEqual([]);

    await page.getByTestId('dlv-tab-deliverable').click();
    await expect(page.getByTestId(`sol-doc-need-${SOL}`)).toHaveAttribute('data-need', 'copilot');
    await expect(page.getByTestId(`sol-doc-surface-${SOL}`)).toHaveAttribute('data-surface', 'cowork');
    await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
    await page.reload();
    await expect(page.getByTestId(`sol-doc-surface-${SOL}`)).toHaveAttribute('data-surface', 'cowork');
  });

  test.describe('user solution proposals', () => {
    const openProposal = (page: Page) => page.getByTestId('solution-group-proposal').locator('summary').first().click();

    async function prepare(page: Page) {
      await open(page, '/step?step=solution');
      await page.route('**/relay/status', (route) => route.fulfill({ json: {
        secrets: { foundryKey: true }, connection: { endpoint: 'https://test.invalid', deployment: 'fixture', apiVersion: '2024-10-21' },
        connectionVerifiedAt: '2026-01-01T00:00:00Z',
      } }));
      await seedDeviceData(page, {
        'bas.ai.settings': JSON.stringify({ state: { provider: 'foundry', liveEnabled: true, sendConsent: true, authMethod: 'apiKey' }, version: 1 }),
      });
      await page.reload();
      await openProposal(page);
      await page.getByTestId('sol-proposal-add').click();
      const editor = page.locator('section[data-testid^="sol-proposal-sol-"]');
      await editor.getByTestId('sol-proposal-name').fill('報告を統合する案');
      await editor.getByTestId('sol-proposal-description').fill('重複する報告を統合し、必要な記録だけ残したい。');
      await editor.locator('input[type="checkbox"]').first().check();
      return editor;
    }

    async function respond(page: Page, rung = 'simplify') {
      await page.route('**/relay/ai', async (route) => {
        const { prompt } = route.request().postDataJSON() as { prompt: string };
        const line = prompt.split('\n').find((line) => line.startsWith('CONTEXT: '))!;
        const context = JSON.parse(line.slice('CONTEXT: '.length)) as {
          proposal: { issueIds: string[] }; facts: { id: string; kind: string; issueIds?: string[] }[];
        };
        const result = {
          recommendation: 'draft', summary: '保存義務と報告の利用者を確認するまで継続検討を推奨します。',
          assessments: PROPOSAL_CRITERIA.map((criterion) => ({ criterion, judgment: 'unknown', reason: '登録された課題と出典を照合し、業務責任者への確認が必要です。' })),
          comparisons: context.facts.filter((e) => e.kind === 'solution' && e.issueIds?.some((id) => context.proposal.issueIds.includes(id)))
            .map((e) => ({ solutionId: e.id, reason: '既存案より入力負担を減らせる可能性があります（仮説）。' })),
          sourceIds: context.facts.filter((e) => e.kind === 'source').slice(0, 1).map((e) => e.id),
          gaps: ['法定の保存義務が未確認です。'], verification: '業務責任者と停止試験を行い、必要な判断が遅れるなら元に戻します。',
          rung, rungReason: '完全な廃止ではなく重複した報告をまとめる案です（仮説）。', feasibility: 3, feasibilityReason: '業務責任者の判断が必要です（仮説）。',
        };
        await route.fulfill({ json: { text: JSON.stringify(result), inputTokens: 100, outputTokens: 200 } });
      });
    }

    test('evaluates the original idea, keeps it as a persistent draft, and only explicit adoption adds a normal solution', async ({ page }) => {
      const editor = await prepare(page);
      const id = (await editor.getAttribute('data-testid'))!.slice('sol-proposal-'.length);
      await respond(page, 'lowcode');
      await editor.getByTestId('sol-proposal-evaluate').click();
      await expect(editor.getByTestId('sol-proposal-evaluation')).toBeVisible();
      await expect(editor.getByTestId('sol-proposal-recommendation')).toContainText('継続検討');
      await expect(editor.getByTestId('sol-proposal-description')).toHaveValue('重複する報告を統合し、必要な記録だけ残したい。');
      await editor.getByTestId('sol-proposal-keep').click();
      await expect(editor.getByRole('status')).toContainText('ドラフトとして保存');
      await page.goto('/#/deliverables?step=solution');
      await expect(page.getByTestId(`sol-solution-${id}`)).toHaveCount(0);
      const stored = page.getByTestId(`sol-proposal-${id}`);
      await expect(stored.getByTestId('sol-proposal-evaluation')).toBeVisible();
      await expect(stored.getByTestId('sol-proposal-stale')).toHaveCount(0);
      await stored.getByTestId('sol-proposal-adopt').click();
      await expect(page.getByTestId(`sol-solution-${id}`)).toContainText('報告を統合する案');
      await page.getByTestId(`sol-solution-${id}`).evaluate((el) => { (el as HTMLDetailsElement).open = true; });
      await expect(page.getByTestId(`sol-type-${id}`)).toHaveValue('digital');
      await expect(stored.getByTestId('sol-proposal-adopt')).toHaveCount(0);
      await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
      await page.reload();
      await expect(page.getByTestId(`sol-solution-${id}`)).toHaveCount(1);
      await expect(page.getByTestId(`sol-type-${id}`)).toHaveValue('digital');
      await expect(page.getByTestId(`sol-proposal-${id}`)).toContainText('採用済み');
      await page.evaluate(() => window.scrollTo(0, 0));
      expect(await scan(page)).toEqual([]);
    });

    test('keeps the previous evaluation on failure and requires re-evaluation after proposal or upstream edits', async ({ page }) => {
      const editor = await prepare(page);
      await respond(page);
      await editor.getByTestId('sol-proposal-evaluate').click();
      await expect(editor.getByTestId('sol-proposal-evaluation')).toBeVisible();
      const previous = await editor.getByTestId('sol-proposal-recommendation').textContent();
      await editor.getByTestId('sol-proposal-description').fill('入力した原文を残し、未確認の保存義務を先に確認する。');
      await expect(editor.getByTestId('sol-proposal-stale')).toBeVisible();
      await expect(editor.getByTestId('sol-proposal-adopt')).toBeDisabled();
      await page.route('**/relay/ai', (route) => route.fulfill({ status: 502, json: { error: 'synthetic evaluation failure' } }));
      await editor.getByTestId('sol-proposal-evaluate').click();
      await expect(editor.getByRole('alert')).toContainText('保持しています');
      await expect(editor.getByTestId('sol-proposal-recommendation')).toHaveText(previous!);
      await page.reload();
      await openProposal(page);
      await expect(editor.getByTestId('sol-proposal-description')).toHaveValue('入力した原文を残し、未確認の保存義務を先に確認する。');
      await expect(editor.getByTestId('sol-proposal-evaluation')).toBeVisible();
      await respond(page);
      await editor.getByTestId('sol-proposal-evaluate').click();
      await expect(editor.getByTestId('sol-proposal-stale')).toHaveCount(0);
      const deliverables = emptyDeliverables();
      deliverables.docs.asis = { problem: { text: '新たに確認された課題の範囲', author: 'human', updatedAt: new Date().toISOString() } };
      await seedDeviceData(page, { 'bas.scope.demo.proj.deliverables': JSON.stringify(deliverables) });
      await page.reload();
      await openProposal(page);
      await expect(editor.getByTestId('sol-proposal-stale')).toBeVisible();
      await expect(editor.getByTestId('sol-proposal-adopt')).toBeDisabled();
    });

    test('localizes the input in English and does not expose proposals to external audiences', async ({ page }) => {
      await open(page, '/step?step=solution', { lang: 'en' });
      await openProposal(page);
      await page.getByTestId('sol-proposal-add').click();
      await expect(page.getByTestId('sol-proposals')).toContainText('What if we tried this?');
      expect(await visibleTextExcludingOtherLang(page, 'en')).not.toMatch(JAPANESE);
      await seedDeviceData(page, {
        'bas.settings': JSON.stringify({ state: { lang: 'en', audience: 'external', theme: 'dark', motion: 'reduce', showSplash: false, muted: true }, version: 1 }),
      });
      await page.reload();
      await expect(page.getByTestId('sol-proposals')).toHaveCount(0);
    });
  });

  test('the draft review is localized in English', async ({ page }) => {
    await promptSolution(page, 'en');
    await page.getByTestId(`sol-draft-generate-${SOL}`).click();
    await expect(page.getByTestId(`sol-draft-review-${SOL}`)).toContainText('Copilot draft (not approved)');
    expect(await visibleTextExcludingOtherLang(page, 'en')).not.toMatch(JAPANESE);
  });

  test('FR-384: a person chooses AI Adoption or AI First per solution and the choice is kept', async ({ page }) => {
    await open(page, '/deliverables?step=solution');
    const solution = page.getByTestId(`sol-solution-${SOL}`);
    await solution.evaluate((el) => { (el as HTMLDetailsElement).open = true; });
    const select = page.getByTestId(`sol-approach-${SOL}`);
    await expect(select).toHaveValue('');
    await expect(page.getByTestId(`sol-approach-badge-${SOL}`)).toHaveCount(0);
    await select.selectOption('first');
    await expect(page.getByTestId(`sol-approach-badge-${SOL}`)).toHaveText('AI First');
    await expect(solution).toContainText('BPR');
    expect(await scan(page)).toEqual([]);

    await page.goto('/#/deliverables?step=solution');
    await expect(page.getByTestId(`sol-approach-badge-${SOL}`)).toHaveText('AI First');
    await page.getByTestId(`sol-solution-${SOL}`).evaluate((el) => { (el as HTMLDetailsElement).open = true; });
    await page.getByTestId(`sol-approach-${SOL}`).selectOption('');
    await expect(page.getByTestId(`sol-approach-badge-${SOL}`)).toHaveCount(0);
  });
});
