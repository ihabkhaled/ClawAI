import { randomUUID } from 'node:crypto';

import type {
  WorkspaceConnector,
  WorkspaceConnectorCreateInput,
  WorkspaceObject,
  WorkspaceObjectCreateInput,
} from '../../../../../generated/prisma';
import type { PrismaService } from '../../prisma.service';

/** An id no other spec file of the run uses. */
export const uid = (label: string): string => `${label}-${randomUUID()}`;

/** A date `ms` before now. */
export const ago = (ms: number): Date => new Date(Date.now() - ms);

export const makeConnector = (
  prisma: PrismaService,
  overrides: Partial<WorkspaceConnectorCreateInput> = {},
): Promise<WorkspaceConnector> =>
  Promise.resolve(
    prisma.orm.public.WorkspaceConnector.create({
      userId: uid('user'),
      name: uid('connector'),
      provider: 'GITHUB',
      ...overrides,
    }),
  );

export const makeObject = (
  prisma: PrismaService,
  connector: WorkspaceConnector,
  overrides: Partial<WorkspaceObjectCreateInput> = {},
): Promise<WorkspaceObject> =>
  Promise.resolve(
    prisma.orm.public.WorkspaceObject.create({
      connectorId: connector.id,
      userId: connector.userId,
      externalId: uid('ext'),
      type: 'ISSUE',
      title: 'A title',
      provider: connector.provider,
      ...overrides,
    }),
  );
