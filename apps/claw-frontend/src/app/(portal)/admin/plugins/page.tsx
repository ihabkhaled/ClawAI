'use client';

import { Suspense } from 'react';

import { AdminPluginsPage } from '@/components/admin/plugins/admin-plugins-page';

/** The tab comes from the address (`?tab=`), so a Suspense boundary sits above it. */
export default function AdminPluginsRoutePage(): React.ReactElement {
  return (
    <Suspense fallback={null}>
      <AdminPluginsPage />
    </Suspense>
  );
}
