export type PaidTimeHolder = {
  currentPeriodEnd: Date;
  encryptedGatewaySubscriptionId: string | null;
  gatewaySubscriptionLookupHash: string | null;
};
