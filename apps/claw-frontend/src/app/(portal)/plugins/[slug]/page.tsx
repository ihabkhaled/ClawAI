'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';

import { PluginDetailPage } from '@/components/plugins/plugin-detail-page';
import { PluginOAuthReturnNotice } from '@/components/plugins/plugin-oauth-return-notice';
import { decodePathSegment } from '@/utilities/observability-url.utility';

export default function PluginDetailRoutePage() {
  const params = useParams<{ slug: string }>();
  return (
    <>
      <Suspense fallback={null}>
        <PluginOAuthReturnNotice />
      </Suspense>
      <PluginDetailPage slug={decodePathSegment(params.slug)} />
    </>
  );
}
