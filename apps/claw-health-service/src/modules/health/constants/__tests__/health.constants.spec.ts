import { SERVICE_URLS } from '../health.constants';

describe('SERVICE_URLS', () => {
  it('registers both Threads services on their configured health routes', () => {
    expect(SERVICE_URLS['threads-service']).toBe('https://threads-service:4019/api/v1/health');
    expect(SERVICE_URLS['thread-generation-service']).toBe(
      'https://thread-generation-service:4020/api/v1/health',
    );
  });

  it('registers the plugin service on its configured health route', () => {
    expect(SERVICE_URLS['plugin-service']).toBe('https://plugin-service:4021/api/v1/health');
    expect(SERVICE_URLS['live-service']).toBe('https://live-service:4022/api/v1/health');
  });

  it('registers the incident service on its configured health route', () => {
    expect(SERVICE_URLS['incident-service']).toBe('https://incident-service:4024/api/v1/health');
  });

  it('registers the security watchdog on its plain-http health route', () => {
    expect(SERVICE_URLS['security-watchdog']).toBe('http://security-watchdog:4100/api/v1/health');
  });
});
