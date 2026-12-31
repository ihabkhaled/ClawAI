import { withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { LiveCaptureTarget } from '../types/live-capture.types';

/** Reads for the browser-capture audio route. The owner is always in the WHERE clause. */
@Injectable()
export class LiveCaptureRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findTarget(sessionId: string, userId: string): Promise<LiveCaptureTarget | null> {
    const session = await this.prisma.orm.public.LiveViewerSession.where({ id: sessionId, userId })
      .select('id', 'state', 'runId', 'lastHeartbeatAt', 'startedAt')
      .include('stream', (stream) => stream.select('capability'))
      .include('run', (run) => run.select('captureSessionId'))
      .first();
    if (!session) return null;
    return {
      sessionId: session.id,
      state: session.state,
      capability: withRelation(session, 'stream').stream.capability,
      runId: session.runId,
      captureSessionId: session.run?.captureSessionId ?? null,
      lastHeartbeatAt: session.lastHeartbeatAt,
      startedAt: session.startedAt,
    };
  }
}
