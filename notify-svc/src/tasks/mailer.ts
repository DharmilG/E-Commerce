import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';

export const MAILER = Symbol('MAILER');

export interface MailInput {
  to: string;
  subject: string;
  body: string;
}

export interface Mailer {
  send(input: MailInput): Promise<{ messageId: string }>;
}

/**
 * SMTP is a port so the worker can be tested without a mail server. Locally
 * the implementation points at Mailpit on port 1025; no TLS, no credentials.
 */
@Injectable()
export class NodemailerMailer implements Mailer {
  private readonly transport: ReturnType<typeof createTransport>;
  private readonly from: string;

  constructor(config: ConfigService) {
    this.transport = createTransport({
      host: config.get<string>('SMTP_HOST', 'localhost'),
      port: config.get<number>('SMTP_PORT', 1025),
      secure: false,
    });
    this.from = config.getOrThrow<string>('SMTP_FROM');
  }

  async send(input: MailInput): Promise<{ messageId: string }> {
    const info = await this.transport.sendMail({
      from: this.from,
      to: input.to,
      subject: input.subject,
      text: input.body,
    });
    return { messageId: info.messageId };
  }
}
