import {
  ConflictException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import { ThreadGenerationErrorCode } from '../../../common/enums/thread-generation-error-code.enum';
import { codedErrorBody } from '../../../common/utilities/coded-error-body.utility';
import { ThreadGenerationAccessService } from '../../generation-access/services/thread-generation-access.service';
import {
  MIN_PUBLICATION_CRITIC_SCORE,
  MIN_PUBLICATION_JUDGE_SCORE,
} from '../constants/publication-review.constants';
import type { ResolvePublicationSafetyDto } from '../dto/resolve-publication-safety.dto';
import { PublicationSafetyRepository } from '../repositories/publication-safety.repository';
import type {
  PublicationSafetyConsent,
  PublicationSafetyResolutionResult,
  ResolvableRevision,
} from '../types/publication-safety-resolution.types';
import { evaluatePublicationSafety } from '../utilities/publication-safety.utility';
import {
  findSensitiveSpans,
  hashSensitiveValue,
  redactSensitive,
} from '../utilities/publication-sensitive-spans.utility';
import { PublicationLifecycleService } from './publication-lifecycle.service';

/**
 * The owner's two ways past a sensitive-details block (2026-11-29): hide only the flagged values,
 * or consent to publish the ones that may be consented to. A draft that had already passed the
 * review is approved at once; one never reviewed goes through the ordinary paid review, which only
 * a caller who may create Threads can start.
 */
@Injectable()
export class PublicationSafetyResolutionService {
  private readonly logger = new Logger(PublicationSafetyResolutionService.name);

  constructor(
    private readonly safety: PublicationSafetyRepository,
    private readonly lifecycle: PublicationLifecycleService,
    private readonly access: ThreadGenerationAccessService,
  ) {}

  async resolve(
    publicationId: string,
    ownerId: string,
    input: ResolvePublicationSafetyDto,
  ): Promise<PublicationSafetyResolutionResult> {
    const revision = await this.safety.findResolvableRevision(publicationId, ownerId);
    if (!revision) throw new NotFoundException('Publication not found');
    if (revision.safetyApproved) {
      throw this.refusal(
        'Nothing in this draft is blocked.',
        ThreadGenerationErrorCode.SAFETY_NOT_BLOCKED,
      );
    }
    const consented = await this.safety.findConsentHashes(publicationId, ownerId);
    const { markdown, consents } = this.plan(revision, input, consented);
    const allowed = new Set([...consented, ...consents.map(({ hash }) => hash)]);
    const urls = revision.citations.map(({ url }) => url);
    if (!evaluatePublicationSafety(markdown, urls, allowed).approved) {
      throw this.refusal(
        'Something flagged is in a source link. Edit the draft to remove it.',
        ThreadGenerationErrorCode.SAFETY_UNRESOLVABLE,
      );
    }
    this.logger.log(
      `safety resolution: publication=${publicationId} action=${input.action} consented=${String(consents.length)}`,
    );
    return this.apply(publicationId, ownerId, input, revision, markdown, consents);
  }

  /** The text the resolution produces, and the values it records as consented to. */
  private plan(
    revision: ResolvableRevision,
    input: ResolvePublicationSafetyDto,
    consented: ReadonlySet<string>,
  ): { markdown: string; consents: PublicationSafetyConsent[] } {
    const open = findSensitiveSpans(revision.markdown).filter(
      (span) => !(span.consentable && consented.has(hashSensitiveValue(span.value))),
    );
    if (input.action === 'REDACT') {
      return { markdown: redactSensitive(revision.markdown, open), consents: [] };
    }
    if (open.some((span) => !span.consentable)) {
      throw this.refusal(
        'A password, key, card or national id number can never be published. Hide it instead.',
        ThreadGenerationErrorCode.SAFETY_NOT_CONSENTABLE,
      );
    }
    const consentedAt = new Date().toISOString();
    return {
      markdown: revision.markdown,
      consents: open.map((span) => ({
        kind: span.kind,
        hash: hashSensitiveValue(span.value),
        consentedAt,
      })),
    };
  }

  private async apply(
    publicationId: string,
    ownerId: string,
    input: ResolvePublicationSafetyDto,
    revision: ResolvableRevision,
    markdown: string,
    consents: PublicationSafetyConsent[],
  ): Promise<PublicationSafetyResolutionResult> {
    const { judgeScore, criticScore } = revision;
    const passed =
      judgeScore !== null &&
      criticScore !== null &&
      judgeScore >= MIN_PUBLICATION_JUDGE_SCORE &&
      criticScore >= MIN_PUBLICATION_CRITIC_SCORE;
    if (!passed) {
      // A never-reviewed draft needs a paid review: ask before the consents are stored. A reviewed
      // draft below calls no model, so hiding or consenting stays open to every owner.
      await this.access.assertCanGenerate(ownerId);
      await this.safety.addConsents(publicationId, ownerId, consents);
      const { capMicroUsd, idempotencyKey, correlationId } = input;
      const edited = await this.lifecycle.editRevision(publicationId, ownerId, {
        markdown,
        citations: revision.citations,
        capMicroUsd,
        idempotencyKey,
        correlationId,
      });
      return {
        revisionId: edited.revisionId,
        status: edited.status,
        reviewJobId: edited.reviewJobId,
      };
    }
    const created = await this.safety.createResolvedRevision(publicationId, ownerId, {
      baseRevisionId: revision.id,
      content: {
        markdown,
        citations: revision.citations,
        ...(revision.gapsDisclosed ? { gapsDisclosed: true } : {}),
      },
      judgeScore,
      criticScore,
      idempotencyKey: input.idempotencyKey,
      consents,
    });
    if (!created) {
      throw new ConflictException('The draft changed meanwhile. Reload it and try again.');
    }
    await this.lifecycle.syncBoard(publicationId);
    return { revisionId: created.revisionId, status: 'READY_FOR_REVIEW', reviewJobId: null };
  }

  private refusal(message: string, code: ThreadGenerationErrorCode): ConflictException {
    return new ConflictException(codedErrorBody(message, code, HttpStatus.CONFLICT));
  }
}
