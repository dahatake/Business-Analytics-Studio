import { useEffect, useRef } from 'react';
import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle } from '@fluentui/react-components';
import { useI18n } from '../i18n/index.ts';
import { hrefFor, useRoute } from '../state/router.ts';
import { closeSettings, openSettings, useSettingsDialog } from '../modules/ai/uiStore.ts';
import { SettingsTabs } from './SettingsTabs.tsx';
import '../modules/ai/ai.css';

/**
 * The settings as a dialog, so the launch screen (before a project is chosen) and the pack generator (unsaved input)
 * keep their state while settings are changed. It shows the same tabs as the /settings screen.
 */
export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog open={open} onOpenChange={(_, d) => { if (!d.open) onClose(); }}>
      <DialogSurface
        className="ai-settings-dialog settings-dialog form-surface"
        data-testid="ai-settings-dialog"
      >
        <DialogBody>
          <DialogTitle>{t('settings.title')}</DialogTitle>
          <DialogContent>
            <SettingsTabs />
          </DialogContent>
          <DialogActions>
            <Button appearance="primary" onClick={onClose} data-testid="ai-settings-dialog-close">{t('ai.dialog.close')}</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

/** A bookmark of the former /ai-settings screen opens the AI tab over Home. Returns whether it redirected. */
export function redirectLegacySettingsRoute(path: string): boolean {
  if (path !== '/ai-settings') return false;
  openSettings('ai');
  window.location.replace(hrefFor('/home'));
  return true;
}

/**
 * Mounted once by the App, at every start-up stage. Moving to another route closes it; on the /settings screen the
 * same tabs are shown inline, so the dialog stays closed there. Start-up resolves /ai-settings before the first
 * render (one render of Home with the dialog, not a second full render after it); this host handles later visits.
 */
export function SettingsDialogHost() {
  const open = useSettingsDialog((s) => s.open);
  const path = useRoute().path;
  const previous = useRef<string | null>(null);
  useEffect(() => {
    const from = previous.current;
    previous.current = path;
    if (redirectLegacySettingsRoute(path)) return;
    // Only a real move closes it: not the first mount, and not the redirect from /ai-settings itself.
    if (from !== null && from !== '/ai-settings') closeSettings();
  }, [path]);
  return <SettingsDialog open={open && path !== '/settings'} onClose={closeSettings} />;
}
