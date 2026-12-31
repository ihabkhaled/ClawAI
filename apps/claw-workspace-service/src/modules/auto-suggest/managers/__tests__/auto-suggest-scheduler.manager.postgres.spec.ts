import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  ago,
  makeConnector,
  makeObject,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { AutoSuggestJobType, CandidateSuggestion } from '../../types/auto-suggest.types';
import type { AutoSuggestOrchestratorManager } from '../auto-suggest-orchestrator.manager';
import { AutoSuggestSchedulerManager } from '../auto-suggest-scheduler.manager';

describe.skipIf(!specDatabaseUrl)('AutoSuggestSchedulerManager candidates on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let collect: (jobType: AutoSuggestJobType) => Promise<CandidateSuggestion[]>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    collect = async (jobType) => {
      let found: CandidateSuggestion[] = [];
      const orchestrator = {
        runJob: async (_: string, produce: () => Promise<CandidateSuggestion[]>) => {
          found = await produce();
        },
      } as unknown as AutoSuggestOrchestratorManager;
      await new AutoSuggestSchedulerManager(prisma, orchestrator).triggerNow(jobType);
      return found;
    };
  });

  afterAll(async () => close());

  const sources = async (jobType: AutoSuggestJobType) =>
    (await collect(jobType)).map((candidate) => candidate.sourceObjectId);

  it('takes recent mail that is new or flagged, not an ordinary reply', async () => {
    const connector = await makeConnector(prisma, { provider: 'GMAIL' });
    const mail = { type: 'MESSAGE', externalUpdatedAt: new Date() } as const;
    const fresh = await makeObject(prisma, connector, { ...mail, title: 'Hello' });
    const flagged = await makeObject(prisma, connector, {
      ...mail,
      title: 'Re: Hello',
      metadata: { needsReply: true },
    });
    const reply = await makeObject(prisma, connector, { ...mail, title: 'Re: Other' });
    const old = await makeObject(prisma, connector, {
      ...mail,
      externalUpdatedAt: ago(30 * 86_400_000),
    });

    const found = await sources('INBOX_REPLY');

    expect(found).toEqual(expect.arrayContaining([fresh.id, flagged.id]));
    expect(found).not.toContain(reply.id);
    expect(found).not.toContain(old.id);
  });

  it('pairs a recent meeting with a transcript of the same user near its end', async () => {
    const connector = await makeConnector(prisma, { provider: 'GOOGLE_CALENDAR' });
    const end = ago(3_600_000);
    const meeting = await makeObject(prisma, connector, {
      type: 'MEETING',
      externalUpdatedAt: end,
    });
    const lonely = await makeObject(prisma, await makeConnector(prisma), {
      type: 'MEETING',
      externalUpdatedAt: end,
    });
    const transcript = await makeObject(prisma, connector, {
      type: 'DOCUMENT',
      title: 'Call TRANSCRIPT',
      externalUpdatedAt: new Date(end.getTime() + 60_000),
    });

    const found = await collect('MEETING_NOTES_SCAN');

    expect(found.find((c) => c.sourceObjectId === meeting.id)?.draftPayload).toMatchObject({
      transcriptObjectId: transcript.id,
    });
    expect(found.map((c) => c.sourceObjectId)).not.toContain(lonely.id);
  });

  it('takes recently updated Jira tickets and long idle GitHub pull requests', async () => {
    const connector = await makeConnector(prisma, { provider: 'JIRA' });
    const ticket = await makeObject(prisma, connector, { type: 'TICKET' });
    const oldTicket = await makeObject(prisma, connector, {
      type: 'TICKET',
      updatedAt: ago(30 * 86_400_000),
    });
    const github = await makeConnector(prisma);
    const stale = await makeObject(prisma, github, {
      type: 'PULL_REQUEST',
      updatedAt: ago(30 * 86_400_000),
    });
    const active = await makeObject(prisma, github, { type: 'PULL_REQUEST' });

    const tickets = await sources('JIRA_TICKET_SUMMARY');
    const prs = await sources('GITHUB_STALE_PR');

    expect(tickets).toContain(ticket.id);
    expect(tickets).not.toContain(oldTicket.id);
    expect(prs).toContain(stale.id);
    expect(prs).not.toContain(active.id);
  });
});
