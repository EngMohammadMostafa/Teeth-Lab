import { and, count, desc, eq, isNull } from 'drizzle-orm';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { db, type DB } from '../db/client.js';
import {
  dentists, laboratories, notifications, refreshTokens, users, verificationDocuments, verificationRequests,
} from '../db/schema.js';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../lib/errors.js';
import { created, jsonField, ok, parse, stringArrayField } from '../lib/http.js';
import {
  ACCESS_TTL_SECONDS, hashPassword, readRefreshToken, REFRESH_TTL_DAYS, sha256, signAccessToken,
  signRefreshToken, verifyPassword,
} from '../lib/security.js';
import { DOCUMENT_FILES, filesOf, upload } from '../lib/uploads.js';
import { actorOf, auth, authAnyScope } from '../middleware/auth.js';
import { sessionContext, userSummary } from '../serializers/profiles.js';
import {
  assertActiveTypes, assertUniqueContact, emailSchema, nameSchema, passwordSchema, phoneSchema,
  replaceLabTypes, replaceWorkingHours, textSchema, workingHoursSchema,
} from './common.js';
import { assertDocumentTypes, assertRequiredDocuments, saveDocuments, verificationDtos } from './verification.js';

export const authRouter = Router();

const limiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  skip: () => env.isTest,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, error: { code: 'TOO_MANY_REQUESTS', message: 'محاولات كثيرة، حاول بعد دقيقة' } },
});

const accountFields = {
  fullName: nameSchema,
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
  workingHours: jsonField(workingHoursSchema),
  documentTypes: stringArrayField,
};

const dentistRegistration = z.object({
  ...accountFields,
  specialization: textSchema,
  clinicName: textSchema,
  clinicLocation: textSchema,
});

const labRegistration = z.object({
  ...accountFields,
  laboratoryName: textSchema,
  address: textSchema,
  contactInfo: textSchema,
  prosthesisTypeIds: jsonField(z.array(z.coerce.number().int().positive()).min(1, 'اختر نوع تعويض واحداً على الأقل')),
});

async function createApplicant(
  tx: DB,
  body: { fullName: string; email: string; phone: string; password: string },
  role: 'DENTIST' | 'LAB_MANAGER',
) {
  await assertUniqueContact(tx, body.email, body.phone);
  const [user] = await tx
    .insert(users)
    .values({
      fullName: body.fullName,
      email: body.email,
      phone: body.phone,
      passwordHash: await hashPassword(body.password),
      role,
      accountStatus: 'INACTIVE',
      verificationStatus: 'PENDING',
    })
    .returning();
  const [request] = await tx.insert(verificationRequests).values({ applicantId: user!.id, status: 'PENDING' }).returning();
  return { user: user!, request: request! };
}

authRouter.post('/auth/register/dentist', limiter, upload('documents', DOCUMENT_FILES), async (req, res) => {
  const body = parse(dentistRegistration, req.body);
  const files = filesOf(res);
  assertDocumentTypes('DENTIST', body.documentTypes, files.length);
  assertRequiredDocuments('DENTIST', body.documentTypes);
  const result = await db.transaction(async (tx) => {
    const { user, request } = await createApplicant(tx, body, 'DENTIST');
    const [dentist] = await tx
      .insert(dentists)
      .values({
        userId: user.id,
        specialization: body.specialization,
        clinicName: body.clinicName,
        clinicLocation: body.clinicLocation,
      })
      .returning();
    await replaceWorkingHours(tx, { dentistId: dentist!.id }, body.workingHours);
    await saveDocuments(tx, request.id, files, body.documentTypes);
    return { userId: user.id, verificationRequestId: request.id };
  });
  created(res, {
    ...result,
    accountStatus: 'INACTIVE',
    verificationStatus: 'PENDING',
    message: 'تم إرسال طلب التسجيل. مدة المراجعة المستهدفة 24 ساعة.',
  });
});

authRouter.post('/auth/register/lab-manager', limiter, upload('documents', DOCUMENT_FILES), async (req, res) => {
  const body = parse(labRegistration, req.body);
  const files = filesOf(res);
  assertDocumentTypes('LAB_MANAGER', body.documentTypes, files.length);
  assertRequiredDocuments('LAB_MANAGER', body.documentTypes);
  const result = await db.transaction(async (tx) => {
    const typeIds = await assertActiveTypes(tx, body.prosthesisTypeIds, 'prosthesisTypeIds');
    const { user, request } = await createApplicant(tx, body, 'LAB_MANAGER');
    const [lab] = await tx
      .insert(laboratories)
      .values({ managerUserId: user.id, name: body.laboratoryName, address: body.address, contactInfo: body.contactInfo })
      .returning();
    await replaceWorkingHours(tx, { laboratoryId: lab!.id }, body.workingHours);
    await replaceLabTypes(tx, lab!.id, typeIds);
    await saveDocuments(tx, request.id, files, body.documentTypes);
    return { userId: user.id, laboratoryId: lab!.id, verificationRequestId: request.id };
  });
  created(res, { ...result, accountStatus: 'INACTIVE', verificationStatus: 'PENDING' });
});

