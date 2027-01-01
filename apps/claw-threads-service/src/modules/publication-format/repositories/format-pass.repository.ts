import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { withRelation } from '@claw/shared-utilities';
import { CachedSettingsReader } from '@claw/shared-settings';

import type { PrismaSession } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { threadsSettingsRegistry } from '../../tunable-settings/settings/threads.settings';
import { resolvePublicationTitle } from '../../publications/utilities/publication-readable-title.utility';
import { latestRevisionContentSchema } from '../../publications/schemas/latest-revision-content.schema';
import {
  FORMAT_ALREADY_PRETTY_CODE,
  FORMAT_PASSES_PER_DAY,
  FORMAT_WINDOW_MS,
} from '../constants/publication-format.constants';
import { citationsSchema, PASS_COLUMNS } from '../constants/format-pass-select.constants';
import { FormatPassStatus } from '../enums/format-pass-status.enum';
import type { FormatPassReservation, FormatTarget } from '../types/publication-format.types';

@Injectable()
export class FormatPassRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: CachedSettingsReader,
  ) {}

  /** The newest revision of a Thread this owner owns; null for a missing or someone else's Thread. */
  async findOwnedTarget(publicationId: string, ownerId: string): Promise<FormatTarget | null> {
    const revision = await this.prisma.orm.public.ThreadPublicationRevision.where({ publicationId })
      .where((candidate) => candidate.publication.some({ ownerId }))
      .select('id', 'title', 'content')
      .include('publication', (publication) =>
        publication.select('generationJobId', 'contentLocale', 'publicationType'),
      )
      .orderBy((candidate) => candidate.revision.desc())
      .first();
    const content = revision ? latestRevisionContentSchema.safeParse(revision.content) : null;
    if (!revision || !content?.success) return null;
    const { publication } = withRelation(revision, 'publication');
    return {
      revisionId: revision.id,
      title: resolvePublicationTitle(revision.title, revision.content),
      markdown: content.data.markdown,
      citations: citationsSchema.parse(content.data.citations),
      generationJobId: publication.generationJobId,
      contentLocale: publication.contentLocale,
      publicationType: publication.publicationType,
    };
  }

  /**
   * Takes the next pass under a per-Thread advisory lock, so two clicks cannot both read "2 used"
   * and both run. A key this owner already used returns its row unchanged (an idempotent replay).
   * The attempts cap is the `threads.formatAttemptsPerDay` setting (per Thread, tighten-only, rule 76).
   */
  reserve(input: {
    publicationId: string;
    ownerId: string;
    revisionId: string;
    idempotencyKey: string;
  }): Promise<FormatPassReservation> {
    // Read once, before the transaction opens: a synchronous cached read, never a query inside the Thread's lock.
    const attemptsCap = this.settings.get(threadsSettingsRegistry.settings.formatAttemptsPerDay);
    return this.prisma.transaction(async (transaction) => {
      await transaction.execute(
        transaction.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${input.publicationId}))`
          .affectedCount()
          .build(),
      );
      const replay = await transaction.orm.public.ThreadFormatPass.where({
        ownerId: input.ownerId,
        idempotencyKey: input.idempotencyKey,
      })
        .select(...PASS_COLUMNS, 'publicationId')
        .first();
      if (replay) {
        return replay.publicationId === input.publicationId
          ? ({ outcome: 'REPLAY', pass: replay } as const)
          : ({ outcome: 'LIMIT', used: FORMAT_PASSES_PER_DAY } as const);
      }
      const used = await this.countOn(transaction, input.publicationId);
      if (used >= FORMAT_PASSES_PER_DAY) return { outcome: 'LIMIT', used } as const;
      // Skipped passes are free for the owner but still cost a model call, so they are bounded too.
      const attempts = await this.countAttemptsOn(transaction, input.publicationId);
      if (attempts >= attemptsCap) return { outcome: 'LIMIT', used: attempts } as const;
      const pass = await transaction.orm.public.ThreadFormatPass.select(...PASS_COLUMNS).create({
        publicationId: input.publicationId,
        ownerId: input.ownerId,
        revisionId: input.revisionId,
        idempotencyKey: input.idempotencyKey,
        status: FormatPassStatus.PENDING,
      });
      return { outcome: 'RESERVED', pass } as const;
    });
  }

  async complete(
    passId: string,
    result: { status: FormatPassStatus; code: string | null; markdown: string | null },
  ): Promise<void> {
    await this.prisma.orm.public.ThreadFormatPass.where({
      id: passId,
      status: FormatPassStatus.PENDING,
    }).updateAndCount({
      status: result.status,
      code: result.code,
      resultMarkdown: result.markdown,
    });
  }

  /** Passes that count against today's limit: only ones that produced a formatted article (ADR-189). */
  countToday(publicationId: string): Promise<number> {
    return this.countOn(this.prisma, publicationId);
  }

  private countOn(client: PrismaSession, publicationId: string): Promise<number> {
    return client.orm.public.ThreadFormatPass.where({
      publicationId,
      status: FormatPassStatus.FORMATTED,
    })
      .where((pass) => pass.createdAt.gte(new Date(Date.now() - FORMAT_WINDOW_MS)))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** Every pass that reached the model today (formatted or skipped), but not failed or already-typeset ones. */
  private countAttemptsOn(client: PrismaSession, publicationId: string): Promise<number> {
    return client.orm.public.ThreadFormatPass.where({ publicationId })
      .where((pass) =>
        and(
          pass.createdAt.gte(new Date(Date.now() - FORMAT_WINDOW_MS)),
          pass.status.in([FormatPassStatus.FORMATTED, FormatPassStatus.SKIPPED]),
          or(pass.code.isNull(), pass.code.neq(FORMAT_ALREADY_PRETTY_CODE)),
        ),
      )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }
}
