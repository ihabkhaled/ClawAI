import { ConnectChoiceKind } from '../../../../common/enums/connect-choice.enum';
import { ConnectRequestsController } from '../connect-requests.controller';
import { REQUEST_ID, USER } from '../../__tests__/connect-fixtures';

const AUTH_USER = { id: USER } as never;

describe('ConnectRequestsController', () => {
  it('takes the owner from the JWT, never from the request', async () => {
    const service = {
      listPending: vi.fn().mockResolvedValue([]),
      get: vi.fn().mockResolvedValue({}),
      decide: vi.fn().mockResolvedValue({ view: {} }),
    };
    const controller = new ConnectRequestsController(service as never);
    const response = { cookie: vi.fn() };

    await controller.list(AUTH_USER, { conversationId: 'thread-1' });
    await controller.get(AUTH_USER, REQUEST_ID);
    await controller.decide(
      AUTH_USER,
      REQUEST_ID,
      { choice: ConnectChoiceKind.NOT_NOW },
      response as never,
    );

    expect(service.listPending).toHaveBeenCalledWith(USER, 'thread-1');
    expect(service.get).toHaveBeenCalledWith(USER, REQUEST_ID);
    expect(service.decide).toHaveBeenCalledWith(USER, REQUEST_ID, {
      choice: ConnectChoiceKind.NOT_NOW,
    });
    expect(response.cookie).not.toHaveBeenCalled();
  });

  it('answers the card timings on /timing, a route declared before /:id so the id route never takes it', async () => {
    const service = { clientTiming: vi.fn().mockResolvedValue({ pollFastMs: 2000 }) };
    const controller = new ConnectRequestsController(service as never);

    await expect(controller.timing()).resolves.toEqual({ pollFastMs: 2000 });
    const order = Object.getOwnPropertyNames(ConnectRequestsController.prototype);
    expect(order.indexOf('timing')).toBeGreaterThan(-1);
    expect(order.indexOf('timing')).toBeLessThan(order.indexOf('get'));
    expect(Reflect.getMetadata('path', ConnectRequestsController.prototype.timing)).toBe('timing');
  });

  it('sets the sign-in cookie in the browser that pressed Connect, and nowhere else', async () => {
    const service = {
      decide: vi.fn().mockResolvedValue({
        view: { authorizeUrl: 'https://example.com/a' },
        signIn: {
          authorizeUrl: 'https://example.com/a',
          cookie: { name: 'n', value: 'v', maxAgeMs: 5 },
        },
      }),
    };
    const controller = new ConnectRequestsController(service as never);
    const response = { cookie: vi.fn() };

    const answer = await controller.decide(
      AUTH_USER,
      REQUEST_ID,
      { choice: ConnectChoiceKind.CONNECT },
      response as never,
    );

    expect(response.cookie).toHaveBeenCalledWith(
      'n',
      'v',
      expect.objectContaining({ maxAge: 5, httpOnly: true }),
    );
    // The cookie value never reaches the body.
    expect(JSON.stringify(answer)).not.toContain('"v"');
  });
});
