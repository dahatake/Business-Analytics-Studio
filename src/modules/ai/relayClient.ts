import type { LiveCall, LiveResult, LiveTransport } from '../../ai/client.ts';
import { isMediaType, type MediaCapability } from '../../ai/attachments.ts';
import { CONNECTION_INPUT_ERRORS, CONNECTION_TEST_TIMEOUT_MS, FOUNDRY_ERRORS, type ConnectionInputError, type FoundryError } from '../../ai/foundry.ts';
import { FOUNDRY_SERVICES_CHECK_TIMEOUT_MS, FoundryServices, MEDIA_TEST_TIMEOUT_MS, type FoundryServicesInfo, type MediaService, type MediaUnavailable, type SpeechRoute } from '../../ai/mediaConnection.ts';
import { DECISION_INPUT_ERRORS, DECISION_TEST_TIMEOUT_MS, DECISION_TIMEOUT_MS, validateDecisionConnection, type DecisionConnection, type DecisionRequest, type DecisionResult } from '../../ai/decision.ts';
import { isConfidentialLabel } from '../../ai/sensitivity.ts';
import { DEFAULT_WORKIQ_GRAPH_DEPTH, isWorkIqGraphDepth, type WorkIqGraphDepth } from '../../ai/policy.ts';
import { stripPromptScaffolding } from '../../ai/promptScaffold.ts';

/** Browser side of the localhost relay (FR-011). Secret values only travel in PUT bodies and are never read back. */
export type SecretName = 'foundryKey';
export type KeyProtection = 'dpapi' | 'file';

/** Non-secret connection held by the relay (endpoint origin, deployment, API version, and how it authenticates). */
export interface RelayConnectionInfo {
  endpoint: string;
  deployment: string;
  apiVersion: string;
  /** Absent means API key. */
  auth?: 'apiKey' | 'entraId';
  /** The tenant of the Foundry resource (Entra ID only). */
  tenantId?: string | null;
}

export interface RelayStatus {
  reachable: boolean;
  secrets: Record<SecretName, boolean>;
  connection: RelayConnectionInfo | null;
  connectionVerifiedAt: string | null;
  keyProtection: KeyProtection | null;
  /** GitHub Copilot model saved in the relay (D-12). */
  copilot: { model: string } | null;
  /** D-14: Work IQ tenant and app saved in the relay, and whether the user is signed in (never the token). */
  workiq: WorkIqStatus | null;
  /** Microsoft Entra ID sign-in for Microsoft Foundry (the token cache stays in the relay vault). */
  entra: EntraStatus | null;
  /** FR-324/FR-328: Azure AI Speech / Azure AI Vision through the Foundry connection. */
  media: MediaStatus;
  /** FR-329: whether Speech uses the Foundry connection or a separate Speech resource. */
  speechConnection: SpeechConnectionStatus;
  /** D-37: Decision deployment; verification is bound to the key or the shared Entra sign-in. */
  decision: DecisionStatus | null;
}

export type DecisionStatus = DecisionConnection & { verifiedAt: string | null; accessError?: 'resourceUnavailable' };

function asDecision(v: unknown): DecisionStatus | null {
  if (!v || typeof v !== 'object') return null;
  const d = v as Record<string, unknown>;
  const parsed = validateDecisionConnection({ endpoint: d.endpoint, deployment: d.deployment, auth: d.auth, tenantId: d.tenantId }, true);
  return parsed.ok ? { ...parsed.value, verifiedAt: str(d.verifiedAt), ...(d.accessError === 'resourceUnavailable' ? { accessError: d.accessError } : {}) } : null;
}

/**
 * `eligible`: the Foundry connection and Speech on it are verified now, so the separate route may be chosen. `route` is
 * the saved choice as is; `separate.verifiedAt` is null until its test passes and again when its key or sign-in changes.
 */
export interface SpeechConnectionStatus {
  route: SpeechRoute;
  eligible: boolean;
  separate: { auth: 'apiKey' | 'entraId'; endpoint: string | null; region: string | null; verifiedAt: string | null } | null;
}
export const NO_SPEECH_CONNECTION: SpeechConnectionStatus = { route: 'foundry', eligible: false, separate: null };

/**
 * Speech / Vision use the saved Foundry connection: `endpoint` is the resource's `cognitiveservices.azure.com` host, or
 * null with the reason; a service's time is null until its test passes and again whenever the Foundry endpoint, key,
 * tenant or Entra account changes.
 */
export interface MediaStatus {
  endpoint: string | null;
  auth: 'apiKey' | 'entraId' | null;
  unavailable: MediaUnavailable | null;
  verifiedAt: Record<MediaService, string | null>;
}
export const NO_MEDIA: MediaStatus = { endpoint: null, auth: null, unavailable: 'noConnection', verifiedAt: { speech: null, vision: null } };

export interface EntraStatus {
  signedIn: boolean;
  account: string | null;
  tenantId: string | null;
  signIn: 'idle' | 'pending' | 'signedIn' | 'failed';
}

export interface WorkIqStatus {
  /**
   * `cli`: Microsoft's Work IQ CLI on this PC holds the sign-in; `app`: the user's app registration and device code;
   * `foundry`: the Work IQ MCP server through a Microsoft Foundry project connection (in use once verified; the CLI is then not used).
   */
  method: 'app' | 'cli' | 'foundry';
  tenantId: string | null;
  clientId: string | null;
  account: string | null;
  signedIn: boolean;
  verifiedAt: string | null;
  graphDepth?: WorkIqGraphDepth;
  /** The Foundry route's saved project and connection, and its own check (null when not saved). */
  foundry?: { endpoint: string; connection: string; verifiedAt: string | null; refusedAt?: string | null } | null;
}

const UNREACHABLE: RelayStatus = { reachable: false, secrets: { foundryKey: false }, connection: null, connectionVerifiedAt: null, keyProtection: null, copilot: null, workiq: null, entra: null,
  media: NO_MEDIA, speechConnection: NO_SPEECH_CONNECTION, decision: null };

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

