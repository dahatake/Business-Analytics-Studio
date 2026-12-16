import { Button } from '@fluentui/react-components';
import { ArrowRight16Regular, Sparkle16Regular } from '@fluentui/react-icons';
import { useI18n } from '../../i18n/index.ts';
import { PlainText } from '../../ui/PlainText.tsx';
import type { NextAction } from './next.ts';

/**
 * FR-414: the next steps from the item in focus, in working order, each saying where it leads (the why ladder, the
 * step screen, the step's deliverable, the final deliverable). `onResearch` opens the dig-in window.
 */
export function NextActions({ actions, onResearch, testId = 'why-next' }: { actions: readonly NextAction[]; onResearch?: () => void; testId?: string }) {
  const { t } = useI18n();
  const shown = actions.filter((a) => a.id !== 'research' || onResearch);
  if (!shown.length) return null;
  return (
    <nav className="why-next" aria-label={t('why.next.title')} data-testid={testId}>
      <h3 className="why-next-title">{t('why.next.title')}</h3>
      <ol className="why-next-list">
        {shown.map((a) => {
          const params = { step: a.step ? t(`proj.step.${a.step}`) : '', n: a.count ?? 0 };
          const label = t(`why.next.${a.id}`, params);
          return (
            <li key={a.id} className={`why-next-item is-${a.id}`} data-action={a.id}>
              {a.id === 'research'
                ? <Button size="small" appearance="primary" icon={<Sparkle16Regular />} onClick={onResearch}>{label}</Button>
                : <a className="why-next-link" href={a.href}><ArrowRight16Regular aria-hidden="true" /> {label}</a>}
              <small className="why-next-why"><PlainText text={t(`why.next.${a.id}Why`, params)} /></small>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
