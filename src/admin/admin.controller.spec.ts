import type { ExecutionContext } from '@nestjs/common';
import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AdminController } from './admin.controller.js';
import { ServiceKeyGuard } from './service-key.guard.js';

const USER = '0190a8b0-0000-7000-8000-000000000e01';
const KEY = 'support-service-key-1234';
const original = process.env.NOTIFY_INTERNAL_SERVICE_KEY;

const context = (headers: Record<string, string>): ExecutionContext =>
  ({ switchToHttp: () => ({ getRequest: () => ({ headers }) }) }) as unknown as ExecutionContext;

describe('AdminController', () => {
  it('enqueues a test job with a generated key and returns 202', async () => {
    const enqueue = vi.fn(async () => ({}));
    const controller = new AdminController({ enqueue } as never);

    await expect(controller.sendTest({ template: 'welcome', userId: USER })).resolves.toEqual({
      accepted: true,
    });
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        template: 'welcome',
        userId: USER,
        idempotencyKey: expect.stringMatching(/^test:/),
      }),
    );
  });

  it('rejects a job with no aggregate to resolve', async () => {
    const enqueue = vi.fn(async () => ({}));
    const controller = new AdminController({ enqueue } as never);
    await expect(controller.sendTest({ template: 'welcome' })).rejects.toThrow();
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe('ServiceKeyGuard', () => {
  const guard = new ServiceKeyGuard();

  it('accepts the configured key', () => {
    process.env.NOTIFY_INTERNAL_SERVICE_KEY = KEY;
    expect(guard.canActivate(context({ 'x-service-key': KEY }))).toBe(true);
  });

  it('rejects a missing or wrong key', () => {
    process.env.NOTIFY_INTERNAL_SERVICE_KEY = KEY;
    expect(() => guard.canActivate(context({}))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(context({ 'x-service-key': 'guess' }))).toThrow(
      UnauthorizedException,
    );
  });

  it('rejects everything when no key is configured', () => {
    delete process.env.NOTIFY_INTERNAL_SERVICE_KEY;
    expect(() => guard.canActivate(context({ 'x-service-key': 'anything' }))).toThrow(
      UnauthorizedException,
    );
    if (original === undefined) delete process.env.NOTIFY_INTERNAL_SERVICE_KEY;
    else process.env.NOTIFY_INTERNAL_SERVICE_KEY = original;
  });
});
