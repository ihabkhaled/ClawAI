'use client';

import { Loader2 } from 'lucide-react';
import Link from 'next/link';

import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { HIGHLIGHTS_PANEL_PARAM, HIGHLIGHTS_YOUTUBE_PANEL } from '@/constants/highlight.constants';
import { ROUTES } from '@/constants/routes.constants';
import { HighlightOauthCallbackState } from '@/enums/highlight.enum';
import { useYoutubeCallback } from '@/hooks/highlights/use-youtube-callback';

/** What happened after Google sent the user back. The code is never shown or stored. */
export function YoutubeCallbackView(): React.ReactElement {
  const { t, state, channelTitle, errorMessage } = useYoutubeCallback();
  return (
    <div className="flex flex-col gap-6 p-4 md:p-6">
      <PageHeader title={t('highlights.youtube.callbackTitle')} />
      <div role="status" aria-live="polite" className="flex flex-col gap-2 text-sm">
        {state === HighlightOauthCallbackState.WORKING ? (
          <p className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            {t('highlights.youtube.callbackWorking')}
          </p>
        ) : null}
        {state === HighlightOauthCallbackState.CONNECTED ? (
          <p>{t('highlights.youtube.callbackConnected', { channel: channelTitle })}</p>
        ) : null}
        {state === HighlightOauthCallbackState.DENIED ? (
          <p>{t('highlights.youtube.callbackDenied')}</p>
        ) : null}
        {state === HighlightOauthCallbackState.INVALID ? (
          <p className="text-destructive">{t('highlights.youtube.callbackInvalid')}</p>
        ) : null}
        {state === HighlightOauthCallbackState.FAILED ? (
          <p className="text-destructive">{errorMessage}</p>
        ) : null}
      </div>
      <Button asChild className="self-start">
        <Link href={`${ROUTES.HIGHLIGHTS}?${HIGHLIGHTS_PANEL_PARAM}=${HIGHLIGHTS_YOUTUBE_PANEL}`}>
          {t('highlights.youtube.callbackBack')}
        </Link>
      </Button>
    </div>
  );
}
