import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { expandStepGroup, open, setup } from './helpers.ts';
import { COLLECTION_SECTIONS } from '../src/data/collection.ts';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function scan(page: Page) {
  // The motion test plays entrance fades; contrast is judged on the settled screen, so wait for finite animations
  // (infinite ones such as the aurora never finish and are skipped).
  await page.waitForFunction(() => document.getAnimations().every((a) =>
    a.playState !== 'running' || !Number.isFinite(Number(a.effect?.getComputedTiming().endTime))));
  const result = await new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0]).withTags(TAGS)
    .exclude('[data-tabster-dummy]')
    .analyze();
  return result.violations.map((v) => ({ id: v.id, help: v.help, targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) }));
}

const l = (ja: string, en: string) => ({ ja, en });
const base = (id: string, kind: string, world: string, type: string, name: [string, string], sourceIds = ['src-plan']) => ({
  id, kind, world, type, name: l(...name), description: l(`${name[0]}の説明`, `About ${name[1]}`), classification: 'internal', author: 'ai', sourceIds,
});

/** A Project pack as Microsoft 365 Copilot answers it with the BAS prompt: prose + PART 1/2 and PART 2/2. */
function copilotParts(kpiSourceIds = ['src-plan']) {
  const part1 = {
    part: '1/2',
    packId: 'fabrikam-seiko',
    company: { name: l('Fabrikam 精工', 'Fabrikam Seiko'), industry: l('精密部品', 'Precision parts') },
    isSample: false,
    regions: [{ id: 'region-chubu', name: l('中部', 'Chubu') }],
    flows: [],
    extensions: {
      collection: {
        asOf: '2026-11-10', webSearch: 'blocked', webSearchReason: 'Web search disabled by policy',
        sections: COLLECTION_SECTIONS.map((key) => ({
          key, status: 'partial', sourceIds: ['src-plan'], missingFields: ['full scope'],
          reason: 'Available approved material only', nextAction: 'Ask the data owner',
        })),
      },
      dataCatalog: { items: [{ name: 'Fabrikam Orders', columns: ['orderId'], url: 'https://example.com/orders' }] },
      okr: {
        kpis: [{ id: 'okr-kpi-nps', name: '顧客推奨度', target: '前年比 +5 ポイント', sourceIds: ['src-plan'] }],
        objectives: [{ id: 'okr-delivery', objective: '納期で選ばれる', keyResults: [{ text: '納期遵守率を 95% にする', kpiId: 'kpi-otd' }], sourceIds: ['src-plan'] }],
      },
      engagements: { items: [{
        id: 'engagement-workshop', name: l('納期改善ワークショップ', 'Delivery workshop'), type: 'workshop',
        customer: 'Fabrikam', status: '実施済み', outcome: '改善案を合意', sourceIds: ['src-plan'],
      }] },
      glossary: [{ term: 'OTD', definition: 'On time delivery' }],
      graph: { relations: [{ source: 'site-gifu', target: 'kpi-otd', semantic: 'measurement' }] },
      architecture: { asIs: [{ layer: 'data', name: 'Fabrikam ERP' }] },
      coreObject: { candidates: [{ name: '岐阜工場' }], reason: 'Approved plant' },
      brand: { primary: '#1267B4' },
    },
    entities: [
      { ...base('src-plan', 'source', 'digital', 'data', ['中期経営計画 2026', 'Mid-term plan 2026'], []), publisher: l('Fabrikam 精工', 'Fabrikam Seiko'), publishedDate: '2026-04-01', url: 'https://example.com/plan', accessedDate: '2026-11-10', origin: 'web' },
      { ...base('site-gifu', 'site', 'real', 'site', ['岐阜工場', 'Gifu Plant']), role: 'plant', lat: 35.42, lon: 136.76, capacityTPerMonth: 300 },
    ],
  };
  const part2 = {
    part: '2/2',
    entities: [
      { ...base('person-lead', 'person', 'real', 'person', ['生産管理部長', 'Production manager']), role: l('生産管理部長', 'Production manager'), siteId: 'site-gifu' },
      { ...base('kpi-otd', 'kpi', 'digital', 'metric', ['納期遵守率', 'On-time delivery'], kpiSourceIds), unit: l('%', '%'), baseline: 82, current: 88, target: 95, direction: 'increase', scale: 'ratio', period: l('2026 年度', 'FY2026'), ownerId: 'person-lead' },
      { ...base('cause-manual', 'cause', 'real', 'event', ['手作業の段取り', 'Manual setup']) },
      { ...base('issue-delay', 'issue', 'real', 'event', ['出荷遅延', 'Shipping delays']), impact: 4, feasibility: 3, causeIds: ['cause-manual'], kpiIds: ['kpi-otd'] },
    ],
  };
  const fence = (v: unknown) => `\`\`\`json\n${JSON.stringify(v, null, 2)}\n\`\`\``;
  const { part: _p, ...head } = part1;
  return {
    answer1: `資料の一覧を作りました。\n\n| 資料名 | 種類 |\n|---|---|\n| 中期経営計画 2026 | PDF |\n\n${fence(part1)}\n\n続きは『続けて』と送ってください（PART 1/2）`,
    answer2: `PART 2/2 です。\n\n${fence(part2)}`,
    pack: { ...head, entities: [...part1.entities, ...part2.entities] },
  };
}

