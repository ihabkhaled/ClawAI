import type { LimitUnit } from '../../../common/enums';
import { ProjectReason } from '../enums/project.enum';
import type { ProjectIssue } from '../types/project.types';

/** An expected refusal. It carries file names, never file content. */
export class ProjectError extends Error {
  constructor(
    readonly reason: ProjectReason,
    readonly params: Record<string, string | number> = {},
    readonly issues: ProjectIssue[] = [],
  ) {
    super(reason);
    this.name = 'ProjectError';
  }

  static limit(limit: number, got: number, what: LimitUnit): ProjectError {
    return new ProjectError(ProjectReason.TOO_LARGE, { limit, got, what });
  }
}
