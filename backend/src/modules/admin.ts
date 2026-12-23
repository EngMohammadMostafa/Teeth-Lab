import { and, count, desc, eq, gte, ilike, isNull, lte, ne, or, type SQL } from 'drizzle-orm';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { db, type DB } from '../db/client.js';
import {
  adminActivityLogs, dentists, laboratories, orders, refreshTokens, technicians, users, verificationRequests,
} from '../db/schema.js';
import { ACCOUNT_STATUSES, ADMIN_ACTIONS, VERIFICATION_STATUSES } from '../db/enums.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import {
  dateString, endOfDay, idParam, likeTerm, offsetOf, ok, paginated, paginationSchema, parse, startOfDay,
} from '../lib/http.js';
import { notify } from '../lib/notify.js';
import { actorOf, auth } from '../middleware/auth.js';
import { dentistProfile, laboratoryProfile, technicianProfile, userSummary } from '../serializers/profiles.js';
import { verificationDtos } from './verification.js';

export const adminRouter = Router();
const adminOnly = auth('ADMIN');

export async function logAdminAction(
  tx: DB,
  res: Response,
  entry: Omit<typeof adminActivityLogs.$inferInsert, 'adminUserId'>,
) {
  await tx.insert(adminActivityLogs).values({ ...entry, adminUserId: actorOf(res).userId });
}

async function logDtos(where: SQL | undefined, limit: number, offset: number) {
  const rows = await db
    .select({ log: adminActivityLogs, adminName: users.fullName })
    .from(adminActivityLogs)
    .innerJoin(users, eq(users.id, adminActivityLogs.adminUserId))
    .where(where)
    .orderBy(desc(adminActivityLogs.id))
    .limit(limit)
    .offset(offset);
  return rows.map(({ log, adminName }) => ({
    logId: log.id,
    adminUserId: log.adminUserId,
    adminName,
    action: log.action,
    targetEntityType: log.targetEntityType,
    targetEntityId: log.targetEntityId,
    reason: log.reason,
    createdAt: log.createdAt,
  }));
}

adminRouter.get('/admin/dashboard/stats', adminOnly, async (req, res) => {
  const q = parse(
    z.object({
      period: z.enum(['ALL', 'TODAY', 'WEEK', 'MONTH', 'CUSTOM']).default('ALL'),
      from: dateString.optional(),
      to: dateString.optional(),
    }),
    req.query,
  );
  let from: Date | undefined;
  let to: Date | undefined;
  if (q.period === 'CUSTOM') {
    if (!q.from || !q.to || q.from > q.to) {
      throw badRequest('حدد نطاقاً زمنياً صحيحاً', [{ field: 'from', message: 'from و to مطلوبان' }]);
    }
    from = startOfDay(q.from);
    to = endOfDay(q.to);
  } else if (q.period !== 'ALL') {
    from = new Date();
    if (q.period === 'TODAY') from.setUTCHours(0, 0, 0, 0);
    else from.setTime(from.getTime() - (q.period === 'WEEK' ? 7 : 30) * 86_400_000);
  }
  const range = (column: typeof users.createdAt | typeof orders.createdAt | typeof verificationRequests.submittedAt) =>
    and(from ? gte(column, from) : undefined, to ? lte(column, to) : undefined);

  const userRows = await db
    .select({ role: users.role, accountStatus: users.accountStatus, verification: users.verificationStatus, n: count() })
    .from(users)
    .where(range(users.createdAt))
    .groupBy(users.role, users.accountStatus, users.verificationStatus);
  const sum = (predicate: (r: (typeof userRows)[number]) => boolean) =>
    userRows.filter(predicate).reduce((total, r) => total + r.n, 0);
  const [pending] = await db
    .select({ n: count() })
    .from(verificationRequests)
    .where(and(eq(verificationRequests.status, 'PENDING'), range(verificationRequests.submittedAt)));
  const orderRows = await db
    .select({ status: orders.status, n: count() })
    .from(orders)
    .where(range(orders.createdAt))
    .groupBy(orders.status);
  const ordersIn = (...statuses: string[]) =>
    orderRows.filter((r) => statuses.includes(r.status)).reduce((total, r) => total + r.n, 0);

  ok(res, {
    users: {
      totalDentists: sum((r) => r.role === 'DENTIST'),
      totalLaboratories: sum((r) => r.role === 'LAB_MANAGER'),
      totalTechnicians: sum((r) => r.role === 'TECHNICIAN'),
      verifiedProfessionalAccounts: sum((r) => r.verification === 'APPROVED'),
      pendingVerificationRequests: pending!.n,
      // Accounts awaiting or refused verification are not "deactivated".
      inactiveAccounts: sum((r) => r.accountStatus === 'INACTIVE' && ['APPROVED', 'NOT_REQUIRED'].includes(r.verification)),
    },
    orders: {
      totalOrders: orderRows.reduce((total, r) => total + r.n, 0),
      inProgressOrders: ordersIn(
        'AGREED', 'IN_PROGRESS', 'QUALITY_CHECK', 'READY_FOR_DELIVERY', 'DELIVERED_AWAITING_INSPECTION',
        'REWORK_REQUIRED', 'ACCEPTED_AWAITING_PAYMENT',
      ),
      completedOrders: ordersIn('COMPLETED'),
      cancelledOrders: ordersIn('CANCELLED'),
    },
  });
});

