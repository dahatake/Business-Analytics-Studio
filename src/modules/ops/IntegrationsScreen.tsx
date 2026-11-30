import { useId, useState } from 'react';
import { Badge, Button, Checkbox, Input, Label, MessageBar, MessageBarBody, Select } from '@fluentui/react-components';
import { LINK_DIRECTIONS, LINK_STEPS, PARTNER_KINDS, RESOURCE_TYPES, type LinkStep } from '../../data/extensionSchemas.ts';
import { loaded } from '../../data/pack.ts';
import { useI18n, type MessageKey } from '../../i18n/index.ts';
import { useActiveProject } from '../../state/projects.ts';
import { loc } from '../../state/text.ts';
import { PageHeader, Panel } from '../../ui/Panel.tsx';
import {
  addPartner, addResource, effectiveExternalLinks, freeLinkId, linksForStep, removeLink, saveExternalLinks, setLinkSteps, stepsOf, unscopedLinks, useLinksEdits,
  type ExternalLinks, type LinkPartner, type LinkResource,
} from '../project/externalLinks.ts';
import './ops.css';

type T = ReturnType<typeof useI18n>['t'];

const stepName = (t: T, step: LinkStep) => t(`proj.step.${step}` as MessageKey);
const toggleStep = (steps: LinkStep[], step: LinkStep, on: boolean): LinkStep[] => (on ? [...steps, step] : steps.filter((x) => x !== step));

/** Which steps an item affects: numbered boxes keep a row short; each box is named by its step. */
function StepBoxes({ id, name, steps, onChange }: { id: string; name: string; steps: LinkStep[]; onChange: (next: LinkStep[]) => void }) {
  const { t } = useI18n();
  return (
    <div className="ops-steps" role="group" aria-label={`${t('ops.int.col.steps')}: ${name}`}>
      {LINK_STEPS.map((s, i) => (
        <Checkbox
          key={s}
          checked={steps.includes(s)}
          onChange={(_, d) => onChange(toggleStep(steps, s, !!d.checked))}
          label={String(i + 1)}
          aria-label={t('ops.int.stepOf', { step: String(i + 1), name: stepName(t, s) })}
          data-testid={`link-step-${id}-${s}`}
        />
      ))}
    </div>
  );
}

function StepPicker({ steps, onChange }: { steps: LinkStep[]; onChange: (next: LinkStep[]) => void }) {
  const { t } = useI18n();
  return (
    <fieldset className="ops-fieldset">
      <legend>{t('ops.int.add.steps')}</legend>
      {LINK_STEPS.map((s) => (
        <Checkbox key={s} checked={steps.includes(s)} onChange={(_, d) => onChange(toggleStep(steps, s, !!d.checked))} label={stepName(t, s)} data-testid={`add-step-${s}`} />
      ))}
    </fieldset>
  );
}

const sourceBadge = (t: T, item: { sourceIds?: string[] | undefined }) => (
  <Badge appearance="tint" color={item.sourceIds?.length ? 'success' : 'informative'}>{t(item.sourceIds?.length ? 'ops.int.sourced' : 'ops.int.unsourced')}</Badge>
);

const ordered = (steps: LinkStep[]) => LINK_STEPS.filter((s) => steps.includes(s));

