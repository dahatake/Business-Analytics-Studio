import { useId, useState } from 'react';
import { Label, MessageBar, MessageBarBody, Radio, RadioGroup } from '@fluentui/react-components';
import { loaded } from '../../data/pack.ts';
import { useI18n, type MessageKey } from '../../i18n/index.ts';
import { PageHeader, Panel } from '../../ui/Panel.tsx';
import { BRAND_TONES, type BrandTone } from './brand.ts';
import { useBrandOverride, useResolvedBrand } from './theme.ts';
import './ops.css';

function TonePanel() {
  const { t } = useI18n();
  const tone = useBrandOverride((s) => s.tone);
  const setTone = useBrandOverride((s) => s.setTone);
  const labelId = useId();
  return (
    <Panel title={t('ops.override.tone')} testId="brand-tone">
      <p className="muted">{t('ops.override.help')}</p>
      <RadioGroup value={tone ?? 'pack'} onChange={(_, d) => setTone(d.value === 'pack' ? null : (d.value as BrandTone))} aria-labelledby={labelId}>
        <Label id={labelId}>{t('ops.override.tone')}</Label>
        <Radio value="pack" label={t('ops.override.tonePack')} />
        {BRAND_TONES.map((value) => <Radio key={value} value={value} label={t(`ops.tone.${value}` as MessageKey)} />)}
      </RadioGroup>
    </Panel>
  );
}

function LogoPanel() {
  const { t, tx } = useI18n();
  const brand = useResolvedBrand();
  const [broken, setBroken] = useState(false);
  const logo = brand.logo;
  const company = tx(loaded.pack.company.name);
  const initials = company.split(/\s+/).map((w) => [...w][0] ?? '').join('').slice(0, 2).toUpperCase();
  return (
    <Panel title={t('ops.logo.title')} rationale="ops.logo.why" testId="brand-logo">
      {brand.issues.length > 0 && (
        <MessageBar intent="error"><MessageBarBody>{t('ops.profile.invalid', { issues: brand.issues.join('; ') })}</MessageBarBody></MessageBar>
      )}
      {logo && !broken ? (
        <div className="ops-logo-frame" style={{ padding: `${(logo.clearSpaceRatio ?? 0) * 48}px` }}>
          <img src={logo.image ?? `${import.meta.env.BASE_URL}${logo.src}`} alt={tx(logo.alt)} style={{ minWidth: logo.minWidthPx, height: 48 }} onError={() => setBroken(true)} />
        </div>
      ) : (
        <div className="ops-logo-placeholder" role="img" aria-label={t('ops.logo.placeholder', { company })} data-testid="logo-placeholder">
          <span aria-hidden>{initials}</span>
        </div>
      )}
      <ul className="ops-list">
        {logo ? (
          <>
            {logo.minWidthPx !== undefined && <li>{t('ops.logo.minWidth', { px: logo.minWidthPx })}</li>}
            {logo.clearSpaceRatio !== undefined && <li>{t('ops.logo.clearSpace', { ratio: logo.clearSpaceRatio })}</li>}
            {logo.backgrounds && <li>{t('ops.logo.backgrounds', { list: logo.backgrounds.map((b) => t(`ops.mode.${b}` as MessageKey)).join(', ') })}</li>}
            <li>{t('ops.logo.noDistort')}</li>
          </>
        ) : (
          <li>{t('ops.logo.none')}</li>
        )}
      </ul>
    </Panel>
  );
}

export function BrandScreen() {
  const { t } = useI18n();
  return (
    <div className="screen screen-ops">
      <PageHeader title={t('ops.title')} subtitle={t('ops.subtitle')} />
      <TonePanel />
      <LogoPanel />
    </div>
  );
}
