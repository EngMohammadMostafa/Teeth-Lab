/** Laboratory technicians, tasks, production stages and design files. */
import { and, asc, count, desc, eq, ilike, inArray, ne, sql } from 'drizzle-orm';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { db, type DB } from '../db/client.js';
import {
  orderAttachments, orders, patientCases, refreshTokens, taskAssignments, taskFiles, taskProgress, tasks,
  technicians, users,
} from '../db/schema.js';
import {
  ACCOUNT_STATUSES, PRODUCTION_STAGES, TASK_PRIORITIES, TASK_STATUSES, TECHNICIAN_PERMISSIONS,
  type ProductionStage,
} from '../db/enums.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { created, dateTime, idParam, likeTerm, offsetOf, ok, paginated, paginationSchema, parse } from '../lib/http.js';
import { notify } from '../lib/notify.js';
import { accessibleOrder, dentistUserId, labManagerUserId, orderCode, recordEvent, transition } from '../lib/orderFlow.js';
import { hashPassword } from '../lib/security.js';
import { storage } from '../lib/storage.js';
import { filesOf, MEDICAL_FILES, upload } from '../lib/uploads.js';
import { actorOf, auth, labOf, requirePermission, technicianOf, type Actor } from '../middleware/auth.js';
import { attachmentDto, itemsByOrder, noteDtos, orderDetail, orderSummaries } from '../serializers/orders.js';
import { technicianProfile, technicianProfiles } from '../serializers/profiles.js';
import { taskDto, taskDtos, taskFileDtos } from '../serializers/tasks.js';
import { assertUniqueContact, emailSchema, longText, nameSchema, passwordSchema, phoneSchema, textSchema } from './common.js';
import { sendFile } from './orders.js';

export const productionRouter = Router();
const labOnly = auth('LAB_MANAGER');
const techOnly = auth('TECHNICIAN');

/* ---------- Productivity dashboard ---------- */

productionRouter.get('/lab/dashboard/productivity', labOnly, async (_req, res) => {
  const { laboratoryId } = labOf(res);
  const mine = eq(orders.laboratoryId, laboratoryId);
  const grouped = await db.select({ status: orders.status, n: count() }).from(orders).where(mine).groupBy(orders.status);
  const countOf = (...s: string[]) => grouped.filter((g) => s.includes(g.status)).reduce((t, g) => t + g.n, 0);
  const due = sql`coalesce(${orders.agreedDeliveryDate}, ${orders.requestedDeliveryDate})`;
  const near = await db
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        mine,
        inArray(orders.status, ['AGREED', 'IN_PROGRESS', 'QUALITY_CHECK', 'READY_FOR_DELIVERY', 'REWORK_REQUIRED']),
        sql`${due} < now() + interval '3 days'`,
      ),
    )
    .orderBy(sql`${due} asc`)
    .limit(20);
  const workload = await db
    .select({
      technicianId: technicians.id,
      fullName: users.fullName,
      specialization: technicians.specialization,
      accountStatus: users.accountStatus,
      pendingTasksCount: sql<number>`count(*) filter (where ${tasks.status} = 'PENDING')::int`,
      inProgressTasksCount: sql<number>`count(*) filter (where ${tasks.status} = 'IN_PROGRESS')::int`,
      completedTasksCount: sql<number>`count(*) filter (where ${tasks.status} = 'COMPLETED')::int`,
    })
    .from(technicians)
    .innerJoin(users, eq(users.id, technicians.userId))
    .leftJoin(tasks, eq(tasks.currentTechnicianId, technicians.id))
    .where(eq(technicians.laboratoryId, laboratoryId))
    .groupBy(technicians.id, users.fullName, technicians.specialization, users.accountStatus)
    .orderBy(asc(users.fullName));
  ok(res, {
    incomingOrdersCount: countOf('PENDING_LAB_OFFER'),
    inProgressOrdersCount: countOf('AGREED', 'IN_PROGRESS', 'QUALITY_CHECK', 'READY_FOR_DELIVERY'),
    completedOrdersCount: countOf('ACCEPTED_AWAITING_PAYMENT', 'COMPLETED'),
    reworkOrdersCount: countOf('REWORK_REQUIRED'),
    nearDueOrOverdueOrders: await orderSummaries(db, near.map((r) => r.id)),
    techniciansWorkload: workload,
  });
});

