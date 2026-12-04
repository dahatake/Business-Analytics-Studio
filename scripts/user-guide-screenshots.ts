/**
 * Regenerates the annotated screenshots of the user guide (users-guide/screenshots).
 * Each image carries numbered orange markers; the matching "番号" tables in users-guide/*.md explain them.
 *
 *   npm run guide:screenshots:users                       # build, serve on 127.0.0.1:4395, capture all
 *   node scripts/user-guide-screenshots.ts --url http://127.0.0.1:4173/ --only 05-discussion
 *
 * Without --url the script builds into dist-guide-shots and serves it with throwaway relay/device folders,
 * so the shots always show the sample pack on a clean PC (dark theme, Japanese, 1440 px wide).
 */
import { chromium, type Locator, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const USER_GUIDE_SHOTS = [
  '01-setup-launch-screen.png',
  '02-screen-layout.png',
  '02-main-screen.png',
  '02-deliverables.png',
  '04-analysis.png',
  '04-kpi.png',
  '05-discussion.png',
  '06-catalog.png',
  '06-catalog-import.png',
  '07-simulation.png',
  '09-export.png',
  '03-company-project.png',
] as const;

const WIDTH = 1440;
const PORT = 4395;

/** Where the number goes: on the top-left corner (default), left of the target, or on its top-right corner. */
type At = 'tl' | 'left' | 'tr';
interface Mark { n: number; target: Locator; at?: At }
interface Box { x: number; y: number; width: number; height: number }

/** Outlines each target and puts its number next to it; the layer never takes pointer events. */
async function annotate(page: Page, marks: Mark[]) {
  const boxes: (Box & { n: number; at: At })[] = [];
  for (const m of marks) {
    const box = await m.target.first().boundingBox({ timeout: 10_000 }).catch(() => null);
    if (!box) throw new Error(`mark ${m.n} is not visible`);
    boxes.push({ n: m.n, at: m.at ?? 'tl', ...box });
  }
  await page.evaluate((list) => {
    document.getElementById('guide-marks')?.remove();
    const layer = document.createElement('div');
    layer.id = 'guide-marks';
    layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none';
    for (const b of list) {
      const x = b.x + window.scrollX;
      const y = b.y + window.scrollY;
      const frame = document.createElement('div');
      frame.style.cssText = `position:absolute;left:${x - 3}px;top:${y - 3}px;width:${b.width + 6}px;height:${b.height + 6}px;border:3px solid #ff7a1a;border-radius:6px;box-sizing:border-box`;
      const [bx, by] = b.at === 'left' ? [x - 36, y + b.height / 2 - 14] : b.at === 'tr' ? [x + b.width - 14, y - 14] : [x - 14, y - 14];
      const badge = document.createElement('div');
      badge.textContent = String(b.n);
      badge.style.cssText = `position:absolute;left:${Math.max(2, bx)}px;top:${Math.max(2, by)}px;min-width:28px;height:28px;padding:0 4px;box-sizing:border-box;border-radius:14px;background:#ff7a1a;color:#111;border:2px solid #fff;font:700 15px/24px system-ui,sans-serif;text-align:center;box-shadow:0 1px 4px rgba(0,0,0,.6)`;
      layer.append(frame, badge);
    }
    document.body.append(layer);
  }, boxes);
}

/** Makes the viewport tall enough that `until` is fully on screen, so a single clip covers the whole region. */
async function tall(page: Page, until: Locator, extra = 80) {
  await page.evaluate(() => window.scrollTo(0, 0));
  for (let i = 0; i < 3; i++) {
    const box = await until.first().boundingBox();
    if (!box) return;
    const need = Math.ceil(box.y + box.height + extra);
    if (need <= page.viewportSize()!.height) break;
    await page.setViewportSize({ width: WIDTH, height: Math.min(need, 8000) });
    await page.waitForTimeout(500);
    await page.evaluate(() => window.scrollTo(0, 0));
  }
}

/** Clip from the top of `from` to the bottom of `to` (page coordinates; the page is not scrolled). */
async function span(from: Locator, to: Locator, pad = 16): Promise<Box> {
  const a = (await from.first().boundingBox())!;
  const b = (await to.first().boundingBox())!;
  const x = Math.max(0, Math.min(a.x, b.x) - pad);
  const right = Math.min(WIDTH, Math.max(a.x + a.width, b.x + b.width) + pad);
  const y = Math.max(0, a.y - pad);
  return { x, y, width: right - x, height: b.y + b.height + pad - y };
}

async function shoot(page: Page, out: string, name: string, clip?: Box) {
  await page.screenshot({ path: join(out, name), clip, animations: 'disabled' });
  await page.evaluate(() => document.getElementById('guide-marks')?.remove());
  console.log(`  ${name}`);
}

async function go(page: Page, base: string, route: string, ready?: Locator) {
  await page.setViewportSize({ width: WIDTH, height: 900 });
  await page.goto(`${base}#${route}`);
  await page.locator('main#main').waitFor();
  if (ready) await ready.first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1200);
}

