'use client';

import { Suspense } from 'react';

import { PluginConnectedLanding } from '@/components/plugins/plugin-connected-landing';

/** `useSearchParams` in the landing hook needs a Suspense boundary above it. */
export default function PluginConnectedRoutePage() {
  return (
    <Suspense fallback={null}>
      <PluginConnectedLanding />
    </Suspense>
  );
}
