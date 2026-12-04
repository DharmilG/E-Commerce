import type { ExecutionContext } from '@nestjs/common';
import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { ServiceKeyGuard } from '../auth/guards/service-key.guard.js';
import { CatalogMetrics } from './catalog-metrics.js';
import { CatalogMetricsController } from './catalog-metrics.controller.js';

const context = (headers: Record<string, string>): ExecutionContext =>
  ({ switchToHttp: () => ({ getRequest: () => ({ headers }) }) }) as unknown as ExecutionContext;

describe('CatalogMetricsController', () => {
  it('returns only the outage counter', () => {
    const metrics = new CatalogMetrics();
    metrics.recordUnavailable();
    expect(new CatalogMetricsController(metrics).snapshot()).toEqual({
      catalogUnavailable: 1,
    });
  });

  it('is guarded by the service key', () => {
    const guard = new ServiceKeyGuard();
    expect(() => guard.canActivate(context({}))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(context({ 'x-service-key': 'guess' }))).toThrow(
      UnauthorizedException,
    );
  });
});
