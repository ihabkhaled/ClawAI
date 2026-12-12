import { Injectable } from '@nestjs/common';

import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { ResearchManager } from '../managers/research.manager';
import { toRunListView } from '../utilities/research-run-list-view.utility';
import { toSafeRunView } from '../utilities/research-run-safe-view.utility';
import type { ExecuteResearchDto } from '../dto/execute-research.dto';
import type { ResearchRunView } from '../types/research-run-view.types';

@Injectable()
export class ResearchService {
  constructor(private readonly manager: ResearchManager) {}

  /** A run started now, as the browser may read it: the same safe view as the list and the detail. */
  async runForUser(userId: string, dto: ExecuteResearchDto): Promise<ResearchRunView> {
    return toSafeRunView(await this.manager.run(userId, dto));
  }

  async getRunOrThrow(id: string, userId: string): Promise<ResearchRunView> {
    const run = await this.manager.getRun(id, userId);
    if (run === null) {
      throw new EntityNotFoundException('ResearchRun', id);
    }
    return toSafeRunView(run);
  }

  /** The runs list: snippets cut and `structured` left out for the list (the detail keeps everything). */
  async listRunsForList(userId: string, limit: number): Promise<ResearchRunView[]> {
    const runs = await this.manager.listRuns(userId, limit);
    return runs.map((run) => toRunListView(toSafeRunView(run)));
  }
}
