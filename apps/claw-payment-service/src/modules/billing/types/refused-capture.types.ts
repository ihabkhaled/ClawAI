export type RecordRefusedCaptureInput = {
  userId: string;
  checkoutSessionId: string;
  gateway: string;
  amountMinor: number;
  currency: string;
  providerTransactionId: string;
  providerOrderId: string | null;
  failureCode: string;
};