/* ---------- Technician accounts ---------- */

const permissions = z.array(z.enum(TECHNICIAN_PERMISSIONS)).min(1, 'اختر صلاحية واحدة على الأقل');

productionRouter.get('/lab/technicians', labOnly, async (req, res) => {
  const q = parse(
    z.object({ accountStatus: z.enum(ACCOUNT_STATUSES).optional(), specialization: z.string().trim().max(100).optional() }),
    req.query,
  );
  ok(res, await technicianProfiles(db, and(
    eq(technicians.laboratoryId, labOf(res).laboratoryId),
    q.accountStatus ? eq(users.accountStatus, q.accountStatus) : undefined,
    q.specialization ? ilike(technicians.specialization, likeTerm(q.specialization)) : undefined,
  )));
});

productionRouter.post('/lab/technicians', labOnly, async (req, res) => {
  const body = parse(
    z.object({
      fullName: nameSchema,
      email: emailSchema,
      phone: phoneSchema,
      password: passwordSchema,
      specialization: textSchema,
      permissions: permissions.default([...TECHNICIAN_PERMISSIONS]),
    }),
    req.body,
  );
  const { laboratoryId } = labOf(res);
  const id = await db.transaction(async (tx) => {
    await assertUniqueContact(tx, body.email, body.phone);
    const [user] = await tx
      .insert(users)
      .values({
        fullName: body.fullName,
        email: body.email,
        phone: body.phone,
        passwordHash: await hashPassword(body.password),
        role: 'TECHNICIAN',
        accountStatus: 'ACTIVE',
        verificationStatus: 'NOT_REQUIRED',
      })
      .returning();
    const [tech] = await tx
      .insert(technicians)
      .values({ userId: user!.id, laboratoryId, specialization: body.specialization, permissions: body.permissions })
      .returning();
    return tech!.id;
  });
  created(res, await technicianProfile(db, id));
});

async function ownTechnician(tx: DB, technicianId: number, laboratoryId: number) {
  const [row] = await tx
    .select({ tech: technicians, user: users })
    .from(technicians)
    .innerJoin(users, eq(users.id, technicians.userId))
    .where(and(eq(technicians.id, technicianId), eq(technicians.laboratoryId, laboratoryId)));
  if (!row) throw notFound('الفني غير موجود في مخبرك');
  return row;
}

async function activeTechnician(tx: DB, technicianId: number, laboratoryId: number) {
  const row = await ownTechnician(tx, technicianId, laboratoryId);
  if (row.user.accountStatus !== 'ACTIVE') throw conflict('حساب الفني غير نشط', 'TECHNICIAN_INACTIVE');
  return row;
}

productionRouter.get('/lab/technicians/:technicianId', labOnly, async (req, res) => {
  const { tech } = await ownTechnician(db, idParam(req, 'technicianId'), labOf(res).laboratoryId);
  const rows = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(eq(tasks.currentTechnicianId, tech.id))
    .orderBy(sql`(${tasks.status} = 'COMPLETED')`, asc(tasks.dueDate));
  ok(res, { technician: await technicianProfile(db, tech.id), assignedTasks: await taskDtos(db, rows.map((r) => r.id)) });
});

productionRouter.patch('/lab/technicians/:technicianId', labOnly, async (req, res) => {
  const body = parse(z.object({ specialization: textSchema.optional(), permissions: permissions.optional() }), req.body);
  const { tech } = await ownTechnician(db, idParam(req, 'technicianId'), labOf(res).laboratoryId);
  if (body.specialization || body.permissions) await db.update(technicians).set(body).where(eq(technicians.id, tech.id));
  ok(res, await technicianProfile(db, tech.id));
});

