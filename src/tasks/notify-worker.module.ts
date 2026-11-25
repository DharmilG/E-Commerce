import { Module } from '@nestjs/common';
import type { SendEmailJob } from '@ecom/contracts';
import type { TaskHandler } from '@ecom/messaging';
import { AuthEmailClient } from './auth-email.client.js';
import { EmailSenderService } from './email-sender.service.js';
import { MAILER, NodemailerMailer } from './mailer.js';

/**
 * The handler needs injected dependencies, so it is published as a token that
 * the dynamic SQS module imports — the same shape cms uses for media resize.
 */
export const NOTIFY_SEND_EMAIL_HANDLER = Symbol('NOTIFY_SEND_EMAIL_HANDLER');

@Module({
  providers: [
    { provide: MAILER, useClass: NodemailerMailer },
    AuthEmailClient,
    EmailSenderService,
    {
      provide: NOTIFY_SEND_EMAIL_HANDLER,
      inject: [EmailSenderService],
      useFactory:
        (sender: EmailSenderService): TaskHandler<SendEmailJob> =>
        async (job, delivery) => {
          // Resolving deletes the message; the unique idempotency key makes a
          // redelivery after a crash a no-op in the worker.
          await sender.send(job, delivery.message.idempotencyKey);
        },
    },
  ],
  exports: [NOTIFY_SEND_EMAIL_HANDLER],
})
export class NotifyWorkerModule {}
