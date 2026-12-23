/** Prosthesis catalog, laboratory directory and role profiles/dashboards. */
import { and, asc, count, desc, eq, ilike, inArray, lt, notInArray, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/client.js';
import {
  dentists, laboratories, labProsthesisTypes, orders, priceOffers, prosthesisTypes, ratings, users,
} from '../db/schema.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import {
  created, idParam, likeTerm, offsetOf, ok, paginated, paginationSchema, parse, queryBool,
} from '../lib/http.js';
import { actorOf, auth, dentistOf, labOf, optionalAuth, technicianOf } from '../middleware/auth.js';
import { orderSummaries } from '../serializers/orders.js';
import {
  dentistProfile, laboratoryProfile, laboratoryProfiles, prosthesisTypeDto, technicianProfile,
} from '../serializers/profiles.js';
import { ratingDtos } from '../serializers/orders.js';
import { logAdminAction } from './admin.js';
import {
  assertUniqueContact, nameSchema, phoneSchema, replaceLabTypes, replaceWorkingHours, textSchema, workingHoursSchema,
} from './common.js';

export const catalogRouter = Router();

/* ---------- Unified prosthesis catalog ---------- */

catalogRouter.get('/prosthesis-types', optionalAuth, async (req, res) => {
  const q = parse(z.object({ includeInactive: queryBool.optional(), search: z.string().trim().max(100).optional() }), req.query);
  if (q.includeInactive && actorOf(res)?.role !== 'ADMIN') throw forbidden('عرض الأنواع المعطلة متاح للمدير فقط');
  const rows = await db
    .select()
    .from(prosthesisTypes)
    .where(
      and(
        q.includeInactive ? undefined : eq(prosthesisTypes.isActive, true),
        q.search ? ilike(prosthesisTypes.name, likeTerm(q.search)) : undefined,
      ),
    )
    .orderBy(asc(prosthesisTypes.name));
  ok(res, rows.map(prosthesisTypeDto));
});

/** "E-Max  Veneer", "emax veneer" and "E.max Veneer" are the same classification. */
export const typeNameKey = (name: string) => name.toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]+/gu, '');

const typeBody = z.object({
  name: z.string().trim().min(2, 'الاسم مطلوب').max(100),
  description: z.string().trim().min(2, 'الوصف مطلوب').max(1000),
});

async function assertUniqueType(name: string, exceptId?: number) {
  const [row] = await db.select({ id: prosthesisTypes.id }).from(prosthesisTypes).where(eq(prosthesisTypes.nameKey, typeNameKey(name)));
  if (row && row.id !== exceptId) {
    throw conflict('يوجد نوع تعويض بالاسم نفسه', 'DUPLICATE_VALUE', [{ field: 'name', message: 'الاسم مستخدم' }]);
  }
}

catalogRouter.post('/admin/prosthesis-types', auth('ADMIN'), async (req, res) => {
  const body = parse(typeBody, req.body);
  await assertUniqueType(body.name);
  const type = await db.transaction(async (tx) => {
    const [row] = await tx.insert(prosthesisTypes).values({ ...body, nameKey: typeNameKey(body.name) }).returning();
    await logAdminAction(tx, res, { action: 'PROSTHESIS_TYPE_CREATE', targetEntityType: 'PROSTHESIS_TYPE', targetEntityId: row!.id });
    return row!;
  });
  created(res, prosthesisTypeDto(type));
});

async function findType(id: number) {
  const [row] = await db.select().from(prosthesisTypes).where(eq(prosthesisTypes.id, id));
  if (!row) throw notFound('نوع التعويض غير موجود');
  return row;
}

catalogRouter.put('/admin/prosthesis-types/:prosthesisTypeId', auth('ADMIN'), async (req, res) => {
  const body = parse(typeBody, req.body);
  const existing = await findType(idParam(req, 'prosthesisTypeId'));
  await assertUniqueType(body.name, existing.id);
  const type = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(prosthesisTypes)
      .set({ ...body, nameKey: typeNameKey(body.name) })
      .where(eq(prosthesisTypes.id, existing.id))
      .returning();
    await logAdminAction(tx, res, { action: 'PROSTHESIS_TYPE_UPDATE', targetEntityType: 'PROSTHESIS_TYPE', targetEntityId: existing.id });
    return row!;
  });
  ok(res, prosthesisTypeDto(type));
});

