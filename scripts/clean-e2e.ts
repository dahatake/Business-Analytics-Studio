/**
 * Removes E2E leftovers made with BAS_OUT (playwright.config.ts): the build `dist-<x>`, the Playwright output
 * `test-results-<out>` and the test-only relay folders `.bas-local/e2e-*` (per-BAS_OUT vaults, `e2e-dist` for the default
 * run, scratch folders of an interrupted data-location.spec.ts). Each BAS_OUT name is one group, kept together while any
 * of it is in use by another run:
 *   - a running process names the folder (vite build/preview --outDir dist-<x>, BAS_RELAY_DIR, ...),
 *   - something in the group changed within --min-age minutes (a chat between runs or reading its trace),
 *   - the group holds failure evidence (trace.zip, error-context.md) and --include-failed is not given,
 *   - the OS refuses to rename the folder (an open file inside it).
 * `dist`, `test-results` and `.bas-local` itself (the user's vault) are never touched.
 *
 *   node scripts/clean-e2e.ts [--dry-run] [--min-age 60] [--include-failed]
 */
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

export interface Folder { path: string; bytes: number; newestMs: number; evidence: number }
export interface Group { name: string; folders: Folder[] }
export interface Decision { group: Group; keep: string | null }
export interface CleanOptions { now: number; minAgeMs: number; includeFailed: boolean; commandLines: string[] }

const EVIDENCE = new Set(['trace.zip', 'error-context.md']);
const TRASH = '.trash-e2e-';

/** Same sanitising as relayDir() in server/relay.ts, so `dist-a.b` meets `.bas-local/e2e-dist-a_b`. */
export const relayKey = (out: string): string => out.replace(/[^\w-]/g, '_');

function measure(path: string): Folder {
  const folder: Folder = { path, bytes: 0, newestMs: 0, evidence: 0 };
  const walk = (p: string): void => {
    const st = lstatSync(p, { throwIfNoEntry: false });
    if (!st) return;
    folder.newestMs = Math.max(folder.newestMs, st.mtimeMs);
    if (!st.isDirectory()) {
      folder.bytes += st.size;
      return;
    }
    for (const entry of readdirSync(p)) {
      if (EVIDENCE.has(entry)) folder.evidence += 1;
      walk(join(p, entry));
    }
  };
  walk(path);
  return folder;
}

