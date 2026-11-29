/**
 * Screenshots for users-guide/10-other-organizations.md, taken from a real portable package on Windows the way a user on
 * a locked-down PC meets it: the zip's Properties (unblock), a shortcut to runtime\node.exe (no start.cmd), the real
 * `--check` report and startup output, and the in-app AI settings for Microsoft Foundry with Microsoft Entra ID.
 *
 *   node scripts/guide-screenshots-locked-down.ts [--zip release/<package>-win-<arch>.zip] [--workiq <workiq.exe>]
 *                                               [--dir C:\Users\Public\BAS-guide] [--out users-guide/screenshots]
 *
 * The package is extracted under a folder without a user name (default C:\Users\Public\BAS-guide), so no personal path
 * appears in an image; the folder is deleted afterwards. The native dialogs are opened in a separate Windows PowerShell
 * process and captured with PrintWindow; they appear briefly on the screen.
 */
import { chromium, type Locator, type Page } from '@playwright/test';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const ROOT = resolve(dirname(process.argv[1] ?? '.'), '..');
const APP_PORT = 4393;

function args() {
  const argv = process.argv.slice(2);
  const get = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const host = `win-${process.arch === 'arm64' ? 'arm64' : 'x64'}`;
  const release = join(ROOT, 'release');
  const zip = get('--zip') ?? (existsSync(release) ? readdirSync(release).filter((f) => f.endsWith(`-${host}.zip`))
    .map((f) => join(release, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] : undefined);
  if (!zip || !existsSync(zip)) throw new Error(`no ${host} package (run npm run package:portable, or pass --zip)`);
  const workiq = get('--workiq');
  if (workiq && !existsSync(workiq)) throw new Error(`--workiq: not found: ${workiq}`);
  return { zip: resolve(zip), workiq: workiq ? resolve(workiq) : null, dir: resolve(get('--dir') ?? 'C:\\Users\\Public\\BAS-guide'), out: resolve(get('--out') ?? join(ROOT, 'users-guide', 'screenshots')) };
}

/** Opens a file's Properties in this process, outlines one control and saves the dialog with PrintWindow. */
const CAPTURE_PS1 = String.raw`
param([string]$File, [string]$Png, [string]$Outline, [string]$Tab)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;
public static class W {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr p, EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, StringBuilder l);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  public static string Text(IntPtr h) { var s = new StringBuilder(1024); GetWindowText(h, s, 1024); return s.ToString(); }
  public static string EditText(IntPtr h) { var s = new StringBuilder(4096); SendMessage(h, 0x000D, (IntPtr)4096, s); return s.ToString(); }
  public static string Cls(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
  public static List<IntPtr> Tops(uint pid) { var r = new List<IntPtr>(); EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h) && Cls(h) == "#32770") r.Add(h); return true; }, IntPtr.Zero); return r; }
  public static List<IntPtr> Kids(IntPtr top) { var r = new List<IntPtr>(); EnumChildWindows(top, (h, l) => { if (IsWindowVisible(h)) r.Add(h); return true; }, IntPtr.Zero); return r; }
}
"@
# Physical pixels for both GetWindowRect and PrintWindow on a scaled display (per-monitor v2).
[void][W]::SetProcessDpiAwarenessContext([IntPtr]-4)
$item = (New-Object -ComObject Shell.Application).Namespace((Split-Path $File)).ParseName((Split-Path $File -Leaf))
$item.InvokeVerb('properties')
$dlg = [IntPtr]::Zero
for ($i = 0; $i -lt 50 -and $dlg -eq [IntPtr]::Zero; $i++) { Start-Sleep -Milliseconds 200; $dlg = [W]::Tops($PID) | Select-Object -First 1 }
if ($dlg -eq [IntPtr]::Zero) { throw 'the Properties dialog did not open' }
Start-Sleep -Milliseconds 1500
$target = $null
foreach ($h in [W]::Kids($dlg)) {
  $t = if ([W]::Cls($h) -eq 'Edit') { [W]::EditText($h) } else { [W]::Text($h) }
  if ($t -like $Outline) { $target = $h; break }
}
$r = New-Object W+RECT; [void][W]::GetWindowRect($dlg, [ref]$r)
$bmp = New-Object System.Drawing.Bitmap ($r.R - $r.L), ($r.B - $r.T)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$dc = $g.GetHdc(); [void][W]::PrintWindow($dlg, $dc, 2); $g.ReleaseHdc($dc)
if ($target) {
  $c = New-Object W+RECT; [void][W]::GetWindowRect($target, [ref]$c)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 255, 122, 26)), 3
  $g.DrawRectangle($pen, $c.L - $r.L - 4, $c.T - $r.T - 4, ($c.R - $c.L) + 8, ($c.B - $c.T) + 8)
} else { Write-Warning "no control matched '$Outline'" }
$g.Dispose(); $bmp.Save($Png, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
[void][W]::PostMessage($dlg, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
Start-Sleep -Milliseconds 500
`;

function captureProperties(dir: string, file: string, png: string, outline: string) {
  const script = join(dir, 'capture.ps1');
  writeFileSync(script, `\uFEFF${CAPTURE_PS1}`, 'utf8');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toLowerCase() !== 'psmodulepath'));
  const r = spawnSync('powershell', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script, '-File', file, '-Png', png, '-Outline', outline], { env, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`capture failed: ${r.stderr || r.stdout}`);
  if (r.stderr.trim()) console.warn(r.stderr.trim());
  console.log(`  ${basename(png)}`);
}

