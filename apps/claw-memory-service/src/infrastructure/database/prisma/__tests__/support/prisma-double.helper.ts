import { createPrismaDouble } from '@claw/shared-utilities/prisma-testing';

import contract from '../../../../../generated/prisma/contract.json' with { type: 'json' };
import type { PrismaService } from '../../prisma.service';

/**
 * A `PrismaService` for a unit test. Pass the handlers the spec keeps (one object per model); every
 * query is checked against this service's contract and answered by the matching handler.
 */
export function prismaDouble(handlers: object): PrismaService {
  return createPrismaDouble<PrismaService>(contract, handlers);
}
