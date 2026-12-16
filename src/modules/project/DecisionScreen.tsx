import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button, Field, Input, Select, Textarea } from '@fluentui/react-components';
import { aiLive } from '../../ai/client.ts';
import { DELIVERABLE_DRAFT_TIMEOUT_MS } from '../../ai/policy.ts';
import { useI18n } from '../../i18n/index.ts';
import { currentScope, useCurrentScope } from '../../state/projects.ts';
import { hrefFor } from '../../state/router.ts';
import { useSettings } from '../../state/settings.ts';
import { PageHeader } from '../../ui/Panel.tsx';
import { PlainText } from '../../ui/PlainText.tsx';
import { AiProgress } from '../ai/AiProgress.tsx';
import { useWhyChains } from '../why/chains.ts';
import { whyHref } from '../why/link.ts';
import {
  applyDecisionDraft, buildDecisionReview, DECISION, decisionDraftNumbers, decisionDraftPrompt, DRAFT_FIELDS, parseDecisionDraft, recordDecisionChoice,
  useDecisionReviews, type DecisionDraft, type DecisionField, type DecisionRecord, type DecisionReview, type OptionNotes,
} from './decisionReview.ts';
import { useCheckContext } from './deliverablesUi.tsx';
import './project.css';

type FieldKey = DecisionField | keyof OptionNotes;
type SourceList = DecisionReview['options'][number]['sources'];
const DATE_FIELDS = new Set<FieldKey>(['due', 'start', 'reviewDate']);
const COLLECT = ['question', 'decider', 'due', 'delay', 'difference', 'observations', 'outlook', 'comparePeriod', 'reason',
  'switchWhen', 'owner', 'start', 'reviewDate', 'reviewMeasure', 'continueWhen', 'changeWhen', 'stopWhen'] as const;
const REVIEW = ['switchWhen', 'owner', 'start', 'reviewDate', 'reviewMeasure', 'continueWhen', 'changeWhen', 'stopWhen'] as const;
const OPTION_FIELDS = ['financial', 'customers', 'resources'] as const;

function EditField({ field, value, save }: { field: FieldKey; value?: string | undefined; save: (text: string) => void }) {
  const { lang } = useI18n();
  return (
    <Field label={DECISION[field][lang]}>
      {DATE_FIELDS.has(field)
        ? <Input key={value} type="date" defaultValue={value ?? ''} onBlur={(e) => { if (e.target.value !== (value ?? '')) save(e.target.value); }} />
        : <Textarea key={value} resize="vertical" maxLength={800} defaultValue={value ?? ''} onBlur={(e) => { if (e.target.value.trim() !== (value ?? '')) save(e.target.value.trim()); }} />}
    </Field>
  );
}

function Sources({ items }: { items: SourceList }) {
  const { lang } = useI18n();
  if (!items.length) return <small>{DECISION.unknown[lang]}</small>;
  return (
    <ul className="decision-sources">
      {items.map((s) => <li key={s.id}>{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.name}</a> : <PlainText text={s.name} />}
        <small>{[s.publisher, s.date, s.locator].filter(Boolean).join(' · ')}</small></li>)}
    </ul>
  );
}

function WhySteps({ steps }: { steps: NonNullable<DecisionReview['issue']>['chain'] }) {
  const { lang } = useI18n();
  return !!steps.length && (
    <ol>{steps.map((s) => (
      <li key={s.id}>
        <PlainText text={s.text} />{' '}<small>{DECISION[s.status === 'confirmed' ? 'checkedByUser' : 'hypothesis'][lang]}</small>
        {s.evidence && <p><PlainText text={s.evidence} /></p>}
        {!!s.sources.length && <Sources items={s.sources} />}
      </li>
    ))}</ol>
  );
}

