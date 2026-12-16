import { useEffect, useRef } from 'react';
import { Button } from '@fluentui/react-components';
import { ArrowCounterclockwise20Regular, Dismiss20Regular, Pause20Regular, Play20Regular } from '@fluentui/react-icons';
import { useI18n } from '../../i18n/index.ts';
import { ProgressHeader, ProgressTrack } from '../../ui/Progress.tsx';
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

/** FR-164 / FR-165: full-screen, ~30 s, animation-centred playback with captions and an emphasis telop. */
export function StoryPlayer({ timeline, style, illustration, mockScreens, uiMock, readAloud, onClose }: {
  timeline: Timeline<StoryScene>;
  style: StoryStyle;
  illustration?: UseCaseIllustration;
  mockScreens?: MockScreen[];
  uiMock?: UiMockSpec;
  readAloud: boolean;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const { scenes, totalMs } = timeline;
  const pb = usePlayback(scenes, totalMs, !reduced);
  const scene = scenes[pb.index]!;

  useEffect(() => {
    const el = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    if (el?.requestFullscreen) el.requestFullscreen().catch(() => undefined);
    return () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
      stopSpeaking();
      opener?.focus?.();
    };
  }, []);
  useEffect(() => {
    if (readAloud && pb.state === 'playing') {
      speak(loc(scene.subtitle, lang), lang);
      return () => stopSpeaking();
    }
  }, [readAloud, pb.state, scene, lang]);

  return (
    <div
      ref={ref}
      className={`uc-sb-player uc-story-stage uc-style-${style} ${reduced ? 'static' : 'moving'}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('uc.sb.playerTitle')}
      data-testid="uc-sb-player"
      data-total-ms={totalMs}
      data-state={pb.state}
      onKeyDown={(e) => {
        const target = e.target as HTMLElement;
        if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
        else if (e.key === ' ' && !target.isContentEditable && !target.closest('button, input, select, textarea, a[href], [role="button"]')) {
          e.preventDefault();
          if (pb.state === 'playing') pb.pause(); else pb.play();
        }
        else if (e.key === 'Tab') {
          const items = [...(ref.current?.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex], [contenteditable="true"]') ?? [])]
            .filter((item) => item.tabIndex >= 0 && !item.matches(':disabled') && item.getClientRects().length > 0);
          if (items.length === 0) return;
          const first = items[0]!;
          const last = items[items.length - 1]!;
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      }}
    >
      <StorySceneView key={reduced ? 'static' : pb.index} scene={scene} illustration={illustration} mockScreens={mockScreens} uiMock={uiMock} onInteract={pb.pause} />
      <div className="uc-sb-bar">
        <ProgressHeader label={loc(scene.heading, lang)} time={`${formatClock(pb.ms)} / ${formatClock(totalMs)}`} decorative />
        <ProgressTrack className="uc-sb-progress" label={t('uc.player.seek')} max={Math.round(totalMs / 1000)}
          value={Math.round(pb.ms / 1000)} valueText={`${pb.index + 1}/${scenes.length} · ${loc(scene.heading, lang)} · ${formatClock(pb.ms)} / ${formatClock(totalMs)}`}
          segments={scenes.map((item, i) => ({
            id: String(i), status: i < pb.index ? 'done' : i === pb.index ? 'current' : 'pending',
            weight: item.durationMs, fill: (pb.ms - item.startMs) / item.durationMs,
          }))} />
        <div className="toolbar">
          {pb.state === 'playing'
            ? <Button icon={<Pause20Regular />} onClick={pb.pause}>{t('uc.player.pause')}</Button>
            : <Button icon={<Play20Regular />} onClick={pb.play}>{t('uc.player.play')}</Button>}
          <Button icon={<ArrowCounterclockwise20Regular />} onClick={() => { pb.seek(0); pb.play(); }}>{t('uc.player.restart')}</Button>
          <Button disabled={pb.index === 0} onClick={pb.prev}>{t('uc.player.prev')}</Button>
          <Button disabled={pb.index >= scenes.length - 1} onClick={pb.next}>{t('uc.player.next')}</Button>
          <Button ref={closeRef} icon={<Dismiss20Regular />} onClick={onClose}>{t('uc.player.close')}</Button>
        </div>
      </div>
    </div>
  );
}
