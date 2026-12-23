import { and, asc, count, desc, eq, exists, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db, type DB } from '../db/client.js';
import {
  dentists, marketplacePosts, orderAttachments, orderItems, orders, priceOffers, prosthesisTypes,
} from '../db/schema.js';
import { POST_STATUSES } from '../db/enums.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import {
  created, dateTime, idParam, likeTerm, offsetOf, ok, paginated, paginationSchema, parse,
} from '../lib/http.js';
import { notify } from '../lib/notify.js';
import {
  accessibleOrder, assertLabAvailable, dentistUserId, labManagerUserId, orderCode, recordEvent, transition,
} from '../lib/orderFlow.js';
import { actorOf, auth, dentistOf, labOf, type Actor } from '../middleware/auth.js';
import { attachmentDto, itemsByOrder, offerDtos, orderDetail, orderSummary } from '../serializers/orders.js';
import { longText } from './common.js';
import { labCanMake } from './orders.js';

export const marketplaceRouter = Router();

const offerBody = z.object({
  proposedPrice: z.number().min(0.01, 'السعر يجب أن يكون أكبر من صفر').max(1_000_000),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'رمز عملة من 3 أحرف').default('USD'),
  estimatedDeliveryDate: dateTime.refine((d) => d.getTime() > Date.now(), 'يجب أن يكون الموعد في المستقبل'),
  notes: longText.optional(),
});

marketplaceRouter.post('/orders/:orderId/lab-reject', auth('LAB_MANAGER'), async (req, res) => {
  const { rejectionReason } = parse(
    z.object({ rejectionReason: z.string().trim().min(5, 'سبب الرفض 5 محارف على الأقل').max(1000) }),
    req.body,
  );
  const actor = labOf(res);
  const orderId = idParam(req, 'orderId');
  await db.transaction(async (tx) => {
    await accessibleOrder(tx, orderId, actor);
    const order = await transition(tx, orderId, ['PENDING_LAB_OFFER'], { status: 'REJECTED_BY_LAB', rejectionReason });
    await recordEvent(tx, orderId, 'LAB_REJECTED', actor.userId, rejectionReason);
    await notify(tx, {
      userId: await dentistUserId(tx, order.dentistId),
      type: 'ORDER_REJECTED_BY_LAB',
      title: 'المخبر رفض الطلب',
      message: `رُفض الطلب ${orderCode(orderId)}: ${rejectionReason}`,
      referenceType: 'ORDER',
      referenceId: orderId,
    });
  });
  ok(res, await orderSummary(db, orderId));
});

marketplaceRouter.post('/orders/:orderId/offers', auth('LAB_MANAGER'), async (req, res) => {
  const body = parse(offerBody, req.body);
  const actor = labOf(res);
  const orderId = idParam(req, 'orderId');
  const offer = await db.transaction(async (tx) => {
    await accessibleOrder(tx, orderId, actor);
    const order = await transition(
      tx, orderId, ['PENDING_LAB_OFFER'], { status: 'OFFER_SENT' }, 'لا يقبل هذا الطلب عرض سعر مباشراً حالياً',
    );
    const [row] = await tx
      .insert(priceOffers)
      .values({ ...body, notes: body.notes || null, orderId, laboratoryId: actor.laboratoryId, status: 'PENDING' })
      .returning();
    await recordEvent(tx, orderId, 'OFFER_SENT', actor.userId);
    await notify(tx, {
      userId: await dentistUserId(tx, order.dentistId),
      type: 'PRICE_OFFER_RECEIVED',
      title: 'وصلك عرض سعر',
      message: `عرض بقيمة ${body.proposedPrice} ${body.currency} للطلب ${orderCode(orderId)}.`,
      referenceType: 'ORDER',
      referenceId: orderId,
    });
    return row!;
  });
  created(res, (await offerDtos(db, [offer]))[0]);
});

/* ---------- Marketplace posts ---------- */

