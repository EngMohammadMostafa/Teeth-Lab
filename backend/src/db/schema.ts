import { sql } from 'drizzle-orm';
import {
  boolean, check, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, serial,
  text, timestamp, uniqueIndex, type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import * as E from './enums.js';

export const userRole = pgEnum('user_role', E.USER_ROLES);
export const accountStatus = pgEnum('account_status', E.ACCOUNT_STATUSES);
export const verificationStatus = pgEnum('verification_status', E.VERIFICATION_STATUSES);
export const dayOfWeek = pgEnum('day_of_week', E.DAYS_OF_WEEK);
export const orderType = pgEnum('order_type', E.ORDER_TYPES);
export const orderStatus = pgEnum('order_status', E.ORDER_STATUSES);
export const offerStatus = pgEnum('offer_status', E.OFFER_STATUSES);
export const postStatus = pgEnum('marketplace_post_status', E.POST_STATUSES);
export const taskStatus = pgEnum('task_status', E.TASK_STATUSES);
export const productionStage = pgEnum('production_stage', E.PRODUCTION_STAGES);
export const taskPriority = pgEnum('task_priority', E.TASK_PRIORITIES);
export const attachmentPurpose = pgEnum('attachment_purpose', E.ATTACHMENT_PURPOSES);
export const noteType = pgEnum('note_type', E.NOTE_TYPES);
export const deliveryStatus = pgEnum('delivery_status', E.DELIVERY_STATUSES);
export const inspectionStatus = pgEnum('inspection_status', E.INSPECTION_STATUSES);
export const invoiceStatus = pgEnum('invoice_status', E.INVOICE_STATUSES);
export const paymentStatus = pgEnum('payment_status', E.PAYMENT_STATUSES);
export const notificationType = pgEnum('notification_type', E.NOTIFICATION_TYPES);
export const notificationRefType = pgEnum('notification_ref_type', E.NOTIFICATION_REF_TYPES);
export const adminAction = pgEnum('admin_action', E.ADMIN_ACTIONS);

const id = (name: string) => serial(name).primaryKey();
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = (name = 'created_at') => ts(name).notNull().defaultNow();
const money = (name: string) => numeric(name, { precision: 12, scale: 2, mode: 'number' });
const ref = (name: string, target: () => AnyPgColumn) => integer(name).references(target);

export const users = pgTable('users', {
  id: id('id'),
  fullName: text('full_name').notNull(),
  email: text('email').notNull(),
  phone: text('phone'),
  passwordHash: text('password_hash').notNull(),
  role: userRole('role').notNull(),
  accountStatus: accountStatus('account_status').notNull(),
  verificationStatus: verificationStatus('verification_status').notNull(),
  deactivatedAt: ts('deactivated_at'),
  createdAt: createdAt(),
  updatedAt: createdAt('updated_at'),
}, (t) => [uniqueIndex('users_email_uq').on(t.email), uniqueIndex('users_phone_uq').on(t.phone)]);

export const refreshTokens = pgTable('refresh_tokens', {
  id: id('id'),
  userId: ref('user_id', () => users.id).notNull(),
  tokenHash: text('token_hash').notNull(),
  expiresAt: ts('expires_at').notNull(),
  revokedAt: ts('revoked_at'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('refresh_tokens_hash_uq').on(t.tokenHash)]);

export const dentists = pgTable('dentists', {
  id: id('id'),
  userId: ref('user_id', () => users.id).notNull().unique(),
  specialization: text('specialization').notNull(),
  clinicName: text('clinic_name').notNull(),
  clinicLocation: text('clinic_location').notNull(),
});

export const laboratories = pgTable('laboratories', {
  id: id('id'),
  managerUserId: ref('manager_user_id', () => users.id).notNull().unique(),
  name: text('name').notNull(),
  address: text('address').notNull(),
  contactInfo: text('contact_info').notNull(),
  createdAt: createdAt(),
});

export const technicians = pgTable('technicians', {
  id: id('id'),
  userId: ref('user_id', () => users.id).notNull().unique(),
  laboratoryId: ref('laboratory_id', () => laboratories.id).notNull(),
  specialization: text('specialization').notNull(),
  permissions: jsonb('permissions').$type<string[]>().notNull(),
  deactivationReason: text('deactivation_reason'),
});

export const workingHours = pgTable('working_hours', {
  id: id('id'),
  dentistId: ref('dentist_id', () => dentists.id),
  laboratoryId: ref('laboratory_id', () => laboratories.id),
  dayOfWeek: dayOfWeek('day_of_week').notNull(),
  startTime: text('start_time').notNull(),
  endTime: text('end_time').notNull(),
}, (t) => [check('working_hours_owner', sql`(${t.dentistId} IS NULL) <> (${t.laboratoryId} IS NULL)`)]);

export const prosthesisTypes = pgTable('prosthesis_types', {
  id: id('id'),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull().unique(),
  description: text('description').notNull(),
  isActive: boolean('is_active').notNull().default(true),
});

export const labProsthesisTypes = pgTable('lab_prosthesis_types', {
  laboratoryId: ref('laboratory_id', () => laboratories.id).notNull(),
  prosthesisTypeId: ref('prosthesis_type_id', () => prosthesisTypes.id).notNull(),
}, (t) => [primaryKey({ columns: [t.laboratoryId, t.prosthesisTypeId] })]);

/** One row per verification attempt, so rejection history is never lost. */
export const verificationRequests = pgTable('verification_requests', {
  id: id('id'),
  applicantId: ref('applicant_id', () => users.id).notNull(),
  reviewerId: ref('reviewer_id', () => users.id),
  status: verificationStatus('status').notNull(),
  rejectionReason: text('rejection_reason'),
  submittedAt: createdAt('submitted_at'),
  reviewedAt: ts('reviewed_at'),
}, (t) => [index('verification_applicant_idx').on(t.applicantId)]);

export const verificationDocuments = pgTable('verification_documents', {
  id: id('id'),
  verificationRequestId: ref('verification_request_id', () => verificationRequests.id).notNull(),
  documentType: text('document_type').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  fileSize: integer('file_size').notNull(),
  storageKey: text('storage_key').notNull(),
  uploadedAt: createdAt('uploaded_at'),
});

export const adminActivityLogs = pgTable('admin_activity_logs', {
  id: id('id'),
  adminUserId: ref('admin_user_id', () => users.id).notNull(),
  action: adminAction('action').notNull(),
  targetEntityType: text('target_entity_type').notNull(),
  targetEntityId: integer('target_entity_id').notNull(),
  targetUserId: ref('target_user_id', () => users.id),
  reason: text('reason'),
  createdAt: createdAt(),
});

/** Zero patient PII: only the clinic's internal patient code is ever stored. */
export const patientCases = pgTable('patient_cases', {
  id: id('id'),
  dentistId: ref('dentist_id', () => dentists.id).notNull(),
  patientCode: text('patient_code').notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('patient_cases_code_uq').on(t.dentistId, t.patientCode)]);

export const orders = pgTable('orders', {
  id: id('id'),
  caseId: ref('case_id', () => patientCases.id).notNull(),
  dentistId: ref('dentist_id', () => dentists.id).notNull(),
  laboratoryId: ref('laboratory_id', () => laboratories.id),
  orderType: orderType('order_type').notNull(),
  status: orderStatus('status').notNull(),
  requestedDeliveryDate: ts('requested_delivery_date').notNull(),
  generalInstructions: text('general_instructions'),
  rejectionReason: text('rejection_reason'),
  agreedPrice: money('agreed_price'),
  currency: text('currency').notNull().default('USD'),
  agreedDeliveryDate: ts('agreed_delivery_date'),
  createdAt: createdAt(),
  updatedAt: createdAt('updated_at'),
}, (t) => [
  index('orders_dentist_idx').on(t.dentistId),
  index('orders_lab_idx').on(t.laboratoryId),
  index('orders_status_idx').on(t.status),
]);

export const orderItems = pgTable('order_items', {
  id: id('id'),
  orderId: ref('order_id', () => orders.id).notNull(),
  prosthesisTypeId: ref('prosthesis_type_id', () => prosthesisTypes.id).notNull(),
  fdiToothNumbers: jsonb('fdi_tooth_numbers').$type<number[]>().notNull(),
  material: text('material').notNull(),
  color: text('color').notNull(),
  measurements: text('measurements'),
  technicalSpecifications: text('technical_specifications'),
}, (t) => [index('order_items_order_idx').on(t.orderId)]);

export const orderAttachments = pgTable('order_attachments', {
  id: id('id'),
  orderId: ref('order_id', () => orders.id).notNull(),
  itemId: integer('item_id'),
  inspectionId: integer('inspection_id'),
  purpose: attachmentPurpose('purpose').notNull(),
  fileName: text('file_name').notNull(),
  fileType: text('file_type').notNull(),
  fileSize: integer('file_size').notNull(),
  storageKey: text('storage_key').notNull(),
  uploadedByUserId: ref('uploaded_by_user_id', () => users.id).notNull(),
  uploadedAt: createdAt('uploaded_at'),
}, (t) => [index('order_attachments_order_idx').on(t.orderId)]);

export const orderNotes = pgTable('order_notes', {
  id: id('id'),
  orderId: ref('order_id', () => orders.id).notNull(),
  authorUserId: ref('author_user_id', () => users.id).notNull(),
  noteType: noteType('note_type').notNull(),
  content: text('content').notNull(),
  createdAt: createdAt(),
}, (t) => [index('order_notes_order_idx').on(t.orderId)]);

/** Append-only history that drives the order timeline, including rework cycles. */
export const orderEvents = pgTable('order_events', {
  id: id('id'),
  orderId: ref('order_id', () => orders.id).notNull(),
  stepKey: text('step_key').notNull(),
  cycle: integer('cycle').notNull(),
  actorUserId: ref('actor_user_id', () => users.id),
  notes: text('notes'),
  createdAt: createdAt(),
}, (t) => [index('order_events_order_idx').on(t.orderId)]);

export const marketplacePosts = pgTable('marketplace_posts', {
  id: id('id'),
  orderId: ref('order_id', () => orders.id).notNull(),
  status: postStatus('status').notNull(),
  publicationDate: createdAt('publication_date'),
  closingDate: ts('closing_date'),
}, (t) => [uniqueIndex('one_open_post_per_order').on(t.orderId).where(sql`status = 'OPEN'`)]);

export const priceOffers = pgTable('price_offers', {
  id: id('id'),
  orderId: ref('order_id', () => orders.id).notNull(),
  postId: ref('post_id', () => marketplacePosts.id),
  laboratoryId: ref('laboratory_id', () => laboratories.id).notNull(),
  proposedPrice: money('proposed_price').notNull(),
  currency: text('currency').notNull(),
  estimatedDeliveryDate: ts('estimated_delivery_date').notNull(),
  notes: text('notes'),
  status: offerStatus('status').notNull(),
  submittedAt: createdAt('submitted_at'),
  decidedAt: ts('decided_at'),
}, (t) => [
  uniqueIndex('one_offer_per_lab_per_post').on(t.postId, t.laboratoryId),
  uniqueIndex('one_accepted_offer_per_order').on(t.orderId).where(sql`status = 'ACCEPTED'`),
]);

export const tasks = pgTable('tasks', {
  id: id('id'),
  orderId: ref('order_id', () => orders.id).notNull(),
  title: text('title').notNull(),
  description: text('description'),
  priority: taskPriority('priority').notNull(),
  dueDate: ts('due_date').notNull(),
  status: taskStatus('status').notNull(),
  currentStage: productionStage('current_stage').notNull(),
  currentTechnicianId: ref('current_technician_id', () => technicians.id),
  assignedAt: ts('assigned_at'),
  startedAt: ts('started_at'),
  completedAt: ts('completed_at'),
  createdAt: createdAt(),
}, (t) => [index('tasks_order_idx').on(t.orderId), index('tasks_technician_idx').on(t.currentTechnicianId)]);

export const taskAssignments = pgTable('task_assignments', {
  id: id('id'),
  taskId: ref('task_id', () => tasks.id).notNull(),
  technicianId: ref('technician_id', () => technicians.id).notNull(),
  assignedByUserId: ref('assigned_by_user_id', () => users.id).notNull(),
  isCurrent: boolean('is_current').notNull(),
  notes: text('notes'),
  assignedAt: createdAt('assigned_at'),
}, (t) => [index('task_assignments_task_idx').on(t.taskId)]);

export const taskProgress = pgTable('task_progress', {
  id: id('id'),
  taskId: ref('task_id', () => tasks.id).notNull(),
  technicianId: ref('technician_id', () => technicians.id).notNull(),
  previousStage: productionStage('previous_stage').notNull(),
  newStage: productionStage('new_stage').notNull(),
  notes: text('notes'),
  updatedAt: createdAt('updated_at'),
});

export const taskFiles = pgTable('task_files', {
  id: id('id'),
  taskId: ref('task_id', () => tasks.id).notNull(),
  orderId: ref('order_id', () => orders.id).notNull(),
  technicianId: ref('technician_id', () => technicians.id).notNull(),
  fileName: text('file_name').notNull(),
  fileType: text('file_type').notNull(),
  fileSize: integer('file_size').notNull(),
  storageKey: text('storage_key').notNull(),
  uploadedAt: createdAt('uploaded_at'),
});

export const deliveries = pgTable('deliveries', {
  id: id('id'),
  orderId: ref('order_id', () => orders.id).notNull(),
  laboratoryId: ref('laboratory_id', () => laboratories.id).notNull(),
  cycleNumber: integer('cycle_number').notNull(),
  deliveryDate: createdAt('delivery_date'),
  status: deliveryStatus('status').notNull(),
  notes: text('notes'),
}, (t) => [uniqueIndex('deliveries_cycle_uq').on(t.orderId, t.cycleNumber)]);

export const inspections = pgTable('inspections', {
  id: id('id'),
  orderId: ref('order_id', () => orders.id).notNull(),
  deliveryId: ref('delivery_id', () => deliveries.id).notNull().unique(),
  dentistId: ref('dentist_id', () => dentists.id).notNull(),
  inspectionDate: createdAt('inspection_date'),
  status: inspectionStatus('status').notNull(),
  notes: text('notes'),
});

export const invoices = pgTable('invoices', {
  id: id('id'),
  invoiceNumber: text('invoice_number').notNull().unique(),
  orderId: ref('order_id', () => orders.id).notNull().unique(),
  laboratoryId: ref('laboratory_id', () => laboratories.id).notNull(),
  dentistId: ref('dentist_id', () => dentists.id).notNull(),
  totalAmount: money('total_amount').notNull(),
  currency: text('currency').notNull(),
  status: invoiceStatus('status').notNull(),
  issueDate: createdAt('issue_date'),
  paidAt: ts('paid_at'),
});

export const payments = pgTable('payments', {
  id: id('id'),
  invoiceId: ref('invoice_id', () => invoices.id).notNull(),
  amount: money('amount').notNull(),
  currency: text('currency').notNull(),
  status: paymentStatus('status').notNull(),
  method: text('method').notNull(),
  stripeSessionId: text('stripe_session_id').unique(),
  transactionReference: text('transaction_reference'),
  paymentDate: ts('payment_date'),
  createdAt: createdAt(),
});

/** Processed webhook event ids, so Stripe retries are idempotent. */
export const stripeEvents = pgTable('stripe_events', {
  id: text('id').primaryKey(),
  createdAt: createdAt(),
});

export const ratings = pgTable('ratings', {
  id: id('id'),
  orderId: ref('order_id', () => orders.id).notNull().unique(),
  laboratoryId: ref('laboratory_id', () => laboratories.id).notNull(),
  dentistId: ref('dentist_id', () => dentists.id).notNull(),
  quality: integer('quality').notNull(),
  delivery: integer('delivery').notNull(),
  communication: integer('communication').notNull(),
  comment: text('comment'),
  ratingDate: createdAt('rating_date'),
}, (t) => [check('rating_range', sql`${t.quality} BETWEEN 1 AND 5 AND ${t.delivery} BETWEEN 1 AND 5 AND ${t.communication} BETWEEN 1 AND 5`)]);

export const notifications = pgTable('notifications', {
  id: id('id'),
  userId: ref('user_id', () => users.id).notNull(),
  type: notificationType('type').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  isRead: boolean('is_read').notNull().default(false),
  referenceType: notificationRefType('reference_type').notNull(),
  referenceId: integer('reference_id'),
  createdAt: createdAt(),
}, (t) => [index('notifications_user_idx').on(t.userId, t.isRead)]);
