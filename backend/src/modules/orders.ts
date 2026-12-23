import { and, desc, eq, exists, ilike, lt, lte, gte, notExists, notInArray, or, sql } from 'drizzle-orm';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { db, type DB } from '../db/client.js';
import {
  dentists, laboratories, labProsthesisTypes, marketplacePosts, orderAttachments, orderItems, orderNotes,
  orders, patientCases, priceOffers, users,
} from '../db/schema.js';
import { ATTACHMENT_PURPOSES, NOTE_TYPES, ORDER_STATUSES, ORDER_TYPES } from '../db/enums.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import {
  created, dateString, dateTime, endOfDay, idParam, likeTerm, offsetOf, ok, paginated, paginationSchema, parse,
  queryBool, startOfDay,
} from '../lib/http.js';
import { notify } from '../lib/notify.js';
import {
  accessibleOrder, assertLabAvailable, labManagerUserId, orderCode, recordEvent, technicianHasOrder, transition,
} from '../lib/orderFlow.js';
import { storage } from '../lib/storage.js';
import { filesOf, MEDICAL_FILES, upload } from '../lib/uploads.js';
import { actorOf, auth, dentistOf, type Actor } from '../middleware/auth.js';
import { attachmentDto, noteDtos, orderDetail, orderSummaries, orderSummary } from '../serializers/orders.js';
import { assertActiveTypes, longText } from './common.js';

export const ordersRouter = Router();

const FDI = [1, 2, 3, 4].flatMap((quadrant) => [1, 2, 3, 4, 5, 6, 7, 8].map((tooth) => quadrant * 10 + tooth));

const itemSchema = z.object({
  prosthesisTypeId: z.number().int().positive(),
  fdiToothNumbers: z
    .array(z.number().int().refine((n) => FDI.includes(n), 'رقم سن غير صالح وفق ترقيم FDI'))
    .min(1, 'حدد سناً واحداً على الأقل')
    .max(32)
    .refine((list) => new Set(list).size === list.length, 'أرقام أسنان مكررة'),
  material: z.string().trim().min(1, 'المادة مطلوبة').max(100),
  color: z.string().trim().min(1, 'اللون مطلوب').max(100),
  measurements: longText.optional(),
  technicalSpecifications: longText.optional(),
});

/** Internal clinic code only: spaces are refused so that patient names cannot be typed in. */
const patientCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{1,39}$/, 'رمز داخلي فقط (أحرف لاتينية وأرقام و - _ . /) دون أي اسم للمريض');

const futureDate = dateTime.refine((d) => d.getTime() > Date.now(), 'يجب أن يكون الموعد في المستقبل');

const createSchema = z.object({
  patientCode,
  requestedDeliveryDate: futureDate,
  generalInstructions: longText.optional(),
  laboratoryId: z.number().int().positive().nullish(),
  items: z.array(itemSchema).min(1, 'أضف تعويضاً واحداً على الأقل').max(20),
});

async function insertItems(tx: DB, orderId: number, items: z.infer<typeof itemSchema>[]) {
  await assertActiveTypes(tx, items.map((i) => i.prosthesisTypeId), 'items.prosthesisTypeId');
  await tx.insert(orderItems).values(items.map((i) => ({ ...i, orderId })));
}

async function dispatchNotice(tx: DB, orderId: number, laboratoryId: number) {
  await notify(tx, {
    userId: await labManagerUserId(tx, laboratoryId),
    type: 'DIRECT_ORDER_RECEIVED',
    title: 'طلب مباشر جديد',
    message: `وصلك طلب تعويض جديد ${orderCode(orderId)} بانتظار مراجعتك.`,
    referenceType: 'ORDER',
    referenceId: orderId,
  });
}