async function assign(tx: DB, task: { id: number; orderId: number; title: string }, technicianId: number, technicianUserId: number, byUserId: number, notes?: string) {
  await tx.update(taskAssignments).set({ isCurrent: false }).where(eq(taskAssignments.taskId, task.id));
  await tx.insert(taskAssignments).values({ taskId: task.id, technicianId, assignedByUserId: byUserId, isCurrent: true, notes });
  await tx.update(tasks).set({ currentTechnicianId: technicianId, assignedAt: new Date() }).where(eq(tasks.id, task.id));
  await notify(tx, {
    userId: technicianUserId,
    type: 'TASK_ASSIGNED',
    title: 'مهمة جديدة',
    message: `أُسندت إليك المهمة «${task.title}» للطلب ${orderCode(task.orderId)}.`,
    referenceType: 'TASK',
    referenceId: task.id,
  });
}

productionRouter.patch('/lab/technicians/:technicianId/deactivate', labOnly, async (req, res) => {
  const body = parse(
    z.object({
      reason: z.string().trim().min(3, 'سبب التعطيل مطلوب').max(1000),
      reassignActiveTasksToTechnicianId: z.number().int().positive().nullish(),
    }),
    req.body,
  );
  const actor = labOf(res);
  const technicianId = idParam(req, 'technicianId');
  await db.transaction(async (tx) => {
    const { tech, user } = await ownTechnician(tx, technicianId, actor.laboratoryId);
    if (user.accountStatus !== 'ACTIVE') throw conflict('الحساب غير نشط بالفعل', 'INCOMPATIBLE_ACCOUNT_STATE');
    await tx.update(users).set({ accountStatus: 'INACTIVE', deactivatedAt: new Date(), updatedAt: new Date() }).where(eq(users.id, user.id));
    await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.userId, user.id));
    await tx.update(technicians).set({ deactivationReason: body.reason }).where(eq(technicians.id, tech.id));
    const target = body.reassignActiveTasksToTechnicianId;
    if (target) {
      if (target === tech.id) throw badRequest('اختر فنياً آخر لإعادة الإسناد', [{ field: 'reassignActiveTasksToTechnicianId', message: 'نفس الفني' }]);
      const heir = await activeTechnician(tx, target, actor.laboratoryId);
      const open = await tx.select().from(tasks).where(and(eq(tasks.currentTechnicianId, tech.id), ne(tasks.status, 'COMPLETED')));
      for (const task of open) await assign(tx, task, heir.tech.id, heir.user.id, actor.userId, body.reason);
    }
    await notify(tx, {
      userId: user.id,
      type: 'ACCOUNT_DEACTIVATED',
      title: 'تم تعطيل حسابك',
      message: `سبب التعطيل: ${body.reason}`,
      referenceType: 'ACCOUNT',
      referenceId: user.id,
    });
  });
  ok(res, await technicianProfile(db, technicianId));
});

productionRouter.patch('/lab/technicians/:technicianId/reactivate', labOnly, async (req, res) => {
  const technicianId = idParam(req, 'technicianId');
  await db.transaction(async (tx) => {
    const { tech, user } = await ownTechnician(tx, technicianId, labOf(res).laboratoryId);
    if (user.accountStatus === 'ACTIVE') throw conflict('الحساب نشط بالفعل', 'INCOMPATIBLE_ACCOUNT_STATE');
    await tx.update(users).set({ accountStatus: 'ACTIVE', deactivatedAt: null, updatedAt: new Date() }).where(eq(users.id, user.id));
    await tx.update(technicians).set({ deactivationReason: null }).where(eq(technicians.id, tech.id));
    await notify(tx, {
      userId: user.id,
      type: 'ACCOUNT_REACTIVATED',
      title: 'تمت إعادة تفعيل حسابك',
      message: 'يمكنك العودة إلى متابعة مهامك.',
      referenceType: 'ACCOUNT',
      referenceId: user.id,
    });
  });
  ok(res, await technicianProfile(db, technicianId));
});

