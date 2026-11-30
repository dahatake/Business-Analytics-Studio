import { useEffect, useState } from 'react';
import { Button, Slider, ToggleButton } from '@fluentui/react-components';
import { Next20Regular, Pause20Regular, Play20Regular, Previous20Regular } from '@fluentui/react-icons';
import { useI18n } from '../../i18n/index.ts';
import { useReducedMotion } from '../../state/motion.ts';
import { loc } from '../../state/text.ts';
import type { UseCaseIllustration } from './illustration.ts';
import type { MockScreen } from './mockapp.ts';
import type { StoryScene, Timeline } from './scenes.ts';
import type { StoryStyle } from './store.ts';
import { StorySceneView } from './StorySceneView.tsx';
import { speak, stopSpeaking } from './speech.ts';
import type { UiMockSpec } from './uiMock.ts';
import { formatClock, usePlayback } from './usePlayback.ts';

type Layout = 'split' | 'stacked' | 'theater';
const LAYOUTS: Layout[] = ['split', 'stacked', 'theater'];

export function StoryboardPreview({ timeline, style, illustration, mockScreens, uiMock, autoPlay, readAloud, suspended }: {
  timeline: Timeline<StoryScene>;
  style: StoryStyle;
  illustration?: UseCaseIllustration;
  mockScreens?: MockScreen[];
  uiMock?: UiMockSpec;
  autoPlay: boolean;
  readAloud: boolean;
  suspended: boolean;
}) {
  const { t, lang } = useI18n();
  const reduced = useReducedMotion();
  const [layout, setLayout] = useState<Layout>('split');
  const { scenes, totalMs } = timeline;
  const pb = usePlayback(scenes, totalMs, autoPlay && !reduced);
  const scene = scenes[pb.index];
  const kindLabel = (s: StoryScene) => s.kind === 'step' ? t('uc.anim.step', { n: s.stepNo ?? 0 }) : t(`uc.sb.kind.${s.kind}`);

  useEffect(() => {
    if (suspended) {
      pb.pause();
      stopSpeaking();
    }
  }, [suspended, pb.pause]);
  useEffect(() => {
    if (!suspended && readAloud && pb.state === 'playing' && scene) {
      speak(loc(scene.subtitle, lang), lang);
      return () => stopSpeaking();
    }
  }, [suspended, readAloud, pb.state, scene, lang]);
  useEffect(() => () => stopSpeaking(), []);

  if (!scene) return null;
  const transcript = (
    <ol className="uc-transcript" aria-label={t('uc.anim.transcript')}>
      {scenes.map((s, i) => (
        <li key={i} aria-current={i === pb.index ? 'step' : undefined} className={i === pb.index ? 'current' : undefined}>
          <span className="uc-transcript-kind">{kindLabel(s)}</span>
          <strong>{loc(s.heading, lang)}</strong>
          <span>{loc(s.subtitle, lang)}</span>
        </li>
      ))}
    </ol>
  );
  return (
    <div className={`uc-player uc-layout-${layout}`} data-testid="uc-sb-preview" data-ready="true" data-state={pb.state} data-scene={pb.index} data-total-ms={totalMs}>
      <div className="toolbar" role="group" aria-label={t('uc.anim.layout')}>
        {LAYOUTS.map((l) => (
          <ToggleButton key={l} size="small" checked={layout === l} onClick={() => setLayout(l)}>{t(`uc.anim.layout.${l}`)}</ToggleButton>
        ))}
      </div>
      <div className="uc-player-body">
        <div className="uc-player-main">
          <div className={`uc-preview-stage uc-story-stage uc-style-${style} ${reduced ? 'static' : 'moving'}`} data-testid="uc-sb-preview-stage">
            <StorySceneView key={reduced ? 'static' : pb.index} scene={scene} illustration={illustration} mockScreens={mockScreens} uiMock={uiMock} onInteract={pb.pause} />
          </div>
          <p className="visually-hidden" aria-live="polite">{t('uc.anim.sceneOf', { n: pb.index + 1, total: scenes.length })} {loc(scene.heading, lang)}</p>
          <div className="toolbar uc-controls">
            <Button icon={<Previous20Regular />} disabled={pb.index === 0} onClick={pb.prev}>{t('uc.player.prev')}</Button>
            {pb.state === 'playing'
              ? <Button appearance="primary" icon={<Pause20Regular />} onClick={pb.pause}>{t('uc.player.pause')}</Button>
              : <Button appearance="primary" icon={<Play20Regular />} onClick={pb.play}>{t('uc.player.play')}</Button>}
            <Button icon={<Next20Regular />} disabled={pb.index >= scenes.length - 1} onClick={pb.next}>{t('uc.player.next')}</Button>
            <span className="uc-clock">{formatClock(pb.ms)} / {formatClock(totalMs)}</span>
          </div>
          <Slider
            className="uc-seek"
            min={0}
            max={totalMs}
            step={100}
            value={Math.round(pb.ms)}
            aria-label={t('uc.player.seek')}
            aria-valuetext={t('uc.anim.sceneOf', { n: pb.index + 1, total: scenes.length })}
            onChange={(_, d) => pb.seek(d.value)}
          />
          <div className="uc-scene-buttons" role="group" aria-label={t('uc.player.scenes')}>
            {scenes.map((s, i) => (
              <Button key={i} size="small" appearance={i === pb.index ? 'primary' : 'secondary'} aria-current={i === pb.index ? 'step' : undefined}
                aria-label={t('uc.player.goScene', { n: i + 1, name: loc(s.heading, lang) })} onClick={() => pb.goTo(i)}>
                {String(i + 1)}
              </Button>
            ))}
          </div>
        </div>
        {layout === 'theater' ? (
          <details className="uc-transcript-wrap">
            <summary>{t('uc.anim.transcript')}</summary>
            {transcript}
          </details>
        ) : (
          <div className="uc-transcript-wrap">
            <h3 className="subhead">{t('uc.anim.transcript')}</h3>
            {transcript}
          </div>
        )}
      </div>
    </div>
  );
}
