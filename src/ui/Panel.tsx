import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button, Popover, PopoverSurface, PopoverTrigger, PortalMountNodeProvider, Text } from '@fluentui/react-components';
import { FullScreenMaximize16Regular, FullScreenMinimize16Regular, Info16Regular } from '@fluentui/react-icons';
import { useI18n, type MessageKey } from '../i18n/index.ts';

export function PageHeader({ title, leading, subtitle, actions }: { title: string; leading?: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <h1 className="page-title">{leading && <span className="page-title-leading" aria-hidden="true">{leading}</span>}{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

/** F-3.3.2: every visual states why it was chosen for this data. */
export function Rationale({ text, label = 'visual.why' }: { text: MessageKey; label?: MessageKey }) {
  const { t } = useI18n();
  return (
    <Popover withArrow positioning="below-end">
      <PopoverTrigger disableButtonEnhancement>
        <Button size="small" appearance="subtle" icon={<Info16Regular />}>
          <span className="rationale-label">{t(label)}</span>
        </Button>
      </PopoverTrigger>
      <PopoverSurface className="rationale-surface" aria-label={t(label)}>
        <Text>{t(text)}</Text>
      </PopoverSurface>
    </Popover>
  );
}

const TABBABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="tooltip"], [role="menu"], [role="listbox"], .fui-PopoverSurface';

/**
 * Full screen for one panel: it covers the window (not the browser's Fullscreen API, so Fluent popovers,
 * dialogs and detail cards keep working). Esc returns to the normal view only after any open popover,
 * tooltip or hover card inside the panel has taken its own Esc.
 */
function usePanelFullscreen(enabled: boolean) {
  const ref = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [full, setFull] = useState(false);
  const wasFull = useRef(false);

  useEffect(() => {
    if (!full) {
      if (wasFull.current) toggleRef.current?.focus();
      wasFull.current = false;
      return;
    }
    wasFull.current = true;
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    root.classList.add('has-fullscreen-panel');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        const target = e.target instanceof Element ? e.target : null;
        const owner = target?.closest(OVERLAY);
        if (owner && owner !== el) return;
        if ([...el.querySelectorAll(OVERLAY)].some((o) => o !== el)) return;
        e.preventDefault();
        setFull(false);
        return;
      }
      if (e.key !== 'Tab') return;
      // The rest of the app is covered: keep keyboard focus inside the panel (WCAG 2.4.3).
      const items = [...el.querySelectorAll<HTMLElement>(TABBABLE)].filter((n) => n.offsetParent !== null || n === document.activeElement);
      if (!items.length) return;
      const first = items[0]!, last = items[items.length - 1]!;
      const active = document.activeElement;
      if (!el.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      root.classList.remove('has-fullscreen-panel');
    };
  }, [full]);

  return { ref, toggleRef, full: enabled && full, toggle: () => setFull((f) => !f) };
}

export function Panel({ title, rationale, note, actions, children, className, testId, id: targetId, expandable = false }: {
  title: string;
  rationale?: MessageKey;
  /** How the panel is computed or used: kept out of the body so the data comes first. */
  note?: MessageKey;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  testId?: string;
  id?: string;
  /** Adds a "Full screen" button; Esc or the same button returns to the normal view. */
  expandable?: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  const { ref, toggleRef, full, toggle } = usePanelFullscreen(expandable);
  return (
    <section
      ref={ref}
      id={targetId}
      tabIndex={targetId ? -1 : undefined}
      className={`panel ${className ?? ''} ${full ? 'is-fullscreen' : ''}`}
      aria-labelledby={id}
      data-testid={testId}
      data-fullscreen={expandable ? String(full) : undefined}
      role={full ? 'dialog' : undefined}
      aria-modal={full ? true : undefined}
    >
      <PortalMountNodeProvider value={full ? ref.current ?? undefined : undefined}>
        <div className="panel-header">
          <h2 id={id} className="panel-title">{title}</h2>
          <div className="panel-actions">
            {actions}
            {note && <Rationale text={note} label="panel.about" />}
            {rationale && <Rationale text={rationale} />}
            {expandable && (
              <Button
                ref={toggleRef}
                size="small"
                appearance={full ? 'primary' : 'subtle'}
                icon={full ? <FullScreenMinimize16Regular /> : <FullScreenMaximize16Regular />}
                aria-pressed={full}
                onClick={toggle}
                data-testid={testId ? `${testId}-fullscreen` : undefined}
              >
                {t(full ? 'panel.fullscreen.exit' : 'panel.fullscreen.enter')}
              </Button>
            )}
          </div>
        </div>
        <div className="panel-body">{children}</div>
      </PortalMountNodeProvider>
    </section>
  );
}