ordersRouter.post('/orders', auth('DENTIST'), async (req, res) => {
  const body = parse(createSchema, req.body);
  const actor = dentistOf(res);
  const orderId = await db.transaction(async (tx) => {
    if (body.laboratoryId) await assertLabAvailable(tx, body.laboratoryId);
    await tx.insert(patientCases).values({ dentistId: actor.dentistId, patientCode: body.patientCode }).onConflictDoNothing();
    const [patientCase] = await tx
      .select()
      .from(patientCases)
      .where(and(eq(patientCases.dentistId, actor.dentistId), eq(patientCases.patientCode, body.patientCode)));
    const [order] = await tx
      .insert(orders)
      .values({
        caseId: patientCase!.id,
        dentistId: actor.dentistId,
        laboratoryId: body.laboratoryId ?? null,
        orderType: body.laboratoryId ? 'DIRECT' : 'DRAFT',
        status: body.laboratoryId ? 'PENDING_LAB_OFFER' : 'DRAFT',
        requestedDeliveryDate: body.requestedDeliveryDate,
        generalInstructions: body.generalInstructions || null,
      })
      .returning();
    await insertItems(tx, order!.id, body.items);
    await recordEvent(tx, order!.id, 'CREATED', actor.userId);
    if (body.laboratoryId) {
      await recordEvent(tx, order!.id, 'SENT_TO_LAB', actor.userId);
      await dispatchNotice(tx, order!.id, body.laboratoryId);
    }
    return order!.id;
  });
  created(res, await orderDetail(db, orderId, actor));
});

ordersRouter.get('/orders', auth('DENTIST', 'LAB_MANAGER'), async (req, res) => {
  const q = parse(
    paginationSchema.extend({
      status: z.enum(ORDER_STATUSES).optional(),
      orderType: z.enum(ORDER_TYPES).optional(),
      patientCode: z.string().trim().max(40).optional(),
      prosthesisTypeId: z.coerce.number().int().positive().optional(),
      overdueOnly: queryBool.optional(),
      fromDate: dateString.optional(),
      toDate: dateString.optional(),
    }),
    req.query,
  );
  const actor = actorOf(res);
  const code = q.search?.match(/^(?:TL-)?(\d+)$/i)?.[1];
  const codeId = code ? Number(code) - (q.search!.toUpperCase().startsWith('TL-') ? 1000 : 0) : undefined;
  const where = and(
    actor.role === 'DENTIST' ? eq(orders.dentistId, actor.dentistId!) : eq(orders.laboratoryId, actor.laboratoryId!),
    q.status ? eq(orders.status, q.status) : undefined,
    q.orderType ? eq(orders.orderType, q.orderType) : undefined,
    q.patientCode ? ilike(patientCases.patientCode, likeTerm(q.patientCode)) : undefined,
    q.prosthesisTypeId
      ? exists(
          db.select().from(orderItems)
            .where(and(eq(orderItems.orderId, orders.id), eq(orderItems.prosthesisTypeId, q.prosthesisTypeId))),
        )
      : undefined,
    q.overdueOnly
      ? and(
          lt(sql`coalesce(${orders.agreedDeliveryDate}, ${orders.requestedDeliveryDate})`, sql`now()`),
          notInArray(orders.status, [
            'DRAFT', 'DELIVERED_AWAITING_INSPECTION', 'ACCEPTED_AWAITING_PAYMENT', 'COMPLETED', 'CANCELLED',
            'OFFER_REJECTED_CLOSED', 'REJECTED_BY_LAB',
          ]),
        )
      : undefined,
    q.fromDate ? gte(orders.createdAt, startOfDay(q.fromDate)) : undefined,
    q.toDate ? lte(orders.createdAt, endOfDay(q.toDate)) : undefined,
    q.search
      ? or(
          ilike(patientCases.patientCode, likeTerm(q.search)),
          ilike(users.fullName, likeTerm(q.search)),
          ilike(laboratories.name, likeTerm(q.search)),
          codeId && codeId > 0 && codeId < 2147483647 ? eq(orders.id, codeId) : undefined,
        )
      : undefined,
  );
  const base = () =>
    db
      .select({ id: orders.id, n: sql<number>`count(*) over()::int` })
      .from(orders)
      .innerJoin(patientCases, eq(patientCases.id, orders.caseId))
      .innerJoin(dentists, eq(dentists.id, orders.dentistId))
      .innerJoin(users, eq(users.id, dentists.userId))
      .leftJoin(laboratories, eq(laboratories.id, orders.laboratoryId))
      .where(where)
      .orderBy(desc(orders.createdAt), desc(orders.id));
  const rows = await base().limit(q.limit).offset(offsetOf(q));
  // A page past the end has no rows to carry the window count.
  const total = rows[0]?.n ?? (q.page > 1 ? ((await base().limit(1))[0]?.n ?? 0) : 0);
  paginated(res, await orderSummaries(db, rows.map((r) => r.id)), total, q);
});

