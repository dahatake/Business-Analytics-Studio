import { useId } from 'react';
import { Label, Radio, RadioGroup } from '@fluentui/react-components';
import { useI18n } from '../../i18n/index.ts';
import type { DraftMode } from './deliverableDraft.ts';

/** D-68: the choice between drafting only what is missing and redrafting everything. */
export function DraftModeChoice({ mode, onChange, disabled, testId }: { mode: DraftMode; onChange: (mode: DraftMode) => void; disabled?: boolean; testId: string }) {
  const { t } = useI18n();
  const id = useId();
  return (
    <RadioGroup value={mode} disabled={disabled} aria-labelledby={id} data-testid={testId}
      onChange={(_, d) => { if (d.value === 'diff' || d.value === 'full') onChange(d.value); }}>
      <Label id={id}>{t('dlv.mode.label')}</Label>
      <Radio value="diff" label={t('dlv.mode.diff')} data-testid={`${testId}-diff`} />
      <Radio value="full" label={t('dlv.mode.full')} data-testid={`${testId}-full`} />
    </RadioGroup>
  );
}
