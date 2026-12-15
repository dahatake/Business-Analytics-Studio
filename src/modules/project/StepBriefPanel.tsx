import { useMemo, useRef, useState } from 'react';
import { Badge, Button, MessageBar, MessageBarBody, Spinner } from '@fluentui/react-components';
import { Dismiss20Regular, Sparkle20Regular } from '@fluentui/react-icons';
import { STEP_DRAFT_TIMEOUT_MS } from '../../ai/policy.ts';
import { useI18n } from '../../i18n/index.ts';
import { currentScope, useCurrentScope } from '../../state/projects.ts';
import { hrefFor, revisitRouteTarget } from '../../state/router.ts';
import { useSettings, type Audience } from '../../state/settings.ts';
import { Panel } from '../../ui/Panel.tsx';
import { PlainText } from '../../ui/PlainText.tsx';
import { whyHref } from '../why/link.ts';
import { LiveNotice, MockNotice } from '../ai/AiCommon.tsx';
import { AiProgress, type AiStage } from '../ai/AiProgress.tsx';
import { liveReady, useAiSettings } from '../ai/settingsStore.ts';
import type { AppCheckContext } from './deliverables.ts';
import { stepBriefContext } from './overviewModel.ts';
import { stepDashboard, type StepDashboard } from './stepDashboard.ts';
import { approveGeneratedBrief, briefAnswerAbout, buildStepBrief, factText, requestStepBrief, setStepBrief, useStepBriefs, type BriefContent, type StepBrief } from './stepBrief.ts';
import { useProjUi } from './stores.ts';

export function BriefAnswer({ text, brief, className, testId }: { text: string; brief?: StepBrief; className: string; testId?: string }) {
  const { t } = useI18n();
  const about = brief ? briefAnswerAbout(brief) : undefined;
  return <p className={className} data-testid={testId}><PlainText text={text} />{about && <> <a className="why-link" href={whyHref(about)} title={t('why.openTitle')} data-testid="brief-answer-why">{t('why.open')}</a></>}</p>;
}

