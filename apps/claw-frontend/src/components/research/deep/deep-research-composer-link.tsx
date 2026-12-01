'use client';

import { Telescope } from 'lucide-react';
import Link from 'next/link';

import {
  COMPOSER_PLUS_ITEM_ATTRIBUTE,
  COMPOSER_PLUS_OPTION_CLASS,
} from '@/constants/composer-plus-menu.constants';
import { ROUTES } from '@/constants/routes.constants';
import { useDeepResearchComposerLink } from '@/hooks/research/use-deep-research-composer-link';

/** A link from the composer's web research panel to background research. */
export function DeepResearchComposerLink(): React.ReactElement | null {
  const link = useDeepResearchComposerLink();
  if (!link.visible) {
    return null;
  }
  return (
    <Link
      href={ROUTES.DEEP_RESEARCH}
      data-testid="composer-deep-research-link"
      className={`${COMPOSER_PLUS_OPTION_CLASS} hover:bg-accent flex items-center gap-2 rounded text-sm font-medium`}
      {...{ [COMPOSER_PLUS_ITEM_ATTRIBUTE]: '' }}
    >
      <Telescope className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{link.label}</span>
    </Link>
  );
}
