import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { reloadAfterDeviceSave } from '../../data/deviceStorage.ts';
import { Badge, Button, Checkbox, Field, Input, MessageBar, MessageBarBody } from '@fluentui/react-components';
import { Add20Regular, BotSparkle20Regular, Delete20Regular, Edit20Regular, Open20Regular, Settings20Regular, Sparkle20Regular } from '@fluentui/react-icons';
import { importedPacks, loadImportedPack } from '../../data/packStore.ts';
import { DEMO_PACKS } from '../../data/demoPacks.ts';
import { useI18n } from '../../i18n/index.ts';
import { useLaunch } from '../../state/launch.ts';
import { useProjects, MAX_PROJECTS_PER_COMPANY, type WorkTarget } from '../../state/projects.ts';
import { hrefFor, navigate } from '../../state/router.ts';
import { LanguageToggle } from '../../ui/LanguageToggle.tsx';
import { openSettings } from '../ai/uiStore.ts';
import { parseBrand, type LogoUsage } from '../ops/brand.ts';
import { CompanyLogo } from './CompanyLogo.tsx';
import type { PackGenTarget } from './PackGenerateDialog.tsx';
import type { PackGenInput } from './packGenerate.ts';
import { useProjectManagement } from './useProjectManagement.tsx';
import { AUTO_GENERATE_KEY } from './packAutoGenerate.ts';
import { initialPersona, PersonaFieldsForm, personaForSave } from './PersonaFields.tsx';
import './project.css';

// The generator (and its Work IQ / Copilot pipeline) loads only when a person opens it, not with the start-up screen.
const PackGenerateDialog = lazy(() => import('./PackGenerateDialog.tsx').then((m) => ({ default: m.PackGenerateDialog })));
const generatePrefillFor = async (projectId: string) => (await import('./PackGenerateDialog.tsx')).generatePrefillFor(projectId);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function companyLogoFromPack(value: unknown): LogoUsage | undefined {
  if (!isRecord(value)) return undefined;
  const parsed = parseBrand(isRecord(value.extensions) ? value.extensions : undefined);
  if (!parsed.ok) {
    console.warn('Project company brand is invalid; company logo was skipped', parsed.issues);
    return undefined;
  }
  return parsed.profile?.logo;
}

/**
 * Start-up step 2: choose the company and project to work on. The sample company with its demo project is always
 * offered first; registered companies follow. Choosing opens step 3, the project overview (/).
 */
