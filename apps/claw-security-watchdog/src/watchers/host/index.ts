import { MongoLoginBaselineStore } from './login-baseline';
import { HostWatcher } from './watcher';

const singleton: { watcher: HostWatcher | null } = { watcher: null };

/** Starts the host-health watcher (reads `host.json` from the host collector directory). */
export function start(): void {
  singleton.watcher ??= new HostWatcher({ loginBaseline: new MongoLoginBaselineStore() });
  singleton.watcher.start();
}

export function stop(): void {
  singleton.watcher?.stop();
}

export { HostWatcher, type HostWatcherDeps } from './watcher';
export { loadHostWatcherConfig, type HostWatcherConfig } from './config';
export { parseHostSnapshot } from './parse';
export * from './detectors';
export type { HostFinding, HostSnapshot } from './types';
