import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RoutingMode } from '../../../../generated/prisma';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { ObservabilityService } from '../observability.service';

describe.skipIf(!specDatabaseUrl)('ObservabilityService on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
  });

  afterAll(async () => close());

  it('summarises only the routes and failures inside the window', async () => {
    // No other spec writes rows dated 1995.
    const createdAt = new Date('1995-06-01T00:00:00.000Z');
    const decide = (routingMode: RoutingMode, at: Date): Promise<{ id: string }> =>
      prisma.orm.public.RoutingDecision.create({
        threadId: randomUUID(),
        selectedProvider: 'GEMINI',
        selectedModel: 'flash',
        routingMode,
        reasonTags: [],
        detectedCategory: 'code',
        confidence: null,
        createdAt: at,
      });
    const { id } = await decide(RoutingMode.AUTO, createdAt);
    await decide(RoutingMode.MANUAL_MODEL, createdAt);
    await decide(RoutingMode.AUTO, new Date('1994-01-01'));
    await prisma.orm.public.RoutingOutcomeRecord.create({
      routingDecisionId: id,
      threadId: randomUUID(),
      finalExecutionProvider: 'none',
      finalExecutionModel: 'none',
      executionStatus: 'NO_EXECUTION_MODEL',
      executionSuccess: false,
      createdAt,
    });
    const from = new Date('1995-01-01');
    const to = new Date('1995-12-31');

    expect(await new ObservabilityService(prisma).summary({ from, to })).toEqual({
      windowStart: from,
      windowEnd: to,
      totalRoutes: 2,
      routesByProvider: { GEMINI: 2 },
      routesByModel: { flash: 2 },
      routesByMode: { AUTO: 1, MANUAL_MODEL: 1 },
      routesByDomain: { code: 2 },
      averageConfidence: 0,
      manualOverrideRate: 0.5,
      noExecutionModelCount: 1,
    });
  });
});
