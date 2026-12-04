import { chromium, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const OUT = resolve(process.argv[2] ?? 'work/pres-shots');
const PORT = 4396;
const W = 1600, H = 900;
const run = (cmd: string, args: string[], env: NodeJS.ProcessEnv = {}): ChildProcess =>
  spawn(cmd, args, { stdio: 'inherit', shell: true, env: { ...process.env, ...env } });

async function waitFor(url: string) {
  for (let i = 0; i < 240; i++) {
    try { if ((await fetch(url)).ok) return; } catch { /* */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('server did not start');
}

async function go(page: Page, base: string, route: string, ready?: string) {
  await page.goto(`${base}#${route}`);
  await page.locator('main#main').waitFor({ timeout: 60_000 });
  if (ready) await page.getByTestId(ready).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.scrollTo(0, 0));
}
const shot = (page: Page, name: string) => page.screenshot({ path: join(OUT, `${name}.jpg`), type: 'jpeg', quality: 82, animations: 'disabled' });

async function main() {
  mkdirSync(OUT, { recursive: true });
  const dist = 'dist-pres-shots';
  if (!process.argv.includes('--nobuild')) {
    await new Promise<void>((ok, fail) => run('npx', ['vite', 'build', '--outDir', dist]).on('exit', (c) => (c === 0 ? ok() : fail(new Error('build')))));
  }
  const relay = mkdtempSync(join(tmpdir(), 'bas-pres-relay-'));
  const device = mkdtempSync(join(tmpdir(), 'bas-pres-device-'));
  const server = run('npx', ['vite', 'preview', '--outDir', dist, '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    { BAS_RELAY_DIR: relay, BAS_DEVICE_DIR: device, BAS_DEVICE_TEST_MODE: '1' });
  const base = `http://127.0.0.1:${PORT}/`;
  await waitFor(base);
  const browser = await chromium.launch();
  const failed: string[] = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'ja-JP', colorScheme: 'dark', reducedMotion: 'reduce' });
    await ctx.addInitScript((id) => {
      localStorage.setItem('bas.device.test', id);
      sessionStorage.setItem('bas.skipOpeningOnce', '1');
      if (sessionStorage.getItem('bas.pres.seeded')) return;
      sessionStorage.setItem('bas.pres.seeded', '1');
      localStorage.setItem('bas.settings', JSON.stringify({
        state: { lang: 'ja', theme: 'dark', motion: 'reduce', showSplash: false, muted: true, bgm: false, sfx: false, volume: 0.5, audience: 'internal' },
        version: 1,
      }));
    }, randomUUID());
    const page = await ctx.newPage();
    await page.addStyleTag({ content: '' }).catch(() => {});
    const steps: [string, () => Promise<void>][] = [
      ['launch', async () => {
        await page.goto(base);
        await page.getByTestId('launch-screen').waitFor({ timeout: 60_000 });
        await page.waitForTimeout(1000);
        await shot(page, 'launch');
      }],
      ['generate', async () => {
        await page.getByTestId('launch-generate').click();
        await page.getByRole('dialog').first().waitFor();
        await page.waitForTimeout(1200);
        await shot(page, 'generate');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
        await page.getByTestId('launch-open-demo').click();
        await page.locator('main#main').waitFor();
      }],
      ['home', async () => { await go(page, base, '/home', 'strategy-canvas'); await shot(page, 'home'); }],
      ['asis', async () => { await go(page, base, '/step?step=asis&view=details'); await shot(page, 'asis'); }],
      ['asis-dash', async () => { await go(page, base, '/step?step=asis'); await shot(page, 'asis-dash'); }],
      ['process', async () => { await go(page, base, '/process'); await page.waitForTimeout(1500); await shot(page, 'process'); }],
      ['analysis', async () => { await go(page, base, '/analysis', 'proj-tg-overview'); await shot(page, 'analysis'); }],
      ['simulation', async () => { await go(page, base, '/step?step=tobe&view=outcomes&sim=time', 'simulation-workbench'); await shot(page, 'simulation'); }],
      ['usecases', async () => { await go(page, base, '/usecases'); await shot(page, 'usecases'); }],
      ['mock', async () => {
        await page.getByRole('tab', { name: 'モックアプリ' }).first().click({ timeout: 5000 }).catch(async () => {
          await page.locator('main#main').getByRole('button').filter({ hasText: /./ }).nth(3).click();
          await page.getByRole('tab', { name: 'モックアプリ' }).first().click();
        });
        await page.getByRole('button', { name: 'モックアプリを生成', exact: true }).click();
        await page.getByTestId('uc-mock').first().waitFor({ timeout: 15_000 });
        await page.getByTestId('uc-mock').first().scrollIntoViewIfNeeded();
        await page.waitForTimeout(1000);
        await shot(page, 'mock');
      }],
      ['workspace', async () => { await go(page, base, '/workspace'); await shot(page, 'workspace'); }],
      ['discussion', async () => { await go(page, base, '/discussion', 'proj-canvas-title'); await shot(page, 'discussion'); }],
    ];
    for (const [name, fn] of steps) {
      try { await fn(); console.log(`ok ${name}`); } catch (e) { failed.push(name); console.error(`FAIL ${name}: ${(e as Error).message.split('\n')[0]}`); }
    }
  } finally {
    await browser.close();
    if (server.pid) spawn('taskkill', ['/pid', String(server.pid), '/t', '/f'], { stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 1500));
    rmSync(relay, { recursive: true, force: true });
    rmSync(device, { recursive: true, force: true });
  }
  if (failed.length) console.error('failed:', failed.join(','));
}
main();
