'use client';

import { CopyrightNotice } from '@/components/common/copyright-notice';
import { RouteErrorBoundary } from '@/components/common/route-error-boundary';
import type { RouteErrorBoundaryProps } from '@/types';

/** An error on a public or sign-in page replaces that page's header and footer, so it says it here. */
export default function RootSegmentError(props: RouteErrorBoundaryProps): React.ReactElement {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-4 text-center">
      <RouteErrorBoundary {...props} />
      <CopyrightNotice />
    </div>
  );
}
