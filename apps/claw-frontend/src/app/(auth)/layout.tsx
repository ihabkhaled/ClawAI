import type { Metadata } from 'next';

import { CopyrightNotice } from '@/components/common/copyright-notice';
import { SignedInDictionary } from '@/components/common/signed-in-dictionary';

// Login/registration are never indexable — they carry no unique public
// content and must not appear in search results. See src/middleware.ts for
// the matching X-Robots-Tag header enforcement.
export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <SignedInDictionary>
      <div className="relative min-h-dvh">
        {children}
        <footer className="safe-bottom px-4 py-3 text-center">
          <CopyrightNotice />
        </footer>
      </div>
    </SignedInDictionary>
  );
}
