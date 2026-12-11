/**
 * Barrel export for the watchdog's self-protection module. See `types.ts`
 * for the design rationale (no second server; external heartbeat checker +
 * signed/hashed log chain + self-throttle + self-fail2ban).
 */

export * from './types';
export * from './config';
export * from './hash-chain';
export * from './chain-ledger';
export * from './chain-writer';
export * from './chain-verifier';
export * from './chain-logging';
export * from './watcher-heartbeats';
export * from './watcher-domains.constants';
export * from './watcher-reporter';
export * from './self-throttle';
export * from './self-fail2ban';
export * from './silencing-detection';
export * from './heartbeat-endpoint';
export * from './client-address';
export * from './runtime';
