import doc from '../../../docs/copilot-customer-pack-prompt.md?raw';
import type { Lang } from '../../i18n/index.ts';
import { AI_PROMPT_SUFFIX, appendAiPromptSuffix } from '../../ai/promptSuffix.ts';

/** The Microsoft 365 Copilot prompts (docs/copilot-customer-pack-prompt.md is the single source). */
export const PROMPT_DOC: string = doc;

/** 'research' = public web research (no work data); 'prompt' = pack assembly with web search off; 'supplement' = the business analysis items (FR-401). */
export function promptSection(source: string, lang: Lang, stage: 'prompt' | 'research' | 'supplement' = 'prompt'): string {
  const m = new RegExp(`<!-- ${stage}:${lang}:start -->([\\s\\S]*?)<!-- ${stage}:${lang}:end -->`).exec(source);
  return (m?.[1] ?? '').replace(/\r\n/g, '\n').trim();
}

export function copilotPrompt(lang: Lang): string {
  return appendAiPromptSuffix(promptSection(PROMPT_DOC, lang));
}

export function copilotResearchPrompt(lang: Lang): string {
  return appendAiPromptSuffix(promptSection(PROMPT_DOC, lang, 'research'));
}

/** FR-401: the follow-up that adds extensions.businessAnalysis to the pack in the same chat. */
export function copilotSupplementPrompt(lang: Lang): string {
  return appendAiPromptSuffix(promptSection(PROMPT_DOC, lang, 'supplement'));
}

export function copilotPromptDocument(): string {
  return PROMPT_DOC.replace(/(<!-- (?:prompt|research|supplement):(?:ja|en):end -->)/g, `${AI_PROMPT_SUFFIX}\n\n$1`);
}
