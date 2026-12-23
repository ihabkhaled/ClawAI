import {
  type ArgumentsHost,
  BadRequestException,
  ForbiddenException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';

import { IncidentErrorCode } from '../../../modules/incidents/enums/incident-error-code.enum';
import { incidentException } from '../../../modules/incidents/utilities/incident-error.utility';
import { IncidentErrorFilter } from '../incident-error.filter';

type Sent = { status?: number; body?: unknown; headers: Record<string, string>; ended: boolean };

function run(exception: unknown, headersSent = false): Sent {
  const sent: Sent = { headers: {}, ended: false };
  const response = {
    headersSent,
    status(code: number): unknown {
      sent.status = code;
      return response;
    },
    json(body: unknown): void {
      sent.body = body;
    },
    setHeader(name: string, value: string): void {
      sent.headers[name] = value;
    },
    end(): void {
      sent.ended = true;
    },
  };
  const host = { switchToHttp: () => ({ getResponse: () => response }) };
  new IncidentErrorFilter().catch(exception, host as unknown as ArgumentsHost);
  return sent;
}

describe('IncidentErrorFilter', () => {
  it('answers every 401 with the same body, whatever the reason was', () => {
    for (const exception of [
      new UnauthorizedException('Missing authorization header'),
      new UnauthorizedException('Session revoked'),
      incidentException(IncidentErrorCode.UNAUTHORIZED),
    ]) {
      expect(run(exception)).toEqual({
        status: 401,
        headers: {},
        ended: false,
        body: {
          message: 'Request could not be authenticated',
          code: 'INCIDENT_UNAUTHORIZED',
          statusCode: 401,
        },
      });
    }
  });

  it('sends Retry-After with a refusal that carries one', () => {
    const sent = run(incidentException(IncidentErrorCode.UNAVAILABLE, 17));

    expect(sent.status).toBe(503);
    expect(sent.headers['Retry-After']).toBe('17');
  });

  it.each([
    [413, 'INCIDENT_BODY_TOO_LARGE'],
    [415, 'INCIDENT_UNSUPPORTED_MEDIA_TYPE'],
  ])('maps a body parser error with status %i', (statusCode, code) => {
    const sent = run(Object.assign(new Error('parser text'), { statusCode }));

    expect(sent.status).toBe(statusCode);
    expect(sent.body).toMatchObject({ code });
  });

  it('does not pass on a JSON syntax error, which quotes the body', () => {
    const sent = run(new BadRequestException('Unexpected token in "my private text"'));

    expect(sent.status).toBe(400);
    expect(JSON.stringify(sent.body)).not.toContain('private');
  });

  it('keeps a validation body raised elsewhere and other statuses', () => {
    expect(run(new BadRequestException({ message: 'm', errors: [] })).body).toEqual({
      message: 'm',
      errors: [],
    });
    expect(run(new ForbiddenException('No')).status).toBe(403);
  });

  it('hides an unexpected failure and logs its class name only', () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const sent = run(new TypeError('row holds user text'));
    const logged = JSON.stringify(log.mock.calls);
    log.mockRestore();

    expect(sent.body).toEqual({ message: 'Internal server error', statusCode: 500 });
    expect(logged).toContain('TypeError');
    expect(logged).not.toContain('user text');
  });

  it('only ends a response that already started', () => {
    expect(run(incidentException(IncidentErrorCode.NOT_FOUND), true)).toEqual({
      headers: {},
      ended: true,
    });
  });
});
