import { useEffect, useRef, useState } from 'react';
import {
  Badge, Button, Checkbox, Field, Input, MessageBar, MessageBarBody,
  Radio, RadioGroup, Select, Spinner,
} from '@fluentui/react-components';
import { ArrowSync20Regular, Delete20Regular, Key20Regular, PersonKey20Regular, PlugConnected20Regular, Save20Regular } from '@fluentui/react-icons';
import { useI18n } from '../../i18n/index.ts';
import { RelayError, acceptWorkIqEula, deleteWorkIqFoundry, discoverWorkIqFoundry, pollWorkIqSignIn, saveWorkIqFoundry, startWorkIqSignIn, verifyWorkIq, verifyWorkIqFoundry, type ConnectionSaveError, type RelayStep, type SecretName, type WorkIqDeviceCode, type WorkIqFoundryCandidate, type WorkIqProvider, type WorkIqStatus } from './relayClient.ts';
import { connectionTestPreflight, isConfigured, useAiSettings, workIqReady, type AiProvider, type AuthMethod } from './settingsStore.ts';
import { EntraConnection } from './EntraConnection.tsx';
import { DecisionSettings } from './DecisionSettings.tsx';
import { DEFAULT_WORKIQ_GRAPH_DEPTH, WORKIQ_GRAPH_DEPTHS, isWorkIqGraphDepth, workIqRequiredFor } from '../../ai/policy.ts';
import { DEFAULT_FOUNDRY_API_VERSION, foundryChatUrl, isFoundryV1, parseFoundryConnection, parseFoundryEndpoint } from '../../ai/foundry.ts';
import './ai.css';

/** API key entry: write-only. The value goes to the relay and is cleared; only "saved" is ever shown (NFR-SEC-001/005/012). */
export function KeyField({ name, label, testId }: { name: SecretName; label: string; testId: string }) {
  const { t } = useI18n();
  const saved = useAiSettings((s) => s.foundryKeySaved);
  const reachable = useAiSettings((s) => s.relayReachable);
  const saveKey = useAiSettings((s) => s.saveKey);
  const deleteKey = useAiSettings((s) => s.deleteKey);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [message, setMessage] = useState<'saved' | 'deleted' | 'failed' | null>(null);
  const showInput = !saved || editing;

  const save = async () => {
    const v = value;
    setValue('');
    const ok = v.trim() !== '' && (await saveKey(name, v));
    setMessage(ok ? 'saved' : 'failed');
    if (ok) setEditing(false);
  };
  const remove = async () => {
    const ok = await deleteKey(name);
    setMessage(ok ? 'deleted' : 'failed');
    setEditing(false);
  };

  return (
    <div className="ai-key" data-testid={testId}>
      <p className="ai-status">
        <span>{label}</span>
        <Badge appearance="tint" color={saved ? 'success' : 'informative'} data-testid={`${testId}-state`}>{saved ? t('ai.key.saved') : t('ai.key.notSaved')}</Badge>
      </p>
      {showInput && (
        <div className="ai-row">
          <Field label={t('ai.key.input', { name: label })} hint={t('ai.key.hint')}>
            <Input type="password" autoComplete="off" spellCheck={false} value={value} onChange={(_, d) => setValue(d.value)} disabled={!reachable} data-testid={`${testId}-input`} />
          </Field>
          <Button appearance="primary" icon={<Key20Regular />} onClick={() => void save()} disabled={!reachable || value.trim() === ''} data-testid={`${testId}-save`}>{t('ai.key.save')}</Button>
          {editing && <Button onClick={() => { setEditing(false); setValue(''); }}>{t('ai.key.cancel')}</Button>}
        </div>
      )}
      {saved && !editing && (
        <div className="ai-row">
          <Button onClick={() => setEditing(true)} data-testid={`${testId}-change`}>{t('ai.key.change')}</Button>
          <Button icon={<Delete20Regular />} onClick={() => void remove()} data-testid={`${testId}-delete`}>{t('ai.key.delete')}</Button>
        </div>
      )}
      {message && <p role="status" className="muted">{t(`ai.key.msg.${message}`)}</p>}
    </div>
  );
}