function Evidence({ review }: { review: DecisionReview }) {
  const { lang } = useI18n();
  const label = (k: keyof typeof DECISION) => DECISION[k][lang];
  return (
    <details className="decision-detail">
      <summary>{label('evidence')}</summary>
      <p><small>{label('evidenceWarning')}</small></p>
      <p>{label('difference')}: <PlainText text={review.fields.difference || label('unknown')} />{' '}{review.record.fromDraft?.includes('difference') && <small>{label('draftReview')}</small>}</p>
      <ul>{review.kpis.map((k) => (
        <li key={k.id}><a href={whyHref(k.id)}>{k.name}</a>: {k.current} → {k.target} <small>{label('asOfGap')}: {k.gap}</small>
          <Sources items={k.sources} /></li>
      ))}</ul>
      {!review.kpis.length && <p>{label('measure')}: {label('unknown')}</p>}
      {review.issue && <>
        <p><PlainText text={review.issue.text} /></p>
        <Sources items={review.issue.sources} />
        <a href={whyHref(review.issue.id)}>{label('why')}</a>
        <WhySteps steps={review.issue.chain} />
      </>}
      {review.causes.length ? <ul>{review.causes.map((c) => (
        <li key={c.id}><a href={whyHref(c.id)}>{c.name}</a> <small>{label('hypothesis')}</small>
          <p><PlainText text={c.text} /></p><Sources items={c.sources} /><WhySteps steps={c.chain} /></li>
      ))}</ul> : <p>{label('noCause')}</p>}
      <p>{label('outlook')}: <PlainText text={review.fields.outlook || label('unknown')} />{' '}<small>{label('hypothesis')}</small></p>
      <p>{label('observations')}: <PlainText text={review.fields.observations || label('unknown')} /></p>
      {review.checkSource && <Sources items={[review.checkSource]} />}
    </details>
  );
}

function OptionList({ options, lens }: { options: DecisionReview['options']; lens: 'business' | 'headquarters' }) {
  const { lang, fmt } = useI18n();
  const label = (k: keyof typeof DECISION) => DECISION[k][lang];
  return (
    <ul className="decision-options">
      {options.map((o) => (
        <li key={o.id}><strong><PlainText text={o.name} /></strong>
          <p><PlainText text={(lens === 'business' ? o.customers : o.resources) || label('unknown')} /></p>
          <details>
            <summary>{label('evidence')}</summary>
            {OPTION_FIELDS.map((key) => <p key={key}>{label(key)}: <PlainText text={o[key] || label('unknown')} /></p>)}
            <p>{label('cost')}: {o.cost === undefined ? label('unknown') : fmt.yen(o.cost)} · {label('benefit')}: {o.benefit === undefined ? label('unknown') : fmt.yen(o.benefit)}</p>
            <small>{label('estimate')}</small><Sources items={o.sources} />
          </details>
        </li>
      ))}
    </ul>
  );
}

