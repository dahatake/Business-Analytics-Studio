import { useEffect, useRef, useState } from 'react';
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, MessageBar, MessageBarBody,
  Radio, RadioGroup, Textarea,
} from '@fluentui/react-components';
import { Add16Regular, Copy16Regular, Delete16Regular, Note16Regular, Sparkle16Regular } from '@fluentui/react-icons';
import { aiLive, AiLiveError, preflight, type AiRequest } from '../../ai/client.ts';
import { parseModelJson } from '../../ai/modelJson.ts';
import { DELIVERABLE_DRAFT_TIMEOUT_MS } from '../../ai/policy.ts';
import { useI18n } from '../../i18n/index.ts';
import { currentScope } from '../../state/projects.ts';
import { hrefFor } from '../../state/router.ts';
import { PlainText } from '../../ui/PlainText.tsx';
import { reasonKey } from '../ai/AiCommon.tsx';
import { askWorkIqSections, type WorkIqProvider } from '../ai/relayClient.ts';
import { liveReady, useAiSettings, workIqReady } from '../ai/settingsStore.ts';
import { useTargetNames } from '../project/common.tsx';
import { objectiveTarget } from '../project/objectiveDraft.ts';
import { addWhy, useWhyChains, WHY_MAX_DEPTH } from './chains.ts';
import { citationsOfAnswer, mergeCitations, type WhyCitation } from './citations.ts';
import { CitationLink, CitationLinks } from './CitationLinks.tsx';
import { asksWhy, digPrompt, draftFromAnswers, draftText, parseDigDraft, type DigClaim, type DigDraft } from './dig.ts';
import { consequencesOf, ladderOf, reasonsOf, type WhyGraph, type WhyNode } from './graph.ts';
import { NextActions } from './NextActions.tsx';
import { nextActions } from './next.ts';
import { addNote, NOTE_KINDS, removeNote, useWhyNotes, type NoteKind } from './notes.ts';

interface DigResult { draft: DigDraft; sources: WhyCitation[]; warnings: string[]; at: string; mode: 'full' | 'searchOnly' | 'dataOnly' }

// The last draft per project and item, kept while the app is open so closing the window does not lose it.
const lastDraft = new Map<string, DigResult>();

/**
 * FR-414: the dig-in window for one item on the "why?" trail. The person writes what they know (marked as seen,
 * heard, an idea or still open), asks Copilot to search the company's mails, chats, meetings and files and draft
 * the next "why?", sees every claim with numbered sources (hover shows what each one is), keeps what is useful as
 * notes or as a new "why?" step, and moves on to the step's deliverable. Internal work only.
 */
