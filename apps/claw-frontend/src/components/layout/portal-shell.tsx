'use client';

import { CopyrightNotice } from '@/components/common/copyright-notice';
import { ErrorBoundary } from '@/components/common/error-boundary';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { FeedbackReporter } from '@/components/feedback/feedback-reporter';
import { HighlightResumePrompt } from '@/components/highlights/highlight-resume-prompt';
import { HighlightUploadWidget } from '@/components/highlights/highlight-upload-widget';
import { MobileBottomNav } from '@/components/layout/mobile-bottom-nav';
import { PasswordRotationBanner } from '@/components/layout/password-rotation-banner';
import { PortalContent } from '@/components/layout/portal-content';
import { Sidebar } from '@/components/layout/sidebar';
import { SkipToContent } from '@/components/layout/skip-to-content';
import { Topbar } from '@/components/layout/topbar';
import { TrialStatusBanner } from '@/components/layout/trial-status-banner';
import { TourHost } from '@/components/tour/tour-host';
import { TourOffer } from '@/components/tour/tour-offer';
import { ComponentSize } from '@/enums';
import { useAuthGuard } from '@/hooks/auth/use-auth-guard';
import { usePresenceHeartbeat } from '@/hooks/auth/use-presence-heartbeat';
import { useLayoutShortcuts } from '@/hooks/layout/use-layout-shortcuts';
import { usePreferenceBootstrap } from '@/hooks/settings/use-preference-bootstrap';
import { useTourProgressSync } from '@/hooks/tour/use-tour-progress-sync';
import { useTranslation } from '@/lib/i18n';

// Owns every hook, auth gate, and interactive shell element for the
// authenticated portal. Split out of (portal)/layout.tsx so that file can be
// a server component exporting `noindex` metadata — client components
// cannot export route metadata. This component's body is otherwise
// unchanged from the previous layout.tsx.
export function PortalShell({ children }: { children: React.ReactNode }): React.ReactElement {
  const { isReady } = useAuthGuard();
  const { t } = useTranslation();
  usePreferenceBootstrap();
  useLayoutShortcuts();
  useTourProgressSync();
  usePresenceHeartbeat();

  if (!isReady) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
        <LoadingSpinner size={ComponentSize.LG} label={t('auth.authenticating')} />
        <CopyrightNotice />
      </div>
    );
  }

  // overflow-clip, not overflow-hidden: a hidden box can still be scrolled by focus and
  // scrollIntoView, which slid the whole shell up and left a blank band under it. `relative` makes
  // the shell the containing block for absolutely positioned descendants (sr-only text, popper
  // anchors), so overflow-clip clips them instead of letting them stretch the document.
  return (
    <div className="bg-surface-shell relative flex h-dvh overflow-clip">
      {/* Skip-to-content link — visually hidden until focused (Tab from URL
       * bar). MUST be the first focusable element in the layout per WCAG
       * 2.4.1 (Bypass Blocks). */}
      <SkipToContent />
      <Sidebar />
      <div
        className={[
          // `min-w-0`: overflow-clip does not zero a flex item's automatic minimum width, so one
          // wide child (a toolbar, a chart, a table) stretched the whole column, and the top bar
          // with it, past the screen edge on a phone.
          'flex min-w-0 flex-1 flex-col overflow-clip',
          // On phones, reserve space for the fixed MobileBottomNav AT THE
          // COLUMN LEVEL (outside the scrollable area). Putting this clearance
          // on <main>'s padding-bottom let users scroll into a dead band of
          // pure padding past their content. Margin-bottom here shrinks the
          // column instead, so the scroll container's bottom edge ALWAYS
          // matches the last rendered child.
          //
          // Cleared on `nav-rail:` — the exact condition under which
          // MobileBottomNav stops rendering. Under `md:mb-0` a tablet kept a
          // 4rem hole at the bottom of every page for a nav bar that `md:hidden`
          // had already removed.
          'nav-rail:mb-0 mb-[calc(var(--mobile-bottom-nav-height)+env(safe-area-inset-bottom))]',
        ].join(' ')}
      >
        <Topbar />
        <PasswordRotationBanner />
        <TrialStatusBanner />
        <main
          id="main-content"
          tabIndex={-1}
          className="short-viewport:p-3 flex-1 overflow-y-auto p-3 focus-visible:outline-none sm:p-6"
        >
          <ErrorBoundary>
            <PortalContent>{children}</PortalContent>
          </ErrorBoundary>
        </main>
        {/* Printing hides the side bar and the top bar, which carry the notice on screen. */}
        <CopyrightNotice className="hidden print:block" />
      </div>
      <MobileBottomNav />
      <FeedbackReporter />
      <HighlightUploadWidget />
      <HighlightResumePrompt />
      <TourHost />
      <TourOffer />
    </div>
  );
}