async function postDtos(tx: DB, postIds: number[], actor: Actor) {
  if (!postIds.length) return [];
  const rows = await tx
    .select({ post: marketplacePosts, order: orders, clinicLocation: dentists.clinicLocation })
    .from(marketplacePosts)
    .innerJoin(orders, eq(orders.id, marketplacePosts.orderId))
    .innerJoin(dentists, eq(dentists.id, orders.dentistId))
    .where(inArray(marketplacePosts.id, postIds));
  const orderIds = rows.map((r) => r.order.id);
  const items = await itemsByOrder(tx, orderIds);
  const attachments = await tx
    .select()
    .from(orderAttachments)
    .where(and(inArray(orderAttachments.orderId, orderIds), ne(orderAttachments.purpose, 'REWORK_EVIDENCE')))
    .orderBy(asc(orderAttachments.id));
  const offers = await tx.select().from(priceOffers).where(inArray(priceOffers.postId, postIds)).orderBy(asc(priceOffers.proposedPrice));
  const offerViews = await offerDtos(tx, offers);
  const byId = new Map(rows.map((r) => [r.post.id, r]));
  const isLab = actor.role === 'LAB_MANAGER';
  return postIds.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const { post, order } = row;
    const all = offerViews.filter((o) => o.postId === id);
    const filesVisible = !isLab || post.status === 'OPEN' || order.laboratoryId === actor.laboratoryId;
    return [{
      postId: id,
      orderId: order.id,
      postStatus: post.status,
      publicationDate: post.publicationDate,
      closingDate: post.closingDate,
      requestedDeliveryDate: order.requestedDeliveryDate,
      clinicLocation: row.clinicLocation,
      items: items.get(order.id) ?? [],
      attachments: (filesVisible ? attachments.filter((a) => a.orderId === order.id) : []).map((a) => {
        const dto = attachmentDto(a);
        // Original names may identify the patient; laboratories get a neutral one.
        if (isLab) dto.fileName = `file-${a.id}${a.fileName.slice(a.fileName.lastIndexOf('.')).toLowerCase()}`;
        return dto;
      }),
      offersCount: all.length,
      offers: isLab ? all.filter((o) => o.laboratoryId === actor.laboratoryId) : all,
    }];
  });
}

marketplaceRouter.post('/marketplace/posts', auth('DENTIST'), async (req, res) => {
  const { orderId } = parse(z.object({ orderId: z.number().int().positive() }), req.body);
  const actor = dentistOf(res);
  const postId = await db.transaction(async (tx) => {
    const current = await accessibleOrder(tx, orderId, actor);
    if (current.requestedDeliveryDate < new Date()) {
      throw conflict('انقضى موعد التسليم المطلوب، حدّث الطلب قبل نشره', 'DELIVERY_DATE_PASSED');
    }
    await transition(
      tx, orderId, ['DRAFT', 'REJECTED_BY_LAB'],
      { status: 'OPEN_IN_MARKETPLACE', orderType: 'OPEN', laboratoryId: null, rejectionReason: null },
      'لا يمكن نشر هذا الطلب في حالته الحالية',
    );
    const [post] = await tx.insert(marketplacePosts).values({ orderId, status: 'OPEN' }).returning();
    await recordEvent(tx, orderId, 'PUBLISHED', actor.userId);
    return post!.id;
  });
  created(res, (await postDtos(db, [postId], actor))[0]);
});

/** Posts a lab may see: open ones it can make, or any it has already bid on. */
const labVisibility = (laboratoryId: number) => {
  const bid = exists(
    db.select().from(priceOffers)
      .where(and(eq(priceOffers.postId, marketplacePosts.id), eq(priceOffers.laboratoryId, laboratoryId))),
  );
  return { bid, open: and(eq(marketplacePosts.status, 'OPEN'), labCanMake(laboratoryId)) };
};

