import { describe, expect, it } from 'vitest';
import { dictionaries } from '../src/i18n/core.ts';
import { glossaryMarkdown, INTERNAL_ID, unplainTerms } from '../src/i18n/plainTerms.ts';
import { reportRequirementsMarkdown } from '../src/modules/project/reportRequirements.ts';

const ja = Object.entries(dictionaries.ja as Record<string, string>);

describe('plain Japanese on screen', () => {
  it('leads every specialist term with plain words', () => {
    const bad = ja.flatMap(([key, text]) => unplainTerms(text).map((t) => `${key}: ${t.term}`));
    expect(bad).toEqual([]);
  });

  it('never shows internal requirement ids or repository paths', () => {
    expect(ja.filter(([, text]) => INTERNAL_ID.test(text) || text.includes('docs/')).map(([key]) => key)).toEqual([]);
  });
});

describe('deliverable glossary', () => {
  it('explains only the terms the document uses, and only in Japanese', () => {
    const text = '正味のもうけ（NPV）は 3 億円。元が取れるまで（回収期間）2 年。';
    const glossary = glossaryMarkdown(text, 'ja');
    expect(glossary).toContain('## 用語の説明');
    expect(glossary).toContain('**NPV**');
    expect(glossary).toContain('**回収期間**');
    expect(glossary).not.toContain('**IRR**');
    expect(glossaryMarkdown(text, 'en')).toBe('');
    expect(glossaryMarkdown('用語なし', 'ja')).toBe('');
  });

  it('is appended to an exported Japanese requirements document', () => {
    const md = reportRequirementsMarkdown({
      title: 'テスト — ソフトウェア要求定義書（草案）',
      sections: [{ id: 'purpose', title: '目的', body: '正味のもうけ（NPV）を確かめる。' }],
    } as never);
    expect(md).toMatch(/## 用語の説明\n\n- \*\*NPV\*\*/);
  });
});
