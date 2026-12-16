import { Link, Radio, RadioGroup } from '@fluentui/react-components';
import { useI18n } from '../../i18n/index.ts';
import { useActivePersona, useProjects, type ImprovementStep } from '../../state/projects.ts';
import { decisionMakerOf, isViewpoint } from '../../state/persona.ts';
import { PlainText } from '../../ui/PlainText.tsx';
import { hrefFor } from '../../state/router.ts';

/**
 * FR-415: switches the step screen (and every AI-written text made from now on) between the person doing the work and
 * the business decision maker, and says in plain words what that reader does in this step.
 */
export function PersonaBar({ step }: { step: ImprovementStep }) {
  const { t, lang } = useI18n();
  const { brief, viewpoint } = useActivePersona();
  const setViewpoint = useProjects((s) => s.setViewpoint);
  const self = brief?.personaGeneralRole || brief?.personaRole || t('proj.persona.selfUnset');
  return (
    <section className="proj-persona-bar" aria-labelledby="persona-bar-title" data-testid="persona-bar" data-viewpoint={viewpoint}>
      <div className="proj-persona-bar-head">
        <h2 id="persona-bar-title" className="proj-h3">{t('proj.persona.bar')}</h2>
        <RadioGroup
          layout="horizontal"
          value={viewpoint}
          onChange={(_, d) => { if (isViewpoint(d.value)) setViewpoint(d.value); }}
          aria-labelledby="persona-bar-title"
          data-testid="persona-viewpoint"
        >
          <Radio value="worker" label={t('proj.persona.viewpoint.worker')} data-testid="persona-viewpoint-worker" />
          <Radio value="decision" label={t('proj.persona.viewpoint.decision')} data-testid="persona-viewpoint-decision" />
        </RadioGroup>
        <span className="muted" data-testid="persona-summary">{t('proj.persona.summary', { self, decision: decisionMakerOf(brief, lang) })}</span>
        {brief && <Link href={hrefFor('/projects', { target: 'proj-active' })} data-testid="persona-edit">{t('proj.persona.edit')}</Link>}
      </div>
      <p className="proj-persona-guide" data-testid="persona-guide"><PlainText text={t(`proj.persona.guide.${viewpoint}.${step}`)} /></p>
      {(step === 'solution' || step === 'deliverable') && <p className="muted" data-testid="persona-prd-fixed"><PlainText text={t('proj.persona.prdFixed')} /></p>}
    </section>
  );
}
