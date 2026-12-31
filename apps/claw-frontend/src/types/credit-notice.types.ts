/** What auth-service says about credit on the Free plan. `startDate` is YYYYMMDD; 0 = not set. */
export type CreditNotice = {
  charging: boolean;
  startDate: number;
};

/** `date` is set only while charging is off and the day is today or later. */
export type CreditNoticeView = {
  isCharging: boolean;
  date: Date | null;
};

export type FreeCreditNoticeProps = {
  notice: CreditNotice | null;
  isTrialEnded?: boolean;
};