function asSpeechConnection(v: unknown): SpeechConnectionStatus {
  if (!v || typeof v !== 'object') return NO_SPEECH_CONNECTION;
  const o = v as Record<string, unknown>;
  const s = o.separate && typeof o.separate === 'object' ? (o.separate as Record<string, unknown>) : null;
  const separate = s && (s.auth === 'apiKey' || s.auth === 'entraId')
    ? { auth: s.auth === 'entraId' ? 'entraId' as const : 'apiKey' as const, endpoint: str(s.endpoint), region: str(s.region), verifiedAt: str(s.verifiedAt) }
    : null;
  return { route: o.route === 'separate' && separate ? 'separate' : 'foundry', eligible: o.eligible === true, separate };
}

function asMedia(v: unknown): MediaStatus {
  if (!v || typeof v !== 'object') return NO_MEDIA;
  const m = v as Record<string, unknown>;
  const endpoint = str(m.endpoint);
  if (!endpoint) return { ...NO_MEDIA, unavailable: m.unavailable === 'unsupportedHost' ? 'unsupportedHost' : 'noConnection' };
  return { endpoint, auth: m.auth === 'entraId' ? 'entraId' : 'apiKey', unavailable: null, verifiedAt: { speech: str(m.speech), vision: str(m.vision) } };
}

function asEntra(v: unknown): EntraStatus | null {
  if (!v || typeof v !== 'object') return null;
  const e = v as { signedIn?: unknown; account?: unknown; tenantId?: unknown; signIn?: { status?: unknown } };
  const s = e.signIn?.status;
  return {
    signedIn: e.signedIn === true,
    account: typeof e.account === 'string' ? e.account : null,
    tenantId: typeof e.tenantId === 'string' ? e.tenantId : null,
    signIn: s === 'pending' || s === 'signedIn' || s === 'failed' ? s : 'idle',
  };
}

function asWorkIq(v: unknown): WorkIqStatus | null {
  if (!v || typeof v !== 'object') return null;
  const w = v as Partial<Omit<WorkIqStatus, 'foundry'>> & { foundry?: unknown };
  const f = w.foundry && typeof w.foundry === 'object' ? (w.foundry as Record<string, unknown>) : null;
  const foundry = f && typeof f.endpoint === 'string' && typeof f.connection === 'string'
    ? { endpoint: f.endpoint, connection: f.connection, verifiedAt: typeof f.verifiedAt === 'string' ? f.verifiedAt : null, refusedAt: typeof f.refusedAt === 'string' ? f.refusedAt : null } : null;
  const common = { account: typeof w.account === 'string' ? w.account : null, signedIn: w.signedIn === true, verifiedAt: typeof w.verifiedAt === 'string' ? w.verifiedAt : null, foundry };
  if (w.method === 'foundry') return foundry ? { method: 'foundry', tenantId: null, clientId: null, ...common } : null;
  if (w.method === 'cli') {
    const graphDepth = w.graphDepth === undefined ? DEFAULT_WORKIQ_GRAPH_DEPTH : w.graphDepth;
    return isWorkIqGraphDepth(graphDepth) ? { method: 'cli', tenantId: null, clientId: null, graphDepth, ...common } : null;
  }
  return typeof w.tenantId === 'string' && typeof w.clientId === 'string' ? { method: 'app', tenantId: w.tenantId, clientId: w.clientId, ...common } : null;
}

/**
 * The relay's per-launch token, kept in memory only (never in browser storage). It is handed out on POST so that the
 * browser always sends an Origin header, which the relay checks exactly (D-5).
 */
