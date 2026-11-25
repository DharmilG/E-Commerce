import { randomUUID } from 'node:crypto';
import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import {
  sendEmailJobSchema,
  type EmailTemplate,
  type SendEmailJob,
} from '@ecom/contracts';
import { NotifyTaskPublisher } from '../consumer/task-publisher.js';
import { ServiceKeyGuard } from './service-key.guard.js';

class TestEmailDto {
  template!: EmailTemplate;
  userId?: string;
  orderId?: string;
  cartId?: string;
}

/**
 * A support tool that enqueues one test email through the same path as a real
 * event. It never sends synchronously and never accepts an address: the worker
 * resolves that through auth-svc, so no PII enters this request.
 */
@Controller('admin')
@UseGuards(ServiceKeyGuard)
export class AdminController {
  constructor(private readonly tasks: NotifyTaskPublisher) {}

  @Post('test-email')
  @HttpCode(202)
  async sendTest(@Body() body: TestEmailDto): Promise<{ accepted: true }> {
    const job = sendEmailJobSchema.parse({
      template: body.template,
      ...(body.userId ? { userId: body.userId } : {}),
      ...(body.orderId ? { orderId: body.orderId } : {}),
      ...(body.cartId ? { cartId: body.cartId } : {}),
      idempotencyKey: `test:${randomUUID()}`,
    } satisfies SendEmailJob);

    await this.tasks.enqueue(job);
    return { accepted: true };
  }
}
