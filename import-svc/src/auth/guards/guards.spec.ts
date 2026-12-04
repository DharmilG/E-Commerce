import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { JwtService } from '@nestjs/jwt';
import { describe, expect, it, vi } from 'vitest';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { RolesGuard } from './roles.guard.js';

const context = (headers: Record<string, string>): ExecutionContext => {
  const request: Record<string, unknown> = { headers };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => undefined,
    getClass: () => undefined,
    request,
  } as unknown as ExecutionContext;
};

describe('JwtAuthGuard', () => {
  const jwt = { verifyAsync: vi.fn(async () => ({ sub: 'u', email: 'a@b.c', roles: ['admin'] })) } as unknown as JwtService;

  it('rejects a missing header', async () => {
    await expect(new JwtAuthGuard(jwt).canActivate(context({}))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('accepts a Bearer token and attaches the user', async () => {
    const ctx = context({ authorization: 'Bearer good-token' });
    expect(await new JwtAuthGuard(jwt).canActivate(ctx)).toBe(true);
    expect((ctx as unknown as { request: { user: unknown } }).request.user).toMatchObject({
      roles: ['admin'],
    });
  });
});

describe('RolesGuard', () => {
  const reflector = { getAllAndOverride: vi.fn(() => ['admin']) } as unknown as Reflector;
  const guard = new RolesGuard(reflector);

  it('allows an admin', () => {
    const ctx = context({});
    (ctx as unknown as { request: { user: unknown } }).request.user = { roles: ['admin'] };
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('rejects a customer', () => {
    const ctx = context({});
    (ctx as unknown as { request: { user: unknown } }).request.user = { roles: ['customer'] };
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });
});
