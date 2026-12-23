/** Ratings, archives, notifications and signed verification documents. */
import { and, count, desc, eq, exists, gte, ilike, inArray, lte, ne, or } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/client.js';
import {
  notifications, orderAttachments, orderItems, orders, patientCases, ratings, taskAssignments, taskProgress,
  tasks, verificationDocuments,
} from '../db/schema.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import {
  created, dateString, endOfDay, idParam, likeTerm, offsetOf, ok, paginated, paginationSchema, parse, queryBool,
  startOfDay,
} from '../lib/http.js';
import { accessibleOrder } from '../lib/orderFlow.js';
import { isValidDocumentSignature } from '../lib/security.js';
import { actorOf, auth, dentistOf, requirePermission, technicianOf } from '../middleware/auth.js';
import { attachmentDto, itemsByOrder, orderSummaries, ratingDtos } from '../serializers/orders.js';
import { taskDto, taskDtos } from '../serializers/tasks.js';
import { sendFile } from './orders.js';
import { participated } from './production.js';

export const recordsRouter = Router();
export const publicFilesRouter = Router();

const stars = z.number().int().min(1, 'من 1 إلى 5').max(5, 'من 1 إلى 5');

recordsRouter.post('/orders/:orderId/rating', auth('DENTIST'), async (req, res) => {
  const body = parse(
    z.object({ qualityRating: stars, deliveryRating: stars, communicationRating: stars, comment: z.string().trim().max(1000).optional() }),
    req.body,
  );
  const actor = dentistOf(res);
  const order = await accessibleOrder(db, idParam(req, 'orderId'), actor);
  if (order.status !== 'COMPLETED') throw conflict('يمكن التقييم بعد قبول التعويض وإتمام الطلب', 'ORDER_NOT_COMPLETED');
  const [row] = await db
    .insert(ratings)
    .values({
      orderId: order.id,
      laboratoryId: order.laboratoryId!,
      dentistId: actor.dentistId,
      quality: body.qualityRating,
      delivery: body.deliveryRating,
      communication: body.communicationRating,
      comment: body.comment || null,
    })
    .onConflictDoNothing()
    .returning();
  if (!row) throw conflict('قيّمت هذا الطلب مسبقاً', 'ALREADY_RATED');
  created(res, (await ratingDtos(db, and(eq(ratings.id, row.id))))[0]);
});

const positive = z.coerce.number().int().positive().optional();
const hasType = (prosthesisTypeId: number) =>
  exists(
    db.select().from(orderItems)
      .where(and(eq(orderItems.orderId, orders.id), eq(orderItems.prosthesisTypeId, prosthesisTypeId))),
  );

recordsRouter.get('/dentist/archive', auth('DENTIST'), async (req, res) => {
  const q = parse(
    paginationSchema.extend({
      patientCode: z.string().trim().max(40).optional(),
      orderId: positive,
      prosthesisTypeId: positive,
      laboratoryId: positive,
      fromDate: dateString.optional(),
      toDate: dateString.optional(),
    }),
    req.query,
  );
  const where = and(
    eq(orders.dentistId, dentistOf(res).dentistId),
    inArray(orders.status, ['ACCEPTED_AWAITING_PAYMENT', 'COMPLETED', 'CANCELLED', 'OFFER_REJECTED_CLOSED']),
    q.patientCode ? ilike(patientCases.patientCode, likeTerm(q.patientCode)) : undefined,
    q.orderId ? eq(orders.id, q.orderId) : undefined,
    q.prosthesisTypeId ? hasType(q.prosthesisTypeId) : undefined,
    q.laboratoryId ? eq(orders.laboratoryId, q.laboratoryId) : undefined,
    q.fromDate ? gte(orders.createdAt, startOfDay(q.fromDate)) : undefined,
    q.toDate ? lte(orders.createdAt, endOfDay(q.toDate)) : undefined,
  );
  const [total] = await db.select({ n: count() }).from(orders).innerJoin(patientCases, eq(patientCases.id, orders.caseId)).where(where);
  const rows = await db
    .select({ id: orders.id })
    .from(orders)
    .innerJoin(patientCases, eq(patientCases.id, orders.caseId))
    .where(where)
    .orderBy(desc(orders.createdAt))
    .limit(q.limit)
    .offset(offsetOf(q));
  paginated(res, await orderSummaries(db, rows.map((r) => r.id)), total!.n, q);
});

const canView = requirePermission('VIEW_ASSIGNED_TASKS');

