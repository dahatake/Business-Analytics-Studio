import { useMemo, useState } from 'react';
import { Badge, Button, Field, Input, Tab, TabList, Textarea } from '@fluentui/react-components';
import { Add16Regular, Delete16Regular, Lightbulb20Regular, Open16Regular } from '@fluentui/react-icons';
import { useI18n } from '../../i18n/index.ts';
import type { AnalysisResult } from './analysis.ts';
import { REFLECTION_AUDIENCES, newId, type Analysis, type Reflection, type ReflectionAudience } from './model.ts';
import { answerOf, blogSource, emptyReflection, questionText, reflectionCounts, reflectionQuestions, withAnswer } from './reflection.ts';
import { useAnalyses } from './stores.ts';

/** FR-405: the questions under a result, per audience, with hand-typed answers. The result prompts thought; it never decides. */
export function ReflectionPanel({ analysis, result }: { analysis: Analysis; result: AnalysisResult }) {
  const { t } = useI18n();
  const set = useAnalyses((s) => s.set);
  const [audience, setAudience] = useState<ReflectionAudience>('exec');
  const questions = useMemo(() => reflectionQuestions(result), [result]);
  const counts = reflectionCounts(analysis, questions);
  const custom = analysis.reflection?.custom ?? [];
  const update = (fn: (r: Reflection) => Reflection) => set((v) => ({
    ...v,
    analyses: v.analyses.map((a) => (a.id === analysis.id ? { ...a, reflection: fn(a.reflection ?? emptyReflection()) } : a)),
  }));
  const now = () => new Date().toISOString();
  const shown = questions.filter((x) => x.audience === audience);
  const shownCustom = custom.filter((c) => c.audience === audience);
  const openOf = (aud: ReflectionAudience) => questions.filter((x) => x.audience === aud && !answerOf(analysis, x.id)).length
    + custom.filter((c) => c.audience === aud && !c.answer.trim()).length;

  return (
    <details className="proj-refl" data-keep-params data-testid="proj-refl">
      <summary className="proj-refl-summary">
        <Lightbulb20Regular aria-hidden />
        <span className="proj-refl-title">{t('proj.refl.title')}</span>
        <Badge appearance="tint" color={counts.open ? 'warning' : 'success'} size="small" data-testid="proj-refl-count">{t('proj.refl.count', { total: counts.total, open: counts.open })}</Badge>
      </summary>
      <p className="muted proj-refl-lead">{t('proj.refl.lead')}</p>
      <TabList size="small" selectedValue={audience} onTabSelect={(_, d) => setAudience(d.value as ReflectionAudience)} aria-label={t('proj.refl.audLabel')}>
        {REFLECTION_AUDIENCES.map((a) => (
          <Tab key={a} value={a} data-testid={`proj-refl-tab-${a}`}>{`${t(`proj.refl.aud.${a}`)} (${openOf(a)})`}</Tab>
        ))}
      </TabList>
      <ol className="proj-refl-list">
        {shown.map((x) => {
          const text = questionText(x, t);
          const answer = analysis.reflection?.answers[x.id]?.text ?? '';
          return (
            <li key={x.id} className="proj-refl-item" data-testid={`proj-refl-q-${x.id}`}>
              <p className="proj-refl-q">{text.question}</p>
              <dl className="proj-refl-meta">
                <dt>{t('proj.refl.why')}</dt><dd>{text.why}</dd>
                <dt>{t('proj.refl.look')}</dt><dd>{text.look}</dd>
                {x.sources.length > 0 && (
                  <>
                    <dt>{t('proj.refl.sources')}</dt>
                    <dd className="proj-refl-sources">
                      {x.sources.map((s) => {
                        const b = blogSource(s);
                        return <a key={s} href={b.url} target="_blank" rel="noopener noreferrer" lang="ja">{b.title} <Open16Regular aria-hidden /></a>;
                      })}
                    </dd>
                  </>
                )}
              </dl>
              <Field label={t('proj.refl.answer')} hint={t('proj.refl.answerHint')}>
                <Textarea
                  resize="vertical"
                  value={answer}
                  placeholder={t('proj.refl.unanswered')}
                  onChange={(_, d) => update((r) => withAnswer(r, x.id, d.value, now()))}
                  data-testid={`proj-refl-answer-${x.id}`}
                />
              </Field>
            </li>
          );
        })}
        {shownCustom.map((c) => (
          <li key={c.id} className="proj-refl-item custom" data-testid="proj-refl-custom">
            <div className="proj-refl-custom-head">
              <Badge appearance="outline" size="small">{t('proj.refl.custom')}</Badge>
              <Button size="small" appearance="subtle" icon={<Delete16Regular />} aria-label={t('proj.refl.remove')} title={t('proj.refl.remove')}
                onClick={() => update((r) => ({ ...r, custom: r.custom.filter((y) => y.id !== c.id) }))} />
            </div>
            <Field label={t('proj.refl.customQuestion')}>
              <Input value={c.question} onChange={(_, d) => update((r) => ({ ...r, custom: r.custom.map((y) => (y.id === c.id ? { ...y, question: d.value, at: now() } : y)) }))} data-testid="proj-refl-custom-question" />
            </Field>
            <Field label={t('proj.refl.answer')}>
              <Textarea resize="vertical" value={c.answer} placeholder={t('proj.refl.unanswered')}
                onChange={(_, d) => update((r) => ({ ...r, custom: r.custom.map((y) => (y.id === c.id ? { ...y, answer: d.value, at: now() } : y)) }))} data-testid="proj-refl-custom-answer" />
            </Field>
          </li>
        ))}
      </ol>
      <div className="proj-refl-actions">
        <Button size="small" icon={<Add16Regular />} data-testid="proj-refl-add"
          onClick={() => update((r) => ({ ...r, custom: [...r.custom, { id: newId('rq'), audience, question: '', answer: '', at: now() }] }))}>
          {t('proj.refl.add')}
        </Button>
      </div>
      <p className="muted proj-refl-note">{t('proj.refl.sourceNote')}</p>
    </details>
  );
}
