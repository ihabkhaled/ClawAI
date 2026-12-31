import { randomUUID } from 'node:crypto';

import type { AgentSession, Device, TerminalCommand } from '../../../../../generated/prisma';
import type { PrismaService } from '../../prisma.service';

export const DAY_MS = 24 * 60 * 60 * 1000;

export function at(offsetMs: number): Date {
  return new Date(Date.now() + offsetMs);
}

type Over = Record<string, unknown>;

type AgentRows = {
  device: (userId: string, over?: Over) => Promise<Device>;
  session: (userId: string, over?: Over) => Promise<AgentSession>;
  command: (userId: string, sessionId: string, over?: Over) => Promise<TerminalCommand>;
};

/** Parent rows the repository specs hang their own rows from; every id is fresh. */
export function agentRows(prisma: PrismaService): AgentRows {
  const { orm } = prisma;
  return {
    device: (userId: string, over: Record<string, unknown> = {}) =>
      orm.public.Device.create({
        userId,
        name: 'laptop',
        hostname: 'host',
        os: 'linux',
        platform: 'linux-x64',
        agentVersion: '1.0.0',
        scopesCsv: 'a,b',
        ...over,
      }),
    session: (userId: string, over: Record<string, unknown> = {}) =>
      orm.public.AgentSession.create({
        userId,
        sessionKey: randomUUID(),
        hostname: 'host',
        platform: 'linux-x64',
        agentVersion: '1.0.0',
        ...over,
      }),
    command: (userId: string, sessionId: string, over: Record<string, unknown> = {}) =>
      orm.public.TerminalCommand.create({
        userId,
        sessionId,
        command: 'ls',
        expiresAt: at(DAY_MS),
        ...over,
      }),
  };
}
