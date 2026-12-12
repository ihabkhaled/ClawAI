import { vi } from 'vitest';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';

import {
  buildOptions,
  CLASS_ROLE_KEY,
  READ_PERMISSION_KEY,
  WRITE_PERMISSION_KEY,
} from '../../__tests__/support/module-options.helper';
import { createAdminTunableSettingsController } from '../create-admin-tunable-settings-controller';

const ROUTE_ARGS_METADATA = '__routeArguments__';

type Handlers = Record<string, (...args: unknown[]) => unknown>;

function build(routePrefix = 'admin/demo/tunable-settings') {
  const base = buildOptions().controller;
  const Controller = createAdminTunableSettingsController({ ...base, routePrefix });
  const settings = {
    list: vi.fn().mockResolvedValue({ scope: 'demo', items: [] }),
    history: vi.fn().mockResolvedValue([]),
    update: vi.fn().mockResolvedValue({ key: 'demo.limit' }),
    reset: vi.fn().mockResolvedValue({ key: 'demo.limit' }),
  };
  const instance = new (Controller as new (settings: unknown) => Handlers)(settings);
  return { Controller, instance, settings };
}

const handler = (Controller: object, name: string): object =>
  (Controller as { prototype: Record<string, object> }).prototype[name] as object;

describe('createAdminTunableSettingsController', () => {
  it('serves the route prefix the service gave, which is a decorator argument of a class made per service', () => {
    expect(Reflect.getMetadata(PATH_METADATA, build().Controller)).toBe(
      'admin/demo/tunable-settings',
    );
    expect(
      Reflect.getMetadata(PATH_METADATA, build('admin/billing/tunable-settings').Controller),
    ).toBe('admin/billing/tunable-settings');
  });

  it('makes a distinct class on every call, so two services never share route metadata', () => {
    const first = build('admin/a/tunable-settings').Controller;
    const second = build('admin/b/tunable-settings').Controller;
    expect(first).not.toBe(second);
    expect(Reflect.getMetadata(PATH_METADATA, first)).toBe('admin/a/tunable-settings');
    expect(Reflect.getMetadata(PATH_METADATA, second)).toBe('admin/b/tunable-settings');
  });

  it('exposes GET /, GET :key/history, PUT :key and DELETE :key', () => {
    const { Controller } = build();
    const route = (name: string) => ({
      path: Reflect.getMetadata(PATH_METADATA, handler(Controller, name)),
      method: Reflect.getMetadata(METHOD_METADATA, handler(Controller, name)),
    });

    expect(route('list')).toEqual({ path: '/', method: RequestMethod.GET });
    expect(route('history')).toEqual({ path: ':key/history', method: RequestMethod.GET });
    expect(route('update')).toEqual({ path: ':key', method: RequestMethod.PUT });
    expect(route('reset')).toEqual({ path: ':key', method: RequestMethod.DELETE });
  });

  it("puts the service's class decorators on the class", () => {
    expect(Reflect.getMetadata(CLASS_ROLE_KEY, build().Controller)).toBe('admin');
  });

  it('puts the read permission on list and history only, and the write permission on update and reset only', () => {
    const { Controller } = build();
    for (const name of ['list', 'history']) {
      expect(Reflect.getMetadata(READ_PERMISSION_KEY, handler(Controller, name))).toBe(
        'ADMIN_SYSTEM_VIEW',
      );
      expect(Reflect.getMetadata(WRITE_PERMISSION_KEY, handler(Controller, name))).toBeUndefined();
    }
    for (const name of ['update', 'reset']) {
      expect(Reflect.getMetadata(WRITE_PERMISSION_KEY, handler(Controller, name))).toBe(
        'ADMIN_SETTINGS_MANAGE',
      );
      expect(Reflect.getMetadata(READ_PERMISSION_KEY, handler(Controller, name))).toBeUndefined();
    }
  });

  it('binds the caller from the service CurrentUser decorator on list, update and reset, and not on history', () => {
    const { Controller } = build();
    const parameters = (name: string): number =>
      Object.keys(
        (Reflect.getMetadata(ROUTE_ARGS_METADATA, Controller, name) ?? {}) as Record<
          string,
          unknown
        >,
      ).length;

    expect(parameters('list')).toBe(1);
    expect(parameters('history')).toBe(2);
    expect(parameters('update')).toBe(3);
    expect(parameters('reset')).toBe(3);
  });

  it('hands the caller, key and validated body to the service, and returns its answer', async () => {
    const { instance, settings } = build();
    const caller = { id: 'admin-1', role: 'admin' };
    const update = { value: 5, reason: 'raise', expectedVersion: 1 };

    await expect(instance['list']?.(caller)).resolves.toEqual({ scope: 'demo', items: [] });
    await instance['history']?.({ key: 'demo.limit' }, { limit: 7 });
    await instance['update']?.({ key: 'demo.limit' }, update, caller);
    await instance['reset']?.({ key: 'demo.limit' }, { reason: 'back' }, caller);

    expect(settings.list).toHaveBeenCalledWith(caller);
    expect(settings.history).toHaveBeenCalledWith('demo.limit', 7);
    expect(settings.update).toHaveBeenCalledWith(caller, 'demo.limit', update);
    expect(settings.reset).toHaveBeenCalledWith(caller, 'demo.limit', { reason: 'back' });
  });
});
