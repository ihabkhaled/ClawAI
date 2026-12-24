'use client';

import { Suspense } from 'react';

import { PluginConnectionsPage } from '@/components/plugins/plugin-connections-page';
import { PluginOAuthReturnNotice } from '@/components/plugins/plugin-oauth-return-notice';

/** The sign-in result notice reads the address, so a Suspense boundary sits above it. */
export default function PluginConnectionsRoutePage() {
  return (
    <Suspense fallback={null}>
      <PluginOAuthReturnNotice />
      <PluginConnectionsPage />
    </Suspense>
  );
}
