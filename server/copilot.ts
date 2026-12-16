import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { base64Bytes, copilotMediaCapability, type MediaCapability, type MediaPart } from '../src/ai/attachments.ts';

/**
 * GitHub Copilot as a provider (D-12), through @github/copilot-sdk. Authentication is the user's own Copilot CLI
 * sign-in (`copilot login`); the relay never sees or stores a GitHub token. Sessions run with no tools at all and a
 * replaced system prompt, so the model only reads the prompt it is given (no web, files, shell or MCP), and they are
 * deleted after each call so nothing accumulates in the user's Copilot history.
 *
 * The runtime still starts every MCP server and plugin of the user's Copilot configuration (for example a Work IQ
 * plugin) for each session even when no tool is offered (measured 2026-11-19), so each session disables all of them by
 * name. Work IQ material reaches the model only through the relay's own Work IQ retrieval (D-14), never as a tool.
 */

export interface CopilotModel {
  id: string;
  name: string;
  /** Premium-request multiplier (null when the runtime does not report billing). */
  multiplier: number | null;
  /** Files the model reads natively (null: text only). */
  /** Absent when the model reports no vision input (text only). */
  media?: MediaCapability;
}

export interface CopilotStatus {
  available: boolean;
  authenticated: boolean;
  login: string | null;
  models: CopilotModel[];
  error?: CopilotErrorCode;
}

export interface CopilotCompletion {
  text: string;
  inputTokens: number | null;
  outputTokens: number | null;
}

export type CopilotErrorCode = 'sdkUnavailable' | 'startFailed' | 'notSignedIn' | 'unknownModel' | 'timeout' | 'aborted' | 'providerBusy' | 'providerError' | 'emptyAnswer' | 'unsupportedAttachment';

export class CopilotError extends Error {
  readonly code: CopilotErrorCode;

  constructor(code: CopilotErrorCode, readonly retryAfterMs?: number, readonly retryable = true) {
    super(code);
    this.code = code;
  }
}

function copilotThrottle(data: unknown): CopilotError | undefined {
  if (typeof data !== 'object' || data === null) return;
  const code = 'errorCode' in data ? data.errorCode : 'code' in data ? data.code : undefined;
  if (!(('errorType' in data && data.errorType === 'rate_limit') ||
      ('status' in data && data.status === 429) || ('statusCode' in data && data.statusCode === 429) ||
      code === 429 || code === 'rateLimited' || code === 'rate_limit_exceeded')) return;
  const delay = 'retryAfterMs' in data ? data.retryAfterMs : undefined;
  return new CopilotError('providerBusy',
    typeof delay === 'number' && Number.isFinite(delay) && delay >= 0 ? Math.min(delay, 604_800_000) : undefined,
    code !== 'user_weekly_rate_limited');
}

/* The small part of the SDK the relay uses (tests inject a fake with the same shape). */
interface SdkEvent { agentId?: string; data?: Record<string, unknown> }
export interface SdkSession {
  sessionId: string;
  on(eventType: string, handler: (event: SdkEvent) => void): () => void;
  sendAndWait(options: { prompt: string; attachments?: { type: 'blob'; data: string; mimeType: string; displayName?: string }[] }, timeout?: number): Promise<{ data?: { content?: unknown } } | undefined>;
  abort(): Promise<void>;
  disconnect(): Promise<void>;
}
export interface SdkClient {
  start(): Promise<void>;
  stop(): Promise<unknown>;
  getAuthStatus(): Promise<{ isAuthenticated: boolean; login?: string }>;
  listModels(): Promise<{ id: string; name?: string; billing?: { multiplier?: number }; policy?: { state?: string }; capabilities?: unknown; supportedReasoningEfforts?: unknown }[]>;
  createSession(config: Record<string, unknown>): Promise<SdkSession>;
  deleteSession?(sessionId: string): Promise<void>;
  rpc?: { mcp?: { discover?(params: { workingDirectory?: string }): Promise<{ servers?: { name?: unknown }[] }> } };
}

/** Built into the Copilot runtime and not listed by `mcp.discover`. */
const BUILTIN_MCP_SERVERS = ['github-mcp-server'];

/** Every MCP server the runtime would start for a session: user, workspace and plugin ones, plus the built-in one. */
async function mcpServersToDisable(client: SdkClient, workingDirectory: string): Promise<string[]> {
  const found = await client.rpc?.mcp?.discover?.({ workingDirectory }).catch(() => undefined);
  const names = (found?.servers ?? []).map((s) => s.name).filter((n): n is string => typeof n === 'string' && n !== '');
  return [...new Set([...names, ...BUILTIN_MCP_SERVERS])];
}
export interface CopilotSdk {
  CopilotClient: new (options?: Record<string, unknown>) => SdkClient;
}

