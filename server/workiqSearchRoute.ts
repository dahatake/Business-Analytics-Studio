import type { NoulQuestion } from '../src/ai/decision.ts';
import type { WorkIqQuestion } from './workiq.ts';

export type WorkIqSearchRoute = 'ordinary' | 'entity' | 'topic' | 'both';

const entity = /\b(?:depends?|dependencies|dependency|works? for|employ\w*|relationships?|connected|connections?|suppl(?:ier|ies|y)|located|where is|how does .+ (?:relate|reach)|upstream|downstream)\b|依存|つなが|関係|供給|勤務|所属|所在|上流|下流|経由/iu;
const topic = /\b(?:patterns?|trends?|themes?|topics?|across (?:these |the )?(?:documents|sources))\b|傾向|横断|テーマ|話題|共通点/iu;
const multipleSteps = /\b(?:indirect(?:ly)?|multi[- ]hop|chain|via|through|bridge)\b|間接|多段|何段|途中|経由/iu;
const broad = /\b(?:compare|overview|recurring|common|distribution)\b|比較|全体像|共通|分布/iu;

export function workIqRoutingSignals(question: WorkIqQuestion) {
  const text = [question.focus, question.purpose, ...question.topics].join('\n').normalize('NFKC');
  return {
    entity: entity.test(text),
    topic: topic.test(text),
    multipleSteps: multipleSteps.test(text),
    broad: broad.test(text),
    namedPair: [...text.matchAll(/「[^」\n]+」|"[^"\n]+"/g)].length >= 2,
  };
}

export const WORKIQ_ROUTING_MAX_CHARS = 1_200;

/** Company, project and unit names written inside the user's text are replaced by placeholders before Decision reads it. */
export function maskRoutingNames(text: string, question: Pick<WorkIqQuestion, 'company' | 'project' | 'unit'>): string {
  const names = [['[company]', question.company], ['[project]', question.project], ['[unit]', question.unit ?? '']] as const;
  const terms = names.map(([mask, name]) => [mask, name.normalize('NFKC').trim()] as const)
    .filter(([, name]) => name.length > 0).sort((a, b) => b[1].length - a[1].length);
  let out = text;
  for (const [mask, name] of terms) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, 'giu'), mask);
  }
  return out;
}

/**
 * What Decision reads: the user-written purpose, focus and topics plus the local signals, with company, project and
 * unit names masked. Retrieved material is left out; the deployment is on the same Foundry resource that already
 * receives the question.
 */
export function workIqRoutingState(question: WorkIqQuestion) {
  const text = [question.purpose, question.focus, ...question.topics].map((s) => s.trim()).filter(Boolean).join('\n');
  return { question: maskRoutingNames(text.normalize('NFKC'), question).slice(0, WORKIQ_ROUTING_MAX_CHARS), ...workIqRoutingSignals(question) };
}

// Boolean features alone left every answer between 0.12 and 0.80 on the labelled set, so the question is read.
export const workIqRoutingQuestions = {
  entity: { type: 'noul', instructions: 'Read the search question in state. Answer yes when good evidence requires following explicit relationships between named things across documents: who/what is connected to whom, dependencies, supply or data paths, ownership or responsibility, or effects passing through intermediaries. Answer no for a single fact, figure, date or a plain goal with no relationship to trace.' },
  topic: { type: 'noul', instructions: 'Read the search question in state. Answer yes when good evidence requires sampling many distinct themes across documents: recurring issues, common patterns, trends, distributions or an overview across sources or groups. Answer no for a single fact, a specific relationship, or one item.' },
} satisfies Record<string, NoulQuestion>;

export function workIqSearchRoute(
  signals: ReturnType<typeof workIqRoutingSignals>, answers?: Readonly<Record<string, number>>,
): WorkIqSearchRoute {
  const clearEntity = signals.entity && (signals.multipleSteps || signals.namedPair);
  const clearTopic = signals.topic && signals.broad;
  const choose = (answer: number | undefined, local: boolean) => answer !== undefined ? answer >= .5 : local;
  const e = clearEntity || choose(answers?.entity, signals.entity || signals.multipleSteps);
  const t = clearTopic || choose(answers?.topic, signals.topic);
  return e ? (t ? 'both' : 'entity') : (t ? 'topic' : 'ordinary');
}