/* ---------- Tasks (laboratory manager) ---------- */

const EXECUTABLE = ['AGREED', 'IN_PROGRESS', 'REWORK_REQUIRED'] as const;

productionRouter.post('/orders/:orderId/tasks', labOnly, async (req, res) => {
  const body = parse(
    z.object({
      title: textSchema,
      description: longText.optional(),
      technicianId: z.number().int().positive(),
      dueDate: dateTime.refine((d) => d.getTime() > Date.now(), 'يجب أن يكون الموعد في المستقبل'),
      priority: z.enum(TASK_PRIORITIES).default('NORMAL'),
    }),
    req.body,
  );
  const actor = labOf(res);
  const orderId = idParam(req, 'orderId');
  const taskId = await db.transaction(async (tx) => {
    const order = await accessibleOrder(tx, orderId, actor);
    if (!(EXECUTABLE as readonly string[]).includes(order.status)) {
      throw conflict('توزيع المهام متاح للطلبات المعتمدة أو المعادة للعمل فقط', 'INVALID_ORDER_STATE');
    }
    const { tech, user } = await activeTechnician(tx, body.technicianId, actor.laboratoryId);
    const [task] = await tx
      .insert(tasks)
      .values({
        orderId,
        title: body.title,
        description: body.description || null,
        dueDate: body.dueDate,
        priority: body.priority,
        status: 'PENDING',
        currentStage: 'PENDING_START',
      })
      .returning();
    await assign(tx, task!, tech.id, user.id, actor.userId);
    return task!.id;
  });
  created(res, await taskDto(db, taskId));
});

productionRouter.get('/orders/:orderId/tasks', labOnly, async (req, res) => {
  const order = await accessibleOrder(db, idParam(req, 'orderId'), actorOf(res));
  const rows = await db.select({ id: tasks.id }).from(tasks).where(eq(tasks.orderId, order.id)).orderBy(asc(tasks.id));
  ok(res, await taskDtos(db, rows.map((r) => r.id)));
});

async function findTask(tx: DB, taskId: number) {
  const [row] = await tx.select({ task: tasks, order: orders }).from(tasks).innerJoin(orders, eq(orders.id, tasks.orderId)).where(eq(tasks.id, taskId));
  if (!row) throw notFound('المهمة غير موجودة');
  return row;
}

productionRouter.patch('/tasks/:taskId/reassign', labOnly, async (req, res) => {
  const body = parse(z.object({ technicianId: z.number().int().positive(), notes: longText.optional() }), req.body);
  const actor = labOf(res);
  const taskId = idParam(req, 'taskId');
  await db.transaction(async (tx) => {
    const { task, order } = await findTask(tx, taskId);
    if (order.laboratoryId !== actor.laboratoryId) throw forbidden('المهمة لا تتبع مخبرك');
    if (task.status === 'COMPLETED') throw conflict('لا يمكن إعادة إسناد مهمة مكتملة', 'TASK_COMPLETED');
    if (task.currentTechnicianId === body.technicianId) throw conflict('المهمة مسندة لهذا الفني بالفعل', 'SAME_TECHNICIAN');
    const { tech, user } = await activeTechnician(tx, body.technicianId, actor.laboratoryId);
    await assign(tx, task, tech.id, user.id, actor.userId, body.notes);
  });
  ok(res, await taskDto(db, taskId));
});