export function findGroups(root: string): Group[] {
  const byKey = new Map<string, { name: string; paths: string[] }>();
  const add = (key: string, name: string, path: string, isBuild = false): void => {
    const group = byKey.get(key) ?? { name, paths: [] };
    if (isBuild) group.name = name;
    group.paths.push(path);
    byKey.set(key, group);
  };
  const dirs = (dir: string): string[] =>
    existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
  for (const name of dirs(root)) {
    if (name.startsWith('dist-')) add(relayKey(name), name, join(root, name), true);
    else if (name.startsWith('test-results-')) {
      const out = name.slice('test-results-'.length);
      add(relayKey(out), out, join(root, name));
    }
  }
  for (const name of dirs(join(root, '.bas-local'))) {
    if (name.startsWith('e2e-')) add(name.slice('e2e-'.length), name.slice('e2e-'.length), join(root, '.bas-local', name));
  }
  return [...byKey.values()]
    .map((g) => ({ name: g.name, folders: g.paths.map(measure) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** True when a command line names the folder as a whole path segment (dist-e2e must not match dist-e2e-ai). */
export function mentions(commandLine: string, folderName: string): boolean {
  const escaped = folderName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[\\s"'=\\\\/])${escaped}($|[\\s"'\\\\/])`, 'i').test(commandLine);
}

export function decide(groups: Group[], opts: CleanOptions): Decision[] {
  return groups.map((group) => {
    const names = group.folders.map((f) => f.path.split(/[\\/]/).pop() ?? '');
    const out = group.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const usesOut = new RegExp(`(--outDir[\\s=]+|BAS_OUT=)["']?${out}($|[\\s"'\\\\/])`, 'i');
    const user = opts.commandLines.find((cmd) => usesOut.test(cmd) || names.some((n) => mentions(cmd, n)));
    if (user) return { group, keep: `in use by a running process: ${user.trim().slice(0, 120)}` };
    const newest = Math.max(...group.folders.map((f) => f.newestMs));
    const ageMin = (opts.now - newest) / 60_000;
    if (opts.now - newest < opts.minAgeMs) return { group, keep: `changed ${ageMin.toFixed(0)} min ago` };
    const evidence = group.folders.reduce((n, f) => n + f.evidence, 0);
    if (evidence && !opts.includeFailed) return { group, keep: `${evidence} failure trace(s) not reviewed (--include-failed deletes them)` };
    return { group, keep: null };
  });
}

/**
 * Rename every folder of a group before deleting any: on Windows a rename fails while a file inside is open.
 * If one rename fails, the folders already moved are put back, so a group is removed whole or not at all.
 */
export function removeGroup(paths: string[], trashDir: string): string | null {
  const moved: Array<[from: string, to: string]> = [];
  for (const [i, path] of paths.entries()) {
    const target = join(trashDir, `${TRASH}${path.split(/[\\/]/).pop()}-${process.pid}-${Date.now()}-${i}`);
    try {
      renameSync(path, target);
      moved.push([path, target]);
    } catch (err) {
      const restoreFailed = moved.reverse().filter(([from, to]) => {
        try {
          renameSync(to, from);
          return false;
        } catch {
          return true;
        }
      });
      const reason = `busy: ${path} (${(err as NodeJS.ErrnoException).code ?? 'rename failed'})`;
      return restoreFailed.length
        ? `${reason}; could not restore ${restoreFailed.map(([from, to]) => `${to} -> ${from}`).join(', ')}`
        : reason;
    }
  }
  for (const [, target] of moved) rmSync(target, { recursive: true, force: true, maxRetries: 3 });
  return null;
}

export function runningCommandLines(): string[] {
  const result = process.platform === 'win32'
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { $_.CommandLine }'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    : spawnSync('ps', ['-axww', '-o', 'command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0 || !result.stdout) throw new Error('Cannot list running processes, so in-use folders cannot be told apart. Nothing was deleted.');
  return result.stdout.split(/\r?\n/).filter((line) => line.trim() && !line.includes('clean-e2e'));
}

const mb = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function main(): void {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const ageArg = args.indexOf('--min-age');
  const minAge = ageArg >= 0 ? Number(args[ageArg + 1]) : 60;
  if (!Number.isFinite(minAge) || minAge < 0) throw new Error('--min-age needs minutes (0 or more).');
  const root = resolve(dirname(process.argv[1] ?? '.'), '..');
  const trashDir = join(root, '.bas-local');

  for (const name of existsSync(trashDir) ? readdirSync(trashDir) : []) {
    if (name.startsWith(TRASH) && !dryRun) rmSync(join(trashDir, name), { recursive: true, force: true, maxRetries: 3 });
  }
  const decisions = decide(findGroups(root), {
    now: Date.now(), minAgeMs: minAge * 60_000, includeFailed: args.includes('--include-failed'), commandLines: runningCommandLines(),
  });
  let freed = 0;
  let kept = 0;
  for (const { group, keep } of decisions) {
    const size = group.folders.reduce((n, f) => n + f.bytes, 0);
    const label = `${group.folders.map((f) => relative(root, f.path)).join(', ')} (${mb(size)})`;
    if (keep) {
      console.log(`keep    ${label}: ${keep}`);
      kept += 1;
      continue;
    }
    if (dryRun) {
      console.log(`delete  ${label} [dry run]`);
      freed += size;
      continue;
    }
    mkdirSync(trashDir, { recursive: true, mode: 0o700 });
    const busy = removeGroup(group.folders.map((f) => f.path), trashDir);
    if (busy) {
      console.log(`keep    ${label}: ${busy}`);
      kept += 1;
      continue;
    }
    freed += size;
    console.log(`deleted ${label}`);
  }
  console.log(`${dryRun ? 'Would free' : 'Freed'} ${mb(freed)}; kept ${kept} of ${decisions.length} groups.`);
}

if (/[\\/]scripts[\\/]clean-e2e\.ts$/.test(process.argv[1] ?? '')) {
  try {
    main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
