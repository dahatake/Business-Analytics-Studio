import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge, Button, Checkbox, Field, Link, MessageBar, MessageBarBody, Radio, RadioGroup, Select, Spinner, Switch, Tab, TabList,
} from '@fluentui/react-components';
import { Add20Regular, ArrowRedo20Regular, ArrowUndo20Regular, FullScreenMaximize20Regular, Sparkle20Regular } from '@fluentui/react-icons';
import { getEntity, loaded } from '../../data/pack.ts';
import { useI18n } from '../../i18n/index.ts';
import { UndoStack } from '../../state/history.ts';
import { usePackVersion } from '../../state/packEdits.ts';
import { PERSONA_VIEWS, personaLabel, type Persona } from '../../state/personas.ts';
import { AiLiveError } from '../../ai/client.ts';
import { DELIVERABLE_DRAFT_TIMEOUT_MS } from '../../ai/policy.ts';
import { useActiveProject, useCurrentScope } from '../../state/projects.ts';
import { replaceQuery, useRoute } from '../../state/router.ts';
import { useReducedMotion } from '../../state/motion.ts';
import { useSettings } from '../../state/settings.ts';
import { loc } from '../../state/text.ts';
import { EntityRef } from '../../ui/EntityRef.tsx';
import { isHidden } from '../../ui/cardSpecs.ts';
import { PageHeader, Panel } from '../../ui/Panel.tsx';
import { reasonKey } from '../ai/AiCommon.tsx';
import { AiProgress } from '../ai/AiProgress.tsx';
import { openAiSettings } from '../ai/uiStore.ts';
import { MockApp } from './MockApp.tsx';
import { StoryboardPreview } from './StoryboardPreview.tsx';
import { UiMockView } from './UiMockView.tsx';
import {
  requestUiMock, UI_PATTERN_CHOICES, uiMockContext, UiMockError, uiMockVisible, useUiMocks, type UiMockRecord, type UiPatternChoice,
} from './uiMock.ts';
import { StoryPlayer } from './StoryPlayer.tsx';
import { UseCaseDraftDialog } from './UseCaseDraftDialog.tsx';
import { UseCaseEditor } from './UseCaseEditor.tsx';
import { Illustration, UseCaseOverview } from './UseCaseOverview.tsx';
import { isBlank } from './bitext.ts';
import { openCandidates } from './derive.ts';
import { UseCaseIllustrationSchema } from './illustration.ts';
import { generateMockApp } from './mockapp.ts';
import { buildStoryboard } from './scenes.ts';
import { speechSupported, useReadAloud } from './speech.ts';
import {
  entityIdsShareable, isConfirmedUseCase, madeState, newUseCaseId, STORY_STYLES, useAnimations, useCaseVisible, useMockApps, useStoryboards, useUseCases, type StoryStyle, type UseCase,
} from './store.ts';
import './usecases.css';

type TabKey = 'overview' | 'edit' | 'storyboard' | 'mock';
const TABS: TabKey[] = ['overview', 'edit', 'storyboard', 'mock'];

const stacks = new Map<string, UndoStack<UseCase[]>>();

/** The registered use case a draft was written from, which confirming the draft replaces. */
function basedOnOriginal(uc: UseCase, list: readonly UseCase[]): UseCase | undefined {
  const id = uc.presentation?.basedOnId;
  return id ? list.find((u) => u.id === id && u.id !== uc.id && isConfirmedUseCase(u)) : undefined;
}

function MadeBadge({ state }: { state: 'none' | 'latest' | 'stale' }) {
  const { t } = useI18n();
  return <Badge appearance="outline" color={state === 'stale' ? 'warning' : state === 'latest' ? 'success' : 'informative'}>{t(`uc.made.${state}`)}</Badge>;
}

