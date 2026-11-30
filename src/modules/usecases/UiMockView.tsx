import { useState } from 'react';
import { Badge, Button, Field, Input, Select, Textarea } from '@fluentui/react-components';
import { Alert20Regular, Bot20Regular, Person20Regular, Send20Regular } from '@fluentui/react-icons';
import { useI18n } from '../../i18n/index.ts';
import type { UiBlock, UiMockScreen, UiMockSpec } from './uiMock.ts';

type Say = (text: string) => void;
type Go = (id: string) => void;
type ChatMessage = Extract<UiBlock, { type: 'chat' }>['messages'][number];

const STATUS_COLOR = { ok: 'success', warning: 'warning', alert: 'danger', info: 'informative' } as const;

function StatusBadge({ status }: { status?: keyof typeof STATUS_COLOR }) {
  const { t } = useI18n();
  if (!status) return null;
  return <Badge appearance="tint" color={STATUS_COLOR[status]}>{t(`uc.ui.status.${status}`)}</Badge>;
}

function ChatBlock({ block, say }: { block: Extract<UiBlock, { type: 'chat' }>; say: Say }) {
  const { t } = useI18n();
  const [extra, setExtra] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const send = (text: string) => {
    const value = text.trim();
    if (!value) return;
    setExtra((m) => [...m, { from: 'user', text: value }, { from: 'assistant', text: t('uc.ui.chatReply') }]);
    setDraft('');
  };
  const messages: ChatMessage[] = [...block.messages, ...extra];
  return (
    <div className="uc-ui-chat">
      <ol className="uc-ui-messages" aria-label={t('uc.ui.conversation')}>
        {messages.map((m, i) => (
          <li key={i} className={`uc-ui-msg uc-ui-msg-${m.from}`}>
            <span className="uc-ui-avatar" aria-hidden="true">{m.from === 'user' ? <Person20Regular /> : <Bot20Regular />}</span>
            <div className="uc-ui-bubble">
              <span className="visually-hidden">{t(m.from === 'user' ? 'uc.ui.you' : 'uc.ui.assistant')}: </span>
              <p>{m.text}</p>
              {m.card && (
                <div className="uc-ui-card">
                  <strong>{m.card.title}</strong>
                  {m.card.facts.length > 0 && (
                    <dl>{m.card.facts.map((f, j) => <div key={j}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
                  )}
                  {m.card.actions.length > 0 && (
                    <div className="toolbar">{m.card.actions.map((a, j) => <Button key={j} size="small" appearance={j === 0 ? 'primary' : 'secondary'} onClick={() => say(a)}>{a}</Button>)}</div>
                  )}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      {block.suggestions && block.suggestions.length > 0 && (
        <div className="uc-ui-suggestions" role="group" aria-label={t('uc.ui.suggestions')}>
          {block.suggestions.map((s, i) => <Button key={i} size="small" shape="circular" onClick={() => send(s)}>{s}</Button>)}
        </div>
      )}
      <form className="uc-ui-composer" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
        <Input aria-label={t('uc.ui.chatInput')} placeholder={t('uc.ui.chatInput')} value={draft} onChange={(_, d) => setDraft(d.value)} />
        <Button type="submit" appearance="primary" icon={<Send20Regular />} aria-label={t('uc.ui.send')} />
      </form>
    </div>
  );
}

function Block({ block, caption, say, go }: { block: UiBlock; caption: string; say: Say; go: Go }) {
  const { t } = useI18n();
  switch (block.type) {
    case 'heading':
      return <h4 className="uc-ui-heading">{block.text}</h4>;
    case 'text':
      return <p>{block.text}</p>;
    case 'kpis':
      return (
        <ul className="uc-ui-kpis">
          {block.items.map((k, i) => (
            <li key={i} className="uc-ui-kpi">
              <span className="muted">{k.label}</span>
              <strong>{k.value}</strong>
              {k.note && <span className="muted">{k.note}</span>}
              <StatusBadge status={k.status} />
            </li>
          ))}
        </ul>
      );
    case 'table':
      return (
        <div className="table-scroll" tabIndex={0} role="region" aria-label={caption}>
          <table className="data-table compact">
            <caption className="visually-hidden">{caption}</caption>
            <thead><tr>{block.columns.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr></thead>
            <tbody>{block.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    case 'list':
      return (
        <ul className="uc-ui-list">
          {block.items.map((item, i) => (
            <li key={i}>
              <span className="uc-ui-list-main"><strong>{item.title}</strong>{item.meta && <span className="muted">{item.meta}</span>}</span>
              <StatusBadge status={item.status} />
            </li>
          ))}
        </ul>
      );
    case 'form':
      return (
        <form className="uc-ui-form" onSubmit={(e) => { e.preventDefault(); say(t('uc.ui.submitted')); }}>
          {block.fields.map((f, i) => (
            <Field key={i} label={f.label}>
              {f.input === 'select' ? (
                <Select defaultValue={f.value}>{(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}</Select>
              ) : f.input === 'textarea' ? (
                <Textarea defaultValue={f.value} resize="vertical" />
              ) : (
                <Input type={f.input} defaultValue={f.value} />
              )}
            </Field>
          ))}
          <div className="toolbar"><Button type="submit" appearance="primary">{block.submit}</Button></div>
        </form>
      );
    case 'chart': {
      const max = Math.max(...block.items.map((i) => Math.abs(i.value)), 1);
      return (
        <figure className="uc-ui-chart">
          {block.title && <figcaption><strong>{block.title}</strong>{block.unit && <span className="muted"> ({block.unit})</span>}</figcaption>}
          <ul className="uc-mock-bars">
            {block.items.map((item, i) => (
              <li key={i}>
                <span>{item.label}</span>
                <span className="uc-mock-bar-track" aria-hidden="true"><span style={{ width: `${(Math.abs(item.value) / max) * 100}%` }} /></span>
                <span>{item.value}{block.unit ? ` ${block.unit}` : ''}</span>
              </li>
            ))}
          </ul>
        </figure>
      );
    }
    case 'chat':
      return <ChatBlock block={block} say={say} />;
    case 'notification':
      return (
        <div className="uc-ui-toast" role="group" aria-label={block.title}>
          <div className="uc-ui-toast-app"><Alert20Regular aria-hidden="true" /><span>{block.app}</span></div>
          <strong>{block.title}</strong>
          <p>{block.body}</p>
          {block.actions.length > 0 && (
            <div className="toolbar">{block.actions.map((a, i) => <Button key={i} size="small" appearance={i === 0 ? 'primary' : 'secondary'} onClick={() => say(a)}>{a}</Button>)}</div>
          )}
        </div>
      );
    case 'steps':
      return (
        <ol className="uc-ui-steps">
          {block.items.map((s, i) => (
            <li key={i} className={`uc-ui-step-${s.state}`} aria-current={s.state === 'current' ? 'step' : undefined}>
              <span>{s.label}</span><span className="muted">{t(`uc.ui.step.${s.state}`)}</span>
            </li>
          ))}
        </ol>
      );
    case 'actions':
      return (
        <div className="toolbar">
          {block.items.map((a, i) => (
            <Button key={i} appearance={a.primary ? 'primary' : 'secondary'} onClick={() => (a.goTo ? go(a.goTo) : say(a.label))}>{a.label}</Button>
          ))}
        </div>
      );
  }
}

function ScreenNav({ screens, current, go, placement }: { screens: UiMockScreen[]; current: string; go: Go; placement: 'side' | 'bottom' | 'top' }) {
  const { t } = useI18n();
  if (screens.length < 2) return null;
  return (
    <nav className={`uc-ui-nav uc-ui-nav-${placement}`} aria-label={t('uc.ui.nav')}>
      {screens.map((s, i) => (
        <Button key={s.id} size="small" appearance={s.id === current ? 'primary' : 'subtle'} aria-current={s.id === current ? 'page' : undefined} onClick={() => go(s.id)}>
          {t('uc.mock.screenN', { n: i + 1, name: s.title })}
        </Button>
      ))}
    </nav>
  );
}

/** FR-393: renders a Copilot UI mock with the app's own components; the spec holds only text, never markup. */
export function UiMockView({ spec }: { spec: UiMockSpec }) {
  const { t } = useI18n();
  const [current, setCurrent] = useState(spec.screens[0]?.id ?? '');
  const [message, setMessage] = useState('');
  const screen = spec.screens.find((s) => s.id === current) ?? spec.screens[0];
  if (!screen) return null;
  const go: Go = (id) => { setCurrent(id); setMessage(''); };
  const say: Say = (text) => setMessage(t('uc.ui.done', { label: text }));
  const placement = spec.pattern === 'app' ? 'side' : spec.pattern === 'mobile' ? 'bottom' : 'top';
  const nav = <ScreenNav screens={spec.screens} current={screen.id} go={go} placement={placement} />;
  return (
    <div className="uc-mock uc-ui" data-testid="uc-ui-mock" data-pattern={spec.pattern} data-screens={spec.screens.length}>
      <div className="uc-mock-bar">
        <Badge appearance="filled" color="warning">{t('uc.mock.badge')}</Badge>
        <Badge appearance="tint" data-testid="uc-ui-pattern">{t(`uc.ui.pattern.${spec.pattern}`)}</Badge>
        <span className="muted">{t('uc.ui.note')}</span>
      </div>
      <p className="uc-ui-why"><strong>{t('uc.ui.why')}</strong> {spec.rationale}</p>
      {placement === 'top' && nav}
      <div className={`uc-ui-frame uc-ui-frame-${spec.pattern}`}>
        <div className="uc-ui-titlebar">
          {spec.pattern === 'app' && <span className="uc-ui-dots" aria-hidden="true"><i /><i /><i /></span>}
          {spec.pattern === 'chat' && <Bot20Regular aria-hidden="true" />}
          <span>{spec.title}</span>
        </div>
        <div className="uc-ui-body">
          {placement === 'side' && nav}
          <section className="uc-ui-screen" aria-label={screen.title} data-screen={screen.id}>
            <h3 className="subhead">{screen.title}</h3>
            <p className="muted">{screen.purpose}</p>
            {screen.blocks.map((b, i) => <Block key={`${screen.id}-${i}`} block={b} caption={`${screen.title} ${i + 1}`} say={say} go={go} />)}
          </section>
        </div>
        {placement === 'bottom' && nav}
      </div>
      <p role="status" className="muted" data-testid="uc-ui-status">{message}</p>
    </div>
  );
}
