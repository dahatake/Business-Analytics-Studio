import { useMemo, useRef, useState } from 'react';
import { Button, Field, MessageBar, MessageBarBody, Select } from '@fluentui/react-components';
import { ArrowUpload16Regular, Delete16Regular } from '@fluentui/react-icons';
import type { ProcessMining } from '../../data/extensionSchemas.ts';
import { loaded } from '../../data/pack.ts';
import { useI18n } from '../../i18n/index.ts';
import type { ProcessView } from '../process/model.ts';
import { ScrollRegion } from '../project/common.tsx';
import { demoEventLog } from './demo.ts';
import { activitiesOf, autoMapping, guessColumns, mineEventLog, parseCsv, sha256, stageNamesOf, type LogColumns } from './mining.ts';

const MAX_MAPPED = 60;

type Columns = Partial<LogColumns>;
type Mapping = Record<string, string>;
interface Loaded { fileName: string; text: string; header: string[]; rows: string[][]; columns: Columns; mapping: Mapping }

/**
 * FR-402: import an event log (CSV export of ERP, CRM, workflow or ticketing), check its columns, map its activities to
 * the process steps and mine it. Everything runs in the browser; only the aggregate is saved (no case ids, no names).
 */
export function MiningImport({ model, onMined, onRemove, hasResult }: { model: ProcessView | null; onMined: (m: ProcessMining) => void; onRemove: () => void; hasResult: boolean }) {
  const { t, lang } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [log, setLog] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const stages = useMemo(() => (model ? stageNamesOf(model) : []), [model]);
  const read = (fileName: string, text: string) => {
    const [header, ...rows] = parseCsv(text);
    if (!header || !rows.length) { setError(t('ba.min.empty')); setLog(null); return; }
    const columns = guessColumns(header);
    const mapping = columns.activity === undefined ? {} : autoMapping(activitiesOf(rows, columns.activity), stages);
    setError('');
    setLog({ fileName, text, header, rows, columns, mapping });
  };
  const pick = async (files: FileList | null) => {
    const f = files?.[0];
    if (f) read(f.name, await f.text());
  };
  const setColumn = (k: keyof LogColumns, v: string) => setLog((l) => {
    if (!l) return l;
    const columns = { ...l.columns, [k]: v === '' ? undefined : Number(v) };
    const mapping = k === 'activity' && columns.activity !== undefined ? autoMapping(activitiesOf(l.rows, columns.activity), stages) : l.mapping;
    return { ...l, columns, mapping };
  });
  const ready = log && log.columns.caseId !== undefined && log.columns.activity !== undefined && log.columns.timestamp !== undefined;
  const run = async () => {
    if (!log || !ready) return;
    const c = log.columns as LogColumns;
    onMined(mineEventLog({ rows: log.rows, columns: c, mapping: log.mapping, model, fileName: log.fileName, fileHash: await sha256(log.text) }));
    setLog(null);
  };
  const activities = log && log.columns.activity !== undefined ? activitiesOf(log.rows, log.columns.activity).slice(0, MAX_MAPPED) : [];
  return (
    <div className="ba-import" data-testid="ba-mining-import">
      <p className="muted">{t('ba.min.intro')}</p>
      <div className="proj-row">
        <input ref={input} type="file" accept=".csv,text/csv,.tsv,.txt" hidden onChange={(e) => { void pick(e.target.files); e.target.value = ''; }} data-testid="ba-mining-file" />
        <Button icon={<ArrowUpload16Regular />} onClick={() => input.current?.click()} data-testid="ba-mining-pick">{t('ba.min.pick')}</Button>
        {loaded.pack.isSample && <Button onClick={() => read('demo-event-log.csv', demoEventLog())} data-testid="ba-mining-demo">{t('ba.min.demo')}</Button>}
        {hasResult && <Button icon={<Delete16Regular />} onClick={onRemove} data-testid="ba-mining-remove">{t('ba.min.remove')}</Button>}
      </div>
      {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
      {log && (
        <section aria-label={t('ba.min.mapping')} data-testid="ba-mining-mapping">
          <h4>{t('ba.min.columns', { file: log.fileName, rows: log.rows.length })}</h4>
          <div className="proj-form-row">
            {(['caseId', 'activity', 'timestamp', 'resource'] as const).map((k) => (
              <Field key={k} className="grow" label={t(`ba.min.col.${k}`)} required={k !== 'resource'}>
                <Select value={log.columns[k] === undefined ? '' : String(log.columns[k])} onChange={(_, d) => setColumn(k, d.value)} data-testid={`ba-mining-col-${k}`}>
                  <option value="">{t('ba.form.none')}</option>
                  {log.header.map((h, i) => <option key={i} value={String(i)}>{h}</option>)}
                </Select>
              </Field>
            ))}
          </div>
          <p className="muted">{t('ba.min.privacy')}</p>
          {activities.length > 0 && (
            <>
              <h4>{t('ba.min.mapping')}</h4>
              <ScrollRegion label={t('ba.min.mapping')}>
                <table className="proj-table">
                  <thead><tr><th scope="col">{t('ba.min.activity')}</th><th scope="col">{t('ba.min.step')}</th></tr></thead>
                  <tbody>{activities.map((a) => (
                    <tr key={a}>
                      <td>{a}</td>
                      <td>
                        <Select aria-label={t('ba.min.mapTo', { activity: a })} value={log.mapping[a] ?? ''} onChange={(_, d) => setLog((l) => (l ? { ...l, mapping: { ...l.mapping, [a]: d.value } } : l))}>
                          <option value="">{t('ba.min.unmapped')}</option>
                          {stages.map((s) => <option key={s.id} value={s.id}>{s.names[lang === 'ja' ? 0 : 1] ?? s.names[0]}</option>)}
                        </Select>
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              </ScrollRegion>
            </>
          )}
          <div className="proj-row">
            <Button appearance="primary" disabled={!ready} onClick={() => void run()} data-testid="ba-mining-run">{t('ba.min.run')}</Button>
            <Button onClick={() => setLog(null)}>{t('ba.form.cancel')}</Button>
          </div>
        </section>
      )}
    </div>
  );
}
