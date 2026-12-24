import { alertEnvSchema } from '../../../../app/config/app-config.schema';
import { OPTIONAL_SERVICES, SERVICE_URLS } from '../../constants/health.constants';
import { switchedOffServices } from '../optional-services.utility';

describe('switchedOffServices', () => {
  it.each(['true', 'TRUE', ' true ', '1', 'yes'])('runs incident-service for %j', (value) => {
    expect(switchedOffServices(alertEnvSchema.parse({ CLAW_INCIDENT_SERVICE: value }))).toEqual([]);
  });

  it.each([undefined, '', 'false', '0', 'on', 'x'.repeat(100)])(
    'leaves incident-service out for %j',
    (value) => {
      expect(switchedOffServices(alertEnvSchema.parse({ CLAW_INCIDENT_SERVICE: value }))).toEqual([
        'incident-service',
      ]);
    },
  );

  it('names only services that are in the health registry', () => {
    for (const { name } of OPTIONAL_SERVICES) {
      expect(Object.keys(SERVICE_URLS)).toContain(name);
    }
  });
});
