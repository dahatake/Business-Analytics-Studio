import { useMemo, useRef, useState } from 'react';
import { Badge, Button, Link, Radio, RadioGroup, Select, Switch, Tab, TabList } from '@fluentui/react-components';
import { Add20Regular, ArrowRedo20Regular, ArrowUndo20Regular, FullScreenMaximize20Regular, Play20Regular, Sparkle20Regular } from '@fluentui/react-icons';
import { getEntity, loaded } from '../../data/pack.ts';
import { useI18n } from '../../i18n/index.ts';
import { UndoStack } from '../../state/history.ts';
import { usePackVersion } from '../../state/packEdits.ts';
import { PERSONA_VIEWS, personaLabel, type Persona } from '../../state/personas.ts';
import { useCurrentScope } from '../../state/projects.ts';
import { replaceQuery, useRoute } from '../../state/router.ts';
import { useReducedMotion } from '../../state/motion.ts';
import { useSettings } from '../../state/settings.ts';
import { loc } from '../../state/text.ts';
import { EntityRef } from '../../ui/EntityRef.tsx';
import { isHidden } from '../../ui/cardSpecs.ts';
import { PageHeader, Panel } from '../../ui/Panel.tsx';
import { openAiSettings } from '../ai/uiStore.ts';
import { AnimationPlayer } from './AnimationPlayer.tsx';
import { MockApp } from './MockApp.tsx';
import { StoryPlayer } from './StoryPlayer.tsx';
import { UseCaseDraftDialog } from './UseCaseDraftDialog.tsx';
import { UseCaseEditor } from './UseCaseEditor.tsx';
import { UseCaseOverview } from './UseCaseOverview.tsx';
import { openCandidates } from './derive.ts';
import { generateMockApp } from './mockapp.ts';
import { buildAnimation, buildStoryboard, SCENE_MS } from './scenes.ts';
import { speechSupported, useReadAloud } from './speech.ts';
import {
  isConfirmedUseCase, madeState, newUseCaseId, STORY_STYLES, useAnimations, useCaseVisible, useStoryboards, useUseCases, type StoryStyle, type UseCase,
} from './store.ts';
import './usecases.css';

type TabKey = 'overview' | 'edit' | 'animation' | 'storyboard' | 'mock';
const TABS: TabKey[] = ['overview', 'edit', 'animation', 'storyboard', 'mock'];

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

function AnimationTab({ uc, readAloud }: { uc: UseCase; readAloud: boolean }) {
  const { t } = useI18n();
  const records = useAnimations((s) => s.value);
  const setRecords = useAnimations((s) => s.set);
  const [createdNow, setCreatedNow] = useState(0);
  const rec = records[uc.id];
  const state = madeState(uc, rec);
  const timeline = useMemo(() => (rec ? buildAnimation(uc) : null), [rec, uc]);
  return (
    <div className="stack">
      <div className="toolbar">
        <MadeBadge state={state} />
        <Button appearance="primary" icon={<Play20Regular />} onClick={() => {
          setRecords((r) => ({ ...r, [uc.id]: { createdAt: new Date().toISOString() } }));
          setCreatedNow((n) => n + 1);
        }}>
          {state === 'none' ? t('uc.anim.create') : t('uc.anim.recreate')}
        </Button>
        <span className="muted">{t('uc.anim.hint', { sec: SCENE_MS / 1000 })}</span>
      </div>
      {state === 'stale' && <p className="muted" role="status">{t('uc.made.staleHint')}</p>}
      {timeline && <AnimationPlayer key={`${uc.id}-${createdNow}`} timeline={timeline} autoPlay={createdNow > 0} readAloud={readAloud} />}
    </div>
  );
}

