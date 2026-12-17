import type { Lang, MessageKey } from '../../i18n/index.ts';
import { askWorkIqSections, type WorkIqProvider } from '../ai/relayClient.ts';
import { useAiSettings, workIqReady } from '../ai/settingsStore.ts';
import type { FillRetrieval, FillRetriever } from './dataFill.ts';
import { objectiveTarget } from './objectiveDraft.ts';

type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** What the Work IQ search found, as one line for the person reviewing the values. */
export function retrievalNotice(t: Translate, r: FillRetrieval): string {
  return [
    t(r.found ? 'dlv.fill.retrieval' : 'dlv.fill.retrievalNone', { searched: r.searched, found: r.found, evidence: r.evidence }),
    ...(r.failed ? [t('dlv.fill.retrievalFailed', { failed: r.failed, detail: r.error ?? '—' })] : []),
    ...(r.withheld ? [t('dlv.fill.retrievalWithheld', { withheld: r.withheld })] : []),
  ].join(' ');
}

/** FR-418: searches Microsoft 365 (Work IQ) for the missing values of this Project; null when Work IQ is not ready. */
export function fillRetriever(lang: Lang): FillRetriever | null {
  const target = objectiveTarget();
  const ai = useAiSettings.getState();
  if (!target || !workIqReady(ai)) return null;
  return (topics, signal) => askWorkIqSections({
    company: target.companyName, project: target.projectName, purpose: target.purpose || target.projectName, focus: target.focus,
    asOf: new Date().toISOString().slice(0, 10), lang, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    aspects: [], topics, provider: ai.provider as WorkIqProvider,
  }, signal);
}
