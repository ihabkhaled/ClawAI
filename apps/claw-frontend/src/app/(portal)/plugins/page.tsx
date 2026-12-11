'use client';

import { Suspense } from 'react';

import { PluginOAuthReturnNotice } from '@/components/plugins/plugin-oauth-return-notice';
import { PluginsPage } from '@/components/plugins/plugins-page';

/** `useSearchParams` in the Discover and sign-in result hooks needs a Suspense boundary above it. */
export default function PluginsRoutePage() {
  return (
    <Suspense fallback={null}>
      <PluginOAuthReturnNotice />
      <PluginsPage />
    </Suspense>
  );
}
