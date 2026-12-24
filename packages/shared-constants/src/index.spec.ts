import {
  AUTH_SERVICE_PORT,
  CHAT_SERVICE_PORT,
  EXCHANGE_NAME,
  HEALTH_SERVICE_PORT,
  INCIDENT_SERVICE,
  INCIDENT_SERVICE_PORT,
  LIVE_SERVICE,
  LIVE_SERVICE_PORT,
  LLAMACPP_SERVICE_PORT,
  PAYMENT_SERVICE_PORT,
  PLUGIN_SERVICE,
  PLUGIN_SERVICE_PORT,
  RABBITMQ_QUEUE_PREFIX,
  SECURITY_WATCHDOG_HTTP_PORT,
  SECURITY_WATCHDOG_SERVICE,
  THREAD_GENERATION_SERVICE_PORT,
  THREADS_SERVICE_PORT,
} from './index';
import * as constants from './index';

describe('shared-constants', () => {
  it('exposes the canonical RabbitMQ exchange name and queue prefix', () => {
    expect(EXCHANGE_NAME).toBe('claw.events');
    expect(RABBITMQ_QUEUE_PREFIX).toBe('claw');
  });

  it('assigns each service a unique port in the 4001-4024 range', () => {
    const portEntries = Object.entries(constants).filter(([key]) => key.endsWith('_SERVICE_PORT'));
    const ports = portEntries.map(([, value]) => value as number);

    expect(ports.length).toBeGreaterThanOrEqual(16);
    for (const port of ports) {
      expect(port).toBeGreaterThanOrEqual(4001);
      expect(port).toBeLessThanOrEqual(4024);
      // 4023 belongs to the convert worker, which is not a Nest service.
      expect(port).not.toBe(4023);
    }
    expect(new Set(ports).size).toBe(ports.length);
  });

  it('keeps the well-known anchor ports stable', () => {
    expect(AUTH_SERVICE_PORT).toBe(4001);
    expect(CHAT_SERVICE_PORT).toBe(4002);
    expect(HEALTH_SERVICE_PORT).toBe(4009);
    expect(LLAMACPP_SERVICE_PORT).toBe(4017);
    expect(PAYMENT_SERVICE_PORT).toBe(4018);
    expect(THREADS_SERVICE_PORT).toBe(4019);
    expect(THREAD_GENERATION_SERVICE_PORT).toBe(4020);
    expect(PLUGIN_SERVICE_PORT).toBe(4021);
    expect(LIVE_SERVICE_PORT).toBe(4022);
    expect(INCIDENT_SERVICE_PORT).toBe(4024);
    expect(SECURITY_WATCHDOG_HTTP_PORT).toBe(4100);
  });

  it('names the plugin service like its compose service', () => {
    expect(PLUGIN_SERVICE).toBe('plugin-service');
  });

  it('names the incident service like its compose service', () => {
    expect(INCIDENT_SERVICE).toBe('incident-service');
  });

  it('names the live service like its compose service', () => {
    expect(LIVE_SERVICE).toBe('live-service');
    expect(SECURITY_WATCHDOG_SERVICE).toBe('security-watchdog');
  });
});