adminRouter.get('/admin/activity-logs', adminOnly, async (req, res) => {
  const q = parse(
    paginationSchema.extend({
      action: z.enum(ADMIN_ACTIONS).optional(),
      targetUserId: z.coerce.number().int().positive().optional(),
    }),
    req.query,
  );
  const where = and(
    q.action ? eq(adminActivityLogs.action, q.action) : undefined,
    q.targetUserId ? eq(adminActivityLogs.targetUserId, q.targetUserId) : undefined,
  );
  const [total] = await db.select({ n: count() }).from(adminActivityLogs).where(where);
  paginated(res, await logDtos(where, q.limit, offsetOf(q)), total!.n, q);
});

adminRouter.get('/admin/verifications', adminOnly, async (req, res) => {
  const q = parse(
    paginationSchema.extend({
      status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
      role: z.enum(['DENTIST', 'LAB_MANAGER']).optional(),
    }),
    req.query,
  );
  const where = and(
    q.status ? eq(verificationRequests.status, q.status) : undefined,
    q.role ? eq(users.role, q.role) : undefined,
    q.search ? or(ilike(users.fullName, likeTerm(q.search)), ilike(users.email, likeTerm(q.search))) : undefined,
  );
  const [total] = await db
    .select({ n: count() })
    .from(verificationRequests)
    .innerJoin(users, eq(users.id, verificationRequests.applicantId))
    .where(where);
  const rows = await db
    .select({ id: verificationRequests.id })
    .from(verificationRequests)
    .innerJoin(users, eq(users.id, verificationRequests.applicantId))
    .where(where)
    .orderBy(desc(verificationRequests.id))
    .limit(q.limit)
    .offset(offsetOf(q));
  paginated(res, await verificationDtos(db, rows.map((r) => r.id)), total!.n, q);
});

adminRouter.get('/admin/verifications/:verificationRequestId', adminOnly, async (req, res) => {
  const [dto] = await verificationDtos(db, [idParam(req, 'verificationRequestId')]);
  if (!dto) throw notFound('طلب الاعتماد غير موجود');
  ok(res, dto);
});

