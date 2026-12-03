import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Checkbox, Field, Input, Textarea } from '@fluentui/react-components';
import { Add20Regular, Sparkle20Regular } from '@fluentui/react-icons';
import { loaded } from '../../data/pack.ts';
import { flushDeviceStorage, deviceStatus } from '../../data/deviceStorage.ts';
import { useI18n } from '../../i18n/index.ts';
import { commitPackChanges, newEntityId } from '../../state/packEdits.ts';
import { currentScope } from '../../state/projects.ts';
import { useSettings } from '../../state/settings.ts';
import { loc } from '../../state/text.ts';
import { hrefFor } from '../../state/router.ts';
import { Panel } from '../../ui/Panel.tsx';
import { EntityRef } from '../../ui/EntityRef.tsx';
import { AiProgress } from '../ai/AiProgress.tsx';
import type { CheckContext } from './deliverables.ts';
import { DataStateBadge } from './taskDraftsUi.tsx';
import { RUNG_TYPES, rungKey } from './solutionLadder.ts';
import { useDecisionInputs, useProjUi, useStrategy } from './stores.ts';
import { normalizeStrategy, setSolutionType } from './strategy.ts';
import { useProcessEdits } from '../process/store.ts';
import {
  evaluateProposal, PROPOSAL_CRITERIA, proposalBaseline, proposalSolution, proposalValid, useSolutionProposals, type SolutionProposal,
} from './solutionProposal.ts';