/** FR-275 common connection, saved in the relay (endpoint, deployment, API version). The browser keeps a copy for display. */
export function ConnectionActions() {
  const { t } = useI18n();
  const s = useAiSettings();
  const [message, setMessage] = useState<'saved' | 'deleted' | ConnectionSaveError | null>(null);
  const [providerStatus, setProviderStatus] = useState<number | undefined>();
  const [testing, setTesting] = useState(false);
  const [consent, setConsent] = useState(false);
  const [validationRequested, setValidationRequested] = useState(false);
  const relay = s.relayConnection;
  const draft = parseFoundryConnection({
    endpoint: s.endpoint.trim(), deployment: s.deployment.trim(), apiVersion: s.apiVersion.trim() || DEFAULT_FOUNDRY_API_VERSION,
  }, true);
  const problem = draft.ok ? null : draft.error;
  const precheck = connectionTestPreflight();
  const entra = s.authMethod === 'entraId';
  const problemText = problem ? t(entra ? 'ai.entra.pickConnection' : `ai.conn.msg.${problem}`) : null;
  const blockers = [
    problemText,
    !s.relayReachable ? t('ai.relay.unreachable') : null,
    entra && s.entra?.signedIn !== true ? t('ai.conn.msg.notSignedIn') : null,
    entra && s.entra?.signedIn === true && !s.entraTenantId && !problemText ? t('ai.entra.pickInstance') : null,
    !entra && !s.foundryKeySaved ? t('ai.conn.msg.keyMissing') : null,
    !precheck.budget.allowed ? t('ai.conn.msg.budget') : null,
    !consent ? t('ai.conn.msg.consentRequired') : null,
  ].filter((reason) => reason !== null);
  const [, refreshBudget] = useState(0);
  const coolingDown = precheck.budget.reasons.includes('tooSoon');
  useEffect(() => {
    if (!coolingDown) return;
    const timer = setTimeout(() => refreshBudget((v) => v + 1), 5_000);
    return () => clearTimeout(timer);
  }, [coolingDown]);
  const differs = relay !== null && (!draft.ok || relay.endpoint !== draft.value.endpoint || relay.deployment !== draft.value.deployment || relay.apiVersion !== draft.value.apiVersion
    || (relay.auth ?? 'apiKey') !== s.authMethod || (s.authMethod === 'entraId' && (relay.tenantId ?? '') !== s.entraTenantId));
  useEffect(() => {
    setMessage(null);
    setProviderStatus(undefined);
    setConsent(false);
  }, [s.endpoint, s.deployment, s.apiVersion, s.authMethod, s.entraTenantId]);
  const save = async () => {
    if (testing) return;
    setMessage(null);
    setProviderStatus(undefined);
    setValidationRequested(true);
    if (blockers.length > 0) return;
    setValidationRequested(false);
    setTesting(true);
    try {
      const r = await s.saveConnection();
      setMessage(r.ok ? 'saved' : r.error);
      setProviderStatus(r.ok ? undefined : r.providerStatus);
    } catch {
      setMessage('failed');
    } finally {
      setTesting(false);
      setConsent(false);
    }
  };
  const remove = async () => {
    setMessage((await s.deleteConnection()) ? 'deleted' : 'failed');
  };
  return (
    <div className="ai-stack">
      <p className="ai-status" data-testid="ai-relay-connection">
        <span>{t('ai.conn.relayLabel')}</span>
        <Badge appearance="tint" color={s.connectionVerifiedAt ? 'success' : 'informative'}>{s.connectionVerifiedAt ? t('ai.conn.verified') : relay ? t('ai.conn.unverified') : t('ai.conn.notSaved')}</Badge>
      </p>
      {s.connectionVerifiedAt && <p className="muted" data-testid="ai-connection-verified-at">{t('ai.conn.verifiedAt', { at: s.connectionVerifiedAt })}</p>}
      {differs && <p className="muted" data-testid="ai-relay-connection-differs">{t('ai.conn.differs', { endpoint: relay.endpoint, deployment: relay.deployment })}</p>}
      {problemText && <p role="alert" data-testid="ai-connection-validation">{problemText}</p>}
      {draft.ok && <p className="muted" data-testid="ai-connection-destination">{t('ai.conn.destination', { url: foundryChatUrl(draft.value) })}</p>}
      <p className="muted" data-testid="ai-connection-test-info">{t('ai.conn.testInfo')}</p>
      {!entra && !s.foundryKeySaved && <p className="muted">{t('ai.conn.msg.keyMissing')}</p>}
      {!precheck.budget.allowed && <p role="alert">{t('ai.conn.msg.budget')}</p>}
      <Checkbox checked={consent} onChange={(_, d) => setConsent(d.checked === true)} disabled={testing} label={t('ai.conn.consent')} data-testid="ai-connection-consent" />
      {validationRequested && blockers.length > 0 && (
        <MessageBar intent="error" data-testid="ai-connection-blockers">
          <MessageBarBody>
            <p>{t('ai.conn.checkBeforeTest')}</p>
            <ul>{blockers.map((reason) => <li key={reason}>{reason}</li>)}</ul>
          </MessageBarBody>
        </MessageBar>
      )}
      <div className="ai-row">
        <Button appearance="primary" icon={testing ? <Spinner size="tiny" /> : <PlugConnected20Regular />} onClick={() => void save()} disabled={testing} data-testid="ai-connection-save">{t(testing ? 'ai.conn.testing' : 'ai.conn.save')}</Button>
        <Button icon={<Delete20Regular />} onClick={() => void remove()} disabled={testing || !s.relayReachable || (relay === null && s.endpoint === '' && s.deployment === '')} data-testid="ai-connection-delete">{t('ai.conn.delete')}</Button>
      </div>
      {message && <MessageBar intent={message === 'saved' || message === 'deleted' ? 'success' : 'error'} data-testid="ai-connection-msg"><MessageBarBody>{t(`ai.conn.msg.${message}`)}{providerStatus !== undefined && ` (HTTP ${providerStatus})`}</MessageBarBody></MessageBar>}
    </div>
  );
}

export function ProviderChoice() {
  const { t } = useI18n();
  const provider = useAiSettings((s) => s.provider);
  const update = useAiSettings((s) => s.update);
  return (
    <RadioGroup value={provider} onChange={(_, d) => update({ provider: d.value as AiProvider })} aria-labelledby="ai-lbl-provider" data-testid="ai-provider">
      <span id="ai-lbl-provider" className="ai-label">{t('ai.settings.provider')}</span>
      <Radio value="foundry" label={t('ai.provider.foundry')} data-testid="ai-provider-foundry" />
      <Radio value="copilotSdk" label={t('ai.provider.copilotSdk')} data-testid="ai-provider-copilot" />
    </RadioGroup>
  );
}