productionRouter.patch('/orders/:orderId/stage', labOnly, async (req, res) => {
  const body = parse(
    z.object({ status: z.enum(['IN_PROGRESS', 'QUALITY_CHECK', 'READY_FOR_DELIVERY']), notes: longText.optional() }),
    req.body,
  );
  const actor = labOf(res);
  const orderId = idParam(req, 'orderId');
  await db.transaction(async (tx) => {
    await accessibleOrder(tx, orderId, actor);
    if (body.status !== 'IN_PROGRESS') {
      const rows = await tx.select({ status: tasks.status }).from(tasks).where(eq(tasks.orderId, orderId));
      if (!rows.length) throw conflict('أنشئ مهمة واحدة على الأقل قبل الانتقال لهذه المرحلة', 'NO_TASKS');
      if (rows.some((t) => t.status !== 'COMPLETED')) throw conflict('توجد مهام لم تكتمل بعد', 'OPEN_TASKS');
    }
    const from = {
      IN_PROGRESS: ['AGREED', 'REWORK_REQUIRED', 'QUALITY_CHECK'],
      QUALITY_CHECK: ['IN_PROGRESS'],
      READY_FOR_DELIVERY: ['QUALITY_CHECK'],
    } as const;
    const order = await transition(tx, orderId, [...from[body.status]], { status: body.status });
    await recordEvent(tx, orderId, body.status === 'IN_PROGRESS' ? 'PRODUCTION_STARTED' : body.status, actor.userId, body.notes);
    if (body.status === 'READY_FOR_DELIVERY') {
      await notify(tx, {
        userId: await dentistUserId(tx, order.dentistId),
        type: 'ORDER_READY_FOR_DELIVERY',
        title: 'التعويض جاهز للتسليم',
        message: `اجتاز الطلب ${orderCode(orderId)} تدقيق الجودة وأصبح جاهزاً.`,
        referenceType: 'ORDER',
        referenceId: orderId,
      });
    }
  });
  ok(res, await orderDetail(db, orderId, actor));
});

/* ---------- Tasks (technician) ---------- */

const canView = requirePermission('VIEW_ASSIGNED_TASKS');
const canUpdate = requirePermission('UPDATE_STAGE');

productionRouter.get('/technician/tasks', techOnly, canView, async (req, res) => {
  const q = parse(
    paginationSchema.extend({ taskStatus: z.enum(TASK_STATUSES).optional(), priority: z.enum(TASK_PRIORITIES).optional() }),
    req.query,
  );
  const where = and(
    eq(tasks.currentTechnicianId, technicianOf(res).technicianId),
    q.taskStatus ? eq(tasks.status, q.taskStatus) : undefined,
    q.priority ? eq(tasks.priority, q.priority) : undefined,
  );
  const [total] = await db.select({ n: count() }).from(tasks).where(where);
  const rows = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(where)
    // Open work first, then by priority (enum order LOW..URGENT) and due date.
    .orderBy(sql`(${tasks.status} = 'COMPLETED')`, desc(tasks.priority), asc(tasks.dueDate))
    .limit(q.limit)
    .offset(offsetOf(q));
  paginated(res, await taskDtos(db, rows.map((r) => r.id)), total!.n, q);
});

async function orderSpecs(orderId: number) {
  const [row] = await db
    .select({ order: orders, patientCode: patientCases.patientCode })
    .from(orders)
    .innerJoin(patientCases, eq(patientCases.id, orders.caseId))
    .where(eq(orders.id, orderId));
  const attachments = await db.select().from(orderAttachments).where(eq(orderAttachments.orderId, orderId)).orderBy(asc(orderAttachments.id));
  return {
    orderId,
    patientCode: row!.patientCode,
    generalInstructions: row!.order.generalInstructions,
    items: (await itemsByOrder(db, [orderId])).get(orderId) ?? [],
    attachments: attachments.map(attachmentDto),
    notes: await noteDtos(db, orderId),
  };
}

async function myTask(tx: DB, taskId: number, res: Response) {
  const row = await findTask(tx, taskId);
  if (row.task.currentTechnicianId !== technicianOf(res).technicianId) throw forbidden('هذه المهمة ليست مسندة إليك');
  return row;
}

