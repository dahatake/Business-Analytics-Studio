// README.md and users-guide/: every link, anchor and screenshot resolves, and every annotated screenshot is explained.
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { USER_GUIDE_SHOTS } from '../scripts/user-guide-screenshots.ts';

const ROOT = join(import.meta.dirname, '..');
const GUIDE = join(ROOT, 'users-guide');
const SHOTS = join(GUIDE, 'screenshots');
const DOCS = [
  join(ROOT, 'README.md'),
  ...readdirSync(GUIDE).filter((f) => f.endsWith('.md')).map((f) => join(GUIDE, f)),
  join(SHOTS, 'README.md'),
];
const read = (file: string) => readFileSync(file, 'utf8');
const withoutCode = (md: string) => md.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');

/** GitHub heading anchors: lower case, spaces to '-', punctuation removed, duplicates numbered. */
function anchors(md: string): Set<string> {
  const seen = new Map<string, number>();
  const out = new Set<string>();
  for (const [, text] of md.replace(/```[\s\S]*?```/g, '').matchAll(/^#{1,6}\s+(.+?)\s*#*$/gm)) {
    const base = (text ?? '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[`*_]/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .replace(/ /g, '-');
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.add(n === 0 ? base : `${base}-${n}`);
  }
  for (const [, id] of md.matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) out.add(id!.toLowerCase());
  return out;
}

function links(md: string): string[] {
  return [...withoutCode(md).matchAll(/!?\[[^\]]*\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g)].map((m) => m[1]!);
}

describe('users guide documents', () => {
  it('resolves every relative link, image and heading anchor', () => {
    const broken: string[] = [];
    for (const doc of DOCS) {
      for (const href of links(read(doc))) {
        if (/^[a-z][\w+.-]*:/i.test(href)) continue;
        const [path, hash] = href.split('#') as [string, string | undefined];
        const target = path ? resolve(dirname(doc), decodeURIComponent(path)) : doc;
        const where = `${relative(ROOT, doc)} → ${href}`;
        if (!existsSync(target)) { broken.push(`${where} (missing file)`); continue; }
        if (hash && target.endsWith('.md') && !anchors(read(target)).has(decodeURIComponent(hash).toLowerCase())) broken.push(`${where} (missing anchor)`);
      }
    }
    expect(broken).toEqual([]);
  });

  it('shows every screenshot in a chapter and lists it in the screenshot index', () => {
    const chapters = DOCS.filter((d) => d !== join(SHOTS, 'README.md')).map(read).join('\n');
    const index = read(join(SHOTS, 'README.md'));
    for (const png of readdirSync(SHOTS).filter((f) => f.endsWith('.png'))) {
      expect(chapters, png).toContain(`screenshots/${png}`);
      expect(index, png).toContain(`](${png})`);
    }
  });

  it('explains each number drawn on an annotated screenshot in a table right after the image', () => {
    const chapters = readdirSync(GUIDE).filter((f) => f.endsWith('.md')).map((f) => read(join(GUIDE, f)));
    for (const shot of USER_GUIDE_SHOTS) {
      const explained = chapters.some((md) => {
        const at = md.indexOf(`(screenshots/${shot})`);
        if (at < 0) return false;
        const after = md.slice(at);
        const next = after.indexOf('![');
        const section = next < 0 ? after : after.slice(0, next);
        const start = section.indexOf('| 番号 |');
        if (start < 0) return false;
        const numbers = [...section.slice(start).split(/\n\s*\n/)[0]!.matchAll(/^\s*\| (\d+) \|/gm)].map((m) => Number(m[1]));
        return numbers.length > 0 && numbers.every((n, i) => n === i + 1);
      });
      expect(explained, shot).toBe(true);
    }
  });
});
