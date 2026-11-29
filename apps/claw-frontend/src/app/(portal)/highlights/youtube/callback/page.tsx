import { Suspense } from 'react';

import { YoutubeCallbackView } from '@/components/highlights/youtube-callback-view';

/** Google redirects here after consent. The view reads the query, so it needs a Suspense boundary. */
export default function HighlightsYoutubeCallbackPage(): React.ReactElement {
  return (
    <Suspense fallback={null}>
      <YoutubeCallbackView />
    </Suspense>
  );
}
