import { useMemo } from 'react';
import { useI18n } from '../../i18n/index.ts';
import { loc } from '../../state/text.ts';
import type { UseCaseIllustration } from './illustration.ts';
import { MockApp } from './MockApp.tsx';
import type { MockScreen } from './mockapp.ts';
import type { MotionElement, StoryScene } from './scenes.ts';
import { UiMockView } from './UiMockView.tsx';
import type { UiMockSpec } from './uiMock.ts';
import { Illustration } from './UseCaseOverview.tsx';

function SceneShape({ scene }: { scene: StoryScene }) {
  return (
    <svg className={`uc-shape uc-shape-${scene.kind}`} width="40" height="40" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      {scene.kind === 'hook' && <circle cx="20" cy="20" r="16" />}
      {(scene.kind === 'step' || scene.kind === 'workflow' || scene.kind === 'mock' || scene.kind === 'uiMock') && <rect x="5" y="5" width="30" height="30" rx="4" />}
      {scene.kind === 'story' && <path d="M20 4 L36 20 L20 36 L4 20 Z" />}
      {scene.kind === 'payoff' && <path d="M20 3 L25 15 L38 15 L27.5 23 L31.5 36 L20 28 L8.5 36 L12.5 23 L2 15 L15 15 Z" />}
      {scene.stepNo !== undefined && <text x="20" y="25" textAnchor="middle" className="uc-shape-no">{scene.stepNo}</text>}
    </svg>
  );
}

function Element({ el, i }: { el: MotionElement; i: number }) {
  const shape = (() => {
    switch (el.kind) {
      case 'persona': return <><circle cx="30" cy="20" r="11" /><path d="M10 56 C10 38 50 38 50 56 Z" /></>;
      case 'data': return <><ellipse cx="30" cy="14" rx="20" ry="7" /><path d="M10 14 V46 C10 54 50 54 50 46 V14" /></>;
      case 'arrow': return <path d="M6 30 H44 M34 18 L48 30 L34 42" strokeWidth="6" fill="none" />;
      case 'spark': return <path d="M30 4 L35 25 L56 30 L35 35 L30 56 L25 35 L4 30 L25 25 Z" />;
      case 'kpi': return <><rect x="8" y="34" width="10" height="20" /><rect x="25" y="22" width="10" height="32" /><rect x="42" y="8" width="10" height="46" /></>;
      case 'check': return <path d="M8 32 L24 48 L52 14" strokeWidth="8" fill="none" />;
    }
  })();
  return (
    <svg className={`uc-sb-el uc-motion-${el.motion}`} style={{ animationDelay: `${i * 180}ms` }} width="60" height="60" viewBox="0 0 60 60" aria-hidden="true" focusable="false">
      {shape}
    </svg>
  );
}

export function StorySceneView({ scene, illustration, mockScreens, uiMock, onInteract }: {
  scene: StoryScene;
  illustration?: UseCaseIllustration;
  mockScreens?: MockScreen[];
  uiMock?: UiMockSpec;
  onInteract: () => void;
}) {
  const { t, lang } = useI18n();
  const mockKey = useMemo(() => JSON.stringify(mockScreens), [mockScreens]);
  const uiKey = useMemo(() => JSON.stringify(uiMock), [uiMock]);
  const kindLabel = scene.kind === 'step' ? t('uc.anim.step', { n: scene.stepNo ?? 0 }) : t(`uc.sb.kind.${scene.kind}`);
  return (
    <div className={`uc-sb-frame uc-sb-frame-${scene.kind}`} data-testid="uc-sb-scene">
      <div className="uc-sb-kind"><SceneShape scene={scene} /><span>{kindLabel}</span></div>
      <p className="uc-sb-telop" data-testid="uc-sb-telop">{loc(scene.telop, lang)}</p>
      <p className="uc-sb-heading">{loc(scene.heading, lang)}</p>
      <p className="uc-sb-caption" aria-live="polite">{loc(scene.subtitle, lang)}</p>
      {scene.kind === 'hook' && illustration ? (
        <figure className="uc-story-illustration">
          <Illustration illustration={illustration} />
          <figcaption>{t('uc.ai.vectorCaption')}</figcaption>
        </figure>
      ) : scene.kind === 'mock' && mockScreens ? (
        <div className="uc-story-mock" onFocusCapture={onInteract} onPointerDownCapture={onInteract}>
          <MockApp key={mockKey} screens={mockScreens} />
        </div>
      ) : scene.kind === 'uiMock' && uiMock ? (
        <div className="uc-story-mock" onFocusCapture={onInteract} onPointerDownCapture={onInteract}>
          <UiMockView key={uiKey} spec={uiMock} />
        </div>
      ) : (
        <div className="uc-sb-elements">{scene.elements.map((el, i) => <Element key={i} el={el} i={i} />)}</div>
      )}
    </div>
  );
}
