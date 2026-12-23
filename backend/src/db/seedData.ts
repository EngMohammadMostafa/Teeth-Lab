/** Idempotent seed: admin, unified catalog and demo accounts for the four roles. */
import { eq } from 'drizzle-orm';
import { env } from '../config/env.js';
import { hashPassword } from '../lib/security.js';
import { storage } from '../lib/storage.js';
import { TECHNICIAN_PERMISSIONS, type UserRole } from './enums.js';
import { db, type DB } from './client.js';
import {
  dentists, laboratories, labProsthesisTypes, prosthesisTypes, technicians, users, verificationDocuments,
  verificationRequests, workingHours,
} from './schema.js';
import { samplePdf } from './samples.js';

export const DEMO_ACCOUNTS = {
  admin: 'admin@teethlab.test',
  dentist: 'dentist@teethlab.test',
  labManager: 'lab@teethlab.test',
  secondLabManager: 'lab2@teethlab.test',
  technician: 'technician@teethlab.test',
  secondTechnician: 'technician2@teethlab.test',
  pendingDentist: 'pending@teethlab.test',
};

const PROSTHESIS_TYPES: [string, string][] = [
  ['Zirconia Crown', 'تاج زيركون كامل أو مغطى بالبورسلان'],
  ['PFM Crown', 'تاج خزف مدعوم بالمعدن'],
  ['E-Max Veneer', 'وجه تجميلي من ثنائي سيليكات الليثيوم'],
  ['Zirconia Bridge', 'جسر زيركون متعدد الوحدات'],
  ['Implant Crown', 'تاج على زرعة'],
  ['Inlay / Onlay', 'حشوة خزفية مصنعة'],
  ['Complete Denture', 'جهاز كامل متحرك'],
  ['Partial Denture', 'جهاز جزئي متحرك'],
];

const WEEK = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'] as const;

async function createUser(
  tx: DB,
  email: string,
  fullName: string,
  phone: string,
  role: UserRole,
  passwordHash: string,
  state: 'ACTIVE' | 'PENDING' = 'ACTIVE',
) {
  const professional = role === 'DENTIST' || role === 'LAB_MANAGER';
  const [user] = await tx
    .insert(users)
    .values({
      email,
      fullName,
      phone,
      role,
      passwordHash,
      accountStatus: state === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE',
      verificationStatus: state === 'PENDING' ? 'PENDING' : professional ? 'APPROVED' : 'NOT_REQUIRED',
    })
    .returning();
  return user!;
}

async function addDocuments(tx: DB, applicantId: number, status: 'APPROVED' | 'PENDING', types: string[], reviewerId: number) {
  const [request] = await tx
    .insert(verificationRequests)
    .values({
      applicantId,
      status,
      reviewerId: status === 'APPROVED' ? reviewerId : null,
      reviewedAt: status === 'APPROVED' ? new Date() : null,
    })
    .returning();
  for (const type of types) {
    const { tmpPath, size } = await samplePdf(type);
    const storageKey = await storage.save(tmpPath, `verification/${request!.id}`, `${type}.pdf`, 'application/pdf');
    await tx.insert(verificationDocuments).values({
      verificationRequestId: request!.id,
      documentType: type,
      fileName: `${type.toLowerCase()}.pdf`,
      mimeType: 'application/pdf',
      fileSize: size,
      storageKey,
    });
  }
}

