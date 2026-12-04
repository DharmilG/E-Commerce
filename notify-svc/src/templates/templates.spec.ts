import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { renderTemplate, subjectFor } from './index.js';

const vars = {
  orderId: '0190a8b0-0000-7000-8000-000000000001',
  cartId: '0190a8b0-0000-7000-8000-000000000002',
  userId: '0190a8b0-0000-7000-8000-000000000003',
};

describe('email templates', () => {
  const originalEnv = process.env.NODE_ENV;

  it('renders all four templates with their own subjects', () => {
    for (const template of [
      'order-confirmation',
      'cart-abandoned',
      'welcome',
      'status-update',
    ] as const) {
      const rendered = renderTemplate(template, vars);
      expect(rendered.subject).toBe(subjectFor(template));
      expect(rendered.body.length).toBeGreaterThan(10);
    }
    expect(new Set(Object.values({
      a: subjectFor('order-confirmation'),
      b: subjectFor('cart-abandoned'),
      c: subjectFor('welcome'),
      d: subjectFor('status-update'),
    })).size).toBe(4);
  });

  it('fails loudly on a missing variable in tests', () => {
    process.env.NODE_ENV = 'test';
    expect(() => renderTemplate('order-confirmation', {})).toThrow(
      /missing orderId/,
    );
    process.env.NODE_ENV = originalEnv;
  });

  it('falls back generically in production and logs only keys', () => {
    process.env.NODE_ENV = 'production';
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const rendered = renderTemplate('order-confirmation', {});
    expect(rendered.body).toBe('There is an update about your account.');
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('order-confirmation missing orderId'),
    );
    expect(warn.mock.calls[0]![0]).not.toContain('@');
    vi.restoreAllMocks();
    process.env.NODE_ENV = originalEnv;
  });

  it('never puts an address into a body', () => {
    const rendered = renderTemplate('welcome', vars);
    expect(JSON.stringify(rendered)).not.toContain('@');
  });
});
