import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import {
  deliveries, dentists, inspections, invoices, laboratories, orderAttachments, orderEvents, orderItems,
  orderNotes, orders, patientCases, payments, priceOffers, prosthesisTypes, ratings, users,
} from '../db/schema.js';
import type { Actor } from '../middleware/auth.js';
import { ratingSummaries, emptyRating } from './profiles.js';
import { buildTimeline } from './timeline.js';

export const attachmentDto = (a: typeof orderAttachments.$inferSelect) => ({
  attachmentId: a.id,
  orderId: a.orderId,
  itemId: a.itemId,
  purpose: a.purpose,
  fileName: a.fileName,
  fileType: a.fileType,
  fileSize: a.fileSize,
  previewUrl: `/api/v1/attachments/${a.id}/preview`,
  downloadUrl: `/api/v1/attachments/${a.id}/download`,
  uploadedAt: a.uploadedAt,
});

export const deliveryDto = (d: typeof deliveries.$inferSelect) => ({
  deliveryId: d.id,
  orderId: d.orderId,
  laboratoryId: d.laboratoryId,
  cycleNumber: d.cycleNumber,
  deliveryDate: d.deliveryDate,
  deliveryStatus: d.status,
  deliveryNotes: d.notes,
});

export async function itemsByOrder(db: DB, orderIds: number[]) {
  const map = new Map<number, ReturnType<typeof itemDto>[]>();
  if (!orderIds.length) return map;
  const rows = await db
    .select({ item: orderItems, typeName: prosthesisTypes.name })
    .from(orderItems)
    .innerJoin(prosthesisTypes, eq(prosthesisTypes.id, orderItems.prosthesisTypeId))
    .where(inArray(orderItems.orderId, orderIds))
    .orderBy(asc(orderItems.id));
  for (const row of rows) {
    const list = map.get(row.item.orderId) ?? [];
    list.push(itemDto(row.item, row.typeName));
    map.set(row.item.orderId, list);
  }
  return map;
}

function itemDto(item: typeof orderItems.$inferSelect, typeName: string) {
  return {
    itemId: item.id,
    prosthesisTypeName: typeName,
    prosthesisTypeId: item.prosthesisTypeId,
    fdiToothNumbers: item.fdiToothNumbers,
    material: item.material,
    color: item.color,
    measurements: item.measurements ?? '',
    technicalSpecifications: item.technicalSpecifications ?? '',
  };
}

export const summarizeItems = (items: { prosthesisTypeName: string; fdiToothNumbers: number[] }[]) =>
  items.map((i) => `${i.prosthesisTypeName} (${i.fdiToothNumbers.join(', ')})`).join(' + ');

/** Batch builder for ProsthesisOrderSummary; preserves the order of `orderIds`. */
export async function orderSummaries(db: DB, orderIds: number[]) {
  if (!orderIds.length) return [];
  const rows = await db
    .select({
      order: orders,
      patientCode: patientCases.patientCode,
      dentistName: users.fullName,
      clinicName: dentists.clinicName,
      laboratoryName: laboratories.name,
    })
    .from(orders)
    .innerJoin(patientCases, eq(patientCases.id, orders.caseId))
    .innerJoin(dentists, eq(dentists.id, orders.dentistId))
    .innerJoin(users, eq(users.id, dentists.userId))
    .leftJoin(laboratories, eq(laboratories.id, orders.laboratoryId))
    .where(inArray(orders.id, orderIds));
  const items = await itemsByOrder(db, orderIds);
  const byId = new Map(rows.map((r) => [r.order.id, r]));
  return orderIds.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const { order } = row;
    return [{
      orderId: order.id,
      caseId: order.caseId,
      patientCode: row.patientCode,
      dentistId: order.dentistId,
      dentistName: row.dentistName,
      clinicName: row.clinicName,
      laboratoryId: order.laboratoryId,
      laboratoryName: row.laboratoryName,
      orderType: order.orderType,
      orderStatus: order.status,
      requestedDeliveryDate: order.requestedDeliveryDate,
      agreedPrice: order.agreedPrice,
      agreedDeliveryDate: order.agreedDeliveryDate,
      prosthesisSummary: summarizeItems(items.get(order.id) ?? []),
      createdAt: order.createdAt,
    }];
  });
}

export const orderSummary = async (db: DB, orderId: number) => (await orderSummaries(db, [orderId]))[0]!;

export async function offerDtos(db: DB, rows: (typeof priceOffers.$inferSelect)[]) {
  if (!rows.length) return [];
  const labIds = [...new Set(rows.map((r) => r.laboratoryId))];
  const labs = await db
    .select({ id: laboratories.id, name: laboratories.name })
    .from(laboratories)
    .where(inArray(laboratories.id, labIds));
  const names = new Map(labs.map((l) => [l.id, l.name]));
  const summaries = await ratingSummaries(db, labIds);
  return rows.map((o) => ({
    offerId: o.id,
    orderId: o.orderId,
    postId: o.postId,
    laboratoryId: o.laboratoryId,
    laboratoryName: names.get(o.laboratoryId) ?? '',
    laboratoryRating: summaries.get(o.laboratoryId) ?? emptyRating(),
    proposedPrice: o.proposedPrice,
    currency: o.currency,
    estimatedDeliveryDate: o.estimatedDeliveryDate,
    notes: o.notes,
    offerStatus: o.status,
    submittedAt: o.submittedAt,
  }));
}