const main_ = (page: Page) => page.locator('main#main');
const btn = (scope: Page | Locator, name: string | RegExp) => scope.getByRole('button', { name, exact: typeof name === 'string' }).first();
/** The floating save status would sit in the middle of tall clips. */
const hideFloating = (page: Page) => page.addStyleTag({ content: '.device-save-status{visibility:hidden!important}' });

type Shot = (page: Page, base: string, out: string) => Promise<void>;

const SHOTS: Record<(typeof USER_GUIDE_SHOTS)[number], Shot> = {
  async '01-setup-launch-screen.png'(page, base, out) {
    await page.setViewportSize({ width: WIDTH, height: 900 });
    await page.goto(base);
    await page.getByTestId('launch-screen').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(800);
    await annotate(page, [
      { n: 1, target: page.getByTestId('launch-settings') },
      { n: 2, target: page.getByTestId('lang-toggle') },
      { n: 3, target: page.getByTestId('launch-sample') },
      { n: 4, target: page.getByTestId('launch-open-demo') },
      { n: 5, target: page.locator('#launch-registered') },
      { n: 6, target: page.getByTestId('launch-company-name') },
      { n: 7, target: page.getByTestId('launch-project-name') },
      { n: 8, target: page.getByTestId('launch-import-after') },
      { n: 9, target: page.getByTestId('launch-create') },
      { n: 10, target: page.getByTestId('launch-generate') },
      { n: 11, target: btn(page, 'Projectパックの作り方を見る') },
    ]);
    await shoot(page, out, '01-setup-launch-screen.png');
    await page.getByTestId('launch-open-demo').click();
    await main_(page).waitFor();
  },

  async '02-screen-layout.png'(page, base, out) {
    await go(page, base, '/home', page.getByTestId('strategy-panel'));
    await annotate(page, [
      { n: 1, target: page.locator('.brand-button') },
      { n: 2, target: page.getByTestId('sample-pack-badge') },
      { n: 3, target: page.getByTestId('proj-target-menu') },
      { n: 4, target: page.getByTestId('proj-export-all') },
      { n: 5, target: page.getByTestId('lang-toggle') },
      { n: 6, target: page.getByTestId('proj-stepper') },
      { n: 7, target: page.locator('.commandbar-actions') },
      { n: 8, target: page.locator('.commandbar-view') },
      { n: 9, target: page.getByTestId('news-feed') },
      { n: 10, target: page.getByTestId('business-outcomes') },
      { n: 11, target: page.getByTestId('outcomes-expand'), at: 'tr' },
      { n: 12, target: page.getByTestId('dlv-band') },
      { n: 13, target: page.locator('nav.rail') },
      { n: 14, target: page.getByTestId('nav-collapse-toggle'), at: 'tr' },
      { n: 15, target: main_(page).locator('.page-header') },
      { n: 16, target: page.getByTestId('device-save-status'), at: 'left' },
    ]);
    await shoot(page, out, '02-screen-layout.png');
  },

  async '02-main-screen.png'(page, base, out) {
    await go(page, base, '/home', page.getByTestId('strategy-canvas'));
    await hideFloating(page);
    const details = page.getByTestId('strategy-panel').locator('summary', { hasText: '関連データ・根拠を確認' });
    await tall(page, details, 40);
    await annotate(page, [
      { n: 1, target: main_(page).locator('.page-header') },
      { n: 2, target: page.getByTestId('proj-help-toggle') },
      { n: 3, target: page.getByTestId('strategy-next') },
      { n: 4, target: page.getByTestId('strategy-axis') },
      { n: 5, target: page.getByTestId('strategy-sort') },
      { n: 6, target: page.getByTestId('strategy-optimize') },
      { n: 7, target: page.locator('.strategy-levels') },
      { n: 8, target: page.getByTestId('strategy-zoom-in') },
      { n: 9, target: page.getByTestId('strategy-replay') },
      { n: 10, target: page.getByTestId('strategy-canvas') },
      { n: 11, target: page.getByTestId('strategy-gaps') },
      { n: 12, target: details },
    ]);
    await shoot(page, out, '02-main-screen.png', await span(main_(page).locator('.page-header'), details));
  },

  async '02-deliverables.png'(page, base, out) {
    await go(page, base, '/deliverables', page.getByTestId('dlv-name'));
    await hideFloating(page);
    const end = page.getByTestId('dlv-exit');
    await tall(page, end, 40);
    await annotate(page, [
      { n: 1, target: page.getByTestId('dlv-screen-draft') },
      { n: 2, target: page.getByTestId('dlv-export') },
      { n: 3, target: main_(page).locator('.dlv-tabs') },
      { n: 4, target: main_(page).locator('.dlv-head') },
      { n: 5, target: page.getByTestId('step-priority') },
      { n: 6, target: page.getByTestId('simulation-link') },
      { n: 7, target: page.getByTestId('step-advice') },
      { n: 8, target: end.locator('h2,h3').first() },
      { n: 9, target: page.getByTestId('dlv-inputs') },
    ]);
    const hb = (await main_(page).locator('.page-header').boundingBox())!;
    const ib = (await page.getByTestId('dlv-inputs').boundingBox())!;
    await shoot(page, out, '02-deliverables.png', { x: hb.x - 16, y: hb.y - 16, width: WIDTH - hb.x + 4, height: ib.y + ib.height + 260 - hb.y });
  },

  async '04-analysis.png'(page, base, out) {
    await go(page, base, '/analysis', page.getByTestId('proj-tg-overview'));
    await hideFloating(page);
    const params = page.getByTestId('proj-params');
    await tall(page, params, 40);
    await annotate(page, [
      { n: 1, target: main_(page).getByRole('tablist') },
      { n: 2, target: page.getByTestId('proj-layout') },
      { n: 3, target: main_(page).locator('.proj-methods') },
      { n: 4, target: page.getByTestId('proj-tg-overview') },
      { n: 5, target: main_(page).locator('.proj-tile').first() },
      { n: 6, target: params.locator('.proj-params-target') },
    ]);
    const header = main_(page).locator('.page-header');
    const hb = (await header.boundingBox())!;
    await shoot(page, out, '04-analysis.png', { x: hb.x - 16, y: hb.y - 16, width: WIDTH - hb.x + 4, height: 1180 });
  },

  async '04-kpi.png'(page, base, out) {
    await go(page, base, '/analysis?tab=kpi', main_(page).getByRole('heading', { name: 'KPI', exact: true }));
    await hideFloating(page);
    const add = main_(page).getByText('KPI を追加', { exact: true });
    await tall(page, add, 120);
    await annotate(page, [
      { n: 1, target: main_(page).getByRole('heading', { name: 'KPI/OKR の定義の状況' }) },
      { n: 2, target: main_(page).getByLabel('状況を確定する') },
      { n: 3, target: btn(main_(page), '定義案を作る') },
      { n: 4, target: main_(page).locator('table').first() },
      { n: 5, target: add },
    ]);
    const hb = (await main_(page).locator('.page-header').boundingBox())!;
    const ab = (await add.boundingBox())!;
    await shoot(page, out, '04-kpi.png', { x: hb.x - 16, y: hb.y - 16, width: WIDTH - hb.x + 4, height: ab.y + 100 - hb.y });
  },

  async '05-discussion.png'(page, base, out) {
    await go(page, base, '/discussion', page.getByTestId('proj-canvas-title'));
    await hideFloating(page);
    const end = page.getByTestId('proj-section-action');
    await tall(page, end, 40);
    await annotate(page, [
      { n: 1, target: page.getByTestId('proj-edit-mode') },
      { n: 2, target: page.getByTestId('proj-lens-it').locator('..') },
      { n: 3, target: page.getByTestId('proj-undo') },
      { n: 4, target: page.getByTestId('proj-import-button') },
      { n: 5, target: page.getByTestId('proj-export') },
      { n: 6, target: page.getByTestId('proj-tree') },
      { n: 7, target: btn(main_(page), /次の論点/) },
      { n: 8, target: page.getByTestId('proj-canvas-title') },
      { n: 9, target: btn(page.getByTestId('proj-canvas'), '社外秘にする') },
      { n: 10, target: page.getByTestId('proj-section-decision') },
      { n: 11, target: page.getByTestId('proj-ask-ai') },
      { n: 12, target: page.getByTestId('proj-section-action') },
    ]);
    await shoot(page, out, '05-discussion.png', await span(main_(page).locator('.page-header'), end));
  },

  async '06-catalog.png'(page, base, out) {
    await go(page, base, '/catalog', page.getByTestId('uc-entities'));
    await hideFloating(page);
    const end = page.getByTestId('uc-entities');
    await tall(page, end, 40);
    await annotate(page, [
      { n: 1, target: main_(page).locator('#uc-cat-persona') },
      { n: 2, target: main_(page).locator('#uc-cat-cluster') },
      { n: 3, target: main_(page).locator('.toggle-group') },
      { n: 4, target: main_(page).locator('.uc-summary') },
      { n: 5, target: page.getByTestId('uc-viewer-panel') },
      { n: 6, target: end },
    ]);
    await shoot(page, out, '06-catalog.png', await span(main_(page).locator('.page-header'), end));
  },

  async '06-catalog-import.png'(page, base, out) {
    await go(page, base, '/catalog', page.getByTestId('uc-import'));
    await hideFloating(page);
    // Two names the sample pack already uses, so the result shows a match, a difference and catalog-only rows.
    const names = await page.getByTestId('uc-matrix').locator('tbody th[scope="row"]').allInnerTexts();
    const dir = mkdtempSync(join(tmpdir(), 'bas-guide-catalog-'));
    const file = join(dir, 'sample-data-dictionary.csv');
    writeFileSync(file, [
      'id,name,description,columns,domain,url',
      `,${names[0]},,,,https://example.invalid/catalog/1`,
      `,${names[1]},,存在しない列A;存在しない列B,,https://example.invalid/catalog/2`,
      'crm-account,顧客マスタ（架空）,顧客の基本情報,顧客ID;会社名;地域,営業,https://example.invalid/catalog/3',
      'hr-skill,技能台帳（架空）,従業員の技能,従業員ID;技能;認定日,人事,https://example.invalid/catalog/4',
    ].join('\n'), 'utf8');
    try {
      await page.getByTestId('uc-import-file').setInputFiles(file);
      await page.getByTestId('uc-recon-catalogOnly').waitFor();
    } finally { rmSync(dir, { recursive: true, force: true }); }
    const panel = page.getByTestId('uc-import');
    await tall(page, panel, 40);
    await annotate(page, [
      { n: 1, target: panel.locator('.uc-file-label') },
      { n: 2, target: btn(panel, '取り込みを消す') },
      { n: 3, target: page.getByTestId('uc-import-status') },
      { n: 4, target: panel.locator('.uc-recon-cards') },
      { n: 5, target: panel.locator('table thead') },
      { n: 6, target: panel.locator('tr[data-category="catalogOnly"]').first() },
      { n: 7, target: panel.locator('td.uc-url').first() },
      { n: 8, target: btn(panel, /ToDo に追加/) },
    ]);
    await shoot(page, out, '06-catalog-import.png', await span(panel, panel, 8));
  },

  async '07-simulation.png'(page, base, out) {
    await go(page, base, '/step?step=tobe&view=outcomes&sim=time', page.getByTestId('simulation-workbench'));
    await page.getByTestId('before-after').waitFor({ timeout: 30_000 });
    await hideFloating(page);
    const end = page.getByTestId('before-after').locator('.compare-grid');
    await tall(page, end, 40);
    const wb = page.getByTestId('simulation-workbench');
    await annotate(page, [
      { n: 1, target: wb.locator('header').first() },
      { n: 2, target: wb.locator('.simulation-nav') },
      { n: 3, target: page.getByTestId('sim-time') },
      { n: 4, target: wb.getByRole('heading', { name: 'リソースの最適化' }) },
      { n: 5, target: page.getByTestId('optimize-guide') },
      { n: 6, target: page.getByTestId('optimize-params') },
      { n: 7, target: page.getByTestId('optimize-run') },
      { n: 8, target: page.getByTestId('optimize-summary') },
      { n: 9, target: page.getByTestId('before-after') },
    ]);
    await shoot(page, out, '07-simulation.png', await span(wb.locator('header').first(), end));
  },

  async '09-export.png'(page, base, out) {
    await go(page, base, '/discussion', page.getByTestId('proj-export'));
    await page.setViewportSize({ width: WIDTH, height: 1400 });
    await page.getByTestId('proj-export').click();
    const dialog = page.getByTestId('proj-export-dialog');
    await dialog.waitFor();
    await page.waitForTimeout(800);
    const fields = dialog.locator('.proj-export-options > .fui-Field');
    await annotate(page, [
      { n: 1, target: fields.nth(0) },
      { n: 2, target: fields.nth(1) },
      { n: 3, target: fields.nth(2) },
      { n: 4, target: fields.nth(3) },
      { n: 5, target: dialog.getByText('フォローアップ文書も作成する') },
      { n: 6, target: page.getByTestId('proj-export-filename') },
      { n: 7, target: dialog.locator('.fui-MessageBar').first() },
      { n: 8, target: page.getByTestId('proj-export-tokens') },
      { n: 9, target: dialog.locator('.proj-export-preview') },
      { n: 10, target: page.getByTestId('proj-export-confirm') },
    ]);
    await shoot(page, out, '09-export.png', (await dialog.boundingBox())!);
    await btn(dialog, 'キャンセル').click();
    await dialog.waitFor({ state: 'detached' });
  },

  /** Last: it registers a company, which the other shots must not show. */
  async '03-company-project.png'(page, base, out) {
    await go(page, base, '/projects', page.getByTestId('proj-company-name'));
    await hideFloating(page);
    const company = 'サンプル商事';
    const panel = page.getByTestId(`proj-company-${company}`);
    if (!(await panel.count())) {
      await page.getByTestId('proj-company-name').fill(company);
      await page.getByTestId('proj-company-name').locator('xpath=ancestor::form').getByRole('button').click();
      await panel.waitFor();
      await page.getByTestId(`proj-project-name-${company}`).fill('納期改善');
      await page.getByTestId(`proj-project-purpose-${company}`).fill('受注から出荷までのリードタイムを短くし、納期遵守率を上げる。');
      await btn(panel, 'Project を作成').click();
      await panel.locator('tbody tr[data-testid^="proj-row-"]').first().waitFor();
    }
    const row = panel.locator('tbody tr[data-testid^="proj-row-"]').first();
    const end = page.getByTestId(`proj-project-name-${company}`).locator('xpath=ancestor::form');
    await tall(page, end, 40);
    await annotate(page, [
      { n: 1, target: page.getByTestId('proj-ai-settings') },
      { n: 2, target: btn(main_(page).locator('.page-header'), 'Projectパックを読み込む') },
      { n: 3, target: page.getByTestId('proj-company-name').locator('xpath=ancestor::form') },
      { n: 4, target: panel.locator('.fui-Badge', { hasText: '/ 50 件' }) },
      { n: 5, target: panel.getByTestId('proj-company-edit') },
      { n: 6, target: panel.getByTestId('proj-company-profile') },
      { n: 7, target: panel.locator('[data-testid^="company-anchor-"]') },
      { n: 8, target: panel.locator('[data-testid^="alignment-evaluation-"]') },
      { n: 9, target: row.locator('th') },
      { n: 10, target: row.locator('td').nth(0) },
      { n: 11, target: row.locator('td').nth(1) },
      { n: 12, target: row.locator('td').nth(3) },
      { n: 13, target: end },
    ]);
    await shoot(page, out, '03-company-project.png', await span(main_(page).locator('.page-header'), end));
  },
};

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function run(cmd: string, args: string[], env: NodeJS.ProcessEnv = {}): ChildProcess {
  return spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...env } });
}