ordersRouter.get('/orders/:orderId', auth('DENTIST', 'LAB_MANAGER'), async (req, res) => {
  const order = await accessibleOrder(db, idParam(req, 'orderId'), actorOf(res));
  ok(res, await orderDetail(db, order.id, actorOf(res)));
});

ordersRouter.put('/orders/:orderId', auth('DENTIST'), async (req, res) => {
  const body = parse(
    z.object({
      requestedDeliveryDate: futureDate.optional(),
      generalInstructions: longText.optional(),
      items: z.array(itemSchema).min(1).max(20).optional(),
    }),
    req.body,
  );
  const actor = actorOf(res);
  const orderId = idParam(req, 'orderId');
  await db.transaction(async (tx) => {
    await accessibleOrder(tx, orderId, actor);
    await transition(
      tx,
      orderId,
      ['DRAFT'],
      { requestedDeliveryDate: body.requestedDeliveryDate, generalInstructions: body.generalInstructions },
      'يمكن تعديل الطلب وهو مسودة فقط',
    );
    if (body.items) {
      await tx.update(orderAttachments).set({ itemId: null }).where(eq(orderAttachments.orderId, orderId));
      await tx.delete(orderItems).where(eq(orderItems.orderId, orderId));
      await insertItems(tx, orderId, body.items);
    }
  });
  ok(res, await orderDetail(db, orderId, actor));
});

ordersRouter.post('/orders/:orderId/send-direct', auth('DENTIST'), async (req, res) => {
  const { laboratoryId } = parse(z.object({ laboratoryId: z.number().int().positive() }), req.body);
  const actor = actorOf(res);
  const orderId = idParam(req, 'orderId');
  await db.transaction(async (tx) => {
    const current = await accessibleOrder(tx, orderId, actor);
    await assertLabAvailable(tx, laboratoryId);
    if (current.requestedDeliveryDate < new Date()) {
      throw conflict('انقضى موعد التسليم المطلوب، حدّث الطلب قبل إرساله', 'DELIVERY_DATE_PASSED');
    }
    await transition(tx, orderId, ['DRAFT', 'REJECTED_BY_LAB'], {
      laboratoryId,
      orderType: 'DIRECT',
      status: 'PENDING_LAB_OFFER',
      rejectionReason: null,
    });
    await recordEvent(tx, orderId, 'SENT_TO_LAB', actor.userId);
    await dispatchNotice(tx, orderId, laboratoryId);
  });
  ok(res, await orderDetail(db, orderId, actor));
});