for (const [path, isActive] of [['deactivate', false], ['activate', true]] as const) {
  catalogRouter.patch(`/admin/prosthesis-types/:prosthesisTypeId/${path}`, auth('ADMIN'), async (req, res) => {
    const existing = await findType(idParam(req, 'prosthesisTypeId'));
    if (existing.isActive === isActive) throw conflict(isActive ? 'النوع مفعّل بالفعل' : 'النوع معطّل بالفعل');
    const type = await db.transaction(async (tx) => {
      const [row] = await tx.update(prosthesisTypes).set({ isActive }).where(eq(prosthesisTypes.id, existing.id)).returning();
      await logAdminAction(tx, res, {
        action: isActive ? 'PROSTHESIS_TYPE_ACTIVATE' : 'PROSTHESIS_TYPE_DEACTIVATE',
        targetEntityType: 'PROSTHESIS_TYPE',
        targetEntityId: existing.id,
      });
      return row!;
    });
    ok(res, prosthesisTypeDto(type));
  });
}

/* ---------- Laboratory directory ---------- */

const averageRating = sql`(select avg((${ratings.quality} + ${ratings.delivery} + ${ratings.communication}) / 3.0)
  from ${ratings} where ${ratings.laboratoryId} = ${laboratories.id})`;

catalogRouter.get('/laboratories', auth('DENTIST'), async (req, res) => {
  const q = parse(
    paginationSchema.extend({
      location: z.string().trim().max(100).optional(),
      prosthesisTypeId: z.coerce.number().int().positive().optional(),
      minRating: z.coerce.number().min(1).max(5).optional(),
    }),
    req.query,
  );
  const where = and(
    eq(users.accountStatus, 'ACTIVE'),
    eq(users.verificationStatus, 'APPROVED'),
    q.search ? or(ilike(laboratories.name, likeTerm(q.search)), ilike(laboratories.address, likeTerm(q.search))) : undefined,
    q.location ? ilike(laboratories.address, likeTerm(q.location)) : undefined,
    q.prosthesisTypeId
      ? inArray(
          laboratories.id,
          db.select({ id: labProsthesisTypes.laboratoryId }).from(labProsthesisTypes)
            .where(eq(labProsthesisTypes.prosthesisTypeId, q.prosthesisTypeId)),
        )
      : undefined,
    q.minRating ? sql`${averageRating} >= ${q.minRating}` : undefined,
  );
  const [total] = await db.select({ n: count() }).from(laboratories).innerJoin(users, eq(users.id, laboratories.managerUserId)).where(where);
  const rows = await db
    .select({ id: laboratories.id })
    .from(laboratories)
    .innerJoin(users, eq(users.id, laboratories.managerUserId))
    .where(where)
    .orderBy(sql`${averageRating} desc nulls last`, asc(laboratories.name))
    .limit(q.limit)
    .offset(offsetOf(q));
  paginated(res, await laboratoryProfiles(db, rows.map((r) => r.id)), total!.n, q);
});

catalogRouter.get('/laboratories/:laboratoryId', auth('DENTIST'), async (req, res) => {
  const id = idParam(req, 'laboratoryId');
  const [visible] = await db
    .select({ id: laboratories.id })
    .from(laboratories)
    .innerJoin(users, eq(users.id, laboratories.managerUserId))
    .where(and(eq(laboratories.id, id), eq(users.accountStatus, 'ACTIVE'), eq(users.verificationStatus, 'APPROVED')));
  if (!visible) throw notFound('المخبر غير موجود');
  ok(res, { laboratory: await laboratoryProfile(db, id), reviews: await ratingDtos(db, and(eq(ratings.laboratoryId, id))) });
});

/* ---------- Dentist ---------- */

catalogRouter.get('/dentist/dashboard', auth('DENTIST'), async (_req, res) => {
  const { dentistId } = dentistOf(res);
  const mine = eq(orders.dentistId, dentistId);
  const grouped = await db.select({ status: orders.status, n: count() }).from(orders).where(mine).groupBy(orders.status);
  const countOf = (...s: string[]) => grouped.filter((g) => s.includes(g.status)).reduce((t, g) => t + g.n, 0);
  const [overdue] = await db
    .select({ n: count() })
    .from(orders)
    .where(
      and(
        mine,
        lt(sql`coalesce(${orders.agreedDeliveryDate}, ${orders.requestedDeliveryDate})`, sql`now()`),
        notInArray(orders.status, [
          'DRAFT', 'DELIVERED_AWAITING_INSPECTION', 'ACCEPTED_AWAITING_PAYMENT', 'COMPLETED', 'CANCELLED',
          'OFFER_REJECTED_CLOSED', 'REJECTED_BY_LAB',
        ]),
      ),
    );
  const [offers] = await db
    .select({ n: count() })
    .from(priceOffers)
    .innerJoin(orders, eq(orders.id, priceOffers.orderId))
    .where(and(mine, eq(priceOffers.status, 'PENDING'), sql`${priceOffers.postId} is not null`));
  const recent = await db.select({ id: orders.id }).from(orders).where(mine).orderBy(desc(orders.updatedAt)).limit(6);
  ok(res, {
    newCasesCount: countOf('DRAFT', 'PENDING_LAB_OFFER', 'OPEN_IN_MARKETPLACE', 'OFFER_SENT'),
    inProgressCount: countOf(
      'AGREED', 'IN_PROGRESS', 'QUALITY_CHECK', 'READY_FOR_DELIVERY', 'DELIVERED_AWAITING_INSPECTION',
      'REWORK_REQUIRED', 'ACCEPTED_AWAITING_PAYMENT',
    ),
    completedCount: countOf('COMPLETED'),
    overdueCount: overdue!.n,
    newOffersCount: offers!.n,
    recentOrders: await orderSummaries(db, recent.map((r) => r.id)),
  });
});

