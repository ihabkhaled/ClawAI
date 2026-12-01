import {
  HighlightAgreement,
  HighlightBoundaryQuality,
  HighlightVerificationStatus,
} from '@claw/shared-types';

import { Badge } from '@/components/ui/badge';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import type { HighlightClipSectionProps } from '@/types/highlight-component.types';
import {
  formatHighlightTime,
  highlightEnumKey,
  highlightModelName,
} from '@/utilities/highlight-format.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/** Why this moment was chosen. Every sentence here is model text and is rendered as plain text. */
export function HighlightClipWhy({
  clip,
  t,
}: HighlightClipSectionProps): React.ReactElement | null {
  const why = clip.explanation;
  if (why === null) {
    return null;
  }
  return (
    <details className="text-sm">
      <summary className="touch:min-h-11 cursor-pointer font-medium">
        {t('highlights.clips.why')}
      </summary>
      <div className="mt-2 flex flex-col gap-3">
        <p
          lang={clip.language}
          dir={resolveTextDirection(why.reason)}
          className="text-start break-words"
        >
          {why.reason}
        </p>
        <div className="flex flex-wrap gap-2">
          <Badge variant="outline">
            {t('highlights.clips.proposedBy', { count: why.proposedBy, total: why.jurorCount })}
          </Badge>
          {why.agreement === HighlightAgreement.HIGH ? (
            <Badge variant="success">{t('highlights.clips.agreementHigh')}</Badge>
          ) : null}
          {why.agreement === HighlightAgreement.MIXED ? (
            <Badge variant="warning">{t('highlights.clips.agreementMixed')}</Badge>
          ) : null}
          {why.boundary === HighlightBoundaryQuality.HARD ? (
            <Badge variant="warning">{t('highlights.clips.boundaryHard')}</Badge>
          ) : null}
          {why.verification === HighlightVerificationStatus.DISPUTED ? (
            <Badge variant="warning">{t('highlights.clips.framesDisputed')}</Badge>
          ) : null}
          {why.verification === HighlightVerificationStatus.UNAVAILABLE ? (
            <Badge variant="outline">{t('highlights.clips.framesUnchecked')}</Badge>
          ) : null}
          {why.flags.map((flag) => (
            <Badge key={flag} variant="warning">
              {t(highlightEnumKey(HighlightEnumSection.FLAGS, flag))}
            </Badge>
          ))}
        </div>
        {why.votes.length === 0 ? null : (
          <div className="space-y-1">
            <p className="text-muted-foreground text-xs font-semibold">
              {t('highlights.clips.whyVotes')}
            </p>
            <ul className="space-y-2">
              {why.votes.map((vote) => (
                <li key={vote.position}>
                  <p className="flex justify-between gap-2">
                    <bdi className="truncate">{highlightModelName(vote.model)}</bdi>
                    <bdi dir="ltr" className="font-semibold">
                      {`${String(vote.score)}/100`}
                    </bdi>
                  </p>
                  {vote.comment === null ? null : (
                    <p
                      lang={clip.language}
                      dir={resolveTextDirection(vote.comment)}
                      className="text-muted-foreground text-start text-xs break-words"
                    >
                      {vote.comment}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {why.evidence.length === 0 ? null : (
          <div className="space-y-1">
            <p className="text-muted-foreground text-xs font-semibold">
              {t('highlights.clips.whyEvidence')}
            </p>
            <ul className="space-y-1 text-xs">
              {why.evidence.map((item) => (
                <li key={`${String(item.atMs)}-${item.note ?? ''}`} className="flex gap-2">
                  <bdi dir="ltr" className="shrink-0 font-mono">
                    {formatHighlightTime(item.atMs)}
                  </bdi>
                  {item.note === null ? null : (
                    <span dir={resolveTextDirection(item.note)} className="break-words">
                      {item.note}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </details>
  );
}