export function LaunchScreen() {
  const { t, tx, lang } = useI18n();
  const companies = useProjects((s) => s.companies);
  const projects = useProjects((s) => s.projects);
  const lastProjectId = useProjects((s) => s.lastProjectId);
  const choose = useLaunch((s) => s.choose);
  const [companyName, setCompanyName] = useState('');
  const [projectName, setProjectName] = useState('');
  const [importAfter, setImportAfter] = useState(false);
  const [persona, setPersona] = useState(() => initialPersona(lang));
  const [error, setError] = useState<string | null>(null);
  const management = useProjectManagement();
  const [gen, setGen] = useState<{ target: PackGenTarget; prefill: Partial<PackGenInput> | null } | null>(null);
  const [companyLogos, setCompanyLogos] = useState<Record<string, LogoUsage>>({});
  // Re-read when the generate dialog closes, so a pack saved there shows at once.
  const packs = useMemo(() => importedPacks(), [gen]);
  useEffect(() => {
    let cancelled = false;
    setCompanyLogos({});
    void (async () => {
      const entries = await Promise.all(companies.map(async (company) => {
        const companyProjects = projects.filter((project) => project.companyId === company.id);
        for (const project of companyProjects) {
          if (!packs[project.id]) continue;
          try {
            const pack = await loadImportedPack(project.id);
            if (!pack) {
              console.warn('Project company logo source pack could not be loaded', project.id);
              continue;
            }
            const logo = companyLogoFromPack(pack);
            if (logo) return [company.id, logo] as const;
          } catch (cause) {
            console.warn('Project company logo could not be read', project.id, cause);
          }
        }
        return null;
      }));
      if (!cancelled) setCompanyLogos(Object.fromEntries(entries.filter((entry) => entry !== null)));
    })();
    return () => { cancelled = true; };
  }, [companies, projects, packs]);

  const generate = async (projectId: string) => setGen({ target: { kind: 'project', projectId }, prefill: await generatePrefillFor(projectId) });

  const open = (target: WorkTarget, path = '/') => {
    choose();
    // Set the route before the target: a target with another Project pack reloads the page (main.tsx) at this URL.
    navigate(hrefFor(path));
    useProjects.getState().setTarget(target);
  };

  const createProject = (): string | null => {
    const { addCompany, addProject } = useProjects.getState();
    const name = companyName.trim();
    if (!name || !projectName.trim()) return setError(t('proj.err.required')), null;
    const existing = useProjects.getState().companies.find((c) => c.name === name);
    let companyId = existing?.id;
    if (!companyId) {
      const r = addCompany(name);
      if (!r.ok) return setError(t('proj.err.duplicateCompany')), null;
      companyId = r.id;
    }
    const r = addProject(companyId, projectName, personaForSave(persona, lang));
    if (!r.ok) {
      return setError(t(r.reason === 'limit' ? 'proj.err.limit' : r.reason === 'duplicate' ? 'proj.err.duplicateProject' : 'proj.err.required', { max: MAX_PROJECTS_PER_COMPANY })), null;
    }
    return r.id;
  };

  const create = () => {
    const id = createProject();
    if (id) open({ kind: 'project', projectId: id }, importAfter ? '/data' : '/');
  };

  // Register the company and Project first, then continue on the Data management screen with the Copilot dialog open.
  const createAndGenerate = () => {
    const id = createProject();
    if (!id) return;
    sessionStorage.setItem(AUTO_GENERATE_KEY, id);
    open({ kind: 'project', projectId: id }, '/data');
  };

  return (
    <div className="launch">
      <header className="launch-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden />
          <span className="brand-name">{t('app.title')}</span>
        </div>
        <div className="proj-row launch-header-actions">
          <Button appearance="subtle" icon={<Settings20Regular />} onClick={() => openSettings('general')} data-testid="launch-settings">{t('nav.settings')}</Button>
          <LanguageToggle />
        </div>
      </header>
      <main id="main" tabIndex={-1} className="launch-main" data-testid="launch-screen">
        <h1 className="page-title">{t('proj.launch.title')}</h1>
        <p className="page-subtitle">{t('proj.launch.subtitle')}</p>

        <div className="launch-layout">
          <div className="launch-primary">
            <section className="launch-section" aria-labelledby="launch-registered">
              <h2 id="launch-registered" className="proj-h2">{t('proj.launch.registeredTitle')}</h2>
              {companies.length === 0 ? <p className="muted">{t('proj.launch.noCompanies')}</p> : (
                <ul className="launch-list">
                  {companies.map((c) => {
                    const list = projects.filter((p) => p.companyId === c.id);
                    const logo = companyLogos[c.id];
                    return (
                      <li key={c.id} className="launch-company" data-testid={`launch-company-${c.name}`}>
                        <div className="launch-company-head">
                          {logo && <CompanyLogo key={`${c.id}:${logo.image ?? logo.src}`} logo={logo} />}
                          <span className="launch-company-name">{c.name}</span>
                          <div className="proj-row launch-company-actions">
                            <Button icon={<Edit20Regular />} onClick={() => management.renameCompany(c)} aria-label={t('proj.projects.renameNamed', { name: c.name })}>{t('proj.rename')}</Button>
                            <Button icon={<Delete20Regular />} onClick={() => management.deleteCompany(c)} aria-label={t('proj.projects.deleteNamed', { name: c.name })}>{t('proj.delete')}</Button>
                          </div>
                        </div>
                        {list.length === 0 ? <p className="muted">{t('proj.target.noProjects')}</p> : (
                          <ul className="launch-projects">
                            {list.map((p) => (
                              <li key={p.id} data-testid={`launch-project-${p.id}`}>
                                <span className="launch-project-name">{p.name}</span>
                                {p.brief?.purpose && <span className="muted launch-project-purpose" data-testid={`launch-purpose-${p.id}`}>{p.brief.purpose}</span>}
                                <span className="muted">{t('proj.launch.step', { step: t(`proj.step.${p.step}`) })}</span>
                                <span className="proj-badges">
                                  {packs[p.id] && <Badge appearance="tint" color="success">{t('proj.launch.packImported')}</Badge>}
                                  {p.id === lastProjectId && <Badge appearance="outline">{t('proj.launch.last')}</Badge>}
                                </span>
                                <div className="proj-row">
                                  <Button
                                    appearance={p.id === lastProjectId ? 'primary' : 'secondary'}
                                    icon={<Open20Regular />}
                                    onClick={() => open({ kind: 'project', projectId: p.id })}
                                    aria-label={t('proj.launch.openNamed', { name: `${c.name}-${p.name}` })}
                                  >
                                    {t('proj.launch.open')}
                                  </Button>
                                  <Button icon={<BotSparkle20Regular />} onClick={() => void generate(p.id)} aria-label={t(packs[p.id] ? 'proj.projects.refetchNamed' : 'proj.gen.buttonNamed', { name: `${c.name}-${p.name}` })} data-testid={`launch-generate-${p.id}`}>{t(packs[p.id] ? 'proj.ready.refetch' : 'proj.gen.buttonShort')}</Button>
                                  <Button icon={<Edit20Regular />} onClick={() => management.renameProject(p)} aria-label={t('proj.projects.renameNamed', { name: `${c.name}-${p.name}` })}>{t('proj.rename')}</Button>
                                  <Button icon={<Delete20Regular />} onClick={() => management.deleteProject(p)} aria-label={t('proj.projects.deleteNamed', { name: `${c.name}-${p.name}` })}>{t('proj.delete')}</Button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="launch-section" aria-labelledby="launch-new">
              <h2 id="launch-new" className="proj-h2">{t('proj.launch.newTitle')}</h2>
              <form className="launch-form" onSubmit={(e) => { e.preventDefault(); create(); }}>
                <Field label={t('proj.projects.companyName')} hint={t('proj.launch.companyHint')}>
                  <Input value={companyName} onChange={(_, d) => setCompanyName(d.value)} list="launch-company-names" data-testid="launch-company-name" />
                </Field>
                <datalist id="launch-company-names">
                  {companies.map((c) => <option key={c.id} value={c.name} />)}
                </datalist>
                <Field label={t('proj.projects.newProject')}>
                  <Input value={projectName} onChange={(_, d) => setProjectName(d.value)} data-testid="launch-project-name" />
                </Field>
                <PersonaFieldsForm value={persona} onChange={setPersona} auto testId="launch-persona" />
                <Checkbox checked={importAfter} onChange={(_, d) => setImportAfter(d.checked === true)} label={t('proj.launch.importAfter')} data-testid="launch-import-after" />
                {error && <MessageBar intent="error" role="alert"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
                <div className="proj-row">
                  <Button type="submit" appearance="primary" icon={<Add20Regular />} data-testid="launch-create">{t('proj.launch.create')}</Button>
                  <Button icon={<BotSparkle20Regular />} onClick={createAndGenerate} data-testid="launch-generate">{t('proj.gen.button')}</Button>
                  <Button appearance="subtle" icon={<Sparkle20Regular />} onClick={() => open({ kind: 'demo' }, '/data')}>{t('proj.launch.howToPack')}</Button>
                </div>
              </form>
            </section>
          </div>

          <section className="launch-section launch-samples" aria-labelledby="launch-samples" data-testid="launch-sample">
            <h2 id="launch-samples" className="proj-h2">{t('proj.launch.samplesTitle')}</h2>
            <p className="muted launch-samples-intro">{t('proj.launch.samplesDescription')}</p>
            <ul className="launch-sample-list">
              {DEMO_PACKS.map((demo) => (
                <li key={demo.id} className="launch-sample-card" data-testid={`launch-demo-${demo.id}`}>
                  <div className="launch-company-head">
                    <span className="launch-company-name">{tx(demo.company)}</span>
                    <Badge appearance="tint" color="informative">{t('badge.samplePack')}</Badge>
                  </div>
                  <span className="launch-project-name">{tx(demo.project)}</span>
                  <p className="muted">{tx(demo.description)}</p>
                  <Button
                    appearance="primary"
                    icon={<Open20Regular />}
                    onClick={() => open({ kind: 'demo', packId: demo.id })}
                    aria-label={t('proj.launch.openNamed', { name: `${tx(demo.company)}-${tx(demo.project)}` })}
                    data-testid={demo.id === 'manufacturing' ? 'launch-open-demo' : `launch-open-demo-${demo.id}`}
                  >
                    {t('proj.launch.open')}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        </div>

        {management.dialogs}
        {gen && (
          <Suspense fallback={null}>
            <PackGenerateDialog
              open
              target={gen.target}
              prefill={gen.prefill}
              onClose={() => setGen(null)}
              onOpenProject={(projectId) => {
                open({ kind: 'project', projectId });
                // A pack saved for the project that is already active needs an explicit restart to be loaded (main.tsx).
                reloadAfterDeviceSave();
              }}
            />
          </Suspense>
        )}
      </main>
    </div>
  );
}
