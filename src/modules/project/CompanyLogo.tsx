import { useState } from 'react';
import { useI18n } from '../../i18n/index.ts';
import { useEffectiveDark } from '../../state/motion.ts';
import type { LogoUsage } from '../ops/brand.ts';

export function CompanyLogo({ logo }: { logo: LogoUsage }) {
  const { tx } = useI18n();
  const dark = useEffectiveDark();
  const [aspect, setAspect] = useState(1);
  const [broken, setBroken] = useState(false);
  const width = Math.max(28 * aspect, logo.minWidthPx ?? 0);
  const backgrounds = logo.backgrounds ?? ['light'];
  const background = backgrounds.includes(dark ? 'dark' : 'light') ? (dark ? 'dark' : 'light') : backgrounds[0];
  if (broken) return null;
  return (
    <span
      className="proj-company-logo"
      data-background={background}
      style={{ padding: (logo.clearSpaceRatio ?? 0) * width / aspect }}
    >
      <img
        src={logo.image ?? `${import.meta.env.BASE_URL}${logo.src}`}
        alt={tx(logo.alt)}
        style={{ width, height: 'auto' }}
        onLoad={(e) => {
          const { naturalWidth, naturalHeight } = e.currentTarget;
          if (naturalWidth > 0 && naturalHeight > 0) setAspect(naturalWidth / naturalHeight);
        }}
        onError={() => {
          console.warn('Project company logo could not be loaded', logo.src);
          setBroken(true);
        }}
        data-testid="proj-company-logo"
      />
    </span>
  );
}
