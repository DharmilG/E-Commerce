import { Logger } from '@nestjs/common';
import type { EmailTemplate } from '@ecom/contracts';

export interface RenderedEmail {
  subject: string;
  body: string;
}

interface TemplateSpec {
  subject: string;
  required: readonly string[];
  body: (vars: Record<string, unknown>) => string;
}

const SPECS: Record<EmailTemplate, TemplateSpec> = {
  'order-confirmation': {
    subject: 'Your order is confirmed',
    required: ['orderId'],
    body: (v) => `Thank you for your order ${String(v.orderId)}. We will email you when it ships.`,
  },
  'cart-abandoned': {
    subject: 'You left something behind',
    required: ['cartId'],
    body: (v) =>
      `Your cart ${String(v.cartId)} is still waiting. Come back when you are ready.`,
  },
  welcome: {
    subject: 'Welcome to the shop',
    required: ['userId'],
    body: () => 'Welcome. Your account is ready and you can start shopping.',
  },
  'status-update': {
    subject: 'An update on your order',
    required: ['orderId'],
    // The job carries no status field, so the notice is deliberately generic.
    body: (v) => `There is a new update on order ${String(v.orderId)}.`,
  },
};

const logger = new Logger('Templates');

export function subjectFor(template: EmailTemplate): string {
  return SPECS[template].subject;
}

/**
 * Missing variables are a broken template. Tests fail loudly; production sends
 * a short generic message and logs only the template id and missing keys —
 * never their values, so no address or token can leak into a log line.
 */
export function renderTemplate(
  template: EmailTemplate,
  vars: Record<string, unknown>,
): RenderedEmail {
  const spec = SPECS[template];
  const missing = spec.required.filter(
    (key) => vars[key] === undefined || vars[key] === null || vars[key] === '',
  );

  if (missing.length > 0) {
    if (process.env.NODE_ENV === 'test') {
      throw new Error(`template ${template} missing ${missing.join(', ')}`);
    }
    logger.warn(`template ${template} missing ${missing.join(', ')}; using generic body`);
    return { subject: spec.subject, body: 'There is an update about your account.' };
  }

  return { subject: spec.subject, body: spec.body(vars) };
}
