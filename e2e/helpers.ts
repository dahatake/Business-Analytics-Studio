import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { DeviceSnapshot } from '../scripts/lib/deviceProtocol.ts';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

export async function scan(page: Page, selector?: string) {
  // @axe-core/playwright is typed against a different playwright-core copy than @playwright/test (alpha); runtime objects are identical.
  const builder = new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0]).withTags(TAGS)
    // Fluent UI's focus manager (Tabster) injects aria-hidden focus-redirect sentinels at <body>; known axe false positive.
    .exclude('[data-tabster-dummy]');
  if (selector) builder.include(selector);
  // Check what people read: the settled frame, not a fading entrance (finite animations only; spinners loop forever).
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
    .map((a) => a.finished.catch(() => undefined))));
  const result = await builder.analyze();
  return result.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) }));
}

export type Lang = 'ja' | 'en';

export interface SetupOptions {
  lang?: Lang;
  audience?: 'internal' | 'external';
  motion?: 'system' | 'reduce' | 'full';
  showSplash?: boolean;
  skipOpening?: boolean;
  /** Skip start-up step 2 (company and project selection). Defaults to skipOpening. */
  skipLaunch?: boolean;
  /** Share a device namespace across origins, or use null for an isolated production-mode server. */
  deviceId?: string | null;
}

/** Seed persisted settings before the app boots (same shape zustand/persist writes). */
export async function setup(page: Page, opts: SetupOptions = {}) {
  const { lang = 'ja', audience = 'internal', motion = 'reduce', showSplash = false, skipOpening = true } = opts;
  const skipLaunch = opts.skipLaunch ?? skipOpening;
  const deviceId = opts.deviceId === undefined ? randomUUID() : opts.deviceId;
  await page.addInitScript(({ lang, audience, motion, showSplash, skipOpening, skipLaunch, deviceId }) => {
    if (deviceId === null) localStorage.removeItem('bas.device.test');
    else localStorage.setItem('bas.device.test', deviceId);
    if (skipOpening) sessionStorage.setItem('bas.skipOpeningOnce', '1');
    if (sessionStorage.getItem('bas.e2e.seeded')) return;
    sessionStorage.setItem('bas.e2e.seeded', '1');
    if (skipLaunch) sessionStorage.setItem('bas.launchChosen', '1');
    localStorage.setItem('bas.settings', JSON.stringify({
      state: { lang, theme: 'dark', motion, showSplash, muted: true, bgm: true, sfx: true, volume: 0.5, audience },
      version: 1,
    }));
  }, { lang, audience, motion, showSplash, skipOpening, skipLaunch, deviceId });
}

export async function open(page: Page, route: string, opts: SetupOptions = {}) {
  await setup(page, opts);
  await page.goto(`/#${route}`);
  await expect(page.locator('main#main')).toBeVisible();
}

export async function expandStepGroup(page: Page, step: 'asis' | 'tobe' | 'kpi' | 'solution' | 'deliverable', group: string) {
  const details = page.getByTestId(`${step}-group-${group}`);
  if (await details.getAttribute('open') === null) await details.locator('summary').first().click();
  await expect(details).toHaveAttribute('open', '');
}

export async function expandAsisGroup(page: Page, group: 'issues' | 'evidence' | 'strategy' | 'diagnosis' | 'advice' | 'handoff') {
  await expandStepGroup(page, 'asis', group);
}

/** The full summary (fact ledger, Copilot summary) sits under the compact summary of the details view. */
export async function expandBrief(page: Page) {
  const details = page.getByTestId('step-dash-brief-details');
  if (await details.getAttribute('open') === null) await details.locator('summary').first().click();
  await expect(details).toHaveAttribute('open', '');
}

export const card = (page: Page) => page.locator('#bas-detail-card');

