/** Delivery, inspection/rework, invoicing and acceptance-gated Stripe payments. */
import { and, count, desc, eq } from 'drizzle-orm';
import express, { Router, type Request, type Response } from 'express';
import type Stripe from 'stripe';
import { z } from 'zod';
import { env } from '../config/env.js';
import { db, type DB } from '../db/client.js';
import {
  deliveries, inspections, invoices, orderAttachments, orderNotes, orders, payments, stripeEvents,
} from '../db/schema.js';
import { INVOICE_STATUSES } from '../db/enums.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { created, idParam, offsetOf, ok, paginated, paginationSchema, parse } from '../lib/http.js';
import { notify, type NewNotification } from '../lib/notify.js';
import {
  accessibleOrder, currentCycle, dentistUserId, labManagerUserId, orderCode, recordEvent, transition,
} from '../lib/orderFlow.js';
import { storage } from '../lib/storage.js';
import { createCheckout, expireCheckout, stripe, webhookSecret } from '../lib/stripe.js';
import { filesOf, PHOTO_FILES, upload } from '../lib/uploads.js';
import { actorOf, auth, dentistOf, labOf, type Actor } from '../middleware/auth.js';
import { deliveryDto, deliveryDtos, inspectionDtos, invoiceDtos } from '../serializers/orders.js';
import { longText } from './common.js';

export const fulfillmentRouter = Router();

fulfillmentRouter.post('/orders/:orderId/deliveries', auth('LAB_MANAGER'), async (req, res) => {
  const { deliveryNotes } = parse(z.object({ deliveryNotes: longText.optional() }), req.body);
  const actor = labOf(res);
  const orderId = idParam(req, 'orderId');
  const delivery = await db.transaction(async (tx) => {
    await accessibleOrder(tx, orderId, actor);
    const order = await transition(
      tx, orderId, ['READY_FOR_DELIVERY'], { status: 'DELIVERED_AWAITING_INSPECTION' }, 'الطلب ليس جاهزاً للتسليم',
    );
    const [row] = await tx
      .insert(deliveries)
      .values({
        orderId,
        laboratoryId: actor.laboratoryId,
        cycleNumber: await currentCycle(tx, orderId),
        status: 'DELIVERED',
        notes: deliveryNotes || null,
      })
      .returning();
    await recordEvent(tx, orderId, 'DELIVERED', actor.userId, deliveryNotes);
    await notify(tx, {
      userId: await dentistUserId(tx, order.dentistId),
      type: 'ORDER_DELIVERED',
      title: 'تم تسليم التعويض',
      message: `سُجل تسليم الطلب ${orderCode(orderId)}، يرجى فحصه وتأكيد القبول أو إعادته.`,
      referenceType: 'ORDER',
      referenceId: orderId,
    });
    return row!;
  });
  created(res, deliveryDto(delivery));
});

fulfillmentRouter.get('/orders/:orderId/deliveries', auth('DENTIST', 'LAB_MANAGER'), async (req, res) => {
  const order = await accessibleOrder(db, idParam(req, 'orderId'), actorOf(res));
  ok(res, await deliveryDtos(db, order.id));
});

fulfillmentRouter.get('/orders/:orderId/inspections', auth('DENTIST', 'LAB_MANAGER'), async (req, res) => {
  const order = await accessibleOrder(db, idParam(req, 'orderId'), actorOf(res));
  ok(res, await inspectionDtos(db, order.id));
});

