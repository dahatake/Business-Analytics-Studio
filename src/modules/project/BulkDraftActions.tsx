import { Button } from '@fluentui/react-components';
import { useI18n } from '../../i18n/index.ts';
import { useProjTransient } from './stores.ts';

/** Leads from one task's "Resolve with Copilot" to the all-task flow: draft everything, review and edit, approve together. */
export function BulkDraftActions({ busy }: { busy: boolean }) {
  const { t } = useI18n();
  const close = useProjTransient((s) => s.closeResolution);
  const openBatchDraft = useProjTransient((s) => s.openBatchDraft);
  const openApproveAll = useProjTransient((s) => s.openApproveAll);
  const go = (open: () => void) => () => { close(); open(); };
  return (
    <>
      <Button disabled={busy} onClick={go(openBatchDraft)} data-testid="dlv-resolve-bulk-draft">{t('dlv.resolve.bulk.draft')}</Button>
      <Button disabled={busy} onClick={go(openApproveAll)} data-testid="dlv-resolve-bulk-approve">{t('dlv.resolve.bulk.approve')}</Button>
    </>
  );
}
