import { Injectable } from '@nestjs/common';

import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { ResearchManager } from '../managers/research.manager';
import { toRunListView } from '../utilities/research-run-list-view.utility';
import { toSafeRunView } from '../utilities/research-run-safe-view.utility';
import type { ResearchRun } from '../../../generated/prisma';

@Injectable()
export class ResearchService {
  constructor(private readonly manager: ResearchManager) {}

  async getRunOrThrow(id: string, userId: string): Promise<ResearchRun> {
    const run = await this.manager.getRun(id, userId);
    if (run === null) {
      throw new EntityNotFoundException('ResearchRun', id);
    }
    return toSafeRunView(run);
  }

  /** The runs list: snippets cut and `structured` left out for the list (the detail keeps everything). */
  async listRunsForList(userId: string, limit: number): Promise<ResearchRun[]> {
    const runs = await this.manager.listRuns(userId, limit);
    return runs.map((run) => toRunListView(toSafeRunView(run)));
  }
}
