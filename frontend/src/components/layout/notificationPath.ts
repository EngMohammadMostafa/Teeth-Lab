import type { Dto } from '@/api/types';
import type { Role } from '@/auth/AuthContext';

/** Deep link from a notification's referenceType / referenceId to the matching screen. */
export function notificationPath(role: Role, n: Dto<'Notification'>): string {
  const id = n.referenceId;
  const base = { ADMIN: '/admin', DENTIST: '/dentist', LAB_MANAGER: '/lab', TECHNICIAN: '/technician' }[role];
  if (role === 'ADMIN') return n.referenceType === 'VERIFICATION' ? `${base}/verifications/${id}` : base;
  if (role === 'TECHNICIAN') return n.referenceType === 'TASK' ? `${base}/tasks/${id}` : base;
  switch (n.referenceType) {
    case 'ORDER': return `${base}/orders/${id}`;
    case 'MARKETPLACE_POST': return `${base}/marketplace/${id}`;
    case 'INVOICE': return `${base}/invoices/${id}`;
    default: return `${base}/settings`;
  }
}
