import { asc, eq, inArray } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { dentists, laboratories, users, verificationDocuments, verificationRequests } from '../db/schema.js';
import { badRequest } from '../lib/errors.js';
import { signedDocumentUrl } from '../lib/security.js';
import { storage } from '../lib/storage.js';
import type { UploadedFile } from '../lib/uploads.js';
import { dentistProfile, laboratoryProfile } from '../serializers/profiles.js';

export const DOCUMENT_TYPES = {
  DENTIST: { required: ['UNIVERSITY_DEGREE', 'CLINIC_LICENSE', 'CLINIC_CARD'], optional: ['OTHER'] },
  LAB_MANAGER: { required: ['LAB_LICENSE', 'COMMERCIAL_REGISTRY'], optional: ['OTHER'] },
} as const;

type ApplicantRole = keyof typeof DOCUMENT_TYPES;

export function assertDocumentTypes(role: ApplicantRole, types: string[], fileCount: number) {
  if (types.length !== fileCount) {
    throw badRequest('يجب تحديد نوع لكل وثيقة مرفوعة', [{ field: 'documentTypes', message: 'العدد لا يطابق عدد الملفات' }]);
  }
  const allowed: string[] = [...DOCUMENT_TYPES[role].required, ...DOCUMENT_TYPES[role].optional];
  if (types.some((t) => !allowed.includes(t))) {
    throw badRequest('نوع وثيقة غير معروف', [{ field: 'documentTypes', message: `الأنواع المسموحة: ${allowed.join(', ')}` }]);
  }
}

export function assertRequiredDocuments(role: ApplicantRole, types: string[]) {
  const missing = DOCUMENT_TYPES[role].required.filter((t) => !types.includes(t));
  if (missing.length) {
    throw badRequest(
      'وثائق إلزامية ناقصة',
      missing.map((t) => ({ field: 'documents', message: `الوثيقة المطلوبة: ${t}` })),
    );
  }
}

export async function saveDocuments(tx: DB, requestId: number, files: UploadedFile[], types: string[]) {
  for (const [index, file] of files.entries()) {
    const storageKey = await storage.save(file.tmpPath, `verification/${requestId}`, file.originalName, file.mimeType);
    await tx.insert(verificationDocuments).values({
      verificationRequestId: requestId,
      documentType: types[index]!,
      fileName: file.originalName,
      mimeType: file.mimeType,
      fileSize: file.size,
      storageKey,
    });
  }
}

export async function verificationDtos(db: DB, requestIds: number[]) {
  if (!requestIds.length) return [];
  const rows = await db
    .select({ request: verificationRequests, user: users, dentistId: dentists.id, laboratoryId: laboratories.id })
    .from(verificationRequests)
    .innerJoin(users, eq(users.id, verificationRequests.applicantId))
    .leftJoin(dentists, eq(dentists.userId, users.id))
    .leftJoin(laboratories, eq(laboratories.managerUserId, users.id))
    .where(inArray(verificationRequests.id, requestIds));
  const documents = await db
    .select()
    .from(verificationDocuments)
    .where(inArray(verificationDocuments.verificationRequestId, requestIds))
    .orderBy(asc(verificationDocuments.id));
  const byId = new Map(rows.map((r) => [r.request.id, r]));
  const out = [];
  for (const id of requestIds) {
    const row = byId.get(id);
    if (!row) continue;
    const { request, user } = row;
    const profile = row.dentistId
      ? await dentistProfile(db, row.dentistId)
      : row.laboratoryId
        ? await laboratoryProfile(db, row.laboratoryId)
        : null;
    out.push({
      verificationRequestId: request.id,
      applicantId: user.id,
      applicantName: user.fullName,
      applicantEmail: user.email,
      applicantRole: user.role,
      reviewerId: request.reviewerId,
      verificationStatus: request.status,
      rejectionReason: request.rejectionReason,
      submittedAt: request.submittedAt,
      reviewedAt: request.reviewedAt,
      professionalDetails: profile ? { ...profile, phone: user.phone } : {},
      documents: documents.filter((d) => d.verificationRequestId === id).map((d) => ({
        documentId: d.id,
        verificationRequestId: d.verificationRequestId,
        documentType: d.documentType,
        fileName: d.fileName,
        fileUrl: signedDocumentUrl(d.id),
        uploadedAt: d.uploadedAt,
      })),
    });
  }
  return out;
}