let token: Promise<string | null> | null = null;
function relayToken(): Promise<string | null> {
  token ??= fetch('/relay/session', { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    .then(async (r) => (r.ok ? ((await r.json()) as { token?: string }).token ?? null : null))
    .catch(() => null)
    .then((t) => {
      if (t === null) token = null; // retry later, e.g. after the relay restarts
      return t;
    });
  return token;
}

async function headers(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const t = await relayToken();
  return { ...(t ? { 'X-BAS-Relay': t } : {}), ...extra };
}

async function isBadToken(res: Response): Promise<boolean> {
  if (res.status !== 403) return false;
  try {
    return ((await res.clone().json()) as { error?: string }).error === 'badToken';
  } catch {
    return false;
  }
}

/** A relay restart issues a new token: on 403 badToken (only), refresh the token once and retry. */
export async function relayFetch(url: string, init: RequestInit & { extraHeaders?: Record<string, string> } = {}): Promise<Response> {
  const { extraHeaders, ...rest } = init;
  let res = await fetch(url, { ...rest, headers: await headers(extraHeaders), cache: 'no-store' });
  if (await isBadToken(res)) {
    token = null;
    res = await fetch(url, { ...rest, headers: await headers(extraHeaders), cache: 'no-store' });
  }
  return res;
}

function asConnection(v: unknown): RelayConnectionInfo | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as Partial<RelayConnectionInfo>;
  if (typeof c.endpoint !== 'string' || typeof c.deployment !== 'string' || typeof c.apiVersion !== 'string') return null;
  const base = { endpoint: c.endpoint, deployment: c.deployment, apiVersion: c.apiVersion };
  return c.auth === 'entraId' && typeof c.tenantId === 'string' ? { ...base, auth: 'entraId', tenantId: c.tenantId } : base;
}

export async function fetchRelayStatus(): Promise<RelayStatus> {
  try {
    const res = await relayFetch('/relay/status');
    if (!res.ok) return UNREACHABLE;
    const body = (await res.json()) as { secrets?: Partial<Record<SecretName, boolean>>; connection?: unknown; connectionVerifiedAt?: unknown; keyProtection?: unknown; copilot?: { model?: unknown } | null; workiq?: unknown; entra?: unknown; media?: unknown; speechConnection?: unknown; decision?: unknown };
    return {
      reachable: true,
      secrets: { foundryKey: body.secrets?.foundryKey === true },
      connection: asConnection(body.connection),
      connectionVerifiedAt: typeof body.connectionVerifiedAt === 'string' ? body.connectionVerifiedAt : null,
      keyProtection: body.keyProtection === 'dpapi' || body.keyProtection === 'file' ? body.keyProtection : null,
      copilot: typeof body.copilot?.model === 'string' ? { model: body.copilot.model } : null,
      workiq: asWorkIq(body.workiq),
      entra: asEntra(body.entra),
      media: asMedia(body.media),
      speechConnection: asSpeechConnection(body.speechConnection),
      decision: asDecision(body.decision),
    };
  } catch {
    return UNREACHABLE;
  }
}

/** FR-372: how the relay reaches the internet (never proxy credentials or a PAC query). */
export interface NetworkInfo {
  mode: 'direct' | 'proxy' | 'pac';
  source: 'bas' | 'env' | 'system' | 'none';
  proxy: string | null;
  pacUrl: string | null;
  systemCa: boolean;
  note: 'pacUnavailable' | null;
}
export const NETWORK_CHECK_ERRORS = ['proxyAuthRequired', 'proxyError', 'dnsFailure', 'tlsError', 'timeout', 'networkError'] as const;
export interface NetworkHostCheck {
  host: string;
  via: 'direct' | 'proxy';
  ok: boolean;
  status: number | null;
  error: (typeof NETWORK_CHECK_ERRORS)[number] | null;
}

function asNetwork(v: unknown): NetworkInfo | null {
  if (!v || typeof v !== 'object') return null;
  const n = v as Record<string, unknown>;
  if (n.mode !== 'direct' && n.mode !== 'proxy' && n.mode !== 'pac') return null;
  return {
    mode: n.mode,
    source: n.source === 'bas' || n.source === 'env' || n.source === 'system' ? n.source : 'none',
    proxy: str(n.proxy),
    pacUrl: str(n.pacUrl),
    systemCa: n.systemCa === true,
    note: n.note === 'pacUnavailable' ? 'pacUnavailable' : null,
  };
}

export async function fetchNetworkStatus(): Promise<NetworkInfo | null> {
  try {
    const res = await relayFetch('/relay/status');
    return res.ok ? asNetwork(((await res.json()) as { network?: unknown }).network) : null;
  } catch {
    return null;
  }
}

/** Opens each outbound host BAS uses (Entra ID, Azure Resource Manager, the saved Foundry host, GitHub Copilot); sends no data. */
export async function checkNetwork(): Promise<{ network: NetworkInfo | null; results: NetworkHostCheck[] } | null> {
  try {
    const res = await relayFetch('/relay/network/check', { method: 'POST', extraHeaders: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { network?: unknown; results?: unknown };
    const results = Array.isArray(body.results) ? body.results : [];
    return {
      network: asNetwork(body.network),
      results: results.flatMap((r): NetworkHostCheck[] => {
        if (!r || typeof r !== 'object') return [];
        const o = r as Record<string, unknown>;
        if (typeof o.host !== 'string') return [];
        const error = NETWORK_CHECK_ERRORS.find((e) => e === o.error) ?? null;
        return [{ host: o.host, via: o.via === 'proxy' ? 'proxy' : 'direct', ok: o.ok === true, status: typeof o.status === 'number' ? o.status : null, error: o.ok === true ? null : error ?? 'networkError' }];
      }),
    };
  } catch {
    return null;
  }
}

export async function saveSecret(name: SecretName, value: string): Promise<boolean> {
  try {
    const res = await relayFetch(`/relay/secrets/${name}`, {
      method: 'PUT',
      extraHeaders: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteSecret(name: SecretName): Promise<boolean> {
  try {
    const res = await relayFetch(`/relay/secrets/${name}`, { method: 'DELETE' });
    return res.ok;
  } catch {
    return false;
  }
}

export type ConnectionSaveError = ConnectionInputError | FoundryError | 'hostNotAllowed' | 'outboundNotAllowed' | 'keyMissing' | 'keyChanged' | 'tooSoon' | 'budget'
  | 'notSignedIn' | 'interactionRequired' | 'authFailed' | 'accountChanged' | 'invalidTenant' | 'failed';
export interface ConnectionUsage { inputTokens: number; outputTokens: number }
export type ConnectionSaveResult =
  | { ok: true; connection: RelayConnectionInfo; connectionVerifiedAt: string; usage: ConnectionUsage; services?: FoundryServicesInfo }
  | { ok: false; error: ConnectionSaveError; providerStatus?: number; usage?: ConnectionUsage };

/** Saves the non-secret connection in the relay (validated there: https, no credentials, deployment pattern). */
export async function saveRelayConnection(c: RelayConnectionInfo): Promise<ConnectionSaveResult> {
  try {
    const res = await relayFetch('/relay/connection', {
      method: 'PUT',
      extraHeaders: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...c, checkServices: true }),
      signal: AbortSignal.timeout(CONNECTION_TEST_TIMEOUT_MS + FOUNDRY_SERVICES_CHECK_TIMEOUT_MS + 5_000),
    });
    const body = (await res.json()) as { connection?: unknown; connectionVerifiedAt?: unknown; usage?: ConnectionUsage; services?: unknown; error?: string; providerStatus?: number };
    const saved = asConnection(body.connection);
    const usage = body.usage && Number.isFinite(body.usage.inputTokens) && body.usage.inputTokens >= 0 &&
      Number.isFinite(body.usage.outputTokens) && body.usage.outputTokens >= 0 ? body.usage : undefined;
    if (res.ok && saved && usage && typeof body.connectionVerifiedAt === 'string') {
      const services = FoundryServices.safeParse(body.services);
      return { ok: true, connection: saved, connectionVerifiedAt: body.connectionVerifiedAt, usage, services: services.success ? services.data : undefined };
    }
    const known: ConnectionSaveError[] = [...CONNECTION_INPUT_ERRORS, ...FOUNDRY_ERRORS, 'hostNotAllowed', 'outboundNotAllowed', 'keyMissing', 'keyChanged', 'tooSoon',
      'notSignedIn', 'interactionRequired', 'authFailed', 'accountChanged', 'invalidTenant'];
    return { ok: false, error: known.find((k) => k === body.error) ?? 'failed', providerStatus: body.providerStatus, usage };
  } catch (error) {
    return { ok: false, error: error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'failed' };
  }
}

export async function deleteRelayConnection(): Promise<boolean> {
  try {
    return (await relayFetch('/relay/connection', { method: 'DELETE' })).ok;
  } catch {
    return false;
  }
}

/** Asks the relay whether it would forward a call (refusals list shared consent, connection, and budget reasons). */
export async function relayAiCheck(use: string): Promise<{ allowed: boolean; reasons: string[] }> {
  try {
    const res = await relayFetch('/relay/ai', {
      method: 'POST',
      extraHeaders: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ use }),
    });
    const body = (await res.json()) as { reasons?: string[] };
    return { allowed: false, reasons: body.reasons ?? [] };
  } catch {
    return { allowed: false, reasons: ['relayUnreachable'] };
  }
}

/** Extra time the browser waits beyond the relay's own provider timeout. */
const TRANSPORT_GRACE_MS = 5_000;

/** A relay refusal or provider failure, with the relay's error code (never provider content). */
export class RelayError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterMs?: number;
  /** Tokens the provider reported for a failed but billed answer (e.g. outputLimit); absent when it reported none. */
  readonly usage?: { inputTokens: number | null; outputTokens: number | null; reasoningTokens: number | null };

  constructor(status: number, code: string, retryAfterMs?: number, usage?: RelayError['usage']) {
    super(`relay ${status} ${code}`);
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
    if (usage) this.usage = usage;
  }
}

async function errorDetails(res: Response): Promise<{ code: string; retryAfterMs?: number; usage?: RelayError['usage'] }> {
  try {
    const body = (await res.json()) as { error?: unknown; reasons?: unknown; retryAfterMs?: unknown; inputTokens?: unknown; outputTokens?: unknown; reasoningTokens?: unknown };
    const code = typeof body.error === 'string' ? body.error
      : Array.isArray(body.reasons) && typeof body.reasons[0] === 'string' ? body.reasons[0] : 'unknown';
    const retryAfterMs = body.retryAfterMs;
    const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
    const usage = { inputTokens: count(body.inputTokens), outputTokens: count(body.outputTokens), reasoningTokens: count(body.reasoningTokens) };
    return {
      code,
      ...(code === 'providerBusy' && typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs >= 0 && retryAfterMs <= 604_800_000 ? { retryAfterMs } : {}),
      ...(usage.inputTokens !== null || usage.outputTokens !== null ? { usage } : {}),
    };
  } catch {
    return { code: 'unknown' };
  }
}

async function errorCode(res: Response): Promise<string> {
  return (await errorDetails(res)).code;
}

/**
 * LiveTransport for src/ai/client.ts: POST /relay/ai with the LiveCall JSON and the per-launch token. Any non-200 answer,
 * malformed result or timeout throws (RelayError carries the relay's code), so aiComplete falls back to the mock with
 * 'liveFailed'. Cancelling closes the request, which also stops the relay's upstream call.
 */
export const relayTransport: LiveTransport = async (call: LiveCall, signal?: AbortSignal): Promise<LiveResult> => {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), call.timeoutMs + TRANSPORT_GRACE_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await relayFetch('/relay/ai', {
      method: 'POST',
      extraHeaders: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        use: call.use, provider: call.provider, lang: call.lang, prompt: call.prompt, context: call.context, maxOutputTokens: call.maxOutputTokens, timeoutMs: call.timeoutMs,
        ...(call.media?.length ? { media: call.media } : {}),
        // Metadata for the relay's diagnostics log of a failed call; the relay accepts only short ids.
        ...(call.stage && /^[\w:.-]{1,80}$/.test(call.stage) ? { stage: call.stage } : {}),
        ...(call.reader ? { reader: call.reader } : {}),
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const { code, retryAfterMs, usage } = await errorDetails(res);
      throw new RelayError(res.status, code, retryAfterMs, usage);
    }
    const body = (await res.json()) as Partial<LiveResult>;
    const validTokens = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0);
    if (typeof body.text !== 'string' || !validTokens(body.inputTokens) || !validTokens(body.outputTokens)) throw new RelayError(502, 'badRelayAnswer');
    return {
      text: body.text, inputTokens: body.inputTokens, outputTokens: body.outputTokens,
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
};

/* ---------- GitHub Copilot (D-12) ---------- */

export interface CopilotModelInfo {
  id: string;
  name: string;
  multiplier: number | null;
  /** Files the model reads natively, as the Copilot runtime reports them (null: text only). */
  media?: MediaCapability | null;
}

export interface CopilotStatusInfo {
  reachable: boolean;
  available: boolean;
  authenticated: boolean;
  login: string | null;
  models: CopilotModelInfo[];
  error: string | null;
  model: string | null;
}

const readMedia = (v: unknown): MediaCapability | null => {
  const m = v as Partial<MediaCapability> | null | undefined;
  if (!m || !Array.isArray(m.types) || typeof m.maxFiles !== 'number' || typeof m.maxBytes !== 'number') return null;
  const types = m.types.filter(isMediaType);
  return types.length ? { types, maxFiles: m.maxFiles, maxBytes: m.maxBytes } : null;
};

/** Starts the Copilot runtime in the relay if needed and reports the CLI sign-in and the models it offers. */
export async function fetchCopilotStatus(): Promise<CopilotStatusInfo> {
  try {
    const res = await relayFetch('/relay/copilot/status', { method: 'POST', extraHeaders: { 'Content-Type': 'application/json' }, body: '{}' });
    if (!res.ok) return { reachable: false, available: false, authenticated: false, login: null, models: [], error: await errorCode(res), model: null };
    const b = (await res.json()) as Partial<CopilotStatusInfo> & { settings?: { model?: unknown } | null };
    const models = Array.isArray(b.models)
      ? b.models.filter((m): m is CopilotModelInfo => typeof m?.id === 'string').map((m) => ({ id: m.id, name: typeof m.name === 'string' ? m.name : m.id, multiplier: typeof m.multiplier === 'number' ? m.multiplier : null, media: readMedia(m.media) }))
      : [];
    return {
      reachable: true,
      available: b.available === true,
      authenticated: b.authenticated === true,
      login: typeof b.login === 'string' ? b.login : null,
      models,
      error: typeof b.error === 'string' ? b.error : null,
      model: typeof b.settings?.model === 'string' ? b.settings.model : null,
    };
  } catch {
    return { reachable: false, available: false, authenticated: false, login: null, models: [], error: 'relayUnreachable', model: null };
  }
}

export async function saveCopilotModel(model: string): Promise<boolean> {
  try {
    const res = await relayFetch('/relay/copilot', { method: 'PUT', extraHeaders: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteCopilotSettings(): Promise<boolean> {
  try {
    return (await relayFetch('/relay/copilot', { method: 'DELETE' })).ok;
  } catch {
    return false;
  }
}

/* ---------- Public material for pack generation (FR-311) ---------- */

export interface SitePageInfo {
  url: string;
  title: string;
  description: string;
  themeColor: string | null;
  text: string;
  fetchedAt: string;
  /** The project-purpose terms the link to this page named. */
  purposeTerms?: string[];
}

/**
 * The relay reads the official site (SSRF-guarded, server/site.ts). `terms` (the project purpose's terms) only rank the
 * site's links in the relay; they are not sent to the site. Throws RelayError with the relay's code.
 */
export async function fetchSitePages(url: string, signal?: AbortSignal, terms: readonly string[] = []): Promise<{ pages: SitePageInfo[]; failed: { url: string; error: string }[] }> {
  const res = await relayFetch('/relay/site', { method: 'POST', extraHeaders: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, ...(terms.length ? { terms } : {}) }), signal });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  return (await res.json()) as { pages: SitePageInfo[]; failed: { url: string; error: string }[] };
}

export interface NewsHeadline {
  title: string;
  url: string;
  source: string;
  publishedAt: string;
}

/** Company news headlines (metadata only) through the relay's news route. */
export async function fetchNewsHeadlines(company: string, lang: 'ja' | 'en', signal?: AbortSignal, topic?: string): Promise<{ provider: string; fetchedAt: string; articles: NewsHeadline[] }> {
  const res = await relayFetch('/relay/news', { method: 'POST', extraHeaders: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company, lang, ...(topic ? { topic, topicConfirmed: true } : {}) }), signal });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  return (await res.json()) as { provider: string; fetchedAt: string; articles: NewsHeadline[] };
}

/* ---------- Microsoft Entra ID for Microsoft Foundry ---------- */

const jsonInit = (method: string, body: unknown): RequestInit & { extraHeaders: Record<string, string> } => ({
  method, extraHeaders: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

export interface FoundryInstanceInfo {
  id: string;
  name: string;
  kind: string;
  location: string;
  resourceGroup: string;
  subscriptionId: string;
  subscriptionName: string;
  tenantId: string;
  /** `null` when the resource has no custom subdomain, which Entra ID requires. */
  endpoint: string | null;
  keyAuthDisabled: boolean;
}
export interface FoundryTenantInfo { tenantId: string; name: string; signedIn: boolean }
export interface FoundryDeploymentDetail { name: string; model: string; version: string; sku: string }
export interface FoundryInstanceDetail { deployments: FoundryDeploymentDetail[]; access: { canCall: boolean; canAssign: boolean } }

export async function fetchEntraStatus(): Promise<EntraStatus | null> {
  try {
    const res = await relayFetch('/relay/entra');
    return res.ok ? asEntra(((await res.json()) as { entra?: unknown }).entra) : null;
  } catch {
    return null;
  }
}

/** Starts the browser sign-in in the relay; returns the Microsoft sign-in URL to open (the redirect goes to the relay). */
export async function startEntraSignIn(tenantId?: string): Promise<{ url: string | null }> {
  const res = await relayFetch('/relay/entra/signin', { ...jsonInit('POST', tenantId ? { tenantId } : {}), signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  const url = ((await res.json()) as { url?: unknown }).url;
  return { url: typeof url === 'string' && url.startsWith('https://login.microsoftonline.com/') ? url : null };
}

export async function signOutEntra(): Promise<boolean> {
  try {
    return (await relayFetch('/relay/entra', { method: 'DELETE' })).ok;
  } catch {
    return false;
  }
}

export async function listEntraTenants(signal?: AbortSignal): Promise<FoundryTenantInfo[]> {
  const res = await relayFetch('/relay/entra/tenants', { ...jsonInit('POST', {}), signal });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  return ((await res.json()) as { tenants: FoundryTenantInfo[] }).tenants;
}

export async function listEntraInstances(tenantId: string, signal?: AbortSignal): Promise<FoundryInstanceInfo[]> {
  const res = await relayFetch('/relay/entra/instances', { ...jsonInit('POST', { tenantId }), signal });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  return ((await res.json()) as { instances: FoundryInstanceInfo[] }).instances;
}

export async function inspectEntraInstance(resourceId: string, tenantId: string, signal?: AbortSignal, kind: 'chat' | 'decision' = 'chat'): Promise<FoundryInstanceDetail> {
  const res = await relayFetch('/relay/entra/inspect', { ...jsonInit('POST', { resourceId, tenantId, kind }), signal });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  return (await res.json()) as FoundryInstanceDetail;
}

/** Grants the signed-in user Cognitive Services OpenAI User on the Foundry resource (needs Owner or User Access Administrator). */
export async function assignEntraRole(resourceId: string, tenantId: string): Promise<FoundryInstanceDetail> {
  const res = await relayFetch('/relay/entra/role', { ...jsonInit('POST', { resourceId, tenantId }), signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  return (await res.json()) as FoundryInstanceDetail;
}

/* ---------- Azure AI Speech / Azure AI Vision through the Foundry connection (FR-324, FR-328) ---------- */

export const MEDIA_TEST_ERRORS = ['noConnection', 'unsupportedHost', 'hostNotAllowed', 'outboundNotAllowed', 'keyMissing', 'keyChanged', 'accountChanged', 'connectionChanged',
  'tooSoon', 'notSignedIn', 'interactionRequired', 'authFailed', 'unauthorized', 'forbidden', 'invalidApiRequest', 'providerBusy', 'providerError', 'badProviderResponse',
  'timeout', 'networkError', 'aborted'] as const;
export type MediaTestError = (typeof MEDIA_TEST_ERRORS)[number] | 'failed';
export type MediaTestResult = { ok: true; verifiedAt: string } | { ok: false; error: MediaTestError; providerStatus?: number };

/** The relay calls the service on the Foundry resource with the Foundry key or Entra token and seals the result. */
export async function testMediaConnection(service: MediaService): Promise<MediaTestResult> {
  try {
    const res = await relayFetch(`/relay/media/${service}`, { ...jsonInit('PUT', {}), signal: AbortSignal.timeout(MEDIA_TEST_TIMEOUT_MS + 15_000) });
    const body = (await res.json()) as { error?: string; providerStatus?: number; verifiedAt?: unknown };
    if (res.ok && typeof body.verifiedAt === 'string') return { ok: true, verifiedAt: body.verifiedAt };
    return { ok: false, error: MEDIA_TEST_ERRORS.find((k) => k === body.error) ?? 'failed', ...(typeof body.providerStatus === 'number' ? { providerStatus: body.providerStatus } : {}) };
  } catch (error) {
    return { ok: false, error: error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'failed' };
  }
}

/** Forgets a service's check (the Foundry connection itself is untouched). */
export async function clearMediaCheck(service: MediaService): Promise<boolean> {
  try {
    return (await relayFetch(`/relay/media/${service}`, { method: 'DELETE' })).ok;
  } catch {
    return false;
  }
}

/** Microsoft Entra ID: the Foundry resource behind the connection and whether the user may call this service on it. */
export interface MediaAccess { resource: { id: string; name: string; kind: string }; access: { canCall: boolean; canAssign: boolean } }

/** Checks (`access`) or grants (`role`: Cognitive Services Speech User / Cognitive Services User) the data-plane role. */
export async function mediaAccess(service: MediaService, action: 'access' | 'role'): Promise<MediaAccess> {
  const res = await relayFetch(`/relay/media/${service}/${action}`, { ...jsonInit('POST', {}), signal: AbortSignal.timeout(action === 'role' ? 60_000 : 30_000) });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  return (await res.json()) as MediaAccess;
}

/* ---------- D-37: Microsoft Foundry Decision model ---------- */

export const DECISION_SAVE_ERRORS = [...DECISION_INPUT_ERRORS, ...FOUNDRY_ERRORS, 'hostNotAllowed', 'outboundNotAllowed', 'keyMissing', 'keyChanged', 'tooSoon', 'notSignedIn', 'interactionRequired', 'signInPending', 'signInFailed', 'authFailed', 'accountChanged', 'noConnection', 'connectionChanged', 'resourceUnavailable', 'inspectionFailed'] as const;
export type DecisionSaveError = (typeof DECISION_SAVE_ERRORS)[number] | 'failed';
export type DecisionSaveResult = { ok: true; decision: DecisionStatus | null; usage?: { inputTokens: number; outputTokens: number } } | { ok: false; error: DecisionSaveError; providerStatus?: number };
export type DecisionInput = DecisionConnection & { key?: string };

async function decisionCall(url: string, init: RequestInit): Promise<DecisionSaveResult> {
  try {
    const res = await relayFetch(url, init);
    const body = (await res.json()) as { decision?: unknown; usage?: { inputTokens?: unknown; outputTokens?: unknown }; error?: string; providerStatus?: number };
    if (res.ok) {
      const u = body.usage;
      const usage = u && typeof u.inputTokens === 'number' && typeof u.outputTokens === 'number' ? { inputTokens: u.inputTokens, outputTokens: u.outputTokens } : undefined;
      return { ok: true, decision: asDecision(body.decision), ...(usage ? { usage } : {}) };
    }
    return { ok: false, error: DECISION_SAVE_ERRORS.find((k) => k === body.error) ?? 'failed', ...(typeof body.providerStatus === 'number' ? { providerStatus: body.providerStatus } : {}) };
  } catch (error) {
    return { ok: false, error: error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'failed' };
  }
}

/** Runs a synthetic Decision question in the relay; only a passing test saves the connection (and its key, in the vault). */
export function saveDecisionConnection(input: DecisionInput): Promise<DecisionSaveResult> {
  return decisionCall('/relay/decision', { ...jsonInit('PUT', input), signal: AbortSignal.timeout(DECISION_TEST_TIMEOUT_MS + 5_000) });
}

export function deleteDecisionConnection(): Promise<DecisionSaveResult> {
  return decisionCall('/relay/decision', { method: 'DELETE', signal: AbortSignal.timeout(15_000) });
}

export async function inspectFoundryServices(signal?: AbortSignal): Promise<FoundryServicesInfo> {
  const res = await relayFetch('/relay/foundry/services', { ...jsonInit('POST', {}), signal });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  const parsed = FoundryServices.safeParse(await res.json());
  if (!parsed.success) throw new RelayError(502, 'badRelayAnswer');
  return parsed.data;
}

/** Saves the selected deployment using read-only resource checks, without a synthetic inference request. */
export function selectDecisionModel(deployment: string | null): Promise<DecisionSaveResult> {
  return decisionCall('/relay/decision/model', { ...jsonInit('PUT', { deployment }), signal: AbortSignal.timeout(95_000) });
}

/** One Decision request through the relay. Throws RelayError with the relay's code on any failure. */
export async function decisionScreen(req: DecisionRequest, signal?: AbortSignal): Promise<DecisionResult> {
  const timeout = AbortSignal.timeout(DECISION_TIMEOUT_MS + 5_000);
  const res = await relayFetch('/relay/decision/screen', { ...jsonInit('POST', req), signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  const body = (await res.json()) as Partial<DecisionResult>;
  if (!body.answers || typeof body.inputTokens !== 'number' || typeof body.outputTokens !== 'number') throw new RelayError(502, 'badProviderResponse');
  return { answers: body.answers, inputTokens: body.inputTokens, outputTokens: body.outputTokens };
}
/* ---------- Microsoft Work IQ (D-14: Microsoft Foundry, or GitHub Copilot by choice) ---------- */

/** The provider the Work IQ material goes to; the relay refuses any other. */
export type WorkIqProvider = 'foundry' | 'copilotSdk';

export type WorkIqSettingsInput = { method: 'cli'; graphDepth?: WorkIqGraphDepth } | { method: 'app'; tenantId: string; clientId: string };

/** Saves the route: the Work IQ CLI, or the tenant and public-client app (client) ID. A change signs the user out in the relay. */
export async function saveWorkIqSettings(input: WorkIqSettingsInput): Promise<{ ok: true; workiq: WorkIqStatus } | { ok: false; error: string }> {
  try {
    const res = await relayFetch('/relay/workiq', jsonInit('PUT', input));
    if (!res.ok) return { ok: false, error: await errorCode(res) };
    const workiq = asWorkIq(((await res.json()) as { workiq?: unknown }).workiq);
    return workiq ? { ok: true, workiq } : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'relayUnreachable' };
  }
}

export async function deleteWorkIqSettings(): Promise<boolean> {
  try {
    return (await relayFetch('/relay/workiq', { method: 'DELETE' })).ok;
  } catch {
    return false;
  }
}

export interface WorkIqDeviceCode {
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

/** Starts the Microsoft Entra device-code sign-in in the relay (the device code itself stays there). */
export async function startWorkIqSignIn(): Promise<WorkIqDeviceCode> {
  const res = await relayFetch('/relay/workiq/signin', jsonInit('POST', {}));
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  return (await res.json()) as WorkIqDeviceCode;
}

export async function pollWorkIqSignIn(): Promise<{ status: 'pending'; interval: number } | { status: 'signedIn'; account: string | null }> {
  const res = await relayFetch('/relay/workiq/signin/poll', jsonInit('POST', {}));
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  return (await res.json()) as { status: 'pending'; interval: number } | { status: 'signedIn'; account: string | null };
}

export async function verifyWorkIq(provider: WorkIqProvider = 'foundry'): Promise<WorkIqStatus> {
  const res = await relayFetch('/relay/workiq/verify', {
    ...jsonInit('POST', { provider }), signal: AbortSignal.timeout(330_000),
  });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  const status = asWorkIq(((await res.json()) as { workiq?: unknown }).workiq);
  if (!status?.signedIn || !status.verifiedAt) throw new RelayError(502, 'badWorkiqResponse');
  return status;
}

/** The user's own acceptance of the Work IQ CLI EULA (the button sits next to the EULA link). */
export async function acceptWorkIqEula(provider: WorkIqProvider = 'foundry'): Promise<void> {
  const res = await relayFetch('/relay/workiq/eula', { ...jsonInit('POST', { provider, accept: true }), signal: AbortSignal.timeout(125_000) });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
}

/** A settings-screen step that reports success by resolving and failure by throwing RelayError. */
export type RelayStep = () => Promise<unknown>;

export interface WorkIqFoundryCandidate {
  endpoint: string;
  project: string;
  connection: string;
  problem: 'auth' | 'audience' | null;
}

/** Projects of the saved Foundry resource and their connections to the Work IQ MCP server (read from ARM; nothing is sent to a model). */
export async function discoverWorkIqFoundry(signal?: AbortSignal): Promise<{ account: string; projects: number; candidates: WorkIqFoundryCandidate[] }> {
  const res = await relayFetch('/relay/workiq/foundry/discover', { ...jsonInit('POST', {}), signal: signal ?? AbortSignal.timeout(90_000) });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  const body = (await res.json()) as { account?: unknown; projects?: unknown; candidates?: unknown };
  const candidates = (Array.isArray(body.candidates) ? body.candidates : []).filter((c): c is WorkIqFoundryCandidate =>
    !!c && typeof c === 'object' && typeof (c as WorkIqFoundryCandidate).endpoint === 'string' && typeof (c as WorkIqFoundryCandidate).connection === 'string');
  return { account: typeof body.account === 'string' ? body.account : '', projects: typeof body.projects === 'number' ? body.projects : 0, candidates };
}

/** Saves the Foundry route's project endpoint and connection name (not used until verified). */
export async function saveWorkIqFoundry(endpoint: string, connection: string): Promise<WorkIqStatus | null> {
  const res = await relayFetch('/relay/workiq/foundry', jsonInit('PUT', { endpoint: endpoint.trim(), connection: connection.trim() }));
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  return asWorkIq(((await res.json()) as { workiq?: unknown }).workiq);
}

/** Removes the Foundry route; the CLI (or app) route is used again. */
export async function deleteWorkIqFoundry(): Promise<void> {
  const res = await relayFetch('/relay/workiq/foundry', { method: 'DELETE' });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
}

/** One real search through Foundry; on success the relay uses this route and stops using the Work IQ CLI. */
export async function verifyWorkIqFoundry(provider: WorkIqProvider = 'foundry'): Promise<WorkIqStatus> {
  const res = await relayFetch('/relay/workiq/foundry/verify', { ...jsonInit('POST', { provider }), signal: AbortSignal.timeout(330_000) });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  const status = asWorkIq(((await res.json()) as { workiq?: unknown }).workiq);
  if (status?.method !== 'foundry' || !status.verifiedAt) throw new RelayError(502, 'badWorkiqResponse');
  return status;
}

export interface WorkIqQuestionInput {
  company: string;
  project: string;
  purpose: string;
  focus: string;
  asOf: string;
  lang: 'ja' | 'en';
  timeZone: string;
  /** FR-341: the business unit of a kpiUnit search. */
  unit?: string;
}

/** Sections the relay can search one by one (server/workiq.ts WORKIQ_ASPECTS). */
export const WORKIQ_ASPECTS = ['org', 'kpi', 'process', 'data', 'locations', 'people', 'engagements', 'issues', 'kpiCompany', 'kpiUnit', 'rules', 'systems', 'voice', 'objectivesCompany', 'objectivesUnit', 'transformation'] as const;
export type WorkIqAspect = (typeof WORKIQ_ASPECTS)[number];

/** `withheld`: sources the relay left out because their label is Confidential or higher and the user has not allowed it. */
export type WorkIqSectionInfo = (WorkIqAnswerInfo & { key: string; searches?: string[]; deepRead?: { files: number; followUp?: boolean; error?: string }; withheld?: number }) | { key: string; error: string };

function answerInfo(b: Partial<WorkIqAnswerInfo>): WorkIqAnswerInfo | null {
  if (typeof b.answer !== 'string' || typeof b.question !== 'string' || typeof b.fetchedAt !== 'string' || !Array.isArray(b.citations)) return null;
  const citations = b.citations.filter((c): c is { title: string; url: string } => typeof c?.title === 'string' && typeof c?.url === 'string');
  const invalidCitations = b.citations.length - citations.length;
  return {
    question: b.question, answer: stripPromptScaffolding(b.answer), fetchedAt: b.fetchedAt, sensitivity: typeof b.sensitivity === 'string' ? b.sensitivity : null,
    citations, ...(invalidCitations ? { invalidCitations } : {}),
  };
}

export { isConfidentialLabel };

/** Decides whether confidential Work IQ material may enter the app for a company (and records it when it may). */
export type WorkIqConfidentialGate = (company: string, labels: string[]) => boolean;
// Refused until state/confidential.ts registers the user's choice, so nothing confidential slips in by default.
let confidentialGate: WorkIqConfidentialGate = () => false;
/** Whether the user lets confidential material in at all (asked before a search, without recording anything). */
let confidentialAllowed: () => boolean = () => false;
export function setWorkIqConfidentialGate(gate: WorkIqConfidentialGate, allowed?: () => boolean) {
  confidentialGate = gate;
  if (allowed) confidentialAllowed = allowed;
}

/** A confidential answer the user has not allowed comes back as a failed section; the answer text never leaves here. */
function gateSections(company: string, sections: WorkIqSectionInfo[]): WorkIqSectionInfo[] {
  const labels = [...new Set(sections.flatMap((s) => ('error' in s || !isConfidentialLabel(s.sensitivity) ? [] : [s.sensitivity!])))];
  if (!labels.length || confidentialGate(company, labels)) return sections;
  return sections.map((s) => ('error' in s || !isConfidentialLabel(s.sensitivity) ? s : { key: s.key, error: 'confidentialNotAllowed' }));
}

/**
 * One Work IQ search per section and per follow-up topic. With `expand` the relay (Work IQ CLI route) also searches
 * every readiness ladder wording and answers one merged section per readiness item, listing those wordings in
 * `searches`. A failed section comes back as `{ key, error }`; the call itself fails only when none could run (sign-in,
 * permission, EULA, CLI missing).
 */
export async function askWorkIqSections(q: WorkIqQuestionInput & { aspects?: readonly WorkIqAspect[]; topics?: readonly string[]; expand?: boolean; provider?: WorkIqProvider }, signal?: AbortSignal): Promise<WorkIqSectionInfo[]> {
  const res = await relayFetch('/relay/workiq/ask', { ...jsonInit('POST', { ...q, provider: q.provider ?? 'foundry', aspects: q.aspects ?? [], topics: q.topics ?? [], excludeConfidential: !confidentialAllowed() }), signal });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  const b = (await res.json()) as { sections?: unknown };
  if (!Array.isArray(b.sections)) throw new RelayError(502, 'badRelayAnswer');
  return gateSections(q.company, b.sections.flatMap((s): WorkIqSectionInfo[] => {
    if (!s || typeof s !== 'object' || typeof (s as { key?: unknown }).key !== 'string') return [];
    const key = (s as { key: string }).key;
    if (typeof (s as { error?: unknown }).error === 'string') return [{ key, error: (s as { error: string }).error }];
    const a = answerInfo(s as Partial<WorkIqAnswerInfo>);
    const searches = (s as { searches?: unknown }).searches;
    const listed = Array.isArray(searches) ? searches.filter((w): w is string => typeof w === 'string') : [];
    const dr = (s as { deepRead?: { files?: unknown; followUp?: unknown; error?: unknown } }).deepRead;
    const deepRead = dr && typeof dr.files === 'number' && Number.isInteger(dr.files) && dr.files > 0
      ? { files: dr.files, ...(dr.followUp === true ? { followUp: true } : {}), ...(typeof dr.error === 'string' ? { error: dr.error.slice(0, 60) } : {}) } : null;
    const withheld = (s as { withheld?: unknown }).withheld;
    const held = typeof withheld === 'number' && Number.isInteger(withheld) && withheld > 0 ? { withheld } : {};
    return a ? [{ key, ...a, ...(listed.length ? { searches: listed } : {}), ...(deepRead ? { deepRead } : {}), ...held }] : [{ key, error: 'badRelayAnswer' }];
  }));
}

export interface WorkIqAnswerInfo {
  question: string;
  answer: string;
  citations: { title: string; url: string }[];
  invalidCitations?: number;
  sensitivity: string | null;
  fetchedAt: string;
}

/** One question to Work IQ through the relay, which refuses it unless the provider may use Work IQ (D-14). */
export async function askWorkIq(q: WorkIqQuestionInput & { provider?: WorkIqProvider }, signal?: AbortSignal): Promise<WorkIqAnswerInfo> {
  const res = await relayFetch('/relay/workiq/ask', { ...jsonInit('POST', { ...q, provider: q.provider ?? 'foundry', excludeConfidential: !confidentialAllowed() }), signal });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  const b = (await res.json()) as Partial<WorkIqAnswerInfo>;
  const a = answerInfo(b);
  if (!a) throw new RelayError(502, 'badRelayAnswer');
  if (isConfidentialLabel(a.sensitivity) && !confidentialGate(q.company, [a.sensitivity!])) throw new RelayError(403, 'confidentialNotAllowed');
  return a;
}

/** FR-415: the directory fields Work IQ reads for the persona draft (Work IQ CLI route only). */
export interface WorkIqProfileInfo {
  jobTitle?: string;
  department?: string;
  companyName?: string;
  managerTitle?: string;
  managerDepartment?: string;
  fetchedAt: string;
}

export async function fetchWorkIqProfile(signal?: AbortSignal): Promise<WorkIqProfileInfo> {
  const res = await relayFetch('/relay/workiq/profile', { ...jsonInit('POST', {}), signal });
  if (!res.ok) throw new RelayError(res.status, await errorCode(res));
  const b = (await res.json()) as Record<string, unknown>;
  const str = (k: string) => (typeof b[k] === 'string' && (b[k] as string).trim() ? { [k]: (b[k] as string).trim().slice(0, 120) } : {});
  const out = { ...str('jobTitle'), ...str('department'), ...str('companyName'), ...str('managerTitle'), ...str('managerDepartment') } as Omit<WorkIqProfileInfo, 'fetchedAt'>;
  if (!out.jobTitle && !out.department) throw new RelayError(404, 'workiqNoProfile');
  return { ...out, fetchedAt: typeof b.fetchedAt === 'string' ? b.fetchedAt : new Date().toISOString() };
}