function AddPartner({ links, onSave }: { links: ExternalLinks; onSave: (next: ExternalLinks) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<LinkPartner['kind']>('company');
  const [relation, setRelation] = useState('');
  const [steps, setSteps] = useState<LinkStep[]>([]);
  const [invalid, setInvalid] = useState(false);
  const nameId = useId();
  const kindId = useId();
  const relationId = useId();
  const submit = () => {
    if (!name.trim() || !relation.trim() || !steps.length) {
      setInvalid(true);
      return;
    }
    onSave(addPartner(links, { id: freeLinkId(links, 'link'), name: name.trim(), kind, relation: relation.trim(), steps: ordered(steps) }));
    setName('');
    setRelation('');
    setSteps([]);
    setInvalid(false);
  };
  return (
    <section className="ops-add" aria-labelledby={`${nameId}-h`} data-testid="add-partner">
      <h3 id={`${nameId}-h`} className="ops-subtitle">{t('ops.int.add.partner')}</h3>
      <div className="control">
        <Label htmlFor={nameId}>{t('ops.int.add.name')}</Label>
        <Input id={nameId} value={name} onChange={(_, d) => setName(d.value)} data-testid="add-partner-name" />
      </div>
      <div className="control">
        <Label htmlFor={kindId}>{t('ops.int.add.kind')}</Label>
        <Select id={kindId} value={kind} onChange={(_, d) => setKind(d.value as LinkPartner['kind'])}>
          {PARTNER_KINDS.map((k) => <option key={k} value={k}>{t(`ops.int.kind.${k}` as MessageKey)}</option>)}
        </Select>
      </div>
      <div className="control">
        <Label htmlFor={relationId}>{t('ops.int.add.relation')}</Label>
        <Input id={relationId} value={relation} onChange={(_, d) => setRelation(d.value)} data-testid="add-partner-relation" />
      </div>
      <StepPicker steps={steps} onChange={setSteps} />
      {invalid && <MessageBar intent="warning" role="alert"><MessageBarBody>{t('ops.int.add.invalid')}</MessageBarBody></MessageBar>}
      <Button onClick={submit} data-testid="add-partner-button">{t('ops.int.add.button')}</Button>
    </section>
  );
}

function AddResource({ links, onSave }: { links: ExternalLinks; onSave: (next: ExternalLinks) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [type, setType] = useState<LinkResource['type']>('api');
  const [provider, setProvider] = useState('');
  const [direction, setDirection] = useState<LinkResource['direction']>('receive');
  const [purpose, setPurpose] = useState('');
  const [steps, setSteps] = useState<LinkStep[]>([]);
  const [invalid, setInvalid] = useState(false);
  const nameId = useId();
  const typeId = useId();
  const providerId = useId();
  const directionId = useId();
  const purposeId = useId();
  const submit = () => {
    if (!name.trim() || !provider.trim() || !purpose.trim() || !steps.length) {
      setInvalid(true);
      return;
    }
    onSave(addResource(links, { id: freeLinkId(links, 'res'), name: name.trim(), type, provider: provider.trim(), direction, purpose: purpose.trim(), steps: ordered(steps) }));
    setName('');
    setProvider('');
    setPurpose('');
    setSteps([]);
    setInvalid(false);
  };
  return (
    <section className="ops-add" aria-labelledby={`${nameId}-h`} data-testid="add-resource">
      <h3 id={`${nameId}-h`} className="ops-subtitle">{t('ops.int.add.resource')}</h3>
      <div className="control">
        <Label htmlFor={nameId}>{t('ops.int.add.name')}</Label>
        <Input id={nameId} value={name} onChange={(_, d) => setName(d.value)} data-testid="add-resource-name" />
      </div>
      <div className="control">
        <Label htmlFor={typeId}>{t('ops.int.add.type')}</Label>
        <Select id={typeId} value={type} onChange={(_, d) => setType(d.value as LinkResource['type'])}>
          {RESOURCE_TYPES.map((k) => <option key={k} value={k}>{t(`ops.int.type.${k}` as MessageKey)}</option>)}
        </Select>
      </div>
      <div className="control">
        <Label htmlFor={providerId}>{t('ops.int.add.provider')}</Label>
        <Input id={providerId} value={provider} onChange={(_, d) => setProvider(d.value)} data-testid="add-resource-provider" />
      </div>
      <div className="control">
        <Label htmlFor={directionId}>{t('ops.int.add.direction')}</Label>
        <Select id={directionId} value={direction} onChange={(_, d) => setDirection(d.value as LinkResource['direction'])}>
          {LINK_DIRECTIONS.map((k) => <option key={k} value={k}>{t(`ops.int.direction.${k}` as MessageKey)}</option>)}
        </Select>
      </div>
      <div className="control">
        <Label htmlFor={purposeId}>{t('ops.int.add.purpose')}</Label>
        <Input id={purposeId} value={purpose} onChange={(_, d) => setPurpose(d.value)} data-testid="add-resource-purpose" />
      </div>
      <StepPicker steps={steps} onChange={setSteps} />
      {invalid && <MessageBar intent="warning" role="alert"><MessageBarBody>{t('ops.int.add.invalid')}</MessageBarBody></MessageBar>}
      <Button onClick={submit} data-testid="add-resource-button">{t('ops.int.add.button')}</Button>
    </section>
  );
}

/**
 * /integrations (FR-392): what the project connects to at business grain: the other companies and departments, and the
 * external APIs and data, each with the steps it affects. The same list feeds every step's analysis, the drafts and the
 * requirements definition. The technical catalog (docs/integration-catalog.md) is a developer inventory, not shown here.
 */
export function IntegrationsScreen() {
  const { t, lang } = useI18n();
  const { project } = useActiveProject();
  const stored = useLinksEdits((s) => s.value);
  const { links, origin } = effectiveExternalLinks(loaded, stored);
  const save = (next: ExternalLinks) => saveExternalLinks(loaded, next);
  const unscoped = unscopedLinks(links);
  const stepLegend = LINK_STEPS.map((s, i) => `${i + 1} ${stepName(t, s)}`).join(' / ');
  const names = (list: { name: LinkPartner['name'] }[]) => (list.length ? list.map((x) => loc(x.name, lang)).join(lang === 'ja' ? '、' : ', ') : '—');

  return (
    <div className="screen screen-ops">
      <PageHeader
        title={t('ops.nav.integrations')}
        subtitle={project ? t('ops.int.subtitleProject', { project: project.name }) : t('ops.int.subtitleDemo')}
      />
      <Panel title={t('ops.int.summary')} rationale="ops.int.summaryWhy" testId="int-summary" className="span-full">
        <p data-testid="int-counts">{t('ops.int.counts', { partners: links.partners.length, resources: links.resources.length })}</p>
        <p className="muted" data-testid="int-origin">{t(`ops.int.origin.${origin}` as MessageKey)}</p>
        {unscoped > 0 && <MessageBar intent="warning" data-testid="int-unscoped"><MessageBarBody>{t('ops.int.unscoped', { count: unscoped })}</MessageBarBody></MessageBar>}
        <div className="table-scroll" role="region" aria-label={t('ops.int.summary')} tabIndex={0}>
          <table className="data-table">
            <thead>
              <tr><th scope="col">{t('ops.int.col.step')}</th><th scope="col">{t('ops.int.col.partners')}</th><th scope="col">{t('ops.int.col.resources')}</th></tr>
            </thead>
            <tbody>
              {LINK_STEPS.map((s, i) => {
                const here = linksForStep(links, s);
                return (
                  <tr key={s} data-testid={`int-step-${s}`}>
                    <th scope="row">{`${i + 1}. ${stepName(t, s)}`}</th>
                    <td data-testid={`int-step-${s}-partners`}>{names(here.partners)}</td>
                    <td data-testid={`int-step-${s}-resources`}>{names(here.resources)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {origin === 'edited' && <div className="ops-row"><Button size="small" onClick={() => useLinksEdits.getState().reset()} data-testid="int-reset">{t('ops.int.reset')}</Button></div>}
      </Panel>
      <Panel title={t('ops.int.partners')} rationale="ops.int.partnersWhy" testId="int-partners" className="span-full">
        <p className="muted">{t('ops.int.stepNumbers', { list: stepLegend })}</p>
        {links.partners.length === 0 ? <p>{t('ops.int.none')}</p> : (
          <div className="table-scroll" role="region" aria-label={t('ops.int.partners')} tabIndex={0}>
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">{t('ops.int.col.name')}</th><th scope="col">{t('ops.int.col.kind')}</th><th scope="col">{t('ops.int.col.relation')}</th>
                  <th scope="col">{t('ops.int.col.steps')}</th><th scope="col">{t('ops.int.col.sources')}</th><th scope="col">{t('ops.int.col.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {links.partners.map((p) => (
                  <tr key={p.id} data-testid={`link-${p.id}`}>
                    <th scope="row">{loc(p.name, lang)}</th>
                    <td>{t(`ops.int.kind.${p.kind}` as MessageKey)}</td>
                    <td>{loc(p.relation, lang)}</td>
                    <td><StepBoxes id={p.id} name={loc(p.name, lang)} steps={stepsOf(p)} onChange={(next) => save(setLinkSteps(links, p.id, next))} /></td>
                    <td>{sourceBadge(t, p)}</td>
                    <td><Button size="small" onClick={() => save(removeLink(links, p.id))} aria-label={t('ops.int.removeItem', { name: loc(p.name, lang) })}>{t('ops.int.remove')}</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <AddPartner links={links} onSave={save} />
      </Panel>
      <Panel title={t('ops.int.resources')} rationale="ops.int.resourcesWhy" testId="int-resources" className="span-full">
        {links.resources.length === 0 ? <p>{t('ops.int.none')}</p> : (
          <div className="table-scroll" role="region" aria-label={t('ops.int.resources')} tabIndex={0}>
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">{t('ops.int.col.name')}</th><th scope="col">{t('ops.int.col.kind')}</th><th scope="col">{t('ops.int.col.provider')}</th>
                  <th scope="col">{t('ops.int.col.direction')}</th><th scope="col">{t('ops.int.col.purpose')}</th><th scope="col">{t('ops.int.col.steps')}</th>
                  <th scope="col">{t('ops.int.col.sources')}</th><th scope="col">{t('ops.int.col.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {links.resources.map((r) => (
                  <tr key={r.id} data-testid={`link-${r.id}`}>
                    <th scope="row">{loc(r.name, lang)}</th>
                    <td>{t(`ops.int.type.${r.type}` as MessageKey)}</td>
                    <td>{loc(r.provider, lang)}</td>
                    <td>{t(`ops.int.direction.${r.direction}` as MessageKey)}</td>
                    <td>{loc(r.purpose, lang)}</td>
                    <td><StepBoxes id={r.id} name={loc(r.name, lang)} steps={stepsOf(r)} onChange={(next) => save(setLinkSteps(links, r.id, next))} /></td>
                    <td>{sourceBadge(t, r)}</td>
                    <td><Button size="small" onClick={() => save(removeLink(links, r.id))} aria-label={t('ops.int.removeItem', { name: loc(r.name, lang) })}>{t('ops.int.remove')}</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <AddResource links={links} onSave={save} />
      </Panel>
    </div>
  );
}