recordsRouter.get('/technician/archive', auth('TECHNICIAN'), canView, async (req, res) => {
  const q = parse(
    paginationSchema.extend({
      orderId: positive,
      prosthesisTypeId: positive,
      completedFrom: dateString.optional(),
      completedTo: dateString.optional(),
    }),
    req.query,
  );
  const me = technicianOf(res).technicianId;
  const assigned = db.select({ id: taskAssignments.taskId }).from(taskAssignments).where(eq(taskAssignments.technicianId, me));
  const worked = db.select({ id: taskProgress.taskId }).from(taskProgress).where(eq(taskProgress.technicianId, me));
  const where = and(
    inArray(tasks.id, assigned),
    // Finished work, or work this technician contributed to before it moved to someone else.
    or(eq(tasks.status, 'COMPLETED'), and(ne(tasks.currentTechnicianId, me), inArray(tasks.id, worked))),
    q.orderId ? eq(tasks.orderId, q.orderId) : undefined,
    q.prosthesisTypeId ? hasType(q.prosthesisTypeId) : undefined,
    q.completedFrom ? gte(tasks.completedAt, startOfDay(q.completedFrom)) : undefined,
    q.completedTo ? lte(tasks.completedAt, endOfDay(q.completedTo)) : undefined,
  );
  const [total] = await db.select({ n: count() }).from(tasks).innerJoin(orders, eq(orders.id, tasks.orderId)).where(where);
  const rows = await db
    .select({ id: tasks.id })
    .from(tasks)
    .innerJoin(orders, eq(orders.id, tasks.orderId))
    .where(where)
    .orderBy(desc(tasks.completedAt), desc(tasks.id))
    .limit(q.limit)
    .offset(offsetOf(q));
  paginated(res, await taskDtos(db, rows.map((r) => r.id)), total!.n, q);
});

recordsRouter.get('/technician/archive/:taskId', auth('TECHNICIAN'), canView, async (req, res) => {
  const taskId = idParam(req, 'taskId');
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId));
  if (!task) throw notFound('المهمة غير موجودة');
  if (!(await participated(db, technicianOf(res).technicianId, taskId))) throw forbidden('هذه المهمة خارج سجلك');
  const attachments = await db.select().from(orderAttachments).where(eq(orderAttachments.orderId, task.orderId));
  ok(res, {
    task: await taskDto(db, taskId),
    orderSpecs: {
      orderId: task.orderId,
      items: (await itemsByOrder(db, [task.orderId])).get(task.orderId) ?? [],
      attachments: attachments.map(attachmentDto),
    },
  });
});

/* ---------- Notifications ---------- */

const notificationDto = (n: typeof notifications.$inferSelect) => ({
  notificationId: n.id,
  type: n.type,
  title: n.title,
  message: n.message,
  isRead: n.isRead,
  referenceType: n.referenceType,
  referenceId: n.referenceId,
  createdAt: n.createdAt,
});

recordsRouter.get('/notifications', auth(), async (req, res) => {
  const q = parse(paginationSchema.extend({ isRead: queryBool.optional() }), req.query);
  const mine = eq(notifications.userId, actorOf(res).userId);
  const where = and(mine, q.isRead === undefined ? undefined : eq(notifications.isRead, q.isRead));
  const [total] = await db.select({ n: count() }).from(notifications).where(where);
  const [unread] = await db.select({ n: count() }).from(notifications).where(and(mine, eq(notifications.isRead, false)));
  const rows = await db.select().from(notifications).where(where).orderBy(desc(notifications.id)).limit(q.limit).offset(offsetOf(q));
  paginated(res, rows.map(notificationDto), total!.n, q, { unreadCount: unread!.n });
});

recordsRouter.patch('/notifications/read-all', auth(), async (_req, res) => {
  const rows = await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.userId, actorOf(res).userId), eq(notifications.isRead, false)))
    .returning({ id: notifications.id });
  ok(res, { updatedCount: rows.length });
});

recordsRouter.patch('/notifications/:notificationId/read', auth(), async (req, res) => {
  const [row] = await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.id, idParam(req, 'notificationId')), eq(notifications.userId, actorOf(res).userId)))
    .returning();
  if (!row) throw notFound('الإشعار غير موجود');
  ok(res, notificationDto(row));
});

/* ---------- Verification documents (short-lived signed URLs, like S3 presigned links) ---------- */

publicFilesRouter.get('/verification-documents/:documentId', async (req, res) => {
  const id = idParam(req, 'documentId');
  if (!isValidDocumentSignature(id, Number(req.query.expires), String(req.query.signature ?? ''))) {
    throw forbidden('انتهت صلاحية رابط الملف، أعد تحميل الصفحة');
  }
  const [doc] = await db.select().from(verificationDocuments).where(eq(verificationDocuments.id, id));
  if (!doc) throw notFound('الوثيقة غير موجودة');
  await sendFile(res, { ...doc, fileType: doc.mimeType }, req.query.download ? 'attachment' : 'inline');
});
