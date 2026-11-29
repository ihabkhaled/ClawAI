import { AppConfig } from '../../../app/config/app.config';
import { LiveRole } from '../../enums/live-role.enum';
import {
  currentRoleRunsHighlightEngine,
  currentRoleRunsHighlightPublishing,
  currentRoleRunsLiveLoops,
  roleRunsHighlightEngine,
  roleRunsHighlightPublishing,
  roleRunsLiveLoops,
} from '../live-role.utility';

describe('live role predicates', () => {
  it('runs Live work for api and all, never for the worker', () => {
    expect(roleRunsLiveLoops(LiveRole.API)).toBe(true);
    expect(roleRunsLiveLoops(LiveRole.ALL)).toBe(true);
    expect(roleRunsLiveLoops(LiveRole.HIGHLIGHT_WORKER)).toBe(false);
  });

  it('runs the Highlight engine for the worker and all, never for api', () => {
    expect(roleRunsHighlightEngine(LiveRole.HIGHLIGHT_WORKER)).toBe(true);
    expect(roleRunsHighlightEngine(LiveRole.ALL)).toBe(true);
    expect(roleRunsHighlightEngine(LiveRole.API)).toBe(false);
  });

  it('runs Highlight publishing (needs ENCRYPTION_KEY) for api and all, never for the worker', () => {
    expect(roleRunsHighlightPublishing(LiveRole.API)).toBe(true);
    expect(roleRunsHighlightPublishing(LiveRole.ALL)).toBe(true);
    expect(roleRunsHighlightPublishing(LiveRole.HIGHLIGHT_WORKER)).toBe(false);
  });

  it('gives every role at least one job, and only all both Live and the engine', () => {
    for (const role of Object.values(LiveRole)) {
      expect([
        roleRunsLiveLoops(role),
        roleRunsHighlightEngine(role),
        roleRunsHighlightPublishing(role),
      ]).toContain(true);
    }
    const both = Object.values(LiveRole).filter(
      (role) => roleRunsLiveLoops(role) && roleRunsHighlightEngine(role),
    );
    expect(both).toEqual([LiveRole.ALL]);
  });

  it('reads the running role from the validated config', () => {
    const get = vi.spyOn(AppConfig, 'get');
    get.mockReturnValue({ LIVE_ROLE: LiveRole.HIGHLIGHT_WORKER } as never);
    expect(currentRoleRunsLiveLoops()).toBe(false);
    expect(currentRoleRunsHighlightEngine()).toBe(true);
    expect(currentRoleRunsHighlightPublishing()).toBe(false);
    get.mockReturnValue({ LIVE_ROLE: LiveRole.API } as never);
    expect(currentRoleRunsLiveLoops()).toBe(true);
    expect(currentRoleRunsHighlightEngine()).toBe(false);
    get.mockRestore();
  });
});