async function issueTokens(tx: DB, user: typeof users.$inferSelect) {
  const restricted = user.verificationStatus === 'REJECTED';
  const accessToken = signAccessToken(user.id, user.role, restricted ? 'VERIFICATION' : 'FULL');
  const refreshToken = signRefreshToken(user.id);
  await tx.insert(refreshTokens).values({
    userId: user.id,
    tokenHash: sha256(refreshToken),
    expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 86_400_000),
  });
  return { accessToken, refreshToken, expiresIn: ACCESS_TTL_SECONDS };
}

async function unreadCount(userId: number) {
  const [row] = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)));
  return row!.n;
}

// Compared against when the account does not exist, so timing does not reveal registered emails.
const dummyHash = hashPassword('no-such-account');

authRouter.post('/auth/login', limiter, async (req, res) => {
  const body = parse(z.object({ identifier: z.string().trim().min(3, 'مطلوب'), password: z.string().min(1, 'مطلوب') }), req.body);
  const byEmail = body.identifier.includes('@');
  const [user] = await db
    .select()
    .from(users)
    .where(
      byEmail
        ? eq(users.email, body.identifier.toLowerCase())
        : and(eq(users.phone, body.identifier.replace(/[\s-]/g, '')), eq(users.role, 'LAB_MANAGER')),
    );
  const valid = await verifyPassword(body.password, user?.passwordHash ?? (await dummyHash));
  if (!user || !valid) throw unauthorized('البريد الإلكتروني أو كلمة المرور غير صحيحة', 'INVALID_CREDENTIALS');
  if (user.verificationStatus === 'PENDING') {
    throw forbidden('حسابك بانتظار موافقة مدير المنصة.', 'ACCOUNT_PENDING_VERIFICATION');
  }
  const restricted = user.verificationStatus === 'REJECTED';
  if (!restricted && user.accountStatus !== 'ACTIVE') throw forbidden('هذا الحساب معطّل، راجع الإدارة', 'ACCOUNT_INACTIVE');
  const tokens = await issueTokens(db, user);
  ok(res, {
    ...tokens,
    requiresVerificationResubmission: restricted,
    user: userSummary(user),
    ...(await sessionContext(db, user)),
    unreadNotificationsCount: await unreadCount(user.id),
  });
});

authRouter.post('/auth/refresh', async (req, res) => {
  const { refreshToken } = parse(z.object({ refreshToken: z.string().min(10) }), req.body);
  try {
    readRefreshToken(refreshToken);
  } catch {
    throw unauthorized();
  }
  const tokens = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.tokenHash, sha256(refreshToken)), isNull(refreshTokens.revokedAt)))
      .returning();
    if (!row || row.expiresAt < new Date()) throw unauthorized();
    const [user] = await tx.select().from(users).where(eq(users.id, row.userId));
    if (!user || user.verificationStatus === 'PENDING') throw unauthorized();
    if (user.verificationStatus !== 'REJECTED' && user.accountStatus !== 'ACTIVE') throw unauthorized();
    return issueTokens(tx, user);
  });
  ok(res, tokens);
});

authRouter.post('/auth/logout', authAnyScope, async (req, res) => {
  const { refreshToken } = parse(z.object({ refreshToken: z.string().optional() }), req.body);
  const { userId } = actorOf(res);
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(refreshTokens.userId, userId),
        isNull(refreshTokens.revokedAt),
        refreshToken ? eq(refreshTokens.tokenHash, sha256(refreshToken)) : undefined,
      ),
    );
  ok(res, { message: 'تم تسجيل الخروج' });
});

authRouter.get('/auth/me', auth(), async (_req, res) => {
  const { userId } = actorOf(res);
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  ok(res, { user: userSummary(user!), ...(await sessionContext(db, user!)), unreadNotificationsCount: await unreadCount(userId) });
});

authRouter.patch('/auth/change-password', auth(), async (req, res) => {
  const body = parse(z.object({ currentPassword: z.string().min(1, 'مطلوب'), newPassword: passwordSchema }), req.body);
  const { userId } = actorOf(res);
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!(await verifyPassword(body.currentPassword, user!.passwordHash))) {
    throw badRequest('كلمة المرور الحالية غير صحيحة', [{ field: 'currentPassword', message: 'غير صحيحة' }]);
  }
  if (body.currentPassword === body.newPassword) {
    throw badRequest('اختر كلمة مرور مختلفة', [{ field: 'newPassword', message: 'مطابقة للحالية' }]);
  }
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash: await hashPassword(body.newPassword), updatedAt: new Date() }).where(eq(users.id, userId));
    await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
  });
  ok(res, { message: 'تم تغيير كلمة المرور' });
});

