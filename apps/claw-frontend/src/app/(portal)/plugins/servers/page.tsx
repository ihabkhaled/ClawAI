'use client';

import { Suspense } from 'react';

import { PluginOAuthReturnNotice } from '@/components/plugins/plugin-oauth-return-notice';
import { PluginServersPage } from '@/components/plugins/plugin-servers-page';

/** `useSearchParams` in the sign-in result hook needs a Suspense boundary above it. */
export default function PluginServersRoutePage(): React.ReactElement {
  return (
    <>
      <Suspense fallback={null}>
        <PluginOAuthReturnNotice />
      </Suspense>
      <PluginServersPage />
    </>
  );
}
