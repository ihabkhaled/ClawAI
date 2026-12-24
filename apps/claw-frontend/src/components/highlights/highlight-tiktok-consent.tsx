import { Fragment } from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import { HIGHLIGHT_TIKTOK_CONSENT_LINKS } from '@/constants/highlight-tiktok.constants';
import type { HighlightTiktokConsentProps } from '@/types/highlight-tiktok.types';
import { splitHighlightText } from '@/utilities/highlight-tiktok.utility';

/**
 * TikTok's declaration, with its links. The links sit outside the checkbox's label, so opening one
 * never ticks the box.
 */
export function HighlightTiktokConsent({
  id,
  branded,
  checked,
  onChange,
  t,
}: HighlightTiktokConsentProps): React.ReactElement {
  const sentence = t(
    branded ? 'highlights.tiktok.consentBranded' : 'highlights.tiktok.consentMusic',
  );
  return (
    <div className="flex items-start gap-2">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
        aria-labelledby={`${id}-text`}
      />
      <p id={`${id}-text`} className="text-sm">
        {splitHighlightText(sentence).map((part) => {
          const link = HIGHLIGHT_TIKTOK_CONSENT_LINKS.get(part.name ?? '');
          return link === undefined ? (
            <Fragment key={part.text}>{part.text}</Fragment>
          ) : (
            <a
              key={part.text}
              className="underline"
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t(link.labelKey)}
            </a>
          );
        })}
      </p>
    </div>
  );
}
