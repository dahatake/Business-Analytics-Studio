import type { LText } from '../../data/schema.ts';
import { translate, type Lang } from '../../i18n/core.ts';
import { personaLabel } from '../../state/personas.ts';
import { loc, type Localizable } from '../../state/text.ts';
import { both, isBlank, mapLoc } from './bitext.ts';
import { truncateChars } from './normalize.ts';
import type { StoryStyle, UseCase } from './store.ts';

/** PARAM-052 / PARAM-053: storyboard playback about 30 s, ±5 s. */
export const STORYBOARD_TARGET_MS = 30_000;
export const STORYBOARD_TOLERANCE_MS = 5_000;
/** PARAM-054: emphasis telop length. */
export const MAX_TELOP_CHARS = 20;
/** Shortest storyboard scene, so captions stay readable even with many steps. */
const MIN_STORY_SCENE_MS = 700;

export interface Timeline<S> {
  scenes: S[];
  totalMs: number;
}

/** Which scene is showing at `ms` (clamped to the timeline). */
export function sceneIndexAt(scenes: { startMs: number; durationMs: number }[], ms: number): number {
  if (scenes.length === 0) return -1;
  for (let i = scenes.length - 1; i >= 0; i--) if (ms >= scenes[i]!.startMs) return i;
  return 0;
}

/**
 * FR-164: scale scene weights so the total is the target (≈30 s); every scene gets at least `minMs`.
 * The result sums exactly to the target whenever the minimums fit, which keeps it within ±PARAM-053.
 */
export function fitDurations(weights: number[], targetMs = STORYBOARD_TARGET_MS, minMs = MIN_STORY_SCENE_MS): number[] {
  if (weights.length === 0) return [];
  const w = weights.map((x) => (Number.isFinite(x) && x > 0 ? x : 1));
  const floor = Math.min(minMs, targetMs / w.length);
  const spare = targetMs - floor * w.length;
  const sum = w.reduce((a, b) => a + b, 0);
  const out = w.map((x) => Math.round(floor + (spare * x) / sum));
  const diff = targetMs - out.reduce((a, b) => a + b, 0);
  out[out.length - 1]! += diff;
  return out;
}

export function telop(text: Localizable): Localizable {
  return mapLoc(text, (s) => truncateChars(s, MAX_TELOP_CHARS));
}

export type MotionKind = 'persona' | 'data' | 'arrow' | 'spark' | 'kpi' | 'check';
export type Motion = 'slide' | 'zoom' | 'pulse' | 'rise';
export interface MotionElement {
  kind: MotionKind;
  motion: Motion;
}

export interface StoryScene {
  kind: 'hook' | 'story' | 'workflow' | 'step' | 'mock' | 'uiMock' | 'payoff';
  heading: Localizable;
  subtitle: Localizable;
  telop: Localizable;
  elements: MotionElement[];
  stepNo?: number;
  startMs: number;
  durationMs: number;
}

const STYLE_MOTION: Record<StoryStyle, Motion[]> = {
  cinematic: ['slide', 'zoom', 'rise'],
  minimal: ['rise'],
  bold: ['zoom', 'pulse', 'slide'],
};

function elementsFor(kind: StoryScene['kind'], style: StoryStyle, i: number): MotionElement[] {
  const motions = STYLE_MOTION[style];
  const m = (k: number) => motions[(i + k) % motions.length]!;
  const kinds: MotionKind[] =
    kind === 'hook' ? ['spark', 'data'] : kind === 'story' ? ['persona', 'arrow'] : kind === 'payoff' ? ['kpi', 'check'] : ['data', 'arrow', 'check'];
  const els = kinds.map((k, n) => ({ kind: k, motion: m(n) }));
  return style === 'minimal' ? els.slice(0, 1) : els;
}

function textWeight(text: Localizable): number {
  const s = typeof text === 'string' ? text : text.en.length > text.ja.length * 2 ? text.en : text.ja;
  return Math.min(3, 1 + s.length / 60);
}

function workflowHighlights(uc: UseCase): LText {
  const text = (lang: Lang) => {
    if (uc.steps.length === 0) return translate(lang, 'uc.sb.noSteps');
    const headings = uc.steps.slice(0, 3).map((step) => loc(step.title, lang)).join(' → ');
    const remaining = uc.steps.length - 3;
    return remaining > 0 ? `${headings} · ${translate(lang, 'uc.sb.moreSteps', { n: remaining })}` : headings;
  };
  return { ja: text('ja'), en: text('en') };
}

interface StoryboardOptions {
  issue?: Localizable;
  includeSteps?: boolean;
  hasMock?: boolean;
  hasUiMock?: boolean;
  targetMs?: number;
}

/** One timeline for the executive overview and, optionally, every workflow step. */
export function buildStoryboard(uc: UseCase, style: StoryStyle, options: StoryboardOptions = {}): Timeline<StoryScene> {
  const persona: LText = { ja: translate('ja', personaLabel(uc.persona)), en: translate('en', personaLabel(uc.persona)) };
  const summary = !isBlank(uc.summary) ? uc.summary : both('uc.sb.summaryMissing');
  const executive = uc.presentation?.executiveSummary;
  const opening = executive && !isBlank(executive) ? executive : summary;
  const effect = uc.effect && !isBlank(uc.effect) ? uc.effect : undefined;
  const issue = options.issue && !isBlank(options.issue) ? options.issue : undefined;
  const steps = options.includeSteps && uc.steps.length > 0
    ? uc.steps.map((s, i) => ({ kind: 'step' as const, heading: s.title, subtitle: s.description, telop: telop(s.title), stepNo: i + 1 }))
    : [{ kind: 'workflow' as const, heading: both('uc.sb.workflowHeading'), subtitle: workflowHighlights(uc), telop: both('uc.sb.workflowTelop') }];
  const raw: Omit<StoryScene, 'startMs' | 'durationMs' | 'elements'>[] = [
    { kind: 'hook', heading: uc.name, subtitle: opening, telop: telop(effect ?? uc.name) },
    {
      kind: 'story', heading: both('uc.sb.storyHeading', { persona }),
      subtitle: issue ? both('uc.sb.storyWithIssue', { issue, summary }) : both('uc.sb.storyWithoutIssue', { summary }),
      telop: telop(issue ?? uc.name),
    },
    ...steps,
    ...(options.hasUiMock ? [{
      kind: 'uiMock' as const, heading: both('uc.sb.uiMockHeading'), subtitle: both('uc.sb.mockCaption'), telop: both('uc.sb.uiMockTelop'),
    }] : []),
    ...(options.hasMock ? [{
      kind: 'mock' as const, heading: both('uc.sb.mockHeading'), subtitle: both('uc.sb.mockCaption'), telop: both('uc.sb.mockTelop'),
    }] : []),
    {
      kind: 'payoff', heading: both(effect ? 'uc.sb.expectedEffect' : 'uc.sb.effectMissing'),
      subtitle: effect ? both('uc.sb.effectCaption', { effect }) : both('uc.sb.effectMissingHint'),
      telop: telop(effect ?? both('uc.sb.effectMissing')),
    },
  ];
  const weights = raw.map((s) => (s.kind === 'hook' || s.kind === 'payoff' ? 1.3 : 1) * textWeight(s.subtitle));
  const durations = fitDurations(weights, options.targetMs ?? STORYBOARD_TARGET_MS);
  let t = 0;
  const scenes = raw.map((s, i) => {
    const scene: StoryScene = { ...s, elements: elementsFor(s.kind, style, i), startMs: t, durationMs: durations[i]! };
    t += durations[i]!;
    return scene;
  });
  return { scenes, totalMs: t };
}
