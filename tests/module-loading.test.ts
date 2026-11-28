import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, resolve, sep } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * D-60: a value import cycle (verify → companyAnchor → packImport → verify) made two E2E spec files fail to load, so
 * Playwright listed 0 of their tests and a full run stopped before running anything. Whether a cycle breaks depends
 * on which module is loaded first, so it went unnoticed in the app and in unit tests.
 */
const VALUE_IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\bfrom\s+)?['"](\.{1,2}\/[^'"]+)['"]/gm;

function graph(root: string): Map<string, string[]> {
  const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => normalize(join(root, f)));
  const known = new Set(files);
  return new Map(files.map((f) => [f, [...readFileSync(f, 'utf8').matchAll(VALUE_IMPORT)].map((m) => normalize(join(dirname(f), m[1]!))).filter((d) => known.has(d))]));
}

function cycles(g: Map<string, string[]>): string[][] {
  const found: string[][] = [];
  const state = new Map<string, 'open' | 'done'>();
  const stack: string[] = [];
  const visit = (n: string) => {
    state.set(n, 'open');
    stack.push(n);
    for (const d of g.get(n) ?? []) {
      if (state.get(d) === 'open') found.push([...stack.slice(stack.indexOf(d)), d]);
      else if (!state.has(d)) visit(d);
    }
    stack.pop();
    state.set(n, 'done');
  };
  for (const n of g.keys()) if (!state.has(n)) visit(n);
  return found;
}

describe('module loading (D-60)', () => {
  it('src has no value import cycle', () => {
    expect(cycles(graph('src')).map((c) => c.map((f) => f.replace(`src${sep}`, '')).join(' → '))).toEqual([]);
  });

  const e2eImports = [...new Set((readdirSync('e2e').filter((f) => f.endsWith('.ts')))
    .flatMap((f) => [...readFileSync(join('e2e', f), 'utf8').matchAll(/^import\s+(?!type\b)[^;]*?from\s+'(\.\.\/src\/[^']+)'/gm)].map((m) => m[1]!)))].sort();

  it('finds the source modules the E2E specs import', () => {
    expect(e2eImports.length).toBeGreaterThan(5);
  });

  it.each(e2eImports)('%s loads as the first module (as a Playwright worker loads a spec)', async (path) => {
    vi.resetModules();
    await expect(import(/* @vite-ignore */ resolve('e2e', path))).resolves.toBeDefined();
  });
});
