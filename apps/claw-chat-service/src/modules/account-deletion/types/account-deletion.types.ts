export type AccountDeletionCounts = {
  shares: number;
  shareMessages: number;
  shareAssets: number;
  threads: number;
  messages: number;
  attachments: number;
  deliveryRecords: number;
  receipts: number;
  turnCharges: number;
  promptTemplates: number;
  dailyUsage: number;
  settingsActors: number;
  cacheKeys: number;
};

export type ShareBatch = {
  shareIds: string[];
  storedFileIds: string[];
};

export type ShareDeletionCounts = {
  shares: number;
  messages: number;
  assets: number;
};

export type MessageBatchCounts = {
  messages: number;
  attachments: number;
  deliveryRecords: number;
  receipts: number;
  turnCharges: number;
};