async function reviewRequest(res: Response, requestId: number, status: 'APPROVED' | 'REJECTED', reason: string | null) {
  await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(verificationRequests).where(eq(verificationRequests.id, requestId));
    if (!existing) throw notFound('طلب الاعتماد غير موجود');
    const [request] = await tx
      .update(verificationRequests)
      .set({ status, rejectionReason: reason, reviewerId: actorOf(res).userId, reviewedAt: new Date() })
      .where(and(eq(verificationRequests.id, requestId), eq(verificationRequests.status, 'PENDING')))
      .returning();
    if (!request) throw conflict('تمت مراجعة هذا الطلب مسبقاً', 'ALREADY_REVIEWED');
    const approved = status === 'APPROVED';
    await tx
      .update(users)
      .set({ verificationStatus: status, accountStatus: approved ? 'ACTIVE' : 'INACTIVE', updatedAt: new Date() })
      .where(eq(users.id, request.applicantId));
    await logAdminAction(tx, res, {
      action: approved ? 'VERIFY_APPROVE' : 'VERIFY_REJECT',
      targetEntityType: 'VERIFICATION_REQUEST',
      targetEntityId: requestId,
      targetUserId: request.applicantId,
      reason,
    });
    await notify(tx, {
      userId: request.applicantId,
      type: approved ? 'VERIFICATION_APPROVED' : 'VERIFICATION_REJECTED',
      title: approved ? 'تم اعتماد حسابك' : 'تم رفض طلب الاعتماد',
      message: approved ? 'تم قبول طلبك وتفعيل حسابك، أهلاً بك في تيث لاب.' : `سبب الرفض: ${reason}`,
      referenceType: 'VERIFICATION',
      referenceId: requestId,
    });
  });
  return (await verificationDtos(db, [requestId]))[0];
}

adminRouter.post('/admin/verifications/:verificationRequestId/approve', adminOnly, async (req, res) => {
  ok(res, await reviewRequest(res, idParam(req, 'verificationRequestId'), 'APPROVED', null));
});

adminRouter.post('/admin/verifications/:verificationRequestId/reject', adminOnly, async (req, res) => {
  const body = parse(z.object({ rejectionReason: z.string().trim().min(5, 'سبب الرفض 5 محارف على الأقل').max(1000) }), req.body);
  ok(res, await reviewRequest(res, idParam(req, 'verificationRequestId'), 'REJECTED', body.rejectionReason));
});

adminRouter.get('/admin/users', adminOnly, async (req, res) => {
  const q = parse(
    paginationSchema.extend({
      role: z.enum(['DENTIST', 'LAB_MANAGER', 'TECHNICIAN']).optional(),
      accountStatus: z.enum(ACCOUNT_STATUSES).optional(),
      verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
    }),
    req.query,
  );
  const where = and(
    q.role ? eq(users.role, q.role) : ne(users.role, 'ADMIN'),
    q.accountStatus ? eq(users.accountStatus, q.accountStatus) : undefined,
    q.verificationStatus ? eq(users.verificationStatus, q.verificationStatus) : undefined,
    q.search
      ? or(
          ilike(users.fullName, likeTerm(q.search)),
          ilike(users.email, likeTerm(q.search)),
          ilike(users.phone, likeTerm(q.search)),
        )
      : undefined,
  );
  const [total] = await db.select({ n: count() }).from(users).where(where);
  const rows = await db.select().from(users).where(where).orderBy(desc(users.id)).limit(q.limit).offset(offsetOf(q));
  paginated(res, rows.map(userSummary), total!.n, q);
});

async function managedUser(tx: DB, userId: number) {
  const [user] = await tx.select().from(users).where(and(eq(users.id, userId), ne(users.role, 'ADMIN')));
  if (!user) throw notFound('المستخدم غير موجود');
  return user;
}