/** Foundry endpoint, deployment, API version, authentication and key (FR-275). */
export function FoundryFields() {
  const { t } = useI18n();
  const s = useAiSettings();
  const endpoint = parseFoundryEndpoint(s.endpoint, true);
  const v1 = endpoint.ok && isFoundryV1(endpoint.value);
  const saved = s.relayConnection;
  const services = s.relayReachable && s.connectionVerifiedAt && saved &&
    (s.endpoint.trim() === '' || (endpoint.ok && saved.endpoint === endpoint.value)) && (saved.auth ?? 'apiKey') === s.authMethod &&
    (s.authMethod !== 'entraId' || saved.tenantId === s.entraTenantId)
    ? <DecisionSettings />
    : <p className="muted" data-testid="ai-foundry-services-locked">{t('ai.foundry.servicesLocked')}</p>;
  return (
    <div className="ai-stack" data-testid="ai-foundry">
      <p className="muted">{t('ai.foundry.resourceHint')}</p>
      {s.authMethod === 'apiKey' && (
        <>
          <Field label={t('ai.settings.endpoint')} hint={t('ai.settings.endpointHint')}>
            <Input value={s.endpoint} onChange={(_, d) => s.update({ endpoint: d.value })} data-testid="ai-endpoint" />
          </Field>
          <Field label={t('ai.settings.deployment')} hint={t('ai.settings.deploymentHint')}>
            <Input value={s.deployment} onChange={(_, d) => s.update({ deployment: d.value })} data-testid="ai-deployment" />
          </Field>
          {services}
          <Field label={t('ai.settings.apiVersion')} hint={v1 ? t('ai.settings.v1Hint') : undefined}>
            <Input value={s.apiVersion} onChange={(_, d) => s.update({ apiVersion: d.value })} disabled={v1} data-testid="ai-api-version" />
          </Field>
        </>
      )}
      <RadioGroup value={s.authMethod} onChange={(_, d) => s.update({ authMethod: d.value as AuthMethod })} aria-labelledby="ai-lbl-auth" data-testid="ai-auth-method">
        <span id="ai-lbl-auth" className="ai-label">{t('ai.settings.auth')}</span>
        <Radio value="apiKey" label={t('ai.auth.apiKey')} data-testid="ai-auth-apikey" />
        <Radio value="entraId" label={t('ai.auth.entraId')} data-testid="ai-auth-entra" />
      </RadioGroup>
      {s.authMethod === 'entraId' ? <EntraConnection afterDeployment={services} /> : <KeyField name="foundryKey" label={t('ai.key.foundry')} testId="ai-foundry-key" />}
      <ConnectionActions />
      <p className="ai-status" data-testid="ai-key-protection">
        <span>{t('ai.keyProtection.label')}</span>
        <Badge appearance="tint" color={s.keyProtection === 'dpapi' ? 'success' : 'informative'} data-protection={s.keyProtection ?? 'unknown'}>
          {s.keyProtection ? t(`ai.keyProtection.${s.keyProtection}`) : t('ai.keyProtection.unknown')}
        </Badge>
      </p>
      <WorkIqSettings />
    </div>
  );
}

const WORKIQ_ERRORS = [
  'invalidSettings', 'notConfigured', 'notSignedIn', 'signInNotStarted', 'signInExpired', 'signInDeclined', 'authFailed', 'workiqForbidden', 'workiqBusy',
  'workiqTimeout', 'workiqUnavailable', 'workiqModelLimit', 'badWorkiqResponse', 'workiqNoGrounding', 'outboundNotAllowed', 'relayUnreachable', 'workiqEulaRequired', 'workiqCliMissing',
  'workiqViaFoundry', 'foundryEntraRequired',
] as const;
type WorkIqMessage = (typeof WORKIQ_ERRORS)[number] | 'failed';
const workIqMessage = (code: string | undefined): WorkIqMessage => ((WORKIQ_ERRORS as readonly string[]).includes(code ?? '') ? (code as WorkIqMessage) : 'failed');
export const WORKIQ_EULA_URL = 'https://github.com/microsoft/work-iq';
const workIqProviderOf = (p: AiProvider): WorkIqProvider => (p === 'copilotSdk' ? 'copilotSdk' : 'foundry');

type WorkIqRoute = 'foundry' | 'cli' | 'app';
const ENTRA_ERRORS = ['notSignedIn', 'interactionRequired', 'authFailed', 'invalidTenant', 'armForbidden', 'armError', 'armTimeout', 'outboundNotAllowed'] as const;
const entraMessage = (code: string | undefined) => `ai.entra.err.${ENTRA_ERRORS.find((c) => c === code) ?? 'failed'}` as const;

/** Why the Foundry route cannot be chosen now (null: it can). */
type FoundryBlock =
  | { kind: 'needsEntra' } | { kind: 'checking' } | { kind: 'failed'; code: string | undefined }
  | { kind: 'noConnection'; account: string; projects: number } | { kind: 'badConnection'; account: string; connection: string }
  | { kind: 'refused'; at: string };

/**
 * Whether Work IQ can be reached through the saved Microsoft Foundry resource: the resource's projects must hold a
 * connection to the Work IQ MCP server (read from ARM, nothing sent to a model), and Work IQ must not have refused it.
 */
