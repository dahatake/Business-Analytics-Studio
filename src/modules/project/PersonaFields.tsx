import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Field, Input, MessageBar, MessageBarBody, Radio, RadioGroup, Select, Spinner } from '@fluentui/react-components';
import { PersonInfo20Regular } from '@fluentui/react-icons';
import { useI18n } from '../../i18n/index.ts';
import type { MessageKey } from '../../i18n/core.ts';
import {
  DEFAULT_DECISION_MAKER, PERSONA_LEVELS, draftPersona, isPersonaLevel, isViewpoint, viewpointOf, type PersonaFields as Persona,
} from '../../state/persona.ts';
import { fetchRelayStatus, fetchWorkIqProfile, RelayError, type WorkIqProfileInfo } from '../ai/relayClient.ts';

/** Work IQ messages the relay can answer with that already have a plain explanation. */
const KNOWN_WORKIQ_CODES = new Set([
  'workiqEulaRequired', 'workiqCliMissing', 'notSignedIn', 'workiqForbidden', 'workiqBusy', 'workiqTimeout', 'workiqUnavailable', 'badWorkiqResponse', 'outboundNotAllowed', 'relayUnreachable',
]);

// One directory read per page load: the profile does not change while the app is open.
let cachedProfile: Promise<WorkIqProfileInfo | null> | null = null;
/** Reads the profile only when the Work IQ CLI route is set up and verified; null otherwise (never throws). */
function autoProfile(): Promise<WorkIqProfileInfo | null> {
  cachedProfile ??= (async () => {
    try {
      const status = await fetchRelayStatus();
      const w = status.workiq;
      if (!status.reachable || !w || w.method !== 'cli' || !w.verifiedAt || w.foundry?.verifiedAt) return null;
      return await fetchWorkIqProfile();
    } catch {
      return null;
    }
  })();
  return cachedProfile;
}

/** Test hook: forget the page-load profile. */
export function resetPersonaProfileCache() {
  cachedProfile = null;
}

/** Fills the empty persona fields from a draft; whatever the person already typed stays. */
export function applyDraft(value: Persona, profile: WorkIqProfileInfo, lang: 'ja' | 'en', overwrite: boolean): Persona {
  const d = draftPersona(profile, lang);
  const pick = <K extends keyof Persona>(k: K, v: Persona[K]) => (overwrite || !value[k] ? v : value[k]);
  return {
    ...value,
    personaRole: pick('personaRole', d.personaRole),
    personaGeneralRole: pick('personaGeneralRole', d.personaGeneralRole),
    personaLevel: pick('personaLevel', d.personaLevel),
    viewpoint: pick('viewpoint', d.viewpoint),
    personaEvidence: d.personaEvidence,
    personaSource: 'workiq',
  };
}

/** Starting values of a new project's persona: the business decision maker is always named. */
export const initialPersona = (lang: 'ja' | 'en'): Persona => ({ decisionMaker: DEFAULT_DECISION_MAKER[lang] });

/**
 * FR-415: who works on the project and who decides. With the Work IQ CLI connected, the form drafts the person's own
 * job (as the company names it, and the equivalent at a typical company) from the directory; the person confirms it.
 */
