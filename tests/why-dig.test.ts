import { describe, expect, it } from 'vitest';
import { samplePack } from '../src/data/sample.ts';
import { loadPack } from '../src/data/pack.ts';
import { demoAnalyses } from '../src/modules/project/analysis.ts';
import { emptyDeliverables, type AppCheckContext } from '../src/modules/project/deliverables.ts';
import { demoDiscussion } from '../src/modules/project/discussion.ts';
import { demoKpis } from '../src/modules/project/kpiOkr.ts';
import { demoStrategy } from '../src/modules/project/demoStrategy.ts';
import { demoUseCases } from '../src/modules/usecases/seed.ts';
import { addWhy, normalizeChains, type WhyChains } from '../src/modules/why/chains.ts';
import { citationExcerpt, citationKind, citationLocation, citationsOfAnswer, mergeCitations, normalizeCitations } from '../src/modules/why/citations.ts';
import { draftFromAnswers, draftText, parseDigDraft } from '../src/modules/why/dig.ts';
import { buildWhyGraph, nodeKey } from '../src/modules/why/graph.ts';
import { nextActions, stepOfNode } from '../src/modules/why/next.ts';
import { addNote, normalizeNotes, removeNote } from '../src/modules/why/notes.ts';

const pack = loadPack(samplePack);
const ctx = (): AppCheckContext => ({
  pack,
  discussion: demoDiscussion(),
  kpi: demoKpis(pack.pack),
  analysis: demoAnalyses(pack.pack),
  useCases: demoUseCases(),
  deliverables: emptyDeliverables(),
  today: '2026-11-09',
  strategy: demoStrategy(pack.pack),
  objectives: [{ id: 'obj-growth', text: '納期で選ばれる会社になる' }],
  projectObjectiveIds: ['obj-growth'],
});
const AT = '2026-11-09T09:00:00Z';
const graph = (chains: WhyChains = {}) => buildWhyGraph({ ctx: ctx(), chains, lang: 'ja', audience: 'internal' });
const MAIL = 'https://outlook.office.com/mail/id/AAMk123';
const DOC = 'https://contoso.sharepoint.com/sites/Sales/Shared%20Documents/%E6%9C%88%E6%AC%A1.docx';

describe('FR-414: the sources Copilot found', () => {
  it('names what a link opens and where it lives, so the reader recognises it', () => {
    expect(citationKind({ url: MAIL, title: 'Re: 納期' })).toBe('mail');
    expect(citationKind({ url: 'https://teams.microsoft.com/l/meetup-join/19%3a', title: '定例' })).toBe('meeting');
    expect(citationKind({ url: 'https://teams.microsoft.com/l/message/19%3a', title: 'chat' })).toBe('chat');
    expect(citationKind({ url: DOC, title: '月次' })).toBe('word');
    expect(citationKind({ url: 'https://contoso.sharepoint.com/:x:/r/sites/a/_layouts/15/Doc.aspx?file=Plan.xlsx', title: 'Plan' })).toBe('excel');
    expect(citationKind({ url: 'https://contoso.sharepoint.com/sites/a/SitePages/Home.aspx', title: 'Home' })).toBe('page');
    expect(citationKind({ url: 'https://example.com/report', title: 'deck.pptx' })).toBe('powerpoint');
    expect(citationKind({ url: 'not a url', title: 'x' })).toBe('web');
    expect(citationLocation({ url: MAIL })).toBe('Outlook');
    expect(citationLocation({ url: DOC })).toBe('SharePoint · Sales');
    expect(citationLocation({ url: 'https://contoso-my.sharepoint.com/personal/a/b.docx' })).toBe('OneDrive');
    expect(citationLocation({ url: 'https://www.example.com/x' })).toBe('example.com');
  });

  it('quotes only the sentence tied to a source, including a marker written after the full stop', () => {
    const answer = '受注から出荷まで平均 12 日かかっている。[1] 月末に依頼が集中する[2]。人手で日程を組んでいる。';
    expect(citationExcerpt(answer, { url: MAIL, title: 'Re: 納期' }, 1)).toBe('受注から出荷まで平均 12 日かかっている。');
    expect(citationExcerpt(answer, { url: DOC, title: '月次' }, 2)).toBe('月末に依頼が集中する。');
    expect(citationExcerpt(answer, { url: DOC, title: '月次' }, 3)).toBe('');
    expect(citationExcerpt('詳しくは 月次報告書 を参照。別の話。', { url: DOC, title: '月次報告書.docx' }, 9)).toBe('詳しくは 月次報告書 を参照。');
  });

  it('keeps https sources only and carries the time found and the label from the answer', () => {
    const cites = citationsOfAnswer({
      answer: '月末に集中する[1]。', citations: [{ title: 'Re: 納期', url: MAIL }, { title: 'bad', url: 'http://x.test' }],
      fetchedAt: AT, sensitivity: 'General',
    });
    expect(cites).toEqual([{ title: 'Re: 納期', url: MAIL, excerpt: '月末に集中する。', fetchedAt: AT, sensitivity: 'General' }]);
    expect(normalizeCitations([{ title: 'x', url: 'javascript:alert(1)' }, 'junk', { title: 'ok', url: DOC }]).map((c) => c.url)).toEqual([DOC]);
    expect(mergeCitations([{ title: 'a', url: MAIL }], [{ title: 'b', url: MAIL }, { title: 'c', url: DOC }]).map((c) => c.title)).toEqual(['a', 'c']);
  });
});