function ProposalEditor({ proposal, ctx }: { proposal: SolutionProposal; ctx: CheckContext }) {
  const { t, lang, fmt } = useI18n();
  const set = useSolutionProposals((s) => s.set);
  const scope = useSolutionProposals((s) => s.scope);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kept, setKept] = useState(false);
  useDecisionInputs((s) => s.value);
  useProcessEdits((s) => s.value);
  const abort = useRef<AbortController | null>(null);
  const latestContext = useRef(ctx);
  latestContext.current = ctx;
  useEffect(() => () => abort.current?.abort(), []);
  const adopted = ctx.pack.byId.get(proposal.id)?.kind === 'solution';
  const saved = proposal.evaluation;
  const stale = !!saved && saved.baseline !== proposalBaseline(proposal, ctx);
  const update = (patch: Partial<SolutionProposal>) => {
    setKept(false);
    set((value) => ({ ...value, [proposal.id]: { ...proposal, ...patch } }));
  };
  const evaluate = async () => {
    setBusy(true);
    setError(null);
    const controller = new AbortController();
    abort.current = controller;
    const baseline = proposalBaseline(proposal, ctx);
    try {
      const evaluation = await evaluateProposal(proposal, ctx, lang, controller.signal);
      if (controller.signal.aborted) return;
      const current = useSolutionProposals.getState();
      if (current.scope !== scope || loaded !== ctx.pack || JSON.stringify(current.value[proposal.id]) !== JSON.stringify(proposal)
        || baseline !== proposalBaseline(proposal, latestContext.current)) throw new Error(t('sol.proposal.stale'));
      update({ evaluation });
    } catch (value) {
      if (!controller.signal.aborted) setError(value instanceof Error ? value.message : String(value));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  const adopt = async () => {
    setBusy(true);
    setError(null);
    try {
      if (!saved) throw new Error(t('sol.proposal.stale'));
      const entity = proposalSolution(proposal, ctx, lang);
      await commitPackChanges([{ op: 'upsert', entity }], scope, ctx.pack);
      if (currentScope() !== scope) throw new Error(t('sol.proposal.stale'));
      useStrategy.getState().set((value) => setSolutionType(
        normalizeStrategy(value), proposal.id, RUNG_TYPES[saved.result.rung][0]!, useProjUi.getState().editor.trim(), new Date().toISOString(),
      ));
      await flushDeviceStorage();
      if (deviceStatus() !== 'saved') throw new Error(t('dlv.td.error.storage'));
    } catch (value) {
      setError(value instanceof Error ? value.message : String(value));
    } finally {
      setBusy(false);
    }
  };
  const remove = () => set((value) => {
    const next = { ...value };
    delete next[proposal.id];
    return next;
  });
  const keep = async () => {
    setBusy(true);
    setError(null);
    try {
      await flushDeviceStorage();
      if (deviceStatus() !== 'saved') throw new Error(t('dlv.td.error.storage'));
      setKept(true);
    } catch (value) {
      setError(value instanceof Error ? value.message : String(value));
    } finally {
      setBusy(false);
    }
  };
  const issues = ctx.pack.pack.entities.filter((entity) => entity.kind === 'issue');
  return (
    <section className="sol-draft-body" aria-label={proposal.name || t('sol.proposal.new')} data-testid={`sol-proposal-${proposal.id}`}>
      <h3 className="proj-h3">{proposal.name || t('sol.proposal.new')}{' '}<Badge appearance="tint" color={adopted ? 'success' : 'warning'}>{t(adopted ? 'sol.proposal.adopted' : 'sol.proposal.draft')}</Badge></h3>
      {adopted ? (
        <p><a href={hrefFor(`/entity/${proposal.id}`)}>{t('sol.proposal.open')}</a></p>
      ) : (
        <>
          <DataStateBadge state="human" />
          <Field label={t('sol.proposal.name')} required>
            <Input value={proposal.name} disabled={busy} onChange={(_, d) => update({ name: d.value })} data-testid="sol-proposal-name" />
          </Field>
          <Field label={t('sol.proposal.description')} required hint={t('sol.proposal.descriptionHint')}>
            <Textarea value={proposal.description} disabled={busy} resize="vertical" rows={4} onChange={(_, d) => update({ description: d.value })} data-testid="sol-proposal-description" />
          </Field>
          <fieldset disabled={busy}>
            <legend>{t('sol.proposal.issues')}</legend>
            {issues.map((issue) => (
              <Checkbox key={issue.id} checked={proposal.issueIds.includes(issue.id)} label={loc(issue.name, lang)}
                onChange={(_, d) => update({ issueIds: d.checked ? [...proposal.issueIds, issue.id] : proposal.issueIds.filter((id) => id !== issue.id) })}
                data-testid={`sol-proposal-issue-${issue.id}`} />
            ))}
          </fieldset>
          <div className="proj-row">
            <Button icon={<Sparkle20Regular />} disabled={busy || !proposalValid(proposal, ctx)} onClick={() => void evaluate()} data-testid="sol-proposal-evaluate">{t('sol.proposal.evaluate')}</Button>
            <Button disabled={busy} onClick={remove} data-testid="sol-proposal-discard">{t('sol.proposal.discard')}</Button>
          </div>
        </>
      )}
      {busy && <AiProgress stage="generate" />}
      {error && <p role="alert">{t('sol.proposal.error', { detail: error })}</p>}
      {saved && (
        <div data-testid="sol-proposal-evaluation">
          <h4 className="proj-h3">{t('sol.proposal.evaluation')}</h4>
          <DataStateBadge state="estimate" />
          <p className="muted">{t('sol.proposal.evaluationNote', { date: fmt.date(saved.at.slice(0, 10)) })}</p>
          {!adopted && stale && <p role="status" data-testid="sol-proposal-stale">{t('sol.proposal.stale')}</p>}
          <p data-testid="sol-proposal-recommendation"><strong>{t(`sol.proposal.recommendation.${saved.result.recommendation}`)}</strong>{' '}{saved.result.summary}</p>
          <p>{t('sol.proposal.rung', { rung: t(rungKey(saved.result.rung)), n: saved.result.feasibility, type: t(`sol.type.${RUNG_TYPES[saved.result.rung][0]!}`) })}</p>
          <p className="proj-prewrap">{saved.result.rungReason}</p>
          <p>{saved.result.feasibilityReason}</p>
          <dl>
            {PROPOSAL_CRITERIA.map((criterion) => {
              const assessment = saved.result.assessments.find((item) => item.criterion === criterion)!;
              return <div key={criterion}><dt><strong>{t(`sol.proposal.criterion.${criterion}`)}</strong>{' '}{t(`sol.proposal.judgment.${assessment.judgment}`)}</dt><dd className="proj-prewrap">{assessment.reason}</dd></div>;
            })}
          </dl>
          <h4 className="proj-h3">{t('sol.proposal.comparisons')}</h4>
          {saved.result.comparisons.length ? <ul>{saved.result.comparisons.map((item) => <li key={item.solutionId}><EntityRef id={item.solutionId} />{' '}{item.reason}</li>)}</ul> : <p>{t('sol.proposal.noComparisons')}</p>}
          <h4 className="proj-h3">{t('sol.proposal.sources')}</h4>
          {saved.result.sourceIds.length ? <ul>{saved.result.sourceIds.map((id) => <li key={id}><EntityRef id={id} /></li>)}</ul> : <p>{t('sol.proposal.noSources')}</p>}
          <h4 className="proj-h3">{t('sol.proposal.gaps')}</h4>
          {saved.result.gaps.length ? <ul>{saved.result.gaps.map((gap, i) => <li key={i}>{gap}</li>)}</ul> : <p>{t('sol.proposal.noGaps')}</p>}
          <h4 className="proj-h3">{t('sol.proposal.verification')}</h4>
          <p className="proj-prewrap">{saved.result.verification}</p>
          {!adopted && (
            <div className="proj-row">
              <Button appearance="primary" disabled={busy || stale} onClick={() => void adopt()} data-testid="sol-proposal-adopt">{t('sol.proposal.adopt')}</Button>
              <Button disabled={busy} onClick={() => void keep()} data-testid="sol-proposal-keep">{t('sol.proposal.keepButton')}</Button>
              <span className="muted">{t('sol.proposal.keep')}</span>
            </div>
          )}
          {kept && <p role="status">{t('sol.proposal.kept')}</p>}
        </div>
      )}
    </section>
  );
}

export function SolutionProposalPanel({ ctx }: { ctx: CheckContext }) {
  const { t } = useI18n();
  const audience = useSettings((s) => s.audience);
  const proposals = useSolutionProposals((s) => s.value);
  const scope = useSolutionProposals((s) => s.scope);
  const set = useSolutionProposals((s) => s.set);
  if (audience !== 'internal') return null;
  const add = () => {
    const id = newEntityId('solution', (id) => ctx.pack.byId.has(id) || !!proposals[id]);
    set((value) => ({ ...value, [id]: { id, name: '', description: '', issueIds: [] } }));
  };
  return (
    <Panel title={t('sol.proposal.title')} className="span-full" testId="sol-proposals">
      <p className="muted">{t('sol.proposal.intro')}</p>
      <Button icon={<Add20Regular />} onClick={add} data-testid="sol-proposal-add">{t('sol.proposal.add')}</Button>
      {Object.values(proposals).map((proposal) => <ProposalEditor key={`${scope}:${proposal.id}`} proposal={proposal} ctx={ctx} />)}
    </Panel>
  );
}