const loadSdk = async (): Promise<CopilotSdk> => (await import('@github/copilot-sdk')) as unknown as CopilotSdk;

/** Model ids as the Copilot CLI lists them, e.g. `gpt-5`, `claude-sonnet-4.5`, `auto`. */
export const COPILOT_MODEL_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;

/** The selected model must report every type and stay within its file count and size limits. */
const mediaFits = (media: MediaPart[], cap: MediaCapability | null) => cap !== null && media.length <= cap.maxFiles && media.every((m) => cap.types.includes(m.mimeType) && base64Bytes(m.data) <= cap.maxBytes);

const mediaOf = (m: { capabilities?: unknown }) => {
  const media = copilotMediaCapability(m.capabilities);
  return media ? { media } : {};
};

interface ModelLimits {
  capabilities?: unknown;
  supportedReasoningEfforts?: unknown;
}

/**
 * D-44: the same output cap and reasoning effort as Microsoft Foundry, within what the model reports. The cap never goes
 * above the model's own limit, and the effort is only set on a model that reports it supports that level.
 */
export function sessionLimits(model: ModelLimits | undefined, input: { maxOutputTokens?: number; reasoningEffort?: string }): Record<string, unknown> {
  const caps = (model?.capabilities ?? {}) as { supports?: { reasoningEffort?: unknown }; limits?: { max_output_tokens?: unknown } };
  const own = caps.limits?.max_output_tokens;
  const cap = input.maxOutputTokens === undefined ? undefined
    : typeof own === 'number' && Number.isFinite(own) && own > 0 ? Math.min(input.maxOutputTokens, own) : input.maxOutputTokens;
  const efforts = Array.isArray(model?.supportedReasoningEfforts) ? model.supportedReasoningEfforts : null;
  const effort = input.reasoningEffort !== undefined && caps.supports?.reasoningEffort === true && (efforts === null || efforts.includes(input.reasoningEffort))
    ? input.reasoningEffort : undefined;
  return {
    ...(effort !== undefined ? { reasoningEffort: effort } : {}),
    ...(cap !== undefined ? { modelCapabilities: { limits: { max_output_tokens: cap } } } : {}),
  };
}

export class CopilotService {
  private client: Promise<SdkClient> | null = null;
  private readonly load: () => Promise<CopilotSdk>;
  private readonly workDir: string;

  constructor(load: () => Promise<CopilotSdk> = loadSdk, workDir: string = join(tmpdir(), 'bas-copilot')) {
    this.load = load;
    this.workDir = workDir;
  }

  private getClient(): Promise<SdkClient> {
    this.client ??= (async () => {
      let sdk: CopilotSdk;
      try {
        sdk = await this.load();
      } catch {
        throw new CopilotError('sdkUnavailable');
      }
      // An empty working directory: the runtime must not pick up instructions or files from the app's folder.
      mkdirSync(this.workDir, { recursive: true });
      const client = new sdk.CopilotClient({ useLoggedInUser: true, logLevel: 'error', workingDirectory: this.workDir });
      try {
        await client.start();
      } catch {
        throw new CopilotError('startFailed');
      }
      return client;
    })().catch((err: unknown) => {
      this.client = null;
      throw err;
    });
    return this.client;
  }

  async status(): Promise<CopilotStatus> {
    let client: SdkClient;
    try {
      client = await this.getClient();
    } catch (err) {
      const code = err instanceof CopilotError ? err.code : 'startFailed';
      return { available: false, authenticated: false, login: null, models: [], error: code };
    }
    try {
      const auth = await client.getAuthStatus();
      if (!auth.isAuthenticated) return { available: true, authenticated: false, login: null, models: [], error: 'notSignedIn' };
      const models = (await client.listModels())
        .filter((m) => COPILOT_MODEL_PATTERN.test(m.id) && m.policy?.state !== 'disabled')
        .map((m) => ({ id: m.id, name: m.name || m.id, multiplier: typeof m.billing?.multiplier === 'number' ? m.billing.multiplier : null, ...mediaOf(m) }));
      return { available: true, authenticated: true, login: auth.login ?? null, models };
    } catch {
      return { available: true, authenticated: false, login: null, models: [], error: 'providerError' };
    }
  }

