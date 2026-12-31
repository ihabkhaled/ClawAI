import type { Metadata } from 'next';

import { CopyrightNotice } from '@/components/common/copyright-notice';
import { SignedInDictionary } from '@/components/common/signed-in-dictionary';

// A private link: no index, no snippet, no referrer, and a generic title with no preview card.
export const metadata: Metadata = {
  title: 'ClawAI',
  robots: { index: false, follow: false, nosnippet: true, noarchive: true },
  referrer: 'no-referrer',
  openGraph: null,
  twitter: null,
  alternates: null,
  description: null,
};

export default function SharesLayout({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  // The root holds only the marketing words; this page needs its own.
  return (
    <SignedInDictionary>
      <div className="flex min-h-dvh flex-col">
        <div className="flex-1">{children}</div>
        <footer className="bg-background px-4 pb-3 text-center">
          <CopyrightNotice />
        </footer>
      </div>
    </SignedInDictionary>
  );
}