async function waitFor(url: string, ms = 120_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try { if ((await fetch(url)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${url} did not start`);
}

async function main() {
  const out = resolve(arg('--out') ?? 'users-guide/screenshots');
  const only = arg('--only')?.split(',').map((s) => (s.endsWith('.png') ? s : `${s}.png`));
  mkdirSync(out, { recursive: true });
  let base = arg('--url');
  let server: ChildProcess | undefined;
  const scratch: string[] = [];
  if (!base) {
    const dist = 'dist-guide-shots';
    await new Promise<void>((ok, fail) => run('npx', ['vite', 'build', '--outDir', dist]).on('exit', (c) => (c === 0 ? ok() : fail(new Error('build failed')))));
    const relay = mkdtempSync(join(tmpdir(), 'bas-guide-relay-'));
    const device = mkdtempSync(join(tmpdir(), 'bas-guide-device-'));
    scratch.push(relay, device, resolve(dist));
    server = run('npx', ['vite', 'preview', '--outDir', dist, '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
      { BAS_RELAY_DIR: relay, BAS_DEVICE_DIR: device, BAS_DEVICE_TEST_MODE: '1' });
    base = `http://127.0.0.1:${PORT}/`;
    await waitFor(base);
  }
  const browser = await chromium.launch();
  const failed: string[] = [];
  try {
    const context = await browser.newContext({ viewport: { width: WIDTH, height: 900 }, locale: 'ja-JP', colorScheme: 'dark', reducedMotion: 'reduce' });
    const deviceId = randomUUID();
    await context.addInitScript((id) => {
      localStorage.setItem('bas.device.test', id);
      sessionStorage.setItem('bas.skipOpeningOnce', '1');
      if (sessionStorage.getItem('bas.guide.seeded')) return;
      sessionStorage.setItem('bas.guide.seeded', '1');
      localStorage.setItem('bas.settings', JSON.stringify({
        state: { lang: 'ja', theme: 'dark', motion: 'reduce', showSplash: false, muted: true, bgm: true, sfx: true, volume: 0.5, audience: 'internal' },
        version: 1,
      }));
    }, deviceId);
    const page = await context.newPage();
    // The launch shot opens the demo Project that every later shot uses.
    const names = USER_GUIDE_SHOTS.filter((n, i) => i === 0 || !only || only.includes(n));
    for (const name of names) {
      const target = only && !only.includes(name) ? mkdtempSync(join(tmpdir(), 'bas-guide-skip-')) : out;
      try {
        await SHOTS[name](page, base, target);
      } catch (e) {
        failed.push(name);
        console.error(`  ${name} failed: ${e instanceof Error ? e.message.split('\n')[0] : e}`);
      } finally {
        if (target !== out) rmSync(target, { recursive: true, force: true });
      }
    }
  } finally {
    await browser.close();
    if (server?.pid) {
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/t', '/f'], { stdio: 'ignore' });
      else server.kill();
      await new Promise((r) => setTimeout(r, 1500));
    }
    for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
  }
  if (failed.length) {
    console.error(`Failed: ${failed.join(', ')}`);
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