  async complete(input: { model: string; system: string; prompt: string; timeoutMs: number; signal?: AbortSignal; media?: MediaPart[]; maxOutputTokens?: number; reasoningEffort?: string }): Promise<CopilotCompletion> {
    const client = await this.getClient();
    const auth = await client.getAuthStatus().catch(() => ({ isAuthenticated: false }));
    if (!auth.isAuthenticated) throw new CopilotError('notSignedIn');
    const known = await client.listModels().catch(() => []);
    const model = known.find((m) => m.id === input.model);
    if (known.length > 0 && !model && input.model !== 'auto') throw new CopilotError('unknownModel');
    if (input.media?.length && !mediaFits(input.media, copilotMediaCapability(model?.capabilities))) throw new CopilotError('unsupportedAttachment');
    if (input.signal?.aborted) throw new CopilotError('aborted');

    const disabledMcpServers = await mcpServersToDisable(client, this.workDir);
    const session = await client.createSession({
      model: input.model,
      ...sessionLimits(model, input),
      systemMessage: { mode: 'replace', content: input.system },
      availableTools: [],
      disabledMcpServers,
      onPermissionRequest: () => ({ kind: 'reject', feedback: 'Tools are disabled in Business Analytics Studio.' }),
      enableSessionStore: false,
      workingDirectory: this.workDir,
    });
    // Cancelled while the session was being created: nothing has been sent yet, so clean up without sending.
    if (input.signal?.aborted) {
      await session.disconnect().catch(() => undefined);
      await client.deleteSession?.(session.sessionId).catch(() => undefined);
      throw new CopilotError('aborted');
    }
    let inputTokens = 0;
    let outputTokens = 0;
    let usageEvents = 0;
    let tokensAvailable = true;
    const off = session.on('assistant.usage', (event) => {
      const d = event.data ?? {};
      usageEvents++;
      if (typeof d.inputTokens === 'number' && Number.isFinite(d.inputTokens) && d.inputTokens >= 0 &&
          typeof d.outputTokens === 'number' && Number.isFinite(d.outputTokens) && d.outputTokens >= 0) {
        inputTokens += d.inputTokens;
        outputTokens += d.outputTokens;
      } else {
        tokensAvailable = false;
      }
    });
    // Older runtimes deliver session.error but the SDK rejects sendAndWait with only its message.
    let sessionThrottle: CopilotError | undefined;
    const offError = session.on('session.error', (event) => {
      if (!event.agentId) sessionThrottle = copilotThrottle(event.data);
    });
    const onAbort = () => void session.abort().catch(() => undefined);
    input.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const answer = await session.sendAndWait({
        prompt: input.prompt,
        ...(input.media?.length ? { attachments: input.media.map((m) => ({ type: 'blob' as const, data: m.data, mimeType: m.mimeType, displayName: m.name })) } : {}),
      }, input.timeoutMs).catch((err: unknown) => {
        if (input.signal?.aborted) throw new CopilotError('aborted');
        const data = typeof err === 'object' && err !== null && 'data' in err ? err.data : undefined;
        const throttle = sessionThrottle?.retryable === false ? sessionThrottle
          : copilotThrottle(data) ?? copilotThrottle(err) ?? sessionThrottle;
        if (throttle) throw throttle;
        if (/timeout|timed out/i.test(String((err as Error)?.message))) throw new CopilotError('timeout');
        throw new CopilotError('providerError');
      });
      if (input.signal?.aborted) throw new CopilotError('aborted');
      const text = answer?.data?.content;
      if (typeof text !== 'string' || text.trim() === '') throw new CopilotError('emptyAnswer');
      return { text, inputTokens: usageEvents && tokensAvailable ? inputTokens : null, outputTokens: usageEvents && tokensAvailable ? outputTokens : null };
    } catch (err) {
      if (err instanceof CopilotError) {
        if (err.code === 'timeout') await session.abort().catch(() => undefined);
        throw err;
      }
      throw new CopilotError('providerError');
    } finally {
      off();
      offError();
      input.signal?.removeEventListener('abort', onAbort);
      await session.disconnect().catch(() => undefined);
      await client.deleteSession?.(session.sessionId).catch(() => undefined);
    }
  }

  async dispose(): Promise<void> {
    const pending = this.client;
    this.client = null;
    if (!pending) return;
    try {
      await (await pending).stop();
    } catch {
      // already stopped or never started
    }
  }
}