/** Records the dentist's decision on the delivery currently awaiting inspection. */
async function inspect(tx: DB, orderId: number, deliveryId: number, actor: Actor & { dentistId: number }, accepted: boolean, notes: string | null) {
  await accessibleOrder(tx, orderId, actor);
  const order = await transition(
    tx,
    orderId,
    ['DELIVERED_AWAITING_INSPECTION'],
    { status: accepted ? 'ACCEPTED_AWAITING_PAYMENT' : 'REWORK_REQUIRED' },
    'لا يوجد تسليم بانتظار الفحص',
  );
  const [delivery] = await tx
    .update(deliveries)
    .set({ status: accepted ? 'CONFIRMED_RECEIVED' : 'RETURNED_FOR_REWORK' })
    .where(and(eq(deliveries.id, deliveryId), eq(deliveries.orderId, orderId), eq(deliveries.status, 'DELIVERED')))
    .returning();
  if (!delivery) throw conflict('التسليم المحدد ليس بانتظار الفحص', 'DELIVERY_NOT_PENDING');
  const [inspection] = await tx
    .insert(inspections)
    .values({
      orderId,
      deliveryId,
      dentistId: actor.dentistId,
      status: accepted ? 'ACCEPTED' : 'REJECTED_REWORK',
      notes,
    })
    .returning();
  return { order, inspection: inspection! };
}

const inspectionById = async (orderId: number, inspectionId: number) =>
  (await inspectionDtos(db, orderId)).find((i) => i.inspectionId === inspectionId);

fulfillmentRouter.post('/orders/:orderId/inspections/accept', auth('DENTIST'), async (req, res) => {
  const body = parse(z.object({ deliveryId: z.number().int().positive(), inspectionNotes: longText.optional() }), req.body);
  const actor = dentistOf(res);
  const orderId = idParam(req, 'orderId');
  const inspectionId = await db.transaction(async (tx) => {
    const { order, inspection } = await inspect(tx, orderId, body.deliveryId, actor, true, body.inspectionNotes || null);
    // Acceptance is the only thing that unlocks payment.
    await tx.update(invoices).set({ status: 'PAYABLE' })
      .where(and(eq(invoices.orderId, orderId), eq(invoices.status, 'ISSUED')));
    await recordEvent(tx, orderId, 'ACCEPTED', actor.userId, body.inspectionNotes);
    await notify(tx, {
      userId: await labManagerUserId(tx, order.laboratoryId!),
      type: 'ORDER_ACCEPTED_BY_DENTIST',
      title: 'قبل الطبيب التعويض',
      message: `تم قبول الطلب ${orderCode(orderId)}.`,
      referenceType: 'ORDER',
      referenceId: orderId,
    });
    return inspection.id;
  });
  created(res, await inspectionById(orderId, inspectionId));
});

fulfillmentRouter.post(
  '/orders/:orderId/inspections/reject-rework',
  auth('DENTIST'),
  upload('evidenceFiles', PHOTO_FILES),
  async (req, res) => {
    const body = parse(
      z.object({
        deliveryId: z.coerce.number().int().positive(),
        inspectionNotes: z.string().trim().min(3, 'ملاحظات إعادة العمل إلزامية').max(2000),
      }),
      req.body,
    );
    const actor = dentistOf(res);
    const orderId = idParam(req, 'orderId');
    await accessibleOrder(db, orderId, actor);
    const files = filesOf(res);
    const stored: { file: (typeof files)[number]; storageKey: string }[] = [];
    for (const file of files) {
      stored.push({ file, storageKey: await storage.save(file.tmpPath, `orders/${orderId}`, file.originalName, file.mimeType) });
    }
    const inspectionId = await db
      .transaction(async (tx) => {
        const { order, inspection } = await inspect(tx, orderId, body.deliveryId, actor, false, body.inspectionNotes);
        for (const { file, storageKey } of stored) {
          await tx.insert(orderAttachments).values({
            orderId,
            inspectionId: inspection.id,
            purpose: 'REWORK_EVIDENCE',
            fileName: file.originalName,
            fileType: file.mimeType,
            fileSize: file.size,
            storageKey,
            uploadedByUserId: actor.userId,
          });
        }
        await tx.insert(orderNotes).values({
          orderId,
          authorUserId: actor.userId,
          noteType: 'REWORK_FEEDBACK',
          content: body.inspectionNotes,
        });
        await recordEvent(tx, orderId, 'REWORK_REQUESTED', actor.userId, body.inspectionNotes);
        await notify(tx, {
          userId: await labManagerUserId(tx, order.laboratoryId!),
          type: 'ORDER_REWORK_REQUESTED',
          title: 'طلب معاد لإعادة العمل',
          message: `${orderCode(orderId)}: ${body.inspectionNotes}`,
          referenceType: 'ORDER',
          referenceId: orderId,
        });
        return inspection.id;
      })
      .catch(async (error) => {
        await Promise.all(stored.map((s) => storage.remove(s.storageKey)));
        throw error;
      });
    created(res, await inspectionById(orderId, inspectionId));
  },
);