/** A stored (uncompressed) zip, as Python's zipfile writes by default. */
function storedZip(files: Record<string, string | Buffer>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [fileName, text] of Object.entries(files)) {
    const body = Buffer.isBuffer(text) ? text : Buffer.from(text, 'utf8');
    const name = Buffer.from(fileName, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc32(body), 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc32(body), 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(body.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(centrals.length / 2, 8);
  eocd.writeUInt16LE(centrals.length / 2, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

test.describe('data management: Project pack import (FR-302〜FR-304)', () => {
  for (const [file, company, stage] of [
    ['manufacturing', '青空精機', '生産計画の作成'],
    ['retail', 'みのり流通', '需要を予測する'],
    ['finance', 'あおば金融サービス', '人が審査・承認する'],
    ['transport', 'つばき運輸', '車両とルートを計画する'],
  ] as const) {
    test(`fictional ${file} pack imports and persists its industry process`, async ({ page }) => {
      await open(page, '/data');
      await page.getByTestId('pack-file-input').setInputFiles(join('public', 'demo-packs', `${file}.json`));
      await page.getByTestId('pack-check').click();
      await expect(page.getByTestId('pack-verdict')).toContainText('検査に合格');
      await page.getByTestId('pack-check-approved').check();
      await page.getByTestId('pack-check-classified').check();
      await page.getByTestId('pack-check-people').check();
      await page.getByTestId('pack-dest-project').fill('業務改善デモ');
      await page.getByTestId('pack-import-apply').click();
      await expect(page.getByTestId('pack-imported-notice')).toContainText(company);
      await page.goto('/#/process');
      await expect(page.locator('main#main')).toContainText(stage);
      await page.reload();
      await expect(page.locator('main#main')).toContainText(stage);
      await expect(page.locator('body')).toContainText('サンプルデータ');
    });
  }

  for (const approved of [false, true]) {
    test(`zip logo is ${approved ? 'retained' : 'omitted'} after permission ${approved ? 'is given' : 'is not given'}`, async ({ page }) => {
      await open(page, '/data');
      const basePack = copilotParts().pack;
      const pack = { ...basePack, extensions: { ...basePack.extensions, brand: { primary: '#1267B4', logo: { src: 'brand/logo.png', alt: l('ロゴ', 'Logo') } } } };
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aWQAAAAASUVORK5CYII=', 'base64');
      await page.getByTestId('pack-file-input').setInputFiles({
        name: 'brand.zip', mimeType: 'application/zip',
        buffer: storedZip({ 'pack.json': JSON.stringify(pack), 'brand/logo.png': png }),
      });
      await page.getByTestId('pack-check').click();
      await expect(page.getByTestId('pack-verdict')).toContainText('検査に合格');
      await page.getByTestId('pack-check-approved').check();
      await page.getByTestId('pack-check-classified').check();
      await page.getByTestId('pack-check-people').check();
      if (approved) await page.getByTestId('pack-check-logo').check();
      await page.getByTestId('pack-dest-project').fill(approved ? '許諾あり' : '許諾なし');
      await page.getByTestId('pack-import-apply').click();
      await expect(page.getByTestId('pack-imported-notice')).toBeVisible();
      await page.evaluate(() => { window.location.hash = '/brand'; });
      const logo = page.getByTestId('brand-logo');
      if (approved) {
        await expect(logo.locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/);
        await expect(logo.locator('img')).toHaveJSProperty('naturalWidth', 1);
        await page.reload();
        await expect(logo.locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/);
        await expect(logo.locator('img')).toHaveJSProperty('naturalWidth', 1);
      } else {
        await expect(logo.getByTestId('logo-placeholder')).toBeVisible();
        await expect(logo.locator('img')).toHaveCount(0);
      }
    });
  }
  test('a null entity or PARTs that disagree never blank the screen; disagreeing values become drafts', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page, '/data');
    const { pack } = copilotParts();
    await page.getByTestId('pack-paste').fill(JSON.stringify({ ...pack, entities: [null, ...pack.entities] }));
    await page.getByTestId('pack-check').click();
    await expect(page.getByTestId('pack-verdict')).toContainText('検査に合格しました');
    await expect(page.getByTestId('pack-notes')).toContainText('null');
    const { name, industry } = pack.company;
    const part1 = { ...pack, part: '1/2' };
    const part2 = { part: '2/2', company: { ...{ industry, name }, name: { ja: '別の会社', en: 'Another company' } }, entities: [] };
    await page.getByTestId('pack-paste').fill(`\`\`\`json\n${JSON.stringify(part1)}\n\`\`\`\n\`\`\`json\n${JSON.stringify(part2)}\n\`\`\``);
    await page.getByTestId('pack-check').click();
    // D-60: PARTs that disagree are not refused; the first value is a draft and the other is kept beside it.
    await expect(page.getByTestId('pack-notes')).toContainText('最初に読んだ値をドラフトとして使います');
    await expect(page.getByTestId('pack-drafts').locator('[data-testid="pack-draft-row"][data-kind="conflict"]')).toContainText('別の会社');
    await expect(page.getByTestId('pack-verdict')).toContainText('検査に合格しました');
    await expect(page.locator('main')).toBeVisible();
    expect(errors).toEqual([]);
  });
  test('D-60: values that cannot be used as written are imported as recorded drafts; problems read in Japanese', async ({ page }) => {
    await open(page, '/data');
    const { pack } = copilotParts();
    const withDrafts = { ...pack, extensions: { ...pack.extensions, workflow: { stages: [{ id: 's1', name: '受注', asIs: { people: 2.5 }, toBe: { change: 'automate' } }] } } };
    await page.getByTestId('pack-paste').fill(JSON.stringify(withDrafts));
    await page.getByTestId('pack-check').click();
    await expect(page.getByTestId('pack-verdict')).toContainText('検査に合格しました');
    const drafts = page.getByTestId('pack-drafts');
    await expect(drafts).toContainText('推論したドラフト（2 件・要確認）');
    await expect(drafts.locator('[data-testid="pack-draft-row"][data-kind="option"]')).toContainText('improve');
    await expect(drafts.locator('[data-testid="pack-draft-row"][data-kind="integer"]')).toContainText('四捨五入');
    await expect(page.getByTestId('pack-problems')).toContainText('ドラフトとして推論しました');
    // A real error: the cause comes from the schema, in Japanese, and the action too.
    const broken = { ...pack, entities: pack.entities.map((e: Record<string, unknown>) => (e.kind === 'kpi' ? { ...e, baseline: 'many' } : e)) };
    await page.getByTestId('pack-paste').fill(JSON.stringify(broken));
    await page.getByTestId('pack-check').click();
    await expect(page.getByTestId('pack-verdict')).toContainText('取り込めません');
    const row = page.getByTestId('pack-problems').locator('tbody tr', { hasText: 'baseline' }).first();
    await expect(row).toContainText('無効な入力');
    await expect(row).toContainText('示した項目を直してください');
    expect(await scan(page)).toEqual([]);
  });

  test('importing a corrected pack again applies the corrections to the shared company data by default', async ({ page }) => {
    await open(page, '/data');
    const { pack } = copilotParts();
    const importPack = async (p: unknown, project?: string) => {
      await page.getByTestId('pack-paste').fill(JSON.stringify(p));
      await page.getByTestId('pack-check').click();
      await page.getByTestId('pack-check-approved').check();
      await page.getByTestId('pack-check-classified').check();
      await page.getByTestId('pack-check-people').check();
      if (project) await page.getByTestId('pack-dest-project').fill(project);
    };
    await importPack(pack, '再取り込み');
    await page.getByTestId('pack-import-apply').click();
    await expect(page.getByTestId('pack-imported-notice')).toContainText('Fabrikam 精工-再取り込み', { timeout: 4000 });
    const corrected = { ...pack, entities: pack.entities.map((e: Record<string, unknown>) => (e.id === 'site-gifu' ? { ...e, name: { ja: '岐阜第一工場', en: 'Gifu Plant 1' } } : e)) };
    await importPack(corrected);
    await expect(page.getByTestId('pack-shared-policy').getByRole('radio', { name: /このパックの内容で上書きする（推奨）/ })).toBeChecked();
    await expect(page.getByTestId('pack-shared')).toContainText('既定でこのパックの内容を使います');
    // The import restarts the app on the stored pack; wait for that reload before navigating.
    const reloaded = page.waitForEvent('load');
    await page.getByTestId('pack-import-apply').click();
    await reloaded;
    await expect(page.getByTestId('pack-imported-notice')).toBeVisible({ timeout: 4000 });
    await page.evaluate(() => { window.location.hash = '/directory'; });
    await expect(page.locator('main#main')).toContainText('岐阜第一工場');
  });
  test('a missing approved logo can be supplied separately', async ({ page }) => {
    await open(page, '/data');
    const basePack = copilotParts().pack;
    const pack = { ...basePack, extensions: { ...basePack.extensions, brand: { primary: '#1267B4', logo: { src: 'brand/logo.png', alt: l('ロゴ', 'Logo') } } } };
    await page.getByTestId('pack-paste').fill(JSON.stringify(pack));
    await page.getByTestId('pack-check').click();
    await page.getByTestId('pack-check-approved').check();
    await page.getByTestId('pack-check-classified').check();
    await page.getByTestId('pack-check-people').check();
    await page.getByTestId('pack-check-logo').check();
    await page.getByTestId('pack-dest-project').fill('別ファイル');
    await page.getByTestId('pack-import-apply').click();
    await expect(page.getByRole('alert')).toContainText('ロゴを取り込めません');
    await page.getByTestId('pack-logo-file').setInputFiles({
      name: 'logo.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aWQAAAAASUVORK5CYII=', 'base64'),
    });
    await page.getByTestId('pack-import-apply').click();
    await expect(page.getByTestId('pack-imported-notice')).toBeVisible();
    await page.evaluate(() => { window.location.hash = '/brand'; });
    await expect(page.getByTestId('brand-logo').locator('img')).toHaveJSProperty('naturalWidth', 1);
  });
  test('Copilot answer → check → fix prompt → import into a new project → screens use it → delete', async ({ page }) => {
    await setup(page, { motion: 'full', skipOpening: false, skipLaunch: true });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/#/data');
    await page.getByRole('button', { name: /スキップ|Skip/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('データ管理');
    await expect(page.getByTestId('pack-origin')).toContainText('アプリに同梱のサンプル');

    // Two Microsoft 365 Copilot prompts: public web research without work data, then the pack as a zip with web search off (FR-307・FR-308).
    await page.getByText('公開Web調査プロンプトを表示', { exact: true }).click();
    await expect(page.getByTestId('pack-research-text')).toHaveValue(/公開Web/);
    await expect(page.getByTestId('pack-research-text')).toHaveValue(/Bing/);
    await page.getByTestId('pack-prompt').getByText('Projectパック作成プロンプトを表示').click();
    await expect(page.getByTestId('pack-prompt-text')).toHaveValue(/Projectパック/);
    await expect(page.getByTestId('pack-prompt-text')).toHaveValue(/sourceIds/);
    await expect(page.getByTestId('pack-prompt-text')).toHaveValue(/pack\.json/);
    await expect(page.getByTestId('pack-prompt-text')).toHaveValue(/Web を検索しない/);
    await expect(page.getByTestId('pack-research-copy')).toBeVisible();
    // FR-401: 1 research, 2 pack assembly, 3 business analysis supplement.
    await expect(page.getByTestId('pack-prompt').getByRole('button', { name: /コピー/ })).toHaveCount(3);

    // 1) A number without a source: the check fails and offers a fix prompt for Copilot.
    const bad = copilotParts([]);
    await page.getByTestId('pack-paste').fill(`${bad.answer1}\n\n${bad.answer2}`);
    await page.getByTestId('pack-check').click();
    await expect(page.getByTestId('pack-verdict')).toContainText('取り込めません');
    await expect(page.getByTestId('pack-problems')).toContainText('数値の出典がない');
    await expect(page.getByTestId('pack-fix-text')).toHaveValue(/\[MISSING_SOURCE\] entities\[3\]\.sourceIds \(kpi-otd\)/);
    await expect(page.getByTestId('pack-import-apply')).toHaveCount(0);
    expect(await scan(page)).toEqual([]);

    // 2) The corrected answer: PART 1 pasted, PART 2 uploaded as a saved file, plus a file that cannot be read.
    const good = copilotParts();
    await page.getByTestId('pack-paste').fill(good.answer1);
    await page.getByTestId('pack-file-input').setInputFiles([
      { name: 'copilot-part2.txt', mimeType: 'text/plain', buffer: Buffer.from(good.answer2) },
      { name: 'source.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('PK') },
    ]);
    await page.getByTestId('pack-check').click();
    await expect(page.getByTestId('pack-verdict')).toContainText('検査に合格しました');
    await expect(page.getByTestId('pack-files')).toContainText('source.xlsx');
    await expect(page.getByTestId('pack-files')).toContainText('この形式は読めません');
    await expect(page.getByTestId('pack-summary')).toContainText('Fabrikam 精工');
    // FR-364: the order of the incoming issues is analysed before import (one issue → certain).
    await expect(page.getByTestId('pack-robust')).toHaveAttribute('data-verdict', 'robust');
    await expect(page.getByTestId('pack-robust')).toContainText('100%');
    // The preview and current-pack panels each expose coverage independently.
    const previewCoverage = page.getByTestId('pack-coverage').last();
    await previewCoverage.locator('summary').click();
    await expect(previewCoverage).toContainText('利用不可');
    await expect(previewCoverage.getByTestId('pack-coverage-dataCatalog')).toContainText('一部取得');

    // FR-304: a human confirms before the all-or-nothing import.
    const apply = page.getByTestId('pack-import-apply');
    await expect(apply).toBeDisabled();
    await page.getByTestId('pack-check-approved').check();
    await page.getByTestId('pack-check-classified').check();
    await page.getByTestId('pack-check-people').check();
    await expect(page.getByTestId('pack-dest-company')).toHaveValue('Fabrikam 精工');
    await page.getByTestId('pack-dest-project').fill('需要予測');
    expect(await scan(page)).toEqual([]);
    await apply.click();

    // The app restarts on the imported pack, in the new project.
    await expect(page.getByTestId('pack-imported-notice')).toContainText('Fabrikam 精工-需要予測', { timeout: 4000 });
    await expect(page.getByTestId('opening')).toHaveCount(0);
    await expect(page.getByTestId('pack-origin')).toContainText('この画面で取り込んだパック');
    await expect(page.getByTestId('pack-origin')).toContainText('copilot-part2.txt');
    await expect(page.getByTestId('proj-target-menu')).toContainText('Fabrikam 精工-需要予測');
    await expect(page.getByTestId('sample-pack-badge')).toHaveCount(0);
    // The app's own count of what the analysis needs, and a re-fetch the user starts when they choose.
    await expect(page.getByTestId('pack-ready-dataCatalog')).toHaveAttribute('data-met', 'false');
    await expect(page.getByTestId('pack-ready-dataCatalog')).toContainText('不足');
    await expect(page.getByTestId('pack-ready-kpi')).toHaveAttribute('data-met', 'true');
    await expect(page.getByTestId('pack-ready-engagements')).toHaveAttribute('data-met', 'true');
    await expect(page.getByTestId('pack-ready-summary')).toContainText('項目が基準を満たしています');
    expect(await scan(page)).toEqual([]);
    await page.getByTestId('pack-refetch').click();
    const regen = page.getByTestId('gen-dialog');
    await expect(regen.getByTestId('gen-company')).toHaveValue('Fabrikam 精工');
    await expect(regen.getByTestId('gen-project')).toHaveValue('需要予測');
    await expect(regen.getByTestId('gen-prefilled')).toHaveCount(0); // imported, not generated: nothing to prefill
    await expect(regen.getByTestId('gen-start')).toBeDisabled();
    await regen.getByRole('button', { name: 'キャンセル' }).click();
    await expect(regen).toHaveCount(0);
    // An unmet item opens the entry form whose AI draft proposes the missing data; nothing is saved before review.
    await expect(page.getByTestId('pack-ready-draft-dataCatalog')).toHaveCount(0);
    const draftLink = page.locator('[data-testid^="pack-ready-draft-"]').first();
    await expect(draftLink).toContainText('AIでドラフト');
    await draftLink.click();
    await expect(page.getByTestId('entry-dialog')).toBeVisible();
    await page.getByTestId('entry-dialog').getByRole('button', { name: 'キャンセル', exact: true }).click();
    await expect(page.getByTestId('entry-dialog')).toHaveCount(0);

    await page.evaluate(() => { window.location.hash = '/directory'; });
    await expect(page.locator('main#main')).toContainText('岐阜工場');
    await page.evaluate(() => { window.location.hash = '/optimize'; });
    await expect(page.getByTestId('optimize-unavailable')).toBeVisible();
    await page.evaluate(() => { window.location.hash = '/catalog'; });
    await expect(page.getByTestId('uc-import')).toContainText('Fabrikam Orders');
    // Catalog items no use-case entity covers are still listed with the data entities.
    await expect(page.getByTestId('uc-catalog-items')).toContainText('Fabrikam Orders');
    await page.reload();
    await page.getByRole('button', { name: /スキップ|Skip/ }).click();
    await expect(page.getByTestId('uc-import')).toContainText('Fabrikam Orders');
    await page.evaluate(() => { window.location.hash = '/analysis'; });
    await expect(page.getByTestId('proj-engagements')).toContainText('納期改善ワークショップ');
    await expect(page.getByTestId('proj-engagements')).toContainText('実施済み');
    await expect(page.getByTestId('proj-engagements')).toContainText('中期経営計画 2026');
    expect(await scan(page)).toEqual([]);
    await page.reload();
    await page.getByRole('button', { name: /スキップ|Skip/ }).click();
    await expect(page.getByTestId('proj-engagements')).toContainText('改善案を合意');
    await page.getByTestId('audience-toggle').click();
    await expect(page.getByTestId('proj-engagements')).toHaveCount(0);
    await page.getByTestId('audience-toggle').click();
    await expect(page.getByTestId('proj-engagements')).toBeVisible();
    // The project starts from its own pack's KPIs and internal OKRs.
    await page.evaluate(() => { window.location.hash = '/analysis?tab=kpi'; });
    await expect(page.getByTestId('proj-kpi-panel')).toContainText('納期遵守率');
    await expect(page.getByTestId('proj-okr-panel')).toContainText('納期で選ばれる');
    await expect(page.getByTestId('proj-pack-okr')).toContainText('顧客推奨度');
    await expect(page.getByTestId('proj-pack-okr')).toContainText('未計測');
    expect(await scan(page)).toEqual([]);

    // Switching to the demo goes back to the sample; the project keeps its pack.
    await page.getByTestId('proj-target-menu').click();
    await page.getByRole('menuitemradio', { name: /^デモ/ }).click();
    await expect(page.getByTestId('sample-pack-badge')).toBeVisible();
    await page.evaluate(() => { window.location.hash = '/analysis'; });
    await expect(page.getByTestId('proj-engagements')).toHaveCount(0);
    await page.getByTestId('proj-target-menu').click();
    await page.getByRole('menuitemradio', { name: '需要予測' }).click();
    await expect(page.getByTestId('sample-pack-badge')).toHaveCount(0);
    await page.evaluate(() => { window.location.hash = '/analysis'; });
    await expect(page.getByTestId('proj-engagements')).toBeVisible();

    // The launch screen marks the project; deleting the pack returns the project to the bundled pack.
    await page.evaluate(() => { window.location.hash = '/data'; });
    await page.getByTestId('pack-delete').click();
    await page.getByTestId('pack-delete-confirm').getByRole('button', { name: '削除' }).click();
    await expect(page.getByTestId('pack-origin')).toContainText('アプリに同梱のサンプル');
    await expect(page.getByTestId('pack-target')).toContainText('Fabrikam 精工-需要予測');
  });

  test('English UI; the zip from Copilot imports directly; the launch screen shows which projects have an imported pack', async ({ page }) => {
    await open(page, '/data', { lang: 'en' });
    await page.getByTestId('pack-current').getByTestId('pack-coverage').locator('summary').click();
    await expect(page.getByTestId('pack-current')).toContainText('No collection report');
    const good = copilotParts();
    await page.getByTestId('pack-file-input').setInputFiles({
      name: 'fabrikam-seiko.zip', mimeType: 'application/zip',
      buffer: storedZip({ 'pack.json': JSON.stringify(good.pack, null, 2), 'README.md': '# Sources\n- Mid-term plan 2026\n' }),
    });
    await page.getByTestId('pack-check').click();
    await expect(page.getByTestId('pack-verdict')).toContainText('The check passed');
    await expect(page.getByTestId('pack-files')).toContainText('fabrikam-seiko.zip/pack.json');
    await page.getByTestId('pack-check-approved').check();
    await page.getByTestId('pack-check-classified').check();
    await page.getByTestId('pack-check-people').check();
    await page.getByTestId('pack-dest-project').fill('Forecast');
    await page.getByTestId('pack-import-apply').click();
    await expect(page.getByTestId('pack-imported-notice')).toContainText('Fabrikam Seiko-Forecast');

    await page.getByTestId('proj-target-menu').click();
    await page.getByTestId('proj-target-launch').click();
    await expect(page.getByTestId('launch-screen')).toBeVisible();
    await expect(page.getByTestId('launch-company-Fabrikam Seiko')).toContainText('Project pack imported');
    expect(await scan(page)).toEqual([]);
  });

  test('FR-321/FR-322: a Copilot business analysis report (Markdown) imports on its own, drafts what it leaves open, and drives decision support on every step', async ({ page }) => {
    const report = readFileSync(new URL('../tests/fixtures/decision-report.md', import.meta.url), 'utf8');
    await open(page, '/data');
    await page.getByTestId('pack-file-input').setInputFiles({ name: 'sales-report.md', mimeType: 'text/markdown', buffer: Buffer.from(report) });
    await page.getByTestId('pack-check').click();
    await expect(page.getByTestId('pack-verdict')).toContainText('検査に合格しました');
    const read = page.getByTestId('pack-report');
    await expect(read).toContainText('sales-report.md');
    await expect(read.getByTestId('pack-report-issues')).toHaveText('2');
    await expect(read.getByTestId('pack-report-options')).toHaveText('2');
    await expect(read.getByTestId('pack-report-questions')).toHaveText('2');
    await expect(read.getByTestId('pack-report-steps')).toContainText('現状');
    // FR-322: what the import drafts by logic is announced before importing.
    await expect(read.getByTestId('pack-report-drafts')).toHaveAttribute('data-decisions', '9');
    await expect(read.getByTestId('pack-report-drafts')).toContainText('判断 9 件');
    expect(await scan(page)).toEqual([]);
    await page.getByTestId('pack-check-approved').check();
    await page.getByTestId('pack-check-classified').check();
    await expect(page.getByTestId('pack-check-people')).toHaveCount(0);
    await expect(page.getByTestId('pack-dest-company')).toHaveValue('架空商事株式会社');
    await page.getByTestId('pack-dest-project').fill('営業改革');
    await page.getByTestId('pack-import-apply').click();
    await expect(page.getByTestId('pack-imported-notice')).toContainText('架空商事株式会社-営業改革', { timeout: 4000 });

    // As-is: issues ranked from the report; the user's rating re-ranks at once and survives a reload.
    await page.evaluate(() => { window.location.hash = '/step?step=asis&view=details'; });
    await expandStepGroup(page, 'asis', 'advice');
    const dec = page.getByTestId('step-dash-dec');
    await expect(dec.getByTestId('step-dash-dec-stack')).toBeVisible();
    await expect(page.getByTestId('step-dash-dec-issue-issue-1')).toHaveAttribute('data-rank', '1');
    await expect(page.getByTestId('step-dash-dec-rate-issue-1-impact')).toHaveAttribute('data-origin', 'report');
    for (const k of ['impact', 'urgency', 'confidence']) await page.getByTestId(`step-dash-dec-rate-issue-2-${k}`).selectOption('5');
    await expect(page.getByTestId('step-dash-dec-issue-issue-2')).toHaveAttribute('data-rank', '1');
    await expect(page.getByTestId('step-dash-dec-q-table')).toBeVisible();
    // FR-322: the missing falsifier is drafted with a recommendation and its reasons; choosing confirms it.
    const falsifier = page.getByTestId('step-dash-dec-draft-falsifier:issue-2');
    await expect(falsifier).toHaveAttribute('data-origin', 'inferred');
    await expect(page.getByTestId('step-dash-dec-drafts-read')).toHaveAttribute('data-open', '1');
    await falsifier.getByText('起きているかで否定する を推す理由').click();
    await expect(falsifier).toContainText('見直す条件:');
    // Opening the reasons scrolls the page under the sticky step header; scan from the top as the step opens.
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await scan(page)).toEqual([]);
    await page.getByTestId('step-dash-dec-choice-falsifier:issue-2').selectOption('impact');
    await expect(falsifier).toHaveAttribute('data-origin', 'user');
    await expect(page.getByTestId('step-dash-dec-drafts-read')).toHaveAttribute('data-open', '0');
    expect(await scan(page)).toEqual([]);
    await page.reload();
    await expandStepGroup(page, 'asis', 'advice');
    await expect(page.getByTestId('step-dash-dec-issue-issue-2')).toHaveAttribute('data-rank', '1');

    await page.evaluate(() => { window.location.hash = '/step?step=tobe&view=details'; });
    await expandStepGroup(page, 'tobe', 'advice');
    await expect(page.getByTestId('step-dash-dec-gaps')).toContainText('見積プロセス');
    expect(await scan(page)).toEqual([]);

    // KPI: the report's 20% gate is simulated; an impossible input is refused instead of computed.
    await page.evaluate(() => { window.location.hash = '/step?step=kpi&view=details'; });
    await expandStepGroup(page, 'kpi', 'advice');
    await expect(page.getByTestId('step-dash-dec-kpis')).toContainText('見積リードタイム');
    await page.getByTestId('simulation-link').click();
    await expect(page.getByTestId('step-dash-dec-gate-result')).toBeVisible();
    await expect(page.getByTestId('step-dash-dec-gate-placeholder')).toBeVisible();
    expect(await scan(page)).toEqual([]);
    await page.getByTestId('step-dash-dec-gate-n').fill('1');
    await expect(page.getByTestId('step-dash-dec-gate-invalid')).toBeVisible();

    await page.evaluate(() => { window.location.hash = '/step?step=solution&view=details'; });
    await expandStepGroup(page, 'solution', 'advice');
    await expect(page.getByTestId('step-dash-dec-opt-option-a')).toBeVisible();
    await expect(page.getByTestId('step-dash-dec-options')).toContainText('課題 1');
    expect(await scan(page)).toEqual([]);

    await page.evaluate(() => { window.location.hash = '/step?step=deliverable&view=details'; });
    await expandStepGroup(page, 'deliverable', 'advice');
    await expect(page.getByTestId('step-dash-dec-roadmap')).toBeVisible();
    await expect(page.getByTestId('step-dash-dec-risks')).toContainText('説明会を開く');
    await expect(page.getByTestId('step-dash-dec-check-falsifiers')).toHaveAttribute('data-ok', 'false');
    // The report alone yields a requirements definition draft; what it leaves out stays to be filled.
    await expect(page.getByTestId('step-dash-dec-req-read')).toContainText('要求 1 件');
    await page.getByTestId('step-dash-dec-req').getByText('草案を表示').click();
    await expect(page.getByTestId('step-dash-dec-req-requirements')).toContainText('REQ-01: 見積プロセス');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('step-dash-dec-req-download').click()]);
    expect(download.suggestedFilename()).toMatch(/要求定義書（草案）\.md$/);
    // Links the report leaves open are drafted and marked until confirmed; confirming all clears the marks.
    await expect(page.getByTestId('step-dash-dec-req-trace')).toContainText('I1（推定）');
    await expect(page.getByTestId('step-dash-dec-req-read')).toContainText('未確認の【推定】');
    await page.getByTestId('step-dash-dec-drafts-accept').click();
    await expect(page.getByTestId('step-dash-dec-drafts-read')).toHaveAttribute('data-open', '0');
    await expect(page.getByTestId('step-dash-dec-req-trace')).not.toContainText('I1（推定）');
    await expect(page.getByTestId('step-dash-dec-req-decisions')).toContainText('推奨を確認済み');
    expect(await scan(page)).toEqual([]);

    // The report is internal: an external audience does not see it.
    await page.getByTestId('audience-toggle').click();
    await expect(page.getByTestId('step-dash-dec')).toHaveCount(0);
    await page.getByTestId('audience-toggle').click();
    await expect(page.getByTestId('step-dash-dec')).toBeVisible();
  });
});