describe('FR-414: notes about an item', () => {
  it('treats a Copilot "fact" without a source as an idea, and keeps people\'s notes as written', () => {
    let notes = addNote({}, 'cause:x', { text: '月末に集中する', kind: 'fact', origin: 'copilot', citations: [] }, AT);
    notes = addNote(notes, 'cause:x', { text: '田中さんが言っていた', kind: 'heard', origin: 'person', citations: [] }, AT);
    notes = addNote(notes, 'cause:x', { text: '平均 12 日', kind: 'fact', origin: 'copilot', citations: [{ title: 'm', url: MAIL }] }, AT);
    expect(notes['cause:x']!.map((n) => n.kind)).toEqual(['idea', 'heard', 'fact']);
    const id = notes['cause:x']![1]!.id;
    expect(removeNote(notes, 'cause:x', id)['cause:x']!.map((n) => n.text)).toEqual(['月末に集中する', '平均 12 日']);
  });

  it('reads back a stored or imported file safely', () => {
    const notes = normalizeNotes({
      'cause:x': [
        { id: 'a', text: 'x'.repeat(3000), kind: 'fact', origin: 'person', citations: [], at: AT },
        { id: 'b', text: '', kind: 'fact', origin: 'person', citations: [], at: AT },
        { id: 'c', text: 'ok', kind: 'fact', origin: 'copilot', citations: [{ title: 't', url: 'http://x' }], at: AT },
        { id: 'd', text: 'ok', kind: 'nope', origin: 'person', citations: [], at: AT },
      ],
      junk: 'no',
    });
    expect(notes['cause:x']!.map((n) => n.id)).toEqual(['a', 'c']);
    expect(notes['cause:x']![0]!.text.length).toBe(2000);
    expect(notes['cause:x']![1]!.citations).toEqual([]);
    expect(notes['cause:x']![1]!.kind).toBe('idea');
    expect(notes.junk).toBeUndefined();
  });
});

describe('FR-414: the draft Copilot writes', () => {
  it('moves a fact without a valid source number to the unknowns and drops numbers that do not exist', () => {
    const d = parseDigDraft({
      summary: '月末に集中している。',
      facts: [{ text: '平均 12 日', sources: [1, 7] }, { text: '人手で組んでいる', sources: [] }, { text: '残業が多い', sources: ['9'] }],
      whys: [{ text: '日程の組み方が決まっていない', sources: [2] }],
      unknowns: ['誰が決めるか'],
    }, 2, (t) => `${t}（未確認）`);
    expect(d.facts).toEqual([{ text: '平均 12 日', sources: [1] }]);
    expect(d.unknowns).toEqual(['人手で組んでいる（未確認）', '残業が多い（未確認）', '誰が決めるか']);
    expect(d.whys).toEqual([{ text: '日程の組み方が決まっていない', sources: [2] }]);
    expect(parseDigDraft('not json', 2, (t) => t)).toEqual({ summary: '', facts: [], whys: [], unknowns: [] });
  });

  it('without the AI, uses each search answer that has sources as a fact', () => {
    const d = draftFromAnswers([{ answer: '月末に集中する。', numbers: [1] }, { answer: 'なし', numbers: [] }]);
    expect(d.facts).toEqual([{ text: '月末に集中する。', sources: [1] }]);
  });

  it('copies as text with the numbered sources it used', () => {
    const text = draftText(
      { summary: 'まとめ', facts: [{ text: '平均 12 日', sources: [2] }], whys: [], unknowns: ['誰が'] },
      [{ title: 'a', url: MAIL }, { title: '月次', url: DOC }],
      { facts: '事実', whys: 'なぜ', unknowns: '不明', sources: '情報源' },
    );
    expect(text).toBe(['まとめ', '', '事実', '- 平均 12 日 [2]', '', '不明', '- 誰が', '', '情報源', `[2] 月次 ${DOC}`].join('\n'));
  });
});

describe('FR-414: what to do next', () => {
  const issue = nodeKey('issue', 'issue-lead-time');

  it('asks for the "why?" first, then the step, its deliverable and the final deliverable', () => {
    const g = graph();
    const node = g.nodes.get(issue)!;
    expect(stepOfNode(g, node)).toBe('asis');
    const ids = nextActions(g, node, {}, 'internal').map((a) => a.id);
    expect(ids[0]).toBe('writeWhy');
    expect(ids.slice(-3)).toEqual(['step', 'deliverable', 'final']);
    const external = nextActions(g, node, {}, 'external');
    expect(external.map((a) => a.id)).toEqual(['step', 'deliverable', 'final']);
    expect(external[1]!.href).toContain('step=asis');
  });

  it('counts the open hypotheses once a "why?" is written, and stops asking for sources once a note cites one', () => {
    const chains = addWhy({}, issue, '日程を人手で組んでいる', AT, [{ title: 'm', url: MAIL }]);
    expect(normalizeChains(chains)[issue]![0]!.citations).toEqual([{ title: 'm', url: MAIL }]);
    const g = graph(chains);
    const node = g.nodes.get(issue)!;
    const acts = nextActions(g, node, {}, 'internal');
    expect(acts.find((a) => a.id === 'writeWhy')).toBeUndefined();
    expect(acts.find((a) => a.id === 'confirm')?.count).toBe(1);
    const cited = addNote({}, issue, { text: '平均 12 日', kind: 'fact', origin: 'person', citations: [{ title: 'm', url: MAIL }] }, AT);
    expect(nextActions(g, node, cited, 'internal').some((a) => a.id === 'research')).toBe(false);
  });
});