/* ---------- Invoices ---------- */

fulfillmentRouter.post('/orders/:orderId/invoice', auth('LAB_MANAGER'), async (req, res) => {
  const actor = labOf(res);
  const orderId = idParam(req, 'orderId');
  const invoiceId = await db.transaction(async (tx) => {
    const order = await accessibleOrder(tx, orderId, actor);
    const finished = ['READY_FOR_DELIVERY', 'DELIVERED_AWAITING_INSPECTION', 'REWORK_REQUIRED', 'ACCEPTED_AWAITING_PAYMENT'];
    if (!finished.includes(order.status)) throw conflict('تصدر الفاتورة بعد جاهزية التعويض للتسليم', 'INVALID_ORDER_STATE');
    const [row] = await tx
      .insert(invoices)
      .values({
        invoiceNumber: `PENDING-${orderId}`,
        orderId,
        laboratoryId: actor.laboratoryId,
        dentistId: order.dentistId,
        totalAmount: order.agreedPrice!,
        currency: order.currency,
        status: order.status === 'ACCEPTED_AWAITING_PAYMENT' ? 'PAYABLE' : 'ISSUED',
      })
      .onConflictDoNothing({ target: invoices.orderId })
      .returning();
    if (!row) throw conflict('صدرت فاتورة لهذا الطلب مسبقاً', 'INVOICE_EXISTS');
    const invoiceNumber = `INV-${row.issueDate.getUTCFullYear()}-${String(row.id).padStart(6, '0')}`;
    await tx.update(invoices).set({ invoiceNumber }).where(eq(invoices.id, row.id));
    await notify(tx, {
      userId: await dentistUserId(tx, order.dentistId),
      type: 'INVOICE_ISSUED',
      title: 'فاتورة جديدة',
      message: `الفاتورة ${invoiceNumber} بقيمة ${order.agreedPrice} ${order.currency}. يُفعّل الدفع بعد قبول التعويض.`,
      referenceType: 'INVOICE',
      referenceId: row.id,
    });
    return row.id;
  });
  created(res, (await invoiceDtos(db, [invoiceId]))[0]);
});

const invoiceScope = (actor: Actor) =>
  actor.role === 'DENTIST' ? eq(invoices.dentistId, actor.dentistId!) : eq(invoices.laboratoryId, actor.laboratoryId!);

fulfillmentRouter.get('/invoices', auth('DENTIST', 'LAB_MANAGER'), async (req, res) => {
  const q = parse(
    paginationSchema.extend({ status: z.enum(INVOICE_STATUSES).optional(), orderId: z.coerce.number().int().positive().optional() }),
    req.query,
  );
  const where = and(
    invoiceScope(actorOf(res)),
    q.status ? eq(invoices.status, q.status) : undefined,
    q.orderId ? eq(invoices.orderId, q.orderId) : undefined,
  );
  const [total] = await db.select({ n: count() }).from(invoices).where(where);
  const rows = await db.select({ id: invoices.id }).from(invoices).where(where).orderBy(desc(invoices.id)).limit(q.limit).offset(offsetOf(q));
  paginated(res, await invoiceDtos(db, rows.map((r) => r.id)), total!.n, q);
});