export async function seedBaseData({ demoAccounts = true } = {}) {
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.role, 'ADMIN')).limit(1);
  if (existing) return false;
  if (env.isProduction && env.SEED_PASSWORD === 'TeethLab@2026') {
    throw new Error('Set a private SEED_PASSWORD before seeding a production database');
  }
  const passwordHash = await hashPassword(env.SEED_PASSWORD);

  await db.transaction(async (tx) => {
    const admin = await createUser(tx, DEMO_ACCOUNTS.admin, 'مدير المنصة', '+963900000000', 'ADMIN', passwordHash);
    const types = await tx
      .insert(prosthesisTypes)
      .values(PROSTHESIS_TYPES.map(([name, description]) => ({
        name,
        description,
        nameKey: name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''),
      })))
      .returning();
    if (!demoAccounts || env.isProduction) return;

    const dentistUser = await createUser(tx, DEMO_ACCOUNTS.dentist, 'د. أحمد الخطيب', '+963933123456', 'DENTIST', passwordHash);
    const [dentist] = await tx
      .insert(dentists)
      .values({ userId: dentistUser.id, specialization: 'التعويضات السنية الثابتة', clinicName: 'مركز النور لطب الأسنان', clinicLocation: 'دمشق - المالكي' })
      .returning();
    await tx.insert(workingHours).values(WEEK.map((dayOfWeek) => ({ dentistId: dentist!.id, dayOfWeek, startTime: '09:00', endTime: '17:00' })));
    await addDocuments(tx, dentistUser.id, 'APPROVED', ['UNIVERSITY_DEGREE', 'CLINIC_LICENSE', 'CLINIC_CARD'], admin.id);

    const labs = [
      { email: DEMO_ACCOUNTS.labManager, manager: 'سامي منصور', phone: '+963944556677', name: 'مخبر الابتسامة الرقمية', address: 'دمشق - المزة', contact: '+963116123456', types: types.slice(0, 6) },
      { email: DEMO_ACCOUNTS.secondLabManager, manager: 'ليلى الحسن', phone: '+963955667788', name: 'مخبر الدقة للتعويضات', address: 'حلب - العزيزية', contact: '+963212233445', types: [types[0]!, types[1]!, types[6]!, types[7]!] },
    ];
    let firstLabId = 0;
    for (const lab of labs) {
      const manager = await createUser(tx, lab.email, lab.manager, lab.phone, 'LAB_MANAGER', passwordHash);
      const [row] = await tx
        .insert(laboratories)
        .values({ managerUserId: manager.id, name: lab.name, address: lab.address, contactInfo: lab.contact })
        .returning();
      firstLabId ||= row!.id;
      await tx.insert(workingHours).values(WEEK.map((dayOfWeek) => ({ laboratoryId: row!.id, dayOfWeek, startTime: '08:30', endTime: '18:00' })));
      await tx.insert(labProsthesisTypes).values(lab.types.map((t) => ({ laboratoryId: row!.id, prosthesisTypeId: t.id })));
      await addDocuments(tx, manager.id, 'APPROVED', ['LAB_LICENSE', 'COMMERCIAL_REGISTRY'], admin.id);
    }

    const team = [
      { email: DEMO_ACCOUNTS.technician, name: 'عمر الحسن', phone: '+963966112233', specialization: 'تصميم CAD/CAM للزيركون' },
      { email: DEMO_ACCOUNTS.secondTechnician, name: 'رنا يوسف', phone: '+963966445566', specialization: 'خزف وتشطيب' },
    ];
    for (const member of team) {
      const user = await createUser(tx, member.email, member.name, member.phone, 'TECHNICIAN', passwordHash);
      await tx.insert(technicians).values({
        userId: user.id,
        laboratoryId: firstLabId,
        specialization: member.specialization,
        permissions: [...TECHNICIAN_PERMISSIONS],
      });
    }

    const pending = await createUser(tx, DEMO_ACCOUNTS.pendingDentist, 'د. هبة العلي', '+963988776655', 'DENTIST', passwordHash, 'PENDING');
    const [pendingDentist] = await tx
      .insert(dentists)
      .values({ userId: pending.id, specialization: 'طب الأسنان التجميلي', clinicName: 'عيادة هبة العلي', clinicLocation: 'حمص - الإنشاءات' })
      .returning();
    await tx.insert(workingHours).values(WEEK.map((dayOfWeek) => ({ dentistId: pendingDentist!.id, dayOfWeek, startTime: '10:00', endTime: '16:00' })));
    await addDocuments(tx, pending.id, 'PENDING', ['UNIVERSITY_DEGREE', 'CLINIC_LICENSE', 'CLINIC_CARD'], admin.id);
  });
  return true;
}
