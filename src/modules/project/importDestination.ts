import { useProjects, type AddProjectResult } from '../../state/projects.ts';

/** What creating the destination of an import added, so a failed save can remove exactly that again. */
export interface CreatedDestination { companyId?: string; projectId?: string }

export type NewDestination =
  | { ok: true; projectId: string; created: CreatedDestination }
  | { ok: false; reason: 'duplicateCompany' | Extract<AddProjectResult, { ok: false }>['reason'] };

/**
 * FR-302 all or nothing: a Project pack imported or generated into a new project creates the company (when new) and
 * the project first; when the pack then cannot be saved, removeDestination takes them away again, so no empty
 * company or project is left behind (audit 2026-11-28, D-60).
 */
export function createDestination(companyName: string, projectName: string): NewDestination {
  const { addCompany, addProject, deleteCompany } = useProjects.getState();
  const name = companyName.trim();
  let companyId = useProjects.getState().companies.find((c) => c.name === name)?.id;
  let newCompany: string | undefined;
  if (!companyId) {
    const r = addCompany(name);
    if (!r.ok) return { ok: false, reason: 'duplicateCompany' };
    companyId = r.id;
    newCompany = r.id;
  }
  const r = addProject(companyId, projectName.trim());
  if (!r.ok) {
    if (newCompany) deleteCompany(newCompany);
    return { ok: false, reason: r.reason };
  }
  return { ok: true, projectId: r.id, created: { ...(newCompany ? { companyId: newCompany } : {}), projectId: r.id } };
}

export function removeDestination(created: CreatedDestination) {
  const { deleteCompany, deleteProject } = useProjects.getState();
  if (created.companyId) deleteCompany(created.companyId);
  else if (created.projectId) deleteProject(created.projectId);
}