marketplaceRouter.get('/marketplace/posts', auth('DENTIST', 'LAB_MANAGER'), async (req, res) => {
  const q = parse(
    paginationSchema.extend({
      prosthesisTypeId: z.coerce.number().int().positive().optional(),
      material: z.string().trim().max(100).optional(),
      status: z.enum(POST_STATUSES).optional(),
    }),
    req.query,
  );
  const actor = actorOf(res);
  let scope;
  if (actor.role === 'DENTIST') {
    scope = and(eq(orders.dentistId, actor.dentistId!), q.status ? eq(marketplacePosts.status, q.status) : undefined);
  } else {
    const visibility = labVisibility(actor.laboratoryId!);
    scope = !q.status || q.status === 'OPEN' ? visibility.open : and(eq(marketplacePosts.status, q.status), visibility.bid);
  }
  const itemMatch = (condition: ReturnType<typeof and>) =>
    exists(
      db.select().from(orderItems)
        .innerJoin(prosthesisTypes, eq(prosthesisTypes.id, orderItems.prosthesisTypeId))
        .where(and(eq(orderItems.orderId, orders.id), condition)),
    );
  const where = and(
    scope,
    q.prosthesisTypeId ? itemMatch(eq(orderItems.prosthesisTypeId, q.prosthesisTypeId)) : undefined,
    q.material ? itemMatch(ilike(orderItems.material, likeTerm(q.material))) : undefined,
    q.search
      ? itemMatch(or(ilike(prosthesisTypes.name, likeTerm(q.search)), ilike(orderItems.material, likeTerm(q.search))))
      : undefined,
  );
  const [total] = await db
    .select({ n: count() })
    .from(marketplacePosts)
    .innerJoin(orders, eq(orders.id, marketplacePosts.orderId))
    .where(where);
  const rows = await db
    .select({ id: marketplacePosts.id })
    .from(marketplacePosts)
    .innerJoin(orders, eq(orders.id, marketplacePosts.orderId))
    .where(where)
    .orderBy(sql`(${marketplacePosts.status} = 'OPEN') desc`, desc(marketplacePosts.id))
    .limit(q.limit)
    .offset(offsetOf(q));
  paginated(res, await postDtos(db, rows.map((r) => r.id), actor), total!.n, q);
});

async function findPost(tx: DB, postId: number) {
  const [row] = await tx
    .select({ post: marketplacePosts, order: orders })
    .from(marketplacePosts)
    .innerJoin(orders, eq(orders.id, marketplacePosts.orderId))
    .where(eq(marketplacePosts.id, postId));
  if (!row) throw notFound('المنشور غير موجود');
  return row;
}

marketplaceRouter.get('/marketplace/posts/:postId', auth('DENTIST', 'LAB_MANAGER'), async (req, res) => {
  const actor = actorOf(res);
  const { post, order } = await findPost(db, idParam(req, 'postId'));
  if (actor.role === 'DENTIST') {
    if (order.dentistId !== actor.dentistId) throw forbidden('هذا المنشور لا يخصك');
  } else {
    const visibility = labVisibility(actor.laboratoryId!);
    const [visible] = await db
      .select({ id: marketplacePosts.id })
      .from(marketplacePosts)
      .where(and(eq(marketplacePosts.id, post.id), or(visibility.open, visibility.bid)));
    if (!visible) throw forbidden('هذا المنشور غير متاح لمخبرك');
  }
  ok(res, (await postDtos(db, [post.id], actor))[0]);
});