/** Open the shared settings dialog without changing the route or device namespace. */
export async function reopenAiSettings(page: Page) {
  await page.goto('/#/ai-settings');
  const dialog = page.getByTestId('ai-settings-dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

/** D-25: open the same AI settings tab used by the Settings screen. */
export async function openAiSettings(page: Page, opts: SetupOptions = {}) {
  await open(page, '/home', opts);
  return reopenAiSettings(page);
}

/** Post-boot fixtures must update the canonical device store, not its legacy browser copy. Reload after seeding. */
export async function seedDeviceData(page: Page, records: Record<string, string>) {
  await expect(page.getByTestId('device-save-status')).toHaveAttribute('data-status', 'saved');
  await page.evaluate(async (records) => {
    const session = await (await fetch('/device/session', { method: 'POST' })).json();
    const headers = { 'x-bas-device': session.token, 'x-bas-device-test': localStorage.getItem('bas.device.test')!, 'content-type': 'application/json' };
    // The booting app may save a key (e.g. its default AI settings) between our read and write; the fixture's value wins.
    for (let attempt = 1; ; attempt++) {
      const stateResponse = await fetch('/device/state', { headers });
      if (!stateResponse.ok) throw new Error('Device fixture read failed');
      const state = await stateResponse.json() as DeviceSnapshot;
      const response = await fetch('/device/state', {
        method: 'POST', headers,
        body: JSON.stringify({ changes: Object.entries(records).map(([key, value]) => ({ key, value, expected: state.records[key]?.revision ?? 0 })) }),
      });
      if (response.ok) break;
      if (response.status !== 409 || attempt >= 5) throw new Error(`Device fixture write failed (${response.status})`);
      await new Promise((r) => setTimeout(r, 50 * attempt));
    }
    for (const [key, value] of Object.entries(records)) if (!key.startsWith('bas.binary.')) localStorage.setItem(key, value);
  }, records);
}

export async function deviceSnapshot(page: Page): Promise<DeviceSnapshot> {
  return page.evaluate(async () => {
    const session = await (await fetch('/device/session', { method: 'POST' })).json();
    const response = await fetch('/device/state', {
      headers: { 'x-bas-device': session.token, 'x-bas-device-test': localStorage.getItem('bas.device.test')! },
    });
    if (!response.ok) throw new Error('Device fixture read failed');
    return response.json();
  });
}

/** Visible text of the page, excluding parts explicitly marked with another language (WCAG 3.1.2). */
export async function visibleTextExcludingOtherLang(page: Page, pageLang: Lang): Promise<string> {
  return page.evaluate((pageLang) => {
    const out: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el) continue;
      const langEl = el.closest('[lang]');
      if (langEl && langEl.getAttribute('lang') !== pageLang) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (el.closest('script,style')) continue;
      out.push(n.textContent ?? '');
    }
    // Accessible names count as UI text too.
    document.querySelectorAll('[aria-label]').forEach((e) => {
      const langEl = e.closest('[lang]');
      if (!langEl || langEl.getAttribute('lang') === pageLang) out.push(e.getAttribute('aria-label') ?? '');
    });
    document.querySelectorAll('title').forEach((e) => out.push(e.textContent ?? ''));
    return out.join('\n');
  }, pageLang);
}

/** Records every CSP violation (including ones a library catches) before the app boots. */
export async function watchViolations(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { __cspViolations: string[] }).__cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
}

export const cspViolations = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations);

export const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff\uff01-\uff60]/;

export const ROUTES = [
  '/',
  '/process',
  '/process?state=toBe&level=steps',
  '/process?state=compare&level=detail&sel=st-plan',
  '/process?tab=table',
  '/why',
  '/why?zoom=map',
  '/relations',
  '/map',
  '/flows',
  '/plan',
  '/optimize',
  '/directory',
  '/directory?tab=customers',
  '/directory?tab=products',
  '/directory?tab=deals',
  '/directory?tab=invoices',
  '/entity/cust-sakura-motors',
  '/entity/person-ito-mariko',
  '/entity/kpi-engagement',
  '/settings',
];