export function WhyDigDialog({ g, node, onClose }: { g: WhyGraph; node: WhyNode; onClose: () => void }) {
  const { t, lang } = useI18n();
  const names = useTargetNames();
  const notes = useWhyNotes((s) => s.value);
  const setNotes = useWhyNotes((s) => s.set);
  const setChains = useWhyChains((s) => s.set);
  const ai = useAiSettings();
  const draftKey = `${currentScope() ?? ''}|${node.key}`;
  const [memo, setMemo] = useState('');
  const [memoKind, setMemoKind] = useState<NoteKind>('fact');
  const [question, setQuestion] = useState(() => t(asksWhy(node.kind) ? 'why.dig.questionWhy' : 'why.dig.questionAbout', { name: node.name }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [result, setResult] = useState<DigResult | null>(() => lastDraft.get(draftKey) ?? null);
  const [kept, setKept] = useState<Set<string>>(new Set());
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const mine = notes[node.key] ?? [];
  const anchor = node.kind === 'why' ? node.anchor : node.ladder ? node.key : undefined;
  const ladder = anchor ? ladderOf(g, anchor) : [];
  const wiq = workIqReady(ai);
  const live = liveReady(ai);
  const now = () => new Date().toISOString();

  const saveMemo = () => {
    if (!memo.trim()) return;
    setNotes((n) => addNote(n, node.key, { text: memo, kind: memoKind, origin: 'person', citations: [] }, now()));
    setMemo('');
    setStatus(t('why.dig.memoSaved'));
  };

  const research = async () => {
    if (abort.current || !question.trim()) return;
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true); setError(null); setStatus(t('why.dig.busy')); setKept(new Set());
    try {
      const warnings: string[] = [];
      let sources: WhyCitation[] = [];
      const answers: Array<{ answer: string; numbers: number[] }> = [];
      const request: AiRequest = { use: 'deliverableDraft', stage: 'why-dig', lang, scope: currentScope(), prompt: '', timeoutMs: DELIVERABLE_DRAFT_TIMEOUT_MS };
      if (live) {
        const pf = preflight({ ...request, prompt: question });
        if (!pf.allowed) throw new AiLiveError(pf.reasons, pf.reasons.map((r) => t(reasonKey(r))).join(' '), pf.budget);
      }
      if (wiq) {
        const target = objectiveTarget();
        const sections = await askWorkIqSections({
          company: target?.companyName ?? names.company, project: target?.projectName ?? names.project,
          purpose: target?.purpose || target?.projectName || names.project, focus: target?.focus ?? node.name,
          asOf: now().slice(0, 10), lang, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
          provider: ai.provider as WorkIqProvider, aspects: [], topics: [question.trim()],
        }, controller.signal);
        for (const s of sections) {
          if ('error' in s) {
            warnings.push(s.error === 'confidentialNotAllowed' ? t('workiq.excludedMaterial') : t('why.dig.searchFailed'));
            continue;
          }
          if (s.withheld) warnings.push(t('workiq.excludedMaterial'));
          const found = citationsOfAnswer(s);
          sources = mergeCitations(sources, found);
          answers.push({ answer: s.answer, numbers: found.map((c) => sources.findIndex((x) => x.url === c.url) + 1) });
        }
        if (!sources.length) warnings.push(t('why.dig.noSources'));
      }
      let draft: DigDraft;
      if (live) {
        const prompt = digPrompt({
          lang, company: names.company, project: names.project, kind: t(`why.kind.${node.kind}`), name: node.name, bottomLine: node.bottomLine,
          lines: node.lines.map((l) => ({ label: l.label, value: l.value })),
          reasons: reasonsOf(g, node.key).map((e) => g.nodes.get(e.to)?.name ?? '').filter(Boolean),
          consequences: consequencesOf(g, node.key).map((e) => g.nodes.get(e.from)?.name ?? '').filter(Boolean),
          ladder: ladder.map((s) => s.name), question: question.trim(), notes: mine, answers, sources,
        });
        const answer = await aiLive({ ...request, prompt }, controller.signal);
        draft = parseDigDraft(parseModelJson(answer.text), sources.length, (text) => t('why.dig.unsourced', { text }));
      } else {
        draft = draftFromAnswers(answers);
      }
      if (controller.signal.aborted) return;
      const next: DigResult = { draft, sources, warnings: [...new Set(warnings)], at: now(), mode: wiq && live ? 'full' : wiq ? 'searchOnly' : 'dataOnly' };
      lastDraft.set(draftKey, next);
      setResult(next);
      setStatus(t('why.dig.done', { facts: draft.facts.length, sources: sources.length }));
    } catch (e) {
      if (controller.signal.aborted) return;
      setStatus('');
      setError(e instanceof AiLiveError ? e.reasons.map((r) => t(reasonKey(r))).join(' ') || e.message : e instanceof Error ? e.message : String(e));
    } finally {
      if (abort.current === controller) { abort.current = null; setBusy(false); }
    }
  };

  const citesOf = (c: DigClaim) => c.sources.flatMap((n) => (result?.sources[n - 1] ? [result.sources[n - 1]!] : []));
  const keep = (id: string, kind: NoteKind, claim: DigClaim | string) => {
    const text = typeof claim === 'string' ? claim : claim.text;
    setNotes((n) => addNote(n, node.key, { text, kind, origin: 'copilot', citations: typeof claim === 'string' ? [] : citesOf(claim) }, now()));
    setKept((s) => new Set([...s, id]));
    setStatus(t('why.dig.kept'));
  };
  const toLadder = (id: string, claim: DigClaim) => {
    if (!anchor) return;
    setChains((c) => addWhy(c, anchor, claim.text, now(), citesOf(claim)));
    setKept((s) => new Set([...s, id]));
    setStatus(t('why.dig.addedWhy'));
  };
  const copy = async () => {
    if (!result) return;
    const text = draftText(result.draft, result.sources, { facts: t('why.dig.facts'), whys: t('why.dig.whys'), unknowns: t('why.dig.unknowns'), sources: t('why.dig.sources') });
    try {
      await navigator.clipboard.writeText(text);
      setStatus(t('why.dig.copied'));
    } catch {
      setStatus(t('why.dig.copyFailed'));
    }
  };

  const ladderFull = ladder.length >= WHY_MAX_DEPTH;
  const claimRefs = (c: DigClaim) => c.sources.map((n) => result?.sources[n - 1] && <CitationLink key={n} citation={result.sources[n - 1]!} n={n} inline />);
  const empty = result && !result.draft.summary && !result.draft.facts.length && !result.draft.whys.length && !result.draft.unknowns.length;

  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => { if (!d.open) onClose(); }}>
      <DialogSurface className="why-dig" data-testid="why-dig">
        <DialogBody>
          <DialogTitle>{t('why.dig.title', { name: node.name })}</DialogTitle>
          <DialogContent className="why-dig-body">
            <p className="why-note"><PlainText text={t('why.dig.intro')} /></p>

            <section className="why-dig-sec" aria-labelledby="why-dig-memo-h">
              <h3 id="why-dig-memo-h">{t('why.dig.memoTitle')}</h3>
              <Textarea value={memo} onChange={(_, d) => setMemo(d.value)} resize="vertical" placeholder={t('why.dig.memoPlaceholder')} aria-label={t('why.dig.memoTitle')} data-testid="why-dig-memo" />
              <RadioGroup layout="horizontal" value={memoKind} onChange={(_, d) => setMemoKind(d.value as NoteKind)} aria-label={t('why.dig.kindLabel')}>
                {NOTE_KINDS.map((k) => <Radio key={k} value={k} label={t(`why.note.${k}`)} />)}
              </RadioGroup>
              <p className="why-dig-hint"><PlainText text={t(`why.note.${memoKind}Hint`)} /></p>
              <Button appearance="secondary" icon={<Note16Regular />} disabled={!memo.trim()} onClick={saveMemo} data-testid="why-dig-memo-save">{t('why.dig.memoSave')}</Button>
              {mine.length > 0 && (
                <ul className="why-notes" data-testid="why-dig-notes">
                  {mine.map((n) => (
                    <li key={n.id} className={`why-note-item is-${n.kind}`} data-kind={n.kind}>
                      <span className={`why-note-kind is-${n.kind}`}>{t(`why.note.${n.kind}`)}</span>
                      {n.origin === 'copilot' && <span className="why-note-origin">{t('why.note.byCopilot')}</span>}
                      <span className="why-note-text">{n.text}</span>
                      {n.citations.map((c, i) => <CitationLink key={c.url} citation={c} n={i + 1} inline />)}
                      <Button size="small" appearance="subtle" icon={<Delete16Regular />} aria-label={t('why.dig.remove')} onClick={() => setNotes((all) => removeNote(all, node.key, n.id))} />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="why-dig-sec" aria-labelledby="why-dig-ask-h">
              <h3 id="why-dig-ask-h">{t('why.dig.askTitle')}</h3>
              <Textarea value={question} onChange={(_, d) => setQuestion(d.value)} resize="vertical" aria-label={t('why.dig.question')} data-testid="why-dig-question" />
              {!wiq && !live && (
                <MessageBar intent="warning" data-testid="why-dig-setup">
                  <MessageBarBody><PlainText text={t('why.dig.notReady')} /> <a href={hrefFor('/settings')}>{t('why.dig.settings')}</a></MessageBarBody>
                </MessageBar>
              )}
              {!wiq && live && <p className="why-dig-hint"><PlainText text={t('why.dig.dataOnly')} /></p>}
              {wiq && !live && <p className="why-dig-hint"><PlainText text={t('why.dig.searchOnly')} /></p>}
              <div className="why-dig-actions">
                <Button appearance="primary" icon={<Sparkle16Regular />} disabled={busy || !question.trim() || (!wiq && !live)} onClick={() => void research()} data-testid="why-dig-run">
                  {t('why.dig.run')}
                </Button>
                {busy && <Button onClick={() => { abort.current?.abort(); abort.current = null; setBusy(false); setStatus(''); }}>{t('why.dig.cancel')}</Button>}
              </div>
              {error && <MessageBar intent="error" data-testid="why-dig-error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
            </section>

            {result && (
              <section className="why-dig-sec why-dig-result" aria-labelledby="why-dig-result-h" data-testid="why-dig-result">
                <h3 id="why-dig-result-h">{t('why.dig.resultTitle')}</h3>
                <p className="why-dig-hint">{t(`why.dig.mode.${result.mode}`)}</p>
                {result.warnings.map((w, i) => <p key={i} className="why-dig-warn" role="note">{w}</p>)}
                {empty && <p>{t('why.dig.empty')}</p>}
                {result.draft.summary && <p className="why-dig-summary"><PlainText text={result.draft.summary} /></p>}
                {result.draft.facts.length > 0 && (
                  <>
                    <h4>{t('why.dig.facts')}</h4>
                    <ul className="why-claims" data-testid="why-dig-facts">
                      {result.draft.facts.map((f, i) => (
                        <li key={i}>
                          <span><PlainText text={f.text} /></span>{claimRefs(f)}
                          <Button size="small" appearance="subtle" icon={<Note16Regular />} disabled={kept.has(`f${i}`)} onClick={() => keep(`f${i}`, 'fact', f)}>{t(kept.has(`f${i}`) ? 'why.dig.keptShort' : 'why.dig.keep')}</Button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {result.draft.whys.length > 0 && (
                  <>
                    <h4>{t('why.dig.whys')}</h4>
                    <p className="why-dig-hint"><PlainText text={t('why.dig.whysNote')} /></p>
                    <ul className="why-claims" data-testid="why-dig-whys">
                      {result.draft.whys.map((w, i) => (
                        <li key={i}>
                          <span className="why-note-kind is-idea">{t('why.status.hypothesis')}</span>
                          <span><PlainText text={w.text} /></span>{claimRefs(w)}
                          {anchor && !ladderFull && (
                            <Button size="small" appearance="secondary" icon={<Add16Regular />} disabled={kept.has(`w${i}`)} onClick={() => toLadder(`w${i}`, w)} data-testid="why-dig-add-why">
                              {t(kept.has(`w${i}`) ? 'why.dig.keptShort' : 'why.dig.addWhy')}
                            </Button>
                          )}
                          {!anchor && (
                            <Button size="small" appearance="subtle" icon={<Note16Regular />} disabled={kept.has(`w${i}`)} onClick={() => keep(`w${i}`, 'idea', w)}>{t(kept.has(`w${i}`) ? 'why.dig.keptShort' : 'why.dig.keep')}</Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {result.draft.unknowns.length > 0 && (
                  <>
                    <h4>{t('why.dig.unknowns')}</h4>
                    <ul className="why-claims" data-testid="why-dig-unknowns">
                      {result.draft.unknowns.map((u, i) => (
                        <li key={i}>
                          <span><PlainText text={u} /></span>
                          <Button size="small" appearance="subtle" icon={<Note16Regular />} disabled={kept.has(`u${i}`)} onClick={() => keep(`u${i}`, 'open', u)}>{t(kept.has(`u${i}`) ? 'why.dig.keptShort' : 'why.dig.keep')}</Button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {result.sources.length > 0 && (
                  <>
                    <h4>{t('why.dig.sources')}</h4>
                    <p className="why-dig-hint">{t('why.dig.sourcesNote')}</p>
                    <CitationLinks citations={result.sources} testId="why-dig-sources" />
                  </>
                )}
                <Button appearance="subtle" icon={<Copy16Regular />} onClick={() => void copy()} data-testid="why-dig-copy">{t('why.dig.copy')}</Button>
              </section>
            )}

            <NextActions actions={nextActions(g, node, notes, 'internal')} testId="why-dig-next" />

            <details className="why-learn" data-testid="why-learn">
              <summary>{t('why.learn.title')}</summary>
              <dl>
                {(['what', 'why', 'how', 'check'] as const).map((k) => (
                  <div key={k}>
                    <dt>{t(`why.learn.${k}`)}</dt>
                    <dd><PlainText text={t(`why.learn.${k}Text`)} /></dd>
                  </div>
                ))}
              </dl>
            </details>
            <p className="visually-hidden" role="status" aria-live="polite" data-testid="why-dig-status">{status}</p>
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={onClose} data-testid="why-dig-close">{t('why.dig.close')}</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