async function ownedInvoice(tx: DB, invoiceId: number, actor: Actor) {
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!invoice) throw notFound('الفاتورة غير موجودة');
  const owns = actor.role === 'DENTIST' ? invoice.dentistId === actor.dentistId : invoice.laboratoryId === actor.laboratoryId;
  if (!owns) throw forbidden();
  return invoice;
}

fulfillmentRouter.get('/invoices/:invoiceId', auth('DENTIST', 'LAB_MANAGER'), async (req, res) => {
  const invoice = await ownedInvoice(db, idParam(req, 'invoiceId'), actorOf(res));
  ok(res, (await invoiceDtos(db, [invoice.id]))[0]);
});

/** Return URLs must point back to our own frontend (no open redirects). */
export const isFrontendUrl = (url: string) => {
  try {
    return new URL(url).origin === new URL(env.FRONTEND_URL).origin;
  } catch {
    return false;
  }
};

const returnUrl = z.string().url().refine(isFrontendUrl, 'رابط العودة يجب أن يكون ضمن المنصة');

fulfillmentRouter.post('/invoices/:invoiceId/pay', auth('DENTIST'), async (req, res) => {
  const body = parse(z.object({ successUrl: returnUrl.optional(), cancelUrl: returnUrl.optional() }), req.body);
  const invoice = await ownedInvoice(db, idParam(req, 'invoiceId'), actorOf(res));
  if (invoice.status === 'PAID') throw conflict('هذه الفاتورة مدفوعة مسبقاً', 'INVOICE_ALREADY_PAID');
  const [order] = await db.select().from(orders).where(eq(orders.id, invoice.orderId));
  if (order!.status !== 'ACCEPTED_AWAITING_PAYMENT' || invoice.status === 'ISSUED') {
    throw conflict('Invoice cannot be paid before confirming acceptance of the delivered prosthesis.', 'PRODUCT_NOT_ACCEPTED');
  }

  const stale = await db
    .update(payments)
    .set({ status: 'CANCELLED' })
    .where(and(eq(payments.invoiceId, invoice.id), eq(payments.status, 'PENDING')))
    .returning();
  await Promise.all(stale.map((p) => p.stripeSessionId && expireCheckout(p.stripeSessionId)));

  const [payment] = await db
    .insert(payments)
    .values({
      invoiceId: invoice.id,
      amount: invoice.totalAmount,
      currency: invoice.currency,
      status: 'PENDING',
      method: 'STRIPE_CARD',
    })
    .returning();
  const back = `${env.FRONTEND_URL}/dentist/invoices/${invoice.id}`;
  const session = await createCheckout({
    paymentId: payment!.id,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    amountMinor: Math.round(invoice.totalAmount * 100),
    currency: invoice.currency,
    successUrl: body.successUrl ?? `${back}?payment=success`,
    cancelUrl: body.cancelUrl ?? `${back}?payment=cancelled`,
  });
  await db.update(payments).set({ stripeSessionId: session.id }).where(eq(payments.id, payment!.id));
  ok(res, { paymentId: payment!.id, stripeSessionId: session.id, checkoutUrl: session.url });
});

/* ---------- Webhook ---------- */

async function paymentNotices(tx: DB, invoice: typeof invoices.$inferSelect, succeeded: boolean) {
  const base: Omit<NewNotification, 'userId'> = {
    type: succeeded ? 'PAYMENT_SUCCEEDED' : 'PAYMENT_FAILED',
    title: succeeded ? 'تم الدفع بنجاح' : 'فشلت عملية الدفع',
    message: succeeded
      ? `سُددت الفاتورة ${invoice.invoiceNumber} بقيمة ${invoice.totalAmount} ${invoice.currency}.`
      : `لم تكتمل عملية دفع الفاتورة ${invoice.invoiceNumber}، يمكن إعادة المحاولة.`,
    referenceType: 'INVOICE',
    referenceId: invoice.id,
  };
  await notify(
    tx,
    { ...base, userId: await dentistUserId(tx, invoice.dentistId) },
    { ...base, userId: await labManagerUserId(tx, invoice.laboratoryId) },
  );
}