marketplaceRouter.post('/marketplace/posts/:postId/offers', auth('LAB_MANAGER'), async (req, res) => {
  const body = parse(offerBody, req.body);
  const actor = labOf(res);
  const offer = await db.transaction(async (tx) => {
    const { post, order } = await findPost(tx, idParam(req, 'postId'));
    if (post.status !== 'OPEN') throw conflict('المنشور مغلق ولا يستقبل عروضاً', 'POST_CLOSED');
    const [capable] = await tx
      .select({ id: marketplacePosts.id })
      .from(marketplacePosts)
      .where(and(eq(marketplacePosts.id, post.id), labCanMake(actor.laboratoryId)));
    if (!capable) throw forbidden('الطلب خارج أنواع التعويضات التي يقدمها مخبرك');
    const [row] = await tx
      .insert(priceOffers)
      .values({
        ...body,
        notes: body.notes || null,
        orderId: order.id,
        postId: post.id,
        laboratoryId: actor.laboratoryId,
        status: 'PENDING',
      })
      .onConflictDoNothing()
      .returning();
    if (!row) throw conflict('قدّم مخبرك عرضاً على هذا المنشور مسبقاً', 'DUPLICATE_OFFER');
    await notify(tx, {
      userId: await dentistUserId(tx, order.dentistId),
      type: 'PRICE_OFFER_RECEIVED',
      title: 'عرض جديد على منشورك',
      message: `عرض بقيمة ${body.proposedPrice} ${body.currency} للطلب ${orderCode(order.id)}.`,
      referenceType: 'MARKETPLACE_POST',
      referenceId: post.id,
    });
    return row;
  });
  created(res, (await offerDtos(db, [offer]))[0]);
});

async function rejectPending(tx: DB, offers: (typeof priceOffers.$inferSelect)[], orderId: number) {
  for (const offer of offers) {
    await notify(tx, {
      userId: await labManagerUserId(tx, offer.laboratoryId),
      type: 'PRICE_OFFER_REJECTED',
      title: 'لم يتم اختيار عرضك',
      message: `لم يُعتمد عرضك للطلب ${orderCode(orderId)}.`,
      referenceType: offer.postId ? 'MARKETPLACE_POST' : 'ORDER',
      referenceId: offer.postId ?? orderId,
    });
  }
}

marketplaceRouter.patch('/marketplace/posts/:postId/close', auth('DENTIST'), async (req, res) => {
  const actor = dentistOf(res);
  const postId = idParam(req, 'postId');
  await db.transaction(async (tx) => {
    const { order } = await findPost(tx, postId);
    if (order.dentistId !== actor.dentistId) throw forbidden('هذا المنشور لا يخصك');
    const [closed] = await tx
      .update(marketplacePosts)
      .set({ status: 'CLOSED', closingDate: new Date() })
      .where(and(eq(marketplacePosts.id, postId), eq(marketplacePosts.status, 'OPEN')))
      .returning();
    if (!closed) throw conflict('المنشور مغلق مسبقاً', 'POST_CLOSED');
    // The order goes back to draft so it can be sent directly or published again.
    await transition(tx, order.id, ['OPEN_IN_MARKETPLACE'], { status: 'DRAFT', orderType: 'DRAFT' });
    const offers = await tx
      .update(priceOffers)
      .set({ status: 'NOT_SELECTED', decidedAt: new Date() })
      .where(and(eq(priceOffers.postId, postId), eq(priceOffers.status, 'PENDING')))
      .returning();
    await rejectPending(tx, offers, order.id);
    await recordEvent(tx, order.id, 'POST_CLOSED', actor.userId);
  });
  ok(res, (await postDtos(db, [postId], actor))[0]);
});

/* ---------- Offer decisions ---------- */

async function ownedOffer(tx: DB, offerId: number, actor: Actor) {
  const [offer] = await tx.select().from(priceOffers).where(eq(priceOffers.id, offerId));
  if (!offer) throw notFound('العرض غير موجود');
  const order = await accessibleOrder(tx, offer.orderId, actor);
  return { offer, order };
}

