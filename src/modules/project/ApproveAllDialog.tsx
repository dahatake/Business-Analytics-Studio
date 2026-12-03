import { useState } from 'react';
import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle } from '@fluentui/react-components';
import { useI18n, type MessageKey } from '../../i18n/index.ts';
import { useSettings } from '../../state/settings.ts';
import { ApproveAllError, approveAllDrafts, DRAFT_KINDS, planApproveAll, type ApprovalPlan, type ApprovalResult, type SkippedDraft } from './approveAllDrafts.ts';
import { useProjTransient } from './stores.ts';

const kindKey = (kind: string) => `dlv.approveAll.kind.${kind}` as MessageKey;
const reasonKey = (reason: string) => `dlv.approveAll.reason.${reason}` as MessageKey;

/** Reasons with their counts, e.g. "out of date (2), different language (1)". */
function reasonSummary(t: ReturnType<typeof useI18n>['t'], skipped: SkippedDraft[]): string {
  const counts = new Map<string, number>();
  for (const s of skipped) counts.set(s.reason, (counts.get(s.reason) ?? 0) + 1);
  return [...counts].map(([reason, n]) => t('dlv.approveAll.reasonCount', { reason: t(reasonKey(reason)), n })).join(t('dlv.approveAll.separator'));
}

/** D-70: one confirmation listing every draft of the current audience — what will be approved and what stays a draft and why. */
export function ApproveAllDialog() {
  const { t, lang } = useI18n();
  const audience = useSettings((s) => s.audience);
  const close = useProjTransient((s) => s.closeApproveAll);
  const [plan, setPlan] = useState<ApprovalPlan>(() => planApproveAll(audience, lang));
  const [result, setResult] = useState<ApprovalResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = plan.items.length;
  const shown = result ? result.skipped : plan.skipped;
  const approve = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await approveAllDrafts(plan));
    } catch (e) {
      setError(e instanceof ApproveAllError ? t(`dlv.approveAll.error.${e.code}`) : t('dlv.approveAll.error.other', { detail: e instanceof Error ? e.message : String(e) }));
    } finally {
      setPlan(planApproveAll(audience, lang));
      setBusy(false);
    }
  };
  const totalApproved = result ? Object.values(result.approved).reduce((a, b) => a + b, 0) : 0;
  return (
    <Dialog open onOpenChange={(_, d) => { if (!d.open && !busy) close(); }}>
      <DialogSurface className="dlv-draft-surface dlv-batch-surface" data-testid="dlv-approve-all">
        <DialogBody>
          <DialogTitle>{t('dlv.approveAll.title')}</DialogTitle>
          <DialogContent tabIndex={0}>
            <p>{t(audience === 'internal' ? 'dlv.approveAll.introInternal' : 'dlv.approveAll.introExternal')}</p>
            <p>{t('dlv.approveAll.rules')}</p>
            {error && <p role="alert" data-testid="dlv-approve-all-error">{error}</p>}
            {result && (
              <div role="status" data-testid="dlv-approve-all-result">
                <p>{t('dlv.approveAll.done', { n: totalApproved, skipped: result.skipped.length })}</p>
                <p data-testid="dlv-approve-all-progress">{t('dlv.approveAll.progress', { before: result.doneBefore, after: result.doneAfter })}</p>
                {result.keptHuman > 0 && <p>{t('dlv.approveAll.keptHuman', { n: result.keptHuman })}</p>}
                {result.briefsOutdated > 0 && <p>{t('dlv.approveAll.briefsOutdated', { n: result.briefsOutdated })}</p>}
              </div>
            )}
            <table className="dlv-approve-all-table" data-testid="dlv-approve-all-table">
              <caption>{t(result ? 'dlv.approveAll.resultCaption' : 'dlv.approveAll.planCaption')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('dlv.approveAll.col.kind')}</th>
                  <th scope="col">{t(result ? 'dlv.approveAll.col.approved' : 'dlv.approveAll.col.ready')}</th>
                  <th scope="col">{t('dlv.approveAll.col.skipped')}</th>
                </tr>
              </thead>
              <tbody>
                {DRAFT_KINDS.map((kind) => {
                  const count = result ? result.approved[kind] : plan.items.filter((i) => i.kind === kind).length;
                  const skipped = shown.filter((s) => s.kind === kind);
                  if (!count && !skipped.length) return null;
                  return (
                    <tr key={kind} data-testid={`dlv-approve-all-row-${kind}`}>
                      <th scope="row">{t(kindKey(kind))}</th>
                      <td data-testid={`dlv-approve-all-count-${kind}`}>{count}</td>
                      <td>{skipped.length ? t('dlv.approveAll.skippedCell', { n: skipped.length, reasons: reasonSummary(t, skipped) }) : t('dlv.approveAll.none')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!result && !ready && !plan.skipped.length && <p data-testid="dlv-approve-all-empty">{t('dlv.approveAll.empty')}</p>}
          </DialogContent>
          <DialogActions>
            {!result && (
              <Button appearance="primary" disabled={busy || !ready} onClick={() => void approve()} data-testid="dlv-approve-all-confirm">
                {t('dlv.approveAll.confirm', { n: ready })}
              </Button>
            )}
            <Button disabled={busy} onClick={close} data-testid="dlv-approve-all-close">{t('dlv.td.close')}</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