function StoryboardTab({ uc, readAloud }: { uc: UseCase; readAloud: boolean }) {
  const { t, lang } = useI18n();
  const records = useStoryboards((s) => s.value);
  const setRecords = useStoryboards((s) => s.set);
  const rec = records[uc.id];
  const [style, setStyle] = useState<StoryStyle>(rec?.style ?? 'cinematic');
  const [playing, setPlaying] = useState(false);
  const state = madeState(uc, rec);
  const timeline = useMemo(() => (rec ? buildStoryboard(uc, rec.style ?? 'cinematic') : null), [rec, uc]);
  return (
    <div className="stack">
      <div className="uc-style-picker">
        <h3 className="subhead" id="uc-style-label">{t('uc.sb.style')}</h3>
        <RadioGroup layout="horizontal" value={style} onChange={(_, d) => setStyle(d.value as StoryStyle)} aria-labelledby="uc-style-label">
          {STORY_STYLES.map((s) => <Radio key={s} value={s} label={`${t(`uc.sb.style.${s}`)} — ${t(`uc.sb.styleHint.${s}`)}`} />)}
        </RadioGroup>
      </div>
      <div className="toolbar">
        <MadeBadge state={state} />
        <Button appearance="primary" onClick={() => setRecords((r) => ({ ...r, [uc.id]: { createdAt: new Date().toISOString(), style } }))}>
          {state === 'none' ? t('uc.sb.create') : t('uc.sb.recreate')}
        </Button>
        {timeline && <Button icon={<FullScreenMaximize20Regular />} onClick={() => setPlaying(true)}>{t('uc.sb.play')}</Button>}
      </div>
      {state === 'stale' && <p className="muted" role="status">{t('uc.made.staleHint')}</p>}
      {timeline && rec && (
        <>
          <p data-testid="uc-sb-total" data-total-ms={timeline.totalMs}>
            {t('uc.sb.total', { sec: (timeline.totalMs / 1000).toFixed(1), n: timeline.scenes.length, style: t(`uc.sb.style.${rec.style ?? 'cinematic'}`) })}
          </p>
          <div className="table-scroll" tabIndex={0} role="region" aria-label={t('uc.sb.scenes')}>
            <table className="data-table compact">
              <caption className="visually-hidden">{t('uc.sb.scenes')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('uc.sb.col.no')}</th>
                  <th scope="col">{t('uc.sb.col.kind')}</th>
                  <th scope="col">{t('uc.sb.col.heading')}</th>
                  <th scope="col">{t('uc.sb.col.telop')}</th>
                  <th scope="col">{t('uc.sb.col.caption')}</th>
                  <th scope="col">{t('uc.sb.col.seconds')}</th>
                </tr>
              </thead>
              <tbody>
                {timeline.scenes.map((s, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>{s.kind === 'step' ? t('uc.anim.step', { n: s.stepNo ?? 0 }) : t(`uc.sb.kind.${s.kind}`)}</td>
                    <td>{loc(s.heading, lang)}</td>
                    <td><strong>{loc(s.telop, lang)}</strong></td>
                    <td>{loc(s.subtitle, lang)}</td>
                    <td>{(s.durationMs / 1000).toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {playing && <StoryPlayer timeline={timeline} style={rec.style ?? 'cinematic'} readAloud={readAloud} onClose={() => setPlaying(false)} />}
        </>
      )}
    </div>
  );
}

function MockTab({ uc }: { uc: UseCase }) {
  const { t } = useI18n();
  const [gen, setGen] = useState(0);
  const screens = useMemo(() => (gen > 0 ? generateMockApp(uc) : null), [gen, uc]);
  return (
    <div className="stack">
      <div className="toolbar">
        <Button appearance="primary" onClick={() => setGen((g) => g + 1)}>{gen > 0 ? t('uc.mock.regenerate') : t('uc.mock.generate')}</Button>
        <span className="muted">{t('uc.mock.hint')}</span>
      </div>
      {screens && <MockApp key={gen} screens={screens} />}
    </div>
  );
}

/** /usecases — FR-158 registration and editing, FR-155〜157 animation, FR-163〜167 storyboard, FR-043 mock app. */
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
  const requestedTab: TabKey = (TABS as string[]).includes(route.query.get('tab') ?? '') ? (route.query.get('tab') as TabKey) : 'edit';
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
              {selected.relatedIds.some((id) => getEntity(id)) && (
                <div className="uc-related">
                  <span className="muted">{t('uc.related')}</span>
                  <ul className="ref-list">{selected.relatedIds.filter((id) => getEntity(id)).map((id) => <li key={id}><EntityRef id={id} /></li>)}</ul>
                </div>
              )}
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
                {tab === 'animation' && <AnimationTab key={selected.id} uc={selected} readAloud={readAloud} />}
                {tab === 'storyboard' && <StoryboardTab key={selected.id} uc={selected} readAloud={readAloud} />}
                {tab === 'mock' && <MockTab key={selected.id} uc={selected} />}
              </div>
              {reduced && (tab === 'animation' || tab === 'storyboard') && <p className="muted">{t('uc.reducedNote')}</p>}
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