function useWorkIqFoundry() {
  const reachable = useAiSettings((s) => s.relayReachable);
  const conn = useAiSettings((s) => s.relayConnection);
  const workiq = useAiSettings((s) => s.workiq);
  const entra = conn?.auth === 'entraId';
  const [found, setFound] = useState<{ key: string; account: string; projects: number; candidates: WorkIqFoundryCandidate[] } | { key: string; error: string | undefined } | null>(null);
  const [round, setRound] = useState(0);
  const key = entra && reachable ? `${conn.endpoint}|${conn.tenantId ?? ''}|${round}` : '';
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    discoverWorkIqFoundry(controller.signal)
      .then((r) => setFound({ key, ...r }))
      .catch((error: unknown) => { if (!controller.signal.aborted) setFound({ key, error: error instanceof RelayError ? error.code : undefined }); });
    return () => controller.abort();
  }, [key]);
  const saved = workiq?.foundry ?? null;
  const inUse = workiq?.method === 'foundry' && !!workiq.verifiedAt;
  const current = found && found.key === key ? found : null;
  const usable = current && 'candidates' in current ? current.candidates.filter((c) => c.problem === null) : [];
  const block: FoundryBlock | null = !entra ? { kind: 'needsEntra' }
    : saved?.refusedAt ? { kind: 'refused', at: saved.refusedAt }
      : !current ? { kind: 'checking' }
        : 'error' in current ? (current.error === 'foundryEntraRequired' ? { kind: 'needsEntra' } : { kind: 'failed', code: current.error })
          : usable.length > 0 ? null
            : current.candidates.length > 0 ? { kind: 'badConnection', account: current.account, connection: current.candidates[0]!.connection }
              : { kind: 'noConnection', account: current.account, projects: current.projects };
  return { inUse, saved, usable, block: inUse ? null : block, recheck: () => setRound((r) => r + 1) };
}

function FoundryBlockReason({ block, onRecheck, busy }: { block: FoundryBlock; onRecheck: () => void; busy: boolean }) {
  const { t } = useI18n();
  const text = block.kind === 'failed'
    ? t('ai.workiq.foundry.block.failed', { reason: t(entraMessage(block.code)) })
    : t(`ai.workiq.foundry.block.${block.kind}`, block.kind === 'refused' ? { at: block.at } : block.kind === 'noConnection' ? { account: block.account, projects: block.projects } : block.kind === 'badConnection' ? { account: block.account, connection: block.connection } : {});
  return (
    <div className="ai-stack" data-testid="ai-workiq-foundry-unavailable" data-reason={block.kind}>
      <p className="muted">{text}</p>
      {block.kind !== 'checking' && block.kind !== 'needsEntra' && (
        <div className="ai-row">
          <Button size="small" icon={<ArrowSync20Regular />} onClick={onRecheck} disabled={busy} data-testid="ai-workiq-foundry-recheck">{t('ai.workiq.foundry.recheck')}</Button>
        </div>
      )}
    </div>
  );
}

/**
 * Work IQ through a project connection of the saved Microsoft Foundry resource to the Work IQ MCP server
 * (server/workiqFoundry.ts). The project and connection come from that resource; once its own check passes, the relay
 * uses this route and the CLI and app-registration routes are not used.
 */
function WorkIqFoundrySettings({ usable, saved, inUse }: { usable: WorkIqFoundryCandidate[]; saved: WorkIqStatus['foundry'] | null; inUse: boolean }) {
  const { t } = useI18n();
  const provider = useAiSettings((s) => s.provider);
  const reachable = useAiSettings((s) => s.relayReachable);
  const { refreshRelay } = useAiSettings.getState();
  const options = [...usable];
  if (saved && !options.some((c) => c.endpoint === saved.endpoint && c.connection === saved.connection)) {
    options.unshift({ endpoint: saved.endpoint, connection: saved.connection, project: saved.endpoint.split('/').pop() ?? '', problem: null });
  }
  const valueOf = (c: { endpoint: string; connection: string }) => `${c.endpoint}|${c.connection}`;
  const [choice, setChoice] = useState(saved ? valueOf(saved) : options[0] ? valueOf(options[0]) : '');
  const [message, setMessage] = useState<'foundrySaved' | 'foundryDeleted' | 'foundryVerified' | WorkIqMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  useEffect(() => {
    setChoice((v) => v || (saved ? valueOf(saved) : options[0] ? valueOf(options[0]) : ''));
  }, [saved?.endpoint, saved?.connection, options.length]);
  const picked = options.find((c) => valueOf(c) === choice) ?? null;
  const changed = !saved || !picked || valueOf(saved) !== choice;
  const run = async (fn: RelayStep, ok: 'foundrySaved' | 'foundryDeleted' | 'foundryVerified') => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      setMessage(ok);
    } catch (error) {
      setMessage(workIqMessage(error instanceof RelayError ? error.code : undefined));
    } finally {
      await refreshRelay();
      setBusy(false);
      setConsent(false);
    }
  };
  return (
    <div className="ai-stack" data-testid="ai-workiq-foundry">
      <p className="muted">{t('ai.workiq.foundry.info')}</p>
      <Field label={t('ai.workiq.foundry.connection')} hint={t('ai.workiq.foundry.connectionHint')}>
        <Select value={choice} onChange={(_, d) => setChoice(d.value)} disabled={!reachable || busy} data-testid="ai-workiq-foundry-connection">
          {options.map((c) => <option key={valueOf(c)} value={valueOf(c)}>{t('ai.workiq.foundry.option', { project: c.project, connection: c.connection })}</option>)}
        </Select>
      </Field>
      <div className="ai-row">
        <Button appearance="primary" icon={<Save20Regular />} onClick={() => void run(() => saveWorkIqFoundry(picked!.endpoint, picked!.connection), 'foundrySaved')} disabled={!reachable || busy || !changed || !picked} data-testid="ai-workiq-foundry-save">
          {t('ai.workiq.foundry.save')}
        </Button>
        <Button icon={<Delete20Regular />} onClick={() => void run(() => deleteWorkIqFoundry(), 'foundryDeleted')} disabled={!reachable || busy || !saved} data-testid="ai-workiq-foundry-delete">
          {t('ai.workiq.foundry.delete')}
        </Button>
      </div>
      <p className="ai-status" data-testid="ai-workiq-foundry-state">
        <Badge appearance="tint" color={inUse ? 'success' : 'warning'}>
          {inUse && saved?.verifiedAt ? t('ai.workiq.foundry.inUse', { at: saved.verifiedAt }) : saved ? t('ai.workiq.foundry.notVerified') : t('ai.conn.notSaved')}
        </Badge>
      </p>
      <Checkbox checked={consent} onChange={(_, d) => setConsent(d.checked === true)} disabled={busy} label={t('ai.workiq.testConsent')} data-testid="ai-workiq-foundry-consent" />
      <Button icon={busy ? <Spinner size="tiny" /> : <PlugConnected20Regular />} onClick={() => void run(() => verifyWorkIqFoundry(workIqProviderOf(provider)), 'foundryVerified')} disabled={!reachable || busy || !saved || changed || !consent} data-testid="ai-workiq-foundry-check">
        {t(busy ? 'ai.workiq.testing' : 'ai.workiq.foundry.test')}
      </Button>
      {message && <p role="status" className="muted" data-testid="ai-workiq-foundry-msg">{t(`ai.workiq.msg.${message}`)}</p>}
    </div>
  );
}

