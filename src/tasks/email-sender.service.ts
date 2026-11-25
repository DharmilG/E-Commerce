import { Inject, Injectable, Logger } from '@nestjs/common';
import type { SendEmailJob } from '@ecom/contracts';
import { getPool } from '../db/pool.js';
import { AuthEmailClient } from './auth-email.client.js';
import { MAILER, type Mailer } from './mailer.js';
import { renderTemplate } from '../templates/index.js';

/**
 * The SQS job handler. A unique email_logs.idempotency_key makes a redelivery
 * a no-op, and every attempt is recorded with the provider id or the error.
 */
@Injectable()
export class EmailSenderService {
  private readonly logger = new Logger(EmailSenderService.name);

  constructor(
    @Inject(MAILER) private readonly mailer: Mailer,
    private readonly auth: AuthEmailClient,
  ) {}

  async send(job: SendEmailJob, idempotencyKey: string): Promise<void> {
    const pool = getPool();
    const existing = await pool.query<{ status: string }>(
      'SELECT status FROM notify.email_logs WHERE idempotency_key = $1',
      [idempotencyKey],
    );
    if (existing.rows[0]?.status === 'sent') {
      this.logger.debug(`Email ${idempotencyKey} was already sent`);
      return;
    }
    await pool.query(
      'UPDATE notify.email_logs SET attempts = attempts + 1 WHERE idempotency_key = $1',
      [idempotencyKey],
    );

    // A guest cart has no user id and therefore no address to resolve. This is
    // not retryable, so acknowledge the job and record why nothing was sent.
    if (!job.userId) {
      await this.fail(idempotencyKey, null, 'no address: guest cart has no userId');
      return;
    }

    let email: string | null;
    try {
      email = await this.auth.lookup(job.userId);
    } catch (error) {
      await this.fail(idempotencyKey, null, describe(error));
      throw error;
    }
    if (!email) {
      await this.fail(idempotencyKey, null, `no user found for ${job.userId}`);
      return;
    }

    const rendered = renderTemplate(job.template, {
      userId: job.userId,
      orderId: job.orderId,
      cartId: job.cartId,
    });

    try {
      const sent = await this.mailer.send({
        to: email,
        subject: rendered.subject,
        body: rendered.body,
      });
      await getPool().query(
        `UPDATE notify.email_logs
            SET status = 'sent', to_address = $2, provider_message_id = $3, sent_at = now()
          WHERE idempotency_key = $1`,
        [idempotencyKey, email, sent.messageId],
      );
    } catch (error) {
      await this.fail(idempotencyKey, email, describe(error));
      throw error;
    }
  }

  private async fail(
    idempotencyKey: string,
    to: string | null,
    reason: string,
  ): Promise<void> {
    await getPool().query(
      `UPDATE notify.email_logs
          SET status = 'failed', to_address = COALESCE($2, to_address), last_error = $3
        WHERE idempotency_key = $1`,
      [idempotencyKey, to, reason],
    );
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
