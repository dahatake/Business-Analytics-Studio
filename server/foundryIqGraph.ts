import { z } from 'zod';
import type { EntraTokens } from './entra.ts';
import type { WorkIqQuestion, WorkIqSectionAnswer } from './workiq.ts';

const API_VERSION = '2026-11-01-preview';
const SEARCH_SCOPE = 'https://search.azure.com/.default';
const GRAPH_KEY = 'foundryGraph';

export interface FoundryIqGraphConfig {
  endpoint: string;
  knowledgeBase: string;
  source: string;
  project: string;
  /** Administrator-supplied question for the approved public corpus. Never copy a Work IQ query here. */
  question: string;
}

const configSchema = z.object({
  endpoint: z.string().regex(/^https:\/\/[a-z0-9][a-z0-9-]*\.search\.windows\.net$/),
  knowledgeBase: z.string().regex(/^[a-z0-9][a-z0-9-]{0,127}$/),
  source: z.string().regex(/^[a-z0-9][a-z0-9-]{0,127}$/),
  project: z.string().min(1).max(200),
  question: z.string().min(1).max(500),
});

export function foundryIqGraphConfig(env: Record<string, string | undefined>): FoundryIqGraphConfig | undefined {
  const input = {
    endpoint: env.BAS_FOUNDRY_IQ_ENDPOINT?.trim(),
    knowledgeBase: env.BAS_FOUNDRY_IQ_KNOWLEDGE_BASE?.trim(),
    source: env.BAS_FOUNDRY_IQ_SOURCE?.trim(),
    project: env.BAS_FOUNDRY_IQ_PROJECT?.trim(),
    question: env.BAS_FOUNDRY_IQ_PUBLIC_QUESTION?.trim(),
  };
  if (!Object.values(input).some(Boolean)) return undefined;
  return configSchema.parse(input);
}

const graphResponse = z.object({
  activity: z.array(z.object({
    type: z.string(), id: z.number(), knowledgeSourceName: z.string().optional(),
    graphSearchArguments: z.object({ outcome: z.string() }).optional(),
  })),
  references: z.array(z.object({
    type: z.string(), activitySource: z.number().optional(),
    sourceData: z.object({ snippet: z.string(), blob_url: z.string() }).optional().catch(undefined),
  })),
});

function sourceUrl(value: string): string | null {
  const parsed = URL.parse(value);
  return parsed?.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.search ? parsed.href : null;
}

/** Supplement a matching project's process research without sending its name, prompts or Work IQ passages to Search. */
export async function foundryGraphEvidence(
  config: FoundryIqGraphConfig, question: WorkIqQuestion, deps: {
    entra: EntraTokens; tenantId: string; fetch: typeof fetch; signal?: AbortSignal; now?: () => number;
  },
): Promise<WorkIqSectionAnswer[]> {
  if (question.project !== config.project || !question.aspects.includes('process')) return [];
  const failure = (error: string): WorkIqSectionAnswer[] => [{ key: GRAPH_KEY, error }];
  const deadline = AbortSignal.timeout(45_000);
  const signal = deps.signal ? AbortSignal.any([deps.signal, deadline]) : deadline;
  try {
    const token = await deps.entra.token(SEARCH_SCOPE, deps.tenantId, signal);
    if (token.tenantId !== deps.tenantId) return failure('foundryGraphForbidden');
    const res = await deps.fetch(`${config.endpoint}/knowledgebases('${config.knowledgeBase}')/retrieve?api-version=${API_VERSION}`, {
      method: 'POST', redirect: 'error', signal,
      headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: [{ type: 'text', text: config.question }] }],
        includeActivity: true, outputMode: 'extractiveData', retrievalReasoningEffort: { kind: 'low' },
        maxRuntimeInSeconds: 30, maxOutputDocuments: 5, maxOutputSizeInTokens: 2000,
        knowledgeSourceParams: [{
          kind: 'azureBlob', knowledgeSourceName: config.source,
          includeReferences: true, includeReferenceSourceData: true, failOnError: true,
          graphParameters: { provenance: { kind: 'hydrate', hydrateDocuments: { select: 'uid,snippet,blob_url', top: 5 } } },
        }],
      }),
    });
    if (res.status !== 200) {
      await res.body?.cancel();
      return failure(res.status === 401 || res.status === 403 ? 'foundryGraphForbidden' :
        res.status === 429 ? 'foundryGraphBusy' : res.status === 206 ? 'foundryGraphPartial' : 'foundryGraphUnavailable');
    }
    const result = graphResponse.safeParse(await res.json());
    if (!result.success) return failure('foundryGraphBadResponse');
    const activities = new Set(result.data.activity.filter((a) =>
      a.type === 'graphSearch' && a.knowledgeSourceName === config.source && a.graphSearchArguments?.outcome === 'Success').map((a) => a.id));
    const citations = new Map<string, { title: string; url: string }>();
    const excerpts: string[] = [];
    for (const reference of result.data.references) {
      if (reference.type !== 'graphSearch' || reference.activitySource === undefined || !activities.has(reference.activitySource)) continue;
      const source = reference.sourceData;
      if (!source) continue;
      const url = sourceUrl(source.blob_url);
      if (!url || !source.snippet.trim() || excerpts.length >= 5) continue;
      const title = new URL(url).pathname.split('/').pop() || 'Foundry IQ';
      citations.set(url, { title, url });
      excerpts.push(`${source.snippet.trim().slice(0, 750)} <${url}>`);
    }
    if (!citations.size) return failure('foundryGraphNoEvidence');
    const caption = question.lang === 'ja'
      ? '公開資料の関係検索（Foundry IQ）。プロジェクト内の事実を裏付ける資料ではありません。'
      : 'Relationships found in public sources (Foundry IQ). These do not establish facts about the project.';
    return [{
      key: GRAPH_KEY, question: caption, answer: [caption, ...excerpts].join('\n\n'), citations: [...citations.values()],
      sensitivity: null, fetchedAt: new Date((deps.now ?? Date.now)()).toISOString(),
    }];
  } catch (error) {
    deps.signal?.throwIfAborted();
    return failure(deadline.aborted ? 'foundryGraphTimeout' : error instanceof SyntaxError ? 'foundryGraphBadResponse' : 'foundryGraphUnavailable');
  }
}
