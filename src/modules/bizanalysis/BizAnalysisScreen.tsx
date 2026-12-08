import { useMemo, useState } from 'react';
import { Badge, Button, MessageBar, MessageBarBody, Tab, TabList } from '@fluentui/react-components';
import { Add16Regular, ArrowDownload16Regular, ArrowUpload16Regular, Delete16Regular, Edit16Regular } from '@fluentui/react-icons';
import { RequirementEvidenceExtension, type BaList, type ProcessMining } from '../../data/extensionSchemas.ts';
import { loaded } from '../../data/pack.ts';
import { useI18n, type MessageKey } from '../../i18n/index.ts';
import { usePackVersion } from '../../state/packEdits.ts';
import { replaceQuery, useRoute } from '../../state/router.ts';
import { useSettings } from '../../state/settings.ts';
import { loc } from '../../state/text.ts';
import { PageHeader, Panel } from '../../ui/Panel.tsx';
import { buildProcess } from '../process/model.ts';
import { effectiveWorkflow, useProcessEdits } from '../process/store.ts';
import { BackToHome, ScrollRegion, useTargetNames } from '../project/common.tsx';
import { saveTextAs } from '../project/saveFile.ts';
import { useProjUi } from '../project/stores.ts';
import { RISK_LABEL } from '../project/analysisPackageFacts.ts';
import { ItemDialog, type Choices } from './ItemDialog.tsx';
import type { EditKind } from './fields.ts';
import { adkarViews, aggregateSurvey, capabilityHeat, HEAT_ACTION_LABEL, journeyStages, mergeSurvey, painCauseRows, surveyQuestions, worstStage } from './insights.ts';
import { MiningImport } from './MiningImport.tsx';
import { effectiveBa, freeId, removeItem, saveBa, setMining, upsertItem, useBaEdits, type Ba } from './store.ts';
import { AdkarTable, HeatmapGrid, JourneyCurve, JourneyTable, MiningView, RiskMatrix } from './views.tsx';
import './bizanalysis.css';

export const BA_TABS = ['capabilities', 'processes', 'risks', 'decisions', 'journeys', 'change', 'mining'] as const;
type BaTab = (typeof BA_TABS)[number];
const PREFIX: Record<Exclude<BaList, 'processes'>, string> = { capabilities: 'cap', risks: 'risk', decisions: 'dec', journeys: 'jr', stakeholders: 'sh' };

type Item = Record<string, unknown>;
interface Editing { kind: EditKind; item: Item | null; base: Item; journeyId?: string }

/**
 * FR-402: the business analysis data of the project — capabilities (heatmap), process attributes, risks and controls,
 * decisions, customer journeys (Service Blueprint), change adoption (ADKAR) and process mining — written, imported and
 * analysed here. Edits are the project's own (scoped store) and feed the business analysis documents (FR-401).
 */