ordersRouter.post('/orders/:orderId/cancel', auth('DENTIST'), async (req, res) => {
  const { reason } = parse(z.object({ reason: longText.optional() }), req.body);
  const actor = actorOf(res);
  const orderId = idParam(req, 'orderId');
  await db.transaction(async (tx) => {
    await accessibleOrder(tx, orderId, actor);
    await transition(
      tx,
      orderId,
      ['DRAFT', 'PENDING_LAB_OFFER', 'OPEN_IN_MARKETPLACE', 'OFFER_SENT', 'REJECTED_BY_LAB'],
      { status: 'CANCELLED' },
      'لا يمكن إلغاء الطلب بعد الاتفاق وبدء التنفيذ',
    );
    await tx.update(marketplacePosts).set({ status: 'CLOSED', closingDate: new Date() })
      .where(and(eq(marketplacePosts.orderId, orderId), eq(marketplacePosts.status, 'OPEN')));
    await tx.update(priceOffers).set({ status: 'NOT_SELECTED', decidedAt: new Date() })
      .where(and(eq(priceOffers.orderId, orderId), eq(priceOffers.status, 'PENDING')));
    await recordEvent(tx, orderId, 'CANCELLED', actor.userId, reason);
  });
  ok(res, await orderSummary(db, orderId));
});

/* ---------- Attachments ---------- */

ordersRouter.post('/orders/:orderId/attachments', auth('DENTIST'), upload('files', MEDICAL_FILES), async (req, res) => {
  const body = parse(
    z.object({
      itemId: z.coerce.number().int().positive().optional(),
      purpose: z.enum(ATTACHMENT_PURPOSES).default('INITIAL_SPEC'),
    }),
    req.body,
  );
  const files = filesOf(res);
  if (!files.length) throw badRequest('اختر ملفاً واحداً على الأقل', [{ field: 'files', message: 'مطلوب' }]);
  if (body.purpose === 'REWORK_EVIDENCE') {
    throw badRequest('صور إعادة العمل تُرفع مع قرار رفض الفحص', [{ field: 'purpose', message: 'غير مسموح هنا' }]);
  }
  const actor = actorOf(res);
  const order = await accessibleOrder(db, idParam(req, 'orderId'), actor);
  if (['CANCELLED', 'OFFER_REJECTED_CLOSED', 'COMPLETED'].includes(order.status)) {
    throw conflict('لا يمكن إضافة ملفات إلى طلب مغلق', 'ORDER_CLOSED');
  }
  if (body.itemId) {
    const [item] = await db.select({ id: orderItems.id }).from(orderItems)
      .where(and(eq(orderItems.id, body.itemId), eq(orderItems.orderId, order.id)));
    if (!item) throw badRequest('التعويض المحدد لا يتبع هذا الطلب', [{ field: 'itemId', message: 'غير صالح' }]);
  }
  const rows = [];
  for (const file of files) {
    const storageKey = await storage.save(file.tmpPath, `orders/${order.id}`, file.originalName, file.mimeType);
    const [row] = await db
      .insert(orderAttachments)
      .values({
        orderId: order.id,
        itemId: body.itemId ?? null,
        purpose: body.purpose,
        fileName: file.originalName,
        fileType: file.mimeType,
        fileSize: file.size,
        storageKey,
        uploadedByUserId: actor.userId,
      })
      .returning();
    rows.push(attachmentDto(row!));
  }
  created(res, rows);
});

ordersRouter.delete('/orders/:orderId/attachments/:attachmentId', auth('DENTIST'), async (req, res) => {
  const order = await accessibleOrder(db, idParam(req, 'orderId'), actorOf(res));
  if (order.status !== 'DRAFT') throw conflict('يمكن حذف المرفقات من المسودة فقط', 'INVALID_ORDER_STATE');
  const [row] = await db
    .delete(orderAttachments)
    .where(and(eq(orderAttachments.id, idParam(req, 'attachmentId')), eq(orderAttachments.orderId, order.id)))
    .returning();
  if (!row) throw notFound('المرفق غير موجود');
  await storage.remove(row.storageKey);
  ok(res, { deleted: true });
});

/** A published order is visible to laboratories that can make every item in it. */
export const labCanMake = (laboratoryId: number) =>
  notExists(
    db.select().from(orderItems).where(
      and(
        eq(orderItems.orderId, marketplacePosts.orderId),
        notInArray(
          orderItems.prosthesisTypeId,
          db.select({ id: labProsthesisTypes.prosthesisTypeId }).from(labProsthesisTypes)
            .where(eq(labProsthesisTypes.laboratoryId, laboratoryId)),
        ),
      ),
    ),
  );

