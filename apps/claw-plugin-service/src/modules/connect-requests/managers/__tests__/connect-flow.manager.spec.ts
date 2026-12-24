import { ConnectNextStep } from '../../../../common/enums/connect-state.enum';
import {
  GIT_ENTRY,
  INSTALL_ID,
  installOf,
  KEYED_ENTRY,
  PUBLIC_ENTRY,
  rowOf,
  USER,
} from '../../__tests__/connect-fixtures';
import { ConnectFlowManager } from '../connect-flow.manager';

function build() {
  const platforms = { installsOf: vi.fn().mockResolvedValue([]) };
  const installs = {
    install: vi.fn().mockResolvedValue({ id: INSTALL_ID }),
    update: vi.fn().mockResolvedValue({}),
  };
  const signIn = {
    startForInstall: vi.fn().mockResolvedValue({
      authorizeUrl: 'https://example.com/oauth/authorize?state=x',
      cookie: { name: 'c', value: 'v', maxAgeMs: 1 },
    }),
  };
  return {
    manager: new ConnectFlowManager(platforms as never, installs as never, signIn as never),
    platforms,
    installs,
    signIn,
  };
}

describe('ConnectFlowManager.begin', () => {
  it('installs the platform for the user, then starts the provider sign-in', async () => {
    const { manager, installs, signIn } = build();

    const begun = await manager.begin(USER, rowOf(), GIT_ENTRY);

    expect(installs.install).toHaveBeenCalledWith(USER, { slug: 'git-host' }, undefined);
    expect(signIn.startForInstall).toHaveBeenCalledWith(USER, INSTALL_ID, rowOf().id);
    expect(begun.nextStep).toBe(ConnectNextStep.SIGN_IN);
    expect(begun.signIn?.authorizeUrl).toContain('https://example.com/');
  });

  it('does not install twice, and switches an install that was turned off back on', async () => {
    const { manager, platforms, installs } = build();
    platforms.installsOf.mockResolvedValue([installOf('git-host', { enabled: false })]);

    await manager.begin(USER, rowOf(), GIT_ENTRY);

    expect(installs.install).not.toHaveBeenCalled();
    expect(installs.update).toHaveBeenCalledWith(USER, INSTALL_ID, { enabled: true }, undefined);
  });

  it('finishes at once when the platform is already signed in', async () => {
    const { manager, platforms, signIn } = build();
    platforms.installsOf.mockResolvedValue([installOf('git-host', { hasCredential: true })]);

    const begun = await manager.begin(USER, rowOf(), GIT_ENTRY);

    expect(begun.nextStep).toBe(ConnectNextStep.CONNECTED);
    expect(signIn.startForInstall).not.toHaveBeenCalled();
  });

  it('asks for a key on a key platform and opens no provider page', async () => {
    const { manager, signIn } = build();

    const begun = await manager.begin(USER, rowOf({ slug: 'keyed-notes' }), KEYED_ENTRY);

    expect(begun.nextStep).toBe(ConnectNextStep.ENTER_CREDENTIAL);
    expect(signIn.startForInstall).not.toHaveBeenCalled();
  });

  it('a public platform is connected the moment it is installed', async () => {
    const { manager, platforms } = build();
    platforms.installsOf.mockResolvedValueOnce([]).mockResolvedValue([installOf('weather')]);

    const begun = await manager.begin(USER, rowOf({ slug: 'weather' }), PUBLIC_ENTRY);

    expect(begun.nextStep).toBe(ConnectNextStep.CONNECTED);
  });

  it('reports "needs admin setup" when the sign-in cannot start', async () => {
    const { manager, signIn } = build();
    signIn.startForInstall.mockRejectedValue(new Error('no app'));

    const begun = await manager.begin(USER, rowOf(), GIT_ENTRY);

    expect(begun.nextStep).toBe(ConnectNextStep.NEEDS_ADMIN_SETUP);
    expect(begun.signIn).toBeUndefined();
  });
});