export function PersonaFieldsForm({ value, onChange, auto = false, testId = 'persona' }: {
  value: Persona;
  onChange: (next: Persona) => void;
  /** Draft at once when Work IQ is available (new projects); editing an existing project waits for the button. */
  auto?: boolean;
  testId?: string;
}) {
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ intent: 'success' | 'warning'; text: string } | null>(null);
  const latest = useRef(value);
  latest.current = value;
  const id = `${testId}-fields`;

  useEffect(() => {
    if (!auto) return;
    let alive = true;
    void autoProfile().then((profile) => {
      if (!alive || !profile) return;
      const cur = latest.current;
      if (cur.personaRole && cur.personaGeneralRole) return;
      onChange(applyDraft(cur, profile, lang, false));
      setNote({ intent: 'success', text: t('proj.persona.workiqAuto') });
    });
    return () => { alive = false; };
    // Once per mounted form; the language at that moment shapes the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  const draft = async () => {
    setBusy(true);
    setNote(null);
    try {
      const profile = await fetchWorkIqProfile();
      cachedProfile = Promise.resolve(profile);
      onChange(applyDraft(latest.current, profile, lang, true));
      setNote({ intent: 'success', text: t('proj.persona.workiqDone') });
    } catch (err) {
      const code = err instanceof RelayError ? err.code : 'relayUnreachable';
      const text = code === 'profileUnsupported' ? t('proj.persona.workiqUnsupported')
        : code === 'workiqNoProfile' ? t('proj.persona.workiqNoProfile')
        : code === 'notConfigured' ? t('proj.persona.workiqOff')
        : t('proj.persona.workiqFailed', { reason: KNOWN_WORKIQ_CODES.has(code) ? t(`ai.workiq.msg.${code}` as MessageKey) : code });
      setNote({ intent: 'warning', text });
    } finally {
      setBusy(false);
    }
  };

  const set = (patch: Persona) => onChange({ ...latest.current, ...patch, ...('personaRole' in patch || 'personaGeneralRole' in patch || 'personaLevel' in patch ? { personaSource: 'manual' as const } : {}) });
  const viewpoint = viewpointOf(value);

  return (
    <fieldset className="proj-persona" aria-labelledby={`${id}-title`} data-testid={testId}>
      <legend id={`${id}-title`} className="proj-h3">{t('proj.persona.title')}</legend>
      <p className="muted">{t('proj.persona.intro')}</p>
      <div className="proj-row">
        <Button icon={busy ? <Spinner size="tiny" /> : <PersonInfo20Regular />} onClick={() => void draft()} disabled={busy} data-testid={`${testId}-workiq`}>
          {t(busy ? 'proj.persona.workiqLoading' : 'proj.persona.workiq')}
        </Button>
        {value.personaSource && <Badge appearance="tint" color={value.personaSource === 'workiq' ? 'brand' : 'informative'} data-testid={`${testId}-source`}>{t(`proj.persona.source.${value.personaSource}`)}</Badge>}
      </div>
      {note && <MessageBar intent={note.intent} role="status" data-testid={`${testId}-note`}><MessageBarBody>{note.text}</MessageBarBody></MessageBar>}
      <Field label={t('proj.persona.role')} hint={t('proj.persona.roleHint')}>
        <Input value={value.personaRole ?? ''} onChange={(_, d) => set({ personaRole: d.value })} maxLength={120} data-testid={`${testId}-role`} />
      </Field>
      <Field label={t('proj.persona.generalRole')} hint={t('proj.persona.generalRoleHint')}>
        <Input value={value.personaGeneralRole ?? ''} onChange={(_, d) => set({ personaGeneralRole: d.value })} maxLength={80} data-testid={`${testId}-general`} />
      </Field>
      <Field label={t('proj.persona.level')}>
        <Select
          value={value.personaLevel ?? ''}
          onChange={(_, d) => set(isPersonaLevel(d.value) ? { personaLevel: d.value } : { personaLevel: undefined })}
          data-testid={`${testId}-level`}
        >
          <option value="">{t('proj.persona.levelUnset')}</option>
          {PERSONA_LEVELS.map((l) => <option key={l} value={l}>{t(`proj.persona.level.${l}`)}</option>)}
        </Select>
      </Field>
      {value.personaEvidence && (
        <p className="muted proj-persona-evidence" data-testid={`${testId}-evidence`}>{t('proj.persona.evidence', { text: value.personaEvidence })}</p>
      )}
      <Field label={t('proj.persona.decisionMaker')} hint={t('proj.persona.decisionMakerHint')} required>
        <Input
          value={value.decisionMaker ?? ''}
          onChange={(_, d) => set({ decisionMaker: d.value })}
          onBlur={() => { if (!latest.current.decisionMaker?.trim()) set({ decisionMaker: DEFAULT_DECISION_MAKER[lang] }); }}
          maxLength={80}
          data-testid={`${testId}-decision`}
        />
      </Field>
      <Field label={t('proj.persona.viewpoint')}>
        <RadioGroup layout="horizontal" value={viewpoint} onChange={(_, d) => { if (isViewpoint(d.value)) set({ viewpoint: d.value }); }} data-testid={`${testId}-viewpoint`}>
          <Radio value="worker" label={t('proj.persona.viewpoint.worker')} />
          <Radio value="decision" label={t('proj.persona.viewpoint.decision')} />
        </RadioGroup>
      </Field>
    </fieldset>
  );
}

/** What is stored: the decision maker is never empty. */
export function personaForSave(value: Persona, lang: 'ja' | 'en'): Persona {
  return { ...value, decisionMaker: value.decisionMaker?.trim() || DEFAULT_DECISION_MAKER[lang] };
}