function StoryboardTab({ uc, readAloud, onOpenMock }: { uc: UseCase; readAloud: boolean; onOpenMock: () => void }) {
  const { t, lang } = useI18n();
  const audience = useSettings((s) => s.audience);
  const packVersion = usePackVersion((s) => s.version);
  const records = useStoryboards((s) => s.value);
  const setRecords = useStoryboards((s) => s.set);
  const animations = useAnimations((s) => s.value);
  const mockRecords = useMockApps((s) => s.value);
  const uiRecords = useUiMocks((s) => s.value);
  const rec = records[uc.id] ?? animations[uc.id];
  const mockRec = mockRecords[uc.id];
  const uiRec = uiRecords[uc.id];
  const [style, setStyle] = useState<StoryStyle>(rec?.style ?? 'cinematic');
  const [includeSteps, setIncludeSteps] = useState(rec ? rec.includeSteps ?? true : false);
  const [createdNow, setCreatedNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const state = madeState(uc, rec);
  const issue = uc.relatedIds.map((id) => getEntity(id)).find((e) =>
    e?.kind === 'issue' && !isHidden(e, audience) && (audience === 'internal' || entityIdsShareable([e.id], loaded.byId)));
  const uiHidden = !!uiRec && !uiMockVisible(uiRec, uc, audience, loaded.byId);
  const uiMock = uiHidden ? undefined : uiRec?.spec;
  const mockScreens = useMemo(
    () => mockRec ? generateMockApp(uc, loaded, audience) : undefined,
    [mockRec, uc, audience, packVersion],
  );
  const timeline = useMemo(() => rec ? buildStoryboard(uc, rec.style ?? 'cinematic', {
    issue: issue?.name, includeSteps: rec.includeSteps ?? true, hasMock: !!mockScreens, hasUiMock: !!uiMock,
  }) : null, [rec, uc, issue, mockScreens, uiMock]);
  const parsedImage = uc.presentation ? UseCaseIllustrationSchema.safeParse(uc.presentation.illustration) : null;
  const illustration = parsedImage?.success ? parsedImage.data : undefined;
  const executive = uc.presentation?.executiveSummary;
  const opening = executive && !isBlank(executive) ? executive : !isBlank(uc.summary) ? uc.summary : undefined;
  const effect = uc.effect && !isBlank(uc.effect) ? uc.effect : undefined;
  return (
    <div className="stack">
      <div className="uc-action-area">
        <div className="toolbar">
          <MadeBadge state={state} />
          <Button appearance="primary" onClick={() => {
            setRecords((r) => ({ ...r, [uc.id]: { createdAt: new Date().toISOString(), style, includeSteps } }));
            setCreatedNow((n) => n + 1);
          }}>
            {state === 'none' ? t('uc.sb.create') : t('uc.sb.recreate')}
          </Button>
          {timeline && <Button icon={<FullScreenMaximize20Regular />} onClick={() => setPlaying(true)}>{t('uc.sb.play')}</Button>}
        </div>
      </div>
      <div className="uc-sb-options">
        <div className="uc-style-picker">
          <h3 className="subhead" id="uc-style-label">{t('uc.sb.style')}</h3>
          <RadioGroup layout="horizontal" value={style} onChange={(_, d) => setStyle(d.value as StoryStyle)} aria-labelledby="uc-style-label">
            {STORY_STYLES.map((s) => <Radio key={s} value={s} label={`${t(`uc.sb.style.${s}`)} — ${t(`uc.sb.styleHint.${s}`)}`} />)}
          </RadioGroup>
        </div>
        <Checkbox checked={includeSteps} label={t('uc.sb.includeSteps')} onChange={(_, d) => setIncludeSteps(d.checked === true)} />
        <p className="muted uc-sb-options-hint">{t('uc.sb.optionsHint')}</p>
      </div>
      {state === 'stale' && <p className="muted" role="status">{t('uc.made.staleHint')}</p>}
      <section className="uc-executive" aria-label={t('uc.sb.executiveTitle')} data-testid="uc-sb-summary">
        <div>
          <h3>{t('uc.sb.executiveTitle')}</h3>
          <p className="uc-executive-summary">{opening ? loc(opening, lang) : t('uc.sb.summaryMissing')}</p>
          <dl className="uc-executive-facts">
            <div><dt>{t('uc.sb.target')}</dt><dd>{t(personaLabel(uc.persona))}</dd></div>
            <div><dt>{t('uc.sb.problem')}</dt><dd>{issue ? <EntityRef id={issue.id} /> : t('uc.sb.problemMissing')}</dd></div>
            <div><dt>{t('uc.sb.expectedEffect')}</dt><dd>{effect ? loc(effect, lang) : t('uc.sb.effectMissing')}</dd></div>
          </dl>
          <p className="muted">{t(effect ? 'uc.sb.effectNote' : 'uc.sb.effectMissingHint')}</p>
          {parsedImage && !parsedImage.success
            ? <p role="alert">{t('uc.ai.invalidImage')}</p>
            : <p className="muted">{t(illustration ? 'uc.sb.imageReady' : 'uc.sb.imageMissing')}</p>}
          <div className="toolbar">
            <span className="muted">{t(mockScreens || uiMock ? 'uc.sb.mockReady' : 'uc.sb.mockMissing')}</span>
            <Button size="small" onClick={onOpenMock}>{t('uc.sb.openMock')}</Button>
          </div>
          {uiHidden && <p className="muted" role="status">{t('uc.ui.hidden')}</p>}
          {uiMock && uiRec && uiRec.lang !== lang && <p className="muted" role="status">{t('uc.ui.otherLang')}</p>}
          {((mockRec && madeState(uc, mockRec) === 'stale') || (uiMock && uiRec && madeState(uc, uiRec) === 'stale'))
            && <p className="muted" role="status">{t('uc.sb.mockStale')}</p>}
        </div>
        {illustration && <figure className="uc-executive-image"><Illustration illustration={illustration} /><figcaption>{t('uc.ai.vectorCaption')}</figcaption></figure>}
      </section>
      {timeline && rec && (
        <>
          <p data-testid="uc-sb-total" data-total-ms={timeline.totalMs}>
            {t('uc.sb.total', { sec: (timeline.totalMs / 1000).toFixed(1), n: timeline.scenes.length, style: t(`uc.sb.style.${rec.style ?? 'cinematic'}`) })}
          </p>
          <StoryboardPreview key={`${uc.id}-${createdNow}`} timeline={timeline} style={rec.style ?? 'cinematic'} illustration={illustration}
            mockScreens={mockScreens} uiMock={uiMock} autoPlay={createdNow > 0} readAloud={readAloud} suspended={playing} />
          <details className="uc-sb-details">
            <summary>{t('uc.sb.scenes')}</summary>
            <div className="table-scroll" tabIndex={0} role="region" aria-label={t('uc.sb.scenes')}>
              <table className="data-table compact">
                <caption className="visually-hidden">{t('uc.sb.scenes')}</caption>
                <thead><tr>
                  <th scope="col">{t('uc.sb.col.no')}</th><th scope="col">{t('uc.sb.col.kind')}</th>
                  <th scope="col">{t('uc.sb.col.heading')}</th><th scope="col">{t('uc.sb.col.telop')}</th>
                  <th scope="col">{t('uc.sb.col.caption')}</th><th scope="col">{t('uc.sb.col.seconds')}</th>
                </tr></thead>
                <tbody>{timeline.scenes.map((s, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>{s.kind === 'step' ? t('uc.anim.step', { n: s.stepNo ?? 0 }) : t(`uc.sb.kind.${s.kind}`)}</td>
                    <td>{loc(s.heading, lang)}</td>
                    <td><strong>{loc(s.telop, lang)}</strong></td>
                    <td>{loc(s.subtitle, lang)}</td>
                    <td>{(s.durationMs / 1000).toFixed(1)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </details>
          {playing && <StoryPlayer timeline={timeline} style={rec.style ?? 'cinematic'} illustration={illustration}
            mockScreens={mockScreens} uiMock={uiMock} readAloud={readAloud} onClose={() => setPlaying(false)} />}
        </>
      )}
    </div>
  );
}

function uiErrorDetail(e: unknown, t: ReturnType<typeof useI18n>['t']): string {
  return e instanceof UiMockError ? t(`uc.ui.${e.code}`)
    : e instanceof AiLiveError ? `${e.reasons.map((r) => t(reasonKey(r))).join(' ')}${e.reasons.includes('liveFailed') ? ` (${e.message})` : ''}`
      : e instanceof Error ? e.message : String(e);
}

/** FR-043 simple mock (no AI) and FR-393 Copilot UI mock for the channel the use case is used through. */
function MockTab({ uc }: { uc: UseCase }) {
  const { t, lang } = useI18n();
  const scope = useCurrentScope();
  const audience = useSettings((s) => s.audience);
  const packVersion = usePackVersion((s) => s.version);
  const { project, company } = useActiveProject();
  const records = useUiMocks((s) => s.value);
  const setRecords = useUiMocks((s) => s.set);
  const simpleRecords = useMockApps((s) => s.value);
  const setSimpleRecords = useMockApps((s) => s.set);
  const rec = records[uc.id];
  const simpleRec = simpleRecords[uc.id];
  const [pattern, setPattern] = useState<UiPatternChoice>(rec?.requested ?? 'auto');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const screens = useMemo(() => simpleRec ? generateMockApp(uc, loaded, audience) : null, [simpleRec, uc, audience, packVersion]);
  const state = madeState(uc, rec);
  const hidden = !!rec && !uiMockVisible(rec, uc, audience, loaded.byId);

  const create = async () => {
    if (abort.current) return;
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError('');
    try {
      const context = uiMockContext({
        uc, pack: loaded, lang, audience, pattern,
        company: company?.name ?? loc(loaded.pack.company.name, lang), project: project?.name ?? '',
      });
      const inputs = [...context.related.map((entity) => entity.id), ...(uc.presentation?.inputEntityIds ?? [])];
      const inputEntityIds = [...new Set(inputs.flatMap((id) => [id, ...(loaded.byId.get(id)?.sourceIds ?? [])]))];
      const spec = await requestUiMock(context, scope, controller.signal);
      if (controller.signal.aborted || useUiMocks.getState().scope !== scope) return;
      const record: UiMockRecord = { createdAt: new Date().toISOString(), requested: pattern, lang, classification: audience === 'internal' ? 'internal' : 'shareable', inputEntityIds, spec };
      setRecords((r) => ({ ...r, [uc.id]: record }));
    } catch (e) {
      if (!controller.signal.aborted) setError(uiErrorDetail(e, t));
    } finally {
      if (abort.current === controller) {
        abort.current = null;
        setBusy(false);
      }
    }
  };

  return (
    <div className="stack">
      <div className="uc-action-area">
        <div className="toolbar uc-ui-actions">
          <Field label={t('uc.ui.pattern')} className="uc-ui-pattern-field">
            <Select value={pattern} disabled={busy} onChange={(_, d) => setPattern(d.value as UiPatternChoice)} data-testid="uc-ui-pattern-select">
              {UI_PATTERN_CHOICES.map((p) => <option key={p} value={p}>{t(`uc.ui.pattern.${p}`)}</option>)}
            </Select>
          </Field>
          <Button appearance="primary" icon={busy ? <Spinner size="tiny" aria-hidden /> : <Sparkle20Regular />} disabled={busy} onClick={() => void create()} data-testid="uc-ui-generate">
            {t(rec ? 'uc.ui.regenerate' : 'uc.ui.generate')}
          </Button>
          {busy && <Button onClick={() => abort.current?.abort()}>{t('uc.editor.cancel')}</Button>}
          {rec && <MadeBadge state={state} />}
          <Button onClick={() => setSimpleRecords((r) => ({ ...r, [uc.id]: { createdAt: new Date().toISOString() } }))}>
            {simpleRec ? t('uc.mock.regenerate') : t('uc.mock.generate')}
          </Button>
          <Link inline className="text-action" onClick={openAiSettings}>{t('uc.ai.settings')}</Link>
        </div>
        <p className="muted uc-ui-hint">{t('uc.ui.hint')} {t('uc.mock.hint')}</p>
      </div>
      <p className="muted">{t('uc.ui.privacy')}</p>
      {busy && <AiProgress stage="generate" limitMs={DELIVERABLE_DRAFT_TIMEOUT_MS} testId="uc-ui-progress" />}
      {error && <MessageBar intent="error" data-testid="uc-ui-error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
      {rec && state === 'stale' && <p className="muted" role="status">{t('uc.made.staleHint')}</p>}
      {rec && !hidden && rec.lang !== lang && <p className="muted" role="status">{t('uc.ui.otherLang')}</p>}
      {hidden ? <p className="muted" data-testid="uc-ui-hidden">{t('uc.ui.hidden')}</p>
        : rec && <UiMockView key={`${rec.createdAt}-${JSON.stringify(rec.spec)}`} spec={rec.spec} />}
      {simpleRec && madeState(uc, simpleRec) === 'stale' && <p className="muted" role="status">{t('uc.made.staleHint')}</p>}
      {screens && <MockApp key={`${simpleRec?.createdAt}-${JSON.stringify(screens)}`} screens={screens} />}
    </div>
  );
}

/** /usecases — registration, storyboard playback and the mock app. */
export function UseCasesScreen() {
  const { t, lang } = useI18n();
  const scope = useCurrentScope();
  const audience = useSettings((s) => s.audience);
  const packVersion = usePackVersion((s) => s.version);
  const reduced = useReducedMotion();
  const list = useUseCases((s) => s.value);
  const setList = useUseCases((s) => s.set);
  const route = useRoute();
  const [, bump] = useState(0);
  const [status, setStatus] = useState('');
  const [draftOpen, setDraftOpen] = useState(false);
  const [personaFilter, setPersonaFilter] = useState<'all' | Persona>('all');
  const [readAloud, setReadAloud] = useReadAloud();
  const detailRef = useRef<HTMLDivElement>(null);

  const selectedId = route.query.get('uc') ?? '';
  const queryTab = route.query.get('tab');
  const requestedTab: TabKey = queryTab === 'animation' ? 'storyboard' : (TABS as string[]).includes(queryTab ?? '') ? (queryTab as TabKey) : 'edit';
  const candidates = useMemo(
    () => openCandidates(list).filter((c) => {
      const src = c.derivedFrom ? getEntity(c.derivedFrom) : undefined;
      return !src || !isHidden(src, audience);
    }),
    [list, audience, packVersion],
  );
  const visibleList = list.filter((u) => useCaseVisible(u, audience, loaded.byId));
  const selected = selectedId === 'new' ? null : visibleList.find((u) => u.id === selectedId) ?? candidates.find((c) => c.id === selectedId);
  const tab: TabKey = requestedTab === 'overview' && !selected?.presentation ? 'edit' : requestedTab;

  let stack = stacks.get(scope);
  if (!stack) {
    stack = new UndoStack(list);
    stacks.set(scope, stack);
  }
  if (!Object.is(stack.value, list)) stack.reset(list);
  const history = stack;

  const commit = (next: UseCase[], message: string) => {
    history.push(next);
    setList(next);
    setStatus(message);
  };
  const select = (id: string, nextTab: TabKey = tab) => {
    replaceQuery({ uc: id || undefined, tab: nextTab === 'edit' ? undefined : nextTab });
    requestAnimationFrame(() => (detailRef.current?.querySelector('input, button[role="tab"]') as HTMLElement | null)?.focus());
  };

  const save = (uc: UseCase) => {
    const exists = list.some((u) => u.id === uc.id);
    const confirmed = list.some((u) => u.id === uc.id && u.status === 'draft') && uc.status !== 'draft';
    const original = confirmed ? basedOnOriginal(uc, visibleList) : undefined;
    if (original && uc.presentation) {
      // A draft written from a registered use case takes its place (and id) once a person confirms it.
      const { basedOnId: _, ...presentation } = uc.presentation;
      const merged: UseCase = { ...uc, id: original.id, presentation, ...(original.derivedFrom ? { derivedFrom: original.derivedFrom } : {}) };
      commit(list.filter((u) => u.id !== uc.id).map((u) => (u.id === original.id ? merged : u)), t('uc.status.replaced', { name: loc(original.name, lang) }));
      replaceQuery({ uc: original.id });
      return;
    }
    commit(exists ? list.map((u) => (u.id === uc.id ? uc : u)) : [...list, uc], t(confirmed ? 'uc.status.confirmed' : 'uc.status.saved', { name: loc(uc.name, lang) }));
    replaceQuery({ uc: uc.id });
  };
  const appendDraft = (uc: UseCase, message: (name: string) => string): UseCase => {
    const current = useUseCases.getState();
    if (current.scope !== scope) throw new Error(t('uc.ai.stale'));
    if (!Object.is(history.value, current.value)) history.reset(current.value);
    let draft = uc;
    while (current.value.some((u) => u.id === draft.id)) draft = { ...draft, id: newUseCaseId() };
    commit([...current.value, draft], message(loc(draft.name, lang)));
    return draft;
  };
  const saveDraft = (uc: UseCase) => {
    const draft = appendDraft(uc, (name) => t('uc.status.draftSaved', { name }));
    setPersonaFilter('all');
    replaceQuery({ uc: draft.id, tab: 'overview' });
  };
  const saveListedDraft = (uc: UseCase) => appendDraft(uc, (name) => t('uc.status.draftSaved', { name })).id;
  const openDraft = (id: string) => {
    setDraftOpen(false);
    setPersonaFilter('all');
    replaceQuery({ uc: id, tab: 'overview' });
  };
  const registerAsIs = (c: UseCase) => {
    const uc: UseCase = { ...c, id: newUseCaseId(), origin: 'registered', updatedAt: new Date().toISOString() };
    commit([...list, uc], t('uc.status.registered', { name: loc(uc.name, lang) }));
    replaceQuery({ uc: uc.id });
  };
  const remove = (uc: UseCase) => {
    commit(list.filter((u) => u.id !== uc.id), t('uc.status.deleted', { name: loc(uc.name, lang) }));
    replaceQuery({ uc: undefined, tab: undefined });
  };
  const travel = (dir: 'undo' | 'redo') => {
    const v = dir === 'undo' ? history.undo() : history.redo();
    setList(v);
    setStatus(dir === 'undo' ? t('uc.status.undone') : t('uc.status.redone'));
    bump((n) => n + 1);
  };

  const visible = visibleList.filter((u) => personaFilter === 'all' || u.persona === personaFilter);
  const visibleDrafts = visible.filter((u) => u.status === 'draft');
  const visibleRegistered = visible.filter((u) => u.status !== 'draft');
  const visibleCandidates = candidates.filter((u) => personaFilter === 'all' || u.persona === personaFilter);
  const basedOn = selected?.status === 'draft' ? basedOnOriginal(selected, visibleList) : undefined;
  const initialSource = selected?.derivedFrom ?? selected?.relatedIds.find((id) => {
    const e = getEntity(id);
    return e && !isHidden(e, audience) && (e.kind === 'issue' || e.kind === 'solution');
  }) ?? '';
  const item = (u: UseCase) => (
    <li key={u.id}>
      <button
        type="button"
        className={`uc-list-item ${u.id === selectedId ? 'selected' : ''}`}
        aria-current={u.id === selectedId ? 'true' : undefined}
        onClick={() => select(u.id)}
        data-uc-id={u.id}
      >
        <span className="uc-list-name">{loc(u.name, lang)}</span>
        <span className="uc-list-meta">{t('uc.list.meta', { persona: t(personaLabel(u.persona)), n: u.steps.length })}{u.status === 'draft' ? ` · ${t('uc.origin.draft')}` : ''}</span>
      </button>
    </li>
  );

  return (
    <div className="screen uc-screen">
      <PageHeader
        title={t('uc.title')}
        subtitle={t('uc.subtitle')}
        actions={
          <>
            <Button appearance="primary" icon={<Add20Regular />} onClick={() => select('new', 'edit')}>{t('uc.new')}</Button>
            <Button icon={<Sparkle20Regular />} onClick={() => setDraftOpen(true)} data-testid="uc-ai-open">{t('uc.ai.title')}</Button>
            <Button icon={<ArrowUndo20Regular />} disabled={!history.canUndo} onClick={() => travel('undo')}>{t('uc.undo')}</Button>
            <Button icon={<ArrowRedo20Regular />} disabled={!history.canRedo} onClick={() => travel('redo')}>{t('uc.redo')}</Button>
          </>
        }
      />
      <UseCaseDraftDialog open={draftOpen} initialSource={initialSource} listed={[...visibleDrafts, ...visibleRegistered, ...visibleCandidates]}
        onClose={() => setDraftOpen(false)} onSave={saveDraft} onSaveListed={saveListedDraft} onOpen={openDraft} />
      <p role="status" className="uc-status" data-testid="uc-status">{status}</p>
      <div className="uc-layout">
        <Panel title={t('uc.list.title')} rationale="uc.list.rationale" testId="uc-list" id="uc-list">
          <div className="uc-filter">
            <label htmlFor="uc-persona-filter">{t('uc.list.filter')}</label>
            <Select id="uc-persona-filter" value={personaFilter} onChange={(_, d) => setPersonaFilter(d.value as 'all' | Persona)}>
              <option value="all">{t('uc.list.all')}</option>
              {PERSONA_VIEWS.map((p) => <option key={p} value={p}>{t(personaLabel(p))}</option>)}
            </Select>
          </div>
          {visibleDrafts.length > 0 && (
            <><h3 className="subhead">{t('uc.list.drafts', { n: visibleDrafts.length })}</h3><ul className="uc-list">{visibleDrafts.map(item)}</ul></>
          )}
          <h3 className="subhead">{t('uc.list.registered', { n: visibleRegistered.length })}</h3>
          {visibleRegistered.length === 0 ? <p className="muted">{t('uc.list.empty')}</p> : <ul className="uc-list">{visibleRegistered.map(item)}</ul>}
          <h3 className="subhead">{t('uc.list.candidates', { n: visibleCandidates.length })}</h3>
          <p className="muted">{t('uc.list.candidatesHint')}</p>
          {visibleCandidates.length === 0 ? <p className="muted">{t('uc.list.noCandidates')}</p> : <ul className="uc-list uc-candidates">{visibleCandidates.map(item)}</ul>}
        </Panel>

        <div ref={detailRef} className="uc-detail">
          {selectedId === 'new' ? (
            <Panel title={t('uc.new')} testId="uc-detail">
              <UseCaseEditor key="new" initial={null} onSave={save} onCancel={() => replaceQuery({ uc: undefined })} />
            </Panel>
          ) : selected ? (
            <Panel title={loc(selected.name, lang)} testId="uc-detail" rationale="uc.detail.rationale">
              <TabList
                selectedValue={tab}
                onTabSelect={(_, d) => replaceQuery({ tab: d.value === 'edit' ? undefined : String(d.value) })}
                data-testid="uc-detail-tabs"
              >
                {TABS.filter((k) => k !== 'overview' || selected.presentation).map((k) => <Tab key={k} value={k}>{t(`uc.tab.${k}`)}</Tab>)}
              </TabList>
              <div className="uc-detail-meta">
                <Badge appearance="tint">{t(personaLabel(selected.persona))}</Badge>
                <Badge appearance="outline" color={selected.status === 'draft' ? 'warning' : 'informative'}>{t(selected.status === 'draft' ? 'uc.origin.draft' : selected.origin === 'derived' ? 'uc.origin.derived' : 'uc.origin.registered')}</Badge>
                {selected.origin === 'derived' && <Button size="small" appearance="primary" onClick={() => registerAsIs(selected)}>{t('uc.registerAsIs')}</Button>}
              </div>
              {basedOn && <p className="muted" data-testid="uc-based-on">{t('uc.ai.basedOn', { name: loc(basedOn.name, lang) })}</p>}
              <div className="uc-read-aloud">
                <Switch checked={readAloud && speechSupported()} disabled={!speechSupported()} label={t('uc.speech.toggle')} onChange={(_, d) => setReadAloud(d.checked)} />
                <span className="muted">{speechSupported() ? t('uc.speech.local') : t('uc.speech.unsupported')}</span>
                <Link inline className="text-action" onClick={openAiSettings}>{t('uc.speech.azureLink')}</Link>
              </div>
              <div className="uc-tab-body" role="tabpanel" aria-label={t(`uc.tab.${tab}`)}>
                {tab === 'overview' && <UseCaseOverview uc={selected} />}
                {tab === 'edit' && (
                  <UseCaseEditor
                    key={`${selected.id}-${selected.updatedAt}-${lang}`}
                    initial={selected}
                    onSave={save}
                    onCancel={() => replaceQuery({ uc: undefined, tab: undefined })}
                    onDelete={selected.origin === 'registered' ? () => remove(selected) : undefined}
                  />
                )}
                {tab === 'storyboard' && <StoryboardTab key={selected.id} uc={selected} readAloud={readAloud} onOpenMock={() => replaceQuery({ tab: 'mock' })} />}
                {tab === 'mock' && <MockTab key={selected.id} uc={selected} />}
              </div>
              {selected.relatedIds.some((id) => getEntity(id)) && (
                <div className="uc-related">
                  <span className="muted">{t('uc.related')}</span>
                  <ul className="ref-list">{selected.relatedIds.filter((id) => getEntity(id)).map((id) => <li key={id}><EntityRef id={id} /></li>)}</ul>
                </div>
              )}
              {reduced && tab === 'storyboard' && <p className="muted">{t('uc.reducedNote')}</p>}
            </Panel>
          ) : (
            <Panel title={t('uc.detail.none')} testId="uc-detail">
              <p className="muted">{t('uc.detail.noneHint')}</p>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
