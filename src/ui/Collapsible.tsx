import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { ChevronDown20Regular } from '@fluentui/react-icons';

/** The toggle shared by the outcomes bar and the to-do band: one look, and the open state shown by fill, chevron direction and label. */
export function CollapseToggle({ open, controls, label, onToggle, testId, className, children }: {
  open: boolean;
  controls: string;
  label: string;
  onToggle: () => void;
  testId: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Button
      appearance="secondary"
      className={`collapse-toggle${className ? ` ${className}` : ''}`}
      icon={<span className="collapse-toggle-chip" aria-hidden><ChevronDown20Regular className="collapse-toggle-icon" /></span>}
      aria-expanded={open}
      aria-controls={controls}
      data-open={open}
      onClick={onToggle}
      data-testid={testId}
    >
      {label}
      {children}
    </Button>
  );
}

/** The panel unfolded by a CollapseToggle: the row grows from 0fr to 1fr, then `.collapse-item` children rise in one by one. */
export function CollapsePanel({ id, open, label, testId, className, children }: {
  id: string;
  open: boolean;
  label: string;
  testId?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      id={id}
      className={`collapse-panel${className ? ` ${className}` : ''}`}
      data-open={open}
      data-testid={testId}
      role="region"
      aria-label={label}
      inert={!open}
    >
      <div className="collapse-panel-inner">{children}</div>
    </div>
  );
}