adminRouter.get('/admin/users/:userId', adminOnly, async (req, res) => {
  const user = await managedUser(db, idParam(req, 'userId'));
  let profile: object | null = null;
  if (user.role === 'DENTIST') {
    const [d] = await db.select({ id: dentists.id }).from(dentists).where(eq(dentists.userId, user.id));
    profile = d ? await dentistProfile(db, d.id) : null;
  } else if (user.role === 'LAB_MANAGER') {
    const [l] = await db.select({ id: laboratories.id }).from(laboratories).where(eq(laboratories.managerUserId, user.id));
    profile = l ? await laboratoryProfile(db, l.id) : null;
  } else {
    const [t] = await db.select({ id: technicians.id }).from(technicians).where(eq(technicians.userId, user.id));
    profile = t ? await technicianProfile(db, t.id) : null;
  }
  ok(res, {
    user: userSummary(user),
    profile: profile ?? {},
    recentAdminLogs: await logDtos(eq(adminActivityLogs.targetUserId, user.id), 20, 0),
  });
});

async function changeStatus(
  res: Response,
  userId: number,
  action: 'USER_ACTIVATE' | 'USER_DEACTIVATE' | 'USER_REACTIVATE',
  reason: string | null,
) {
  return db.transaction(async (tx) => {
    const user = await managedUser(tx, userId);
    const activating = action !== 'USER_DEACTIVATE';
    if (activating && !['APPROVED', 'NOT_REQUIRED'].includes(user.verificationStatus)) {
      throw conflict('لا يمكن تفعيل حساب لم يتم اعتماده مهنياً', 'NOT_ELIGIBLE');
    }
    if (action === 'USER_REACTIVATE' && !user.deactivatedAt) {
      throw conflict('لم يتم تعطيل هذا الحساب سابقاً', 'NOT_DEACTIVATED');
    }
    const [updated] = await tx
      .update(users)
      .set({
        accountStatus: activating ? 'ACTIVE' : 'INACTIVE',
        deactivatedAt: activating ? null : new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(users.id, userId), eq(users.accountStatus, activating ? 'INACTIVE' : 'ACTIVE')))
      .returning();
    if (!updated) {
      throw conflict(activating ? 'الحساب نشط بالفعل' : 'الحساب غير نشط بالفعل', 'INCOMPATIBLE_ACCOUNT_STATE');
    }
    if (!activating) {
      await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
    }
    if (user.role === 'TECHNICIAN') {
      await tx.update(technicians).set({ deactivationReason: activating ? null : reason }).where(eq(technicians.userId, userId));
    }
    await logAdminAction(tx, res, {
      action,
      targetEntityType: 'USER',
      targetEntityId: userId,
      targetUserId: userId,
      reason,
    });
    const notice = {
      USER_ACTIVATE: ['ACCOUNT_ACTIVATED', 'تم تفعيل حسابك', 'أصبح حسابك متاحاً للاستخدام.'],
      USER_DEACTIVATE: ['ACCOUNT_DEACTIVATED', 'تم تعطيل حسابك', `سبب التعطيل: ${reason}`],
      USER_REACTIVATE: ['ACCOUNT_REACTIVATED', 'تمت إعادة تفعيل حسابك', 'عاد حسابك إلى الحالة النشطة.'],
    } as const;
    const [type, title, message] = notice[action];
    await notify(tx, { userId, type, title, message, referenceType: 'ACCOUNT', referenceId: userId });
    return userSummary(updated);
  });
}

adminRouter.patch('/admin/users/:userId/activate', adminOnly, async (req, res) => {
  ok(res, await changeStatus(res, idParam(req, 'userId'), 'USER_ACTIVATE', null));
});

adminRouter.patch('/admin/users/:userId/deactivate', adminOnly, async (req, res) => {
  const body = parse(z.object({ reason: z.string().trim().min(5, 'سبب التعطيل 5 محارف على الأقل').max(1000) }), req.body);
  ok(res, await changeStatus(res, idParam(req, 'userId'), 'USER_DEACTIVATE', body.reason));
});

adminRouter.patch('/admin/users/:userId/reactivate', adminOnly, async (req, res) => {
  const body = parse(z.object({ notes: z.string().trim().max(1000).optional() }), req.body);
  ok(res, await changeStatus(res, idParam(req, 'userId'), 'USER_REACTIVATE', body.notes ?? null));
});

