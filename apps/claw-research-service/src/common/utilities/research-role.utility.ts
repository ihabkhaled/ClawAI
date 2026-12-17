import { ResearchRole } from '../enums/research-role.enum';

const ROLES_SERVING_API: readonly ResearchRole[] = [ResearchRole.API, ResearchRole.ALL];
const ROLES_RUNNING_JOBS: readonly ResearchRole[] = [ResearchRole.WORKER, ResearchRole.ALL];

/** The role the environment names; unset is `all`. An unknown value is refused at boot by `AppConfig`. */
export function parseResearchRole(raw: string | undefined): ResearchRole {
  const value = raw?.trim();
  if (value === undefined || value === '') {
    return ResearchRole.ALL;
  }
  return (Object.values(ResearchRole) as string[]).includes(value)
    ? (value as ResearchRole)
    : ResearchRole.ALL;
}

/** HTTP, seeds, the stale-run sweep, retention sweeps and the `user.deleted` consumer. */
export function roleRunsApiLoops(role: ResearchRole): boolean {
  return ROLES_SERVING_API.includes(role);
}

/** The deep job worker: claim loop, slices, lease renewals, finished-job sweep. */
export function roleRunsJobWorker(role: ResearchRole): boolean {
  return ROLES_RUNNING_JOBS.includes(role);
}

export function currentRoleRunsApiLoops(): boolean {
  return roleRunsApiLoops(parseResearchRole(process.env['RESEARCH_ROLE']));
}

export function currentRoleRunsJobWorker(): boolean {
  return roleRunsJobWorker(parseResearchRole(process.env['RESEARCH_ROLE']));
}