export function BizAnalysisScreen() {
  const { t, lang } = useI18n();
  const route = useRoute();
  const tabQ = route.query.get('tab');
  const tab: BaTab = (BA_TABS as readonly string[]).includes(tabQ ?? '') ? tabQ as BaTab : 'capabilities';
  const audience = useSettings((s) => s.audience);
  const version = usePackVersion((s) => s.version);
  const stored = useBaEdits((s) => s.value);
  const storedProcess = useProcessEdits((s) => s.value);
  const names = useTargetNames();
  const { data, origin, stale } = useMemo(() => effectiveBa(stored), [stored, storedProcess, version]);
  const workflow = effectiveWorkflow(storedProcess).workflow;
  const model = useMemo(() => (workflow ? buildProcess(workflow) : null), [workflow]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [status, setStatus] = useState('');
  const by = () => useProjUi.getState().editor.trim() || t('ba.edit.someone');
  const stamp = (item: Item) => ({ ...item, by: by(), at: new Date().toISOString() });
  const save = (next: Ba) => saveBa(next);

  const evidence = useMemo(() => RequirementEvidenceExtension.safeParse(loaded.pack.extensions?.requirementEvidence).data?.items ?? [], [version]);
  const entities = loaded.pack.entities;
  const choices: Choices = useMemo(() => ({
    stages: model?.steps.map((s) => ({ id: s.id, label: loc(s.name, lang) })) ?? [],
    issues: entities.filter((e) => e.kind === 'issue').map((e) => ({ id: e.id, label: loc(e.name, lang) })),
    solutions: entities.filter((e) => e.kind === 'solution').map((e) => ({ id: e.id, label: loc(e.name, lang) })),
    kpis: entities.filter((e) => e.kind === 'kpi').map((e) => ({ id: e.id, label: loc(e.name, lang) })),
    evidence: evidence.filter((e) => ['inquiry', 'complaint', 'incident', 'feedback'].includes(e.kind)).map((e) => ({ id: e.id, label: loc(e.title, lang) })),
    capabilities: (data.capabilities ?? []).map((c) => ({ id: c.id, label: loc(c.name, lang) })),
    journeys: (data.journeys ?? []).map((j) => ({ id: j.id, label: loc(j.name, lang) })),
  }), [model, entities, evidence, data, lang]);
  const nameOf = (id: string) => {
    for (const list of Object.values(choices)) { const c = list.find((x) => x.id === id); if (c) return c.label; }
    return id;
  };

  if (audience === 'external') {
    return (
      <div className="screen proj-screen ba-screen">
        <PageHeader title={t('ba.title')} subtitle={t('ba.subtitle')} actions={<BackToHome />} />
        <MessageBar intent="info" className="span-full"><MessageBarBody>{t('ba.external')}</MessageBarBody></MessageBar>
      </div>
    );
  }

  const openNew = (kind: EditKind, extra: Item = {}) => {
    const list = kind === 'journeyStages' ? 'journeys' : kind;
    const base: Item = kind === 'processes' ? { sourceIds: [] } : kind === 'journeyStages' ? { id: `jst-${Date.now().toString(36)}`, ...extra } : { id: freeId(data, list, PREFIX[list as Exclude<BaList, 'processes'>]), sourceIds: [], ...(kind === 'risks' ? { controls: [] } : {}), ...(kind === 'journeys' ? { stages: [] } : {}) };
    setEditing({ kind, item: null, base });
  };
  const onSave = (item: Item) => {
    if (!editing) return;
    if (editing.kind === 'journeyStages') {
      const { journeyId, ...stage } = item;
      // A stage keeps its place when edited; it moves to the end of another journey when that journey is chosen.
      const journeys = (data.journeys ?? []).map((j) => {
        const at = j.stages.findIndex((s) => s.id === stage.id);
        const rest = j.stages.filter((s) => s.id !== stage.id);
        if (j.id !== journeyId) return at < 0 ? j : { ...stamp(j), stages: rest };
        const stages = [...rest];
        stages.splice(at < 0 ? stages.length : at, 0, stage as (typeof stages)[number]);
        return { ...stamp(j), stages };
      });
      save({ ...data, journeys: journeys as Ba['journeys'] });
    } else save(upsertItem(data, editing.kind, stamp(item)));
    setEditing(null);
  };
  const remove = (list: BaList, id: string) => save(removeItem(data, list, id));
  const removeStage = (journeyId: string, stageId: string) => save({ ...data, journeys: (data.journeys ?? []).map((j) => (j.id === journeyId ? { ...stamp(j), stages: j.stages.filter((s) => s.id !== stageId) } : j)) as Ba['journeys'] });
  const actions = (list: BaList, item: Item, id: string) => (
    <span className="ba-actions">
      <Button size="small" icon={<Edit16Regular />} aria-label={t('ba.edit.edit', { name: id })} onClick={() => setEditing({ kind: list, item, base: item })} data-testid={`ba-edit-${id}`} />
      <Button size="small" icon={<Delete16Regular />} aria-label={t('ba.edit.delete', { name: id })} onClick={() => remove(list, id)} data-testid={`ba-delete-${id}`} />
    </span>
  );
  const basis = (x: { sourceIds?: string[]; by?: string | undefined }) => (x.by ? t('ba.basis.person', { by: x.by }) : x.sourceIds?.length ? t('ba.basis.source', { n: x.sourceIds.length }) : '—');
  const controlNames = (list: { name: Parameters<typeof loc>[0] }[]) => list.map((c) => loc(c.name, lang)).join(' / ');
  const ids = (list: string[] | undefined) => (list ?? []).map(nameOf).join(', ') || '—';

  const heat = capabilityHeat(data.capabilities ?? [], entities.filter((e) => e.kind === 'solution') as never, lang);
  const adkar = adkarViews(data.stakeholders ?? [], lang);
  const changeName = names.project;
  const importSurvey = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    const { groups, skipped } = aggregateSurvey(await f.text());
    if (!groups.length) { setStatus(t('ba.chg.importNone')); return; }
    save({ ...data, stakeholders: mergeSurvey(data.stakeholders ?? [], groups, by(), new Date().toISOString(), (i) => `${freeId(data, 'stakeholders', 'sh')}-${i}`) });
    setStatus(t('ba.chg.imported', { n: groups.length, skipped }));
  };

  return (
    <div className="screen proj-screen ba-screen">
      <PageHeader title={t('ba.title')} subtitle={t('ba.subtitle')} actions={<BackToHome />} />
      <p className="muted span-full" data-testid="ba-origin">
        {t(`ba.origin.${origin}` as MessageKey)}{stale ? ` ${t('ba.origin.stale')}` : ''}{' '}
        {origin === 'edited' && <Button size="small" appearance="subtle" onClick={() => useBaEdits.getState().set(null)} data-testid="ba-reset">{t('ba.origin.reset')}</Button>}
      </p>
      <TabList className="span-full" selectedValue={tab} onTabSelect={(_, d) => replaceQuery({ tab: String(d.value) })} aria-label={t('ba.tabs')}>
        {BA_TABS.map((k) => <Tab key={k} value={k} data-testid={`ba-tab-${k}`}>{t(`ba.tab.${k}` as MessageKey)}</Tab>)}
      </TabList>

      {tab === 'capabilities' && (
        <Panel title={t('ba.cap.title')} className="span-full" testId="ba-capabilities" note="ba.cap.note">
          <HeatmapGrid rows={heat} />
          <ScrollRegion label={t('ba.cap.table')}>
            <table className="proj-table" data-testid="ba-cap-table">
              <thead><tr><th scope="col">{t('ba.f.name')}</th><th scope="col">{t('ba.f.role')}</th><th scope="col">{t('ba.cap.maturity')}</th><th scope="col">{t('ba.f.importance')}</th><th scope="col">{t('ba.cap.priority')}</th><th scope="col">{t('ba.cap.action')}</th><th scope="col">{t('ba.f.issueIds')}</th><th scope="col">{t('ba.cap.solutions')}</th><th scope="col">{t('ba.basis')}</th><th scope="col"><span className="visually-hidden">{t('ba.edit.actions')}</span></th></tr></thead>
              <tbody>{heat.map((r) => {
                const item = (data.capabilities ?? []).find((c) => c.id === r.id)!;
                return (
                  <tr key={r.id}>
                    <th scope="row">{'\u00a0'.repeat(r.depth * 2)}{r.name}</th>
                    <td>{r.role ? t(`ba.o.role.${r.role}` as MessageKey) : '—'}</td>
                    <td>{`${r.maturity ?? '—'} → ${r.target ?? '—'}`}</td><td>{r.importance ?? '—'}</td><td>{r.priority ?? '—'}</td>
                    <td>{HEAT_ACTION_LABEL[r.action][lang]}</td><td>{ids(r.issueIds)}</td><td>{ids(r.solutionIds)}</td><td>{basis(item)}</td>
                    <td>{actions('capabilities', item, r.id)}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </ScrollRegion>
          <Button icon={<Add16Regular />} onClick={() => openNew('capabilities')} data-testid="ba-add-capabilities">{t('ba.add.capabilities')}</Button>
        </Panel>
      )}

      {tab === 'processes' && (
        <Panel title={t('ba.prc.title')} className="span-full" testId="ba-processes" note="ba.prc.note">
          {!model && <p className="muted">{t('ba.prc.noProcess')}</p>}
          {model && (
            <ScrollRegion label={t('ba.prc.title')}>
              <table className="proj-table" data-testid="ba-prc-table">
                <thead><tr><th scope="col">{t('ba.f.stageId')}</th><th scope="col">{t('ba.f.pcfId')}</th><th scope="col">{t('ba.f.ownerRole')}</th><th scope="col">{t('ba.f.exceptionRatePct')}</th><th scope="col">{t('ba.f.transformOptions')}</th><th scope="col">{t('ba.f.issueIds')}</th><th scope="col">{t('ba.prc.confirmed')}</th><th scope="col"><span className="visually-hidden">{t('ba.edit.actions')}</span></th></tr></thead>
                <tbody>{model.steps.map((s) => {
                  const p = (data.processes ?? []).find((x) => x.stageId === s.id);
                  return (
                    <tr key={s.id}>
                      <th scope="row">{loc(s.name, lang)}</th>
                      <td>{p?.pcfId ?? '—'}</td><td>{p?.ownerRole ? loc(p.ownerRole, lang) : '—'}</td><td>{p?.exceptionRatePct ?? '—'}</td>
                      <td>{(p?.options ?? []).map((o) => t(`ba.o.option.${o}` as MessageKey)).join(', ') || '—'}</td><td>{ids(p?.issueIds)}</td>
                      <td>{p?.confirmation ? `${p.confirmation.by} ${p.confirmation.at}` : '—'}</td>
                      <td>
                        <Button size="small" icon={<Edit16Regular />} aria-label={t('ba.edit.edit', { name: loc(s.name, lang) })} onClick={() => setEditing({ kind: 'processes', item: p ?? null, base: { stageId: s.id, sourceIds: [] } })} data-testid={`ba-edit-prc-${s.id}`} />
                        {p && <Button size="small" icon={<Delete16Regular />} aria-label={t('ba.edit.delete', { name: loc(s.name, lang) })} onClick={() => remove('processes', s.id)} />}
                      </td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </ScrollRegion>
          )}
        </Panel>
      )}

      {tab === 'risks' && (
        <Panel title={t('ba.risk.title')} className="span-full" testId="ba-risks" note="ba.risk.note">
          <RiskMatrix risks={data.risks ?? []} />
          <ScrollRegion label={t('ba.risk.title')}>
            <table className="proj-table" data-testid="ba-risk-table">
              <thead><tr><th scope="col">{t('ba.f.title')}</th><th scope="col">{t('ba.f.category')}</th><th scope="col">{t('ba.risk.score')}</th><th scope="col">{t('ba.f.controls')}</th><th scope="col">{t('ba.f.ownerRole')}</th><th scope="col">{t('ba.f.residual')}</th><th scope="col">{t('ba.basis')}</th><th scope="col"><span className="visually-hidden">{t('ba.edit.actions')}</span></th></tr></thead>
              <tbody>{(data.risks ?? []).map((r) => (
                <tr key={r.id}>
                  <th scope="row">{`${r.id} ${loc(r.title, lang)}`}</th><td>{RISK_LABEL[r.category]![lang]}</td>
                  <td>{r.likelihood && r.impact ? `${r.likelihood} × ${r.impact} = ${r.likelihood * r.impact}` : t('ba.risk.unrated')}</td>
                  <td>{r.controls.length ? controlNames(r.controls) : <Badge appearance="tint" color="danger">{t('ba.risk.noControl')}</Badge>}</td>
                  <td>{r.ownerRole ? loc(r.ownerRole, lang) : '—'}</td><td>{r.residual ?? '—'}</td><td>{basis(r)}</td>
                  <td>{actions('risks', r, r.id)}</td>
                </tr>
              ))}</tbody>
            </table>
          </ScrollRegion>
          <Button icon={<Add16Regular />} onClick={() => openNew('risks')} data-testid="ba-add-risks">{t('ba.add.risks')}</Button>
        </Panel>
      )}

      {tab === 'decisions' && (
        <Panel title={t('ba.dec.title')} className="span-full" testId="ba-decisions" note="ba.dec.note">
          <ScrollRegion label={t('ba.dec.title')}>
            <table className="proj-table" data-testid="ba-dec-table">
              <thead><tr><th scope="col">{t('ba.f.question')}</th><th scope="col">{t('ba.f.deciderRole')}</th><th scope="col">{t('ba.f.due')}</th><th scope="col">{t('ba.f.decisionOptions')}</th><th scope="col">{t('ba.f.status')}</th><th scope="col">{t('ba.basis')}</th><th scope="col"><span className="visually-hidden">{t('ba.edit.actions')}</span></th></tr></thead>
              <tbody>{(data.decisions ?? []).map((d) => (
                <tr key={d.id}>
                  <th scope="row">{loc(d.question, lang)}</th><td>{loc(d.deciderRole, lang)}</td><td>{d.due ?? '—'}</td>
                  <td>{(d.options ?? []).map((o) => loc(o, lang)).join(' / ') || '—'}</td>
                  <td>{t(`ba.o.status.${d.status}` as MessageKey)}{d.outcome ? `: ${loc(d.outcome, lang)}` : ''}</td><td>{basis(d)}</td>
                  <td>{actions('decisions', d, d.id)}</td>
                </tr>
              ))}</tbody>
            </table>
          </ScrollRegion>
          <Button icon={<Add16Regular />} onClick={() => openNew('decisions')} data-testid="ba-add-decisions">{t('ba.add.decisions')}</Button>
        </Panel>
      )}

      {tab === 'journeys' && (
        <Panel title={t('ba.jr.title')} className="span-full" testId="ba-journeys" note="ba.jr.note">
          {(data.journeys ?? []).map((j) => {
            const stages = journeyStages(j, evidence, lang);
            const worst = worstStage(stages);
            return (
              <section key={j.id} className="ba-journey" aria-labelledby={`ba-jr-${j.id}`} data-testid={`ba-journey-${j.id}`}>
                <h3 id={`ba-jr-${j.id}`} className="proj-h3">{loc(j.name, lang)}{j.persona ? ` — ${loc(j.persona, lang)}` : ''} {actions('journeys', j, j.id)}</h3>
                {worst && <p data-testid="ba-journey-worst">{t('ba.jr.worst', { stage: worst.name })}</p>}
                <JourneyCurve stages={stages} label={loc(j.name, lang)} />
                <JourneyTable stages={stages} nameOf={nameOf} />
                <div className="proj-row">
                  {j.stages.map((s) => (
                    <span key={s.id} className="ba-actions">
                      <Button size="small" icon={<Edit16Regular />} onClick={() => setEditing({ kind: 'journeyStages', item: { ...s, journeyId: j.id }, base: { ...s, journeyId: j.id } })} data-testid={`ba-edit-${s.id}`}>{loc(s.name, lang)}</Button>
                      <Button size="small" icon={<Delete16Regular />} aria-label={t('ba.edit.delete', { name: loc(s.name, lang) })} onClick={() => removeStage(j.id, s.id)} />
                    </span>
                  ))}
                  <Button size="small" icon={<Add16Regular />} onClick={() => openNew('journeyStages', { journeyId: j.id })} data-testid={`ba-add-stage-${j.id}`}>{t('ba.add.stage')}</Button>
                </div>
              </section>
            );
          })}
          {(data.journeys ?? []).length > 0 && (
            <>
              <h3 className="proj-h3">{t('ba.jr.painCause')}</h3>
              <ScrollRegion label={t('ba.jr.painCause')}>
                <table className="proj-table" data-testid="ba-pain-cause">
                  <thead><tr><th scope="col">{t('ba.jr.stage')}</th><th scope="col">{t('ba.f.painPoints')}</th><th scope="col">{t('ba.jr.voc')}</th><th scope="col">{t('ba.f.backstage')}</th><th scope="col">{t('ba.f.issueIds')}</th><th scope="col">{t('ba.jr.causes')}</th></tr></thead>
                  <tbody>{painCauseRows(data.journeys ?? [], evidence, entities.filter((e) => e.kind === 'issue') as never, lang).map((r, i) => (
                    <tr key={i}><td>{r.stage}</td><td>{r.pain}</td><td>{r.vocCount || '—'}</td><td>{ids(r.backstageIds)}</td><td>{ids(r.issueIds)}</td><td>{r.causeIds.map((id) => { const e = loaded.byId.get(id); return e ? loc(e.name, lang) : id; }).join(', ') || '—'}</td></tr>
                  ))}</tbody>
                </table>
              </ScrollRegion>
            </>
          )}
          <Button icon={<Add16Regular />} onClick={() => openNew('journeys')} data-testid="ba-add-journeys">{t('ba.add.journeys')}</Button>
        </Panel>
      )}

      {tab === 'change' && (
        <Panel title={t('ba.chg.title')} className="span-full" testId="ba-change" note="ba.chg.note">
          <AdkarTable views={adkar} />
          <div className="proj-row">
            {(data.stakeholders ?? []).map((s) => <span key={s.id}>{actions('stakeholders', s, s.id)}<span className="muted">{loc(s.group, lang)}</span></span>)}
          </div>
          <div className="proj-row">
            <Button icon={<Add16Regular />} onClick={() => openNew('stakeholders')} data-testid="ba-add-stakeholders">{t('ba.add.stakeholders')}</Button>
            <Button icon={<ArrowDownload16Regular />} onClick={() => void saveTextAs(`adkar-survey-${lang}.md`, surveyQuestions(lang, changeName), 'text/markdown', 'Markdown').then((r) => setStatus(r === 'cancelled' ? '' : t('ba.chg.surveySaved')))} data-testid="ba-survey-download">{t('ba.chg.survey')}</Button>
            <label className="ba-file">
              <ArrowUpload16Regular />
              <span>{t('ba.chg.import')}</span>
              <input type="file" accept=".csv,text/csv" onChange={(e) => { void importSurvey(e.target.files); e.target.value = ''; }} data-testid="ba-survey-file" />
            </label>
          </div>
          <p role="status" data-testid="ba-change-status">{status}</p>
        </Panel>
      )}

      {tab === 'mining' && (
        <Panel title={t('ba.min.title')} className="span-full" testId="ba-mining" note="ba.min.note">
          <MiningImport
            model={model}
            hasResult={!!data.processMining}
            onMined={(m: ProcessMining) => save(setMining(data, { ...m, by: by(), at: new Date().toISOString() }))}
            onRemove={() => save(setMining(data, null))}
          />
          {data.processMining ? <MiningView m={data.processMining} model={model} nameOf={nameOf} /> : <p className="muted">{t('ba.min.none')}</p>}
        </Panel>
      )}

      {editing && (
        <ItemDialog
          key={`${editing.kind}-${String(editing.base.id ?? editing.base.stageId)}`}
          kind={editing.kind}
          item={editing.item}
          base={editing.base}
          choices={choices}
          title={t(editing.item ? 'ba.edit.titleEdit' : 'ba.edit.titleNew', { kind: t(`ba.kind.${editing.kind}` as MessageKey) })}
          onSave={onSave}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
