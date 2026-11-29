/**
 * `start.cmd --check` (or `runtime\node.exe server\main.mjs --check`): a read-only check of what usually stops BAS on a
 * locked-down PC, before the user meets it in the app. Nothing is sent to an AI service or Work IQ, no secret is read,
 * and the only outbound calls are TLS handshakes to the sign-in and Azure hosts (as the in-app network check does).
 * The report is printed and saved as `preflight.txt` in the data folder so it can be handed to IT unchanged.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { DEFAULT_ENTRA_CLIENT_ID, ENTRA_OUTBOUND_HOSTS } from './entra.ts';
import { checkHost, describeNetwork, type HostCheck } from './network.ts';
import { startNetwork } from './relay.ts';
import { protectorWorks, windowsDpapi } from './vault.ts';
import { workIqCliCommand } from './workiqCli.ts';

export type CheckLevel = 'ok' | 'warn' | 'fail' | 'info';

export interface CheckItem {
  id: string;
  level: CheckLevel;
  label: string;
  detail: string;
  /** What to do (or ask IT) when the level is warn or fail. */
  next?: string;
}

export interface Signature { status: string; signer: string }

export interface PreflightInput {
  appDir: string;
  dataDir: string;
  ports: number[];
}

export interface PreflightDeps {
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  execPath: string;
  nodeVersion: string;
  arch: string;
  /** Windows PowerShell's language mode, or null when PowerShell cannot be started. */
  languageMode: () => string | null;
  /** Authenticode signatures by file (Windows only). */
  signatures: (files: string[]) => Map<string, Signature>;
  /** The Mark-of-the-Web zone of a file (3 = Internet), or null when it has none. */
  zoneOf: (file: string) => number | null;
  dpapiWorks: () => boolean;
  portFree: (port: number) => Promise<boolean>;
  network: () => Promise<string>;
  checkHost: (host: string) => Promise<HostCheck>;
}

const NPM_REGISTRY_HOST = 'registry.npmjs.org';

function powershell(script: string, input = ''): string | null {
  // PowerShell 7 exports its own PSModulePath; Windows PowerShell 5.1 then cannot load its built-in modules.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toLowerCase() !== 'psmodulepath'));
  try {
    const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { input, env, encoding: 'utf8', windowsHide: true, timeout: 30_000 });
    return r.error || r.status !== 0 ? null : r.stdout.trim();
  } catch {
    return null;
  }
}

/** File paths travel over stdin, never on the command line. */
function authenticode(files: string[]): Map<string, Signature> {
  const out = new Map<string, Signature>();
  if (!files.length) return out;
  const script = "[Console]::In.ReadToEnd() -split \"`n\" | Where-Object { $_.Trim() } | ForEach-Object { $s = Get-AuthenticodeSignature -LiteralPath $_.Trim(); \"$($s.Status)|$(if ($s.SignerCertificate) { ($s.SignerCertificate.Subject -split ',')[0] -replace '^CN=','' -replace '\"','' })\" }";
  const lines = powershell(script, files.join('\n'))?.split(/\r?\n/) ?? [];
  files.forEach((f, i) => {
    const [status, signer] = (lines[i] ?? '').split('|');
    if (status) out.set(f, { status, signer: signer ?? '' });
  });
  return out;
}

