import { useState } from 'react';
import { Badge, Button, Field, Input, Select, Textarea } from '@fluentui/react-components';
import { Alert20Regular, Bot20Regular, Person20Regular, Send20Regular } from '@fluentui/react-icons';
import { useI18n } from '../../i18n/index.ts';
import type { UiBlock, UiDataset, UiMockScreen, UiMockSpec } from './uiMock.ts';

type Say = (text: string) => void;
type Go = (id: string) => void;
type ChatMessage = Extract<UiBlock, { type: 'chat' }>['messages'][number];

const STATUS_COLOR = { ok: 'success', warning: 'warning', alert: 'danger', info: 'informative' } as const;

type SampleData = { id: string; rows: string[][] }[];
type Selection = { dataset: string; index: number } | null;

function RecordTable({ dataset, rows, edit }: { dataset: UiDataset; rows: string[][]; edit: (index: number | null) => void }) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const filtered = rows.map((row, index) => ({ row, index })).filter(({ row }) =>
    row.some((value) => value.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
  return (
    <div className="uc-ui-records">
      <div className="toolbar">
        <Field label={t('uc.ui.searchRecords', { name: dataset.label })}>
          <Input value={query} onChange={(_, d) => setQuery(d.value)} />
        </Field>
        <Button onClick={() => edit(null)}>{t('uc.ui.addRecord')}</Button>
      </div>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={dataset.label}>
        <table className="data-table compact">
          <caption className="visually-hidden">{dataset.label}</caption>
          <thead><tr>{dataset.fields.map((field) => <th key={field.id} scope="col">{field.label}</th>)}<th scope="col">{t('uc.ui.recordActions')}</th></tr></thead>
          <tbody>{filtered.map(({ row, index }) => (
            <tr key={index}>
              {row.map((value, i) => <td key={dataset.fields[i]!.id}>{value}</td>)}
              <td><Button size="small" onClick={() => edit(index)} aria-label={t('uc.ui.editRecordNamed', { name: row[0] || String(index + 1) })}>{t('uc.ui.editRecord')}</Button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {filtered.length === 0 && <p className="muted">{t('uc.ui.noRecords')}</p>}
    </div>
  );
}

function RecordForm({ dataset, row, save }: { dataset: UiDataset; row?: string[]; save: (values: string[]) => void }) {
  const { t } = useI18n();
  const [values, setValues] = useState(() => dataset.fields.map((_, i) => row?.[i] ?? ''));
  const [error, setError] = useState(false);
  const change = (index: number, value: string) => setValues((current) => current.map((v, i) => i === index ? value : v));
  return (
    <form className="uc-ui-form" onSubmit={(e) => {
      e.preventDefault();
      const trimmed = values.map((v) => v.trim());
      if (dataset.fields.some((field, i) => field.required && !trimmed[i])) { setError(true); return; }
      setError(false);
      save(trimmed);
      setValues(dataset.fields.map(() => ''));
    }}>
      <h4 className="uc-ui-heading">{t(row ? 'uc.ui.editRecord' : 'uc.ui.addRecord')}</h4>
      {dataset.fields.map((field, i) => (
        <Field key={field.id} label={field.label} required={field.required}>
          {field.input === 'select'
            ? <Select required={field.required} value={values[i]} onChange={(_, d) => change(i, d.value)}>
              <option value="">{t('uc.ui.chooseOption')}</option>
              {field.options?.map((option) => <option key={option} value={option}>{option}</option>)}
            </Select>
            : <Input type={field.input} step={field.input === 'number' ? 'any' : undefined} required={field.required} maxLength={160} value={values[i]} onChange={(_, d) => change(i, d.value)} />}
        </Field>
      ))}
      {error && <p role="alert">{t('uc.ui.requiredSample')}</p>}
      <div className="toolbar"><Button type="submit" appearance="primary">{t('uc.ui.saveSample')}</Button></div>
    </form>
  );
}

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

function Block({ block, caption, say, go, spec, data, selection, select, save }: {
  block: UiBlock; caption: string; say: Say; go: Go; spec: UiMockSpec; data: SampleData;
  selection: Selection; select: (value: Selection) => void; save: (dataset: string, values: string[]) => void;
}) {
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
    case 'recordTable':
    case 'recordForm':
    case 'recordCount': {
      const dataset = spec.datasets?.find((d) => d.id === block.dataset);
      const rows = data.find((d) => d.id === block.dataset)?.rows;
      if (!dataset || !rows) return <p role="alert">{t('uc.ui.invalidSample')}</p>;
      if (block.type === 'recordCount') return <div className="uc-ui-kpi"><span>{block.label}</span><strong>{rows.length}</strong></div>;
      if (block.type === 'recordTable') return <RecordTable dataset={dataset} rows={rows} edit={(index) => {
        select(index === null ? null : { dataset: dataset.id, index });
        go(block.editScreen);
      }} />;
      const index = selection?.dataset === dataset.id ? selection.index : undefined;
      return <RecordForm key={`${dataset.id}-${index ?? 'new'}`} dataset={dataset} row={index === undefined ? undefined : rows[index]} save={(values) => save(dataset.id, values)} />;
    }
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

/** FR-393: renders a Copilot mock with the app's own components; the spec holds data, never executable code. */
export function UiMockView({ spec }: { spec: UiMockSpec }) {
  const { t } = useI18n();
  const [current, setCurrent] = useState(spec.screens[0]?.id ?? '');
  const [message, setMessage] = useState('');
  const [data, setData] = useState<SampleData>(() => (spec.datasets ?? []).map((d) => ({ id: d.id, rows: d.rows.map((row) => [...row]) })));
  const [selection, setSelection] = useState<Selection>(null);
  const screen = spec.screens.find((s) => s.id === current) ?? spec.screens[0];
  if (!screen) return null;
  const go: Go = (id) => { setCurrent(id); setMessage(''); };
  const say: Say = (text) => setMessage(t('uc.ui.done', { label: text }));
  const save = (dataset: string, values: string[]) => {
    setData((currentData) => currentData.map((item) => {
      if (item.id !== dataset) return item;
      const index = selection?.dataset === dataset ? selection.index : undefined;
      return { ...item, rows: index === undefined ? [...item.rows, values] : item.rows.map((row, i) => i === index ? values : row) };
    }));
    setSelection(null);
    setMessage(t('uc.ui.sampleSaved'));
  };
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
            {screen.blocks.map((b, i) => <Block key={`${screen.id}-${i}`} block={b} caption={`${screen.title} ${i + 1}`} say={say} go={go}
              spec={spec} data={data} selection={selection} select={setSelection} save={save} />)}
          </section>
        </div>
        {placement === 'bottom' && nav}
      </div>
      <p role="status" className="muted" data-testid="uc-ui-status">{message}</p>
    </div>
  );
}
