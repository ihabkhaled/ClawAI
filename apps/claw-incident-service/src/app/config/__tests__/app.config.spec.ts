import { AppConfig } from '../app.config';

const stubValid = (): void => {
  vi.stubEnv('INCIDENT_DATABASE_URL', 'postgresql://localhost:5432/claw_incident');
  vi.stubEnv('REDIS_URL', 'redis://redis:6379');
  vi.stubEnv('RABBITMQ_URL', 'amqp://rabbitmq:5672');
  vi.stubEnv('AUTH_SERVICE_URL', 'https://auth-service:4001');
  vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'x'.repeat(32));
  vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
};

describe('AppConfig', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('loads a valid environment and defaults the port to 4024', () => {
    stubValid();
    vi.stubEnv('INCIDENT_SERVICE_PORT', undefined);

    expect(AppConfig.validate()).toMatchObject({
      INCIDENT_SERVICE_PORT: 4024,
      REDIS_URL: 'redis://redis:6379',
    });
  });

  it.each(['INCIDENT_DATABASE_URL', 'REDIS_URL', 'RABBITMQ_URL', 'JWT_SECRET'])(
    'refuses to start without %s',
    (name) => {
      stubValid();
      vi.stubEnv(name, undefined);

      expect(() => AppConfig.validate()).toThrow(name);
    },
  );

  it('rejects a malformed service port', () => {
    stubValid();
    vi.stubEnv('INCIDENT_SERVICE_PORT', 'invalid');

    expect(() => AppConfig.validate()).toThrow('Invalid environment configuration');
  });
});
