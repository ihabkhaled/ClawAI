import { MessageSquareOff } from 'lucide-react';
import Link from 'next/link';

import { EmptyState } from '@/components/common/empty-state';
import { Button } from '@/components/ui/button';
import { EmptyStateVariant } from '@/enums/empty-state-variant.enum';
import type { ChatThreadNotFoundProps } from '@/types';

/** A chat that was deleted, never existed, or is not this person's. No composer: nothing could be sent. */
export function ChatThreadNotFound({
  title,
  description,
  backHref,
  backLabel,
}: ChatThreadNotFoundProps): React.ReactElement {
  return (
    <EmptyState
      icon={MessageSquareOff}
      title={title}
      description={description}
      variant={EmptyStateVariant.Page}
      action={
        <Button asChild>
          <Link href={backHref}>{backLabel}</Link>
        </Button>
      }
    />
  );
}
