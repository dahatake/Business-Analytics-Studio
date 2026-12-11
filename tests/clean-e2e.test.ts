import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { decide, findGroups, mentions, removeGroup } from '../scripts/clean-e2e.ts';
import { temporaryOutputs } from '../e2e/temp-output-reporter.ts';

const temps: string[] = [];
afterEach(() => temps.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const HOUR = 3_600_000;
const now = Date.now();
function make(root: string, rel: string, ageMs = 2 * HOUR, file = 'a.txt'): void {
  const dir = join(root, rel);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, file), 'x');
  const t = new Date(now - ageMs);
  utimesSync(join(dir, file), t, t);
  const parts = rel.split('/');
  for (let i = parts.length; i > 0; i -= 1) utimesSync(join(root, ...parts.slice(0, i)), t, t);
}

describe('clean:e2e', () => {
  it('groups BAS_OUT leftovers and keeps only what another run may still need', () => {
    const root = mkdtempSync(join(tmpdir(), 'bas-clean-'));
    temps.push(root);
    for (const rel of ['dist', 'test-results', '.bas-local/portable', 'dist-old', 'test-results-dist-old', '.bas-local/e2e-dist-old',
      'dist-e2e', 'dist-e2e-ai', 'dist-a.b', '.bas-local/e2e-dist-a_b']) make(root, rel);
    make(root, 'dist-fresh', 5 * 60_000);
    make(root, 'test-results-dist-failed/spec', 2 * HOUR, 'trace.zip');
    make(root, '.bas-local/e2e-dist');

    const groups = findGroups(root);
    expect(groups.map((g) => [g.name, g.folders.length])).toEqual([
      ['dist', 1], ['dist-a.b', 2], ['dist-e2e', 1], ['dist-e2e-ai', 1], ['dist-failed', 1], ['dist-fresh', 1], ['dist-old', 3],
    ]);
    const vscode = 'Code.exe c:\\Users\\me\\resources\\app\\extensions\\x\\dist\\server.js';
    const byName = (cmd: string) => decide(groups, { now, minAgeMs: HOUR, includeFailed: false, commandLines: [cmd] })
      .find((d) => d.group.name === 'dist')?.keep;
    expect(byName(vscode)).toBeNull();
    expect(byName('vite preview --outDir dist --port 4173')).toMatch(/running process/);
    const keep = Object.fromEntries(decide(groups, {
      now, minAgeMs: HOUR, includeFailed: false,
      commandLines: ['node vite.js preview --outDir dist-e2e --port 4291'],
    }).map((d) => [d.group.name, d.keep]));
    expect(decide(findGroups(root), { now, minAgeMs: HOUR, includeFailed: true, commandLines: ['vite build --outDir dist-a.b'] })
      .find((d) => d.group.name === 'dist-a.b')?.keep).toMatch(/running process/);
    expect(keep['dist-e2e']).toMatch(/running process/);
    expect(keep['dist-e2e-ai']).toBeNull();
    expect(keep['dist-fresh']).toMatch(/min ago/);
    expect(keep['dist-failed']).toMatch(/failure trace/);
    expect(keep['dist-old']).toBeNull();
    expect(keep['dist-a.b']).toBeNull();
  });

  it('matches folder names only as whole path segments', () => {
    expect(mentions('x --outDir dist-e2e', 'dist-e2e')).toBe(true);
    expect(mentions('BAS_RELAY_DIR=C:\\r\\.bas-local\\e2e-dist-e2e\\', 'e2e-dist-e2e')).toBe(true);
    expect(mentions('x --outDir dist-e2e-ai', 'dist-e2e')).toBe(false);
  });

  it('removes a group whole or not at all', () => {
    const root = mkdtempSync(join(tmpdir(), 'bas-clean-'));
    temps.push(root);
    make(root, 'dist-x/assets');
    make(root, 'test-results-dist-x/run');
    mkdirSync(join(root, '.bas-local'));
    const trash = join(root, '.bas-local');
    // The second folder cannot be moved, so the first one, already renamed, must be put back untouched.
    expect(removeGroup([join(root, 'dist-x'), join(root, 'dist-missing')], trash)).toMatch(/busy: .*dist-missing/);
    expect(existsSync(join(root, 'dist-x', 'assets'))).toBe(true);
    expect(removeGroup([join(root, 'dist-x'), join(root, 'test-results-dist-x')], trash)).toBeNull();
    expect(existsSync(join(root, 'dist-x'))).toBe(false);
    expect(existsSync(join(root, 'test-results-dist-x'))).toBe(false);
  });
});

describe('E2E temporary output reporter', () => {
  const root = join(tmpdir(), 'bas-repo');
  const rel = (paths: string[]) => paths.map((p) => relative(root, p).replace(/\\/g, '/'));
  const run = { root, outDir: 'dist-e2e', outputDir: 'test-results-dist-e2e', relayDir: '.bas-local/e2e-dist-e2e' };

  it('deletes the whole run after a pass but keeps failure evidence', () => {
    expect(rel(temporaryOutputs(run, 'passed'))).toEqual(['dist-e2e', 'test-results-dist-e2e', '.bas-local/e2e-dist-e2e']);
    expect(rel(temporaryOutputs(run, 'failed'))).toEqual(['dist-e2e']);
    expect(rel(temporaryOutputs(run, 'interrupted'))).toEqual(['dist-e2e']);
  });

  it('never deletes the distribution build, the vault or folders outside the repository', () => {
    expect(rel(temporaryOutputs({ root, outDir: 'dist', outputDir: 'test-results', relayDir: '.bas-local/e2e-dist' }, 'passed')))
      .toEqual(['test-results', '.bas-local/e2e-dist']);
    expect(temporaryOutputs({ root, outDir: '../dist-x', outputDir: '../test-results-x', relayDir: '.bas-local' }, 'passed')).toEqual([]);
    expect(temporaryOutputs({ root, outDir: 'release', outputDir: 'reports', relayDir: 'custom/vault' }, 'passed')).toEqual([]);
  });
});
