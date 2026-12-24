'use client';

import { HighlightTiktokPostRow } from '@/components/highlights/highlight-tiktok-post-row';
import { Button } from '@/components/ui/button';
import { useHighlightTiktokPosts } from '@/hooks/highlights/use-highlight-tiktok-posts';
import type { HighlightTiktokPostsProps } from '@/types/highlight-tiktok.types';

/** This job's TikTok posts. Nothing is shown until there is one. */
export function HighlightTiktokPosts({
  jobId,
  clips,
}: HighlightTiktokPostsProps): React.ReactElement | null {
  const list = useHighlightTiktokPosts(jobId);
  const { t } = list;
  if (list.posts.length === 0 && !list.isError) {
    return null;
  }
  return (
    <section aria-labelledby="highlight-tiktok-posts-title" className="flex flex-col gap-2">
      <h2 id="highlight-tiktok-posts-title" className="text-base font-semibold">
        {t('highlights.tiktok.postsTitle')}
      </h2>
      {list.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-destructive text-sm">{t('highlights.tiktok.postsError')}</p>
          <Button variant="outline" size="sm" onClick={list.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      <ul className="grid grid-cols-1 gap-2">
        {list.posts.map((post) => (
          <HighlightTiktokPostRow
            key={post.id}
            post={post}
            clipTitle={clips.find((clip) => clip.id === post.clipId)?.title ?? ''}
            locale={list.locale}
          />
        ))}
      </ul>
    </section>
  );
}
