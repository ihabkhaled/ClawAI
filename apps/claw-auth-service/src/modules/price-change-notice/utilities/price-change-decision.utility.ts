import type {
  NoticeCandidate,
  NoticePriceVersion,
  PriceChange,
} from '../types/price-change-notice.types';

/**
 * A change worth a mail: the same term costs more now than this user paid, and an administrator published
 * that price after the one they paid. Anything unknown is no mail.
 */
export function decidePriceChange(
  candidate: NoticeCandidate,
  paid: NoticePriceVersion | null,
  onSale: NoticePriceVersion | null,
): PriceChange | null {
  if (paid === null || !onSale?.createdByUserId) {
    return null;
  }
  const rises =
    onSale.id !== candidate.pinned.id &&
    onSale.currency === paid.currency &&
    onSale.amountMinor > paid.amountMinor &&
    onSale.createdAt.getTime() > paid.createdAt.getTime();
  return rises ? { oldPrice: paid, newPrice: onSale } : null;
}