export async function noteDtos(db: DB, orderId: number) {
  const rows = await db
    .select({ note: orderNotes, authorName: users.fullName, authorRole: users.role })
    .from(orderNotes)
    .innerJoin(users, eq(users.id, orderNotes.authorUserId))
    .where(eq(orderNotes.orderId, orderId))
    .orderBy(asc(orderNotes.createdAt), asc(orderNotes.id));
  return rows.map(({ note, authorName, authorRole }) => ({
    noteId: note.id,
    orderId: note.orderId,
    authorUserId: note.authorUserId,
    authorName,
    authorRole,
    noteType: note.noteType,
    content: note.content,
    createdAt: note.createdAt,
  }));
}

export async function inspectionDtos(db: DB, orderId: number) {
  const rows = await db.select().from(inspections).where(eq(inspections.orderId, orderId)).orderBy(asc(inspections.id));
  const evidence = await db
    .select()
    .from(orderAttachments)
    .where(and(eq(orderAttachments.orderId, orderId), eq(orderAttachments.purpose, 'REWORK_EVIDENCE')));
  return rows.map((i) => ({
    inspectionId: i.id,
    orderId: i.orderId,
    deliveryId: i.deliveryId,
    dentistId: i.dentistId,
    inspectionDate: i.inspectionDate,
    inspectionStatus: i.status,
    inspectionNotes: i.notes,
    evidenceAttachments: evidence.filter((a) => a.inspectionId === i.id).map(attachmentDto),
  }));
}

export async function deliveryDtos(db: DB, orderId: number) {
  const rows = await db.select().from(deliveries).where(eq(deliveries.orderId, orderId)).orderBy(asc(deliveries.cycleNumber));
  return rows.map(deliveryDto);
}

export async function invoiceDtos(db: DB, invoiceIds: number[]) {
  if (!invoiceIds.length) return [];
  const rows = await db
    .select({ invoice: invoices, laboratoryName: laboratories.name })
    .from(invoices)
    .innerJoin(laboratories, eq(laboratories.id, invoices.laboratoryId))
    .where(inArray(invoices.id, invoiceIds));
  const paid = await db.select().from(payments).where(inArray(payments.invoiceId, invoiceIds)).orderBy(desc(payments.id));
  const byId = new Map(rows.map((r) => [r.invoice.id, r]));
  return invoiceIds.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const { invoice } = row;
    return [{
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      orderId: invoice.orderId,
      laboratoryId: invoice.laboratoryId,
      laboratoryName: row.laboratoryName,
      dentistId: invoice.dentistId,
      totalAmount: invoice.totalAmount,
      currency: invoice.currency,
      invoiceStatus: invoice.status,
      isPayable: invoice.status === 'PAYABLE' || invoice.status === 'PAYMENT_FAILED',
      issueDate: invoice.issueDate,
      paidAt: invoice.paidAt,
      payments: paid.filter((p) => p.invoiceId === id).map((p) => ({
        paymentId: p.id,
        invoiceId: p.invoiceId,
        amount: p.amount,
        currency: p.currency,
        paymentStatus: p.status,
        paymentMethod: p.method,
        transactionReference: p.transactionReference,
        paymentDate: p.paymentDate,
      })),
    }];
  });
}

export async function ratingDtos(db: DB, where: ReturnType<typeof and>) {
  const rows = await db
    .select({ rating: ratings, dentistName: users.fullName })
    .from(ratings)
    .innerJoin(dentists, eq(dentists.id, ratings.dentistId))
    .innerJoin(users, eq(users.id, dentists.userId))
    .where(where)
    .orderBy(desc(ratings.ratingDate));
  return rows.map(({ rating, dentistName }) => ({
    ratingId: rating.id,
    orderId: rating.orderId,
    laboratoryId: rating.laboratoryId,
    dentistId: rating.dentistId,
    dentistName,
    qualityRating: rating.quality,
    deliveryRating: rating.delivery,
    communicationRating: rating.communication,
    comment: rating.comment,
    ratingDate: rating.ratingDate,
  }));
}

/** ProsthesisOrderDetail scoped to the viewer: a lab only ever sees its own offers. */
export async function orderDetail(db: DB, orderId: number, actor: Actor) {
  const summary = await orderSummary(db, orderId);
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  const items = (await itemsByOrder(db, [orderId])).get(orderId) ?? [];
  const attachments = await db
    .select()
    .from(orderAttachments)
    .where(eq(orderAttachments.orderId, orderId))
    .orderBy(asc(orderAttachments.id));
  const offers = await db
    .select()
    .from(priceOffers)
    .where(
      actor.role === 'LAB_MANAGER'
        ? and(eq(priceOffers.orderId, orderId), eq(priceOffers.laboratoryId, actor.laboratoryId!))
        : eq(priceOffers.orderId, orderId),
    )
    .orderBy(desc(priceOffers.id));
  const events = await db
    .select({ event: orderEvents, actorName: users.fullName })
    .from(orderEvents)
    .leftJoin(users, eq(users.id, orderEvents.actorUserId))
    .where(eq(orderEvents.orderId, orderId))
    .orderBy(asc(orderEvents.id));
  const [invoiceRow] = await db.select({ id: invoices.id }).from(invoices).where(eq(invoices.orderId, orderId));
  const [rating] = await ratingDtos(db, and(eq(ratings.orderId, orderId)));
  return {
    ...summary,
    generalInstructions: order!.generalInstructions,
    rejectionReason: order!.rejectionReason,
    items,
    attachments: attachments.map(attachmentDto),
    notes: await noteDtos(db, orderId),
    offers: await offerDtos(db, offers),
    timeline: buildTimeline(order!.status, events.map((e) => ({ ...e.event, actorName: e.actorName }))),
    deliveries: await deliveryDtos(db, orderId),
    inspections: await inspectionDtos(db, orderId),
    invoice: invoiceRow ? (await invoiceDtos(db, [invoiceRow.id]))[0] : null,
    rating: rating ?? null,
  };
}