async function canReadAttachment(actor: Actor, order: typeof orders.$inferSelect) {
  if (actor.role === 'DENTIST') return order.dentistId === actor.dentistId;
  if (actor.role === 'TECHNICIAN') return technicianHasOrder(db, actor.technicianId!, order.id);
  if (actor.role !== 'LAB_MANAGER') return false;
  if (order.laboratoryId === actor.laboratoryId) {
    return !['REJECTED_BY_LAB', 'OFFER_REJECTED_CLOSED', 'CANCELLED'].includes(order.status);
  }
  const [open] = await db
    .select({ id: marketplacePosts.id })
    .from(marketplacePosts)
    .where(and(eq(marketplacePosts.orderId, order.id), eq(marketplacePosts.status, 'OPEN'), labCanMake(actor.laboratoryId!)));
  return Boolean(open);
}

export async function sendFile(
  res: Response,
  file: { storageKey: string; fileType: string; fileName: string; fileSize: number },
  disposition: 'inline' | 'attachment',
) {
  let stream;
  try {
    stream = await storage.read(file.storageKey);
  } catch {
    throw notFound('الملف غير متوفر في التخزين');
  }
  res.setHeader('Content-Type', file.fileType);
  res.setHeader('Content-Length', String(file.fileSize));
  res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

async function serveAttachment(req: Request, res: Response, disposition: 'inline' | 'attachment') {
  const [row] = await db
    .select({ attachment: orderAttachments, order: orders })
    .from(orderAttachments)
    .innerJoin(orders, eq(orders.id, orderAttachments.orderId))
    .where(eq(orderAttachments.id, idParam(req, 'attachmentId')));
  if (!row) throw notFound('المرفق غير موجود');
  if (!(await canReadAttachment(actorOf(res), row.order))) throw forbidden('لا تملك صلاحية الوصول إلى هذا الملف');
  await sendFile(res, row.attachment, disposition);
}

ordersRouter.get('/attachments/:attachmentId/preview', auth('DENTIST', 'LAB_MANAGER', 'TECHNICIAN'), (req, res) =>
  serveAttachment(req, res, 'inline'));
ordersRouter.get('/attachments/:attachmentId/download', auth('DENTIST', 'LAB_MANAGER', 'TECHNICIAN'), (req, res) =>
  serveAttachment(req, res, 'attachment'));

/* ---------- Notes ---------- */

async function noteOrder(orderId: number, actor: Actor) {
  if (actor.role !== 'TECHNICIAN') return accessibleOrder(db, orderId, actor);
  if (!(await technicianHasOrder(db, actor.technicianId!, orderId))) throw forbidden('لا توجد مهمة لك على هذا الطلب');
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  return order!;
}

ordersRouter.get('/orders/:orderId/notes', auth('DENTIST', 'LAB_MANAGER', 'TECHNICIAN'), async (req, res) => {
  const order = await noteOrder(idParam(req, 'orderId'), actorOf(res));
  ok(res, await noteDtos(db, order.id));
});

ordersRouter.post('/orders/:orderId/notes', auth('DENTIST', 'LAB_MANAGER'), async (req, res) => {
  const body = parse(
    z.object({ content: z.string().trim().min(1, 'اكتب الملاحظة').max(2000), noteType: z.enum(NOTE_TYPES).optional() }),
    req.body,
  );
  const actor = actorOf(res);
  const order = await noteOrder(idParam(req, 'orderId'), actor);
  const [row] = await db
    .insert(orderNotes)
    .values({
      orderId: order.id,
      authorUserId: actor.userId,
      content: body.content,
      noteType: body.noteType ?? (actor.role === 'DENTIST' ? 'GENERAL' : 'LAB_CLARIFICATION'),
    })
    .returning();
  const notes = await noteDtos(db, order.id);
  created(res, notes.find((n) => n.noteId === row!.id));
});