marketplaceRouter.post('/offers/:offerId/accept', auth('DENTIST'), async (req, res) => {
  const actor = dentistOf(res);
  const orderId = await db.transaction(async (tx) => {
    const { offer, order } = await ownedOffer(tx, idParam(req, 'offerId'), actor);
    // Serialises concurrent decisions on the same order.
    await tx.select({ id: orders.id }).from(orders).where(eq(orders.id, order.id)).for('update');
    await assertLabAvailable(tx, offer.laboratoryId);
    const [accepted] = await tx
      .update(priceOffers)
      .set({ status: 'ACCEPTED', decidedAt: new Date() })
      .where(and(eq(priceOffers.id, offer.id), eq(priceOffers.status, 'PENDING')))
      .returning();
    if (!accepted) throw conflict('لم يعد هذا العرض متاحاً', 'OFFER_NOT_PENDING');
    await transition(
      tx,
      order.id,
      offer.postId ? ['OPEN_IN_MARKETPLACE'] : ['OFFER_SENT'],
      {
        status: 'AGREED',
        laboratoryId: offer.laboratoryId,
        agreedPrice: offer.proposedPrice,
        currency: offer.currency,
        agreedDeliveryDate: offer.estimatedDeliveryDate,
      },
    );
    const others = await tx
      .update(priceOffers)
      .set({ status: 'NOT_SELECTED', decidedAt: new Date() })
      .where(and(eq(priceOffers.orderId, order.id), eq(priceOffers.status, 'PENDING')))
      .returning();
    if (offer.postId) {
      await tx.update(marketplacePosts).set({ status: 'AWARDED', closingDate: new Date() })
        .where(eq(marketplacePosts.id, offer.postId));
    }
    await recordEvent(tx, order.id, 'AGREED', actor.userId);
    await notify(tx, {
      userId: await labManagerUserId(tx, offer.laboratoryId),
      type: offer.postId ? 'MARKETPLACE_OFFER_SELECTED' : 'PRICE_OFFER_ACCEPTED',
      title: offer.postId ? 'تم اختيار عرضك' : 'وافق الطبيب على عرضك',
      message: `الطلب ${orderCode(order.id)} أصبح معتمداً لديك، يمكنك توزيع المهام.`,
      referenceType: 'ORDER',
      referenceId: order.id,
    });
    await rejectPending(tx, others, order.id);
    return order.id;
  });
  ok(res, await orderDetail(db, orderId, actor));
});

marketplaceRouter.post('/offers/:offerId/reject', auth('DENTIST'), async (req, res) => {
  const { reason } = parse(z.object({ reason: longText.optional() }), req.body);
  const actor = dentistOf(res);
  const offer = await db.transaction(async (tx) => {
    const found = await ownedOffer(tx, idParam(req, 'offerId'), actor);
    const [rejected] = await tx
      .update(priceOffers)
      .set({ status: 'REJECTED', decidedAt: new Date() })
      .where(and(eq(priceOffers.id, found.offer.id), eq(priceOffers.status, 'PENDING')))
      .returning();
    if (!rejected) throw conflict('لم يعد هذا العرض متاحاً', 'OFFER_NOT_PENDING');
    // Refusing a direct offer closes the order; on the marketplace the post stays open.
    if (!rejected.postId) {
      await transition(tx, rejected.orderId, ['OFFER_SENT'], {
        status: 'OFFER_REJECTED_CLOSED',
        rejectionReason: reason || null,
      });
      await recordEvent(tx, rejected.orderId, 'OFFER_REJECTED', actor.userId, reason);
    }
    await notify(tx, {
      userId: await labManagerUserId(tx, rejected.laboratoryId),
      type: 'PRICE_OFFER_REJECTED',
      title: 'رفض الطبيب عرض السعر',
      message: `رُفض عرضك للطلب ${orderCode(rejected.orderId)}${reason ? `: ${reason}` : '.'}`,
      referenceType: rejected.postId ? 'MARKETPLACE_POST' : 'ORDER',
      referenceId: rejected.postId ?? rejected.orderId,
    });
    return rejected;
  });
  ok(res, (await offerDtos(db, [offer]))[0]);
});