/** SCQA and the pyramid below the answer; shared by the rule-based and the generated brief. */
export function BriefBody({ content, brief, prefix }: { content: BriefContent; brief?: StepBrief; prefix: string }) {
  const { t, lang } = useI18n();
  const byId = new Map((brief?.facts ?? []).map((f) => [f.id, f]));
  // FR-407: the answer and every figure that describes one item open the "why?" explorer on that item.
  const whyLink = (about: string) => <a className="why-link" href={whyHref(about)} title={t('why.openTitle')} data-testid="brief-why-link">{t('why.open')}</a>;
  return (
    <div className="step-brief-body">
      <BriefAnswer text={content.answer} brief={brief} className="step-brief-answer" testId={`${prefix}-answer`} />
      <dl className="step-brief-scq">
        <div><dt>{t('proj.dash.brief.situation')}</dt><dd><PlainText text={content.situation} /></dd></div>
        <div><dt>{t('proj.dash.brief.complication')}</dt><dd><PlainText text={content.complication} /></dd></div>
        <div><dt>{t('proj.dash.brief.question')}</dt><dd><PlainText text={content.question} /></dd></div>
      </dl>
      {content.findings.length > 0 && (
        <section>
          <h3 className="step-dash-subhead">{t('proj.dash.brief.findings')}</h3>
          <ol className="step-brief-list" data-testid={`${prefix}-findings`}>
            {content.findings.map((f, i) => {
              const facts = (brief?.findingFacts[i] ?? []).map((id) => byId.get(id)).filter((x) => !!x);
              return (
                <li key={i}>
                  <span><PlainText text={f} /></span>
                  {facts.length > 0 && (
                    <ul className="step-brief-facts" aria-label={t('proj.dash.brief.evidence')}>
                      {facts.map((x) => <li key={x.id} data-fact={x.id}><PlainText text={`${x.label[lang]}: ${factText(x, lang)}`} />{x.about && whyLink(x.about)}</li>)}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {content.actions.length > 0 && (
        <section>
          <h3 className="step-dash-subhead">{t('proj.dash.brief.actions')}</h3>
          <ol className="step-brief-list" data-testid={`${prefix}-actions`}>{content.actions.map((a, i) => <li key={i}><PlainText text={a} /></li>)}</ol>
        </section>
      )}
      {content.caveats.length > 0 && (
        <section>
          <h3 className="step-dash-subhead">{t('proj.dash.brief.caveats')}</h3>
          <ul className="step-brief-caveats muted" data-testid={`${prefix}-caveats`}>{content.caveats.map((c, i) => <li key={i}>{c}</li>)}</ul>
        </section>
      )}
    </div>
  );
}

/**
 * FR-319: the step's executive summary. The rule-based brief (every figure from the fact ledger) is always shown;
 * "Generate with Copilot" adds a generated version next to it, labelled live or mock, dated, checked figure by
 * figure against the ledger and marked out of date when the data changes (HAX G1, G2, G9, G11, G15).
 */
/** The calendar date (JST, as \mt.date\ expects) of an ISO timestamp. */
const jstDate = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10);

export function StepBriefPanel({ d, ctx, audience, compact = false, insight = false }: {
  d: StepDashboard; ctx: AppCheckContext; audience: Audience; compact?: boolean; insight?: boolean;
}) {
  const { t, lang, fmt } = useI18n();
  const scope = useCurrentScope();
  const contextAudience = insight ? 'external' : audience;
  const briefCtx = useMemo(() => stepBriefContext(ctx, contextAudience), [ctx, contextAudience]);
  const brief = useMemo(() => buildStepBrief(contextAudience === 'external' ? stepDashboard(d.step, briefCtx) : d, briefCtx, lang, contextAudience), [d, briefCtx, lang, contextAudience]);
  const key = `${insight ? 'insight:' : ''}${audience}:${d.step}`;
  const generated = useStepBriefs((s) => s.value[key]);
  const live = useAiSettings((s) => liveReady(s));
  const [progress, setProgress] = useState<{ stage: AiStage; startedAt?: number } | null>(null);
  const busy = progress !== null;
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);

  const generate = async () => {
    if (running.current) return;
    running.current = true;
    setProgress({ stage: 'generate', startedAt: Date.now() });
    setCancelled(false);
    setError(null);
    const previous = JSON.stringify(useStepBriefs.getState().value[key]);
    try {
      if (currentScope() !== scope || useSettings.getState().audience !== audience || useSettings.getState().lang !== lang) {
        setCancelled(true);
        return;
      }
      setProgress({ stage: 'generate', startedAt: Date.now() });
      const result = await requestStepBrief(brief, briefCtx, lang, insight);
      if (currentScope() !== scope || useSettings.getState().audience !== audience || useSettings.getState().lang !== lang) {
        setCancelled(true);
        return;
      }
      if (JSON.stringify(useStepBriefs.getState().value[key]) !== previous) throw new Error(t('proj.dash.brief.changed'));
      setStepBrief(key, result);
    } catch (value) {
      setError(value instanceof Error ? value.message : String(value));
    } finally {
      running.current = false;
      setProgress(null);
    }
  };

  const stale = !!generated && (generated.hash !== brief.hash || generated.lang !== lang);
  if (insight) {
    return (
      <details className="step-brief-more" data-testid="ck-insight">
        <summary>{t('ck.insight.title')}</summary>
        <p className="muted">{t('ck.insight.hint')}</p>
        <Button icon={<Sparkle20Regular />} disabled={busy} onClick={() => void generate()} data-testid="ck-insight-generate">
          {t(generated ? 'ck.insight.regenerate' : 'ck.insight.generate')}
        </Button>
        {progress && <AiProgress stage={progress.stage} startedAt={progress.startedAt} limitMs={live ? STEP_DRAFT_TIMEOUT_MS : undefined} />}
        {error && <p role="alert">{error}</p>}
        {cancelled && <p role="status">{t('proj.dash.brief.cancelled')}</p>}
        {generated && (
          <div className="step-brief-ai" data-testid="ck-insight-result" data-mode={generated.mode} data-stale={stale}>
            {generated.mode === 'mock' && <MockNotice reasons={generated.blockedReasons} />}
            {generated.mode === 'mock' && <p className="muted">{t('ck.insight.mock')}</p>}
            {stale ? <p role="status">{t('proj.dash.brief.stale')}</p> : generated.check.unverified.length > 0
              ? <p role="alert">{t('proj.dash.brief.unverified', { list: generated.check.unverified.join(', ') })}</p>
              : <>
                <h3 className="step-dash-subhead">{t('ck.insight.hypothesis')}</h3>
                <ul className="step-brief-list">
                  {[...generated.content.findings.slice(0, 2), ...generated.content.actions.slice(0, 1)].map((item, i) => <li key={i}><PlainText text={item} /></li>)}
                </ul>
                {generated.content.caveats[0] && <p className="muted"><PlainText text={generated.content.caveats[0]} /></p>}
              </>}
          </div>
        )}
      </details>
    );
  }
  const approve = () => {
    try {
      const current = useStepBriefs.getState().value[key];
      if (currentScope() !== scope || useSettings.getState().audience !== audience || useSettings.getState().lang !== lang
        || !current || JSON.stringify(current) !== JSON.stringify(generated)) throw new Error(t('proj.dash.brief.changed'));
      const approved = approveGeneratedBrief(current, brief, lang, useProjUi.getState().editor.trim(), new Date().toISOString());
      useStepBriefs.getState().set((value) => ({ ...value, [key]: approved }));
      setError(null);
    } catch (value) {
      setError(value instanceof Error ? value.message : String(value));
    }
  };
  const full = (
      <div className="step-brief">
        <div className="step-brief-col" data-testid="step-dash-brief-rule">
          <div className="step-brief-head">
            <Badge appearance="tint" color="informative">{t('proj.dash.brief.rule')}</Badge>
            <Badge appearance="outline" color={brief.maturity === 'agreed' ? 'success' : brief.maturity === 'evidenced' ? 'brand' : 'warning'} data-testid="step-dash-brief-maturity" data-maturity={brief.maturity}>
              {t(`proj.dash.brief.maturity.${brief.maturity}`)}
            </Badge>
            <span className="muted">{t('proj.dash.brief.ruleHint', { n: brief.facts.length })}</span>
          </div>
          <p className="muted" data-testid="step-dash-brief-maturity-hint">{t(`proj.dash.brief.maturity.${brief.maturity}Hint`)}</p>
          {brief.openSteps.length > 0 && (
            <p className="step-brief-open" data-testid="step-dash-brief-open">
              {t('proj.dash.brief.openSteps')}{' '}
              {brief.openSteps.map((s, i) => (
                <span key={s}>
                  {i > 0 && t('proj.dash.brief.sep')}
                  <a href={hrefFor('/step', { step: s })} onClick={revisitRouteTarget} data-step={s}>{t(`proj.step.${s}`)}</a>
                </span>
              ))}
            </p>
          )}
          <BriefBody content={brief} brief={brief} prefix="step-dash-brief" />
          <details className="step-chart-data" data-testid="step-dash-brief-ledger">
            <summary>{t('proj.dash.brief.ledger', { n: brief.facts.length })}</summary>
            <table className="data-table compact">
              <thead><tr><th scope="col">{t('proj.dash.brief.fact')}</th><th scope="col" className="num">{t('proj.dash.brief.value')}</th></tr></thead>
              <tbody>{brief.facts.map((f) => <tr key={f.id} data-fact={f.id}><th scope="row">{f.label[lang]}</th><td className="num">{factText(f, lang)}</td></tr>)}</tbody>
            </table>
          </details>
        </div>
        <div className="step-brief-col" data-testid="step-dash-brief-ai-col">
          <div className="step-brief-head">
            <Button appearance="primary" icon={busy ? <Spinner size="tiny" aria-hidden /> : <Sparkle20Regular />} disabled={busy} onClick={() => void generate()} data-testid="step-dash-brief-generate">
              {t(generated ? 'proj.dash.brief.regenerate' : 'proj.dash.brief.generate')}
            </Button>
          </div>
          <p className="muted">{t(live ? 'proj.dash.brief.liveHint' : 'proj.dash.brief.mockHint')}</p>
          {progress && <AiProgress stage={progress.stage} startedAt={progress.startedAt} limitMs={live ? STEP_DRAFT_TIMEOUT_MS : undefined} testId="step-dash-brief-progress" />}
          {cancelled && <p className="muted" data-testid="step-dash-brief-cancelled">{t('proj.dash.brief.cancelled')}</p>}
          {error && <p role="alert">{error}</p>}
          {generated && (
            <div className="step-brief-ai" data-testid="step-dash-brief-ai" data-mode={generated.mode} data-stale={stale} data-approved={!!generated.approval && !stale}>
              {generated.mode === 'mock'
                ? <MockNotice reasons={generated.blockedReasons} />
                : <LiveNotice {...(generated.usage ? { usage: generated.usage } : {})} />}
              <div className="step-brief-meta">
                <Badge appearance="outline" color={generated.approval && !stale ? 'success' : 'warning'} data-testid="step-dash-brief-approval">
                  {t(generated.approval && !stale ? 'proj.dash.brief.approved' : 'proj.dash.brief.draft')}
                </Badge>
                <span className="muted" data-testid="step-dash-brief-at">{t('proj.dash.brief.at', { at: `${fmt.date(jstDate(generated.at))} ${fmt.time(new Date(generated.at))}` })}</span>
                {stale && <Badge appearance="filled" color="warning" data-testid="step-dash-brief-stale">{t('proj.dash.brief.stale')}</Badge>}
                {!generated.approval && <Button disabled={busy || stale || generated.check.unverified.length > 0} onClick={approve} data-testid="step-dash-brief-approve">{t('proj.dash.brief.approve')}</Button>}
                <Button appearance="subtle" size="small" icon={<Dismiss20Regular />} onClick={() => setStepBrief(key, null)} data-testid="step-dash-brief-dismiss">
                  {t('proj.dash.brief.dismiss')}
                </Button>
              </div>
              <p className="muted">{t('proj.dash.brief.approvalNote')}</p>
              {generated.approval && <p className="muted" data-testid="step-dash-brief-approved-at">{t('proj.dash.brief.approvedAt', { at: generated.approval.at, by: generated.approval.by || t('proj.dash.brief.reviewer') })}</p>}
              {generated.check.unverified.length > 0 ? (
                <MessageBar intent="warning" data-testid="step-dash-brief-unverified">
                  <MessageBarBody>{t('proj.dash.brief.unverified', { list: generated.check.unverified.join(', ') })}</MessageBarBody>
                </MessageBar>
              ) : (
                <p className="step-brief-verified" data-testid="step-dash-brief-verified">{t('proj.dash.brief.verified', { n: generated.check.checked })}</p>
              )}
              <BriefBody content={generated.content} prefix="step-dash-brief-ai" />
            </div>
          )}
        </div>
      </div>
  );
  return (
    <Panel title={t(compact ? 'ck.summary' : 'proj.dash.brief.title')} testId="step-dash-brief" className="span-full">
      {compact && (
        <div className="step-brief-overview" data-testid="step-dash-brief-overview">
          <div className="step-brief-head">
            <Badge appearance="tint" color="informative">{t('proj.dash.brief.rule')}</Badge>
            <Badge appearance="outline" color={brief.maturity === 'agreed' ? 'success' : brief.maturity === 'evidenced' ? 'brand' : 'warning'}>
              {t(`proj.dash.brief.maturity.${brief.maturity}`)}
            </Badge>
          </div>
          <BriefAnswer text={brief.answer} brief={brief} className="step-brief-answer" testId="step-dash-brief-overview-answer" />
          {brief.findings.length > 0 && (
            <ol className="step-brief-list" data-testid="step-dash-brief-overview-findings">
              {brief.findings.slice(0, 3).map((finding, i) => <li key={i}>{finding}</li>)}
            </ol>
          )}
          {brief.actions[0] && <p><strong>{t('ck.nextAction')}</strong> {brief.actions[0]}</p>}
          {brief.caveats[0] && <p className="muted"><strong>{t('proj.dash.brief.caveats')}:</strong> {brief.caveats[0]}</p>}
          {generated && (
            <div className="step-brief-head" data-testid="step-dash-brief-overview-ai">
              <span>{t('proj.dash.brief.generatedStatus')}</span>
              <Badge appearance="outline" color={generated.approval && !stale ? 'success' : 'warning'}>
                {t(generated.approval && !stale ? 'proj.dash.brief.approved' : 'proj.dash.brief.draft')}
              </Badge>
              {stale && <Badge appearance="filled" color="warning">{t('proj.dash.brief.stale')}</Badge>}
              {generated.check.unverified.length > 0 && <span role="status">{t('proj.dash.brief.unverifiedShort')}</span>}
            </div>
          )}
        </div>
      )}
      {compact ? (
        <details className="step-brief-more" data-testid="step-dash-brief-details">
          <summary>{t('proj.dash.brief.expand')}</summary>
          {full}
        </details>
      ) : full}
    </Panel>
  );
}
