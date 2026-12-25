import { CopyrightNotice } from '@/components/common/copyright-notice';
import { SignedInDictionary } from '@/components/common/signed-in-dictionary';

/** The payment popup has no header or side navigation, so the notice closes its column. */
export default function PaymentLayout({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <SignedInDictionary>
      <div className="flex min-h-dvh flex-col">
        {children}
        <footer className="bg-background px-4 pb-3 text-center">
          <CopyrightNotice />
        </footer>
      </div>
    </SignedInDictionary>
  );
}