function shortcut(lnk: string, target: string, args: string, cwd: string) {
  const ps = `$s = (New-Object -ComObject WScript.Shell).CreateShortcut('${lnk}'); $s.TargetPath = '${target}'; $s.Arguments = '${args}'; $s.WorkingDirectory = '${cwd}'; $s.IconLocation = '${target},0'; $s.Save()`;
  execFileSync('powershell', ['-NoProfile', '-Command', ps]);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Real console output, drawn as a console window so the guide can show it at a readable size. */
async function consoleShot(page: Page, title: string, command: string, text: string, out: string, name: string) {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => {
    const cls = /^\[(NG)/.test(l) ? 'ng' : /^\[注意\]/.test(l) ? 'warn' : /^\[OK\]/.test(l) ? 'ok' : /^\s+→/.test(l) ? 'next' : '';
    return `<div class="${cls}">${esc(l) || '&nbsp;'}</div>`;
  }).join('');
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    body{margin:0;background:#dfe3e8;font-family:"Segoe UI","Yu Gothic UI",sans-serif}
    .win{margin:16px;border:1px solid #8a8f96;box-shadow:0 4px 16px rgba(0,0,0,.25);background:#0c0c0c}
    .bar{background:#f3f3f3;color:#1b1b1b;font-size:13px;padding:7px 12px;border-bottom:1px solid #c8c8c8}
    pre{margin:0;padding:12px 14px;color:#cccccc;font:14px/1.45 "Cascadia Mono",Consolas,"MS Gothic",monospace;white-space:pre-wrap}
    .cmd{color:#f0f0f0}.ok{color:#7fd47f}.warn{color:#f2c94c}.ng{color:#ff6b6b}.next{color:#9cc8ff}
  </style><div class="win"><div class="bar">${esc(title)}</div><pre><div class="cmd">${esc(command)}</div>${lines}</pre></div>`);
  await page.locator('.win').screenshot({ path: join(out, name) });
  console.log(`  ${name}`);
}

async function pointAt(page: Page, target: Locator, out: string, name: string) {
  await target.evaluate((el: HTMLElement) => {
    el.scrollIntoView({ block: 'center' });
    el.style.outline = '3px solid #ff7a1a';
    el.style.outlineOffset = '4px';
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, name), animations: 'disabled' });
  await target.evaluate((el: HTMLElement) => { el.style.outline = ''; });
  console.log(`  ${name}`);
}

async function main() {
  if (process.platform !== 'win32') throw new Error('Windows only');
  const { zip, workiq, dir, out } = args();
  mkdirSync(out, { recursive: true });
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let app: ReturnType<typeof spawn> | null = null;
  const browser = await chromium.launch();
  try {
    // 1. The downloaded zip carries the Internet zone mark, as a browser saves it.
    const dlZip = join(dir, basename(zip));
    copyFileSync(zip, dlZip);
    writeFileSync(`${dlZip}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n');
    captureProperties(dir, dlZip, join(out, '10-unblock-zip.png'), '許可する*');
    rmSync(`${dlZip}:Zone.Identifier`, { force: true });

    console.log(`extracting ${zip}`);
    execFileSync('tar', ['-xf', dlZip, '-C', dir]);
    const top = readdirSync(dir).find((d) => d.startsWith('BusinessAnalyticsStudio-') && !d.endsWith('.zip'));
    if (!top) throw new Error('unexpected package layout');
    const pkg = join(dir, top);
    if (workiq) copyFileSync(workiq, join(pkg, 'tools', 'workiq', 'workiq.exe'));
    const node = join(pkg, 'runtime', 'node.exe');
    const mainJs = join(pkg, 'server', 'main.mjs');

    // 2. A shortcut that starts runtime\node.exe directly (PCs that block .cmd files).
    const lnk = join(dir, 'Business Analytics Studio.lnk');
    shortcut(lnk, node, `--use-system-ca "${mainJs}"`, pkg);
    captureProperties(dir, lnk, join(out, '10-shortcut.png'), '*node.exe*');

    // 3. The real --check report and the real startup output.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('BAS_')));
    const data = join(dir, 'data');
    const check = spawnSync(node, ['--use-system-ca', mainJs, '--check', '--data-dir', data], { cwd: pkg, env, encoding: 'utf8' });
    if (check.status !== 0) console.warn(`--check exit ${check.status}`);
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ja-JP', colorScheme: 'light' });
    const page = await context.newPage();
    const nodeShown = `"${node}" --use-system-ca "${mainJs}"`;
    await page.setViewportSize({ width: 1280, height: 640 });
    await consoleShot(page, `${node}`, `> ${nodeShown} --check`, check.stdout.trim(), out, '10-check-report.png');

    app = spawn(node, ['--use-system-ca', mainJs, '--no-open', '--data-dir', data, '--port', String(APP_PORT)], { cwd: pkg, env });
    let output = '';
    app.stdout?.on('data', (d: Buffer) => { output += d.toString('utf8'); });
    app.stderr?.on('data', (d: Buffer) => { output += d.toString('utf8'); });
    const deadline = Date.now() + 60_000;
    while (!output.includes('Close this window')) {
      if (app.exitCode !== null || Date.now() > deadline) throw new Error(`the package did not start:\n${output}`);
      await new Promise((r) => setTimeout(r, 200));
    }
    await page.setViewportSize({ width: 1280, height: 420 });
    await consoleShot(page, `${node}`, `> ${nodeShown}`, output.trim(), out, '10-started.png');

    // 4. In-app: Microsoft Foundry with Microsoft Entra ID, Work IQ CLI and the network check.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`http://127.0.0.1:${APP_PORT}/`);
    await page.getByTestId('launch-screen').waitFor({ timeout: 30_000 });
    await page.waitForTimeout(800);
    await page.getByTestId('launch-settings').click();
    await page.getByTestId('settings-tab-ai').click();
    const dialog = page.getByTestId('ai-settings-dialog');
    await dialog.waitFor();
    await dialog.getByTestId('ai-relay-unreachable').waitFor({ state: 'detached', timeout: 15_000 });
    await dialog.getByTestId('ai-provider-foundry').click();
    await dialog.getByTestId('ai-auth-entra').click();
    await page.waitForTimeout(500);
    await pointAt(page, dialog.getByTestId('ai-entra-signin'), out, '10-ai-entra-signin.png');

    const route = dialog.getByTestId('ai-workiq-route-cli');
    if (await route.count()) {
      await route.click();
      await page.waitForTimeout(500);
      await pointAt(page, dialog.getByTestId('ai-workiq'), out, '10-ai-workiq-cli.png');
    } else console.warn('  the Work IQ section is not shown; 10-ai-workiq-cli.png skipped');

    const network = dialog.getByTestId('ai-network');
    await network.getByTestId('ai-network-check').click();
    await network.getByTestId('ai-network-results').waitFor({ timeout: 60_000 });
    await pointAt(page, network, out, '10-network-check.png');
  } finally {
    await browser.close();
    app?.kill();
    await new Promise((r) => setTimeout(r, 800));
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
