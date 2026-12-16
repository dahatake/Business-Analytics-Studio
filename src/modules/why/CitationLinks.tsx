import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentType } from 'react';
import {
  CalendarLtr16Regular, Chat16Regular, Document16Regular, DocumentPdf16Regular, DocumentText16Regular, Globe16Regular,
  Mail16Regular, Notebook16Regular, Open12Regular, SlideText16Regular, Table16Regular,
} from '@fluentui/react-icons';
import { useI18n } from '../../i18n/index.ts';
import { citationKind, citationLocation, type CitationKind, type WhyCitation } from './citations.ts';

const ICON: Record<CitationKind, ComponentType> = {
  mail: Mail16Regular, meeting: CalendarLtr16Regular, chat: Chat16Regular, word: DocumentText16Regular,
  excel: Table16Regular, powerpoint: SlideText16Regular, pdf: DocumentPdf16Regular, onenote: Notebook16Regular,
  page: Globe16Regular, file: Document16Regular, web: Globe16Regular,
};

const CLOSE_DELAY_MS = 200;

/** fmt.date takes a calendar day; Work IQ stamps a full ISO time, read here as the Japan-time day. */
function foundDay(at: string | undefined): string | null {
  if (!at) return null;
  const ms = Date.parse(at);
  if (Number.isNaN(ms)) return null;
  return new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * FR-414: numbered links to the sources Copilot found. Hovering or focusing one shows a card like Microsoft 365
 * Copilot's: what it is (mail, meeting, file …), where it lives, its title and the words of the answer that rest on
 * it, so the reader can recognise it before opening it. The card stays while hovered and Esc closes it (WCAG 1.4.13).
 */
export function CitationLinks({ citations, start = 1, testId = 'why-cite' }: { citations: readonly WhyCitation[]; start?: number; testId?: string }) {
  if (!citations.length) return null;
  return (
    <ol className="why-cite-list" start={start} data-testid={testId}>
      {citations.map((c, i) => <CitationLink key={c.url} citation={c} n={start + i} />)}
    </ol>
  );
}

/** `inline`: only the number, inside a sentence (the claim it backs); the card is the same. */
export function CitationLink({ citation, n, inline = false }: { citation: WhyCitation; n: number; inline?: boolean }) {
  const { t, fmt } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const card = useRef<HTMLDivElement>(null);
  const Wrap = inline ? 'span' : 'li';
  const kind = citationKind(citation);
  const Icon = ICON[kind];
  const where = citationLocation(citation);
  const found = foundDay(citation.fetchedAt);
  const show = () => { window.clearTimeout(timer.current); setOpen(true); };
  const hide = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(false), CLOSE_DELAY_MS); };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Esc closes only the card, not the dialog around it.
      e.stopPropagation();
      e.preventDefault();
      setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !card.current) return;
    const box = card.current.getBoundingClientRect();
    const scroller = card.current.closest('.why-dig-body')?.getBoundingClientRect();
    const bottom = Math.min(window.innerHeight, scroller?.bottom ?? Infinity);
    setAbove(box.bottom > bottom && box.height < box.top);
  }, [open]);
  return (
    <Wrap className={`why-cite ${inline ? 'is-inline' : ''}`} onPointerEnter={show} onPointerLeave={hide}>
      <a
        className={`why-cite-link is-${kind}`}
        href={citation.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-describedby={open ? id : undefined}
        onFocus={show}
        onBlur={hide}
        data-testid="why-cite-link"
        data-kind={kind}
      >
        <span className="why-cite-n" aria-hidden="true">{n}</span>
        {!inline && <span className="why-cite-icon" aria-hidden="true"><Icon /></span>}
        {!inline && <span className="why-cite-title">{citation.title}</span>}
        <span className="visually-hidden">{`${inline ? `${citation.title} ` : ''}${t(`why.cite.kind.${kind}`)} ${t('why.cite.newTab')}`}</span>
      </a>
      {open && (
        <div ref={card} id={id} role="tooltip" className={`why-cite-card ${above ? 'is-above' : ''}`} data-testid="why-cite-card">
          <p className="why-cite-card-head">
            <span className="why-cite-icon" aria-hidden="true"><Icon /></span>
            <span>{t(`why.cite.kind.${kind}`)}</span>
            {where && <span className="why-cite-where">{where}</span>}
          </p>
          <p className="why-cite-card-title">{citation.title}</p>
          <p className="why-cite-card-excerpt">{citation.excerpt ? `“${citation.excerpt}”` : t('why.cite.noExcerpt')}</p>
          <p className="why-cite-card-meta">
            {found && <span>{t('why.cite.found', { date: fmt.date(found) })}</span>}
            {citation.sensitivity && <span className="why-cite-label">{t('why.cite.label', { label: citation.sensitivity })}</span>}
          </p>
          <p className="why-cite-card-open"><Open12Regular aria-hidden="true" /> {t('why.cite.open')}</p>
        </div>
      )}
    </Wrap>
  );
}
