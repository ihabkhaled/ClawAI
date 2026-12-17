import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RESEARCH_WORKER_HEARTBEAT_MS } from '../../common/constants/research-worker.constants';
import { DeepResearchSettingsService } from '../../modules/deep-research/services/deep-research-settings.service';
import { DeepJobWorkerManager } from '../../modules/deep-research/managers/deep-job-worker.manager';
import { bootstrapResearchApi } from '../research-api.bootstrap';
import { bootstrapResearchWorker } from '../research-worker.bootstrap';

const mocks = vi.hoisted(() => {
  const app = {
    get: vi.fn(),
    useLogger: vi.fn(),
    enableShutdownHooks: vi.fn(),
    use: vi.fn(),
    setGlobalPrefix: vi.fn(),
    enableCors: vi.fn(),
    listen: vi.fn(async () => {}),
  };
  return {
    app,
    create: vi.fn(async () => app),
    createContext: vi.fn(async () => app),
    fs: { utimesSync: vi.fn(), writeFileSync: vi.fn() },
    setupLogger: vi.fn(),
  };
});

vi.mock('@nestjs/core', () => ({
  NestFactory: { create: mocks.create, createApplicationContext: mocks.createContext },
}));
vi.mock('nestjs-pino', () => ({ Logger: class Logger {} }));
vi.mock('helmet', () => ({ default: () => 'helmet' }));
vi.mock('@claw/shared-utilities', () => ({ resolveHttpsOptions: () => {} }));
vi.mock('@claw/shared-rabbitmq', () => ({
  RabbitMQService: class RabbitMQService {},
  RabbitMQLoggerService: class RabbitMQLoggerService {
    setRabbitMQ = mocks.setupLogger;
  },
}));
vi.mock('../../modules/deep-research/managers/deep-job-worker.manager', () => ({
  DeepJobWorkerManager: class FakeWorkerManager {},
}));
vi.mock('../app.module', () => ({ AppModule: class AppModule {} }));
vi.mock('../config/app.config', () => ({
  AppConfig: { get: () => ({ RESEARCH_PORT: 3999 }) },
}));
vi.mock('../utilities/body-parser.utility', () => ({ configureBodyParser: vi.fn() }));
vi.mock('node:fs', () => mocks.fs);

describe('bootstrapResearchApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.app.get.mockReturnValue({});
  });

  afterEach(() => {
    delete process.env['PORT'];
    delete process.env['CORS_ORIGINS'];
    delete process.env['CLAW_HOSTNAME'];
  });

  it('listens on the configured port with shutdown hooks, a global prefix and the default origins', async () => {
    await bootstrapResearchApi();
    expect(mocks.app.enableShutdownHooks).toHaveBeenCalledWith(['SIGTERM', 'SIGINT']);
    expect(mocks.app.setGlobalPrefix).toHaveBeenCalledWith('api/v1');
    expect(mocks.app.enableCors).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: ['https://claw.local', 'https://claw.local:3000'],
        credentials: true,
      }),
    );
    expect(mocks.app.listen).toHaveBeenCalledWith(3999);
    expect(mocks.setupLogger).toHaveBeenCalledWith(expect.anything(), 'research-service');
  });

  it('takes the port, the host name and the origins from the environment', async () => {
    process.env['PORT'] = '4100';
    process.env['CORS_ORIGINS'] = 'https://a.example,https://b.example';
    await bootstrapResearchApi();
    expect(mocks.app.listen).toHaveBeenCalledWith('4100');
    expect(mocks.app.enableCors).toHaveBeenCalledWith(
      expect.objectContaining({ origin: ['https://a.example', 'https://b.example'] }),
    );
  });

  it('carries on with the plain logger when RabbitMQ is not available', async () => {
    mocks.app.get.mockImplementation((token: { name?: string }) => {
      if (token?.name === 'RabbitMQService') {
        throw new Error('no rabbit');
      }
      return {};
    });
    await expect(bootstrapResearchApi()).resolves.toBeUndefined();
    expect(mocks.app.listen).toHaveBeenCalled();
  });
});

describe('bootstrapResearchWorker', () => {
  const worker = { isTicking: vi.fn(() => true) };
  const settings = { markWorkerSeen: vi.fn(async () => {}) };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    worker.isTicking.mockReturnValue(true);
    mocks.app.get.mockImplementation((token: unknown) => {
      if (token === DeepJobWorkerManager) {
        return worker;
      }
      return token === DeepResearchSettingsService ? settings : {};
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts an application context with no server, shutdown hooks and a heartbeat that repeats', async () => {
    await bootstrapResearchWorker();
    expect(mocks.createContext).toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.app.listen).not.toHaveBeenCalled();
    expect(mocks.app.enableShutdownHooks).toHaveBeenCalledWith(['SIGTERM', 'SIGINT']);
    expect(mocks.fs.utimesSync).toHaveBeenCalledTimes(1);
    expect(mocks.fs.utimesSync.mock.calls[0]?.[0]).toBe('/tmp/research-worker.heartbeat');

    vi.advanceTimersByTime(RESEARCH_WORKER_HEARTBEAT_MS * 2);
    expect(mocks.fs.utimesSync).toHaveBeenCalledTimes(3);
    // The database heartbeat for the admin readiness list beats with the file.
    expect(settings.markWorkerSeen).toHaveBeenCalledTimes(3);
    vi.clearAllTimers();
  });

  it('stops writing the heartbeat when the job loop is not ticking, and resumes when it is', async () => {
    await bootstrapResearchWorker();
    worker.isTicking.mockReturnValue(false);
    vi.advanceTimersByTime(RESEARCH_WORKER_HEARTBEAT_MS * 3);
    expect(mocks.fs.utimesSync).toHaveBeenCalledTimes(1);

    worker.isTicking.mockReturnValue(true);
    vi.advanceTimersByTime(RESEARCH_WORKER_HEARTBEAT_MS);
    expect(mocks.fs.utimesSync).toHaveBeenCalledTimes(2);
    expect(settings.markWorkerSeen).toHaveBeenCalledTimes(2);
    vi.clearAllTimers();
  });

  it('creates the heartbeat file when it does not exist yet', async () => {
    mocks.fs.utimesSync.mockImplementation(() => {
      throw new Error('ENOENT');
    });
    await bootstrapResearchWorker();
    expect(mocks.fs.writeFileSync).toHaveBeenCalledWith(
      '/tmp/research-worker.heartbeat',
      expect.any(String),
    );
    mocks.fs.utimesSync.mockReset();
    vi.clearAllTimers();
  });
});
