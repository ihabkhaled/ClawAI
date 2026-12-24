'use client';

import { COPYRIGHT_RIGHTS_RESERVED_EN } from '@claw/shared-constants';

import { CopyrightNoticeLink } from '@/components/common/copyright-notice-link';
import { Button } from '@/components/ui/button';
import { GLOBAL_ERROR_RETRY_LABEL, GLOBAL_ERROR_TITLE } from '@/constants/global-error.constants';
import type { RouteErrorBoundaryProps } from '@/types';

import './globals.css';

/** The root layout itself failed, so there is no language provider: English, and its own <html>. */
export default function GlobalError({ reset }: RouteErrorBoundaryProps): React.ReactElement {
  return (
    <html lang="en">
      <body className="font-sans antialiased">
        <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-4 text-center">
          <h1 className="text-2xl font-bold">{GLOBAL_ERROR_TITLE}</h1>
          <Button type="button" onClick={reset}>
            {GLOBAL_ERROR_RETRY_LABEL}
          </Button>
          <CopyrightNoticeLink rightsLabel={COPYRIGHT_RIGHTS_RESERVED_EN} />
        </main>
      </body>
    </html>
  );
}