/**
 * D-14: Microsoft Work IQ for the Project pack: required with Microsoft Foundry, optional with GitHub Copilot. One choice
 * of three routes, all run by the relay: a project connection of the saved Microsoft Foundry resource to the Work IQ MCP
 * server (selectable only while that resource has one and Work IQ has not refused it; used once verified), Microsoft's
 * Work IQ CLI on this PC (its own sign-in; always selectable), or the user's own public-client app registration
 * (delegated WorkIQAgent.Ask) signed in by device code. This screen never sees a token.
 */
export function WorkIqSettings() {
  const { t } = useI18n();
  const workiq = useAiSettings((s) => s.workiq);
  const reachable = useAiSettings((s) => s.relayReachable);
  const { refreshRelay } = useAiSettings.getState();
  const foundry = useWorkIqFoundry();
  const initial = (): WorkIqRoute => (foundry.inUse || workiq?.method === 'foundry' ? 'foundry' : workiq?.method === 'app' ? 'app' : 'cli');
  const [route, setRoute] = useState<WorkIqRoute>(initial);
  const [resetting, setResetting] = useState(false);
  useEffect(() => setRoute(initial()), [foundry.inUse, workiq?.method]);
  // A route that became unavailable (e.g. Work IQ refused the check) falls back to the local routes.
  useEffect(() => {
    if (route === 'foundry' && foundry.block && foundry.block.kind !== 'checking') setRoute(workiq?.method === 'app' ? 'app' : 'cli');
  }, [route, foundry.block?.kind]);
  const recheck = async () => {
    setResetting(true);
    try {
      // A recorded refusal belongs to the saved route: removing it lets the user try again.
      if (foundry.saved?.refusedAt) await deleteWorkIqFoundry();
    } catch {
      // The listing below still runs; the refusal stays visible if it could not be removed.
    } finally {
      await refreshRelay();
      foundry.recheck();
      setResetting(false);
    }
  };
  return (
    <section className="ai-stack" aria-labelledby="ai-workiq-title" data-testid="ai-workiq">
      <h3 id="ai-workiq-title" className="ai-h3">{t('ai.workiq.title')}</h3>
      <p className="muted">{t('ai.workiq.lead')}</p>
      <p id="ai-workiq-lbl-route" className="ai-label">{t('ai.workiq.route')}</p>
      <RadioGroup value={route} onChange={(_, d) => setRoute(d.value as WorkIqRoute)} aria-labelledby="ai-workiq-lbl-route" disabled={!reachable || resetting} data-testid="ai-workiq-route">
        <Radio value="foundry" label={t('ai.workiq.route.foundry')} disabled={foundry.block !== null} data-testid="ai-workiq-route-foundry" />
        {foundry.block && <FoundryBlockReason block={foundry.block} onRecheck={() => void recheck()} busy={resetting} />}
        <Radio value="cli" label={t('ai.workiq.route.cli')} data-testid="ai-workiq-route-cli" />
        <Radio value="app" label={t('ai.workiq.route.app')} data-testid="ai-workiq-route-app" />
      </RadioGroup>
      {route === 'foundry'
        ? <WorkIqFoundrySettings usable={foundry.usable} saved={foundry.saved} inUse={foundry.inUse} />
        : <WorkIqLocalSettings route={route} viaFoundry={foundry.inUse} />}
    </section>
  );
}

/**
 * The Work IQ CLI or app-registration route. While the Foundry route is in use only the button that switches to this
 * route is offered: the relay refuses the CLI and app endpoints until the Foundry route is removed.
 */
