/**
 * Local stand-in for Stripe Checkout, mounted only when no STRIPE_SECRET_KEY is configured and never
 * in production. It collects no card data; it builds a signed event and feeds the real webhook logic.
 */
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import express, { Router } from 'express';
import type Stripe from 'stripe';
import { db } from '../db/client.js';
import { invoices, payments } from '../db/schema.js';
import { badRequest, notFound } from '../lib/errors.js';
import { stripe, webhookSecret } from '../lib/stripe.js';
import { isFrontendUrl, processStripeEvent } from './fulfillment.js';

export const mockStripeRouter = Router();

async function pendingPayment(sessionId: string) {
  const [row] = await db
    .select({ payment: payments, invoice: invoices })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .where(eq(payments.stripeSessionId, sessionId));
  if (!row) throw notFound('جلسة الدفع غير موجودة');
  return row;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

mockStripeRouter.get('/checkout/:sessionId', async (req, res) => {
  const { payment, invoice } = await pendingPayment(req.params.sessionId);
  const success = String(req.query.success ?? '');
  const cancel = String(req.query.cancel ?? '');
  const done = payment.status !== 'PENDING';
  res.removeHeader('Content-Security-Policy');
  res.type('html').send(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>دفع تجريبي</title>
<style>body{font-family:system-ui;background:#F8FAFC;color:#0F172A;display:grid;place-items:center;min-height:100vh;margin:0}
main{background:#fff;border:1px solid #E2E8F0;border-radius:14px;padding:32px;width:min(380px,90vw);text-align:center}
.amount{font-size:32px;font-weight:700;margin:16px 0}button{width:100%;padding:12px;border-radius:12px;border:1px solid #E2E8F0;
margin-top:8px;font:inherit;cursor:pointer;background:#fff}.pay{background:#2563EB;color:#fff;border-color:#2563EB}
.fail{color:#DC2626}small{color:#64748B}</style></head><body><main>
<small>بيئة دفع تجريبية محلية — لا يتم تحصيل أي مبلغ</small>
<div class="amount">${payment.amount.toFixed(2)} ${escape(payment.currency)}</div>
<div>${escape(invoice.invoiceNumber)}</div>
${done ? '<p>انتهت صلاحية جلسة الدفع هذه.</p>' : `<form method="post">
<input type="hidden" name="success" value="${escape(success)}"><input type="hidden" name="cancel" value="${escape(cancel)}">
<button class="pay" name="action" value="pay">محاكاة دفع ناجح</button>
<button class="fail" name="action" value="fail">محاكاة دفع فاشل</button>
<button name="action" value="cancel">إلغاء والعودة</button></form>`}
</main></body></html>`);
});

mockStripeRouter.post('/checkout/:sessionId', express.urlencoded({ extended: false }), async (req, res) => {
  const { action, success, cancel } = req.body as Record<string, string>;
  if (!isFrontendUrl(success!) || !isFrontendUrl(cancel!)) throw badRequest('رابط عودة غير صالح');
  const { payment } = await pendingPayment(req.params.sessionId);
  const type = {
    pay: 'checkout.session.completed',
    fail: 'checkout.session.async_payment_failed',
    cancel: 'checkout.session.expired',
  }[action as 'pay' | 'fail' | 'cancel'];
  if (!type) throw badRequest('إجراء غير معروف');
  const payload = JSON.stringify({
    id: `evt_mock_${randomUUID()}`,
    object: 'event',
    type,
    data: {
      object: {
        id: req.params.sessionId,
        object: 'checkout.session',
        payment_status: action === 'pay' ? 'paid' : 'unpaid',
        amount_total: Math.round(payment.amount * 100),
        payment_intent: action === 'pay' ? `pi_mock_${randomUUID().replaceAll('-', '')}` : null,
      },
    },
  });
  // Same signature verification path as a real delivery from Stripe.
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
  await processStripeEvent(stripe.webhooks.constructEvent(payload, header, webhookSecret) as Stripe.Event);
  res.removeHeader('Content-Security-Policy');
  res.redirect(303, action === 'cancel' ? cancel! : success!.replace('payment=success', action === 'pay' ? 'payment=success' : 'payment=failed'));
});
