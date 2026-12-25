import type { Metadata } from 'next';

import { AuthAppVersion } from '@/components/auth/auth-app-version';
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
        <footer className="px-4 text-center">
          <CopyrightNotice />
          <AuthAppVersion />
        </footer>
      </div>
    </SignedInDictionary>
  );
}
