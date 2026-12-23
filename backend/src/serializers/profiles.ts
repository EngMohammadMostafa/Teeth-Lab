import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import {
  dentists, laboratories, labProsthesisTypes, prosthesisTypes, ratings, technicians, users, workingHours,
} from '../db/schema.js';
import { DAYS_OF_WEEK } from '../db/enums.js';

type User = typeof users.$inferSelect;

export const userSummary = (u: User) => ({
  userId: u.id,
  fullName: u.fullName,
  email: u.email,
  phone: u.phone,
  role: u.role,
  accountStatus: u.accountStatus,
  verificationStatus: u.verificationStatus,
  createdAt: u.createdAt,
  updatedAt: u.updatedAt,
});

export const prosthesisTypeDto = (t: typeof prosthesisTypes.$inferSelect) => ({
  prosthesisTypeId: t.id,
  name: t.name,
  description: t.description,
  isActive: t.isActive,
});

const hourDto = (h: typeof workingHours.$inferSelect) => ({
  workingHourId: h.id,
  dayOfWeek: h.dayOfWeek,
  startTime: h.startTime,
  endTime: h.endTime,
});

const byDay = (a: { dayOfWeek: (typeof DAYS_OF_WEEK)[number] }, b: { dayOfWeek: (typeof DAYS_OF_WEEK)[number] }) =>
  DAYS_OF_WEEK.indexOf(a.dayOfWeek) - DAYS_OF_WEEK.indexOf(b.dayOfWeek);

export async function dentistProfile(db: DB, dentistId: number) {
  const [row] = await db
    .select()
    .from(dentists)
    .innerJoin(users, eq(users.id, dentists.userId))
    .where(eq(dentists.id, dentistId));
  if (!row) return null;
  const hours = await db.select().from(workingHours).where(eq(workingHours.dentistId, dentistId));
  return {
    dentistId,
    userId: row.users.id,
    fullName: row.users.fullName,
    email: row.users.email,
    phone: row.users.phone ?? '',
    specialization: row.dentists.specialization,
    clinicName: row.dentists.clinicName,
    clinicLocation: row.dentists.clinicLocation,
    workingHours: hours.map(hourDto).sort(byDay),
  };
}

export async function ratingSummaries(db: DB, labIds: number[]) {
  const map = new Map<number, ReturnType<typeof emptyRating>>();
  if (!labIds.length) return map;
  const rows = await db
    .select({
      laboratoryId: ratings.laboratoryId,
      quality: sql<number>`avg(${ratings.quality})::float`,
      delivery: sql<number>`avg(${ratings.delivery})::float`,
      communication: sql<number>`avg(${ratings.communication})::float`,
      total: sql<number>`count(*)::int`,
    })
    .from(ratings)
    .where(inArray(ratings.laboratoryId, labIds))
    .groupBy(ratings.laboratoryId);
  const round = (n: number) => Math.round(n * 10) / 10;
  for (const r of rows) {
    map.set(r.laboratoryId, {
      overallAverage: round((r.quality + r.delivery + r.communication) / 3),
      qualityAverage: round(r.quality),
      deliveryAverage: round(r.delivery),
      communicationAverage: round(r.communication),
      totalRatings: r.total,
    });
  }
  return map;
}

export const emptyRating = () => ({
  overallAverage: 0,
  qualityAverage: 0,
  deliveryAverage: 0,
  communicationAverage: 0,
  totalRatings: 0,
});

/** Batch builder; preserves the order of `labIds`. */
export async function laboratoryProfiles(db: DB, labIds: number[]) {
  if (!labIds.length) return [];
  const labs = await db
    .select({ lab: laboratories, accountStatus: users.accountStatus })
    .from(laboratories)
    .innerJoin(users, eq(users.id, laboratories.managerUserId))
    .where(inArray(laboratories.id, labIds));
  const hours = await db.select().from(workingHours).where(inArray(workingHours.laboratoryId, labIds));
  const types = await db
    .select({ laboratoryId: labProsthesisTypes.laboratoryId, type: prosthesisTypes })
    .from(labProsthesisTypes)
    .innerJoin(prosthesisTypes, eq(prosthesisTypes.id, labProsthesisTypes.prosthesisTypeId))
    .where(inArray(labProsthesisTypes.laboratoryId, labIds))
    .orderBy(asc(prosthesisTypes.name));
  const summaries = await ratingSummaries(db, labIds);
  const byId = new Map(labs.map((l) => [l.lab.id, l]));
  return labIds.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    return [{
      laboratoryId: id,
      managerUserId: row.lab.managerUserId,
      laboratoryName: row.lab.name,
      address: row.lab.address,
      contactInfo: row.lab.contactInfo,
      accountStatus: row.accountStatus,
      workingHours: hours.filter((h) => h.laboratoryId === id).map(hourDto).sort(byDay),
      prosthesisTypes: types.filter((t) => t.laboratoryId === id).map((t) => prosthesisTypeDto(t.type)),
      ratingSummary: summaries.get(id) ?? emptyRating(),
    }];
  });
}

export const laboratoryProfile = async (db: DB, labId: number) => (await laboratoryProfiles(db, [labId]))[0] ?? null;

export async function technicianProfiles(db: DB, where: ReturnType<typeof and>) {
  const rows = await db
    .select({ tech: technicians, user: users, laboratoryName: laboratories.name })
    .from(technicians)
    .innerJoin(users, eq(users.id, technicians.userId))
    .innerJoin(laboratories, eq(laboratories.id, technicians.laboratoryId))
    .where(where)
    .orderBy(asc(users.fullName));
  return rows.map(({ tech, user, laboratoryName }) => ({
    technicianId: tech.id,
    userId: user.id,
    laboratoryId: tech.laboratoryId,
    laboratoryName,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone ?? '',
    specialization: tech.specialization,
    permissions: tech.permissions,
    accountStatus: user.accountStatus,
  }));
}

export async function technicianProfile(db: DB, technicianId: number) {
  return (await technicianProfiles(db, and(eq(technicians.id, technicianId))))[0] ?? null;
}

/** Role-specific context shared by login and /auth/me. */
export async function sessionContext(db: DB, user: User) {
  const context = {
    dentist: null as Awaited<ReturnType<typeof dentistProfile>> | null,
    laboratory: null as Awaited<ReturnType<typeof laboratoryProfile>> | null,
    technician: null as Awaited<ReturnType<typeof technicianProfile>> | null,
  };
  if (user.role === 'DENTIST') {
    const [d] = await db.select({ id: dentists.id }).from(dentists).where(eq(dentists.userId, user.id));
    if (d) context.dentist = await dentistProfile(db, d.id);
  } else if (user.role === 'LAB_MANAGER') {
    const [l] = await db.select({ id: laboratories.id }).from(laboratories).where(eq(laboratories.managerUserId, user.id));
    if (l) context.laboratory = await laboratoryProfile(db, l.id);
  } else if (user.role === 'TECHNICIAN') {
    const [t] = await db.select({ id: technicians.id }).from(technicians).where(eq(technicians.userId, user.id));
    if (t) context.technician = await technicianProfile(db, t.id);
  }
  return context;
}
