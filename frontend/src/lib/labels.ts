import type { Schema } from '@/api/types';

export type Tone = 'amber' | 'sky' | 'blue' | 'violet' | 'teal' | 'green' | 'red' | 'gray' | 'slate';
type Entry = readonly [label: string, tone: Tone];

export const ORDER_STATUS: Record<Schema['OrderStatus'], Entry> = {
  DRAFT: ['مسودة', 'gray'],
  PENDING_LAB_OFFER: ['بانتظار رد المخبر', 'amber'],
  OPEN_IN_MARKETPLACE: ['معروض في السوق', 'sky'],
  OFFER_SENT: ['وصل عرض السعر', 'amber'],
  REJECTED_BY_LAB: ['رفضه المخبر', 'red'],
  OFFER_REJECTED_CLOSED: ['رُفض العرض وأُغلق', 'red'],
  AGREED: ['تم الاتفاق', 'sky'],
  IN_PROGRESS: ['قيد التنفيذ', 'blue'],
  QUALITY_CHECK: ['تدقيق الجودة', 'violet'],
  READY_FOR_DELIVERY: ['جاهز للتسليم', 'teal'],
  DELIVERED_AWAITING_INSPECTION: ['تم التسليم - بانتظار الفحص', 'teal'],
  REWORK_REQUIRED: ['إعادة عمل', 'red'],
  ACCEPTED_AWAITING_PAYMENT: ['مقبول - بانتظار الدفع', 'amber'],
  COMPLETED: ['مكتمل', 'green'],
  CANCELLED: ['ملغى', 'gray'],
};

export const ORDER_TYPE = { DRAFT: 'مسودة', DIRECT: 'طلب مباشر', OPEN: 'سوق العمل' } as const;

export const OFFER_STATUS: Record<Schema['OfferStatus'], Entry> = {
  PENDING: ['قيد الانتظار', 'amber'],
  ACCEPTED: ['مقبول', 'green'],
  REJECTED: ['مرفوض', 'red'],
  NOT_SELECTED: ['لم يتم اختياره', 'gray'],
  WITHDRAWN: ['مسحوب', 'gray'],
};
export const POST_STATUS: Record<Schema['MarketplacePostStatus'], Entry> = {
  OPEN: ['مفتوح', 'blue'],
  AWARDED: ['تم الاختيار', 'green'],
  CLOSED: ['مغلق', 'gray'],
};
export const TASK_STATUS: Record<Schema['TaskStatus'], Entry> = {
  PENDING: ['بانتظار البدء', 'amber'],
  IN_PROGRESS: ['قيد التنفيذ', 'blue'],
  COMPLETED: ['مكتملة', 'green'],
};
export const PRIORITY: Record<Schema['TaskPriority'], Entry> = {
  LOW: ['منخفضة', 'gray'],
  NORMAL: ['عادية', 'slate'],
  HIGH: ['عالية', 'amber'],
  URGENT: ['عاجلة', 'red'],
};
export const INVOICE_STATUS: Record<Schema['InvoiceStatus'], Entry> = {
  ISSUED: ['صادرة', 'sky'],
  PAYABLE: ['مستحقة الدفع', 'amber'],
  PAID: ['مدفوعة', 'green'],
  PAYMENT_FAILED: ['فشل الدفع', 'red'],
};
export const PAYMENT_STATUS: Record<Schema['PaymentStatus'], Entry> = {
  PENDING: ['قيد المعالجة', 'amber'],
  SUCCEEDED: ['ناجحة', 'green'],
  FAILED: ['فاشلة', 'red'],
  CANCELLED: ['ملغاة', 'gray'],
};
export const VERIFICATION_STATUS: Record<Schema['VerificationStatus'], Entry> = {
  NOT_REQUIRED: ['غير مطلوب', 'gray'],
  PENDING: ['قيد المراجعة', 'amber'],
  APPROVED: ['معتمد', 'green'],
  REJECTED: ['مرفوض', 'red'],
};
export const ACCOUNT_STATUS: Record<Schema['AccountStatus'], Entry> = {
  ACTIVE: ['نشط', 'green'],
  INACTIVE: ['غير نشط', 'gray'],
};
export const DELIVERY_STATUS: Record<Schema['DeliveryStatus'], Entry> = {
  DELIVERED: ['بانتظار الفحص', 'amber'],
  CONFIRMED_RECEIVED: ['مقبول', 'green'],
  RETURNED_FOR_REWORK: ['أُعيد للعمل', 'red'],
};

export const STAGE: Record<Schema['ProductionStage'], string> = {
  PENDING_START: 'لم تبدأ',
  DIGITAL_DESIGN: 'التصميم الرقمي',
  MANUFACTURING: 'التصنيع',
  FINISHING: 'التشطيب',
  INTERNAL_QC_READY: 'جاهز للتدقيق الداخلي',
};
export const ROLE: Record<Schema['UserRole'], string> = {
  ADMIN: 'مدير المنصة',
  DENTIST: 'طبيب الأسنان',
  LAB_MANAGER: 'مدير المخبر',
  TECHNICIAN: 'فني المخبر',
};
export const DAY: Record<Schema['DayOfWeek'], string> = {
  SATURDAY: 'السبت', SUNDAY: 'الأحد', MONDAY: 'الإثنين', TUESDAY: 'الثلاثاء', WEDNESDAY: 'الأربعاء',
  THURSDAY: 'الخميس', FRIDAY: 'الجمعة',
};
export const DOCUMENT_TYPE: Record<string, string> = {
  UNIVERSITY_DEGREE: 'الشهادة الجامعية',
  CLINIC_LICENSE: 'رخصة العيادة',
  CLINIC_CARD: 'بطاقة العيادة',
  LAB_LICENSE: 'رخصة المخبر',
  COMMERCIAL_REGISTRY: 'السجل التجاري',
  OTHER: 'وثيقة إضافية',
};
export const PERMISSION: Record<string, string> = {
  VIEW_ASSIGNED_TASKS: 'عرض المهام المسندة',
  UPDATE_STAGE: 'تحديث مراحل الإنتاج',
  UPLOAD_DESIGN_FILES: 'رفع ملفات التصميم',
};
export const ADMIN_ACTION: Record<string, string> = {
  VERIFY_APPROVE: 'قبول طلب اعتماد',
  VERIFY_REJECT: 'رفض طلب اعتماد',
  USER_ACTIVATE: 'تفعيل حساب',
  USER_DEACTIVATE: 'تعطيل حساب',
  USER_REACTIVATE: 'إعادة تفعيل حساب',
  PROSTHESIS_TYPE_CREATE: 'إضافة نوع تعويض',
  PROSTHESIS_TYPE_UPDATE: 'تعديل نوع تعويض',
  PROSTHESIS_TYPE_DEACTIVATE: 'تعطيل نوع تعويض',
  PROSTHESIS_TYPE_ACTIVATE: 'تفعيل نوع تعويض',
};

export const options = <K extends string>(map: Record<K, string | Entry>) =>
  (Object.entries(map) as [K, string | Entry][]).map(([value, v]) => ({
    value,
    label: typeof v === 'string' ? v : v[0],
  }));