async function findPayment(tx: DB, sessionId: string | null, paymentId: number | null) {
  const condition = sessionId ? eq(payments.stripeSessionId, sessionId) : paymentId ? eq(payments.id, paymentId) : null;
  if (!condition) return null;
  const [row] = await tx
    .select({ payment: payments, invoice: invoices })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .where(condition);
  return row ?? null;
}

async function settle(tx: DB, sessionId: string, amountMinor: number | null, reference: string | null) {
  const found = await findPayment(tx, sessionId, null);
  if (!found || found.payment.status === 'SUCCEEDED') return;
  const { payment, invoice } = found;
  if (amountMinor !== null && amountMinor !== Math.round(payment.amount * 100)) {
    throw badRequest('المبلغ المدفوع لا يطابق الفاتورة', undefined, 'AMOUNT_MISMATCH');
  }
  await tx
    .update(payments)
    .set({ status: 'SUCCEEDED', transactionReference: reference ?? sessionId, paymentDate: new Date() })
    .where(eq(payments.id, payment.id));
  if (invoice.status === 'PAID') return;
  await tx.update(invoices).set({ status: 'PAID', paidAt: new Date() }).where(eq(invoices.id, invoice.id));
  await transition(tx, invoice.orderId, ['ACCEPTED_AWAITING_PAYMENT'], { status: 'COMPLETED' });
  await recordEvent(tx, invoice.orderId, 'COMPLETED', null);
  await paymentNotices(tx, invoice, true);
}

async function markUnpaid(tx: DB, sessionId: string | null, paymentId: number | null, status: 'FAILED' | 'CANCELLED') {
  const found = await findPayment(tx, sessionId, paymentId);
  if (!found || found.payment.status !== 'PENDING') return;
  await tx.update(payments).set({ status, paymentDate: new Date() }).where(eq(payments.id, found.payment.id));
  if (status === 'FAILED' && found.invoice.status !== 'PAID') {
    await tx.update(invoices).set({ status: 'PAYMENT_FAILED' }).where(eq(invoices.id, found.invoice.id));
    await paymentNotices(tx, found.invoice, false);
  }
}

export async function processStripeEvent(event: Stripe.Event) {
  await db.transaction(async (tx) => {
    const [fresh] = await tx.insert(stripeEvents).values({ id: event.id }).onConflictDoNothing().returning();
    if (!fresh) return;
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object;
        if (session.payment_status !== 'paid') return;
        const reference = typeof session.payment_intent === 'string' ? session.payment_intent : null;
        await settle(tx, session.id, session.amount_total, reference);
        return;
      }
      case 'checkout.session.async_payment_failed':
        await markUnpaid(tx, event.data.object.id, null, 'FAILED');
        return;
      case 'checkout.session.expired':
        await markUnpaid(tx, event.data.object.id, null, 'CANCELLED');
        return;
      case 'payment_intent.payment_failed': {
        const paymentId = Number(event.data.object.metadata?.paymentId);
        if (paymentId) await markUnpaid(tx, null, paymentId, 'FAILED');
        return;
      }
    }
  });
}

/** Mounted before the JSON parser: the signature is computed over the raw bytes. */
export const webhookRouter = Router();
webhookRouter.post(
  '/payments/stripe/webhook',
  express.raw({ type: () => true, limit: '1mb' }),
  async (req: Request, res: Response) => {
    const signature = req.headers['stripe-signature'];
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(req.body as Buffer, signature as string, webhookSecret);
    } catch {
      throw badRequest('Invalid Stripe signature', undefined, 'INVALID_SIGNATURE');
    }
    await processStripeEvent(event);
    ok(res, { received: true });
  },
);
