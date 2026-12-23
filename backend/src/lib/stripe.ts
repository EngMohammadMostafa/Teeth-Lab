import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { env } from '../config/env.js';

export const stripe = new Stripe(env.STRIPE_SECRET_KEY ?? 'sk_test_local_mock_key');
export const webhookSecret = env.STRIPE_WEBHOOK_SECRET ?? 'whsec_local_mock_secret';

export interface CheckoutInput {
  paymentId: number;
  invoiceId: number;
  invoiceNumber: string;
  amountMinor: number;
  currency: string;
  successUrl: string;
  cancelUrl: string;
}

export async function createCheckout(input: CheckoutInput): Promise<{ id: string; url: string }> {
  if (env.stripeMock) {
    const id = `cs_test_mock_${randomUUID().replaceAll('-', '')}`;
    const query = new URLSearchParams({ success: input.successUrl, cancel: input.cancelUrl });
    return { id, url: `${env.FRONTEND_URL}/mock-stripe/checkout/${id}?${query}` };
  }
  const metadata = { paymentId: String(input.paymentId), invoiceId: String(input.invoiceId) };
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    client_reference_id: String(input.paymentId),
    metadata,
    payment_intent_data: { metadata },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: input.currency.toLowerCase(),
          unit_amount: input.amountMinor,
          product_data: { name: `Teeth Lab — ${input.invoiceNumber}` },
        },
      },
    ],
  });
  return { id: session.id, url: session.url! };
}

/** Closes an earlier open session so an invoice cannot be charged twice. */
export async function expireCheckout(sessionId: string) {
  if (env.stripeMock) return;
  await stripe.checkout.sessions.expire(sessionId).catch(() => undefined);
}
