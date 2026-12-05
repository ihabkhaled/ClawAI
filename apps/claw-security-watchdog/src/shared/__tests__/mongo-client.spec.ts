import { beforeEach, describe, expect, it, vi } from 'vitest';

const connectMock = vi.fn<() => Promise<void>>();
const closeMock = vi.fn<() => Promise<void>>();
const collectionMock = vi.fn((name: string) => ({ collectionName: name }));
const dbMock = vi.fn((name: string) => ({ collection: collectionMock, databaseName: name }));

vi.mock('mongodb', () => {
  class MongoClient {
    public readonly uri: string;
    public readonly options: unknown;
    public connect = connectMock;
    public close = closeMock;
    public db = dbMock;

    constructor(uri: string, options: unknown) {
      this.uri = uri;
      this.options = options;
    }
  }
  return { MongoClient };
});

const TEST_MONGO_URI = 'mongodb://watchdog:pw@mongo-watchdog:27017';

describe('mongo-client', () => {
  beforeEach(() => {
    vi.resetModules();
    connectMock.mockReset();
    closeMock.mockReset();
    collectionMock.mockClear();
    dbMock.mockClear();
    delete process.env['WATCHDOG_MONGO_URI'];
    delete process.env['WATCHDOG_MONGO_DB'];
  });

  it('rejects, never throws synchronously, when WATCHDOG_MONGO_URI is not set', async () => {
    const { getMongoClient } = await import('../mongo-client.js');
    await expect(getMongoClient()).rejects.toThrow('WATCHDOG_MONGO_URI is not set');
  });

  it('connects lazily on first use and reuses the same client afterwards', async () => {
    process.env['WATCHDOG_MONGO_URI'] = TEST_MONGO_URI;
    connectMock.mockResolvedValue(undefined);
    const { getMongoClient } = await import('../mongo-client.js');

    const firstClient = await getMongoClient();
    const secondClient = await getMongoClient();

    expect(firstClient).toBe(secondClient);
    expect(connectMock).toHaveBeenCalledTimes(1);
  });

  it('does not cache a failed connect attempt, so the next call retries instead of staying broken', async () => {
    process.env['WATCHDOG_MONGO_URI'] = TEST_MONGO_URI;
    connectMock.mockRejectedValueOnce(new Error('ECONNREFUSED')).mockResolvedValueOnce(undefined);
    const { getMongoClient } = await import('../mongo-client.js');

    await expect(getMongoClient()).rejects.toThrow('ECONNREFUSED');
    await expect(getMongoClient()).resolves.toBeDefined();
    expect(connectMock).toHaveBeenCalledTimes(2);
  });

  it('getDatabase defaults to the service-owned database name', async () => {
    process.env['WATCHDOG_MONGO_URI'] = TEST_MONGO_URI;
    connectMock.mockResolvedValue(undefined);
    const { getDatabase } = await import('../mongo-client.js');

    await getDatabase();

    expect(dbMock).toHaveBeenCalledWith('claw_security_watchdog');
  });

  it('getDatabase honors a WATCHDOG_MONGO_DB override', async () => {
    process.env['WATCHDOG_MONGO_URI'] = TEST_MONGO_URI;
    process.env['WATCHDOG_MONGO_DB'] = 'custom_watchdog_db';
    connectMock.mockResolvedValue(undefined);
    const { getDatabase } = await import('../mongo-client.js');

    await getDatabase();

    expect(dbMock).toHaveBeenCalledWith('custom_watchdog_db');
  });

  it('exposes the three collection getters against the three named collections', async () => {
    process.env['WATCHDOG_MONGO_URI'] = TEST_MONGO_URI;
    connectMock.mockResolvedValue(undefined);
    const {
      getWatchdogEventsCollection,
      getWatchdogFindingsCollection,
      getWatchdogActionsCollection,
      WATCHDOG_EVENTS_COLLECTION,
      WATCHDOG_FINDINGS_COLLECTION,
      WATCHDOG_ACTIONS_COLLECTION,
    } = await import('../mongo-client.js');

    await getWatchdogEventsCollection();
    await getWatchdogFindingsCollection();
    await getWatchdogActionsCollection();

    expect(collectionMock).toHaveBeenNthCalledWith(1, WATCHDOG_EVENTS_COLLECTION);
    expect(collectionMock).toHaveBeenNthCalledWith(2, WATCHDOG_FINDINGS_COLLECTION);
    expect(collectionMock).toHaveBeenNthCalledWith(3, WATCHDOG_ACTIONS_COLLECTION);
  });

  it('closeMongoConnection is a no-op when nothing ever connected', async () => {
    const { closeMongoConnection } = await import('../mongo-client.js');
    await expect(closeMongoConnection()).resolves.toBeUndefined();
    expect(closeMock).not.toHaveBeenCalled();
  });

  it('closeMongoConnection closes a connected client and clears the cache', async () => {
    process.env['WATCHDOG_MONGO_URI'] = TEST_MONGO_URI;
    connectMock.mockResolvedValue(undefined);
    const { getMongoClient, closeMongoConnection } = await import('../mongo-client.js');

    await getMongoClient();
    await closeMongoConnection();

    expect(closeMock).toHaveBeenCalledTimes(1);
  });
});
