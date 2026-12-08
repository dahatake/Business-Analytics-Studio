import { useState } from 'react';
import {
  Button, Checkbox, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, Input, Select, Textarea,
} from '@fluentui/react-components';
import { useI18n, type MessageKey } from '../../i18n/index.ts';
import { FIELDS, fromForm, toForm, type ChoiceSource, type EditKind, type FieldSpec, type FormProblem, type FormState } from './fields.ts';

export type Choices = Record<ChoiceSource, { id: string; label: string }[]>;

const fieldKey = (k: string) => `ba.f.${k}` as MessageKey;
const optionKey = (group: string, v: string | number) => `ba.o.${group}.${v}` as MessageKey;

/** FR-402: one dialog for every kind of business analysis item, driven by the field list of the kind. */
export function ItemDialog({ kind, item, base, choices, title, onSave, onClose }: {
  kind: EditKind;
  item: Record<string, unknown> | null;
  base: Record<string, unknown>;
  choices: Choices;
  title: string;
  onSave: (item: Record<string, unknown>) => void;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const [form, setForm] = useState<FormState>(() => toForm(kind, item, lang));
  const [problems, setProblems] = useState<FormProblem[]>([]);
  const set = (key: string, v: FormState[string]) => setForm((f) => ({ ...f, [key]: v }));
  const save = () => {
    const r = fromForm(kind, form, item ?? base);
    setProblems(r.problems);
    if (!r.problems.length) onSave(r.item);
  };
  const problem = (f: FieldSpec) => problems.find((p) => p.key === f.key);
  const options = (f: FieldSpec) => f.source
    ? choices[f.source].filter((c) => !(f.source === 'capabilities' && c.id === item?.id))
    : (f.options ?? []).map((v) => ({ id: String(v), label: t(optionKey(f.optionGroup ?? f.key, v)) }));
  return (
    <Dialog open onOpenChange={(_, d) => { if (!d.open) onClose(); }}>
      <DialogSurface className="ba-dialog" data-testid={`ba-dialog-${kind}`}>
        <DialogBody>
          <DialogTitle>{title}</DialogTitle>
          <DialogContent className="ba-form">
            {FIELDS[kind].map((f) => {
              const p = problem(f);
              const label = t(fieldKey(f.key));
              const message = p ? t(p.code === 'required' ? 'ba.form.required' : 'ba.form.range', { min: f.min ?? '', max: f.max ?? '' }) : undefined;
              const common = { label, required: !!f.required, ...(message ? { validationMessage: message } : {}) };
              const v = form[f.key];
              if (f.kind === 'bool') return <Checkbox key={f.key} label={label} checked={v === true} onChange={(_, d) => set(f.key, !!d.checked)} data-testid={`ba-field-${f.key}`} />;
              if (f.kind === 'multi') {
                const selected = Array.isArray(v) ? v : [];
                const list = options(f);
                return (
                  <Field key={f.key} {...common}>
                    <div className="ba-multi" role="group" aria-label={label} data-testid={`ba-field-${f.key}`}>
                      {list.length === 0 && <span className="muted">{t('ba.form.noChoices')}</span>}
                      {list.map((o) => (
                        <Checkbox key={o.id} label={o.label} checked={selected.includes(o.id)} onChange={(_, d) => set(f.key, d.checked ? [...selected, o.id] : selected.filter((x) => x !== o.id))} />
                      ))}
                    </div>
                  </Field>
                );
              }
              if (f.kind === 'select') {
                return (
                  <Field key={f.key} {...common}>
                    <Select value={typeof v === 'string' ? v : ''} onChange={(_, d) => set(f.key, d.value)} data-testid={`ba-field-${f.key}`}>
                      <option value="">{t('ba.form.none')}</option>
                      {options(f).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </Select>
                  </Field>
                );
              }
              if (f.kind === 'textarea' || f.kind === 'lines' || f.kind === 'controls') {
                return (
                  <Field key={f.key} {...common} hint={f.kind === 'lines' ? t('ba.form.lines') : f.kind === 'controls' ? t('ba.form.controls') : undefined}>
                    <Textarea value={typeof v === 'string' ? v : ''} resize="vertical" rows={f.kind === 'textarea' ? 3 : 4} onChange={(_, d) => set(f.key, d.value)} data-testid={`ba-field-${f.key}`} />
                  </Field>
                );
              }
              return (
                <Field key={f.key} {...common} hint={f.kind === 'number' && f.min !== undefined ? t('ba.form.rangeHint', { min: f.min, max: f.max ?? '' }) : undefined}>
                  <Input
                    type={f.kind === 'number' ? 'number' : f.kind === 'date' ? 'date' : 'text'}
                    value={typeof v === 'string' ? v : ''}
                    {...(f.kind === 'number' ? { min: f.min, max: f.max, step: f.step } : {})}
                    onChange={(_, d) => set(f.key, d.value)}
                    data-testid={`ba-field-${f.key}`}
                  />
                </Field>
              );
            })}
          </DialogContent>
          <DialogActions>
            <Button appearance="primary" onClick={save} data-testid="ba-dialog-save">{t('ba.form.save')}</Button>
            <Button appearance="secondary" onClick={onClose}>{t('ba.form.cancel')}</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
