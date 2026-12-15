import type { ReactNode } from 'react';
import { useI18n } from '../i18n/index.ts';

/**
 * Operating help (keys, zoom, drag) folded under "How to use": it is needed once, not on every visit.
 * The text stays in the DOM, so an `aria-describedby` that points at `id` still describes the control.
 */
export function HowTo({ id, className, testId, children }: { id?: string; className?: string; testId?: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <details className={`howto${className ? ` ${className}` : ''}`} data-testid={testId}>
      <summary>{t('ui.howto')}</summary>
      <div id={id} className="howto-body">{children}</div>
    </details>
  );
}
