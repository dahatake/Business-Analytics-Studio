import { StrictMode } from 'react';
import { reloadAfterDeviceSave } from './data/deviceStorage.ts';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { preloadScreensWhenIdle } from './app/modules.ts';
import { exposeFeedDiagnostics } from './state/feed.ts';
import { activatePack, loaded, packKey, packOrigin } from './data/pack.ts';
import { deleteImportedPack, importedPackMeta, loadImportedPackWithProvenance } from './data/packStore.ts';
import { onProjectDeleted, scopedKey, scopeOf, useProjects, type WorkTarget } from './state/projects.ts';
import { startConfidentialGuard } from './state/confidential.ts';
import { activateBaseWithEdits, hasPackEdits, setBasePackRaw } from './state/packEdits.ts';
import { appStorage } from './data/deviceStorage.ts';
import { demoStrategy } from './modules/project/demoStrategy.ts';
import { useStrategy } from './modules/project/stores.ts';
import './styles.css';

window.history.scrollRestoration = 'manual';
exposeFeedDiagnostics();

/** FR-101: a Project pack placed at public/data/pack.json replaces the built-in sample without rebuilding. */
async function loadBasePack() {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/pack.json`, { cache: 'no-store' });
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return;
    const raw = await res.json();
    const result = activatePack(raw, { kind: 'file' });
    setBasePackRaw(raw);
    if (result.issues.length) console.warn('Project pack: disabled items', result.issues);
  } catch (err) {
    console.warn('Project pack not loaded; using the built-in sample.', err);
  }
}

/** FR-302: a project with a pack imported in the app works on that pack; every other target uses the base pack. */
async function loadProjectPack(target: WorkTarget) {
  if (target.kind !== 'project' || !importedPackMeta(target.projectId)) {
    // Data entered in the app for this target (workspace, discussion) on top of the shared base pack.
    if (hasPackEdits(scopeOf(target))) activateBaseWithEdits(scopeOf(target));
    return;
  }
  const { pack, provenance } = await loadImportedPackWithProvenance(target.projectId);
  if (pack === null) throw new Error('Imported Project pack is missing from device storage');
  const result = activatePack(pack, { kind: 'imported', projectId: target.projectId }, provenance);
  if (result.issues.length) console.warn('Imported Project pack: disabled items', result.issues);
}

const neededKey = (target: WorkTarget) =>
  (target.kind === 'project' && importedPackMeta(target.projectId) ? `imported:${target.projectId}` : 'base');

// Deleting a project also deletes its imported pack (retention: removed with the project).
onProjectDeleted((projectId) => { void deleteImportedPack(projectId); });

export async function boot() {
  // FR-370: expired confidential material is deleted before any screen reads it.
  startConfidentialGuard();
  await loadBasePack();
  await loadProjectPack(useProjects.getState().target);
  if (useStrategy.getState().scope === 'demo' && appStorage.getItem(scopedKey('demo', 'proj.strategy')) === null) {
    useStrategy.setState({ value: demoStrategy(loaded.pack) });
  }
  // Screens read the pack once at load, so switching to a target with another pack restarts the app at the same URL.
  useProjects.subscribe((s, prev) => {
    if (s.target === prev.target) return;
    const overlay = hasPackEdits(scopeOf(s.target)) || hasPackEdits(scopeOf(prev.target));
    if (neededKey(s.target) !== packKey(packOrigin) || (neededKey(s.target) === 'base' && overlay)) reloadAfterDeviceSave();
  });
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  preloadScreensWhenIdle();
}