catalogRouter.get('/dentist/profile', auth('DENTIST'), async (_req, res) => {
  ok(res, await dentistProfile(db, dentistOf(res).dentistId));
});

// Verified credentials (name, specialization, clinic name) are not accepted here.
catalogRouter.patch('/dentist/profile', auth('DENTIST'), async (req, res) => {
  const body = parse(
    z.object({ phone: phoneSchema.optional(), clinicLocation: textSchema.optional(), workingHours: workingHoursSchema.optional() }).strict(
      'لا يمكن تعديل البيانات المهنية المعتمدة من هنا',
    ),
    req.body,
  );
  const { dentistId, userId } = dentistOf(res);
  await db.transaction(async (tx) => {
    if (body.phone) {
      await assertUniqueContact(tx, undefined, body.phone, userId);
      await tx.update(users).set({ phone: body.phone, updatedAt: new Date() }).where(eq(users.id, userId));
    }
    if (body.clinicLocation) await tx.update(dentists).set({ clinicLocation: body.clinicLocation }).where(eq(dentists.id, dentistId));
    if (body.workingHours) await replaceWorkingHours(tx, { dentistId }, body.workingHours);
  });
  ok(res, await dentistProfile(db, dentistId));
});

/* ---------- Laboratory settings ---------- */

catalogRouter.get('/lab/settings', auth('LAB_MANAGER'), async (_req, res) => {
  ok(res, await laboratoryProfile(db, labOf(res).laboratoryId));
});

catalogRouter.patch('/lab/settings', auth('LAB_MANAGER'), async (req, res) => {
  const body = parse(
    z.object({
      laboratoryName: textSchema.optional(),
      address: textSchema.optional(),
      contactInfo: textSchema.optional(),
      workingHours: workingHoursSchema.optional(),
      prosthesisTypeIds: z.array(z.number().int().positive()).min(1, 'اختر نوعاً واحداً على الأقل').optional(),
    }),
    req.body,
  );
  const { laboratoryId } = labOf(res);
  await db.transaction(async (tx) => {
    const patch = { name: body.laboratoryName, address: body.address, contactInfo: body.contactInfo };
    if (Object.values(patch).some(Boolean)) await tx.update(laboratories).set(patch).where(eq(laboratories.id, laboratoryId));
    if (body.workingHours) await replaceWorkingHours(tx, { laboratoryId }, body.workingHours);
    if (body.prosthesisTypeIds) await replaceLabTypes(tx, laboratoryId, body.prosthesisTypeIds);
  });
  ok(res, await laboratoryProfile(db, laboratoryId));
});

/* ---------- Technician profile ---------- */

catalogRouter.get('/technician/profile', auth('TECHNICIAN'), async (_req, res) => {
  ok(res, await technicianProfile(db, technicianOf(res).technicianId));
});

catalogRouter.patch('/technician/profile', auth('TECHNICIAN'), async (req, res) => {
  const body = parse(
    z.object({ fullName: nameSchema.optional(), phone: phoneSchema.optional() }).strict(
      'الدور والصلاحيات والاختصاص تحت إدارة مدير المخبر',
    ),
    req.body,
  );
  const { userId, technicianId } = technicianOf(res);
  if (body.fullName || body.phone) {
    await db.transaction(async (tx) => {
      await assertUniqueContact(tx, undefined, body.phone, userId);
      await tx.update(users).set({ ...body, updatedAt: new Date() }).where(eq(users.id, userId));
    });
  }
  ok(res, await technicianProfile(db, technicianId));
});

