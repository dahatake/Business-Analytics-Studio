/**
 * Deletes the temporary folders of one E2E run when the run ends: the per-run build `dist-<x>` (BAS_OUT), the Playwright
 * output `test-results*` and the test-only relay folder `.bas-local/e2e-<out>`.
 * - `dist` is the distribution build (npm run build, portable.ts, bas.ts template) and is never deleted.
 * - On failure or interruption only the build goes; traces and the relay folder stay for investigation (npm run clean:e2e).
 * - BAS_KEEP_OUTPUT=1 keeps everything.
 * Runs in onExit, which Playwright calls after the webServer (vite preview) has stopped, so Windows no longer locks dist-<x>.
 */
import { rmSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import type { FullResult, Reporter } from '@playwright/test/reporter';

export interface TempOutputOptions { root: string; outDir: string; outputDir: string; relayDir?: string }

const inside = (root: string, path: string): boolean => {
  const rel = relative(root, path);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
};

/** The folders this run may delete for the given result, limited to names the run itself creates inside the repository. */
export function temporaryOutputs(opts: TempOutputOptions, status: FullResult['status']): string[] {
  const root = resolve(opts.root);
  const build = resolve(root, opts.outDir);
  const output = resolve(root, opts.outputDir);
  const relay = opts.relayDir ? resolve(root, opts.relayDir) : undefined;
  const paths: string[] = [];
  if (dirname(build) === root && basename(build).startsWith('dist-')) paths.push(build);
  if (status !== 'passed') return paths;
  if (dirname(output) === root && /^test-results(-|$)/.test(basename(output))) paths.push(output);
  if (relay && dirname(relay) === resolve(root, '.bas-local') && basename(relay).startsWith('e2e-')) paths.push(relay);
  return paths.filter((p) => inside(root, p));
}

export default class TempOutputReporter implements Reporter {
  private status: FullResult['status'] = 'interrupted';

  constructor(private readonly opts: TempOutputOptions) {}

  printsToStdio(): boolean {
    return false;
  }

  onEnd(result: FullResult): void {
    this.status = result.status;
  }

  async onExit(): Promise<void> {
    if (process.env.BAS_KEEP_OUTPUT === '1') return;
    for (const path of temporaryOutputs(this.opts, this.status)) {
      try {
        rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
      } catch (err) {
        console.warn(`Could not delete ${path} (${(err as NodeJS.ErrnoException).code ?? err}); npm run clean:e2e removes it later.`);
      }
    }
    if (this.status !== 'passed') console.log(`Kept ${this.opts.outputDir} for investigation; npm run clean:e2e removes it later.`);
  }
}