function zoneOf(file: string): number | null {
  try {
    const m = /ZoneId=(\d+)/.exec(readFileSync(`${file}:Zone.Identifier`, 'utf8'));
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

function portFree(port: number): Promise<boolean> {
  return new Promise((done) => {
    const s = createServer();
    s.once('error', () => done(false));
    s.listen(port, '127.0.0.1', () => s.close(() => done(true)));
  });
}

export function defaultPreflightDeps(dataDir: string, env: Record<string, string | undefined> = process.env): PreflightDeps {
  return {
    platform: process.platform,
    env,
    execPath: process.execPath,
    nodeVersion: process.versions.node,
    arch: process.arch,
    languageMode: () => powershell('$ExecutionContext.SessionState.LanguageMode'),
    signatures: authenticode,
    zoneOf,
    dpapiWorks: () => protectorWorks(windowsDpapi),
    portFree,
    network: async () => describeNetwork(await startNetwork(dataDir, env, () => undefined)),
    checkHost: (host) => checkHost(host),
  };
}

const nodeOk = (v: string) => {
  const [major = 0, minor = 0] = v.split('.').map(Number);
  return major > 22 || (major === 22 && minor >= 18);
};

export async function runPreflight(input: PreflightInput, deps: PreflightDeps): Promise<CheckItem[]> {
  const items: CheckItem[] = [];
  const win = deps.platform === 'win32';

  items.push(nodeOk(deps.nodeVersion)
    ? { id: 'node', level: 'ok', label: 'Node.js ランタイム / runtime', detail: `${deps.nodeVersion} (${deps.arch}) ${deps.execPath}` }
    : { id: 'node', level: 'fail', label: 'Node.js ランタイム / runtime', detail: `${deps.nodeVersion} (${deps.arch})`, next: '同梱の runtime\\node.exe で起動してください / Start with the bundled runtime.' });

  items.push(existsSync(join(input.appDir, 'index.html'))
    ? { id: 'app', level: 'ok', label: 'アプリ本体 / app', detail: input.appDir }
    : { id: 'app', level: 'fail', label: 'アプリ本体 / app', detail: `index.html がありません / missing: ${input.appDir}`, next: 'zip をもう一度すべて展開してください / Extract the whole zip again.' });

  if (win) {
    const zone = deps.zoneOf(deps.execPath);
    items.push(zone !== null && zone >= 3
      ? { id: 'motw', level: 'warn', label: 'インターネットから来たファイルの印 / Mark of the Web', detail: `ZoneId=${zone}: ${deps.execPath}`,
        next: '起動のたびにセキュリティ警告が出ます。zip を削除して、展開前に zip のプロパティで［許可する］をオンにしてから展開し直してください / Unblock the zip before extracting it.' }
      : { id: 'motw', level: 'ok', label: 'インターネットから来たファイルの印 / Mark of the Web', detail: 'なし / none' });
  }

  const workiq = workIqCliCommand(deps.env, deps.execPath, deps.platform);
  const workiqSource = deps.env.BAS_WORKIQ_CLI?.trim() ? 'BAS_WORKIQ_CLI' : workiq.args[0] === 'mcp' ? 'tools\\workiq' : 'npx';

  if (win) {
    const files = [deps.execPath, ...(workiqSource !== 'npx' && /\.exe$/i.test(workiq.command) ? [workiq.command] : [])];
    const sigs = deps.signatures(files);
    for (const file of files) {
      const s = sigs.get(file);
      items.push(!s ? { id: 'signature', level: 'warn', label: '署名 / signature', detail: `確認できません / unknown: ${file}`, next: 'PowerShell を起動できない PC では IT に Get-AuthenticodeSignature で確認を依頼してください / Ask IT to check the signature.' }
        : s.status === 'Valid' ? { id: 'signature', level: 'ok', label: '署名 / signature', detail: `${s.signer}: ${file}` }
        : { id: 'signature', level: 'warn', label: '署名 / signature', detail: `${s.status}: ${file}`, next: '公式の配布物と差し替わっていないか、SHA256SUMS.txt と照合してください / Compare with SHA256SUMS.txt.' });
    }

    const mode = deps.languageMode();
    items.push(mode === 'FullLanguage' ? { id: 'powershell', level: 'ok', label: 'PowerShell', detail: mode }
      : { id: 'powershell', level: 'warn', label: 'PowerShell', detail: mode ?? '起動できません / cannot start',
        next: 'API キーの暗号化（DPAPI）が使えない場合があります。下の「秘密情報の保護」を確認してください / DPAPI may be unavailable.' });

    items.push(deps.dpapiWorks()
      ? { id: 'keyProtection', level: 'ok', label: '秘密情報の保護 / key protection', detail: 'Windows DPAPI (CurrentUser)' }
      : { id: 'keyProtection', level: 'warn', label: '秘密情報の保護 / key protection', detail: 'DPAPI 不可 → ファイル保護 / file fallback',
        next: 'API キーではなく Microsoft Entra ID でサインインしてください。キーを保存する場合は、データの保存先を他人が読めない場所にしてください / Prefer Entra ID sign-in over keys.' });
  }

  try {
    const probe = join(input.dataDir, `.preflight-${process.pid}`);
    mkdirSync(input.dataDir, { recursive: true });
    writeFileSync(probe, 'x');
    rmSync(probe, { force: true });
    items.push(/[\\/]OneDrive[^\\/]*[\\/]/i.test(input.dataDir)
      ? { id: 'dataDir', level: 'warn', label: 'データの保存先 / data folder', detail: input.dataDir, next: '同期フォルダーは避け、--data-dir で別の場所を指定してください / Avoid a synced folder.' }
      : { id: 'dataDir', level: 'ok', label: 'データの保存先 / data folder', detail: input.dataDir });
  } catch {
    items.push({ id: 'dataDir', level: 'fail', label: 'データの保存先 / data folder', detail: `書き込めません / not writable: ${input.dataDir}`, next: '--data-dir で書き込めるフォルダーを指定してください / Use --data-dir.' });
  }

  const free: number[] = [];
  for (const p of input.ports) if (p === 0 || await deps.portFree(p)) free.push(p);
  items.push(free.length
    ? { id: 'port', level: 'ok', label: '待ち受けポート / port', detail: `127.0.0.1:${free[0]}` }
    : { id: 'port', level: 'warn', label: '待ち受けポート / port', detail: `使用中 / in use: ${input.ports.join(', ')}`, next: 'BAS が起動済みでないか確認し、--port <番号> で空いているポートを指定してください / Use --port.' });

  let network = '';
  try {
    network = await deps.network();
  } catch (err) {
    network = err instanceof Error ? err.message : 'unknown';
  }
  items.push({ id: 'network', level: 'info', label: 'ネットワーク経路 / network', detail: network });

  const hosts = [...ENTRA_OUTBOUND_HOSTS, ...(workiqSource === 'npx' ? [NPM_REGISTRY_HOST] : [])];
  const reach = await Promise.all(hosts.map((h) => deps.checkHost(h)));
  for (const r of reach) {
    const need = r.host === NPM_REGISTRY_HOST ? 'Work IQ CLI の初回取得 / first Work IQ CLI download' : 'Microsoft Entra ID / Azure';
    items.push(r.ok ? { id: 'reach', level: 'ok', label: `接続 / reach ${r.host}`, detail: `${r.via}, HTTP ${r.status ?? '-'} (${need})` }
      : { id: 'reach', level: r.host === NPM_REGISTRY_HOST ? 'warn' : 'fail', label: `接続 / reach ${r.host}`, detail: `${r.via}: ${r.error ?? 'error'} (${need})`,
        next: r.host === NPM_REGISTRY_HOST
          ? 'Work IQ CLI（workiq.exe）を tools\\workiq に置けば、この接続は不要です / Place workiq.exe in tools\\workiq.'
          : r.error === 'proxyAuthRequired' ? 'プロキシの認証が必要です。IT に許可リストへの追加を依頼してください / Ask IT to allow the host.'
          : 'IT にこの宛先への HTTPS（443）の許可を依頼してください。プロキシがある場合は network.json で指定できます / Ask IT to allow HTTPS to this host.' });
  }

  items.push({ id: 'workiq', level: 'info', label: 'Work IQ CLI', detail: workiqSource === 'npx'
    ? 'npx で初回に取得 / downloaded by npx on first use' : `${workiq.command} (${workiqSource})` });

  const clientId = deps.env.BAS_ENTRA_CLIENT_ID?.trim();
  items.push({ id: 'entraClient', level: 'info', label: 'Entra ID のクライアント / client', detail: clientId ? `${clientId} (BAS_ENTRA_CLIENT_ID)` : `${DEFAULT_ENTRA_CLIENT_ID} (Azure CLI)` });
  return items;
}

const MARK: Record<CheckLevel, string> = { ok: '[OK]  ', warn: '[注意]', fail: '[NG]  ', info: '[情報]' };

export function formatPreflight(items: CheckItem[], when = new Date()): string {
  const lines = [`Business Analytics Studio 事前チェック / preflight  ${when.toISOString()}`, ''];
  for (const i of items) {
    lines.push(`${MARK[i.level]} ${i.label}: ${i.detail}`);
    if (i.next && i.level !== 'ok') lines.push(`        → ${i.next}`);
  }
  const fails = items.filter((i) => i.level === 'fail').length;
  const warns = items.filter((i) => i.level === 'warn').length;
  lines.push('', fails ? `結果: NG ${fails} 件、注意 ${warns} 件 / result: ${fails} failed, ${warns} warnings`
    : `結果: 起動できます（注意 ${warns} 件） / result: ready (${warns} warnings)`);
  return lines.join('\n');
}
