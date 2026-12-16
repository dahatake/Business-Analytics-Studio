import { useState, type ReactNode } from 'react';
import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle } from '@fluentui/react-components';
import { ArrowDownload20Regular } from '@fluentui/react-icons';
import { useI18n } from '../../i18n/index.ts';
import { bindDecisionReport } from './reportInteractions.js';

export function ArtifactPreview({ title, children, onClose, onSave, busy, status, testId }: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  onSave: () => void;
  busy?: boolean;
  status?: string;
  testId: string;
}) {
  const { t } = useI18n();
  return (
    <Dialog open onOpenChange={(_, d) => { if (!d.open) onClose(); }}>
      <DialogSurface className="form-surface dlv-preview" data-testid={testId}>
        <DialogBody>
          <DialogTitle>{title}</DialogTitle>
          <DialogContent>
            <p className="muted">{t('dlv.preview.note')}</p>
            {children}
          </DialogContent>
          <DialogActions>
            {status && <span role="status">{status}</span>}
            <Button onClick={onClose}>{t('dlv.preview.close')}</Button>
            <Button appearance="primary" icon={<ArrowDownload20Regular />} disabled={busy} onClick={onSave}>{t('dlv.preview.save')}</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

export function ReportPreview({ html, title, onClose }: { html: string; title: string; onClose: () => void }) {
  const { t } = useI18n();
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  return (
    <>
      <p className="muted">{t('dlv.preview.reportNote')}</p>
      {state === 'loading' && <p role="status">{t('dlv.preview.loading')}</p>}
      {state === 'error' && <p role="alert">{t('dlv.preview.failed')}</p>}
      <iframe className="dlv-preview-frame" title={title} srcDoc={html} sandbox="allow-same-origin" referrerPolicy="no-referrer"
        data-testid="dlv-preview-frame" onLoad={({ currentTarget }) => {
          // The frame cannot execute scripts. Bind only the app's report controls from outside it.
          const doc = currentTarget.contentDocument;
          if (!doc || !bindDecisionReport(doc)) {
            setState('error');
            return;
          }
          doc.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') onClose();
          });
          for (const link of doc.querySelectorAll('a[href^="#"]')) {
            link.addEventListener('click', (event) => {
              event.preventDefault();
              const target = doc.getElementById(link.getAttribute('href')?.slice(1) ?? '');
              if (!target) return;
              for (let detail = target.closest('details'); detail; detail = detail.parentElement?.closest('details') ?? null) {
                detail.open = true;
              }
              target.tabIndex = -1;
              target.focus({ preventScroll: true });
              target.scrollIntoView();
            });
          }
          setState('ready');
        }} />
    </>
  );
}
