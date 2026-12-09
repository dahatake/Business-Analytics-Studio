import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { useSettings } from '../src/state/settings.ts';
import { SourceCitations } from '../src/ui/SourceCitations.tsx';

beforeEach(() => useSettings.setState({ lang: 'ja' }));
afterEach(cleanup);

it('opens distinct original mail, chat, meeting and file URLs without altering their identifiers', () => {
  const citations = [
    { title: 'Planning mail', url: 'https://outlook.office.com/mail/deeplink/read/A%2FB?x=1&y=2' },
    { title: 'Planning chat', url: 'https://teams.microsoft.com/l/message/19%3Athread/123?context=%7B%7D' },
    { title: 'Planning meeting', url: 'https://outlook.office.com/calendar/item/meeting' },
    { title: 'Planning file', url: 'https://contoso.sharepoint.com/Shared%20Documents/plan.docx' },
  ];
  render(<SourceCitations value={[...citations, citations[0]]} />);
  expect(screen.getAllByRole('link')).toHaveLength(4);
  for (const citation of citations) {
    const link = screen.getByRole('link', { name: citation.title });
    expect(link.getAttribute('href')).toBe(citation.url);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText(citation.url)).toBeDefined();
  }
});

it('explains unavailable, unsafe and unverified citations rather than inventing a link', () => {
  const { rerender } = render(<SourceCitations value={[]} />);
  expect(screen.getByRole('status').textContent).toContain('原本の URL は取得されていません');
  rerender(<SourceCitations value={[
    { title: 'Unsafe', url: 'javascript:alert(1)' },
    { title: 'Credentials', url: 'https://user:pass@example.com/' },
    { title: 'Insecure', url: 'http://example.com/' },
  ]} invalid={1} unverified={2} />);
  expect(screen.queryAllByRole('link')).toHaveLength(0);
  expect(screen.getByText('安全な URL または題名がない引用 4 件は表示できません。')).toBeDefined();
  expect(screen.getByText(/共有出典 2 件/)).toBeDefined();
  expect(screen.queryByText(/原本の URL は取得されていません/)).toBeNull();
});
