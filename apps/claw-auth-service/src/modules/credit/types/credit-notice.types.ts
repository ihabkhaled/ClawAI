/** What the public pages say about credit on the Free plan. `startDate` is YYYYMMDD; 0 = not set. */
export interface CreditNoticeView {
  charging: boolean;
  startDate: number;
}