function WorkIqLocalSettings({ route, viaFoundry }: { route: 'cli' | 'app'; viaFoundry: boolean }) {
  const { t } = useI18n();
  const workiq = useAiSettings((s) => s.workiq);
  const provider = useAiSettings((s) => s.provider);
  const reachable = useAiSettings((s) => s.relayReachable);
  const { saveWorkIq, deleteWorkIq, refreshRelay } = useAiSettings.getState();
  const savedDepth = workiq?.graphDepth ?? DEFAULT_WORKIQ_GRAPH_DEPTH;
  const [graphDepth, setGraphDepth] = useState(savedDepth);
  const [tenantId, setTenantId] = useState(workiq?.tenantId ?? '');
  const [clientId, setClientId] = useState(workiq?.clientId ?? '');
  const [code, setCode] = useState<WorkIqDeviceCode | null>(null);
  const [message, setMessage] = useState<'saved' | 'savedCli' | 'graphSaved' | 'deleted' | 'signedIn' | 'verified' | 'eulaAccepted' | WorkIqMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [consent, setConsent] = useState(false);
  const [eulaConsent, setEulaConsent] = useState(false);
  const polling = useRef(0);

  useEffect(() => {
    setTenantId((v) => v || workiq?.tenantId || '');
    setClientId((v) => v || workiq?.clientId || '');
  }, [workiq?.method, workiq?.tenantId, workiq?.clientId]);
  useEffect(() => setGraphDepth(savedDepth), [savedDepth, workiq?.method]);
  useEffect(() => () => { polling.current++; }, []);
  useEffect(() => { setConsent(false); setMessage(null); }, [tenantId, clientId, route]);

  const appChanged = viaFoundry || workiq?.method !== 'app' || workiq.tenantId !== tenantId.trim().toLowerCase() || workiq.clientId !== clientId.trim().toLowerCase();
  const changed = route === 'cli' ? viaFoundry || workiq?.method !== 'cli' : appChanged;
  const graphChanged = graphDepth !== savedDepth;
  const save = async () => {
    setBusy(true);
    setMessage(null);
    if (viaFoundry) {
      try {
        // The relay keeps using the Foundry route while it is saved and verified.
        await deleteWorkIqFoundry();
      } catch (error) {
        setBusy(false);
        setMessage(workIqMessage(error instanceof RelayError ? error.code : undefined));
        return;
      }
    }
    // Saving the CLI again keeps its sign-in check (the relay treats it as unchanged).
    const r = await saveWorkIq(route === 'cli' ? { method: 'cli', ...(graphChanged ? { graphDepth } : {}) } : { method: 'app', tenantId, clientId });
    setBusy(false);
    setCode(null);
    setMessage(r.ok ? (route === 'cli' ? (graphChanged && !changed ? 'graphSaved' : 'savedCli') : 'saved') : workIqMessage(r.error));
  };
  const acceptEula = async () => {
    if (!eulaConsent) return;
    setBusy(true);
    setMessage(null);
    try {
      await acceptWorkIqEula(workIqProviderOf(provider));
      setMessage('eulaAccepted');
    } catch (error) {
      setMessage(workIqMessage(error instanceof RelayError ? error.code : undefined));
    } finally {
      setBusy(false);
      setEulaConsent(false);
    }
  };
  const remove = async () => {
    polling.current++;
    setCode(null);
    setMessage((await deleteWorkIq()) ? 'deleted' : 'failed');
  };
  const signIn = async () => {
    const run = ++polling.current;
    setMessage(null);
    let started: WorkIqDeviceCode;
    try {
      started = await startWorkIqSignIn();
    } catch (error) {
      setMessage(workIqMessage(error instanceof RelayError ? error.code : undefined));
      return;
    }
    setCode(started);
    let wait = started.interval;
    while (polling.current === run) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      if (polling.current !== run) return;
      try {
        const r = await pollWorkIqSignIn();
        if (r.status === 'signedIn') {
          setCode(null);
          setMessage('signedIn');
          await refreshRelay();
          return;
        }
        wait = r.interval;
      } catch (error) {
        if (polling.current !== run) return;
        setCode(null);
        setMessage(workIqMessage(error instanceof RelayError ? error.code : undefined));
        return;
      }
    }
  };

  const check = async () => {
    if (!consent || checking) return;
    setChecking(true);
    setMessage(null);
    try {
      await verifyWorkIq(workIqProviderOf(provider));
      setMessage('verified');
    } catch (error) {
      setMessage(workIqMessage(error instanceof RelayError ? error.code : undefined));
    } finally {
      await refreshRelay();
      setChecking(false);
      setConsent(false);
    }
  };

  const cliSaved = workiq?.method === 'cli';
  const canVerify = cliSaved ? route === 'cli' : workiq?.signedIn === true;
  return (
    <div className="ai-stack" data-testid="ai-workiq-local">
      {viaFoundry && <MessageBar intent="info" data-testid="ai-workiq-cli-off"><MessageBarBody>{t('ai.workiq.foundry.cliOff')}</MessageBarBody></MessageBar>}
      {!viaFoundry && <p className="ai-status" data-testid="ai-workiq-state">
        <span>{t('ai.workiq.state')}</span>
        <Badge appearance="tint" color={workiq?.signedIn ? 'success' : 'informative'}>
          {workiq === null ? t('ai.conn.notSaved')
            : cliSaved ? t(workiq.verifiedAt ? 'ai.workiq.cliReady' : 'ai.workiq.cliSaved')
              : workiq.signedIn ? t('ai.workiq.signedIn', { account: workiq.account ?? '—' }) : t('ai.workiq.notSignedIn')}
        </Badge>
      </p>}
      {route === 'cli' ? (
        <>
          <p className="muted">{t('ai.workiq.cliInfo')}</p>
          <Field label={t('ai.workiq.graphDepth')} hint={t('ai.workiq.graphDepthHint')}>
            <Select value={String(graphDepth)} onChange={(_, d) => {
              const depth = Number(d.value);
              if (isWorkIqGraphDepth(depth)) { setGraphDepth(depth); setMessage(null); }
            }} disabled={!reachable || busy || checking} data-testid="ai-workiq-graph-depth">
              {WORKIQ_GRAPH_DEPTHS.map((depth) => <option key={depth} value={depth}>{depth}</option>)}
            </Select>
          </Field>
          <div className="ai-row">
            <Button appearance="primary" icon={<Save20Regular />} onClick={() => void save()} disabled={!reachable || busy || checking} data-testid="ai-workiq-save">
              {t(!changed && graphChanged ? 'ai.workiq.saveGraphDepth' : 'ai.workiq.saveCli')}
            </Button>
            <Button icon={<Delete20Regular />} onClick={() => void remove()} disabled={!reachable || busy || checking || workiq === null || workiq.method === 'foundry'} data-testid="ai-workiq-delete">{t('ai.workiq.delete')}</Button>
          </div>
          {cliSaved && (
            <div className="ai-stack" data-testid="ai-workiq-eula">
              <p className="muted">
                {t('ai.workiq.eulaInfo')}{' '}
                <a href={WORKIQ_EULA_URL} target="_blank" rel="noopener noreferrer">{WORKIQ_EULA_URL}</a>
              </p>
              <Checkbox checked={eulaConsent} onChange={(_, d) => setEulaConsent(d.checked === true)} disabled={busy || checking} label={t('ai.workiq.eulaConsent')} data-testid="ai-workiq-eula-consent" />
              <Button icon={busy ? <Spinner size="tiny" /> : undefined} onClick={() => void acceptEula()} disabled={!reachable || busy || checking || !eulaConsent} data-testid="ai-workiq-eula-accept">
                {t('ai.workiq.eulaAccept')}
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="muted">{t('ai.workiq.appInfo')}</p>
          <Field label={t('ai.workiq.tenantId')} hint={t('ai.workiq.tenantHint')}>
            <Input value={tenantId} spellCheck={false} onChange={(_, d) => setTenantId(d.value)} disabled={!reachable || checking} data-testid="ai-workiq-tenant" />
          </Field>
          <Field label={t('ai.workiq.clientId')} hint={t('ai.workiq.clientHint')}>
            <Input value={clientId} spellCheck={false} onChange={(_, d) => setClientId(d.value)} disabled={!reachable || checking} data-testid="ai-workiq-client" />
          </Field>
          <div className="ai-row">
            <Button appearance="primary" icon={<Save20Regular />} onClick={() => void save()} disabled={!reachable || busy || checking || !changed || !tenantId.trim() || !clientId.trim()} data-testid="ai-workiq-save">
              {t('ai.workiq.save')}
            </Button>
            <Button icon={<PersonKey20Regular />} onClick={() => void signIn()} disabled={!reachable || busy || checking || workiq?.method !== 'app' || changed || code !== null} data-testid="ai-workiq-signin">
              {t(workiq?.signedIn ? 'ai.workiq.signInAgain' : 'ai.workiq.signIn')}
            </Button>
            <Button icon={<Delete20Regular />} onClick={() => void remove()} disabled={!reachable || busy || checking || workiq === null || workiq.method === 'foundry'} data-testid="ai-workiq-delete">{t('ai.workiq.delete')}</Button>
          </div>
        </>
      )}
      {code && (
        <MessageBar intent="info" data-testid="ai-workiq-code">
          <MessageBarBody>
            {t('ai.workiq.codeIntro')}{' '}
            <a href={code.verificationUri} target="_blank" rel="noopener noreferrer">{code.verificationUri}</a>{' '}
            <strong data-testid="ai-workiq-usercode">{code.userCode}</strong>
            <span className="muted"> {t('ai.workiq.codeWaiting')}</span>
          </MessageBarBody>
        </MessageBar>
      )}
      {message && (
        <p role="status" className="muted" data-testid="ai-workiq-msg">{t(`ai.workiq.msg.${message}`)}</p>
      )}
      {!viaFoundry && (
        <>
          <p className="ai-status" data-testid="ai-workiq-verification">
            <Badge appearance="tint" color={workiq?.signedIn && workiq.verifiedAt ? 'success' : 'warning'}>
              {workiq?.signedIn && workiq.verifiedAt ? t('ai.workiq.verifiedAt', { at: workiq.verifiedAt }) : t('ai.workiq.unverified')}
            </Badge>
          </p>
          <p className="muted">{t('ai.workiq.testInfo')}</p>
          <Checkbox checked={consent} onChange={(_, d) => setConsent(d.checked === true)} disabled={checking} label={t('ai.workiq.testConsent')} data-testid="ai-workiq-consent" />
          <Button icon={checking ? <Spinner size="tiny" /> : <PlugConnected20Regular />} onClick={() => void check()} disabled={!reachable || busy || checking || changed || !canVerify || !consent || code !== null} data-testid="ai-workiq-check">
            {t(checking ? 'ai.workiq.testing' : 'ai.workiq.test')}
          </Button>
        </>
      )}
    </div>
  );
}

/**
 * D-12: GitHub Copilot through the relay's Copilot SDK. The sign-in belongs to the Copilot CLI (`copilot` → `/login`);
 * this app only reads whether it is signed in and which models it offers, and saves the chosen model in the relay.
 */
export function CopilotSettings() {
  const { t, fmt } = useI18n();
  const status = useAiSettings((s) => s.copilotStatus);
  const savedModel = useAiSettings((s) => s.copilotModel);
  const reachable = useAiSettings((s) => s.relayReachable);
  const { checkCopilot, saveCopilotModel, deleteCopilot } = useAiSettings.getState();
  const [checking, setChecking] = useState(false);
  const [choice, setChoice] = useState(savedModel ?? '');
  const [message, setMessage] = useState<'saved' | 'deleted' | 'failed' | null>(null);

  useEffect(() => setChoice((c) => c || savedModel || ''), [savedModel]);
  const check = async () => {
    setChecking(true);
    const r = await checkCopilot();
    setChecking(false);
    if (!choice && r.models.length) setChoice(r.model ?? r.models[0]!.id);
  };
  const models = status?.models ?? [];
  const signedIn = status?.authenticated === true;
  const multiplierOf = (id: string) => models.find((m) => m.id === id)?.multiplier;

  return (
    <div className="ai-stack" data-testid="ai-copilot">
      <p className="muted">{t('ai.copilot.lead')}</p>
      <div className="ai-row">
        <Button icon={checking ? <Spinner size="tiny" /> : <ArrowSync20Regular />} onClick={() => void check()} disabled={!reachable || checking} data-testid="ai-copilot-check">
          {t('ai.copilot.check')}
        </Button>
      </div>
      <p className="ai-status" data-testid="ai-copilot-signin">
        <span>{t('ai.copilot.signIn')}</span>
        <Badge appearance="tint" color={signedIn ? 'success' : status ? 'warning' : 'informative'}>
          {status === null ? t('ai.copilot.unchecked') : signedIn ? t('ai.copilot.signedIn', { login: status.login ?? '—' }) : t(`ai.copilot.err.${copilotErrorKey(status.error)}`)}
        </Badge>
      </p>
      {status && !signedIn && <p className="muted" data-testid="ai-copilot-howto">{t('ai.copilot.howTo')}</p>}
      {signedIn && (
        <Field label={t('ai.copilot.model')} hint={t('ai.copilot.modelHint')}>
          <Select value={choice} onChange={(_, d) => setChoice(d.value)} data-testid="ai-copilot-model">
            {models.map((m) => (
              <option key={m.id} value={m.id}>{m.multiplier === null ? m.name : t('ai.copilot.modelOption', { name: m.name, multiplier: fmt.number(m.multiplier) })}</option>
            ))}
          </Select>
        </Field>
      )}
      <p className="ai-status" data-testid="ai-copilot-saved">
        <span>{t('ai.copilot.savedModel')}</span>
        <Badge appearance="tint" color={savedModel ? 'success' : 'informative'}>{savedModel ?? t('ai.conn.notSaved')}</Badge>
        {savedModel && multiplierOf(savedModel) != null && <span className="muted">{t('ai.copilot.multiplier', { multiplier: fmt.number(multiplierOf(savedModel)!) })}</span>}
      </p>
      {signedIn && savedModel && multiplierOf(savedModel) == null && <p className="muted" data-testid="ai-copilot-multiplier-unknown">{t('ai.copilot.multiplierUnknown')}</p>}
      <div className="ai-row">
        <Button
          appearance="primary"
          icon={<Save20Regular />}
          disabled={!reachable || !signedIn || !choice}
          onClick={() => void saveCopilotModel(choice).then((ok) => setMessage(ok ? 'saved' : 'failed'))}
          data-testid="ai-copilot-save"
        >
          {t('ai.copilot.save')}
        </Button>
        <Button icon={<Delete20Regular />} disabled={!reachable || !savedModel} onClick={() => void deleteCopilot().then((ok) => setMessage(ok ? 'deleted' : 'failed'))} data-testid="ai-copilot-delete">
          {t('ai.copilot.delete')}
        </Button>
      </div>
      {message && <p role="status" className="muted" data-testid="ai-copilot-msg">{t(`ai.copilot.msg.${message}`)}</p>}
      <WorkIqSettings />
    </div>
  );
}

const COPILOT_ERRORS = ['notSignedIn', 'sdkUnavailable', 'startFailed', 'providerError', 'relayUnreachable'] as const;
function copilotErrorKey(code: string | null): (typeof COPILOT_ERRORS)[number] {
  return (COPILOT_ERRORS as readonly string[]).includes(code ?? '') ? (code as (typeof COPILOT_ERRORS)[number]) : code === null ? 'notSignedIn' : 'providerError';
}

/** Readiness of the chosen provider for live sends, as one line: every condition of liveReady() (and Work IQ where it is required, D-14). */
export function AiReadiness() {
  const { t } = useI18n();
  const s = useAiSettings();
  const items: ['relay' | 'configured' | 'consent' | 'live' | 'workiq', boolean][] = [
    ['relay', s.relayReachable],
    ['configured', isConfigured(s)],
    ['consent', s.sendConsent],
    ['live', s.liveEnabled],
  ];
  if (workIqRequiredFor(s.provider)) items.splice(2, 0, ['workiq', workIqReady(s)]);
  return (
    <ul className="ai-readiness" data-testid="ai-readiness">
      {items.map(([key, ok]) => (
        <li key={key} data-ok={ok} data-testid={`ai-readiness-${key}`}>
          <Badge appearance="tint" color={ok ? 'success' : 'warning'}>{ok ? t('ai.ready.ok') : t('ai.ready.missing')}</Badge>
          <span>{t(key === 'configured' && s.provider === 'foundry' ? 'ai.ready.verified' : `ai.ready.${key}`)}</span>
        </li>
      ))}
    </ul>
  );
}

