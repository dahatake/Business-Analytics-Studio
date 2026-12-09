import { readWorkIqCitations } from '../data/workIqSources.ts';
import { useI18n } from '../i18n/index.ts';

export function SourceCitations({ value, invalid = 0, unverified = 0 }: {
  value: unknown;
  invalid?: number;
  unverified?: number;
}) {
  const { t } = useI18n();
  const read = readWorkIqCitations(value);
  const invalidCount = invalid + read.invalid;
  return (
    <section className="detail-card-citations" aria-label={t('card.workIqCitations')}>
      <h3>{t('card.workIqCitations')}</h3>
      <p className="muted">{t('card.citationsScope')}</p>
      {read.citations.length > 0 && (
        <ul>
          {read.citations.map((citation) => (
            <li key={citation.url}>
              <a href={citation.url} target="_blank" rel="noopener noreferrer">{citation.title}</a>
              <span>{citation.url}</span>
            </li>
          ))}
        </ul>
      )}
      {read.citations.length === 0 && invalidCount === 0 && unverified === 0 && <p role="status">{t('card.noCitations')}</p>}
      {invalidCount > 0 && <p role="status">{t('card.invalidCitations', { count: invalidCount })}</p>}
      {unverified > 0 && <p role="status">{t('card.unverifiedCitations', { count: unverified })}</p>}
    </section>
  );
}
