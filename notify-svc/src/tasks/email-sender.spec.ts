import { describe, expect, it, vi } from 'vitest';
import type { SendEmailJob } from '@ecom/contracts';
import { EmailSenderService } from './email-sender.service.js';
import type { Mailer } from './mailer.js';
import type { AuthEmailClient } from './auth-email.client.js';

vi.mock('../db/pool.js', () => ({ getPool: vi.fn() }));
import { getPool } from '../db/pool.js';

const KEY = 'event:0190a8b0-0000-7000-8000-000000000d01';
const job: SendEmailJob = {
  template: 'order-confirmation',
  userId: '0190a8b0-0000-7000-8000-000000000d02',
  orderId: '0190a8b0-0000-7000-8000-000000000d03',
  idempotencyKey: KEY,
};

const setup = (status = 'pending') => {
  const query = vi.fn(async (sql: string) => {
    if (sql.startsWith('SELECT status')) return { rows: [{ status }] };
    return { rows: [] };
  });
  vi.mocked(getPool).mockReturnValue({ query } as never);

  const send = vi.fn(async () => ({ messageId: 'smtp-123' }));
  const mailer = { send } as unknown as Mailer;
  const lookup = vi.fn(async (): Promise<string | null> => 'shopper@example.com');
  const auth = { lookup } as unknown as AuthEmailClient;
  return { service: new EmailSenderService(mailer, auth), query, send, lookup };
};

describe('EmailSenderService', () => {
  it('sends once and records the provider message id', async () => {
    const s = setup();
    await s.service.send(job, KEY);
    expect(s.lookup).toHaveBeenCalledWith(job.userId);
    expect(s.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'shopper@example.com', subject: 'Your order is confirmed' }),
    );
    expect(s.query).toHaveBeenCalledWith(
      expect.stringContaining("SET status = 'sent'"),
      [KEY, 'shopper@example.com', 'smtp-123'],
    );
  });

  it('skips a job that was already sent', async () => {
    const s = setup('sent');
    await s.service.send(job, KEY);
    expect(s.lookup).not.toHaveBeenCalled();
    expect(s.send).not.toHaveBeenCalled();
    expect(s.query).toHaveBeenCalledTimes(1);
  });

  it('acknowledges a guest job without sending and records why', async () => {
    const s = setup();
    await s.service.send({ ...job, userId: undefined, orderId: undefined, cartId: job.orderId }, KEY);
    expect(s.lookup).not.toHaveBeenCalled();
    expect(s.send).not.toHaveBeenCalled();
    expect(s.query).toHaveBeenCalledWith(
      expect.stringContaining("status = 'failed'"),
      [KEY, null, expect.stringContaining('guest cart')],
    );
  });

  it('records an SMTP failure and throws so the worker redrives', async () => {
    const s = setup();
    s.send.mockRejectedValueOnce(new Error('smtp refused'));
    await expect(s.service.send(job, KEY)).rejects.toThrow('smtp refused');
    expect(s.query).toHaveBeenCalledWith(
      expect.stringContaining("status = 'failed'"),
      [KEY, 'shopper@example.com', 'smtp refused'],
    );
  });

  it('records an auth lookup failure and throws', async () => {
    const s = setup();
    s.lookup.mockRejectedValueOnce(new Error('lookup 500'));
    await expect(s.service.send(job, KEY)).rejects.toThrow('lookup 500');
    expect(s.send).not.toHaveBeenCalled();
    expect(s.query).toHaveBeenCalledWith(
      expect.stringContaining("status = 'failed'"),
      [KEY, null, 'lookup 500'],
    );
  });

  it('acknowledges an unknown user without sending', async () => {
    const s = setup();
    s.lookup.mockResolvedValueOnce(null);
    await s.service.send(job, KEY);
    expect(s.send).not.toHaveBeenCalled();
    expect(s.query).toHaveBeenCalledWith(
      expect.stringContaining("status = 'failed'"),
      [KEY, null, expect.stringContaining('no user found')],
    );
  });
});
