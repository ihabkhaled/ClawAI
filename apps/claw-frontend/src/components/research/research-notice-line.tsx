import type { ResearchNoticeLineProps } from '@/types/research-notice.types';

/** A translated research sentence, then the address it is about, always left to right. */
export function ResearchNoticeLine({ text, detail }: ResearchNoticeLineProps): React.ReactElement {
  return (
    <>
      {text}
      {detail !== null ? (
        <>
          {' '}
          <bdi dir="ltr">{detail}</bdi>
        </>
      ) : null}
    </>
  );
}
