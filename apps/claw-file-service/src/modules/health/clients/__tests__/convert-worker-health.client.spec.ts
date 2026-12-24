import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { StoredSettingRow } from '@claw/shared-settings';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { ConvertWorkerHealthClient } from '../convert-worker-health.client';

const state = vi.hoisted(() => ({ url: '' }));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ CONVERT_WORKER_URL: state.url }) },
}));
vi.mock('../../constants/convert-worker-health.constants', () => ({
  CONVERT_WORKER_PING_TIMEOUT_MS: 150,
}));

let server: Server;
let asked: string[] = [];
let answer: number | null = 200;

beforeEach(async () => {
  asked = [];
  answer = 200;
  server = createServer((request, response) => {
    asked.push(`${String(request.method)} ${String(request.url)}`);
    if (answer !== null) {
      response.writeHead(answer).end('{"status":"ok"}');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  state.url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const ping = async (rows: StoredSettingRow[] = []): Promise<boolean | null> =>
  new ConvertWorkerHealthClient(await createLoadedSettingsReader(async () => rows)).ping();

describe('ConvertWorkerHealthClient', () => {
  it('is up when the worker answers its health route', async () => {
    expect(await ping()).toBe(true);
    expect(asked).toEqual(['GET /api/v1/health']);
  });

  it('is down for an error answer, a worker that says nothing, no worker and a broken address', async () => {
    answer = 503;
    expect(await ping()).toBe(false);
    answer = null;
    expect(await ping()).toBe(false);
    state.url = 'http://127.0.0.1:1';
    expect(await ping()).toBe(false);
    state.url = 'not a url';
    expect(await ping()).toBe(false);
  });

  it('asks nobody while an admin has conversions switched off', async () => {
    expect(await ping([storedRow('convert.enabled', 'false')])).toBeNull();
    expect(asked).toEqual([]);
  });
});
