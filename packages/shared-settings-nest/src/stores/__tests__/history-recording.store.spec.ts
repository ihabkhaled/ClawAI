import { SettingChangeAction, type SettingHistoryWrite } from '@claw/shared-settings';

import { InMemorySettingsRepository } from '../../__tests__/support/in-memory-settings-repository.helper';
import { HistoryRecordingStore } from '../history-recording.store';

const ENTRY: SettingHistoryWrite = {
  key: 'demo.limit',
  action: SettingChangeAction.Update,
  version: 2,
  oldValue: '10',
  newValue: '20',
  reason: 'raise',
  actor: 'admin-1',
};

describe('HistoryRecordingStore', () => {
  it('delegates reads to the wrapped store', async () => {
    const inner = new InMemorySettingsRepository();
    await inner.transaction((tx) => tx.appendHistory(ENTRY));
    const store = new HistoryRecordingStore(inner);

    await expect(store.list()).resolves.toEqual([]);
    await expect(store.find('demo.limit')).resolves.toBeNull();
    await expect(store.history('demo.limit', 5)).resolves.toHaveLength(1);
  });

  it('remembers the history row a transaction wrote, and still writes it', async () => {
    const inner = new InMemorySettingsRepository();
    const store = new HistoryRecordingStore(inner);
    expect(store.recorded()).toBeNull();

    await store.transaction((tx) => tx.appendHistory(ENTRY));

    expect(store.recorded()).toEqual(ENTRY);
    expect(inner.written).toEqual([ENTRY]);
  });

  it('records nothing for a transaction that wrote no history row', async () => {
    const store = new HistoryRecordingStore(new InMemorySettingsRepository());
    await store.transaction(async () => 'no write');
    expect(store.recorded()).toBeNull();
  });

  it('forgets an earlier transaction when a new one starts', async () => {
    const store = new HistoryRecordingStore(new InMemorySettingsRepository());
    await store.transaction((tx) => tx.appendHistory(ENTRY));
    await store.transaction(async () => {});
    expect(store.recorded()).toBeNull();
  });

  it('passes the transaction result through and keeps the other transaction methods working', async () => {
    const store = new HistoryRecordingStore(new InMemorySettingsRepository());
    const result = await store.transaction(async (tx) => (await tx.list()).length);
    expect(result).toBe(0);
  });
});