export function DecisionScreen() {
  const { lang, t } = useI18n();
  const label = (k: keyof typeof DECISION) => DECISION[k][lang];
  const ctx = useCheckContext();
  const scope = useCurrentScope();
  const audience = useSettings((s) => s.audience);
  const chains = useWhyChains((s) => s.value);
  const state = useDecisionReviews((s) => s.value);
  const set = useDecisionReviews((s) => s.set);
  const review = useMemo(() => buildDecisionReview(ctx, lang, audience, state, chains), [ctx, lang, audience, state, chains]);
  const issueId = review.issue?.id;
  const [lens, setLens] = useState<'business' | 'headquarters'>('business');
  const [choice, setChoice] = useState<{ issue: string | undefined; id: string }>();
  const [draft, setDraft] = useState<{ value: DecisionDraft; requestKey: string }>();
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const compareId = useId();
  const request = issueId && review.internal ? decisionDraftPrompt(ctx, lang, issueId, review.recommendation?.id ?? review.suggested?.id) : null;
  const requestKey = JSON.stringify([scope, lang, audience, issueId, request?.prompt, review.record]);
  const latest = useRef(requestKey);
  latest.current = requestKey;
  const draftValue = draft?.requestKey === requestKey ? draft.value : undefined;
  const save = (update: (record: DecisionRecord) => DecisionRecord) => {
    if (!issueId || !review.internal || currentScope() !== scope) return;
    set((previous) => ({
      focus: issueId, reviews: { ...previous.reviews, [issueId]: update(previous.reviews[issueId] ?? {}) },
    }));
  };
  const generate = async () => {
    if (!request || abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setDraft(undefined);
    setStatus('');
    setError('');
    try {
      const response = await aiLive({ use: 'deliverableDraft', lang, prompt: request.prompt, scope, maxOutputTokens: 8000, timeoutMs: DELIVERABLE_DRAFT_TIMEOUT_MS }, controller.signal);
      controller.signal.throwIfAborted();
      if (latest.current !== requestKey || currentScope() !== scope || useSettings.getState().audience !== audience) {
        setError(label('draftChanged'));
        return;
      }
      try {
        const value = parseDecisionDraft(response.text);
        if (decisionDraftNumbers(value, request.names).length) setError(label('draftNumbers'));
        else setDraft({ value, requestKey });
      } catch {
        setError(label('draftInvalid'));
      }
    } catch (e) {
      if (controller.signal.aborted) setStatus(t('ai.progress.cancelled'));
      else setError(e instanceof Error ? e.message : String(e));
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };
  const apply = () => {
    if (!draftValue) return;
    const updated = applyDecisionDraft(review, draftValue);
    if (!updated) { setError(label('draftOccupied')); return; }
    save(() => updated);
    setDraft(undefined);
    setError('');
    setStatus(label('draftApplied'));
  };
  const field = (k: DecisionField) => <><PlainText text={review.fields[k] || label('unknown')} />{review.record.fromDraft?.includes(k) && <small>{` · ${label('draftReview')}`}</small>}</>;
  const remainingOptions = review.options.filter((o) => !review.featured.includes(o));
  const selection = (choice?.issue === issueId ? choice?.id : undefined) ?? review.adopted?.id ?? '';
  return (
    <div className="screen proj-screen decision-screen" data-testid="decision-screen">
      <PageHeader title={label('title')} subtitle={label('intro')} actions={<a href={hrefFor('/deliverables', { step: 'deliverable', target: 'dlv-pkg' })}>{label('report')}</a>} />
      {review.internal && !!review.issues.length && (
        <Field label={label('issue')}>
          <Select value={issueId} onChange={(_, d) => { set((p) => ({ ...p, focus: d.value })); setStatus(''); setError(''); }}>
            {review.issues.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </Select>
        </Field>
      )}
      {!review.internal && <p className="muted">{label('external')}</p>}
      {!issueId ? <p>{label('noIssue')} <a href={hrefFor('/step', { step: 'asis' })}>{label('evidence')}</a></p> : (
        <div className="decision-sheet" key={issueId}>
          <section>
            <h2>{label('question')}</h2>
            <p className="decision-answer">{field('question')}</p>
            <p><small>{review.issue?.name} · {label('decider')}: {field('decider')} · {label('due')}: {field('due')}</small></p>
            {review.fields.delay && <p>{label('delay')}: {field('delay')}</p>}
          </section>
          <section>
            <h2>{label('recommendation')}</h2>
            <p className="decision-answer"><PlainText text={review.recommendation?.name ?? review.suggested?.name ?? label('pending')} /></p>
            {!review.recommendation && review.suggested && <p><small>{label('candidate')}</small></p>}
            <p>{field('reason')}</p>
            <p>{label('adoption')}: <PlainText text={review.adopted?.name ?? label('pending')} /></p>
            {review.internal && review.adopted?.solutionId && <p><small><a href={hrefFor('/deliverables', { step: 'solution', target: 'sol-types' })}>{label('prd')}</a> · {label('prdRule')}</small></p>}
          </section>
          <section aria-labelledby={compareId}>
            <h2 id={compareId}>{label('compare')}</h2>
            <Field label={label('lens')}>
              <Select value={lens} onChange={(_, d) => setLens(d.value === 'headquarters' ? 'headquarters' : 'business')}>
                <option value="business">{label('business')}</option>
                <option value="headquarters">{label('headquarters')}</option>
              </Select>
            </Field>
            <p><small>{label(lens === 'business' ? 'businessHint' : 'headquartersHint')}</small></p>
            <p>{label('comparePeriod')}: {field('comparePeriod')}</p>
            {review.options.length < 2 && <p>{label('noOption')}</p>}
            <OptionList options={review.featured} lens={lens} />
            {!!remainingOptions.length && <details className="decision-detail"><summary>{label('moreOptions')}</summary><OptionList options={remainingOptions} lens={lens} /></details>}
          </section>
          <section>
            <h2>{label('review')}</h2>
            <p>{field('switchWhen')}</p>
            <details className="decision-detail">
              <summary>{label('reviewMeasure')}</summary>
              <dl>{REVIEW.slice(1).map((key) => <div key={key}><dt>{label(key)}</dt><dd>{field(key)}</dd></div>)}</dl>
            </details>
          </section>
          <Evidence review={review} />
          {review.internal && (
            <>
              <details className="decision-detail">
                <summary>{label('edit')}</summary>
                <div className="decision-inputs">
                  {COLLECT.map((key) => <div key={key}>
                    <EditField field={key} value={review.fields[key]} save={(value) => save((r) => ({ ...r, fields: { ...r.fields, [key]: value }, fromDraft: r.fromDraft?.filter((x) => x !== key) ?? [] }))} />
                    {review.record.fromDraft?.includes(key) && <Button size="small" onClick={() => save((r) => ({
                      ...r, fromDraft: r.fromDraft?.filter((x) => x !== key) ?? [],
                    }))}>{label('draftReviewed')}</Button>}
                  </div>)}
                  <Field label={label('source')}>
                    <Select value={review.checkSource?.id ?? ''} onChange={(_, d) => save((r) => ({ ...r, sourceId: d.value }))}>
                      <option value="">{label('unknown')}</option>
                      {review.availableSources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </Select>
                  </Field>
                  <Field label={label('recommendation')}>
                    <Select value={review.recommendation?.id ?? ''} onChange={(_, d) => save((r) => ({ ...r, recommendation: d.value }))}>
                      <option value="">{label('pending')}</option>
                      {review.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </Select>
                  </Field>
                  <Field label={label('adoption')}>
                    <Select value={selection} onChange={(_, d) => setChoice({ issue: issueId, id: d.value })}>
                      <option value="">{label('pending')}</option>
                      {review.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </Select>
                  </Field>
                  <div><Button disabled={selection === (review.adopted?.id ?? '')} onClick={() => {
                    const updated = recordDecisionChoice(review, selection, ctx.today);
                    if (updated) save(() => updated);
                  }}>{label('saveChoice')}</Button>
                  {review.adoption && <p><small>{label('adoptedAt')}: {review.adoption.date}</small></p>}</div>
                </div>
              </details>
              <details className="decision-detail">
                <summary>{label('comparisonEdit')}</summary>
                {review.options.map((o) => <fieldset key={o.id}><legend>{o.name}</legend><div className="decision-inputs">
                  {OPTION_FIELDS.map((key) => <EditField key={key} field={key} value={o[key]} save={(value) => save((r) => ({
                    ...r, options: { ...r.options, [o.id]: { ...r.options?.[o.id], [key]: value } },
                  }))} />)}
                </div></fieldset>)}
              </details>
              <details className="decision-detail">
                <summary>{label('missing')}</summary>
                {!!review.missing.length && <ul>{review.missing.map((key) => <li key={key}>{label(key)}</li>)}</ul>}
                {!review.comparisonReady && <p>{label('comparisonEdit')}</p>}
                {!review.checkSource && <p>{label('source')}</p>}
              </details>
              <details className="decision-detail">
                <summary>{label('draft')}</summary>
                <p>{label(request ? 'draftInput' : 'draftUnavailable')}</p>
                <p><small>{label('draftBatch')}</small></p>
                <Button appearance="primary" disabled={!request || busy} aria-busy={busy} onClick={() => void generate()}>{label('draft')}</Button>
                {busy && <>
                  <AiProgress stage="generate" result="process" limitMs={DELIVERABLE_DRAFT_TIMEOUT_MS} testId="decision-draft-progress" />
                  <Button onClick={() => abortRef.current?.abort()}>{t('ai.progress.cancel')}</Button>
                </>}
                {draftValue && <div>
                  <h3>{label('draftReview')}</h3>
                  <dl>{DRAFT_FIELDS.map((key) => <div key={key}><dt>{label(key)}</dt><dd><PlainText text={draftValue[key]} /></dd></div>)}</dl>
                  <Button onClick={apply}>{label('draftApply')}</Button>
                </div>}
                {error && <p role="alert">{error}</p>}
                {status && <p role="status">{status}</p>}
              </details>
            </>
          )}
        </div>
      )}
    </div>
  );
}