async function latestRequest(tx: DB, userId: number) {
  const [row] = await tx
    .select()
    .from(verificationRequests)
    .where(eq(verificationRequests.applicantId, userId))
    .orderBy(desc(verificationRequests.id))
    .limit(1);
  if (!row) throw notFound('لا يوجد طلب اعتماد لهذا الحساب');
  return row;
}

authRouter.get('/auth/verification/me', authAnyScope, async (_req, res) => {
  const request = await latestRequest(db, actorOf(res).userId);
  ok(res, (await verificationDtos(db, [request.id]))[0]);
});

const profileUpdate = z
  .object({
    fullName: nameSchema,
    phone: phoneSchema,
    specialization: textSchema,
    clinicName: textSchema,
    clinicLocation: textSchema,
    laboratoryName: textSchema,
    address: textSchema,
    contactInfo: textSchema,
    prosthesisTypeIds: z.array(z.number().int().positive()).min(1),
    workingHours: workingHoursSchema,
  })
  .partial();

authRouter.post('/auth/verification/resubmit', authAnyScope, upload('documents', DOCUMENT_FILES), async (req, res) => {
  const actor = actorOf(res);
  if (actor.role !== 'DENTIST' && actor.role !== 'LAB_MANAGER') throw forbidden();
  const role = actor.role;
  const body = parse(
    z.object({
      updatedProfileData: jsonField(profileUpdate).optional(),
      replaceDocumentIds: jsonField(z.array(z.coerce.number().int())).optional(),
      documentTypes: stringArrayField,
    }),
    req.body,
  );
  const files = filesOf(res);
  assertDocumentTypes(role, body.documentTypes, files.length);
  const data = body.updatedProfileData ?? {};

  const requestId = await db.transaction(async (tx) => {
    const previous = await latestRequest(tx, actor.userId);
    if (previous.status !== 'REJECTED') throw conflict('لا يمكن إعادة التقديم إلا لطلب مرفوض', 'NOT_REJECTED');

    await assertUniqueContact(tx, undefined, data.phone, actor.userId);
    await tx
      .update(users)
      .set({
        fullName: data.fullName,
        phone: data.phone,
        verificationStatus: 'PENDING',
        accountStatus: 'INACTIVE',
        updatedAt: new Date(),
      })
      .where(eq(users.id, actor.userId));

    if (role === 'DENTIST') {
      const patch = {
        specialization: data.specialization,
        clinicName: data.clinicName,
        clinicLocation: data.clinicLocation,
      };
      if (Object.values(patch).some(Boolean)) await tx.update(dentists).set(patch).where(eq(dentists.id, actor.dentistId!));
      if (data.workingHours) await replaceWorkingHours(tx, { dentistId: actor.dentistId! }, data.workingHours);
    } else {
      const patch = { name: data.laboratoryName, address: data.address, contactInfo: data.contactInfo };
      if (Object.values(patch).some(Boolean)) {
        await tx.update(laboratories).set(patch).where(eq(laboratories.id, actor.laboratoryId!));
      }
      if (data.workingHours) await replaceWorkingHours(tx, { laboratoryId: actor.laboratoryId! }, data.workingHours);
      if (data.prosthesisTypeIds) await replaceLabTypes(tx, actor.laboratoryId!, data.prosthesisTypeIds);
    }

    // Each attempt is its own request; documents not replaced are carried over.
    const [next] = await tx.insert(verificationRequests).values({ applicantId: actor.userId, status: 'PENDING' }).returning();
    const old = await tx.select().from(verificationDocuments).where(eq(verificationDocuments.verificationRequestId, previous.id));
    const replaced = new Set(body.replaceDocumentIds ?? []);
    if ([...replaced].some((id) => !old.some((d) => d.id === id))) {
      throw badRequest('وثيقة غير موجودة ضمن الطلب السابق', [{ field: 'replaceDocumentIds', message: 'معرف غير صالح' }]);
    }
    const kept = old.filter((d) => !replaced.has(d.id));
    assertRequiredDocuments(role, [...kept.map((d) => d.documentType), ...body.documentTypes]);
    if (kept.length) {
      await tx.insert(verificationDocuments).values(
        kept.map(({ id: _id, ...doc }) => ({ ...doc, verificationRequestId: next!.id })),
      );
    }
    await saveDocuments(tx, next!.id, files, body.documentTypes);
    return next!.id;
  });
  ok(res, (await verificationDtos(db, [requestId]))[0]);
});