productionRouter.get('/technician/tasks/:taskId', techOnly, canView, async (req, res) => {
  const { task } = await myTask(db, idParam(req, 'taskId'), res);
  ok(res, { task: await taskDto(db, task.id), orderSpecs: await orderSpecs(task.orderId) });
});

productionRouter.post('/technician/tasks/:taskId/start', techOnly, canUpdate, async (req, res) => {
  const taskId = idParam(req, 'taskId');
  const actor = technicianOf(res);
  await db.transaction(async (tx) => {
    const { task, order } = await myTask(tx, taskId, res);
    const [started] = await tx
      .update(tasks)
      .set({ status: 'IN_PROGRESS', startedAt: new Date() })
      .where(and(eq(tasks.id, task.id), eq(tasks.status, 'PENDING')))
      .returning();
    if (!started) throw conflict('لا يمكن بدء مهمة ليست بانتظار التنفيذ', 'INVALID_TASK_STATE');
    await transition(tx, order.id, [...EXECUTABLE], { status: 'IN_PROGRESS' }, 'الطلب ليس في مرحلة تنفيذ');
    if (order.status !== 'IN_PROGRESS') await recordEvent(tx, order.id, 'PRODUCTION_STARTED', actor.userId);
    await notify(tx, {
      userId: await labManagerUserId(tx, order.laboratoryId!),
      type: 'TASK_STAGE_UPDATED',
      title: 'بدأ تنفيذ مهمة',
      message: `بدأ ${actor.fullName} المهمة «${task.title}» للطلب ${orderCode(order.id)}.`,
      referenceType: 'ORDER',
      referenceId: order.id,
    });
  });
  ok(res, await taskDto(db, taskId));
});

const STAGE_LABEL: Record<ProductionStage, string> = {
  PENDING_START: 'بانتظار البدء',
  DIGITAL_DESIGN: 'التصميم الرقمي',
  MANUFACTURING: 'التصنيع',
  FINISHING: 'التشطيب',
  INTERNAL_QC_READY: 'جاهز للتدقيق الداخلي',
};

productionRouter.post('/technician/tasks/:taskId/progress', techOnly, canUpdate, async (req, res) => {
  const body = parse(z.object({ newStage: z.enum(PRODUCTION_STAGES), notes: longText.optional() }), req.body);
  const taskId = idParam(req, 'taskId');
  const actor = technicianOf(res);
  await db.transaction(async (tx) => {
    const { task, order } = await myTask(tx, taskId, res);
    if (task.status !== 'IN_PROGRESS') throw conflict('ابدأ المهمة قبل تحديث مرحلتها', 'INVALID_TASK_STATE');
    if (order.status !== 'IN_PROGRESS') throw conflict('الطلب ليس قيد التنفيذ', 'INVALID_ORDER_STATE');
    if (body.newStage === 'PENDING_START' || body.newStage === task.currentStage) {
      throw conflict('اختر مرحلة إنتاج جديدة', 'INVALID_STAGE');
    }
    await tx.insert(taskProgress).values({
      taskId,
      technicianId: actor.technicianId,
      previousStage: task.currentStage,
      newStage: body.newStage,
      notes: body.notes || null,
    });
    await tx.update(tasks).set({ currentStage: body.newStage }).where(eq(tasks.id, taskId));
    await recordEvent(tx, order.id, body.newStage, actor.userId, body.notes);
    const message = `الطلب ${orderCode(order.id)} انتقل إلى مرحلة «${STAGE_LABEL[body.newStage]}».`;
    const notice = { type: 'TASK_STAGE_UPDATED', title: 'تحديث مرحلة الإنتاج', message, referenceType: 'ORDER', referenceId: order.id } as const;
    await notify(
      tx,
      { ...notice, userId: await labManagerUserId(tx, order.laboratoryId!) },
      { ...notice, userId: await dentistUserId(tx, order.dentistId) },
    );
  });
  ok(res, await taskDto(db, taskId));
});

