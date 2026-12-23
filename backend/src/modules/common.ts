import { and, eq, inArray, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import type { DB } from '../db/client.js';
import { labProsthesisTypes, prosthesisTypes, users, workingHours } from '../db/schema.js';
import { DAYS_OF_WEEK } from '../db/enums.js';
import { badRequest, conflict, type ErrorDetail } from '../lib/errors.js';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'صيغة الوقت HH:mm');

export const workingHoursSchema = z
  .array(
    z
      .object({ dayOfWeek: z.enum(DAYS_OF_WEEK), startTime: time, endTime: time, workingHourId: z.number().optional() })
      .refine((h) => h.endTime > h.startTime, { message: 'وقت الانتهاء يجب أن يكون بعد وقت البدء', path: ['endTime'] }),
  )
  .min(1, 'حدد يوم عمل واحداً على الأقل')
  .max(21)
  .refine((list) => new Set(list.map((h) => `${h.dayOfWeek}-${h.startTime}`)).size === list.length, 'أوقات عمل مكررة');

export const phoneSchema = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^\+?\d{7,15}$/, 'رقم هاتف غير صالح'));
export const emailSchema = z.string().trim().toLowerCase().email('بريد إلكتروني غير صالح').max(150);
export const passwordSchema = z.string().min(8, 'كلمة المرور 8 محارف على الأقل').max(72);
export const nameSchema = z.string().trim().min(3, 'الاسم قصير جداً').max(120);
export const textSchema = z.string().trim().min(2, 'الحقل مطلوب').max(200);
export const longText = z.string().trim().max(2000);

export async function assertUniqueContact(tx: DB, email: string | undefined, phone: string | undefined, exceptUserId?: number) {
  const matches = [email ? eq(users.email, email) : undefined, phone ? eq(users.phone, phone) : undefined].filter(Boolean);
  if (!matches.length) return;
  const rows = await tx
    .select({ email: users.email, phone: users.phone })
    .from(users)
    .where(and(or(...matches), exceptUserId ? ne(users.id, exceptUserId) : undefined));
  const details: ErrorDetail[] = [];
  if (email && rows.some((r) => r.email === email)) details.push({ field: 'email', message: 'البريد الإلكتروني مستخدم مسبقاً' });
  if (phone && rows.some((r) => r.phone === phone)) details.push({ field: 'phone', message: 'رقم الهاتف مستخدم مسبقاً' });
  if (details.length) throw conflict(details.map((d) => d.message).join('، '), 'DUPLICATE_VALUE', details);
}

export async function replaceWorkingHours(
  tx: DB,
  owner: { dentistId: number } | { laboratoryId: number },
  hours: z.infer<typeof workingHoursSchema>,
) {
  const where =
    'dentistId' in owner ? eq(workingHours.dentistId, owner.dentistId) : eq(workingHours.laboratoryId, owner.laboratoryId);
  await tx.delete(workingHours).where(where);
  await tx.insert(workingHours).values(
    hours.map((h) => ({ ...owner, dayOfWeek: h.dayOfWeek, startTime: h.startTime, endTime: h.endTime })),
  );
}

export async function assertActiveTypes(tx: DB, ids: number[], field: string) {
  const unique = [...new Set(ids)];
  const rows = await tx
    .select({ id: prosthesisTypes.id })
    .from(prosthesisTypes)
    .where(and(inArray(prosthesisTypes.id, unique), eq(prosthesisTypes.isActive, true)));
  if (rows.length !== unique.length) {
    throw badRequest('أنواع التعويضات المختارة يجب أن تكون من القائمة الموحدة النشطة', [
      { field, message: 'نوع تعويض غير موجود أو معطل' },
    ]);
  }
  return unique;
}

export async function replaceLabTypes(tx: DB, laboratoryId: number, ids: number[]) {
  const current = await tx
    .select({ id: labProsthesisTypes.prosthesisTypeId })
    .from(labProsthesisTypes)
    .where(eq(labProsthesisTypes.laboratoryId, laboratoryId));
  const have = new Set(current.map((c) => c.id));
  // Links to types deactivated since they were chosen are kept as history.
  const added = ids.filter((id) => !have.has(id));
  if (added.length) await assertActiveTypes(tx, added, 'prosthesisTypeIds');
  await tx.delete(labProsthesisTypes).where(eq(labProsthesisTypes.laboratoryId, laboratoryId));
  await tx.insert(labProsthesisTypes).values([...new Set(ids)].map((prosthesisTypeId) => ({ laboratoryId, prosthesisTypeId })));
}
