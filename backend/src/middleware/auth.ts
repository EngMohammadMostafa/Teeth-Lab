import { eq } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { db } from '../db/client.js';
import { dentists, laboratories, technicians, users } from '../db/schema.js';
import type { UserRole } from '../db/enums.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import { readAccessToken, type AccessClaims } from '../lib/security.js';

export interface Actor {
  userId: number;
  role: UserRole;
  fullName: string;
  scope: AccessClaims['scope'];
  dentistId?: number;
  laboratoryId?: number;
  technicianId?: number;
  permissions?: string[];
}

async function resolveActor(req: Request): Promise<Actor | null> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  let claims: AccessClaims;
  try {
    claims = readAccessToken(header.slice(7));
  } catch {
    throw unauthorized();
  }
  // Status is re-read on every request so deactivation takes effect immediately.
  const [row] = await db
    .select({
      user: users,
      dentistId: dentists.id,
      managedLabId: laboratories.id,
      technicianId: technicians.id,
      technicianLabId: technicians.laboratoryId,
      permissions: technicians.permissions,
    })
    .from(users)
    .leftJoin(dentists, eq(dentists.userId, users.id))
    .leftJoin(laboratories, eq(laboratories.managerUserId, users.id))
    .leftJoin(technicians, eq(technicians.userId, users.id))
    .where(eq(users.id, Number(claims.sub)));
  if (!row) throw unauthorized();
  const { user } = row;
  if (claims.scope === 'FULL') {
    if (user.accountStatus !== 'ACTIVE') throw forbidden('هذا الحساب غير نشط', 'ACCOUNT_INACTIVE');
    if (user.verificationStatus === 'PENDING' || user.verificationStatus === 'REJECTED') {
      throw forbidden('الحساب غير معتمد بعد', 'ACCOUNT_NOT_VERIFIED');
    }
  }
  return {
    userId: user.id,
    role: user.role,
    fullName: user.fullName,
    scope: claims.scope,
    dentistId: row.dentistId ?? undefined,
    laboratoryId: row.managedLabId ?? row.technicianLabId ?? undefined,
    technicianId: row.technicianId ?? undefined,
    permissions: row.permissions ?? undefined,
  };
}

/** JWT + active status + role guard. With no roles listed, any fully authenticated user passes. */
export function auth(...roles: UserRole[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const actor = await resolveActor(req);
    if (!actor) throw unauthorized();
    if (actor.scope !== 'FULL') {
      throw forbidden('هذه الجلسة مخصصة لإعادة تقديم طلب الاعتماد فقط', 'VERIFICATION_ONLY_SESSION');
    }
    if (roles.length && !roles.includes(actor.role)) throw forbidden();
    res.locals.actor = actor;
    next();
  };
}

/** Also accepts the restricted session of a rejected applicant. */
export async function authAnyScope(req: Request, res: Response, next: NextFunction) {
  const actor = await resolveActor(req);
  if (!actor) throw unauthorized();
  res.locals.actor = actor;
  next();
}

export async function optionalAuth(req: Request, res: Response, next: NextFunction) {
  res.locals.actor = await resolveActor(req).catch(() => null);
  next();
}

export function actorOf(res: Response) {
  return res.locals.actor as Actor;
}
export const dentistOf = (res: Response) => actorOf(res) as Actor & { dentistId: number };
export const labOf = (res: Response) => actorOf(res) as Actor & { laboratoryId: number };
export const technicianOf = (res: Response) =>
  actorOf(res) as Actor & { technicianId: number; laboratoryId: number; permissions: string[] };

export function requirePermission(permission: string) {
  return (_req: Request, res: Response, next: NextFunction) => {
    if (!technicianOf(res).permissions.includes(permission)) {
      throw forbidden(`صلاحيتك لا تسمح بهذا الإجراء (${permission})`, 'MISSING_PERMISSION');
    }
    next();
  };
}