productionRouter.post('/technician/tasks/:taskId/complete', techOnly, canUpdate, async (req, res) => {
  const body = parse(z.object({ notes: longText.optional() }), req.body);
  const taskId = idParam(req, 'taskId');
  const actor = technicianOf(res);
  await db.transaction(async (tx) => {
    const { task, order } = await myTask(tx, taskId, res);
    const [done] = await tx
      .update(tasks)
      .set({ status: 'COMPLETED', completedAt: new Date() })
      .where(and(eq(tasks.id, task.id), eq(tasks.status, 'IN_PROGRESS')))
      .returning();
    if (!done) throw conflict('لا يمكن إتمام مهمة ليست قيد التنفيذ', 'INVALID_TASK_STATE');
    await notify(tx, {
      userId: await labManagerUserId(tx, order.laboratoryId!),
      type: 'TASK_COMPLETED',
      title: 'اكتملت مهمة',
      message: `أتم ${actor.fullName} المهمة «${task.title}» للطلب ${orderCode(order.id)}${body.notes ? ` — ${body.notes}` : '.'}`,
      referenceType: 'ORDER',
      referenceId: order.id,
    });
  });
  ok(res, await taskDto(db, taskId));
});

/* ---------- Design files ---------- */

/** Has this technician ever been responsible for the task? */
export async function participated(tx: DB, technicianId: number, taskId: number) {
  const [row] = await tx
    .select({ id: taskAssignments.id })
    .from(taskAssignments)
    .where(and(eq(taskAssignments.taskId, taskId), eq(taskAssignments.technicianId, technicianId)))
    .limit(1);
  return Boolean(row);
}

async function assertTaskReader(actor: Actor, taskId: number) {
  const { order } = await findTask(db, taskId);
  const allowed =
    actor.role === 'LAB_MANAGER'
      ? order.laboratoryId === actor.laboratoryId
      : await participated(db, actor.technicianId!, taskId);
  if (!allowed) throw forbidden('لا تملك صلاحية الوصول إلى ملفات هذه المهمة');
}

productionRouter.post(
  '/tasks/:taskId/files',
  techOnly,
  requirePermission('UPLOAD_DESIGN_FILES'),
  upload('files', MEDICAL_FILES),
  async (req, res) => {
    const files = filesOf(res);
    if (!files.length) throw badRequest('اختر ملفاً واحداً على الأقل', [{ field: 'files', message: 'مطلوب' }]);
    const actor = technicianOf(res);
    const { task, order } = await myTask(db, idParam(req, 'taskId'), res);
    if (task.status !== 'IN_PROGRESS') throw conflict('ترفع ملفات التصميم أثناء تنفيذ المهمة', 'INVALID_TASK_STATE');
    const ids: number[] = [];
    for (const file of files) {
      const storageKey = await storage.save(file.tmpPath, `tasks/${task.id}`, file.originalName, file.mimeType);
      const [row] = await db
        .insert(taskFiles)
        .values({
          taskId: task.id,
          orderId: order.id,
          technicianId: actor.technicianId,
          fileName: file.originalName,
          fileType: file.mimeType,
          fileSize: file.size,
          storageKey,
        })
        .returning();
      ids.push(row!.id);
    }
    created(res, (await taskFileDtos(db, task.id)).filter((f) => ids.includes(f.taskFileId)));
  },
);

productionRouter.get('/tasks/:taskId/files', auth('TECHNICIAN', 'LAB_MANAGER'), async (req, res) => {
  const taskId = idParam(req, 'taskId');
  await assertTaskReader(actorOf(res), taskId);
  ok(res, await taskFileDtos(db, taskId));
});

productionRouter.get('/task-files/:taskFileId/download', auth('TECHNICIAN', 'LAB_MANAGER'), async (req, res) => {
  const [file] = await db.select().from(taskFiles).where(eq(taskFiles.id, idParam(req, 'taskFileId')));
  if (!file) throw notFound('الملف غير موجود');
  await assertTaskReader(actorOf(res), file.taskId);
  await sendFile(res, file, 'attachment');
});

