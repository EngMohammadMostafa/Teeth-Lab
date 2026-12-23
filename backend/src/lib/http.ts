import type { Request, Response } from 'express';
import { z, type ZodTypeAny } from 'zod';
import { badRequest, notFound } from './errors.js';

export function parse<S extends ZodTypeAny>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input ?? {});
  if (result.success) return result.data;
  throw badRequest(
    'بيانات غير صالحة، يرجى مراجعة الحقول المحددة',
    result.error.issues.map((i) => ({ field: i.path.join('.') || '(body)', message: i.message })),
  );
}

export const ok = (res: Response, data: unknown, status = 200) => res.status(status).json({ success: true, data });
export const created = (res: Response, data: unknown) => ok(res, data, 201);

export function paginated(res: Response, data: unknown[], total: number, p: Pagination, extra: object = {}) {
  return res.status(200).json({
    success: true,
    ...extra,
    data,
    meta: { page: p.page, limit: p.limit, total, totalPages: Math.ceil(total / p.limit) },
  });
}

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
});
export type Pagination = { page: number; limit: number };
export const offsetOf = (p: Pagination) => (p.page - 1) * p.limit;

export function idParam(req: Request, name: string): number {
  const value = Number(req.params[name]);
  if (!Number.isInteger(value) || value < 1 || value > 2147483647) throw notFound();
  return value;
}

/** Query-string boolean: only "true"/"false" are accepted. */
export const queryBool = z.enum(['true', 'false']).transform((v) => v === 'true');

export const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'صيغة التاريخ يجب أن تكون YYYY-MM-DD');
export const startOfDay = (d: string) => new Date(`${d}T00:00:00.000Z`);
export const endOfDay = (d: string) => new Date(`${d}T23:59:59.999Z`);
export const dateTime = z
  .string()
  .datetime({ offset: true, message: 'تاريخ ووقت غير صالح (ISO 8601)' })
  .transform((v) => new Date(v));

/** Multipart requests send arrays/objects as JSON strings, or repeat the field. */
export function jsonField<S extends ZodTypeAny>(schema: S) {
  return z.preprocess((v) => {
    if (typeof v !== 'string') return v;
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }, schema);
}

export const stringArrayField = z.preprocess((v) => {
  if (v === undefined) return [];
  if (Array.isArray(v)) return v;
  if (typeof v !== 'string') return v;
  if (v.trim().startsWith('[')) {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }
  return v.split(',').map((s) => s.trim());
}, z.array(z.string().min(1)));

export const likeTerm = (s: string) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;
