import { Suspense } from 'react';

import { TiktokCallbackView } from '@/components/highlights/tiktok-callback-view';

/** TikTok redirects here after consent. The view reads the query, so it needs a Suspense boundary. */
export default function HighlightsTiktokCallbackPage(): React.ReactElement {
  return (
    <Suspense fallback={null}>
      <TiktokCallbackView />
    </Suspense>
  );
}
