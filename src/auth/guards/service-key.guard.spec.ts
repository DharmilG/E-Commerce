import { afterEach, describe, expect, it } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { UnauthorizedException } from '@nestjs/common';
import { ServiceKeyGuard } from './service-key.guard.js';

const KEY = 'configured-internal-service-key-1234';
const original = process.env.INTERNAL_SERVICE_KEY;

const context = (headers: Record<string, string>): ExecutionContext =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  }) as unknown as ExecutionContext;

const codeOf = (error: unknown): unknown =>
  (error as { getResponse?: () => { code?: string } })?.getResponse?.()?.code;

describe('ServiceKeyGuard', () => {
  afterEach(() => {
    if (original === undefined) delete process.env.INTERNAL_SERVICE_KEY;
    else process.env.INTERNAL_SERVICE_KEY = original;
  });

  it('accepts the configured key', () => {
    process.env.INTERNAL_SERVICE_KEY = KEY;
    expect(new ServiceKeyGuard().canActivate(context({ 'x-service-key': KEY }))).toBe(true);
  });

  it('rejects a missing key with SERVICE_KEY_INVALID', () => {
    process.env.INTERNAL_SERVICE_KEY = KEY;
    try {
      new ServiceKeyGuard().canActivate(context({}));
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(UnauthorizedException);
      expect(codeOf(error)).toBe('SERVICE_KEY_INVALID');
      expect((error as UnauthorizedException).message).toContain('Missing');
    }
  });

  it('rejects a wrong key with SERVICE_KEY_INVALID', () => {
    process.env.INTERNAL_SERVICE_KEY = KEY;
    try {
      new ServiceKeyGuard().canActivate(context({ 'x-service-key': 'guess' }));
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(UnauthorizedException);
      expect(codeOf(error)).toBe('SERVICE_KEY_INVALID');
    }
  });

  it('never accepts the old development fallback value', () => {
    process.env.INTERNAL_SERVICE_KEY = KEY;
    expect(() =>
      new ServiceKeyGuard().canActivate(
        context({ 'x-service-key': 'dev-internal-service-key-change-in-prod' }),
      ),
    ).toThrow(UnauthorizedException);
  });
});
