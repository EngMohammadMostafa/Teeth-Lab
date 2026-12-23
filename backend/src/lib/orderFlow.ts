import { and, count, eq, inArray } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import {
  dentists, inspections, laboratories, orderEvents, orders, taskAssignments, tasks, users,
} from '../db/schema.js';
import type { OrderStatus } from '../db/enums.js';
import type { Actor } from '../middleware/auth.js';
import { conflict, forbidden, notFound } from './errors.js';

export type OrderRow = typeof orders.$inferSelect;

/**
 * Atomic state-machine step: the update only applies while the order is still in one of
 * the `from` states, so two concurrent requests cannot both succeed.
 */
export async function transition(
  tx: DB,
  orderId: number,
  from: OrderStatus[],
  patch: Partial<typeof orders.$inferInsert>,
  message = 'لا يمكن تنفيذ هذا الإجراء في حالة الطلب الحالية',
): Promise<OrderRow> {
  const [row] = await tx
    .update(orders)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(orders.id, orderId), inArray(orders.status, from)))
    .returning();
  if (!row) throw conflict(message, 'INVALID_ORDER_STATE');
  return row;
}

export async function currentCycle(tx: DB, orderId: number) {
  const [row] = await tx
    .select({ n: count() })
    .from(inspections)
    .where(and(eq(inspections.orderId, orderId), eq(inspections.status, 'REJECTED_REWORK')));
  return (row?.n ?? 0) + 1;
}

export async function recordEvent(tx: DB, orderId: number, stepKey: string, actorUserId: number | null, notes?: string | null) {
  const cycle = await currentCycle(tx, orderId);
  await tx.insert(orderEvents).values({ orderId, stepKey, cycle, actorUserId, notes: notes ?? null });
}

/** The order only if the dentist owns it or it belongs to the manager's laboratory. */
export async function accessibleOrder(tx: DB, orderId: number, actor: Actor): Promise<OrderRow> {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId));
  if (!order) throw notFound('الطلب غير موجود');
  const owns =
    (actor.role === 'DENTIST' && order.dentistId === actor.dentistId) ||
    (actor.role === 'LAB_MANAGER' && order.laboratoryId === actor.laboratoryId);
  if (!owns) throw forbidden('لا تملك صلاحية الوصول إلى هذا الطلب');
  return order;
}

export async function technicianHasOrder(tx: DB, technicianId: number, orderId: number) {
  const [row] = await tx
    .select({ id: taskAssignments.id })
    .from(taskAssignments)
    .innerJoin(tasks, eq(tasks.id, taskAssignments.taskId))
    .where(and(eq(taskAssignments.technicianId, technicianId), eq(tasks.orderId, orderId)))
    .limit(1);
  return Boolean(row);
}

export async function dentistUserId(tx: DB, dentistId: number) {
  const [row] = await tx.select({ id: dentists.userId }).from(dentists).where(eq(dentists.id, dentistId));
  return row!.id;
}

export async function labManagerUserId(tx: DB, laboratoryId: number) {
  const [row] = await tx.select({ id: laboratories.managerUserId }).from(laboratories).where(eq(laboratories.id, laboratoryId));
  return row!.id;
}

/** A laboratory that is approved, active and therefore able to receive work. */
export async function assertLabAvailable(tx: DB, laboratoryId: number) {
  const [row] = await tx
    .select({ status: users.accountStatus, verification: users.verificationStatus })
    .from(laboratories)
    .innerJoin(users, eq(users.id, laboratories.managerUserId))
    .where(eq(laboratories.id, laboratoryId));
  if (!row) throw notFound('المخبر غير موجود');
  if (row.status !== 'ACTIVE' || row.verification !== 'APPROVED') {
    throw conflict('المخبر غير متاح لاستقبال الطلبات حالياً', 'LABORATORY_UNAVAILABLE');
  }
}

export const orderCode = (orderId: number) => `TL-${1000 + orderId}`;
